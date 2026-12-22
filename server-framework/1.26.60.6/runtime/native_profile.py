"""Per-machine native test profiles (Docker image, scratch, budget, fixture world).

Each machine that runs native BDS tests has a profile in runtime/profiles/<id>.json,
committed with the repo. Scratch data, budget ledgers and fixture worlds stay on that
machine. Every native result records which profile and image produced it, and the
evidence gates accept results from any registered profile whose image is still built
from its recorded recipe. This replaces one hard-coded image and one machine's paths.

The legacy profile (legacy-user) keeps its original behaviour: its image comes from
runtime/IMAGE.json, which past results hash as an input and must not change.

CLI (run from anywhere):
  python3 runtime/native_profile.py show                 # active profile, resolved paths
  python3 runtime/native_profile.py build-image          # Docker: build + record image id
  python3 runtime/native_profile.py bootstrap-fixture    # Docker + 1 budgeted run: flat world
Profile selection: $NATIVE_PROFILE, else the profile whose match.home is this $HOME.
"""
from __future__ import annotations
import argparse, datetime, hashlib, json, os, shutil, struct, subprocess, sys, tempfile, urllib.request, uuid, zipfile
from pathlib import Path

VERSION = Path(__file__).resolve().parents[1]          # server-framework/1.26.60.6
PROFILES = VERSION / 'runtime/profiles'
LEGACY_IMAGE = VERSION / 'runtime/IMAGE.json'
DOWNLOAD_LOCK = VERSION / 'runtime/DOWNLOAD_LOCK.json'
HARNESS = VERSION / 'source/server-addons/economy/tools/bedrock/harness.py'
NBT = VERSION / 'source/server-addons/economy/tools/packaging'


class ProfileError(Exception):
    pass


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _expand(value):
    return str(Path(os.path.expanduser(value))) if isinstance(value, str) else value


def load_profiles(profiles_dir: Path = PROFILES) -> dict[str, dict]:
    profiles = {}
    if not profiles_dir.is_dir():
        return profiles
    for path in sorted(profiles_dir.glob('*.json')):
        profile = json.loads(path.read_text())
        if profile.get('id') != path.stem:
            raise ProfileError(f'{path.name}: id must match the file name')
        profile['_path'] = str(path)
        for key in ('scratchRoot', 'budgetFile'):
            profile[key] = _expand(profile.get(key))
        fixtures = profile.get('fixtures', {})
        for key, value in list(fixtures.items()):
            if key.endswith('LevelDat'):
                fixtures[key] = _expand(value)
        profiles[profile['id']] = profile
    return profiles


def active_profile(env=None, home: str | None = None, profiles_dir: Path = PROFILES) -> dict:
    env = os.environ if env is None else env
    profiles = load_profiles(profiles_dir)
    wanted = env.get('NATIVE_PROFILE')
    if wanted:
        if wanted not in profiles:
            raise ProfileError(f'NATIVE_PROFILE={wanted} has no runtime/profiles/{wanted}.json')
        return profiles[wanted]
    home = str(Path(home or Path.home()))
    matches = [p for p in profiles.values() if p.get('match', {}).get('home') == home]
    if len(matches) != 1:
        raise ProfileError(f'No single native profile matches HOME={home}; set NATIVE_PROFILE or add runtime/profiles/<id>.json')
    return matches[0]


def recipe_sha256(profile: dict, version: Path = VERSION) -> str:
    """Fingerprint of everything the image is built from: recipe files + server zip hash."""
    h = hashlib.sha256()
    for rel in profile['image'].get('recipeFiles', []):
        h.update(rel.encode() + b'\0' + (version / rel).read_bytes() + b'\0')
    h.update(str(profile['image'].get('serverZipSha256', '')).encode())
    return h.hexdigest()


def image_of(profile: dict, version: Path = VERSION) -> dict:
    """{'name', 'id'} the profile's runs must use. Raises if the image isn't built yet."""
    source = profile['image'].get('source')
    if source:
        image = json.loads((version / source).read_text())
        return {'name': image['name'], 'id': image['id']}
    if not profile['image'].get('id'):
        raise ProfileError(f"Profile {profile['id']} has no built image yet; run: python3 runtime/native_profile.py build-image")
    return {'name': profile['image']['name'], 'id': profile['image']['id']}


def registered_images(version: Path = VERSION, profiles_dir: Path | None = None) -> list[dict]:
    """Images whose native results the evidence gates may accept.

    Legacy images come from their committed IMAGE.json. Other profiles count only while
    their recorded recipe fingerprint still matches the recipe files in the repo, so an
    edited recipe can't silently vouch for an image built from the old one.
    """
    profiles_dir = profiles_dir or version / 'runtime/profiles'
    images = []
    if not profiles_dir.is_dir():
        # Older trees and test fixtures: the single legacy pin.
        if (version / 'runtime/IMAGE.json').is_file():
            image = json.loads((version / 'runtime/IMAGE.json').read_text())
            images.append({'profile': 'legacy', 'name': image['name'], 'id': image['id']})
        return images
    for profile in load_profiles(profiles_dir).values():
        try:
            image = image_of(profile, version)
        except (ProfileError, OSError, KeyError):
            continue
        if not profile['image'].get('source') and profile['image'].get('recipeSha256') != recipe_sha256(profile, version):
            continue
        images.append({'profile': profile['id'], **image})
    return images


def registered_image_ids(version: Path = VERSION, profiles_dir: Path | None = None) -> set[str]:
    return {image['id'] for image in registered_images(version, profiles_dir)}


def ensure_docker_on_path(profile: dict, env=None) -> None:
    env = os.environ if env is None else env
    docker_bin = profile.get('docker', {}).get('bin')
    if docker_bin and docker_bin not in env.get('PATH', '').split(os.pathsep):
        env['PATH'] = docker_bin + os.pathsep + env.get('PATH', '')


def campaign(profile: dict, key: str = 'bankSetup', version: Path = VERSION) -> tuple[str, Path]:
    entry = profile['campaigns'][key]
    return entry['id'], version / entry['approval']


def apply_to_harness(harness, profile: dict, grant: dict, version: Path = VERSION) -> dict:
    """Point a loaded harness module at this profile's image and campaign."""
    image = image_of(profile, version)
    ensure_docker_on_path(profile)
    harness.IMAGE_NAME = image['name']
    harness.EXPECTED_IMAGE_PREFIX = image['id'].removeprefix('sha256:')
    harness.APPROVED_CAMPAIGN_ID = grant['campaignId']
    harness.APPROVED_CAMPAIGN_CAP_SEC = grant['aggregateCeilingSeconds']
    return image


def _load_module(name: str, path: Path):
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _save_profile(profile: dict) -> None:
    path = Path(profile['_path'])
    stored = json.loads(path.read_text())
    stored['image'] = {**stored['image'], **{k: profile['image'][k] for k in ('id', 'recipeSha256', 'builtAt') if k in profile['image']}}
    stored['fixtures'] = {**stored['fixtures'], **{k: v for k, v in profile['fixtures'].items() if k.endswith('Sha256')}}
    path.write_text(json.dumps(stored, indent=2) + '\n')


def build_image(profile: dict) -> dict:
    """Build the profile's image from its recipe and record id + recipe fingerprint."""
    if profile['image'].get('source'):
        raise ProfileError('The legacy profile uses its existing image; nothing to build here')
    ensure_docker_on_path(profile)
    lock = json.loads(DOWNLOAD_LOCK.read_text())
    if lock['sha256'] != profile['image']['serverZipSha256']:
        raise ProfileError('DOWNLOAD_LOCK.json and the profile disagree on the server zip')
    cache = Path(profile['scratchRoot']) / 'cache' / f"bedrock-server-{lock['version']}.zip"
    if not cache.is_file() or _sha(cache.read_bytes()) != lock['sha256']:
        cache.parent.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(lock['url'] + lock.get('downloadQuery', ''), headers={'User-Agent': 'bds-test-image-builder'})
        with urllib.request.urlopen(request, timeout=300) as response:
            data = response.read()
        if _sha(data) != lock['sha256']:
            raise ProfileError('Downloaded server zip does not match DOWNLOAD_LOCK.json; nothing built')
        cache.write_bytes(data)
    with tempfile.TemporaryDirectory(prefix='bds-image-') as tmp:
        context = Path(tmp)
        for rel in profile['image']['recipeFiles']:
            shutil.copyfile(VERSION / rel, context / Path(rel).name)
        with zipfile.ZipFile(cache) as archive:
            for member in archive.infolist():
                target = (context / 'distribution' / member.filename).resolve()
                if not target.is_relative_to((context / 'distribution').resolve()):
                    raise ProfileError('Unsafe path in server zip')
            archive.extractall(context / 'distribution')
        fingerprint = recipe_sha256(profile)
        subprocess.run(['docker', 'build', '-t', profile['image']['name'],
                        '--label', f'native-profile={profile["id"]}', '--label', f'recipe-sha256={fingerprint}',
                        '--label', f'server-zip-sha256={lock["sha256"]}', str(context)], check=True)
    image_id = subprocess.check_output(['docker', 'image', 'inspect', '--format', '{{.Id}}', profile['image']['name']], text=True).strip()
    profile['image'].update(id=image_id, recipeSha256=fingerprint, builtAt=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'))
    _save_profile(profile)
    return {'name': profile['image']['name'], 'id': image_id, 'recipeSha256': fingerprint}


def patch_level_dat(raw: bytes, world: dict) -> bytes:
    """Apply the profile's world settings to a Bedrock level.dat (8-byte header + LE NBT)."""
    sys.path.insert(0, str(NBT))
    from nbt_codec import NBTReader, NBTWriter
    name, tags = NBTReader(raw[8:]).parse_root(strict_eof=False)
    spawn = world.get('spawn', [0, 4, 0])
    tags.update({
        'Generator': (3, 2 if world.get('generator') == 'flat' else 1),
        'GameType': (3, 1 if world.get('gameMode') == 'creative' else 0),
        'RandomSeed': (4, int(world.get('seed', 12345))),
        'SpawnX': (3, spawn[0]), 'SpawnY': (3, spawn[1]), 'SpawnZ': (3, spawn[2]),
        'commandsEnabled': (1, 1 if world.get('cheats', True) else 0),
        'cheatsEnabled': (1, 1 if world.get('cheats', True) else 0),
        # New players join with this permission (operator: 2, member: 1). A fresh BDS world
        # stores member, which overrides server.properties for the native test player.
        'playerPermissionsLevel': (3, {'visitor': 0, 'member': 1, 'operator': 2}[world.get('defaultPermission', 'member')]),
    })
    if world.get('gameMode') == 'creative':
        # Same stable test conditions as reviews/civic-creative-world-2026-10-28/create_world.py.
        tags.update({'ForceGameType': (1, 1), 'Time': (4, 6000), 'dodaylightcycle': (1, 0), 'doweathercycle': (1, 0),
                     'rainLevel': (5, 0.0), 'rainTime': (3, 0), 'lightningLevel': (5, 0.0), 'lightningTime': (3, 0),
                     'keepinventory': (1, 1)})
    if world.get('betaApis', True):
        experiments = tags.setdefault('experiments', (10, {}))[1]
        experiments.update({k: (1, 1) for k in ('gametest', 'experiments_ever_used', 'saved_with_toggled_experiments')})
    body = NBTWriter().to_bytes(name, tags)
    return raw[:4] + struct.pack('<I', len(body)) + body


def budget_runs(harness, budget_file: str) -> int:
    """How many charges the harness budget ledger holds right now."""
    return len(harness.load_budget(budget_file).get('runs', []))


def charged_since(harness, budget_file: str, before: int, campaign_id: str):
    """Seconds the harness charged to `campaign_id` after `before` ledger entries, or None.

    The harness charges its budget in a `finally` and may then raise; reading the ledger
    back keeps the campaign's attempt record in agreement with the harness charge.
    """
    runs = harness.load_budget(budget_file).get('runs', [])[before:]
    charged = [r['charged_sec'] for r in runs if r.get('campaign_id') == campaign_id]
    return round(sum(charged), 2) if charged else None


STOPPED_BACKUP = VERSION / 'source/reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py'
FIXTURE_WORLD = 'worlds/Bedrock level/level.dat'


def bootstrap_fixture(profile: dict, harness=None, backup=None) -> dict:
    """One short budgeted BDS boot that creates the profile's creative flat fixture world.

    Order matters (review findings #1, #2):
    - Every prerequisite (approval, budget, built and matching image) is checked before
      a run is reserved, so a setup problem never consumes a run.
    - The world is collected by the project's stopped-backup helper: it stops BDS
      cleanly through its console, then copies from the harness working directory
      /run/economy (not the image's /srv/bds).
    - The run and its outcome are recorded even if the harness raises.
    `harness` and `backup` are injectable for tests.
    """
    world = profile['fixtures'].get('world')
    if not world:
        raise ProfileError('Profile has no fixtures.world settings')
    campaign_id, approval_path = campaign(profile)
    grant = json.loads(approval_path.read_text())
    if not grant.get('approved') or grant.get('campaignId') != campaign_id:
        raise ProfileError(f'Campaign {campaign_id} is not approved; nothing run')
    if grant['usedRuns'] >= grant['maximumRuns'] or grant['chargedSeconds'] + grant['maximumRunSecondsIncludingShutdown'] > grant['maximumAdditionalChargedSeconds']:
        raise ProfileError('Campaign budget exhausted; nothing run')
    h = harness or _load_module('profile_harness', HARNESS)
    backup = backup or _load_module('profile_stopped_backup', STOPPED_BACKUP)
    image = apply_to_harness(h, profile, grant)
    h.inspect_docker_image(h.IMAGE_NAME, h.EXPECTED_IMAGE_PREFIX)   # raises before any run is reserved
    h.check_budget_available('automated', profile['budgetFile'], reserve_sec=grant['maximumRunSecondsIncludingShutdown'] + grant['cleanupReserveSeconds'], campaign_id=campaign_id)
    scratch = Path(profile['scratchRoot']); scratch.mkdir(parents=True, exist_ok=True)
    out = Path(profile['fixtures']['bankSetupLevelDat']); out.parent.mkdir(parents=True, exist_ok=True)
    original_setup = h.setup_staging

    def setup(folder, probe, bank=None):
        original_setup(folder, probe, None)
        props = folder / 'server.properties'
        lines = [l for l in props.read_text().splitlines() if not l.startswith(('gamemode=', 'level-type=', 'level-seed=', 'allow-cheats='))]
        props.write_text('\n'.join(lines + ['gamemode=creative', 'level-type=FLAT', f'level-seed={world.get("seed", 12345)}', 'allow-cheats=true']) + '\n')
    h.setup_staging = setup
    h.validate_receipt = lambda r: [] if r and r.get('status') == 'PASS' else ['Fixture boot did not report ready']
    probe = scratch / 'fixture_probe.js'
    probe.write_text("import {system} from '@minecraft/server';\n"
                     "system.runTimeout(()=>console.warn('[ECONOMY_RECEIPT]'+JSON.stringify({status:'PASS',probe:'native-profile-fixture'})),100);\n")
    stopped = scratch / ('fixture-world-' + uuid.uuid4().hex[:8])

    def collect(container):
        backup.collect(container, stopped)

    attempt = {'phase': 'bootstrap_fixture', 'status': 'ERROR', 'chargedSeconds': None, 'image': image['id']}
    result = None
    with h.GlobalBDSLock():
        before = budget_runs(h, profile['budgetFile'])
        grant['usedRuns'] += 1
        approval_path.write_text(json.dumps(grant, indent=2) + '\n')
        try:
            folder = h.validate_disposable_root(str(scratch / ('fixture-' + uuid.uuid4().hex[:8])))
            attempt['scratchPath'] = str(folder)
            result = h.run_bds_harness(folder, None, grant['maximumRunSecondsIncludingShutdown'] - 5, probe,
                                       budget_file=profile['budgetFile'], campaign_id=campaign_id,
                                       artifact_collector=collect, interactive_console=True)
            attempt['status'] = result['status']
            attempt['chargedSeconds'] = result['budget']['charged_sec']
            if result.get('errors'):
                attempt['errors'] = result['errors']
        except Exception as error:
            attempt['errors'] = [f'{type(error).__name__}: {error}']
            attempt['chargedSeconds'] = charged_since(h, profile['budgetFile'], before, campaign_id)
            raise
        finally:
            if attempt['chargedSeconds'] is not None:
                grant['chargedSeconds'] = round(grant['chargedSeconds'] + attempt['chargedSeconds'], 2)
            grant['attempts'].append(attempt)
            approval_path.write_text(json.dumps(grant, indent=2) + '\n')
    level = stopped / FIXTURE_WORLD
    if result['status'] != 'PASS' or not level.is_file():
        raise ProfileError(f"Fixture boot failed: {result.get('errors')}; collected world: {level.is_file()}")
    patched = patch_level_dat(level.read_bytes(), world)
    out.write_bytes(patched)
    profile['fixtures']['bankSetupLevelDatSha256'] = _sha(patched)
    _save_profile(profile)
    return {'levelDat': str(out), 'sha256': profile['fixtures']['bankSetupLevelDatSha256'], 'chargedSeconds': attempt['chargedSeconds']}


def repatch_fixture(profile: dict) -> dict:
    """Re-apply the profile's world settings to the existing fixture (no BDS run)."""
    out = Path(profile['fixtures']['bankSetupLevelDat'])
    if not out.is_file():
        raise ProfileError('No fixture yet; run bootstrap-fixture')
    patched = patch_level_dat(out.read_bytes(), profile['fixtures']['world'])
    out.write_bytes(patched)
    profile['fixtures']['bankSetupLevelDatSha256'] = _sha(patched)
    _save_profile(profile)
    return {'levelDat': str(out), 'sha256': profile['fixtures']['bankSetupLevelDatSha256']}


def describe(profile: dict) -> dict:
    try:
        image = image_of(profile)
    except ProfileError as error:
        image = {'error': str(error)}
    campaign_id, approval = campaign(profile)
    fixture = Path(profile['fixtures']['bankSetupLevelDat'])
    return {'profile': profile['id'], 'image': image, 'dockerBin': profile.get('docker', {}).get('bin'),
            'scratchRoot': profile['scratchRoot'], 'budgetFile': profile['budgetFile'],
            'fixtureLevelDat': str(fixture), 'fixtureExists': fixture.is_file(),
            'campaign': campaign_id, 'approval': str(approval.relative_to(VERSION)),
            'approved': json.loads(approval.read_text()).get('approved') if approval.is_file() else None,
            'registeredImages': registered_images()}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=['show', 'build-image', 'bootstrap-fixture', 'repatch-fixture'])
    args = parser.parse_args(argv)
    profile = active_profile()
    if args.command == 'show':
        print(json.dumps(describe(profile), indent=2))
    elif args.command == 'build-image':
        print(json.dumps(build_image(profile), indent=2))
    elif args.command == 'repatch-fixture':
        print(json.dumps(repatch_fixture(profile), indent=2))
    else:
        print(json.dumps(bootstrap_fixture(profile), indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
