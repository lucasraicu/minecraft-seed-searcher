"""Export, evidence and history integrity on disposable copies of valid runs."""
import json
import shutil
import sqlite3
import uuid

import pytest

from seed_search.clustering import cli, policy as P, store
from conftest import new_scan


def clone(runs_root, *names):
    """Copies of the calibration run and the named runs under a fresh root (same run ids)."""
    root = runs_root / f'iso-{uuid.uuid4().hex[:8]}'
    root.mkdir()
    for name in ('cal-initial',) + names:
        shutil.copytree(runs_root / name, root / name, ignore=shutil.ignore_patterns('.clustering-writer.lock'))
    return root


def rewrite(path, change):
    """Edit raw-selection.json and recompute every digest it carries, as a careful forger would."""
    out = json.loads((path / 'raw-selection.json').read_text())
    change(out)
    out['identity_digest'] = P.digest(out['identity'])
    out['selection_digest'] = P.digest(store._semantic(out))
    (path / 'raw-selection.json').write_text(json.dumps(out))


def sql(path, *statements):
    conn = sqlite3.connect(path / 'raw.sqlite')
    for s in statements:
        conn.execute(s)
    conn.commit()
    conn.close()


@pytest.fixture(scope='module')
def partial(ext, runs_root, cal_runs):
    path = new_scan(ext, runs_root, 'partial-export', end=256)
    with store.Scan(path, ext) as scan:
        assert scan.run(workers=2, batch=64, limit=128) == 'paused'
    assert not store.export(path, ext)['complete']
    return path


def test_legitimate_exports_are_accepted(runs_root, reference_scan, partial):
    root = clone(runs_root, 'reference', 'partial-export')
    out = store.read_export(root / 'reference', require_complete=True)
    assert out['complete'] and out['fixture'] and not out['production_eligible']
    assert not store.read_export(root / 'partial-export')['complete']
    with pytest.raises(store.StoreError, match='incomplete'):
        store.read_export(root / 'partial-export', require_complete=True)


def _complete(out):
    out['complete'] = True
    out['coverage']['complete'] = True
    out['status'] = 'complete'


def _range(out):
    out['coverage']['end'] = out['coverage']['cursor']
    out['identity']['sampling']['end'] = out['coverage']['cursor']
    _complete(out)


def _members(out):
    out['boards']['overall'] = out['boards']['overall'][1:] + out['boards']['overall'][:1]


def _drop(out):
    out['boards']['rare'].pop()


@pytest.mark.parametrize('run,change,why', [
    ('partial-export', _complete, 'coverage or completion'),
    ('partial-export', _range, 'identity or run differs'),
    ('reference', lambda o: o.update(fixture=False), 'fixture or production eligibility'),
    ('reference', lambda o: o.update(production_eligible=True), 'fixture or production eligibility'),
    ('reference', lambda o: (o['identity'].update(fixture=False, production_eligible=True)), 'identity or run differs'),
    ('reference', _members, 'board membership'),
    ('reference', _drop, 'board membership'),
    ('reference', lambda o: o['counters'].update(insertions=1), 'counters'),
])
def test_forged_exports_are_refused(runs_root, reference_scan, partial, run, change, why):
    root = clone(runs_root, 'reference', 'partial-export')
    rewrite(root / run, change)
    with pytest.raises(store.StoreError, match=why):
        store.read_export(root / run)


def test_export_of_another_run_is_refused(runs_root, reference_scan, partial):
    root = clone(runs_root, 'reference', 'partial-export')
    shutil.copy(root / 'reference' / 'raw-selection.json', root / 'partial-export' / 'raw-selection.json')
    with pytest.raises(store.StoreError, match='identity or run differs'):
        store.read_export(root / 'partial-export')
    rewrite(root / 'partial-export', lambda o: o.update(run='partial-export'))
    with pytest.raises(store.StoreError, match='identity or run differs|coverage'):
        store.read_export(root / 'partial-export')


@pytest.mark.parametrize('where,change', [
    ('table.json', lambda d: d.update(test_only=False, production_eligible=True)),
    ('table.json', lambda d: d['sample'].update(count=1000000)),
    ('run.json', lambda d: d.update(fixture=False, production_eligible=True)),
])
def test_modified_calibration_metadata_is_refused(runs_root, reference_scan, where, change):
    root = clone(runs_root, 'reference')
    f = root / 'cal-initial' / where
    data = json.loads(f.read_text())
    change(data)
    f.write_text(json.dumps(data))
    with pytest.raises(store.StoreError, match='calibration'):
        store.read_export(root / 'reference')


def test_database_side_membership_and_status_are_authoritative(runs_root, reference_scan, partial):
    root = clone(runs_root, 'reference', 'partial-export')
    sql(root / 'reference', "DELETE FROM membership WHERE ref = (SELECT MIN(ref) FROM membership WHERE board = 'rare')")
    with pytest.raises(store.StoreError, match='board membership'):
        store.read_export(root / 'reference')
    sql(root / 'partial-export', "UPDATE meta SET value = 'complete' WHERE key = 'status'")
    with pytest.raises(store.StoreError, match='coverage or completion'):
        store.read_export(root / 'partial-export')       # the stored export still says incomplete
    rewrite(root / 'partial-export', lambda o: o.update(status='complete'))
    assert not store.read_export(root / 'partial-export')['complete']   # status alone never completes a cursor
    with pytest.raises(store.StoreError, match='incomplete'):
        store.read_export(root / 'partial-export', require_complete=True)


def _evidence(field, value):
    def change(e, d):
        d[field] = value(d[field])
    return change


def _entry_field(field, value):
    def change(e, d):
        e[field] = d[field] = value(e[field])
    return change


@pytest.mark.parametrize('change,why', [
    (_evidence('distance', lambda v: v + 16), 'evidence fields differ'),
    (_entry_field('distance', lambda v: v + 16), 'distance differs'),
    (_entry_field('grid', lambda v: v + 1), 'center differs'),
    (_evidence('opportunities', lambda o: {**o, 'ancient_city': o['ancient_city'] + 1}), 'count differs'),
    (_evidence('assigned', lambda a: {**a, 'mansion': a['mansion'] + 1}), 'witness positions'),
    (_entry_field('numerator', lambda v: v + 1), 'numerator'),
    (_entry_field('votes', lambda v: v - 1), 'votes'),
    (_entry_field('twice', lambda v: [v[0] + 2] + v[1:]), 'percentiles'),
])
def test_corrupt_overall_evidence_is_refused(ext, runs_root, reference_scan, change, why):
    root = clone(runs_root, 'reference')
    path = root / 'reference'
    conn = sqlite3.connect(path / 'raw.sqlite')
    ref, e, d = conn.execute("SELECT ref, entry, data FROM evidence WHERE board = 'overall' ORDER BY ref LIMIT 1").fetchone()
    e, d = json.loads(e), json.loads(d)
    change(e, d)
    conn.execute('UPDATE evidence SET entry = ?, data = ? WHERE ref = ?', (P.canonical(e), P.canonical(d), ref))
    conn.commit()
    conn.close()
    with pytest.raises(store.StoreError, match=why):
        with store.Scan(path, ext):
            pass


def test_corrupt_specialist_key_and_index_mapping_are_refused(ext, runs_root, reference_scan):
    root = clone(runs_root, 'reference')
    path = root / 'reference'
    conn = sqlite3.connect(path / 'raw.sqlite')
    ref, e, d = conn.execute("SELECT ref, entry, data FROM evidence WHERE board = 'rare' ORDER BY ref LIMIT 1").fetchone()
    e, d = json.loads(e), json.loads(d)
    key = e['key'] + (1 << 40)
    conn.execute('UPDATE evidence SET entry = ?, data = ? WHERE ref = ?',
                 (P.canonical({**e, 'key': key}), P.canonical({**d, 'key': str(key)}), ref))
    conn.commit()
    with pytest.raises(store.StoreError, match='category key'):
        with store.Scan(path, ext):
            pass
    conn.execute('UPDATE evidence SET entry = ?, data = ? WHERE ref = ?', (P.canonical(e), P.canonical(d), ref))
    other = e['index'] + 1                      # a different index with the same low32: wrong schedule
    conn.execute('UPDATE evidence SET idx = ?, entry = ?, data = ? WHERE ref = ?',
                 (other, P.canonical({**e, 'index': other}), P.canonical({**d, 'index': other}), ref))
    conn.commit()
    conn.close()
    with pytest.raises(store.StoreError, match='not the one scheduled'):
        with store.Scan(path, ext):
            pass


@pytest.mark.parametrize('statement,why', [
    ("UPDATE events SET idx = idx + 1 WHERE seq = (SELECT MIN(seq) FROM events WHERE kind = 'leader' AND seq > 1)",
     'its inserted entry'),
    ("UPDATE events SET low32 = low32 + 1 WHERE seq = (SELECT MIN(seq) FROM events WHERE kind = 'cutoff')",
     'its inserted entry'),
    ("UPDATE events SET deciding = 'forged' WHERE seq = (SELECT MIN(seq) FROM events WHERE kind = 'evict')",
     'ordered replay'),
    (("INSERT INTO evidence SELECT ref + 100000, board, idx, low32, entry, data FROM evidence WHERE ref = 1",
      "UPDATE counters SET value = value + 1 WHERE name = 'insertions'"), 'no event inserts'),
    ("UPDATE counters SET value = value + 1 WHERE name = 'insertions'", 'Insertion counter'),
    ("UPDATE commits SET inputs = inputs - 1 WHERE seq = (SELECT MAX(seq) FROM commits)", 'tile'),
])
def test_corrupt_history_associations_are_refused(ext, runs_root, reference_scan, statement, why):
    root = clone(runs_root, 'reference')
    sql(root / 'reference', *([statement] if isinstance(statement, str) else statement))
    with pytest.raises(store.StoreError, match=why):
        with store.Scan(root / 'reference', ext):
            pass


def test_deep_verification_regenerates_every_record(ext, runs_root, reference_scan, capsys):
    root = clone(runs_root, 'reference')
    assert cli.main(['--root', str(root), 'verify', '--run', 'reference', '--deep']) == 0
    assert json.loads(capsys.readouterr().out)['evidence'] == 'regenerated'
    conn = sqlite3.connect(root / 'reference' / 'raw.sqlite')
    ref, d = conn.execute("SELECT ref, data FROM evidence WHERE board = 'overall' AND ref NOT IN "
                          "(SELECT ref FROM membership) ORDER BY ref LIMIT 1").fetchone()   # an evicted record
    d = json.loads(d)
    d['city_pattern'] = '0' * 16                 # not checkable from the stored witness alone
    conn.execute('UPDATE evidence SET data = ? WHERE ref = ?', (P.canonical(d), ref))
    conn.commit()
    conn.close()
    assert cli.main(['--root', str(root), 'verify', '--run', 'reference']) == 0
    capsys.readouterr()
    assert cli.main(['--root', str(root), 'verify', '--run', 'reference', '--deep']) == 2
    assert 'differs from its regeneration in city_pattern' in capsys.readouterr().err


# ---- execution flags ----------------------------------------------------------------------------
def test_auto_flags_are_resolved_recorded_and_fixed(ext, runs_root, cal_runs, monkeypatch):
    assert store.resolve_flags(ext, 'adaptive', ['scalar']) == []
    assert store.resolve_flags(ext, 'exhaustive', ['auto']) == (['avx2'] if ext.avx2_usable else [])
    with pytest.raises(store.StoreError, match='combined'):
        store.resolve_flags(ext, 'adaptive', ['auto', 'avx2'])
    with pytest.raises(store.StoreError, match='Exhaustive mode refuses'):
        store.resolve_flags(ext, 'exhaustive', ['region_skip'])
    path = new_scan(ext, runs_root, 'flags-auto', end=256, flags=('auto',))
    st = store.status(path)
    assert st['execution'] == {'requested_flags': ['auto'], 'effective_flags': store.resolve_flags(ext, 'adaptive', ['auto'])}
    ident = json.loads(sqlite3.connect(path / 'raw.sqlite').execute("SELECT value FROM meta WHERE key = 'identity'").fetchone()[0])
    assert ident['execution']['flags'] == st['execution']['effective_flags']
    with store.Scan(path, ext) as scan:
        assert scan.run(workers=2, batch=64) == 'complete'
    scalar = new_scan(ext, runs_root, 'flags-scalar', end=256, flags=('scalar',))
    with store.Scan(scalar, ext) as scan:
        assert scan.run(workers=1, batch=128) == 'complete'
    digest = lambda p: store.export(p, ext)['selection_digest']
    assert digest(path) == digest(scalar)                 # same semantic output for every execution flag set
    if 'avx2' in st['execution']['effective_flags']:
        monkeypatch.setattr(type(ext), 'avx2_usable', property(lambda self: False))
        with pytest.raises(store.StoreError, match='created with avx2'):
            with store.Scan(path, ext):
                pass                                      # never silently continued on another backend
        with pytest.raises(store.StoreError, match='cannot run it'):
            new_scan(ext, runs_root, 'flags-avx2-unsupported', end=64, flags=('avx2',))
        assert store.resolve_flags(ext, 'adaptive', ['auto']) == [f for f in store.AUTO_FLAGS if f != 'avx2']
