/**
 * Central Bank & Player Economy — Runtime Bootstrap & Integration Main
 * Implements startup command registration and world-ready gameplay initialization.
 */

import { system, type StartupEvent } from "@minecraft/server";
import { createPlatform, startGameplay, registerGameplayCommands } from "./gameplay/index.js";

// 1. Register namespaced custom commands during startup beforeEvents (early execution)
system.beforeEvents.startup.subscribe((event: StartupEvent) => {
  try {
    registerGameplayCommands(event.customCommandRegistry);
  } catch {
    // Custom command registration fallback
  }
});

// 2. World-ready execution: initialize platform and wire gameplay interactions
system.run(() => {
  try {
    const platform = createPlatform();
    startGameplay(platform);
  } catch {
    // Guard against early execution errors
  }
});
