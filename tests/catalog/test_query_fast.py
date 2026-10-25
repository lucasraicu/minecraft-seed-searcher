import copy
import random
import pytest
from seed_search.catalog import query, query_fast
from seed_search.catalog.registry import REGISTRY_V3, digest, PROFILES
from seed_search.catalog.store import _PackedFeatures, AutomationStore
from test_packed_v3_projection import case


@pytest.fixture(scope='module')
def sample(tmp_path_factory):
    return case(tmp_path_factory.mktemp('fast-rank'))[2][0]


def request(rows=()):
    return dict(request_revision='catalog-query-v3', evidence_policy='predicted_observations_v3',
        edition='bedrock', game_build_id='research:26.50', catalog_snapshot_id='a'*64,
        world_settings_id='default', dimension='overworld', anchor_mode='recommended',
        border_side=2048, fallback_profile='balanced_survival', rows=list(rows))


def structure(fid='structure.village', rule='required', minimum=1, radius=256):
    return dict(rule=rule, kind='structure_count', feature=fid, at_least=minimum,
        scope={'kind':'near_base','radius':radius}, **({'importance':3} if rule=='preferred' else {}))


def biome(rule='required'):
    return dict(rule=rule,kind='biome_witness',any_of=['biome.exact.forest','biome.exact.cherry_grove'],
        scope={'kind':'near_base','radius':1024}, **({'importance':5} if rule=='preferred' else {}))


def set_block(row, fid, count, known):
    block=row['features'][fid]
    block.update(counts=[count]*4, complete=[known]*4,
        nearest_d2=64 if count else None,
        witness=[8,64 if block['dimension']=='nether' else 63,0] if count else None)


def packed_rows(rows):
    slots={f['id']:(i,f) for i,f in enumerate(REGISTRY_V3['features'])}
    packed=AutomationStore._pack_query_rows(rows,REGISTRY_V3)
    return [dict(row,features=_PackedFeatures(p[4],slots)) for row,p in zip(rows,packed)]


@pytest.mark.parametrize('packed',[False,True])
def test_same_anchor_and_positive_only_unknowns(sample,packed):
    rows=[copy.deepcopy(sample) for _ in range(4)]
    for i,row in enumerate(rows):
        row.update(world_id=digest(['world',i//2]),seed=str(i//2+1),layout_id=digest(['layout',i]))
        set_block(row,'structure.village', 3 if i in (0,3) else 0, i!=2)
        set_block(row,'structure.stronghold', 3 if i in (1,3) else 0, i!=2)
    req=request([structure(),structure('structure.stronghold')])
    data=packed_rows(rows) if packed else rows
    actual=query_fast.rank_v3(data,req,keep_keys=True)
    assert actual==query.rank_v3(data,req,keep_keys=True)
    assert actual['matched_worlds']==1 and actual['unresolved_worlds']==0
    req=request([biome()])
    for row in rows:
        for fid in req['rows'][0]['any_of']:set_block(row,fid,0,False)
    data=packed_rows(rows) if packed else rows
    actual=query_fast.rank_v3(data,req,keep_keys=True)
    assert actual==query.rank_v3(data,req,keep_keys=True)
    assert actual['matched_worlds']==0 and actual['unresolved_worlds']==2


@pytest.mark.parametrize('packed',[False,True])
def test_seed_ties_counts_pending_and_profiles_against_oracle(sample,packed):
    rng=random.Random(20261023)
    rows=[]
    for i in range(120):
        row=copy.deepcopy(sample)
        seed=(-1 if (i//4)%2 else 1)*(i//4+1)
        row.update(world_id=digest(['world',i//4]),seed=str(seed),anchor=[(i%4-2)*64,0],
            nether_anchor=[(i%4-2)*8,0],layout_id=digest(['layout',i]))
        for fid in ('structure.village','structure.stronghold','biome.exact.forest','biome.exact.cherry_grove'):
            count=rng.randrange(5)
            if fid.startswith('biome.'):count=int(count>0)
            set_block(row,fid,count,bool(rng.randrange(2)))
        row['legacy']['counts'][0]=[rng.randrange(8)]*4
        row['legacy']['structure_nearest_d2'][0]=rng.choice([0,1,64,4096])
        rows.append(row)
    requests=[request(), request([structure()]), request([biome()]),
        request([biome(),structure(rule='preferred')]),
        request([structure(rule='preferred',minimum=15),biome('preferred')]),
        request([structure('structure.stronghold'),structure(rule='preferred',minimum=16)])]
    for profile in PROFILES:requests.append(dict(request(),fallback_profile=profile))
    for req in requests:
        data=packed_rows(rows) if packed else rows
        assert query_fast.rank_v3(data,req,limit=7,keep_keys=True)==query.rank_v3(data,req,limit=7,keep_keys=True)


def test_counts_are_not_clipped_to_ui_threshold(sample):
    rows=[copy.deepcopy(sample)]
    set_block(rows[0],'structure.village',200000,True)
    req=request([structure(rule='preferred',minimum=16)])
    actual=query_fast.rank_v3(packed_rows(rows),req)
    assert actual==query.rank_v3(rows,req)
    assert actual['results'][0]['feature_counts']['structure.village']==[200000]*4


def test_unsigned_seed_extremes_and_limit_counts(sample):
    rows=[]
    for seed in (-(1<<63),(1<<63)-1):
        row=copy.deepcopy(sample)
        row.update(seed=str(seed),world_id=digest(['world',seed]),layout_id=digest(['layout',seed]))
        rows.append(row)
    actual=query_fast.rank_v3(packed_rows(rows),request(),limit=1,keep_keys=True)
    assert actual==query.rank_v3(rows,request(),limit=1,keep_keys=True)
    assert actual['matched_worlds']==2
    assert actual['results'][0]['seed']==str((1<<63)-1)


@pytest.mark.parametrize('side',[2048,4096,8192])
@pytest.mark.parametrize('mode',['origin','world_spawn_estimated','world_spawn_observed','recommended'])
def test_all_sides_modes_inside_and_nether_scopes(sample,side,mode):
    rows=[copy.deepcopy(sample) for _ in range(2)]
    for i,row in enumerate(rows):
        row.update(border_side=side,anchor_modes=[mode],world_id=digest(['world',i]),
            layout_id=digest(['layout',i]),seed=str(-i-1))
        for fid in ('structure.village','structure.fortress'):
            set_block(row,fid,i,True)
    for scope in ({'kind':'inside_border'},{'kind':'near_base','radius':128}):
        rule=structure('structure.fortress',rule='preferred');rule['scope']=scope
        req=dict(request([rule]),border_side=side,anchor_mode=mode)
        assert query_fast.rank_v3(packed_rows(rows),req,keep_keys=True)==query.rank_v3(rows,req,keep_keys=True)
