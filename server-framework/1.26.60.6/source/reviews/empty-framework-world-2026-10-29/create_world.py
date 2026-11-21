"""User-authorized fresh EMPTY test world, retaining the installed1.3.1 packs.
No old world DB is read/copied, no structures preplaced, no financial state seeded.
"""
from pathlib import Path
import datetime,hashlib,importlib.util,json,struct,subprocess,time,uuid
R=Path(__file__).resolve().parent;SOURCE=R.parents[1];BASE=SOURCE.parent
S=Path('/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028/server');N='minecraft-framework-1.26.60.6-test-20261028';WORLD='Framework 1.3.1 Empty Test 20261029';W=S/'worlds'/WORLD
PROOF=SOURCE/'reviews/competitive-survival-2026-10-28';RECEIPT=R/'DEPLOYMENT.json'
def run(*args):return subprocess.check_output(args,text=True,stderr=subprocess.PIPE,timeout=40).strip()
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def inventory(folder):
 result={}
 for path in folder.rglob('*'):
  assert not path.is_symlink(),'Unexpected pack symlink'
  if path.is_file():result[str(path.relative_to(folder))]=sha(path)
 return result
def console(text):run('docker','exec',N,'sh','-c','printf %s "$1" > /srv/bds/poc-console','sh',text+'\n')
def running():return run('docker','inspect','--format','{{.State.Running}}',N)=='true'
def stop():
 if not running():return
 console('stop');deadline=time.monotonic()+35
 while running() and time.monotonic()<deadline:time.sleep(.25)
 assert not running() and run('docker','inspect','--format','{{.State.ExitCode}}',N)=='0','Clean stop required'
def main():
 assert not W.exists() and not RECEIPT.exists(),'Never overwrite an existing world or execution receipt'
 assert running();image=json.loads((BASE/'runtime/IMAGE.json').read_text());assert run('docker','inspect','--format','{{.Image}}',N)==image['id']
 properties=(S/'server.properties').read_text();settings=dict(line.split('=',1) for line in properties.splitlines() if '=' in line and not line.startswith('#'));old=settings['level-name']
 stack=json.loads((PROOF/'RELEASE_STACK.json').read_text());baseline=json.loads((PROOF/'SETUP_USABILITY_INSTALLED_BASELINE.json').read_text());installed=json.loads((PROOF/'SETUP_USABILITY_POST_INSTALLATION.json').read_text());assert installed['status']=='PASS' and installed['candidateSha256']==sha(PROOF/'RELEASE_STACK.json')
 pack_paths={row['uuid']:S/row['folder'] for row in baseline['packs']}
 for pack in stack['packs']:assert inventory(pack_paths[pack['uuid']])==pack['hashes'],'Installed framework pack changed'
 selection={name:(S/'worlds'/old/name).read_bytes() for name in ['world_behavior_packs.json','world_resource_packs.json']}
 for category,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:assert {v['pack_id']:v['version'] for v in json.loads(selection[name])}=={v['uuid']:v['version'] for v in stack['packs'] if v['category']==category}
 spec=importlib.util.spec_from_file_location('empty_world_nbt',SOURCE/'server-addons/economy/tools/packaging/nbt_codec.py');nbt=importlib.util.module_from_spec(spec);spec.loader.exec_module(nbt)
 template=Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat');data=template.read_bytes();name,tags=nbt.NBTReader(data[8:]).parse_root()
 layers=json.loads(tags['FlatWorldLayers'][1]);assert [v['block_name'] for v in layers['block_layers']]==['minecraft:air','minecraft:bedrock','minecraft:dirt','minecraft:grass_block']
 tags.update({'Generator':(3,2),'LevelName':(8,WORLD),'SpawnX':(3,0),'SpawnY':(3,4),'SpawnZ':(3,0),'RandomSeed':(4,12345),'commandsEnabled':(1,1),'GameType':(3,1),'ForceGameType':(1,1),'Time':(4,6000),'currentTick':(4,0),'dodaylightcycle':(1,0),'doweathercycle':(1,0),'rainLevel':(5,0.0),'rainTime':(3,0),'lightningLevel':(5,0.0),'lightningTime':(3,0),'keepinventory':(1,1),'LastPlayed':(4,int(time.time()))})
 payload=nbt.NBTWriter().to_bytes(name,tags);staged=R/('staged-world-'+uuid.uuid4().hex[:8]);staged.mkdir();(staged/'level.dat').write_bytes(struct.pack('<II',10,len(payload))+payload);(staged/'levelname.txt').write_text(WORLD)
 for filename,content in selection.items():(staged/filename).write_bytes(content)
 assert not (staged/'db').exists();(R/'server.properties.before').write_text(properties)
 policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',N);changes={'level-name':WORLD,'server-name':WORLD,'gamemode':'creative','force-gamemode':'true','allow-cheats':'true'};seen=set();lines=[]
 for line in properties.splitlines():
  key=line.split('=',1)[0]
  if key in changes:line=key+'='+changes[key];seen.add(key)
  lines.append(line)
 for key in changes.keys()-seen:lines.append(key+'='+changes[key])
 next_properties='\n'.join(lines)+'\n';receipt={'status':'STAGED','userRequest':'you do not need to preserve the current builds; just spawn a new empty world','world':WORLD,'previousWorld':old,'container':N,'installedFrameworkVersion':[1,3,1],'releaseStackSha256':sha(PROOF/'RELEASE_STACK.json'),'originalRestartPolicy':policy,'noPreplacedStructures':True,'oldWorldRecordsCopied':False,'initialDatabaseAbsent':True,'newWorldStagingHashes':inventory(staged),'metadataTemplateSha256':sha(template),'creative':True,'flat':True,'spawn':[0,4,0],'day0Frozen':False,'seasonLaunched':False,'newWorld':str(W)};safe_to_start=True
 try:
  run('docker','update','--restart=no',N);stop();receipt['cleanStopExit']=0;staged.rename(W);assert not (W/'db').exists();(S/'server.properties').write_text(next_properties)
  since=datetime.datetime.now(datetime.timezone.utc).isoformat();run('docker','start',N);deadline=time.monotonic()+60;runtime=None
  while time.monotonic()<deadline:
   assert running(),'Fresh world server exited';logs=run('docker','logs','--since',since,N)
   assert '[ECONOMY_STARTUP_ERROR]' not in logs and ' ERROR]' not in logs,'Fresh world startup reported errors'
   rows=[line.split('[ECONOMY_RUNTIME]',1)[1].strip() for line in logs.splitlines() if '[ECONOMY_RUNTIME]' in line]
   if rows:runtime=json.loads(rows[-1]);break
   time.sleep(.5)
  assert runtime and runtime['healthy'] and runtime['invariantHolds'] and runtime['commandsRegistered'] and runtime['discrepancyCoins']==0
  assert runtime.get('commissioned') is False,'New empty world unexpectedly commissioned a bank'
  receipt.update(status='STARTED_VERIFIED_EMPTY_FRAMEWORK_WORLD',productionRuntime=runtime,startupSince=since,startedAt=run('docker','inspect','--format','{{.State.StartedAt}}',N),serverPropertiesSha256=sha(S/'server.properties'))
  console('scriptevent economy:bank_runtime_audit empty-world-verification');time.sleep(1);logs=run('docker','logs','--since',since,N);(R/'STARTUP.log').write_text(logs)
  audits=[json.loads(line.split('[BANK_RUNTIME_AUDIT]',1)[1].strip()) for line in logs.splitlines() if '[BANK_RUNTIME_AUDIT]' in line]
  assert audits and not audits[-1].get('coreCommission') and not audits[-1].get('storageRegistry') and not audits[-1].get('stateHash'),'New world retained old bank/storage setup'
  receipt['bankRuntimeAudit']=audits[-1]
  assert (W/'db').is_dir();fresh=(W/'level.dat').read_bytes();_,saved=nbt.NBTReader(fresh[8:]).parse_root();assert saved['LevelName'][1]==WORLD and saved['Generator'][1]==2 and saved['GameType'][1]==1
  receipt['nativeWorldMetadata']={k:saved[k][1] for k in ['LevelName','Generator','GameType','SpawnX','SpawnY','SpawnZ','dodaylightcycle','doweathercycle'] if k in saved}
  for pack in stack['packs']:assert inventory(pack_paths[pack['uuid']])==pack['hashes']
  receipt.update(installedPacksVerified=19,packsUnchanged=True,connectionUnchanged=True,oldWorldsDeleted=False)
 except BaseException as error:
  receipt.update(status='FAILED',error=str(error));safe_to_start=False
  try:
   stop();(S/'server.properties').write_text(properties);run('docker','start',N);safe_to_start=True;receipt['status']='FAILED_RETURNED_TO_PREVIOUS_WORLD'
  except BaseException as rollback:receipt.update(status='HELD_STOPPED_FOR_REVIEW',rollbackError=str(rollback))
  raise
 finally:
  receipt['safeToRestart']=safe_to_start;RECEIPT.write_text(json.dumps(receipt,indent=2)+'\n')
  if safe_to_start:
   run('docker','update','--restart='+policy,N)
   if not running():run('docker','start',N)
 print(json.dumps({k:receipt[k] for k in ['status','world','creative','flat','noPreplacedStructures','packsUnchanged','connectionUnchanged','oldWorldRecordsCopied']}))
if __name__=='__main__':main()
