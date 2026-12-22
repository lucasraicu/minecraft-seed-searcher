import importlib.util
import shutil
import tempfile
import unittest
from pathlib import Path

BASE=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('labels',BASE/'tools/menu_label_boundary.py')
boundary=importlib.util.module_from_spec(spec)
spec.loader.exec_module(boundary)

class MenuLabelBoundary(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.path=self.root/boundary.PATH
        self.path.parent.mkdir(parents=True)
        shutil.copy(BASE/boundary.PATH,self.path)
        for name in boundary.CONSUMERS:
            shutil.copy(BASE/'src/gameplay'/name,self.root/'src/gameplay'/name)

    def test_safe_copy_edit(self):
        self.path.write_text(self.path.read_text().replace('Deposit diamonds','Bank diamonds'))
        self.assertEqual(boundary.validate(self.root)['deposit'],'Bank diamonds')

    def test_executable_source_duplicate_keys_and_hidden_text(self):
        original=self.path.read_text()
        for value in [original+'world.getPlayers();',original.replace('"Deposit diamonds"','service.withdraw()'),
                      original.replace('"deposit":','"deposit":"duplicate","deposit":'),
                      original.replace('Deposit diamonds','Deposit§r'),original.replace('Open a stall','Open\u200ba stall')]:
            self.path.write_text(value)
            with self.assertRaises(ValueError):boundary.validate(self.root)

    def test_data_cannot_be_an_action_id_or_new_import(self):
        consumer=self.root/'src/gameplay/teller_ui.ts'
        original=consumer.read_text()
        consumer.write_text(original.replace('label: menuLabels.deposit','id: menuLabels.deposit'))
        with self.assertRaises(ValueError):boundary.validate(self.root)
        consumer.write_text(original)
        (consumer.parent/'unreviewed.ts').write_text("import {menuLabels as options} from './ui/menu_labels.js';")
        with self.assertRaises(ValueError):boundary.validate(self.root)

if __name__=='__main__':
    unittest.main()
