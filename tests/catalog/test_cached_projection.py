import copy
import pytest
from seed_search.catalog.registry import REGISTRY_V3, SAMPLING_PROFILE_REVISION_V3, digest
from seed_search.catalog.read_views import cached_projection
from seed_search.catalog.service import CatalogService
from test_packed_v3_projection import case


@pytest.fixture
def projection(tmp_path):
    store,entry,rows=case(tmp_path)
    header=dict(revision='catalog-query-projection-v5',world_id=entry['world_id'],
        identity=entry['identity'],observation_id=entry['observation_id'],
        bundle_sha256=entry['artifact']['sha256'],border_side=2048,
        summary_validator_sha256=store._query_validator_id(),row_count=len(rows),
        registry=REGISTRY_V3,sampling_profile_revision=SAMPLING_PROFILE_REVISION_V3,
        source_extension_id=entry['source_extension_id'],rows=store._pack_query_rows(rows,REGISTRY_V3))
    reference=store.artifacts.put_json(header)
    entry=dict(entry,summary_artifacts={'2048':reference})
    service=CatalogService(tmp_path)
    yield service,store,entry,rows
    service.close()


def test_warm_reuse_is_independent_and_never_decodes_source_json(projection,monkeypatch):
    service,store,entry,expected=projection
    first=cached_projection(service,store,entry,2048,REGISTRY_V3)
    assert first==expected
    first[0]['anchor'][0]+=123
    monkeypatch.setattr(store,'_projection',lambda *a,**kw:pytest.fail('Warm source decoded again'))
    again=cached_projection(service,store,entry,2048,REGISTRY_V3)
    assert again==expected
    assert service.cache_size<=service.cache_bytes


def test_warm_reuse_detects_original_source_corruption(projection):
    service,store,entry,_=projection
    cached_projection(service,store,entry,2048,REGISTRY_V3)
    ref=entry['summary_artifacts']['2048'];path=store.artifacts.root/ref['relative_key']
    wire=path.read_bytes();path.write_bytes(wire[:-1]+bytes([wire[-1]^1]))
    with pytest.raises(ValueError,match='sha256 mismatch'):
        cached_projection(service,store,entry,2048,REGISTRY_V3)


def test_corrupt_internal_cache_fails_explicitly(projection):
    service,store,entry,_=projection
    cached_projection(service,store,entry,2048,REGISTRY_V3)
    key=next(key for key in service.cache if key[0]=='verified-packed-projection-v1')
    header,columns=service._read_view_get(key)
    service._read_view_put(key,(header,columns[:-1]+bytes([columns[-1]^1])))
    with pytest.raises(ValueError,match='binding/checksum'):
        cached_projection(service,store,entry,2048,REGISTRY_V3)


def test_tiny_cache_and_restart_reconstruct_only_from_verified_data(projection):
    _,store,entry,expected=projection
    service=CatalogService(store.root,cache_bytes=1)
    for _ in range(2):assert cached_projection(service,store,entry,2048,REGISTRY_V3)==expected
    assert service.cache_size==0
    service.close()
    fresh=CatalogService(store.root)
    assert cached_projection(fresh,store,entry,2048,REGISTRY_V3)==expected
    fresh.close()


def test_modes_and_concurrent_readers_have_independent_rows(projection):
    from concurrent.futures import ThreadPoolExecutor
    service,store,entry,expected=projection
    for mode in ('origin','recommended','world_spawn_estimated'):
        actual=cached_projection(service,store,entry,2048,REGISTRY_V3,mode=mode)
        assert actual==[row for row in expected if mode in row['anchor_modes']]
    def read(_):return cached_projection(service,store,entry,2048,REGISTRY_V3,mode='recommended')
    with ThreadPoolExecutor(max_workers=2) as pool:a,b=pool.map(read,range(2))
    assert a==b
    a[0]['anchor'][0]+=123
    assert a!=b


def test_v3_nonmatching_warm_mask_rehashes_original_source(projection,monkeypatch):
    from seed_search.catalog import read_views
    service,store,entry,_=projection
    manifest=dict(revision='catalog-snapshot-v3',registry=REGISTRY_V3,worlds=[entry])
    req=dict(border_side=2048,anchor_mode='recommended',rows=[dict(rule='required',
        kind='structure_count',feature='structure.village',at_least=16,
        scope=dict(kind='inside_border'))])
    list(read_views.filtered_summaries(service,store,manifest,req,lambda:None))
    monkeypatch.setattr(read_views,'candidate_layouts',lambda *_:set())
    monkeypatch.setattr(store.artifacts,'_decode_verified_raw',lambda *_:pytest.fail('Warm nonmatch decoded'))
    assert list(read_views.filtered_summaries(service,store,manifest,req,lambda:None))==[]
    ref=entry['summary_artifacts']['2048'];path=store.artifacts.root/ref['relative_key']
    wire=path.read_bytes();path.write_bytes(wire[:-1]+bytes([wire[-1]^1]))
    with pytest.raises(ValueError,match='sha256 mismatch'):
        list(read_views.filtered_summaries(service,store,manifest,req,lambda:None))


def test_corrupt_mask_header_fails_explicitly(projection):
    from seed_search.catalog import read_views
    service,store,entry,_=projection
    manifest=dict(revision='catalog-snapshot-v3',registry=REGISTRY_V3,worlds=[entry])
    req=dict(border_side=2048,anchor_mode='recommended',rows=[dict(rule='required',
        kind='structure_count',feature='structure.village',at_least=16,scope=dict(kind='inside_border'))])
    list(read_views.filtered_summaries(service,store,manifest,req,lambda:None))
    key=next(key for key in service.cache if key[0]=='typed-structure-mask-compressed-v1')
    _,columns=service._read_view_get(key);service._read_view_put(key,([],columns))
    with pytest.raises(ValueError,match='mask header'):
        list(read_views.filtered_summaries(service,store,manifest,req,lambda:None))
