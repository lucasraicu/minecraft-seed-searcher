import json,os,statistics,sys
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
SEEDS=['5057215709995716245','4907165118633936246','1945992401171986963','4610313159496720331']
def env(workers):
 return dict(os.environ,CPU_SOURCE=str(BASE/'candidate-D'),CATALOG_THREADS=str(4 if workers==1 else 2),CATALOG_WORLD_WORKERS=str(workers),CATALOG_PUBLICATION='catalog-publication-entry-v1',CATALOG_CHECKPOINT='catalog-checkpoint-delta-v1',CATALOG_ARCHIVE='0',KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1',CATALOG_FOUR_SEEDS=json.dumps(SEEDS),CATALOG_ORDER_NAMESPACE='d'*64,CATALOG_REPLAY_FOUR='1',CATALOG_IO_METRICS='1')
if __name__=='__main__':
 if sys.argv[1]=='traces':
  for i,seed in enumerate(SEEDS[2:]):
   print(json.dumps(run('D',f'D-trace-{i}',[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',f'D-trace-{i}','--seed',seed,'--trace','record'],env=env(1),timeout=80)),flush=True)
 else:
  budget=json.loads((BASE/'D-budget.json').read_text())
  projected=6*74*1.05+210+25
  assert projected<1200-budget['consumed_seconds'],(projected,budget['consumed_seconds'])
  rows=[]
  for trial in range(3):
   for workers in ((1,2) if trial%2==0 else (2,1)):
    label=f'D-final-four-{trial}-{workers}'
    print(json.dumps(run('D',label,[PYTHON,str(HERE/'continuous.py'),'campaign','--label',label],env=env(workers),timeout=160)),flush=True)
    row=json.loads((BASE/(label+'.json')).read_text());rows.append(dict(trial=trial,workers=workers,**row))
    # Full committed world/receipt/membership parity checked after all arms.
  medians={str(w):statistics.median(r['seconds'] for r in rows if r['workers']==w) for w in (1,2)}
  result=dict(status='MEASURED_PENDING_PARITY_CONTROLS',medians=medians,throughput_gain_percent=100*(medians['1']/medians['2']-1),rows=rows)
  (BASE/'D_FINAL_MATRIX.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='rows'}))
