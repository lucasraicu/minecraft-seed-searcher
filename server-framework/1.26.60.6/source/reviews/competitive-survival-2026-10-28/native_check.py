"""Scoped competitive-survival campaign. Never reads or writes a live world DB."""
from pathlib import Path
import argparse, hashlib, importlib.util, io, json, shutil, uuid, zipfile

OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
BASE=ROOT.parent
SCRATCH=Path('/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025')
APPROVAL=OUT/'NATIVE_APPROVAL.json'
BUDGET=SCRATCH/'budget.json'
CAMPAIGN='competitive-survival-2026-10-28'

def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()

def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('phase',choices=['competitive_height_fault_capture','competitive_height_fault_restore','competitive_height_inspect_capture','competitive_height_prepare_capture','capabilities','solutions','knockout','knockout_buffer','bank_setup','bank_setup_fixture','bank_setup_40','bank_setup_capture','bank_setup_shelf_restore','bank_setup_shelves','shelf_rotation']+[f'competitive_{scope}_{stage}' for scope in ['market','shelf','policy','arena','height'] for stage in ['capture','restore']]+[f'competitive_arena_{case}_capture' for case in ['ranked1v1','ranked2v2','casual1v1','casual2v2','ffa']])
    parser.add_argument('--execute',action='store_true')
    parser.add_argument('--restore',type=Path)
    parser.add_argument('--capture-result',type=Path)
    parser.add_argument('--seed-bank-backup',type=Path)
    parser.add_argument('--height-fault-result',type=Path)
    parser.add_argument('--height-fault-restore-result',type=Path)
    args=parser.parse_args()
    if args.phase.startswith('competitive_'):
        load('competitive_integrated_runner',OUT/'integrated_native.py').main(args);return
    assert not args.capture_result and not args.seed_bank_backup,'Integrated capture arguments cannot alter historical probes'
    h=load('competitive_harness',ROOT/'server-addons/economy/tools/bedrock/harness.py')
    image=json.loads((BASE/'runtime/IMAGE.json').read_text())
    h.IMAGE_NAME=image['name'];h.EXPECTED_IMAGE_PREFIX=image['id'].removeprefix('sha256:')
    grant=json.loads(APPROVAL.read_text())
    assert grant['approved'] and grant['campaignId']==CAMPAIGN
    h.APPROVED_CAMPAIGN_ID=CAMPAIGN;h.APPROVED_CAMPAIGN_CAP_SEC=grant['aggregateCeilingSeconds']
    script=OUT/(args.phase+'.js')
    inputs={str(p.relative_to(BASE)):sha(p) for p in [script,Path(__file__),ROOT/'server-addons/economy/tools/bedrock/harness.py',BASE/'runtime/IMAGE.json']}
    if args.phase=='knockout':inputs[str((OUT/'casual_player.json').relative_to(BASE))]=sha(OUT/'casual_player.json')
    if args.phase=='knockout_buffer':inputs[str((OUT/'buffer_player.json').relative_to(BASE))]=sha(OUT/'buffer_player.json')
    manifest=None
    if args.phase.startswith('bank_setup') or args.phase=='shelf_rotation':
        manifest=json.loads((OUT/f'SOURCE_{args.phase}.json').read_text())
        assert manifest['bundleSha256']==sha(script),'Native bundle changed'
        for relative,digest in manifest['inputs'].items():
            path=(BASE/relative).resolve();assert path.is_relative_to(BASE.resolve()) and sha(path)==digest,'Native input changed: '+relative
        inputs.update(manifest['inputs'])
    backup_helper=load('competitive_stopped_backup',ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')
    inputs[str((ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py').relative_to(BASE))]=sha(ROOT/'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')
    restoring=args.phase=='bank_setup_shelf_restore'
    assert bool(args.restore)==restoring,'Only the shelf restore phase accepts its exact stopped paired backup'
    if restoring:
        args.restore=args.restore.resolve();assert args.restore.is_relative_to(SCRATCH) and args.restore.name.startswith('native-paired-backup-competitive-')
        metadata=backup_helper.verify_backup(args.restore);assert metadata.get('resourcePacksIncluded') is True
    original=h.setup_staging
    def setup(folder,probe,bank=None):
        original(folder,probe,None)
        if restoring:
            backup_helper.restore_files(args.restore,folder);shutil.copyfile(probe,folder/'behavior_packs/economy_probe/scripts/probe.js');return
        bp=folder/'behavior_packs/economy_probe'
        manifest=json.loads((bp/'manifest.json').read_text())
        manifest['dependencies']=[{'module_name':'@minecraft/server','version':'2.12.0-beta'},
          {'module_name':'@minecraft/server-gametest','version':'1.0.0-beta'}]
        (bp/'manifest.json').write_text(json.dumps(manifest))
        if args.phase.startswith('bank_setup'):
            shutil.copytree(ROOT/'server-addons/economy/economy_bp',bp,dirs_exist_ok=True)
            # Keep the harness UUID and isolated entry point, not production main.
            manifest['dependencies']=[{'module_name':'@minecraft/server','version':'2.12.0-beta'},
              {'module_name':'@minecraft/server-ui','version':'2.4.0-beta'}, {'module_name':'@minecraft/server-gametest','version':'1.0.0-beta'}]
            (bp/'manifest.json').write_text(json.dumps(manifest));shutil.copyfile(probe,bp/'scripts/probe.js')
            target=bp/'structures/economy/bank_empty.mcstructure';target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(ROOT/'server-addons/economy/generated/bank-empty.mcstructure',target)
            world_folder=folder/'worlds/Bedrock level'
            rows={'behavior_packs':[{'pack_id':manifest['header']['uuid'],'version':manifest['header']['version']}],'resource_packs':[]}
            def install(pack,files):
                category='resource_packs' if any(m['type']=='resources' for m in pack['modules']) else 'behavior_packs'
                destination=folder/category/('pack_'+pack['header']['uuid']);destination.mkdir(parents=True,exist_ok=True)
                for name,data in files.items():
                    assert not Path(name).is_absolute() and '..' not in Path(name).parts
                    path=destination/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(data)
                rows[category].append({'pack_id':pack['header']['uuid'],'version':pack['header']['version']})
            rp=ROOT/'server-addons/economy/economy_rp';pack=json.loads((rp/'manifest.json').read_text());pack['dependencies']=[]
            files={str(p.relative_to(rp)):p.read_bytes() for p in rp.rglob('*') if p.is_file()};files['manifest.json']=json.dumps(pack).encode();install(pack,files)
            compat=load('competitive_jsonc',ROOT/'server-addons/compatibility/build.py')
            def archive(data):
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    for name in z.namelist():
                        if name.endswith('.mcpack'):archive(z.read(name))
                    for name in z.namelist():
                        if not name.endswith('manifest.json'):continue
                        try:pack=compat.parse_jsonc(z.read(name))
                        except Exception:continue
                        if 'header' not in pack:continue
                        prefix=name[:-len('manifest.json')]
                        install(pack,{n[len(prefix):]:z.read(n) for n in z.namelist() if n.startswith(prefix) and not n.endswith('/')})
            for path in [OUT/'compatibility-dist/The land claim Addon[4.0.0].mcaddon',OUT/'compatibility-dist/Gravestones V2.0.8.mcaddon']:archive(path.read_bytes())
            for category,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
                (world_folder/name).write_text(json.dumps(rows[category]))
        if args.phase=='solutions':
            entities=bp/'entities';entities.mkdir(exist_ok=True)
            definition={'format_version':'1.26.60','minecraft:entity':{'description':{'identifier':'qualification:minimum_health','is_spawnable':False,'is_summonable':True},
              'components':{'minecraft:health':{'value':20,'max':20,'min':1},'minecraft:physics':{'has_gravity':False},'minecraft:collision_box':{'width':0.6,'height':1.8}}}}
            (entities/'minimum_health.json').write_text(json.dumps(definition))
        if args.phase=='knockout':
            entities=bp/'entities';entities.mkdir(exist_ok=True)
            shutil.copyfile(OUT/'casual_player.json',entities/'player.json')
        if args.phase=='knockout_buffer':
            entities=bp/'entities';entities.mkdir(exist_ok=True)
            shutil.copyfile(OUT/'buffer_player.json',entities/'player.json')
        world=folder/'worlds/Bedrock level'
        shutil.copyfile('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat',world/'level.dat')
        permissions=folder/'config/default/permissions.json';permissions.parent.mkdir(parents=True,exist_ok=True)
        permissions.write_text(json.dumps({'allowed_modules':['@minecraft/server','@minecraft/server-ui','@minecraft/server-gametest']}))
        if args.phase in ['solutions','shelf_rotation'] or args.phase.startswith('bank_setup'):
            props=folder/'server.properties';props.write_text(props.read_text().replace('allow-cheats=false','allow-cheats=true'))
        if args.phase.startswith('bank_setup'):
            props=folder/'server.properties';props.write_text(props.read_text().replace('default-player-permission-level=member','default-player-permission-level=operator'))
    h.setup_staging=setup
    required=(['preDamageIsNotFinalLethality','effectCallbackLacksProvenance','shelfThreeSlotReadWrite','ordinaryCachePotionIdentity'] if args.phase=='capabilities'
      else ['nativeShelfCustodyRoundTrip'] if args.phase=='solutions'
      else ['nativePlayerFloorPreventsDeath','ordinaryControlStillDies','exactNativeLethalitySignal','floorRestoresZeroMinimum'] if args.phase=='knockout'
      else ['nativeBufferPreventsActualDeath','absorptionSurvivalRemainsThreeHP','bufferTriggerCorrelated','healthRestoresNormal','ordinaryControlStillDies'] if args.phase=='knockout_buffer'
      else ['nineDistinctNativeSamples','sixHiddenThreeDisplayed','stackableLoreMarkerPreventsMerging','originalMetadataRestored','emptyTransitWithoutShelfDestruction'] if args.phase=='shelf_rotation'
      else ['occupiedPreflightNoWrites','native160StackedPairsAnd120Plus40Registry','nativeLargeCoordinatePagedRegistry','interruptedSetupReusesVerifiedPairs','cardAndServiceIndependentOfShelves','realClaimAndGraveAcknowledgements','fiveAuthorizedTellersAndCommission','coldRegistryAndOccupiedReuse'])
    if args.phase in ['bank_setup_fixture','bank_setup_40','bank_setup_capture','bank_setup_shelf_restore','bank_setup_shelves']:required+=['realRenovationAckAndExactScope','nativeFortyCounterShelfRoutesAndLabels','updatedFixtureProtection','waitingChairsAndArmrestsPreserved']
    if restoring:required=['stoppedPairedFortyBayWorldRestored']
    if args.phase=='bank_setup_shelves' or restoring:required+=['nativeServiceNineOwnedSamples','nativeSixDisplaySlotsWithin162','nativeServiceRotationAndRelinkFence','nativeServiceOriginalMetadataAndAllReturns','nativeServiceColdReplyLossRecovery','nativeExtractionDamageProtected','nativeSampleClosureAndEmptyTransit','noSurfaceTransferMachinery']
    h.validate_receipt=lambda r: [] if r and r.get('status')=='PASS' and all(r.get('checks',{}).get(k) is True for k in required) else ['Incomplete capability observations']
    grant=json.loads(APPROVAL.read_text())
    if not args.execute:
        print(json.dumps({'approval':grant,'inputs':inputs,'image':image,'nativeUsedSeconds':h.load_budget(str(BUDGET))['automated_used_sec']},indent=2));return
    with h.GlobalBDSLock():
        grant=json.loads(APPROVAL.read_text())
        assert grant['approved'] and grant['campaignId']==CAMPAIGN
        assert grant['usedRuns']<grant['maximumRuns'] and grant['chargedSeconds']+45<=grant['maximumAdditionalChargedSeconds']
        def current_pass(index,attempt):
            if attempt['phase']!=args.phase or attempt['status']!='PASS':return False
            previous=OUT/f'RESULT_{args.phase}_{index}.json'
            if not previous.is_file():return False
            old=json.loads(previous.read_text())
            return old.get('inputs')==inputs
        assert not any(current_pass(index,a) for index,a in enumerate(grant['attempts'],1)),'Stop after current-source scoped PASS'
        h.check_budget_available('automated',str(BUDGET),reserve_sec=185,campaign_id=CAMPAIGN)
        grant['usedRuns']+=1;APPROVAL.write_text(json.dumps(grant,indent=2)+'\n')
        folder=h.validate_disposable_root(str(SCRATCH/('competitive-2660-'+args.phase+'-'+uuid.uuid4().hex[:8])))
        # Reserve five seconds for normal shutdown inside the disclosed 45-second run slot.
        paired=SCRATCH/('native-paired-backup-competitive-'+uuid.uuid4().hex[:10]) if args.phase=='bank_setup_capture' else None
        def collect(container):backup_helper.collect(container,paired,include_resource_packs=True)
        result=h.run_bds_harness(folder,None,40,script,budget_file=str(BUDGET),campaign_id=CAMPAIGN,artifact_collector=collect if paired else None,interactive_console=bool(paired) or restoring)
        if paired:
            try:backup_helper.verify_backup(paired)
            except Exception as error:result['status']='FAIL';result['errors'].append('Stopped paired backup not verified: '+str(error))
        result.update(pairedBackupPath=str(paired) if paired else None,restoredBackupPath=str(args.restore) if restoring else None,restoredBackupManifestSha256=sha(args.restore/'paired_backup.json') if restoring else None)
        if 'Version: 1.26.60.6' not in (folder/'bds_logs.txt').read_text():
            result['status']='FAIL';result['errors'].append('Wrong actual engine')
        if result['budget']['charged_sec']>45:
            result['status']='FAIL';result['errors'].append('Run exceeded disclosed wall allowance; stop campaign for review')
        staged={str(p.relative_to(folder)):sha(p) for category in ['behavior_packs','resource_packs'] for p in (folder/category).rglob('*') if p.is_file()}
        result.update(inputs=inputs,imagePinned=image,scratchPath=str(folder),stagedPackHashes=staged,clientTested=False,excludedGeneratedGates=manifest.get('excludedGeneratedGates',[]) if manifest else [])
        grant['chargedSeconds']=round(grant['chargedSeconds']+result['budget']['charged_sec'],2)
        grant['attempts'].append({'phase':args.phase,'status':result['status'],'chargedSeconds':result['budget']['charged_sec'],'scratchPath':str(folder)})
        APPROVAL.write_text(json.dumps(grant,indent=2)+'\n')
        output=OUT/f'RESULT_{args.phase}_{grant["usedRuns"]}.json'
        output.write_text(json.dumps(result,indent=2)+'\n')
        print(json.dumps({k:result[k] for k in ['status','errors','receipt','budget']},indent=2))
        raise SystemExit(0 if result['status']=='PASS' else 1)

if __name__=='__main__':main()
