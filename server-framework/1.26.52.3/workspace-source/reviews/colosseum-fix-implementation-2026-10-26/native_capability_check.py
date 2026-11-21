"""Coordinator-only disposable check. Execution requires the recorded resource approval."""
from pathlib import Path
import argparse
import hashlib
import importlib.util
import json
import shutil
import sys
import uuid
import zipfile
from stopped_native_backup import collect,restore_files,verify_backup

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1]
SCRATCH = Path('/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025')
LEVEL = Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat')
CAMPAIGN = 'combat-finance-capabilities-2026-10-26'
APPROVAL = BASE / 'NATIVE_CAPABILITY_BUDGET_APPROVAL.json'
SCRIPT = BASE / 'native_capability_bundle.js'
sys.dont_write_bytecode = True

parser = argparse.ArgumentParser()
parser.add_argument('--execute', action='store_true')
parser.add_argument('--timeout',type=int,default=60)
parser.add_argument('--capture-backup',action='store_true')
parser.add_argument('--storage-claims',action='store_true')
parser.add_argument('--powers',action='store_true')
parser.add_argument('--damage-order',action='store_true')
parser.add_argument('--absorption-tracking',action='store_true')
parser.add_argument('--arena-consumables',action='store_true')
parser.add_argument('--melee-critical',action='store_true')
parser.add_argument('--compass-delivery',action='store_true')
parser.add_argument('--fatal-sensor',action='store_true')
parser.add_argument('--grave-recovery',action='store_true')
parser.add_argument('--grave-round-trip',action='store_true')
parser.add_argument('--arena-checkpoint',action='store_true')
parser.add_argument('--arena-checkpoint-protocol',action='store_true')
parser.add_argument('--arena-combat',action='store_true')
parser.add_argument('--arena-potions',action='store_true')
parser.add_argument('--arena-result-recovery',action='store_true')
parser.add_argument('--arena-two-versus-two',action='store_true')
parser.add_argument('--arena-team-case',choices=['standard','simultaneous','disconnect'],default='standard')
parser.add_argument('--arena-recovery-capture',action='store_true')
parser.add_argument('--arena-recovery-restore',type=Path)
parser.add_argument('--reward-recovery-capture',action='store_true')
parser.add_argument('--reward-recovery-restore',type=Path)
parser.add_argument('--installed-wilderness',action='store_true')
parser.add_argument('--current-finance-timing',action='store_true')
parser.add_argument('--restore-backup',type=Path)
parser.add_argument('--combat-log-capture',action='store_true')
parser.add_argument('--combat-log-restore',type=Path)
parser.add_argument('--auction-current',action='store_true')
parser.add_argument('--auction-current-restore',type=Path)
parser.add_argument('--approved-absorption',action='store_true')
parser.add_argument('--silent-movement',action='store_true')
parser.add_argument('--remaining-powers',action='store_true')
parser.add_argument('--isolated-auction',action='store_true')
parser.add_argument('--isolated-auction-restore',type=Path)
args = parser.parse_args()
if sum([args.storage_claims,args.powers,args.damage_order,args.absorption_tracking,args.arena_consumables,args.melee_critical,args.compass_delivery,args.fatal_sensor,args.grave_recovery,args.grave_round_trip,args.arena_checkpoint,args.arena_checkpoint_protocol,args.arena_combat,args.arena_potions,args.arena_result_recovery,args.arena_two_versus_two,args.arena_recovery_capture,bool(args.arena_recovery_restore),args.reward_recovery_capture,bool(args.reward_recovery_restore),args.installed_wilderness,args.current_finance_timing,args.combat_log_capture,bool(args.combat_log_restore),args.auction_current,bool(args.auction_current_restore),args.approved_absorption,args.silent_movement,args.remaining_powers,args.isolated_auction,bool(args.isolated_auction_restore),bool(args.restore_backup)])>1:
    raise SystemExit('Select only one native probe phase')
restoring=args.restore_backup or args.arena_recovery_restore or args.reward_recovery_restore or args.combat_log_restore or args.auction_current_restore or args.isolated_auction_restore
if (args.arena_recovery_capture or args.reward_recovery_capture or args.combat_log_capture or args.auction_current or args.isolated_auction) and not args.capture_backup:
    raise SystemExit('Arena capture requires --capture-backup and a verified clean stop')
if restoring and args.capture_backup:
    raise SystemExit('Capture and restore are separate disposable native runs')
if args.compass_delivery:
    SCRIPT=BASE/'native_compass_delivery_bundle.js'
if args.fatal_sensor:
    SCRIPT=BASE/'native_fatal_sensor_bundle.js'
if args.grave_recovery:
    SCRIPT=BASE/'native_grave_recovery_bundle.js'
if args.grave_round_trip:
    SCRIPT=BASE/'native_grave_round_trip_bundle.js'
if args.arena_checkpoint:
    SCRIPT=BASE/'native_arena_checkpoint_bundle.js'
if args.arena_checkpoint_protocol:
    SCRIPT=BASE/'native_arena_checkpoint_protocol_bundle.js'
if args.arena_combat:
    SCRIPT=BASE/'native_arena_combat_bundle.js'
if args.arena_potions:
    SCRIPT=BASE/'native_arena_potions_bundle.js'
if args.arena_result_recovery:
    SCRIPT=BASE/'native_arena_result_recovery_bundle.js'
if args.arena_two_versus_two:
    SCRIPT=BASE/('native_arena_two_versus_two_bundle.js' if args.arena_team_case=='standard' else f'native_arena_team_{args.arena_team_case}_bundle.js')
if args.arena_recovery_capture:
    SCRIPT=BASE/'native_arena_stopped_capture_bundle.js'
if args.reward_recovery_capture:
    SCRIPT=BASE/'native_trophy_compass_persistence_bundle.js'
if args.installed_wilderness:
    SCRIPT=BASE/'native_installed_wilderness_bundle.js'
if args.current_finance_timing:
    SCRIPT=BASE/'native_current_finance_timing_bundle.js'
if args.combat_log_capture:
    SCRIPT=BASE/'native_combat_log_capture_bundle.js'
if args.auction_current:
    SCRIPT=BASE/'native_current_auction_bundle.js'
if args.remaining_powers:
    SCRIPT=BASE/'native_remaining_powers_bundle.js'
if args.silent_movement:
    SCRIPT=ROOT/'reviews/gemini-remediation-execution-2026-10-26/SILENT_STALKER_RESEARCH/native_movement_probe_bundle.js'
if args.approved_absorption:
    SCRIPT=BASE/'native_approved_absorption_bundle.js'
if args.isolated_auction:
    SCRIPT=BASE/'native_isolated_auction_bundle.js'
if args.melee_critical:
    SCRIPT=BASE/'native_melee_critical_bundle.js'
if args.arena_consumables:
    SCRIPT=BASE/'native_arena_consumables_bundle.js'
if args.absorption_tracking:
    SCRIPT=BASE/'native_absorption_tracking_bundle.js'
if args.damage_order:
    SCRIPT=BASE/'native_damage_order_bundle.js'
if args.powers:
    SCRIPT=BASE/'native_power_capabilities_bundle.js'
if args.storage_claims:
    SCRIPT=BASE/'native_storage_claims_bundle.js'
if restoring:
    backup=restoring.resolve()
    if not backup.is_relative_to(SCRATCH.resolve()) or not backup.name.startswith('native-paired-backup-'):
        raise SystemExit('Only this campaign’s disposable backup is eligible for restoration')
    backup_metadata=verify_backup(backup)
    if (args.arena_recovery_restore or args.reward_recovery_restore or args.combat_log_restore or args.auction_current_restore or args.isolated_auction_restore) and backup_metadata.get('resourcePacksIncluded') is not True:
        raise SystemExit('Arena restore requires the paired world/BP/RP/config snapshot')
    SCRIPT=BASE/('native_combat_log_restore_bundle.js' if args.combat_log_restore else 'native_current_auction_restore_bundle.js' if args.auction_current_restore or args.isolated_auction_restore else 'native_arena_stopped_restore_bundle.js' if args.arena_recovery_restore else 'native_trophy_compass_restore_bundle.js' if args.reward_recovery_restore else 'native_claim_restore_bundle.js')
spec = importlib.util.spec_from_file_location('combat_finance_native_harness', ROOT / 'server-addons/economy/tools/bedrock/harness.py')
harness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harness)
budget_path = SCRATCH / 'budget.json'
budget = harness.load_budget(str(budget_path))
recorded_approval = json.loads(APPROVAL.read_text()) if APPROVAL.exists() else {}
def compass_scope_record(document):
    for entry in document.get('scopeApprovals',[]):
        used=entry.get('usedRuns',0);limit=entry.get('maximumRuns',0);timeout=entry.get('maximumTimeoutSeconds',0)
        if entry.get('scope')=='compass-delivery-v1' and entry.get('approved') is True and all(type(n) is int for n in (used,limit,timeout)) and 0<=used<limit and args.timeout<=timeout:
            return entry
    return None
plan = {'campaign': CAMPAIGN, 'timeoutSeconds': args.timeout, 'maximumAdditionalBudgetSeconds': recorded_approval.get('additionalSeconds'),
        'usedAutomatedSeconds': budget['automated_used_sec'], 'budgetPath': str(budget_path),
        'bundleSha256': hashlib.sha256(SCRIPT.read_bytes()).hexdigest(),
        'baseLevelSha256': hashlib.sha256(LEVEL.read_bytes()).hexdigest(),
        'image': harness.IMAGE_NAME, 'approvalRecorded': APPROVAL.exists(), 'liveWorldModified': False}
if args.silent_movement:
    plan['testPlayerDefinitionSha256']=hashlib.sha256((ROOT/'reviews/gemini-remediation-execution-2026-10-26/SILENT_STALKER_RESEARCH/generated/player.json').read_bytes()).hexdigest()
plan['coordinatorSha256']=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
plan['backupHelperSha256']=hashlib.sha256((BASE/'stopped_native_backup.py').read_bytes()).hexdigest()
plan['itemAssetsSha256']={name:hashlib.sha256((ROOT/'server-addons/economy/economy_bp/items'/name).read_bytes()).hexdigest() for name in ('bank_card.json','bounty_compass.json')}
if args.grave_round_trip or args.arena_checkpoint or args.arena_checkpoint_protocol or args.arena_combat or args.arena_result_recovery or args.arena_two_versus_two or args.arena_recovery_capture or args.reward_recovery_capture or args.installed_wilderness or args.combat_log_capture or args.approved_absorption:
    vendor=ROOT/'server-addons/compatibility/vendor/grave'
    plan['graveOverlaySha256']={str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(vendor.rglob('*')) if p.is_file()}
    archive=Path('/Users/lucasraicu/Downloads/server-packs/Gravestones V2.0.8.mcaddon')
    plan['gravePublisherArchiveSha256']=hashlib.sha256(archive.read_bytes()).hexdigest()
    locked=json.loads((ROOT/'server-addons/economy/config/compatibility-lock.json').read_text())['archives']
    assert any(entry['file']==archive.name and entry['sha256']==plan['gravePublisherArchiveSha256'] for entry in locked), 'Grave publisher archive differs from reviewed lock'
if args.compass_delivery:
    plan['compassScopeApproved'] = compass_scope_record(recorded_approval) is not None
if not args.execute:
    print(json.dumps(plan, indent=2))
    raise SystemExit(0)
if not APPROVAL.exists():
    raise SystemExit('Native resource approval not recorded; no container started or budget altered')
approval = json.loads(APPROVAL.read_text())
assert approval['campaign'] == CAMPAIGN and approval['approved'] is True
assert approval['additionalSeconds'] == 1900
assert approval['amendments'][-1]['approved'] is True
assert approval['amendments'][-1]['newCapSeconds'] == 6257.79
assert approval['absoluteAutomatedCapSeconds'] == 6257.79
assert approval['absoluteAutomatedCapSeconds'] - approval['baselineAutomatedSeconds'] == approval['additionalSeconds']
assert approval['baselineAutomatedSeconds'] <= budget['automated_used_sec']
if args.compass_delivery:
    assert compass_scope_record(approval) is not None, 'No unconsumed compass run approval for this timeout'
# Task-local approved budget amendment only. The shared harness file/default1800s
# and prior storage campaign remain unchanged; all spend uses the SAME ledger.
harness.APPROVED_CAMPAIGN_ID = CAMPAIGN
harness.APPROVED_CAMPAIGN_CAP_SEC = approval['absoluteAutomatedCapSeconds']
original_setup = harness.setup_staging


def setup(folder, script, bank=None):
    original_setup(folder, script, None)
    manifest = folder / 'behavior_packs/economy_probe/manifest.json'
    data = json.loads(manifest.read_text())
    data['dependencies'] = [{'module_name': '@minecraft/server', 'version': '2.11.0-beta'},
                            {'module_name': '@minecraft/server-ui', 'version': '2.3.0-beta'},
                            {'module_name': '@minecraft/server-gametest', 'version': '1.0.0-beta'}]
    manifest.write_text(json.dumps(data))
    if restoring:
        restore_files(backup,folder)
        shutil.copyfile(script,folder/'behavior_packs/economy_probe/scripts/probe.js')
    else:
        shutil.copyfile(LEVEL, folder / 'worlds/Bedrock level/level.dat')
    items=folder/'behavior_packs/economy_probe/items'
    items.mkdir(parents=True,exist_ok=True)
    if not restoring:
        for name in ['bounty_compass.json','bank_card.json']:
            shutil.copyfile(ROOT/'server-addons/economy/economy_bp/items'/name,items/name)
    if args.grave_round_trip or args.arena_checkpoint or args.arena_checkpoint_protocol or args.arena_combat or args.arena_result_recovery or args.arena_two_versus_two or args.arena_recovery_capture or args.reward_recovery_capture or args.installed_wilderness or args.combat_log_capture or args.approved_absorption:
        # Exact publisher data plus current owned script overlay; isolated packs
        # preserve API-version and UUID boundaries rather than mocking the grave.
        archive=Path('/Users/lucasraicu/Downloads/server-packs/Gravestones V2.0.8.mcaddon')
        with zipfile.ZipFile(archive) as source:
            for name in source.namelist():
                pieces=Path(name).parts
                if not pieces or pieces[0] not in ('Grave_B','Grave_R') or name.endswith('/'):continue
                relative=Path(*pieces[1:])
                if relative.is_absolute() or '..' in relative.parts:raise ValueError('Unsafe publisher archive path')
                category='behavior_packs' if pieces[0]=='Grave_B' else 'resource_packs'
                target=folder/category/pieces[0]/relative
                target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(source.read(name))
        destination=folder/'behavior_packs/Grave_B'
        shutil.copyfile(ROOT/'server-addons/compatibility/vendor/grave/manifest.json',destination/'manifest.json')
        shutil.copytree(ROOT/'server-addons/compatibility/vendor/grave/scripts',destination/'scripts',dirs_exist_ok=True)
        # Register the simulated-player subtype in this script context too. This
        # dependency is test-only; no GameTest module is added to shipped packs.
        manifest_path=destination/'manifest.json';grave_manifest=json.loads(manifest_path.read_text())
        grave_manifest['dependencies'].append({'module_name':'@minecraft/server-gametest','version':'1.0.0-beta'})
        manifest_path.write_text(json.dumps(grave_manifest))
        entry=destination/'scripts/grave.js'
        entry.write_text("import '@minecraft/server-gametest';\n"+entry.read_text())
        if args.arena_recovery_capture:
            observer=destination/'scripts/qualification_restore_observer.js'
            observer.write_text("""// Test-only read-only observer in the Grave UUID context. Never shipped.
import {world,system} from '@minecraft/server';
import {ArenaRespawns} from './arena-respawn.js';
const records=new ArenaRespawns(world);
system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(event.id!=='qualification:arena_observe'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
 try{
  const query=JSON.parse(event.message);
  if(query.version!==1||typeof query.playerId!=='string'||query.playerId.length>128||typeof query.requestId!=='string'||query.requestId.length>128)return;
  world.getDimension('minecraft:overworld').runCommand('scriptevent qualification:arena_observed '+JSON.stringify({version:1,requestId:query.requestId,record:records.read(query.playerId)??null}));
 }catch(error){console.warn('[Qualification] Grave record observer: '+String(error));}
});
""")
            entry.write_text("import './qualification_restore_observer.js';\n"+entry.read_text())
        bp=json.loads((destination/'manifest.json').read_text())['header']
        rp=json.loads((folder/'resource_packs/Grave_R/manifest.json').read_text())['header']
        world_folder=folder/'worlds/Bedrock level'
        p=world_folder/'world_behavior_packs.json';packs=json.loads(p.read_text());packs.append({'pack_id':bp['uuid'],'version':bp['version']});p.write_text(json.dumps(packs))
        (world_folder/'world_resource_packs.json').write_text(json.dumps([{'pack_id':rp['uuid'],'version':rp['version']}]))
    if args.silent_movement:
        entities=folder/'behavior_packs/economy_probe/entities'
        entities.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(ROOT/'reviews/gemini-remediation-execution-2026-10-26/SILENT_STALKER_RESEARCH/generated/player.json',entities/'player.json')
    if args.damage_order:
        entities=folder/'behavior_packs/economy_probe/entities'
        entities.mkdir(parents=True,exist_ok=True)
        (entities/'minimum_health_probe.json').write_text(json.dumps({'format_version':'1.21.0','minecraft:entity':{'description':{'identifier':'qualification:minimum_health','is_spawnable':False,'is_summonable':True},'components':{'minecraft:health':{'value':20,'max':20,'min':1},'minecraft:physics':{},'minecraft:collision_box':{'width':0.6,'height':1.8},'minecraft:type_family':{'family':['qualification']}}}}))
    if args.fatal_sensor:
        entities=folder/'behavior_packs/economy_probe/entities';entities.mkdir(parents=True,exist_ok=True)
        for variant in ['on_damage','trigger','control']:
            components={'minecraft:health':{'value':20,'max':20},'minecraft:physics':{'has_gravity':False},'minecraft:collision_box':{'width':0.6,'height':1.8}}
            if variant!='control':
                trigger={'deals_damage':'no_but_side_effects_apply','on_damage':{'event':'qualification:ko','target':'self'}}
                (trigger['on_damage'] if variant=='on_damage' else trigger)['filters']={'test':'has_damage','subject':'self','value':'fatal'}
                components['minecraft:damage_sensor']={'triggers':[trigger]}
            definition={'format_version':'1.21.40','minecraft:entity':{'description':{'identifier':f'qualification:fatal_{variant}','is_spawnable':False,'is_summonable':True,'properties':{'qualification:ko':{'type':'bool','default':False}}},'components':components,'events':{'qualification:ko':{'set_property':{'qualification:ko':True}}}}}
            (entities/f'fatal_{variant}.json').write_text(json.dumps(definition))
    permissions = folder / 'config/default/permissions.json'
    permissions.parent.mkdir(parents=True, exist_ok=True)
    permissions.write_text(json.dumps({'allowed_modules': ['@minecraft/server', '@minecraft/server-ui', '@minecraft/server-gametest']}))
    if args.auction_current or args.isolated_auction:
        (folder/'resource_packs').mkdir(exist_ok=True) # Probe uses vanilla rewards; empty RP set is explicit.
    properties = folder / 'server.properties'
    properties.write_text(properties.read_text().replace('allow-cheats=false', 'allow-cheats=true'))


def validate(receipt):
    if not receipt:
        return ['missing actual native receipt']
    if args.remaining_powers:
        cases=receipt.get('cases',[])
        return [] if receipt.get('probe')=='native-remaining-powers-v1' and receipt.get('status')=='PASS' and len(cases)==3 and receipt.get('privateParticleApiAccepted') is True and receipt.get('privateParticleVisibilityQualified') is False and cases[0].get('fireTicks')==0 and all(0<c.get('fireTicks',0)<=50 and c.get('healthAfterBurn',100)<c.get('healthAfter',0) for c in cases[1:]) else ['Native remaining power port evidence incomplete']
    if args.silent_movement:
        return [] if receipt.get('probe')=='silent-movement-prototype-v1' and receipt.get('status')=='PASS_MOVEMENT_VIBRATION_ONLY' and receipt.get('nativeMovementVibrationQualified') is True and len(receipt.get('cases',[]))==4 else ['Native movement baseline/suppression/control/restoration incomplete']
    if args.approved_absorption:
        required=['nativeInstalledWildernessAuthorization','nativeInstalledTotemFirst','nativeAbsorptionSurvivalPreservesPhoenix','nativeInstalledPhoenixDurableFourHearts','nativeInstalledConfirmedDeathAndSpentRecovery']
        return [] if receipt.get('probe')=='native-approved-absorption-phoenix-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Approved native Absorption/Phoenix policy incomplete']
    if args.combat_log_capture:
        required=['nativeActualLeaveCaptureAndFence','nativeReboundProtocolActualGraveAndSinglePayment','nativeTaggedShutdownFixtureReady']
        return [] if receipt.get('probe')=='native-combat-log-capture-v1' and receipt.get('status')=='PASS' and receipt.get('authenticatedReconnectQualified') is False and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native combat-log capture incomplete']
    if args.combat_log_restore:
        required=['nativeStoppedCombatLogGraveAndOwner','nativeStoppedCombatLogNoDuplicatePayment','nativeTaggedShutdownNoPenaltyOrLegacyFallback']
        return [] if receipt.get('probe')=='native-combat-log-restore-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native combat-log stopped restore incomplete']
    if args.auction_current or args.isolated_auction:
        required=['nativeFullInventoryClaimUnchanged','nativeAll24ClaimsDeliveredAndColdRootReplayBlocked','nativePartialAndInterruptedClaimNoReplay']
        return [] if receipt.get('probe')=='native-current-auction-v1' and receipt.get('status')=='PASS' and len(receipt.get('claims',[]))==24 and len(receipt.get('rewards',[]))==24 and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Current native all24/failure proof incomplete']
    if args.auction_current_restore or args.isolated_auction_restore:
        return [] if receipt.get('probe')=='native-claim-stopped-restore-v1' and receipt.get('status')=='PASS' and receipt.get('restoredDays')==24 and receipt.get('replayNativeWrites')==0 and receipt.get('nativePartialAndInterruptedStoppedReplayBlocked') is True else ['Current native all24/failure stopped restore incomplete']
    if args.installed_wilderness:
        required=['nativeInstalledWildernessAuthorization','nativeInstalledTotemFirst','nativeInstalledPhoenixDurableFourHearts','nativeInstalledConfirmedDeathAndSpentRecovery']
        return [] if receipt.get('probe')=='native-installed-wilderness-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native installed wilderness qualification incomplete']
    if args.current_finance_timing:
        return [] if receipt.get('probe')=='native-current-finance-timing-v1' and receipt.get('status')=='PASS_MEASURED' and receipt.get('checks',{}).get('nativeTransferAccountingAndColdReplay') is True and len(receipt.get('samples',[]))==64 else ['Native current transfer timing incomplete']
    if args.reward_recovery_capture:
        required=['nativeFinancialTrophyCapacityAndObservedRecovery','nativePaidAndAutomaticCompassPersistenceFixture']
        return [] if receipt.get('probe')=='native-trophy-compass-capture-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native financial trophy/compass capture incomplete']
    if args.reward_recovery_restore:
        required=['nativeStoppedRewardStacksAndIdentities','nativeStoppedTrophiesNoReplay','nativeStoppedCompassEntitlementsAndAccounting']
        return [] if receipt.get('probe')=='native-trophy-compass-restore-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native trophy/compass stopped restore incomplete']
    if args.arena_recovery_capture:
        return [] if receipt.get('probe')=='native-arena-stopped-capture-v1' and receipt.get('status')=='PASS' and receipt.get('checks',{}).get('nativeSavedWinnerAndGraveReadyForStoppedBackup') is True else ['Native stopped arena capture fixture incomplete']
    if args.arena_recovery_restore:
        required=['nativeStoppedGraveContentsAndOwnerPreserved','nativeStoppedWinnerPaysExactlyOnce','nativeStoppedOfflineSpawnRecordsAndAcknowledgements']
        return [] if receipt.get('probe')=='native-arena-stopped-restore-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native stopped arena restore proof incomplete']
    if args.arena_two_versus_two:
        if args.arena_team_case!='standard':
            case_check='nativeSimultaneousFinalsFullRefunds' if args.arena_team_case=='simultaneous' else 'nativeDisconnectContinuesAndSoloClutchPays'
            return [] if receipt.get('probe')=='native-installed-arena-2v2-v1' and receipt.get('status')=='PASS' and receipt.get('teamCase')==args.arena_team_case and receipt.get('checks',{}).get(case_check) is True and receipt.get('checks',{}).get('nativePersonalArmorWearsNormally') is True else ['Native arena team failure case incomplete']
        required=['nativePersonalArmorWearsNormally','nativeTeamContinuesAfterFirstDeath','nativeEliminatedRespawnCannotFight','nativeWholeTeamDeathCorrectPayouts','nativeNoWildernessChangesOrDoublePayment']
        return [] if receipt.get('probe')=='native-installed-arena-2v2-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native2v2 arena qualification incomplete']
    if args.arena_result_recovery:
        required=['nativeInstalledAdmissionAndOpponentDamage','nativeSpectatorAndWantedProtection','nativeSpectatorPotionsAllowed','nativeTotemAndAbsorptionDoNotEndMatch','nativeSavedWinnerSurvivesFreshEngineReload','nativeConfirmedDeathGraveAndFinancialSettlement']
        return [] if receipt.get('probe')=='native-installed-arena-result-recovery-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native saved arena result recovery incomplete']
    if args.arena_potions:
        return [] if receipt.get('probe')=='native-arena-potion-observations-v1' and receipt.get('status')=='PASS_OBSERVATIONS' and len(receipt.get('cases',[]))==3 and receipt.get('observationsOnly') is True else ['Native spectator-potion observations incomplete']
    if args.arena_combat:
        required=['nativeInstalledAdmissionAndOpponentDamage','nativeSpectatorAndWantedProtection','nativeSpectatorPotionsAllowed','nativeTotemAndAbsorptionDoNotEndMatch','nativeConfirmedDeathGraveAndFinancialSettlement']
        return [] if receipt.get('probe')=='native-installed-arena-combat-v1' and receipt.get('status')=='PASS' and receipt.get('physicalCheckpointInputQualified') is False and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native installed arena combat integration incomplete']
    if args.arena_checkpoint_protocol:
        required=['nativeCheckpointServerProtocolAndAcknowledgement','nativeStagedActivationAcknowledged','nativeFullThirtySecondCountdown','nativeActivatedDeathAndHomeRestore']
        return [] if receipt.get('probe')=='native-arena-checkpoint-protocol-v1' and receipt.get('status')=='PASS' and receipt.get('physicalCheckpointInputQualified') is False and receipt.get('scriptedPortInput') is True and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native scripted-readiness server protocol qualification incomplete']
    if args.arena_checkpoint:
        required=['nativeCheckpointInteractionAndAcknowledgement','nativeStagedActivationAcknowledged','nativeFullThirtySecondCountdown','nativeActivatedDeathAndHomeRestore']
        return [] if receipt.get('probe')=='native-arena-checkpoint-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native checkpoint/countdown qualification incomplete']
    if args.grave_round_trip:
        required=['nativeGravePackAcknowledgesAdmission','nativeActualDeathPreservesXpAndGraveItems','nativeActualRespawnRestoresHome','nativeOriginalGraveContentsRecovered','nativeSurvivorAndUnsetSpawnRestore']
        return [] if receipt.get('probe')=='native-grave-round-trip-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native actual Grave/XP/respawn round trip incomplete']
    if args.grave_recovery:
        required=['nativeFullInventoryKeepsContents','nativePartialAndRetryPreserveQuantity','nativeNonstackableOriginalMetadata','nativeFailedWritesFenceReplay','nativeStaleAndConfirmedDiscard']
        return [] if receipt.get('probe')=='native-grave-recovery-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native grave container recovery qualification incomplete']
    if args.fatal_sensor:
        return [] if receipt.get('probe')=='native-fatal-sensor-v1' and receipt.get('status')=='PASS' and len(receipt.get('cases',[]))==9 and receipt.get('observationsOnly') is True else ['Native fatal-sensor observation matrix incomplete']
    if args.compass_delivery:
        required=['nativePaidFullInventoryLockAndIdentity','nativePaidColdLedgerNoDuplicate','nativeThrowBeforeAfterNoBlindReplay','nativeInterruptedIntentHeld','nativeAutomaticLoginEntitlementAndDelivery','nativeOffhandAndExactRemoval']
        return [] if receipt.get('probe')=='native-compass-delivery-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native compass delivery/recovery qualification incomplete']
    if args.melee_critical:
        return [] if receipt.get('probe')=='native-melee-critical-v1' and receipt.get('status')=='PASS' and len(receipt.get('cases',[]))==6 else ['Native melee-critical observations incomplete']
    if args.arena_consumables:
        return [] if receipt.get('probe')=='native-arena-consumables-v1' and receipt.get('status')=='PASS' and len(receipt.get('cases',[]))==3 else ['Native actual arena consumable observations incomplete']
    if args.absorption_tracking:
        return [] if receipt.get('probe')=='native-absorption-tracking-v1' and receipt.get('status')=='PASS' and len(receipt.get('cases',[]))==5 else ['Native absorption tracking observations incomplete']
    if args.damage_order:
        return [] if receipt.get('probe')=='native-damage-order-v1' and receipt.get('status')=='PASS' and len(receipt.get('cases',[]))==6 and receipt.get('observationsOnly') is True else ['Native damage-order observations incomplete']
    if args.powers:
        return [] if receipt.get('probe')=='native-power-capabilities-v1' and receipt.get('status')=='PASS' and receipt.get('checks',{}).get('nativeHealthHungerSaturationReadback') is True and receipt.get('checks',{}).get('nativeTotemAfterBeforeHurt') is True else ['Native power capability observations incomplete']
    if args.storage_claims:
        required=['nativeCardsRejectForeignOwner','native80Pairs20ExclusiveColumns','nativeRequestsExactPendingAndWholeCollection','nativeExactRestockAndIsolatedBufferReturn','nativeSpecialQueueVisibleIdentityAndApproval','nativePartialAndInterruptedClaimNoReplay']
        return [] if receipt.get('probe')=='storage-claims-native-v1' and receipt.get('status')=='PASS' and all(receipt.get('checks',{}).get(key) is True for key in required) else ['Native storage/claim failure qualification incomplete']
    if args.restore_backup:
        return [] if receipt.get('probe')=='native-claim-stopped-restore-v1' and receipt.get('status')=='PASS' and receipt.get('restoredDays')==24 and receipt.get('replayNativeWrites')==0 else ['Stopped-world claim restore verification failed']
    if receipt.get('probe') != 'combat-finance-native-capabilities-v1':
        return ['wrong probe identity']
    # Inability to spawn actual native players is unqualified, never a mock PASS.
    if receipt.get('status') != 'PASS_TESTED_CAPABILITIES':
        return ['native player/financial capability qualification incomplete']
    required = ['realDiamondDepositAndTreasury', 'nativeCOWLotteryAtomicReadback', 'actualPlayerPreHurtIntercepted',
                'zeroSynchronousWorldWrites', 'noDoubleNativeNonlethalDamage', 'nativeInventoryAndEquipmentRetained']
    return [key + ' failed' for key in required if receipt.get('checks', {}).get(key) is not True]


harness.setup_staging = setup
harness.validate_receipt = validate
backup_folder=SCRATCH/('native-paired-backup-'+uuid.uuid4().hex[:10]) if args.capture_backup else None
def capture(container):
    collect(container,backup_folder,include_resource_packs=bool(args.arena_recovery_capture or args.reward_recovery_capture or args.combat_log_capture or args.auction_current or args.isolated_auction))
with harness.GlobalBDSLock():
    fresh=json.loads(APPROVAL.read_text())
    remaining_phase=bool(args.reward_recovery_capture or args.reward_recovery_restore or args.installed_wilderness or args.current_finance_timing)
    post_combat_log=bool(args.combat_log_capture or args.combat_log_restore or args.auction_current or args.auction_current_restore)
    phoenix_final=bool(args.approved_absorption or args.isolated_auction or args.isolated_auction_restore)
    scope='remaining-power-ports-v1' if args.remaining_powers else 'phoenix-stalker-final-v2' if args.silent_movement or phoenix_final else 'auction-current-final-restore-v1' if args.auction_current_restore else 'post-combat-log-source-v1' if post_combat_log else 'remaining-systems-acceptance-v1' if remaining_phase else 'arena-final-verification-v1'
    batch=next((entry for entry in fresh.get('scopeApprovals',[]) if entry.get('scope')==scope),None)
    assert batch and batch.get('approved') is True, 'Native batch approval missing'
    assert args.remaining_powers or args.silent_movement or phoenix_final or post_combat_log or remaining_phase or args.arena_two_versus_two or args.arena_recovery_capture or args.arena_recovery_restore, 'Phase outside approved native batches'
    assert 0 < args.timeout <= batch['maximumTimeoutSeconds'], 'Timeout exceeds approved batch limit'
    assert 0 <= batch['usedRuns'] < batch['maximumRuns'], 'Approved arena batch run limit reached'
    harness.check_budget_available('automated',str(budget_path),reserve_sec=args.timeout+140,campaign_id=CAMPAIGN)
    batch['usedRuns']+=1
    batch.setdefault('attempts',[]).append({'timeoutSeconds':args.timeout,'bundleSha256':plan['bundleSha256'],'phase':SCRIPT.name})
    pending=APPROVAL.with_suffix('.json.pending');pending.write_text(json.dumps(fresh,indent=2)+'\n');pending.replace(APPROVAL)
    if args.compass_delivery:
        harness.check_budget_available('automated',str(budget_path),reserve_sec=args.timeout+140,campaign_id=CAMPAIGN)
        fresh=json.loads(APPROVAL.read_text());grant=compass_scope_record(fresh)
        assert grant is not None, 'Compass run approval was consumed before obtaining the native lock'
        grant['usedRuns']=grant.get('usedRuns',0)+1
        grant.setdefault('attempts',[]).append({'timeoutSeconds':args.timeout,'bundleSha256':plan['bundleSha256'],'itemAssetsSha256':plan['itemAssetsSha256']})
        pending=APPROVAL.with_suffix('.json.pending');pending.write_text(json.dumps(fresh,indent=2)+'\n');pending.replace(APPROVAL)
    runroot = harness.validate_disposable_root(str(SCRATCH / ('combat-capabilities-' + uuid.uuid4().hex[:10])))
    result = harness.run_bds_harness(runroot, None, args.timeout, SCRIPT, budget_file=str(budget_path), campaign_id=CAMPAIGN,artifact_collector=capture if backup_folder else None,interactive_console=bool(backup_folder or restoring))
result.update(plan)
result['approvalRecorded'] = True
result['pairedBackupPath']=str(backup_folder) if backup_folder else None
result['restoredBackupPath']=str(backup) if restoring else None
result['scratchPath'] = str(runroot)
result['clientRenderingQualified'] = False
result['graveLogoutCustodyQualified'] = False
result['silentStalkerQualified'] = False
(BASE / 'NATIVE_CAPABILITY_RESULT.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result, indent=2))
raise SystemExit(0 if result.get('status') == 'PASS' else 1)
