"""Qualification policy unit fixtures are not actual native execution proof."""
import importlib.util,json,hashlib,copy,tempfile,unittest,shutil
from unittest.mock import patch
from pathlib import Path
BASE=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('competitive_qualification',BASE/'tools/generate_competitive_qualification.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class CompetitiveQualificationTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);self.review=self.root/'source/reviews/competitive-survival-2026-10-28';self.review.mkdir(parents=True)
  self.economy=self.root/module.PREFIX;self.image={'id':'sha256:'+'a'*64};(self.root/'runtime').mkdir();(self.root/'runtime/IMAGE.json').write_text(json.dumps(self.image))
  self.inputs={}
  paths=set(module.COMMON)|{name for names in module.ARTIFACTS.values() for name in names}|{module.PREFIX+'src/'+name for names in module.FILES.values() for name in names}|{module.PREFIX+'tools/generate_competitive_qualification.py',module.PROOF_HELPER}
  for name in paths:
   path=self.root/name;path.parent.mkdir(parents=True,exist_ok=True)
   if name==module.PROOF_HELPER:shutil.copyfile(module.VERSION/name,path)
   else:path.write_text('exact-source-fixture\n')
   self.inputs[name]=module.sha(path)
  backup=self.root/'native-paired-backup-competitive-fixture';backup.mkdir();files=[]
  for name in ['worlds/Bedrock level/db/fixture.ldb','behavior_packs/economy_probe/scripts/probe.js','resource_packs/resources/manifest.json','config/default/permissions.json','server.properties']:
   path=backup/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_text('native-fixture-capture' if name==module.NATIVE_PROBE else 'stopped-paired-fixture');files.append({'path':name,'sha256':module.sha(path)})
  (backup/'paired_backup.json').write_text(json.dumps({'status':'STOPPED_PAIRED_BACKUP','exitCode':0,'resourcePacksIncluded':True,'files':files}))
  self.backup=backup;self.manifest_digest=module.sha(backup/'paired_backup.json')
  checks={check:True for names in module.SCOPES.values() for check in names};checks['nativeStoppedPairedCapture']=True
  def execution(name):
   script=self.review/(name+'.js');script.write_text('native-fixture-'+name);inputs={**self.inputs,str(script.relative_to(self.root)):module.sha(script)}
   manifest=self.review/('SOURCE_'+name+'.json');manifest.write_text(json.dumps({'bundleSha256':module.sha(script),'inputs':inputs}));inputs[str(manifest.relative_to(self.root))]=module.sha(manifest)
   return {'status':'PASS','errors':[],'receipt':{'probe':'competitive-integrated-v1','status':'PASS','checks':copy.deepcopy(checks)},'imagePinned':self.image,'inputs':inputs,'stagedPackHashes':{module.NATIVE_PROBE:module.sha(script),'resource_packs/resources/manifest.json':module.sha(backup/'resource_packs/resources/manifest.json')},'nativeProbePath':module.NATIVE_PROBE,'excludedGeneratedGates':list(module.GENERATED_GATES),'nativeSourceManifest':str(manifest.relative_to(self.root)),'bundleSha256':module.sha(script)}
  self.capture=execution('capture');self.capture.update(pairedBackupPath=str(backup),pairedBackupManifestSha256=self.manifest_digest);self.capture_path=self.review/'RESULT_competitive_capture_19.json';self.capture_path.write_text(json.dumps(self.capture))
  self.result=execution('restore');self.result.update(pairedCaptureResult=str(self.capture_path.relative_to(self.root)),restoredBackupPath=str(backup),restoredBackupManifestSha256=self.manifest_digest,restoredFileHashes={row['path']:row['sha256'] for row in files});self.result_path=self.review/'RESULT_competitive_restore_20.json';self.save()
  # Independent fault execution pair is required by the height policy, even when
  # the successful fixture already asserts every named check.
  self.fault_path=self.review/'RESULT_competitive_height_fault_capture_17.json';self.fault_path.write_text(json.dumps(self.capture))
  self.fault_restore_path=self.review/'RESULT_competitive_height_fault_restore_18.json';cold=copy.deepcopy(self.result);cold['pairedCaptureResult']=str(self.fault_path.relative_to(self.root));self.fault_restore_path.write_text(json.dumps(cold))
  self.capture.update(nativeHeightFaultResult=str(self.fault_path.relative_to(self.root)),nativeHeightFaultResultSha256=module.sha(self.fault_path),nativeHeightFaultRestoreResult=str(self.fault_restore_path.relative_to(self.root)),nativeHeightFaultRestoreResultSha256=module.sha(self.fault_restore_path));self.capture_path.write_text(json.dumps(self.capture))
 def tearDown(self):self.tmp.cleanup()
 def save(self):self.result_path.write_text(json.dumps(self.result))
 def qualified(self,scope='catalog'):return module.qualify(scope,[self.result_path],self.root,self.economy)['qualified']
 def test_native_boundary_accepts_only_reviewed_copy_and_pinned_consumers(self):
  for path in ['tools/menu_label_boundary.py','src/gameplay/ui/menu_labels.ts','src/gameplay/ui/menu.ts','src/gameplay/arena_modes_ui.ts','src/gameplay/teller_ui.ts']:
   dest=self.economy/path;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy(BASE/path,dest)
  labels='src/gameplay/ui/menu_labels.ts'
  inputs={module.PREFIX+path:module.sha(self.economy/path) for path in ['tools/menu_label_boundary.py','src/gameplay/ui/menu.ts','src/gameplay/arena_modes_ui.ts','src/gameplay/teller_ui.ts']}
  manifest={'inputs':inputs,'presentationOnly':[module.PREFIX+labels]}
  module.check_menu_boundary(manifest,inputs,self.root,self.economy)
  file=self.economy/labels;file.write_text(file.read_text().replace('Deposit diamonds','Bank diamonds'))
  module.check_menu_boundary(manifest,inputs,self.root,self.economy)
  for changed in [dict(manifest,presentationOnly=[module.PREFIX+'src/core/engine.ts']),{'inputs':inputs}]:
   with self.assertRaises(ValueError):module.check_menu_boundary(changed,inputs,self.root,self.economy)
  file.write_text(file.read_text()+'debit();')
  with self.assertRaises(ValueError):module.check_menu_boundary(manifest,inputs,self.root,self.economy)
 def test_required_production_paths_refer_to_actual_current_source_and_assets(self):
  paths=set(module.COMMON)|{name for names in module.ARTIFACTS.values() for name in names}|{module.PREFIX+'src/'+name for names in module.FILES.values() for name in names}
  for name in paths:self.assertTrue((module.VERSION/name).is_file(),name)
 def test_every_scope_accepts_only_its_full_current_native_capture_and_stopped_paired_restore_fixture(self):
  for scope in module.SCOPES:self.assertTrue(self.qualified(scope),scope)
 def test_helper_pass_wrong_engine_missing_case_and_source_edits_close_the_gate(self):
  original=copy.deepcopy(self.result)
  for mutate in [lambda r:r['receipt'].update(probe='shelf-rotation-helper'),lambda r:r['imagePinned'].update(id='wrong'),lambda r:r['receipt']['checks'].update(nativeCatalogStoppedReplay=False),lambda r:r.update(stagedPackHashes={}),lambda r:r.update(excludedGeneratedGates=[])]:
   self.result=copy.deepcopy(original);mutate(self.result);self.save();self.assertFalse(self.qualified())
  self.result=original;self.save();source=self.root/module.PREFIX/'src/core/engine.ts';source.write_text('changed production engine');self.assertFalse(self.qualified())
 def test_no_cold_object_or_unrelated_backup_can_substitute_for_an_exact_cleanly_stopped_world(self):
  original=copy.deepcopy(self.result)
  for mutate in [lambda r:r.pop('pairedCaptureResult'),lambda r:r.update(restoredBackupPath='different'),lambda r:r.update(restoredBackupManifestSha256='0'*64)]:
   self.result=copy.deepcopy(original);mutate(self.result);self.save();self.assertFalse(self.qualified())
  self.result=original;self.save();(self.backup/'worlds/Bedrock level/db/fixture.ldb').write_text('changed stopped world');self.assertFalse(self.qualified())
 def test_missing_production_dependency_cannot_qualify_even_if_receipt_says_pass(self):
  self.result['inputs'].pop(module.PREFIX+'src/core/market_recovery.ts');self.save();self.assertFalse(self.qualified())
 def test_failed_runtime_source_manifest_binding_cannot_qualify(self):
  self.result['bundleSha256']='f'*64;self.save();self.assertFalse(self.qualified())
 def test_an_unused_bundle_hash_cannot_certify_a_different_staged_native_entry_point(self):
  self.result['stagedPackHashes'][module.NATIVE_PROBE]='e'*64;self.save();self.assertFalse(self.qualified())
 def test_stopped_capture_packs_must_match_the_executed_capture_and_restore_keeps_the_exact_pair(self):
  original=copy.deepcopy(self.result)
  for mutate in [lambda r:r['stagedPackHashes'].update({'resource_packs/resources/manifest.json':'e'*64}),lambda r:r['stagedPackHashes'].update({'behavior_packs/unreviewed/scripts/main.js':'e'*64}),lambda r:r['restoredFileHashes'].pop('worlds/Bedrock level/db/fixture.ldb'),lambda r:r['restoredFileHashes'].update({'config/default/permissions.json':'e'*64})]:
   self.result=copy.deepcopy(original);mutate(self.result);self.save();self.assertFalse(self.qualified())
  self.result=original;self.save();self.capture['stagedPackHashes']['resource_packs/resources/manifest.json']='d'*64;self.capture_path.write_text(json.dumps(self.capture));self.assertFalse(self.qualified())
 def test_unsafe_staged_paths_and_an_alternate_probe_entry_point_cannot_qualify(self):
  original=copy.deepcopy(self.result)
  for mutate in [lambda r:r['stagedPackHashes'].update({'behavior_packs/../elsewhere':'e'*64}),lambda r:r.update(nativeProbePath='behavior_packs/other/scripts/main.js')]:
   self.result=copy.deepcopy(original);mutate(self.result);self.save();self.assertFalse(self.qualified())
 def test_checks_must_be_actual_boolean_true(self):
  self.result['receipt']['checks']['nativeCatalogPartialDeliveryRecovery']='true';self.save();self.assertFalse(self.qualified())
 def test_only_three_exact_generated_gate_modules_can_be_excluded_and_every_generator_remains_bound(self):
  original=copy.deepcopy(self.result)
  self.result['excludedGeneratedGates'].append(module.PREFIX+'src/core/engine.ts');self.save();self.assertFalse(self.qualified())
  self.result=copy.deepcopy(original);self.result['inputs'].pop(module.PREFIX+'tools/generate_bank_setup.py');self.save();self.assertFalse(self.qualified())
  self.result=copy.deepcopy(original);self.save()
  for name in module.GENERATED_GATES:
   output=self.root/name;output.parent.mkdir(parents=True,exist_ok=True);output.write_text('generated fixture constant changes only')
  self.assertTrue(self.qualified(),'Independently regenerated gates cannot create a certificate dependency cycle')
  (self.root/module.PREFIX/'tools/packaging/auction_qualification.py').write_text('changed generator semantics');self.assertFalse(self.qualified())
 def test_capture_observations_and_new_stopped_restore_observations_keep_their_actual_execution_ownership(self):
  self.result['receipt']['checks']={'nativeCatalogStoppedReplay':True};self.save();self.assertTrue(self.qualified())
  self.result['receipt']['checks']={};self.save();self.assertFalse(self.qualified(),'A capture cannot claim a later process restore')
  self.result['receipt']['checks']={'nativeCatalogStoppedReplay':True};self.save();self.capture['receipt']['checks'].pop('nativeSixComponentPackCheckout');self.capture_path.write_text(json.dumps(self.capture));self.assertFalse(self.qualified())
 def test_a_single_arena_case_cannot_qualify_all_five_formats(self):
  self.capture['receipt']['checks']={'nativeArenaFormatCasePassed':True,'nativeStoppedPairedCapture':True};self.capture_path.write_text(json.dumps(self.capture))
  self.result['receipt']['checks']={'nativePracticeStoppedReturnRecovery':True};self.save();self.assertFalse(self.qualified('practice'))
 def test_height_requires_independent_fault_capture_and_exact_stopped_recovery(self):
  original=copy.deepcopy(self.capture)
  self.capture.pop('nativeHeightFaultResult');self.capture_path.write_text(json.dumps(self.capture));self.assertFalse(self.qualified('arenaHeight'))
  self.capture=original;self.capture_path.write_text(json.dumps(self.capture));self.assertTrue(self.qualified('arenaHeight'))
  cold=json.loads(self.fault_restore_path.read_text());cold['receipt']['checks']['nativeArenaMoveHeldStoppedRecovery']=False;self.fault_restore_path.write_text(json.dumps(cold))
  self.capture['nativeHeightFaultRestoreResultSha256']=module.sha(self.fault_restore_path);self.capture_path.write_text(json.dumps(self.capture));self.assertFalse(self.qualified('arenaHeight'))
 def test_height_malformed_fault_checks_close_the_gate_without_crashing(self):
  cold=json.loads(self.fault_restore_path.read_text());cold['receipt']['checks']=[];self.fault_restore_path.write_text(json.dumps(cold));self.capture['nativeHeightFaultRestoreResultSha256']=module.sha(self.fault_restore_path);self.capture_path.write_text(json.dumps(self.capture));self.assertFalse(self.qualified('arenaHeight'))
 def test_height_rejects_a_fault_receipt_tampered_after_binding(self):
  self.fault_path.write_text(self.fault_path.read_text()+' ');self.assertFalse(self.qualified('arenaHeight'))
 def test_malformed_results_close_gates_without_crashing_packaging(self):
  original=copy.deepcopy(self.result)
  for value in [[],None,{**original,'imagePinned':[]},{**original,'receipt':{**original['receipt'],'checks':[]}},{**original,'inputs':{'broken':None}}]:
   self.result=value;self.save();self.assertFalse(self.qualified())
 def test_packaging_rejects_a_hand_edited_runtime_true_flag_or_a_stale_generated_report(self):
  value={'version':1,'engine':'1.26.60.6','clientQualified':False,'features':{scope:{'qualified':False,'reason':'Unproven'} for scope in module.SCOPES}}
  runtime_path=self.economy/'src/runtime/competitive_qualification.ts';runtime_path.parent.mkdir(parents=True,exist_ok=True);runtime_path.write_text(module.runtime(value))
  report=self.economy/'generated/competitive-native-qualification.json';report.parent.mkdir(parents=True,exist_ok=True);report.write_text(json.dumps(value))
  with patch.object(module,'report',return_value=value):
   self.assertEqual(module.check(self.economy),value)
   runtime_path.write_text(module.runtime(value).replace('return false','return true',1))
   with self.assertRaisesRegex(ValueError,'Generated competitive gates'):module.check(self.economy)
   runtime_path.write_text(module.runtime(value));changed=copy.deepcopy(value);changed['features']['catalog']['qualified']=True;report.write_text(json.dumps(changed))
   with self.assertRaisesRegex(ValueError,'Generated competitive gates'):module.check(self.economy)
if __name__=='__main__':unittest.main()
