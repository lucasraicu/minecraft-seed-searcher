"""Disposable empty-template/native60pair and legacy-event qualification."""
import argparse,json,pathlib,shutil,uuid
import harness

def main():
 parser=argparse.ArgumentParser()
 parser.add_argument('--root',required=True);parser.add_argument('--level-dat',required=True)
 parser.add_argument('--script',required=True);parser.add_argument('--budget-file',required=True)
 args=parser.parse_args();root=harness.validate_disposable_root(args.root)
 addon=pathlib.Path(__file__).resolve().parents[2];original=harness.setup_staging
 def setup(path,script,bank=None):
  original(path,script,None)
  bp=path/'behavior_packs/economy_probe';manifest=bp/'manifest.json';data=json.loads(manifest.read_text())
  data['dependencies']=[{'module_name':'@minecraft/server','version':'2.11.0-beta'}];manifest.write_text(json.dumps(data))
  dest=bp/'structures/economy';dest.mkdir(parents=True)
  shutil.copy2(addon/'generated/bank-empty.mcstructure',dest/'bank_empty.mcstructure')
  shutil.copy2(args.level_dat,path/'worlds/Bedrock level/level.dat')
  legacy=path/'behavior_packs/legacy_ack';(legacy/'scripts').mkdir(parents=True)
  identity=str(uuid.uuid4())
  (legacy/'manifest.json').write_text(json.dumps({'format_version':2,'header':{'name':'Legacy ACK Probe','description':'Disposable','uuid':identity,'version':[1,0,0],'min_engine_version':[1,21,0]},'modules':[{'type':'script','language':'javascript','uuid':str(uuid.uuid4()),'version':[1,0,0],'entry':'scripts/main.js'}],'dependencies':[{'module_name':'@minecraft/server','version':'1.13.0'}]}))
  (legacy/'scripts/main.js').write_text("import {world,system} from '@minecraft/server'; system.afterEvents.scriptEventReceive.subscribe(e=>{if(e.id==='bankprobe:legacy_request')world.getDimension('overworld').runCommand('scriptevent bankprobe:legacy_ack verified');});")
  packs=path/'worlds/Bedrock level/world_behavior_packs.json';v=json.loads(packs.read_text());v.append({'pack_id':identity,'version':[1,0,0]});packs.write_text(json.dumps(v))
 harness.setup_staging=setup
 harness.validate_receipt=lambda receipt: [] if receipt.get('passed') is True and len(receipt.get('pairs',[]))==60 else ['bank_layout_not_qualified']
 with harness.GlobalBDSLock():
  result=harness.run_bds_harness(root,None,120,pathlib.Path(args.script),budget_file=args.budget_file)
 (root/'probe-result.json').write_text(json.dumps(result,indent=2))
 print(json.dumps({'status':result['status'],'errors':result.get('errors'),'receipt':result.get('receipt')}))
 return 0 if result['status']=='PASS' else 1
if __name__=='__main__':raise SystemExit(main())
