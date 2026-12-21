"""Independent, score-free pass over the 32 durable pilot blocks before reservation."""
import json
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pilot as p
from seed_search.clustering.release import require, sha


def check(root, build):
    plan = p.read_plan(root, build)
    setup = p.opened(root / 'setup.json')
    measured = p.opened(root / 'ranking.json')
    require(measured['plan'] == plan['digest'] and measured['inputs'] == p.COUNT*p.N and
            measured['wall'] <= measured['inputs']/100000, 'Lower throughput gate failed')
    excluded, permutations = p.batch.exclusions(p.runs.RUNS_ROOT)
    require(permutations == setup['permutations'], 'Permutation history changed')
    p.rc.validate_pilot_plan(plan, excluded=excluded, permutations=permutations)
    excluded = np.fromiter(excluded, dtype=np.uint32)
    cursor, all_rows, replacements = p.inv.PILOT_SCAN_START, [], 0
    top = p.rs.read_array(root / 'top1pct.bin', p.rs.TOP_RECORD_DTYPE)
    for b, frozen in enumerate(plan['blocks']):
        block = p.check_block(root, setup, b, cursor)
        require(frozen == block, 'Inconsistent plan and group')
        ids = p.S.low32_range('permutation', cursor, block['scan_end'], p.KEY)
        cursor = block['scan_end']
        ids = ids[~np.isin(ids, excluded, kind='sort')]
        require(len(ids) == p.N, 'Eligible input drift')
        ix = top['scan_index'].astype(np.int64) - b*p.N
        mask = (ix >= 0) & (ix < p.N)
        require(np.array_equal(ids[ix[mask]], top['low32'][mask]), 'Top summary index drift')
        controls = [u['low32'] for u in block['units']['control']]
        hashes = p.S.control_hashes(p.DRAW ^ b, ids)
        n = p.K + len(block['control_replacements'])
        first = np.argpartition(hashes, n-1)[:n]
        ordered = ids[first[np.argsort(hashes[first])]]
        require([int(x) for x in ordered if int(x) not in block['control_replacements']] == controls,
                'Control order drift')
        path = p.rs.group_dir(root, b)
        rows = p.rs.read_array(path / 'survivors.bin', p.rs.SURVIVOR_DTYPE)
        require(len(rows) == (p.N+19)//20 and len(np.unique(rows['low32'])) == len(rows)
                and np.all(np.isin(rows['low32'], ids, kind='sort')), 'Survivor coverage drift')
        order = np.lexsort((rows['low32'], ~rows['detailed_key']))
        require(np.array_equal(order, np.arange(len(rows))), 'Survivor order drift')
        skipped = set(controls + block['ranked_replacements'])
        expected = [(int(r['low32']), int(r['detailed_key'])) for r in rows[:p.K+len(skipped)]
                    if int(r['low32']) not in skipped][:p.K]
        require(expected == [(u['low32'], u['detailed_key']) for u in block['units']['ranked']], 'Pick drift')
        replacements += len(block['control_replacements']) + len(block['ranked_replacements'])
        all_rows.append(rows)
    rows = np.concatenate(all_rows)
    order = np.lexsort((rows['low32'], ~rows['detailed_key']))[:(p.N*p.COUNT+99)//100]
    require(len(order) == len(top) and all(np.array_equal(top[k], rows[k][order])
            for k in p.rs.SURVIVOR_DTYPE.names), 'Global top drift')
    return dict(verified=True, plan=plan['digest'], global_top=sha(root / 'top1pct.bin'),
                inputs=p.COUNT*p.N, skipped=cursor-p.inv.PILOT_SCAN_START-p.COUNT*p.N,
                replacements=replacements, survivors=len(rows), top=len(top),
                clipped_counts=int(np.count_nonzero(top['flags'] & p.rs.FLAG_CLIPPED_COUNTS)),
                payload_bytes=sum(f.stat().st_size for f in root.rglob('*.bin')))


if __name__ == '__main__':
    base = Path(sys.argv[1])
    build, _, _ = p.preflight(base)
    root = base / 'pilot'
    with p.runs.writer_lock(root):
        print(json.dumps(p.seal(root / 'checked.json', check(root, build)), sort_keys=True))
