"""Tests for per-machine native profiles. Run: python3 -B runtime/native_profile_test.py"""
import json, os, struct, sys, tempfile, types, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import native_profile as np  # noqa: E402
sys.path.insert(0, str(np.NBT))
from nbt_codec import NBTReader, NBTWriter  # noqa: E402


class ProfileTree:
    """A throwaway version tree with a legacy profile and a portable one."""

    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.version = Path(self.tmp.name)
        (self.version / 'runtime/profiles').mkdir(parents=True)
        (self.version / 'runtime/portable').mkdir()
        (self.version / 'runtime/IMAGE.json').write_text(json.dumps({'name': 'legacy:1', 'id': 'sha256:' + 'a' * 64}))
        (self.version / 'runtime/portable/Dockerfile').write_text('FROM scratch\n')
        (self.version / 'runtime/portable/entrypoint.sh').write_text('#!/bin/sh\n')
        self.write('old', {'match': {'home': '/Users/old'}, 'image': {'source': 'runtime/IMAGE.json'}})
        self.write('new', {'match': {'home': '/Users/new'}, 'docker': {'bin': '/opt/docker/bin'},
                           'image': {'name': 'poc:new', 'id': None, 'recipeFiles': ['runtime/portable/Dockerfile', 'runtime/portable/entrypoint.sh'],
                                     'serverZipSha256': 'b' * 64, 'recipeSha256': None}})

    def write(self, pid, extra):
        profile = {'id': pid, 'scratchRoot': '~/scratch-' + pid, 'budgetFile': '~/scratch-' + pid + '/budget.json',
                   'fixtures': {'bankSetupLevelDat': '~/scratch-' + pid + '/level.dat'},
                   'campaigns': {'bankSetup': {'id': 'c-' + pid, 'approval': f'approval-{pid}.json'}}, **extra}
        (self.version / 'runtime/profiles' / f'{pid}.json').write_text(json.dumps(profile))

    def profiles(self):
        return np.load_profiles(self.version / 'runtime/profiles')


class NativeProfileTest(unittest.TestCase):
    def setUp(self):
        self.tree = ProfileTree()
        self.addCleanup(self.tree.tmp.cleanup)
        self.dir = self.tree.version / 'runtime/profiles'

    def test_selection_by_home_and_by_environment(self):
        self.assertEqual(np.active_profile(env={}, home='/Users/new', profiles_dir=self.dir)['id'], 'new')
        self.assertEqual(np.active_profile(env={'NATIVE_PROFILE': 'old'}, home='/Users/new', profiles_dir=self.dir)['id'], 'old')
        with self.assertRaises(np.ProfileError):
            np.active_profile(env={}, home='/Users/nobody', profiles_dir=self.dir)
        with self.assertRaises(np.ProfileError):
            np.active_profile(env={'NATIVE_PROFILE': 'missing'}, profiles_dir=self.dir)

    def test_paths_expand_per_machine(self):
        new = self.tree.profiles()['new']
        self.assertEqual(new['scratchRoot'], str(Path('~/scratch-new').expanduser()))
        self.assertTrue(new['fixtures']['bankSetupLevelDat'].endswith('scratch-new/level.dat'))

    def test_legacy_image_comes_from_image_json_unchanged(self):
        old = self.tree.profiles()['old']
        self.assertEqual(np.image_of(old, self.tree.version), {'name': 'legacy:1', 'id': 'sha256:' + 'a' * 64})

    def test_unbuilt_image_is_an_error_and_is_not_registered(self):
        with self.assertRaises(np.ProfileError):
            np.image_of(self.tree.profiles()['new'], self.tree.version)
        self.assertEqual(np.registered_image_ids(self.tree.version), {'sha256:' + 'a' * 64})

    def test_built_image_is_registered_only_while_its_recipe_is_unchanged(self):
        new = self.tree.profiles()['new']
        fingerprint = np.recipe_sha256(new, self.tree.version)
        self.tree.write('new', {**{k: v for k, v in json.loads((self.dir / 'new.json').read_text()).items() if k not in ('id',)},
                                'image': {**new['image'], 'id': 'sha256:' + 'c' * 64, 'recipeSha256': fingerprint}})
        self.assertIn('sha256:' + 'c' * 64, np.registered_image_ids(self.tree.version))
        (self.tree.version / 'runtime/portable/Dockerfile').write_text('FROM scratch\nRUN changed\n')
        self.assertNotIn('sha256:' + 'c' * 64, np.registered_image_ids(self.tree.version), 'edited recipe cannot vouch for an old image')

    def test_trees_without_profiles_fall_back_to_the_single_pin(self):
        with tempfile.TemporaryDirectory() as tmp:
            version = Path(tmp)
            (version / 'runtime').mkdir()
            (version / 'runtime/IMAGE.json').write_text(json.dumps({'name': 'x', 'id': 'sha256:' + 'd' * 64}))
            self.assertEqual(np.registered_image_ids(version), {'sha256:' + 'd' * 64})

    def test_apply_to_harness_sets_image_campaign_and_docker_path(self):
        new = self.tree.profiles()['new']
        new['image'].update(id='sha256:' + 'e' * 64)
        harness = types.SimpleNamespace()
        saved = os.environ.get('PATH', '')
        try:
            image = np.apply_to_harness(harness, new, {'campaignId': 'c-new', 'aggregateCeilingSeconds': 450}, self.tree.version)
            self.assertEqual(image['id'], 'sha256:' + 'e' * 64)
            self.assertEqual((harness.IMAGE_NAME, harness.EXPECTED_IMAGE_PREFIX), ('poc:new', 'e' * 64))
            self.assertEqual((harness.APPROVED_CAMPAIGN_ID, harness.APPROVED_CAMPAIGN_CAP_SEC), ('c-new', 450))
            self.assertTrue(os.environ['PATH'].startswith('/opt/docker/bin'))
        finally:
            os.environ['PATH'] = saved

    def test_fixture_world_becomes_creative_flat_with_beta_apis(self):
        body = NBTWriter().to_bytes('', {'LevelName': (8, 'Bedrock level'), 'Generator': (3, 1), 'GameType': (3, 0)})
        raw = struct.pack('<II', 10, len(body)) + body
        patched = np.patch_level_dat(raw, {'generator': 'flat', 'gameMode': 'creative', 'seed': 12345, 'spawn': [0, 4, 0], 'cheats': True, 'betaApis': True})
        self.assertEqual(struct.unpack('<I', patched[:4])[0], 10)
        self.assertEqual(struct.unpack('<I', patched[4:8])[0], len(patched) - 8)
        _, tags = NBTReader(patched[8:]).parse_root()
        self.assertEqual(tags['Generator'][1], 2)
        self.assertEqual(tags['GameType'][1], 1)
        self.assertEqual(tags['RandomSeed'][1], 12345)
        self.assertEqual((tags['SpawnX'][1], tags['SpawnY'][1], tags['SpawnZ'][1]), (0, 4, 0))
        self.assertEqual(tags['commandsEnabled'][1], 1)
        self.assertEqual(tags['experiments'][1]['gametest'][1], 1)
        self.assertEqual(tags['LevelName'][1], 'Bedrock level', 'other settings are kept')

    def test_fixture_players_join_as_operators_when_the_profile_says_so(self):
        body = NBTWriter().to_bytes('', {'playerPermissionsLevel': (3, 1), 'cheatsEnabled': (1, 0)})
        raw = struct.pack('<II', 10, len(body)) + body
        _, tags = NBTReader(np.patch_level_dat(raw, {'gameMode': 'creative', 'cheats': True, 'defaultPermission': 'operator'})[8:]).parse_root()
        self.assertEqual((tags['playerPermissionsLevel'][1], tags['cheatsEnabled'][1]), (2, 1))
        self.assertEqual((tags['ForceGameType'][1], tags['dodaylightcycle'][1], tags['keepinventory'][1]), (1, 0, 1))

    def test_real_profiles_in_this_repo_are_valid(self):
        profiles = np.load_profiles()
        self.assertIn('operator-legacy', profiles)
        legacy = profiles['operator-legacy']
        self.assertEqual(np.image_of(legacy)['id'], json.loads(np.LEGACY_IMAGE.read_text())['id'])
        self.assertEqual(np.campaign(legacy)[0], 'competitive-survival-2026-10-28')
        self.assertEqual(legacy['scratchRoot'], '/example/operator-legacy/Downloads/minecraft-all-systems-qualification-20261025',
                         'legacy paths are exactly what the runner used to hard-code')
        for profile in profiles.values():
            self.assertTrue(np.campaign(profile)[1].is_file(), f"{profile['id']} approval file exists")


class FakeHarness:
    """Stands in for harness.py: no Docker. `mode` picks the outcome."""
    IMAGE_NAME = EXPECTED_IMAGE_PREFIX = APPROVED_CAMPAIGN_ID = None
    APPROVED_CAMPAIGN_CAP_SEC = None

    def __init__(self, mode='pass', image_ok=True):
        self.mode, self.image_ok, self.runs, self.collected_from = mode, image_ok, 0, None
        self.ledger = {'runs': []}

    def load_budget(self, budget_file):
        return self.ledger

    class GlobalBDSLock:
        def __enter__(self): return self
        def __exit__(self, *a): return False

    def setup_staging(self, folder, probe, bank): pass
    def inspect_docker_image(self, name, prefix):
        if not self.image_ok: raise RuntimeError('Docker image inspect failed')
    def check_budget_available(self, *a, **k): pass
    def validate_disposable_root(self, path):
        Path(path).mkdir(parents=True); return Path(path)
    def run_bds_harness(self, folder, bank, timeout, probe, **kw):
        self.runs += 1
        if self.mode == 'crash': raise RuntimeError('container launch failed')
        if self.mode == 'charge-then-crash':
            # The real harness charges in a finally, then the exception propagates.
            self.ledger['runs'].append({'charged_sec': 12.34, 'campaign_id': kw['campaign_id']})
            raise RuntimeError('receipt processing failed')
        kw['artifact_collector']('bds-econ-test-fixture')
        return {'status': 'PASS', 'errors': [], 'budget': {'charged_sec': 21.5}}


class FakeBackup:
    """Stands in for stopped_native_backup.collect: writes the stopped world's level.dat."""
    def __init__(self): self.calls = []
    def collect(self, container, folder):
        self.calls.append((container, folder))
        level = Path(folder) / 'worlds/Bedrock level/level.dat'
        level.parent.mkdir(parents=True)
        body = NBTWriter().to_bytes('', {'LevelName': (8, 'Bedrock level'), 'Generator': (3, 1)})
        level.write_bytes(struct.pack('<II', 10, len(body)) + body)


class BootstrapFixtureTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.approval = root / 'approval.json'
        self.approval.write_text(json.dumps({'approved': True, 'campaignId': 'c-test', 'aggregateCeilingSeconds': 450, 'maximumRuns': 10,
                                             'maximumRunSecondsIncludingShutdown': 45, 'maximumAdditionalChargedSeconds': 450,
                                             'cleanupReserveSeconds': 140, 'usedRuns': 0, 'chargedSeconds': 0, 'attempts': []}))
        path = root / 'test.json'
        path.write_text('{}')
        self.profile = {'id': 'test', '_path': str(path), 'docker': {'bin': None},
                        'image': {'name': 'poc:test', 'id': 'sha256:' + 'f' * 64},
                        'scratchRoot': str(root / 'scratch'), 'budgetFile': str(root / 'scratch/budget.json'),
                        'fixtures': {'bankSetupLevelDat': str(root / 'fixtures/level.dat'),
                                     'world': {'generator': 'flat', 'gameMode': 'creative', 'seed': 12345, 'spawn': [0, 4, 0]}},
                        'campaigns': {'bankSetup': {'id': 'c-test', 'approval': str(self.approval)}}}
        self.saved = []
        self._orig_save, np._save_profile = np._save_profile, lambda p: self.saved.append(dict(p['fixtures']))
        self.addCleanup(lambda: setattr(np, '_save_profile', self._orig_save))

    def ledger(self):
        return json.loads(self.approval.read_text())

    def test_world_is_collected_from_the_stopped_server_and_recorded(self):
        harness, backup = FakeHarness(), FakeBackup()
        out = np.bootstrap_fixture(self.profile, harness=harness, backup=backup)
        self.assertEqual(backup.calls[0][0], 'bds-econ-test-fixture', 'the stopped-backup helper collects the world')
        _, tags = NBTReader(Path(out['levelDat']).read_bytes()[8:]).parse_root()
        self.assertEqual((tags['Generator'][1], tags['GameType'][1]), (2, 1), 'creative flat')
        ledger = self.ledger()
        self.assertEqual((ledger['usedRuns'], ledger['chargedSeconds']), (1, 21.5))
        self.assertEqual(ledger['attempts'][0]['status'], 'PASS')
        self.assertEqual(self.saved[-1]['bankSetupLevelDatSha256'], out['sha256'])

    def test_a_missing_or_wrong_image_reserves_no_run(self):
        with self.assertRaises(RuntimeError):
            np.bootstrap_fixture(self.profile, harness=FakeHarness(image_ok=False), backup=FakeBackup())
        self.assertEqual((self.ledger()['usedRuns'], self.ledger()['attempts']), (0, []))

    def test_a_harness_crash_is_still_recorded(self):
        harness = FakeHarness(mode='crash')
        with self.assertRaises(RuntimeError):
            np.bootstrap_fixture(self.profile, harness=harness, backup=FakeBackup())
        ledger = self.ledger()
        self.assertEqual(ledger['usedRuns'], 1)
        self.assertEqual(ledger['attempts'][0]['status'], 'ERROR')
        self.assertIn('container launch failed', ledger['attempts'][0]['errors'][0])

    def test_a_crash_after_the_harness_charged_records_the_same_charge(self):
        harness = FakeHarness(mode='charge-then-crash')
        with self.assertRaises(RuntimeError):
            np.bootstrap_fixture(self.profile, harness=harness, backup=FakeBackup())
        ledger = self.ledger()
        self.assertEqual(ledger['attempts'][0]['chargedSeconds'], 12.34, 'attempt matches the harness ledger')
        self.assertEqual(ledger['chargedSeconds'], 12.34, 'campaign total includes it')

    def test_unapproved_campaign_never_touches_docker(self):
        grant = self.ledger(); grant['approved'] = False; self.approval.write_text(json.dumps(grant))
        harness = FakeHarness()
        with self.assertRaises(np.ProfileError):
            np.bootstrap_fixture(self.profile, harness=harness, backup=FakeBackup())
        self.assertEqual(harness.runs, 0)


if __name__ == '__main__':
    unittest.main()
