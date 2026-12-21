"""One bounded lower-only QA measurement at a time. No evaluator or campaign entry point."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import resource
import subprocess
import sys
import time

import numpy as np

from seed_search.clustering import rank_inventory as inv, rank_native as native, rank_storage as store
from seed_search.clustering import release, runs, sampling

sys.path.insert(0, str(runs.ROOT / 'scripts'))
import rank_recall as recall
from rank_evidence import fixtures

ARCHIVE_KEY = 15320456711299138067
N = 249997
THREADS = 48


def require(ok, message):
    if not ok:
        raise ValueError(message)


def historical(base):
    ids, columns, mask, _ = fixtures(base / 'fixtures')
    cheap = native.score(ids, detailed=False, threads=THREADS)
    full = native.score(ids, detailed=True, threads=THREADS)
    out = {}
    for key, scores in [('prototype', columns[:, 0]), ('peak', columns[:, 1]),
                        ('candidate', full), ('cheap', cheap)]:
        out[key] = scores[100000:][mask] >= np.quantile(scores[:100000], .90)
    result = {k: int(v.sum()) for k, v in out.items()}
    for f in (5, 10):
        keep = cheap[100000:][mask] >= np.quantile(cheap[:100000], 1 - f / 100)
        result[str(f)] = dict(passed=int(keep.sum()), both=int((keep & out['candidate']).sum()),
            lost_from_full=int((~keep & out['candidate']).sum()),
            lost_from_peak=int((~(keep & out['candidate']) & out['peak']).sum()))
    archived = []
    for b in range(4):
        path = base.parent / 'logs' / 'rank-depth-dec20' / f'rank-block-{b}.npz'
        with np.load(path, allow_pickle=False) as z:
            expected = sampling.low32_range('permutation', b*N, (b+1)*N, ARCHIVE_KEY)
            require(np.array_equal(z['low32'], expected), 'Saved block differs from permutation')
        archived.append(store.sha256_file(path))
    return dict(historical=result, archive=archived)


def memory_only(fraction):
    # Materialize the same three layers, ordering and diagnostics, without file I/O.
    heap = store.BoundedTopK((4*N+99)//100)
    for b in range(4):
        ids = sampling.low32_range('permutation', b*N, (b+1)*N, ARCHIVE_KEY)
        cheap = native.score(ids, detailed=False, threads=THREADS)
        codes = store.MonotoneQuantizer().encode(cheap)
        keep, _ = store.select_original_keys(ids, cheap, (N*fraction+99)//100)
        det, diag = native.score(ids[keep], detailed=True, threads=THREADS, diagnostics=True)
        top, _ = store.select_original_keys(ids[keep], det, heap.k)
        rows = np.empty(len(det), dtype=store.SURVIVOR_DTYPE)
        rows['low32'], rows['detailed_key'] = ids[keep], det
        rows = rows[np.lexsort((rows['low32'], ~det))]
        require(len(codes) == N and len(rows) == len(keep), 'Short memory baseline')
        heap.offer_records(store.native_records(ids[keep[top]], det[top], cheap[keep[top]], b*N+keep[top],
            {k: v[top] for k, v in diag.items() if isinstance(v, np.ndarray)}, -976))
    return dict(top1pct_sha256=hashlib.sha256(heap.finalize().tobytes()).hexdigest())


def inventory(path, block, fraction):
    ext = native.default_extension()
    lookup = hashlib.sha256(b''.join(x.tobytes() for x in ext.tables())).hexdigest()
    require(not path.exists(), 'Timed path must be empty')
    size, count, key = (recall.BLOCK, recall.BLOCK, recall.KEY) if block else (N, 4*N, ARCHIVE_KEY)
    return inv.build_inventory(path, native.score, scan_id=path.name, start=max(0, block-1)*size,
        count=count, key=key, block_size=size, group_size=count, pass_fraction=fraction/100,
        threads=THREADS, formula_digest=ext.identity['source_digest'], lookup_digest=lookup,
        source_digest=release.sha(release.MANIFEST))


def reference(root, block):
    ids = recall.reference_ids(block)
    cheap = native.score(ids, detailed=False, threads=THREADS)
    full = native.score_variants(ids, threads=THREADS)
    path = root / f'reference-{block}.npz'
    with path.open('xb') as stream:
        np.savez(stream, cheap=cheap, **full)
        stream.flush()
        os.fsync(stream.fileno())
    return dict(input_digest=recall.digest(ids), reference_sha256=store.sha256_file(path))


def audit(root, block, fraction):
    path = root / f'compact-{block}-{fraction}'
    t = time.monotonic()
    result = inv.verify_inventory(path)
    records = inv.load_top_records(path)
    survivors = inv.load_all_survivors(path)
    result.update(read_verify_seconds=time.monotonic()-t,
                  bytes=sum(p.stat().st_size for p in path.rglob('*') if p.is_file()),
                  clipped=int(np.count_nonzero(records['flags'] & store.FLAG_CLIPPED_COUNTS)))
    old = np.ascontiguousarray(records['low32'])
    store.atomic_write_array(root / f'regenerated-{block}-{fraction}.u32', old)
    start, cpu = time.monotonic(), time.process_time()
    rescored = native.score_variants(old, threads=THREADS)
    result.update(rescore_seconds=time.monotonic()-start, rescore_cpu=time.process_time()-cpu)
    require(np.array_equal(rescored['base'], records['detailed_key']), 'Saved detailed keys differ')
    if not block:
        require(receipt(root, 'memory', 0, fraction)['top1pct_sha256'] ==
                store.sha256_file(path / 'top1pct.bin'), 'Memory and disk paths disagree')
        return result
    ref = root / f'reference-{block}.npz'
    require(store.sha256_file(ref) == receipt(root, 'reference', block, 0)['reference_sha256'],
            'Unfiltered reference changed')
    ids = recall.reference_ids(block)
    with np.load(ref, allow_pickle=False) as archive:
        detailed = {k: archive[k] for k in rescored}
        cheap = archive['cheap']
    result.update(recall.compare(ids, cheap, detailed, fraction, survivors['low32'], survivors['detailed_key']))
    ix = records['scan_index'].astype(np.int64) - (block-1)*len(ids)
    require(recall.digest(old) == result['regenerated_digest'] and np.array_equal(ids[ix], old)
            and all(np.array_equal(detailed[k][ix], v) for k, v in rescored.items()), 'Reranking drift')
    require(np.array_equal(store.MonotoneQuantizer().encode(cheap),
        store.read_array(store.group_dir(path, 0) / 'prelim.bin', '<u2')), 'Code drift')
    return result


def receipt(root, action, block, fraction):
    data = json.loads((root / f'{action}-{block}-{fraction}.json').read_bytes())
    require(data['manifest'] == release.sha(release.MANIFEST), 'Different release')
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('action', choices=['historical', 'memory', 'compact', 'reference', 'audit', 'freeze'])
    parser.add_argument('block', type=int, choices=[0, 1, 2])
    parser.add_argument('fraction', type=int, choices=[0, 5, 10])
    parser.add_argument('--child', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    root, action, b, f = args.root, args.action, args.block, args.fraction
    inv.check_ranked_root(root)
    require(os.sched_getaffinity(0) == set(range(THREADS)), 'Wrong CPU affinity')
    require((action in ('historical', 'freeze') and b == f == 0)
            or (action == 'memory' and not b and f)
            or (action == 'reference' and b and not f)
            or (action in ('audit', 'compact') and f), 'Unsupported measurement')
    if b == 2:
        choice = receipt(root, 'freeze', 0, 0)['choice']
        require(choice and f in (0, choice), 'No frozen candidate for confirmation')
    name = f'{action}-{b}-{f}'
    out = root / (name + '.json')
    require(not out.exists(), 'Measurement already recorded')
    if args.child:
        if action == 'historical':
            data = historical(root.parent)
        elif action == 'memory':
            data = memory_only(f)
        elif action == 'compact':
            data = inventory(root / name, b, f)
        elif action == 'reference':
            data = reference(root, b)
        elif action == 'audit':
            data = audit(root, b, f)
        else:
            rows = [{**receipt(root, 'audit', 1, p), 'wall_seconds':
                     receipt(root, 'compact', 1, p)['wall_seconds']} for p in (5, 10)]
            data = dict(choice=recall.choose(rows))
        print(json.dumps(data, allow_nan=False))
        return
    root.mkdir(exist_ok=True)
    manifest = release.check_files()
    with (root / (name + '.started')).open('x') as lock:
        lock.write(manifest + '\n')
    start = time.monotonic()
    raw = subprocess.check_output([sys.executable, '-IB', '-X', 'cpu_count=48', *sys.argv, '--child'])
    wall = time.monotonic()-start
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    inputs = recall.BLOCK if b else 4*N if action in ('compact', 'memory', 'audit') else 0
    data = dict(json.loads(raw), manifest=manifest, block=b, fraction=f, inputs=inputs, wall_seconds=wall,
                cpu_seconds=usage.ru_utime+usage.ru_stime, peak_kib=usage.ru_maxrss)
    if action in ('memory', 'compact'):
        data['rate'] = inputs / wall
    runs.atomic_write(out, json.dumps(data, allow_nan=False, sort_keys=True) + '\n')
    print(out.read_text().strip())


if __name__ == '__main__':
    main()
