"""Resume the bounded counterbalanced whole-service matrix, never duplicate trials."""
import json
from pathlib import Path
import sys
from experiment import BASE, run
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
HERE=Path(__file__).resolve().parent
for arm,pair in [('after',1),('before',1),('before',2),('after',2)]:
    label=f'serving-{arm}-{pair}'
    output=BASE/(label+'.json')
    assert not output.exists(), 'Do not overwrite completed or failed evidence'
    source=BASE/('candidate' if arm=='after' else 'reference')
    result=run('step3',label,[PYTHON,str(HERE/'serving_trial.py'),'--source',str(source),'--root',str(BASE/'catalog-copy'),'--output',str(output),'--clear-token',str(BASE/(label+'-token'))],timeout=150)
    print(json.dumps(result),flush=True)
