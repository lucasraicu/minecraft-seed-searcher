import {installCivicGuard} from './civic_guard.js';
import {civicFixture} from '../runtime/civic_zones.js';
import {installBankWelcome} from './bank_entry.js';
import {installBankWallScreens} from './bank_wall_screens.js';
import {installFinancialMilestones} from './financial_milestones.js';
import {openSpecialRequestsMenu,type RequestBoardAnchor} from './special_requests_ui.js';
import {installStorageBuilder} from "./storage_builder.js";
/**
 * Central Bank & Player Economy — Gameplay UI & Integrations Entry Point
 * Wires interaction listeners, forms, terminal displays, and milestones companion.
 */

import { world, system, type CustomCommandRegistry, type Player } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import type { EconomyPlatform } from "./types.js";
import { createPlatform } from "../runtime/platform.js";
import { openTellerMenu } from "./teller_ui.js";
import { handleStallInteraction } from "./stall_ui.js";
import { openTerminalLeaderboard, openMarketBoardDirectory } from "./leaderboard_ui.js";
import { openCardUI } from "./card_ui.js";
import { installWealthHud } from "./wealth_hud.js";
import { installPortableItemProtection } from "./portable_items.js";
import {
  registerCustomCommands,
  initializeChatAndBroadcasts,
} from "./chat_and_commands.js";
import { setAdminMilestonesCompanion } from "./admin_recovery_tools.js";
import { installVendorMilestoneBridges } from "./vendor_milestone_bridges.js";
import { ServerMilestonesCompanion } from "./advancements.js";
import { installCombatAndBountySubsystem, loadCommissionedZoneConfig } from "./combat_integration.js";
import { installSaleNotices } from './sale_notices.js';
import {installBankBayLabels} from './bank_bay_labels.js';
import {installStorefrontSetup,isStorefrontLinking} from './storefront_setup.js';
import { installFinancialGameplay, handleFinancialCommand, authorizedCivicArenaAttack } from './financial_gameplay.js';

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

/**
 * Initializes and starts all gameplay UI interactions.
 * Called once during world-ready execution (system.run), NOT during early startup.
 */
export function startGameplay(platform: EconomyPlatform): void {
  if (gameplayStarted) return;
  gameplayStarted = true;
  installStorageBuilder(platform);
  installBankWelcome(platform);
  installBankWallScreens(platform);
  installBankBayLabels(platform);
  installStorefrontSetup(platform);

  // Initialize milestones companion (#1 to #8)
  milestonesCompanion = new ServerMilestonesCompanion(platform);
  installVendorMilestoneBridges(platform, milestonesCompanion);
  installFinancialMilestones(platform,milestonesCompanion);
  milestonesCompanion.initialize();
  setAdminMilestonesCompanion(milestonesCompanion);

  // Initialize chat listeners and periodic broadcasts
  initializeChatAndBroadcasts(platform);
  installWealthHud(platform);
  installPortableItemProtection(platform);
  installSaleNotices(platform);

  // Initialize Colosseum, Bounty Board, and Royal Expansion Subsystem
  world.afterEvents.playerSpawn.subscribe(event=>{
    if(event.initialSpawn)event.player.sendMessage('§eServer test status: arena matches and hit-triggered wilderness powers remain unavailable pending combined native qualification. Bank/economy services require operator commissioning.');
  });
  installFinancialGameplay(platform);
  installCivicGuard(authorizedCivicArenaAttack);
  const commissionedZone = loadCommissionedZoneConfig();
  installCombatAndBountySubsystem(platform, {
    zoneConfig: commissionedZone,
    financialPort: {
      get isQualified(): boolean {
        const diag = platform.engine?.getDiagnostics();
        return !!diag && diag.healthy && diag.invariantHolds && diag.discrepancyCoins === 0;
      },
    },
    nativeCustodyPort: {
      get isQualified(): boolean {
        return false;
      },
    },
  });

  // 1. Teller NPC interaction listener
  world.beforeEvents.playerInteractWithEntity.subscribe((event) => {
    try {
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
        if(civic==='lottery')void handleFinancialCommand(event.player,'!lottery');
        else if(civic==='bounty')void handleFinancialCommand(event.player,'!bounty');
        else event.player.sendMessage('§eWorld Map Monument: the final Day0 maps must be populated and locked by an operator after town placement.');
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
    } catch {
      // Ignore errors in event callback
    }
  });

  // 3. Bank card item use listener
  world.beforeEvents.itemUse.subscribe((event) => {
    try {
      if (event.itemStack.typeId === "economy:bank_card") {
        event.cancel = true;

        system.run(() => {
          openCardUI(event.source, platform);
        });
      }
    } catch {
      // Ignore errors in event callback
    }
  });
}

async function openJobBoardMenu(player: Player, platform: EconomyPlatform, anchor:RequestBoardAnchor): Promise<void> {
  const form = new ActionFormData()
    .title("§6Central Job Board")
    .body("§eChoose a service to access:\n\n§7• Item Special Requests: Post or fulfill player item orders\n§7• PvP Bounty Board: Track and hunt wanted outlaws")
    .button("§eItem Special Requests\n§8Community item requests", "textures/items/book_written")
    .button("§cPvP Bounty Board\n§8Active player bounties & rampages", "textures/items/iron_sword")
    .button("§cClose", "textures/ui/cancel");

  const res = await form.show(player);
  if (res.canceled || res.selection === undefined) return;

  if (res.selection === 0) {
    await openSpecialRequestsMenu(player, platform, anchor);
  } else if (res.selection === 1) {
    await handleFinancialCommand(player, "!bounty");
  }
}
