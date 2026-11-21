"""Bounded map-item capability probe. Uses only the owned disposable harness.
No production source changes, installed-server controls or final-town snapshots.
"""
from pathlib import Path
import argparse,hashlib,importlib.util,json,shutil,uuid
OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
BASE=ROOT.parent
SCRATCH=Path('/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025')
CAMPAIGN='competitive-survival-2026-10-28'
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def main():
 parser=argparse.ArgumentParser();parser.add_argument('--execute',action='store_true');args=parser.parse_args();script=OUT/'map_native_capability.js';grant_path=OUT/'NATIVE_APPROVAL.json';grant=json.loads(grant_path.read_text());image=json.loads((BASE/'runtime/IMAGE.json').read_text())
 harness=load('map_native_harness',ROOT/'server-addons/economy/tools/bedrock/harness.py');helper=load('map_native_backup',ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')
 level=Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat')
 inputs={str(path):sha(path) for path in [script,Path(__file__),ROOT/'server-addons/economy/tools/bedrock/harness.py',ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py',BASE/'runtime/IMAGE.json',level]}
 if not args.execute:print(json.dumps({'scope':'map-native-capability','nativeExecution':False,'maximumRunSecondsIncludingShutdown':45,'inputs':inputs}));return
 harness.IMAGE_NAME=image['name'];harness.EXPECTED_IMAGE_PREFIX=image['id'].removeprefix('sha256:');harness.APPROVED_CAMPAIGN_ID=CAMPAIGN;harness.APPROVED_CAMPAIGN_CAP_SEC=grant['aggregateCeilingSeconds'];original=harness.setup_staging
 def setup(folder,probe,bank=None):
  original(folder,probe,None);bp=folder/'behavior_packs/economy_probe';manifest=json.loads((bp/'manifest.json').read_text());manifest['dependencies']=[{'module_name':'@minecraft/server','version':'2.12.0-beta'},{'module_name':'@minecraft/server-gametest','version':'1.0.0-beta'}];(bp/'manifest.json').write_text(json.dumps(manifest));shutil.copyfile(level,folder/'worlds/Bedrock level/level.dat')
  permissions=folder/'config/default/permissions.json';permissions.parent.mkdir(parents=True,exist_ok=True);permissions.write_text(json.dumps({'allowed_modules':['@minecraft/server','@minecraft/server-gametest']}))
 harness.setup_staging=setup;harness.validate_receipt=lambda value:[] if value and value.get('status')=='PASS' and value.get('probe')=='native-map-item-capability-v1' and all(value.get('checks',{}).get(name) is True for name in ['nativeMapOriginalCreatedByUse','nativeMapOriginalInWitness']) else ['Actual native map creation/witness observation missing']
 with harness.GlobalBDSLock():
  grant=json.loads(grant_path.read_text());assert grant['approved'] and grant['campaignId']==CAMPAIGN and grant['usedRuns']<grant['maximumRuns'] and grant['chargedSeconds']+45<=grant['maximumAdditionalChargedSeconds']
  assert not any(row['phase']=='map_native_capability' and row['status']=='PASS' and row.get('inputs')==inputs for row in grant['attempts']),'Stop after matching map capability PASS'
  harness.check_budget_available('automated',str(SCRATCH/'budget.json'),reserve_sec=grant['cleanupReserveSeconds']+45,campaign_id=CAMPAIGN)
  grant['extensions'].append({'fromUsedRuns':grant['usedRuns'],'scope':'map-native-capability','maximumRunsInThisScope':1,'maximumRunSecondsIncludingShutdown':45,'authorization':'Existing all necessary completion testing; plan requires actual map-data capability work.','purpose':'Create one engine-generated sample map in a disposable world and persist its original for stopped-backup reader validation. Not final town/map pixels/Day0 proof.'});grant['usedRuns']+=1;grant_path.write_text(json.dumps(grant,indent=2)+'\n')
  folder=harness.validate_disposable_root(str(SCRATCH/('competitive-2660-map-capability-'+uuid.uuid4().hex[:8])));paired=SCRATCH/('native-paired-backup-competitive-'+uuid.uuid4().hex[:10])
  result=harness.run_bds_harness(folder,None,40,script,budget_file=str(SCRATCH/'budget.json'),campaign_id=CAMPAIGN,artifact_collector=lambda container:helper.collect(container,paired,include_resource_packs=True),interactive_console=True)
  try:
   helper.verify_backup(paired);assert result['budget']['charged_sec']<=45 and 'Version: 1.26.60.6' in (folder/'bds_logs.txt').read_text()
   result.update(pairedBackupPath=str(paired),pairedBackupManifestSha256=sha(paired/'paired_backup.json'))
  except (AssertionError,ValueError,OSError) as error:result['status']='FAIL';result['errors'].append(str(error))
  result.update(inputs=inputs,imagePinned=image,scratchPath=str(folder),clientTested=False,finalTownSnapshot=False)
  grant['chargedSeconds']=round(grant['chargedSeconds']+result['budget']['charged_sec'],2);grant['attempts'].append({'phase':'map_native_capability','status':result['status'],'chargedSeconds':result['budget']['charged_sec'],'scratchPath':str(folder),'inputs':inputs});grant_path.write_text(json.dumps(grant,indent=2)+'\n');output=OUT/f'RESULT_map_native_capability_{grant["usedRuns"]}.json';output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({'result':str(output),'status':result['status'],'errors':result['errors'],'receipt':result.get('receipt'),'budget':result['budget']}));raise SystemExit(0 if result['status']=='PASS' else 1)
if __name__=='__main__':main()
