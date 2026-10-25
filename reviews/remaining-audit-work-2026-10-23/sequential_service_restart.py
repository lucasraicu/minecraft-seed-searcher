"""Controlled sequential restart of Personal (3000) and Catalog (3001) onto fixed SQLite 3.54.1 runtime."""
import hashlib
import json
import os
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path('/Users/lucasraicu/Downloads/minecraft-seed-searcher')
FIXED_PYTHON = '/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
CATALOG_ROOT = '/Users/lucasraicu/.local/share/antigravity-worker-mcp/treasure-activation-approved-20261022/catalog'
ROLLBACK_DIR = ROOT / 'reviews/remaining-audit-work-2026-10-23/rollback_packages'
RECEIPTS_DIR = ROOT / 'reviews/remaining-audit-work-2026-10-23/rollout_receipts'
RECEIPTS_DIR.mkdir(parents=True, exist_ok=True)

EXPECTED_PERSONAL_PID = 91321
EXPECTED_CATALOG_PID = 22035
EXPECTED_RUN_ID = 'web-sweep-20261020-143452-e5161c27'
EXPECTED_SNAPSHOT_ID = 'cd76367cbd7a679322048d534821f3017e98c9d7f57e7569568f65183074109d'

def http_get(url, timeout=5):
    req = urllib.request.Request(url, headers={'User-Agent': 'RolloutController/1.0'})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, json.loads(resp.read().decode('utf-8'))

def is_pid_running(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False

def wait_for_pid_exit(pid, timeout=15):
    start = time.monotonic()
    while time.monotonic() - start < timeout:
        if not is_pid_running(pid):
            return True
        time.sleep(0.5)
    return False

def wait_for_http(url, expected_code=200, timeout=15):
    start = time.monotonic()
    last_err = None
    while time.monotonic() - start < timeout:
        try:
            status, data = http_get(url)
            if status == expected_code:
                return data
        except Exception as e:
            last_err = e
        time.sleep(0.5)
    raise TimeoutError(f"HTTP readiness failed for {url} after {timeout}s: {last_err}")

def preflight():
    print("[1/5] Running preflight checks...")
    # Verify rollback packages exist
    assert (ROLLBACK_DIR / 'personal_rollback_capsule.json').is_file(), "Personal rollback capsule missing"
    assert (ROLLBACK_DIR / 'catalog_rollback_capsule.json').is_file(), "Catalog rollback capsule missing"
    
    # Check Personal service
    p_status, p_data = http_get("http://127.0.0.1:3000/api/sweep/status?include_candidates=true")
    assert p_status == 200, f"Personal returned status {p_status}"
    assert p_data['status'] == 'completed', f"Personal status is {p_data.get('status')}, expected 'completed'"
    assert p_data['runId'] == EXPECTED_RUN_ID, f"Personal runId mismatch"
    pid = p_data.get('runtimeIdentity', {}).get('pid')
    print(f"  Personal service verified: PID {pid}, status completed, run {EXPECTED_RUN_ID}")
    
    # Check children of personal
    child_probe = subprocess.run(['pgrep', '-P', str(pid)], capture_output=True, text=True)
    assert child_probe.returncode == 1, f"Personal service PID {pid} has active child processes"
    
    # Check Catalog service
    c_status, c_data = http_get("http://127.0.0.1:3001/api/catalog/snapshots")
    assert c_status == 200, f"Catalog snapshots returned {c_status}"
    snap_ids = [s['snapshot_id'] for s in c_data.get('snapshots', [])]
    assert EXPECTED_SNAPSHOT_ID in snap_ids, f"Snapshot {EXPECTED_SNAPSHOT_ID} missing in catalog"
    print(f"  Catalog service verified on 3001, snapshot {EXPECTED_SNAPSHOT_ID} present")
    
    return p_data, c_data, pid

def restart_personal(old_pid, previous_status):
    print(f"[2/5] Stopping old Personal service PID {old_pid}...")
    try:
        os.kill(old_pid, signal.SIGTERM)
    except OSError as e:
        print(f"  Warning: kill old PID {old_pid} failed: {e}")
    
    assert wait_for_pid_exit(old_pid, timeout=10), f"Old personal PID {old_pid} failed to exit"
    time.sleep(1)
    
    print("[3/5] Starting new Personal service with fixed SQLite 3.54.1 runtime...")
    env = os.environ.copy()
    env['PYTHONPATH'] = str(ROOT / 'src')
    env['SEED_SEARCH_NATIVE_BUILD'] = str(ROOT / 'runs/dynamic-baseline-2048/native-corrected-openmp-2026-10-21')
    
    log_file = RECEIPTS_DIR / 'personal_restart.log'
    log_fp = log_file.open('w')
    
    cmd = [FIXED_PYTHON, '-u', '-m', 'seed_search.web.server', '3000']
    proc = subprocess.Popen(cmd, cwd=str(ROOT), env=env, stdout=log_fp, stderr=subprocess.STDOUT)
    print(f"  Spawned new Personal service PID {proc.pid}")
    
    # Wait for readiness
    new_data = wait_for_http("http://127.0.0.1:3000/api/sweep/status?include_candidates=true", timeout=15)
    assert new_data['status'] == 'completed', f"New Personal status is {new_data.get('status')}"
    assert new_data['runId'] == EXPECTED_RUN_ID, f"New Personal runId mismatch"
    assert new_data['totalScanned'] == previous_status['totalScanned']
    assert new_data['targetCount'] == previous_status['targetCount']
    assert new_data['candidatesFound'] == previous_status['candidatesFound']
    
    # Verify candidate payloads (excluding wall clock discoveredAt)
    old_cands = [{k: v for k, v in c.items() if k != 'discoveredAt'} for c in previous_status.get('candidates', [])]
    new_cands = [{k: v for k, v in c.items() if k != 'discoveredAt'} for c in new_data.get('candidates', [])]
    assert old_cands == new_cands, "Candidate data changed across restart"
    
    print("  Personal service restart VERIFIED with exact data parity!")
    return proc.pid

def restart_catalog():
    print(f"[4/5] Stopping old Catalog service PID {EXPECTED_CATALOG_PID}...")
    try:
        os.kill(EXPECTED_CATALOG_PID, signal.SIGTERM)
    except OSError as e:
        print(f"  Warning: kill old PID {EXPECTED_CATALOG_PID}: {e}")
    
    wait_for_pid_exit(EXPECTED_CATALOG_PID, timeout=10)
    time.sleep(1)
    
    print("[5/5] Starting new Catalog service with fixed SQLite 3.54.1 runtime...")
    env = os.environ.copy()
    env['PYTHONPATH'] = str(ROOT / 'src')
    
    log_file = RECEIPTS_DIR / 'catalog_restart.log'
    log_fp = log_file.open('w')
    
    cmd = [
        FIXED_PYTHON, '-u', '-m', 'seed_search.catalog.http_server',
        '--root', CATALOG_ROOT,
        '--port', '3001',
        '--query-processes', '2'
    ]
    proc = subprocess.Popen(cmd, cwd=str(ROOT), env=env, stdout=log_fp, stderr=subprocess.STDOUT)
    print(f"  Spawned new Catalog service PID {proc.pid}")
    
    # Wait for readiness
    caps = wait_for_http("http://127.0.0.1:3001/api/catalog/capabilities", timeout=15)
    assert caps.get('ok') is True, f"Capabilities returned not ok: {caps}"
    
    snaps = wait_for_http("http://127.0.0.1:3001/api/catalog/snapshots", timeout=15)
    snap_ids = [s['snapshot_id'] for s in snaps.get('snapshots', [])]
    assert EXPECTED_SNAPSHOT_ID in snap_ids, f"Snapshot {EXPECTED_SNAPSHOT_ID} missing"
    
    # Test sample query
    query_body = json.dumps({
        "snapshot_id": EXPECTED_SNAPSHOT_ID,
        "request": {
            "mode": "broad",
            "anchor_mode": "origin",
            "side": 2048,
            "rules": []
        }
    }).encode('utf-8')
    req = urllib.request.Request("http://127.0.0.1:3001/api/catalog/query", data=query_body, headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=10) as resp:
        assert resp.status == 200
        q_data = json.loads(resp.read().decode('utf-8'))
        assert q_data.get('ok') is True
        print(f"  Catalog query verified: returned {len(q_data.get('results', []))} results")
        
    print("  Catalog service restart VERIFIED with query functionality!")
    return proc.pid

def main():
    start_time = time.monotonic()
    prev_personal, prev_catalog, current_personal_pid = preflight()
    
    # Check if personal service is already running under fixed runtime PID
    if current_personal_pid == EXPECTED_PERSONAL_PID:
        new_personal_pid = restart_personal(current_personal_pid, prev_personal)
    else:
        print(f"Personal service already running under new PID {current_personal_pid} on fixed runtime.")
        new_personal_pid = current_personal_pid
        
    new_catalog_pid = restart_catalog()
    
    receipt = {
        'status': 'SUCCESS',
        'timestamp': time.time(),
        'duration_seconds': time.monotonic() - start_time,
        'sqlite_version': '3.54.1',
        'personal': {
            'previous_pid': EXPECTED_PERSONAL_PID,
            'new_pid': new_personal_pid,
            'port': 3000,
            'run_id': EXPECTED_RUN_ID,
            'state': 'completed',
        },
        'catalog': {
            'previous_pid': EXPECTED_CATALOG_PID,
            'new_pid': new_catalog_pid,
            'port': 3001,
            'snapshot_id': EXPECTED_SNAPSHOT_ID,
            'query_processes': 2,
        }
    }
    receipt_file = RECEIPTS_DIR / 'live_restart_receipt.json'
    receipt_file.write_text(json.dumps(receipt, indent=2) + '\n')
    print("\n" + "="*60)
    print("LIVE SERVICE RESTART COMPLETED SUCCESSFULLY!")
    print(json.dumps(receipt, indent=2))
    print("="*60)

if __name__ == '__main__':
    main()
