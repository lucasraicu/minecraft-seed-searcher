"""Create only fresh paused private configurations, with source integrity receipt."""
import json,subprocess,sys,hashlib
from pathlib import Path
from experiment import BASE
ROOT=Path(__file__).resolve().parents[2]
LIVE=Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/treasure-activation-approved-20261022/catalog')
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 old=hashlib.sha256((LIVE/'automation/configuration.json').read_bytes()).hexdigest();rows=[]
 for threads in (1,4):
  path=BASE/'profiles'/f'native-{threads}'
  result=subprocess.run([PYTHON,str(ROOT/'reviews/catalog-openmp-2026-10-23/configure_profile.py'),'--from-root',str(LIVE),'--root',str(path),'--threads',str(threads)],capture_output=True,text=True,check=True,timeout=20)
  rows.append(json.loads(result.stdout))
 assert hashlib.sha256((LIVE/'automation/configuration.json').read_bytes()).hexdigest()==old
 receipt=dict(status='PASS',profiles=rows,live_configuration_sha256=old,live_modified=False,campaigns_started=False)
 (BASE/'PREPARED_PROFILES.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt),flush=True)
