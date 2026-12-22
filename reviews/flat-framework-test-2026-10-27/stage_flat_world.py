"""User-authorized NEW flat test server only. Never mutates the old server."""
from pathlib import Path
import hashlib,importlib.util,io,json,shutil,struct,subprocess,uuid,zipfile
ROOT=Path(__file__).resolve().parents[2]
OLD=(Path.home() / 'Downloads/minecraft-economy-mobile-test-20261024/server')
OUT=(Path.home() / 'Downloads/minecraft-framework-flat-test-20261027')
IMAGE='bedrock-verification-poc:1.26.52.3'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def module(name,path):
 s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
compat=module('flat_compat',ROOT/'server-addons/compatibility/build.py')
nbt=module('flat_nbt',ROOT/'server-addons/economy/tools/packaging/nbt_codec.py')
def safe(name):
 p=Path(name)
 if p.is_absolute() or '..' in p.parts:raise ValueError('Unsafe archive path')
 return p
packs={}
def archive(data,label):
 with zipfile.ZipFile(io.BytesIO(data)) as z:
  for name in z.namelist():
   safe(name)
   if name.endswith('.mcpack'):archive(z.read(name),label+'!'+name)
  for name in z.namelist():
   if not name.endswith('manifest.json'):continue
   manifest=compat.parse_jsonc(z.read(name))
   if not isinstance(manifest,dict) or 'header' not in manifest or 'modules' not in manifest:continue
   prefix=name[:-len('manifest.json')];uid=manifest['header']['uuid'];types={m['type'] for m in manifest['modules']}
   category='resource_packs' if 'resources' in types else 'behavior_packs'
   files={n[len(prefix):]:z.read(n) for n in z.namelist() if n.startswith(prefix) and not n.endswith('/')}
   packs[(category,uid)]={'manifest':manifest,'files':files,'source':label}
def version(value):return [int(n) for n in value.split('.')] if isinstance(value,str) else value

def main():
 import os,ipaddress
 endpoint=ipaddress.IPv4Address(os.environ['CT_LEGACY_TEST_IP'])
 if endpoint.is_unspecified or endpoint.is_multicast or endpoint.is_loopback:
  raise ValueError("Set CT_LEGACY_TEST_IP to a dedicated test interface")
 if OUT.exists() or OUT.is_relative_to(OLD) or OLD.is_relative_to(OUT):raise SystemExit('Refuse existing/overlapping target')
 old_world=OLD/'worlds/Bedrock level'
 old_watch={str(p.relative_to(OLD)):sha(p) for p in [old_world/'level.dat',old_world/'world_behavior_packs.json',old_world/'world_resource_packs.json',OLD/'permissions.json',OLD/'allowlist.json',OLD/'server.properties']}
 receipt=json.loads((ROOT/'reviews/gemini-remediation-execution-2026-10-26/DEVELOPMENT_BUILD_RECEIPT_20261027.json').read_text())
 e=ROOT/'server-addons/economy'
 for name,h in receipt['inputs'].items():assert sha(e/name)==h,name
 for name,item in receipt['artifacts'].items():assert sha(e/'dist'/name)==item['sha256'],name
 overlays=json.loads((ROOT/'reviews/gemini-remediation-execution-2026-10-26/COMPATIBILITY_BUILD_RECEIPT_20261027.json').read_text())
 for item in overlays['targets']:
  p=Path(item['archive']);assert sha(p)==item['archiveSha256'];archive(p.read_bytes(),str(p))
 archive((e/'dist/economy_bp.mcpack').read_bytes(),'current economy_bp.mcpack')
 archive((e/'dist/economy_rp.mcpack').read_bytes(),'current economy_rp.mcpack')
 candidate=ROOT/'reviews/gemini-remediation-execution-2026-10-26/SILENT_STALKER_RESEARCH/generated/Silent_Movement_TEST_ONLY.mcpack'
 archive(candidate.read_bytes(),'separate default-OFF TEST-only Silent Stalker prototype')
 active={category:json.loads((old_world/filename).read_text()) for category,filename in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]}
 selected={}
 for category,entries in active.items():
  for entry in entries:
   uid=entry['pack_id'];key=(category,uid)
   if key not in packs:
    source=OLD/category/('pack_'+uid);assert source.is_dir(),source
    manifest=compat.parse_jsonc((source/'manifest.json').read_bytes());assert manifest['header']['uuid']==uid
    files={str(f.relative_to(source)):f.read_bytes() for f in source.rglob('*') if f.is_file()}
    packs[key]={'manifest':manifest,'files':files,'source':'preserved selected installed addon '+source.name}
   selected[key]=packs[key];entry['version']=version(packs[key]['manifest']['header']['version'])
 prototype=[(k,v) for k,v in packs.items() if 'separate default-OFF' in v['source']];assert len(prototype)==1
 key,item=prototype[0];selected[key]=item;active[key[0]].append({'pack_id':key[1],'version':version(item['manifest']['header']['version'])})
 player_overrides=[k for k,v in selected.items() if 'entities/player.json' in v['files']];assert player_overrides==[key],player_overrides
 # Copy the pinned server distribution BEFORE writing configuration (entrypoint would otherwise overwrite it).
 OUT.mkdir();server=OUT/'server';server.mkdir()
 temporary='flat-framework-stage-'+uuid.uuid4().hex[:8]
 subprocess.run(['docker','create','--name',temporary,'--entrypoint','true',IMAGE],check=True,stdout=subprocess.DEVNULL)
 try:subprocess.run(['docker','cp',temporary+':/opt/bds/.',str(server)],check=True)
 finally:subprocess.run(['docker','rm',temporary],check=True,stdout=subprocess.DEVNULL)
 for name in ['permissions.json','allowlist.json']:shutil.copyfile(OLD/name,server/name)
 shutil.copytree(OLD/'config',server/'config',dirs_exist_ok=True)
 staged=[]
 for (category,uid),item in selected.items():
  destination=server/category/('pack_'+uid);assert not destination.exists();destination.mkdir(parents=True)
  for name,data in item['files'].items():
   target=destination/safe(name);target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
  staged.append({'category':category,'uuid':uid,'name':item['manifest']['header'].get('name'),'version':version(item['manifest']['header']['version']),'source':item['source'],'fileCount':len(item['files']),'treeSha256':hashlib.sha256(json.dumps({n:hashlib.sha256(d).hexdigest() for n,d in sorted(item['files'].items())},sort_keys=True,separators=(',',':')).encode()).hexdigest()})
 world=server/'worlds/Flat Framework Test';world.mkdir(parents=True)
 base=(Path.home() / 'Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat');raw=base.read_bytes();name,tags=nbt.NBTReader(raw[8:]).parse_root()
 tags.update({'Generator':(3,2),'LevelName':(8,'Flat Framework Test'),'SpawnX':(3,0),'SpawnY':(3,4),'SpawnZ':(3,0),'RandomSeed':(4,12345),'commandsEnabled':(1,1),'GameType':(3,0),'Time':(4,0),'currentTick':(4,0),'dodaylightcycle':(1,1)})
 writer=nbt.NBTWriter();writer.write_tag(10,name,tags);payload=writer.buf.getvalue();(world/'level.dat').write_bytes(struct.pack('<II',10,len(payload))+payload);(world/'levelname.txt').write_text('Flat Framework Test')
 for category,filename in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
  (world/filename).write_text(json.dumps(active[category],indent=2)+'\n')
 props=(OLD/'server.properties').read_text().splitlines();overrides={'server-name':'Current Framework Flat Test','level-name':'Flat Framework Test','level-seed':'12345','allow-cheats':'true','online-mode':'true','allow-list':'true','gamemode':'survival','transport':'nethernet','server-port':'19144','server-udp-ports':str(endpoint)+':19134-19143:19134-19143','texturepack-required':'true'}
 existing={line.split('=',1)[0]:line.split('=',1)[1] for line in props if '=' in line and not line.startswith('#')};existing.update(overrides);(server/'server.properties').write_text('\n'.join(k+'='+v for k,v in existing.items())+'\n')
 assert all(sha(OLD/n)==h for n,h in old_watch.items()),'Old world/config changed'
 summary={'status':'STAGED_NOT_STARTED','newRoot':str(OUT),'oldRootUntouched':str(OLD),'oldWatchedFiles':old_watch,'image':IMAGE,'world':'Flat Framework Test','generator':2,'flatLayers':json.loads(tags['FlatWorldLayers'][1]),'spawn':[0,4,0],'seed':12345,'economyMainSha256':receipt['mainSha256'],'activePacks':staged,'testOnlySilentPrototypeInstalled':True,'silentPrototypeDefaultEnabled':False,'operatorsCopied':len(json.loads((server/'permissions.json').read_text())),'manualClientSessionSeparateFromAutomatedCampaign':True,'originalWorldStateCopied':False,'liveDeployment':False,'limitations':['Services still require valid operator placement/registration/commissioning','Silent Stalker automatic license activation remains unqualified; manual events only','Flat terrain height and connectivity require startup readback; not yet claimed']}
 (OUT/'SESSION.json').write_text(json.dumps(summary,indent=2)+'\n');(ROOT/'reviews/flat-framework-test-2026-10-27/STAGING_RECEIPT.json').write_text(json.dumps(summary,indent=2)+'\n')
 print('Staged',len(staged),'active packs; old world untouched; '+str(OUT))
if __name__=='__main__':main()
