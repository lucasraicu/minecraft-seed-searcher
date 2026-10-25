"""Bounded optional index study; never changes production storage or scorer."""
import json,os,shutil,subprocess,sys,time,urllib.request
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
ENV=dict(os.environ,KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1',OPENBLAS_NUM_THREADS='1',VECLIB_MAXIMUM_THREADS='1')

def prepare():
 if not (BASE/'E-catalog').exists():
  shutil.copytree(BASE.parent/'minecraft-cpu-steps123-20261023/catalog-copy',BASE/'E-catalog',ignore=shutil.ignore_patterns('*.log'))
 else:
  # Only reuse this run's completed copy, recorded before TLS failed; verify exact
  # source bytes, no overwrite or silent replacement of an unknown root.
  import hashlib
  source=BASE.parent/'minecraft-cpu-steps123-20261023/catalog-copy'
  for path in source.rglob('*'):
   if path.is_file() and path.suffix!='.log':
    target=BASE/'E-catalog'/path.relative_to(source)
    assert target.is_file() and hashlib.sha256(target.read_bytes()).digest()==hashlib.sha256(path.read_bytes()).digest()
 metadata=json.loads(subprocess.check_output(['curl','--fail','--silent','--show-error','--max-time','15','https://pypi.org/pypi/pyroaring/json'],timeout=20));version=metadata['info']['version']
 (BASE/'E_PYROARING_LOCK.json').write_text(json.dumps(dict(version=version,files=[dict(filename=r['filename'],sha256=r['digests']['sha256']) for r in metadata['urls']]),indent=2)+'\n')
 subprocess.run([PYTHON,'-m','pip','install','--no-deps','--only-binary=:all:','--target',str(BASE/'E-python'),'pyroaring=='+version],check=True,timeout=45)
 print('Prepared isolated corpus and exact-version bitmap dependency',version)

def main():
 # All full HTTP arms, admission/recovery checks and profile fit comfortably in
 # E1200 based on previous complete-path results (~5s/query), with explicit reserve.
 assert json.loads((HERE/'CHECKPOINT.json').read_text())['stage'].startswith('D resolved')
 budget=json.loads((BASE/'E-budget.json').read_text()) if (BASE/'E-budget.json').exists() else dict(consumed_seconds=0,cap_seconds=1200)
 preflight=dict(projected_seconds=(4*120+80+100 if 'resume' in sys.argv else 90+120+120+90+4*120+80+100),remaining_seconds=budget['cap_seconds']-budget['consumed_seconds'],scope='Setup90/indexbuild120/checks120/recovery90/fourHTTP120each/profile80/reserve100 maximum allocations')
 assert preflight['projected_seconds']<preflight['remaining_seconds'],preflight
 (BASE/('E_PREFLIGHT_RESUME.json' if 'resume' in sys.argv else 'E_PREFLIGHT.json')).write_text(json.dumps(preflight,indent=2)+'\n')
 if 'resume' not in sys.argv:
  print(json.dumps(run('E','E-prepare-system-trust',[PYTHON,str(HERE/'run_E.py'),'prepare'],env=ENV,timeout=90)),flush=True)
  print(json.dumps(run('E','E-index-build',[PYTHON,str(HERE/'index_experiment.py')],env=ENV,timeout=120)),flush=True)
  print(json.dumps(run('E','E-index-checks',[PYTHON,str(HERE/'index_checks.py')],env=ENV,timeout=120)),flush=True)
  print(json.dumps(run('E','E-recovery',[PYTHON,str(HERE/'index_recovery.py')],env=ENV,timeout=90)),flush=True)
 for arm in ('baseline','dense','duckdb','parquet'):
  print(json.dumps(run('E','E-http-v2-'+arm,[PYTHON,str(HERE/'index_http.py'),arm],env=ENV,timeout=120)),flush=True)
 outputs={arm:json.loads((BASE/f'E-http-v2-{arm}.json').read_text()) for arm in ('baseline','dense','duckdb','parquet')}
 oracle=outputs['baseline']
 for arm,value in outputs.items():
  assert value['status']=='PASS'
  for original,row in zip(oracle['queries'],value['queries']):
   assert original['name']==row['name'] and original['cold']['stable']==row['cold']['stable']==row['warm']['stable']
  assert [r['stable'] for r in oracle['concurrent']]==[r['stable'] for r in value['concurrent']]
 result=dict(status='PASS',scope='Complete guarded HTTP/cursor/scorer parity on same222worlds; true cold process request outcomes recorded separately; projection-cold and warm misses with verified context preloaded; warm OS caches; concurrent metadata-replay writer, not native ingestion',
  arms={arm:dict(startup_seconds=v['startup_seconds'],cold_process=v['cold_process'],context_prime_seconds=v['context_prime_seconds'],queries=[dict(name=q['name'],cold_seconds=q['cold']['first_seconds'],warm_miss_seconds=q['warm']['first_seconds'],all_pages_seconds=q['warm']['all_pages_seconds'],cache_hit_seconds=q['hit_seconds']) for q in v['queries']],concurrent_seconds=[q['first_seconds'] for q in v['concurrent']],writer_commits=v['concurrent_ingress']['commits'],writer_max_seconds=v['concurrent_ingress']['maximum_transaction_seconds']) for arm,v in outputs.items()})
 (BASE/'E_HTTP_RESULTS.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result),flush=True)

if __name__=='__main__':
 if len(sys.argv)>1 and sys.argv[1]=='prepare':prepare()
 else:main()
