"""Approved, source-bound26.60 migration checks. Never operates on a live server root."""
from pathlib import Path
import argparse,ast,hashlib,importlib.util,json,shutil,subprocess,sys,uuid,zipfile,io
BASE=Path(__file__).resolve().parents[1];ROOT=BASE/'source';OUT=ROOT/'reviews/framework-1.26.60.6-qualification'
SCRATCH=Path('/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025')
APPROVAL=ROOT/'reviews/bank-wall-screens-2026-10-28/NATIVE_APPROVAL.json';BUDGET=SCRATCH/'budget.json';CAMPAIGN='framework-1.26.60.6-migration-v1'
parser=argparse.ArgumentParser();parser.add_argument('phase',choices=['screens']);parser.add_argument('--execute',action='store_true');parser.add_argument('--restore',type=Path);args=parser.parse_args()
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
h=load('migration_native_harness',ROOT/'server-addons/economy/tools/bedrock/harness.py')
backup_helper=load('migration_stopped_backup',ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')
image=json.loads((BASE/'runtime/IMAGE.json').read_text());h.IMAGE_NAME=image['name'];h.EXPECTED_IMAGE_PREFIX=image['id'].removeprefix('sha256:');h.APPROVED_CAMPAIGN_ID=CAMPAIGN;h.APPROVED_CAMPAIGN_CAP_SEC=6857.79
manifest=json.loads((OUT/f'SOURCE_{args.phase}.json').read_text());SCRIPT=OUT/(args.phase+'_bundle.js')
assert sha(SCRIPT)==manifest['bundleSha256']
for name,digest in manifest['inputs'].items():
 path=ROOT/name if not Path(name).is_absolute() else Path(name)
 assert path.resolve().is_relative_to(BASE.resolve()) and sha(path)==digest,'Changed native input: '+name
restoring=args.phase in ['auction_restore','fullstack_restore']
assert bool(args.restore)==restoring,'Restore phase requires its exact paired backup'
if restoring:
 args.restore=args.restore.resolve();assert args.restore.is_relative_to(SCRATCH) and args.restore.name.startswith('native-paired-backup-')
 backup_helper.verify_backup(args.restore)

def archives(data):
 with zipfile.ZipFile(io.BytesIO(data)) as z:
  for n in z.namelist():
   if n.endswith('.mcpack'):yield from archives(z.read(n))
  for n in z.namelist():
   if not n.endswith('manifest.json'):continue
   try:m=json.loads(z.read(n))
   except:continue
   if 'header' not in m:continue
   prefix=n[:-len('manifest.json')];yield m,{f[len(prefix):]:z.read(f) for f in z.namelist() if f.startswith(prefix) and not f.endswith('/')}
def add_pack(folder,manifest,files,rows):
 category='resource_packs' if any(m['type']=='resources' for m in manifest['modules']) else 'behavior_packs'
 dest=folder/category/('pack_'+manifest['header']['uuid']);dest.mkdir(parents=True,exist_ok=True)
 for n,data in files.items():
  assert not Path(n).is_absolute() and '..' not in Path(n).parts
  target=dest/n;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
 rows[category].append({'pack_id':manifest['header']['uuid'],'version':manifest['header']['version']})

original_setup=h.setup_staging
def setup(folder,script,bank=None):
 original_setup(folder,script,None)
 if restoring:
  backup_helper.restore_files(args.restore,folder);shutil.copyfile(script,folder/'behavior_packs/economy_probe/scripts/probe.js');return
 bp=folder/'behavior_packs/economy_probe';uid=json.loads((bp/'manifest.json').read_text())['header']['uuid']
 full=args.phase=='fullstack'
 if not full:
  shutil.copytree(ROOT/'server-addons/economy/economy_bp',bp,dirs_exist_ok=True)
  target=bp/'structures/economy/bank_empty.mcstructure';target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/'server-addons/economy/generated/bank-empty.mcstructure',target)
  old=bp/'structures/migration/bank_before.mcstructure';old.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile('/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028/server/behavior_packs/pack_8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d/structures/economy/bank_empty.mcstructure',old)
 m=json.loads((bp/'manifest.json').read_text());m['header']['uuid']=uid;m['header']['min_engine_version']=[1,26,60]
 for module in m['modules']:
  if module['type']=='script':module['entry']='scripts/probe.js'
 m['dependencies']=[{'module_name':'@minecraft/server','version':'2.12.0-beta'},{'module_name':'@minecraft/server-ui','version':'2.4.0-beta'},{'module_name':'@minecraft/server-gametest','version':'1.0.0-beta'}]
 (bp/'manifest.json').write_text(json.dumps(m));shutil.copyfile(script,bp/'scripts/probe.js')
 world=folder/'worlds/Bedrock level';level=Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat');shutil.copyfile(level,world/'level.dat')
 rows={'behavior_packs':[{'pack_id':uid,'version':m['header']['version']}],'resource_packs':[]}
 if full:
  staged=json.loads((BASE/'packages/SELECTED_PACKS.json').read_text())
  for pack in staged['packs']:
   files={n:(BASE/pack['folder']/n).read_bytes() for n in pack['hashes']}
   for n,data in files.items():assert hashlib.sha256(data).hexdigest()==pack['hashes'][n]
   pack_manifest=load('migration_overlay_parser',ROOT/'server-addons/compatibility/build.py').parse_jsonc(files['manifest.json'])
   add_pack(folder,pack_manifest,files,rows)
  # Use the clean paired Creative baseline, never copy a live DB.
  baseline=Path('/Users/lucasraicu/Downloads/minecraft-civic-creative-test-20261028/backup-ready-for-client-testing')
  shutil.copytree(baseline/'worlds/Civic Creative Day Test',world,dirs_exist_ok=True)
  shutil.copytree(baseline/'config',folder/'config',dirs_exist_ok=True)
 else:
  rp=ROOT/'server-addons/economy/economy_rp';rm=json.loads((rp/'manifest.json').read_text());rm['dependencies']=[]
  files={str(p.relative_to(rp)):p.read_bytes() for p in rp.rglob('*') if p.is_file()};files['manifest.json']=json.dumps(rm).encode();add_pack(folder,rm,files,rows)
  targets=['landclaim'] if args.phase=='screens' else ['grave'] if args.phase in ['grave','arena','absorption'] else []
  names={'landclaim':'The land claim Addon[4.0.0].mcaddon','grave':'Gravestones V2.0.8.mcaddon'}
  for target in targets:
   for pm,files in archives((ROOT/'reviews/bank-wall-screens-2026-10-28/compatibility-dist'/names[target]).read_bytes()):
    if any(module['type']=='script' for module in pm['modules']) and target=='grave':
     pm['dependencies'].append({'module_name':'@minecraft/server-gametest','version':'1.0.0-beta'});files['manifest.json']=json.dumps(pm).encode();files['scripts/grave.js']=b"import '@minecraft/server-gametest';\n"+files['scripts/grave.js']
    add_pack(folder,pm,files,rows)
 for category,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]: (world/name).write_text(json.dumps(rows[category]))
 permissions=folder/'config/default/permissions.json';permissions.parent.mkdir(parents=True,exist_ok=True);permissions.write_text(json.dumps({'allowed_modules':['@minecraft/server','@minecraft/server-ui','@minecraft/server-gametest','@minecraft/server-net','@minecraft/server-admin']}))
 props=folder/'server.properties';props.write_text(props.read_text().replace('allow-cheats=false','allow-cheats=true'))
h.setup_staging=setup

# Reuse the existing versioned acceptance predicates, not the old execution grants.
class Flags:
 def __getattr__(self,name):return name=={'auction_capture':'isolated_auction','auction_restore':'isolated_auction_restore','storage':'storage_claims','remaining_powers':'remaining_powers','absorption':'approved_absorption','grave':'grave_round_trip','arena':'arena_two_versus_two'}.get(args.phase) if name!='arena_team_case' else 'standard'
old_validator=ROOT/'reviews/colosseum-fix-implementation-2026-10-26/native_capability_check.py'
function=next(node for node in ast.parse(old_validator.read_text()).body if isinstance(node,ast.FunctionDef) and node.name=='validate')
scope={'args':Flags()};exec(compile(ast.Module(body=[function],type_ignores=[]),str(old_validator),'exec'),scope)
def validate(receipt):
 if args.phase=='screens':return [] if receipt and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(k) is True for k in ['actualScreenAsset112Cells','nativeWallFixedPrimitives','screenMigrationAndReload']) else ['Wall screen native checks incomplete']
 if args.phase in ['auction_capture','auction_restore','storage','remaining_powers','absorption','grave','arena']:
  errors=scope['validate'](receipt)
  if args.phase=='auction_capture' and receipt:
   day=next((r for r in receipt.get('rewards',[]) if r['day']==12),{})
   pearls=[v for v in day.get('observed',[]) if v.get('typeId')=='minecraft:ender_pearl']
   if len(pearls)!=2 or any(v.get('amount')!=16 for v in pearls):errors.append('Day12 must prepare exactly two16-pearl stacks')
  return errors
 if not receipt or receipt.get('status')!='PASS':return ['Missing successful actual native receipt']
 required=['nativeTemplateAndColdReplay','nativeTownHostileAndPassivePolicy','nativeRemodeledBankBoardsFiveTellers','nativeGroundedAssetsPlaced','nativeGroundedAssetsAvailable'] if args.phase=='civic' else [kind+'_'+str(r) for kind in ['arena','gazebo','nether_hub'] for r in [0,90,180,270]] if args.phase=='rotations' else ['productionCommands','requiredNativeEvents','allCivicAssets','frozenNoon']
 errors=[key+' missing' for key in required if receipt.get('checks',{}).get(key) is not True]
 if args.phase=='fullstack_restore' and receipt.get('boots')!=2:errors.append('Combined restored probe state missing')
 return errors
h.validate_receipt=validate
grant=json.loads(APPROVAL.read_text());budget=h.load_budget(str(BUDGET))
if not args.execute:print(json.dumps({'phase':args.phase,'image':image,'approval':grant,'usedNativeSeconds':budget['automated_used_sec'],'bundleSha256':manifest['bundleSha256']},indent=2));raise SystemExit()
with h.GlobalBDSLock():
 grant=json.loads(APPROVAL.read_text());assert grant['approved'] and grant['usedRuns']<grant['maximumRuns'] and grant['chargedSeconds']+35<=grant['maximumAdditionalChargedSeconds']
 assert not any(row['phase']==args.phase and row['status']=='PASS' for row in grant['attempts']),'Stop after scoped PASS'
 h.check_budget_available('automated',str(BUDGET),reserve_sec=175,campaign_id=CAMPAIGN)
 grant['usedRuns']+=1;APPROVAL.write_text(json.dumps(grant,indent=2)+'\n')
 folder=h.validate_disposable_root(str(SCRATCH/('migration-2660-'+args.phase+'-'+uuid.uuid4().hex[:8])))
 capture=args.phase in ['auction_capture','fullstack'];paired=SCRATCH/('native-paired-backup-migration-'+uuid.uuid4().hex[:10]) if capture else None
 def collect(container):backup_helper.collect(container,paired,include_resource_packs=True)
 result=h.run_bds_harness(folder,None,35,SCRIPT,budget_file=str(BUDGET),campaign_id=CAMPAIGN,artifact_collector=collect if capture else None,interactive_console=capture or restoring)
 if 'Version: 1.26.60.6' not in (folder/'bds_logs.txt').read_text():result['status']='FAIL';result['errors'].append('Actual engine version was not1.26.60.6')
 staged={str(p.relative_to(folder)):sha(p) for category in ['behavior_packs','resource_packs'] for p in (folder/category).rglob('*') if p.is_file()}
 image_result=result.pop('image');result.update(image=image['name'],imageMetadata=image_result,bundleSha256=manifest['bundleSha256'],frozenInputs=manifest['inputs'],stagedPackHashes=staged,phase=args.phase,pairedBackupPath=str(paired) if paired else None,restoredBackupPath=str(args.restore) if restoring else None,scratchPath=str(folder),clientTested=False,coordinatorSha256=sha(Path(__file__)),harnessSha256=sha(ROOT/'server-addons/economy/tools/bedrock/harness.py'),validatorSha256=sha(old_validator),backupHelperSha256=sha(ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py'))
 grant['chargedSeconds']=round(grant['chargedSeconds']+result['budget']['charged_sec'],2);grant['attempts'].append({'phase':args.phase,'status':result['status'],'chargedSeconds':result['budget']['charged_sec'],'scratch':str(folder)})
 APPROVAL.write_text(json.dumps(grant,indent=2)+'\n')
 name=f'RESULT_{args.phase}_{grant["usedRuns"]}.json';(OUT/name).write_text(json.dumps(result,indent=2)+'\n');(BASE/'verification'/name).write_text(json.dumps(result,indent=2)+'\n')
 print(json.dumps({'result':name,**{k:result[k] for k in ['status','errors','receipt','budget','pairedBackupPath']}},indent=2));raise SystemExit(0 if result['status']=='PASS' else 1)
