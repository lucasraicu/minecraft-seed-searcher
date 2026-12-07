import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { ALL_DATA, isStorageReady, saveAllData, getPlayerData, getBoundedClaimSize } from "./database.js";
import { MAX_PLAYER_CLAIM_SIZE } from "./config.js";
import { forceShow, isAdmin } from "./utils.js";
import { adminsInClaimMode } from "./protection-manager.js";
import { showMainMenu, showClaimEditor } from "./ui-main.js";
import { buildConfirmForm } from "./menu-style.js";

export async function showAdminMenu(player) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const form = new ActionFormData().title("Admin Panel");
    form.button("Manage Player Claims").button("Manage Server Claims").button("Create Server Claim").button("Set Player Limits").button("§6Global Default Settings").button("§cPurge Player Claims").button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || res.selection === 6) return showMainMenu(player);
    switch (res.selection) {
        case 0: system.run(() => showAdminPlayerList(player)); break;
        case 1: system.run(() => showServerClaimsList(player)); break;
        case 2:
            adminsInClaimMode.add(player.name);
            player.sendMessage("§eADMIN CLAIM MODE ENABLED: Punch or Interact with blocks to set corners for a server claim.");
            break;
        case 3: system.run(() => showAdminLimitPlayerSelect(player)); break;
        case 4: system.run(() => showAdminGlobalSettings(player)); break;
        case 5: system.run(() => showAdminPurgeSelect(player)); break;
    }
}

export async function showAdminPurgeSelect(player) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const playersWithClaims = [...new Set(ALL_DATA.claims.map(c => c.owner).filter(o => o !== "Server"))];
    const form = new ActionFormData().title("§cPurge Claims");
    if (playersWithClaims.length === 0) form.body("No players have claims yet.");
    else form.body("Select a player to inspect and purge all of their claims.");

    playersWithClaims.forEach(p => form.button(p));
    form.button("Back");

    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || res.selection >= playersWithClaims.length) return system.run(() => showAdminMenu(player));

    const targetName = playersWithClaims[res.selection];
    const targetSnapshot = ALL_DATA.claims.filter(c => c.owner === targetName);
    if (targetSnapshot.length === 0) {
        player.sendMessage(`§e${targetName} no longer owns any claims.`);
        return system.run(() => showAdminPurgeSelect(player));
    }

    const expectedIds = targetSnapshot.map(c => c.id);
    const claimWord = targetSnapshot.length === 1 ? "claim" : "claims";
    const { form: confirmForm, confirmIndex } = buildConfirmForm({
        area: "Land Claim",
        screen: "Purge claims",
        destructive: true,
        confirmLabel: `Purge ${targetSnapshot.length} ${claimWord}`,
        lines: [
            `Owner: ${targetName}`,
            `Claims: ${targetSnapshot.length}`,
            "This permanently deletes all claims owned by this player."
        ]
    });
    const confirmRes = await forceShow(player, confirmForm);
    if (!confirmRes) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (confirmRes.canceled || confirmRes.selection !== confirmIndex) {
        return system.run(() => showAdminPurgeSelect(player));
    }

    const liveMatching = ALL_DATA.claims.filter(c => c.owner === targetName);
    const snapshotMatches =
        liveMatching.length === targetSnapshot.length &&
        liveMatching.every((claim, idx) => claim === targetSnapshot[idx] && claim.id === expectedIds[idx]);
    if (!snapshotMatches) {
        player.sendMessage("§ePurge cancelled: target player's claims changed before confirmation.");
        return system.run(() => showAdminPurgeSelect(player));
    }

    const previousClaims = [...ALL_DATA.claims];
    ALL_DATA.claims = ALL_DATA.claims.filter(c => c.owner !== targetName);
    if (!saveAllData()) {
        ALL_DATA.claims = previousClaims;
        return player.sendMessage("§cClaim change was not saved; previous claims were restored.");
    }
    player.sendMessage(`§aSuccessfully purged ${targetSnapshot.length} ${claimWord} owned by ${targetName}.`);
    system.run(() => showAdminMenu(player));
}

function readClaimSize(input) {
    const match = input.match(/^(\d+)x(\d+)$/i);
    if (!match) return;
    const size = { x: Number(match[1]), z: Number(match[2]) };
    if (size.x < 1 || size.x > MAX_PLAYER_CLAIM_SIZE || size.z < 1 || size.z > MAX_PLAYER_CLAIM_SIZE) return;
    return size;
}

export async function showAdminGlobalSettings(player) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const settings = ALL_DATA.globalSettings;
    const currentTool = settings.claimTool || "minecraft:feather";
    const size = getBoundedClaimSize(settings.defaultMaxSize);

    const form = new ActionFormData().title("Global Default Settings")
        .body(`These settings apply to new players.\n\nDefault Claim Limit: ${settings.defaultClaimLimit}\nDefault Max Size: ${size.x}x${size.z}\nClaim Tool Item: ${currentTool}`);

    form.button("Set Default Claim Amount");
    form.button("Set Default Max Size");
    form.button("Set Claim Tool Item");
    form.button("Back");

    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || res.selection === 3) return system.run(() => showAdminMenu(player));
    if (res.selection === 0) {
        system.run(() => showAdminGlobalDefaultAmountEditor(player));
    } else if (res.selection === 1) {
        system.run(() => showAdminGlobalDefaultSizeEditor(player));
    } else if (res.selection === 2) {
        system.run(() => showAdminGlobalClaimToolEditor(player));
    }
}

async function showAdminGlobalClaimToolEditor(player) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const settings = ALL_DATA.globalSettings;
    const currentTool = settings.claimTool || "minecraft:feather";

    const form = new ModalFormData()
        .title("Set Claim Tool")
        .textField("Item ID used to claim land:", "minecraft:feather", { defaultValue: currentTool });

    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || !res.formValues) return system.run(() => showAdminGlobalSettings(player));

    const newTool = res.formValues[0].trim();
    if (!newTool.startsWith("minecraft:") && !newTool.includes(":")) {
        player.sendMessage("§cInvalid Item ID. Must include namespace (e.g. minecraft:feather)");
        return system.run(() => showAdminGlobalClaimToolEditor(player));
    }

    ALL_DATA.globalSettings.claimTool = newTool;
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    player.sendMessage(`§aUpdated Claim Tool to ${newTool}.`);
    system.run(() => showAdminGlobalSettings(player));
}

async function showAdminGlobalDefaultAmountEditor(player) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const form = new ModalFormData().title("Set Default Claim Count").textField("Default Max Claims:", "Number value", { defaultValue: `${ALL_DATA.globalSettings.defaultClaimLimit}` });
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || !res.formValues) return system.run(() => showAdminGlobalSettings(player));
    const newLimit = parseInt(res.formValues[0], 10);
    if (isNaN(newLimit) || newLimit < 0) {
        player.sendMessage("§cInvalid format. Please enter a positive number.");
        return system.run(() => showAdminGlobalDefaultAmountEditor(player));
    }
    ALL_DATA.globalSettings.defaultClaimLimit = newLimit;
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    player.sendMessage(`§aUpdated default claim limit for all new players.`);
    system.run(() => showAdminGlobalSettings(player));
}

async function showAdminGlobalDefaultSizeEditor(player) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const size = getBoundedClaimSize(ALL_DATA.globalSettings.defaultMaxSize);
    const form = new ModalFormData().title("Set Default Max Size").textField("Default Max Size (Width × Length):", `e.g. ${MAX_PLAYER_CLAIM_SIZE}x${MAX_PLAYER_CLAIM_SIZE}`, { defaultValue: `${size.x}x${size.z}` });
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || !res.formValues) return system.run(() => showAdminGlobalSettings(player));
    const newSize = readClaimSize(res.formValues[0]);
    if (!newSize) {
        player.sendMessage(`§cEnter width and length as WxL, up to ${MAX_PLAYER_CLAIM_SIZE} per side.`);
        return system.run(() => showAdminGlobalDefaultSizeEditor(player));
    }
    ALL_DATA.globalSettings.defaultMaxSize = newSize;
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    player.sendMessage(`§aUpdated default max claim size for all new players.`);
    system.run(() => showAdminGlobalSettings(player));
}

export async function showServerClaimsList(player) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const serverClaims = ALL_DATA.claims.filter(c => c.owner === "Server");
    const form = new ActionFormData().title("Server Claims");
    if (serverClaims.length === 0) form.body("No server claims exist.");
    serverClaims.forEach(c => form.button(c.name));
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || res.selection === serverClaims.length) return system.run(() => showAdminMenu(player));
    system.run(() => showClaimEditor(player, serverClaims[res.selection], true, {}));
}

export async function showAdminPlayerList(player) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const playersWithClaims = [...new Set(ALL_DATA.claims.map(c => c.owner).filter(o => o !== "Server"))];
    const form = new ActionFormData().title("Select Player");
    if (playersWithClaims.length === 0) form.body("No players have claims yet.");
    playersWithClaims.forEach(p => form.button(p));
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || res.selection >= playersWithClaims.length) return system.run(() => showAdminMenu(player));
    system.run(() => showAdminPlayerClaimList(player, playersWithClaims[res.selection]));
}

export async function showAdminPlayerClaimList(player, targetName) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const targetClaims = ALL_DATA.claims.filter(c => c.owner === targetName);
    const form = new ActionFormData().title(`${targetName}'s Claims`);
    targetClaims.forEach(c => form.button(c.name));
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || res.selection >= targetClaims.length) return system.run(() => showAdminPlayerList(player));
    system.run(() => showClaimEditor(player, targetClaims[res.selection], true, { targetName }));
}

export async function showAdminLimitPlayerSelect(player) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const allPlayers = Array.from(world.getPlayers());
    const form = new ActionFormData().title("Select Player to Set Limits");
    allPlayers.forEach(p => form.button(p.name));
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || res.selection >= allPlayers.length) return system.run(() => showAdminMenu(player));
    system.run(() => showAdminLimitMenu(player, allPlayers[res.selection].name));
}

async function showAdminLimitMenu(player, targetName) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const pData = getPlayerData(targetName);
    const size = getBoundedClaimSize(pData.limits.maxSize);
    const form = new ActionFormData().title(`Set Limits for ${targetName}`).body(`Current Limits:\nClaim Count: ${pData.limits.claims}\nMax Size: ${size.x}x${size.z}`);
    form.button("Set Claim Amount").button("Set Max Claim Size").button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || res.selection === 2) return system.run(() => showAdminLimitPlayerSelect(player));
    if (res.selection === 0) {
        system.run(() => showAdminLimitAmountEditor(player, targetName));
    } else if (res.selection === 1) {
        system.run(() => showAdminLimitSizeEditor(player, targetName));
    }
}

async function showAdminLimitAmountEditor(player, targetName) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const pData = getPlayerData(targetName);
    const form = new ModalFormData().title(`Set Claim Count for ${targetName}`).textField("Max Personal Claims:", "Number Input", { defaultValue: `${pData.limits.claims}` });
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || !res.formValues) return system.run(() => showAdminLimitMenu(player, targetName));
    const newLimit = parseInt(res.formValues[0], 10);
    if (isNaN(newLimit) || newLimit < 0) {
        player.sendMessage("§cInvalid format. Please enter a positive number.");
        return system.run(() => showAdminLimitAmountEditor(player, targetName));
    }
    pData.limits.claims = newLimit;
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    player.sendMessage(`§aUpdated claim limit for ${targetName}.`);
    system.run(() => showAdminLimitMenu(player, targetName));
}

async function showAdminLimitSizeEditor(player, targetName) {
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    const pData = getPlayerData(targetName);
    const size = getBoundedClaimSize(pData.limits.maxSize);
    const form = new ModalFormData().title(`Set Max Size for ${targetName}`).textField("Max Size (Width × Length):", `e.g. ${MAX_PLAYER_CLAIM_SIZE}x${MAX_PLAYER_CLAIM_SIZE}`, { defaultValue: `${size.x}x${size.z}` });
    const res = await forceShow(player, form);
    if (!res) return;
    if (!isStorageReady() || !player.isValid || !isAdmin(player)) return;
    if (res.canceled || !res.formValues) return system.run(() => showAdminLimitMenu(player, targetName));
    const newSize = readClaimSize(res.formValues[0]);
    if (!newSize) {
        player.sendMessage(`§cEnter width and length as WxL, up to ${MAX_PLAYER_CLAIM_SIZE} per side.`);
        return system.run(() => showAdminLimitSizeEditor(player, targetName));
    }
    pData.limits.maxSize = newSize;
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    player.sendMessage(`§aUpdated max claim size for ${targetName}.`);
    system.run(() => showAdminLimitMenu(player, targetName));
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
