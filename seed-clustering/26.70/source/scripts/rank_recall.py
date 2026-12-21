"""Independent reference-block audit. Inputs are signed, uncompressed keys in scan order.

The timed pipeline must have finished persistence before this audit runs. This
module never schedules upper halves, changes inventory, or picks a new model.
"""
import hashlib

import numpy as np

from seed_search.clustering import sampling

BLOCK = 1 << 23
KEY = 267020261220
CHANGES = ('A', 'B', 'C')


def reference_ids(block):
    if block not in (1, 2):
        raise ValueError('Only the two frozen reference blocks are supported')
    return sampling.low32_range('permutation', (block - 1) * BLOCK, block * BLOCK, KEY)


def top(ids, keys, count):
    """Resolve every tie in the original key, including at the budget boundary."""
    if (ids.ndim != 1 or ids.dtype != np.uint32 or keys.shape != ids.shape
            or keys.dtype != np.int32 or not 0 < count <= len(ids)):
        raise ValueError('Invalid reference keys or selection size')
    cutoff = np.partition(keys, len(keys) - count)[-count]
    better = np.flatnonzero(keys > cutoff)
    equal = np.flatnonzero(keys == cutoff)
    need = count - len(better)
    if len(equal) > need:
        equal = equal[np.argpartition(ids[equal], need - 1)[:need]]
    chosen = np.concatenate((better, equal))
    # Bitwise complement reverses signed order without negating INT32_MIN.
    return chosen[np.lexsort((ids[chosen], ~keys[chosen]))]


def digest(ids):
    return hashlib.sha256(ids.astype('<u4', copy=False).tobytes()).hexdigest()


def compare(ids, cheap, detailed, fraction, stored_ids, stored_keys):
    """Independently reconstruct the timed shortlist and check every retained key."""
    if fraction not in (5, 10) or set(detailed) != {'base', *CHANGES}:
        raise ValueError('Expected both baseline and all three changes')
    if len(np.unique(ids)) != len(ids):
        raise ValueError('Duplicate lower ID')
    survivors = top(ids, cheap, (len(ids) * fraction + 99) // 100)
    base = detailed['base']
    order = survivors[top(ids[survivors], base[survivors], len(survivors))]
    if (stored_ids.dtype != np.uint32 or stored_keys.dtype != np.int32 or
            not np.array_equal(stored_ids, ids[order]) or
            not np.array_equal(stored_keys, base[order])):
        raise ValueError('Stored ranking differs from unfiltered reference')
    budget = (len(ids) + 99) // 100
    old = order[:budget]
    if budget < 256:
        raise ValueError('Insufficient reference population')
    truth = top(ids, base, 256)
    report = dict(fraction=fraction, retained=len(order), selected_digest=digest(ids[order[:256]]),
                  baseline_recall=len(set(truth) & set(order[:256])),
                  baseline_ten=len(set(truth[:10]) & set(order[:10])),
                  regeneration_budget=budget, regenerated_digest=digest(ids[old]), changes={})
    retained = np.zeros(len(ids), dtype=bool)
    retained[order] = True
    for variant in CHANGES:
        changed = detailed[variant]
        truth = top(ids, changed, 256)
        rescored = old[top(ids[old], changed[old], 256)]
        unchanged = len(set(truth) & set(old[:256]))
        matched = len(set(truth) & set(rescored))
        rejected = int((~retained[truth]).sum())
        report['changes'][variant] = dict(unchanged=unchanged, recall=matched,
            ten=len(set(truth[:10]) & set(rescored[:10])), lost_in_pass_one=rejected,
            lost_at_one_percent=256 - matched - rejected, informative=unchanged < 256,
            improved=matched > unchanged, target_digest=digest(ids[truth]))
    return report


def choose(rows):
    """Choose on block one only. Block two is a single independent confirmation."""
    if len(rows) != 2 or {r['fraction'] for r in rows} != {5, 10}:
        raise ValueError('Incomplete calibration')
    if any(r['block'] != 1 or r['inputs'] != BLOCK or not np.isfinite(r['wall_seconds'])
           or r['wall_seconds'] <= 0 for r in rows):
        raise ValueError('Invalid calibration evidence')
    eligible = [r for r in rows if r['baseline_recall'] >= 244 and
                r['wall_seconds'] <= BLOCK / 100000]
    if not eligible:
        return None
    return min(eligible, key=lambda r: (r['wall_seconds'], -r['baseline_recall'],
                                       r['fraction']))['fraction']
