import json,os
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 selected=json.loads((BASE/'SELECTED_SOURCE.json').read_text())
 env=dict(os.environ,CPU_SOURCE=selected['selected_source'],CATALOG_THREADS='4',KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1',CATALOG_CHECKPOINT=selected['checkpoint'],CATALOG_ARCHIVE='0')
 print(json.dumps(run('B','B-cohort',[PYTHON,str(HERE/'continuous.py'),'cohort'],env=env)),flush=True)
 ledger=json.loads((BASE/'B-budget.json').read_text())
 #12worlds x2arms x latest normal-clock fixed-work latency plus30% allowance,
 #150s overlap arms and200s starting-corpus/setup reserve.
 full=json.loads((BASE/'A_FULL_MATRIX.json').read_text());per=max(m['after'] for m in full['medians'].values())
 projected=24*per*1.3+150+200
 assert projected<1200-ledger['consumed_seconds'],(projected,ledger['consumed_seconds'])
 for label,flags in [('B-fresh',[]),('B-starting-24',['--seed-existing','--starting-worlds','24'])]:
  print(json.dumps(run('B',label,[PYTHON,str(HERE/'continuous.py'),'campaign','--label',label,*flags],env=env,timeout=600)),flush=True)
