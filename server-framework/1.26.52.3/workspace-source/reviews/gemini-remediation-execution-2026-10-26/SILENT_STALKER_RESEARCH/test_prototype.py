import copy
import hashlib
import json
from pathlib import Path
import unittest
import io
import zipfile
import build_prototype as build
class PrototypeTests(unittest.TestCase):
    def setUp(self):self.source=json.loads((build.BASE/'mojang-player-v1.26.50.4.json').read_text())
    def test_exact_pinned_source(self):self.assertEqual(hashlib.sha256((build.BASE/'mojang-player-v1.26.50.4.json').read_bytes()).hexdigest(),build.PIN)
    def test_untouched_vanilla_fields_and_input_immutability(self):
        original=copy.deepcopy(self.source);candidate=build.generate(self.source);self.assertEqual(self.source,original)
        entity=candidate['minecraft:entity'];del entity['component_groups'][build.GROUP];del entity['component_groups'][build.NORMAL];del entity['events'][build.ON];del entity['events'][build.OFF]
        self.assertEqual(candidate,original)
    def test_only_movement_controls_added_and_off_removes_only_owned_group(self):
        entity=build.generate(self.source)['minecraft:entity'];group=entity['component_groups'][build.GROUP]
        self.assertEqual(set(group),{'minecraft:game_event_movement_tracking','minecraft:movement_sound_distance_offset'})
        self.assertEqual(group['minecraft:game_event_movement_tracking'],{'emit_move':False,'emit_swim':False,'emit_flap':False})
        self.assertEqual(entity['events'][build.OFF],{'sequence':[{'remove':{'component_groups':[build.GROUP]}},{'add':{'component_groups':[build.NORMAL]}}]})
        self.assertEqual(entity['events'][build.ON],{'sequence':[{'remove':{'component_groups':[build.NORMAL]}},{'add':{'component_groups':[build.GROUP]}}]})
    def test_off_explicitly_restores_native_defaults(self):
        group=build.generate(self.source)['minecraft:entity']['component_groups'][build.NORMAL]
        self.assertEqual(group['minecraft:game_event_movement_tracking'],{'emit_move':True,'emit_swim':True,'emit_flap':False})
        self.assertEqual(group['minecraft:movement_sound_distance_offset'],{'value':1})
    def test_conflicting_player_or_namespace_rejected(self):
        for kind in ['player','group','on','off']:
            source=copy.deepcopy(self.source);entity=source['minecraft:entity']
            if kind=='player':entity['description']['identifier']='minecraft:zombie'
            elif kind=='group':entity['component_groups'][build.GROUP]={}
            else:entity['events'][build.ON if kind=='on' else build.OFF]={}
            with self.assertRaises(ValueError):build.generate(source)
    def test_separate_pack_is_reproducible_disabled_by_default_and_has_no_scripts_or_economy_uuid(self):
        data=build.test_pack(self.source);self.assertEqual(data,build.test_pack(self.source))
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            self.assertEqual(set(archive.namelist()),{'manifest.json','entities/player.json'})
            manifest=json.loads(archive.read('manifest.json'));self.assertIn('TEST ONLY',manifest['header']['name'])
            self.assertNotEqual(manifest['header']['uuid'],'0b5d4c36-7f8a-4e9d-1c23-4a5b6c7d8e9f')
            entity=json.loads(archive.read('entities/player.json'))['minecraft:entity']
            self.assertNotIn(build.GROUP,entity['components'])
            self.assertEqual(entity['events'][build.OFF],{'sequence':[{'remove':{'component_groups':[build.GROUP]}},{'add':{'component_groups':[build.NORMAL]}}]})
if __name__=='__main__':unittest.main()
