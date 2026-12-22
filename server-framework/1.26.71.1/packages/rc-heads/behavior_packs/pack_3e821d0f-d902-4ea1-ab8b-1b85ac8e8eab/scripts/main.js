import { mapWallBorder } from './map-wall.js';
/**
 * BedrockWorldBorder - Main Entry Point
 * @author Rob 'myGen' Hall
 * @version 4.1.0
 * @license GPL-3.0-or-later
 */

import { system, CommandPermissionLevel } from '@minecraft/server';

import { WorldBorderManager } from './WorldBorderManager.js';
import { BorderMenu } from './Menu.js';
import { registerScriptEvents } from './scriptevents.js';
import { VERSION } from './constants.js';

const worldBorderManager = new WorldBorderManager();
const menu = new BorderMenu(worldBorderManager);
system.afterEvents.scriptEventReceive.subscribe(event=>{
    const response=mapWallBorder(worldBorderManager,event);
    if(response)system.sendScriptEvent('economy:map_wall_geometry',JSON.stringify(response));
}, {namespaces:['economy']});

// All configuration is done through the menu UI. Automation (command blocks,
// functions, other addons) goes through scriptevents - see scriptevents.js.
system.beforeEvents.startup.subscribe(({ customCommandRegistry }) => {
    customCommandRegistry.registerCommand(
        {
            name: "worldborder:menu",
            description: "Opens the World Border settings menu",
            permissionLevel: CommandPermissionLevel.GameDirectors,
            cheatsRequired: false,
            mandatoryParameters: []
        },
        (origin) => {
            const player = origin.sourceEntity;
            if (player?.typeId !== 'minecraft:player') return;
            // The menu waits for the chat screen to close by itself (see ddui.js present())
            system.run(() => {
                menu.openMain(/** @type {import('@minecraft/server').Player} */ (player))
                    .catch(error => console.warn('[WorldBorder] Menu error:', error));
            });
        }
    );
});

registerScriptEvents(worldBorderManager);

// Addon loaded message
console.log(`§7[§9WorldBorder - myGen.co.uk§7] - [§9v${VERSION}§7] - [§9Rob '§emyGen§9' Hall§7] - [§9Loaded successfully!§7]`);
