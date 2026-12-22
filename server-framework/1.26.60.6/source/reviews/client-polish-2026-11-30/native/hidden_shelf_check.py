"""Isolated, two-boot shelf feasibility check on the approved Mac profile."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import uuid

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[2]
VERSION = SOURCE.parent
PROBE = HERE / 'hidden_shelf_probe.js'
PHASES = ('capture', 'restore')


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save(path, data):
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_text(json.dumps(data, indent=2) + '\n')
    tmp.replace(path)


def main(phase, execute):
    config = load('shelf_campaign', SOURCE / 'reviews/competitive-survival-2026-10-28/native_check.py')
    hpath = SOURCE / 'server-addons/economy/tools/bedrock/harness.py'
    bpath = SOURCE / 'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py'
    harness = load('shelf_harness', hpath)
    backup = load('shelf_backup', bpath)
    grant = json.loads(config.APPROVAL.read_text())
    image = config.NP.apply_to_harness(harness, config.PROFILE, grant, VERSION)
    fixture = Path(config.PROFILE['fixtures']['bankSetupLevelDat'])
    evidence = {str(p.relative_to(VERSION)): digest(p) for p in (PROBE,Path(__file__),hpath,bpath)}
    assert config.PROFILE['id'] == 'operator-local' and digest(fixture) == config.PROFILE['fixtures']['bankSetupLevelDatSha256']
    assert grant['maximumRuns'] == 90 and grant['scopeRunSecondsIncludingShutdown']['shelf'] == 255
    assert grant['campaignId'] == config.CAMPAIGN and grant['approved']
    allowance = grant['hiddenShelfFeasibility']
    assert {k:allowance[k] for k in ('afterAttempt','maximumAttempts','maximumChargedSeconds')} == {'afterAttempt':85,'maximumAttempts':2,'maximumChargedSeconds':510}
    number = 86 + PHASES.index(phase)
    output = HERE / f'RESULT_hidden_shelf_{phase}_{number}.json'
    cap = HERE / 'RESULT_hidden_shelf_capture_86.json'
    original = harness.setup_staging
    seed = None
    if phase == 'restore':
        first = json.loads(cap.read_text())
        assert first['status'] == 'PASS' and first['inputs'] == evidence and first['imageId'] == image['id']
        seed = Path(first['pairedBackupPath']).resolve()
        assert seed.parent == config.SCRATCH.resolve() and seed.name.startswith('native-paired-backup-hidden-shelf-')
        backup.verify_backup(seed)
        assert digest(seed/'paired_backup.json') == first['pairedBackupManifestSha256']

    def setup(folder, probe, bank=None):
        original(folder, probe)
        if seed:
            backup.restore_files(seed, folder)
            for row in json.loads((seed/'paired_backup.json').read_text())['files']:
                if row['path'].split('/')[0] in ('worlds','behavior_packs','resource_packs','config','server.properties'):
                    assert digest(folder/row['path']) == row['sha256']
            assert digest(folder/'behavior_packs/economy_probe/scripts/probe.js') == digest(PROBE)
            return
        pack = folder/'behavior_packs/economy_probe/manifest.json'
        manifest = json.loads(pack.read_text())
        manifest['dependencies'] = [{'module_name':'@minecraft/server','version':'2.12.0-beta'}]
        save(pack,manifest)
        shutil.copyfile(fixture,folder/'worlds/Bedrock level/level.dat')
        perms = folder/'config/default/permissions.json'
        perms.parent.mkdir(parents=True,exist_ok=True)
        save(perms,{'allowed_modules':['@minecraft/server']})
        props = folder/'server.properties'
        props.write_text(props.read_text().replace('allow-cheats=false','allow-cheats=true'))

    harness.setup_staging = setup
    harness.validate_receipt = lambda r: [] if (r and r.get('probe')=='isolated-hidden-shelf-v1'
        and r.get('phase')==phase and r.get('status')=='PASS'
        and (r.get('capture',{}).get('samples',0)>=3 if phase=='capture' else r.get('actualRestored')==2)) else ['Missing shelf observations']
    if not execute:
        print(f'{phase}: dry run, image {image["id"]}, attempt {number}, probe {digest(PROBE)}')
        return
    with harness.GlobalBDSLock():
        grant = json.loads(config.APPROVAL.read_text())
        before = config.NP.budget_runs(harness,str(config.BUDGET))
        assert before == grant['usedRuns'] == number-1 and number <= grant['maximumRuns']-grant['minimumRemainingRetries']
        assert grant['chargedSeconds'] + 255 + grant['cleanupReserveSeconds'] <= grant['aggregateCeilingSeconds']
        assert not output.exists()
        harness.inspect_docker_image(harness.IMAGE_NAME,harness.EXPECTED_IMAGE_PREFIX)
        harness.check_budget_available('automated',str(config.BUDGET),reserve_sec=255+grant['cleanupReserveSeconds'],campaign_id=config.CAMPAIGN)
        folder = harness.validate_disposable_root(str(config.SCRATCH/f'hidden-shelf-{phase}-{uuid.uuid4().hex[:8]}'))
        paired = config.SCRATCH/f'native-paired-backup-hidden-shelf-{uuid.uuid4().hex[:10]}'
        grant['usedRuns'] = number
        save(config.APPROVAL,grant)
        try:
            result = harness.run_bds_harness(folder,None,120,PROBE,budget_file=str(config.BUDGET),campaign_id=config.CAMPAIGN,
                interactive_console=True,artifact_collector=(lambda c: backup.collect(c,paired,include_resource_packs=True)) if not seed else None)
            assert result['budget']['charged_sec'] <= 255 and 'Version: 1.26.60.6' in (folder/'bds_logs.txt').read_text()
            if not seed:
                backup.verify_backup(paired)
                result.update(pairedBackupPath=str(paired),pairedBackupManifestSha256=digest(paired/'paired_backup.json'))
            else:
                result.update(restoredBackupPath=str(seed),pairedCaptureSha256=digest(cap))
        except Exception as error:
            result = {'status':'ERROR','errors':[repr(error)]}
        charged = config.NP.charged_since(harness,str(config.BUDGET),before,config.CAMPAIGN)
        grant['chargedSeconds'] = round(grant['chargedSeconds']+(charged or 0),2)
        grant['attempts'].append({'phase':'hidden_shelf_'+phase,'status':result['status'],'scratchPath':str(folder),'chargedSeconds':charged})
        save(config.APPROVAL,grant)
        result.update(inputs=evidence,imageId=image['id'],scratchPath=str(folder),clientTested=False)
        save(output,result)
        print(json.dumps({k:result.get(k) for k in ['status','errors','receipt','budget']}))
        if result['status'] != 'PASS': raise SystemExit(1)


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('phase',choices=PHASES)
    parser.add_argument('--execute',action='store_true')
    args=parser.parse_args()
    main(args.phase,args.execute)
