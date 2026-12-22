"""Independent shortlist, group and exposure checks for the lower-only operator."""
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
import collections
import csv
import gzip
import heapq
import hashlib
import io
import json
import sys

import numpy as np

from seed_search.clustering import (batch, campaign, policy, rank_inventory as inv,
                                    rank_storage as rs, release, runs, sampling)
from seed_search.clustering.release import require, sha

sys.path.insert(0, str(runs.ROOT / 'scripts'))
import rank_recall as recall

N, KEY = recall.BLOCK, recall.KEY
COUNT, GROUPS, KEEP, TOP, RESERVE = 2**32, 256, (N+9)//10, 4096, 65536
REF = ('4070bb4ef83cd458abf8e5929e597cb2fdf075d02b849707b19abb0bd7908237',
       'b536eec304a87044a3ca8dbeb8c52496eb02299b20a4a4e35e6e03f4f9dcf2d2')
INPUT = ('655a54574fa49cb29f257ac4ce0a2fca60b8d1ab872cdedd964ae39f1bf4c1f0',
         '38535c54cd4a9b8b58afa3cf4d7e9afd3f1d27fd3c98929b1601da89ece6f923')


def read(path):
    require(not path.is_symlink(), 'Unexpected symlink')
    return json.loads(path.read_bytes())


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def references(bench, group=None):
    """Use archival raw arrays. If available, check every first-group ID and key."""
    if group is not None:
        rows = rs.read_array(group/'survivors.bin', rs.SURVIVOR_DTYPE)
        codes = rs.read_array(group/'prelim.bin', '<u2')
    reports = []
    for i in range(2):
        path = bench/f'reference-{i+1}.npz'
        require(sha(path) == REF[i], 'Archived score drift')
        ids = recall.reference_ids(i+1)
        require(recall.digest(ids) == INPUT[i], 'Reference ID drift')
        with np.load(path, allow_pickle=False) as archive:
            cheap = archive['cheap']
            detail = {k: archive[k] for k in ('base', *recall.CHANGES)}
        if group is None:
            passed = recall.top(ids, cheap, KEEP)
            order = passed[recall.top(ids[passed], detail['base'][passed], KEEP)]
            lows, keys = ids[order], detail['base'][order]
        else:
            part = rows[i*KEEP:(i+1)*KEEP]
            lows, keys = part['low32'], part['detailed_key']
            require(np.array_equal(codes[i*N:(i+1)*N], rs.MonotoneQuantizer().encode(cheap)),
                    'First-group preliminary code drift')
        report = recall.compare(ids, cheap, detail, 10, lows, keys)
        require(report['baseline_recall'] >= 244 and report['baseline_ten'] == 10,
                'Reference recall gate failed')
        reports.append(report)
    return reports


def check_group(scan, index, digest, *, block=N, keep=KEEP):
    ok, info = rs.verify_group(scan, index, expected_len=2*block)
    require(ok, f'Unverified group {index}: {info}' if not ok else '')
    require(info['identity_digest'] == digest and info['group_idx'] == index and
            info['status'] == 'complete' and len(info['blocks']) == 2, 'Wrong group identity')
    path = rs.group_dir(scan, index)
    require((path/'prelim.bin').stat().st_size == 4*block, 'Bad preliminary array')
    rows = rs.read_array(path/'survivors.bin', rs.SURVIVOR_DTYPE)
    for j, meta in enumerate(info['blocks']):
        start = (2*index+j)*block
        require((meta['start_idx'], meta['end_idx'], meta['count'], meta['survivors'],
                 meta['pass1_shortfall']) == (start, start+block, block, keep, 0),
                'Block coverage or retention mismatch')
        a = rows[j*keep:(j+1)*keep]
        ids, keys = a['low32'], a['detailed_key']
        require(np.all((keys[:-1] > keys[1:]) |
                       ((keys[:-1] == keys[1:]) & (ids[:-1] < ids[1:]))), 'Survivor order drift')
        # Disjoint permutation intervals plus distinct IDs within each prove global uniqueness.
        ordered = np.sort(ids)
        domain = sampling.low32_range('permutation', start, start+block, KEY)
        domain.sort()
        require(len(ordered) == keep and np.all(ordered[1:] != ordered[:-1]) and
                np.isin(ordered, domain, assume_unique=True, kind='sort').all(),
                'Foreign or repeated survivor')
    return info


def merge(scan, groups, size):
    """Independent k-way merge of the per-block sorted lists, including unsigned ties."""
    parts = []
    queue = []

    def push(i, j):
        if j < len(parts[i]):
            r = parts[i][j]
            if int(r['detailed_key']) > rs.INT32_MIN:
                heapq.heappush(queue, (-int(r['detailed_key']), int(r['low32']), i, j))

    for g in range(groups):
        folder = rs.group_dir(scan, g)
        rows = np.memmap(folder/'survivors.bin', mode='r', dtype=rs.SURVIVOR_DTYPE)
        offset = 0
        for b in read(folder/'group_manifest.json')['blocks']:
            parts.append(rows[offset:offset+b['survivors']])
            offset += b['survivors']
            push(len(parts)-1, 0)
    top = inv.load_top_records(scan)
    require(len(top) == size and len(np.unique(top['low32'])) == size, 'Bad summary count')
    for r in top:
        key, low, i, j = heapq.heappop(queue)
        require((-key, low) == (int(r['detailed_key']), int(r['low32'])), 'Merge mismatch')
        push(i, j+1)
    return top


def replay(top, score):
    ids = top['low32'].copy()
    require(np.array_equal(ids, sampling.low32_at('permutation', top['scan_index'], KEY)),
            'Incorrect scan indices')
    keys, diag = score(ids, detailed=True, threads=48, diagnostics=True)
    records = rs.native_records(ids, keys, top['prelim_key'], top['scan_index'], diag, -976)
    require(records.tobytes() == top.tobytes(), 'Finalist score or diagnostics mismatch')
    return dict(count=len(ids), cutoff=int(keys[-1]), digest=recall.digest(ids))


def history(ids):
    """Read-only snapshot. Permutation history still requires a range-specific check."""
    found = collections.defaultdict(list)
    with gzip.open(release.EVIDENCE/'exposure.json.gz') as f:
        archive = json.load(f)
    reserved = set(archive['excluded'])
    sources = {}
    root = runs.RUNS_ROOT
    require(not runs.lock_held(root), 'Registry writer active')
    directories = sorted(root.iterdir())
    for path in directories:
        if path.name.startswith('.') or not path.is_dir():
            continue
        require(not path.is_symlink(), 'Symlinked campaign')
        _, info = runs.open_run(path.name, root=root)
        if info['kind'] != 'campaign' or info['fixture']:
            continue
        require(info['preset'] in batch.LIVE_PRESETS and not runs.lock_held(path), 'Check campaign')
        with closing(campaign.connect(path/'campaign.sqlite', readonly=True)) as db:
            db.execute('BEGIN')
            meta = campaign.meta(db)
            ident = json.loads(meta['identity'])
            require(policy.digest(ident) == info['identity_digest'], 'Campaign drift')
            sources[path.name] = info['identity_digest']
            for low, rnd, cursor in db.execute('SELECT u.low32,c.round,c.cursor FROM units u '
                                               'LEFT JOIN coverage c ON c.pos=u.pos ORDER BY u.pos,c.round'):
                if low in ids:
                    found[low].append(dict(campaign=path.name, round=rnd, cursor=cursor,
                                           start=ident['rounds'][rnd-1][1] if rnd else None))
        require(not runs.lock_held(path), 'Campaign changed during snapshot')
    require(directories == sorted(root.iterdir()) and not runs.lock_held(root), 'Registry changed')
    return reserved, found, dict(at=now(), campaigns=sources,
                                 archived_permutation_intervals=len(archive['permutations']),
                                 range_check_required=True)


def export(root, top, size=TOP):
    finalists = top[:size]
    reserved, found, snapshot = history(set(map(int, finalists['low32'])))
    records = []
    for i, item in enumerate(finalists):
        r = rs.unpack_top_record(item)
        low = r['low32']
        records.append(dict(rank=i+1, model='ranked-v1', **r, prior_campaigns=found.get(low, []),
                            archived_exclusion=low in reserved, reserved=low in reserved or low in found,
                            range_check_required=True))
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=list(records[0]))
    writer.writeheader()
    for r in records:
        writer.writerow({k: json.dumps(v, separators=(',', ':')) if isinstance(v, list) else v
                         for k, v in r.items()})
    runs.atomic_write(root/'top4096.csv', out.getvalue())
    batch.write(root/'top4096.json', records)
    batch.write(root/'history.json', snapshot)
    rs.atomic_write_array(root/'top65536.bin', top)
    parsed = list(csv.DictReader((root/'top4096.csv').open()))
    require([int(r['low32']) for r in parsed] == list(map(int, finalists['low32'])) and
            read(root/'top4096.json') == records and sha(root/'top65536.bin') ==
            hashlib.sha256(top.tobytes()).hexdigest(), 'Export drift')
