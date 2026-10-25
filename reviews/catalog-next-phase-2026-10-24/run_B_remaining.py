"""Preflight all remaining required B work, including setup and coexistence."""
import json,os
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'

def preflight(*,fixture):
 old=json.loads((BASE/'B-fresh.json').read_text());budget=json.loads((BASE/'B-budget.json').read_text())
 c=json.loads((BASE/'C_FULL_MATRIX.json').read_text());assert c['status']=='PASS'
 nonpublication=old['seconds']-sum(p['seconds'] for p in old['publication'])
 after=[r['publication_seconds'] for r in c['publication_records'] if r['arm']=='after']
 # Upper envelope of measured 1..8 entry costs, with a rounded-up growth slope.
 # This is a budget estimate only, not a measured larger-population result.
 assert all(t<=2+.2*n for row in after for n,t in enumerate(row,1))
 fresh_pub=sum(2+.2*n for n in range(1,13))
 larger_pub=sum(2+.2*n for n in range(25,37))+24*max(row[0] for row in after)
 fresh=1.05*(nonpublication+fresh_pub)
 larger=1.05*(nonpublication+larger_pub)
 # Six short catalog overlaps: measured full native record process wall, rounded
 # up; solo controls/private query server/barriers share the remaining 30s.
 coex=150
 setup=90 if fixture else 0
 projected=fresh+larger+coex+setup+20
 remaining=budget['cap_seconds']-budget['consumed_seconds']
 result=dict(status='PASS' if projected<remaining else 'STOP_BUDGET_REVISION_REQUIRED',projected_seconds=projected,remaining_seconds=remaining,
  components=dict(fresh12=fresh,starting24_plus12=larger,fixture=setup,coexistence9_personal6_catalog=coex,reserve=20),
  basis='Measured B nonpublication + C publication envelope; 5% campaign allowance, explicit setup/coexistence/reserve. Estimates are not performance results.')
 (BASE/('B_PREFLIGHT_WITH_SETUP.json' if fixture else 'B_PREFLIGHT_READY.json')).write_text(json.dumps(result,indent=2)+'\n')
 print(json.dumps(result),flush=True);assert result['status']=='PASS'

if __name__=='__main__':
 import sys
 selected=json.loads((BASE/'SELECTED_SOURCE.json').read_text());assert selected['stage']=='C'
 env=dict(os.environ,CPU_SOURCE=selected['selected_source'],CATALOG_THREADS='4',KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1',CATALOG_CHECKPOINT=selected['checkpoint'],CATALOG_PUBLICATION=selected['publication'],CATALOG_ARCHIVE='0',CATALOG_IO_METRICS='1')
 if sys.argv[1]=='fixture':
  preflight(fixture=True)
  print(json.dumps(run('B','B-C-starting24-setup',[PYTHON,str(HERE/'continuous.py'),'fixture','--label','B-C-starting24','--starting-worlds','24'],env=env,timeout=150)),flush=True)
  preflight(fixture=False)
 else:
  preflight(fixture=False)
  for label,flags in [('B-C-fresh',[]),('B-C-starting24',['--prepared','--starting-worlds','24'])]:
   print(json.dumps(run('B',label,[PYTHON,str(HERE/'continuous.py'),'campaign','--label',label,*flags],env=env,timeout=400)),flush=True)
  print(json.dumps(run('B','B-C-coexistence',[PYTHON,str(HERE/'coexistence.py'),'suite'],env=env,timeout=180)),flush=True)
