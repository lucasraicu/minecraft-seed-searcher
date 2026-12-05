"""Assemble exact selected19-pack stack from preserved publishers and owned upgrades."""
from pathlib import Path
import importlib.util,json,hashlib,zipfile,io,shutil
BASE=Path(__file__).resolve().parents[1];ROOT=BASE/'source';OLD=BASE.parent/'1.26.52.3'
spec=importlib.util.spec_from_file_location('migration_overlay_builder',ROOT/'server-addons/compatibility/build.py');compat=importlib.util.module_from_spec(spec);spec.loader.exec_module(compat)
def sha(data):return hashlib.sha256(data).hexdigest()
def archive(data):
 with zipfile.ZipFile(io.BytesIO(data)) as z:
  for n in z.namelist():
   if n.endswith('.mcpack'):yield from archive(z.read(n))
  for n in z.namelist():
   if not n.endswith('manifest.json'):continue
   try:m=compat.parse_jsonc(z.read(n))
   except:continue
   if 'header' not in m or 'modules' not in m:continue
   prefix=n[:-len('manifest.json')];yield m,{f[len(prefix):]:z.read(f) for f in z.namelist() if f.startswith(prefix) and not f.endswith('/')}
packs={}
baseline=json.loads((OLD/'MANIFEST.json').read_text())
for row in baseline['deployedPacks']:
 folder=OLD/'deployed-packs'/row['category']/('pack_'+row['uuid'])
 files={n:(folder/n).read_bytes() for n in row['files']}
 for n,data in files.items():assert sha(data)==row['files'][n]
 m=compat.parse_jsonc(files['manifest.json']);packs[row['uuid']]={'manifest':m,'files':files,'category':row['category']}
for path in list((BASE/'packages/compatibility').glob('*.mcaddon'))+[ROOT/'server-addons/economy/dist/economy_bp.mcpack',ROOT/'server-addons/economy/dist/economy_rp.mcpack']:
 for m,files in archive(path.read_bytes()):
  uid=m['header']['uuid']
  if uid in packs:packs[uid]={'manifest':m,'files':files,'category':packs[uid]['category']}
# Selected dedicatedVCMCserver retains its publisher assets and receives owned script/manifest.
voice=ROOT/'server-addons/compatibility/dedicated/vcmc-server';uid='3960504b-f277-484b-9c7b-c865e19bc50e'
for p in voice.rglob('*'):
 if p.is_file() and '__pycache__' not in p.parts:packs[uid]['files'][str(p.relative_to(voice))]=p.read_bytes()
packs[uid]['manifest']=json.loads(packs[uid]['files']['manifest.json'])
rows=[]
for uid,item in packs.items():
 folder=BASE/'packages/selected'/item['category']/('pack_'+uid)
 folder.mkdir(parents=True,exist_ok=True)
 assert not any(str(p.relative_to(folder)) not in item['files'] for p in folder.rglob('*') if p.is_file()),'Unexpected file in staged snapshot'
 for n,data in item['files'].items():
  assert not Path(n).is_absolute() and '..' not in Path(n).parts
  target=folder/n;target.parent.mkdir(parents=True,exist_ok=True)
  if target.exists():assert target.read_bytes()==data,'Refuse changed staged snapshot: '+str(target)
  else:target.write_bytes(data)
 for dep in item['manifest'].get('dependencies') or []:
  assert dep.get('version') not in ['2.11.0-beta','2.3.0-beta'],'Old beta dependency remains: '+uid
 rows.append({'uuid':uid,'category':item['category'],'version':item['manifest']['header']['version'],'dependencies':item['manifest'].get('dependencies',[]),'folder':str(folder.relative_to(BASE)),'hashes':{n:sha(data) for n,data in item['files'].items()}})
assert len(rows)==19
(BASE/'packages/SELECTED_PACKS.json').write_text(json.dumps({'target':'1.26.60.6','purpose':'Preserved 19-pack migration baseline','deviceCandidateManifest':'source/reviews/competitive-survival-2026-10-28/RELEASE_STACK.json','packs':rows},indent=2)+'\n')
for name in ['Central_Bank_Economy.mcaddon','Central_Bank_Economy_BDS.zip','economy_bp.mcpack','economy_rp.mcpack']:
 shutil.copy2(ROOT/'server-addons/economy/dist'/name,BASE/'packages'/name)
print('Staged19exactselectedpacks; old beta API references rejected')
