"""Regression for review finding #7: bundles rename and alias form builders. Run: python3 -B menu_coverage_test.py"""
import glob, unittest
from pathlib import Path
import menu_coverage as mc

HERE = Path(__file__).resolve().parent
RELEASED = glob.glob(str(HERE.parent / 'competitive-survival-2026-10-28/release-stack/behavior_packs/pack_8f3b2a14*/scripts/main.js'))


class MenuCoverageTest(unittest.TestCase):
    def test_renamed_and_aliased_builders_are_counted(self):
        text = ("import {ActionFormData as AF, ModalFormData} from '@minecraft/server-ui';\n"
                "new ActionFormData(); new ActionFormData2(); new MessageFormData14(); new AF(); new ModalFormData();\n"
                "showMenu(p,{}); showMenu2(p,{}); buildConfirm3({});")
        self.assertEqual(sorted(mc.direct_constructors(text)), ['ActionFormData', 'ActionFormData', 'ActionFormData', 'MessageFormData', 'ModalFormData'])
        self.assertEqual(len(mc.HELPER.findall(text)), 3)

    @unittest.skipUnless(RELEASED, 'released Economy bundle not present')
    def test_released_economy_bundle_matches_the_a1_audit(self):
        # A1 (FINDINGS.md, pack index) counted 174 form construction sites in Economy BP.
        found = mc.direct_constructors(Path(RELEASED[0]).read_text())
        self.assertEqual(len(found), 174)


if __name__ == '__main__':
    unittest.main()
