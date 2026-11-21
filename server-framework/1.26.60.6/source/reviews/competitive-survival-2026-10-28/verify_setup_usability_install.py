"""Independent post-install pack, paired-backup and actual startup verification.
Reads archived DB bytes only; never opens or hashes a running world DB.
"""
from pathlib import Path
import datetime,hashlib,json,subprocess
OUT=Path(__file__).resolve().parent
BASE=OUT.parents[2]
SERVER=Path('/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028/server')
NAME='minecraft-framework-1.26.60.6-test-20261028'
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def hashes(folder):
 result={}
 for path in folder.rglob('*'):
  if path.is_symlink():raise ValueError('Unexpected symlink')
  if path.is_file():result[str(path.relative_to(folder))]=sha(path)
 return result
def docker(*args):return subprocess.check_output(['docker',*args],text=True,stderr=subprocess.PIPE,timeout=30).strip()
def main():
 receipt_path=OUT/'SETUP_USABILITY_INSTALLATION.json';receipt=json.loads(receipt_path.read_text());stack=json.loads((OUT/'RELEASE_STACK.json').read_text());baseline=json.loads((OUT/'SETUP_USABILITY_INSTALLED_BASELINE.json').read_text())
 assert receipt['status']=='INSTALLED_AWAITING_CLIENT_ACCEPTANCE' and receipt['worldDataUnchangedWhileStopped'] is True and receipt['cleanStopExit']==0
 assert receipt['candidateSha256']==sha(OUT/'RELEASE_STACK.json') and receipt['reviewSha256']==sha(OUT/'SETUP_USABILITY_INSTALLED_BASELINE.json')
 info=json.loads(docker('inspect',NAME))[0];assert info['State']['Running'] and info['HostConfig']['RestartPolicy']['Name']==receipt['originalRestartPolicy']
 assert info['Image']==json.loads((BASE/'runtime/IMAGE.json').read_text())['id']
 for pack in stack['packs']:
  installed=SERVER/next(row['folder'] for row in baseline['packs'] if row['uuid']==pack['uuid']);assert hashes(installed)==pack['hashes'],'Installed pack differs: '+pack['uuid']
 verified_worlds=[]
 for world in (SERVER/'worlds').iterdir():
  if not world.is_dir():continue
  for category,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
   actual=json.loads((world/name).read_text());expected={row['uuid']:row['version'] for row in stack['packs'] if row['category']==category};assert {row['pack_id']:row['version'] for row in actual}==expected
  verified_worlds.append(world.name)
 assert sorted(verified_worlds)==['Bank Layout Test 20261029','Civic Creative Day Test']
 backup=Path(receipt['pairedBackup']);assert backup.is_relative_to(SERVER.parent) and backup.name=='paired-before';archived=json.loads((backup.parent/'PAIRED_BACKUP.json').read_text());assert archived['status']=='CLEAN_STOPPED_PAIRED_BACKUP' and archived['exitCode']==0 and archived['hashes']==receipt['backupHashes'];assert hashes(backup)==archived['hashes']
 logs=docker('logs','--since',info['State']['StartedAt'],NAME);errors=[line for line in logs.splitlines() if '[ECONOMY_STARTUP_ERROR]' in line or ' ERROR]' in line or '[Scripting][error]' in line.lower()];assert not errors,errors
 starts=[json.loads(line.split('[ECONOMY_RUNTIME]',1)[1].strip()) for line in logs.splitlines() if '[ECONOMY_RUNTIME]' in line];assert len(starts)==1;runtime=starts[0]
 assert runtime==receipt['productionRuntime'] and runtime['healthy'] and runtime['invariantHolds'] and runtime['commandsRegistered'] and runtime['discrepancyCoins']==0
 assert runtime['competitiveNativeProof']==json.loads((OUT/'RESULT_release_capture_171.json').read_text())['productionRuntime']['competitiveNativeProof']
 report={'status':'PASS','verifiedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'containerRunning':True,'restartPolicyRestored':True,'changedPacks':3,'changedPackFiles':14,'exactInstalledPacksVerified':len(stack['packs']),'pairedBackupFilesVerified':len(archived['hashes']),'bothWorldPackListsMatch':True,'worldDataUnchangedWhileStopped':True,'stoppedWorldEvidence':'Installer verified every archived world data file against stopped originals before restart; independent audit rehashed the entire archived pair. Running DB never read.','startupErrors':errors,'healthy':True,'invariantHolds':True,'discrepancyCoins':0,'candidateSha256':receipt['candidateSha256'],'reviewSha256':receipt['reviewSha256'],'installationReceiptSha256':sha(receipt_path),'pairedBackup':str(backup),'clientTested':False,'day0Frozen':False,'liveArenaMoved':False,'seasonLaunched':False}
 (OUT/'SETUP_USABILITY_POST_INSTALLATION.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report))
if __name__=='__main__':main()
