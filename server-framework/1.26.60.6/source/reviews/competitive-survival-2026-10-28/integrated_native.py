"""Current-source, scoped capture/restore checks in owned disposable BDS only.
No live server path is accepted. This module performs no native execution on import.
"""
from pathlib import Path
import hashlib,importlib.util,io,json,shutil,subprocess,uuid,zipfile

OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
BASE=ROOT.parent
SCRATCH=Path('/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025')
CAMPAIGN='competitive-survival-2026-10-28'
GATE='source/server-addons/economy/src/runtime/competitive_qualification.ts'
GATES=(GATE,'source/server-addons/economy/src/runtime/bank_setup_evidence.ts','source/server-addons/economy/src/runtime/auction_qualification.ts')
PROBE='behavior_packs/economy_probe/scripts/probe.js'
SCOPE_MAP={'height':('arenaHeight',),'market':('catalog','cache','staffReserve'),'shelf':('shelf',),'policy':('policy',),'arena':('practice',)}
ARENA_CASES=('ranked1v1','ranked2v2','casual1v1','casual2v2','ffa')
def run_seconds(scope,grant):
 seconds=grant.get('scopeRunSecondsIncludingShutdown',{}).get(scope,grant['maximumRunSecondsIncludingShutdown'])
 assert type(seconds) is int and 6<=seconds<=(180 if scope=='height' else 125),'Native wall allowance must fit the bounded harness plus five-second shutdown reserve'
 return seconds
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def source_evidence(phase):
 script=OUT/(phase+'.js');manifest_path=OUT/('SOURCE_'+phase+'.json');manifest=json.loads(manifest_path.read_text())
 assert manifest['phase']==phase and manifest['bundleSha256']==sha(script),'Integrated native bundle changed; rebuild'
 assert manifest.get('excludedGeneratedGates')==list(GATES) and not any(gate in manifest['inputs'] for gate in GATES),'Unexpected generated gate exclusion'
 inputs=dict(manifest['inputs'])
 for name,digest in inputs.items():
  path=(BASE/name).resolve();assert not Path(name).is_absolute() and path.is_relative_to(BASE.resolve()) and path.is_file() and not path.is_symlink() and sha(path)==digest,'Integrated native input changed: '+name
 inputs[str(manifest_path.relative_to(BASE))]=sha(manifest_path);inputs[str(script.relative_to(BASE))]=sha(script)
 return script,manifest_path,manifest,inputs
def file_hashes(folder,roots=('worlds','behavior_packs','resource_packs','config')):
 result={str(path.relative_to(folder)):sha(path) for name in roots for path in (folder/name).rglob('*') if path.is_file()}
 if roots==('worlds','behavior_packs','resource_packs','config'):result['server.properties']=sha(folder/'server.properties')
 return result
def engine_pack_hashes(image):
 """Read only /opt/bds assets from the exact image ID, without starting BDS.
 The harness copies these into /run before overlaying the staged addon packs."""
 command=['docker','run','--rm','--network=none','--cpus=1','--memory=128m','--entrypoint','/bin/sh',image['id'],'-c','cd /opt/bds && find behavior_packs resource_packs -type f -exec sha256sum {} +']
 result=subprocess.run(command,capture_output=True,text=True,timeout=30,check=True);hashes={}
 for line in result.stdout.splitlines():
  digest,name=line.split(None,1);name=name.strip();assert len(digest)==64 and not Path(name).is_absolute() and '..' not in Path(name).parts and name.startswith(('behavior_packs/','resource_packs/'))
  assert name not in hashes;hashes[name]=digest
 assert hashes,'Pinned native engine pack inventory is empty';return hashes
def owned_backup(path,helper):
 path=path.resolve();assert path.is_relative_to(SCRATCH.resolve()) and path.name.startswith('native-paired-backup-competitive-'),'Only a recorded disposable campaign backup is accepted'
 metadata=helper.verify_backup(path);assert metadata.get('resourcePacksIncluded') is True;return path,metadata
def main(args):
 phase=args.phase;parts=phase.split('_');scope=parts[1];restoring=parts[-1]=='restore'
 assert scope in SCOPE_MAP and parts[-1] in ('capture','restore')
 case=parts[2] if scope in ('arena','height') and len(parts)==4 else None
 assert len(parts)==3 or scope in ('arena','height') and len(parts)==4 and (case in ARENA_CASES if scope=='arena' else case in ('prepare','inspect','fault')) and (not restoring or scope=='height' and case=='fault'),'Unknown native format scope'
 helper=load('integrated_stopped_backup',ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')
 policy=load('integrated_proof_policy',ROOT/'server-addons/economy/tools/generate_competitive_qualification.py')
 script,manifest_path,manifest,inputs=source_evidence(phase)
 grant_path=OUT/'NATIVE_APPROVAL.json';grant=json.loads(grant_path.read_text());assert grant['approved'] and grant['campaignId']==CAMPAIGN
 capture=None;capture_path=None;restore_files=None;seed=None
 if restoring:
  assert args.restore and args.capture_result and not args.seed_bank_backup,'A restore requires its exact actual capture receipt and backup'
  capture_path=args.capture_result.resolve();assert capture_path.is_relative_to(OUT) and (capture_path.name.startswith(f'RESULT_competitive_{scope}_capture_') or scope=='height' and case=='fault' and capture_path.name.startswith('RESULT_competitive_height_fault_capture_') or scope=='arena' and any(capture_path.name.startswith(f'RESULT_competitive_arena_{name}_capture_') for name in ARENA_CASES))
  capture=policy.read_result(capture_path,BASE);seed,metadata=owned_backup(args.restore,helper)
  assert capture.get('pairedBackupPath')==str(seed) and capture.get('pairedBackupManifestSha256')==sha(seed/'paired_backup.json'),'Capture/backup pair differs'
  assert capture['receipt'].get('checks',{}).get('nativeStoppedPairedCapture') is True,'Capture did not verify its stopped paired backup'
 else:
  assert not args.restore and not args.capture_result,'Capture cannot accept a restore receipt'
  if args.seed_bank_backup:seed,metadata=owned_backup(args.seed_bank_backup,helper)
 image=json.loads((BASE/'runtime/IMAGE.json').read_text())
 required=set()
 for feature in SCOPE_MAP[scope]:required.update(policy.RESTORE_CHECKS[feature] if restoring else set(policy.SCOPES[feature])-set(policy.RESTORE_CHECKS[feature]))
 if case:required=({'nativeArenaMoveHeldStoppedRecovery'} if restoring else {'nativeArenaMovePartialRecoveryFence'} if case=='fault' else {'nativeArenaHeightInspection'} if case=='inspect' else {'nativeArenaHeightBackupPrepared'}) if scope=='height' else {'nativeArenaFormatCasePassed'} # only the final aggregate restore can qualify all five formats
 fault_pair=None
 if scope=='height' and case is None and not restoring:
  required.discard('nativeArenaMovePartialRecoveryFence');required.discard('nativeArenaMoveHeldStoppedRecovery')
  assert args.height_fault_result and args.height_fault_restore_result,'Height capture requires actual current-source fault capture and stopped restore'
  first=args.height_fault_result.resolve();second=args.height_fault_restore_result.resolve();assert first.is_relative_to(OUT) and second.is_relative_to(OUT)
  fault=policy.read_result(first,BASE);cold=policy.read_result(second,BASE)
  assert fault['receipt']['checks'].get('nativeArenaMovePartialRecoveryFence') is True and cold['receipt']['checks'].get('nativeArenaMoveHeldStoppedRecovery') is True and cold.get('pairedCaptureResult')==str(first.relative_to(BASE))
  fm=helper.verify_backup(Path(fault['pairedBackupPath']));policy.verify_paired_execution(fault,cold,fm)
  fault_pair={'nativeHeightFaultResult':str(first.relative_to(BASE)),'nativeHeightFaultResultSha256':sha(first),'nativeHeightFaultRestoreResult':str(second.relative_to(BASE)),'nativeHeightFaultRestoreResultSha256':sha(second)}
 limit=run_seconds(scope,grant)
 if not args.execute:
  print(json.dumps({'phase':phase,'sourceInputs':len(inputs),'image':image,'requiredChecks':sorted(required),'seedBackup':str(seed) if seed else None,'maximumRunSecondsIncludingShutdown':limit,'nativeExecution':False},indent=2));return
 engine_packs=engine_pack_hashes(image)
 harness=load('integrated_native_harness',ROOT/'server-addons/economy/tools/bedrock/harness.py')
 harness.IMAGE_NAME=image['name'];harness.EXPECTED_IMAGE_PREFIX=image['id'].removeprefix('sha256:');harness.APPROVED_CAMPAIGN_ID=CAMPAIGN;harness.APPROVED_CAMPAIGN_CAP_SEC=grant['aggregateCeilingSeconds']
 original=harness.setup_staging
 def setup(folder,probe,bank=None):
  nonlocal restore_files
  original(folder,probe,None)
  if seed:
   helper.restore_files(seed,folder)
   if restoring:
    restore_files=file_hashes(folder);assert restore_files==policy.paired_files(metadata),'Restored paired files differ before launching BDS'
    shutil.copyfile(probe,folder/PROBE);return
  bp=folder/'behavior_packs/economy_probe'
  old=json.loads((bp/'manifest.json').read_text())
  # Keep the archived probe UUID: native world dynamic properties belong to it.
  probe_manifest=harness.generate_manifest(old['header']['uuid'],next(module['uuid'] for module in old['modules'] if module['type']=='script'))
  for category in ('behavior_packs','resource_packs'):
   directory=folder/category
   if directory.exists():shutil.rmtree(directory) # only the marked, owned disposable staging root
   directory.mkdir()
  bp.mkdir();shutil.copytree(ROOT/'server-addons/economy/economy_bp',bp,dirs_exist_ok=True,ignore=shutil.ignore_patterns('scripts'))
  probe_manifest['dependencies']=[{'module_name':'@minecraft/server','version':'2.12.0-beta'},{'module_name':'@minecraft/server-ui','version':'2.4.0-beta'},{'module_name':'@minecraft/server-gametest','version':'1.0.0-beta'}]
  (bp/'manifest.json').write_text(json.dumps(probe_manifest));(bp/'scripts').mkdir(exist_ok=True);shutil.copyfile(probe,bp/'scripts/probe.js')
  target=bp/'structures/economy/bank_empty.mcstructure';target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/'server-addons/economy/generated/bank-empty.mcstructure',target)
  rows={'behavior_packs':[{'pack_id':probe_manifest['header']['uuid'],'version':probe_manifest['header']['version']}],'resource_packs':[]}
  def install(pack,files):
   category='resource_packs' if any(module['type']=='resources' for module in pack['modules']) else 'behavior_packs';destination=folder/category/('pack_'+pack['header']['uuid']);destination.mkdir()
   for name,data in files.items():
    assert not Path(name).is_absolute() and '..' not in Path(name).parts
    path=destination/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(data)
   rows[category].append({'pack_id':pack['header']['uuid'],'version':pack['header']['version']})
  rp=ROOT/'server-addons/economy/economy_rp';pack=json.loads((rp/'manifest.json').read_text());pack['dependencies']=[];files={str(path.relative_to(rp)):path.read_bytes() for path in rp.rglob('*') if path.is_file()};files['manifest.json']=json.dumps(pack).encode();install(pack,files)
  compat=load('integrated_compatibility_jsonc',ROOT/'server-addons/compatibility/build.py')
  def archive(data):
   with zipfile.ZipFile(io.BytesIO(data)) as z:
    for name in z.namelist():
     if name.endswith('.mcpack'):archive(z.read(name))
    for name in z.namelist():
     if not name.endswith('manifest.json'):continue
     try:pack=compat.parse_jsonc(z.read(name))
     except Exception:continue
     if 'header' not in pack:continue
     prefix=name[:-len('manifest.json')];install(pack,{n[len(prefix):]:z.read(n) for n in z.namelist() if n.startswith(prefix) and not n.endswith('/')})
  for name in ('The land claim Addon[4.0.0].mcaddon','Gravestones V2.0.8.mcaddon'):archive((OUT/'compatibility-dist'/name).read_bytes())
  world_folder=folder/'worlds/Bedrock level'
  for category,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:(world_folder/name).write_text(json.dumps(rows[category]))
  if not seed:shutil.copyfile('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat',world_folder/'level.dat')
  permissions=folder/'config/default/permissions.json';permissions.parent.mkdir(parents=True,exist_ok=True);permissions.write_text(json.dumps({'allowed_modules':['@minecraft/server','@minecraft/server-ui','@minecraft/server-gametest']}))
  props=folder/'server.properties';props.write_text(props.read_text().replace('allow-cheats=false','allow-cheats=true').replace('default-player-permission-level=member','default-player-permission-level=operator'))
 harness.setup_staging=setup
 harness.validate_receipt=lambda receipt:[] if receipt and receipt.get('status')=='PASS' and receipt.get('probe')=='competitive-integrated-v1' and receipt.get('phase')==phase and all(receipt.get('checks',{}).get(name) is True for name in required) else ['Incomplete current-source scoped observations']
 with harness.GlobalBDSLock():
  grant=json.loads(grant_path.read_text());limit=run_seconds(scope,grant);assert grant['approved'] and grant['campaignId']==CAMPAIGN and grant['usedRuns']<grant['maximumRuns'] and grant['chargedSeconds']+limit<=grant['maximumAdditionalChargedSeconds']
  assert not any(row['phase']==phase and row['status']=='PASS' and row.get('sourceManifestSha256')==sha(manifest_path) for row in grant['attempts']),'Stop after matching source-bound scoped PASS'
  harness.check_budget_available('automated',str(SCRATCH/'budget.json'),reserve_sec=grant['cleanupReserveSeconds']+limit,campaign_id=CAMPAIGN)
  grant['usedRuns']+=1;grant_path.write_text(json.dumps(grant,indent=2)+'\n');folder=harness.validate_disposable_root(str(SCRATCH/('competitive-2660-'+phase+'-'+uuid.uuid4().hex[:8])))
  paired=SCRATCH/('native-paired-backup-competitive-'+uuid.uuid4().hex[:10]) if not restoring else None
  result=harness.run_bds_harness(folder,None,limit-5,script,budget_file=str(SCRATCH/'budget.json'),campaign_id=CAMPAIGN,artifact_collector=(lambda container:helper.collect(container,paired,include_resource_packs=True)) if paired else None,interactive_console=True,approved_timeout_limit=175 if scope=='height' else 120)
  staged=file_hashes(folder,('behavior_packs','resource_packs'))
  if fault_pair:result.update(fault_pair)
  result.update(inputs=inputs,imagePinned=image,scratchPath=str(folder),stagedPackHashes={**engine_packs,**staged},stagedAddonPackHashes=staged,pinnedEnginePackHashes=engine_packs,maximumRunSecondsIncludingShutdown=limit,clientTested=False,nativeProbePath=PROBE,nativeSourceManifest=str(manifest_path.relative_to(BASE)),bundleSha256=manifest['bundleSha256'],excludedGeneratedGates=list(GATES),restoredFileHashes=restore_files)
  try:
   assert 'Version: 1.26.60.6' in (folder/'bds_logs.txt').read_text(),'Wrong actual native engine'
   assert result['budget']['charged_sec']<=limit,'Run exceeded disclosed wall allowance; stop for review'
   if paired:
    metadata=helper.verify_backup(paired);assert metadata.get('resourcePacksIncluded') is True
    packs={name:digest for name,digest in policy.paired_files(metadata).items() if name.startswith(policy.PACK_ROOTS)};assert packs==result['stagedPackHashes'],'Stopped paired packs differ from executed staging'
    result.update(pairedBackupPath=str(paired),pairedBackupManifestSha256=sha(paired/'paired_backup.json'))
    if result.get('status')=='PASS':result['receipt']['checks']['nativeStoppedPairedCapture']=True
   else:
    result.update(pairedCaptureResult=str(capture_path.relative_to(BASE)),restoredBackupPath=str(seed),restoredBackupManifestSha256=sha(seed/'paired_backup.json'));policy.verify_paired_execution(capture,result,metadata)
  except (AssertionError,ValueError,OSError,KeyError) as error:result['status']='FAIL';result['errors'].append(str(error))
  grant['chargedSeconds']=round(grant['chargedSeconds']+result['budget']['charged_sec'],2);grant['attempts'].append({'phase':phase,'status':result['status'],'chargedSeconds':result['budget']['charged_sec'],'scratchPath':str(folder),'sourceManifestSha256':sha(manifest_path)});grant_path.write_text(json.dumps(grant,indent=2)+'\n')
  output=OUT/f'RESULT_{phase}_{grant["usedRuns"]}.json';output.write_text(json.dumps(result,indent=2)+'\n')
  print(json.dumps({'result':str(output),'status':result['status'],'errors':result['errors'],'receipt':result.get('receipt'),'budget':result['budget']},indent=2));raise SystemExit(0 if result['status']=='PASS' else 1)
