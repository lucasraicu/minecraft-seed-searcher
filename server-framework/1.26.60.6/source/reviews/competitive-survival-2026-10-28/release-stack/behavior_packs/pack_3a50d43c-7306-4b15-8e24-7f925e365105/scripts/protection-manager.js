import { installHudNoticeClient, showSharedHudNotice, clearSharedHudNotice } from './hud-notice-client.js';
installHudNoticeClient('landclaim');
import {allocateBaseId,baseScope,baseTeam,baseOwnerLabel,ownsBase,mayUseBase,quotaClaims} from './team-bases.js';
import { world, system, PlayerPermissionLevel } from "@minecraft/server";
import { ALL_DATA, isStorageReady, saveAllData, getClaimAt, getPlayerData } from "./database.js";
import { isBankClaim, isAuthorizedBankFixtureBlock, isVerifiedBankZone, isAuthorizedBankRenovation } from "./bank-bridge.js";
import { INSPECTOR_TOOL, CLICK_DELAY_MS, PROTECTED_BLOCKS, CLAIM_DEPTH, DEFAULT_CLAIM_TOOL, SHOW_BORDER_PARTICLES_ON_ENTRY, HEAL_IN_CLAIMS } from "./config.js";
import { isAdmin, visualizeClaim } from "./utils.js";
import {buildConfirm} from "./menu-style.js";
import { forceShow } from "./utils.js";
import { claimCombatDenied } from './combat-policy.js';

export const playerSelections = new Map();
export const adminsInClaimMode = new Set();
export const activeClaimingPlayers = new Set();
const lastClickTime = new Map();
const playerLocationCache = new Map();

function unavailable(event) {
    if (isStorageReady() || event.player?.dimension.id !== "minecraft:overworld") return false;
    event.cancel = true;
    system.run(() => event.player.sendMessage("§cClaim storage unavailable; building and interactions are paused until restored."));
    return true;
}

/**
 * Evaluate whether a player is allowed by Land Claim authority to interact with `block`
 * (including converting vanilla blocks such as `minecraft:lectern`).
 */
export function evaluateBlockInteractionPermission(player, block, itemStack = undefined) {
    if (!player || player.isValid === false || !block?.dimension?.id) return { allowed: false, reason: 'invalid_context' };
    if (!isStorageReady() && block.dimension.id === "minecraft:overworld") {
        return { allowed: false, reason: 'storage_unavailable' };
    }
    const tool = ALL_DATA.globalSettings.claimTool || DEFAULT_CLAIM_TOOL;
    const isClaiming = activeClaimingPlayers.has(player.name) || adminsInClaimMode.has(player.name);
    if (itemStack?.typeId === tool || isClaiming) {
        return { allowed: false, reason: 'claim_tool' };
    }

    const claim = getClaimAt(block.location, block.dimension.id);
    if (!claim) return { allowed: true, reason: 'wilderness' };
    if (!ownsBase(player, claim) && !isAdmin(player) && (claim.banned || []).includes(player.name)) {
        return { allowed: false, reason: 'banned', claim };
    }
    if (isBankClaim(claim) && player.playerPermissionLevel === PlayerPermissionLevel.Operator) {
        return { allowed: true, reason: 'bank_operator', claim };
    }

    const isOwner = mayUseBase(player, claim);
    const isMember = !claim.baseId && claim.members && claim.members.includes(player.name);
    const canBypass = isAdmin(player);
    if (claim.baseId && !isOwner && !canBypass) {
        return { allowed: false, reason: 'base_protected', claim };
    }
    if (isOwner || isMember || canBypass) {
        return { allowed: true, reason: 'authorized', claim };
    }

    if (isBankClaim(claim)) {
        try {
            if (itemStack?.typeId && ['minecraft:ender_pearl', 'minecraft:chorus_fruit', 'minecraft:wind_charge', 'minecraft:flint_and_steel', 'minecraft:fire_charge', 'minecraft:lava_bucket'].includes(itemStack.typeId)) {
                return { allowed: false, reason: 'bank_item_prohibited', claim };
            }
            if (!isAuthorizedBankFixtureBlock(block, claim)) {
                return { allowed: false, reason: 'bank_fixture_denied', claim };
            }
            return { allowed: true, reason: 'bank_fixture_allowed', claim };
        } catch {
            return { allowed: false, reason: 'bank_check_error', claim };
        }
    }

    if (itemStack?.typeId === 'minecraft:flint_and_steel') {
        return { allowed: false, reason: 'flint_and_steel', claim };
    }
    const blockId = block.typeId;
    if (PROTECTED_BLOCKS.has(blockId) || blockId.endsWith("shulker_box") || blockId.endsWith("barrel")) {
        return { allowed: false, reason: 'protected_container', claim };
    }
    if (claim.flags && claim.flags?.interact === false) {
        return { allowed: false, reason: 'interact_disabled', claim };
    }
    if (!claim.flags) {
        return { allowed: false, reason: 'missing_flags', claim };
    }
    return { allowed: true, reason: 'flag_interact_allowed', claim };
}

export function initializeProtection() {

    world.afterEvents.playerPlaceBlock.subscribe(ev => {
        const { block, player } = ev;
        const key = `log:${block.dimension.id}:${block.location.x},${block.location.y},${block.location.z}`;
        const legacyKey = `log:${block.location.x},${block.location.y},${block.location.z}`;
        const value = `${player.name}|${Date.now()}`;
        system.run(() => {
            try { world.setDynamicProperty(key, value); } catch (e) { }
            if (block.dimension.id === "minecraft:overworld") {
                try { world.setDynamicProperty(legacyKey, undefined); } catch (e) { }
            }
        });
    });

    world.beforeEvents.playerBreakBlock.subscribe(ev => {
        if (ev.player?.playerPermissionLevel === PlayerPermissionLevel.Operator) return;
        if (unavailable(ev)) return;
        const { player, block, itemStack } = ev;
        const tool = ALL_DATA.globalSettings.claimTool || DEFAULT_CLAIM_TOOL;
        const isClaiming = activeClaimingPlayers.has(player.name) || adminsInClaimMode.has(player.name);

        if (itemStack?.typeId === tool || isClaiming) {
            ev.cancel = true;
            const now = Date.now();
            if (now - (lastClickTime.get(player.name) || 0) < CLICK_DELAY_MS) return;
            lastClickTime.set(player.name, now);
            system.run(() => handleClaimTool(player, block.location));
            return;
        }

        const claim = getClaimAt(block.location, block.dimension.id);
        if (claim && !mayUseBase(player,claim) && !isAdmin(player) && !(claim.owner === 'Server' && claim.name === 'Central Bank' && player.playerPermissionLevel === PlayerPermissionLevel.Operator && player.hasTag('economy:bank_demolition'))) {
            ev.cancel = true;
            system.run(() => showHudNotice(player, `§cYou cannot break blocks in '${claim.name}' (${baseOwnerLabel(claim)})`));
        }
    });

    world.afterEvents.playerBreakBlock.subscribe(ev => {
        const { block, player, brokenBlockPermutation } = ev;

        const key = `log:${block.dimension.id}:${block.location.x},${block.location.y},${block.location.z}`;
        const legacyKey = `log:${block.location.x},${block.location.y},${block.location.z}`;
        system.run(() => {
            try { world.setDynamicProperty(key, undefined); } catch (e) { }
            if (block.dimension.id === "minecraft:overworld") {
                try { world.setDynamicProperty(legacyKey, undefined); } catch (e) { }
            }
        });

        const claim = getClaimAt(block.location, block.dimension.id);
        if (claim) {
            if (!claim.logs) claim.logs = [];

            const blockName = brokenBlockPermutation ? brokenBlockPermutation.type.id.replace("minecraft:", "") : "unknown";

            claim.logs.unshift({
                player: player.name,
                block: blockName,
                x: block.location.x,
                y: block.location.y,
                z: block.location.z,
                time: Date.now()
            });

            if (claim.logs.length > 25) {
                claim.logs = claim.logs.slice(0, 25);
            }

            system.run(saveAllData);
        }
    });

    world.beforeEvents.playerInteractWithBlock.subscribe(ev => {
        if (unavailable(ev)) return;
        const { player, block, itemStack } = ev;

        if (itemStack?.typeId === INSPECTOR_TOOL) {
            if (isAdmin(player)) {
                ev.cancel = true;
                const now = Date.now();
                if (now - (lastClickTime.get(player.name) || 0) < CLICK_DELAY_MS) return;
                lastClickTime.set(player.name, now);

                system.run(() => {
                    if (player.isSneaking) {
                        const key = `log:${block.dimension.id}:${block.location.x},${block.location.y},${block.location.z}`;
                        let logData = world.getDynamicProperty(key);
                        if (!logData && block.dimension.id === "minecraft:overworld") {
                            const legacyKey = `log:${block.location.x},${block.location.y},${block.location.z}`;
                            logData = world.getDynamicProperty(legacyKey);
                            if (logData) {
                                try {
                                    world.setDynamicProperty(key, logData);
                                    world.setDynamicProperty(legacyKey, undefined);
                                } catch (e) { }
                            }
                        }

                        let msg = `§6=== Block History ===\n`;
                        if (logData) {
                            const [loggerName, timeStr] = logData.split('|');
                            const timeDiff = Date.now() - parseInt(timeStr);
                            const minsAgo = Math.floor(timeDiff / 60000);
                            const hoursAgo = Math.floor(minsAgo / 60);
                            const daysAgo = Math.floor(hoursAgo / 24);

                            let timeText = `${minsAgo} mins ago`;
                            if (daysAgo > 0) timeText = `${daysAgo} days ago`;
                            else if (hoursAgo > 0) timeText = `${hoursAgo} hours ago`;
                            else if (minsAgo < 1) timeText = "Just now";

                            msg += `§fType: §e${block.typeId.replace("minecraft:", "")}\n`;
                            msg += `§fPlaced By: §b${loggerName}\n`;
                            msg += `§fWhen: §7${timeText}`;
                        } else {
                            msg += `§7No history found for this block.\n§8(It may have been placed before the logger was added)`;
                        }
                        player.sendMessage(msg);
                    }
                    else {
                        const claim = getClaimAt(block.location, block.dimension.id);
                        let msg = `§6=== 🕵️ Claim Inspector ===\n`;

                        if (claim) {
                            const width = claim.max.x - claim.min.x + 1;
                            const length = claim.max.z - claim.min.z + 1;

                            msg += `§eName: §f${claim.name}\n`;
                            msg += `§eOwner: §b${claim.owner}\n`;
                            msg += `§eSize: §7${width}x${length} (ID: #${claim.id})\n`;
                            msg += `§eMembers: §f${claim.members ? claim.members.length : 0} §8| §eBanned: §c${claim.banned ? claim.banned.length : 0}\n`;
                            msg += `§eFlags: §7PvP:${claim.flags?.pvp ? "§aOn" : "§cOff"} | TNT:${claim.flags?.tnt ? "§aOn" : "§cOff"} | Interact:${claim.flags?.interact ? "§aOn" : "§cOff"}`;

                            visualizeClaim(
                                player, player.dimension,
                                { ...claim.min, y: block.location.y },
                                { ...claim.max, y: block.location.y }
                            );
                        } else {
                            msg += `§a🌲 Wilderness\n§7This land is not claimed.\n§8Coords: ${block.location.x}, ${block.location.y}, ${block.location.z}`;
                        }
                        player.sendMessage(msg);
                    }
                });
            }
            return;
        }

        const tool = ALL_DATA.globalSettings.claimTool || DEFAULT_CLAIM_TOOL;
        const isClaiming = activeClaimingPlayers.has(player.name) || adminsInClaimMode.has(player.name);

        if (itemStack?.typeId === tool || isClaiming) {
            ev.cancel = true;
            const now = Date.now();
            if (now - (lastClickTime.get(player.name) || 0) < CLICK_DELAY_MS) {
                return;
            }
            lastClickTime.set(player.name, now);
            system.run(() => handleClaimTool(player, block.location));
            return;
        }

        const verdict = evaluateBlockInteractionPermission(player, block, itemStack);
        if (verdict.allowed) return;
        const claim = verdict.claim;
        ev.cancel = true;
        switch (verdict.reason) {
            case 'banned':
                system.run(() => player.sendMessage("§cYou are banned from this claim."));
                return;
            case 'base_protected':
                system.run(() => showHudNotice(player, 'Protected base · access required'));
                return;
            case 'bank_item_prohibited':
                system.run(() => showHudNotice(player, `§cUse of this item is prohibited in '${claim.name}'.`));
                return;
            case 'bank_fixture_denied':
            case 'interact_disabled':
                system.run(() => showHudNotice(player, `§cInteraction is disabled in '${claim.name}'.`));
                return;
            case 'bank_check_error':
                return;
            case 'flint_and_steel':
                system.run(() => showHudNotice(player, `§cYou cannot use flint and steel in '${claim.name}'.`));
                return;
            case 'protected_container':
                system.run(() => showHudNotice(player, `§cProtected Container.`));
                return;
            case 'missing_flags':
                system.run(() => showHudNotice(player, `§cInteraction is disabled in this old claim.`));
                return;
        }
    });

    system.afterEvents?.scriptEventReceive?.subscribe?.(event => {
        if (event.sourceType !== 'Server' || event.sourceEntity || event.sourceBlock) return;
        if (event.id === 'landclaim:lectern_convert_check') {
            try {
                const q = JSON.parse(event.message);
                if (q?.version !== 1 || typeof q.id !== 'string' || q.id.length > 100 || !q.target) return;
                const player = world.getAllPlayers().find(p => p.id === q.player);
                const t = q.target;
                if (!player || player.isValid === false || t.dimension !== player.dimension.id || ![t.x, t.y, t.z].every(Number.isSafeInteger) ||
                    Math.hypot(player.location.x - t.x, player.location.y - t.y, player.location.z - t.z) > 7) {
                    system.sendScriptEvent('landclaim:lectern_convert_ack', JSON.stringify({ id: q.id, allowed: false, reason: 'invalid_player_or_range' }));
                    return;
                }
                const block = player.dimension.getBlock(t);
                if (!block || block.typeId !== 'minecraft:lectern') {
                    system.sendScriptEvent('landclaim:lectern_convert_ack', JSON.stringify({ id: q.id, allowed: false, reason: 'not_vanilla_lectern' }));
                    return;
                }
                const verdict = evaluateBlockInteractionPermission(player, block, { typeId: 'ba:advancements_book' });
                system.sendScriptEvent('landclaim:lectern_convert_ack', JSON.stringify({ id: q.id, allowed: verdict.allowed, reason: verdict.reason }));
            } catch {}
            return;
        }
    });

    world.beforeEvents.playerPlaceBlock.subscribe(ev => {
        if (ev.player?.playerPermissionLevel === PlayerPermissionLevel.Operator) return;
        if (unavailable(ev)) return;
        const { player, block } = ev;
        const offsets={Up:{x:0,y:1,z:0},Down:{x:0,y:-1,z:0},East:{x:1,y:0,z:0},West:{x:-1,y:0,z:0},South:{x:0,y:0,z:1},North:{x:0,y:0,z:-1}};
        const delta=offsets[ev.face],p=block.location;
        if(delta&&isAuthorizedBankRenovation(player,{x:p.x+delta.x,y:p.y+delta.y,z:p.z+delta.z},ev.permutationToPlace?.type?.id))return;
        const claim = getClaimAt(block.location, block.dimension.id);
        if (claim && !mayUseBase(player,claim) && !isAdmin(player) && !(claim.owner === 'Server' && claim.name === 'Central Bank' && player.playerPermissionLevel === PlayerPermissionLevel.Operator && player.hasTag('economy:bank_demolition'))) {
            ev.cancel = true;
            system.run(() => player.sendMessage(`§cYou cannot place blocks in '${claim.name}' (${baseOwnerLabel(claim)})`));
        }
    });

    world.beforeEvents.explosion.subscribe(event => {
        const allowedBlocks = event.getImpactedBlocks().filter(block => {
            const inBank = isVerifiedBankZone(block.location, block.dimension.id);
            if (inBank) return false;
            const claim = getClaimAt(block.location, block.dimension.id);
            if (claim && isBankClaim(claim)) return false;
            return isStorageReady() ? !claim : block.dimension.id !== "minecraft:overworld";
        });
        if (typeof event.setImpactedBlocks === 'function') {
            event.setImpactedBlocks(allowedBlocks);
        } else if (allowedBlocks.length < event.getImpactedBlocks().length) {
            event.cancel = true;
        }
    });

    world.beforeEvents.entityHurt.subscribe(event => {
        try {
            if (claimCombatDenied(event.hurtEntity, event.damageSource, isStorageReady(), getClaimAt, { currentTick: system.currentTick, claims: ALL_DATA.claims })) event.cancel = true;
        } catch { if (event.hurtEntity?.typeId === 'minecraft:player') event.cancel = true; }
    });

    if (world.beforeEvents?.itemUse?.subscribe) {
        world.beforeEvents.itemUse.subscribe(ev => {
            const { source: player, itemStack } = ev;
            if (!itemStack?.typeId || !player) return;
            const claim = getClaimAt(player.location, player.dimension.id);
            if (claim && isBankClaim(claim)) {
                if (isAdmin(player)) return;
                if (['minecraft:ender_pearl', 'minecraft:chorus_fruit', 'minecraft:wind_charge', 'minecraft:flint_and_steel', 'minecraft:fire_charge', 'minecraft:lava_bucket'].includes(itemStack.typeId)) {
                    ev.cancel = true;
                    system.run(() => showHudNotice(player, `§cUse of this item is prohibited in '${claim.name}'.`));
                }
            }
        });
    }

    system.runInterval(() => {
        if (!isStorageReady()) return;
        for (const player of Array.from(world.getPlayers())) {
            if (!player?.isValid) continue;
            const claim = getClaimAt(player.location, player.dimension.id);

            if (HEAL_IN_CLAIMS && claim) {
                if (mayUseBase(player,claim)) {
                    player.addEffect("regeneration", 60, { amplifier: 0, showParticles: false });
                }
            }
        }
    }, 20);

    system.runInterval(() => {
        if (!isStorageReady()) return;
        for (const player of Array.from(world.getPlayers())) {
            if (!player?.isValid) continue;
            const playerName = player.name;
            const currentClaim = getClaimAt(player.location, player.dimension.id);

            if (currentClaim && currentClaim.banned && currentClaim.banned.includes(playerName) && !ownsBase(player,currentClaim) && !isAdmin(player)) {
                const centerX = (currentClaim.min.x + currentClaim.max.x) / 2;
                const centerZ = (currentClaim.min.z + currentClaim.max.z) / 2;
                const dirX = player.location.x - centerX;
                const dirZ = player.location.z - centerZ;

                const length = Math.hypot(dirX, dirZ) || 1;
                player.applyKnockback({ x: dirX / length * 2, z: dirZ / length * 2 }, 0.3);
                showHudNotice(player, `§cYOU ARE BANNED FROM '${currentClaim.name}'!`);
                player.playSound('mob.enderdragon.hit', { pitch: 0.5, volume: 0.5 });
                continue;
            }

            const lastKnownClaim = playerLocationCache.get(playerName);
            const isDifferentClaim = !lastKnownClaim || lastKnownClaim.id !== currentClaim?.id ||
                lastKnownClaim.owner !== currentClaim?.owner ||
                (lastKnownClaim.dimension || "minecraft:overworld") !== (currentClaim?.dimension || "minecraft:overworld");

            // Central Bank uses the front-door welcome dialog. Keep the shared
            // sounds at the actual doors; suppress claim chimes, titles and smoke.
            const central = claim => claim?.owner === 'Server' && claim.name === 'Central Bank';
            if ((central(currentClaim)||currentClaim?.civicManaged===true) && (!lastKnownClaim || isDifferentClaim)) {
                playerLocationCache.set(playerName, currentClaim);
                continue;
            }
            if ((central(lastKnownClaim)||lastKnownClaim?.civicManaged===true) && !currentClaim) {
                playerLocationCache.set(playerName, currentClaim);
                continue;
            }

            if (!lastKnownClaim && currentClaim) {
                const claimHeader = `§e~ Entering '${currentClaim.name}' (${baseOwnerLabel(currentClaim)}) ~${currentClaim.baseId?' · Protected base':''}`;
                const defaultWelcome = isBankClaim(currentClaim)
                    ? "Protected Zone: No destruction, block breaking, or teleportation."
                    : `Welcome to ${currentClaim.name}!`;
                const welcome = (currentClaim.welcomeMessage && currentClaim.welcomeMessage.trim().length > 0)
                    ? currentClaim.welcomeMessage.trim()
                    : defaultWelcome;
                showHudNotice(player, `${claimHeader}\n§f${welcome}`, 'direction');
                if (isBankClaim(currentClaim) && player.onScreenDisplay?.setTitle) {
                    try {
                        player.onScreenDisplay.setTitle(`§6${currentClaim.name}§r`, {
                            subtitle: `§f${welcome}`,
                            fadeInDuration: 10,
                            stayDuration: 60,
                            fadeOutDuration: 20
                        });
                    } catch (_) {}
                }
                player.playSound(currentClaim.owner === 'Server' ? 'note.bell' : 'random.orb', { pitch: currentClaim.owner === 'Server' ? 1.15 : 1.0, volume: 0.45 });

                {
                    visualizeClaim(player, player.dimension, { ...currentClaim.min, y: player.location.y }, { ...currentClaim.max, y: player.location.y });
                }
            }
            else if (lastKnownClaim && !currentClaim) {
                if (!lastKnownClaim.muteMessages) {
                    const loc = player.location;
                    const blockX = Math.floor(loc.x);
                    const blockZ = Math.floor(loc.z);
                    const belowDepth = typeof lastKnownClaim.baseY === 'number' && (lastKnownClaim.dimension || "minecraft:overworld") === player.dimension.id &&
                        blockX >= lastKnownClaim.min.x && blockX <= lastKnownClaim.max.x && blockZ >= lastKnownClaim.min.z && blockZ <= lastKnownClaim.max.z &&
                        loc.y < lastKnownClaim.baseY - CLAIM_DEPTH;
                    const message = lastKnownClaim.farewellMessage || (belowDepth ? `§a~ Leaving '${lastKnownClaim.name}' (below protected depth) ~` : `§a~ Leaving '${lastKnownClaim.name}' ~`);
                    // Same priority as the entry notice, so stepping straight back in is announced.
                    showHudNotice(player, message, 'direction');
                    player.playSound(lastKnownClaim.owner === 'Server' ? 'note.bell' : 'random.orb', { pitch: lastKnownClaim.owner === 'Server' ? 0.8 : 0.5, volume: 0.45 });
                }
            }
            else if (lastKnownClaim && currentClaim && isDifferentClaim) {
                const claimHeader = `§e~ Entering '${currentClaim.name}' (${baseOwnerLabel(currentClaim)}) ~${currentClaim.baseId?' · Protected base':''}`;
                const defaultWelcome = isBankClaim(currentClaim)
                    ? "Protected Zone: No destruction, block breaking, or teleportation."
                    : `Welcome to ${currentClaim.name}!`;
                const welcome = (currentClaim.welcomeMessage && currentClaim.welcomeMessage.trim().length > 0)
                    ? currentClaim.welcomeMessage.trim()
                    : defaultWelcome;
                showHudNotice(player, `${claimHeader}\n§f${welcome}`, 'direction');
                if (isBankClaim(currentClaim) && player.onScreenDisplay?.setTitle) {
                    try {
                        player.onScreenDisplay.setTitle(`§6${currentClaim.name}§r`, {
                            subtitle: `§f${welcome}`,
                            fadeInDuration: 10,
                            stayDuration: 60,
                            fadeOutDuration: 20
                        });
                    } catch (_) {}
                }
                player.playSound(currentClaim.owner === 'Server' ? 'note.bell' : 'random.orb', { pitch: currentClaim.owner === 'Server' ? 1.15 : 1.0, volume: 0.45 });

                {
                    visualizeClaim(player, player.dimension, { ...currentClaim.min, y: player.location.y }, { ...currentClaim.max, y: player.location.y });
                }
            }
            playerLocationCache.set(playerName, currentClaim);
        }
    }, 10);
}

function handleClaimTool(player, location) {
    if (!isStorageReady()) return player.sendMessage("§cClaim storage unavailable.");
    if (player.dimension.id !== "minecraft:overworld") {
        player.sendMessage("§cClaims can only be created in the Overworld.");
        playerSelections.delete(player.name);
        activeClaimingPlayers.delete(player.name);
        return;
    }

    let selection = playerSelections.get(player.name) || {};
    const safeLocation = { x: location.x, y: location.y, z: location.z };

    if (!selection.pos1) {
        selection.pos1 = safeLocation;
        playerSelections.set(player.name, selection);
        player.sendMessage(`§a[Claim] Position 1 set at ${safeLocation.x}, ${safeLocation.y}, ${safeLocation.z}. Punch or Interact with another block for Corner #2.`);
    } else {
        selection.pos2 = safeLocation;
        playerSelections.delete(player.name);

        activeClaimingPlayers.delete(player.name);

        const pData = getPlayerData(player.name);
        const isAdminClaiming = adminsInClaimMode.has(player.name);
        const scope=isAdminClaiming?undefined:baseScope(player);
        if(!isAdminClaiming&&!scope)return player.sendMessage('Base permissions are loading. Reopen the claim menu shortly.');
        if(scope?.team&&!scope.manager)return player.sendMessage('Only the team owner or an officer can create a team base.');
        const atLimit=()=>quotaClaims(player).length>=baseScope(player).limit;

        if (!isAdminClaiming && atLimit()) {
            return player.sendMessage(`§cYou have reached your protected-base limit of ${scope.limit}.`);
        }

        const min = { x: Math.min(selection.pos1.x, selection.pos2.x), z: Math.min(selection.pos1.z, selection.pos2.z) };
        const max = { x: Math.max(selection.pos1.x, selection.pos2.x), z: Math.max(selection.pos1.z, selection.pos2.z) };
        const sizeX = max.x - min.x + 1;
        const sizeZ = max.z - min.z + 1;
        const maxSize = {x:Math.min(75,pData.limits.maxSize.x),z:Math.min(75,pData.limits.maxSize.z)};

        if (!isAdminClaiming && (sizeX > maxSize.x || sizeZ > maxSize.z)) {
            return player.sendMessage(`§cClaim too large! Your max size is ${maxSize.x}x${maxSize.z}. This is ${sizeX}x${sizeZ}.`);
        }

        // Claims are full columns: any shared X/Z block is an overlap at every height,
        // the same rule confirmBaseSelection applies after the confirm screen.
        for (const claim of ALL_DATA.claims) {
            if ((claim.dimension || "minecraft:overworld") !== "minecraft:overworld") continue;
            if (max.x >= claim.min.x && min.x <= claim.max.x && max.z >= claim.min.z && min.z <= claim.max.z) {
                return player.sendMessage("§cThis area overlaps another claim!");
            }
        }

        visualizeClaim(player, player.dimension, selection.pos1, selection.pos2);

        if (isAdminClaiming) adminsInClaimMode.delete(player.name);
        system.run(async () => {
            const form = buildConfirm({area:'Land Claim',screen:'Confirm claim',lines:[`${scope?.team?'Create a shared team base':'Create a protected claim'} · ${sizeX} × ${sizeZ} blocks?`],confirmLabel:'Create claim'});
            const res = await forceShow(player, form);
            if (!res) return;
            if (!res.canceled && res.selection === 0) {
                confirmBaseSelection(player,min,max,selection.pos1.y,isAdminClaiming,scope?.team);
            } else {
                player.sendMessage("§eClaim creation canceled.");
            }
        });
    }
}

export function confirmBaseSelection(player,min,max,baseY,isAdminClaiming,expectedTeam){
    const sizeX=max.x-min.x+1,sizeZ=max.z-min.z+1;
    if(![min.x,min.z,max.x,max.z,baseY].every(Number.isSafeInteger)||sizeX<1||sizeZ<1)return;
    const scope=isAdminClaiming?undefined:baseScope(player);
    if (!isStorageReady() || !player.isValid || player.dimension.id !== "minecraft:overworld" || (isAdminClaiming && !isAdmin(player))) return;
    // Confirm against current claims and limits after the asynchronous form.
    const limitsNow = getPlayerData(player.name).limits;
    if (!isAdminClaiming && (!scope||scope.team!==expectedTeam||(scope.team&&!scope.manager)||quotaClaims(player).length>=scope.limit||sizeX>Math.min(75,limitsNow.maxSize.x)||sizeZ>Math.min(75,limitsNow.maxSize.z))) {
        return player.sendMessage("§cClaim limits changed while this menu was open. Please select the area again.");
    }
    if (ALL_DATA.claims.some(c => (c.dimension || "minecraft:overworld") === "minecraft:overworld" && max.x >= c.min.x && min.x <= c.max.x && max.z >= c.min.z && min.z <= c.max.z)) {
        return player.sendMessage("§cThis area overlaps a current claim. Please select another area.");
    }
    const owner = isAdminClaiming ? "Server" : scope.team ? "Team #"+scope.team : player.name;
    const ownerClaims = ALL_DATA.claims.filter(c => c.owner === owner);
    const newId = (ownerClaims.length > 0 ? Math.max(...ownerClaims.map(c => c.id)) : 0) + 1;
    const claimName = isAdminClaiming?`${owner} Claim #${newId}`:scope.team?`Team base ${newId}`:`${owner}’s base`;
    const newClaim = {
        id: newId,
        ...(!isAdminClaiming?{baseId:allocateBaseId(),...(scope.team?{baseTeam:scope.team}:{basePlayerId:player.id})}:{}),
        owner,
        name: claimName,
        dimension: "minecraft:overworld",
        min,
        max,
        baseY: Math.floor(baseY),
        flags: { interact: true, tnt: false, pvp: false },
        tpPoint: null,
        isPublished: false,
        welcomeMessage: `Welcome to ${claimName}!`,
        farewellMessage: null,
        muteMessages: false,
        visitors: [],
        members: [],
        banned: [],
        logs: [],
        upvotes: [],
        downvotes: []
    };
    ALL_DATA.claims.push(newClaim);
    if (isAdminClaiming) adminsInClaimMode.delete(player.name);
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    player.sendMessage(`§aClaim "${newClaim.name}" created!`);
    return newClaim;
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
// Action-bar writes go through the shared arbitration client (STYLE.md § Action bar):
// a lower-priority message can't overwrite a higher one, and '' clears only our own.
function showHudNotice(player, text, priority = 'event', ticks = 80) {
    if (text === '') return clearSharedHudNotice(player);
    return showSharedHudNotice(player, text, { priority, ticks });
}

