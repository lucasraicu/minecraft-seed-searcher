/**
 * BedrockAdvancements 2.0 entry point.
 * https://bedrockadvancements.com
 */
import { system, world } from "@minecraft/server";
import { VERSION } from "./version.js";
import { log, guard } from "./core/log.js";
import { loadSettings } from "./core/settings.js";
import { installProfileProgress } from "./profile-progress.js";
import { applyServerAdvancementProfile } from "./server-profile.js";
import { startStore } from "./core/store.js";
import { validate, allAdvancements, allTabs } from "./core/registry.js";
import "./core/triggers/builtin.js";
import { startNotifications } from "./features/notify.js";
import { registerCommands } from "./features/commands.js";
import { migrateV1 } from "./features/migrateV1.js";
import { startDiscord } from "./features/discord.js";
import { startLecterns } from "./features/lectern.js";
import { startBook } from "./features/book.js";
import { registerVanillaContent } from "./content/vanilla/index.js";
import { registerPlugins } from "./plugins/index.js";
import { startBridge } from "./api/bridge.js";
import { registerDefinitionComponents, loadItemDefinitions } from "./api/itemDefinitions.js";

// Definitions must exist before the world loads so commands and triggers see them.
registerVanillaContent();
registerPlugins();
registerCommands();
// Before the world loads, so registrations sent from other packs during startup aren't missed.
startBridge();
registerDefinitionComponents();

world.afterEvents.worldLoad.subscribe(() => {
  guard("startup", () => {
    // Data-only addons: definitions carried by items (read once, before progress loads).
    const items = guard("item definitions", loadItemDefinitions) ?? [];
    loadSettings();
    applyServerAdvancementProfile();
    startStore();
    installProfileProgress();
    startNotifications();
    startDiscord();
    startLecterns();
    startBook();
    migrateV1();
    const problems = validate();
    console.log(`§7[§aBedrock Advancements§7] - [§3v${VERSION}§7] - [§3Rob '§emyGen§3' Hall§7] - [§ewww.myGen.co.uk§7] - [§3Loaded successfully!§7]`);
    log.debug(`${allTabs().length} tabs, ${allAdvancements().length} advancements${items.length ? ` (${items.length} definition items)` : ""}${problems ? `, ${problems} definition problems (see above)` : ""}`);
  });
});
