"""Regression for review finding #7: bundles rename and alias form builders. Run: python3 -B menu_coverage_test.py"""
import subprocess
import unittest
from pathlib import Path
import menu_coverage as mc

HERE = Path(__file__).resolve().parent
# Exact Economy scripts/main.js audited in A1, retained in the c89af08 checkpoint.
A1_BUNDLE_BLOB = 'e0c0cfc9e70ad2a0a60ef686d56a9a91f32799d1'


class MenuCoverageTest(unittest.TestCase):
    def test_renamed_and_aliased_builders_are_counted(self):
        text = ("import {ActionFormData as AF, ModalFormData} from '@minecraft/server-ui';\n"
                "new ActionFormData(); new ActionFormData2(); new MessageFormData14(); new AF(); new ModalFormData();\n"
                "showMenu(p,{}); showMenu2(p,{}); buildConfirm3({});")
        self.assertEqual(sorted(mc.direct_constructors(text)), ['ActionFormData', 'ActionFormData', 'ActionFormData', 'MessageFormData', 'ModalFormData'])
        self.assertEqual(len(mc.HELPER.findall(text)), 3)

    def test_all_selected_player_routes_use_the_shared_action_and_confirm_helpers(self):
        economy_ops = {'admin_recovery_tools.ts','admin_ui.ts','arena_height_move_ui.ts','arena_setup_ui.ts','bank_setup.ts',
                       'civic_placement_ui.ts','civic_setup.ts','competition_setup.ts','gazebo_host_setup.ts','map_setup_ui.ts',
                       'staff_reserve_setup.ts','storage_builder.ts','storefront_setup.ts'}
        exceptions = {'economy/src/gameplay/'+name for name in economy_ops} | {
            'compatibility/vendor/landclaim/scripts/ui-admin.js','compatibility/vendor/stalkers/scripts/config.js',
            'server_milestones/server_milestones_bp/scripts/main.js'}
        direct={row['file'] for row in mc.scan(mc.SOURCE/'server-addons') if row['directMenus']}
        self.assertEqual(direct-exceptions,set(), 'New player-facing direct form constructor')
        import json
        uuid=json.loads((mc.SOURCE/'server-addons/server_milestones/server_milestones_bp/manifest.json').read_text())['header']['uuid']
        for manifest in (mc.SOURCE.parent/'packages/selected/behavior_packs').glob('*/manifest.json'):
            self.assertNotIn(uuid,manifest.read_text(),'Standalone Milestones now needs its own player-menu review')

    def test_released_economy_bundle_matches_the_a1_audit(self):
        # A1 (FINDINGS.md, pack index) counted 174 form construction sites in Economy BP.
        bundle = subprocess.check_output(['git', 'cat-file', 'blob', A1_BUNDLE_BLOB], cwd=HERE, text=True)
        found = mc.direct_constructors(bundle)
        self.assertEqual(len(found), 174)


if __name__ == '__main__':
    unittest.main()
