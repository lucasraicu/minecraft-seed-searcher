import {gameplayPlayers,afterGameplaySpawn,installSurveyorProtection,isMapSurveyor} from '../runtime/map_surveyor_identity.js';
import {installMapWallDots} from './map_wall_dots.js';
import {arenaActorCommand,installArenaAttendant} from '../runtime/arena_attendant.js';
import {welcomeNewPlayer} from './start_guide.js';
import {installArenaHeightBackupBridge} from '../runtime/arena_height_move.js';
import {openMapSetupGuide} from './map_setup_ui.js';
import {installGazeboHost,gazeboHostAnchor} from '../runtime/gazebo_host.js';
import {openGazeboServices} from './gazebo_service.js';
import {routeBountyHostInteraction,retiredMonumentInteraction} from './gazebo_bounties.js';
import {openAdminMenu,graveRetentionWarning} from './admin_ui.js';
import {installCivicGuard} from './civic_guard.js';
import {civicFixture} from '../runtime/civic_zones.js';
import {installBankWelcome} from './bank_entry.js';
import {installBankTellerLabels} from './bank_teller_labels.js';
import {installBankWallScreens} from './bank_wall_screens.js';
import {installStructureSignCleanup} from '../runtime/structure_signs.js';
import {installFinancialMilestones} from './financial_milestones.js';
import {openSpecialRequestsMenu,type RequestBoardAnchor} from './special_requests_ui.js';
import {installStorageBuilder} from "./storage_builder.js";
import {syncCustomUiMirror} from "./ui/menu.js";
/**
 * Central Bank & Player Economy — Gameplay UI & Integrations Entry Point
 * Wires interaction listeners, forms, terminal displays, and milestones companion.
 */

import { world, system, PlayerPermissionLevel, type CustomCommandRegistry, type Player } from "@minecraft/server";

import type { EconomyPlatform } from "./types.js";
import { createPlatform } from "../runtime/platform.js";
import { openTellerMenu } from "./teller_ui.js";
import { handleStallInteraction } from "./stall_ui.js";
import { openTerminalLeaderboard, openMarketBoardDirectory } from "./leaderboard_ui.js";
import { openCardUI } from "./card_ui.js";
import { openRulesGuide } from "./rules_guide_ui.js";
import { installWealthHud } from "./wealth_hud.js";
import { installPortableItemProtection } from "./portable_items.js";
import {
  registerCustomCommands,
  initializeChatAndBroadcasts,
} from "./chat_and_commands.js";
import { setAdminMilestonesCompanion } from "./admin_recovery_tools.js";
import { installVendorMilestoneBridges } from "./vendor_milestone_bridges.js";
import { CURRENT_MILESTONE_IDS,ServerMilestonesCompanion } from "./advancements.js";
import { installCombatAndBountySubsystem, loadCommissionedZoneConfig, productionCombatReadiness, isCombatSubsystemOperational } from "./combat_integration.js";
import { installSaleNotices } from './sale_notices.js';
import {installBankBayLabels} from './bank_bay_labels.js';
import {installStorefrontSetup,isStorefrontLinking} from './storefront_setup.js';
import { installFinancialGameplay, handleFinancialCommand, authorizedCivicArenaAttack } from './financial_gameplay.js';
import { handleTellerBlockInteraction } from './teller_interaction.js';

export { createPlatform };
export { registerCustomCommands as registerGameplayCommands };
export { openTellerMenu } from "./teller_ui.js";
export { handleStallInteraction } from "./stall_ui.js";
export { openTerminalLeaderboard, openMarketBoardDirectory } from "./leaderboard_ui.js";
export { openCardUI } from "./card_ui.js";
export { openAdminMenu } from "./admin_ui.js";
export { ServerMilestonesCompanion } from "./advancements.js";
export * from "./combat_ui.js";
export * from "./slayer_standings.js";
export * from "./combat_integration.js";

let gameplayStarted = false;
let milestonesCompanion: ServerMilestonesCompanion | undefined;

export function handleGameplayItemUse(
  event: { source: Player; itemStack: { typeId: string }; cancel: boolean },
  platform: EconomyPlatform
): boolean {
  try {
    if (event.itemStack.typeId === 'economy:admin_tool') {
      event.cancel = true;
      if (event.source.playerPermissionLevel === PlayerPermissionLevel.Operator) {
        system.run(() => { void openAdminMenu(event.source, platform, true); });
      } else {
        event.source.sendMessage('§cThe Admin Tool requires server Operator permission.');
      }
      return true;
    }
    if (event.itemStack.typeId === 'economy:rules_guide') {
      event.cancel = true;
      system.run(() => { void openRulesGuide(event.source, platform, { retryOnBusy: true }); });
      return true;
    }
    if (event.itemStack.typeId === 'economy:bank_card') {
      event.cancel = true;
      system.run(() => { openCardUI(event.source, platform); });
      return true;
    }
  } catch {
    // Ignore errors in event callback
  }
  return false;
}

/**
 * Initializes and starts all gameplay UI interactions.
 * Called once during world-ready execution (system.run), NOT during early startup.
 */
export function startGameplay(platform: EconomyPlatform): void {
  if (gameplayStarted) return;
  gameplayStarted = true;
  // Vendor packs read the custom-menu switch from this scoreboard mirror.
  syncCustomUiMirror();
  installStorageBuilder(platform);
  installBankWelcome(platform);
  installBankWallScreens(platform);
  installStructureSignCleanup();
  installBankTellerLabels(platform);
  installSurveyorProtection();
  installMapWallDots();
  installGazeboHost();
  installArenaAttendant();
  installArenaHeightBackupBridge();
  installBankBayLabels(platform);
  installStorefrontSetup(platform);

  // Initialize milestones companion (#1 to #8)
  milestonesCompanion = new ServerMilestonesCompanion(platform);
  installVendorMilestoneBridges(platform, milestonesCompanion, { stalkerEncounters: false });
  installFinancialMilestones(platform,milestonesCompanion);
  milestonesCompanion.initialize();
  setAdminMilestonesCompanion(milestonesCompanion);

  // Initialize chat listeners and periodic broadcasts
  initializeChatAndBroadcasts(platform);
  installWealthHud(platform);
  installPortableItemProtection(platform);
  installSaleNotices(platform);

  // Initialize Colosseum, Bounty Board, and Royal Expansion Subsystem
  world.afterEvents.gameRuleChange.subscribe(({rule,value})=>{
    if(rule!=='keepInventory'||value!==false)return;
    for(const player of gameplayPlayers()){
      if(player.playerPermissionLevel===PlayerPermissionLevel.Operator)player.sendMessage(graveRetentionWarning);
    }
  });
  world.afterEvents.playerSpawn.subscribe(event=>afterGameplaySpawn(event.player,()=>{
    if(event.initialSpawn)welcomeNewPlayer(event.player);
    if(event.initialSpawn&&event.player.playerPermissionLevel===PlayerPermissionLevel.Operator&&world.gameRules?.keepInventory===false)
      event.player.sendMessage(graveRetentionWarning);
    if(event.initialSpawn&&!isCombatSubsystemOperational())event.player.sendMessage('§eArena and combat services are waiting for native qualification, bank commissioning or arena setup.');
  }));
  installFinancialGameplay(platform,player=>CURRENT_MILESTONE_IDS.filter(id=>milestonesCompanion!.isMilestoneConfirmed(player,id)).length);
  installCivicGuard(authorizedCivicArenaAttack);
  const commissionedZone = loadCommissionedZoneConfig();
  installCombatAndBountySubsystem(platform, {
    ...productionCombatReadiness(platform),
    zoneConfig: commissionedZone,
  });

  // 1. Teller NPC interaction listener
  world.beforeEvents.playerInteractWithEntity.subscribe((event) => {
    if(isMapSurveyor(event.player)){event.cancel=true;return;}
    try {
      const arenaCommand=arenaActorCommand(event.player,event.target);
      if(arenaCommand){
        event.cancel=true;const {player,target}=event;
        system.run(()=>{if(arenaActorCommand(player,target)===arenaCommand)void handleFinancialCommand(player,arenaCommand);});return;
      }
      const gazeboAnchor=gazeboHostAnchor(event.target);
      if(gazeboAnchor){event.cancel=true;system.run(()=>{void openGazeboServices(event.player,platform,gazeboAnchor);});return;}
      if(routeBountyHostInteraction(event))return;
      if (platform.bank.isTeller(event.target)) {
        // CANCELED: suppress default NPC dialog
        event.cancel = true;

        system.run(() => {
          openTellerMenu(event.player, platform);
        });
      }
    } catch {
      // Ignore errors in event callback
    }
  });

  // 2. Market stall chest & terminal lectern interaction listener
  world.beforeEvents.playerInteractWithBlock.subscribe((event) => {
    if(isMapSurveyor(event.player)){event.cancel=true;return;}
    try {
      if(isStorefrontLinking(event.player.id))return;
      const block = event.block;

      // Stall chest check
      if (platform.bank.stallAt(block)) {
        // CANCELED: suppress vanilla chest inventory opening
        event.cancel = true;

        system.run(() => {
          handleStallInteraction(event.player, block, platform, milestonesCompanion);
        });
        return;
      }

      const civic=civicFixture(block);
      if(civic){event.cancel=true;system.run(()=>{
        if(civic==='lottery')void openGazeboServices(event.player,platform,{dimension:block.dimension.id,...block.location});
        else if(civic==='bounty')retiredMonumentInteraction(event.player);
        else void openMapSetupGuide(event.player,{dimension:block.dimension.id,...block.location});
      });return;}

      // Terminal / Lectern / Wallboard check
      if (platform.bank.isTerminal(block)) {
        // CANCELED: suppress vanilla lectern book interface
        event.cancel = true;

        const typeId = block.typeId;
        system.run(() => {
          if (typeId === "economy:wealth_board") {
            openTerminalLeaderboard(event.player, platform, 0);
          } else if (typeId === "economy:market_board") {
            openMarketBoardDirectory(event.player, platform);
          } else if (typeId === "economy:job_board") {
            void openJobBoardMenu(event.player, platform, {dimension:block.dimension.id,...block.location});
          } else if (typeId === "economy:lottery_terminal") {
            handleFinancialCommand(event.player, "!lottery").catch(() => {});
          } else {
            openTerminalLeaderboard(event.player, platform, 0);
          }
        });
        return;
      }

      if (handleTellerBlockInteraction(event, platform)) {
        return;
      }
    } catch {
      // Ignore errors in event callback
    }
  });

  // 3. Server Card & portable item use listener
  world.beforeEvents.itemUse.subscribe((event) => {
    handleGameplayItemUse(event, platform);
  });
}

async function openJobBoardMenu(player: Player, platform: EconomyPlatform, anchor:RequestBoardAnchor): Promise<void> {
  await openSpecialRequestsMenu(player, platform, anchor);
}
