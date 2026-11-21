from pathlib import Path
import importlib.util,json,hashlib,tempfile,unittest
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('ack',HERE/'prepare_arena_move_backup_ack.py');ack=importlib.util.module_from_spec(spec);spec.loader.exec_module(ack)
class BackupProofTests(unittest.TestCase):
 def fixture(self,root):
  for name in ['worlds','behavior_packs','resource_packs','config']:
   (root/name).mkdir();(root/name/'witness').write_text(name)
  (root/'server.properties').write_text('level-name=fixture\n')
  request={'version':1,'requestId':'arena_backup_fixture','previewSignature':'exact-preview','geometrySignature':'saved-geometry','worldSignature':'survey','expiresAt':200000}
  (root/'shutdown.log').write_text('[Scripting] [ARENA_MOVE_BACKUP_REQUEST]'+json.dumps(request)+'\nServer stopped\n')
  manifest={'status':'STOPPED_PAIRED_BACKUP','exitCode':0,'container':'fixture-container','resourcePacksIncluded':True,'files':[{'path':str(path.relative_to(root)),'sha256':hashlib.sha256(path.read_bytes()).hexdigest()} for path in sorted(root.rglob('*')) if path.is_file()]};(root/'paired_backup.json').write_text(json.dumps(manifest));return manifest
 def test_prepares_only_exact_hashed_request_without_running_a_server(self):
  with tempfile.TemporaryDirectory() as folder:
   root=Path(folder);self.fixture(root);result=ack.prepare(root,'fixture-container',100000);self.assertFalse(result['executed']);self.assertTrue(result['ack']['verified']);self.assertEqual(result['ack']['requestId'],'arena_backup_fixture');self.assertIn('economy:arena_move_backup_ack',result['consoleCommand'])
 def test_corruption_expiry_missing_pack_and_wrong_container_refuse_proof(self):
  for defect in ['corrupt','expired','resource','container']:
   with self.subTest(defect=defect),tempfile.TemporaryDirectory() as folder:
    root=Path(folder);manifest=self.fixture(root)
    if defect=='corrupt':(root/'worlds/witness').write_text('changed')
    if defect=='resource':manifest['resourcePacksIncluded']=False;(root/'paired_backup.json').write_text(json.dumps(manifest))
    with self.assertRaises((ValueError,FileNotFoundError)):ack.prepare(root,'wrong' if defect=='container' else 'fixture-container',300000 if defect=='expired' else 100000)
if __name__=='__main__':unittest.main()
