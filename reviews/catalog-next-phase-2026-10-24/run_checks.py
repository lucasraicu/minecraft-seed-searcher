import sys,json,os
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 source,label,*extras=sys.argv[1:]
 old=json.loads((HERE.parent/'catalog-serial-costs-2026-10-24/TESTS_INTEGRATED.json').read_text())
 names=old['files']+extras
 print(json.dumps(run('tests',label,[PYTHON,str(HERE/'check.py'),source,str(BASE/(label+'.json')),*names],timeout=120)),flush=True)
