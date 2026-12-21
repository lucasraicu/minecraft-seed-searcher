"""Streamed reversible ranked inventory builder, verification, reject audit and reranking."""
import hashlib
import json
import math
import random
import time
from pathlib import Path

import numpy as np

from . import policy as P, rank_storage as RS, runs, sampling as S

INVENTORY_SCHEMA = 'ranked-inventory-v1'
DEFAULT_KEY = 267020261220
REF_BLOCK_1 = (0, 1 << 23)
REF_BLOCK_2 = (1 << 23, 1 << 24)
PILOT_SCAN_START = 1 << 24
DEFAULT_BLOCK_SIZE = 1 << 23
DEFAULT_GROUP_SIZE = 1 << 24


class InventoryError(RuntimeError):
    pass


def check_ranked_root(root):
    """Ensure ranked inventory storage is absolute, symlink-free, and outside checkouts, source/ and runs/."""
    root = Path(root)
    if root.is_symlink():
        raise InventoryError('Ranked root must not be a symlink')
    resolved = root.resolve()
    if not root.is_absolute() or resolved != root.absolute():
        raise InventoryError('Ranked root must be absolute and free of symlink components')
    if any((p / '.git').exists() for p in (resolved, *resolved.parents)):
        raise InventoryError('Ranked root must be outside Git checkouts')
    for p in runs.PROTECTED:
        if resolved == p or resolved.is_relative_to(p) or p.is_relative_to(resolved):
            raise InventoryError(f'Ranked root {resolved} overlaps protected checkout {p}')
    if resolved.is_relative_to(runs.ROOT):
        raise InventoryError('Ranked root must be outside the source tree')
    runs_root = runs.RUNS_ROOT.resolve()
    if resolved == runs_root or resolved.is_relative_to(runs_root) or runs_root.is_relative_to(resolved):
        raise InventoryError('Ranked root must be outside runs/')
    return resolved


def _invoke_score(score_fn, ids, *, detailed, threads, origin, variant, diagnostics):
    if not callable(score_fn):
        raise InventoryError('score_fn must be callable')
    res = score_fn(ids, detailed=detailed, threads=threads, origin=origin, variant=variant, diagnostics=diagnostics)
    if isinstance(res, tuple):
        if len(res) != 2:
            raise InventoryError('score_fn tuple return must be (keys, diagnostics)')
        keys, diag = res
    else:
        keys, diag = res, None
    keys_arr = np.asarray(keys)
    if keys_arr.dtype != np.int32 or keys_arr.ndim != 1 or keys_arr.shape != (len(ids),):
        raise InventoryError(f'score_fn must return 1D int32 array of length {len(ids)}, got {keys_arr.dtype} {keys_arr.shape}')
    return keys_arr, diag


def _diag_entry(diag, idx):
    if diag is None:
        return {}
    if isinstance(diag, list):
        return diag[idx] if idx < len(diag) else {}
    if isinstance(diag, dict):
        return {k: (v[idx] if hasattr(v, '__getitem__') and not isinstance(v, (str, bytes)) else v)
                for k, v in diag.items()}
    return {}


def _build_top_record(low32, detailed_key, prelim_key, scan_index, d):
    return RS.pack_top_record(
        low32=int(low32),
        detailed_key=int(detailed_key),
        prelim_key=int(prelim_key),
        peak_log_q=d.get('peak_log_q'),
        stronghold_term_q=d.get('stronghold_term_q'),
        nether_term_q=d.get('nether_term_q'),
        village_sim_term_q=d.get('village_sim_term_q'),
        center_x=d.get('center_x', 0),
        center_z=d.get('center_z', 0),
        feasible_centers=d.get('feasible_centers', 0 if int(detailed_key) == RS.INT32_MIN else 1),
        effective_centers=d.get('effective_centers'),
        center_counts=d.get('center_counts'),
        basement_eligible=d.get('basement_eligible'),
        stronghold_count=d.get('stronghold_count'),
        weighted_counts=d.get('weighted_counts'),
        flags=d.get('flags', 0),
        scan_index=int(scan_index),
    )


def _build_feature_record(d, feasible_default=None):
    return RS.pack_feature_record(
        weighted_counts=d.get('weighted_counts'),
        stronghold_term=d.get('stronghold_term'),
        nether_term=d.get('nether_term'),
        feasible_centers=d.get('feasible_centers', feasible_default),
        effective_centers=d.get('effective_centers'),
        flags=d.get('flags', 0),
    )


def _manifest_payload(*, scan_id, key, start, count, block_size, group_size, pass_fraction, top_fraction,
                      variant, origin, include_features, quantizer, formula_digest, source_digest,
                      lookup_digest, exclusions_digest, exclusions_count):
    return {
        'schema': INVENTORY_SCHEMA,
        'scan_id': scan_id,
        'order': 'permutation',
        'permutation_version': S.PERMUTATION,
        'key': str(int(key)),
        'start': int(start),
        'end': int(start + count),
        'count': int(count),
        'block_size': int(block_size),
        'group_size': int(group_size),
        'blocks_per_group': int(group_size // block_size),
        'pass_fraction': float(pass_fraction),
        'top_fraction': float(top_fraction),
        'variant': variant,
        'origin': int(origin),
        'grid': {'n': 31, 'step': 64, 'origin': int(origin)},
        'include_features': bool(include_features),
        'quantizer': quantizer.to_dict(),
        'tie_rule': 'descending-int32-key-ascending-low32',
        'byte_order': 'little',
        'formula_digest': formula_digest,
        'source_digest': source_digest,
        'lookup_digest': lookup_digest,
        'exclusions_digest': exclusions_digest,
        'exclusions_count': int(exclusions_count),
    }


def build_inventory(
    scan_dir,
    score_fn,
    *,
    scan_id='ranked-scan',
    start=0,
    count=DEFAULT_GROUP_SIZE,
    key=DEFAULT_KEY,
    block_size=DEFAULT_BLOCK_SIZE,
    group_size=DEFAULT_GROUP_SIZE,
    pass_fraction=0.05,
    top_fraction=0.01,
    variant='base',
    origin=-976,
    threads=1,
    include_features=False,
    excluded=(),
    quantizer=None,
    formula_digest='v1',
    source_digest='v1',
    lookup_digest='v1',
    check_space=True,
    hook=None,
    stop=lambda: False,
):
    """Build or resume a durable, checksummed ranked inventory using injected `score_fn`.

    Does not touch `runs/`. Skips already verified groups and rebuilds partial or corrupt ones.
    """
    scan_dir = Path(scan_dir)
    check_ranked_root(scan_dir)
    if type(start) is not int or type(count) is not int or start < 0 or count <= 0 or start + count > (1 << 32):
        raise InventoryError('Scan range [start, start + count) must lie inside [0, 2^32]')
    if type(block_size) is not int or type(group_size) is not int or block_size <= 0 or group_size < block_size:
        raise InventoryError('block_size and group_size must be positive with group_size >= block_size')
    if group_size % block_size != 0 or count % block_size != 0:
        raise InventoryError('group_size and count must be multiples of block_size')
    if not (0.0 < pass_fraction <= 1.0 and 0.0 < top_fraction <= 1.0):
        raise InventoryError('pass_fraction and top_fraction must lie in (0, 1]')
    if not callable(stop):
        raise InventoryError('stop must be callable')
    hook = hook or (lambda name, idx: None)
    quantizer = quantizer or RS.MonotoneQuantizer()

    excluded_sorted = sorted({int(x) & S.M32 for x in excluded})
    excl_digest = P.digest(excluded_sorted)
    manifest = _manifest_payload(
        scan_id=scan_id, key=key, start=start, count=count, block_size=block_size, group_size=group_size,
        pass_fraction=pass_fraction, top_fraction=top_fraction, variant=variant, origin=origin,
        include_features=include_features, quantizer=quantizer, formula_digest=formula_digest,
        source_digest=source_digest, lookup_digest=lookup_digest, exclusions_digest=excl_digest,
        exclusions_count=len(excluded_sorted),
    )
    manifest['identity_digest'] = P.digest(manifest)

    manifest_path = scan_dir / 'scan_manifest.json'
    if manifest_path.exists():
        existing = json.loads(manifest_path.read_text())
        if existing.get('identity_digest') != manifest['identity_digest'] or P.canonical(existing) != P.canonical(manifest):
            raise InventoryError('Existing scan_manifest.json differs from requested configuration')
    else:
        if check_space:
            need = RS.estimate_storage_bytes(count, pass_fraction=pass_fraction, top_fraction=top_fraction,
                                             include_features=include_features)
            RS.check_disk_space(scan_dir.parent, need)
        scan_dir.mkdir(parents=True, exist_ok=True)
        runs.atomic_write(scan_dir / 'exclusions.json', P.canonical(excluded_sorted) + '\n')
        runs.atomic_write(manifest_path, P.canonical(manifest) + '\n')

    n_groups = math.ceil(count / group_size)
    global_top_k = max(1, math.ceil(count * top_fraction))
    global_heap = RS.BoundedTopK(global_top_k)
    prior_top = scan_dir / 'top1pct.bin'
    prior_sha = RS.sha256_file(prior_top) if prior_top.is_file() else None
    prior_rows = None

    timing = {'pass1_seconds': 0.0, 'selection_seconds': 0.0, 'pass2_seconds': 0.0, 'write_seconds': 0.0}
    rebuilt_groups, skipped_groups = [], []

    for g_idx in range(n_groups):
        if stop():
            raise InventoryError(f'Inventory build stopped before group {g_idx}')
        g_start = start + g_idx * group_size
        g_end = min(start + count, g_start + group_size)
        g_len = g_end - g_start

        ok, group = RS.verify_group(scan_dir, g_idx, expected_len=g_len, expect_features=include_features)
        if ok and group.get('identity_digest') == manifest['identity_digest']:
            if 'global_top_sha256' not in group:
                top_arr = RS.read_array(RS.group_dir(scan_dir, g_idx) / 'top_candidates.bin', RS.TOP_RECORD_DTYPE)
            elif group['global_top_sha256'] == prior_sha and prior_sha:
                if prior_rows is None:
                    prior_rows = RS.read_array(prior_top, RS.TOP_RECORD_DTYPE)
                ix = prior_rows['scan_index']
                top_arr = prior_rows[(ix >= g_start) & (ix < g_end)]
            else:
                top_arr = None
            if top_arr is not None:
                skipped_groups.append(g_idx)
                global_heap.offer_records(top_arr)
                continue

        rebuilt_groups.append(g_idx)
        prelim_parts, surv_parts, feat_parts = [], [], []
        group_top_k = global_top_k
        group_heap = RS.BoundedTopK(group_top_k)
        block_meta = []

        for blk_start in range(g_start, g_end, block_size):
            if stop():
                raise InventoryError(f'Inventory build stopped at block {blk_start}')
            blk_end = min(g_end, blk_start + block_size)
            blk_len = blk_end - blk_start
            lows = S.low32_range('permutation', blk_start, blk_end, key)

            t0 = time.monotonic()
            prelim_keys, diag1 = _invoke_score(
                score_fn, lows, detailed=False, threads=threads, origin=origin, variant=variant,
                diagnostics=include_features,
            )
            t1 = time.monotonic()
            timing['pass1_seconds'] += t1 - t0

            codes = quantizer.encode(prelim_keys)
            prelim_parts.append(codes)
            if include_features:
                feats = np.empty(blk_len, dtype=RS.FEATURE_RECORD_DTYPE)
                for i in range(blk_len):
                    d = _diag_entry(diag1, i)
                    f_def = 0 if int(prelim_keys[i]) == RS.INT32_MIN else None
                    feats[i] = _build_feature_record(d, feasible_default=f_def)
                feat_parts.append(feats)

            keep_n = max(1, math.ceil(blk_len * pass_fraction))
            sel_idx, sel_info = RS.select_original_keys(lows, prelim_keys, keep_n)
            t2 = time.monotonic()
            timing['selection_seconds'] += t2 - t1

            surv_lows = lows[sel_idx]
            surv_prelim = prelim_keys[sel_idx]
            surv_scan_idx = blk_start + sel_idx

            if len(surv_lows):
                det_keys, diag2 = _invoke_score(
                    score_fn, surv_lows, detailed=True, threads=threads, origin=origin, variant=variant,
                    diagnostics=True,
                )
            else:
                det_keys = np.empty(0, dtype=np.int32)
                diag2 = None
            t3 = time.monotonic()
            timing['pass2_seconds'] += t3 - t2

            surv_arr = np.empty(len(surv_lows), dtype=RS.SURVIVOR_DTYPE)
            surv_arr['low32'] = surv_lows
            surv_arr['detailed_key'] = det_keys
            surv_parts.append(surv_arr)

            idx, _ = RS.select_original_keys(surv_lows, det_keys, group_top_k)
            if isinstance(diag2, dict) and 'best_center' in diag2:
                selected = {k: v[idx] for k, v in diag2.items() if isinstance(v, np.ndarray)}
                records = RS.native_records(surv_lows[idx], det_keys[idx], surv_prelim[idx],
                                            surv_scan_idx[idx], selected, origin)
            else:
                records = [_build_top_record(surv_lows[i], det_keys[i], surv_prelim[i],
                                             surv_scan_idx[i], _diag_entry(diag2, i)) for i in idx]
            group_heap.offer_records(records)
            order = np.lexsort((surv_lows, ~det_keys))
            surv_parts[-1] = surv_arr[order]
            block_meta.append({
                'start_idx': int(blk_start),
                'end_idx': int(blk_end),
                'count': int(blk_len),
                'pass1_feasible': int(sel_info['feasible_count']),
                'survivors': int(len(surv_lows)),
                'pass1_shortfall': int(sel_info['shortfall']),
                'boundary_prelim_key': sel_info['boundary_key'],
                'shortlist_digest': hashlib.sha256(surv_parts[-1].tobytes()).hexdigest(),
            })

        hook('before_group_write', g_idx)
        tw0 = time.monotonic()
        prelim_all = np.concatenate(prelim_parts)
        surv_all = np.concatenate(surv_parts) if surv_parts else np.empty(0, dtype=RS.SURVIVOR_DTYPE)
        top_group = group_heap.finalize()
        feat_all = np.concatenate(feat_parts) if include_features else None
        RS.write_group(scan_dir, g_idx, prelim_codes=prelim_all, survivors=surv_all,
                       top_records=top_group, block_meta=block_meta, features=feat_all,
                       identity_digest=manifest['identity_digest'])
        timing['write_seconds'] += time.monotonic() - tw0
        global_heap.offer_records(top_group)
        hook('after_group', g_idx)

    hook('before_global_finalize', n_groups)
    tw0 = time.monotonic()
    global_top = global_heap.finalize()
    top_path = scan_dir / 'top1pct.bin'
    RS.atomic_write_array(top_path, global_top)
    top_manifest = {
        'schema': INVENTORY_SCHEMA,
        'identity_digest': manifest['identity_digest'],
        'count': int(len(global_top)),
        'target_k': int(global_top_k),
        'sha256': RS.sha256_file(top_path),
        'size': int(top_path.stat().st_size),
    }
    runs.atomic_write(scan_dir / 'top1pct_manifest.json', P.canonical(top_manifest) + '\n')

    # Reclaim only our own temporary survivor summaries after durable global publication.
    # The old or new manifest is independently usable at every interruption point.
    if RS.sha256_file(top_path) != top_manifest['sha256']:
        raise InventoryError('Unstable global top file')
    for i in range(n_groups):
        gdir = RS.group_dir(scan_dir, i)
        path = gdir / 'group_manifest.json'
        group = json.loads(path.read_text())
        scratch = group['files'].pop('top_candidates.bin', None)
        if scratch is None:
            if group.get('global_top_sha256') != top_manifest['sha256']:
                raise InventoryError('Rebuilt global selection differs from prior verified groups')
            continue
        group['global_top_sha256'] = top_manifest['sha256']
        group['digest'] = P.digest({k: v for k, v in group.items() if k != 'digest'})
        runs.atomic_write(path, P.canonical(group) + '\n')
        tmp = gdir / 'top_candidates.bin'
        if not tmp.is_symlink() and RS.sha256_file(tmp) == scratch['sha256']:
            tmp.unlink()
    complete = {
        'schema': INVENTORY_SCHEMA,
        'status': 'complete',
        'identity_digest': manifest['identity_digest'],
        'groups': n_groups,
        'total_families': count,
        'rebuilt_groups': rebuilt_groups,
        'skipped_verified_groups': skipped_groups,
        'top1pct_count': int(len(global_top)),
        'top1pct_sha256': top_manifest['sha256'],
        'timing': timing,
    }
    runs.atomic_write(scan_dir / 'complete.json', P.canonical(complete) + '\n')
    timing['write_seconds'] += time.monotonic() - tw0
    return complete


def verify_inventory(scan_dir):
    """Verify scan_manifest, exclusions, every group's checksums/coverage and global top1pct.bin."""
    scan_dir = Path(scan_dir)
    manifest = json.loads((scan_dir / 'scan_manifest.json').read_text())
    if manifest.get('schema') != INVENTORY_SCHEMA:
        raise InventoryError('Invalid scan_manifest schema')
    expected_id = P.digest({k: v for k, v in manifest.items() if k != 'identity_digest'})
    if manifest.get('identity_digest') != expected_id:
        raise InventoryError('scan_manifest identity_digest mismatch')
    excl = json.loads((scan_dir / 'exclusions.json').read_text())
    if P.digest(excl) != manifest['exclusions_digest'] or len(excl) != manifest['exclusions_count']:
        raise InventoryError('exclusions.json disagrees with scan_manifest')

    n_groups = math.ceil(manifest['count'] / manifest['group_size'])
    global_top_k = max(1, math.ceil(manifest['count'] * manifest['top_fraction']))
    top_sha = RS.sha256_file(scan_dir / 'top1pct.bin')
    # The detailed survivor files are an independent oracle for global membership.
    best = np.empty(0, dtype=RS.SURVIVOR_DTYPE)
    pending = []
    pending_count = 0

    cursor = manifest['start']
    total_survivors = 0
    for g_idx in range(n_groups):
        g_start = manifest['start'] + g_idx * manifest['group_size']
        g_end = min(manifest['end'], g_start + manifest['group_size'])
        ok, g_man = RS.verify_group(scan_dir, g_idx, expected_len=g_end - g_start,
                                    expect_features=manifest['include_features'])
        if not ok:
            raise InventoryError(f'Group {g_idx} failed verification: {g_man}')
        for blk in g_man['blocks']:
            if blk['start_idx'] != cursor or blk['end_idx'] <= blk['start_idx']:
                raise InventoryError(f'Non-contiguous block coverage at group {g_idx}')
            cursor = blk['end_idx']
            total_survivors += blk['survivors']
        if g_man.get('identity_digest') != expected_id or g_man.get('global_top_sha256') != top_sha:
            raise InventoryError('Group belongs to another selection')
        rows = RS.read_array(RS.group_dir(scan_dir, g_idx) / 'survivors.bin', RS.SURVIVOR_DTYPE)
        pending.append(rows)
        pending_count += len(rows)
        if pending_count >= global_top_k or g_idx + 1 == n_groups:
            candidates = np.concatenate([best, *pending])
            indices, _ = RS.select_original_keys(candidates['low32'], candidates['detailed_key'], global_top_k)
            best = candidates[indices]
            pending, pending_count = [], 0

    if cursor != manifest['end']:
        raise InventoryError(f'Inventory coverage ended at {cursor}, expected {manifest["end"]}')

    top_manifest = json.loads((scan_dir / 'top1pct_manifest.json').read_text())
    top_path = scan_dir / 'top1pct.bin'
    if top_manifest.get('identity_digest') != manifest['identity_digest'] or \
            RS.sha256_file(top_path) != top_manifest.get('sha256'):
        raise InventoryError('top1pct.bin checksum or identity mismatch')
    stored_top = RS.read_array(top_path, RS.TOP_RECORD_DTYPE)
    if any(not np.array_equal(stored_top[k], best[k]) for k in RS.SURVIVOR_DTYPE.names):
        raise InventoryError('Global top order differs from verified survivor keys')
    complete = json.loads((scan_dir / 'complete.json').read_text())
    if complete.get('status') != 'complete' or complete.get('identity_digest') != manifest['identity_digest'] or \
            complete.get('top1pct_sha256') != top_manifest['sha256']:
        raise InventoryError('complete.json disagrees with verified state')
    return {
        'verified': True,
        'identity_digest': manifest['identity_digest'],
        'groups': n_groups,
        'total_families': manifest['count'],
        'total_survivors': total_survivors,
        'top1pct_count': int(len(stored_top)),
    }


def load_all_survivors(scan_dir):
    """Read and concatenate all verified group survivors in scan group order."""
    scan_dir = Path(scan_dir)
    manifest = json.loads((scan_dir / 'scan_manifest.json').read_text())
    n_groups = math.ceil(manifest['count'] / manifest['group_size'])
    parts = [RS.read_array(RS.group_dir(scan_dir, g) / 'survivors.bin', RS.SURVIVOR_DTYPE) for g in range(n_groups)]
    return np.concatenate(parts) if parts else np.empty(0, dtype=RS.SURVIVOR_DTYPE)


def load_top_records(scan_dir):
    return RS.read_array(Path(scan_dir) / 'top1pct.bin', RS.TOP_RECORD_DTYPE)


def reconstruct_block_ids(scan_dir, block_idx):
    """Reconstruct exact lower-32 IDs of block `block_idx` from the frozen scan_manifest."""
    manifest = json.loads((Path(scan_dir) / 'scan_manifest.json').read_text())
    blk_size = manifest['block_size']
    a = manifest['start'] + block_idx * blk_size
    b = min(manifest['end'], a + blk_size)
    if a >= manifest['end']:
        raise InventoryError(f'Block {block_idx} outside scan range')
    return S.low32_range(manifest['order'], a, b, int(manifest['key']))


def audit_rejects(scan_dir, score_fn, *, sample_count=100_000, sample_seed=267006, threshold_key,
                  threads=1, variant=None, origin=None):
    """Phase 6 bounded audit: uniformly sample pass-1 rejects without replacement and score in detailed mode."""
    scan_dir = Path(scan_dir)
    manifest = json.loads((scan_dir / 'scan_manifest.json').read_text())
    variant = variant or manifest['variant']
    origin = manifest['origin'] if origin is None else origin
    key = int(manifest['key'])
    n_groups = math.ceil(manifest['count'] / manifest['group_size'])

    verified = verify_inventory(scan_dir)
    population = manifest['count'] - verified['total_survivors']
    if not 0 < sample_count <= min(100_000, population):
        raise InventoryError('Invalid or excessive reject sample')
    # Draw ordinals once. Only one file group and the 100k selected IDs are materialized.
    wanted = np.asarray(sorted(random.Random(sample_seed).sample(range(population), sample_count)),
                        dtype=np.int64)
    sampled = np.empty(sample_count, dtype=np.uint32)
    cursor = 0
    for g_idx in range(n_groups):
        g_start = manifest['start'] + g_idx * manifest['group_size']
        g_end = min(manifest['end'], g_start + manifest['group_size'])
        lows = S.low32_range(manifest['order'], g_start, g_end, key)
        surv = RS.read_array(RS.group_dir(scan_dir, g_idx) / 'survivors.bin', RS.SURVIVOR_DTYPE)
        rejects = lows[~np.isin(lows, surv['low32'], assume_unique=True, kind='sort')]
        a, b = np.searchsorted(wanted, [cursor, cursor + len(rejects)])
        sampled[a:b] = rejects[wanted[a:b] - cursor]
        cursor += len(rejects)
    if cursor != population:
        raise InventoryError('Reject coverage drift')
    det_keys, _ = _invoke_score(score_fn, sampled, detailed=True, threads=threads, origin=origin,
                                variant=variant, diagnostics=False)
    exceed = int(np.count_nonzero((det_keys > RS.INT32_MIN) & (det_keys >= int(threshold_key))))
    upper_95 = (-math.log(0.05) / sample_count) if exceed == 0 else min(1.0, (exceed + 1.96 * math.sqrt(exceed + 1)) / sample_count)
    return {
        'reject_pool_size': population,
        'sampled': sample_count,
        'threshold_key': int(threshold_key),
        'exceedances': exceed,
        'one_sided_95_upper_miss_fraction': upper_95,
    }


def rerank_from_inventory(scan_dir, new_score_fn, *, keep_count=256, rescore_budget=None,
                          strategy='top1pct_rescore', variant='base', origin=-976, threads=1):
    """Compare unchanged order vs old-top-1% rescoring vs cutoff-bin/feature-guided regeneration."""
    scan_dir = Path(scan_dir)
    manifest = json.loads((scan_dir / 'scan_manifest.json').read_text())
    if rescore_budget is None:
        rescore_budget = max(keep_count, math.ceil(manifest['count'] * manifest['top_fraction']))

    if strategy == 'unchanged':
        surv = load_all_survivors(scan_dir)
        idx, _ = RS.select_original_keys(surv['low32'], surv['detailed_key'], keep_count)
        return surv['low32'][idx].tolist(), {'strategy': strategy, 'regenerated': 0}

    if strategy == 'top1pct_rescore':
        top = load_top_records(scan_dir)
        cand_ids = top['low32'][:min(len(top), rescore_budget)]
        if len(cand_ids) < rescore_budget:
            surv = load_all_survivors(scan_dir)
            idx, _ = RS.select_original_keys(surv['low32'], surv['detailed_key'], rescore_budget)
            cand_ids = surv['low32'][idx]
        new_keys, _ = _invoke_score(new_score_fn, cand_ids, detailed=True, threads=threads, origin=origin,
                                    variant=variant, diagnostics=False)
        idx, info = RS.select_original_keys(cand_ids, new_keys, keep_count)
        return cand_ids[idx].tolist(), {'strategy': strategy, 'regenerated': int(len(cand_ids)), **info}

    if strategy == 'quantized_bin_rescore':
        n_groups = math.ceil(manifest['count'] / manifest['group_size'])
        all_ids = np.concatenate([
            S.low32_range(manifest['order'], manifest['start'] + g * manifest['group_size'],
                          min(manifest['end'], manifest['start'] + (g + 1) * manifest['group_size']),
                          int(manifest['key']))
            for g in range(n_groups)
        ])
        all_codes = np.concatenate([
            RS.read_array(RS.group_dir(scan_dir, g) / 'prelim.bin', '<u2') for g in range(n_groups)
        ])
        picked_idx, info = RS.select_from_quantized_bin(
            all_ids, all_codes, rescore_budget, new_score_fn,
            detailed=True, variant=variant, origin=origin, threads=threads,
        )
        cand_ids = all_ids[picked_idx]
        new_keys, _ = _invoke_score(new_score_fn, cand_ids, detailed=True, threads=threads, origin=origin,
                                    variant=variant, diagnostics=False)
        idx, sel_info = RS.select_original_keys(cand_ids, new_keys, keep_count)
        return cand_ids[idx].tolist(), {'strategy': strategy, 'bin_regenerated': info['regenerated'],
                                        'total_rescored': int(len(cand_ids)), **sel_info}

    raise InventoryError(f'Unknown reranking strategy {strategy!r}')
