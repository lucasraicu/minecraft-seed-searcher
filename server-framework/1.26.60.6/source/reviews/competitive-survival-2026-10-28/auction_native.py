"""Current-source auction qualification, charged to the approved active campaign.
Only owned disposable roots are accepted; no live server or historical receipts
are changed. Reuses existing actual 24-reward, partial-write and restore probes.
"""
from pathlib import Path
import argparse,hashlib,importlib.util,json,shutil,uuid
OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
BASE=ROOT.parent
PROBE='behavior_packs/economy_probe/scripts/probe.js'
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def validate(receipt,restoring):
 if not receipt or receipt.get('status')!='PASS':return ['Actual native auction receipt failed']
 if restoring:
  return [] if receipt.get('probe')=='native-claim-stopped-restore-v1' and receipt.get('restoredDays')==24 and receipt.get('replayNativeWrites')==0 and receipt.get('nativePartialAndInterruptedStoppedReplayBlocked') is True else ['Incomplete stopped auction observations']
 checks=receipt.get('checks',{});rewards=receipt.get('rewards',[])
 errors=[name for name in ['nativeFullInventoryClaimUnchanged','nativeAll24ClaimsDeliveredAndColdRootReplayBlocked','nativePartialAndInterruptedClaimNoReplay','nativeRewardCustodyManifestSaved'] if checks.get(name) is not True]
 if len(rewards)!=24 or sorted(row['day'] for row in rewards)!=list(range(1,25)) or not all(row.get('prepared') is True for row in rewards) or len(receipt.get('claims',[]))!=24:errors.append('Not all 24 native claims were delivered')
 pearls=[row for day in rewards if day['day']==12 for row in day.get('observed',[]) if row.get('typeId')=='minecraft:ender_pearl']
 if len(pearls)!=2 or any(row.get('amount')!=16 for row in pearls):errors.append('Day12 must retain exactly two 16-pearl native stacks')
 return errors
def main():
 parser=argparse.ArgumentParser();parser.add_argument('phase',choices=['capture','restore']);parser.add_argument('--execute',action='store_true');parser.add_argument('--restore',type=Path);parser.add_argument('--capture-result',type=Path);args=parser.parse_args();restoring=args.phase=='restore';phase='auction_'+args.phase
 common=load('auction_common',OUT/'integrated_native.py');helper=load('auction_backup',ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')
 config=common.config
 SCRATCH=config.SCRATCH
 CAMPAIGN=config.CAMPAIGN
 manifest_path=OUT/('SOURCE_'+phase+'.json');manifest=json.loads(manifest_path.read_text());script=OUT/(phase+'.js');assert sha(script)==manifest['bundleSha256']
 for name,digest in manifest['inputs'].items():
  path=(ROOT/name).resolve();assert path.is_relative_to(ROOT) and path.is_file() and not path.is_symlink() and sha(path)==digest,'Changed auction input: '+name
 assert bool(args.restore)==restoring and bool(args.capture_result)==restoring,'Restore needs its exact capture and paired backup'
 seed=None;capture=None;restored_files=None
 if restoring:
  capture_path=args.capture_result.resolve();assert capture_path.is_relative_to(OUT) and capture_path.name.startswith('RESULT_auction_capture_')
  capture=json.loads(capture_path.read_text());seed,metadata=common.owned_backup(args.restore,helper)
  assert capture['status']=='PASS' and capture['pairedBackupPath']==str(seed) and capture['pairedBackupManifestSha256']==sha(seed/'paired_backup.json'),'Different capture/backup pair'
  source=json.loads((ROOT/capture['nativeSourceManifest']).read_text())
  for name in manifest['productionInputs']:
   if name in source['inputs']:assert source['inputs'][name]==manifest['inputs'][name],'Capture/restore production source changed'
 grant_path=config.APPROVAL
 grant=json.loads(grant_path.read_text())
 assert grant['campaignId']==CAMPAIGN
 limit=grant.get('scopeRunSecondsIncludingShutdown',{}).get('auction',grant['maximumRunSecondsIncludingShutdown'])
 assert type(limit) is int and 6<=limit<=180
 timeout=common.probe_timeout(limit,grant.get('shutdownAllowanceSeconds',5))
 harness=load('auction_harness',ROOT/'server-addons/economy/tools/bedrock/harness.py')
 image=config.NP.apply_to_harness(harness,config.PROFILE,grant,BASE)
 harness.validate_run_timeout(timeout,CAMPAIGN,timeout)
 fixture=Path(config.PROFILE['fixtures']['bankSetupLevelDat'])
 if not config.LEGACY:assert sha(fixture)==config.PROFILE['fixtures']['bankSetupLevelDatSha256'],'Unexpected fixture hash'
 if capture:
  assert capture['imagePinned']==image and capture.get('nativeProfile',config.PROFILE['id'] if config.LEGACY else None)==config.PROFILE['id'],'Capture image/profile mismatch'
 if not args.execute:print(json.dumps({'phase':phase,'sourceInputs':len(manifest['inputs']),'nativeExecution':False,'nativeProfile':config.PROFILE['id'],'image':image,'probeTimeoutSeconds':timeout,'maximumRunSecondsIncludingShutdown':limit}));return
 original=harness.setup_staging
 def setup(folder,probe,bank=None):
  nonlocal restored_files
  original(folder,probe,None)
  if seed:
   helper.restore_files(seed,folder);restored_files=common.file_hashes(folder);assert restored_files=={row['path']:row['sha256'] for row in metadata['files'] if row['path'].startswith(('worlds/','behavior_packs/','resource_packs/','config/')) or row['path']=='server.properties'}
   shutil.copyfile(probe,folder/PROBE);return
  bp=folder/'behavior_packs/economy_probe';probe_manifest=json.loads((bp/'manifest.json').read_text());probe_manifest['dependencies']=[{'module_name':'@minecraft/server','version':'2.12.0-beta'},{'module_name':'@minecraft/server-gametest','version':'1.0.0-beta'}];(bp/'manifest.json').write_text(json.dumps(probe_manifest))
  world=folder/'worlds/Bedrock level';shutil.copyfile(fixture,world/'level.dat')
  permissions=folder/'config/default/permissions.json';permissions.parent.mkdir(parents=True,exist_ok=True);permissions.write_text(json.dumps({'allowed_modules':['@minecraft/server','@minecraft/server-gametest']}))
 harness.setup_staging=setup;harness.validate_receipt=lambda receipt:validate(receipt,restoring)
 with harness.GlobalBDSLock():
  grant=json.loads(grant_path.read_text());assert grant['approved'] and grant['usedRuns']<grant['maximumRuns'] and grant['chargedSeconds']+limit<=grant['maximumAdditionalChargedSeconds']
  start=grant.get('approvedPassStartsAfterAttempt',0)
  assert type(start) is int and 0<=start<=len(grant['attempts'])
  assert not any(row['phase']==phase and row['status']=='PASS' and row.get('sourceManifestSha256')==sha(manifest_path) for row in grant['attempts'][start:]),'Stop after matching scoped PASS within this approved pass'
  harness.inspect_docker_image(harness.IMAGE_NAME,harness.EXPECTED_IMAGE_PREFIX)
  engine_packs=common.engine_pack_hashes(image)
  output=config.result_path(phase,grant['usedRuns']+1)
  assert not output.exists(),'Refusing to overwrite an existing receipt'
  before=config.NP.budget_runs(harness,str(config.BUDGET))
  harness.check_budget_available('automated',str(config.BUDGET),reserve_sec=grant['cleanupReserveSeconds']+limit,campaign_id=CAMPAIGN)
  grant['usedRuns']+=1;grant_path.write_text(json.dumps(grant,indent=2)+'\n');folder=SCRATCH/('competitive-2660-'+phase+'-'+uuid.uuid4().hex[:8])
  paired=SCRATCH/('native-paired-backup-competitive-'+uuid.uuid4().hex[:10]) if not restoring else None
  try:
   folder=harness.validate_disposable_root(str(folder))
   result=harness.run_bds_harness(folder,None,timeout,script,budget_file=str(config.BUDGET),campaign_id=CAMPAIGN,artifact_collector=(lambda container:helper.collect(container,paired,include_resource_packs=True)) if paired else None,interactive_console=True,approved_timeout_limit=timeout)
   staged={**engine_packs,**common.file_hashes(folder,('behavior_packs','resource_packs'))};result.update(nativeProfile=config.PROFILE['id'],maximumRunSecondsIncludingShutdown=limit,image=image['name'],imagePinned=image,bundleSha256=manifest['bundleSha256'],nativeSourceManifest=str(manifest_path.relative_to(ROOT)),inputs=manifest['inputs'],stagedPackHashes=staged,restoredFileHashes=restored_files,scratchPath=str(folder),clientTested=False)
   try:
    assert 'Version: 1.26.60.6' in (folder/'bds_logs.txt').read_text() and result['budget']['charged_sec']<=limit,'Wrong engine or exceeded native allowance'
    if paired:
     backup=helper.verify_backup(paired);packs={row['path']:row['sha256'] for row in backup['files'] if row['path'].startswith(('behavior_packs/','resource_packs/'))};assert packs==staged,'Stopped packs differ from executed staging'
     result.update(pairedBackupPath=str(paired),pairedBackupManifestSha256=sha(paired/'paired_backup.json'))
    else:
     assert {name:digest for name,digest in staged.items() if name!=PROBE}=={name:digest for name,digest in capture['stagedPackHashes'].items() if name!=PROBE},'Restored packs changed outside the explicitly replaced probe'
     result.update(restoredBackupPath=str(seed),restoredBackupManifestSha256=sha(seed/'paired_backup.json'),pairedCaptureResult=str(capture_path.relative_to(ROOT)))
   except (AssertionError,ValueError,OSError,KeyError) as error:result['status']='FAIL';result['errors'].append(str(error))
  except Exception as error:
   charged=config.NP.charged_since(harness,str(config.BUDGET),before,CAMPAIGN)
   result={'status':'ERROR','errors':[str(error)],'budget':{'charged_sec':charged or 0},'receipt':None,'scratchPath':str(folder),'nativeProfile':config.PROFILE['id'],'imagePinned':image}
  grant['chargedSeconds']=round(grant['chargedSeconds']+result['budget']['charged_sec'],2);grant['attempts'].append({'phase':phase,'status':result['status'],'chargedSeconds':result['budget']['charged_sec'],'scratchPath':str(folder),'sourceManifestSha256':sha(manifest_path)});grant_path.write_text(json.dumps(grant,indent=2)+'\n')
  output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({'result':str(output),'status':result['status'],'errors':result['errors'],'receipt':result.get('receipt'),'budget':result['budget']},indent=2));raise SystemExit(0 if result['status']=='PASS' else 1)
if __name__=='__main__':main()
