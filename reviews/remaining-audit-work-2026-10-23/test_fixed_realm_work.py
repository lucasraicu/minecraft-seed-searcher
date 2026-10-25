import copy
import importlib.util
from pathlib import Path
import random
import time

import pytest
from seed_search.catalog import realm_evaluation as production
from seed_search.catalog.models import identity, empty_observation_v2

path=Path(__file__).with_name('fixed_realm_work.py')
spec=importlib.util.spec_from_file_location('fixed_realm_work',path)
work=importlib.util.module_from_spec(spec);spec.loader.exec_module(work)
SOURCE=Path(production.__file__).read_bytes()


def scene():
    obs=empty_observation_v2(identity('17',model_id='26.50',native_sha256='a'*64,source_sha256='b'*64))
    obs['bounds']={'overworld':[-5120,-5120,5120,5120],'nether':[-1024,-1024,1024,1024]}
    obs['structures']['structure.village']=[[-300,-300],[-300,300],[300,-300],[300,300]]
    calibration={'thresholds':{'sizes':{str(side):{'village':{'base_levels':[6,7],'thresholds':[24,28]}} for side in (4096,8192)}}}
    return obs,calibration


def test_nested_work_matches_real_spread_and_records_visits():
    rng=random.Random(42)
    rec=work.Recorder();module=work.isolated(SOURCE,rec)
    for _ in range(20):
        points=sorted({(rng.randrange(-500,500),rng.randrange(-500,500)) for _ in range(12)})
        assert module.RealmScene._spread(points,(0,0),30)==production.RealmScene._spread(points,(0,0),time.monotonic()+10)
    kinds={e[0] for e in rec.events}
    assert {'pair','triangle_edge','triangle_member'} <= kinds
    assert production.time is time and module.time is not time
    assert Path(production.__file__).read_bytes()==SOURCE


def test_known_pair_order_and_triangle_members():
    rec=work.Recorder();module=work.isolated(SOURCE,rec)
    points=[(-300,-300),(-300,300),(300,-300)]
    assert module.RealmScene._spread(points,(0,0),30)==(True,tuple(points))
    assert rec.events==[['pair',0,0,1],['pair',1,0,2],['pair',2,1,2],
                        ['triangle_edge',0,1],['triangle_member',0,1,2]]


def test_real_centers_capture_replay_and_fail_closed():
    obs,calibration=scene()
    captured=work.capture(SOURCE,obs,calibration,seconds=30)
    replayed=work.replay(SOURCE,obs,calibration,captured,seconds=30)
    assert captured['events']==replayed['events']
    centers=[e for e in captured['events'] if e[0]=='center']
    assert len(centers)==162
    assert {e[1] for e in centers}=={4096,8192}
    assert all(v['candidates_evaluated']==81 for v in captured['output']['sizes'].values())
    corrupt=copy.deepcopy(captured);corrupt['output']['nether_side']=2048
    with pytest.raises(ValueError,match='output'):
        work.replay(SOURCE,obs,calibration,corrupt,seconds=30)
    with pytest.raises(work.WorkLimit):work.capture(SOURCE,obs,calibration,max_events=2)


def test_limits_and_source_drift_rejected():
    with pytest.raises(ValueError):work.Recorder(True)
    with pytest.raises(ValueError):work.Recorder(seconds=float('nan'))
    with pytest.raises(ValueError):work.isolated(SOURCE.replace(b'if work%128==0',b'if work % 128 == 0'),work.Recorder())
    rec=work.Recorder();rec.deadline=0
    with pytest.raises(work.WorkLimit):rec.emit('test')
