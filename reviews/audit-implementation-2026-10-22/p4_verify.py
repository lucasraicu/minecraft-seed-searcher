import argparse, concurrent.futures, hashlib, json, multiprocessing, os, selectors, sqlite3, subprocess, sys, threading, time
from pathlib import Path

def file_sha256(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest() if p and os.path.exists(p) else ""

def probe_sqlite():
    m, r = getattr(sqlite3, "__file__", ""), getattr(sys.modules.get("_sqlite3"), "__file__", "")
    return {
        "version": sqlite3.sqlite_version, "source_id": sqlite3.connect(":memory:").execute("SELECT sqlite_source_id()").fetchone()[0],
        "sqlite3_path": m, "sqlite3_sha256": file_sha256(m),
        "_sqlite3_path": r, "_sqlite3_sha256": file_sha256(r), "executable": sys.executable,
    }

def run_crash_worker(db_path):
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("CREATE TABLE IF NOT EXISTS crash_test (id INTEGER PRIMARY KEY, v TEXT)")
    conn.executemany("INSERT INTO crash_test (v) VALUES (?)", [(f"c_{i}",) for i in range(50)])
    conn.commit()
    print("COMMITTED_ACK", flush=True)
    conn.execute("BEGIN IMMEDIATE")
    conn.executemany("INSERT INTO crash_test (v) VALUES (?)", [(f"u_{i}",) for i in range(10)])
    print("UNCOMMITTED_READY", flush=True)
    time.sleep(30)

def main():
    p = argparse.ArgumentParser(description="P4 SQLite 3.54.1 Isolated Verification Harness")
    p.add_argument("--output", required=True, type=Path)
    p.add_argument("--old-python", required=True, type=Path)
    p.add_argument("--project-root", required=True, type=Path)
    args = p.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    assert args.output.is_dir(), f"Output must be directory: {args.output}"

    # 1. Identity & Hashes
    parent = probe_sqlite()
    assert parent["version"] == "3.54.1", f"Expected 3.54.1, got {parent['version']}"

    # 2. Spawn pool & child subprocess identity
    mp_ctx = multiprocessing.get_context("spawn")
    with concurrent.futures.ProcessPoolExecutor(1, mp_context=mp_ctx) as pool:
        pool_info = pool.submit(probe_sqlite).result(timeout=20)
    assert pool_info["version"] == "3.54.1" and pool_info["source_id"] == parent["source_id"]

    sub = subprocess.run([sys.executable, str(Path(__file__).resolve()), "--worker-probe"],
                         capture_output=True, text=True, check=True, timeout=20)
    sub_info = json.loads(sub.stdout)
    assert sub_info["version"] == "3.54.1" and sub_info["source_id"] == parent["source_id"]

    # 3. Project imports & instantiation
    sys.path.insert(0, str(args.project_root / "src"))
    from seed_search.catalog.service import CatalogService
    from seed_search.catalog.store import AutomationStore
    cat = CatalogService(str(args.output / "catalog"), query_processes=0)
    cat.close()
    store = AutomationStore(args.output / "store")
    if hasattr(store, "close"): store.close()

    # 4. Concurrency overlap writer & checkpoint on disposable WAL db
    wal_db = args.output / "concurrency_wal.db"
    init_conn = sqlite3.connect(wal_db)
    init_conn.execute("PRAGMA journal_mode=WAL")
    init_conn.execute("CREATE TABLE test_data (id INTEGER PRIMARY KEY, v TEXT)")
    init_conn.close()

    stop_evt, writer_errs = threading.Event(), []
    def writer():
        try:
            c = sqlite3.connect(wal_db, timeout=10)
            for i in range(200):
                if stop_evt.is_set(): break
                c.execute("INSERT INTO test_data (v) VALUES (?)", (f"val_{i}",))
                c.commit()
                time.sleep(0.005)
            c.close()
        except Exception as e:
            writer_errs.append(e)

    def checkpointer():
        try:
            c = sqlite3.connect(wal_db, timeout=10)
            while not stop_evt.is_set():
                c.execute("PRAGMA wal_checkpoint(PASSIVE)")
                time.sleep(0.02)
            c.close()
        except Exception as exc:
            writer_errs.append(exc)

    t_w, t_c = threading.Thread(target=writer), threading.Thread(target=checkpointer)
    t_w.start(); t_c.start()
    t_w.join(timeout=20); stop_evt.set(); t_c.join(timeout=20)
    assert not t_w.is_alive() and not t_c.is_alive() and not writer_errs

    v_conn = sqlite3.connect(wal_db)
    assert v_conn.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
    rows = v_conn.execute("SELECT id, v FROM test_data ORDER BY id").fetchall()
    row_count, data_hash = len(rows), hashlib.sha256(repr(rows).encode()).hexdigest()
    assert row_count == 200
    v_conn.close()

    # 5. Real subprocess kill crash recovery
    crash_db = args.output / "crash_test.db"
    proc = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "--crash-worker", str(crash_db)],
                            stdout=subprocess.PIPE, bufsize=0)
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(proc.stdout, selectors.EVENT_READ)
            for expected in ("COMMITTED_ACK", "UNCOMMITTED_READY"):
                assert selector.select(timeout=20), "Crash worker acknowledgement timed out"
                assert proc.stdout.readline().strip() == expected.encode()
    finally:
        proc.kill(); proc.wait(timeout=10)

    cr_conn = sqlite3.connect(crash_db)
    assert cr_conn.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
    crash_rows = cr_conn.execute("SELECT count(*) FROM crash_test").fetchone()[0]
    assert crash_rows == 50
    cr_conn.close()

    # 6. SQLite backup API to closed backup & restore
    backup_db, restored_db = args.output / "backup.db", args.output / "restored.db"
    s_c, b_c = sqlite3.connect(wal_db), sqlite3.connect(backup_db)
    s_c.backup(b_c); b_c.close(); s_c.close()

    b_c, r_c = sqlite3.connect(backup_db), sqlite3.connect(restored_db)
    b_c.backup(r_c); b_c.close(); r_c.close()

    r_conn = sqlite3.connect(restored_db)
    assert r_conn.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
    assert r_conn.execute("SELECT id, v FROM test_data ORDER BY id").fetchall() == rows
    r_conn.close()

    # 7. Old interpreter validation (PYTHONPATH stripped, read restored backup)
    old_env = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    old_code = (
        "import sqlite3, json, hashlib, sys\n"
        f"conn = sqlite3.connect({str(restored_db)!r})\n"
        "integ = conn.execute('PRAGMA integrity_check').fetchall()\n"
        "rows = conn.execute('SELECT id, v FROM test_data ORDER BY id').fetchall()\n"
        "conn_source = conn.execute('SELECT sqlite_source_id()').fetchone()[0]\nconn.close()\n"
        "print(json.dumps({'version': sqlite3.sqlite_version, 'source_id': conn_source,"
        " 'integrity': integ == [('ok',)], 'count': len(rows), 'hash': hashlib.sha256(repr(rows).encode()).hexdigest()}))\n"
    )
    old_proc = subprocess.run([str(args.old_python), "-c", old_code],
                              env=old_env, capture_output=True, text=True, check=True, timeout=20)
    old_out = json.loads(old_proc.stdout)
    assert old_out["version"] == "3.50.4", f"Expected old 3.50.4, got {old_out['version']}"
    assert old_out["integrity"] is True and old_out["count"] == row_count and old_out["hash"] == data_hash

    # 8. JSON PASS receipt
    receipt = {
        "status": "PASS", "parent": parent, "pool": pool_info, "subprocess": sub_info,
        "wal_concurrency": {"rows": row_count, "hash": data_hash},
        "crash_recovery": {"committed_rows": crash_rows}, "old_runtime": old_out,
    }
    (args.output / "p4_verification_receipt.json").write_text(json.dumps(receipt, indent=2))
    print(json.dumps(receipt, indent=2))

if __name__ == "__main__":
    if "--worker-probe" in sys.argv:
        print(json.dumps(probe_sqlite())); sys.exit(0)
    if "--crash-worker" in sys.argv:
        run_crash_worker(Path(sys.argv[sys.argv.index("--crash-worker") + 1])); sys.exit(0)
    main()
