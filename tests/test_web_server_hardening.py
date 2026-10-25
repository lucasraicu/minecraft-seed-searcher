from pathlib import Path
"""Comprehensive tests for Web Server Backend & Telemetry Hardening."""
import io
import json
import os
import resource
import shutil
import sqlite3
import subprocess
import sys
import threading
from types import SimpleNamespace
from urllib.parse import urlparse

import pytest
import yaml

from seed_search.realm import resources, runner
from seed_search.web import server


class FakeProc:
    def __init__(self):
        self.stdout = io.StringIO('{"completed_seeds": 1000}\n')
        self.stderr = io.StringIO('')
        self.returncode = 0
        self.killed = False
        self.waited_timeout = None

    def poll(self):
        return None if not self.killed else self.returncode

    def wait(self, timeout=None):
        self.waited_timeout = timeout
        return self.returncode

    def terminate(self):
        self.returncode = -15

    def kill(self):
        self.killed = True
        self.returncode = -9


def test_scan_child_keeps_server_runtime_with_replaced_pythonpath(tmp_path, monkeypatch):
    old_python = tmp_path / '.venv' / 'bin' / 'python'
    old_python.parent.mkdir(parents=True)
    old_python.write_text('obsolete runtime must not be selected')
    monkeypatch.setattr(server, 'PROJECT_ROOT', tmp_path)
    command = server.SweepManager._scan_command(tmp_path / 'policy.yaml', tmp_path, 1, 0, 1, 1, 0)
    assert command[0] == sys.executable
    env = server.SweepManager._launch_environment()
    env['PYTHONPATH'] = str(tmp_path / 'src')
    probe = subprocess.run([command[0], '-c',
        'import json,sqlite3,_sqlite3;print(json.dumps([sqlite3.sqlite_version,'
        'sqlite3.connect(":memory:").execute("select sqlite_source_id()").fetchone()[0],_sqlite3.__file__]))'],
        env=env, capture_output=True, text=True, timeout=10, check=True)
    import _sqlite3
    assert json.loads(probe.stdout) == [sqlite3.sqlite_version,
        sqlite3.connect(':memory:').execute('select sqlite_source_id()').fetchone()[0], _sqlite3.__file__]


def test_start_sweep_cleanup_on_popen_failure(monkeypatch, tmp_path):
    monkeypatch.setattr(server, 'RUNS_DIR', tmp_path)

    def fail_popen(*args, **kwargs):
        raise OSError("Exec format error")

    monkeypatch.setattr(server.subprocess, 'Popen', fail_popen)

    manager = server.SweepManager()
    result = manager.start_sweep(count=1)
    assert not result['ok']
    assert "Exec format error" in result['error']
    assert manager.status == "error"
    assert manager.process is None
    # Partial directory must be cleaned up
    run_dir = tmp_path / manager.run_id
    assert not run_dir.exists()

    # Verify locks were released and manager can attempt next sweep
    monkeypatch.setattr(server.subprocess, 'Popen', lambda *a, **kw: FakeProc())
    success = manager.start_sweep(count=1)
    assert success['ok']
    assert manager.status == "running"
    manager.stop_sweep()


def test_stop_sweep_kills_and_waits_and_guards_racing_start(monkeypatch, tmp_path):
    monkeypatch.setattr(server, 'RUNS_DIR', tmp_path)
    manager = server.SweepManager()
    proc = FakeProc()
    manager.process = proc
    manager.status = "running"
    manager.run_id = "test-run"

    res = manager.stop_sweep()
    assert res['ok']
    assert res['status'] == "stopped"
    assert proc.killed is True
    assert proc.waited_timeout == 2.0
    assert manager.process is None
    assert manager.status == "stopped"

    # Verify that stopping status guards against concurrent start
    manager.status = "stopping"
    start_res = manager.start_sweep(count=1)
    assert not start_res['ok']
    assert "currently stopping" in start_res['error']


def test_dead_prng_functions_deleted():
    assert not hasattr(server, 'predict_candidate_ravines')
    assert not hasattr(server, 'predict_candidate_cave_clusters')
    assert not hasattr(server, 'get_curated_or_historical_candidates')


def test_telemetry_rss_platform_scaling(monkeypatch):
    manager = server.SweepManager()
    manager.status = "running"

    class MockProc:
        pid = 12345
        def poll(self): return None

    manager.process = MockProc()

    # Simulate process_tree_resources unavailable so it falls back to RUSAGE_SELF
    monkeypatch.setattr(server, 'process_tree_resources', lambda pid: {'available': False})

    # SELF RSS belongs to the website and cannot stand in for the scan child.
    status = manager.get_status()
    assert status['memoryRssGib'] is None


def test_candidate_canonical_ranking_and_tristate_terrain(tmp_path):
    manager = server.SweepManager()
    run_dir = tmp_path / "web-sweep-canonical"
    run_dir.mkdir()
    manager.run_dir = run_dir

    db_path = run_dir / "realm.sqlite"
    with sqlite3.connect(db_path) as conn:
        conn.execute("CREATE TABLE candidates (id TEXT PRIMARY KEY, idx TEXT, seed TEXT, qualification TEXT, result TEXT)")
        conn.execute("CREATE TABLE variants (candidate_id TEXT, variant TEXT, center TEXT, result TEXT, PRIMARY KEY(candidate_id, variant, center))")
        conn.execute("""
            CREATE VIEW candidate_leaderboard_view AS
            SELECT id, idx, seed, qualification, result,
                   CAST(json_extract(result, '$.retention.classification') AS TEXT) AS retention_classification,
                   CAST(json_extract(result, '$.ranking_tier') AS INTEGER) AS ranking_tier,
                   CAST(json_extract(result, '$.unmet_requirements') AS INTEGER) AS unmet_requirements,
                   CAST(json_extract(result, '$.smart_score') AS REAL) AS smart_score
            FROM candidates
        """)

        # Insert 3 candidates with different ranking tiers and unmet requirements
        # Candidate 1: Tier 1, unmet 1, score 80
        cand1_result = {
            "ranking_tier": 1, "unmet_requirements": 1, "smart_score": 80.0,
            "marine_stage": {"status": "DEFERRED"}
        }
        # Candidate 2: Tier 0, unmet 0, score 95
        cand2_result = {
            "ranking_tier": 0, "unmet_requirements": 0, "smart_score": 95.0,
            "marine_stage": {"status": "PREDICTED"}
        }
        # Candidate 3: Tier 1, unmet 0, score 70
        cand3_result = {
            "ranking_tier": 1, "unmet_requirements": 0, "smart_score": 70.0,
            "marine_stage": {"status": "DEFERRED"}
        }

        conn.execute("INSERT INTO candidates VALUES ('c1', '0', '1001', 'PREDICTED', ?)", (json.dumps(cand1_result),))
        conn.execute("INSERT INTO candidates VALUES ('c2', '1', '1002', 'VERIFIED', ?)", (json.dumps(cand2_result),))
        conn.execute("INSERT INTO candidates VALUES ('c3', '2', '1003', 'PREDICTED', ?)", (json.dumps(cand3_result),))

        # Variants:
        # c2 has passed terrain (geometry_pass = 1)
        conn.execute("INSERT INTO variants VALUES ('c2', 'v1', '[0,0]', ?)",
                     (json.dumps({"result": {"geometry_pass": 1}}),))
        # c1 has failed terrain (geometry_pass = 0)
        conn.execute("INSERT INTO variants VALUES ('c1', 'v1', '[0,0]', ?)",
                     (json.dumps({"result": {"geometry_pass": 0}}),))
        # c3 has no variant row -> pending

    manager._query_sqlite_candidates()
    cands = manager.candidates
    assert len(cands) == 3

    # Canonical order: ORDER BY ranking_tier, unmet_requirements, smart_score DESC, id
    # 1st should be c2 (tier 0, unmet 0, score 95)
    # 2nd should be c3 (tier 1, unmet 0, score 70)
    # 3rd should be c1 (tier 1, unmet 1, score 80)
    assert [c['seed'] for c in cands] == ['1002', '1003', '1001']

    c2 = cands[0]
    assert c2['rankingTier'] == 0
    assert c2['unmetRequirements'] == 0
    assert c2['terrainPassed'] is True
    assert c2['terrainStatus'] == 'passed'
    # Crucial: marineStatus must NOT be automatically overwritten to EVALUATED on terrain pass
    assert c2['marineStatus'] == 'PREDICTED'

    c3 = cands[1]
    assert c3['rankingTier'] == 1
    assert c3['unmetRequirements'] == 0
    assert c3['terrainPassed'] is None
    assert c3['terrainStatus'] == 'pending'

    c1 = cands[2]
    assert c1['rankingTier'] == 1
    assert c1['unmetRequirements'] == 1
    assert c1['terrainPassed'] is False
    assert c1['terrainStatus'] == 'failed'


def test_list_runs_mtime_caching(tmp_path, monkeypatch):
    monkeypatch.setattr(server, 'RUNS_DIR', tmp_path)
    from test_web_server_evidence import make_saved_web_run

    name, directory = make_saved_web_run(tmp_path)
    manager = server.SweepManager()

    call_count = [0]
    orig_saved_run = manager._saved_run

    def tracked_saved_run(run_id):
        call_count[0] += 1
        return orig_saved_run(run_id)

    monkeypatch.setattr(manager, '_saved_run', tracked_saved_run)

    # First call must populate cache
    runs1 = manager.list_runs()
    assert len(runs1['runs']) == 1
    assert call_count[0] == 1

    # Second call should use cache
    runs2 = manager.list_runs()
    assert len(runs2['runs']) == 1
    assert call_count[0] == 1


def test_process_tree_resources_and_sample_memory_graceful_fallback(monkeypatch):
    # Simulate ps -axo failing
    def fail_ps(*args, **kwargs):
        raise OSError("ps command not permitted in sandbox")

    monkeypatch.setattr(runner.subprocess, 'run', fail_ps)

    # 1. process_tree_resources fallback
    res = runner.process_tree_resources()
    assert res['available'] is False
    assert res['fallback'] == 'rusage_self'
    assert res['rss_bytes'] > 0

    # resources.py wrapper also works
    res_mod = resources.process_tree_resources()
    assert res_mod['available'] is False
    assert res_mod['fallback'] == 'rusage_self'

    # For other PIDs, ps failure returns available: False
    res_other = runner.process_tree_resources(99999)
    assert res_other['available'] is False
    assert 'rss_bytes' not in res_other


def test_post_security_validation():
    from unittest.mock import MagicMock

    class MockHandler:
        def __init__(self, path, headers=None, body=b''):
            self.rfile = io.BytesIO(body)
            self.wfile = io.BytesIO()
            self.path = path
            self.headers = headers or {}
            self.server = MagicMock(server_port=3000)
            self.responses = []
            self.resp_headers = []

        def send_response(self, code, message=None):
            self.responses.append(code)

        def send_header(self, keyword, value):
            self.resp_headers.append((keyword, value))

        def end_headers(self):
            pass

    # 1. Sec-Fetch-Site: cross-site -> 403
    h_sec = MockHandler('/api/sweep/start', {'Sec-Fetch-Site': 'cross-site'})
    server.WebSearchHandler.do_POST(h_sec)
    assert h_sec.responses[0] == 403
    assert 'Cross-site' in json.loads(h_sec.wfile.getvalue().decode())['error']

    # 2. Disallowed Origin -> 403
    h_origin = MockHandler('/api/sweep/start', {'Origin': 'http://evil.com'})
    server.WebSearchHandler.do_POST(h_origin)
    assert h_origin.responses[0] == 403
    assert 'Origin is not allowed' in json.loads(h_origin.wfile.getvalue().decode())['error']

    # 3. Disallowed Referer -> 403
    h_ref = MockHandler('/api/sweep/start', {'Referer': 'http://evil.com/page'})
    server.WebSearchHandler.do_POST(h_ref)
    assert h_ref.responses[0] == 403
    assert 'Referer is not allowed' in json.loads(h_ref.wfile.getvalue().decode())['error']

    # 4. Allowed Origin localhost:3000 -> accepted
    h_good_orig = MockHandler('/api/sweep/stop', {'Origin': 'http://localhost:3000'})
    server.WebSearchHandler.do_POST(h_good_orig)
    assert h_good_orig.responses[0] == 200

    # 5. Bodyless /api/sweep/stop with missing Content-Length -> 200, safe handling
    h_no_cl = MockHandler('/api/sweep/stop', {})
    server.WebSearchHandler.do_POST(h_no_cl)
    assert h_no_cl.responses[0] == 200
    assert json.loads(h_no_cl.wfile.getvalue().decode())['ok'] is False  # no active sweep

    # 6. Bodyless /api/sweep/stop with Content-Length: 0 -> 200
    h_cl_zero = MockHandler('/api/sweep/stop', {'Content-Length': '0'})
    server.WebSearchHandler.do_POST(h_cl_zero)
    assert h_cl_zero.responses[0] == 200

    # The website cannot launch terrain filtering in baseline-only mode.
    h_terrain = MockHandler('/api/terrain/start', {'Content-Length': '2'}, b'{}')
    server.WebSearchHandler.do_POST(h_terrain)
    assert h_terrain.responses[0] == 404


def test_candidate_biome_grid_endpoint():
    from unittest.mock import MagicMock

    class MockGetHandler:
        def __init__(self, path):
            self.path = path
            self.wfile = io.BytesIO()
            self.headers = {}
            self.server = MagicMock(server_port=3000)
            self.responses = []

        def send_response(self, code, message=None):
            self.responses.append(code)

        def send_header(self, k, v):
            pass

        def end_headers(self):
            pass

    # 1. Missing seed -> 400
    h_bad = MockGetHandler('/api/candidate/biome-grid')
    server.WebSearchHandler.do_GET(h_bad)
    assert h_bad.responses[0] == 400

    # 2. Valid seed -> 200 with authentic grid and names
    h_good = MockGetHandler('/api/candidate/biome-grid?seed=12345&dimension=overworld')
    server.WebSearchHandler.do_GET(h_good)
    assert h_good.responses[0] == 200
    data = json.loads(h_good.wfile.getvalue().decode())
    assert data['ok'] is True
    assert data['seed'] == '12345'
    assert len(data['grid']) == 65
    assert len(data['grid'][0]) == 65
    assert 'names' in data
    assert data['approx_height'] is None


def test_biome_grid_river_prediction_never_requests_terrain(monkeypatch):
    import numpy as np
    from seed_search import backend

    class BiomeOnlyBackend:
        def __init__(self, seed):
            assert seed == 456

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def grid(self, **kwargs):
            raise AssertionError('Terrain grid must not run')

        def biome_points(self, points, dimension):
            assert dimension == 0 and len(points) == 65 * 65
            values = np.zeros(len(points), dtype=np.int32)
            values[0] = 7
            values[1] = 8
            return values

    monkeypatch.setattr(backend, 'Backend', BiomeOnlyBackend)
    monkeypatch.setattr(backend, 'biome_name', lambda value: {0: 'plains', 7: 'river', 8: 'frozen_river'}[value])
    server.MANAGER._biome_grid_cache.clear()

    class Handler:
        path = '/api/candidate/biome-grid?seed=456&dimension=overworld'
        wfile = io.BytesIO()
        responses = []
        def send_response(self, code, message=None):
            self.responses.append(code)
        def send_header(self, key, value):
            pass
        def end_headers(self):
            pass

    handler = Handler()
    server.WebSearchHandler.do_GET(handler)
    data = json.loads(handler.wfile.getvalue())
    assert handler.responses == [200]
    assert data['names']['7'] == 'river' and data['names']['8'] == 'frozen_river'
    assert data['approx_height'] is None


def _make_legacy_test_db(db_path, num_rows=3):
    with sqlite3.connect(db_path) as conn:
        conn.execute("CREATE TABLE candidates (id TEXT PRIMARY KEY, idx TEXT, seed TEXT, qualification TEXT, result TEXT)")
        conn.execute("CREATE TABLE variants (candidate_id TEXT, variant TEXT, center TEXT, result TEXT, PRIMARY KEY(candidate_id, variant, center))")
        conn.execute("""
            CREATE VIEW candidate_leaderboard_view AS
            SELECT id, idx, seed, qualification, result,
                   CAST(json_extract(result, '$.retention.classification') AS TEXT) AS retention_classification,
                   CAST(json_extract(result, '$.ranking_tier') AS INTEGER) AS ranking_tier,
                   CAST(json_extract(result, '$.unmet_requirements') AS INTEGER) AS unmet_requirements,
                   CAST(json_extract(result, '$.smart_score') AS REAL) AS smart_score
            FROM candidates
        """)
        for i in range(num_rows):
            raw = {
                "ranking_tier": 0, "unmet_requirements": 0, "smart_score": 100.0 - i,
                "marine_stage": {"status": "PREDICTED"}
            }
            conn.execute("INSERT INTO candidates VALUES (?, ?, ?, 'PREDICTED', ?)",
                         (f"c{i}", str(i), f"100{i}", json.dumps(raw)))


def test_candidate_page_legacy_db_primary_and_reserve(tmp_path):
    run_dir = tmp_path / "legacy-run"
    run_dir.mkdir()
    _make_legacy_test_db(run_dir / "realm.sqlite", num_rows=3)

    manager = server.SweepManager()
    manager.run_dir = run_dir
    manager.run_id = "legacy-run"

    # Primary view returns legacy candidates page (3 rows)
    primary = manager.candidate_page(view="primary")
    assert primary['total'] == 3
    assert len(primary['candidates']) == 3
    assert 'candidate_policy' not in primary

    # Reserve view returns empty
    reserve = manager.candidate_page(view="reserve")
    assert reserve['total'] == 0
    assert reserve['candidates'] == []

    # API handler returns 200 for both views
    from unittest.mock import MagicMock
    class MockGet:
        def __init__(self, path):
            self.path = path
            self.wfile = io.BytesIO()
            self.headers = {}
            self.server = MagicMock(server_port=3000)
            self.responses = []
        def send_response(self, code, message=None): self.responses.append(code)
        def send_header(self, k, v): pass
        def end_headers(self): pass

    old_manager = server.MANAGER
    server.MANAGER = manager
    try:
        h_pri = MockGet('/api/candidates?view=primary')
        server.WebSearchHandler.do_GET(h_pri)
        assert h_pri.responses == [200]
        data_pri = json.loads(h_pri.wfile.getvalue().decode())
        assert data_pri['total'] == 3
        assert len(data_pri['candidates']) == 3

        h_res = MockGet('/api/candidates?view=reserve')
        server.WebSearchHandler.do_GET(h_res)
        assert h_res.responses == [200]
        data_res = json.loads(h_res.wfile.getvalue().decode())
        assert data_res['total'] == 0
        assert data_res['candidates'] == []
    finally:
        server.MANAGER = old_manager


def test_candidate_page_modern_valid_factor2_and_paging(tmp_path):
    run_dir = tmp_path / "modern-factor2-run"
    run_dir.mkdir()
    db_path = run_dir / "realm.sqlite"
    _make_legacy_test_db(db_path, num_rows=2)

    with sqlite3.connect(db_path) as conn:
        conn.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
        policy_data = {
            "top_k": 2,
            "candidate_capacity": 4,
            "reserve_factor": 2,
            "historically_complete": True,
        }
        conn.execute("INSERT INTO meta VALUES ('top_selection', ?)", (json.dumps(policy_data),))
        conn.execute("CREATE TABLE top_candidates (rank INTEGER PRIMARY KEY, seed TEXT, score REAL, result TEXT)")
        for r in range(1, 5):
            res_obj = {
                "ranking_tier": 0,
                "unmet_requirements": 0,
                "anchors": [{"id": f"tc-{r}", "ranking_tier": 0, "unmet_requirements": 0}],
            }
            conn.execute("INSERT INTO top_candidates VALUES (?, ?, ?, ?)",
                         (r, f"200{r}", 90.0 - r, json.dumps(res_obj)))

    manager = server.SweepManager()
    manager.run_dir = run_dir
    manager.run_id = "modern-factor2-run"

    # Primary returns top_k=2 candidates (ranks 1, 2)
    primary = manager.candidate_page(view="primary", limit=10, offset=0)
    assert primary['total'] == 2
    assert primary['primary_count'] == 2
    assert primary['reserve_count'] == 2
    assert primary['view'] == 'primary'
    assert len(primary['candidates']) == 2
    assert [c['seed'] for c in primary['candidates']] == ['2001', '2002']

    # Reserve returns reserve_count=2 candidates (ranks 3, 4)
    reserve = manager.candidate_page(view="reserve", limit=10, offset=0)
    assert reserve['total'] == 2
    assert reserve['view'] == 'reserve'
    assert len(reserve['candidates']) == 2
    assert [c['seed'] for c in reserve['candidates']] == ['2003', '2004']

    # Paging: limit=1, offset=1 on primary -> 1 candidate (rank 2)
    paged = manager.candidate_page(view="primary", limit=1, offset=1)
    assert paged['total'] == 2
    assert paged['limit'] == 1
    assert paged['offset'] == 1
    assert len(paged['candidates']) == 1
    assert paged['candidates'][0]['seed'] == '2002'


def test_candidate_page_modern_valid_factor1(tmp_path):
    run_dir = tmp_path / "modern-factor1-run"
    run_dir.mkdir()
    db_path = run_dir / "realm.sqlite"
    _make_legacy_test_db(db_path, num_rows=3)

    with sqlite3.connect(db_path) as conn:
        conn.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
        policy_data = {
            "top_k": 3,
            "candidate_capacity": 3,
            "reserve_factor": 1,
            "historically_complete": True,
        }
        conn.execute("INSERT INTO meta VALUES ('top_selection', ?)", (json.dumps(policy_data),))

    manager = server.SweepManager()
    manager.run_dir = run_dir
    manager.run_id = "modern-factor1-run"

    # Valid factor 1 preserves legacy logic
    primary = manager.candidate_page(view="primary")
    assert primary['total'] == 3
    assert len(primary['candidates']) == 3

    # Reserve view is empty
    reserve = manager.candidate_page(view="reserve")
    assert reserve['total'] == 0
    assert reserve['candidates'] == []


def test_candidate_page_corruption_and_missing_reserve_explicit_503(tmp_path):
    from unittest.mock import MagicMock
    class MockGet:
        def __init__(self, path):
            self.path = path
            self.wfile = io.BytesIO()
            self.headers = {}
            self.server = MagicMock(server_port=3000)
            self.responses = []
        def send_response(self, code, message=None): self.responses.append(code)
        def send_header(self, k, v): pass
        def end_headers(self): pass

    old_manager = server.MANAGER

    # Case 1: Malformed declared policy
    run_malformed = tmp_path / "run-malformed"
    run_malformed.mkdir()
    with sqlite3.connect(run_malformed / "realm.sqlite") as conn:
        conn.execute("CREATE TABLE candidates (id TEXT PRIMARY KEY, idx TEXT, seed TEXT, qualification TEXT, result TEXT)")
        conn.execute("CREATE VIEW candidate_leaderboard_view AS SELECT id, idx, seed, qualification, result, 0 AS ranking_tier, 0 AS unmet_requirements, 50.0 AS smart_score FROM candidates")
        conn.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
        conn.execute("INSERT INTO meta VALUES ('top_selection', 'bad-json-value')")

    m_malformed = server.SweepManager()
    m_malformed.run_dir = run_malformed
    m_malformed.run_id = "run-malformed"

    with pytest.raises(server.CandidateReserveError):
        m_malformed.candidate_page(view="primary")

    server.MANAGER = m_malformed
    try:
        h = MockGet('/api/candidates?view=primary')
        server.WebSearchHandler.do_GET(h)
        assert h.responses == [503]
        err = json.loads(h.wfile.getvalue().decode())
        assert 'Malformed' in err['error'] or 'reserve' in err['error']
    finally:
        server.MANAGER = old_manager

    # Case 2: Missing reserve table top_candidates for factor 2
    run_missing = tmp_path / "run-missing-tbl"
    run_missing.mkdir()
    with sqlite3.connect(run_missing / "realm.sqlite") as conn:
        conn.execute("CREATE TABLE candidates (id TEXT PRIMARY KEY, idx TEXT, seed TEXT, qualification TEXT, result TEXT)")
        conn.execute("CREATE VIEW candidate_leaderboard_view AS SELECT id, idx, seed, qualification, result, 0 AS ranking_tier, 0 AS unmet_requirements, 50.0 AS smart_score FROM candidates")
        conn.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
        conn.execute("INSERT INTO meta VALUES ('top_selection', ?)",
                     (json.dumps({"top_k": 2, "candidate_capacity": 4, "reserve_factor": 2, "historically_complete": True}),))

    m_missing = server.SweepManager()
    m_missing.run_dir = run_missing
    m_missing.run_id = "run-missing-tbl"

    with pytest.raises(server.CandidateReserveError):
        m_missing.candidate_page(view="primary")

    server.MANAGER = m_missing
    try:
        h = MockGet('/api/candidates?view=primary')
        server.WebSearchHandler.do_GET(h)
        assert h.responses == [503]
    finally:
        server.MANAGER = old_manager

    # Case 3: Corrupt row in top_candidates
    run_corrupt = tmp_path / "run-corrupt-row"
    run_corrupt.mkdir()
    with sqlite3.connect(run_corrupt / "realm.sqlite") as conn:
        conn.execute("CREATE TABLE candidates (id TEXT PRIMARY KEY, idx TEXT, seed TEXT, qualification TEXT, result TEXT)")
        conn.execute("CREATE VIEW candidate_leaderboard_view AS SELECT id, idx, seed, qualification, result, 0 AS ranking_tier, 0 AS unmet_requirements, 50.0 AS smart_score FROM candidates")
        conn.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
        conn.execute("INSERT INTO meta VALUES ('top_selection', ?)",
                     (json.dumps({"top_k": 2, "candidate_capacity": 4, "reserve_factor": 2, "historically_complete": True}),))
        conn.execute("CREATE TABLE top_candidates (rank INTEGER PRIMARY KEY, seed TEXT, score REAL, result TEXT)")
        conn.execute("INSERT INTO top_candidates VALUES (1, '123', 90.0, 'corrupt-raw-json')")

    m_corrupt = server.SweepManager()
    m_corrupt.run_dir = run_corrupt
    m_corrupt.run_id = "run-corrupt-row"

    with pytest.raises(server.CandidateReserveError):
        m_corrupt.candidate_page(view="primary")

    server.MANAGER = m_corrupt
    try:
        h = MockGet('/api/candidates?view=primary')
        server.WebSearchHandler.do_GET(h)
        assert h.responses == [503]
    finally:
        server.MANAGER = old_manager


def test_candidate_page_call_compatibility(monkeypatch):
    manager = server.SweepManager()
    manager.run_dir = Path("/tmp/fake")
    manager.run_id = "fake-run"

    called = []
    def mock_read_candidate_page(run_dir, run_id, generation, limit, offset):
        called.append((run_dir, run_id, generation, limit, offset))
        return {'candidates': [], 'total': 0, 'offset': offset, 'limit': limit}

    monkeypatch.setattr(manager, '_read_candidate_page', mock_read_candidate_page)
    res = manager.candidate_page(50, 10)
    assert len(called) == 1
    assert called[0][3] == 50
    assert called[0][4] == 10
    assert res['total'] == 0
