"""Offline native checks against staged Linux BDS in dedicated scratch space."""
from pathlib import Path
import hashlib,json,os,shutil,subprocess as sp,sys,uuid
from native_profile import patch_level_dat
BASE=Path(__file__).resolve().parents[1]
E=BASE/'source/server-addons/economy'
D=BASE/'source/reviews/framework-1.26.71.1-qualification'
R=Path(os.environ['R']).resolve()
def digest(p):
 return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(path,data):
 path.write_text(json.dumps(data,indent=2)+'\n')
def clone(source,target):
 if target.exists():raise FileExistsError(target)
 sp.run(['cp','-cR',source,target],check=True)
def tree(path):
 return {str(f.relative_to(path)):digest(f) for f in sorted(path.rglob('*')) if f.is_file()}
def new_test(server,old=False):
 clone(R/('build58/bds/server' if old else 'dist71'),server)
 (server/'.disposable').touch()
def setup(server,extra):
 new_test(server)
 world=server/'worlds/Bedrock level'
 world.mkdir(parents=True)
 seed=R/'tests/local-stock/worlds/Bedrock level/level.dat'
 (world/'level.dat').write_bytes(patch_level_dat(seed.read_bytes(),dict(generator='flat',seed=12345,cheats=True,betaApis=True)))
 (server/'server.properties').write_text('level-name=Bedrock level\nlevel-type=FLAT\nlevel-seed=12345\nallow-cheats=true\nonline-mode=false\nallow-list=false\nview-distance=8\ntick-distance=4\ncontent-log-console-output-enabled=true\nmax-threads=4\n')
 acts={'behavior_packs':[],'resource_packs':[]}
 for kind,src in [('behavior_packs',E/'economy_bp'),('resource_packs',E/'economy_rp')]:
  pack=server/kind/'economy_probe'
  shutil.copytree(src,pack)
  manifest=pack/'manifest.json'
  m=json.loads(manifest.read_text())
  m['dependencies']=[d for d in m['dependencies'] if 'uuid' not in d]
  if kind=='behavior_packs':
   m['header']['uuid']=str(uuid.uuid4())
   for module in m['modules']:
    if module['type']=='script':module['entry']='scripts/probe.js'
   m['header']['name']='Central Town isolated check'
   target=pack/'structures/economy/bank_empty.mcstructure'
   target.parent.mkdir(exist_ok=True,parents=True)
   shutil.copyfile(E/'generated/bank-empty.mcstructure',target)
  dump(manifest,m)
  acts[kind].append(dict(pack_id=m['header']['uuid'],version=m['header']['version']))
  if extra:
   folder=next((R/'build58/bds/server'/kind).glob('pack_'+('0db99973' if kind=='behavior_packs' else 'b17af4d5')+'*'))
   shutil.copytree(folder,server/kind/folder.name)
   a=json.loads((folder/'manifest.json').read_text())['header']
   acts[kind].append(dict(pack_id=a['uuid'],version=a['version']))
  dump(world/('world_'+kind+'.json'),acts[kind])
def run(phase,label,backup=None):
 assert label.isidentifier() and phase.isidentifier()
 server=R/'tests'/label
 src=json.loads((D/f'SOURCE_{phase}.json').read_text())
 script=D/f'{phase}_bundle.js'
 assert digest(script)==src['bundleSha256']
 for n,h in src['inputs'].items():
  p=(BASE/'source'/n).resolve()
  assert p.is_relative_to(BASE) and digest(p)==h,n
 image=json.loads((BASE/'runtime/IMAGE.json').read_text())
 assert sp.check_output(['docker','image','inspect','--format','{{.Id}}',image['name']],text=True).strip()==image['id']
 if backup:
  assert backup.isidentifier() and phase=='auction_restore'
  source=R/'backups'/backup
  clone(source,server)
  assert tree(server)==json.loads((source.parent/(backup+'.json')).read_text())
 else:setup(server,phase in ('grave','arena','absorption','bankdeath'))
 shutil.copyfile(script,server/'behavior_packs/economy_probe/scripts/probe.js')
 sp.run([sys.executable,'-B',str(BASE/'runtime/run_local.py'),label,'stock',label],env=dict(os.environ,DELAY='95'),check=True)
 log=R/'logs'/(label+'.log')
 markers=[l.split('[ECONOMY_RECEIPT]',1)[1].strip() for l in log.read_text().splitlines() if '[ECONOMY_RECEIPT]' in l and '{' in l]
 if len(markers)!=1:raise ValueError(f'Expected 1 receipt, got {len(markers)}')
 receipt=json.JSONDecoder().raw_decode(markers[0])[0]
 result=dict(receipt=receipt,status=receipt.get('status'),bundleSha256=digest(script),image=image['name'],nativeProfile='legacy',imagePinned=image,logSha256=digest(log),serverSha256=digest(server/'bedrock_server'))
 if phase=='auction_capture' and receipt['status']=='PASS':
  source=R/'backups'/label
  source.parent.mkdir(exist_ok=True)
  clone(server,source)
  hashes=tree(source)
  assert hashes==tree(server)
  dump(source.parent/(label+'.json'),hashes)
  result.update(pairedBackupPath=label,pairedBackupManifestSha256=digest(source.parent/(label+'.json')))
 if backup:result.update(restoredBackupPath=backup,restoredBackupManifestSha256=digest(source.parent/(backup+'.json')))
 dump(D/(label+'.json'),result)
 print(phase,receipt['status'],str(receipt.get('errors'))[:420])
 assert receipt['status']=='PASS'
if __name__=='__main__':run(*sys.argv[1:])
