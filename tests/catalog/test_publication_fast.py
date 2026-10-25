import copy
import pytest
from seed_search.catalog.publication_fast import PublicationStore,REVISION
from seed_search.catalog.store import AutomationStore
from seed_search.catalog.registry import REGISTRY_V3,digest
from seed_search.catalog.models import world_id
from seed_search.catalog.summaries import summarize_v2,summarize_v3
from test_expansion_storage import observation,extension


@pytest.fixture
def staged(tmp_path):
    o=observation();e=extension(o)
    rows=summarize_v3(o,extension=e,base_summaries=summarize_v2(o))
    store=PublicationStore(tmp_path)
    artifact=store.stage(o,rows,extension=e,registry_v3=REGISTRY_V3)
    receipt=dict(world_id=world_id(o['identity']),identity=o['identity'],observation_id=digest(o),artifact=artifact)
    return store,receipt


def test_exact_warm_metadata_and_independent_values(staged,monkeypatch):
    store,r=staged
    expected=AutomationStore(store.root)._publication_entry(r,REGISTRY_V3,v3=True)
    assert store._publication_entry(r,REGISTRY_V3,v3=True)==expected
    monkeypatch.setattr(store,'_bundle',lambda *a:pytest.fail('Warm validation reran'))
    first=store._publication_entry(r,REGISTRY_V3,v3=True);first['identity']['seed']='123'
    assert store._publication_entry(r,REGISTRY_V3,v3=True)==expected
    assert store._publication_bytes<=store._publication_limit


@pytest.mark.parametrize('kind',['bundle','extension','projection'])
def test_same_length_source_corruption_rejected(staged,kind):
    store,r=staged;entry=store._publication_entry(r,REGISTRY_V3,v3=True)
    refs=dict(bundle=r['artifact'],projection=entry['summary_artifacts']['2048'],extension=store.artifacts.get_json(r['artifact'])['extension_artifact'])
    path=store.artifacts.root/refs[kind]['relative_key'];wire=path.read_bytes()
    path.write_bytes(wire[:-1]+bytes([wire[-1]^1]))
    with pytest.raises(ValueError,match='sha256 mismatch'):store._publication_entry(r,REGISTRY_V3,v3=True)


def test_pruned_projection_rebuild_and_restart(staged):
    store,r=staged;entry=store._publication_entry(r,REGISTRY_V3,v3=True)
    (store.artifacts.root/entry['summary_artifacts']['2048']['relative_key']).unlink()
    assert store._publication_entry(r,REGISTRY_V3,v3=True)==entry
    assert PublicationStore(store.root)._publication_entry(r,REGISTRY_V3,v3=True)==entry
    tiny=PublicationStore(store.root,cache_bytes=1)
    assert tiny._publication_entry(r,REGISTRY_V3,v3=True)==entry
    assert tiny._publication_bytes==0


def test_full_source_and_registry_binding(staged):
    store,r=staged;store._publication_entry(r,REGISTRY_V3,v3=True)
    changed=copy.deepcopy(r);changed['observation_id']='f'*64
    with pytest.raises(ValueError,match='source mismatch'):store._publication_entry(changed,REGISTRY_V3,v3=True)
    changed=copy.deepcopy(REGISTRY_V3);changed['revision']='bad'
    with pytest.raises(ValueError,match='Mixed snapshot'):store._publication_entry(r,changed,v3=True)


def test_source_pin_rejects_other_publication_versions():
    from seed_search.catalog.native_execution import pin,validate_pin
    p=pin(4,checkpoint='catalog-checkpoint-delta-v1',publication=REVISION)
    assert validate_pin(p)==p
    with pytest.raises(ValueError):pin(publication='other')
    p['publication']='other'
    with pytest.raises(ValueError):validate_pin(p)
