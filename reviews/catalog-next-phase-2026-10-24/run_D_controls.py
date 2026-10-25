import json,os
from pathlib import Path
from experiment import BASE,run
from run_D import PYTHON,HERE
if __name__=='__main__':
 ledger=json.loads((BASE/'D-budget.json').read_text());remaining=1200-ledger['consumed_seconds']
 assert remaining>260,(remaining,'Complete controls plus qualification reserve must fit')
 print(json.dumps(run('D','D-controls-v2',[PYTHON,str(HERE/'D_controls.py')],timeout=250)),flush=True)
