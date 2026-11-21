from pathlib import Path
import subprocess,shutil,json,hashlib,time
ROOT=Path(__file__).resolve().parents[2]
SERVER=Path('/Users/lucasraicu/Downloads/minecraft-framework-flat-test-20261027/server')
BACKUP=SERVER.parent/'backup-before-bank-runtime-integration-20261028'
CONTAINER='minecraft-framework-flat-test-20261027'
def run(*args):return subprocess.check_output(args,text=True).strip()
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
assert not BACKUP.exists(),'Do not replace an existing backup'
assert run('docker','inspect','--format','{{.State.Running}}',CONTAINER)=='true'
policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',CONTAINER)
run('docker','update','--restart=no',CONTAINER)
try:
 run('docker','exec',CONTAINER,'sh','-c',"printf 'stop\\n' > /srv/bds/poc-console")
 for _ in range(100):
  if run('docker','inspect','--format','{{.State.Running}}',CONTAINER)=='false':break
  time.sleep(.2)
 assert run('docker','inspect','--format','{{.State.Running}}',CONTAINER)=='false'
 assert run('docker','inspect','--format','{{.State.ExitCode}}',CONTAINER)=='0'
 BACKUP.mkdir()
 for name in ['worlds','behavior_packs','resource_packs','config']:
  if (SERVER/name).exists():shutil.copytree(SERVER/name,BACKUP/name)
 for p in SERVER.iterdir():
  if p.is_file() and p.suffix in ['.json','.properties']:shutil.copy2(p,BACKUP/p.name)
 hashes={str(p.relative_to(BACKUP)):sha(p) for p in sorted(BACKUP.rglob('*')) if p.is_file()}
 for n,h in hashes.items():assert sha(SERVER/n)==h,n
 (ROOT/'reviews/bank-runtime-integration-2026-10-28/CURRENT_WORLD_BACKUP.json').write_text(json.dumps({'backup':str(BACKUP),'cleanExit':0,'hashes':hashes},indent=2)+'\n')
 print('Clean stopped backup independently verified:',len(hashes),'files')
finally:
 run('docker','update','--restart='+policy,CONTAINER)
 if run('docker','inspect','--format','{{.State.Running}}',CONTAINER)=='false':run('docker','start',CONTAINER)
