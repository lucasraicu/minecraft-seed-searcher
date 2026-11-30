"""Commission a separately supplied copy of the stopped town, then cold-boot the production packages."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import uuid
from native_check import HERE, SOURCE, PRIOR, ECONOMY, SCRATCH, CAMPAIGN, load

BP = "8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d"
SNAPSHOT = "e29a365fe27c4c5524488388074b93b0870ccf1ef757314c0192f5cc6623e8fe"
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
def inventory(path):
    return {str(f.relative_to(path)):digest(f) for f in path.rglob("*") if f.is_file()}
def snapshot_digest(path):
    return hashlib.sha256(json.dumps(inventory(path),sort_keys=True).encode()).hexdigest()
def revised_rows(old,stack,category):
    source={r['uuid']:r for r in stack['packs'] if r['category']==category}
    assert len(old)==len(source) and set(r['pack_id'] for r in old)==set(source)
    return [{**row,'version':source[row['pack_id']]['version']} for row in old]
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage',choices=['town','town_restore'])
    parser.add_argument('--world-copy',type=Path)
    parser.add_argument('--capture',type=Path)
    parser.add_argument('--execute',action='store_true',required=True)
    args=parser.parse_args()
    restoring=args.stage=='town_restore'
    stack_file=PRIOR/'RELEASE_STACK.json'
    stack=json.loads(stack_file.read_text())
    assert len(stack['packs'])==19 and next(r for r in stack['packs'] if r['uuid']==BP)['version']==[1,3,2]
    if not restoring:
        assert args.world_copy and args.world_copy.resolve().parent==Path('/tmp').resolve()
        assert snapshot_digest(args.world_copy)==SNAPSHOT
    else:
        assert args.capture and args.capture.resolve().parent==HERE and args.capture.name.startswith('town_')
        first=json.loads(args.capture.read_text())
        assert first['status']=='PASS' and first['sourceWorldSha256']==SNAPSHOT and first['stackSha256']==digest(stack_file)
    backup=load('town_backup',HERE.parent/'colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')
    harness=load('town_harness',ECONOMY/'tools/bedrock/harness.py')
    image=json.loads((SOURCE.parent/'runtime/IMAGE.json').read_text())
    harness.IMAGE_NAME=image['name'];harness.EXPECTED_IMAGE_PREFIX=image['id'].removeprefix('sha256:')
    harness.APPROVED_CAMPAIGN_ID=CAMPAIGN
    with tempfile.TemporaryDirectory(prefix='p2p-town-') as tmp:
        probe=Path(tmp)/'probe.js'
        original_setup=harness.setup_staging
        if not restoring:
            subprocess.run([str(ECONOMY/'node_modules/.bin/esbuild'),str(HERE/'town.ts'),'--bundle','--format=esm','--platform=neutral','--target=es2022','--external:@minecraft/*','--outfile='+str(probe)],check=True)
        else:
            seed=Path(first['pairedBackupPath']);backup.verify_backup(seed)
            assert digest(seed/'paired_backup.json')==first['pairedBackupManifestSha256']
            checks=first['receipt']['checks']
            probe.write_text((HERE/'town_restore.js').read_text().replace('/*CHECKPOINT*/null',json.dumps(checks)))
        def setup(folder,script,unused=None):
            original_setup(folder,script,None)
            world=folder/'worlds/Bedrock level'
            if restoring:
                backup.restore_files(seed,folder)
                shutil.copyfile(script,folder/'behavior_packs/economy_probe/scripts/probe.js')
            else:
                # Only the marked disposable folder created by the harness is replaced.
                assert folder.resolve().parent==SCRATCH and world.is_dir()
                shutil.rmtree(world);shutil.copytree(args.world_copy,world)
            for row in stack['packs']:
                src=SOURCE.parent/row['folder'];assert inventory(src)==row['hashes']
                target=folder/row['category']/('pack_'+row['uuid'])
                if restoring:
                    if row['uuid']!=BP:
                        assert inventory(target)==row['hashes'];continue
                    shutil.rmtree(target)
                shutil.copytree(src,target)
                if not restoring and row['uuid']==BP:
                    shutil.copyfile(script,target/'scripts/main.js')
            observer=folder/'behavior_packs/economy_probe'
            m=json.loads((observer/'manifest.json').read_text());m['dependencies']=[{'module_name':'@minecraft/server','version':'2.12.0-beta'}]
            (observer/'manifest.json').write_text(json.dumps(m))
            for cat,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
                path=world/name;rows=revised_rows(json.loads(path.read_text()),stack,cat)
                if restoring and cat=='behavior_packs':rows.append({'pack_id':m['header']['uuid'],'version':m['header']['version']})
                path.write_text(json.dumps(rows,indent=2)+'\n')
            perms=folder/'config/default/permissions.json';perms.parent.mkdir(exist_ok=True,parents=True)
            allowed=['@minecraft/server','@minecraft/server-ui','@minecraft/server-admin','@minecraft/server-net']
            perms.write_text(json.dumps({'allowed_modules':allowed}))
            props=folder/'server.properties';props.write_text(props.read_text().replace('allow-cheats=false','allow-cheats=true'))
        harness.setup_staging=setup
        def validate(r):
            return [] if r and r.get('status')=='PASS' and r.get('probe')=='multiplayer-'+args.stage.replace('_','-') and all(k in r.get('checks',{}) for k in ['bank','gazebo','bounty','arena','backed']) else ['Incomplete saved-town observations']
        harness.validate_receipt=validate
        with harness.GlobalBDSLock():
            grant_file=PRIOR/'NATIVE_APPROVAL.json';grant=json.loads(grant_file.read_text());limit=grant['maximumRunSecondsIncludingShutdown']
            harness.APPROVED_CAMPAIGN_CAP_SEC=grant['aggregateCeilingSeconds']
            assert grant['approved'] and grant['usedRuns']<grant['maximumRuns'] and grant['chargedSeconds']+limit<=grant['maximumAdditionalChargedSeconds']
            harness.check_budget_available('automated',str(SCRATCH/'budget.json'),reserve_sec=limit+grant['cleanupReserveSeconds'],campaign_id=CAMPAIGN)
            folder=harness.validate_disposable_root(str(SCRATCH/('p2p-'+args.stage+'-'+uuid.uuid4().hex[:10])))
            paired=SCRATCH/('native-paired-backup-p2p-'+uuid.uuid4().hex[:10])
            grant['usedRuns']+=1;grant_file.write_text(json.dumps(grant,indent=2)+'\n')
            r=harness.run_bds_harness(folder,None,limit-5,probe,budget_file=str(SCRATCH/'budget.json'),campaign_id=CAMPAIGN,interactive_console=True,artifact_collector=lambda container:backup.collect(container,paired,include_resource_packs=True))
            charged=r['budget']['charged_sec'];grant['chargedSeconds']=round(grant['chargedSeconds']+charged,2)
            if r['status']=='PASS':
                # Verify the entire landed production stack on the second boot.
                logs=(folder/'bds_logs.txt').read_text()
                runtime=[json.loads(line.split('[ECONOMY_RUNTIME]',1)[1].strip()) for line in logs.splitlines() if '[ECONOMY_RUNTIME]' in line]
                try:
                    assert len(runtime)==1 and runtime[0]['commissioned'] and runtime[0]['invariantHolds'] and runtime[0]['discrepancyCoins']==0,runtime
                    backup.verify_backup(paired)
                    if restoring:
                        assert '[Colosseum] Entrance checkpoint unavailable' not in logs,'Restored arena entrance was unavailable at startup'
                        for row in stack['packs']:assert inventory(paired/row['category']/('pack_'+row['uuid']))==row['hashes']
                        r['arenaEntranceAvailableAtStartup']=True
                    r['pairedBackupManifestSha256']=digest(paired/'paired_backup.json')
                except Exception as error:r['status']='FAIL';r['errors'].append(str(error))
            grant['attempts'].append({'phase':args.stage,'status':r['status'],'chargedSeconds':charged,'scratchPath':str(folder)});grant_file.write_text(json.dumps(grant,indent=2)+'\n')
            r.update(staging=str(folder),sourceWorldSha256=SNAPSHOT,pairedBackupPath=str(paired),stackSha256=digest(stack_file),probeSha256=digest(probe))
            if restoring:r['captureManifestSha256']=first['pairedBackupManifestSha256']
            (HERE/f"{args.stage}_{grant['usedRuns']}.json").write_text(json.dumps(r,indent=2)+'\n')
            print(json.dumps({k:r[k] for k in ['status','receipt','errors']},indent=2));return int(r['status']!='PASS')
if __name__=='__main__':
    raise SystemExit(main())
