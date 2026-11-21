"""Install paired presentation packs after a clean, verified backup; preserve world records."""
from pathlib import Path
import json,hashlib,subprocess,time,shutil,zipfile

REPORT=Path(__file__).resolve().parent;ROOT=REPORT.parents[1]
SERVER=Path('/Users/lucasraicu/Downloads/minecraft-civic-flat-test-20261028/server')
VERSION=json.loads((ROOT/'server-addons/economy/economy_bp/manifest.json').read_text())['header']['version']
BACKUP=SERVER.parent/('backup-before-civic-admin-placement-'+'.'.join(map(str,VERSION)))
NAME='minecraft-civic-flat-test-20261028'
def run(*args):return subprocess.check_output(args,text=True).strip()
def hashes(folder):return {str(p.relative_to(folder)):hashlib.sha256(p.read_bytes()).hexdigest() for p in folder.rglob('*') if p.is_file()}

assert not BACKUP.exists(),'Backup already exists; do not redeploy blindly'
assert run('docker','inspect','--format','{{.State.Running}}',NAME)=='true'
policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',NAME)
run('docker','update','--restart=no',NAME)
installing=False
try:
 run('docker','exec',NAME,'sh','-c',"printf 'stop\\n' > /srv/bds/poc-console")
 for _ in range(100):
  if run('docker','inspect','--format','{{.State.Running}}',NAME)=='false':break
  time.sleep(.2)
 assert run('docker','inspect','--format','{{.State.Running}}',NAME)=='false'
 assert run('docker','inspect','--format','{{.State.ExitCode}}',NAME)=='0'
 BACKUP.mkdir()
 for name in ['worlds','behavior_packs','resource_packs','config']:shutil.copytree(SERVER/name,BACKUP/name)
 for p in SERVER.iterdir():
  if p.is_file() and p.suffix in ['.json','.properties']:shutil.copy2(p,BACKUP/p.name)
 before=hashes(BACKUP)
 for n,h in before.items():assert hashlib.sha256((SERVER/n).read_bytes()).hexdigest()==h,n
 installed=[];installing=True
 for kind,category in [('bp','behavior_packs'),('rp','resource_packs')]:
  with zipfile.ZipFile(ROOT/f'server-addons/economy/dist/economy_{kind}.mcpack') as archive:
   manifest=json.loads(archive.read('manifest.json'));uid=manifest['header']['uuid'];dest=SERVER/category/('pack_'+uid)
   assert dest.is_dir()
   files={}
   for n in archive.namelist():
    if n.endswith('/'):continue
    assert not Path(n).is_absolute() and '..' not in Path(n).parts
    target=dest/n;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(archive.read(n))
    assert target.read_bytes()==archive.read(n);files[n]=hashlib.sha256(target.read_bytes()).hexdigest()
   installed.append({'category':category,'uuid':uid,'version':manifest['header']['version'],'hashes':files})
   for p in (SERVER/'worlds').glob('*/world_'+category+'.json'):
    data=json.loads(p.read_text());entries=[entry for entry in data if entry['pack_id']==uid];assert len(entries)==1
    entries[0]['version']=manifest['header']['version'];p.write_text(json.dumps(data,indent=2)+'\n')
 # Install only the changed Land Claim BP; preserve its existing RP and other packs.
 claim=json.loads((REPORT/'LANDCLAIM_INSTALL.json').read_text())
 archive=ROOT/claim['archive']
 assert hashlib.sha256(archive.read_bytes()).hexdigest()==claim['archiveSha256']
 def claim_files(data):
  import io
  with zipfile.ZipFile(io.BytesIO(data)) as z:
   for name in z.namelist():
    if name.endswith('.mcpack'):
     found=claim_files(z.read(name))
     if found:return found
   for name in z.namelist():
    if not name.endswith('manifest.json'):continue
    try:m=json.loads(z.read(name))
    except json.JSONDecodeError:continue
    if m.get('header',{}).get('uuid')==claim['uuid']:
     prefix=name[:-len('manifest.json')]
     return {n[len(prefix):]:z.read(n) for n in z.namelist() if n.startswith(prefix) and not n.endswith('/')}
 files=claim_files(archive.read_bytes());assert files
 dest=SERVER/'behavior_packs'/('pack_'+claim['uuid'])
 for name,data in files.items():
  assert not Path(name).is_absolute() and '..' not in Path(name).parts
  assert hashlib.sha256(data).hexdigest()==claim['hashes'][name]
  target=dest/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
  assert target.read_bytes()==data
 installed.append({'category':'behavior_packs','uuid':claim['uuid'],'version':claim['version'],'hashes':claim['hashes']})
 for n,h in before.items():
  if n.startswith('worlds/') and not n.endswith(('world_behavior_packs.json','world_resource_packs.json')):
   assert hashlib.sha256((SERVER/n).read_bytes()).hexdigest()==h,n
 (REPORT/'DEPLOYMENT.json').write_text(json.dumps({'container':NAME,'root':str(SERVER.parent),'backup':str(BACKUP),'cleanStopExit':0,'backupHashes':before,'installed':installed,'worldRecordsUnchangedWhileStopped':True,'status':'INSTALLED_PENDING_STARTUP_VERIFICATION'},indent=2)+'\n')
except Exception:
 if installing:
  for category,uid in [('behavior_packs','8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d'),('resource_packs','1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a'),('behavior_packs','3a50d43c-7306-4b15-8e24-7f925e365105')]:
   shutil.copytree(BACKUP/category/('pack_'+uid),SERVER/category/('pack_'+uid),dirs_exist_ok=True)
  for p in (BACKUP/'worlds').glob('*/world_*_packs.json'):shutil.copy2(p,SERVER/p.relative_to(BACKUP))
 raise
finally:
 run('docker','update','--restart='+policy,NAME)
 if run('docker','inspect','--format','{{.State.Running}}',NAME)=='false':run('docker','start',NAME)
print('Verified backup and exact BP/RP'+'.'.join(map(str,VERSION))+' installation; world records retained; server restarted')
