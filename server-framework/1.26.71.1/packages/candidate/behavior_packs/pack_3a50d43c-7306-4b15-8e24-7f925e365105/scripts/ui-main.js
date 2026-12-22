import {publishedBase,baseScope,baseTeam,baseOwnerLabel,ownsBase} from './team-bases.js';
import { system, world } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import { MAX_PLAYER_CLAIM_SIZE } from "./config.js";
import { ALL_DATA, isStorageReady, saveAllData, getPlayerData, getClaimAt } from "./database.js";
import { isAdmin, forceShow, visualizeClaim } from "./utils.js";
import { showAdminMenu, showAdminPlayerClaimList, showServerClaimsList } from "./ui-admin.js";
import { activeClaimingPlayers } from "./protection-manager.js";
import { buildMenu, buildConfirmForm, plain, tone } from "./menu-style.js";

// Preserve the pack's busy retries and session supersession while keeping the
// displayed action map immutable for the lifetime of this particular form.
// Land Claim forms always render the stock layout regardless of any legacy scoreboard switch.
async function claimMenu(player, spec, current) {
    const {form,ids}=buildMenu(spec);
    const response=await forceShow(player,form,current);
    if(!response)return;
    return response.canceled?'exit':ids[response.selection];
}

/** Confirm through forceShow; true only for the confirm button of the dialog actually shown. */
async function claimConfirm(player, spec) {
    const {form,confirmIndex}=buildConfirmForm(spec);
    const response=await forceShow(player,form);
    if(!response)return;
    return {canceled:response.canceled,confirmed:!response.canceled&&response.selection===confirmIndex};
}
function claimModal(title){return title;}

function claimKey(claim) {
    return 'claim:'+JSON.stringify([claim.dimension||'minecraft:overworld',claim.id??claim.baseId??null,claim.min.x,claim.min.z]);
}

function canEditClaim(player, claim) {
    return isStorageReady() && player.isValid && claim && ALL_DATA.claims.includes(claim) &&
        (isAdmin(player) || (ownsBase(player,claim) && (!claim.baseId || !baseTeam(claim) || baseScope(player)?.manager)));
}

export async function showMainMenu(player) {
    if (!isStorageReady()) return player.sendMessage("§cClaim storage unavailable. Ask an operator to restore or reload it.");
    const action=await claimMenu(player,{area:'Land Claim Menu',exit:'close',
        body:[`Use a feather to mark two corners in the Overworld, up to ${MAX_PLAYER_CLAIM_SIZE} × ${MAX_PLAYER_CLAIM_SIZE} blocks. A solo player gets one protected base. Teams share up to two.`],
        buttons:[
          {id:'create',label:'Create New Claim',detail:'Select two corner blocks',icon:'textures/ui/plus',role:'primary'},
          {id:'myClaims',label:'My Claims',detail:'View and manage your claims',icon:'textures/items/map_filled'},
          {id:'published',label:'Published Claims',detail:'Find public locations',icon:'textures/items/compass_item'},
          {id:'stats',label:'Server Statistics',detail:'View leaderboards',icon:'textures/items/emerald'},
          {id:'info',label:'Claim Info',detail:'The claim you are standing in',icon:'textures/items/book_normal'},
          ...(isAdmin(player)?[{id:'admin',label:'Admin Panel',detail:'Server and player management',icon:'textures/blocks/command_block_front'}]:[])
        ]});
    if(!player.isValid||!isStorageReady())return;
    switch(action) {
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
                const membersString = baseTeam(claim)?'Current teammates':claim.members?.map(plain).join(', ')||'None';
                const body = `Where: ${directoryLocation(player,claim).text}\nOwner: ${baseOwnerLabel(claim)}\nCoordinates: (${claim.min.x}, ${claim.min.z}) to (${claim.max.x}, ${claim.max.z})\nSize: ${sizeX}x${sizeZ}\nMembers: ${membersString}\nPublished: ${claim.isPublished ? tone("success", "Yes") : tone("error", "No")}`;

                system.run(() => claimMenu(player,{area:'Claim Info',body:[plain(claim.name),body],buttons:[],exit:'close'},
                    ()=>isStorageReady()&&getClaimAt(player.location,player.dimension.id)===claim));
            } else {
                player.sendMessage("§eYou are not standing inside a claim.");
            }
            break;
        case "admin": if(isAdmin(player))system.run(() => {if(isAdmin(player))showAdminMenu(player);}); break;
    }
}

export async function showMyClaimsList(player) {
    const myClaims = ALL_DATA.claims.filter(c => c.owner!=='Server'&&ownsBase(player,c));
    const selected=await claimMenu(player,{area:'My Claims',body:[`Protected bases · ${myClaims.length}/${baseScope(player)?.limit??1}`],
        summary:{caption:'Protected bases',headline:`${myClaims.length} of ${baseScope(player)?.limit??1}`,note:'Choose a base to manage it.'},
        buttons:myClaims.map(c=>({id:claimKey(c),label:plain(c.name),detail:(c.max.x-c.min.x+1)+' × '+(c.max.z-c.min.z+1)+' blocks'}))});
    if(!selected)return;
    if(selected==='exit')return showMainMenu(player);
    const claim=myClaims.find(c=>claimKey(c)===selected);
    if(!claim||!ALL_DATA.claims.includes(claim)||!ownsBase(player,claim))return;
    if(!canEditClaim(player,claim)){
        const close=await claimMenu(player,{area:plain(claim.name),body:[
          'Team base · '+baseOwnerLabel(claim),directoryLocation(player,claim).text,
          `Coordinates: ${claim.min.x}, ${claim.min.z} to ${claim.max.x}, ${claim.max.z}`,
          'Current teammates can build here and open containers. Owners and officers manage the base.'
        ],summary:{caption:'Team base',headline:claim.isPublished?'Published':'Private',note:'Current teammates can build here and open containers. Owners and officers manage the base.'},buttons:[]},()=>isStorageReady()&&ALL_DATA.claims.includes(claim)&&ownsBase(player,claim));
        if(close==='exit')return showMyClaimsList(player);
        return;
    }
    system.run(() => showClaimEditor(player, claim));
}

export async function showClaimEditor(player, claim, fromAdmin = false, adminContext = {}) {
    if (!canEditClaim(player, claim)) return;
    if (!claim.banned) claim.banned = [];
    if (!claim.logs) claim.logs = [];

    const sizeX = claim.max.x - claim.min.x + 1;
    const sizeZ = claim.max.z - claim.min.z + 1;
    const body = `Where: ${directoryLocation(player,claim).text}\nOwner: ${baseOwnerLabel(claim)}\nCoordinates: (${claim.min.x}, ${claim.min.z}) to (${claim.max.x}, ${claim.max.z})\nSize: ${sizeX}x${sizeZ}\nPublished: ${claim.isPublished ? tone("success", "Yes") : tone("error", "No")}`;
    const publishedAtOpen=claim.isPublished;
    const publication={id:'publish',label:claim.isPublished?'Unpublish base':'Publish base'};
    const facts=`${sizeX} × ${sizeZ} blocks · ${claim.isPublished?'published':'private'}`;
    if(claim.baseId&&baseTeam(claim)){
        const action=await claimMenu(player,{area:plain(claim.name),body:[body,'All current teammates can build and use containers. Team bases are protected from PvP.'],
          summary:{caption:'Team base',headline:claim.isPublished?'Published':'Private',note:'Current teammates can build here and open containers.'},
          buttons:[{id:'boundary',label:'Show boundary',hint:'Preview the outline'},{id:'rename',label:'Rename base'},
            {...publication,hint:claim.isPublished?'Remove it from the directory':'Share its location in the directory'},
            {id:'release',label:'Release base',role:'destructive',hint:'Remove protection from this land'}]});
        if(!action||!canEditClaim(player,claim))return;
        if(action==='exit')return showMyClaimsList(player);
        if(action==='boundary')visualizeClaim(player,world.getDimension(claim.dimension),{...claim.min,y:player.location.y},{...claim.max,y:player.location.y});
        if(action==='rename')return renameClaim(player,claim,fromAdmin,adminContext);
        if(action==='release')return deleteClaim(player,claim,fromAdmin,adminContext);
        if(action==='publish'){
            if(claim.isPublished!==publishedAtOpen)return player.sendMessage('Publication changed. Open the base again.');
            const published=claim.isPublished;claim.isPublished=!published;
            if(!saveAllData()){claim.isPublished=published;player.sendMessage('Publication change could not be saved.');}
            else player.sendMessage(claim.isPublished?'Team base published in the public directory.':'Team base removed from the public directory.');
        }
        return;
    }
    const selection=await claimMenu(player,{area:plain(claim.name),body:[body],
        summary:{caption:'Personal claim',headline:claim.isPublished?'Published':'Private',note:facts+'\n'+directoryLocation(player,claim).text},buttons:[publication,
        {id:'messages',label:'Set custom messages',detail:'Entry and exit text'},
        {id:'boundary',label:'Show boundary'},{id:'flags',label:'Manage flags',detail:'PvP, TNT and interaction'},
        {id:'members',label:'Manage members'},{id:'bans',label:'Manage bans'},
        {id:'log',label:'View activity log',detail:'Recent broken blocks'},{id:'rename',label:'Rename claim'},
        {id:'transfer',label:'Transfer ownership'},{id:'release',label:'Release claim',role:'destructive',hint:'Remove protection from this land'}]});
    if(!selection||!canEditClaim(player,claim))return;
    if(selection==='exit'){
        if (fromAdmin) {
            if (claim.owner === 'Server') return system.run(() => showServerClaimsList(player));
            return system.run(() => showAdminPlayerClaimList(player, adminContext.targetName));
        }
        return system.run(() => showMyClaimsList(player));
    }

    switch (selection) {
        case 'publish':
            if(claim.isPublished!==publishedAtOpen)return player.sendMessage('Publication changed. Open the claim again.');
            claim.isPublished = !publishedAtOpen;
            if(!saveAllData()){claim.isPublished=publishedAtOpen;return player.sendMessage("Claim publication could not be saved.");}
            player.sendMessage(claim.isPublished ? "§aYour claim is now published!" : "§eYour claim is no longer published.");
            system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));
            break;
        case 'messages': system.run(() => showManageMessagesMenu(player, claim, fromAdmin, adminContext)); break;
        case 'boundary':
            visualizeClaim(player, world.getDimension(claim.dimension || "minecraft:overworld"), { ...claim.min, y: player.location.y }, { ...claim.max, y: player.location.y });
            system.run(() => showClaimEditor(player, claim, fromAdmin, adminContext));
            break;
        case 'flags': system.run(() => manageFlags(player, claim, fromAdmin, adminContext)); break;
        case 'members': system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext)); break;
        case 'bans': system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext)); break;
        case 'log': system.run(() => showClaimLogs(player, claim, fromAdmin, adminContext)); break;
        case 'rename': system.run(() => renameClaim(player, claim, fromAdmin, adminContext)); break;
        case 'transfer': system.run(() => transferClaimMenu(player, claim, fromAdmin, adminContext)); break;
        case 'release': system.run(() => deleteClaim(player, claim, fromAdmin, adminContext)); break;
    }
}

async function transferClaimMenu(player, claim, fromAdmin, adminContext) {
    if (!canEditClaim(player, claim)) return;
    const allPlayers = Array.from(world.getPlayers()).map(p => p.name).filter(n => n !== claim.owner);
    if (allPlayers.length === 0) {
        player.sendMessage("§cNo other players are currently online to transfer to.");
        return showClaimEditor(player, claim, fromAdmin, adminContext);
    }

    const form = new ModalFormData().title(claimModal("Transfer Ownership"))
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
    const confirm = await claimConfirm(player, {
        area: "Land Claim", screen: "Transfer ownership", destructive: true,
        lines: [`Give ${tone("value", plain(claim.name))} to ${tone("value", targetName)}?`,
            "They become the owner. You lose owner access unless they give it back."],
        confirmLabel: `Give claim to ${targetName}`,
    });
    if (!confirm) return;
    if (!canEditClaim(player, claim)) return;
    if (!confirm.confirmed) return showClaimEditor(player, claim, fromAdmin, adminContext);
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
    const now=Date.now(),recent=(claim.logs||[]).filter(log=>log.time>now-21600000);
    const rows=recent.map(log=>{
        const minutes=Math.max(0,Math.floor((now-log.time)/60000));
        const when=minutes<1?'Just now':minutes<60?minutes+'m ago':Math.floor(minutes/60)+'h ago';
        const where=log.x===undefined?'':` · ${log.x}, ${log.y}, ${log.z}`;
        return plain(log.player)+' broke '+plain(log.block)+where+' · '+when;
    });
    const back=await showClaimTextPages(player,'Activity log',rows,'No blocks broken in the last six hours.',()=>canEditClaim(player,claim));
    if(!back||!canEditClaim(player,claim))return;
    return showClaimEditor(player, claim, fromAdmin, adminContext);
}

async function manageFlags(player, claim, fromAdmin, adminContext) {
    if (!canEditClaim(player, claim)) return;
    if (!claim.flags) claim.flags = {};
    if (typeof claim.flags.interact !== 'boolean') claim.flags.interact = false;
    claim.flags.tnt = false;
    if (typeof claim.flags.pvp !== 'boolean') claim.flags.pvp = false;
    const selection=await claimMenu(player,{area:'Manage Flags',body:['Choose a rule to inspect or change.'],buttons:[
        {id:'interact',label:'Non-member interaction',detail:claim.flags.interact?'Allowed':'Denied'},
        {id:'tnt',label:'TNT explosions',detail:'Denied by server policy'},
        {id:'pvp',label:'Player vs. player',detail:!claim.baseId&&claim.flags.pvp?'Allowed':'Denied'}]});
    if(!selection||!canEditClaim(player,claim))return;
    if(selection==='exit')return showClaimEditor(player,claim,fromAdmin,adminContext);
    switch(selection){
        case 'interact': claim.flags.interact = !claim.flags.interact; break;
        case 'tnt':
            player.sendMessage("§cTNT explosions are permanently disabled by server policy.");
            break;
        case 'pvp': if(claim.baseId)player.sendMessage('Player combat is disabled in protected bases.');else claim.flags.pvp = !claim.flags.pvp; break;
    }
    if (!saveAllData()) return player.sendMessage("§cClaim change was not saved. Storage is paused; ask an operator to restore or reload it.");
    system.run(() => manageFlags(player, claim, fromAdmin, adminContext));
}

async function showManageMessagesMenu(player, claim, fromAdmin, adminContext, draft = null) {
    if (!canEditClaim(player, claim)) return;
    const defaultWelcome = draft ? draft.welcome : (claim.welcomeMessage || `Welcome to ${claim.name}!`);
    const defaultFarewell = draft ? draft.farewell : (claim.farewellMessage || "");
    const form = new ModalFormData().title(claimModal("Set Custom Messages"))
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
    const form = new ModalFormData().title(claimModal("Rename Claim")).textField("Enter a new name for the claim:", "Claim Name", { defaultValue: defaultName });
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
    const selected=await claimMenu(player,{area:'Manage Members',body:['Members: '+(claim.members.map(plain).join(', ')||'None')],
        buttons:[{id:'add',label:'Add online player'},{id:'remove',label:'Remove member'}]});
    if(!selected||!canEditClaim(player,claim))return;
    if(selected==='exit')return system.run(()=>showClaimEditor(player,claim,fromAdmin,adminContext));
    if(selected==='add'){
        system.run(() => addMemberFromList(player, claim, fromAdmin, adminContext));
    } else {
        if (claim.members.length === 0) {
            player.sendMessage("§cNo members to remove.");
            return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
        }
        // Resolve the click against the names exactly as shown, not the live list.
        const shown = [...claim.members];
        const selectedName=await claimMenu(player,{area:'Remove Member',buttons:shown.map(name=>({id:'player:'+name,label:plain(name)}))});
        if(!selectedName||!canEditClaim(player,claim))return;
        if(selectedName==='exit')return system.run(()=>manageClaimMembers(player,claim,fromAdmin,adminContext));
        const removedName=shown.find(name=>'player:'+name===selectedName);
        if (removedName === undefined) return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
        const confirm = await claimConfirm(player, {
            area: "Land Claim", screen: "Remove member", destructive: true,
            lines: [`Remove ${tone("value", removedName)} from ${tone("value", plain(claim.name))}?`,
                "They lose build and container access here."],
            confirmLabel: `Remove ${removedName}`,
        });
        if (!confirm) return;
        if (!canEditClaim(player, claim)) return;
        if (!confirm.confirmed) return system.run(() => manageClaimMembers(player, claim, fromAdmin, adminContext));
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

    const form = new ModalFormData().title(claimModal("Add Member"));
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
            if(!canEditClaim(player,claim)||claim.owner===selectedName||claim.members.includes(selectedName)||claim.banned?.includes(selectedName))return;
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

    const selected=await claimMenu(player,{area:'Manage Bans',body:['Banned Players: '+(claim.banned.map(plain).join(', ')||'None')],
        buttons:[{id:'ban',label:'Ban online player'},{id:'unban',label:'Unban player'}]});
    if(!selected||!canEditClaim(player,claim))return;
    if(selected==='exit')return system.run(()=>showClaimEditor(player,claim,fromAdmin,adminContext));
    if(selected==='ban'){
        system.run(() => banPlayerFromList(player, claim, fromAdmin, adminContext));
    } else {
        if (claim.banned.length === 0) {
            player.sendMessage("§cNo players are currently banned.");
            return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));
        }
        const shown = [...claim.banned];
        const selectedName=await claimMenu(player,{area:'Unban Player',buttons:shown.map(name=>({id:'player:'+name,label:plain(name)}))});
        if(!selectedName||!canEditClaim(player,claim))return;
        if(selectedName==='exit')return system.run(()=>manageClaimBans(player,claim,fromAdmin,adminContext));
        const unbannedName=shown.find(name=>'player:'+name===selectedName);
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

    const form = new ModalFormData().title(claimModal("Ban Online Player"));
    const names = banCandidates.map(p => p.name);
    form.dropdown("Select Player to Ban:", names, { defaultValueIndex: 0 });

    const res = await forceShow(player, form);
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if (res.canceled) return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));

    const selectedName = names[res.formValues[0]];
    if (selectedName) {
        const confirm = await claimConfirm(player, {
            area: "Land Claim", screen: "Ban player", destructive: true,
            lines: [`Ban ${tone("value", selectedName)} from ${tone("value", plain(claim.name))}?`,
                "They can't enter, and are pushed out if they're inside now."],
            confirmLabel: `Ban ${selectedName}`,
        });
        if (!confirm) return;
        if (!canEditClaim(player, claim)) return;
        if (!confirm.confirmed) return system.run(() => manageClaimBans(player, claim, fromAdmin, adminContext));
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
    const res = await claimConfirm(player, {area:'Land Claim',screen:'Release claim',destructive:true,lines:[
      'Release '+plain(claim.name)+'?','Anyone will be able to build here and open its chests.'
    ],confirmLabel:'Release claim'});
    if (!res) return;
    if (!canEditClaim(player, claim)) return;
    if(baseTeam(claim)!==originalTeam||claim.owner!==originalOwner)return player.sendMessage('Base ownership changed. Review the new owner before releasing this land.');
    if (res.confirmed) {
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

function directoryLocation(player,claim) {
    const dimension=claim.dimension||'minecraft:overworld';
    const where=dimension.replace('minecraft:','').replace(/_/g,' ');
    if(player.dimension.id!==dimension)return {distance:Infinity,text:where};
    const x=Math.floor(player.location.x),z=Math.floor(player.location.z);
    const dx=Math.max(claim.min.x,Math.min(x,claim.max.x))-x,dz=Math.max(claim.min.z,Math.min(z,claim.max.z))-z;
    const distance=Math.ceil(Math.hypot(dx,dz));
    if(!distance)return {distance,text:'You are here · '+where};
    const bearing=Math.round(Math.atan2(dx,-dz)/(Math.PI/4));
    return {distance,text:distance+(distance===1?' block ':' blocks ')+['N','NE','E','SE','S','SW','W','NW'][(bearing+8)%8]+' · '+where};
}

export async function showPublishedClaimsList(player,page=0,serverOnly=false) {
    if (!player.isValid || !isStorageReady()) return;
    const publishedClaims=ALL_DATA.claims.filter(c=>publishedBase(c)&&(!serverOnly||c.owner==='Server'))
        .map(claim=>({claim,location:directoryLocation(player,claim)}))
        .sort((a,b)=>a.location.distance-b.location.distance||String(a.claim.name).localeCompare(String(b.claim.name)));
    const pages=Math.max(1,Math.ceil(publishedClaims.length/6));
    page=Math.min(Math.max(0,page),pages-1);
    const shown=publishedClaims.slice(page*6,page*6+6);
    const buttons=shown.map(({claim,location})=>({id:claimKey(claim),label:plain(claim.name),detail:location.text}));
    if(serverOnly||publishedClaims.some(row=>row.claim.owner==='Server'))buttons.push({id:'filter',label:serverOnly?'Show all locations':'Show server locations'});
    const current=()=>isStorageReady()&&shown.every(({claim})=>ALL_DATA.claims.includes(claim)&&publishedBase(claim));
    const selected=await claimMenu(player,{area:'Published Claims',body:[(serverOnly?'Server locations':'All published locations')+(shown.length?'':' · Nothing published here yet.')],
        summary:{caption:serverOnly?'Server locations':'All published locations',headline:publishedClaims.length+(publishedClaims.length===1?' location':' locations'),note:shown.length?'Nearest first.':'Nothing published here yet.'},
        buttons,pager:{page,pages}},current);
    if(!selected||!player.isValid||!isStorageReady())return;
    if(!current())return showPublishedClaimsList(player,page,serverOnly);
    if(selected==='exit')return showMainMenu(player);
    if(selected==='filter')return system.run(()=>showPublishedClaimsList(player,0,!serverOnly));
    if(selected==='previous'||selected==='next')return system.run(()=>showPublishedClaimsList(player,page+(selected==='next'?1:-1),serverOnly));
    const target=shown.find(row=>claimKey(row.claim)===selected);
    if(target)system.run(()=>showPublishedClaimInfo(player,target.claim,page,serverOnly));
}

export async function showPublishedClaimInfo(player, claim, page=0, serverOnly=false) {
    const published = () => isStorageReady() && publishedBase(claim) && ALL_DATA.claims.includes(claim);
    const refreshDirectory = () => {
        if (!player.isValid || !isStorageReady()) return;
        player.sendMessage("§eThat claim is no longer published.");
        return showPublishedClaimsList(player,page,serverOnly);
    };
    if (!published()) return refreshDirectory();
    if (!claim.visitors) claim.visitors = [];
    if (!claim.upvotes) claim.upvotes = [];
    if (!claim.downvotes) claim.downvotes = [];
    const sizeX = claim.max.x - claim.min.x + 1;
    const sizeZ = claim.max.z - claim.min.z + 1;
    const body = `Where: ${directoryLocation(player,claim).text}\nOwner: ${baseOwnerLabel(claim)}\nCoordinates: (${claim.min.x}, ${claim.min.z}) to (${claim.max.x}, ${claim.max.z})\nSize: ${sizeX}x${sizeZ} blocks\n\n§bUnique Visitors: ${claim.visitors.length}\n§aUpvotes: ${claim.upvotes.length} §7| §cDownvotes: ${claim.downvotes.length}`;
    const action=await claimMenu(player,{area:plain(claim.name),body:[body],buttons:[{id:'up',label:'Vote up'},{id:'down',label:'Vote down'}]},published);
    if(!action||!player.isValid)return;
    if(!published())return refreshDirectory();
    if(action==='exit')return system.run(()=>showPublishedClaimsList(player,page,serverOnly));
    const playerName=player.name;
    switch(action){
        case 'up':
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
            return system.run(() => showPublishedClaimInfo(player,claim,page,serverOnly));
        case 'down':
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
            return system.run(() => showPublishedClaimInfo(player,claim,page,serverOnly));
    }
}

export async function showStatisticsMenu(player) {
    const buttons=[
      {id:'popular',label:'Most popular claims',detail:'Most unique visitors'},
      {id:'area',label:'Largest claims',detail:'By total area'},
      {id:'owners',label:'Top land owners',detail:'Total area by owner'},
      {id:'hubs',label:'Community hubs',detail:'Most members'}
    ];
    const selected=await claimMenu(player,{area:'Server Statistics',body:['Claim leaderboards'],buttons});
    if(!selected)return;
    if(selected==='exit')return showMainMenu(player);
    const title=buttons.find(row=>row.id===selected)?.label;
    if(!title)return;
    let scores=[];
    if(selected==='owners'){
        const totals=new Map();
        for(const claim of ALL_DATA.claims){
            if(claim.owner==='Server')continue;
            const owner=baseOwnerLabel(claim),area=(claim.max.x-claim.min.x+1)*(claim.max.z-claim.min.z+1);
            totals.set(owner,(totals.get(owner)||0)+area);
        }
        scores=[...totals].map(([name,score])=>({name,score,unit:'blocks'}));
    }else{
        for(const c of ALL_DATA.claims){
            if(selected==='popular'&&!publishedBase(c))continue;
            const score=selected==='popular'?(c.visitors?.length||0):selected==='hubs'?(c.members?.length||0):(c.max.x-c.min.x+1)*(c.max.z-c.min.z+1);
            if(score)scores.push({name:plain(c.name)+' · '+plain(baseOwnerLabel(c)),score,unit:selected==='popular'?'visitors':selected==='hubs'?'members':'blocks'});
        }
    }
    const rows=scores.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,20)
        .map((row,i)=>'#'+(i+1)+' '+row.name+' · '+row.score.toLocaleString()+' '+row.unit);
    const back=await showClaimTextPages(player,title,rows,'No entries yet.',isStorageReady);
    if(back)system.run(()=>showStatisticsMenu(player));
}

async function showClaimTextPages(player,title,rows,empty,current){
    const pages=Math.max(1,Math.ceil(rows.length/6));
    let page=0;
    while(current()){
        const selection=await claimMenu(player,{area:title,body:rows.length?rows.slice(page*6,page*6+6):[empty],
            buttons:[],pager:{page,pages}},current);
        if(!current()||!selection)return false;
        if(selection==='previous'){page--;continue;}
        if(selection==='next'){page++;continue;}
        return selection==='exit';
    }
    return false;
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
