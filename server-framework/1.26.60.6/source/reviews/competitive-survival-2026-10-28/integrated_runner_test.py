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
  for value in [0,5,126,True,75.5,'75']:
   with self.subTest(value=value),self.assertRaises(AssertionError):runner.run_seconds('arena',{**grant,'scopeRunSecondsIncludingShutdown':{'arena':value}})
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
 def test_generated_exclusions_match_the_qualification_verifier_exactly(self):
  path=HERE.parents[1]/'server-addons/economy/tools/generate_competitive_qualification.py';spec=importlib.util.spec_from_file_location('integrated_qualification_policy',path);policy=importlib.util.module_from_spec(spec);spec.loader.exec_module(policy)
  self.assertEqual(runner.GATES,policy.GENERATED_GATES)
if __name__=='__main__':unittest.main()
