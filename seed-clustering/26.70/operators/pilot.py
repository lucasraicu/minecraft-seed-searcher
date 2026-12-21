"""Phase 5 operator. Each invocation stops at its own boundary. No production modes."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import resource
import shutil
import time

import numpy as np

from seed_search.clustering import (batch, campaign as C, cli, fresh, guard, policy as P,
    rank_campaign as rc, rank_inventory as inv, rank_native as rn, rank_storage as rs,
    release, runs, sampling as S)
from seed_search.clustering.release import require, sha

N, COUNT, K, DEPTH = 1 << 23, 32, 256, 8192
KEY, DRAW, SLOT = 267020261220, 267005, 267051
ARMS = ('ranked', 'control')
IDS = {arm: 'rank2670-p5-v1-' + arm for arm in ARMS}
RELEASE = '85679b42af4603f9bc1e049a5033e20a69c8356eacd9d992dffe8fe6b6605691'
LIB = '79f50fe19f9f696e283531796d8b0ce427d3dc721b893ac5691f1d34e1feec0b'


def load(path):
    require(not path.is_symlink(), 'Unexpected symlink')
    return json.loads(path.read_bytes())


def seal(path, data):
    value = {**data, 'digest': P.digest(data)}
    if path.exists():
        require(load(path) == value, 'Frozen input changed ' + path.name)
    else:
        batch.write(path, value)
    return value


def opened(path):
    value = load(path)
    require(P.digest({k: v for k, v in value.items() if k != 'digest'}) == value['digest'],
            'Changed artifact ' + path.name)
    return value


def now():
    child = resource.getrusage(resource.RUSAGE_CHILDREN)
    return time.monotonic(), time.process_time() + child.ru_utime + child.ru_stime


def elapsed(start):
    wall, cpu = now()
    return dict(wall=wall-start[0], cpu=cpu-start[1])


@contextmanager
def charge(root, stage, arm='shared', block=-1):
    start = now()
    token = f'{os.getpid()}-{time.time_ns()}'
    receipt = root / 'charges' / (token + '.json')
    meta = dict(stage=stage, arm=arm, block=block, pid=os.getpid(), start=start[0], token=token)
    batch.write(receipt, dict(**meta, status='open'))
    status = 'interrupted'
    try:
        yield
        status = 'ok'
    finally:
        batch.write(receipt, dict(**meta, **elapsed(start), status=status))


def preflight(base):
    guard.environment()
    guard.require_idle('ranked pilot')
    require(os.sched_getaffinity(0) == set(range(48)) and os.cpu_count() == 48 and
            os.environ['OPENBLAS_NUM_THREADS'] == '1' and os.environ['OMP_DYNAMIC'] == 'FALSE',
            'Unqualified CPU settings')
    require(runs.RUNS_ROOT == base.parent / 'runs' and base.name == 'ranked-20261220'
            and base.parent.name == 'seed-clustering-26.70', 'Wrong reservation namespace')
    inv.check_ranked_root(base)
    require(shutil.disk_usage(base).free >= 10 * 2**30, 'Insufficient free space')
    require(release.check_files() == RELEASE and rn.default_extension().identity['library_sha256'] == LIB,
            'Unqualified source or ranker')
    stock, upper = release.engines(6)
    build = dict(manifest=RELEASE, stock=P.digest(stock.identity), upper=P.digest(upper.identity),
                 predictor=sha(Path(guard.evaluator_profile()['path'])))
    qualification = load(base / 'logs/qa-verified.json')
    require(qualification['build'] == build and (base / 'logs/rankqa01.rc').read_text().strip() == '0',
            'Qualification not committed for this release')
    for suite, caps in release.CAPS.items():
        q = qualification['suites'][suite]
        directory = base / 'qa/seed-clustering-26.70/runs' / ('rankqa-' + suite)
        require((q['cases'], q['evaluations'], q['polish']) == caps and
                sha(directory / 'ledger.jsonl') == q['ledger'] and
                load(directory / 'finished.json')['build'] == build, 'Qualification drift')
    bench = base / 'bench'
    freeze = load(bench / 'freeze-0-0.json')
    require(freeze['choice'] == 5 and freeze['manifest'] == RELEASE, 'Unexpected frozen fraction')
    for b in (1, 2):
        a, t = [load(bench / f'{name}-{b}-5.json') for name in ('audit', 'compact')]
        require(a['manifest'] == t['manifest'] == RELEASE and a['verified'] and
                a['baseline_recall'] >= 244 and a['inputs'] == t['inputs'] == N and
                0 < t['wall_seconds'] <= N / 100000 and a['identity_digest'] == t['identity_digest']
                and set(a['changes']) == {'A', 'B', 'C'} and
                all(v['recall'] >= 244 and v['improved'] for v in a['changes'].values()), 'Technical stop')
    return build, stock, upper


def control_order(ids, b):
    # The 64-bit control hash is injective. Expand the order only if overlap requires refill.
    hashes = S.control_hashes(DRAW ^ b, ids)
    stop = min(len(ids), 2*K)
    idx = np.argpartition(hashes, stop-1)[:stop]
    first = idx[np.lexsort((ids[idx], hashes[idx]))]
    yield from ids[first]
    yield from ids[np.lexsort((ids, hashes))][stop:]


def rank_block(root, setup, b, cursor, excluded, compiled):
    with charge(root, 'inventory', block=b):
        ids, end, skipped = fresh.scan_block(KEY, N, excluded, start=cursor)
    with charge(root, 'selection', 'control', b):
        controls, cr = rc._select_with_perm_filter(control_order(ids, b), K, SLOT ^ b, 0, DEPTH, compiled)
        control_ids = {u['low32'] for u in controls}
    with charge(root, 'inventory', block=b):
        cheap = rn.score(ids, detailed=False, threads=48)
        keep, boundary = rs.select_original_keys(ids, cheap, (N+19)//20)
        require(not boundary['shortfall'], 'Cheap pass shortfall')
        det, diag = rn.score(ids[keep], detailed=True, threads=48, diagnostics=True)
        order = np.lexsort((ids[keep], ~det))
        rows = np.empty(len(det), dtype=rs.SURVIVOR_DTYPE)
        rows['low32'], rows['detailed_key'] = ids[keep[order]], det[order]
        valid = order[det[order] != rs.INT32_MIN]
        summaries = rs.native_records(ids[keep[valid]], det[valid], cheap[keep[valid]],
            b*N + keep[valid], {k: v[valid] for k, v in diag.items() if isinstance(v, np.ndarray)}, -976)
        digest = hashlib.sha256(rows.tobytes()).hexdigest()
        meta = dict(start_idx=cursor, end_idx=end, count=N, skipped=skipped, survivors=len(rows),
                    shortlist_digest=digest, boundary=boundary)
        rs.write_group(root, b, prelim_codes=rs.MonotoneQuantizer().encode(cheap), survivors=rows,
                       top_records=summaries, block_meta=[meta], identity_digest=setup['digest'])
    with charge(root, 'selection', 'ranked', b):
        ranked, rr = rc._select_with_perm_filter(summaries['low32'], K, SLOT ^ b, 0, DEPTH, compiled,
                                                extra_exclude=control_ids)
        by_id = {u['low32']: u for u in ranked}
        for i, row in enumerate(summaries, 1):
            low = int(row['low32'])
            if low in by_id:
                unit = by_id.pop(low)
                unit.update(kind='family', detailed_key=int(row['detailed_key']), labels=[
                    dict(arm='ranked', block=b, block_rank=i, detailed_key=int(row['detailed_key']))])
            if not by_id:
                break
        require(not by_id, 'Missing ranked picks')
    for i, unit in enumerate(controls, 1):
        unit.update(kind='family', labels=[dict(arm='control', block=b, control_rank=i,
                                             inclusion_prob=K/N, joint_prob=K/N)])
    return seal(root / f'block-{b}.json', dict(block=b, scan_start=cursor, scan_end=end,
        block_size=N, skipped_excluded=skipped, shortlist_digest=digest, shortlist_count=len(rows),
        order=list(ARMS[::1 if b % 2 == 0 else -1]), ranked_replacements=rr, control_replacements=cr,
        units=dict(ranked=ranked, control=controls), setup=setup['digest']))


def check_block(root, setup, b, cursor):
    block = opened(root / f'block-{b}.json')
    ok, m = rs.verify_group(root, b, expected_len=N)
    require(ok and m['identity_digest'] == block['setup'] == setup['digest']
            and block['scan_start'] == cursor and m['blocks'][0]['shortlist_digest'] == block['shortlist_digest']
            and m['blocks'][0]['end_idx'] == block['scan_end'], 'Corrupt or discontinuous block')
    return block


def aggregate(root):
    """Select globally, including arbitrarily skewed groups. Keep rejects reversible."""
    size = (N*COUNT+99)//100
    heap = rs.BoundedTopK(size)
    for b in range(COUNT):
        heap.offer_records(rs.read_array(rs.group_dir(root, b) / 'top_candidates.bin', rs.TOP_RECORD_DTYPE))
    top = heap.finalize()
    require(len(top) == size, 'Global shortfall')
    path = root / 'top1pct.bin'
    rs.atomic_write_array(path, top)
    check = rs.read_array(path, rs.TOP_RECORD_DTYPE)
    require(np.array_equal(check, top), 'Top summary drift')
    return sha(path)


def compact(root, digest):
    require(sha(root / 'top1pct.bin') == digest, 'Summary corruption')
    for b in range(COUNT):
        path = rs.group_dir(root, b)
        manifest = opened(path / 'group_manifest.json')
        if 'global_top_sha256' in manifest:
            require(manifest['global_top_sha256'] == digest, 'Inconsistent global digest')
            continue
        tmp = path / 'top_candidates.bin'
        require(sha(tmp) == manifest['files'].pop(tmp.name)['sha256'], 'Summary scratch drift')
        manifest['global_top_sha256'] = digest
        del manifest['digest']
        batch.write(path / 'group_manifest.json', dict(**manifest, digest=P.digest(manifest)))
        tmp.unlink()


def inventory(root, build, stop):
    excluded, perms = batch.exclusions(runs.RUNS_ROOT)
    table = hashlib.sha256(b''.join(x.tobytes() for x in rn.default_extension().tables())).hexdigest()
    config = dict(schema='paired-2670-v1', build=build, ranker=rn.default_extension().identity,
                  operator=sha(Path(__file__)), lookup=table, runs=IDS, key=KEY, slot=SLOT, draw=DRAW,
                  origin=-976, fraction=.05, quantizer=rs.MonotoneQuantizer().to_dict(), blocks=COUNT,
                  size=N, depth=DEPTH, picks=K, allowances=[210000, 100], excluded=sorted(excluded),
                  permutations=perms, order='keyed-mix32-v1', index='eligible ordinal across blocks')
    setup = seal(root / 'setup.json', config)
    compiled = fresh.compile_permutations(perms)
    cursor = inv.PILOT_SCAN_START
    blocks = []
    for b in range(COUNT):
        guard.require_idle('pilot ranking')
        require(not stop(), 'Stopped between blocks')
        if not (root / f'block-{b}.json').exists():
            rank_block(root, setup, b, cursor, excluded, compiled)
        with charge(root, 'inventory', block=b):
            block = check_block(root, setup, b, cursor)
            blocks.append(block)
            cursor = block['scan_end']
        print('Durable lower block', b+1, flush=True)
    with charge(root, 'inventory'):
        aggregate_file = root / 'aggregate.json'
        if not aggregate_file.exists():
            seal(aggregate_file, dict(top=aggregate(root)))
        top = opened(aggregate_file)['top']
        compact(root, top)
    plan = dict(schema='ranked-pilot-plan-v1', preset=rc.PRESET_PILOT, key=str(KEY), draw_key=str(DRAW),
        slot_key=str(SLOT), start=inv.PILOT_SCAN_START, end=cursor, n_blocks=COUNT, block_size=N,
        picks_per_block=K, depth=DEPTH, pass_fraction=.05, variant='base', origin=-976,
        exclusions_digest=P.digest(sorted(excluded)), excluded=sorted(excluded), blocks=blocks,
        setup=setup['digest'], top=top)
    rc.validate_pilot_plan(dict(**plan, digest=P.digest(plan)), excluded=excluded, permutations=perms)
    seal(root / 'plan.json', plan)


def read_plan(root, build):
    plan = opened(root / 'plan.json')
    setup = opened(root / 'setup.json')
    require(setup['build'] == build and setup['operator'] == sha(Path(__file__)) and
            setup['digest'] == plan['setup'] and plan['top'] == sha(root / 'top1pct.bin') and
            setup['runs'] == IDS and plan['depth'] == DEPTH and plan['n_blocks'] == COUNT and
            plan['picks_per_block'] == K and plan['block_size'] == N, 'Plan or operator drift')
    return plan


def charges(root):
    rows = [load(p) for p in (root / 'charges').glob('*.json')]
    require(rows and all(w['status'] == 'ok' and w['cpu'] > 0 and w['wall'] > 0 for w in rows),
            'Unreconciled work window')
    return rows


def sweep(root, build, upper, stop):
    plan = read_plan(root, build)
    gate = opened(root / 'ranking.json')
    require(gate['plan'] == plan['digest'] and gate['inputs'] == N*COUNT and
            gate['rate'] >= 100000 and gate['wall'] <= N*COUNT/100000, 'Pilot throughput stop')
    charges(root)
    with charge(root, 'create'):
        paths = rc.create_pilot_campaigns(plan, ranked_run_id=IDS['ranked'], control_run_id=IDS['control'],
                                         evaluator=upper)
    for b in range(COUNT):
        if (root / f'pair-{b}.json').exists():
            require(opened(root / f'pair-{b}.json')['plan'] == plan['digest'], 'Wrong pair receipt')
            continue
        require(not stop(), 'Stopped between pairs')
        with charge(root, 'pair', block=b):
            status = rc.run_pilot_block(plan, b, ranked_path=paths['ranked_path'], control_path=paths['control_path'],
                        evaluator=upper, workers=8, timing_recorder=rc.TimingRecorder(root / 'windows.jsonl'), stop=stop)
        expected = 'complete' if b == COUNT-1 else 'paused'
        require(set(status) == set(ARMS) and all(v in (expected, 'already_at_boundary') for v in status.values())
                and not stop(), 'Incomplete pair')
        seal(root / f'pair-{b}.json', dict(block=b, plan=plan['digest'], status=status))
        print('Paired upper boundary', b+1, flush=True)


def finish(root, build, stock, upper, stop):
    plan = read_plan(root, build)
    require(all(opened(root / f'pair-{b}.json')['plan'] == plan['digest'] for b in range(COUNT)), 'Missing pair')
    charges(root)
    with runs.writer_lock(runs.RUNS_ROOT):
        for arm in ARMS:
            path = runs.run_path(IDS[arm])
            if (path / 'finished.json').exists():
                require(load(path / 'finished.json')['export_sha256'] == sha(path / 'polished.json'), 'Export drift')
                continue
            require(not list(path.glob('final-*.json')), 'Reconcile previous attempt before any new debit')
            with charge(root, 'finish', arm):
                with C.Campaign(path, upper) as c:
                    require(c.identity['source']['plan_digest'] == plan['digest'] and
                            c.identity['source']['arm'] == arm and not c.identity['fixture'] and
                            c.identity['rounds'] == [[K*COUNT, 0, DEPTH]], 'Campaign drift')
                rc.finish_ranked(path, stock, receipts=24, replay_cap=210000, polish_cap=100,
                                 replay_allowance=210000, evaluator=upper, stop=stop)
            print('Verified and polished', arm, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path)
    parser.add_argument('stage', choices=('inventory', 'sweep', 'finish'))
    args = parser.parse_args()
    base = args.base
    started = now()
    build, stock, upper = preflight(base)
    root = base / 'pilot'
    (root / 'charges').mkdir(parents=True, exist_ok=True)
    with runs.writer_lock(root):
        stop = cli.stop_flag()
        if args.stage == 'inventory':
            require(not (root / 'ranking.json').exists(), 'Inventory already timed')
            inventory(root, build, stop)
            plan = read_plan(root, build)
            timing = elapsed(started)
            require(all(w['status'] == 'ok' for w in charges(root)), 'Missing charges')
            seal(root / 'ranking.json', dict(**timing, inputs=COUNT*N, plan=plan['digest'],
                 rate=N*COUNT/timing['wall'], peak_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss))
        elif args.stage == 'sweep':
            sweep(root, build, upper, stop)
        else:
            finish(root, build, stock, upper, stop)
        print(json.dumps(elapsed(started)), flush=True)


if __name__ == '__main__':
    main()
