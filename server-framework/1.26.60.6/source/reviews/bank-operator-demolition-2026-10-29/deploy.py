from pathlib import Path
import subprocess,shutil,time,json,hashlib
R=Path(__file__).resolve().parent
S=Path('/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028/server')
B=S.parent/'backup-before-operator-demolition-20261029'
N='minecraft-framework-1.26.60.6-test-20261028'
def run(*a):return subprocess.check_output(a,text=True).strip()
def console(s):run('docker','exec',N,'sh','-c','printf %s "$1" > /srv/bds/poc-console','sh',s+'\n')
assert not B.exists()
assert run('docker','inspect','--format','{{.State.Running}}',N)=='true'
policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',N)
console('say Applying your bank block-removal permission; reconnect in about a minute.')
run('docker','update','--restart=no',N)
try:
 console('stop')
 for _ in range(150):
  if run('docker','inspect','--format','{{.State.Running}}',N)=='false':break
  time.sleep(.2)
 assert run('docker','inspect','--format','{{.State.Running}}',N)=='false'
 assert run('docker','inspect','--format','{{.State.ExitCode}}',N)=='0'
 B.mkdir()
 for n in ['worlds','behavior_packs','resource_packs','config']:
  if (S/n).exists():shutil.copytree(S/n,B/n)
 for p in S.iterdir():
  if p.is_file() and p.suffix in ['.json','.properties']:shutil.copy2(p,B/p.name)
 edits=[('main.staged.js','pack_8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d/scripts/main.js'),('protection-manager.staged.js','pack_3a50d43c-7306-4b15-8e24-7f925e365105/scripts/protection-manager.js')]
 receipt=[]
 for staged,rel in edits:
  dest=S/'behavior_packs'/rel;old=B/'behavior_packs'/rel
  assert dest.read_bytes()==old.read_bytes()
  shutil.copy2(R/staged,dest)
  assert dest.read_bytes()==(R/staged).read_bytes()
  receipt.append({'path':str(dest),'before':hashlib.sha256(old.read_bytes()).hexdigest(),'after':hashlib.sha256(dest.read_bytes()).hexdigest()})
 for p in (B/'worlds').rglob('*'):
  if p.is_file():assert p.read_bytes()==(S/'worlds'/p.relative_to(B/'worlds')).read_bytes()
 (R/'DEPLOYMENT.json').write_text(json.dumps({'backup':str(B),'cleanStopExit':0,'edits':receipt,'worldFilesUnchangedWhileStopped':True,'status':'INSTALLED_PENDING_STARTUP_AND_TAG'},indent=2)+'\n')
finally:
 run('docker','update','--restart='+policy,N)
 if run('docker','inspect','--format','{{.State.Running}}',N)=='false':run('docker','start',N)
print('Installed two scoped guard changes; paired backup verified; server restarting.')
