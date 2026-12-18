"""Step 7: loopback dashboard: read-only views, guarded mutations, resume launch and states."""
import http.client
import json
import socket
import threading
import time

import pytest

from seed_search.clustering import dashboard, runs, store
from conftest import new_scan


@pytest.fixture(scope='module')
def server(runs_root, cal_runs):
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    srv = dashboard.make_server(port, runs_root)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield srv, port
    srv.shutdown()
    srv.server_close()


def call(port, method, path, body=None, headers=None):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=60)
    conn.request(method, path, body=body, headers={'Host': f'127.0.0.1:{port}', **(headers or {})})
    r = conn.getresponse()
    data = r.read()
    conn.close()
    return r.status, (json.loads(data) if r.getheader('Content-Type', '').startswith('application/json') else data)


def post(port, token, path, body=None, origin=None):
    return call(port, 'POST', path, json.dumps(body or {}),
                {'X-Clustering-Token': token, 'Origin': origin or f'http://127.0.0.1:{port}',
                 'Content-Type': 'application/json'})


def test_page_and_reads(server, reference_scan):
    srv, port = server
    code, page = call(port, 'GET', '/')
    assert code == 200 and srv.state.token.encode() in page
    code, listing = call(port, 'GET', '/api/runs')
    assert code == 200 and 'reference' in [r['id'] for r in listing]
    for _ in range(2):                                     # reload gives the same view
        code, s = call(port, 'GET', '/api/run/reference')
        assert code == 200 and s['status'] == 'complete' and s['compatibility'] == 'compatible'
        assert s['export']['selection_digest'] == reference_scan[1]['selection_digest']
    code, rows = call(port, 'GET', '/api/run/reference/board/overall?limit=5')
    assert [r['low32'] for r in rows] == [e['low32'] for e in reference_scan[1]['boards']['overall'][:5]]
    code, hist = call(port, 'GET', '/api/run/reference/history?board=rare&limit=10')
    assert code == 200 and {h['kind'] for h in hist} <= {'leader', 'cutoff', 'evict'}


def test_refusals(server):
    srv, port = server
    assert call(port, 'GET', '/', headers={'Host': 'evil.example:80'})[0] == 403
    assert call(port, 'GET', '/api/run/..%2f..%2fetc')[0] == 404
    assert call(port, 'GET', '/api/run/reference/board/nope')[0] == 404
    assert post(port, 'wrong', '/api/run/reference/pause')[0] == 403
    assert post(port, srv.state.token, '/api/run/reference/pause', origin='http://evil.example')[0] == 403
    assert post(port, srv.state.token, '/api/run/cal-initial/pause')[0] == 400
    assert post(port, srv.state.token, '/api/run/reference/resume', {'workers': 0})[0] == 400


def test_paused_incomplete_incompatible_and_resume(server, ext, runs_root):
    srv, port = server
    path = new_scan(ext, runs_root, 'dash-paused', end=256)
    with store.Scan(path, ext) as scan:
        scan.run(workers=2, batch=64, limit=128)
    code, s = call(port, 'GET', '/api/run/dash-paused')
    assert s['status'] == 'paused' and s['cursor'] == 128
    # a held writer lock: pause is accepted, a duplicate launch is refused
    with store.Scan(path, ext):
        assert post(port, srv.state.token, '/api/run/dash-paused/resume', {'workers': 2})[0] == 409
        code, s = post(port, srv.state.token, '/api/run/dash-paused/pause')
        assert code == 200 and runs.pause_requested(path)
    # interrupted (status incomplete, no writer)
    crashed = new_scan(ext, runs_root, 'dash-crashed', end=64)
    code, s = call(port, 'GET', '/api/run/dash-crashed')
    assert s['status'] == 'incomplete' and 'interrupted' in s['status_note']
    # incompatible identity: resume refused
    info = json.loads((crashed / 'run.json').read_text())
    info['identity_digest'] = '0' * 64
    (crashed / 'run.json').write_text(json.dumps(info))
    code, s = call(port, 'GET', '/api/run/dash-crashed')
    assert s['compatibility'].startswith('incompatible')
    assert post(port, srv.state.token, '/api/run/dash-crashed/resume', {'workers': 1})[0] == 409
    # resume through the validated command, then a duplicate launch while it runs
    code, out = post(port, srv.state.token, '/api/run/dash-paused/resume', {'workers': 2})
    assert code == 200 and out['launched'][:2] == ['seed_search.clustering', '--root']
    code, _ = post(port, srv.state.token, '/api/run/dash-paused/resume', {'workers': 2})
    assert code == 409
    proc = srv.state.launched['dash-paused']
    assert proc.wait(timeout=300) == 0, (path / 'dashboard-resume.log').read_text()
    code, s = call(port, 'GET', '/api/run/dash-paused')
    assert s['status'] == 'complete' and s['export']['complete']
