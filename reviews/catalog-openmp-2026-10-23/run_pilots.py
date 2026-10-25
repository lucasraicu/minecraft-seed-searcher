import json,os,sys
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
for case,seed in [('sparse','5057215709995716245'),('dense','4907165118633936246')]:
 label='record-'+case
 env=dict(os.environ,CPU_SOURCE=str(BASE/'reference'),CATALOG_THREADS='0',KMP_BLOCKTIME='0')
 print(json.dumps(run('qualification',label,[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed',seed,'--trace','record'],env=env)),flush=True)
# First full pilots separate batching-only from OpenMP. Each arm replays exact
# expanded native work and the entire production manifest against new scalar oracle.
for threads in (1,2,4,8):
 label=f'pilot-{threads}'
 env=dict(os.environ,CPU_SOURCE=str(BASE/'candidate'),CATALOG_THREADS=str(threads),KMP_BLOCKTIME='0')
 print(json.dumps(run('qualification',label,[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed','5057215709995716245','--trace','replay'],env=env)),flush=True)
