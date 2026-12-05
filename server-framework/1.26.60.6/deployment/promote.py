"""Promote the verified26.60candidate using a COPY of the clean-stopped Creative world."""
import sys
# Early refusal (Central Town 16-pack release): this historical Creative route selects
# the old 19-pack SELECTED_PACKS set and a retired Creative world. It is kept only as
# evidence and must never promote the current candidate. Use
# source/reviews/competitive-survival-2026-10-28/central_town_install.py instead.
sys.exit('REFUSED: deployment/promote.py is the retired Creative promotion route and cannot promote the Central Town 16-pack candidate. Use source/reviews/competitive-survival-2026-10-28/central_town_install.py.')
from pathlib import Path
import subprocess,json,time,shutil,hashlib
BASE=Path(__file__).resolve().parents[1]
OLD='minecraft-civic-creative-test-20261028';NEW='minecraft-framework-1.26.60.6-test-20261028'
SOURCE=Path('/Users/lucasraicu/Downloads/minecraft-civic-creative-test-20261028/server')
ROOT=Path('/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028');SERVER=ROOT/'server'
BACKUP=SOURCE.parent/'backup-before-1.26.60.6-upgrade';WORLD='Civic Creative Day Test'
def run(*args):return subprocess.check_output(args,text=True).strip()
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
assert not ROOT.exists() and not BACKUP.exists(),'Never overwrite existing runtime or rollback'
assert run('docker','inspect','--format','{{.State.Running}}',OLD)=='true'
assert subprocess.run(['docker','inspect',NEW],capture_output=True).returncode!=0
grant=json.loads((BASE/'verification/NATIVE_APPROVAL.json').read_text())
required={'auction_capture','auction_restore','civic','rotations','storage','remaining_powers','absorption','grave','arena','fullstack','fullstack_restore'}
assert required<={entry['phase'] for entry in grant['attempts'] if entry['status']=='PASS'},'Required migration verification incomplete'
assert grant['usedRuns']<=12 and grant['chargedSeconds']<=600
image=json.loads((BASE/'runtime/IMAGE.json').read_text())
assert run('docker','image','inspect','--format','{{.Id}}',image['name'])==image['id']
selected=json.loads((BASE/'packages/SELECTED_PACKS.json').read_text())
for pack in selected['packs']:
 for n,h in pack['hashes'].items():assert sha(BASE/pack['folder']/n)==h,n
ROOT.mkdir();SERVER.mkdir()
temp='migration-distribution-'+str(time.time_ns())
run('docker','create','--name',temp,'--entrypoint','true',image['id'])
try:run('docker','cp',temp+':/opt/bds/.',str(SERVER))
finally:run('docker','rm',temp)
old_policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',OLD)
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
 before={str(p.relative_to(BACKUP)):sha(p) for p in BACKUP.rglob('*') if p.is_file()}
 for n,h in before.items():assert sha(SOURCE/n)==h,n
 (BASE/'deployment/PREVIOUS_WORLD_BACKUP.json').write_text(json.dumps({'backup':str(BACKUP),'oldContainer':OLD,'cleanExit':0,'hashes':before},indent=2)+'\n')
 for n in ['worlds','config']:shutil.copytree(BACKUP/n,SERVER/n,dirs_exist_ok=True)
 for p in BACKUP.iterdir():
  if p.is_file():shutil.copy2(p,SERVER/p.name)
 stacks={'behavior_packs':[],'resource_packs':[]}
 for pack in selected['packs']:
  dest=SERVER/pack['category']/('pack_'+pack['uuid']);shutil.copytree(BASE/pack['folder'],dest)
  for n,h in pack['hashes'].items():assert sha(dest/n)==h,n
  stacks[pack['category']].append({'pack_id':pack['uuid'],'version':pack['version']})
 for category,filename in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
  (SERVER/'worlds'/WORLD/filename).write_text(json.dumps(stacks[category],indent=2)+'\n')
 for n,h in before.items():
  if n.startswith('worlds/') and not n.endswith(('world_behavior_packs.json','world_resource_packs.json')):assert sha(SERVER/n)==h,n
 props=(SERVER/'server.properties').read_text();assert 'gamemode=creative\n' in props and 'force-gamemode=true\n' in props
 run('docker','create','--name',NEW,'--cpus','4','--memory','4g','--restart','unless-stopped','-i','-t','-e','LD_LIBRARY_PATH=/srv/bds','-p','19144:19144/tcp','-p','19134-19143:19134-19143/udp','--mount',f'type=bind,src={SERVER},dst=/srv/bds',image['id'])
 run('docker','start',NEW)
except BaseException:
 if subprocess.run(['docker','inspect',NEW],capture_output=True).returncode==0:
  subprocess.run(['docker','update','--restart=no',NEW],capture_output=True)
  subprocess.run(['docker','stop',NEW],capture_output=True)
 run('docker','update','--restart='+old_policy,OLD)
 if run('docker','inspect','--format','{{.State.Running}}',OLD)=='false':run('docker','start',OLD)
 raise
receipt={'container':NEW,'root':str(ROOT),'world':WORLD,'engineVersion':'1.26.60.6','image':image,'economyPackVersion':[1,1,0],'oldContainer':OLD,'oldRoot':str(SOURCE.parent),'oldRestartPolicy':old_policy,'oldCleanExit':0,'oldStoppedRestartDisabled':True,'rollbackBackup':str(BACKUP),'rollbackBackupFiles':len(before),'worldCopyMatchesStoppedOriginalBeforeNewEngine':True,'selectedPacks':selected['packs'],'noPreplacedStructures':True,'status':'STARTED_PENDING_RUNTIME_AND_CLIENT_CHECK','connection':{'address':'ioans-imac-pro.tailf1f04e.ts.net','port':443,'requiresTailscale':True}}
(BASE/'deployment/DEPLOYMENT.json').write_text(json.dumps(receipt,indent=2)+'\n')
print('Promoted26.60.6Creative COPY; oldworld/engine untouched and clean-stopped, rollbackbackupverified')
