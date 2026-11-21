"""Policy-only test fixture staging around the unchanged shared native runner.
Keeping this instrumentation in its own bound driver does not invalidate proven
market/shelf executions. No production archive or live pack is edited.
"""
from pathlib import Path
import argparse,importlib.util,json
OUT=Path(__file__).resolve().parent
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def install_fixture(folder,restoring):
 candidates=[]
 for path in (folder/'behavior_packs').glob('*/manifest.json'):
  pack=json.loads(path.read_text());scripts=[module for module in pack.get('modules',[]) if module.get('type')=='script']
  for module in scripts:
   entry=(path.parent/module['entry']).resolve();assert entry.is_relative_to(path.parent.resolve()),'Invalid native pack entry point'
   if (entry.parent/'database.js').is_file() and (entry.parent/'protection-manager.js').is_file():candidates.append(entry)
 assert len(candidates)==1,'Exactly one actual Land Claim script authority is required'
 entry=candidates[0];fixture=entry.parent/'qualification-policy-fixture.js';source=(OUT/'policy_claim_fixture.js').read_bytes();statement='\nimport "./qualification-policy-fixture.js";\n'
 if restoring:
  assert fixture.read_bytes()==source and entry.read_text().count(statement)==1,'Stopped policy restore changed its exact test instrumentation'
 else:
  assert not fixture.exists() and statement not in entry.read_text(),'Policy fixture was already staged'
  fixture.write_bytes(source);entry.write_text(entry.read_text()+statement)
def main():
 parser=argparse.ArgumentParser();parser.add_argument('stage',choices=['capture','restore']);parser.add_argument('--execute',action='store_true');parser.add_argument('--restore',type=Path);parser.add_argument('--capture-result',type=Path);parser.add_argument('--seed-bank-backup',type=Path);args=parser.parse_args();args.phase='competitive_policy_'+args.stage
 runner=load('policy_integrated_runner',OUT/'integrated_native.py');original_load=runner.load
 def instrumented_load(name,path):
  module=original_load(name,path)
  if name=='integrated_native_harness':
   execute=module.run_bds_harness
   def run(*arguments,**keywords):
    setup=module.setup_staging
    def staged(folder,probe,bank=None):setup(folder,probe,bank);install_fixture(folder,args.stage=='restore')
    module.setup_staging=staged
    return execute(*arguments,**keywords)
   module.run_bds_harness=run
  return module
 runner.load=instrumented_load;runner.main(args)
if __name__=='__main__':main()
