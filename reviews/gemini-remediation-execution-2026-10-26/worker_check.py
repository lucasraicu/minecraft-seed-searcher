"""Task-scoped setup/inspection/acceptance. No network, native servers or deployment."""
from pathlib import Path
import sys,importlib.util,json,re
ROOT=Path(__file__).resolve().parents[2]
BASE=Path(__file__).resolve().parent
sys.dont_write_bytecode=True

def main():
 action=sys.argv[1]
 if action in ('smoke','core','gameplay','runtime','bank','typecheck','qualification-js'):
  p=ROOT/'reviews/all-systems-execution-2026-10-25/worker_check.py'
  spec=importlib.util.spec_from_file_location('bounded_checks',p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
  return m.runtime_check(action)
 if action.startswith('access-'):
  role=action[7:];assert role in ('storage','arena','compass','wealth','services','integration')
  p=BASE/'output'/role/'permission-smoke.txt';p.parent.mkdir(parents=True,exist_ok=True)
  p.write_text('owned-write-readback-ok\n');assert p.read_text()=='owned-write-readback-ok\n';p.unlink()
  print(json.dumps({'role':role,'owned_write_readback':True}));return 0
 if action=='inspect':
  for folder in ('server-addons/economy/src','server-addons/economy/tests','reviews/gemini-remediation-rereview-2026-10-26'):
   for p in sorted((ROOT/folder).rglob('*')):
    if p.is_file() and '.generated' not in p.parts and p.suffix in ('.ts','.md','.json'):
     print(str(p.relative_to(ROOT)))
  return 0
 raise ValueError('Unapproved action '+action)
if __name__=='__main__':raise SystemExit(main())
