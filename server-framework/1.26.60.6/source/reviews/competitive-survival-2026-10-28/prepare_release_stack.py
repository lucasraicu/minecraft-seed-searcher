"""Prepare a separate, hash-bound 19-pack candidate. No server/world writes.
Historical selected packages and original publisher archives stay unchanged.
"""
from pathlib import Path
import hashlib,importlib.util,io,json,zipfile,subprocess
OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
BASE=ROOT.parent
TARGET=OUT/'release-stack'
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
     excluded[uid]={'uuid':uid,'name':manifest['header']['name'],'reason':'Publisher Realms/World voice alternative is outside the established dedicated-server19-pack selection; retain the selected dedicated VCMC server pack instead.'};continue
    assert uid in packs,'Candidate would add an unreviewed pack UUID: '+uid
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
 rows=[]
 for uid,item in sorted(packs.items()):
  manifest=compat.parse_jsonc(item['files']['manifest.json']);assert manifest['header']['uuid']==uid
  for dep in manifest.get('dependencies') or []:assert dep.get('version') not in ['2.11.0-beta','2.3.0-beta'],'Old beta API dependency remains'
  folder=TARGET/item['category']/('pack_'+uid);folder.mkdir(parents=True,exist_ok=True)
  actual={str(path.relative_to(folder)) for path in folder.rglob('*') if path.is_file()};assert actual.issubset(item['files']),'Unexpected candidate file; do not silently keep an old script'
  for name,data in item['files'].items():
   path=folder/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(data)
  rows.append({'uuid':uid,'category':item['category'],'version':manifest['header']['version'],'folder':str(folder.relative_to(BASE)),'hashes':{name:sha(data) for name,data in sorted(item['files'].items())}})
 output=OUT/'RELEASE_STACK.json';output.write_text(json.dumps({'version':1,'target':'1.26.60.6','status':'CANDIDATE_NOT_DEPLOYED','clientQualified':False,'inputs':inputs,'excludedArchivePacks':list(excluded.values()),'packs':rows},indent=2)+'\n');print(json.dumps({'packs':len(rows),'manifest':str(output),'sha256':sha(output.read_bytes()),'liveWorldModified':False}))
if __name__=='__main__':main()
