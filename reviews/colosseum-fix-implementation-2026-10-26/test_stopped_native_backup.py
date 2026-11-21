import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import stopped_native_backup as backup

class StoppedBackupTests(unittest.TestCase):
    def make(self,root):
        (root/'worlds').mkdir();(root/'worlds/level.dat').write_bytes(b'saved world')
        metadata={'status':'STOPPED_PAIRED_BACKUP','exitCode':0,'files':[{'path':'worlds/level.dat','sha256':hashlib.sha256(b'saved world').hexdigest()}]}
        (root/'paired_backup.json').write_text(json.dumps(metadata));return metadata
    def test_changed_world_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);self.make(root);backup.verify_backup(root)
            (root/'worlds/level.dat').write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError,'hash mismatch'):backup.verify_backup(root)
    def test_added_or_unrecorded_pack_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);self.make(root);(root/'unexpected_pack.js').write_text('changed pack')
            with self.assertRaisesRegex(ValueError,'Unrecorded'):backup.verify_backup(root)
    def test_path_escape_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);metadata=self.make(root);metadata['files'][0]['path']='../outside'
            (root/'paired_backup.json').write_text(json.dumps(metadata))
            with self.assertRaisesRegex(ValueError,'Invalid backup'):backup.verify_backup(root)
    def test_unclean_stop_never_copies_world(self):
        with tempfile.TemporaryDirectory() as folder:
            commands=[]
            def fake(args,input=None):
                commands.append(args)
                if args[1:3]==['inspect','-f']:return 'economy-probe'
                if args[1]=='inspect':return json.dumps([{'State':{'Running':False,'ExitCode':137}}])
                return ''
            with patch.object(backup,'command',fake):
                with self.assertRaisesRegex(RuntimeError,'stop cleanly'):backup.collect('bds-econ-test-owned',Path(folder)/'backup')
            self.assertFalse(any(args[1]=='cp' for args in commands))
    def paired(self,root):
        for name in ['worlds','behavior_packs','resource_packs','config']:
            (root/name).mkdir(parents=True);(root/name/'snapshot.dat').write_bytes(name.encode())
        (root/'server.properties').write_text('approved snapshot')
        metadata={'status':'STOPPED_PAIRED_BACKUP','exitCode':0,'resourcePacksIncluded':True,
                  'files':[{'path':str(p.relative_to(root)),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in root.rglob('*') if p.is_file()]}
        (root/'paired_backup.json').write_text(json.dumps(metadata));return metadata
    def test_duplicate_records_are_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);metadata=self.make(root);metadata['files'].append(metadata['files'][0]);(root/'paired_backup.json').write_text(json.dumps(metadata))
            with self.assertRaisesRegex(ValueError,'Duplicate'):backup.verify_backup(root)
    def test_paired_restore_replaces_stale_packs_and_copies_resource_packs_and_config(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);source=root/'snapshot';source.mkdir();self.paired(source)
            target=root/'restore';target.mkdir();(target/'.economy_harness_disposable').write_text('owned')
            (target/'behavior_packs').mkdir();(target/'behavior_packs/stale.js').write_text('must not survive')
            backup.restore_files(source,target)
            self.assertFalse((target/'behavior_packs/stale.js').exists())
            for name in ['worlds','behavior_packs','resource_packs','config']:
                self.assertEqual((target/name/'snapshot.dat').read_bytes(),name.encode())
            self.assertEqual((target/'server.properties').read_text(),'approved snapshot')
    def test_unmarked_destination_is_rejected_without_changing_files(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);source=root/'snapshot';source.mkdir();self.paired(source);target=root/'restore';target.mkdir();(target/'keep').write_text('untouched')
            with self.assertRaisesRegex(ValueError,'marked disposable'):backup.restore_files(source,target)
            self.assertEqual((target/'keep').read_text(),'untouched')
    def test_missing_resource_root_cannot_claim_a_paired_backup(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);metadata=self.make(root);metadata['resourcePacksIncluded']=True;(root/'paired_backup.json').write_text(json.dumps(metadata))
            with self.assertRaisesRegex(ValueError,'root is missing'):backup.verify_backup(root)
    def test_symlinked_properties_target_cannot_escape_the_disposable_root(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);source=root/'snapshot';source.mkdir();self.paired(source)
            target=root/'restore';target.mkdir();(target/'.economy_harness_disposable').write_text('owned')
            outside=root/'outside.properties';outside.write_text('untouched');(target/'server.properties').symlink_to(outside)
            with self.assertRaisesRegex(ValueError,'properties target'):backup.restore_files(source,target)
            self.assertEqual(outside.read_text(),'untouched')
if __name__=='__main__':unittest.main()
