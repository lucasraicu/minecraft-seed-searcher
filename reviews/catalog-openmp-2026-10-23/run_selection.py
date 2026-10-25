import json,os
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 for trial,order in enumerate(((1,4),(4,1),(1,4))):
  for threads in order:
   label=f'select-{trial}-{threads}'
   env=dict(os.environ,CPU_SOURCE=str(BASE/'candidate'),CATALOG_THREADS=str(threads),KMP_BLOCKTIME='0')
   print(json.dumps(run('qualification',label,[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed','5057215709995716245','--trace','replay'],env=env)),flush=True)
 rows=[json.loads((BASE/f'select-{trial}-{n}.json').read_text()) for trial in range(3) for n in (1,4)]
 import statistics
 medians={n:statistics.median(r['seconds'] for r in rows if r['configuration']['options']['execution']['threads']==n) for n in (1,4)}
 result=dict(status='PASS',rows=[dict(threads=r['configuration']['options']['execution']['threads'],seconds=r['seconds'],observation_id=r['observation_id']) for r in rows],medians=medians,incremental_reduction_percent=100*(1-medians[4]/medians[1]))
 (BASE/'SELECTION.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result),flush=True)
