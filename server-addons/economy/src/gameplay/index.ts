import {installStorageBuilder} from "./storage_builder.js";
/**
 * Central Bank & Player Economy — Gameplay UI & Integrations Entry Point
 * Wires interaction listeners, forms, terminal displays, and milestones companion.
 */

import { world, system, type CustomCommandRegistry } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";
import { createPlatform } from "../runtime/platform.js";
import { openTellerMenu } from "./teller_ui.js";
import { handleStallInteraction } from "./stall_ui.js";
import { openTerminalLeaderboard } from "./leaderboard_ui.js";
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

export { createPlatform };
export { registerCustomCommands as registerGameplayCommands };
export { openTellerMenu } from "./teller_ui.js";
export { handleStallInteraction } from "./stall_ui.js";
export { openTerminalLeaderboard } from "./leaderboard_ui.js";
export { openCardUI } from "./card_ui.js";
export { openAdminMenu } from "./admin_ui.js";
export { ServerMilestonesCompanion } from "./advancements.js";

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

  // Initialize milestones companion (#1 to #8)
  milestonesCompanion = new ServerMilestonesCompanion(platform);
  installVendorMilestoneBridges(platform, milestonesCompanion);
  milestonesCompanion.initialize();
  setAdminMilestonesCompanion(milestonesCompanion);

  // Initialize chat listeners and periodic broadcasts
  initializeChatAndBroadcasts(platform);
  installWealthHud(platform);
  installPortableItemProtection();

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

      // Terminal / Lectern check
      if (platform.bank.isTerminal(block)) {
        // CANCELED: suppress vanilla lectern book interface
        event.cancel = true;

        system.run(() => {
          openTerminalLeaderboard(event.player, platform, 0);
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
