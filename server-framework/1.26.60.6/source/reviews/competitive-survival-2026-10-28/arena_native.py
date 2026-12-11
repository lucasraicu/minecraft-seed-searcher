"""Arena-only disposable fixtures staged around the unchanged shared runner:
- owner grave-choice listener appended to the actual Grave pack entry;
- read-only Land Claim civic claim/lease audit listener imported by the actual
  Land Claim pack entry (arena_claim_fixture.js).
No production archive, pack UUID, native recovery implementation or live world
is edited. The source transforms and fixtures are bound by build_arena.mjs.
"""
from pathlib import Path
import argparse,importlib.util,io,json,zipfile
OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
MARKER='\n// BEGIN DISPOSABLE ARENA OWNER GRAVE CHOICE\n'
CLAIM_FIXTURE='qualification-arena-claim-fixture.js'
CLAIM_IMPORT='\nimport "./'+CLAIM_FIXTURE+'";\n'
LAND_ARCHIVE=OUT/'compatibility-dist/The land claim Addon[4.0.0].mcaddon'
LAND_VENDOR=ROOT/'server-addons/compatibility/vendor/landclaim/scripts'
# Land Claim modules on the civic claim registration and PvP damage path
# (Stage 5A civic arena combat lease). The arena run must execute these exact
# vendor sources; a stale archive would silently test the old damage gate.
DAMAGE_PATH_MODULES=('bank-bridge.js','civic-arena-combat.js','combat-policy.js','protection-manager.js','database.js')
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def land_archive_drift(archive=LAND_ARCHIVE,vendor=LAND_VENDOR):
 """Names of damage-path Land Claim modules that are missing or differ in the archive."""
 found={}
 def scan(data,nested=False):
  with zipfile.ZipFile(io.BytesIO(data)) as pack:
   for member in pack.namelist():
    if not nested and member.endswith('.mcpack'):scan(pack.read(member),True)
    elif 'scripts' in Path(member).parts and Path(member).name in DAMAGE_PATH_MODULES:
     name=Path(member).name
     if name in found:raise ValueError('Duplicate Land Claim module in native candidate: '+name)
     found[name]=pack.read(member)
 scan(archive.read_bytes())
 return [name for name in DAMAGE_PATH_MODULES if found.get(name)!=(vendor/name).read_bytes()]
def script_entries(folder,*siblings):
 entries=[]
 for path in (folder/'behavior_packs').glob('*/manifest.json'):
  pack=json.loads(path.read_text())
  for module in pack.get('modules',[]):
   if module.get('type')!='script':continue
   entry=(path.parent/module['entry']).resolve();assert entry.is_relative_to(path.parent.resolve()),'Invalid native pack entry point'
   if all((entry.parent/name).is_file() for name in siblings):entries.append(entry)
 return entries
def install_grave_fixture(folder,restoring):
 entries=script_entries(folder,'grave-recovery.js','arena-respawn.js')
 assert len(entries)==1,'One actual Grave authority is required';entry=entries[0];text=entry.read_text();fixture=MARKER+(OUT/'arena_grave_fixture.js').read_text()
 if restoring:assert text.endswith(fixture) and text.count(MARKER)==1,'Stopped owner grave fixture changed'
 else:assert MARKER not in text;entry.write_text(text+fixture)
def install_claim_fixture(folder,restoring):
 entries=script_entries(folder,'database.js','protection-manager.js')
 assert len(entries)==1,'Exactly one actual Land Claim script authority is required';entry=entries[0]
 for name in DAMAGE_PATH_MODULES:
  assert (entry.parent/name).is_file() and (entry.parent/name).read_bytes()==(LAND_VENDOR/name).read_bytes(),'Staged Land Claim damage-path module differs from current vendor source: '+name
 fixture=entry.parent/CLAIM_FIXTURE;source=(OUT/'arena_claim_fixture.js').read_bytes()
 if restoring:assert fixture.read_bytes()==source and entry.read_text().count(CLAIM_IMPORT)==1,'Stopped Land Claim audit fixture changed'
 else:
  assert not fixture.exists() and CLAIM_IMPORT not in entry.read_text(),'Land Claim audit fixture was already staged'
  fixture.write_bytes(source);entry.write_text(entry.read_text()+CLAIM_IMPORT)
def install_fixture(folder,restoring):
 install_grave_fixture(folder,restoring);install_claim_fixture(folder,restoring)
def main():
 parser=argparse.ArgumentParser();parser.add_argument('case',choices=['ranked1v1','ranked2v2','casual1v1','casual2v2','ffa','restore']);parser.add_argument('--execute',action='store_true');parser.add_argument('--restore',type=Path);parser.add_argument('--capture-result',type=Path);parser.add_argument('--seed-bank-backup',type=Path);args=parser.parse_args();args.phase='competitive_arena_restore' if args.case=='restore' else f'competitive_arena_{args.case}_capture'
 # Checked before the shared runner can reserve a native run.
 drift=land_archive_drift()
 if args.execute:assert not drift,'Rebuild the version-local Land Claim archive before an arena run; stale or missing: '+', '.join(drift)
 else:print(json.dumps({'landClaimArchive':str(LAND_ARCHIVE.relative_to(OUT)),'landClaimDamagePathCurrent':not drift,'staleOrMissingModules':drift,'arenaFixtures':['arena_grave_fixture.js','arena_claim_fixture.js']},indent=2))
 runner=load('arena_integrated_runner',OUT/'integrated_native.py');original_load=runner.load
 def instrumented_load(name,path):
  module=original_load(name,path)
  if name=='integrated_native_harness':
   execute=module.run_bds_harness
   def run(*arguments,**keywords):
    setup=module.setup_staging
    def staged(folder,probe,bank=None):setup(folder,probe,bank);install_fixture(folder,args.case=='restore')
    module.setup_staging=staged;return execute(*arguments,**keywords)
   module.run_bds_harness=run
  return module
 runner.load=instrumented_load;runner.main(args)
if __name__=='__main__':main()
