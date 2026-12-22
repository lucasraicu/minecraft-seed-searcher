"""Disposable qualification, no upper runs and no new seed scoring."""
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lower10 as job
import lower10_audit as audit
from seed_search.clustering import rank_inventory as inv, rank_storage as rs, runs, batch
from seed_search.clustering.release import require, sha


def refused(fn, exc):
    try:
        fn()
    except exc:
        return
    raise AssertionError('Expected refusal')


def synthetic(ids, *, detailed, diagnostics=False, **kw):
    keys = (ids % (23 if detailed else 59)).astype(np.int32) - 12
    if not diagnostics:
        return keys
    x = np.zeros(len(ids))
    return keys, {**{k:x for k in ('best_center', 'feasible_centers', 'effective_centers',
                                    'peak', 'weighted_lsh', 'weighted_nether_bonus',
                                    'best_basement', 'best_static')},
                  'best_counts':np.zeros((len(ids),10)), 'weighted_counts':np.zeros((len(ids),10))}


def check(root):
    block = 512
    opts = dict(block_size=block, group_size=2*block, count=4*block, pass_fraction=.1,
                top_fraction=16/(4*block), key=job.KEY)
    clean = root/'clean'
    full = inv.build_inventory(clean, synthetic, **opts)
    require(inv.verify_inventory(clean)['total_survivors'] == 208, 'Retention rounding')
    for i in range(2):
        audit.check_group(clean, i, full['identity_digest'], block=block, keep=52)
    top = audit.merge(clean, 2, 16)
    audit.replay(top, synthetic)
    audit.export(root, top, size=8)
    sample = inv.audit_rejects(clean, synthetic, sample_count=21, threshold_key=0)
    require(sample['reject_pool_size'] == 1840, 'Reject coverage')
    once = lambda: job.once(root, 'debit', 'd', lambda: sample)
    require(once() == once(), 'Receipt reload')
    refused(lambda: job.once(root, 'debit', 'other', lambda: None), ValueError)
    with runs.writer_lock(root):
        refused(lambda: runs.writer_lock(root).__enter__(), runs.RunError)
    refused(lambda: inv.build_inventory(clean, synthetic, **dict(opts, key=0)), inv.InventoryError)
    refused(lambda: job.space(root, 10**12), ValueError)
    ids = np.array([0xffffffff, 0, 0x80000000, 1], np.uint32)
    order, _ = rs.select_original_keys(ids, np.ones(4, np.int32), 4)
    require(ids[order].tolist() == sorted(ids.tolist()), 'Unsigned ties')
    _, info = rs.select_original_keys(ids, np.full(4, rs.INT32_MIN, np.int32), 2)
    require(info['shortfall'] == 2, 'Empty candidates')
    end = root/'end'
    inv.build_inventory(end, synthetic, **dict(opts, start=2**32-4*block))
    require(inv.verify_inventory(end)['total_families'] == 4*block, 'Domain end')
    heap = rs.BoundedTopK(8)
    high = top[:8].copy()
    high['detailed_key'] += 100
    for part in (top, high, top):
        heap.offer_records(part)
    require(heap.finalize().tobytes() == high.tobytes(), 'Skewed group')
    for name in ('survivors.bin', 'top1pct.bin'):
        scan = root/name.split('.')[0]
        original = rs.atomic_write_array
        def crash(path, data):
            original(path, data)
            if path.name == name and (name == 'top1pct.bin' or path.parent.name == 'group_0001'):
                raise InterruptedError()
        with patch.object(rs, 'atomic_write_array', crash):
            refused(lambda: inv.build_inventory(scan, synthetic, **opts), InterruptedError)
        resumed = inv.build_inventory(scan, synthetic, **opts)
        inv.verify_inventory(scan)
        require(resumed['top1pct_sha256'] == full['top1pct_sha256'] and
                0 in resumed['skipped_verified_groups'], 'Restart drift')
        for g in range(2):
            for f in ('survivors.bin','prelim.bin'):
                require(sha(rs.group_dir(clean,g)/f) == sha(rs.group_dir(scan,g)/f), 'Group drift')
    (rs.group_dir(clean,0)/'group_manifest.json').write_text('{}')
    refused(lambda: inv.verify_inventory(clean), inv.InventoryError)
    print('Synthetic checks passed', flush=True)


if __name__ == '__main__':
    root = Path(sys.argv[1])
    require(root == job.HOME/'lower10-fixtures', 'Wrong fixture directory')
    identity = job.preflight(root)
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        check(Path(tmp))
    reports = audit.references(job.BENCH)
    print('Reference 10% recovery', [(r['baseline_recall'],r['baseline_ten']) for r in reports])
    batch.write(root/'qualified.json', dict(identity=identity, references=reports, at=audit.now()))
