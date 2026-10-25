import os,json
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 for diagnostic in (True,False):
  for case,seed in [('sparse','5057215709995716245'),('dense','4907165118633936246')]:
   label=('profile-' if diagnostic else 'baseline-')+case
   env=dict(os.environ,CPU_SOURCE=str(BASE/'reference'),CATALOG_THREADS='4',KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1')
   if diagnostic:env['SERIAL_PROFILE']='1'
   print(json.dumps(run('profile',label,[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed',seed,'--trace','replay'],env=env)),flush=True)
