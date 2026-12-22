"""Source-bound auction qualification: truthful evidence and stale-build rejection."""
import copy
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
BASE=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('auction_capability',BASE/'tools/packaging/auction_qualification.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class AuctionQualificationTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name).resolve()
        self.certificate=json.loads(module.CERT.read_text())
        for name in self.certificate['inputs']:
            destination=self.root/name;destination.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(module.ROOT/name,destination)
        self.patcher=patch.object(module,'ROOT',self.root);self.patcher.start()
    def tearDown(self):
        self.patcher.stop();self.tmp.cleanup()
    def test_exact_native_source_and_receipts_pass(self):
        module.verify(self.certificate)
    def test_unknown_image_profile_cannot_certify_even_a_passing_pair(self):
        certificate=copy.deepcopy(self.certificate)
        certificate.update(nativeProfile='unregistered-host',imageId='sha256:'+'0'*64)
        with self.assertRaisesRegex(ValueError,'Unregistered auction image'):
            module.verify(certificate)
    def test_changed_catalog_and_storage_fail(self):
        for suffix in ['/auction_calendar.ts','/storage.ts']:
            candidate=next(name for name in self.certificate['inputs'] if name.endswith(suffix))
            path=self.root/candidate;original=path.read_bytes();path.write_bytes(original+b'\n//changed\n')
            with self.assertRaisesRegex(ValueError,'Stale auction qualification'):module.verify(self.certificate)
            path.write_bytes(original)
    def test_tampered_receipt_fails_even_if_top_level_success_remains(self):
        path=self.root/self.certificate['nativeResult'];evidence=json.loads(path.read_text());evidence['receipt']['checks']['nativeFullInventoryClaimUnchanged']=False
        path.write_text(json.dumps(evidence));certificate=copy.deepcopy(self.certificate);certificate['inputs'][self.certificate['nativeResult']]=module.sha(path)
        with self.assertRaisesRegex(ValueError,'Missing native check'):module.verify(certificate)
    def test_partial_reward_set_cannot_enable_all_days(self):
        path=self.root/self.certificate['nativeResult'];evidence=json.loads(path.read_text());evidence['receipt']['rewards'].pop();path.write_text(json.dumps(evidence))
        certificate=copy.deepcopy(self.certificate);certificate['inputs'][certificate['nativeResult']]=module.sha(path)
        with self.assertRaisesRegex(ValueError,'Not all24'):module.verify(certificate)
    def test_restore_with_redelivery_is_not_qualified(self):
        path=self.root/self.certificate['restoreResult'];evidence=json.loads(path.read_text());evidence['receipt']['replayNativeWrites']=1;path.write_text(json.dumps(evidence))
        certificate=copy.deepcopy(self.certificate);certificate['inputs'][certificate['restoreResult']]=module.sha(path)
        with self.assertRaisesRegex(ValueError,'Stopped restore'):module.verify(certificate)
    def test_omitted_native_dependency_fails(self):
        certificate=copy.deepcopy(self.certificate);name=next(n for n in certificate['inputs'] if n.endswith('/engine.ts'));del certificate['inputs'][name]
        with self.assertRaisesRegex(ValueError,'dependency omitted'):module.verify(certificate)
    def test_runtime_and_certificate_must_match(self):
        addon=self.root/'server-addons/economy';(addon/'generated').mkdir(parents=True,exist_ok=True);(addon/'src/runtime').mkdir(parents=True,exist_ok=True)
        (addon/'generated/auction-native-qualification.json').write_text(json.dumps(self.certificate));runtime=addon/'src/runtime/auction_qualification.ts';runtime.write_text(module.runtime(self.certificate));module.check(addon)
        runtime.write_text(runtime.read_text()+'\n//unreviewed change\n')
        with self.assertRaisesRegex(ValueError,'runtime qualification differs'):module.check(addon)
    def test_rehashed_restore_from_another_snapshot_is_rejected(self):
        if 'restoreSourceManifest' not in self.certificate:self.skipTest('Historical certificate predates paired-source fields')
        path=self.root/self.certificate['restoreResult'];evidence=json.loads(path.read_text());evidence['restoredBackupPath']='unrelated-stopped-world';path.write_text(json.dumps(evidence))
        certificate=copy.deepcopy(self.certificate);certificate['inputs'][certificate['restoreResult']]=module.sha(path)
        with self.assertRaisesRegex(ValueError,'not paired'):module.verify(certificate)
    def test_rehashed_stopped_fault_proof_cannot_drop_uncertain_claim_check(self):
        if 'restoreSourceManifest' not in self.certificate:self.skipTest('Historical certificate predates paired-source fields')
        path=self.root/self.certificate['restoreResult'];evidence=json.loads(path.read_text());evidence['receipt']['nativePartialAndInterruptedStoppedReplayBlocked']=False;path.write_text(json.dumps(evidence))
        certificate=copy.deepcopy(self.certificate);certificate['inputs'][certificate['restoreResult']]=module.sha(path)
        with self.assertRaisesRegex(ValueError,'failure replay proof'):module.verify(certificate)
    def test_restore_source_engine_must_match_capture_and_current_files(self):
        if 'restoreSourceManifest' not in self.certificate:self.skipTest('Historical certificate predates paired-source fields')
        path=self.root/self.certificate['restoreSourceManifest'];evidence=json.loads(path.read_text());name=next(name for name in evidence['productionInputs'] if name.endswith('/engine.ts'));evidence['inputs'][name]='0'*64;path.write_text(json.dumps(evidence))
        certificate=copy.deepcopy(self.certificate);certificate['inputs'][certificate['restoreSourceManifest']]=module.sha(path)
        with self.assertRaisesRegex(ValueError,'Restore dependency|engine mismatch'):module.verify(certificate)
if __name__=='__main__':unittest.main()
