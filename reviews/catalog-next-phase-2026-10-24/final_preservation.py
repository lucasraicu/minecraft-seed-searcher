import hashlib,json,sqlite3,subprocess,urllib.request,os
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];HERE=Path(__file__).resolve().parent
BASE=ROOT.parent/'minecraft-catalog-next-20261024'
LIVE=Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/treasure-activation-approved-20261022/catalog')
if __name__=='__main__':
 a=json.loads((HERE/'A_DELIVERY_MANIFEST.json').read_text());c=json.loads((HERE/'C_DELIVERY_MANIFEST.json').read_text())
 rows={r['path']:r for r in a['files']+c['files']+json.loads((HERE/'D_DELIVERY_MANIFEST.json').read_text())['files']};owned=set(rows)
 for row in rows.values():assert hashlib.sha256((ROOT/row['path']).read_bytes()).hexdigest()==row['after_sha256']
 prior=json.loads((ROOT/'reviews/cpu-steps123-2026-10-23/ROLLOUT_ADOPT.json').read_text())
 assert hashlib.sha256((LIVE/'automation/configuration.json').read_bytes()).hexdigest()==prior['after']['configuration_sha256']
 with sqlite3.connect('file:'+str(LIVE/'harvest.sqlite')+'?mode=ro',uri=True) as c:
  assert c.execute('select state from automation_control').fetchone()[0]=='paused'
  assert c.execute('select count(*) from jobs').fetchone()[0]==0
  logical=hashlib.sha256('\n'.join(c.iterdump()).encode()).hexdigest();assert logical==prior['after']['harvest_logical_sha256']
 for name,v in prior['legacy_database_files_unchanged'].items():
  f=LIVE/name;assert f.stat().st_size==v['bytes'] and hashlib.sha256(f.read_bytes()).hexdigest()==v['sha256']
 for pid,key in ((8918,'seed_search.web.server'),(36961,'seed_search.catalog.http_server'),(17880,'vite')):
  assert key in subprocess.check_output(['ps','-p',str(pid),'-o','command='],text=True)
 with urllib.request.urlopen('http://127.0.0.1:3001/api/catalog/capabilities',timeout=10) as r:assert json.load(r)['current_snapshot_id']==prior['snapshot_id']
 with urllib.request.urlopen('http://127.0.0.1:3000/api/sweep/status',timeout=5) as r:assert json.load(r)['status']=='completed'
 files=json.loads((BASE/'SOURCE_CHECKPOINT.json').read_text())['files'];other=[]
 for f,sha in files.items():
  p=ROOT/f
  if not p.exists() or hashlib.sha256(p.read_bytes()).hexdigest()!=sha:
   if f not in owned:other.append(f)
 assert not any(f.startswith(('src/seed_search/catalog/','src/seed_search/backend.py','native/','vendor/')) for f in other),other
 stages={}
 for stage,cap in [('A',1200),('B',1320),('C',900),('D',1200),('E',1200),('tests',900)]:
  v=json.loads((BASE/(stage+'-budget.json')).read_text())
  active=v.get('running')
  assert active is None or (stage=='tests' and active['pid']==os.getpid() and active['label']=='final-preservation'),active
  assert v['consumed_seconds']<=cap
  stages[stage]=dict(consumed_seconds=v['consumed_seconds'],cap_seconds=cap,attempts=len(v['attempts']),failed_attempts=sum(r['status']!='PASS' for r in v['attempts']))
 result=dict(status='PASS',scope='Final A-E catalog delivery verification; live data/configuration/processes preserved; no migration or GPU execution',live_unchanged=True,snapshot_id=prior['snapshot_id'],live_catalog='paused/zerojobs',personal='completed',pids=[8918,36961,17880],other_changes_preserved=other,budgets=stages)
 (HERE/'FINAL_VERIFICATION.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))
