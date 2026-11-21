import copy
import json
from pathlib import Path
import tempfile
import unittest
import native_study as study

class NativeStudyTests(unittest.TestCase):
    def fixture(self):
        request=study.generate_balanced_schedule()[4]
        q=json.loads((study.ROOT/'reviews/storage-performance-campaign-2026-10-26/native/11101/cow16_native_result.json').read_text())['receipt']
        # Explicit validation fixture derived from historical protocol, never native evidence.
        q['config'].update(optimization_mask=request['candidate_mask'],profiling_mode='MINIMAL',run_kind='MAIN')
        q['series_id']=request['run_id'];q['bundle_sha256']='a'*64
        s=q['sample_stats']['16'];s['workflow_sample_counts']=dict.fromkeys(study.WORKFLOW_NAMES,5)
        s['intent_commit_ms']=[10]*55;s['final_commit_ms']=[20]*55
        return q,request,{'bundle_sha256':'a'*64}

    def test_real_protocol_valid_and_does_not_require_performance_pass(self):
        q,r,m=self.fixture();self.assertEqual(study.validate(q,r,m),[])

    def test_identity_mismatches(self):
        for field,value in [('optimization_mask','11101'),('profiling_mode','DETAILED'),('populations',[256]),('run_kind','SMOKE')]:
            q,r,m=self.fixture();q['config'][field]=value
            self.assertTrue(study.validate(q,r,m))
        for field in ['series_id','bundle_sha256']:
            q,r,m=self.fixture();q[field]='wrong';self.assertTrue(study.validate(q,r,m))

    def test_errors_override_success(self):
        q,r,m=self.fixture();q['passed']=True;q['errors']=['corrupt escrow']
        self.assertTrue(study.validate(q,r,m))

    def test_samples_are_never_invented_or_coerced(self):
        for field in ['notification_ms','tick_deltas','intent_commit_ms','final_commit_ms','full_transaction_ms']:
            q,r,m=self.fixture();del q['sample_stats']['16'][field];self.assertTrue(study.validate(q,r,m))
        for value in [True,float('nan'),-1,'1']:
            q,r,m=self.fixture();q['sample_stats']['16']['full_transaction_ms'][0]=value
            self.assertTrue(study.validate(q,r,m))

    def test_false_checks_and_workflow_counts_fail(self):
        q,r,m=self.fixture();q['checks']['dual_root_gc_verified']=False
        self.assertTrue(study.validate(q,r,m))
        q,r,m=self.fixture();q['sample_stats']['16']['workflow_sample_counts']['deposit']=4
        self.assertTrue(study.validate(q,r,m))

    def test_default_legacy_runner_cannot_fabricate_a_result(self):
        from campaign_runner import CampaignRunner
        with tempfile.TemporaryDirectory() as path:
            runner=CampaignRunner(Path(path),Path(path)/'budget.json')
            with self.assertRaisesRegex(RuntimeError,'No native adapter'):runner.execute_next_run()

    def test_immutable_output(self):
        with tempfile.TemporaryDirectory() as path:
            out=Path(path)/'result.json';study.write_new(out,{'one':1})
            with self.assertRaises(FileExistsError):study.write_new(out,{'one':2})

    def test_collector_revalidates_raw_evidence_and_preserves_failed_gate(self):
        # Copy just validated protocol fixtures into temp; never call native dispatch.
        from unittest.mock import patch
        q,r,m=self.fixture()
        m['schedule']=[r]
        raw={'request':r,'receipt':q,'qualificationScriptSha256':m['bundle_sha256'],
             'baseLevelDatSha256':study.LEVEL_SHA,'image':{'id':study.IMAGE_SHA},'safety_errors':[]}
        with tempfile.TemporaryDirectory() as path:
            out=Path(path);d=out/r['run_id'];d.mkdir()
            (d/'result.json').write_text(json.dumps(raw))
            with patch.object(study,'verify',return_value=m),patch.object(study,'budget_state',return_value={'automated_used_sec':1500}):
                report=study.collect(out)
                self.assertTrue(report['runs'][0]['safe'])
                self.assertFalse(report['candidates'][r['candidate_mask']]['complete'])
                self.assertIsNone(report['fastest_tested'])
                raw['receipt']['bundle_sha256']='wrong'
                (d/'result.json').write_text(json.dumps(raw))
                report=study.collect(out)
                self.assertFalse(report['runs'][0]['safe'])
                self.assertIn('bundle_mismatch',report['runs'][0]['safety_errors'])

    def test_detailed_residual_is_validated_per_sample(self):
        q,r,m=self.fixture();r=copy.deepcopy(r);r['profile_mode']='DETAILED';q['config']['profiling_mode']='DETAILED'
        q['sample_stats']['16']['detailed_transactions']=[dict(sample_index=i,workflow=study.WORKFLOW_NAMES[i//5],
            full_transaction_ms=10,top_level_phases={'intent':3,'final':6},signed_residual_ms=1,
            inclusive_costs={'checksum':{'calls':1,'ms':2}})for i in range(55)]
        self.assertEqual(study.validate(q,r,m),[])
        q['sample_stats']['16']['detailed_transactions'][0]['signed_residual_ms']=0
        self.assertIn('phase_accounting_mismatch',study.validate(q,r,m))

    def test_focused_schedule_is_balanced_and_bounded(self):
        schedule=study.focused_schedule();self.assertEqual(len(schedule),20)
        self.assertEqual(len({r['run_id']for r in schedule}),20)
        for enabled in [False,True]:
            for pop in [16,64,256]:
                group=[r for r in schedule if r['run_kind']=='MAIN'and r['population']==pop and r['focused_optimization']==enabled]
                self.assertEqual([r['repeat_index']for r in group],[1,2,3])
        q,r,m=self.fixture();r['focused_optimization']=True;m['focused_study']=True
        self.assertIn('focused_variant_mismatch',study.validate(q,r,m))
        q['config']['focused_optimization']=True
        self.assertEqual(study.validate(q,r,m),[])

if __name__=='__main__':unittest.main()
