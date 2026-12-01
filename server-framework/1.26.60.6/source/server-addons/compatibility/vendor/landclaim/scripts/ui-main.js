import {baseScope,baseTeam,baseOwnerLabel,ownsBase} from './team-bases.js';
import { system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData, MessageFormData } from "@minecraft/server-ui";
import { ALL_DATA, isStorageReady, saveAllData, getPlayerData, getClaimAt } from "./database.js";
import { isAdmin, forceShow, visualizeClaim } from "./utils.js";
import { showAdminMenu, showAdminPlayerClaimList, showServerClaimsList } from "./ui-admin.js";
import { activeClaimingPlayers } from "./protection-manager.js";
import { buildConfirm, plain, tone } from "./menu-style.js";

function canEditClaim(player, claim) {
    return isStorageReady() && player.isValid && claim && ALL_DATA.claims.includes(claim) &&
        (isAdmin(player) || (ownsBase(player,claim) && (!claim.baseId || !baseTeam(claim) || baseScope(player)?.manager)));
}

export async function showMainMenu(player) {
    if (!isStorageReady()) return player.sendMessage("§cClaim storage unavailable. Ask an operator to restore or reload it.");
    const form = new ActionFormData().title("Land Claim Menu").body("Choose two corners in the Overworld, up to 75 × 75 blocks. A solo player gets one protected base. Teams share up to two.");

    form.button("§aCreate New Claim\n§7Select 2 corner blocks", "textures/ui/plus");
    form.button("§2My Claims\n§7View and manage your claims", "textures/items/map_filled");
    form.button("§6Published Claims\n§7Visit public player claims", "textures/items/compass_item");
    form.button("§bServer Statistics\n§7View leaderboards", "textures/items/emerald");
    form.button("§3Claim Info\n§7Info about the claim you're on", "textures/items/book_normal");

    if (isAdmin(player)) {
        form.button("§cAdmin Panel\n§7Server & player management", "textures/blocks/command_block_front");
    }

    const res = await forceShow(player, form);
    if (!res) return;
    if (res.canceled) return;

    const buttonMap = ["create", "myClaims", "published", "stats", "info"];
    if (isAdmin(player)) buttonMap.push("admin");

    switch (buttonMap[res.selection]) {
        case "create":
            activeClaimingPlayers.add(player.name);
            player.sendMessage("§a[Claim Mode] §eHit or use a block to set §lCorner 1§r.");
            player.playSound("random.orb");
            break;
        case "myClaims": system.run(() => showMyClaimsList(player)); break;
        case "published": system.run(() => showPublishedClaimsList(player)); break;
        case "stats": system.run(() => showStatisticsMenu(player)); break;
        case "info":
            const claim = getClaimAt(player.location, player.dimension.id);
            if (claim) {
                const sizeX = claim.max.x - claim.min.x + 1;
                const sizeZ = claim.max.z - claim.min.z + 1;
                const membersString = claim.members && claim.members.length > 0 ? claim.members.join(', ') : "None";
                const body = `Owner: ${baseOwnerLabel(claim)}\nCoordinates: (${claim.min.x}, ${claim.min.z}) to (${claim.max.x}, ${claim.max.z})\nSize: ${sizeX}x${sizeZ}\nMembers: ${membersString}\nPublished: ${claim.isPublished ? tone("success", "Yes") : tone("error", "No")}`;

                system.run(() => new MessageFormData().title(`Info: ${claim.name}`).body(body).button1("Close").button2("Okay").show(player));
            } else {
                player.sendMessage("§eYou are not standing inside a claim.");
            }
            break;
        case "admin": system.run(() => showAdminMenu(player)); break;
    }
}

export async function showMyClaimsList(player) {
    const myClaims = ALL_DATA.claims.filter(c => c.owner!=='Server'&&ownsBase(player,c));
    const form = new ActionFormData().title("My Claims").body(`Protected bases · ${myClaims.length}/${baseScope(player)?.limit??1}`);
    myClaims.forEach(c => form.button(`§f${c.name}\n§7${c.max.x - c.min.x + 1}x${c.max.z - c.min.z + 1}`));
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (res.canceled || res.selection === myClaims.length) return showMainMenu(player);
    const claim=myClaims[res.selection];if(!claim)return;
    if(!canEditClaim(player,claim))return player.sendMessage(`Team base · ${claim.name} · ${claim.min.x}, ${claim.min.z} to ${claim.max.x}, ${claim.max.z}`);
    system.run(() => showClaimEditor(player, claim));
}

export async function showClaimEditor(player, claim, fromAdmin = false, adminContext = {}) {
    if (!canEditClaim(player, claim)) return;
    if (!claim.banned) claim.banned = [];
    if (!claim.logs) claim.logs = [];

    const sizeX = claim.max.x - claim.min.x + 1;
    const sizeZ = claim.max.z - claim.min.z + 1;
    const body = `Owner: ${baseOwnerLabel(claim)}\nCoordinates: (${claim.min.x}, ${claim.min.z}) to (${claim.max.x}, ${claim.max.z})\nSize: ${sizeX}x${sizeZ}\nPublished: ${claim.isPublished ? tone("success", "Yes") : tone("error", "No")}`;
    const form = new ActionFormData().title(`Manage: ${claim.name}`).body(body);
    if(claim.baseId&&baseTeam(claim)){
        form.body(body+'\nAll current teammates can build and use containers. Team bases are protected from PvP.');
        form.button('Show boundary').button('Rename base').button('Release base').button('Back');
        const reply=await forceShow(player,form);
        if (!reply) return;
        if(reply.canceled||!canEditClaim(player,claim))return;
        if(reply.selection===0)visualizeClaim(world.getDimension(claim.dimension),{...claim.min,y:player.location.y},{...claim.max,y:player.location.y});
        if(reply.selection===1)return renameClaim(player,claim,fromAdmin,adminContext);
        if(reply.selection===2)return deleteClaim(player,claim,fromAdmin,adminContext);
        return;
    }
    const publishButtonText = claim.isPublished ? "§cUnpublish Claim\n§7Make private" : "§aPublish Claim\n§7Make visible to public";

    form.button(publishButtonText);
    form.button("Set Custom Messages\n§7Entry & Exit texts");
    form.button("Visualize Area\n§7Show particles at border");
    form.button("Manage Flags\n§7PvP, TNT, Interaction");
    form.button("Manage Members\n§7Trust/Untrust players");
    form.button("§cManage Bans\n§7Ban players from entering");
    form.button("§eView Activity Log\n§7See recent broken blocks");
    form.button("Rename\n§7Change claim name");
    form.button("§dTransfer Ownership\n§7Give this claim to someone else");
    form.button("§cDelete\n§7Remove claim forever");
    form.button("Back");

    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    let selection = res.selection;

    if (res.canceled || selection === 10) {
        if (fromAdmin) {
            if (claim.owner === 'Server') return system.run(() => showServerClaimsList(player));
            return system.run(() => showAdminPlayerClaimList(player, adminContext.targetName));
        }
        return system.run(() => showMyClaimsList(player));
    }

    switch (selection) {
        case 0:
            claim.isPublished = !claim.isPublished;
            if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
            player.sendMessage(claim.isPublished ? "§aYour claim is now published!" : "§eYour claim is no longer published.");
            system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));
            break;
        case 1: system.run(() => showManageMessagesMenu(player, claim, fromAdmin, adminContext)); break;
        case 2:
            visualizeClaim(world.getDimension(claim.dimension || "minecraft:overworld"), { ...claim.min, y: player.location.y }, { ...claim.max, y: player.location.y });
            system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));
            break;
        case 3: system.run(() => manageFlags(player, claim, fromAdmin, adminContext)); break;
        case 4: system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext)); break;
        case 5: system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext)); break;
        case 6: system.run(() => showClaimLogs(player, claim, fromAdmin, adminContext)); break;
        case 7: system.run(() => renameClaim(player, claim, fromAdmin, adminContext)); break;
        case 8: system.run(() => transferClaimMenu(player, claim, fromAdmin, adminContext)); break;
        case 9: system.run(() => deleteClaim(player, claim, fromAdmin, adminContext)); break;
    }
}

async function transferClaimMenu(player, claim, fromAdmin, adminContext) {
    if (!canEditClaim(player, claim)) return;
    const allPlayers = Array.from(world.getPlayers()).map(p => p.name).filter(n => n !== claim.owner);
    if (allPlayers.length === 0) {
        player.sendMessage("§cNo other players are currently online to transfer to.");
        return showClaimEditor(player, claim, fromAdmin, adminContext);
    }

    const form = new ModalFormData().title("Transfer Ownership")
        .dropdown("Select a player to give this claim to:", allPlayers, { defaultValueIndex: 0 });

    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if (res.canceled) return showClaimEditor(player, claim, fromAdmin, adminContext);

    const targetName = allPlayers[res.formValues[0]];
    const target=Array.from(world.getPlayers()).find(p=>p.name===targetName);
    const scope=target&&baseScope(target);
    if(!scope||scope.team||baseTeam(claim))return player.sendMessage('Transfer a personal base only to a solo player with a free base slot.');
    const targetClaimsCount = ALL_DATA.claims.filter(c => c.owner!=='Server'&&ownsBase(target,c)).length;

    if (targetClaimsCount >= 1) {
        player.sendMessage(`§c${targetName} has reached their claim limit and cannot accept more land.`);
        return showClaimEditor(player, claim, fromAdmin, adminContext);
    }

    const originalOwner = claim.owner;
    const confirm = await forceShow(player, buildConfirm({
        area: "Land Claim", screen: "Transfer ownership", destructive: true,
        lines: [`Give ${tone("value", plain(claim.name))} to ${tone("value", targetName)}?`,
            "They become the owner. You lose owner access unless they give it back."],
        confirmLabel: `Give claim to ${targetName}`,
    }));
    if (!confirm) return;
    if (!canEditClaim(player, claim)) return;
    if (confirm.canceled || confirm.selection !== 0) return showClaimEditor(player, claim, fromAdmin, adminContext);
    // Recheck everything: the owner, the recipient and their free slot may have changed.
    const current = Array.from(world.getPlayers()).find(p => p.id === target.id && p.name === targetName);
    const currentScope = current && baseScope(current);
    if (claim.owner !== originalOwner || baseTeam(claim) || !currentScope || currentScope.team ||
        ALL_DATA.claims.some(c => c.owner !== 'Server' && ownsBase(current, c))) {
        player.sendMessage(`§cNothing was transferred: the claim or ${targetName} changed while you were deciding.§r`);
        return showClaimEditor(player, claim, fromAdmin, adminContext);
    }

    if(claim.baseId)claim.basePlayerId=target.id;
    claim.owner = targetName;
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    player.sendMessage(`§aSuccessfully transferred ownership of "${claim.name}" to ${targetName}!`);

    const targetPlayer = Array.from(world.getPlayers()).find(p => p.name === targetName);
    if (targetPlayer) targetPlayer.sendMessage(`§aYou have been granted ownership of the claim "${claim.name}" by ${player.name}.`);

    if (fromAdmin) {
        if (claim.owner === 'Server') return showServerClaimsList(player);
        return showAdminPlayerClaimList(player, adminContext.targetName);
    }
    return showMyClaimsList(player);
}

async function showClaimLogs(player, claim, fromAdmin, adminContext) {
    if (!canEditClaim(player, claim)) return;
    const form = new ActionFormData().title(`Activity Log: ${claim.name}`);
    const sixHoursAgo = Date.now() - 21600000;
    const recentLogs = (claim.logs || []).filter(l => l.time > sixHoursAgo);

    if (recentLogs.length === 0) {
        form.body("§7No blocks have been broken in this claim within the last 6 hours.");
    } else {
        form.body(`Showing recent block breaks (Last 6 Hours):\n\n`);
        recentLogs.forEach(log => {
            const timeDiff = Date.now() - log.time;
            const minsAgo = Math.floor(timeDiff / 60000);
            let timeText = `${minsAgo}m ago`;
            if (minsAgo < 1) timeText = "Just now";
            if (minsAgo > 60) timeText = `${Math.floor(minsAgo / 60)}h ago`;

            const coordText = log.x !== undefined ? `at ${log.x}, ${log.y}, ${log.z}` : "";

            form.button(`§c${log.player} §7broke §e${log.block}\n§7${coordText} (${timeText})`);
        });
    }

    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    return showClaimEditor(player, claim, fromAdmin, adminContext);
}

async function manageFlags(player, claim, fromAdmin, adminContext) {
    if (!canEditClaim(player, claim)) return;
    if (!claim.flags) claim.flags = {};
    if (typeof claim.flags.interact !== 'boolean') claim.flags.interact = false;
    claim.flags.tnt = false;
    if (typeof claim.flags.pvp !== 'boolean') claim.flags.pvp = false;
    const form = new ActionFormData().title("Manage Flags").body("Select a flag to turn it on or off.");
    const interactStatus = claim.flags.interact ? "§aAllowed" : "§cDenied";
    form.button(`Non-member Interaction\n§rStatus: ${interactStatus}`);
    form.button("§cTNT Explosions\n§rStatus: §cDenied (Server Enforced)");
    const pvpStatus = !claim.baseId && claim.flags.pvp ? "§aAllowed" : "§cDenied";
    form.button(`§4Player vs. Player (PvP)\n§rStatus: ${pvpStatus}`);
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if (res.canceled || res.selection === 3) return showClaimEditor(player, claim, fromAdmin, adminContext);
    switch (res.selection) {
        case 0: claim.flags.interact = !claim.flags.interact; break;
        case 1:
            player.sendMessage("§cTNT explosions are permanently disabled by server policy.");
            break;
        case 2: if(claim.baseId)player.sendMessage('Player combat is disabled in protected bases.');else claim.flags.pvp = !claim.flags.pvp; break;
    }
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    system.run(() => manageFlags(player, claim, fromAdmin, adminContext));
}

async function showManageMessagesMenu(player, claim, fromAdmin, adminContext, draft = null) {
    if (!canEditClaim(player, claim)) return;
    const defaultWelcome = draft ? draft.welcome : (claim.welcomeMessage || `Welcome to ${claim.name}!`);
    const defaultFarewell = draft ? draft.farewell : (claim.farewellMessage || "");
    const form = new ModalFormData().title("Set Custom Messages")
        .textField("Welcome Message (required, shows on enter):", "Enter welcome message", { defaultValue: defaultWelcome })
        .textField("Farewell Message (optional, shows on leave):", "Leave blank for none", { defaultValue: defaultFarewell });
    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if (res.canceled) return system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));

    const rawWelcome = typeof res.formValues?.[0] === 'string' ? res.formValues[0] : "";
    const rawFarewell = typeof res.formValues?.[1] === 'string' ? res.formValues[1] : "";
    const trimmedWelcome = rawWelcome.trim();
    const trimmedFarewell = rawFarewell.trim();

    if (trimmedWelcome.length === 0) {
        player.sendMessage("§cWelcome message cannot be empty. Please enter a valid message.");
        return system.run(() => showManageMessagesMenu(player, claim, fromAdmin, adminContext, { welcome: rawWelcome, farewell: rawFarewell }));
    }
    if (trimmedWelcome.length > 100) {
        player.sendMessage("§cWelcome message cannot exceed 100 characters.");
        return system.run(() => showManageMessagesMenu(player, claim, fromAdmin, adminContext, { welcome: rawWelcome, farewell: rawFarewell }));
    }
    if (trimmedFarewell.length > 100) {
        player.sendMessage("§cFarewell message cannot exceed 100 characters.");
        return system.run(() => showManageMessagesMenu(player, claim, fromAdmin, adminContext, { welcome: rawWelcome, farewell: rawFarewell }));
    }

    delete claim.muteMessages;
    claim.welcomeMessage = trimmedWelcome;
    claim.farewellMessage = trimmedFarewell.length > 0 ? trimmedFarewell : null;
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    player.sendMessage("§aMessage settings updated!");
    system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));
}

async function renameClaim(player, claim, fromAdmin, adminContext, draftName = null) {
    if (!canEditClaim(player, claim)) return;
    const defaultName = draftName !== null ? draftName : claim.name;
    const form = new ModalFormData().title("Rename Claim").textField("Enter a new name for the claim:", "Claim Name", { defaultValue: defaultName });
    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if (res.canceled) return system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));
    const rawName = typeof res.formValues?.[0] === 'string' ? res.formValues[0] : "";
    const trimmedName = rawName.trim();
    if (trimmedName.length === 0) {
        player.sendMessage("§cClaim name cannot be empty. Please try again.");
        return system.run(() => renameClaim(player, claim, fromAdmin, adminContext, rawName));
    }
    if (trimmedName.length > 32) {
        player.sendMessage("§cClaim name cannot exceed 32 characters. Please try again.");
        return system.run(() => renameClaim(player, claim, fromAdmin, adminContext, rawName));
    }
    claim.name = trimmedName;
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    player.sendMessage("§aClaim successfully renamed!");
    system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));
}

async function manageClaimMembers(player, claim, fromAdmin, adminContext) {
    if (!canEditClaim(player, claim)) return;
    if (!claim.members) claim.members = [];
    const form = new ActionFormData().title("Manage Members").body(`Members: ${claim.members.join(", ") || "None"}`);
    form.button("§2Add Online Player");
    form.button("Remove Member");
    form.button("Back");

    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if (res.canceled || res.selection === 2) return system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));

    if (res.selection === 0) {
        system.run(() => addMemberFromList(player, claim, fromAdmin, adminContext));
    } else {
        if (claim.members.length === 0) {
            player.sendMessage("§cNo members to remove.");
            return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
        }
        // Resolve the click against the names exactly as shown, not the live list.
        const shown = [...claim.members];
        const removeForm = new ActionFormData().title("Remove Member");
        shown.forEach(m => removeForm.button(m));
        const rres = await forceShow(player, removeForm);
        if (!rres) return;
    if (!canEditClaim(player, claim)) return;
        if (rres.canceled) return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));

        const removedName = shown[rres.selection];
        if (removedName === undefined) return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
        const confirm = await forceShow(player, buildConfirm({
            area: "Land Claim", screen: "Remove member", destructive: true,
            lines: [`Remove ${tone("value", removedName)} from ${tone("value", plain(claim.name))}?`,
                "They lose build and container access here."],
            confirmLabel: `Remove ${removedName}`,
        }));
        if (!confirm) return;
        if (!canEditClaim(player, claim)) return;
        if (confirm.canceled || confirm.selection !== 0) return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
        // Find them again by name: the list may have changed while the form was open.
        const index = claim.members.indexOf(removedName);
        if (index < 0) {
            player.sendMessage(`§e${removedName} is no longer a member.§r`);
            return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
        }
        claim.members.splice(index, 1);
        if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
        player.sendMessage(`§eRemoved ${removedName} from claim members.§r`);
        system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
    }
}

async function addMemberFromList(player, claim, fromAdmin, adminContext) {
    if (!canEditClaim(player, claim)) return;
    const allPlayers = Array.from(world.getPlayers());
    const candidates = allPlayers.filter(p =>
        p.name !== player.name &&
        p.name !== claim.owner &&
        (!claim.members || !claim.members.includes(p.name)) &&
        (!claim.banned || !claim.banned.includes(p.name))
    );

    if (candidates.length === 0) {
        player.sendMessage("§eNo eligible players are currently online to add.");
        return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
    }

    const form = new ModalFormData().title("Add Member");
    const names = candidates.map(p => p.name);
    form.dropdown("Select Player to Add:", names, { defaultValueIndex: 0 });

    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if (res.canceled) return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));

    const selectedName = names[res.formValues[0]];
    if (selectedName) {
        if (!claim.members) claim.members = [];

        import("./config.js").then(({ MAX_MEMBERS_PER_CLAIM }) => {
            if (claim.members.length >= MAX_MEMBERS_PER_CLAIM && !fromAdmin) {
                player.sendMessage(`§cYou have reached the maximum member limit of ${MAX_MEMBERS_PER_CLAIM}.`);
            } else {
                claim.members.push(selectedName);
                if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
                player.sendMessage(`§aAdded ${selectedName} to claim members!`);
            }
            system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
        });
        return;
    }

    system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
}

async function manageClaimBans(player, claim, fromAdmin, adminContext) {
    if (!canEditClaim(player, claim)) return;
    if (!claim.banned) claim.banned = [];

    const form = new ActionFormData().title("Manage Bans").body(`Banned Players: ${claim.banned.join(", ") || "None"}`);
    form.button("§cBan Online Player");
    form.button("Unban Player");
    form.button("Back");

    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if (res.canceled || res.selection === 2) return system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));

    if (res.selection === 0) {
        system.run(() => banPlayerFromList(player, claim, fromAdmin, adminContext));
    } else {
        if (claim.banned.length === 0) {
            player.sendMessage("§cNo players are currently banned.");
            return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));
        }
        const shown = [...claim.banned];
        const removeForm = new ActionFormData().title("Unban Player").body("Select a player to unban:");
        shown.forEach(m => removeForm.button(m));
        const rres = await forceShow(player, removeForm);
        if (!rres) return;
    if (!canEditClaim(player, claim)) return;
        if (rres.canceled) return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));

        // Unban the name that was shown, found again by name in the current list.
        const unbannedName = shown[rres.selection];
        const index = unbannedName === undefined ? -1 : claim.banned.indexOf(unbannedName);
        if (index < 0) {
            player.sendMessage("§eThat player is no longer banned.§r");
            return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));
        }
        claim.banned.splice(index, 1);
        if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
        player.sendMessage(`§a${unbannedName} has been unbanned.`);
        system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));
    }
}

async function banPlayerFromList(player, claim, fromAdmin, adminContext) {
    if (!canEditClaim(player, claim)) return;
    const allPlayers = Array.from(world.getPlayers());
    const banCandidates = allPlayers.filter(p =>
        p.name !== player.name &&
        p.name !== claim.owner &&
        (!claim.members || !claim.members.includes(p.name)) &&
        (!claim.banned.includes(p.name))
    );

    if (banCandidates.length === 0) {
        player.sendMessage("§eNo eligible players are currently online to ban.");
        return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));
    }

    const form = new ModalFormData().title("Ban Online Player");
    const names = banCandidates.map(p => p.name);
    form.dropdown("Select Player to Ban:", names, { defaultValueIndex: 0 });

    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if (res.canceled) return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));

    const selectedName = names[res.formValues[0]];
    if (selectedName) {
        const confirm = await forceShow(player, buildConfirm({
            area: "Land Claim", screen: "Ban player", destructive: true,
            lines: [`Ban ${tone("value", selectedName)} from ${tone("value", plain(claim.name))}?`,
                "They can't enter, and are pushed out if they're inside now."],
            confirmLabel: `Ban ${selectedName}`,
        }));
        if (!confirm) return;
        if (!canEditClaim(player, claim)) return;
        if (confirm.canceled || confirm.selection !== 0) return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));
        if (claim.banned.includes(selectedName) || selectedName === claim.owner || (claim.members ?? []).includes(selectedName)) {
            player.sendMessage(`§eNothing changed: ${selectedName}'s access changed while you were deciding.§r`);
            return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));
        }
        claim.banned.push(selectedName);
        if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");

        const targetPlayer = allPlayers.find(p => p.name === selectedName);
        if (targetPlayer) {
            const tClaim = getClaimAt(targetPlayer.location, targetPlayer.dimension.id);
            if (tClaim === claim) {
                const centerX = (claim.min.x + claim.max.x) / 2;
                const centerZ = (claim.min.z + claim.max.z) / 2;
                const dirX = targetPlayer.location.x - centerX;
                const dirZ = targetPlayer.location.z - centerZ;
                const length = Math.hypot(dirX, dirZ) || 1;
                targetPlayer.applyKnockback({ x: dirX / length * 3, z: dirZ / length * 3 }, 0.5);
                targetPlayer.sendMessage("§cYou were banned from this claim and expelled!");
            }
        }

        player.sendMessage(`§c${selectedName} has been banned from this claim.`);
    }

    system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));
}

async function deleteClaim(player, claim, fromAdmin = false, adminContext = {}) {
    if (!canEditClaim(player, claim)) return;
    const originalTeam=baseTeam(claim),originalOwner=claim.owner;
    const form = new MessageFormData().title("§cConfirm Deletion").body(`Are you sure you want to delete the claim "${claim.name}"?`).button2("§cConfirm").button1("Cancel");
    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if(baseTeam(claim)!==originalTeam||claim.owner!==originalOwner)return player.sendMessage('Base ownership changed. Review the new owner before releasing this land.');
    if (res.selection === 1) {
        ALL_DATA.claims = ALL_DATA.claims.filter(c => c !== claim);
        if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
        player.sendMessage(`§eClaim '${claim.name}' deleted.`);
    }
    if (fromAdmin) {
        if (claim.owner === 'Server') return system.run(() => showServerClaimsList(player));
        return system.run(() => showAdminPlayerClaimList(player, adminContext.targetName));
    }
    return system.run(() => showMyClaimsList(player));
}

export async function showPublishedClaimsList(player) {
    if (!player.isValid || !isStorageReady()) return;
    const publishedClaims = ALL_DATA.claims.filter(c => c.isPublished);
    const form = new ActionFormData().title("Published Claims");
    if (publishedClaims.length === 0) {
        form.body("There are no published claims to visit yet.");
    } else {
        form.body("Select a destination to learn more about it.");
        publishedClaims.forEach(claim => {
            if (!claim.visitors) claim.visitors = [];
            if (!claim.upvotes) claim.upvotes = [];
            if (!claim.downvotes) claim.downvotes = [];
            const score = claim.upvotes.length - claim.downvotes.length;
            const scoreColor = score > 0 ? "§a" : score < 0 ? "§c" : "§7";
            form.button(`§f${claim.name}§r [${claim.min.x}, ${claim.min.z}]\n§7Owner: ${baseOwnerLabel(claim)} | §b${claim.visitors.length} Visits | Score: ${scoreColor}${score}`);
        });
    }
    form.button("Back");
    const stillVisible = () => {
        if (!isStorageReady()) return false;
        const current = new Set(ALL_DATA.claims);
        return publishedClaims.every(claim => claim.isPublished && current.has(claim));
    };
    const res = await forceShow(player, form, stillVisible);
    if (!res) return;
    if (!stillVisible()) return showPublishedClaimsList(player);
    if (res.canceled || res.selection === publishedClaims.length) return showMainMenu(player);
    system.run(() => showPublishedClaimInfo(player, publishedClaims[res.selection]));
}

export async function showPublishedClaimInfo(player, claim) {
    const published = () => isStorageReady() && claim?.isPublished && ALL_DATA.claims.includes(claim);
    const refreshDirectory = () => {
        if (!player.isValid || !isStorageReady()) return;
        player.sendMessage("§eThat claim is no longer published.");
        return showPublishedClaimsList(player);
    };
    if (!published()) return refreshDirectory();
    if (!claim.visitors) claim.visitors = [];
    if (!claim.upvotes) claim.upvotes = [];
    if (!claim.downvotes) claim.downvotes = [];
    const sizeX = claim.max.x - claim.min.x + 1;
    const sizeZ = claim.max.z - claim.min.z + 1;
    const body = `Owner: ${baseOwnerLabel(claim)}\nCoordinates: (${claim.min.x}, ${claim.min.z}) to (${claim.max.x}, ${claim.max.z})\nSize: ${sizeX}x${sizeZ} blocks\n\n§bUnique Visitors: ${claim.visitors.length}\n§aUpvotes: ${claim.upvotes.length} §7| §cDownvotes: ${claim.downvotes.length}`;
    const form = new ActionFormData().title(claim.name).body(body);
    form.button("§2Vote Up");
    form.button("§cVote Down");
    form.button("Back");
    const res = await forceShow(player, form, published);
    if (!res) return;
    if (!player.isValid) return;
    if (!published()) return refreshDirectory();
    if (res.canceled || res.selection === 2) return system.run(() => showPublishedClaimsList(player));
    const playerName = player.name;
    switch (res.selection) {
        case 0:
            if (playerName === claim.owner) {
                player.sendMessage("§cYou cannot vote on your own claim.");
            } else if (claim.upvotes.includes(playerName)) {
                player.sendMessage("§eYou have already upvoted this claim.");
            } else {
                claim.downvotes = claim.downvotes.filter(name => name !== playerName);
                claim.upvotes.push(playerName);
                if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
                player.sendMessage("§aYour upvote has been cast!");
            }
            return system.run(() => showPublishedClaimInfo(player, claim));
        case 1:
            if (playerName === claim.owner) {
                player.sendMessage("§cYou cannot vote on your own claim.");
            } else if (claim.downvotes.includes(playerName)) {
                player.sendMessage("§eYou have already downvoted this claim.");
            } else {
                claim.upvotes = claim.upvotes.filter(name => name !== playerName);
                claim.downvotes.push(playerName);
                if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
                player.sendMessage("§cYour downvote has been cast!");
            }
            return system.run(() => showPublishedClaimInfo(player, claim));
    }
}

export async function showStatisticsMenu(player) {
    const form = new ActionFormData().title("Server Statistics").body("View server-wide claim leaderboards.");
    form.button("§bMost Popular Claims\n§7Most unique visitors").button("§eLargest Claims\n§7By total area").button("§dTop Land Owners\n§7Total area claimed by player").button("§aCommunity Hubs\n§7Most members").button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (res.canceled || res.selection === 4) return showMainMenu(player);
    const leaderboardFunctions = [
        showPopularityLeaderboard,
        showLargestClaimLeaderboard,
        showTopOwnerLeaderboard,
        showCommunityHubLeaderboard
    ];
    system.run(() => leaderboardFunctions[res.selection](player));
}

async function showPopularityLeaderboard(player) {
    const form = new ActionFormData().title("Most Popular Claims");
    const sortedClaims = ALL_DATA.claims
        .filter(c => c.isPublished && c.visitors && c.visitors.length > 0)
        .sort((a, b) => b.visitors.length - a.visitors.length)
        .slice(0, 20);
    if (sortedClaims.length === 0) form.body("No claims have been visited yet.");
    sortedClaims.forEach((c, i) => {
        form.button(`§l§e#${i + 1}§r: ${c.name}\n§7Owner: ${c.owner} - §b${c.visitors.length} Visitors`);
    });
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (res.canceled || res.selection === sortedClaims.length) return system.run(() => showStatisticsMenu(player));
}

async function showLargestClaimLeaderboard(player) {
    const form = new ActionFormData().title("Largest Claims");
    const sortedClaims = ALL_DATA.claims
        .map(c => ({ ...c, area: (c.max.x - c.min.x + 1) * (c.max.z - c.min.z + 1) }))
        .sort((a, b) => b.area - a.area)
        .slice(0, 20);
    if (sortedClaims.length === 0) form.body("There are no claims on the server.");
    sortedClaims.forEach((c, i) => {
        form.button(`§l§e#${i + 1}§r: ${c.name}\n§7Owner: ${c.owner} - §e${c.area} Blocks`);
    });
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (res.canceled || res.selection === sortedClaims.length) return system.run(() => showStatisticsMenu(player));
}

async function showTopOwnerLeaderboard(player) {
    const form = new ActionFormData().title("Top Land Owners");
    const ownerTotals = {};
    for (const claim of ALL_DATA.claims) {
        if (claim.owner === 'Server') continue;
        const area = (claim.max.x - claim.min.x + 1) * (claim.max.z - claim.min.z + 1);
        ownerTotals[claim.owner] = (ownerTotals[claim.owner] || 0) + area;
    }
    const sortedOwners = Object.entries(ownerTotals)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 20);
    if (sortedOwners.length === 0) form.body("No players own any land yet.");
    sortedOwners.forEach(([name, area], i) => {
        form.button(`§l§e#${i + 1}§r: ${name}\n§d${area.toLocaleString()} Blocks Claimed`);
    });
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (res.canceled || res.selection === sortedOwners.length) return system.run(() => showStatisticsMenu(player));
}

async function showCommunityHubLeaderboard(player) {
    const form = new ActionFormData().title("Community Hubs");
    const sortedClaims = ALL_DATA.claims
        .filter(c => c.members && c.members.length > 0)
        .sort((a, b) => b.members.length - a.members.length)
        .slice(0, 20);
    if (sortedClaims.length === 0) form.body("No claims have any members yet.");
    sortedClaims.forEach((c, i) => {
        form.button(`§l§e#${i + 1}§r: ${c.name}\n§7Owner: ${c.owner} - §a${c.members.length} Members`);
    });
    form.button("Back");
    const res = await forceShow(player, form);
    if (!res) return;
    if (res.canceled || res.selection === sortedClaims.length) return system.run(() => showStatisticsMenu(player));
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
