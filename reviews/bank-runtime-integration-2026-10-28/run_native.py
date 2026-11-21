"""One approved <=35s source-bound disposable civic/template/bank check. No live world."""
from pathlib import Path
import sys,json,uuid,shutil,zipfile,io,importlib.util,hashlib,argparse
ROOT=Path(__file__).resolve().parents[2];BASE=Path(__file__).resolve().parent
SCRATCH=Path('/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025')
parser=argparse.ArgumentParser();parser.add_argument('--execute',action='store_true');args=parser.parse_args()
source=ROOT/'server-addons/economy/tools/bedrock/harness.py';spec=importlib.util.spec_from_file_location('civic_native_harness',source);h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
CAMPAIGN='combat-finance-capabilities-2026-10-26';h.APPROVED_CAMPAIGN_ID=CAMPAIGN;h.APPROVED_CAMPAIGN_CAP_SEC=6257.79
APPROVAL=BASE/'NATIVE_APPROVAL.json';SCRIPT=BASE/'native_probe_bundle.js'
if not APPROVAL.exists():
 APPROVAL.write_text(json.dumps({'scope':'civic-bank-template-v1','approved':True,'source':'User: i approve of all checks and then make the town land claim customizable by being able to manually placing two corners','maximumRuns':2,'maximumTimeoutSeconds':35,'usedRuns':0,'capUnchangedSeconds':6257.79,'stopAfterFirstPass':True},indent=2)+'\n')
frozen=json.loads((BASE/'NATIVE_FROZEN_INPUTS.json').read_text())
for name,digest in frozen.items():assert hashlib.sha256((ROOT/name).read_bytes()).hexdigest()==digest,'Source changed: '+name
original=h.setup_staging

def archive(data):
 with zipfile.ZipFile(io.BytesIO(data)) as z:
  for n in z.namelist():
   if n.endswith('.mcpack'):yield from archive(z.read(n))
  for n in z.namelist():
   if not n.endswith('manifest.json'):continue
   try:m=json.loads(z.read(n))
   except:continue
   if 'header' not in m or 'modules' not in m:continue
   prefix=n[:-len('manifest.json')];yield m,{f[len(prefix):]:z.read(f) for f in z.namelist() if f.startswith(prefix) and not f.endswith('/')}
def setup(folder,script,bank=None):
 original(folder,script,None)
 bp=folder/'behavior_packs/economy_probe';probe_manifest=json.loads((bp/'manifest.json').read_text());uid=probe_manifest['header']['uuid']
 # Use exact packaged bytes, including assets injected by the production packager.
 with zipfile.ZipFile(ROOT/'server-addons/economy/dist/economy_bp.mcpack') as pack:
  for name in pack.namelist():
   if name.endswith('/'):continue
   assert not Path(name).is_absolute() and '..' not in Path(name).parts
   target=bp/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(pack.read(name))
 m=json.loads((bp/'manifest.json').read_text());m['header']['uuid']=uid
 for module in m['modules']:
  if module['type']=='script':module['entry']='scripts/probe.js'
 m['dependencies'].append({'module_name':'@minecraft/server-gametest','version':'1.0.0-beta'})
 (bp/'manifest.json').write_text(json.dumps(m));shutil.copyfile(script,bp/'scripts/probe.js')
 world=folder/'worlds/Bedrock level';shutil.copyfile('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat',world/'level.dat')
 rp=folder/'resource_packs/economy_rp';shutil.copytree(ROOT/'server-addons/economy/economy_rp',rp);rm=json.loads((rp/'manifest.json').read_text());rm['dependencies']=[d for d in rm.get('dependencies',[]) if d.get('uuid')!='8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d'];(rp/'manifest.json').write_text(json.dumps(rm))
 bps=[{'pack_id':uid,'version':m['header']['version']}];rps=[{'pack_id':rm['header']['uuid'],'version':rm['header']['version']}]
 for manifest,files in archive((BASE/'compatibility-dist/The land claim Addon[4.0.0].mcaddon').read_bytes()):
  category='resource_packs' if any(x['type']=='resources' for x in manifest['modules']) else 'behavior_packs';dest=folder/category/('claim_'+manifest['header']['uuid']);dest.mkdir(parents=True)
  for name,data in files.items():
   target=dest/name;assert '..' not in Path(name).parts and not Path(name).is_absolute();target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
  (rps if category=='resource_packs' else bps).append({'pack_id':manifest['header']['uuid'],'version':manifest['header']['version']})
 (world/'world_behavior_packs.json').write_text(json.dumps(bps));(world/'world_resource_packs.json').write_text(json.dumps(rps))
 props=folder/'server.properties';text=props.read_text().replace('allow-cheats=false','allow-cheats=true');props.write_text(text)
h.setup_staging=setup
required=['nativeTemplateAndColdReplay','nativeTownHostileAndPassivePolicy','nativeRemodeledBankBoardsFiveTellers','nativeGroundedAssetsAvailable','nativeGroundedAssetsPlaced']
h.validate_receipt=lambda receipt:[] if receipt and receipt.get('probe')=='native-civic-bank-template-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(k) for k in required) else ['Native civic/bank/template acceptance incomplete']
if not args.execute:print(json.dumps({'scope':'civic-bank-template-v1','frozenInputs':len(frozen),'timeoutSeconds':35,'approval':json.loads(APPROVAL.read_text()),'budget':h.load_budget(str(SCRATCH/'budget.json'))['automated_used_sec']}));raise SystemExit()
with h.GlobalBDSLock():
 grant=json.loads(APPROVAL.read_text());assert grant['approved'] and grant['usedRuns']<grant['maximumRuns'] and grant.get('lastStatus')!='PASS'
 h.check_budget_available('automated',str(SCRATCH/'budget.json'),reserve_sec=175,campaign_id=CAMPAIGN)
 grant['usedRuns']+=1;APPROVAL.write_text(json.dumps(grant,indent=2)+'\n')
 folder=h.validate_disposable_root(str(SCRATCH/('civic-bank-template-'+uuid.uuid4().hex[:10])))
 result=h.run_bds_harness(folder,None,35,SCRIPT,budget_file=str(SCRATCH/'budget.json'),campaign_id=CAMPAIGN)
 result.update(scope=grant['scope'],scratchPath=str(folder),bundleSha256=hashlib.sha256(SCRIPT.read_bytes()).hexdigest(),frozenInputs=frozen,clientTested=False)
 grant['lastStatus']=result['status'];grant.setdefault('attempts',[]).append({'result':result['status'],'budget':result['budget'],'scratch':str(folder)});APPROVAL.write_text(json.dumps(grant,indent=2)+'\n')
 (BASE/f'NATIVE_RESULT_{grant["usedRuns"]}.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:result[k] for k in ['status','errors','receipt','budget']},indent=2));raise SystemExit(0 if result['status']=='PASS' else 1)
