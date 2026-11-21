"""Stage a separate blank Creative/daytime world, then switch the manual endpoint."""
from pathlib import Path
import subprocess,json,hashlib,shutil,sys,uuid,struct,time

REPO=Path(__file__).resolve().parents[2];REPORT=Path(__file__).resolve().parent
OLD='minecraft-civic-flat-test-20261028';NEW='minecraft-civic-creative-test-20261028'
SOURCE=Path('/Users/lucasraicu/Downloads/minecraft-civic-flat-test-20261028/server')
ROOT=Path('/Users/lucasraicu/Downloads/minecraft-civic-creative-test-20261028');SERVER=ROOT/'server'
WORLD='Civic Creative Day Test'
BACKUP=SOURCE.parent/'backup-before-creative-world-switch-20261028'
def run(*args):return subprocess.check_output(args,text=True).strip()
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

assert not ROOT.exists(),'Never replace an existing world'
assert not BACKUP.exists(),'Never overwrite an existing backup'
assert run('docker','inspect','--format','{{.State.Running}}',OLD)=='true'
assert subprocess.run(['docker','inspect',NEW],capture_output=True).returncode!=0
image=run('docker','inspect','--format','{{.Image}}',OLD)
old_policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',OLD)
active={category:json.loads((SOURCE/'worlds/Civic Framework Flat Test'/filename).read_text()) for category,filename in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]}
ROOT.mkdir();SERVER.mkdir()
temp='creative-distribution-'+uuid.uuid4().hex[:8]
run('docker','create','--name',temp,'--entrypoint','true',image)
try:run('docker','cp',temp+':/opt/bds/.',str(SERVER))
finally:run('docker','rm',temp)

inventories=[]
for category,entries in active.items():
 for entry in entries:
  name='pack_'+entry['pack_id'];source=SOURCE/category/name;dest=SERVER/category/name
  assert source.is_dir();shutil.copytree(source,dest)
  hashes={str(p.relative_to(source)):sha(p) for p in source.rglob('*') if p.is_file()}
  for n,h in hashes.items():assert sha(dest/n)==h,n
  inventories.append({'category':category,'uuid':entry['pack_id'],'version':entry['version'],'hashes':hashes})
assert len(inventories)==19
for n in ['permissions.json','allowlist.json']:shutil.copy2(SOURCE/n,SERVER/n)
shutil.copytree(SOURCE/'config',SERVER/'config',dirs_exist_ok=True)

sys.path.insert(0,str(REPO/'server-addons/economy/tools/packaging'))
from nbt_codec import NBTReader,NBTWriter
metadata=Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat').read_bytes()
name,tags=NBTReader(metadata[8:]).parse_root()
tags.update({'Generator':(3,2),'LevelName':(8,WORLD),'SpawnX':(3,0),'SpawnY':(3,4),'SpawnZ':(3,0),'RandomSeed':(4,12345),'commandsEnabled':(1,1),'GameType':(3,1),'ForceGameType':(1,1),'Time':(4,6000),'currentTick':(4,0),'dodaylightcycle':(1,0),'doweathercycle':(1,0),'rainLevel':(5,0.0),'rainTime':(3,0),'lightningLevel':(5,0.0),'lightningTime':(3,0),'keepinventory':(1,1),'playerssleepingpercentage':(3,25)})
world=SERVER/'worlds'/WORLD;world.mkdir(parents=True)
payload=NBTWriter().to_bytes(name,tags);(world/'level.dat').write_bytes(struct.pack('<II',10,len(payload))+payload)
(world/'levelname.txt').write_text(WORLD)
for category,filename in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
 (world/filename).write_text(json.dumps(active[category],indent=2)+'\n')
assert not (world/'db').exists(),'No existing world records may be copied'
properties={}
for line in (SOURCE/'server.properties').read_text().splitlines():
 if '=' in line and not line.startswith('#'):
  key,value=line.split('=',1);properties[key]=value
properties.update({'server-name':WORLD,'level-name':WORLD,'level-seed':'12345','gamemode':'creative','force-gamemode':'true','allow-cheats':'true','online-mode':'true','allow-list':'true','texturepack-required':'true'})
(SERVER/'server.properties').write_text('\n'.join(k+'='+v for k,v in properties.items())+'\n')
receipt={'container':NEW,'root':str(ROOT),'world':WORLD,'oldContainer':OLD,'oldRoot':str(SOURCE.parent),'image':image,'imageTag':'bedrock-verification-poc:1.26.52.3','activePacks':inventories,'blankFlat':True,'oldWorldRecordsCopied':False,'noPreplacedStructures':True,'creative':True,'forceGamemode':True,'daylightCycle':False,'time':6000,'clearWeather':True,'weatherCycle':False,'spawn':[0,4,0],'oldRestartPolicy':old_policy,'status':'STAGED_PENDING_SWITCH'}
(REPORT/'STAGING.json').write_text(json.dumps(receipt,indent=2)+'\n')

run('docker','update','--restart=no',OLD)
try:
 run('docker','exec',OLD,'sh','-c',"printf 'stop\\n' > /srv/bds/poc-console")
 for _ in range(100):
  if run('docker','inspect','--format','{{.State.Running}}',OLD)=='false':break
  time.sleep(.2)
 assert run('docker','inspect','--format','{{.State.Running}}',OLD)=='false'
 assert run('docker','inspect','--format','{{.State.ExitCode}}',OLD)=='0'
 BACKUP.mkdir()
 for n in ['worlds','behavior_packs','resource_packs','config']:shutil.copytree(SOURCE/n,BACKUP/n)
 for p in SOURCE.iterdir():
  if p.is_file() and p.suffix in ['.json','.properties']:shutil.copy2(p,BACKUP/p.name)
 hashes={str(p.relative_to(BACKUP)):sha(p) for p in BACKUP.rglob('*') if p.is_file()}
 for n,h in hashes.items():assert sha(SOURCE/n)==h,n
 (REPORT/'PREVIOUS_WORLD_BACKUP.json').write_text(json.dumps({'backup':str(BACKUP),'cleanStopExit':0,'hashes':hashes,'oldFilesPreserved':True},indent=2)+'\n')
 args=['docker','create','--name',NEW,'--cpus','4','--memory','4g','--restart','unless-stopped','-i','-t','-e','LD_LIBRARY_PATH=/srv/bds','-p','19144:19144/tcp','-p','19134-19143:19134-19143/udp','--mount',f'type=bind,src={SERVER},dst=/srv/bds',image]
 run(*args);run('docker','start',NEW)
except BaseException:
 # Preserve both roots; return the established endpoint to its previous server.
 if subprocess.run(['docker','inspect',NEW],capture_output=True).returncode==0:subprocess.run(['docker','stop',NEW],capture_output=True)
 run('docker','update','--restart='+old_policy,OLD)
 if run('docker','inspect','--format','{{.State.Running}}',OLD)=='false':run('docker','start',OLD)
 raise
receipt.update(status='STARTED_PENDING_VERIFICATION',previousWorldBackup=str(BACKUP),previousWorldBackupFiles=len(hashes),oldCleanStopExit=0,oldStoppedWithRestartDisabled=True,connectionUnchanged={'address':'ioans-imac-pro.tailf1f04e.ts.net','port':443,'requiresTailscale':True})
(REPORT/'DEPLOYMENT.json').write_text(json.dumps(receipt,indent=2)+'\n')
print('New blank Creative/day world started with19matchingpacks; previous world clean-stopped, backed up and preserved')
