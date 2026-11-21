"""Install only reviewed economy packs into the user-authorized flat test server."""
from pathlib import Path
import subprocess, json, hashlib, shutil, zipfile, datetime, time
ROOT=Path(__file__).resolve().parents[2]
REPORT=Path(__file__).resolve().parent
SERVER=Path('/Users/lucasraicu/Downloads/minecraft-framework-flat-test-20261027/server')
BACKUP=SERVER.parent/'backup-before-setup-coordinate-fix-1.0.3'
CONTAINER='minecraft-framework-flat-test-20261027'
PACKS={'behavior_packs':'8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d','resource_packs':'1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a'}
def hashes(root):
 return {str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(root.rglob('*')) if p.is_file()}
def run(*args):return subprocess.check_output(args,text=True).strip()
assert not BACKUP.exists(), 'Never overwrite a prior backup'
assert run('docker','inspect','--format','{{.State.Running}}',CONTAINER)=='true'
# Validate staged archives before touching the server.
staged={}
for category,uid in PACKS.items():
 name='economy_bp.mcpack' if category=='behavior_packs' else 'economy_rp.mcpack'
 with zipfile.ZipFile(ROOT/'server-addons/economy/dist'/name) as z:
  data={n:z.read(n) for n in z.namelist() if not n.endswith('/')}
  assert all(not Path(n).is_absolute() and '..' not in Path(n).parts for n in data)
  manifest=json.loads(data['manifest.json']);assert manifest['header']['uuid']==uid and manifest['header']['version']==[1,0,3]
  staged[category]=data
restart_policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',CONTAINER)
run('docker','update','--restart=no',CONTAINER)
try:
 run('docker','exec',CONTAINER,'sh','-c',"printf 'stop\\n' > /srv/bds/poc-console")
 for _ in range(100):
  if run('docker','inspect','--format','{{.State.Running}}',CONTAINER)=='false':break
  time.sleep(.2)
 assert run('docker','inspect','--format','{{.State.Running}}',CONTAINER)=='false','Console stop did not finish; do not force stop'
 assert run('docker','inspect','--format','{{.State.ExitCode}}',CONTAINER)=='0'
except BaseException:
 run('docker','update','--restart='+restart_policy,CONTAINER)
 raise
try:
 BACKUP.mkdir()
 for name in ['worlds','behavior_packs','resource_packs']:
  shutil.copytree(SERVER/name,BACKUP/name)
 for p in SERVER.iterdir():
  if p.is_file() and p.suffix in ['.json','.properties']:shutil.copy2(p,BACKUP/p.name)
 backup_hashes=hashes(BACKUP)
 for name,h in backup_hashes.items():assert hashlib.sha256((SERVER/name).read_bytes()).hexdigest()==h,name
 (REPORT/'BACKUP_HASHES.json').write_text(json.dumps(backup_hashes,indent=2)+'\n')
 before_world=hashes(SERVER/'worlds')
 for category,uid in PACKS.items():
  dest=SERVER/category/('pack_'+uid);assert dest.is_dir()
  # Archive membership must match the existing pack; no unmanaged files removed.
  assert set(hashes(dest))==set(staged[category]),'Unexpected pack members; review before updating'
  for name,data in staged[category].items():(dest/name).write_bytes(data)
  assert hashes(dest)=={n:hashlib.sha256(d).hexdigest() for n,d in staged[category].items()}
 world=SERVER/'worlds/Flat Framework Test'
 for category,filename in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
  p=world/filename;entries=json.loads(p.read_text());matches=[e for e in entries if e['pack_id']==PACKS[category]];assert len(matches)==1
  matches[0]['version']=[1,0,3];p.write_text(json.dumps(entries,indent=2)+'\n')
 after_world=hashes(SERVER/'worlds')
 changed=[n for n,h in before_world.items() if after_world.get(n)!=h]
 assert sorted(changed)==['Flat Framework Test/world_behavior_packs.json','Flat Framework Test/world_resource_packs.json'],changed
 receipt={'status':'INSTALLED_PENDING_STARTUP_CHECK','container':CONTAINER,'backup':str(BACKUP),'backupFiles':len(backup_hashes),'version':[1,0,3],'worldChangesWhileStopped':changed,'mainSha256':hashlib.sha256(staged['behavior_packs']['scripts/main.js']).hexdigest(),'installedPackHashes':{c:hashes(SERVER/c/('pack_'+u)) for c,u in PACKS.items()},'nativeArenaQualified':False,'clientTested':False}
 (REPORT/'DEPLOYMENT_RECEIPT.json').write_text(json.dumps(receipt,indent=2)+'\n')
except BaseException:
 # Restore only files touched by this installer while the server is stopped.
 for category,uid in PACKS.items():
  old=BACKUP/category/('pack_'+uid)
  if old.exists():shutil.copytree(old,SERVER/category/('pack_'+uid),dirs_exist_ok=True)
 for filename in ['world_behavior_packs.json','world_resource_packs.json']:
  old=BACKUP/'worlds/Flat Framework Test'/filename
  if old.exists():shutil.copy2(old,SERVER/'worlds/Flat Framework Test'/filename)
 raise
finally:
 run('docker','update','--restart='+restart_policy,CONTAINER)
 run('docker','start',CONTAINER)
print(json.dumps({'container':CONTAINER,'backup':str(BACKUP),'status':'restarted; inspect startup before claiming success'}))
