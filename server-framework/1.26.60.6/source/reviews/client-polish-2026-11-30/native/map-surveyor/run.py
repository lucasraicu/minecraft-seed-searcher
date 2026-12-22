"""Run one source-bound framed-map phase in the approved disposable campaign."""
import argparse
import json
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path

from audit import HERE, SOURCE, REVIEW, backup, digest, module, setup as research

common = module('surveyor_runner', REVIEW / 'integrated_native.py')
config = common.config
harness = module('surveyor_harness', SOURCE / 'server-addons/economy/tools/bedrock/harness.py')
economy = SOURCE / 'server-addons/economy'



def check_changed_release_stack(stack, base, candidate):
    if stack['target'] != '1.26.60.6' or stack['status'] != 'CANDIDATE_NOT_DEPLOYED' or len(stack['packs']) != 18:
        raise ValueError('Changed tiles require a freshly prepared 18-pack stack')
    for name, sha in stack['inputs'].items():
        path = (base/name).resolve()
        if Path(name).is_absolute() or not path.is_relative_to(base.resolve()) or not path.is_file() or digest(path) != sha:
            raise ValueError('Changed-tile release stack input changed: '+name)
    for directory, category in [('economy_bp','behavior_packs'),('economy_rp','resource_packs')]:
        manifest = candidate/directory/'manifest.json'
        header = json.loads(manifest.read_text())['header']
        row, = [row for row in stack['packs'] if row['uuid'] == header['uuid'] and row['category'] == category]
        if row['version'] != header['version'] or row['hashes'].get('manifest.json') != digest(manifest):
            raise ValueError('Rebuild the changed-tile stack from the current '+directory)
        if directory == 'economy_bp' and row['hashes'].get('scripts/main.js') != digest(candidate/directory/'scripts/main.js'):
            raise ValueError('Rebuild the changed-tile stack from the current compiled Economy entry')


def refresh_changed_pack_versions(folder, packs):
    # Keep the exact stopped world's pack order and its one existing probe.
    probe = json.loads((folder/'behavior_packs/economy_probe/manifest.json').read_text())['header']
    world = folder/'worlds/Bedrock level'
    for category, filename in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
        path = world/filename
        loaded = json.loads(path.read_text())
        expected = [row for row in packs if row['category'] == category]
        uuids = ([probe['uuid']] if category == 'behavior_packs' else []) + [row['uuid'] for row in expected]
        if [row['pack_id'] for row in loaded] != uuids or len(uuids) != len(set(uuids)):
            raise ValueError('Unexpected stopped-world pack order or UUIDs: '+filename)
        if category == 'behavior_packs' and loaded[0]['version'] != probe['version']:
            raise ValueError('Stopped-world probe version changed')
        versions = {row['uuid']: row['version'] for row in expected}
        updated = [dict(row, version=versions[row['pack_id']]) if row['pack_id'] in versions else row for row in loaded]
        if updated != loaded:
            path.write_text(json.dumps(updated))


def run(capture_file, zoom=None, terrain=None, candidate=None, partial=None, changed=None, terrain_seed=None):
    if terrain_seed is not None and (zoom!='coverage' or capture_file or candidate or partial or changed):
        raise ValueError('A real-terrain seed applies only to a fresh single-tile coverage run')
    if zoom in ('coverage','coverage_loaded') and (not terrain or not terrain.is_file()):
        raise ValueError('Supply the actual candidate map_tile_terrain.ts for this phase')
    if zoom and capture_file:
        raise ValueError('Zoom requires a fresh disposable world')
    full=candidate is not None
    if changed and (not full or capture_file or zoom or partial):
        raise ValueError('The changed-tile test needs a candidate and only the verified wall restore result')
    phase = 'changed_tiles' if changed else ('wall_restore' if capture_file else 'full_wall') if full else zoom if zoom else ('refresh' if capture_file else 'baseline')
    grant = json.loads(config.APPROVAL.read_text())
    image = config.NP.apply_to_harness(harness, config.PROFILE, grant, SOURCE.parent)
    stack = json.loads((REVIEW / 'RELEASE_STACK.json').read_text())
    seed = None
    if capture_file:
        capture = json.loads(capture_file.read_text())
        seed = Path(capture['pairedBackupPath']).resolve()
        assert seed.parent == config.SCRATCH.resolve() and seed.name.startswith('native-paired-backup-map-surveyor-')
        assert capture['status'] == 'PASS' and capture['receipt']['phase'] == ('full_wall' if full else 'baseline')
        assert capture['imagePinned'] == image and digest(seed/'paired_backup.json') == capture['pairedBackupManifestSha256']
        backup.verify_backup(seed)
    proof=None
    if changed:
        check_changed_release_stack(stack, SOURCE.parent, candidate)
        # Seed: the stopped, independently audited fully mounted wall (attempt 156 pair).
        source=json.loads(changed.read_text())
        seed=Path(source['pairedBackupPath']).resolve()
        assert source['status']=='PASS' and source['receipt']['phase']=='wall_restore' and source['receipt']['cells']==64
        assert seed.parent==config.SCRATCH.resolve() and seed.name.startswith('native-paired-backup-map-surveyor-')
        assert digest(seed/'paired_backup.json')==source['pairedBackupManifestSha256']
        assert source['imagePinned']==image,'Changed-tile seed was captured on a different pinned image'
        assert source.get('pairedCaptureSha256') and source.get('restoredBackupManifestSha256'),'Seed must be a bound wall restore'
        backup.verify_backup(seed)
    if partial:
        from partial_wall import inspect_partial
        if not full or capture_file or zoom:
            raise ValueError('Partial restore requires a candidate and a fresh staging directory')
        seed=partial.resolve()
        if seed.parent!=config.SCRATCH.resolve() or not seed.name.startswith('native-paired-backup-map-surveyor-'):
            raise ValueError('Expected a stopped isolated map backup')
        complete=json.loads((HERE/'ARCHIVE_WALL_134.operator-local.json').read_text())
        finished=digest(seed/'paired_backup.json')==complete['backupManifestSha256']
        proof=complete if finished else json.loads((HERE/'PARTIAL_WALL_130.operator-local.json').read_text())
        if inspect_partial(seed,inventory_only=finished)!=proof:
            raise ValueError('Partial restore does not match the independently audited archive')
    original = harness.setup_staging

    def stage(folder, script, bank=None):
        original(folder, script)
        if seed:
            backup.restore_files(seed, folder)
            assert (folder/'behavior_packs/economy_probe/scripts/probe.js').read_bytes() == script.read_bytes()
            if phase=='wall_restore':settle_restored_operator(folder)
            if proof or changed:
                for row in stack['packs']:
                    dest=folder/row['category']/('pack_'+row['uuid'])
                    with tempfile.TemporaryDirectory() as tmp:
                        staged=Path(tmp)/'pack'
                        stage_full_pack(row,SOURCE.parent/row['folder'],staged,candidate,proof,'changed_tiles_fixture.js' if changed else 'full_wall_fixture.js')
                        shutil.rmtree(dest)
                        shutil.copytree(staged,dest)
                if changed:
                    refresh_changed_pack_versions(folder, stack['packs'])
            return
        probe_manifest=folder/'behavior_packs/economy_probe/manifest.json'
        manifest=json.loads(probe_manifest.read_text())
        manifest['dependencies']=[{'module_name':'@minecraft/server','version':'2.12.0-beta'}]
        probe_manifest.write_text(json.dumps(manifest))
        world = folder/'worlds/Bedrock level'
        rows = {'behavior_packs':json.loads((world/'world_behavior_packs.json').read_text()), 'resource_packs':[]}
        for row in stack['packs']:
            category = row['category']
            src = SOURCE.parent / row['folder']
            dest = folder/category/('pack_'+row['uuid'])
            if full:
                stage_full_pack(row,src,dest,candidate)
            elif row['uuid'] == research.ECONOMY:
                with tempfile.TemporaryDirectory() as tmp:
                    current = Path(tmp)/'economy_bp'
                    shutil.copytree(economy/'economy_bp', current)
                    subprocess.run([economy/'node_modules/.bin/esbuild',economy/'src/main.ts','--bundle','--platform=neutral','--format=esm','--target=es2022','--external:@minecraft/*','--outfile='+str(current/'scripts/main.js')],check=True)
                    research.stage(current, dest)
                    if zoom:
                        shutil.copyfile(HERE/('terrain_tile.js' if terrain_seed is not None else phase+'.js'),dest/'scripts/framed_map_spike.js')
                        if phase in ('coverage','coverage_loaded'):
                            subprocess.run([economy/'node_modules/.bin/esbuild',terrain,'--format=esm','--target=es2022','--outfile='+str(dest/'scripts/map_tile_terrain.js')],check=True)
            else:
                assert {str(f.relative_to(src)):digest(f) for f in src.rglob('*') if f.is_file()} == row['hashes']
                shutil.copytree(src,dest)
            rows[category].append({'pack_id':row['uuid'],'version':row['version']})
        for category,filename in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
            (world/filename).write_text(json.dumps(rows[category]))
        if terrain_seed is None:
            fixture = Path(config.PROFILE['fixtures']['bankSetupLevelDat'])
            assert digest(fixture) == config.PROFILE['fixtures']['bankSetupLevelDatSha256']
            shutil.copyfile(fixture,world/'level.dat')
        else:
            # Fresh default-terrain world from a candidate town seed. Experiments (Beta APIs =
            # 'gametest') live in level.dat, so convert the pinned fixture: flat -> default.
            assert not (world/'level.dat').exists() and not (world/'db').exists(), 'Expected an empty staged world'
            fixture = Path(config.PROFILE['fixtures']['bankSetupLevelDat'])
            assert digest(fixture) == config.PROFILE['fixtures']['bankSetupLevelDatSha256']
            import struct, sys as _sys
            _sys.path.insert(0,str(economy/'tools/packaging'))
            import nbt_codec
            raw=fixture.read_bytes();version,_=struct.unpack('<ii',raw[:8])
            name,root=nbt_codec.NBTReader(raw[8:]).parse_root()
            assert root['Generator']==(3,2) and root['experiments'][1].get('gametest')==(1,1)
            root['Generator']=(3,1);root['RandomSeed']=(4,int(terrain_seed));root['SpawnY']=(3,32767)
            body=nbt_codec.NBTWriter().to_bytes(name,root)
            (world/'level.dat').write_bytes(struct.pack('<ii',version,len(body))+body)
            import re as _re
            text=(folder/'server.properties').read_text()
            text=_re.sub(r'^(level-type|level-seed)=.*$','',text,flags=_re.M)
            (folder/'server.properties').write_text(text+f'\nlevel-type=DEFAULT\nlevel-seed={int(terrain_seed)}\n')
        permissions = folder/'config/default/permissions.json'
        permissions.parent.mkdir(parents=True,exist_ok=True)
        permissions.write_text(json.dumps({'allowed_modules':['@minecraft/server','@minecraft/server-ui','@minecraft/server-admin','@minecraft/server-net','@minecraft/server-gametest']}))
        props=folder/'server.properties'
        props.write_text(props.read_text().replace('allow-cheats=false','allow-cheats=true'))
        if full:
            text=props.read_text()
            import re
            text=re.sub(r'^default-player-permission-level=.*$', '', text, flags=re.M)
            props.write_text(text+'\ndefault-player-permission-level=operator\n')
    harness.setup_staging = stage
    harness.validate_receipt = lambda r: [] if r and r.get('probe')==('map-changed-tiles' if changed else 'full-map-wall' if full else 'native-map-zoom' if zoom else 'framed-map-spike-v1') and r.get('phase')==phase and r.get('status')=='PASS' and r.get('errors')==[] else ['Framed map native observation missing']
    return execute('mapSurveyor','map_surveyor',phase,HERE/'trigger.js',image,capture_file,terrain_seed)


def settle_restored_operator(folder):
    """Fixture-only change to the restored capture bundle (attempts 154-155).

    The captured restore path spawned MapWallOperator and disconnected it in the
    same tick, so every add-on's playerSpawn handler read an invalid player.
    Insert the 200-tick wait (Stalkers delays a spawn handler 60 ticks); all world and add-on bytes
    stay as captured. Digests are recorded beside this runner.
    """
    import re, hashlib
    main=folder/'behavior_packs'/('pack_'+research.ECONOMY)/'scripts/main.js'
    text=main.read_text()
    pattern=re.compile(r'(\n(\s*)\w+ = \w+\(\{ dimension: d, \.\.\.\w+ \}, "MapWallOperator", \w+\.Creative\);\n)(\s*if \(!restore && !partialProof\) \{\n\s*await (\w+)\(6\);)')
    matches=pattern.findall(text)
    assert len(matches)==1,'Expected exactly one captured MapWallOperator spawn'
    patched=pattern.sub(lambda m:m.group(1)+m.group(2)+'if (restore) await '+m.group(4)+'(200);\n'+m.group(3),text)
    main.write_text(patched)
    (HERE/'WALL_RESTORE_FIXTURE_PATCH.operator-local.json').write_text(json.dumps({
        'reason':'Captured restore fixture disconnected its operator in the spawn tick (attempts 154-155 fatal playerSpawn logs).',
        'capturedMainSha256':hashlib.sha256(text.encode()).hexdigest(),
        'patchedMainSha256':hashlib.sha256(patched.encode()).hexdigest(),
        'insertedLine':'if (restore) await '+matches[0][3]+'(200);'},indent=2)+'\n')


def stage_full_pack(row,src,dest,candidate,proof=None,fixture_name='full_wall_fixture.js'):
    candidate=candidate.resolve()
    assert {str(f.relative_to(src)):digest(f) for f in src.rglob('*') if f.is_file()} == row['hashes']
    shutil.copytree(src,dest)
    if row['uuid']==research.ECONOMY:
        shutil.copytree(candidate/'economy_bp',dest,dirs_exist_ok=True)
        fixture=(HERE/fixture_name).read_text().replace("'./src/", "'"+candidate.as_posix()+"/src/")
        fixture=fixture.replace('const partialProof=null;', 'const partialProof='+json.dumps(proof)+';')
        entry='import '+json.dumps(str(candidate/'src/main.ts'))+';\n'+fixture
        subprocess.run([economy/'node_modules/.bin/esbuild','--bundle','--platform=neutral','--format=esm','--target=es2022','--external:@minecraft/*','--sourcefile=isolated-full-wall.js','--outfile='+str(dest/'scripts/main.js')],input=entry,text=True,check=True,cwd=candidate)
    elif row['uuid']=='1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a':
        shutil.copytree(candidate/'economy_rp',dest,dirs_exist_ok=True)
    elif row['uuid']=='3960504b-f277-484b-9c7b-c865e19bc50e':
        dedicated=candidate.parent/'compatibility/dedicated/vcmc-server'
        assert json.loads((dedicated/'manifest.json').read_text())['header']['uuid']==row['uuid']
        shutil.copytree(dedicated/'scripts',dest/'scripts',dirs_exist_ok=True)
    else:
        vendor=candidate.parent/'compatibility/vendor'
        for pack in ('landclaim','worldborder','stalkers','advancements','vcmc'):
            base=vendor/pack
            if json.loads((base/'manifest.json').read_text())['header']['uuid']!=row['uuid']:continue
            shutil.copytree(base/'scripts',dest/'scripts',dirs_exist_ok=True)


def execute(scope,prefix,phase,script,image,capture_file=None,terrain_seed=None):
    capture=json.loads(capture_file.read_text()) if capture_file else None
    with harness.GlobalBDSLock():
        grant=json.loads(config.APPROVAL.read_text())
        allowance=grant['postDeviceCampaign']
        limit=grant['scopeRunSecondsIncludingShutdown'][scope]
        timeout=min(2300,int(grant['mapCreationCoverageCampaign']['maxAdditionalSecondsIncludingCleanup']-(grant['chargedSeconds']-grant['mapCreationCoverageCampaign']['baselineChargedSeconds'])-grant['cleanupReserveSeconds']-140)) if phase=='full_wall' else 140
        if phase=='full_wall':limit=timeout+140
        number=grant['usedRuns']+1
        extra=grant.get('mapCreationCoverageCampaign')
        release=grant.get('releaseVerificationCampaign')
        mounted=grant.get('mountedWallRestart')
        changed_test=grant.get('mapChangedTilesTest')
        terrain_test=grant.get('mapTerrainTileTest')
        if scope=='mapSurveyor' and phase=='coverage' and terrain_test and number==terrain_test['afterAttempt']+1:
            assert terrain_seed is not None and str(int(terrain_seed))==str(terrain_test.get('seed')),'Terrain allocation requires its recorded --terrain-seed'
            assert grant['approved'] and limit<=terrain_test['maximumChargedSeconds']==180 and number<=grant['maximumRuns']-3
            allowance=terrain_test
        elif scope=='mapSurveyor' and phase=='changed_tiles':
            assert changed_test and grant['approved'] and number==changed_test['afterAttempt']+1
            assert limit<=changed_test['maximumChargedSeconds']==180 and number<=grant['maximumRuns']-3
            allowance=changed_test
        elif scope=='mapSurveyor' and phase=='wall_restore' and mounted:
            assert grant['approved'] and capture_file and digest(capture_file)==mounted['captureSha256']
            assert number==mounted['afterAttempt']+1 and limit<=mounted['maximumChargedSeconds']==180
            assert number<=grant['maximumRuns']-3
            allowance=mounted
        elif scope=='counterLogout' and release and number>release['afterAttempt']:
            assert phase in ('capture','restore') and grant['approved']
            assert number<=min(release['afterAttempt']+release['maximumRuns'],grant['maximumRuns']-3)
            assert grant['chargedSeconds']-release['baselineChargedSeconds']+limit+grant['cleanupReserveSeconds']<=release['maxAdditionalSecondsIncludingCleanup']
            allowance=release
        elif extra and number>extra['afterAttempt']:
            assert scope=='mapSurveyor' and phase in ('coverage','coverage_loaded','full_wall','wall_restore') and grant['approved']
            assert number<=extra['afterAttempt']+extra['maximumRuns'] and number<=grant['maximumRuns']-3
            assert grant['chargedSeconds']-extra['baselineChargedSeconds']+limit+grant['cleanupReserveSeconds']<=extra['maxAdditionalSecondsIncludingCleanup']
        else:
            assert grant['approved'] and allowance['afterAttempt'] < number <= allowance['afterAttempt']+allowance['plannedRuns']+allowance['additionalRetries']
        assert grant['chargedSeconds']+limit<=grant['maximumAdditionalChargedSeconds'] and (limit==180 or phase=='full_wall')
        label=prefix+'_'+phase
        requal=grant.get('requalification',{}).get('afterAttempt')
        since=max(allowance['afterAttempt'],requal) if requal is not None and number>requal else allowance['afterAttempt']
        assert not any(a['phase']==label and a['status']=='PASS' for a in grant['attempts'][since:])
        output=config.result_path(label,number)
        assert not output.exists()
        before=config.NP.budget_runs(harness,str(config.BUDGET))
        harness.check_budget_available('automated',str(config.BUDGET),reserve_sec=limit+grant['cleanupReserveSeconds'],campaign_id=config.CAMPAIGN)
        grant['usedRuns']=number
        config.APPROVAL.write_text(json.dumps(grant,indent=2)+'\n')
        folder=config.SCRATCH/(('competitive-2660-'+prefix+'-')+uuid.uuid4().hex[:10])
        paired=config.SCRATCH/(('native-paired-backup-'+prefix.replace('_','-')+'-')+uuid.uuid4().hex[:10])
        try:
            harness.validate_disposable_root(str(folder))
            result=harness.run_bds_harness(folder,None,timeout,script,budget_file=str(config.BUDGET),campaign_id=config.CAMPAIGN,artifact_collector=lambda container:backup.collect(container,paired,include_resource_packs=True),interactive_console=True,approved_timeout_limit=timeout,map_phase=phase if phase=='full_wall' else None)
            if result['status']=='PASS':
                backup.verify_backup(paired)
                result.update(pairedBackupPath=str(paired),pairedBackupManifestSha256=digest(paired/'paired_backup.json'))
                if capture:
                    result.update(pairedCaptureSha256=digest(capture_file),restoredBackupManifestSha256=capture['pairedBackupManifestSha256'])
        except Exception as error:
            result={'status':'ERROR','errors':[str(error)],'budget':{'charged_sec':config.NP.charged_since(harness,str(config.BUDGET),before,config.CAMPAIGN) or 0}}
        result.update(imagePinned=image,nativeProfile=config.PROFILE['id'],scratchPath=str(folder),clientTested=False)
        seconds=result['budget']['charged_sec']
        grant['chargedSeconds']=round(grant['chargedSeconds']+seconds,2)
        grant['attempts'].append(dict(phase=label,status=result['status'],chargedSeconds=seconds,scratchPath=str(folder)))
        config.APPROVAL.write_text(json.dumps(grant,indent=2)+'\n')
        output.write_text(json.dumps(result,indent=2)+'\n')
        print(output,result['status'],result['errors'])
        if result['status']!='PASS':raise SystemExit(1)
        return output


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--capture-result',type=Path)
    parser.add_argument('--execute',required=True,action='store_true')
    parser.add_argument('--zoom',choices=['zoom','zoom_hopper','coverage','coverage_loaded'])
    parser.add_argument('--terrain',type=Path)
    parser.add_argument('--candidate',type=Path)
    parser.add_argument('--partial',type=Path)
    parser.add_argument('--terrain-seed',type=int,help='Generate a fresh default world from this seed (coverage only)')
    parser.add_argument('--changed',type=Path,help='Verified wall_restore result whose stopped backup seeds the changed-tile test')
    args=parser.parse_args()
    run(args.capture_result,args.zoom,args.terrain,args.candidate,args.partial,args.changed,args.terrain_seed)
