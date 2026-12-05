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

const previews = new WeakMap();

// min and max are inclusive block coordinates. Each far edge sits one block beyond max.
export function claimPreviewPoints(pos1, pos2, viewer, y) {
    const x0 = Math.min(pos1.x, pos2.x), x1 = Math.max(pos1.x, pos2.x) + 1;
    const z0 = Math.min(pos1.z, pos2.z), z1 = Math.max(pos1.z, pos2.z) + 1;
    if (![x0,x1,z0,z1,y,viewer.x,viewer.z].every(Number.isFinite)) return [];
    const points = new Map();
    const add = (x,z) => {
        const distance = Math.hypot(x-viewer.x,z-viewer.z);
        if (distance <= 48) points.set(x+','+z,{x,y,z,distance});
    };
    const along = (lo,hi,near,draw) => {
        const step=Math.max(2,Math.ceil((hi-lo)/8));
        draw(lo);draw(hi);draw(Math.max(lo,Math.min(hi,Math.round(near))));
        for(let n=lo+step;n<hi;n+=step)draw(n);
    };
    along(x0,x1,viewer.x,x=>{add(x,z0);add(x,z1);});
    along(z0,z1,viewer.z,z=>{add(x0,z);add(x1,z);});
    return [...points.values()].sort((a,b)=>a.distance-b.distance).slice(0,32).map(({x,y,z})=>({x,y,z}));
}
export function visualizeClaim(player, dimension, pos1, pos2, overrideY = null) {
    if (!player.isValid || player.dimension.id!==dimension.id) return;
    const token=Symbol();previews.set(player,token);
    const points=claimPreviewPoints(pos1,pos2,player.location,overrideY ?? Math.floor(player.location.y)+0.3);
    if(!points.length)return;
    let offset=0,round=0;
    const draw=()=>{
        if(!player.isValid||previews.get(player)!==token||player.dimension.id!==dimension.id)return;
        const end=Math.min(points.length,offset+8);
        for(;offset<end;offset++)try{player.spawnParticle('minecraft:basic_flame_particle',points[offset]);}catch{}
        if(offset<points.length)system.runTimeout(draw,1);
        else if(++round<3){offset=0;system.runTimeout(draw,20);}
        else previews.delete(player);
    };
    system.run(draw);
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