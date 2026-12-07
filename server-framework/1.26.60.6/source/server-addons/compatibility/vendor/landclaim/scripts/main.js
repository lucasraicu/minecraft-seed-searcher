import { installBankBridge } from "./bank-bridge.js";
import {installTeamBases,installMapBaseDirectory} from './team-bases.js';
import {installCachePlacement} from './cache-placement.js';
import {installDepartureSafety} from './departure-safety.js';
import { world, system } from "@minecraft/server";
import { MENU_ITEMS, SCRIPT_EVENT_ID } from "./config.js";
import { loadAllData, saveAllDataIfChanged, getPlayerData } from "./database.js";
import { initializeProtection } from "./protection-manager.js";
import { showMainMenu } from "./ui-main.js";

import { installMilestoneBridge } from "./milestone-bridge.js";

system.run(() => { loadAllData(); installTeamBases(); installMilestoneBridge(); installBankBridge(); installDepartureSafety(); installCachePlacement(); });

installMapBaseDirectory();
initializeProtection();

// Periodic and departure saves skip only a snapshot identical to the last one written this session.
system.runInterval(saveAllDataIfChanged, 20 * 60);

world.afterEvents.playerJoin.subscribe(ev => getPlayerData(ev.playerName));

world.afterEvents.playerLeave.subscribe(ev => saveAllDataIfChanged());

world.afterEvents.itemUse.subscribe(ev => {
    if (MENU_ITEMS.has(ev.itemStack?.typeId)) {
        system.run(() => showMainMenu(ev.source));
    }
});

system.afterEvents.scriptEventReceive.subscribe((ev) => {
    if (ev.id === SCRIPT_EVENT_ID && ev.sourceEntity?.typeId === "minecraft:player") {
        system.run(() => showMainMenu(ev.sourceEntity));
    }
});

/*
╔═════════════════════════════════════════════════════════════════════════════╗
║                                                                             ║
║      Created by Nasa x Remix - Nasaremix studios                            ║
║                                                                             ║
║      CurseForge: https://curseforge.com/members/nasaremix/projects          ║
║      MCPEDL:     https://mcpedl.com/user/nasa-x-remix/                      ║
║      ModBay:     https://modbay.org/user/nasaxremix/                        ║
║      Discord:    https://discord.gg/6rjTGkRBzP                              ║
║      YouTube:    https://youtube.com/@Nasaremixstudios                      ║
║                                                                             ║
╚═════════════════════════════════════════════════════════════════════════════╝
*/
/*
 _______                                                 .__                   __            .___.__              
 \      \ _____    ___________    _______   ____   _____ |__|__  ___   _______/  |_ __ __  __| _/|__| ____  ______
 /   |   \\__  \  /  ___/\__  \   \_  __ \_/ __ \ /     \|  \  \/  /  /  ___/\   __\  |  \/ __ | |  |/  _ \/  ___/
/    |    \/ __ \_\___ \  / __ \_  |  | \/\  ___/|  Y Y  \  |>    <   \___ \  |  | |  |  / /_/ | |  (  <_> )___ \ 
\____|__  (____  /____  >(____  /  |__|    \___  >__|_|  /__/__/\_ \ /____  > |__| |____/\____ | |__|\____/____  >
        \/     \/     \/      \/               \/      \/         \/      \/                  \/               \/ 
*/
