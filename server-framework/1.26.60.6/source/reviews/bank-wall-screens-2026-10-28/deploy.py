"""Install paired presentation packs after a clean, verified backup; preserve world records."""
from pathlib import Path
import json,hashlib,subprocess,time,shutil,zipfile

REPORT=Path(__file__).resolve().parent;ROOT=REPORT.parents[1]
SERVER=Path('/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028/server')
VERSION=json.loads((ROOT/'server-addons/economy/economy_bp/manifest.json').read_text())['header']['version']
BACKUP=SERVER.parent/('backup-before-wall-screens-'+'.'.join(map(str,VERSION)))
NAME='minecraft-framework-1.26.60.6-test-20261028'
def run(*args):return subprocess.check_output(args,text=True).strip()
def hashes(folder):return {str(p.relative_to(folder)):hashlib.sha256(p.read_bytes()).hexdigest() for p in folder.rglob('*') if p.is_file()}

assert not BACKUP.exists(),'Backup already exists; do not redeploy blindly'
assert run('docker','inspect','--format','{{.State.Running}}',NAME)=='true'
policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',NAME)
run('docker','update','--restart=no',NAME)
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
 installed=[]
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
 # Land Claim change is the exact fixture capacity for the112screen tiles.
 import io
 archive=REPORT/'compatibility-dist/The land claim Addon[4.0.0].mcaddon'
 def find_claim(data):
  with zipfile.ZipFile(io.BytesIO(data)) as z:
   for n in z.namelist():
    if n.endswith('.mcpack'):
     found=find_claim(z.read(n))
     if found:return found
   for n in z.namelist():
    if not n.endswith('manifest.json'):continue
    try:m=json.loads(z.read(n))
    except:continue
    if m.get('header',{}).get('uuid')=='3a50d43c-7306-4b15-8e24-7f925e365105':
     prefix=n[:-len('manifest.json')];return {f[len(prefix):]:z.read(f) for f in z.namelist() if f.startswith(prefix) and not f.endswith('/')}
 files=find_claim(archive.read_bytes());assert files
 dest=SERVER/'behavior_packs/pack_3a50d43c-7306-4b15-8e24-7f925e365105'
 for n,data in files.items():
  assert not Path(n).is_absolute() and '..' not in Path(n).parts
  target=dest/n;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data);assert target.read_bytes()==data
 installed.append({'category':'behavior_packs','uuid':'3a50d43c-7306-4b15-8e24-7f925e365105','version':[4,0,0],'hashes':{n:hashlib.sha256(data).hexdigest() for n,data in files.items()}})
 for n,h in before.items():
  if n.startswith('worlds/') and not n.endswith(('world_behavior_packs.json','world_resource_packs.json')):
   assert hashlib.sha256((SERVER/n).read_bytes()).hexdigest()==h,n
 (REPORT/'DEPLOYMENT.json').write_text(json.dumps({'container':NAME,'root':str(SERVER.parent),'backup':str(BACKUP),'cleanStopExit':0,'backupHashes':before,'installed':installed,'worldRecordsUnchangedWhileStopped':True,'status':'INSTALLED_PENDING_STARTUP_AND_EXPLICIT_PRESENTATION_UPGRADE'},indent=2)+'\n')
finally:
 run('docker','update','--restart='+policy,NAME)
 if run('docker','inspect','--format','{{.State.Running}}',NAME)=='false':run('docker','start',NAME)
print('Verified backup and exact BP/RP'+'.'.join(map(str,VERSION))+' installation; world records retained; server restarted')
