"""Prepare a separate, hash-bound 16-pack candidate. No server/world writes.
Historical selected packages and original publisher archives stay unchanged.
"""
from pathlib import Path
import hashlib,importlib.util,io,json,zipfile,subprocess,shutil
OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
BASE=ROOT.parent
TARGET=OUT/'release-stack'
SILENT_MOVEMENT='48e422e3-d218-5676-a842-ab941b8f5fae'
EXCLUDED_SELECTED={
 SILENT_MOVEMENT:('behavior_packs','Test-only prototype excluded from the candidate.'),
 '657087d5-3a90-4ea6-b7dc-10ae07e31ce5':('behavior_packs','Dynamic Lighting removed from the Central Town release.'),
 'f94c7e73-0928-4acf-904f-70920c796729':('resource_packs','Dynamic Lighting removed from the Central Town release.'),
}
# World resource stack in declared priority order. Keep the three UI packs
# together; the remaining entries preserve their prior relative order.
RESOURCE_PACK_ORDER=(
 '1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a',  # Economy
 '5499ad8a-8bd0-43a5-9751-c0f89a841aa4',  # Clear Glass
 '73f2c582-9ff0-4fc1-a7a7-8c77bb18f44c',  # VCMC
 'a4c9e6d2-1f8b-4a5c-b7e3-9d0f2a8c6154',  # Stalkers
 'c7d8e9f1-4a5b-6c2d-3e4f-9a8b7c6d5e4f',  # Advancements
 'a7f3c8e2-5d91-4b3a-9c6f-2e8d4a1b7f9c',  # World Border
 'b17af4d5-486d-480e-8d1f-f864c9a33a20',  # Gravestones
 'c99fc491-08bc-4c78-9fd3-378352949a2c',  # Land Claim
 'd4a9f04d-9f14-4b2c-a2a1-c7e612381c33',  # Brewing Potion Guide
)
def sha(data):return hashlib.sha256(data).hexdigest()
def main():
 # Independently reproduce the compiled entry from current source and generated
 # gates before trusting the package archive. Use the production builder's exact
 # esbuild options; this is an in-memory build and changes no authored files.
 subprocess.run(['node','--input-type=module','-e',"""
import {createRequire} from 'node:module';import {readFileSync} from 'node:fs';import {resolve} from 'node:path';
const req=createRequire(resolve('package.json')),outfile=resolve('economy_bp/scripts/main.js');
const result=req('esbuild').buildSync({absWorkingDir:process.cwd(),entryPoints:[resolve('src/main.ts')],outfile,bundle:true,format:'esm',target:'es2022',platform:'neutral',write:false,external:['@minecraft/server','@minecraft/server-ui','@minecraft/server-admin','@minecraft/server-gametest','@minecraft/server-net','@minecraft/common','@minecraft/vanilla-data']});
if(result.outputFiles.length!==1||!Buffer.from(result.outputFiles[0].contents).equals(readFileSync(outfile)))throw Error('Compiled production entry differs from current source; rebuild before preparing candidate');
"""],cwd=ROOT/'server-addons/economy',check=True,timeout=30)
 spec=importlib.util.spec_from_file_location('release_jsonc',ROOT/'server-addons/compatibility/build.py');compat=importlib.util.module_from_spec(spec);spec.loader.exec_module(compat)
 selected=BASE/'packages/SELECTED_PACKS.json';baseline=json.loads(selected.read_text());packs={};excluded={};inputs={str(selected.relative_to(BASE)):sha(selected.read_bytes()),str(Path(__file__).relative_to(BASE)):sha(Path(__file__).read_bytes())}
 for row in baseline['packs']:
  folder=(BASE/row['folder']).resolve();assert folder.is_relative_to(BASE/'packages/selected')
  files={name:(folder/name).read_bytes() for name in row['hashes']}
  assert all(sha(data)==row['hashes'][name] for name,data in files.items()),'Historical selected baseline changed'
  packs[row['uuid']]={'category':row['category'],'files':files}
 def archive(data):
  with zipfile.ZipFile(io.BytesIO(data)) as z:
   for name in z.namelist():
    if name.endswith('.mcpack'):archive(z.read(name))
   for name in z.namelist():
    if not name.endswith('manifest.json'):continue
    try:manifest=compat.parse_jsonc(z.read(name))
    except Exception:continue
    if 'header' not in manifest or 'modules' not in manifest:continue
    uid=manifest['header']['uuid']
    if uid in {'51e19c42-4822-446f-ae73-146d77925a6f','58491bdc-4370-4c04-b34e-a363969b885f'}:
     assert uid not in packs
     excluded[uid]={'uuid':uid,'name':manifest['header']['name'],'reason':'Publisher Realms/World voice alternative is outside the established dedicated-server selection; retain the selected dedicated VCMC server pack instead.'};continue
    assert uid in packs,'Candidate would add an unreviewed pack UUID: '+uid
    if uid in EXCLUDED_SELECTED:continue
    prefix=name[:-len('manifest.json')];files={entry[len(prefix):]:z.read(entry) for entry in z.namelist() if entry.startswith(prefix) and not entry.endswith('/')}
    assert all(not Path(entry).is_absolute() and '..' not in Path(entry).parts for entry in files)
    packs[uid]={'category':packs[uid]['category'],'files':files}
 archives=sorted((OUT/'release-compatibility-dist').glob('*.mcaddon'))+sorted((OUT/'release-compatibility-dist').glob('*.mcpack'))+[ROOT/'server-addons/economy/dist/economy_bp.mcpack',ROOT/'server-addons/economy/dist/economy_rp.mcpack']
 assert len(archives)>=8,'Current compatibility candidates and built economy archives required'
 for path in archives:inputs[str(path.relative_to(BASE))]=sha(path.read_bytes());archive(path.read_bytes())
 voice=ROOT/'server-addons/compatibility/dedicated/vcmc-server';uid='3960504b-f277-484b-9c7b-c865e19bc50e';assert uid in packs
 for path in voice.rglob('*'):
  if path.is_file() and '__pycache__' not in path.parts:
   inputs[str(path.relative_to(BASE))]=sha(path.read_bytes());packs[uid]['files'][str(path.relative_to(voice))]=path.read_bytes()
 assert len(packs)==19 and set(packs)=={row['uuid'] for row in baseline['packs']}
 output=OUT/'RELEASE_STACK.json'
 previously_staged={row['uuid']:row for row in json.loads(output.read_text())['packs']} if output.is_file() else {}
 for uid,(category,reason) in EXCLUDED_SELECTED.items():
  item=packs.pop(uid)
  assert item['category']==category
  excluded[uid]={'uuid':uid,'name':compat.parse_jsonc(item['files']['manifest.json'])['header']['name'],'reason':reason}
  previous=TARGET/category/('pack_'+uid)
  if previous.is_symlink() or previous.exists():
   assert previous.is_dir() and not any(path.is_symlink() for path in (TARGET,previous.parent,previous))
   assert all(not path.is_symlink() for path in previous.rglob('*'))
   known=previously_staged.get(uid)
   expected=known['hashes'] if known and known['folder']==str(previous.relative_to(BASE)) else {name:sha(data) for name,data in item['files'].items()}
   actual={str(path.relative_to(previous)):sha(path.read_bytes()) for path in previous.rglob('*') if path.is_file()}
   assert actual==expected,'Unexpected local changes in excluded staged pack '+uid
   shutil.rmtree(previous)
 resources={uid for uid,item in packs.items() if item['category']=='resource_packs'}
 assert len(packs)==16 and resources==set(RESOURCE_PACK_ORDER) and len(RESOURCE_PACK_ORDER)==len(resources)
 rows=[]
 for uid in [*sorted(set(packs)-resources),*RESOURCE_PACK_ORDER]:
  item=packs[uid]
  manifest=compat.parse_jsonc(item['files']['manifest.json']);assert manifest['header']['uuid']==uid
  for dep in manifest.get('dependencies') or []:assert dep.get('version') not in ['2.11.0-beta','2.3.0-beta'],'Old beta API dependency remains'
  folder=TARGET/item['category']/('pack_'+uid);folder.mkdir(parents=True,exist_ok=True)
  actual={str(path.relative_to(folder)) for path in folder.rglob('*') if path.is_file()};assert actual.issubset(item['files']),'Unexpected candidate file; do not silently keep an old script'
  for name,data in item['files'].items():
   path=folder/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(data)
  rows.append({'uuid':uid,'category':item['category'],'version':manifest['header']['version'],'folder':str(folder.relative_to(BASE)),'hashes':{name:sha(data) for name,data in sorted(item['files'].items())}})
 for category in ('behavior_packs','resource_packs'):
  expected={'pack_'+row['uuid'] for row in rows if row['category']==category}
  assert {path.name for path in (TARGET/category).iterdir() if path.is_dir()}==expected,'Unexpected directory in packaged release stack'
 output.write_text(json.dumps({'version':1,'target':'1.26.60.6','status':'CANDIDATE_NOT_DEPLOYED','clientQualified':False,'inputs':inputs,'excludedArchivePacks':list(excluded.values()),'packs':rows},indent=2)+'\n');print(json.dumps({'packs':len(rows),'manifest':str(output),'sha256':sha(output.read_bytes()),'liveWorldModified':False}))
if __name__=='__main__':main()
