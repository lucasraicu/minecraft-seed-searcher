from pathlib import Path
import subprocess,json,hashlib,shutil,sys,struct,time
R=Path(__file__).resolve().parent;SOURCE=R.parents[1]
S=Path('/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028/server')
N='minecraft-framework-1.26.60.6-test-20261028';WORLD='Bank Layout Test 20261029';W=S/'worlds'/WORLD
B=S.parent/'backup-before-fresh-bank-world-20261029'
def run(*a):return subprocess.check_output(a,text=True).strip()
def console(text):run('docker','exec',N,'sh','-c','printf %s "$1" > /srv/bds/poc-console','sh',text+'\n')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
assert not W.exists() and not B.exists()
props=(S/'server.properties').read_text();old=dict(line.split('=',1) for line in props.splitlines() if '=' in line)['level-name']
active={n:(S/'worlds'/old/n).read_bytes() for n in ['world_behavior_packs.json','world_resource_packs.json']}
sys.path.insert(0,str(SOURCE/'server-addons/economy/tools/packaging'))
from nbt_codec import NBTReader,NBTWriter
meta=Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat').read_bytes()
name,tags=NBTReader(meta[8:]).parse_root()
tags.update({'Generator':(3,2),'LevelName':(8,WORLD),'SpawnX':(3,16),'SpawnY':(3,5),'SpawnZ':(3,38),'RandomSeed':(4,12345),'commandsEnabled':(1,1),'GameType':(3,1),'ForceGameType':(1,1),'Time':(4,6000),'currentTick':(4,0),'dodaylightcycle':(1,0),'doweathercycle':(1,0),'rainLevel':(5,0.0),'rainTime':(3,0),'lightningLevel':(5,0.0),'lightningTime':(3,0),'keepinventory':(1,1)})
console('say Creating your fresh bank test world. Reconnect shortly using the same server address.')
policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',N)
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
 hashes={str(p.relative_to(B)):sha(p) for p in B.rglob('*') if p.is_file()}
 for n,h in hashes.items():assert sha(S/n)==h,n
 W.mkdir();payload=NBTWriter().to_bytes(name,tags);(W/'level.dat').write_bytes(struct.pack('<II',10,len(payload))+payload)
 (W/'levelname.txt').write_text(WORLD)
 for n,data in active.items():(W/n).write_bytes(data)
 assert not (W/'db').exists()
 (S/'server.properties').write_text(props.replace('level-name='+old,'level-name='+WORLD).replace('server-name='+old,'server-name='+WORLD))
 receipt={'status':'STARTED_PENDING_BANK','container':N,'world':WORLD,'oldWorld':old,'backup':str(B),'cleanStopExit':0,'backupHashes':hashes,'oldWorldRecordsCopied':False,'packsUnchanged':True,'connectionUnchanged':True}
 (R/'DEPLOYMENT.json').write_text(json.dumps(receipt,indent=2)+'\n')
except BaseException:
 (S/'server.properties').write_text(props)
 raise
finally:
 run('docker','update','--restart='+policy,N)
 if run('docker','inspect','--format','{{.State.Running}}',N)=='false':run('docker','start',N)
print('New Creative world started; previous world preserved and paired backup verified.')
