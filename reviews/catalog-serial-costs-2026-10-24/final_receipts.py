"""Independent read-only source/live preservation and acceptance receipts."""
import hashlib,json,sqlite3,subprocess,urllib.request,re,time,signal
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];HERE=Path(__file__).resolve().parent
BASE=ROOT.parent/'minecraft-catalog-serial-20261024'
LIVE=Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/treasure-activation-approved-20261022/catalog')
if __name__=='__main__':
 start=time.perf_counter();signal.alarm(120)
 manifest=json.loads((HERE/'DELIVERY_MANIFEST.json').read_text());owned={r['path'] for r in manifest['files']}
 for row in manifest['files']:assert hashlib.sha256((ROOT/row['path']).read_bytes()).hexdigest()==row['after_sha256']
 timed=json.loads((HERE/'TIMED_SOURCE.json').read_text())['files']
 for f,sha in timed.items():assert hashlib.sha256((ROOT/f).read_bytes()).hexdigest()==sha
 old=json.loads((BASE/'SOURCE_CHECKPOINT.json').read_text());changed=[];missing=[]
 for f,sha in old['files'].items():
  p=ROOT/f
  if not p.exists():missing.append(f)
  elif hashlib.sha256(p.read_bytes()).hexdigest()!=sha:changed.append(f)
 assert not missing and set(changed)==set(timed),(missing,changed)
 prior=json.loads((ROOT/'reviews/cpu-steps123-2026-10-23/ROLLOUT_ADOPT.json').read_text())
 cfg=hashlib.sha256((LIVE/'automation/configuration.json').read_bytes()).hexdigest();assert cfg==prior['after']['configuration_sha256']
 assert 'execution' not in json.loads((LIVE/'automation/configuration.json').read_bytes())['options']
 with sqlite3.connect('file:'+str(LIVE/'harvest.sqlite')+'?mode=ro',uri=True) as conn:
  state=conn.execute('select state from automation_control').fetchone()[0];jobs=conn.execute('select count(*) from jobs').fetchone()[0]
  logical=hashlib.sha256('\n'.join(conn.iterdump()).encode()).hexdigest()
 assert state=='paused' and jobs==0 and logical==prior['after']['harvest_logical_sha256']
 for f,v in prior['legacy_database_files_unchanged'].items():
  p=LIVE/f;assert p.stat().st_size==v['bytes'] and hashlib.sha256(p.read_bytes()).hexdigest()==v['sha256']
 with urllib.request.urlopen('http://127.0.0.1:3001/api/catalog/capabilities',timeout=10) as response:caps=json.load(response)
 assert caps['current_snapshot_id']==prior['snapshot_id']
 with urllib.request.urlopen('http://127.0.0.1:3000/api/sweep/status',timeout=5) as response:personal=json.load(response)
 assert personal['status']=='completed'
 for pid,token in ((8918,'seed_search.web.server'),(36961,'seed_search.catalog.http_server'),(17880,'vite')):
  assert token in subprocess.check_output(['ps','-p',str(pid),'-o','command='],text=True)
 profile=BASE/'profiles/native-4'
 with sqlite3.connect('file:'+str(profile/'harvest.sqlite')+'?mode=ro',uri=True) as conn:
  assert conn.execute('select state from automation_control').fetchone()[0]=='paused'
  assert conn.execute('select count(*) from jobs').fetchone()[0]==0
 config=json.loads((profile/'automation/configuration.json').read_text());execution=config['options']['execution']
 assert execution['threads']==4
 for f,sha in execution['sources'].items():assert hashlib.sha256((ROOT/'src/seed_search'/f).read_bytes()).hexdigest()==sha
 budgets={}
 for stage,cap in [('profile',600),('qualification',900),('tests',300)]:
  v=json.loads((BASE/(stage+'-budget.json')).read_text());assert not v.get('running') and v['consumed_seconds']<=cap
  budgets[stage]={k:v[k] for k in ('cap_seconds','consumed_seconds')}
  budgets[stage].update(attempts=len(v['attempts']),failures=sum(r['status']!='PASS' for r in v['attempts']),peak_rss_bytes=max(r.get('peak_rss_bytes',0) for r in v['attempts']))
 (HERE/'BUDGET_RESULTS.json').write_text(json.dumps(budgets,indent=2)+'\n')
 checks={}
 for name,label in [('TESTS_CANDIDATE','candidate-final'),('TESTS_INTEGRATED','integrated-corrected'),('TESTS_SERVING','serving-corrected')]:
  v=json.loads((BASE/(name+'.json')).read_text());assert v['status']=='PASS'
  v['passed']=int(re.findall(r'(\d+) passed', (BASE/(label+'.log')).read_text())[-1]);checks[name]=v
  (HERE/(name+'.json')).write_text(json.dumps(v,indent=2)+'\n')
 for name in ('SAVED_TILES','SMOKE','FOCUSED','FOCUSED_CORRECTED'):
  (HERE/(name+'.json')).write_bytes((BASE/(name+'.json')).read_bytes())
 real={case:json.loads((BASE/('real-clock-'+case+'.json')).read_text()) for case in ('sparse','dense')}
 (HERE/'REAL_CLOCK_RESULTS.json').write_text(json.dumps(real,indent=2)+'\n')
 report=json.loads((BASE/'FULL_MATRIX.json').read_text());assert min(report['reductions'].values())>=5
 assert all(r['status']=='PASS' for r in report['rows'])
 size=sum(p.stat().st_size for p in BASE.rglob('*') if p.is_file());assert size<6<<30
 subprocess.run(['git','diff','--check'],cwd=ROOT,check=True)
 result=dict(status='PASS',baseline_files_checked=len(old['files']),changed_baseline_files=changed,missing_files=missing,timed_source_exact=True,native_vendor_unchanged=True,snapshot_id=prior['snapshot_id'],live_config_unchanged=True,harvest_logical_sha256=logical,legacy_databases_unchanged=True,personal_status='completed',personal_pid=8918,catalog_pid=36961,vite_pid=17880,live_catalog_state=state,live_jobs=jobs,new_profile=str(profile),new_profile_state='paused',new_profile_threads=4,scratch_bytes=size,integrated_checks=checks['TESTS_INTEGRATED']['passed']+checks['TESTS_SERVING']['passed'])
 elapsed=time.perf_counter()-start
 ledger_path=BASE/'tests-budget.json';ledger=json.loads(ledger_path.read_text())
 ledger['consumed_seconds']+=elapsed;ledger['attempts'].append(dict(label='final-receipts',status='PASS',seconds=elapsed))
 assert ledger['consumed_seconds']<=300
 ledger_path.write_text(json.dumps(ledger,indent=2)+'\n')
 budgets['tests']['consumed_seconds']=ledger['consumed_seconds'];budgets['tests']['attempts']=len(ledger['attempts'])
 (HERE/'BUDGET_RESULTS.json').write_text(json.dumps(budgets,indent=2)+'\n')
 (HERE/'FINAL_VERIFICATION.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
