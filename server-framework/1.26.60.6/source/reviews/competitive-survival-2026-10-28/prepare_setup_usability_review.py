"""Read-only installed-pack inventory and concrete candidate review.
Never reads/copies an active world database or controls a server process.
"""
from pathlib import Path
import hashlib,importlib.util,json,shutil
OUT=Path(__file__).resolve().parent
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def main():
 spec=importlib.util.spec_from_file_location('setup_install_review',OUT/'setup_usability_install.py');installer=importlib.util.module_from_spec(spec);spec.loader.exec_module(installer)
 compat=installer.load('setup_review_jsonc',installer.ROOT/'server-addons/compatibility/build.py')
 server=installer.SERVER;stack_path=OUT/'RELEASE_STACK.json';stack=json.loads(stack_path.read_text());assert stack['status']=='CANDIDATE_NOT_DEPLOYED'
 verified=json.loads((OUT/'RELEASE_VERIFICATION.json').read_text());assert verified['releaseStackSha256']==sha(stack_path) and verified['status']=='PRODUCTION_STACK_NATIVE_PASS_FOR_RECORDED_INPUTS','Current compiled-stack proof pair required first'
 packs=[]
 for candidate in stack['packs']:
  matches=[]
  for manifest in (server/candidate['category']).glob('*/manifest.json'):
   value=compat.parse_jsonc(manifest.read_bytes())
   if value.get('header',{}).get('uuid')==candidate['uuid']:matches.append((manifest,value))
  assert len(matches)==1,'Exactly one installed pack per reviewed UUID required';manifest,value=matches[0];folder=manifest.parent;before=installer.hashes(folder)
  changes={name:{'before':before.get(name),'after':candidate['hashes'].get(name)} for name in sorted(set(before)|set(candidate['hashes'])) if before.get(name)!=candidate['hashes'].get(name)}
  packs.append({'uuid':candidate['uuid'],'category':candidate['category'],'folder':str(folder.relative_to(server)),'name':value['header']['name'],'installedVersion':value['header']['version'],'candidateVersion':candidate['version'],'installedHashes':before,'changes':changes})
 changed=[row for row in packs if row['changes']];allowed={'8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d','1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a','3a50d43c-7306-4b15-8e24-7f925e365105'}
 assert {row['uuid'] for row in changed}==allowed,'Unexpected pack delta requires source investigation before an installation proposal'
 controls={name:sha(server/name) for name in ['server.properties','permissions.json','allowlist.json']};world_lists={}
 for world in (server/'worlds').iterdir():
  if not world.is_dir():continue
  for name in ['world_behavior_packs.json','world_resource_packs.json']:
   path=world/name;world_lists[str(path.relative_to(server))]=sha(path)
 assert {Path(name).parts[1] for name in world_lists}=={installer.WORLD,'Civic Creative Day Test'}
 snapshot={'version':1,'readOnly':True,'world':installer.WORLD,'serverRoot':str(server),'container':installer.NAME,'releaseStackSha256':sha(stack_path),'controlHashes':controls,'worldPackListHashes':{Path(name).name:digest for name,digest in world_lists.items() if Path(name).parts[1]==installer.WORLD},'allWorldPackListHashes':world_lists,'packs':packs,'changedPackIds':sorted(allowed),'changedFiles':sum(len(row['changes']) for row in changed),'worldDatabaseReadOrCopied':False,'liveModified':False}
 # Retain ordinary pack/control-selection bytes for repeatable mocked transaction
 # tests. These are not a world backup and contain no player database files.
 baseline=OUT/('setup-usability-installed-pack-fixture-'+sha(stack_path)[:12]);baseline.mkdir(exist_ok=True)
 for row in changed:
  target=baseline/row['folder']
  if target.exists():assert installer.hashes(target)==row['installedHashes'],'Do not overwrite an older installed fixture silently'
  else:shutil.copytree(server/row['folder'],target)
 for relative in world_lists:
  target=baseline/relative;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(server/relative,target)
 snapshot['installedPackFixture']=str(baseline.relative_to(installer.BASE));path=OUT/'SETUP_USABILITY_INSTALLED_BASELINE.json';path.write_text(json.dumps(snapshot,indent=2)+'\n')
 lines=['# Setup usability 1.3.1 installation review','',f"Candidate SHA256: `{sha(stack_path)}`",f"Review SHA256: `{sha(path)}`",'',f"Change {len(changed)} packs / {snapshot['changedFiles']} pack files; preserve {len(packs)-len(changed)} other packs. Update only the selected pack version references in both existing worlds. No blocks are placed or removed by this installation; no arena move, season launch or Day0 freeze is performed.",'','The default installer command is read-only. Execution requires separate approval of this exact review hash. It cleanly stops the existing test server, verifies a paired world/BP/RP/config backup, installs the reviewed packs, verifies unchanged stopped world data, restarts and checks runtime health/backing/proof stamps. Failure restores the verified paired state; a failed rollback keeps automatic restart disabled.','', '| Pack | File | Before SHA256 | After SHA256 |','| --- | --- | --- | --- |']
 for row in changed:
  for name,delta in row['changes'].items():lines.append(f"| {row['name']} | {name} | {delta['before'] or 'added'} | {delta['after'] or 'removed'} |")
 lines+=['','Phone/iPad appearance, forms and actual maps remain separate acceptance checks. See [operator guide](SETUP_USABILITY_OPERATOR_GUIDE.md), [client observations](SETUP_USABILITY_CLIENT_ACCEPTANCE.json) and [board icon preview](BOARD_ICON_PREVIEW.png).','',f"Read-only preflight: `python3 {OUT/'setup_usability_install.py'}`",'']
 (OUT/'SETUP_USABILITY_INSTALLATION_REVIEW.md').write_text('\n'.join(lines));print(json.dumps({'status':'READ_ONLY_REVIEW_PREPARED','changedPacks':len(changed),'changedFiles':snapshot['changedFiles'],'reviewSha256':sha(path),'liveModified':False,'activeDatabaseRead':False}))
if __name__=='__main__':main()
