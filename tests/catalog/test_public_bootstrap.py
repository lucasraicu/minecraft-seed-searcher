"""Public metadata identity, independent of seed generation or private status."""
from seed_search.catalog.service import CatalogService
from seed_search.catalog import automation_query


def test_current_snapshot_uses_publication_binding(monkeypatch):
    current, pinned = 'a' * 64, 'b' * 64
    class Store:
        def _binding(self, snapshot_id=None):
            return {'snapshot_id': current if snapshot_id is None else snapshot_id}
    monkeypatch.setattr(automation_query, 'available', lambda *_: True)
    monkeypatch.setattr(automation_query, '_store', lambda _: Store())
    service = CatalogService()
    monkeypatch.setattr(service, '_query_snapshot', lambda _, sid: {
        'revision': 'catalog-snapshot-v3', 'registry': {}, 'reserve_policy': {},
    })
    def forbidden():
        raise AssertionError('Public metadata must not call operational status')
    monkeypatch.setattr(service, 'status', forbidden)
    result = service.capabilities()
    assert result['current_snapshot_id'] == current
    assert result['snapshot_id'] == current
    historical = service.capabilities(pinned)
    assert historical['snapshot_id'] == pinned
    assert 'current_snapshot_id' not in historical
    assert not {'catalog_root', 'query_workers', 'queue', 'budget'} & result.keys()


def test_missing_publication_is_explicit():
    assert CatalogService().capabilities()['current_snapshot_id'] is None


def test_scoped_metadata_reads_only_requested_snapshot(monkeypatch):
    sid = 'c' * 64
    monkeypatch.setattr(automation_query, 'available', lambda root, selected: selected == sid)
    monkeypatch.setattr(automation_query, '_store', lambda _: object())
    monkeypatch.setattr(automation_query, '_info_fields', lambda manifest, selected: {'snapshot_id': selected})
    service = CatalogService()
    reads = []
    monkeypatch.setattr(service, '_query_snapshot', lambda store, selected: reads.append(selected) or {})
    assert service.snapshots(sid) == {'ok': True, 'snapshots': [{'snapshot_id': sid}]}
    assert reads == [sid]


def test_scoped_snapshot_http_contract(monkeypatch):
    from types import SimpleNamespace
    from seed_search.web import catalog_routes
    sid='d'*64
    calls=[];responses=[]
    catalog=SimpleNamespace(snapshots=lambda value: calls.append(value) or {'ok': True, 'snapshots': []})
    monkeypatch.setattr(catalog_routes,'respond',lambda handler,status,value: responses.append((status,value)))
    assert catalog_routes.get(SimpleNamespace(path=f'/api/catalog/snapshots?snapshot_id={sid}'),catalog)
    assert calls == [sid] and responses[-1][0] == 200
    catalog_routes.get(SimpleNamespace(path=f'/api/catalog/snapshots?snapshot_id={sid}&snapshot_id={sid}'),catalog)
    assert calls == [sid] and responses[-1][0] == 400


def test_missing_scoped_capabilities_fails_explicitly():
    import pytest
    from seed_search.catalog.service import ServiceError
    with pytest.raises(ServiceError,match='Snapshot unavailable') as error:
        CatalogService().capabilities('e'*64)
    assert error.value.status == 404
