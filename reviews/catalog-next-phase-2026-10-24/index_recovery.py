"""Fresh disposable SQLite/DuckDB acknowledged-write kills and online backup."""
import json,os,signal,sqlite3,subprocess,sys,threading,time
from pathlib import Path
from index_experiment import BASE,ENGINE
sys.path.insert(0,str(ENGINE))

def child(engine,phase):
 root=BASE/'E-recovery';path=root/(engine+'.db')
 if engine=='sqlite':
  db=sqlite3.connect(path);db.execute('PRAGMA journal_mode=WAL');db.execute('PRAGMA synchronous=FULL')
 else:
  import duckdb
  db=duckdb.connect(str(path));db.execute('SET threads=1')
 db.execute('CREATE TABLE IF NOT EXISTS receipts(id INTEGER PRIMARY KEY,payload VARCHAR)')
 if engine=='sqlite':db.commit()
 db.execute('BEGIN TRANSACTION');db.execute('INSERT INTO receipts VALUES(?,?)',[1 if phase=='commit' else 2,'known-receipt'])
 if phase=='commit':db.execute('COMMIT')
 (root/(engine+'-'+phase+'-ready')).write_text('ready')
 time.sleep(90)

def main():
 import duckdb,shutil
 root=BASE/'E-recovery';assert not root.exists();root.mkdir();proofs=[]
 for engine in ('sqlite','duckdb'):
  for phase in ('commit','uncommitted'):
   with (root/(engine+'-'+phase+'.log')).open('wb') as log:
    process=subprocess.Popen([sys.executable,str(Path(__file__)),engine,phase],stdout=log,stderr=log,start_new_session=True)
    try:
     deadline=time.monotonic()+10;ready=root/(engine+'-'+phase+'-ready')
     while not ready.exists():
      assert process.poll() is None
      if time.monotonic()>deadline:raise TimeoutError('Recovery preflight')
      time.sleep(.01)
     os.kill(process.pid,signal.SIGKILL);process.wait(timeout=3)
    finally:
     if process.poll() is None:process.kill();process.wait(timeout=3)
   db=sqlite3.connect(root/(engine+'.db')) if engine=='sqlite' else duckdb.connect(str(root/(engine+'.db')))
   assert db.execute('SELECT * FROM receipts').fetchall()==[(1,'known-receipt')]
   if engine=='sqlite':assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
   db.close();proofs.append(dict(engine=engine,phase=phase,status='PASS'))
 # SQLite online backup API preserves the acknowledged receipt snapshot.
 with sqlite3.connect(root/'sqlite.db') as source,sqlite3.connect(root/'backup.sqlite') as backup:
  start=time.perf_counter();source.backup(backup);backup_seconds=time.perf_counter()-start
  assert backup.execute('SELECT * FROM receipts').fetchall()==[(1,'known-receipt')]
  assert backup.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
 # DuckDB copy only after a clean CHECKPOINT/close, not an active-WAL file copy.
 db=duckdb.connect(str(root/'duckdb.db'));db.execute('CHECKPOINT');db.close()
 shutil.copy2(root/'duckdb.db',root/'backup.duckdb')
 db=duckdb.connect(str(root/'backup.duckdb'),read_only=True);assert db.execute('SELECT * FROM receipts').fetchall()==[(1,'known-receipt')];db.close()
 result=dict(status='PASS',process_kills=proofs,sqlite_backup_seconds=backup_seconds,duckdb_checkpoint_copy_restore=True,scope='Bounded receipt durability/backup proofs; reused prior writer-conflict/MVCC tests, no networked coordination claim')
 (BASE/'E_RECOVERY.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))

if __name__=='__main__':
 if len(sys.argv)>1:child(sys.argv[1],sys.argv[2])
 else:main()
