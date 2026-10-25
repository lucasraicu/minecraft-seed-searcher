import json,os,sys
from pathlib import Path
from experiment import BASE,run
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 stage,label,source,case,*flags=sys.argv[1:]
 env=dict(os.environ,CPU_SOURCE=str(BASE/source),CATALOG_THREADS='4',KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1')
 if 'journal' in flags:env['CATALOG_CHECKPOINT']='catalog-checkpoint-delta-v1'
 if 'profile' in flags:env['SERIAL_PROFILE']='1'
 seed={'sparse':'5057215709995716245','dense':'4907165118633936246'}[case]
 print(json.dumps(run(stage,label,[PYTHON,str(Path(__file__).with_name('production_benchmark.py')),'world','--candidate','--label',label,'--seed',seed,'--trace','none' if 'real' in flags else 'replay'],env=env)),flush=True)
