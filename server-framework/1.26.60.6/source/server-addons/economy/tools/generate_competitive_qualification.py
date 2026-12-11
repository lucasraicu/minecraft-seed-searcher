"""Generate runtime gates only from exact-source integrated native evidence.
No native execution, world access or deployment. Missing/stale proof closes gates.
Physical client acceptance remains a separate release condition.
"""
from pathlib import Path
import argparse,hashlib,json,importlib.util,re

BASE=Path(__file__).resolve().parents[1]
VERSION=BASE.parents[2]
REVIEW=BASE.parents[1]/'reviews/competitive-survival-2026-10-28'
OUTPUT=BASE/'src/runtime/competitive_qualification.ts'
REPORT=BASE/'generated/competitive-native-qualification.json'
PREFIX='source/server-addons/economy/'
GENERATED_GATE=PREFIX+'src/runtime/competitive_qualification.ts'
GENERATED_GATES=(GENERATED_GATE,PREFIX+'src/runtime/bank_setup_evidence.ts',PREFIX+'src/runtime/auction_qualification.ts')
GATE_GENERATORS=(PREFIX+'tools/generate_competitive_qualification.py',PREFIX+'tools/generate_bank_setup.py',PREFIX+'tools/packaging/auction_qualification.py')
PROOF_HELPER='source/reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py'
NATIVE_PROBE='behavior_packs/economy_probe/scripts/probe.js'
PACK_ROOTS=('behavior_packs/','resource_packs/')
SCOPES={
 'teamLand':('nativeTeamGraceAndPrivateReclaim','nativeStoppedTeamGraceExpiry'),
 'selfServe':('nativeSelfServePrechargeInterrupted','nativeSelfServeStoppedRollback','nativeSelfServeBuiltChargedAndReleased'),
 'arenaHeight':('nativeBackedArenaHeightMove','nativeArenaMovePartialRecoveryFence','nativeArenaMoveHeldStoppedRecovery','nativeArenaMoveRestartGeometry'),
 'shelf':('nativePrivateAppendCapture','nativePrivateAppendStoppedContinuity','nativeListingStockLoanRecallConservation','nativeListingLastDisplayedOriginalSale','nativeListingShelfMixedPackAndRestock','nativeListingLegacySampleMigration','nativeListingLoanStoppedRecovery','nativeServiceNineOwnedSamples','nativeSixDisplaySlotsWithin162','nativeServiceRotationAndRelinkFence','nativeServiceOriginalMetadataAndAllReturns','nativeServiceColdReplyLossRecovery','nativeExtractionDamageProtected','nativeSampleClosureAndEmptyTransit','noSurfaceTransferMachinery','nativeStoppedLoadedShelfRecovery'),
 'catalog':('nativeAllTierSingleListingStock','nativeFragmentedInventoryStockIdentity','native193ArrowConservation','nativeSixComponentPackCheckout','nativeBasePriceActualTax','nativeCatalogPartialDeliveryRecovery','nativeCatalogStoppedReplay','nativeCatalogCompletePackRestock','nativeCatalogTierOwnerAccess'),
 'cache':('nativeHuntingCacheOrdinaryRecipe','nativeFullHuntingCacheDelivery','nativeHuntingCacheRestartNoReplay','nativeHuntingCacheUncertainHeld','nativePlaceableCacheMemberAndBase','nativePlaceableCacheSingleChest','nativePlaceableCacheRestoreOnce'),
 'staffReserve':('nativeStaffReserveSitePlacement','nativeStaffReserveActualDiamondBacking','nativeStaffReserveNamedDiamondExcluded','nativeStaffReserveUncertainHeld','nativeStaffReservePermissionAndSession','nativeStaffReserveStoppedRecovery'),
 'practice':('nativeAllFiveArenaFormats','nativeArenaAbsorptionAndTotem','nativeArenaGraveXpEntranceAndPersonalSpawn','nativePracticeSafeExitVitalsAndGear','nativeArenaRosterBoundaryAndSharedReservation','nativePracticeStoppedReturnRecovery'),
 'policy':('nativeLicensedCounterAfterFortySeconds','nativeCounterStoppedOnce','nativeVersionedOldAndNewPromises','nativeOrdinaryPvpBilateralClaimsAndShield','nativeProtectedBaseDeparture','nativeEveningFreezeBeforePayout','nativeWeeklyTieFeeSharesAndTaxWeeks','nativeCompetitionStoppedRecovery'),
}
RESTORE_CHECKS={'teamLand':('nativeStoppedTeamGraceExpiry',),'selfServe':('nativeSelfServeStoppedRollback','nativeSelfServeBuiltChargedAndReleased'),'arenaHeight':('nativeArenaMoveRestartGeometry',),'shelf':('nativeStoppedLoadedShelfRecovery','nativeListingLoanStoppedRecovery','nativePrivateAppendStoppedContinuity'),'catalog':('nativeCatalogStoppedReplay',),'cache':('nativeHuntingCacheRestartNoReplay','nativePlaceableCacheRestoreOnce'),'staffReserve':('nativeStaffReserveStoppedRecovery',),'practice':('nativePracticeStoppedReturnRecovery',),'policy':('nativeCompetitionStoppedRecovery','nativeCounterStoppedOnce')}
FILES={
 'teamLand':('core/teams.ts','core/team_bases.ts','runtime/team_base_bridge.ts'),
 'selfServe':('runtime/stall_placement.ts','runtime/storefronts.ts','gameplay/stall_selection.ts','core/player_services.ts'),
 'arenaHeight':('core/arena_relocation.ts','runtime/arena_height_move.ts','runtime/arena_relocation_state.ts','runtime/civic_placement_claims.ts','gameplay/arena_height_move_ui.ts'),
 'shelf':('runtime/shelf_displays.ts','runtime/bank_storage.ts','runtime/display_sample_identity.ts','runtime/listing_shelves.ts','core/registered_storage.ts','gameplay/listing_shelf_transaction.ts','gameplay/display_samples_ui.ts'),
 'catalog':('gameplay/inventory_stock.ts','gameplay/market_owner_ui.ts','runtime/listing_shelves.ts','core/market_listing.ts','core/market_recovery.ts','core/restock_engine.ts','runtime/inventory.ts','runtime/restock_custody.ts','core/registered_storage.ts'),
 'cache':('core/weekly_cache.ts','runtime/weekly_cache.ts','gameplay/place_hunting_cache.ts'),
 'staffReserve':('core/treasury_reserve.ts','runtime/treasury_reserve.ts','runtime/staff_reserve_bank.ts'),
 'practice':('core/arena_relocation.ts','runtime/arena_height_move.ts','runtime/arena_relocation_state.ts','gameplay/arena_height_move_ui.ts','core/combat_services.ts','core/colosseum_engine.ts','runtime/combat_runtime.ts','gameplay/combat_integration.ts','gameplay/arena_checkpoint.ts','gameplay/practice_return.ts'),
 'policy':('core/combat_services.ts','core/competitive_policy.ts','core/weekly_competition.ts','core/evening_coordinator.ts','gameplay/combat_log_native.ts','gameplay/financial_gameplay.ts','gameplay/competition_setup.ts'),
}
ARTIFACTS={
 'teamLand':tuple('source/server-addons/compatibility/vendor/landclaim/scripts/'+name for name in ('team-bases.js','database.js','protection-manager.js')),
 'selfServe':(PREFIX+'config/storefront-layout.json',PREFIX+'config/bank-setup-layout.json'),
 'arenaHeight':(PREFIX+'economy_bp/structures/economy/arena_colosseum.mcstructure','source/server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js'),
 'shelf':tuple(PREFIX+name for name in ('economy_bp/entities/display_extractor.json','economy_rp/entity/display_extractor.entity.json','economy_rp/models/entity/economy_display_extractor.geo.json','config/shelf-workspace.json','config/storefront-layout.json')),
 'catalog':(PREFIX+'config/bank-setup-layout.json',),
 'cache':(PREFIX+'economy_bp/items/hunting_cache.json',PREFIX+'economy_rp/textures/items/hunting_cache.png','source/server-addons/compatibility/vendor/landclaim/scripts/cache-placement.js','source/server-addons/compatibility/vendor/landclaim/scripts/team-bases.js'),
 'staffReserve':('source/server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js',),
 'practice':tuple('source/server-addons/compatibility/vendor/grave/scripts/'+name for name in ('arena-respawn.js','grave.js','grave-recovery-menu.js','menu-inventory.js')),
 'policy':tuple('source/server-addons/compatibility/vendor/landclaim/scripts/'+name for name in ('combat-policy.js','departure-safety.js','protection-manager.js')),
}
COMMON=tuple(PREFIX+'src/'+name for name in ('core/engine.ts','core/types.ts','core/storage.ts','core/financial_gateway.ts','runtime/menu_inventory.ts'))+('source/server-addons/compatibility/shared/menu-inventory.js',)+GATE_GENERATORS
FUNCTIONS={'teamLand':'isNativeTeamLandQualified','selfServe':'isNativeSelfServeQualified','arenaHeight':'isNativeArenaHeightMoveQualified','shelf':'isNativeShelfDisplayQualified','catalog':'isNativeCatalogQualified','cache':'isNativeHuntingCacheQualified','staffReserve':'isNativeStaffReserveQualified','practice':'isNativePracticeQualified','policy':'isNativeCompetitivePolicyQualified'}
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def registered_native_images(version_root):
 """Image ids whose native results are acceptable: every registered machine profile
 (runtime/native_profile.py), or the single runtime/IMAGE.json pin in older trees."""
 module_path=version_root/'runtime/native_profile.py'
 if module_path.is_file():
  import importlib.util
  spec=importlib.util.spec_from_file_location('native_profile_gate',module_path)
  module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  return module.registered_image_ids(version_root)
 return {json.loads((version_root/'runtime/IMAGE.json').read_text())['id']}

def check_menu_boundary(manifest,inputs,version,economy_dir=None):
 # Historical captures used a full closure. No exclusion is inferred for them.
 source=PREFIX+'src/gameplay/ui/menu_labels.ts'
 checker=PREFIX+'tools/menu_label_boundary.py'
 base=Path(economy_dir) if economy_dir is not None else version/PREFIX
 if 'presentationOnly' not in manifest:
  if (base/'src/gameplay/ui/menu_labels.ts').exists() and source not in inputs:raise ValueError('Unverified menu label exclusion')
  return
 pinned=(checker,PREFIX+'src/gameplay/arena_modes_ui.ts',PREFIX+'src/gameplay/teller_ui.ts',PREFIX+'src/gameplay/ui/menu.ts')
 if manifest['presentationOnly']!=[source] or source in inputs or not all(name in manifest['inputs'] and manifest['inputs'][name]==inputs.get(name) for name in pinned):
  raise ValueError('Invalid presentation exclusion or missing pinned consumers')
 path=base/'tools/menu_label_boundary.py'
 if sha(path)!=inputs[checker]:raise ValueError('Presentation checker changed')
 spec=importlib.util.spec_from_file_location('verified_menu_label_boundary',path)
 module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);module.validate(base)

def read_result(path,version,economy_dir=None):
 result=json.loads(path.read_text())
 if not isinstance(result,dict):raise ValueError('Native result must be an object')
 receipt=result.get('receipt')
 if result.get('status')!='PASS' or result.get('errors')!=[] or not isinstance(receipt,dict) or receipt.get('status')!='PASS' or receipt.get('probe')!='competitive-integrated-v1':raise ValueError('Integrated native receipt is missing or failed')
 pinned=result.get('imagePinned')
 if not isinstance(pinned,dict) or pinned.get('id') not in registered_native_images(version):raise ValueError('Pinned native engine changed')
 inputs=result.get('inputs');staged=result.get('stagedPackHashes')
 if not isinstance(inputs,dict) or not inputs or not isinstance(staged,dict) or not staged or any(not isinstance(name,str) or Path(name).is_absolute() or '..' in Path(name).parts or not name.startswith(PACK_ROOTS) or not isinstance(digest,str) or not re.fullmatch('[a-f0-9]{64}',digest) for name,digest in staged.items()) or not all(any(name.startswith(root) for name in staged) for root in PACK_ROOTS):raise ValueError('Actual native source or paired pack hashes missing')
 for name,digest in inputs.items():
  if not isinstance(name,str) or not isinstance(digest,str) or not re.fullmatch('[a-f0-9]{64}',digest):raise ValueError('Invalid native source hash')
  current=(Path(economy_dir)/name[len(PREFIX):] if economy_dir is not None and name.startswith(PREFIX) else version/name).resolve()
  root=Path(economy_dir).resolve() if economy_dir is not None and name.startswith(PREFIX) else version.resolve()
  if Path(name).is_absolute() or not current.is_relative_to(root) or not current.is_file() or current.is_symlink() or sha(current)!=digest:raise ValueError('Native input changed: '+name)
 if any(gate in inputs for gate in GENERATED_GATES):raise ValueError('Generated qualification flags must be excluded explicitly from their own evidence closure')
 if result.get('excludedGeneratedGates')!=list(GENERATED_GATES):raise ValueError('Generated gate exclusions differ from the three reviewed generated qualification modules')
 if not all(generator in inputs for generator in GATE_GENERATORS):raise ValueError('A generated gate exclusion is missing its exact generator source')
 manifest_name=result.get('nativeSourceManifest');manifest_path=(version/str(manifest_name)).resolve()
 if not isinstance(manifest_name,str) or not manifest_path.is_relative_to(version.resolve()) or inputs.get(manifest_name)!=sha(manifest_path):raise ValueError('Native source manifest is not bound to this execution')
 manifest=json.loads(manifest_path.read_text())
 if not isinstance(manifest,dict) or not isinstance(manifest.get('inputs'),dict):raise ValueError('Native build closure is malformed')
 check_menu_boundary(manifest,inputs,version,economy_dir)
 if result.get('bundleSha256')!=manifest.get('bundleSha256') or not all(inputs.get(name)==digest for name,digest in manifest.get('inputs',{}).items()):raise ValueError('Native execution/build provenance changed')
 if not manifest.get('inputs') or not isinstance(manifest.get('bundleSha256'),str):raise ValueError('Native build closure is missing')
 if not any(name.endswith('.js') and digest==manifest['bundleSha256'] for name,digest in inputs.items()):raise ValueError('Executed native bundle is missing')
 if result.get('nativeProbePath')!=NATIVE_PROBE or staged.get(NATIVE_PROBE)!=manifest['bundleSha256']:raise ValueError('Staged native entry point differs from the bound executable bundle')
 return result

def paired_files(metadata):
 """Files actually restored by the stopped-world helper, before the new probe
 replaces the archived entry point. Logs are evidence, not restore inputs."""
 return {row['path']:row['sha256'] for row in metadata['files'] if row['path'].startswith(('worlds/','behavior_packs/','resource_packs/','config/')) or row['path']=='server.properties'}

def verify_paired_execution(capture,result,metadata):
 files=paired_files(metadata)
 packs={name:digest for name,digest in files.items() if name.startswith(PACK_ROOTS)}
 if capture['stagedPackHashes']!=packs:raise ValueError('Clean stopped backup differs from the packs actually executed during capture')
 if result.get('restoredFileHashes')!=files:raise ValueError('Restore did not verify every paired world, pack and configuration file before launch')
 restored=result['stagedPackHashes']
 if set(restored)!=set(packs) or any(restored[name]!=digest for name,digest in packs.items() if name!=NATIVE_PROBE):raise ValueError('Restore changed a paired pack outside its explicit native probe entry point')

def qualify(scope,candidates,version=VERSION,economy_dir=None):
 required=set(COMMON)|set(ARTIFACTS[scope])|{PREFIX+'src/'+name for name in FILES[scope]}|{PREFIX+'tools/generate_competitive_qualification.py',PROOF_HELPER}
 for path in candidates:
  try:
   result=read_result(path,version,economy_dir);checks=result['receipt'].get('checks',{})
   if not isinstance(checks,dict):continue
   if not required.issubset(result['inputs']) or not all(checks.get(name) is True for name in RESTORE_CHECKS[scope]):continue
   # Each feature needs its actual stopped paired capture and restore. A cold
   # service object is useful evidence but cannot stand in for a process restart.
   capture_name=result.get('pairedCaptureResult');capture_path=(version/str(capture_name)).resolve()
   if not isinstance(capture_name,str) or not capture_path.is_relative_to(version.resolve()) or not capture_path.is_file():continue
   capture=read_result(capture_path,version,economy_dir)
   captured_checks=capture['receipt'].get('checks',{})
   if scope=='arenaHeight':
    fp=(version/str(capture.get('nativeHeightFaultResult'))).resolve();rp=(version/str(capture.get('nativeHeightFaultRestoreResult'))).resolve()
    if not fp.is_relative_to(version.resolve()) or not rp.is_relative_to(version.resolve()) or sha(fp)!=capture.get('nativeHeightFaultResultSha256') or sha(rp)!=capture.get('nativeHeightFaultRestoreResultSha256'):continue
    fault=read_result(fp,version,economy_dir);cold=read_result(rp,version,economy_dir)
    if not isinstance(fault['receipt'].get('checks'),dict) or not isinstance(cold['receipt'].get('checks'),dict):continue
    if fault['receipt']['checks'].get('nativeArenaMovePartialRecoveryFence') is not True or cold['receipt']['checks'].get('nativeArenaMoveHeldStoppedRecovery') is not True or cold.get('pairedCaptureResult')!=str(fp.relative_to(version.resolve())):continue
    fault_helper_spec=importlib.util.spec_from_file_location('height_fault_pair',version/PROOF_HELPER);fault_helper=importlib.util.module_from_spec(fault_helper_spec);fault_helper_spec.loader.exec_module(fault_helper)
    fault_meta=fault_helper.verify_backup(Path(fault['pairedBackupPath']));verify_paired_execution(fault,cold,fault_meta)
    captured_checks={**captured_checks,'nativeArenaMovePartialRecoveryFence':True,'nativeArenaMoveHeldStoppedRecovery':True}

   if not isinstance(captured_checks,dict) or not required.issubset(capture['inputs']) or not all(({**captured_checks,**checks}).get(name) is True for name in SCOPES[scope]):continue
   if not capture.get('pairedBackupPath') or capture['pairedBackupPath']!=result.get('restoredBackupPath') or not result.get('restoredBackupManifestSha256'):continue
   if capture['inputs'].get(PREFIX+'src/core/engine.ts')!=result['inputs'].get(PREFIX+'src/core/engine.ts'):continue
   if captured_checks.get('nativeStoppedPairedCapture') is not True:continue
   backup=Path(capture['pairedBackupPath']);manifest_path=backup/'paired_backup.json'
   if capture.get('pairedBackupManifestSha256')!=sha(manifest_path) or result['restoredBackupManifestSha256']!=sha(manifest_path):continue
   spec=importlib.util.spec_from_file_location('competitive_backup_verification',version/PROOF_HELPER);helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
   metadata=helper.verify_backup(backup)
   if metadata.get('resourcePacksIncluded') is not True:continue
   verify_paired_execution(capture,result,metadata)
   return {'qualified':True,'reason':'Exact-source integrated native capture and stopped restore passed. Client acceptance remains separate.','result':str(path.relative_to(version)),'resultSha256':sha(path),'captureResult':capture_name,'captureSha256':sha(capture_path)}
  except (ValueError,KeyError,TypeError,OSError,json.JSONDecodeError):continue
 return {'qualified':False,'reason':'Current-source integrated native capture and stopped-restore proof is missing or stale.'}

def report(economy_dir=None,version=VERSION,review=REVIEW):
 candidates=sorted(review.glob('RESULT_competitive_*.json'),reverse=True)
 return {'version':1,'engine':'1.26.60.6','clientQualified':False,'features':{scope:qualify(scope,candidates,version,economy_dir) for scope in SCOPES}}
def fingerprint(value):return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def runtime(value):
 lines=['// Generated by tools/generate_competitive_qualification.py; source/evidence checks are mandatory.','// Native feature proof never implies physical client or deployment acceptance.']
 lines.append('export const COMPETITIVE_NATIVE_PROOF_SHA256='+json.dumps(fingerprint(value))+';')
 for scope,function in FUNCTIONS.items():lines.append(f'export function {function}():boolean {{return {str(value["features"][scope]["qualified"]).lower()};}}')
 return '\n'.join(lines)+'\n'
def generate():
 value=report();REPORT.parent.mkdir(parents=True,exist_ok=True);REPORT.write_text(json.dumps(value,indent=2)+'\n');OUTPUT.write_text(runtime(value));return value
def check(economy_dir=None):
 base=Path(economy_dir) if economy_dir else BASE;value=report(base)
 if json.loads((base/'generated/competitive-native-qualification.json').read_text())!=value or (base/'src/runtime/competitive_qualification.ts').read_text()!=runtime(value):raise ValueError('Generated competitive gates differ from current verified evidence; regenerate before building')
 return value
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('--check',action='store_true');args=parser.parse_args();value=check() if args.check else generate()
 print(json.dumps({name:feature['qualified'] for name,feature in value['features'].items()}))
