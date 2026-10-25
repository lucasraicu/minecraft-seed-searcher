import json,os,statistics
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'

def env(arm):
 e=dict(os.environ,CPU_SOURCE=str(BASE/('candidate-C' if arm=='after' else 'after-A')),CATALOG_THREADS='4',CATALOG_ARCHIVE='0',CATALOG_CHECKPOINT='catalog-checkpoint-delta-v1',KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1')
 if arm=='after':e['CATALOG_PUBLICATION']='catalog-publication-entry-v1'
 else:e.pop('CATALOG_PUBLICATION',None)
 return e

if __name__=='__main__':
 import sys
 if sys.argv[1]=='pilot':
  for arm in ('after','before'):
   label='C-publish-v2-0-'+arm
   print(json.dumps(run('C',label,[PYTHON,str(HERE/'publication_replay.py'),label],env=env(arm),timeout=120)),flush=True)
 else:
  budget=json.loads((BASE/'C-budget.json').read_text())
  pilot=sum(r['seconds'] for r in budget['attempts'] if r['label'].startswith('C-publish-v2-0-'))
  # Twelve full native records conservatively budgeted from completed A timings;
  # archive replay is disabled in both C arms; reserve includes parity/checks.
  baseline_wall=next(r['seconds'] for r in budget['attempts'] if r['label']=='C-publish-v2-0-before')
  # The first after pilot additionally decoded/validated all unchanged rows on
  # every generation. All remaining records check complete manifest/reference
  # parity and hash every CAS object, as the before pilot already did. Budget
  # each of the four remaining replays at the slower baseline wall +15%.
  projected=4*baseline_wall*1.15+12*26+40
  assert projected<900-budget['consumed_seconds'],(projected,budget['consumed_seconds'])
  (BASE/'C_MATRIX_PREFLIGHT.json').write_text(json.dumps(dict(projected_seconds=projected,remaining_seconds=900-budget['consumed_seconds'],pilot_pair_seconds=pilot),indent=2)+'\n')
  for trial in (1,2):
   for arm in (('before','after') if trial%2 else ('after','before')):
    label=f'C-publish-v2-{trial}-{arm}'
    print(json.dumps(run('C',label,[PYTHON,str(HERE/'publication_replay.py'),label],env=env(arm),timeout=120)),flush=True)
  publications=[dict(trial=t,arm=a,**json.loads((BASE/f'C-publish-v2-{t}-{a}.json').read_text())) for t in range(3) for a in ('before','after')]
  oracle=publications[0]['generations']
  assert all(r['generations']==oracle for r in publications),'Publication generation/receipt/projection parity differs'
  medians={a:statistics.median(r['total_seconds'] for r in publications if r['arm']==a) for a in ('before','after')}
  reduction=100*(1-medians['after']/medians['before'])
  assert reduction>=25,(medians,reduction)
  rows=[]
  for trial in range(3):
   for arm in (('after','before') if trial%2==0 else ('before','after')):
    for case,seed in ([('sparse','5057215709995716245'),('dense','4907165118633936246')][::(-1 if trial%2 else 1)]):
     label=f'C-native-{case}-{trial}-{arm}'
     print(json.dumps(run('C',label,[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed',seed,'--trace','replay'],env=env(arm),timeout=80)),flush=True)
     rows.append(dict(case=case,trial=trial,arm=arm,**json.loads((BASE/(label+'.json')).read_text())))
  native={c:{a:statistics.median(r['seconds'] for r in rows if r['case']==c and r['arm']==a) for a in ('before','after')} for c in ('sparse','dense')}
  assert all(m['after']<=1.03*m['before'] for m in native.values()),native
  result=dict(status='PASS',publication_events=48,publication_medians=medians,publication_reduction_percent=reduction,all_generations_exact=True,native_medians=native,native_records=12,publication_records=[{k:v for k,v in r.items() if k!='generations'} for r in publications],rows=rows)
  (BASE/'C_FULL_MATRIX.json').write_text(json.dumps(result,indent=2)+'\n')
  print(json.dumps({k:v for k,v in result.items() if k not in ('rows','publication_records')}))
