"""Offline runner policy checks. No Docker, native process or budget mutation."""
from pathlib import Path
import importlib.util,json,tempfile,unittest
from unittest.mock import patch
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('integrated_native_runner',HERE/'integrated_native.py');runner=importlib.util.module_from_spec(spec);spec.loader.exec_module(runner)
class IntegratedRunnerTests(unittest.TestCase):
 def test_actual_wall_allowance_is_scoped_and_bounded_before_any_execution(self):
  grant={'maximumRunSecondsIncludingShutdown':45,'scopeRunSecondsIncludingShutdown':{'arena':75}}
  self.assertEqual(runner.run_seconds('market',grant),45);self.assertEqual(runner.run_seconds('arena',grant),75)
  for value in [0,5,301,True,75.5,'75']:
   with self.subTest(value=value),self.assertRaises(AssertionError):runner.run_seconds('arena',{**grant,'scopeRunSecondsIncludingShutdown':{'arena':value}})
 def test_amended_slots_respect_the_pinned_harness_and_shutdown(self):
  harness=runner.load('timeout_test',runner.ROOT/'server-addons/economy/tools/bedrock/harness.py')
  harness.APPROVED_CAMPAIGN_ID='test'
  slots={'market':60,'policy':60,'shelf':125,'arena':160,'height':200,'bank':60}
  grant={'maximumRunSecondsIncludingShutdown':45,'scopeRunSecondsIncludingShutdown':slots}
  self.assertEqual(runner.config.bank_run_seconds('bank_setup_capture',grant),60)
  for scope,expected in [('market',55),('policy',55),('shelf',120),('arena',155),('height',175)]:
   limit=runner.run_seconds(scope,grant);timeout=runner.probe_timeout(limit)
   self.assertEqual(limit,slots[scope]);self.assertEqual(timeout,expected)
   harness.validate_run_timeout(timeout,'test',timeout)
  for scope,cap,timeout in [('market',135,95),('policy',120,80),('shelf',180,140),('arena',225,175),('height',240,175),('market',210,170),('policy',180,140),('shelf',255,175),('arena',300,175),('height',330,175)]:
   limit=runner.run_seconds(scope,{**grant,'scopeRunSecondsIncludingShutdown':{scope:cap}})
   self.assertEqual(runner.probe_timeout(limit,40),timeout)
   harness.validate_run_timeout(timeout,'test',timeout)
  self.assertEqual(runner.config.bank_run_seconds('bank_setup_capture',{'maximumRunSecondsIncludingShutdown':45}),45)
 def test_source_closure_rejects_stale_bundles_edits_and_extra_generated_exclusions(self):
  with tempfile.TemporaryDirectory() as temporary:
   root=Path(temporary);review=root/'source/reviews/competitive-survival-2026-10-28';review.mkdir(parents=True);phase='competitive_arena_ranked1v1_capture'
   script=review/(phase+'.js');script.write_text('native fixture executable');source=root/'source/engine.ts';source.write_text('authored engine fixture')
   manifest={'phase':phase,'bundleSha256':runner.sha(script),'excludedGeneratedGates':list(runner.GATES),'inputs':{'source/engine.ts':runner.sha(source)}};path=review/('SOURCE_'+phase+'.json');path.write_text(json.dumps(manifest))
   with patch.object(runner,'BASE',root),patch.object(runner,'OUT',review):
    self.assertEqual(runner.source_evidence(phase)[0],script)
    source.write_text('changed authored engine')
    with self.assertRaises(AssertionError):runner.source_evidence(phase)
    manifest['inputs']['source/engine.ts']=runner.sha(source);manifest['excludedGeneratedGates'].append('source/engine.ts');path.write_text(json.dumps(manifest))
    with self.assertRaises(AssertionError):runner.source_evidence(phase)
 def test_staged_land_archive_must_contain_current_production_modules(self):
  import zipfile
  with tempfile.TemporaryDirectory() as temp:
   directory=Path(temp);pack=directory/'land.mcaddon';vendor=runner.ROOT/'server-addons/compatibility/vendor/landclaim/scripts'
   required=['cache-placement.js','team-bases.js','database.js','departure-safety.js','protection-manager.js']
   for stale in (False,True):
    with zipfile.ZipFile(pack,'w') as z:
     for name in required:z.writestr('Land BP/scripts/'+name,b'old' if stale and name=='team-bases.js' else (vendor/name).read_bytes())
    if stale:
     with self.assertRaisesRegex(ValueError,'team-bases'):runner.check_land_archive(pack,vendor)
    else:runner.check_land_archive(pack,vendor)
 def test_generated_exclusions_match_the_qualification_verifier_exactly(self):
  path=HERE.parents[1]/'server-addons/economy/tools/generate_competitive_qualification.py';spec=importlib.util.spec_from_file_location('integrated_qualification_policy',path);policy=importlib.util.module_from_spec(spec);spec.loader.exec_module(policy)
  self.assertEqual(runner.GATES,policy.GENERATED_GATES)
if __name__=='__main__':unittest.main()
