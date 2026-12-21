"""Phase 8 read-only reconciliation, consistent SQLite copies and disposable restore checks."""
from contextlib import closing
import hashlib
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pilot as p
import trial as t
from seed_search.clustering import runs, policy as P, campaign as C
from seed_search.clustering.release import require, sha

EXPECTED = 1174405120


def signature(db, learning):
    require(db.execute('PRAGMA integrity_check').fetchall()==[('ok',)], 'SQLite integrity check failed')
    if learning:
        return dict(rows=db.execute('SELECT COUNT(*),SUM(committed_end-committed_start),SUM(qualifiers),'
            'SUM(n500),SUM(n550),SUM(n600),SUM(n650),SUM(n700),SUM(n766) FROM family_units').fetchone(),
            windows=db.execute('SELECT count(*) FROM timing_windows').fetchone()[0],
            missing=db.execute('SELECT count(*) FROM receipt_reconciliations r LEFT JOIN timing_windows w '
                'ON w.window_id=r.cpu_window_id WHERE w.window_id IS NULL OR w.campaign_id!=r.campaign_id').fetchone()[0])
    info=C.meta(db)
    require(info['status']==info['polish']=='complete' and
            db.execute('SELECT DISTINCT workers,threads FROM commits').fetchall()==[(8,6)], 'Campaign not closed')
    stamps = hashlib.sha256()
    for row, in db.execute('SELECT row_digest FROM receipts ORDER BY seq'):
        stamps.update(row.encode('ascii'))
    return dict(identity=info['identity_digest'], receipts=stamps.hexdigest(),
        cases=db.execute('SELECT COUNT(*),SUM(inputs),SUM(qualifying) FROM receipts').fetchone(),
        outcomes=db.execute('SELECT COUNT(*),SUM(score>=500),SUM(score>=550),SUM(score>=600),'
            'SUM(score>=650),SUM(score>=700),SUM(score>=766),MAX(score) FROM results').fetchone(),
        polished=db.execute('SELECT COUNT(*) FROM polished').fetchone()[0])


def copy_verify(source, destination, learning):
    require(not destination.exists() and not source.is_symlink(), 'Unsafe destination or source')
    with closing(sqlite3.connect(source.as_uri()+'?mode=ro',uri=True)) as db:
        original=signature(db,learning)
        with closing(sqlite3.connect(destination)) as snapshot:
            db.backup(snapshot)
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        restored=Path(tmp)/'restore.sqlite'
        shutil.copyfile(destination,restored)
        with closing(sqlite3.connect(restored)) as test:
            require(signature(test,learning)==original, 'Restore mismatch')
    return dict(**original,bytes=destination.stat().st_size,sha256=sha(destination))


def check(base):
    out=base/'closeout'
    out.mkdir(exist_ok=True)
    dbs={}
    known=set()
    total=verified=polish=0
    for arm, name in {**p.IDS,**t.RUN}.items():
        path=runs.run_path(name)
        require(not runs.lock_held(path), 'Active campaign')
        info=p.load(path/'finished.json')
        row=copy_verify(path/'campaign.sqlite',out/(name+'.sqlite'),False)
        require(row['identity']==info['identity'] and row['outcomes'][0]==row['cases'][2]==info['stock']['qualifiers']
            and info['stock']['receipts']==24 and row['polished']==info['polish']<=100
            and info['export_sha256']==sha(path/'polished.json') and info['scheduled']==row['cases'][1],
            'Finish reconciliation failed')
        with closing(C.connect(path/'campaign.sqlite',readonly=True)) as db:
            for seed, in db.execute('SELECT seed FROM results'):
                require(seed not in known,'Repeated qualifier')
                known.add(seed)
        row['stock']=info['stock']['evaluations']
        row['export']=info['export_sha256']
        total+=row['cases'][1]
        verified+=row['stock']
        polish+=row['polished']
        dbs[arm]=row
    derived=copy_verify(base/'pilot/learning.sqlite',out/'learning.sqlite',True)
    totals=[sum(d['outcomes'][i] for d in dbs.values()) for i in range(7)]
    require(total==EXPECTED and derived['rows'][1:]==(total,*totals) and not derived['missing'],
            'Learning or exposure reconciliation failed')
    board=p.opened(base/'extension/experimental-best.json')
    require(board['distinct_qualifiers_seen']==len(known)==totals[0] and
            len([r for r in board['records'] if r['rank']])==100, 'Discovery ledger mismatch')
    return p.seal(out/'receipt.json',dict(databases=dbs,learning=derived,total=total,
        stock=verified,polished=polish,totals=totals,ledger=board['digest'],
        record_checks=[board[k+'_ge_766_count'] for k in ('verified','pending','failed')]))


if __name__=='__main__':
    base=Path(sys.argv[1])
    p.preflight(base)
    with runs.writer_lock(runs.RUNS_ROOT):
        print(check(base)['digest'])
