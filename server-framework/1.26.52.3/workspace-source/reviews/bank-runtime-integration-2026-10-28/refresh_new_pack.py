"""Refresh the candidate BP with synchronized aliases, preserving the new world's records."""
from pathlib import Path
import subprocess,time,shutil,json,zipfile,hashlib
REPORT=Path(__file__).resolve().parent;ROOT=REPORT.parents[1]
SERVER=Path('/Users/lucasraicu/Downloads/minecraft-civic-flat-test-20261028/server');BACKUP=SERVER.parent/'backup-before-alias-refresh';NAME='minecraft-civic-flat-test-20261028'
def run(*args):return subprocess.check_output(args,text=True).strip()
assert not BACKUP.exists()
policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',NAME);run('docker','update','--restart=no',NAME)
try:
 run('docker','exec',NAME,'sh','-c',"printf 'stop\\n' > /srv/bds/poc-console")
 for _ in range(100):
  if run('docker','inspect','--format','{{.State.Running}}',NAME)=='false':break
  time.sleep(.2)
 assert run('docker','inspect','--format','{{.State.Running}}',NAME)=='false' and run('docker','inspect','--format','{{.State.ExitCode}}',NAME)=='0'
 BACKUP.mkdir()
 for name in ['worlds','behavior_packs','resource_packs','config']:shutil.copytree(SERVER/name,BACKUP/name)
 for p in SERVER.iterdir():
  if p.is_file() and p.suffix in ['.json','.properties']:shutil.copy2(p,BACKUP/p.name)
 hashes={str(p.relative_to(BACKUP)):hashlib.sha256(p.read_bytes()).hexdigest() for p in BACKUP.rglob('*') if p.is_file()}
 for n,h in hashes.items():assert hashlib.sha256((SERVER/n).read_bytes()).hexdigest()==h
 with zipfile.ZipFile(ROOT/'server-addons/economy/dist/economy_bp.mcpack') as z:
  dest=SERVER/'behavior_packs/pack_8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d'
  for n in z.namelist():
   if n.endswith('/'):continue
   assert not Path(n).is_absolute() and '..' not in Path(n).parts
   p=dest/n;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(z.read(n))
  for n in z.namelist():
   if not n.endswith('/'):assert (dest/n).read_bytes()==z.read(n)
 for n,h in hashes.items():
  if n.startswith('worlds/'):assert hashlib.sha256((SERVER/n).read_bytes()).hexdigest()==h
 (REPORT/'ALIAS_REFRESH_RECEIPT.json').write_text(json.dumps({'backup':str(BACKUP),'cleanStopExit':0,'backupHashes':hashes,'worldUnchangedWhileStopped':True,'status':'REFRESHED'},indent=2)+'\n')
finally:
 run('docker','update','--restart='+policy,NAME)
 if run('docker','inspect','--format','{{.State.Running}}',NAME)=='false':run('docker','start',NAME)
print('New world preserved; exact candidate BP refreshed and server restarted')
