"""Experimental discovery ledger, experimental-best.json builder and holdout blinding."""
from contextlib import closing
import json
from pathlib import Path

from seed_search.realm.top_tracker import Top50Tracker

from . import campaign as C, policy as P, rank_inventory as RI, runs

DISCOVERY_SCHEMA = 'experimental-best-v1'
HOLDOUT_SCHEMA = 'holdout-vault-v1'
RECORD_THRESHOLD = 766


class DiscoveryError(RuntimeError):
    pass


def _structure_highlights(record):
    anchors = record.get('anchors') or []
    if not anchors:
        return {}
    a = anchors[0]
    viable = []
    for group in ('required_structures', 'optional_structures', 'required_nether_structures'):
        for name, val in sorted((a.get(group) or {}).items()):
            if isinstance(val, dict) and val.get('predicted_viable'):
                viable.append(name)
    biomes = C.biome_evidence(a)
    return {
        'viable_structures': viable,
        'biome_ids': biomes['biome_ids'],
        'overworld_biome_ids': biomes['overworld_biome_ids'],
        'nether_biome_ids': biomes['nether_biome_ids'],
        'biome_evidence_complete': biomes['biome_evidence_complete'],
    }


def _is_historical_or_excluded(ident, allow_fixture):
    if ident.get('preset') == 'historical-siblings-v1':
        return True
    src = ident.get('source') or {}
    if src.get('historical') or ident.get('kind') == 'raw-scan':
        return True
    if ident.get('fixture') and not allow_fixture:
        return True
    return False


def collect_discoveries(campaign_entries, *, allow_fixture=False):
    """Collect every qualifying 64-bit full-seed result from fresh campaign SQLite databases.

    `campaign_entries` is an iterable of dicts or paths:
      {'path': Path, 'phase': 'phase5', 'arm': 'ranked'|'control'|..., 'dropped_positions': set|list}
    or plain Path objects.
    Excludes historical replays, raw-scan lower-half estimates, and fixtures unless `allow_fixture=True`.
    """
    by_seed = {}
    for item in campaign_entries:
        if isinstance(item, (str, Path)):
            cpath = Path(item)
            phase, arm, dropped = 'unknown', 'unknown', set()
        else:
            cpath = Path(item['path'])
            phase = item.get('phase', 'unknown')
            arm = item.get('arm', 'unknown')
            dropped = set(item.get('dropped_positions') or ())

        with closing(C.connect(cpath / 'campaign.sqlite', readonly=True)) as conn:
            m = C.meta(conn)
            ident = json.loads(m['identity'])
            if P.digest(ident) != m.get('identity_digest'):
                raise DiscoveryError(f'{cpath.name}: campaign identity digest mismatch')
            if _is_historical_or_excluded(ident, allow_fixture):
                continue

            units = {pos: low32 for pos, low32 in conn.execute('SELECT pos, low32 FROM units')}
            polished_map = {}
            for _rk, seed_str, _base_str, p_blob in conn.execute('SELECT rank, seed, baseline, record FROM polished'):
                prec = C._unpack(p_blob)
                pa = (prec.get('anchors') or [{}])[0]
                polished_map[seed_str] = {
                    'polished_score': int(pa.get('baseline_score_observed', 0)),
                    'polished_center': pa.get('evaluation_center'),
                    'polished_ranking': C.rank_of(ident['evaluator'], prec),
                }

            rows = conn.execute(
                'SELECT seed, pos, ordinal, round, score, ranking, record FROM results ORDER BY round, pos, ordinal'
            ).fetchall()
            for seed_str, pos, ordinal, rnd, score, ranking_json, rec_blob in rows:
                if seed_str != str(int(seed_str)):
                    raise DiscoveryError(f'Non-canonical signed decimal seed {seed_str!r}')
                rec = C._unpack(rec_blob)
                rk = json.loads(ranking_json)
                a0 = (rec.get('anchors') or [{}])[0]
                pol = polished_map.get(seed_str)
                occ = {
                    'campaign_id': cpath.name,
                    'identity_digest': m['identity_digest'],
                    'phase': phase,
                    'arm': arm,
                    'preset': ident.get('preset'),
                    'unit_pos': int(pos),
                    'low32': units.get(pos),
                    'ordinal': int(ordinal),
                    'round': int(rnd),
                    'dropped_family': int(pos) in dropped,
                }
                entry = by_seed.get(seed_str)
                if entry is None:
                    by_seed[seed_str] = {
                        'seed': seed_str,
                        'raw_score': int(score),
                        'raw_center': a0.get('evaluation_center'),
                        'structure_highlights': _structure_highlights(rec),
                        'raw_ranking': rk,
                        'polished_score': None if pol is None else pol['polished_score'],
                        'polished_center': None if pol is None else pol['polished_center'],
                        'polished_ranking': None if pol is None else pol['polished_ranking'],
                        'occurrences': [occ],
                        'verification_status': 'pending',
                        'verification_notes': None,
                    }
                else:
                    if occ not in entry['occurrences']:
                        entry['occurrences'].append(occ)
                    if pol is not None and entry['polished_score'] is None:
                        entry['polished_score'] = pol['polished_score']
                        entry['polished_center'] = pol['polished_center']
                        entry['polished_ranking'] = pol['polished_ranking']
    return by_seed


def rebuild_experimental_best(
    campaign_entries,
    out_path,
    *,
    prior_ledger_path=None,
    verify_fn=None,
    verify_budget=0,
    allow_fixture=False,
    top_capacity=C.POLISH_CAPACITY,
):
    """Rebuild `experimental-best.json` atomically outside `runs/`.

    Includes top `top_capacity` (100) distinct full seeds by campaign ordering PLUS every candidate
    with raw_score >= 766 or polished_score >= 766.
    Preserves prior independent verification statuses (including failed audit entries).
    """
    out_path = Path(out_path)
    RI.check_ranked_root(out_path.parent)

    prior_statuses = {}
    if prior_ledger_path is not None and Path(prior_ledger_path).is_file():
        prev = json.loads(Path(prior_ledger_path).read_text())
        for item in prev.get('records', []):
            prior_statuses[item['seed']] = (item.get('verification_status', 'pending'), item.get('verification_notes'))

    by_seed = collect_discoveries(campaign_entries, allow_fixture=allow_fixture)
    for seed_str, entry in by_seed.items():
        if seed_str in prior_statuses:
            entry['verification_status'], entry['verification_notes'] = prior_statuses[seed_str]

    tracker = Top50Tracker(capacity=top_capacity)
    for entry in by_seed.values():
        tracker.observe(entry['raw_ranking'])
    top_seeds = [r['seed'] for r in tracker.top_records()]
    top_set = set(top_seeds)

    ge766_seeds = sorted(
        (s for s, e in by_seed.items()
         if e['raw_score'] >= RECORD_THRESHOLD or (e['polished_score'] is not None and e['polished_score'] >= RECORD_THRESHOLD)),
        key=lambda s: (-max(by_seed[s]['raw_score'], by_seed[s]['polished_score'] or -1), s),
    )

    checks_used = 0
    for seed_str in ge766_seeds:
        entry = by_seed[seed_str]
        if entry['verification_status'] != 'pending':
            continue
        if verify_fn is not None and checks_used < verify_budget:
            checks_used += 1
            res = verify_fn(int(seed_str), entry)
            if isinstance(res, dict):
                ok = bool(res.get('verified'))
                note = res.get('note')
            else:
                ok = bool(res)
                note = None
            entry['verification_status'] = 'verified' if ok else 'failed'
            entry['verification_notes'] = note

    selected_order = list(top_seeds)
    for s in ge766_seeds:
        if s not in top_set:
            selected_order.append(s)

    records = []
    for idx, s in enumerate(selected_order, 1):
        e = by_seed[s]
        records.append({
            'rank': idx if s in top_set else None,
            'seed': e['seed'],
            'raw_score': e['raw_score'],
            'raw_center': e['raw_center'],
            'polished_score': e['polished_score'],
            'polished_center': e['polished_center'],
            'structure_highlights': e['structure_highlights'],
            'verification_status': e['verification_status'],
            'verification_notes': e['verification_notes'],
            'occurrences': sorted(e['occurrences'], key=lambda o: (o['campaign_id'], o['unit_pos'], o['ordinal'])),
        })

    verified_766 = [r for r in records if r['verification_status'] == 'verified'
                    and (r['raw_score'] >= RECORD_THRESHOLD or (r['polished_score'] or 0) >= RECORD_THRESHOLD)]
    pending_766 = [r for r in records if r['verification_status'] == 'pending'
                   and (r['raw_score'] >= RECORD_THRESHOLD or (r['polished_score'] or 0) >= RECORD_THRESHOLD)]
    failed_766 = [r for r in records if r['verification_status'] == 'failed'
                  and (r['raw_score'] >= RECORD_THRESHOLD or (r['polished_score'] or 0) >= RECORD_THRESHOLD)]

    payload = {
        'schema': DISCOVERY_SCHEMA,
        'distinct_qualifiers_seen': len(by_seed),
        'top_capacity': top_capacity,
        'record_threshold': RECORD_THRESHOLD,
        'verified_ge_766_count': len(verified_766),
        'pending_ge_766_count': len(pending_766),
        'failed_ge_766_count': len(failed_766),
        'checks_used': checks_used,
        'records': records,
    }
    payload['digest'] = P.digest({k: v for k, v in payload.items() if k != 'digest'})
    runs.atomic_write(out_path, json.dumps(payload, indent=2, sort_keys=True) + '\n')
    return payload


# ---- holdout blinding -------------------------------------------------------------------------
def seal_holdout(vault_path, *, campaign_entries, allow_fixture=False):
    """Seal held-out campaign outcomes until model, choices and analysis are frozen."""
    vault_path = Path(vault_path)
    RI.check_ranked_root(vault_path.parent)
    by_seed = collect_discoveries(campaign_entries, allow_fixture=allow_fixture)
    vault = {
        'schema': HOLDOUT_SCHEMA,
        'sealed': True,
        'freeze_digest': None,
        'campaign_count': len(list(campaign_entries)),
        'hidden_candidate_count': len(by_seed),
        'candidates': by_seed,
    }
    runs.atomic_write(vault_path, P.canonical(vault) + '\n')
    return {'sealed': True, 'campaign_count': vault['campaign_count']}


def freeze_and_unseal_holdout(vault_path, *, model_digest, choices_digest, analysis_digest):
    """Unseal held-out outcomes only by recording the frozen model, choices and analysis digests."""
    vault_path = Path(vault_path)
    vault = json.loads(vault_path.read_text())
    if vault.get('schema') != HOLDOUT_SCHEMA:
        raise DiscoveryError('Invalid holdout vault schema')
    freeze_digest = P.digest({
        'model_digest': model_digest,
        'choices_digest': choices_digest,
        'analysis_digest': analysis_digest,
    })
    vault['sealed'] = False
    vault['freeze_digest'] = freeze_digest
    runs.atomic_write(vault_path, P.canonical(vault) + '\n')
    return {'sealed': False, 'freeze_digest': freeze_digest}


def read_holdout_outcomes(vault_path):
    """Refuse to expose held-out outcomes while sealed."""
    vault = json.loads(Path(vault_path).read_text())
    if vault.get('sealed', True):
        raise DiscoveryError('Held-out outcomes are sealed until model, choices and analysis are frozen')
    return vault['candidates']


def inspect_record_candidate_in_holdout(vault_path, seed_str, verify_fn):
    """Only independent >= 766 record verification may inspect a single blinded candidate."""
    vault_path = Path(vault_path)
    vault = json.loads(vault_path.read_text())
    cand = vault['candidates'].get(str(seed_str))
    if cand is None:
        raise DiscoveryError(f'Candidate {seed_str} not found in holdout vault')
    best = max(cand['raw_score'], cand['polished_score'] or -1)
    if best < RECORD_THRESHOLD:
        raise DiscoveryError(f'Blinded inspection refused: candidate {seed_str} score {best} < {RECORD_THRESHOLD}')
    res = verify_fn(int(seed_str), cand)
    ok = bool(res.get('verified')) if isinstance(res, dict) else bool(res)
    cand['verification_status'] = 'verified' if ok else 'failed'
    cand['verification_notes'] = res.get('note') if isinstance(res, dict) else None
    runs.atomic_write(vault_path, P.canonical(vault) + '\n')
    return {'seed': str(seed_str), 'verification_status': cand['verification_status']}
