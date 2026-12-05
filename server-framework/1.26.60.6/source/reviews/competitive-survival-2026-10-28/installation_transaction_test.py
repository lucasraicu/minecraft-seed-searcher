"""The historical reviewed installer (19-pack proof, Bank Layout test container) is
retired for the Central Town 16-pack release. Its earlier mocked transaction tests
read packs from the old machine's /Users/lucasraicu/... server and errored on this
host before this change; the current transaction, rollback and restore coverage is
central_town_install_test.py. This test proves the retired entry point refuses
before any Docker call or file read.
"""
from pathlib import Path
import importlib.util,unittest
from unittest.mock import patch
OUT=Path(__file__).resolve().parent
def load():
 spec=importlib.util.spec_from_file_location('retired_transaction_under_test',OUT/'install_reviewed_candidate.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
class RetiredInstallation(unittest.TestCase):
 def test_refuses_before_docker_or_file_access(self):
  module=load();calls=[]
  module.run=lambda *args:calls.append(args)
  with patch.object(Path,'read_text',side_effect=AssertionError('no file read permitted')),patch.object(Path,'read_bytes',side_effect=AssertionError('no file read permitted')):
   with self.assertRaises(SystemExit) as refused:module.main()
  self.assertIn('central_town_install.py',str(refused.exception.code));self.assertEqual(calls,[])
if __name__=='__main__':unittest.main()
