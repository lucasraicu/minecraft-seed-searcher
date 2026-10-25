import pytest
from test_automation_query import catalog
from seed_search.catalog import http_server
from seed_search.catalog.store import AutomationStore


def test_startup_checks_current_without_scanning_unrequested_history(catalog,monkeypatch):
    service,sid=catalog;store=AutomationStore(service.root)
    corrupt=store.snapshots_dir/('f'*64+'.json');corrupt.write_bytes(b'{"invalid":true}')
    with pytest.raises(ValueError):service.snapshots()
    started=[]
    class Server:
        server_port=0
        def __init__(self,*args,**kwargs):started.append(True)
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def serve_forever(self):raise KeyboardInterrupt
    monkeypatch.setattr(http_server,'SmallBoundedHTTPServer',Server)
    http_server.main(['--root',str(service.root),'--port','0','--query-processes','0'])
    assert started==[True]
    with pytest.raises(ValueError):store.snapshot('f'*64)
    store.current_path.write_bytes(b'{"invalid":true}')
    with pytest.raises((ValueError,KeyError)):
        http_server.main(['--root',str(service.root),'--port','0','--query-processes','0'])
    assert started==[True]


@pytest.mark.parametrize('workers',[1,2])
def test_automation_workers_preserve_unrelated_legacy_database(catalog,workers):
    from pathlib import Path
    from seed_search.catalog.service import CatalogService
    from seed_search.catalog.segments import SegmentedCatalog
    from test_automation_query import request
    service,sid=catalog
    legacy=Path(service.root)/'catalog.sqlite';original=b'preserved legacy seed data'
    legacy.write_bytes(original)
    # The legacy store must retain its strict root guard.
    with pytest.raises(ValueError,match='Forbidden database file'):
        SegmentedCatalog(service.root)
    body=dict(request=request(service,sid),page_size=1)
    expected=service.query(body)
    successor=CatalogService(service.root,secret=service.secret,query_processes=workers)
    try:
        actual=successor.query(body)
        assert actual['results']==expected['results'] and actual['next_cursor']
        assert legacy.read_bytes()==original
    finally:successor.close()
    # Direct automation routing never permits a corrupt current binding at startup.
    AutomationStore(service.root).current_path.write_bytes(b'{"invalid":true}')
    with pytest.raises((ValueError,EOFError,KeyError)):
        CatalogService(service.root,query_processes=workers)
    assert legacy.read_bytes()==original
