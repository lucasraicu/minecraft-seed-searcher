"""Read-only final integrity receipts; all large raw evidence remains external."""
import hashlib,json,sqlite3,subprocess,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-openmp-20261023')
OUT=Path(__file__).resolve().parent
LIVE=Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/treasure-activation-approved-20261022/catalog')
if __name__=='__main__':
 from seed_search.catalog.automation import configuration
 from seed_search.catalog.native_execution import validate_pin
 manifest=json.loads((OUT/'DELIVERY_MANIFEST.json').read_text());owned={row['path'] for row in manifest['files']}
 for row in manifest['files']:assert hashlib.sha256((ROOT/row['path']).read_bytes()).hexdigest()==row['after_sha256']
 old=json.loads((BASE/'SOURCE_CHECKPOINT.json').read_text());changed=[];missing=[]
 for name,sha in old['files'].items():
  p=ROOT/name
  if not p.exists():missing.append(name)
  elif hashlib.sha256(p.read_bytes()).hexdigest()!=sha:changed.append(name)
 assert not missing and all(name in owned for name in changed),(missing,changed)
 live_config=configuration(LIVE);assert 'execution' not in live_config['options']
 with sqlite3.connect('file:'+str(LIVE/'harvest.sqlite')+'?mode=ro',uri=True) as conn:
  assert conn.execute('select state from automation_control').fetchone()[0]=='paused'
  assert conn.execute('select count(*) from jobs').fetchone()[0]==0
  logical=hashlib.sha256('\n'.join(conn.iterdump()).encode()).hexdigest()
 prior=json.loads((ROOT/'reviews/cpu-steps123-2026-10-23/ROLLOUT_ADOPT.json').read_text())
 assert logical==prior['after']['harvest_logical_sha256']
 for name,info in prior['legacy_database_files_unchanged'].items():
  p=LIVE/name;assert p.stat().st_size==info['bytes'] and hashlib.sha256(p.read_bytes()).hexdigest()==info['sha256']
 assert hashlib.sha256((LIVE/'automation/configuration.json').read_bytes()).hexdigest()==prior['after']['configuration_sha256']
 sid=prior['snapshot_id']
 with urllib.request.urlopen('http://127.0.0.1:3001/api/catalog/capabilities',timeout=10) as response:caps=json.load(response)
 assert caps['current_snapshot_id']==sid
 with urllib.request.urlopen('http://127.0.0.1:3000/api/sweep/status',timeout=5) as response:personal=json.load(response)
 assert personal['status']=='completed'
 for pid,token in ((8918,'seed_search.web.server'),(36961,'seed_search.catalog.http_server'),(17880,'vite')):
  assert token in subprocess.check_output(['ps','-p',str(pid),'-o','command='],text=True)
 for n in (1,4):
  config=configuration(BASE/'profiles'/f'native-{n}');validate_pin(config['options']['execution'])
  with sqlite3.connect('file:'+str(BASE/'profiles'/f'native-{n}/harvest.sqlite')+'?mode=ro',uri=True) as conn:
   assert conn.execute('select state from automation_control').fetchone()[0]=='paused'
   assert conn.execute('select count(*) from jobs').fetchone()[0]==0
 budgets={}
 for stage in ('qualification','fullpath'):
  value=json.loads((BASE/(stage+'-budget.json')).read_text());assert not value.get('running') and value['consumed_seconds']<=900
  budgets[stage]={k:value[k] for k in ('cap_seconds','consumed_seconds')}
  budgets[stage].update(attempts=len(value['attempts']),failures=sum(row['status']!='PASS' for row in value['attempts']),peak_rss_bytes=max(row['peak_rss_bytes'] for row in value['attempts']))
 (OUT/'BUDGET_RESULTS.json').write_text(json.dumps(budgets,indent=2)+'\n')
 full=json.loads((BASE/'FULL_MATRIX.json').read_text())
 compact={k:v for k,v in full.items() if k!='rows'}
 compact['records_checked']=[{k:row[k] for k in ('case','trial','arm','seconds','observation_id','bundle_sha256','snapshot_id','summary_rows','memberships')} for row in full['rows']]
 (OUT/'FULL_RESULTS.json').write_text(json.dumps(compact,indent=2)+'\n')
 for name in ('NATIVE_PROBE.json','NATIVE_ACTIVITY.json','SELECTION.json','COEXISTENCE.json','TESTS_FINAL_CANDIDATE.json','TESTS_INTEGRATED.json','PREPARED_PROFILES.json','TIMED_SOURCE.json','SAVED_TILE_QUALIFICATION.json'):
  (OUT/name).write_bytes((BASE/name).read_bytes())
 result=dict(status='PASS',baseline_files_checked=len(old['files']),changed_baseline_files=changed,missing_files=missing,integrated_files=len(owned),native_vendor_unchanged=True,snapshot_id=sid,live_config_unchanged=True,harvest_logical_sha256=logical,legacy_database_files_unchanged=True,personal_pid=8918,catalog_pid=36961,vite_pid=17880,personal_status='completed',live_catalog_state='paused',private_profiles_paused=True,live_jobs=0)
 (OUT/'FINAL_VERIFICATION.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
