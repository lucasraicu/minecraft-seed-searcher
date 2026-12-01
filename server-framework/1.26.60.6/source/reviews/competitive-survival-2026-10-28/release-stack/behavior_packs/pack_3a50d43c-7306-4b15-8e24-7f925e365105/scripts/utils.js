import { system } from "@minecraft/server";
import { ADMIN_TAG } from "./config.js";
import { FormCancelationReason } from "@minecraft/server-ui";

export function isAdmin(player) {
    return player.hasTag(ADMIN_TAG) || player.hasTag("Admin");
}

const activeForms = new Map();
const maxFormAttempts = 10;

// An interrupted menu has no response. Only a normal player cancellation navigates Back.
export async function forceShow(player, form, canShow = () => true) {
    if (!player.isValid) return;
    const id = player.id;
    const token = Symbol();
    activeForms.set(id, token);
    const current = () => player.isValid && activeForms.get(id) === token;
    try {
        for (let attempt = 1; attempt <= maxFormAttempts; attempt++) {
            if (!current()) return;
            if (!canShow()) return { canceled: true };
            const response = await form.show(player);
            if (!current()) return;
            if (response.cancelationReason !== FormCancelationReason.UserBusy) return response;
            if (attempt < maxFormAttempts) await new Promise(resolve => system.runTimeout(resolve, 10));
        }
    } catch (error) {
        if (current()) throw error;
    } finally {
        if (activeForms.get(id) === token) activeForms.delete(id);
    }
}

export function visualizeClaim(dimension, pos1, pos2, overrideY = null) {
    const minX = Math.min(pos1.x, pos2.x);
    const minZ = Math.min(pos1.z, pos2.z);
    const maxX = Math.max(pos1.x, pos2.x);
    const maxZ = Math.max(pos1.z, pos2.z);

    const y = overrideY !== null ? overrideY : Math.floor(pos1.y);

    for (let i = 0; i < 10; i++) {
        system.runTimeout(() => {
            for (let x = minX; x <= maxX; x += 2) {
                try {
                    dimension.spawnParticle("minecraft:campfire_smoke_particle", { x, y: y + 1, z: minZ });
                    dimension.spawnParticle("minecraft:campfire_smoke_particle", { x, y: y + 1, z: maxZ });
                } catch (e) { }
            }
            for (let z = minZ; z <= maxZ; z += 2) {
                try {
                    dimension.spawnParticle("minecraft:campfire_smoke_particle", { x: minX, y: y + 1, z });
                    dimension.spawnParticle("minecraft:campfire_smoke_particle", { x: maxX, y: y + 1, z });
                } catch (e) { }
            }
        }, i * 10);
    }
}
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