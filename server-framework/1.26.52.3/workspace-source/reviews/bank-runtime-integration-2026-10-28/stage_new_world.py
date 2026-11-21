"""New blank flat manual-client world: immutable selected packs, no old world records."""
from pathlib import Path
import importlib.util,json,io,zipfile,subprocess,shutil,struct,hashlib,uuid
ROOT=Path(__file__).resolve().parents[2];REPORT=Path(__file__).resolve().parent
OLD=Path('/Users/lucasraicu/Downloads/minecraft-framework-flat-test-20261027/server')
OUT=Path('/Users/lucasraicu/Downloads/minecraft-civic-flat-test-20261028');WORLD='Civic Framework Flat Test';IMAGE='bedrock-verification-poc:1.26.52.3'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def load(name,p):
 spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
compat=load('stage_civic_compat',ROOT/'server-addons/compatibility/build.py');nbt=load('stage_civic_nbt',ROOT/'server-addons/economy/tools/packaging/nbt_codec.py')
def safe(n):
 p=Path(n);assert not p.is_absolute() and '..' not in p.parts;return p
packs={}
def archive(data,label):
 with zipfile.ZipFile(io.BytesIO(data)) as z:
  for name in z.namelist():
   safe(name)
   if name.endswith('.mcpack'):archive(z.read(name),label+'!'+name)
  for name in z.namelist():
   if not name.endswith('manifest.json'):continue
   m=compat.parse_jsonc(z.read(name))
   if not isinstance(m,dict) or 'header' not in m or 'modules' not in m:continue
   category='resource_packs' if any(v['type']=='resources' for v in m['modules']) else 'behavior_packs';prefix=name[:-len('manifest.json')]
   packs[(category,m['header']['uuid'])]={'manifest':m,'files':{n[len(prefix):]:z.read(n) for n in z.namelist() if n.startswith(prefix) and not n.endswith('/')},'source':label}
def main():
 assert not OUT.exists(),'Never replace an existing world'
 for name in ['economy_bp.mcpack','economy_rp.mcpack']:archive((ROOT/'server-addons/economy/dist'/name).read_bytes(),'current economy1.0.4 '+name)
 for name in ['The land claim Addon[4.0.0].mcaddon','BedrockAdvancements-2.0.6.mcaddon']:archive((REPORT/'compatibility-dist'/name).read_bytes(),'current compatibility '+name)
 active={c:json.loads((OLD/'worlds/Flat Framework Test'/n).read_text()) for c,n in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]}
 selected={}
 for category,entries in active.items():
  for entry in entries:
   key=(category,entry['pack_id'])
   if key not in packs:
    folder=OLD/category/('pack_'+key[1]);m=compat.parse_jsonc((folder/'manifest.json').read_bytes());packs[key]={'manifest':m,'files':{str(p.relative_to(folder)):p.read_bytes() for p in folder.rglob('*') if p.is_file()},'source':'preserved selected installed pack'}
   selected[key]=packs[key];entry['version']=packs[key]['manifest']['header']['version']
 OUT.mkdir();server=OUT/'server';server.mkdir();temp='civic-distribution-'+uuid.uuid4().hex[:8]
 subprocess.run(['docker','create','--name',temp,'--entrypoint','true',IMAGE],check=True,stdout=subprocess.DEVNULL)
 try:subprocess.run(['docker','cp',temp+':/opt/bds/.',str(server)],check=True)
 finally:subprocess.run(['docker','rm',temp],check=True,stdout=subprocess.DEVNULL)
 for n in ['permissions.json','allowlist.json']:shutil.copy2(OLD/n,server/n)
 shutil.copytree(OLD/'config',server/'config',dirs_exist_ok=True)
 receipt={'status':'STAGED_NOT_STARTED','root':str(OUT),'world':WORLD,'blankFlat':True,'oldWorldRecordsCopied':False,'activePacks':[]}
 for (category,uid),item in selected.items():
  folder=server/category/('pack_'+uid);folder.mkdir(parents=True)
  for name,data in item['files'].items():
   p=folder/safe(name);p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data)
  receipt['activePacks'].append({'category':category,'uuid':uid,'version':item['manifest']['header']['version'],'source':item['source'],'hashes':{n:hashlib.sha256(b).hexdigest() for n,b in item['files'].items()}})
 w=server/'worlds'/WORLD;w.mkdir(parents=True)
 raw=Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat').read_bytes();name,tags=nbt.NBTReader(raw[8:]).parse_root()
 tags.update({'Generator':(3,2),'LevelName':(8,WORLD),'SpawnX':(3,0),'SpawnY':(3,4),'SpawnZ':(3,0),'RandomSeed':(4,12345),'commandsEnabled':(1,1),'GameType':(3,0),'Time':(4,0),'currentTick':(4,0),'dodaylightcycle':(1,1),'keepinventory':(1,1),'playerssleepingpercentage':(3,25)})
 payload=nbt.NBTWriter().to_bytes(name,tags);(w/'level.dat').write_bytes(struct.pack('<II',10,len(payload))+payload);(w/'levelname.txt').write_text(WORLD)
 for category,filename in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]: (w/filename).write_text(json.dumps(active[category],indent=2)+'\n')
 props={}
 for line in (OLD/'server.properties').read_text().splitlines():
  if '=' in line and not line.startswith('#'):k,v=line.split('=',1);props[k]=v
 props.update({'server-name':'Civic Framework Flat Test','level-name':WORLD,'level-seed':'12345','allow-cheats':'true','gamemode':'survival','online-mode':'true','allow-list':'true','texturepack-required':'true'})
 (server/'server.properties').write_text('\n'.join(k+'='+v for k,v in props.items())+'\n')
 receipt['image']=IMAGE;receipt['spawn']=[0,4,0];receipt['packCount']=len(selected);receipt['noPreplacedStructures']=True
 (OUT/'SESSION.json').write_text(json.dumps(receipt,indent=2)+'\n');(REPORT/'NEW_WORLD_STAGING.json').write_text(json.dumps(receipt,indent=2)+'\n')
 print('Staged new blank flat world:',OUT,'with',len(selected),'packs; no old world records')
if __name__=='__main__':main()
