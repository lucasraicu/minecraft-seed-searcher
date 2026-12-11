"""Offline exhaustive center selection for a published dynamic-v3 shortlist."""
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import tempfile

from .blueprint import evaluate_dynamic_seed
from .capabilities import identity as computation_identity
from .config import dynamic_v3_policy, require_supported_policy, validate_config
from .leaderboard import order_for
from .top_tracker import Top50Tracker


def population(source):
    path = Path(source).resolve()
    db = path / 'realm.sqlite' if path.is_dir() else path
    with closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True)) as conn:
        conn.execute('BEGIN')
        meta = dict(conn.execute('SELECT key,value FROM meta'))
        if 'aggregate_contract' in meta:
            identities = [json.loads(row[0]) for row in conn.execute(
                'SELECT identity FROM merged_source_runs ORDER BY source_id')]
            policy = identities[0]['config']
            selection = identities[0]['top_selection']
            if any(i['config'] != policy or i['top_selection'] != selection for i in identities):
                raise ValueError('Aggregate selection policies differ')
            capacity = min(100, selection['candidate_capacity'])
            records = []
            seen = set()
            for idx, seed, raw in conn.execute(
                    f'SELECT idx,seed,result FROM candidate_leaderboard_view ORDER BY {order_for(conn)}'):
                if len(records) >= capacity:
                    break
                if seed not in seen:
                    records.append(dict(index=int(idx), seed=seed, anchors=[json.loads(raw)]))
                    seen.add(seed)
        else:
            pipeline = json.loads(meta.get('native_pipeline', 'null')) or {}
            if pipeline.get('error'):
                raise ValueError('Native pipeline recorded an error. Resume the run before polishing finalists.')
            identities = [json.loads(meta['identity'])]
            policy = identities[0]['config']
            selection = json.loads((db.parent / 'top50.json.selection.json').read_text())
            winners, reserves = [json.loads((db.parent / name).read_text())
                                 for name in ('top50.json', 'reserves.json')]
            if (len(winners), len(reserves)) != (selection['primary_count'], selection['reserve_count']):
                raise ValueError('Incomplete published shortlist')
            records = (winners + reserves)[:100]
        if len({str(r['seed']) for r in records}) != len(records):
            raise ValueError('Duplicate published seed')
        return policy, identities, records


def polish(source, output):
    output = Path(output)
    if output.name != 'polished.json':
        raise ValueError('Output filename must be polished.json')
    cfg, identities, records = population(source)
    validate_config(cfg)
    if not dynamic_v3_policy(cfg):
        raise ValueError('Exhaustive polish requires dynamic v3')
    require_supported_policy(cfg, 'Exhaustive polish')
    tracker = Top50Tracker(capacity=100)
    for rank, raw in enumerate(records, 1):
        refined = evaluate_dynamic_seed(raw['index'], raw['seed'], cfg, short_circuit=False, center_grid_step=8)
        if not refined['anchors']:
            raise ValueError(f"Published seed {raw['seed']} has no eligible refined center")
        refined['raw_rank'] = rank
        original = raw['anchors'][0]
        refined['raw_center'] = original['evaluation_center']
        refined['raw_score'] = original['baseline_score_observed']
        refined['raw_radial_key'] = original['radial_key']
        tracker.observe(refined)
    result = dict(population='Published winners plus reserves, limited to the first 100 distinct seeds',
                  source_identity=identities, computation_identity=computation_identity(), policy=cfg,
                  grid_step=8, records=tracker.top_records())
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', dir=output.parent, delete=False) as temp:
        try:
            json.dump(result, temp)
            temp.close()
            Path(temp.name).replace(output)
        finally:
            Path(temp.name).unlink(missing_ok=True)
    return result
