"""Catalog backup, restore verification, and concrete rollback capsule generator."""
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import time
import urllib.request
from pathlib import Path

ROOT = Path('/Users/lucasraicu/Downloads/minecraft-seed-searcher')
CATALOG_ROOT = Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/treasure-activation-approved-20261022/catalog')
OUT = ROOT / 'reviews/remaining-audit-work-2026-10-23/rollback_packages'
OUT.mkdir(parents=True, exist_ok=True)

started = time.monotonic()

def check_timeout():
    if time.monotonic() - started > 120:
        raise TimeoutError('Catalog backup exceeded 120 seconds')

def get_logical_hash(conn):
    h = hashlib.sha256()
    for line in conn.iterdump():
        check_timeout()
        h.update(line.encode('utf-8'))
        h.update(b'\n')
    return h.hexdigest()

def backup_catalog_sqlite(source_db: Path, dest_db: Path, restore_db: Path):
    assert source_db.is_file() and not source_db.is_symlink()
    receipt = {
        'source': str(source_db),
        'destination': str(dest_db),
        'runtime_sqlite_version': sqlite3.sqlite_version,
    }
    with sqlite3.connect(source_db.as_uri() + '?mode=ro', uri=True) as original:
        original.execute('BEGIN')
        data_ver = original.execute('PRAGMA data_version').fetchone()[0]
        
        with sqlite3.connect(str(dest_db)) as backup:
            original.backup(backup, pages=256, progress=lambda *_: check_timeout())
            assert backup.execute('PRAGMA integrity_check').fetchall() == [('ok',)]
            receipt['logical_sha256'] = get_logical_hash(original)
            assert get_logical_hash(backup) == receipt['logical_sha256']
            receipt['tables'] = {
                name: backup.execute(f'SELECT count(*) FROM "{name.replace(chr(34), chr(34)*2)}"').fetchone()[0]
                for (name,) in backup.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
            }
        original.rollback()
        assert original.execute('PRAGMA data_version').fetchone()[0] == data_ver

    # Secondary physical restore verification
    with sqlite3.connect(str(dest_db)) as backup, sqlite3.connect(str(restore_db)) as restored:
        backup.backup(restored, pages=256, progress=lambda *_: check_timeout())
        assert restored.execute('PRAGMA integrity_check').fetchall() == [('ok',)]
        assert get_logical_hash(restored) == receipt['logical_sha256']

    return receipt

def build_rollback_capsules():
    # Read inventory
    inv_path = Path('/Users/lucasraicu/Downloads/minecraft-remaining-audit-20261023/ROLLOUT_LIVE_INVENTORY.json')
    inventory = json.loads(inv_path.read_text())
    
    # 1. Catalog Backup
    cat_out = OUT / 'catalog'
    cat_out.mkdir(parents=True, exist_ok=True)
    source_sqlite = cat_out / 'source_harvest.sqlite'
    if not source_sqlite.exists():
        shutil.copy2(CATALOG_ROOT / 'harvest.sqlite', source_sqlite)
    backup_sqlite = cat_out / 'harvest.sqlite'
    restore_sqlite = cat_out / 'restored.sqlite'
    
    sqlite_receipt = backup_catalog_sqlite(source_sqlite, backup_sqlite, restore_sqlite)
    
    # Copy binding & config
    current_json = CATALOG_ROOT / 'automation/current.json'
    config_json = CATALOG_ROOT / 'automation/configuration.json'
    shutil.copy2(current_json, cat_out / 'current.json')
    shutil.copy2(config_json, cat_out / 'configuration.json')
    
    current_data = json.loads(current_json.read_text())
    config_data = json.loads(config_json.read_text())
    
    # Verify referenced snapshot artifact exists
    rel_key = current_data['artifact']['relative_key']
    snap_artifact = cat_out / 'snapshot_artifact.json.gz'
    if not snap_artifact.exists():
        shutil.copy2(CATALOG_ROOT / 'automation/objects' / rel_key, snap_artifact)
    assert snap_artifact.is_file(), f'Snapshot artifact missing: {snap_artifact}'
    actual_hash = hashlib.sha256(snap_artifact.read_bytes()).hexdigest()
    assert actual_hash == current_data['artifact']['sha256'], 'Snapshot artifact SHA mismatch'
    
    catalog_service_info = [s for s in inventory['services'] if s['pid'] == 22035][0]
    personal_service_info = [s for s in inventory['services'] if s['pid'] == 91321][0]
    
    catalog_capsule = {
        'service': 'catalog',
        'pid': 22035,
        'port': 3001,
        'state_at_inventory': catalog_service_info['service_status']['state'],
        'cmdline': catalog_service_info['cmdline'],
        'exe': catalog_service_info['exe'],
        'cwd': catalog_service_info['cwd'],
        'runtime_environment': catalog_service_info['runtime_environment'],
        'environment_keys': catalog_service_info['environment_keys'],
        'environment_digest': catalog_service_info['environment_digest'],
        'catalog_root': str(CATALOG_ROOT),
        'snapshot_id': current_data['snapshot_id'],
        'policy_revision': config_data['policy_revision'],
        'sqlite_backup': sqlite_receipt,
        'snapshot_artifact': {
            'relative_key': rel_key,
            'sha256': current_data['artifact']['sha256'],
            'verified': True,
        },
        'status': 'READY_FOR_ROLLBACK',
    }
    (OUT / 'catalog_rollback_capsule.json').write_text(json.dumps(catalog_capsule, indent=2) + '\n')
    
    # Personal capsule
    personal_recovery_dir = OUT / 'personal'
    personal_receipt = json.loads((personal_recovery_dir / 'receipt.json').read_text())
    personal_reader = json.loads((personal_recovery_dir / 'reader-verification-summary.json').read_text())
    
    personal_capsule = {
        'service': 'personal',
        'pid': 91321,
        'port': 3000,
        'state_at_inventory': personal_service_info['service_status']['status'],
        'run_id': personal_service_info['service_status']['runId'],
        'cmdline': personal_service_info['cmdline'],
        'exe': personal_service_info['exe'],
        'cwd': personal_service_info['cwd'],
        'runtime_environment': personal_service_info['runtime_environment'],
        'environment_keys': personal_service_info['environment_keys'],
        'environment_digest': personal_service_info['environment_digest'],
        'loaded_server_source_sha256': personal_service_info['service_status']['runtimeIdentity']['loadedServerSourceSha256'],
        'native_build': personal_service_info['service_status']['runtimeIdentity']['nativeBuild'],
        'sqlite_backup': personal_receipt,
        'reader_verification': personal_reader,
        'status': 'READY_FOR_ROLLBACK',
    }
    (OUT / 'personal_rollback_capsule.json').write_text(json.dumps(personal_capsule, indent=2) + '\n')
    
    summary = {
        'status': 'PASS',
        'seconds': time.monotonic() - started,
        'catalog_capsule': str(OUT / 'catalog_rollback_capsule.json'),
        'personal_capsule': str(OUT / 'personal_rollback_capsule.json'),
        'catalog_tables': sqlite_receipt['tables'],
        'snapshot_id': current_data['snapshot_id'],
        'policy_revision': config_data['policy_revision'],
    }
    (OUT / 'rollback_summary.json').write_text(json.dumps(summary, indent=2) + '\n')
    print(json.dumps(summary, indent=2))

if __name__ == '__main__':
    build_rollback_capsules()
