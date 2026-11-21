"""Exact reviewed test-world transaction. Default mode only verifies/previews.
--execute requires the user's separate deployment approval, recorded verbatim.
No broadcast, account change, world reset or automatic competition activation.
"""
from pathlib import Path
import argparse,datetime,hashlib,importlib.util,json,shutil,subprocess,time,uuid
OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
BASE=ROOT.parent
SERVER=Path('/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028/server')
NAME='minecraft-framework-1.26.60.6-test-20261028'
WORLD='Bank Layout Test 20261029'
def run(*args):return subprocess.check_output(args,text=True,stderr=subprocess.PIPE,timeout=30).strip()
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def hashes(folder):
 assert not folder.is_symlink()
 result={}
 for path in folder.rglob('*'):
  assert not path.is_symlink(),'Refuse symlink in paired state'
  if path.is_file():result[str(path.relative_to(folder))]=sha(path)
 return result
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def running():return run('docker','inspect','--format','{{.State.Running}}',NAME)=='true'
def stop():
 if not running():return
 run('docker','exec',NAME,'sh','-c','printf %s "$1" > /srv/bds/poc-console','sh','stop\n')
 deadline=time.monotonic()+30
 while running() and time.monotonic()<deadline:time.sleep(.2)
 assert not running() and run('docker','inspect','--format','{{.State.ExitCode}}',NAME)=='0','Normal clean stop required; refuse a forced backup'
def main():
 parser=argparse.ArgumentParser();parser.add_argument('--execute',action='store_true');parser.add_argument('--approval-evidence');parser.add_argument('--review-sha256');args=parser.parse_args()
 assert not args.execute or args.approval_evidence and len(args.approval_evidence.strip())>=3,'Record the separate actual user deployment approval'
 review_path=OUT/'SETUP_USABILITY_INSTALLED_BASELINE.json';assert not args.execute or args.review_sha256==sha(review_path),'Execution requires the exact user-approved review SHA256';snapshot=json.loads(review_path.read_text());stack=json.loads((OUT/'RELEASE_STACK.json').read_text());assert snapshot['releaseStackSha256']==sha(OUT/'RELEASE_STACK.json')
 image=json.loads((BASE/'runtime/IMAGE.json').read_text());assert run('docker','inspect','--format','{{.Image}}',NAME)==image['id'] and running()
 mounts=json.loads(run('docker','inspect','--format','{{json .Mounts}}',NAME));assert any(row['Source']==str(SERVER) and row['Destination']=='/srv/bds' and row['RW'] for row in mounts)
 for name,digest in snapshot['controlHashes'].items():assert sha(SERVER/name)==digest,'Live control file changed: '+name
 for name,digest in snapshot['allWorldPackListHashes'].items():
  path=(SERVER/name).resolve();assert path.is_relative_to(SERVER.resolve()) and sha(path)==digest,'Live world pack selection changed'
 for name,digest in stack['inputs'].items():assert sha(BASE/name)==digest,'Candidate source/archive changed: '+name
 changed=[]
 for pack in snapshot['packs']:
  target=(SERVER/pack['folder']).resolve();assert target.is_relative_to(SERVER/pack['category']);assert hashes(target)==pack['installedHashes'],'Installed pack changed: '+pack['uuid']
  candidate=next(row for row in stack['packs'] if row['uuid']==pack['uuid']);source=(BASE/candidate['folder']).resolve();assert source.is_relative_to(OUT/'release-stack') and hashes(source)==candidate['hashes'],'Candidate pack changed'
  if pack['changes']:changed.append((pack,candidate,source,target))
 allowed={'8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d','1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a','3a50d43c-7306-4b15-8e24-7f925e365105'}
 assert {row[0]['uuid'] for row in changed}==allowed==set(snapshot['changedPackIds']),'Only the reviewed economy BP/RP and Land Claim BP may change'
 changed_files=sum(len(row[0]['changes']) for row in changed);assert changed_files==snapshot['changedFiles'],'Exact reviewed file delta changed'
 for pack,candidate,_,_ in changed:
  delta={name:{'before':pack['installedHashes'].get(name),'after':candidate['hashes'].get(name)} for name in sorted(set(pack['installedHashes'])|set(candidate['hashes'])) if pack['installedHashes'].get(name)!=candidate['hashes'].get(name)}
  assert delta==pack['changes'],'Reviewed per-file before/after hashes differ'
 world_lists=[]
 for world in (SERVER/'worlds').iterdir():
  if not world.is_dir():continue
  for category,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
   path=world/name;data=json.loads(path.read_text());assert {row['pack_id'] for row in data}=={row['uuid'] for row in stack['packs'] if row['category']==category},'Existing world uses a different pack selection'
   world_lists.append((path,data,category))
 assert {path.parent.name for path,_,_ in world_lists}=={WORLD,'Civic Creative Day Test'},'Review covers the two existing test worlds only'
 verification=json.loads((OUT/'RELEASE_VERIFICATION.json').read_text());assert verification['version']==1 and verification['status']=='PRODUCTION_STACK_NATIVE_PASS_FOR_RECORDED_INPUTS' and verification['imageId']==image['id'] and verification['releaseStackSha256']==sha(OUT/'RELEASE_STACK.json'),'Current compiled-stack proof pair required'
 release_results=[]
 for phase,boots in [('capture',1),('restore',2)]:
  path=(OUT/verification[phase+'Result']).resolve();assert path.parent==OUT.resolve() and path.name.startswith('RESULT_release_'+phase+'_') and sha(path)==verification[phase+'ResultSha256'],'Native receipt changed or escapes the review'
  result=json.loads(path.read_text());receipt=result.get('receipt',{});assert result['status']=='PASS' and result['errors']==[] and result['releaseStackSha256']==verification['releaseStackSha256'] and result['imagePinned']['id']==image['id'] and receipt.get('productionPacks')==19 and receipt.get('qualificationOverrides') is False and receipt.get('boots')==boots,'Exact actual compiled-stack native proof required'
  for name,digest in result['inputs'].items():
   current=(BASE/name).resolve();assert current.is_relative_to(BASE.resolve()) and sha(current)==digest,'Release execution input changed: '+name
  release_results.append(result)
 capture,restored=release_results;assert capture['pairedBackupPath']==restored['restoredBackupPath']==verification['pairedBackupPath'] and capture['pairedBackupManifestSha256']==restored['restoredBackupManifestSha256']==verification['pairedBackupManifestSha256'],'Release restore is not paired with this capture'
 proof=load('install_competitive_proof',ROOT/'server-addons/economy/tools/generate_competitive_qualification.py');capabilities=proof.check();assert all(value['qualified'] for value in capabilities['features'].values())
 bank=load('install_bank_proof',ROOT/'server-addons/economy/tools/generate_bank_setup.py');bank_proof=bank.check();assert bank_proof['qualified']
 load('install_auction_proof',ROOT/'server-addons/economy/tools/packaging/auction_qualification.py').check()
 if not args.execute:
  print(json.dumps({'status':'VERIFIED_REVIEW_ONLY','liveModified':False,'worlds':sorted({path.parent.name for path,_,_ in world_lists}),'changedPacks':len(changed),'changedFiles':changed_files,'reviewSha256':sha(review_path),'candidateSha256':sha(OUT/'RELEASE_STACK.json'),'approvalRequiredBeforeExecute':True}));return
 transaction=SERVER.parent/('setup-usability-1.3.1-rollout-20261029-'+uuid.uuid4().hex[:10]);transaction.mkdir(exist_ok=False);backup=transaction/'paired-before';stage=transaction/'candidate-stage';stage.mkdir()
 for pack,candidate,source,target in changed:
  destination=stage/pack['uuid'];shutil.copytree(source,destination);assert hashes(destination)==candidate['hashes']
 policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',NAME);verified=False;mutated=False;safe_to_start=True
 receipt={'reviewSha256':sha(review_path),'changedPacks':len(changed),'changedFiles':changed_files,'status':'PREPARED','approvalEvidence':args.approval_evidence,'container':NAME,'candidateSha256':sha(OUT/'RELEASE_STACK.json'),'transaction':str(transaction),'pairedBackup':str(backup),'originalRestartPolicy':policy,'publicRelease':False}
 try:
  run('docker','update','--restart=no',NAME);stop();backup.mkdir()
  for name in ['worlds','behavior_packs','resource_packs','config']:shutil.copytree(SERVER/name,backup/name)
  for path in SERVER.iterdir():
   if path.is_file() and path.suffix in ['.json','.properties']:shutil.copy2(path,backup/path.name)
  before=hashes(backup);assert all(sha(SERVER/name)==digest for name,digest in before.items()),'Paired backup differs from stopped server';verified=True
  (transaction/'PAIRED_BACKUP.json').write_text(json.dumps({'status':'CLEAN_STOPPED_PAIRED_BACKUP','exitCode':0,'hashes':before,'serverRoot':str(SERVER)},indent=2)+'\n')
  mutated=True;safe_to_start=False
  for pack,candidate,source,target in changed:
   target.rename(transaction/('replaced-'+pack['uuid']));(stage/pack['uuid']).rename(target);assert hashes(target)==candidate['hashes']
  for path,data,category in world_lists:
   for reference in data:reference['version']=next(row['version'] for row in stack['packs'] if row['uuid']==reference['pack_id'])
   path.write_text(json.dumps(data,indent=2)+'\n')
  for name,digest in before.items():
   if name.startswith('worlds/') and not name.endswith(('world_behavior_packs.json','world_resource_packs.json')):assert sha(SERVER/name)==digest,'World data changed while stopped'
  for pack in stack['packs']:
   target=SERVER/next(row['folder'] for row in snapshot['packs'] if row['uuid']==pack['uuid']);assert hashes(target)==pack['hashes']
  since=datetime.datetime.now(datetime.timezone.utc).isoformat();run('docker','start',NAME);deadline=time.monotonic()+45;runtime=None
  while time.monotonic()<deadline:
   assert running(),'Candidate server exited before startup acceptance'
   logs=run('docker','logs','--since',since,NAME)
   if '[ECONOMY_STARTUP_ERROR]' in logs:raise AssertionError('Candidate production startup reported an error')
   lines=[line.split('[ECONOMY_RUNTIME]',1)[1].strip() for line in logs.splitlines() if '[ECONOMY_RUNTIME]' in line]
   if lines:runtime=json.loads(lines[-1]);break
   time.sleep(.5)
  assert runtime and runtime['healthy'] is True and runtime['invariantHolds'] is True and runtime['discrepancyCoins']==0 and runtime['commandsRegistered'] is True,'Candidate startup/backing not verified'
  assert runtime['competitiveNativeProof']==proof.fingerprint(capabilities) and runtime['bankSetupNativeProof']==bank.proof_sha(bank_proof),'Installed runtime proof stamps differ'
  receipt.update(status='INSTALLED_AWAITING_CLIENT_ACCEPTANCE',cleanStopExit=0,worldDataUnchangedWhileStopped=True,backupHashes=before,productionRuntime=runtime,installedPackHashes={row['uuid']:row['hashes'] for row in stack['packs']})
  safe_to_start=True
 except BaseException as error:
  receipt.update(status='FAILED',error=str(error))
  if verified and mutated:
   stop()
   for name in ['worlds','behavior_packs','resource_packs','config']:
    (SERVER/name).rename(transaction/('failed-'+name));shutil.copytree(backup/name,SERVER/name)
   for path in backup.iterdir():
    if path.is_file():shutil.copy2(path,SERVER/path.name)
   assert all(sha(SERVER/name)==digest for name,digest in before.items()),'Rollback differs from verified paired state';receipt['status']='ROLLED_BACK_AFTER_FAILURE';safe_to_start=True
  raise
 finally:
  if not safe_to_start:receipt.update(status='HELD_FOR_PAIRED_ROLLBACK_REVIEW',automaticRestartDisabled=True)
  (OUT/'SETUP_USABILITY_INSTALLATION.json').write_text(json.dumps(receipt,indent=2)+'\n')
  if safe_to_start:
   run('docker','update','--restart='+policy,NAME)
   if not running():run('docker','start',NAME)
 print(json.dumps({'status':receipt['status'],'pairedBackup':str(backup),'clientAcceptancePending':True}))
if __name__=='__main__':main()
