"""Disposable filesystem transaction tests with mocked Docker, never live writes.
The actual compiled stack has its separate current native capture/restore receipts. These tests exercise
successful installation, paired rollback and the no-restart-on-rollback-failure
guard. No simulated result is written into the real review/deployment receipts.
"""
from pathlib import Path
from types import SimpleNamespace
import contextlib,hashlib,importlib.util,io,json,shutil,sys,tempfile,unittest
from unittest.mock import patch
OUT=Path(__file__).resolve().parent
BASE=OUT.parents[2]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def load():
 spec=importlib.util.spec_from_file_location('owned_transaction_under_test',OUT/'setup_usability_install.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
class InstallationTransaction(unittest.TestCase):
 def exercise(self,failure=None,execute=True):
  module=load();original_server=module.SERVER
  with tempfile.TemporaryDirectory(prefix='competitive-install-transaction-') as directory:
   owned=Path(directory).resolve();version=owned/'version';review=version/OUT.relative_to(BASE);review.mkdir(parents=True);server=owned/'runtime/server';server.mkdir(parents=True)
   stack=json.loads((OUT/'RELEASE_STACK.json').read_text());snapshot=json.loads((OUT/'SETUP_USABILITY_INSTALLED_BASELINE.json').read_text());verification=json.loads((OUT/'RELEASE_VERIFICATION.json').read_text());runtime=json.loads((OUT/verification['captureResult']).read_text())['productionRuntime']
   for name in ['RELEASE_STACK.json','RELEASE_VERIFICATION.json',verification['captureResult'],verification['restoreResult']]:shutil.copy2(OUT/name,review/name)
   for name in stack['inputs']:
    target=version/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(BASE/name,target)
   for receipt in [verification['captureResult'],verification['restoreResult']]:
    for name in json.loads((OUT/receipt).read_text())['inputs']:
     target=version/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(BASE/name,target)
   image=version/'runtime/IMAGE.json';image.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(BASE/'runtime/IMAGE.json',image)
   for pack in stack['packs']:shutil.copytree(BASE/pack['folder'],version/pack['folder'])
   for pack in snapshot['packs']:
    source=BASE/snapshot['installedPackFixture']/pack['folder'] if pack['changes'] else version/next(row['folder'] for row in stack['packs'] if row['uuid']==pack['uuid'])
    shutil.copytree(source,server/pack['folder'])
   for name in ['server.properties','permissions.json','allowlist.json']:
    (server/name).write_text('{}\n' if name.endswith('.json') else 'level-name=DISPOSABLE FIXTURE\n')
   snapshot['controlHashes']={name:sha(server/name) for name in snapshot['controlHashes']}
   for world in ['Bank Layout Test 20261029','Civic Creative Day Test']:
    destination=server/'worlds'/world;destination.mkdir(parents=True)
    for name in ['world_behavior_packs.json','world_resource_packs.json']:shutil.copy2(BASE/snapshot['installedPackFixture']/'worlds'/world/name,destination/name)
    (destination/'owned-test-inventory.txt').write_text('DISPOSABLE FIXTURE ONLY: original goods and world blocks\n')
   (server/'config').mkdir();(server/'config/owned-test-settings.json').write_text('{"fixture":true}\n')
   # No live DB is read/copied; only ordinary addon/control/pack-selection files.
   snapshot['serverRoot']=str(server);(review/'SETUP_USABILITY_INSTALLED_BASELINE.json').write_text(json.dumps(snapshot))
   module.SERVER=server;module.OUT=review;module.BASE=version
   before=module.hashes(server);state={'running':True,'policy':'unless-stopped','starts':0,'calls':[]}
   def command(*args):
    state['calls'].append(args)
    if args[:2]==('docker','inspect'):
     template=args[3]
     if template=='{{.State.Running}}':return str(state['running']).lower()
     if template=='{{.State.ExitCode}}':return '0'
     if template=='{{.Image}}':return json.loads(image.read_text())['id']
     if template=='{{json .Mounts}}':return json.dumps([{'Source':str(server),'Destination':'/srv/bds','RW':True}])
     if template=='{{.HostConfig.RestartPolicy.Name}}':return state['policy']
    if args[:2]==('docker','exec'):state['running']=False;return ''
    if args[:2]==('docker','start'):state['running']=True;state['starts']+=1;return module.NAME
    if args[:2]==('docker','update'):state['policy']=args[2].removeprefix('--restart=');return module.NAME
    if args[:2]==('docker','logs'):return '[ECONOMY_STARTUP_ERROR] INJECTED_TEST_FAILURE' if failure else '[ECONOMY_RUNTIME] '+json.dumps(runtime)
    raise AssertionError('Unexpected command; no real Docker call permitted: '+repr(args))
   module.run=command
   copytree=shutil.copytree
   def copy(source,target,*args,**kwargs):
    if failure=='rollback' and Path(source).name=='worlds' and Path(source).parent.name=='paired-before':raise OSError('INJECTED_OWNED_ROLLBACK_COPY_FAILURE')
    return copytree(source,target,*args,**kwargs)
   module.shutil=SimpleNamespace(copytree=copy,copy2=shutil.copy2)
   argv=['setup_usability_install.py']+(['--execute','--approval-evidence','Disposable mocked transaction test only; NOT live deployment authorization','--review-sha256','0'*64 if failure=='reviewhash' else sha(review/'SETUP_USABILITY_INSTALLED_BASELINE.json')] if execute else [])
   with patch.object(sys,'argv',argv),contextlib.redirect_stdout(io.StringIO()):
    if failure=='reviewhash':
     with self.assertRaisesRegex(AssertionError,'exact user-approved review'):module.main()
     self.assertEqual(module.hashes(server),before);self.assertEqual(state['calls'],[]);return
    elif failure:
     with self.assertRaises((AssertionError,OSError)):module.main()
    else:module.main()
   if not execute:
    self.assertEqual(module.hashes(server),before);self.assertEqual(state['starts'],0);self.assertFalse((review/'SETUP_USABILITY_INSTALLATION.json').exists());self.assertFalse(any(call[:2] in [('docker','exec'),('docker','update'),('docker','start')] for call in state['calls']));return
   receipt=json.loads((review/'SETUP_USABILITY_INSTALLATION.json').read_text())
   if failure=='rollback':
    self.assertEqual(receipt['status'],'HELD_FOR_PAIRED_ROLLBACK_REVIEW');self.assertFalse(state['running']);self.assertEqual(state['policy'],'no');self.assertEqual(state['starts'],1)
   elif failure:
    self.assertEqual(receipt['status'],'ROLLED_BACK_AFTER_FAILURE');self.assertEqual(module.hashes(server),before);self.assertTrue(state['running']);self.assertEqual(state['policy'],'unless-stopped')
   else:
    self.assertEqual(receipt['status'],'INSTALLED_AWAITING_CLIENT_ACCEPTANCE');self.assertTrue(state['running']);self.assertEqual(state['policy'],'unless-stopped')
    for pack in stack['packs']:
     installed=server/next(row['folder'] for row in snapshot['packs'] if row['uuid']==pack['uuid']);self.assertEqual(module.hashes(installed),pack['hashes'])
    for name,digest in before.items():
     if name.startswith('worlds/') and not name.endswith(('world_behavior_packs.json','world_resource_packs.json')):self.assertEqual(sha(server/name),digest)
 def test_default_preflight_never_writes_or_controls_server(self):self.exercise(execute=False)
 def test_changed_review_hash_cannot_use_an_older_approval(self):self.exercise('reviewhash')
 def test_exact_install_preserves_owned_world_data(self):self.exercise()
 def test_startup_failure_restores_exact_paired_original(self):self.exercise('startup')
 def test_failed_rollback_keeps_server_stopped_and_restart_disabled(self):self.exercise('rollback')
if __name__=='__main__':unittest.main()
