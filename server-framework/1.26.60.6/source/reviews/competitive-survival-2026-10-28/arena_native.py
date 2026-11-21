"""Arena-only owner grave-choice fixture in the actual disposable Grave pack.
No production archive, pack UUID, native recovery implementation or live world
is edited. The source transform and fixture are bound by build_arena.mjs.
"""
from pathlib import Path
import argparse,importlib.util,json
OUT=Path(__file__).resolve().parent
MARKER='\n// BEGIN DISPOSABLE ARENA OWNER GRAVE CHOICE\n'
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def install_fixture(folder,restoring):
 entries=[]
 for path in (folder/'behavior_packs').glob('*/manifest.json'):
  pack=json.loads(path.read_text())
  for module in pack.get('modules',[]):
   if module.get('type')!='script':continue
   entry=(path.parent/module['entry']).resolve();assert entry.is_relative_to(path.parent.resolve())
   if (entry.parent/'grave-recovery.js').is_file() and (entry.parent/'arena-respawn.js').is_file():entries.append(entry)
 assert len(entries)==1,'One actual Grave authority is required';entry=entries[0];text=entry.read_text();fixture=MARKER+(OUT/'arena_grave_fixture.js').read_text()
 if restoring:assert text.endswith(fixture) and text.count(MARKER)==1,'Stopped owner grave fixture changed'
 else:assert MARKER not in text;entry.write_text(text+fixture)
def main():
 parser=argparse.ArgumentParser();parser.add_argument('case',choices=['ranked1v1','ranked2v2','casual1v1','casual2v2','ffa','restore']);parser.add_argument('--execute',action='store_true');parser.add_argument('--restore',type=Path);parser.add_argument('--capture-result',type=Path);parser.add_argument('--seed-bank-backup',type=Path);args=parser.parse_args();args.phase='competitive_arena_restore' if args.case=='restore' else f'competitive_arena_{args.case}_capture'
 runner=load('arena_integrated_runner',OUT/'integrated_native.py');original_load=runner.load
 def instrumented_load(name,path):
  module=original_load(name,path)
  if name=='integrated_native_harness':
   execute=module.run_bds_harness
   def run(*arguments,**keywords):
    setup=module.setup_staging
    def staged(folder,probe,bank=None):setup(folder,probe,bank);install_fixture(folder,args.case=='restore')
    module.setup_staging=staged;return execute(*arguments,**keywords)
   module.run_bds_harness=run
  return module
 runner.load=instrumented_load;runner.main(args)
if __name__=='__main__':main()
