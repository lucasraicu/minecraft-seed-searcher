"""Run the actual compiled 16-pack candidate and exact stopped restore.
No qualification overrides, simulated player input, live server or rollout.
"""
from pathlib import Path
import argparse,hashlib,importlib.util,json,shutil,uuid
OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
BASE=ROOT.parent
PROBE='behavior_packs/economy_probe/scripts/probe.js'
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def configure_script_permissions(folder):
 modules=['@minecraft/server','@minecraft/server-ui','@minecraft/server-admin','@minecraft/server-net']
 permissions=folder/'config/default/permissions.json'
 permissions.parent.mkdir(parents=True,exist_ok=True)
 permissions.write_text(json.dumps({'allowed_modules':modules}))
 economy_manifest=folder/'behavior_packs/pack_8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d/manifest.json'
 economy=json.loads(economy_manifest.read_text())
 if any(dep.get('module_name')=='@minecraft/server-gametest' for dep in economy['dependencies']):
  script_id,=[uuid.UUID(mod['uuid']) for mod in economy['modules'] if mod['type']=='script']
  scoped=folder/'config'/str(script_id)/'permissions.json'
  scoped.parent.mkdir(parents=True,exist_ok=True)
  scoped.write_text(json.dumps({'allowed_modules':modules+['@minecraft/server-gametest']}))

def main():
 parser=argparse.ArgumentParser();parser.add_argument('phase',choices=['capture','restore']);parser.add_argument('--execute',action='store_true');parser.add_argument('--restore',type=Path);parser.add_argument('--capture-result',type=Path);args=parser.parse_args();restoring=args.phase=='restore';phase='release_'+args.phase
 common=load('release_common',OUT/'integrated_native.py');helper=load('release_backup',ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py');proof=load('release_proof',ROOT/'server-addons/economy/tools/generate_competitive_qualification.py');bank=load('release_bank_proof',ROOT/'server-addons/economy/tools/generate_bank_setup.py');auction=load('release_auction_proof',ROOT/'server-addons/economy/tools/packaging/auction_qualification.py')
 config=common.config
 SCRATCH=config.SCRATCH
 CAMPAIGN=config.CAMPAIGN
 capabilities=proof.check();assert all(row['qualified'] for row in capabilities['features'].values()),'Missing current native proof for '+', '.join(name for name,row in capabilities['features'].items() if not row['qualified'])
 bank_capabilities=bank.check();assert bank_capabilities['qualified'],'Current native bank setup proof required';auction.check()
 stack_path=OUT/'RELEASE_STACK.json';stack=json.loads(stack_path.read_text())
 assembly=load('release_stack_assembly',OUT/'prepare_release_stack.py')
 selected=json.loads((BASE/'packages/SELECTED_PACKS.json').read_text())
 retained_behavior={row['uuid'] for row in selected['packs'] if row['category']=='behavior_packs'}-assembly.EXCLUDED_SELECTED.keys()
 expected_order=[*sorted(retained_behavior),*assembly.RESOURCE_PACK_ORDER]
 assert len(expected_order)==16 and [row['uuid'] for row in stack['packs']]==expected_order and stack['status']=='CANDIDATE_NOT_DEPLOYED','Unexpected production pack selection or order'
 for name,digest in stack['inputs'].items():
  path=(BASE/name).resolve();assert path.is_relative_to(BASE) and path.is_file() and sha(path)==digest,'Candidate provenance changed: '+name
 for row in stack['packs']:
  folder=(BASE/row['folder']).resolve();assert folder.is_relative_to(OUT/'release-stack')
  assert {str(path.relative_to(folder)):sha(path) for path in folder.rglob('*') if path.is_file()}==row['hashes'],'Candidate pack changed'
 grant_path=config.APPROVAL
 grant=json.loads(grant_path.read_text())
 assert grant['campaignId']==CAMPAIGN
 limit=grant.get('scopeRunSecondsIncludingShutdown',{}).get('release',grant['maximumRunSecondsIncludingShutdown'])
 assert type(limit) is int and 6<=limit<=210
 timeout=common.probe_timeout(limit,grant.get('shutdownAllowanceSeconds',5))
 harness=load('release_harness',ROOT/'server-addons/economy/tools/bedrock/harness.py')
 image=config.NP.apply_to_harness(harness,config.PROFILE,grant,BASE)
 harness.validate_run_timeout(timeout,CAMPAIGN,timeout)
 fixture=Path(config.PROFILE['fixtures']['bankSetupLevelDat'])
 if not config.LEGACY:assert sha(fixture)==config.PROFILE['fixtures']['bankSetupLevelDatSha256'],'Unexpected fixture hash'
 assert bool(args.restore)==restoring and bool(args.capture_result)==restoring,'Restore requires the exact release capture and backup'
 seed=None;capture=None;restored_files=None
 if restoring:
  capture_path=args.capture_result.resolve();assert capture_path.is_relative_to(OUT) and capture_path.name.startswith('RESULT_release_capture_');capture=json.loads(capture_path.read_text());seed,metadata=common.owned_backup(args.restore,helper)
  assert capture['status']=='PASS' and capture['pairedBackupPath']==str(seed) and capture['pairedBackupManifestSha256']==sha(seed/'paired_backup.json') and capture['releaseStackSha256']==sha(stack_path),'Different release capture/backup/stack'
 script=OUT/(phase+'.js');script.write_text("""import {ItemStack,world,system} from '@minecraft/server';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
system.run(async()=>{const receipt={probe:'competitive-production-stack-v1',phase:PHASE,status:'FAIL',checks:{},errors:[],clientTested:false,productionPacks:EXPECTED_PACKS,qualificationOverrides:false};
try{await wait(50);const dimension=world.getDimension('minecraft:overworld');if(dimension.runCommand('economy:bank').successCount<1)throw Error('Compiled production bank command unavailable');receipt.checks.productionCommands=true;
for(const id of ['economy:bank_empty','economy:arena_colosseum','economy:lottery_final','mystructure:nether_portal_hub'])if(!world.structureManager.get(id))throw Error('Compiled production asset missing: '+id);receipt.checks.productionAssets=true;
if(new ItemStack('economy:rules_guide',1).typeId!=='economy:rules_guide')throw Error('Rules Guide item is unavailable');
receipt.checks.rulesGuideItemRegistered=true;
for(const id of ['economy:city_fountain','mystructure:city_fountain'])if(world.structureManager.get(id))throw Error('Retired fountain still registered: '+id);
receipt.checks.fountainExcluded=true;
for(const id of ['economy:lamp_post_medieval','mystructure:lamp_post_medieval'])if(world.structureManager.get(id))throw Error('Retired lamppost still registered: '+id);
receipt.checks.lamppostExcluded=true;
if(typeof world.beforeEvents.entityHurt?.subscribe!=='function'||typeof world.afterEvents.entityDie?.subscribe!=='function')throw Error('Native combat events unavailable');receipt.checks.nativeCombatEvents=true;
const boots=Number(world.getDynamicProperty('qualification:production_stack_boots')??0)+1;if(boots!==EXPECTED_BOOTS)throw Error('Wrong stopped-world boot checkpoint');world.setDynamicProperty('qualification:production_stack_boots',boots);receipt.boots=boots;receipt.status='PASS';
}catch(error){receipt.errors.push(String(error));}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));});
""".replace('PHASE',json.dumps(phase)).replace('EXPECTED_PACKS',str(len(expected_order))).replace('EXPECTED_BOOTS','2' if restoring else '1'))
 inputs={str(path.relative_to(BASE)):sha(path) for path in [Path(__file__),OUT/'integrated_native.py',stack_path,script,ROOT/'server-addons/economy/tools/bedrock/harness.py',ROOT/'server-addons/economy/tools/generate_competitive_qualification.py',ROOT/'server-addons/economy/generated/competitive-native-qualification.json',ROOT/'server-addons/economy/src/runtime/competitive_qualification.ts',ROOT/'server-addons/economy/src/runtime/bank_setup_evidence.ts',ROOT/'server-addons/economy/src/runtime/auction_qualification.ts',BASE/'runtime/IMAGE.json']}
 inputs.update(config.profile_inputs())
 if capture:
  assert capture['imagePinned']==image and capture.get('nativeProfile',config.PROFILE['id'] if config.LEGACY else None)==config.PROFILE['id'],'Capture image/profile mismatch'
 if not args.execute:print(json.dumps({'phase':phase,'productionPacks':len(expected_order),'nativeExecution':False,'nativeProfile':config.PROFILE['id'],'image':image,'probeTimeoutSeconds':timeout,'releaseStackSha256':sha(stack_path)}));return
 original=harness.setup_staging
 def setup(folder,probe_js,bank_path=None):
  nonlocal restored_files
  original(folder,probe_js,None)
  if seed:
   helper.restore_files(seed,folder);restored_files=common.file_hashes(folder);assert restored_files==proof.paired_files(metadata),'Stopped release files changed';shutil.copyfile(probe_js,folder/PROBE);return
  rows={'behavior_packs':json.loads((folder/'worlds/Bedrock level/world_behavior_packs.json').read_text()),'resource_packs':[]}
  probe_manifest=folder/'behavior_packs/economy_probe/manifest.json';manifest=json.loads(probe_manifest.read_text());manifest['dependencies']=[{'module_name':'@minecraft/server','version':'2.12.0-beta'}];probe_manifest.write_text(json.dumps(manifest))
  for row in stack['packs']:
   source=BASE/row['folder'];destination=folder/row['category']/('pack_'+row['uuid']);assert not destination.exists();shutil.copytree(source,destination);rows[row['category']].append({'pack_id':row['uuid'],'version':row['version']})
  world=folder/'worlds/Bedrock level';shutil.copyfile(fixture,world/'level.dat')
  for category,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:(world/name).write_text(json.dumps(rows[category]))
  configure_script_permissions(folder)
  properties=folder/'server.properties';properties.write_text(properties.read_text().replace('allow-cheats=false','allow-cheats=true'))
 harness.setup_staging=setup;harness.validate_receipt=lambda receipt:[] if receipt and receipt.get('probe')=='competitive-production-stack-v1' and receipt.get('status')=='PASS' and receipt.get('boots')==(2 if restoring else 1) and all(receipt.get('checks',{}).get(key) is True for key in ['productionCommands','productionAssets','nativeCombatEvents']) else ['Production stack observations incomplete']
 with harness.GlobalBDSLock():
  grant=json.loads(grant_path.read_text());assert grant['approved'] and grant['usedRuns']<grant['maximumRuns'] and grant['chargedSeconds']+limit<=grant['maximumAdditionalChargedSeconds'];fingerprint=hashlib.sha256(json.dumps(inputs,sort_keys=True).encode()).hexdigest()
  assert not any(row['phase']==phase and row['status']=='PASS' and row.get('sourceManifestSha256')==fingerprint for row in grant['attempts']),'Stop after matching release PASS'
  # Release campaign bounds (Codex audit): stay inside the campaign's slots and seconds; keep the three reserves.
  release=grant['releaseVerificationCampaign'];number=grant['usedRuns']+1
  assert release['afterAttempt']<number<=release['afterAttempt']+release['maximumRuns'] and number<=grant['maximumRuns']-3,'Release campaign slots exhausted; record a new allocation'
  assert grant['chargedSeconds']-release['baselineChargedSeconds']+limit+grant['cleanupReserveSeconds']<=release['maxAdditionalSecondsIncludingCleanup'],'Release campaign seconds exhausted'
  harness.inspect_docker_image(harness.IMAGE_NAME,harness.EXPECTED_IMAGE_PREFIX)
  engine_packs=common.engine_pack_hashes(image)
  output=config.result_path(phase,grant['usedRuns']+1)
  assert not output.exists(),'Refusing to overwrite an existing receipt'
  before=config.NP.budget_runs(harness,str(config.BUDGET))
  harness.check_budget_available('automated',str(config.BUDGET),reserve_sec=grant['cleanupReserveSeconds']+limit,campaign_id=CAMPAIGN);grant['usedRuns']+=1;grant_path.write_text(json.dumps(grant,indent=2)+'\n');folder=SCRATCH/('competitive-2660-'+phase+'-'+uuid.uuid4().hex[:8]);paired=SCRATCH/('native-paired-backup-competitive-'+uuid.uuid4().hex[:10]) if not restoring else None
  try:
   folder=harness.validate_disposable_root(str(folder))
   result=harness.run_bds_harness(folder,None,timeout,script,budget_file=str(config.BUDGET),campaign_id=CAMPAIGN,artifact_collector=(lambda container:helper.collect(container,paired,include_resource_packs=True)) if paired else None,interactive_console=True,approved_timeout_limit=timeout)
   staged={**engine_packs,**common.file_hashes(folder,('behavior_packs','resource_packs'))};result.update(nativeProfile=config.PROFILE['id'],maximumRunSecondsIncludingShutdown=limit,image=image['name'],imagePinned=image,inputs=inputs,releaseStackSha256=sha(stack_path),stagedPackHashes=staged,restoredFileHashes=restored_files,scratchPath=str(folder),clientTested=False)
   try:
    logs=(folder/'bds_logs.txt').read_text();assert 'Version: 1.26.60.6' in logs and result['budget']['charged_sec']<=limit,'Wrong engine or exceeded release run limit'
    lines=[line.split('[ECONOMY_RUNTIME]',1)[1].strip() for line in logs.splitlines() if '[ECONOMY_RUNTIME]' in line];assert len(lines)==1,'Actual compiled production runtime startup missing/duplicated';runtime=json.loads(lines[0]);assert runtime['commandsRegistered'] is True and runtime['healthy'] is True and runtime['invariantHolds'] is True and runtime['discrepancyCoins']==0,'Compiled production startup or backing is unhealthy';assert runtime['competitiveNativeProof']==proof.fingerprint(capabilities) and runtime['bankSetupNativeProof']==bank.proof_sha(bank_capabilities),'Compiled production gate stamps differ from verified source';result['productionRuntime']=runtime
    if paired:
     backup=helper.verify_backup(paired);assert {name:digest for name,digest in proof.paired_files(backup).items() if name.startswith(proof.PACK_ROOTS)}==staged,'Stopped release pack inventory changed';result.update(pairedBackupPath=str(paired),pairedBackupManifestSha256=sha(paired/'paired_backup.json'))
    else:proof.verify_paired_execution(capture,result,metadata);result.update(restoredBackupPath=str(seed),restoredBackupManifestSha256=sha(seed/'paired_backup.json'),pairedCaptureResult=str(capture_path.relative_to(BASE)))
   except (AssertionError,ValueError,OSError,KeyError) as error:result['status']='FAIL';result['errors'].append(str(error))
  except Exception as error:
   charged=config.NP.charged_since(harness,str(config.BUDGET),before,CAMPAIGN)
   result={'status':'ERROR','errors':[str(error)],'budget':{'charged_sec':charged or 0},'receipt':None,'scratchPath':str(folder),'nativeProfile':config.PROFILE['id'],'imagePinned':image}
  grant['chargedSeconds']=round(grant['chargedSeconds']+result['budget']['charged_sec'],2);grant['attempts'].append({'phase':phase,'status':result['status'],'chargedSeconds':result['budget']['charged_sec'],'scratchPath':str(folder),'sourceManifestSha256':fingerprint});grant_path.write_text(json.dumps(grant,indent=2)+'\n');output.write_text(json.dumps(result,indent=2)+'\n')
  if restoring and result['status']=='PASS':
   (OUT/'RELEASE_VERIFICATION.json').write_text(json.dumps({'version':1,'status':'PRODUCTION_STACK_NATIVE_PASS_FOR_RECORDED_INPUTS','releaseStackSha256':sha(stack_path),'imageId':image['id'],'captureResult':capture_path.name,'captureResultSha256':sha(capture_path),'restoreResult':output.name,'restoreResultSha256':sha(output),'pairedBackupPath':str(seed),'pairedBackupManifestSha256':sha(seed/'paired_backup.json'),'clientQualified':False},indent=2)+'\n')
  print(json.dumps({'result':str(output),'status':result['status'],'errors':result['errors'],'receipt':result.get('receipt'),'budget':result['budget'],'pairedBackupPath':str(paired) if paired else None},indent=2));raise SystemExit(0 if result['status']=='PASS' else 1)
if __name__=='__main__':main()
