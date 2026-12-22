/** World-local economy bootstrap. Commissioning is an explicit operator action. */
import {spawnSimulatedPlayer} from "@minecraft/server-gametest";
import {installMapSurvey} from "./runtime/map_survey_controller.js";
import {SURVEY_OPTIONS} from "./runtime/map_tile_terrain.js";
import {SURVEYOR_NAME} from "./runtime/map_surveyor_identity.js";
import { GameMode, system, world } from "@minecraft/server";
import { createPlatform, startGameplay, registerGameplayCommands } from "./gameplay/index.js";
import { configureBankLayout } from "./runtime/bank.js";
import { BANK_LAYOUT } from "./runtime/layout.js";

let commandRegistrationSucceeded = false;
system.beforeEvents.startup.subscribe((event) => {
  try {
    registerGameplayCommands(event.customCommandRegistry);
    commandRegistrationSucceeded = true;
    console.warn("[ECONOMY_COMMANDS] registered");
  } catch (error) {
    console.error(`[ECONOMY_STARTUP_ERROR] Command registration failed: ${String(error)}`);
  }
});
system.run(() => {
  try {
    if (!commandRegistrationSucceeded) throw new Error("Command registration incomplete; gameplay remains closed");
    configureBankLayout(BANK_LAYOUT);
    const platform = createPlatform();
    startGameplay(platform);
    void installMapSurvey((dimension,point)=>spawnSimulatedPlayer({dimension,...point},SURVEYOR_NAME,
      SURVEY_OPTIONS.gameMode==='Spectator'?GameMode.Spectator:GameMode.Survival))
      .catch(error=>console.warn("[Town Map] Startup failed: "+String(error)));
    try {
      const asset = world.structureManager.get(BANK_LAYOUT.name);
      console.warn(`[ECONOMY_BANK_ASSET] ${JSON.stringify({ identifier: BANK_LAYOUT.name,
        available: Boolean(asset), size: asset?.size })}`);
    } catch (error) {
      console.warn(`[ECONOMY_BANK_ASSET] ${JSON.stringify({ identifier: BANK_LAYOUT.name,
        available: false, error: String(error) })}`);
    }
    for(const identifier of ['economy:arena_colosseum','economy:lottery_final','mystructure:nether_portal_hub']) {
      try {const asset=world.structureManager.get(identifier);console.warn(`[ECONOMY_CIVIC_ASSET] ${JSON.stringify({identifier,available:Boolean(asset),size:asset?.size})}`);}
      catch(error){console.warn(`[ECONOMY_CIVIC_ASSET] ${JSON.stringify({identifier,available:false,error:String(error)})}`);}
    }
    const status = JSON.parse(platform.status());
    console.warn(`[ECONOMY_RUNTIME] ${JSON.stringify({ ...status, commandsRegistered: true,
      chatAliasesAvailable: Boolean((world.beforeEvents as unknown as Record<string, unknown>).chatSend),
      bankStructureHash: BANK_LAYOUT.structureHash })}`);
    if (!status.commissioned) console.warn("[ECONOMY_SETUP] Bank is in maintenance. Operator: /economy:admin for placement, claim certification and commissioning.");
  } catch (error) {
    console.error(`[ECONOMY_STARTUP_ERROR] Gameplay initialization failed; keep trading closed: ${String(error)}`);
  }
});
