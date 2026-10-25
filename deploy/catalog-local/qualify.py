"""Exercise the public catalog through real loopback TLS; never mount live data.

The caller supplies a verified disposable catalog copy, pinned Linux runtime,
dependencies and public frontend build. All containers are removed on exit.
"""
import argparse
import concurrent.futures
import datetime
import fcntl
import hashlib
import http.client
import json
import math
import os
from pathlib import Path
import socket
import ssl
import subprocess
import tempfile
import threading
import time
import traceback
import uuid
from urllib.parse import urlencode

PYTHON = 'python@sha256:227b6570d6ee07061ae6ca2eb04dedfb6d2b34045835f343065b9869e4d427ea'
NGINX = 'nginx@sha256:47928bf67eb62a1863cb08d9ecb52d3e704304ba614eaee17884204677702951'
SQLITE_ID = '2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76'

PROBE = '''import hashlib,json,os,sqlite3,sys,time
from pathlib import Path
started_at=time.time()
try:
    import _sqlite3
    source=sqlite3.connect(':memory:').execute('select sqlite_source_id()').fetchone()[0]
    assert source == %r and sqlite3.sqlite_version == '3.54.1'
    p=Path(_sqlite3.__file__)
    assert p.parent == Path('/runtime')
    row=dict(pid=os.getpid(),ppid=os.getppid(),argv=sys.orig_argv,source_id=source,started_at=started_at,
        module=str(p),module_sha256=hashlib.sha256(p.read_bytes()).hexdigest(),
        library_sha256=hashlib.sha256(Path('/runtime/libsqlite3.so').read_bytes()).hexdigest())
    Path('/tmp/probe-%%s.json' %% os.getpid()).write_text(json.dumps(row))
except BaseException:
    os._exit(78)
''' % SQLITE_ID

# Preparing an immutable release inside Docker avoids measuring host-share latency
# as application startup. Catalog SQLite is backed up; all other copy bytes verify.
COPY_RELEASE = '''import hashlib,json,shutil,sqlite3
from pathlib import Path
root=Path('/release');receipt=json.loads(Path('/copy-receipt.json').read_text())
total=0;files=0;digest=hashlib.sha256()
def copy(source,target,expected=None):
    global total,files
    assert source.is_file() and not source.is_symlink()
    raw=source.read_bytes();actual=hashlib.sha256(raw).hexdigest()
    if expected is not None: assert actual==expected['sha256'] and len(raw)==expected['bytes']
    total+=len(raw);assert total<2*1024**3
    target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(raw)
    assert hashlib.sha256(target.read_bytes()).hexdigest()==actual
    digest.update(str(target.relative_to(root)).encode()+actual.encode());files+=1
for folder in ('source/src','source/docs','runtime','deps'):
    for source in sorted((Path('/host')/folder).rglob('*')):
        if source.is_file():copy(source,root/source.relative_to('/host'))
for rel,expected in receipt['files'].items():copy(Path('/host/catalog')/rel,root/'catalog'/rel,expected)
for rel,expected in receipt['database_backups'].items():
    target=root/'catalog'/rel;target.parent.mkdir(parents=True,exist_ok=True)
    db=Path('/host/catalog')/rel;wal=db.with_name(db.name+'-wal')
    assert not wal.exists() or wal.stat().st_size==0, 'Disposable source has uncheckpointed WAL'
    with sqlite3.connect(db.as_uri()+'?mode=ro&immutable=1',uri=True) as source,sqlite3.connect(target) as dest:
        source.backup(dest)
        assert dest.execute('PRAGMA integrity_check').fetchall()==[('ok',)]
        h=hashlib.sha256()
        for line in dest.iterdump():h.update(line.encode());h.update(b'\\n')
        assert h.hexdigest()==expected['logical_sha256']
    total+=target.stat().st_size;assert total<2*1024**3
print(json.dumps(dict(files=files,bytes=total,manifest_sha256=digest.hexdigest())))
'''


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path, value):
    temp = path.with_suffix('.tmp')
    with temp.open('w') as f:
        json.dump(value, f, indent=2, allow_nan=False)
        f.write('\n'); f.flush(); os.fsync(f.fileno())
    temp.replace(path)


class Budget:
    """One cumulative experiment; interrupted accounting requires reconciliation."""
    def __init__(self, path):
        self.path = path
        self.lock = path.with_suffix('.lock').open('a')
        fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        self.data = json.loads(path.read_text())
        assert set(self.data) == {'cap_seconds', 'consumed_seconds', 'status', 'attempts'}
        used = self.data['consumed_seconds']
        assert type(used) in (int, float) and math.isfinite(used) and 0 <= used < 600
        assert self.data['cap_seconds'] == 600 and self.data['status'] in ('READY', 'PASS', 'FAIL')
        assert isinstance(self.data['attempts'], list)
        self.start = time.monotonic(); self.remaining = 600 - used
        assert self.remaining > 45, 'Cleanup reserve unavailable'
        self.data['status'] = 'RUNNING'; write_json(path, self.data)

    def left(self, cap=30):
        left = self.remaining - (time.monotonic() - self.start) - 45
        if left <= 0: raise TimeoutError('Cumulative experiment budget exhausted')
        return min(cap, left)

    def finish(self, status, evidence):
        seconds = time.monotonic() - self.start
        self.data['consumed_seconds'] += seconds
        self.data['status'] = status
        self.data['attempts'].append(dict(seconds=seconds, status=status, evidence=str(evidence)))
        write_json(self.path, self.data)
        self.lock.close()


def command(argv, timeout, *, check=True):
    """Bound command wall time and captured output while it is running."""
    with tempfile.TemporaryFile() as output:
        proc = subprocess.Popen(argv, stdout=output, stderr=subprocess.STDOUT)
        deadline = time.monotonic() + timeout
        try:
            while proc.poll() is None:
                if time.monotonic() >= deadline: raise TimeoutError(str(argv[:3]))
                if os.fstat(output.fileno()).st_size > 512 * 1024: raise ValueError('Command output cap')
                time.sleep(.02)
        finally:
            if proc.poll() is None: proc.kill(); proc.wait(timeout=2)
        assert os.fstat(output.fileno()).st_size <= 512 * 1024, 'Command output cap'
        output.seek(0); text = output.read().decode('utf-8')
    if check and proc.returncode: raise RuntimeError(f'{argv[:3]} exited {proc.returncode}: {text[-3000:]}')
    return proc.returncode, text


def qualify(args):
    args.evidence.mkdir(exist_ok=False)
    budget = Budget(args.ledger)
    tag = 'catalog-qualify-' + uuid.uuid4().hex[:10]
    backend, proxy = tag + '-backend', tag + '-nginx'
    edge = tag + '-edge'
    volume, setup = tag + '-release', tag + '-copy'
    receipt = dict(status='FAIL', images=dict(python=PYTHON, nginx=NGINX), checks=[], cleanup=[])
    run = lambda argv, cap=30, **kw: command(argv, budget.left(cap), **kw)
    try:
        copy = json.loads(args.catalog_receipt.read_text())
        assert copy['status'] == 'PASS' and Path(copy['destination']).resolve() == args.catalog
        assert Path(copy['source']).resolve() != args.catalog and copy['database_backups']
        assert args.catalog.is_relative_to(args.evidence.parent), 'Only evidence-area catalog copies'
        build = json.loads((args.runtime / 'build-receipt.json').read_text())
        assert build['version'] == '3.54.1' and build['source_id'] == SQLITE_ID
        for name, digest in build['sha256'].items(): assert sha(args.runtime / name) == digest
        assert (args.frontend / 'index.html').is_file()
        assert sum(p.stat().st_size for root in (args.catalog, args.runtime, args.deps, args.frontend)
                   for p in root.rglob('*') if p.is_file()) < 4 * 1024**3
        cases = json.loads(args.queries.read_text())['cases']; assert cases
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
        authority = f'localhost:{port}'; origin = f'https://{authority}'
        receipt.update(port=port, source=str(args.source), frontend=str(args.frontend))
        certs = args.evidence / 'certs'; certs.mkdir()
        run(['openssl', 'req', '-x509', '-nodes', '-newkey', 'rsa:2048', '-days', '1',
             '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
             '-keyout', str(certs / 'server.key'), '-out', str(certs / 'server.crt')], 15)
        conf = args.evidence / 'nginx.conf'
        conf.write_text(Path(__file__).with_name('nginx.conf').read_text().replace('__PORT__', str(port)))
        (args.evidence / 'runtime_probe.py').write_text(PROBE)
        pth = args.evidence / 'runtime.pth'
        pth.write_text("import sys; sys.path[:0]=['/runtime','/deps','/source/src','/source']; import runtime_probe\n")
        mounts = lambda paths: [part for src, dst, ro in paths for part in
                                ('--mount', f'type=bind,src={src},dst={dst}' + (',readonly' if ro else ''))]
        limits = ['--cpus', '2', '--memory', '2g', '--pids-limit', '128', '--read-only',
                  '--log-driver', 'local', '--log-opt', 'max-size=2m', '--log-opt', 'max-file=2']
        copier = args.evidence / 'copy_release.py'; copier.write_text(COPY_RELEASE)
        run(['docker', 'volume', 'create', volume], 10)
        _, copied = run(['docker', 'run', '--rm', '--name', setup, '--network', 'none', *limits,
            '--tmpfs', '/tmp:rw,noexec,nosuid,size=32m', '-e', 'PYTHONDONTWRITEBYTECODE=1',
            '-e', 'PYTHONPATH=/host/runtime', '--mount', f'type=volume,src={volume},dst=/release',
            *mounts([(args.source, '/host/source', True), (args.runtime, '/host/runtime', True),
                (args.deps, '/host/deps', True), (args.catalog, '/host/catalog', True),
                (args.catalog_receipt, '/copy-receipt.json', True), (copier, '/copy_release.py', True)]),
            PYTHON, 'python', '/copy_release.py'], 180)
        receipt['release_copy'] = json.loads(copied)
        volume_mounts = [part for sub in ('source', 'runtime', 'deps', 'catalog') for part in
            ('--mount', f'type=volume,src={volume},dst=/{sub},volume-subpath={sub}' + (',readonly' if sub != 'catalog' else ''))]
        if args.profile_startup:
            profile_code = """import cProfile,pstats,time
from seed_search.catalog.service import CatalogService
from seed_search.catalog.store import AutomationStore
s=CatalogService('/catalog');p=cProfile.Profile();started=time.monotonic();p.enable()
with s._store() as store:store.info()
a=AutomationStore('/catalog');s._query_snapshot(a,a._binding()['snapshot_id'])
p.disable();print('elapsed',time.monotonic()-started);pstats.Stats(p).sort_stats('cumtime').print_stats(30)
"""
            _, profile = run(['docker', 'run', '--rm', '--name', setup, '--network', 'none', *limits,
                '--tmpfs', '/tmp:rw,noexec,nosuid,size=32m', '-e', 'PYTHONDONTWRITEBYTECODE=1',
                '-e', 'PYTHONPATH=/runtime:/deps:/source/src:/source', '-e', 'OPENBLAS_NUM_THREADS=1',
                *volume_mounts, PYTHON, 'python', '-c', profile_code], 45)
            (args.evidence / 'startup-profile.txt').write_text(profile)
            raise RuntimeError('Diagnostic only: startup profile collected; no qualification claimed')
        run(['docker', 'network', 'create', '--internal', tag], 10)
        run(['docker', 'network', 'create', edge], 10)
        backend_start = time.monotonic()
        run(['docker', 'run', '-d', '--name', backend, '--network', tag, '--network-alias', 'catalog-backend',
             *limits, '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '-e', 'PYTHONDONTWRITEBYTECODE=1',
             '-e', 'OMP_NUM_THREADS=1', '-e', 'OPENBLAS_NUM_THREADS=1',
             *volume_mounts, *mounts([(pth, '/usr/local/lib/python3.13/site-packages/runtime.pth', True),
                      (args.evidence / 'runtime_probe.py', '/usr/local/lib/python3.13/site-packages/runtime_probe.py', True)]),
             PYTHON, 'python', '-u', '-m', 'seed_search.catalog.http_server', '--root', '/catalog', '--host', '0.0.0.0',
             '--port', '3001', '--public', '--allowed-host', authority, '--allowed-origin', origin,
             '--query-processes', '2', '--max-connections', '16', '--read-deadline', '10'], 10)
        while True:
            elapsed = time.monotonic() - backend_start
            assert elapsed < 12, f'Container control/readiness observation exceeds 12 seconds: {elapsed}'
            _, logs = run(['docker', 'logs', '--timestamps', backend], 1)
            if 'Catalog backend http://' in logs: break
            time.sleep(.05)
        ready_at = datetime.datetime.fromisoformat(next(line.split(' ', 1)[0] for line in logs.splitlines()
            if 'Catalog backend http://' in line).replace('Z', '+00:00')).timestamp()
        receipt['container_control_seconds'] = time.monotonic() - backend_start
        proxy_cmd = ['docker', 'create', '--name', proxy, '--network', tag, '-p', f'127.0.0.1:{port}:8443',
            *limits, '--tmpfs', '/var/run:rw,nosuid,size=8m', '--tmpfs', '/var/cache/nginx:rw,nosuid,size=32m',
            '--tmpfs', '/tmp:rw,nosuid,size=8m', *mounts([(conf, '/etc/nginx/nginx.conf', True),
                (certs, '/certs', True), (args.frontend, '/frontend', True)]), NGINX]
        run(proxy_cmd, 10)
        run(['docker', 'network', 'connect', edge, proxy], 10)
        run(['docker', 'start', proxy], 10)
        ctx = ssl.create_default_context(cafile=str(certs / 'server.crt'))

        def request(method, path, body=None, headers=None, timeout=13):
            conn = http.client.HTTPSConnection('127.0.0.1', port, context=ctx, timeout=budget.left(timeout))
            try:
                conn.request(method, path, body=body, headers={'Host': authority, **(headers or {})})
                response = conn.getresponse(); data = response.read(8 * 1024**2 + 1)
                assert len(data) <= 8 * 1024**2
                return response.status, data
            finally: conn.close()

        ready = time.monotonic()
        while True:
            assert time.monotonic() - ready < 5, 'Proxy startup exceeds 5 seconds'
            try:
                status, data = request('GET', '/', timeout=1)
                if status == 200: break
            except (ConnectionError, OSError): pass
            time.sleep(.05)
        status, data = request('GET', '/api/catalog/capabilities')
        assert status == 200, (status, data[:500])
        sid = json.loads(data)['current_snapshot_id']; assert sid
        receipt['snapshot_id'] = sid
        def check(name, method, path, expected, body=None, headers=None):
            status, data = request(method, path, body, headers)
            receipt['checks'].append(dict(name=name, status=status, bytes=len(data)))
            assert status == expected, f'{name}: {status} != {expected}: {data[:500]!r}'
            return data

        _, inspect = run(['docker', 'inspect', backend, proxy])
        state = json.loads(inspect)
        assert not state[0]['HostConfig']['PortBindings']
        for container in state:
            cfg = container['HostConfig']
            assert cfg['Memory'] == 2 * 1024**3 and cfg['NanoCpus'] == 2_000_000_000 and cfg['PidsLimit'] == 128
            assert cfg['ReadonlyRootfs']
        assert state[1]['HostConfig']['PortBindings'] == {'8443/tcp': [{'HostIp': '127.0.0.1', 'HostPort': str(port)}]}
        assert state[1]['NetworkSettings']['Ports']['8443/tcp'] == [{'HostIp': '127.0.0.1', 'HostPort': str(port)}]
        assert set(state[0]['NetworkSettings']['Networks']) == {tag}
        assert set(state[1]['NetworkSettings']['Networks']) == {tag, edge}
        _, net = run(['docker', 'network', 'inspect', tag]); assert json.loads(net)[0]['Internal'] is True
        receipt['container_limits_verified'] = True
        # Read the running container's tmpfs. docker cp does not reliably include
        # mounted tmpfs contents. -S keeps this collector out of startup receipts.
        _, probe_json = run(['docker', 'exec', backend, 'python', '-S', '-c',
            "import json;from pathlib import Path;print(json.dumps([json.loads(p.read_text()) for p in Path('/tmp').glob('probe-*.json')]))"], 10)
        probes = json.loads(probe_json)
        write_json(args.evidence / 'startup-probes.json', probes)
        parents = [p for p in probes if 'seed_search.catalog.http_server' in p['argv']]; assert len(parents) == 1, probes
        parent = parents[0]
        receipt['backend_startup_seconds'] = ready_at - parent['started_at']
        assert 0 <= receipt['backend_startup_seconds'] < 5, receipt['backend_startup_seconds']
        workers = [p for p in probes if p['ppid'] == parent['pid'] and any('spawn_main' in arg for arg in p['argv'])]
        assert len(workers) == 2, probes
        for p in [parent, *workers]:
            assert p['source_id'] == SQLITE_ID
            assert p['module_sha256'] == build['sha256']['_sqlite3.cpython-313-x86_64-linux-gnu.so']
            assert p['library_sha256'] == build['sha256']['libsqlite3.so']
        receipt['runtime_probes'] = [parent, *workers]
        metadata = {}
        for path in ('capabilities', 'products', 'snapshots'):
            value = json.loads(check(path, 'GET', '/api/catalog/' + path + '?snapshot_id=' + sid, 200)); assert value
            metadata[path] = value
        product = next(p for p in metadata['products']['products'] if p['availability_status'] == 'predicted')
        for view in ('primary', 'reserve'):
            payload = dict(revision='catalog-product-request-v2', snapshot_id=sid,
                           product_id=product['id'], page_size=2, view=view)
            value = json.loads(check('product-' + view, 'POST', '/api/catalog/product-results', 200,
                json.dumps(payload).encode(), {'Content-Type': 'application/json', 'Origin': origin}))
            assert value['snapshot_id'] == sid and value['view'] == view and len(value['results']) <= 2
        options = json.loads(check('OPTIONS', 'OPTIONS', '/api/catalog/query', 200,
                            headers={'Origin': origin, 'Access-Control-Request-Method': 'POST'}))
        assert options['methods'] == ['POST', 'OPTIONS'], options
        detail_checked = False
        for case in cases:
            body = json.dumps(dict(request=case['request'], page_size=50)).encode()
            value = json.loads(check('query-' + case['name'], 'POST', '/api/catalog/query', 200, body,
                                    {'Content-Type': 'application/json', 'Origin': origin}))
            assert value['snapshot_id'] == sid and 'results' in value
            if not detail_checked and value['results']:
                row = value['results'][0]
                params = dict(snapshot_id=sid, world_id=row['world_id'], layout_id=row['layout_id'])
                detail = json.loads(check('detail', 'GET', '/api/catalog/detail?' + urlencode(params), 200))
                assert detail['ok'] is True
                detail_checked = True
        assert detail_checked, 'No query result available to qualify detail'
        # Current automation snapshots have no legacy accuracy-tile fixture.
        # Verify validation at this route without inventing a successful proof.
        check('biome-scope-invalid', 'POST', '/api/catalog/biome-scope', 400, b'{}',
              {'Content-Type': 'application/json', 'Origin': origin})
        for path in ('status', 'automation-status', 'control', 'sweep', 'bds', 'nonexistent'):
            check('deny-' + path, 'POST', '/api/catalog/' + path, 404, b'{')
        for path in ('/api/sweep/start', '/api/catalog/query/', '/api//catalog/query', '/api/catalog/%71uery',
                     '/api/catalog/../catalog/query', '/api/catalog/./query'):
            check('raw-' + path, 'POST', path, 404 if path.endswith('/') or path == '/api/sweep/start' else 400, b'{')
        check('wrong-method', 'GET', '/api/catalog/query', 405)
        check('wrong-host', 'GET', '/api/catalog/capabilities', 421, headers={'Host': 'evil.invalid'})
        check('wrong-origin', 'GET', '/api/catalog/capabilities', 403, headers={'Origin': 'https://evil.invalid'})
        check('forwarding-stripped', 'GET', '/api/catalog/capabilities', 200, headers={
            'Forwarded': 'host=evil.invalid', 'X-Forwarded-For': '1.2.3.4', 'X-Forwarded-Host': 'evil.invalid'})
        check('override', 'GET', '/api/catalog/capabilities', 400, headers={'X-HTTP-Method-Override': 'POST'})
        check('oversize', 'POST', '/api/catalog/query', 413, b'x' * 16385)
        check('root', 'GET', '/', 200)
        assert request('GET', '/')[1] == (args.frontend / 'index.html').read_bytes()
        for asset in sorted((args.frontend / 'assets').iterdir()):
            if asset.is_file(): assert check('asset-' + asset.name, 'GET', '/assets/' + asset.name, 200) == asset.read_bytes()

        def tls():
            return ctx.wrap_socket(socket.create_connection(('127.0.0.1', port), timeout=budget.left(8)), server_hostname='localhost')
        for extra in ('Content-Length: 2\r\nContent-Length: 4', 'Content-Length: 2\r\nTransfer-Encoding: chunked'):
            with tls() as sock:
                sock.sendall(f'POST /api/catalog/query HTTP/1.1\r\nHost: {authority}\r\n{extra}\r\n\r\n{{}}'.encode())
                raw = sock.recv(4096); assert raw.startswith(b'HTTP/1.1 400'), raw
        with tls() as sock:
            started = time.monotonic(); sock.settimeout(.15)
            sock.sendall(f'GET /api/catalog/capabilities HTTP/1.1\r\nHost: {authority}\r\nX-Drip: '.encode())
            closed = False; raw = b''
            while time.monotonic() - started < 6.5:
                try:
                    sock.sendall(b'a'); chunk = sock.recv(4096)
                    if not chunk: closed = True; break
                    raw += chunk
                    if b'HTTP/1.1 408' in raw: closed = True; break
                except socket.timeout: pass
                except (BrokenPipeError, ConnectionResetError, ssl.SSLEOFError): closed = True; break
                time.sleep(.15)
            assert closed, 'Drip-fed headers exceeded absolute deadline'
            receipt['slow_headers'] = dict(seconds=time.monotonic()-started, response=raw.decode('ascii', errors='replace'), closed=closed)
        # Hold admitted, buffered bodies, then exercise connection/rate rejection.
        held = []
        try:
            for _ in range(16):
                sock = tls(); held.append(sock)
                sock.sendall(f'POST /api/catalog/query HTTP/1.1\r\nHost: {authority}\r\nContent-Length: 100\r\n\r\n'.encode())
            time.sleep(.15)
            barrier = threading.Barrier(24)
            def burst(_):
                barrier.wait(timeout=3)
                try: return request('GET', '/api/catalog/capabilities', timeout=3)[0]
                except (OSError, http.client.HTTPException) as exc: return type(exc).__name__
            with concurrent.futures.ThreadPoolExecutor(max_workers=24) as pool: statuses = list(pool.map(burst, range(24)))
            assert 503 in statuses, statuses
            assert all(s in (200, 503) for s in statuses), statuses
            receipt['overload_statuses'] = statuses
        finally:
            for sock in held: sock.close()
        time.sleep(1)
        check('recovery', 'GET', '/api/catalog/capabilities', 200)
        receipt['status'] = 'PASS'
        receipt['limitations'] = ['Browser interaction is a separate gate; this run verifies TLS/API and exact static bytes.',
            'Biome-scope validates rejection only: this automation snapshot has no legacy accuracy-tile fixture.']
    except Exception as exc:
        receipt['error'] = f'{type(exc).__name__}: {exc}'
        receipt['traceback'] = traceback.format_exc()
    finally:
        for name in (proxy, backend, setup):
            try:
                _, logs = command(['docker', 'logs', '--tail', '80', name], 3, check=False)
                (args.evidence / (name + '.log')).write_text(logs)
            except Exception as exc:
                receipt['cleanup'].append(dict(name=name, log_error=str(exc)))
            try:
                code, output = command(['docker', 'rm', '-f', name], 6, check=False)
                absent = code == 0 or 'No such container' in output
                receipt['cleanup'].append(dict(name=name, removed=absent))
                if not absent: receipt['status'] = 'FAIL'
            except Exception as exc:
                receipt['status'] = 'FAIL'; receipt['cleanup'].append(dict(name=name, error=str(exc)))
        for network in (tag, edge):
            try:
                code, output = command(['docker', 'network', 'rm', network], 6, check=False)
                absent = code == 0 or 'not found' in output
                receipt['cleanup'].append(dict(name=network, removed=absent))
                if not absent: receipt['status'] = 'FAIL'
            except Exception as exc:
                receipt['status'] = 'FAIL'; receipt['cleanup'].append(dict(name=network, error=str(exc)))
        try:
            code, output = command(['docker', 'volume', 'rm', volume], 6, check=False)
            absent = code == 0 or 'no such volume' in output.lower()
            receipt['cleanup'].append(dict(name=volume, removed=absent))
            if not absent: receipt['status'] = 'FAIL'
        except Exception as exc:
            receipt['status'] = 'FAIL'; receipt['cleanup'].append(dict(name=volume, error=str(exc)))
        receipt['seconds'] = time.monotonic() - budget.start
        if receipt['seconds'] > budget.remaining: receipt['status'] = 'FAIL'
        budget.finish(receipt['status'], args.evidence)
        write_json(args.evidence / 'receipt.json', receipt)
    print(json.dumps({k:receipt[k] for k in ('status','seconds','error') if k in receipt}), flush=True)
    return 0 if receipt['status'] == 'PASS' else 1


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profile-startup', action='store_true')
    for name in ('source','catalog','catalog-receipt','runtime','deps','frontend','queries','evidence','ledger'):
        parser.add_argument('--' + name, required=True, type=lambda p: Path(p).resolve())
    raise SystemExit(qualify(parser.parse_args()))
