#!/usr/bin/env python3
"""Paired vanilla-world check: same frozen queries on BDS 1.26.52.3 and 1.26.70.3.

Subcommands:
  build  --version V             build the local image from the official, unmodified zip contents
  run    --version V --seed S    create one fresh disposable world, query it, stop it
         [--cases FILE]          frozen cases to query (default paired-check; also calibration,
                                 verification, shipwreck-holdout and physical-check)
  status                         show the budget ledger

A case entry gives either 'points' (split into observer requests here) or 'requests', each
already one observer request ({'points': [...]}, in priority order). With 'requests', the run
stops sending once fewer than RESERVE_SECONDS remain, so it can still shut down cleanly, and
records how many requests it skipped.

Approved limits: step 1 (2026-12-10) at most 14 world attempts, 180 s each, 2,520 s
cumulative. The user then approved more budget for calibration and verification, recorded
here as +24 attempts and +4,320 s (totals 38 and 6,840 s); the shipwreck holdout used 2 of
them and the physical block check the last one. One BDS process at a time, 8 GiB new disk.
Failed attempts still consume the count and time. Never touches other containers,
the live/flat test worlds or any search run.
"""
import argparse
import hashlib
import json
import os
import queue
import re
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
RUNTIME = Path(os.environ.get('SEEDCHECK_RUNTIME', '/Users/lucasraicu/Downloads/minecraft-bedrock-26.70-seedcheck'))
CASES = ROOT / 'fixtures/bedrock-26.70/paired-check/cases.json'
DOCKER = shutil.which('docker') or '/Applications/Docker.app/Contents/Resources/bin/docker'
VERSIONS = {'1.26.52.3', '1.26.70.3'}
ZIP_SHA256 = {'1.26.52.3': 'f6348d84fa714d04ca194f207e89453ca6bba0a1359396475271a52a150471c6',
              '1.26.70.3': '495b0440c31fe2eb721fe9a3c57144456dda202e70c464fac96dc501670560fb'}
MAX_ATTEMPTS, MAX_WALL, MAX_TOTAL_WALL, MAX_BYTES = 38, 180, 6840, 8 << 30
PACK_UUID, MODULE_UUID = '5b0f4c1e-26f7-4e70-9a52-0c3e7d2a6b11', '9e4c7a10-3d55-4b8e-8f21-6a1d2c0b7e42'
LOCATE_DONE = ('The nearest', 'Could not find', 'No valid structure', 'Syntax error', 'Unknown command',
               'is not a valid', 'Unable to', 'error', 'Error')
# Explicit 'requests': at most 80 per world, each within the observer's caps (64 points,
# 10 chunks) and no longer than the longest observe command already run (1,181 characters).
MAX_REQUESTS, MAX_REQUEST_POINTS, MAX_COMMAND_CHARS, RESERVE_SECONDS = 80, 64, 1181, 15


def ledger_path():
    return RUNTIME / 'budget-ledger.json'


def load_ledger():
    p = ledger_path()
    return json.loads(p.read_text()) if p.exists() else dict(attempts=[], limits=dict(
        attempts=MAX_ATTEMPTS, wall_seconds_each=MAX_WALL, wall_seconds_total=MAX_TOTAL_WALL, bytes=MAX_BYTES))


def save_ledger(ledger):
    ledger['limits'] = dict(attempts=MAX_ATTEMPTS, wall_seconds_each=MAX_WALL,
                            wall_seconds_total=MAX_TOTAL_WALL, bytes=MAX_BYTES)
    tmp = ledger_path().with_suffix('.tmp')
    tmp.write_text(json.dumps(ledger, indent=2) + '\n')
    tmp.replace(ledger_path())


def owned_bytes():
    total = 0
    for p in (RUNTIME / 'worlds').rglob('*'):
        if p.is_file() and not p.is_symlink():
            total += p.stat().st_size
    return total


def image_tag(version):
    return 'seedcheck-bds:' + version


def build(version):
    zip_path = RUNTIME / f'downloads/bedrock-server-{version}.zip'
    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    if digest != ZIP_SHA256[version]:
        raise SystemExit(f'zip hash mismatch for {version}: {digest}')
    subprocess.run([DOCKER, 'build', '-f', str(HERE / 'Dockerfile'), '--build-arg', 'BDS_VERSION=' + version,
                    '-t', image_tag(version), str(RUNTIME / 'image-context')], check=True)
    image_id = subprocess.check_output([DOCKER, 'image', 'inspect', image_tag(version), '--format', '{{.Id}}'], text=True).strip()
    record = RUNTIME / f'image-{version}.json'
    record.write_text(json.dumps(dict(version=version, tag=image_tag(version), image_id=image_id,
                                      zip_sha256=digest), indent=2) + '\n')
    print(json.dumps(dict(version=version, image_id=image_id)))


def prepare_world(work, seed):
    pack = work / 'behavior_packs/paired_observer'
    (pack / 'scripts').mkdir(parents=True)
    shutil.copyfile(HERE / 'observer.js', pack / 'scripts/main.js')
    (pack / 'manifest.json').write_text(json.dumps({
        'format_version': 2,
        'header': {'name': 'Paired check observer', 'description': 'Read-only biome/block observer',
                   'uuid': PACK_UUID, 'version': [1, 0, 0], 'min_engine_version': [1, 26, 50]},
        'modules': [{'type': 'script', 'language': 'javascript', 'uuid': MODULE_UUID,
                     'version': [1, 0, 0], 'entry': 'scripts/main.js'}],
        'dependencies': [{'module_name': '@minecraft/server', 'version': '2.10.0'}]}, indent=2) + '\n')
    level = work / 'worlds/check'
    level.mkdir(parents=True)
    (level / 'world_behavior_packs.json').write_text(json.dumps([{'pack_id': PACK_UUID, 'version': [1, 0, 0]}]) + '\n')
    (work / 'server.properties').write_text('\n'.join([
        'server-name=Paired seed check', 'gamemode=survival', 'difficulty=peaceful',
        'level-type=DEFAULT', 'level-name=check', 'level-seed=' + seed,
        'allow-cheats=true', 'max-players=2', 'online-mode=false', 'allow-list=false',
        'server-port=19132', 'server-portv6=19133', 'enable-lan-visibility=false',
        'view-distance=5', 'tick-distance=4', 'max-threads=2', 'player-idle-timeout=0',
        'default-player-permission-level=member', 'client-side-chunk-generation-enabled=false',
        'content-log-console-output-enabled=true', 'content-log-level=info',
    ]) + '\n')


def point_batches(points, max_chunks=10, max_points=24):
    """Split points, in order, into observer requests of at most 10 chunks (its
    ticking-area cap) and 24 points. A case file within one chunk set is one request."""
    batches, chunks = [], set()
    for p in points:
        key = (p[0], p[1] // 16, p[3] // 16)
        if not batches or (key not in chunks and len(chunks) >= max_chunks) or len(batches[-1]) >= max_points:
            batches.append([])
            chunks = set()
        batches[-1].append(p)
        chunks.add(key)
    if len(points) <= 64 and len({(p[0], p[1] // 16, p[3] // 16) for p in points}) <= 10:
        return [list(points)] if points else []  # unchanged single request for earlier case files
    return batches


def observe_command(points):
    return 'scriptevent paired_check:observe ' + json.dumps({'points': points}, separators=(',', ':'))


def request_batches(entry, cases):
    """The observer requests for one case entry, after the per-world query caps."""
    locates = entry.get('locates', cases.get('locates'))
    points = entry.get('points', cases.get('points')) or []
    requests = entry.get('requests')
    if requests is None:
        if len(locates) > 200 or len(points) > 64:
            raise SystemExit('per-world query cap')
        return locates, point_batches(points), False
    batches = [r['points'] for r in requests]
    if points or len(locates) > 200 or len(batches) > MAX_REQUESTS or any(
            not b or len(b) > MAX_REQUEST_POINTS or len(observe_command(b)) > MAX_COMMAND_CHARS
            or len({(p[0], p[1] // 16, p[3] // 16) for p in b}) > 10 for b in batches):
        raise SystemExit('per-world query cap')
    return locates, batches, True


def strip_prefix(line):
    line = line.rstrip('\n')
    return line.split('] ', 1)[1] if line.startswith('[') and '] ' in line else line


def run(version, seed, cases_path=CASES):
    cases = json.loads(cases_path.read_bytes())
    entry = next((s for s in cases['seeds'] if s['seed'] == seed), None)
    if entry is None:
        raise SystemExit('seed is not in the frozen case file')
    locates, batches, explicit = request_batches(entry, cases)
    image = json.loads((RUNTIME / f'image-{version}.json').read_text())
    ledger = load_ledger()
    used = sum(a['wall_seconds'] for a in ledger['attempts'])
    if len(ledger['attempts']) >= MAX_ATTEMPTS:
        raise SystemExit('attempt budget exhausted')
    wall = min(MAX_WALL, int(MAX_TOTAL_WALL - used))
    if wall < 60:
        raise SystemExit('cumulative time budget exhausted')
    if owned_bytes() > MAX_BYTES:
        raise SystemExit('disk budget exhausted')
    token = uuid.uuid4().hex[:10]
    work = RUNTIME / 'worlds' / version / f'{seed}-{token}'
    work.mkdir(parents=True)
    prepare_world(work, seed)
    name = 'seedcheck-' + token
    attempt = dict(version=version, seed=seed, token=token, started=time.strftime('%Y-%m-%dT%H:%M:%S'),
                   wall_seconds=0.0, status='starting')
    ledger['attempts'].append(attempt)
    save_ledger(ledger)
    script = '''set -eu
for p in /opt/bds/*; do
 b=$(basename "$p")
 case "$b" in worlds|server.properties|behavior_packs|config) continue;; esac
 ln -s "$p" "/audit/$b"
done
for p in /opt/bds/behavior_packs/*; do ln -s "$p" "/audit/behavior_packs/$(basename "$p")"; done
cp -a /opt/bds/config /audit/config
cd /audit
export LD_LIBRARY_PATH=/opt/bds
exec /usr/bin/timeout --signal=TERM --kill-after=10 ''' + str(wall) + ' /opt/bds/bedrock_server'
    args = [DOCKER, 'run', '--rm', '-i', '--pull=never', '--name', name, '--label', 'seed-search.paired=' + token,
            '--cpus', '2', '--memory', '3g', '--pids-limit', '256', '--ulimit', 'core=0', '--network', 'bridge',
            '--log-opt', 'max-size=4m', '--mount', f'type=bind,src={work},dst=/audit', '--workdir', '/audit',
            '--entrypoint', '/bin/sh', image['image_id'], '-c', script]
    report = dict(version=version, seed=seed, token=token, image=image, wall_limit=wall,
                  cases_file=str(cases_path), cases_sha256=hashlib.sha256(cases_path.read_bytes()).hexdigest(),
                  observer_sha256=hashlib.sha256((HERE / 'observer.js').read_bytes()).hexdigest(),
                  settings_sha256=hashlib.sha256((work / 'server.properties').read_bytes()).hexdigest(),
                  status='starting', locates=[], points=None)
    events, started = queue.Queue(), time.monotonic()
    deadline = started + wall
    log = (work / 'console.log').open('w', buffering=1)
    process = reader = None

    def receive():
        for line in process.stdout:
            log.write(line)
            events.put(line)

    def send(value):
        log.write('PAIRED_INPUT ' + value + '\n')
        process.stdin.write(value + '\n')
        process.stdin.flush()

    def wait_for(predicate, seconds):
        until = min(deadline, time.monotonic() + seconds)
        while time.monotonic() < until:
            try:
                line = events.get(timeout=.25)
            except queue.Empty:
                if process.poll() is not None:
                    raise RuntimeError('BDS exited')
                continue
            if predicate(line):
                return line
        raise TimeoutError('response deadline')

    try:
        process = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   text=True, bufsize=1)
        reader = threading.Thread(target=receive, daemon=True)
        reader.start()
        identity = json.loads(wait_for(lambda s: 'PAIRED_IDENTITY ' in s, 120).split('PAIRED_IDENTITY ', 1)[1])
        if str(identity['seed']) != seed or identity['players'] != 0:
            raise ValueError(f'unexpected world identity {identity}')
        report['identity'] = identity
        for q in locates:
            x, z = q['origin']
            send(f"execute in {q['dimension']} positioned {x} 64 {z} run locate structure minecraft:{q['structure']} false")
            line = wait_for(lambda s: 'PAIRED_INPUT' not in s and any(t in s for t in LOCATE_DONE), 30)
            report['locates'].append(dict(q, output=strip_prefix(line)))
        report['points'], report['batches'] = [], []
        for i, batch in enumerate(batches):
            if explicit and deadline - time.monotonic() < RESERVE_SECONDS:
                report['skipped_requests'] = len(batches) - i
                break
            sent = time.monotonic()
            send(observe_command(batch))
            line = wait_for(lambda s: 'PAIRED_RESULT ' in s or 'PAIRED_ERROR ' in s, 60)
            if 'PAIRED_ERROR ' in line:
                raise RuntimeError(line.strip())
            rows = json.loads(line.split('PAIRED_RESULT ', 1)[1])['rows']
            report['points'] += rows
            report['batches'].append(dict(rows=len(rows), seconds=round(time.monotonic() - sent, 2)))
        report['status'] = 'observed'
    except Exception as error:
        report['status'] = 'failed'
        report['error'] = f'{type(error).__name__}: {error}'
    finally:
        if process is not None and process.poll() is None:
            try:
                send('stop')
                process.wait(timeout=30)
            except (OSError, subprocess.TimeoutExpired):
                pass
        report['clean_shutdown'] = process is not None and process.poll() == 0
        inspect = subprocess.run([DOCKER, 'inspect', name, '--format', '{{index .Config.Labels "seed-search.paired"}}'],
                                 capture_output=True, text=True, timeout=20)
        if inspect.returncode == 0 and inspect.stdout.strip() == token:
            subprocess.run([DOCKER, 'rm', '--force', name], capture_output=True, timeout=30)
        report['container_removed'] = subprocess.run([DOCKER, 'inspect', name], capture_output=True,
                                                     timeout=20).returncode != 0
        if process is not None and process.poll() is None:
            process.kill()
        if reader is not None:
            reader.join(timeout=5)
        log.close()
        report['wall_seconds'] = round(time.monotonic() - started, 2)
        (work / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
        ledger = load_ledger()
        for a in ledger['attempts']:
            if a['token'] == token:
                a.update(wall_seconds=report['wall_seconds'], status=report['status'],
                         report=str(work / 'report.json'), error=report.get('error'))
        save_ledger(ledger)
    print(json.dumps(dict(version=version, seed=seed, status=report['status'], wall=report['wall_seconds'],
                          locates=len(report['locates']), points=len(report['points'] or []),
                          skipped_requests=report.get('skipped_requests', 0), error=report.get('error'))))
    return 0 if report['status'] == 'observed' and report['container_removed'] else 2


def status():
    ledger = load_ledger()
    used = sum(a['wall_seconds'] for a in ledger['attempts'])
    print(json.dumps(dict(attempts=len(ledger['attempts']), max_attempts=MAX_ATTEMPTS,
                          wall_seconds_used=round(used, 1), wall_seconds_total=MAX_TOTAL_WALL,
                          owned_bytes=owned_bytes(),
                          observed=[(a['version'], a['seed']) for a in ledger['attempts'] if a['status'] == 'observed']), indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='command', required=True)
    b = sub.add_parser('build'); b.add_argument('--version', choices=sorted(VERSIONS), required=True)
    r = sub.add_parser('run'); r.add_argument('--version', choices=sorted(VERSIONS), required=True)
    r.add_argument('--seed', required=True)
    r.add_argument('--cases', type=Path, default=CASES)
    sub.add_parser('status')
    args = parser.parse_args()
    if args.command == 'build':
        build(args.version)
    elif args.command == 'run':
        raise SystemExit(run(args.version, args.seed, args.cases.resolve()))
    else:
        status()


if __name__ == '__main__':
    main()
