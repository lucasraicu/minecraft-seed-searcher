"""Independent sorting, durable resume and presentation contracts for 2K screening."""
import json
import sqlite3
from types import SimpleNamespace
import pytest
from seed_search.realm.reserve import selection_policy, resume_policy
from seed_search.realm.top_tracker import Top50Tracker


def record(seed, score, x=0):
    return dict(seed=str(seed),anchors=[dict(id=f'{seed}:{x}',seed=str(seed),ranking_tier=0,
        baseline_score_observed=score,unmet_requirements=0,radial_key=0,
        origin_distance_squared=x*x,evaluation_center=[x,0])])


def oracle(records):
    best={}
    def key(r):
        a=r['anchors'][0]
        return (-a['baseline_score_observed'],a['origin_distance_squared'],a['evaluation_center'][0],a['id'])
    for r in records:
        if r['seed'] not in best or key(r)<key(best[r['seed']]):best[r['seed']]=r
    return sorted(best.values(),key=key)


def test_tracker_reserve_fullsort_dedup_ties_and_delayed_cutoff(tmp_path):
    policy=selection_policy(5); t=Top50Tracker(capacity=10,winner_limit=5,reserve_policy=policy)
    rows=[record(i,(i*17)%41,i%3) for i in range(60)]
    rows += [record(3,90),record(3,89)]
    for i,r in enumerate(rows):
        t.observe(r)
        if i<9:assert t.cutoff_score() is None
    assert t.top_records()==oracle(rows)[:10]
    t.save_to_json(str(tmp_path/'top50.json'))
    assert json.loads((tmp_path/'top50.json').read_text())==oracle(rows)[:5]
    assert json.loads((tmp_path/'reserves.json').read_text())==oracle(rows)[5:10]
    with sqlite3.connect(tmp_path/'test.sqlite') as db:
        t.flush(db)
        assert db.execute('select count(*) from top_candidates').fetchone()[0]==10
    old=Top50Tracker(capacity=5)
    for r in rows:old.observe(r)
    assert old.top_records()==t.top_records()[:5]


def test_policy_bounds_disabled_and_legacy_resume(tmp_path):
    assert selection_policy(0)['candidate_capacity']==0
    assert selection_policy(50)['candidate_capacity']==100
    with pytest.raises(ValueError,match='bound'):selection_policy(501)
    with sqlite3.connect(tmp_path/'realm.sqlite') as db:
        db.execute('create table meta(key text primary key,value text)')
        db.executemany('insert into meta values (?,?)',[('identity','{}'),('native_pipeline',json.dumps(dict(top_k=50)))])
    policy,bind=resume_policy(tmp_path,50,True)
    assert not bind and policy['candidate_capacity']==50 and not policy['historically_complete']
    with pytest.raises(ValueError,match='change'):resume_policy(tmp_path,51,True)


def test_pipeline_synthetic_resume_rebuilds_caches(tmp_path):
    from test_blueprint_batch_prototype import FixtureBackend
    from seed_search.realm.blueprint import evaluate_seed
    from seed_search.realm.config import blueprint_config
    from seed_search.realm.native_batch import persist_pipeline
    cfg=blueprint_config();cfg['search']['sequence']='sequential'
    class Batch:
        native_seconds=0
        def __init__(self,seeds):self.seeds=seeds
        def __enter__(self):return self
        def __exit__(self,*_):pass
        def close(self):pass
        def records(self,first):
            return [evaluate_seed(first+i,s,cfg,backend_factory=lambda _,s=s:FixtureBackend((s%8*16,0,-1)),short_circuit=False) for i,s in enumerate(self.seeds)]
    class Proto:
        identity={'synthetic':True};policy=SimpleNamespace(max_buffer_bytes=1024)
        def sweep(self,seeds,threads,**kwargs):return Batch(seeds)
    proto=Proto();proto.cfg=cfg
    out=persist_pipeline(proto,tmp_path,16,threads=1,batch_size=2,encoded=False,stop_after=8,top_k=2)
    assert out['candidate_policy']['candidate_capacity']==4
    assert len(out['top_tracker'])==4
    for name in ('top50.json','reserves.json'):(tmp_path/name).write_text('corrupt')
    out=persist_pipeline(proto,tmp_path,16,threads=1,batch_size=2,encoded=False,resume=True,top_k=2)
    assert len(json.loads((tmp_path/'top50.json').read_text()))==2
    assert len(json.loads((tmp_path/'reserves.json').read_text()))==2
    with sqlite3.connect(tmp_path/'realm.sqlite') as db:
        assert json.loads(db.execute("select value from meta where key='identity'").fetchone()[0])['top_selection']['candidate_capacity']==4
        assert db.execute('select count(*) from top_candidates').fetchone()[0]==4
    from seed_search.web.server import SweepManager
    primary=SweepManager._read_candidate_page(None,tmp_path,'fixture',1,view='primary')
    reserve=SweepManager._read_candidate_page(None,tmp_path,'fixture',1,view='reserve')
    assert primary['total']==reserve['total']==2
    assert primary['primary_count']==reserve['reserve_count']==2
    assert len(primary['candidates'])==len(reserve['candidates'])==2
    assert not ({c['seed'] for c in primary['candidates']}&{c['seed'] for c in reserve['candidates']})
    with pytest.raises(ValueError,match='change'):
        persist_pipeline(proto,tmp_path,16,threads=1,batch_size=2,encoded=False,resume=True,top_k=3)


def test_full_retention_keeps_all_evidence_and_ranks_two_k(tmp_path):
    from test_blueprint_batch_prototype import FixtureBackend
    from seed_search.realm.blueprint import evaluate_seed
    from seed_search.realm.config import blueprint_config
    from seed_search.realm.native_batch import persist_pipeline
    cfg=blueprint_config();cfg['search']['sequence']='sequential'
    all_rows=[];cutoffs=[]
    for i in range(32):
        r=evaluate_seed(i,i,cfg,backend_factory=lambda _,i=i:FixtureBackend((i%8*16,0,-1)),short_circuit=False)
        # Deliberate synthetic score/tie stream. Tests selection plumbing, not scoring.
        for a in r['anchors']:
            a['baseline_score_observed']=100+(i*17)%41;a['ranking_tier']=0
        all_rows.append(r)
    class Batch:
        native_seconds=0
        def __init__(self,seeds):self.seeds=seeds
        def __enter__(self):return self
        def __exit__(self,*_):pass
        def close(self):pass
        def records(self,first):
            import copy
            return copy.deepcopy([all_rows[s] for s in self.seeds])
    class Proto:
        identity={'synthetic-full-retention-fixture':True};policy=SimpleNamespace(max_buffer_bytes=1024)
        def sweep(self,seeds,threads,**kw):
            cutoffs.append(kw.get('cutoff_score'));return Batch(seeds)
    proto=Proto();proto.cfg=cfg
    result=persist_pipeline(proto,tmp_path,32,threads=1,batch_size=1,encoded=False,retention='full',top_k=2)
    def key(r):
        a=r['anchors'][0]
        return (a.get('ranking_tier',0),-a['baseline_score_observed'],a.get('unmet_requirements',0),a.get('radial_key',0),a.get('origin_distance_squared',0),*a.get('evaluation_center',a['stronghold']),a['id'])
    expected=[r['seed'] for r in sorted(all_rows,key=key)[:4]]
    assert [r['seed'] for r in result['top_tracker'].top_records()]==expected
    assert [r['seed'] for r in json.loads((tmp_path/'top50.json').read_text())]==expected[:2]
    assert [r['seed'] for r in json.loads((tmp_path/'reserves.json').read_text())]==expected[2:]
    assert cutoffs==[None]*len(all_rows)
    with sqlite3.connect(tmp_path/'realm.sqlite') as db:
        actual_seeds = [(int(idx), seed, json.loads(raw)['anchor_ids'])
                        for idx, seed, raw in db.execute('SELECT idx,seed,result FROM seeds ORDER BY idx')]
        actual_candidates = {(int(idx), seed, cid, json.loads(raw)['baseline_score_observed'])
                             for idx, seed, cid, raw in db.execute('SELECT idx,seed,id,result FROM candidates')}
    assert actual_seeds==[(r['index'],r['seed'],[a['id'] for a in r['anchors']]) for r in all_rows]
    assert actual_candidates=={(r['index'],r['seed'],a['id'],a['baseline_score_observed'])
                              for r in all_rows for a in r['anchors']}


@pytest.mark.parametrize('on_anchor', [False, True])
def test_numeric_zero_beats_conflicting_fallback(on_anchor):
    value = dict(baseline_score_observed=0, baseline_score=10, radial_key=0,
                 origin_distance_squared=0, ranking=dict(score=10, radial_key=9, origin_distance_squared=16))
    rec = dict(anchors=[value]) if on_anchor else value
    key = Top50Tracker()._extract_key(rec)
    assert (key[1], key[3], key[4]) == (0, 0, 0)


@pytest.mark.parametrize('field', ['baseline_score_observed', 'radial_key', 'origin_distance_squared'])
def test_boolean_rank_rejected(field):
    with pytest.raises(ValueError):
        Top50Tracker()._extract_key({field: False})


def test_none_rank_uses_next_value():
    key = Top50Tracker()._extract_key(dict(baseline_score_observed=None, baseline_score='10',
        radial_key=None, origin_distance_squared=None, ranking=dict(radial_key=9, origin_distance_squared=16)))
    assert (key[1], key[3], key[4]) == (10, -9, -16)


def test_zero_score_survives_sqlite_persistence_with_stale_fallback():
    tracker=Top50Tracker()
    item=record(1,0)
    item['anchors'][0]['baseline_score']=10
    assert tracker.observe(item)
    with sqlite3.connect(':memory:') as db:
        tracker.save_to_sqlite(db)
        seed,score,raw=db.execute('SELECT seed,score,result FROM top_candidates').fetchone()
        assert (seed,score)==('1',0)
        restored=Top50Tracker();restored.observe(json.loads(raw))
        assert restored._extract_key(restored.top_records()[0])==tracker._extract_key(item)
