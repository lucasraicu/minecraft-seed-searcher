import { installHudNoticeClient, showSharedHudNotice, clearSharedHudNotice } from './hud-notice-client.js';
installHudNoticeClient('grave');
import { openGraveRecovery } from './grave-recovery-menu.js'
import { ArenaRespawns } from './arena-respawn.js'
import { CombatLogGraves } from './combat-log-recovery.js'
import { createCombatLogPort, solidFloor } from './combat-log-port.js'
import { world, EquipmentSlot, ItemLockMode, system, MolangVariableMap, ScriptEventSource } from "@minecraft/server"
const equipmentSlots = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand]
const arenaRespawns = new ArenaRespawns(world);

system.afterEvents.scriptEventReceive.subscribe(event => {
    if(event.id!=='economy:arena_respawn' || event.sourceType!=='Server' || event.sourceEntity || event.sourceBlock)return;
    let data;
    try{
        if(event.message.length>2048)return;
        data=JSON.parse(event.message);
        if(data?.version!==1 || !['ARM','ACTIVATE','FINISH'].includes(data.action) ||
            typeof data.playerId!=='string'||data.playerId.length>128||typeof data.matchId!=='string'||!data.matchId||data.matchId.length>128||
            typeof data.requestId!=='string'||!data.requestId||data.requestId.length>128)return;
        const player=world.getAllPlayers().find(value=>value.id===data.playerId);
        if(data.action==='ARM'){
            if(!player)throw Error('Arena player is offline');
            if(world.gameRules.keepInventory!==true)throw Error('Grave inventory retention rule is not active');
            arenaRespawns.arm(player,data.matchId,data.entrance);
        }else if(data.action==='ACTIVATE'){
            if(!player)throw Error('Arena player is offline');
            arenaRespawns.activate(player,data.matchId);
        }else{
            // A same-tick final-death callback may still be queued in this pack.
            // Complete membership only after all death producers have observed it.
            system.runTimeout(()=>{
                try{
                    if(player?.isValid!==false&&player)arenaRespawns.finish(player,data.matchId);
                    else arenaRespawns.finishOffline(data.playerId,data.matchId);
                    world.getDimension('minecraft:overworld').runCommand('scriptevent economy:arena_respawn_ack '+JSON.stringify({version:1,playerId:data.playerId,matchId:data.matchId,requestId:data.requestId,ready:true}));
                }catch(error){console.warn('[Grave] Arena spawn restore held: '+String(error));}
            },2);
            return;
        }
        world.getDimension('minecraft:overworld').runCommand('scriptevent economy:arena_respawn_ack '+JSON.stringify({version:1,playerId:data.playerId,matchId:data.matchId,requestId:data.requestId,ready:true}));
    }catch(error){
        if(data?.requestId)try{world.getDimension('minecraft:overworld').runCommand('scriptevent economy:arena_respawn_ack '+JSON.stringify({version:1,playerId:data.playerId,matchId:data.matchId,requestId:data.requestId,ready:false}));}catch{ }
        console.warn('[Grave] Arena admission held: '+String(error));
    }
});

// Bank exclusion is shared by a server-origin event because dynamic properties
// are isolated between behavior pack UUIDs. Persist it in this pack for reloads.
let bankZone;
let invalidBankZone = false;
function validBankZone(data) {
    const b=data?.bounds,o=data?.origin;
    return data?.version===1 && typeof data.zoneId==='string' && data.zoneId.length>0 && data.zoneId.length<=128 &&
        data.dimension==='minecraft:overworld' && b?.min && b?.max && o &&
        [b.min.x,b.min.y,b.min.z,b.max.x,b.max.y,b.max.z,o.x,o.y,o.z].every(Number.isSafeInteger) &&
        b.max.x-b.min.x===36 && b.max.z-b.min.z===40 && b.min.y>=-64 && b.max.y<=319 &&
        b.max.y>b.min.y && b.max.y-b.min.y<=128 && o.y>=b.min.y && o.y<=b.max.y &&
        o.x===b.min.x+2 && o.z===b.min.z+2;
}
function readBankZone() {
    if (bankZone) return bankZone;
    try {
        const raw = world.getDynamicProperty("economy:grave_bank_zone");
        if (raw === undefined) return undefined;
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : undefined;
        if (!validBankZone(parsed)) throw new Error('Invalid saved bank exclusion');
        bankZone=parsed; invalidBankZone=false;
    } catch (_) { invalidBankZone=true; }
    return bankZone;
}
function insideBank(dimension, location) {
    const zone = readBankZone(); if (invalidBankZone) return true; if (!zone || dimension.id !== zone.dimension) return false;
    const { min, max } = zone.bounds;
    return location.x >= min.x && location.x < max.x + 1 && location.z >= min.z && location.z < max.z + 1 && location.y >= min.y && location.y <= max.y + 1;
}
// Bound each search to the 80 neighbors in a four-block radius. Never
// replace an adjacent marker or overwrite an unverified block on fallback.
function nearbyGraveSpace(dimension,origin) {
    for(let radius=1;radius<=4;radius++){
        for(let dx=-radius;dx<=radius;dx++)for(let dz=-radius;dz<=radius;dz++){
            if(Math.max(Math.abs(dx),Math.abs(dz))!==radius)continue;
            const point={x:origin.x+dx,y:origin.y,z:origin.z+dz};
            try{
                const block=dimension.getBlock(point);
                if(block?.typeId==='minecraft:air'&&!insideBank(dimension,point)&&
                    !dimension.getEntitiesAtBlockLocation(point).some(e=>e.typeId==='entity:grave_inventory'))return point;
            }catch{ /* An unloaded neighbor cannot establish safe placement. */ }
        }
    }
}
// Stable API bank recovery. Never admit a partial block by suffix alone.
const bankBuildingFloors=new Set([
    'deepslate_bricks','cracked_deepslate_bricks','deepslate_tiles','cracked_deepslate_tiles',
    'tuff_bricks','polished_tuff','mud_bricks','prismarine','prismarine_bricks','dark_prismarine',
    'nether_brick','nether_bricks','red_nether_brick','red_nether_bricks','copper_block',
    ...['white','orange','magenta','light_blue','yellow','lime','pink','gray','light_gray','cyan','purple','blue','brown','green','red','black']
      .flatMap(c=>[c+'_concrete',c+'_terracotta']),
    ...['oak','spruce','birch','jungle','acacia','dark_oak','mangrove','cherry','pale_oak']
      .flatMap(t=>[t+'_log',t+'_wood','stripped_'+t+'_log','stripped_'+t+'_wood'])
].map(id=>'minecraft:'+id));
function safeBankGraveLocation(dimension, location) {
    const zone = readBankZone(); if (invalidBankZone) return undefined; if (!zone || dimension.id !== zone.dimension) return location;
    const {min,max}=zone.bounds, cx=Math.floor((min.x+max.x)/2), cz=Math.floor((min.z+max.z)/2);
    const positions=[];
    for(const d of [0,2,-2,4,-4])positions.push([min.x-2,cz+d],[max.x+2,cz+d],[cx+d,min.z-2],[cx+d,max.z+2]);
    for(const [x,z] of positions)for(const dy of [0,1,-1,2,-2,3,-3,4,-4,5,-5,6,-6,7,-7,8,-8]) {
        const p={x:x+0.5,y:zone.origin.y+1+dy,z:z+0.5};
        try {
            const b=dimension.getBlock(p),h=dimension.getBlock({...p,y:p.y+1}),floor=dimension.getBlock({...p,y:p.y-1});
            if(b?.isAir && h?.isAir && (solidFloor(floor) || bankBuildingFloors.has(floor?.typeId)) && !floor.isLiquid && !dimension.getEntitiesAtBlockLocation(p).some(e=>e.typeId==='entity:grave_inventory') && !['minecraft:magma','minecraft:cactus','minecraft:campfire','minecraft:soul_campfire'].includes(floor.typeId)) return p;
        }catch(_){}
    }
    return undefined;
}
function acknowledgeBank(data,ready) {
    world.getDimension('minecraft:overworld').runCommand('scriptevent economy:bank_protection_ack '+JSON.stringify({version:1,zoneId:data.zoneId,addon:'grave',ready}));
}
system.afterEvents.scriptEventReceive.subscribe(event => {
    if(event.id !== 'economy:bank_protection' || event.sourceType !== 'Server' || event.sourceEntity || event.sourceBlock) return;
    let data;
    try {
        data=JSON.parse(event.message);
        if(!validBankZone(data)) return;
        const raw=JSON.stringify(data);
        world.setDynamicProperty('economy:grave_bank_zone',raw);
        if(world.getDynamicProperty('economy:grave_bank_zone')!==raw)throw new Error('Bank exclusion write verification failed');
        bankZone=data;invalidBankZone=false;
        acknowledgeBank(data,true);
    }catch(error){if(validBankZone(data)){try{acknowledgeBank(data,false);}catch(_){}}console.warn('[Grave] Bank exclusion remains unverified: '+String(error));}
});
// A held grave still owns its real native inventory. No items are reconstructed.
system.runInterval(() => {
    for(const id of ['minecraft:overworld','minecraft:nether','minecraft:the_end']){
    let dimension;try {dimension=world.getDimension(id);}catch(_){continue;}
    for(const grave of dimension.getEntities({type:'entity:grave_inventory'})) {
        if(!grave.getDynamicProperty('bank_placement_pending'))continue;
        try {
            const p=grave.location,b=dimension.getBlock(p);
            const intended=grave.getDynamicProperty('bank_placement_target');
            const sameTarget=intended && Math.floor(p.x)===Math.floor(intended.x) && Math.floor(p.y)===Math.floor(intended.y) && Math.floor(p.z)===Math.floor(intended.z);
            const ownMarker=sameTarget && !insideBank(dimension,p) && b?.typeId===graves[grave.getProperty('grave:model')] &&
                dimension.getEntitiesAtBlockLocation(p).filter(e=>e.typeId==='entity:grave_inventory').every(e=>e.id===grave.id);
            if(ownMarker) {b.setPermutation(b.permutation.withState('block:destructible',1));grave.setDynamicProperty('bank_placement_pending',undefined);grave.setDynamicProperty('bank_placement_target',undefined);finishPendingMarker(grave);continue;}
            const target=insideBank(dimension,p)?safeBankGraveLocation(dimension,p):nearbyGraveSpace(dimension,p);if(!target)continue;
            grave.setDynamicProperty('bank_placement_target',target);
            grave.setDynamicProperty('coords',target);grave.teleport(target,{dimension});
            try { const record=navigationRecords().get(grave.id);if(record)rememberGrave(grave,record.owner); } catch {}
            dimension.setBlockType(target,graves[grave.getProperty('grave:model')]);
            const placed=dimension.getBlock(target);
            if(placed?.typeId!==graves[grave.getProperty('grave:model')])throw new Error('Pending grave placement unverified');
            placed.setPermutation(placed.permutation.withState('block:destructible',1));
            grave.setDynamicProperty('bank_placement_pending',undefined);
            grave.setDynamicProperty('bank_placement_target',undefined);finishPendingMarker(grave);
        }catch(_){/* Keep real contents held for the next bounded attempt. */}
    }
    }
},20);

const graves = [
    "effect99:grave",
    "effect99:wooden_grave",
    "effect99:stone_grave",
    "effect99:stone_cross_grave",
    "effect99:stone_slab_grave",
    "effect99:blackstone_grave",
    "effect99:golden_blackstone_grave",
    "effect99:golden_cross_netherite_grave",
    "effect99:golden_netherite_grave"
]

// These access items remain movable inside the inventory, but cannot be dropped.
// Bounty compasses stay available to economy's death revocation even when this
// handler runs first; never bury an expired, inventory-locked license in a grave.
const portableItems = new Set(['effect99:key', 'economy:bank_card', 'ba:advancements_book', 'economy:rules_guide', 'economy:bounty_compass'])
// Economy's unplaced team Hunting Cache token stays with its holder like the portable items above. Only the exact
// protected form qualifies: the economy:hunting_cache type, one item, inventory-locked, kept on death, with its
// saved cache id. Any other item of that type goes to the grave as before.
function staysWithPlayer(item) {
    if (!item) return false
    if (portableItems.has(item.typeId)) return true
    try {
        return item.typeId === 'economy:hunting_cache' && item.amount === 1 && item.lockMode === ItemLockMode.inventory && item.keepOnDeath === true &&
            typeof item.getDynamicProperty === 'function' && typeof item.getDynamicProperty('economy:cache_id') === 'string'
    } catch { return false }
}
const combatLogGraves = new CombatLogGraves(world,createCombatLogPort(world,arenaRespawns,insideBank,equipmentSlots,portableItems,staysWithPlayer));
function acknowledgeCombatLog(record) {
    if(!record)return;
    const phase=record.phase==='GRAVE_READY'&&record.retrievalUnlocked!==true?'HELD':record.phase;
    world.getDimension('minecraft:overworld').runCommand('scriptevent economy:combat_log_ack '+JSON.stringify({
        version:1,request:record.request,phase,
        ...(phase==='GRAVE_READY'||phase==='COMPLETE'?{death:true,graveId:record.graveId}:{}),
    }));
}
system.afterEvents.scriptEventReceive.subscribe(event=>{
    if(event.id!=='economy:combat_log'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
    let packet;
    try{
        if(event.message.length>2048)return;
        packet=JSON.parse(event.message);if(!['EXECUTE','STATUS','COMPLETE'].includes(packet.action))return;
        const record=packet.action==='EXECUTE'?combatLogGraves.execute(packet.request):
            packet.action==='COMPLETE'?combatLogGraves.complete(packet.request):combatLogGraves.status(packet.request);
        acknowledgeCombatLog(record);
    }catch(error){
        try{
            if(packet?.request){
                const record=combatLogGraves.status(packet.request);
                world.getDimension('minecraft:overworld').runCommand('scriptevent economy:combat_log_ack '+JSON.stringify({version:1,request:packet.request,phase:record?'HELD':'REJECTED',reason:String(error).slice(0,400)}));
            }
        }catch{/* Invalid identities cannot produce a trusted recovery receipt. */}
        console.warn('[Grave] Combat-log execution remains unresolved: '+String(error));
    }
});
function protectGraveKey(item) {
    if (!portableItems.has(item?.typeId)) return false
    if (item.lockMode === ItemLockMode.inventory && item.keepOnDeath === true) return false
    item.lockMode = ItemLockMode.inventory
    item.keepOnDeath = true
    return true
}

function protectPlayerGraveKeys(player) {
    const inventory = player.getComponent('inventory').container
    // Capacity cannot change during this synchronous scan: read it once instead of once per slot.
    for (let slot = 0, end = Math.min(36, inventory.size); slot < end; slot++) {
        const item = inventory.getItem(slot)
        if (protectGraveKey(item)) inventory.setItem(slot, item)
    }
    const equipment = player.getComponent('equippable')
    const offhand = equipment.getEquipmentSlot(EquipmentSlot.Offhand).getItem()
    if (protectGraveKey(offhand)) equipment.setEquipment(EquipmentSlot.Offhand, offhand)
}

const PENDING_GRAVE_KEY_RELEASE_DP = "economy:grave_key_release_pending";
const ORPHAN_GRAVE_KEY_RELEASE_PREFIX = "economy:grave_orphan:";

function getUtf8ByteLength(str) {
    if (typeof str !== 'string') return 0;
    let bytes = 0;
    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        if (code < 0x80) {
            bytes += 1;
        } else if (code < 0x800) {
            bytes += 2;
        } else if (code >= 0xD800 && code <= 0xDBFF) {
            bytes += 4;
            i++;
        } else {
            bytes += 3;
        }
    }
    return bytes;
}

function validateReleasePayload(raw, expectedPlayerId) {
    if (typeof raw !== 'string') return null;
    if (getUtf8ByteLength(raw) > 1024) return null;
    try {
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object') return null;
        if (data.version !== 1) return null;
        const pid = data.playerId ?? data.player;
        if (typeof pid !== 'string' || pid !== expectedPlayerId) return null;
        if (data.playerId && data.playerId !== expectedPlayerId) return null;
        if (data.player && data.player !== expectedPlayerId) return null;
        if (typeof data.encounterId !== 'string' || data.encounterId.length === 0 || data.encounterId.length > 128) return null;
        if (typeof data.dimension !== 'string' || data.dimension.length === 0 || data.dimension.length > 64) return null;
        if (!Number.isSafeInteger(data.quantity) || data.quantity <= 0) return null;
        if (typeof data.itemCount !== 'undefined' && (!Number.isSafeInteger(data.itemCount) || data.itemCount < 0)) return null;
        if (typeof data.time !== 'undefined' && (!Number.isSafeInteger(data.time) || data.time <= 0)) return null;
        return data;
    } catch (_) {
        return null;
    }
}

function reloadAndRetryPendingRelease(player) {
    if (!player || (typeof player.isValid === 'boolean' && !player.isValid)) return;
    if (typeof player.id !== 'string' || !player.id) return;

    const orphanKey = `${ORPHAN_GRAVE_KEY_RELEASE_PREFIX}${player.id}`;

    // Reload world orphan fallback DP if valid identity/schema
    let orphanRaw;
    try {
        if (typeof world.getDynamicProperty === 'function') {
            orphanRaw = world.getDynamicProperty(orphanKey);
        }
    } catch (_) {}

    if (orphanRaw && typeof orphanRaw === 'string') {
        const validOrphan = validateReleasePayload(orphanRaw, player.id);
        if (validOrphan) {
            // Promote to player pending if player pending is empty or invalid
            try {
                if (typeof player.getDynamicProperty === 'function' && typeof player.setDynamicProperty === 'function') {
                    const existingPlayerPending = player.getDynamicProperty(PENDING_GRAVE_KEY_RELEASE_DP);
                    if (!existingPlayerPending || !validateReleasePayload(existingPlayerPending, player.id)) {
                        player.setDynamicProperty(PENDING_GRAVE_KEY_RELEASE_DP, orphanRaw);
                    }
                }
            } catch (_) {}
        }
    }

    // Now inspect player pending (or orphan if player pending is still empty)
    let payloadToEmit = null;
    let rawToEmit = null;

    try {
        if (typeof player.getDynamicProperty === 'function') {
            const playerPendingRaw = player.getDynamicProperty(PENDING_GRAVE_KEY_RELEASE_DP);
            if (playerPendingRaw && typeof playerPendingRaw === 'string') {
                const validated = validateReleasePayload(playerPendingRaw, player.id);
                if (validated) {
                    payloadToEmit = validated;
                    rawToEmit = playerPendingRaw;
                }
            }
        }
    } catch (_) {}

    if (!payloadToEmit && orphanRaw && typeof orphanRaw === 'string') {
        const validated = validateReleasePayload(orphanRaw, player.id);
        if (validated) {
            payloadToEmit = validated;
            rawToEmit = orphanRaw;
        }
    }

    if (payloadToEmit && rawToEmit) {
        try {
            const dim = (player.dimension && typeof player.dimension.runCommand === 'function')
                ? player.dimension
                : world.getDimension(payloadToEmit.dimension || 'minecraft:overworld');
            dim.runCommand('scriptevent economy:grave_key_released ' + rawToEmit);
        } catch (_) {}
    }
}

system.runInterval(() => {
    for (const player of world.getAllPlayers()) reloadAndRetryPendingRelease(player);
}, 200);

world.afterEvents.playerSpawn.subscribe(({ player }) => {
    // Spawned and disconnected in the same tick: the next real spawn restores and protects.
    if (!player || (typeof player.isValid === 'boolean' && !player.isValid)) return;
    try{arenaRespawns.afterSpawn(player);}catch(error){console.warn('[Grave] Arena return held: '+String(error));}
    protectPlayerGraveKeys(player);
    try {
        reloadAndRetryPendingRelease(player);
    } catch (_) {}
})

// The stock nameplate range is 64 blocks on the pinned Bedrock build.
const GRAVE_LABEL_RENDER_DISTANCE = 32;

// The publisher's player-id tag controls ownership; names are display-only.
function syncGraveOwnerLabel(grave, owner) {
    const saved = grave.getDynamicProperty("owner_name")
    const known = typeof saved === "string" && saved.trim() ? saved : undefined
    const online = !known && !owner ? world.getAllPlayers().find(p => grave.hasTag(p.id)) : undefined
    const canonical = owner?.name || online?.name
    if (canonical && canonical !== known) grave.setDynamicProperty("owner_name", canonical)
    const legacyMatch = /^§c(.*?)§r\s*\n\s*R\.I\.P$/.exec(grave.nameTag || "") ||
        /^§e(.*?)'s Grave§r\n§7R\.I\.P$/.exec(grave.nameTag || "")
    const legacy = legacyMatch?.[1].replace(/§./g, "").trim()
    const name = canonical || known || legacy
    const label = name ? `§e${name}'s Grave§r\n§7R.I.P` : "§eGravestone§r\n§7Owner name pending"
    if (grave.nameTag !== label) grave.nameTag = label
    if (grave.nameplateRenderDistance !== GRAVE_LABEL_RENDER_DISTANCE)
        grave.nameplateRenderDistance = GRAVE_LABEL_RENDER_DISTANCE
}

function graveInventories(block) {
    return block.dimension.getEntitiesAtBlockLocation(block.location)
        .filter(entity => entity.typeId === 'entity:grave_inventory')
}

world.beforeEvents.playerBreakBlock.subscribe(event => {
    if (!graves.includes(event.block.typeId)) return
    let protectedGrave = true
    try {
        protectedGrave = graveInventories(event.block).length > 0 ||
            event.block.permutation.getState("block:destructible") === 1
    } catch { /* Unavailable ownership fails closed. */ }
    if (!protectedGrave) return
    event.cancel = true
    const player = event.player
    const block = event.block
    system.run(() => {
        try { return breakGrave(player, block, true) } catch { }
    })
})

// Persist navigation separately from inventory/ownership. Unloaded graves remain
// recorded across restarts; clearing a newer grave can reveal an older one.
const NAV_PREFIX = "economy:grave_nav:"
let navigation
const pendingMarkerKey='ct:pendingMarker';
function syncPendingMarkerKey(player){
    if(!player?.isValid)return;
    const inv=player.getComponent('inventory')?.container;
    const equip=player.getComponent('equippable');
    if(!inv||!equip)return;
    for(let slot=-1;slot<Math.min(36,inv.size);slot++){
        const key=slot<0?equip.getEquipment(EquipmentSlot.Offhand):inv.getItem(slot);
        if(key?.typeId!=='effect99:key')continue;
        const id=key.getDynamicProperty(pendingMarkerKey);
        if(typeof id!=='string')continue;
        const record=navigationRecords().get(id);
        if(!record||record.pending||record.owner!==player.id)continue;
        key.setLore([`§r§9Grave location: §c${record.x}, ${record.y}, ${record.z}`,`§r§8${record.dimension}`,"§r§7Reusable: opens all YOUR gravestones"]);
        key.setDynamicProperty(pendingMarkerKey,undefined);
        if(slot<0)equip.setEquipment(EquipmentSlot.Offhand,key);
        else inv.setItem(slot,key);
        return;
    }
}
function finishPendingMarker(grave){
    const owner=navigationRecords().get(grave.id)?.owner;
    if(!owner||!grave.hasTag(owner))return;
    rememberGrave(grave,owner);
    const player=world.getAllPlayers().find(p=>p.id===owner);
    if(player)syncPendingMarkerKey(player);
}
world.afterEvents.playerSpawn.subscribe(({player})=>system.runTimeout(()=>{
    try{syncPendingMarkerKey(player);}catch(e){console.warn('[Grave] Key update deferred: '+String(e));}
},3));
function navigationRecords() {
    if (navigation) return navigation
    const records = new Map()
    for (const key of world.getDynamicPropertyIds()) {
        if (!key.startsWith(NAV_PREFIX)) continue
        const record = JSON.parse(String(world.getDynamicProperty(key)))
        if (typeof record.owner !== 'string' || typeof record.dimension !== 'string' ||
            ![record.x, record.y, record.z, record.created].every(Number.isFinite)) throw new Error('Invalid grave navigation record')
        records.set(key.slice(NAV_PREFIX.length), record)
    }
    navigation = records
    return records
}
function rememberGrave(grave, owner) {
    const records = navigationRecords()
    const position = grave.getDynamicProperty('coords') ?? grave.location
    const next = { owner, dimension: grave.dimension.id,
        x: Math.floor(position.x), y: Math.floor(position.y), z: Math.floor(position.z),
        created: records.get(grave.id)?.created ?? Date.now(),
        pending: Boolean(grave.getDynamicProperty('bank_placement_pending')) }
    try { unmarkLegacyCleared(owner, next.dimension, next.x, next.y, next.z) } catch { }
    if (JSON.stringify(records.get(grave.id)) === JSON.stringify(next)) return
    world.setDynamicProperty(NAV_PREFIX + grave.id, JSON.stringify(next))
    records.set(grave.id, next)
}
function forgetGrave(id) {
    world.setDynamicProperty(NAV_PREFIX + id, undefined)
    navigationRecords().delete(id)
}
const CLEARED_LEGACY_PREFIX = "economy:grave_cleared:"
const MAX_CLEARED_LEGACY = 32
let clearedLegacy

function normalizeDimensionId(dim) {
    if (typeof dim === 'string') return dim
    if (dim && typeof dim.id === 'string') return dim.id
    return 'minecraft:overworld'
}

function coordKey(dimension, x, y, z) {
    const dim = normalizeDimensionId(dimension)
    return `${dim}:${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`
}

function clearedLegacyRecords() {
    if (clearedLegacy) return clearedLegacy
    const records = new Map()
    try {
        for (const key of world.getDynamicPropertyIds()) {
            if (!key.startsWith(CLEARED_LEGACY_PREFIX)) continue
            try {
                const raw = world.getDynamicProperty(key)
                if (raw === undefined) continue
                const list = JSON.parse(String(raw))
                if (Array.isArray(list)) {
                    records.set(key.slice(CLEARED_LEGACY_PREFIX.length), list)
                }
            } catch { }
        }
    } catch { }
    clearedLegacy = records
    return records
}

function isLegacyCleared(owner, dimension, x, y, z) {
    if (!owner || !dimension) return false
    const records = clearedLegacyRecords()
    const list = records.get(owner)
    if (!list || !list.length) return false
    const target = coordKey(dimension, x, y, z)
    return list.some(e => coordKey(e.dimension, e.x, e.y, e.z) === target)
}

function markLegacyCleared(owner, dimension, x, y, z) {
    if (!owner || !dimension) return
    const records = clearedLegacyRecords()
    const list = records.get(owner) ?? []
    const dimId = normalizeDimensionId(dimension)
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z)
    const target = `${dimId}:${ix},${iy},${iz}`
    const filtered = list.filter(e => coordKey(e.dimension, e.x, e.y, e.z) !== target)
    filtered.push({ dimension: dimId, x: ix, y: iy, z: iz, time: Date.now() })
    if (filtered.length > MAX_CLEARED_LEGACY) {
        filtered.splice(0, filtered.length - MAX_CLEARED_LEGACY)
    }
    records.set(owner, filtered)
    try {
        world.setDynamicProperty(CLEARED_LEGACY_PREFIX + owner, JSON.stringify(filtered))
    } catch { }
}

function unmarkLegacyCleared(owner, dimension, x, y, z) {
    if (!owner || !dimension) return
    const records = clearedLegacyRecords()
    const list = records.get(owner)
    if (!list || !list.length) return
    const target = coordKey(dimension, x, y, z)
    const next = list.filter(e => coordKey(e.dimension, e.x, e.y, e.z) !== target)
    if (next.length === list.length) return
    if (next.length > 0) {
        records.set(owner, next)
        try {
            world.setDynamicProperty(CLEARED_LEGACY_PREFIX + owner, JSON.stringify(next))
        } catch { }
    } else {
        records.delete(owner)
        try {
            world.setDynamicProperty(CLEARED_LEGACY_PREFIX + owner, undefined)
        } catch { }
    }
}
function legacyKeyTarget(item) {
    const lore = item.getLore()
    const coords = lore[0]?.replace(/§./g, '').match(/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)
    const dimension = lore[1]?.replace(/§./g, '')
    if (!coords || !dimension?.startsWith('minecraft:')) return undefined
    return { dimension, x: Number(coords[1]), y: Number(coords[2]), z: Number(coords[3]) }
}
function graveCardMessage(player, item) {
    const records = navigationRecords()
    // Backfill legacy loaded graves without treating unloaded chunks as empty.
    for (const dimension of ['minecraft:overworld', 'minecraft:nether', 'minecraft:the_end']) {
        for (const grave of world.getDimension(dimension).getEntities({ type: 'entity:grave_inventory', tags: [player.id] })) {
            if (grave.getDynamicProperty('economy:retrieving') !== true) rememberGrave(grave, player.id)
        }
    }
    const remaining = []
    for (const [id, record] of records) {
        if (record.owner !== player.id) continue
        try {
            const block = world.getDimension(record.dimension).getBlock(record)
            if (!record.pending && block && !graves.includes(block.typeId)) {
                forgetGrave(id)
                try { markLegacyCleared(record.owner, record.dimension, record.x, record.y, record.z) } catch { }
                continue
            }
        } catch { /* Keep records when their chunks are unloaded. */ }
        remaining.push(record)
    }
    remaining.sort((a, b) => b.created - a.created)
    let target = remaining[0]
    if (!target) {
        // Original keys have only one location. Keep it as an unverified fallback
        // until its chunk can be inspected; never infer emptiness from unloading.
        const legacy = legacyKeyTarget(item)
        if (legacy) {
            if (isLegacyCleared(player.id, legacy.dimension, legacy.x, legacy.y, legacy.z)) {
                // Positively inspected or retrieved previously: already cleared!
            } else {
                try {
                    const block = world.getDimension(legacy.dimension).getBlock(legacy)
                    if (!block) return '§7Grave location is not loaded.\nYour card still opens your graves.'
                    if (graves.includes(block.typeId)) {
                        target = legacy
                    } else {
                        markLegacyCleared(player.id, legacy.dimension, legacy.x, legacy.y, legacy.z)
                    }
                } catch { return '§7Grave location is not loaded.\nYour card still opens your graves.' }
            }
        }
    }
    if (!target) return '§aNo unclaimed graves recorded.\n§7Your grave card is ready.'
    if (target.pending) return '§eYour grave is awaiting a safe location\noutside the bank.'
    if (target.dimension !== player.dimension.id) {
        const dimension = target.dimension.split(':')[1].replace(/^the_/, '').replace(/_/g, ' ')
        return `§pUnclaimed grave: §f${target.x}, ${target.y}, ${target.z} §7(${dimension})`
    }
    const distance = Math.floor(Math.hypot(player.location.x - target.x, player.location.y - target.y, player.location.z - target.z))
    return `§pUnclaimed grave: §c${target.x}, ${target.y}, ${target.z}\n§7Block distance: §f${distance}`
}

// Stacked HUD (device findings, December 5). While Economy's shared HUD writer is running it
// announces itself every 5 seconds, and grave directions go to it as the row between the
// balance line and the item tooltip. Without that announcement (Economy absent or older),
// directions take the action bar through the shared arbitration client as before.
const HUD_DIRECTION_EVENT = 'economy:hud_direction';
const HUD_STACK_READY_EVENT = 'economy:hud_stack_ready';
const HUD_STACK_STALE_TICKS = 300;
const GRAVE_DIRECTION_TICKS = 30;
let hudStackSeenAt;
const directionShown = new Map();

system.afterEvents?.scriptEventReceive?.subscribe?.((event) => {
    if (event.id !== HUD_STACK_READY_EVENT) return;
    if (event.sourceType !== ScriptEventSource.Server || event.sourceEntity || event.sourceBlock) return;
    hudStackSeenAt = Number(system.currentTick) || 0;
});

function hudStackAvailable() {
    return hudStackSeenAt !== undefined && (Number(system.currentTick) || 0) - hudStackSeenAt <= HUD_STACK_STALE_TICKS;
}

function sendHudDirection(player, text) {
    const payload = JSON.stringify(text === undefined
        ? { player: player.id, source: 'grave', clear: true }
        : { player: player.id, source: 'grave', text, ticks: GRAVE_DIRECTION_TICKS });
    try {
        if (typeof system.sendScriptEvent === 'function') system.sendScriptEvent(HUD_DIRECTION_EVENT, payload);
        else player.dimension.runCommand(`scriptevent ${HUD_DIRECTION_EVENT} ${payload}`);
        return true;
    } catch { return false; }
}

function showGraveDirections(player, item) {
    let message;
    try { message = graveCardMessage(player, item) }
    catch { message = '§7Grave status is unavailable.\nYour card still opens your graves.' }
    if (hudStackAvailable() && sendHudDirection(player, message)) {
        directionShown.set(player.id, { stacked: true });
        return;
    }
    // Standing directions: refreshed every second, yields to any event or critical notice.
    const token = showHudNotice(player, message, 'direction', GRAVE_DIRECTION_TICKS);
    if (token) directionShown.set(player.id, { stacked: false, token });
}

/** Clears grave directions as soon as the Grave Key is no longer selected. */
function clearGraveDirections(player) {
    const shown = directionShown.get(player.id);
    if (!shown) return;
    directionShown.delete(player.id);
    if (shown.stacked) sendHudDirection(player, undefined);
    else clearSharedHudNotice(player, shown.token);
}

function updateSelectedGraveDirections(player) {
    try {
        const item = player.getComponent('inventory')?.container?.getItem(player.selectedSlotIndex);
        if (item?.typeId === 'effect99:key') showGraveDirections(player, item);
        else clearGraveDirections(player);
    } catch { /* A player may disconnect during the update. */ }
}

world.afterEvents.playerHotbarSelectedSlotChange?.subscribe?.(({player}) => updateSelectedGraveDirections(player));
world.afterEvents.playerInventoryItemChange?.subscribe?.(({player, inventoryType, slot, beforeItemStack, itemStack}) => {
    if (inventoryType === 'Hotbar' && player?.isValid && slot === player.selectedSlotIndex &&
        (beforeItemStack?.typeId === 'effect99:key' || itemStack?.typeId === 'effect99:key')) {
        updateSelectedGraveDirections(player);
    }
});
world.afterEvents.playerLeave?.subscribe?.(({ playerId }) => { directionShown.delete(playerId); });

system.runInterval(() => {
    for (const player of world.getAllPlayers()) {
        try {
            protectPlayerGraveKeys(player);
            reloadAndRetryPendingRelease(player);
            const item = player.getComponent('inventory')?.container?.getItem(player.selectedSlotIndex);
            if (item?.typeId !== 'effect99:key') { clearGraveDirections(player); continue; }
            showGraveDirections(player, item);
        } catch { /* A player may disconnect during the update. */ }
    }
}, 20)

function countGraveContainerItems(active) {
    let quantity = 0;
    let slotCount = 0;
    let ambiguous = false;

    if (!Array.isArray(active) || active.length === 0) {
        return { quantity: 0, slotCount: 0, ambiguous: true };
    }

    for (const entity of active) {
        try {
            const containerComp = entity?.getComponent?.('inventory');
            const container = containerComp?.container;
            if (!container) {
                ambiguous = true;
                continue;
            }
            const size = typeof container.size === 'number' && container.size > 0 && container.size <= 100
                ? container.size
                : 42;
            for (let s = 0; s < size; s++) {
                let stack;
                try {
                    stack = container.getItem(s);
                } catch (_) {
                    ambiguous = true;
                    continue;
                }
                if (stack !== undefined && stack !== null) {
                    slotCount++;
                    if (typeof stack.amount === 'number' && Number.isSafeInteger(stack.amount) && stack.amount > 0) {
                        quantity += stack.amount;
                    } else {
                        ambiguous = true;
                    }
                }
            }
        } catch (_) {
            ambiguous = true;
        }
    }
    return { quantity, slotCount, ambiguous };
}

function recordAndEmitGraveKeyRelease(player, dimension, active, quantity, slotCount, phase = 'spawn_item_triggered') {
    if (!player || (typeof player.isValid === 'boolean' && !player.isValid)) return;
    if (typeof player.id !== 'string' || !player.id || player.id.length > 64) return;
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1000000) return;
    if (!Number.isSafeInteger(slotCount) || slotCount <= 0 || slotCount > 1000) return;
    if (!Array.isArray(active) || active.length === 0 || active.length > 16) return;

    for (const ent of active) {
        if (!ent || typeof ent.id !== 'string' || ent.id.length === 0 || ent.id.length > 64) return;
    }

    const primaryGrave = active[0];
    const encounterId = `${player.id}:${active.map(e => e.id).join('+')}:${Date.now()}`;
    if (encounterId.length > 128) return;

    const dimId = normalizeDimensionId(dimension);
    if (typeof dimId !== 'string' || dimId.length === 0 || dimId.length > 64) return;

    const payload = {
        version: 1,
        encounterId,
        graveId: primaryGrave.id,
        graveIds: active.map(e => e.id),
        playerId: player.id,
        player: player.id,
        dimension: dimId,
        quantity,
        itemCount: slotCount,
        time: Date.now(),
        releasePhase: phase,
        provenReleasePhase: phase,
    };

    const raw = JSON.stringify(payload);
    if (getUtf8ByteLength(raw) > 1024) return;

    let playerDpSaved = false;
    try {
        if (typeof player.setDynamicProperty === 'function') {
            player.setDynamicProperty(PENDING_GRAVE_KEY_RELEASE_DP, raw);
            if (player.getDynamicProperty(PENDING_GRAVE_KEY_RELEASE_DP) === raw) {
                playerDpSaved = true;
            }
        }
    } catch (_) {
        playerDpSaved = false;
    }

    if (!playerDpSaved) {
        let worldDpSaved = false;
        try {
            if (typeof world.setDynamicProperty === 'function') {
                const orphanKey = `${ORPHAN_GRAVE_KEY_RELEASE_PREFIX}${player.id}`;
                world.setDynamicProperty(orphanKey, raw);
                if (typeof world.getDynamicProperty === 'function' && world.getDynamicProperty(orphanKey) === raw) {
                    worldDpSaved = true;
                }
            }
        } catch (_) {
            worldDpSaved = false;
        }

        if (!worldDpSaved) return;
        return;
    }

    // Emit event safely via dimension.runCommand (NO system.sendScriptEvent)
    // Never interpolate player names into command strings
    try {
        const emitDim = (dimension && typeof dimension.runCommand === 'function')
            ? dimension
            : (player.dimension && typeof player.dimension.runCommand === 'function')
                ? player.dimension
                : world.getDimension('minecraft:overworld');
        emitDim.runCommand('scriptevent economy:grave_key_released ' + raw);
    } catch (_) {
        // Event emit failure leaves durable pending for future BA companion retry
    }
}

system.afterEvents.scriptEventReceive.subscribe(e => {
    if ((e.id === 'economy:grave_key_release_ack' || e.id === 'economy:grave_key_released_ack') &&
        e.sourceType === 'Server' && !e.sourceEntity && !e.sourceBlock) {
        try {
            const data = JSON.parse(e.message);
            const targetPlayerId = data?.playerId ?? data?.player;
            const ackEncounterId = data?.encounterId;
            if (typeof targetPlayerId === 'string' && targetPlayerId.length > 0 &&
                typeof ackEncounterId === 'string' && ackEncounterId.length > 0) {

                const targetPlayer = world.getAllPlayers().find(p => p.id === targetPlayerId);
                if (targetPlayer && typeof targetPlayer.getDynamicProperty === 'function' && typeof targetPlayer.setDynamicProperty === 'function') {
                    const pendingRaw = targetPlayer.getDynamicProperty(PENDING_GRAVE_KEY_RELEASE_DP);
                    if (pendingRaw) {
                        try {
                            const parsed = JSON.parse(String(pendingRaw));
                            if (parsed && parsed.encounterId === ackEncounterId) {
                                targetPlayer.setDynamicProperty(PENDING_GRAVE_KEY_RELEASE_DP, undefined);
                            }
                        } catch (_) {}
                    }
                }

                if (typeof world.getDynamicProperty === 'function' && typeof world.setDynamicProperty === 'function') {
                    const orphanKey = `${ORPHAN_GRAVE_KEY_RELEASE_PREFIX}${targetPlayerId}`;
                    const orphanRaw = world.getDynamicProperty(orphanKey);
                    if (orphanRaw) {
                        try {
                            const parsedOrphan = JSON.parse(String(orphanRaw));
                            if (parsedOrphan && parsedOrphan.encounterId === ackEncounterId) {
                                world.setDynamicProperty(orphanKey, undefined);
                            }
                        } catch (_) {}
                    }
                }
            }
        } catch (_) {}
        return;
    }
    const entity = e.sourceEntity
    if (!entity || entity.typeId !== 'entity:grave_inventory') return
    // A queued model-repair event must not rebuild a grave being retrieved.
    if (entity.getDynamicProperty("economy:retrieving") === true) return
    if (entity.getDynamicProperty("bank_placement_pending") || insideBank(entity.dimension, entity.location)) return
    if (e.id === "grave:model") entity.runCommand(`setblock ~ ~ ~ ${graves[entity.getProperty("grave:model")]} [\"block:destructible\"=1]`)
    else if (e.id === "grave:immovable") {
        // Graves have no gravity, collision or push response, so one is normally exactly where it was
        // last put. Teleporting it onto its own position every tick changes nothing but costs a native
        // move and a movement packet, so only a grave displaced by more than 1 mm is moved back.
        const target = entity.getDynamicProperty("coords") ?? centerCoords(entity.location)
        const at = entity.location
        if (Math.abs(at.x - target.x) > 0.001 || Math.abs(at.y - target.y) > 0.001 || Math.abs(at.z - target.z) > 0.001)
            entity.teleport(target, { keepVelocity: false })
        syncGraveOwnerLabel(entity)
    }
})

function centerCoords({ x, y, z }) {
    x = Math.floor(x) + 0.5; y = Math.floor(y) + 0.1; z = Math.floor(z) + 0.5
    return { x, y, z }
}

world.afterEvents.itemStartUseOn.subscribe(i => {
    try { const block = i.block; if (graves.includes(block.typeId)) return breakGrave(i.source, block) } catch (e) { }
})

world.afterEvents.entityHitBlock.subscribe(e => {
    try { const block = e.hitBlock; if (graves.includes(block.typeId)) return breakGrave(e.damagingEntity, block, true) } catch (e) { }
})

function breakGrave(player, block, ownerMining = false) {
    if (player?.typeId !== 'minecraft:player') return
    if (!graves.includes(block.typeId)) return
    const active = graveInventories(block)
    if (active.some(entity => !entity.hasTag(player.id))) {
        showHudNotice(player, "§cYou are not the owner of this gravestone.")
        return
    }
    if (!active.length) {
        showHudNotice(player, block.permutation.getState("block:destructible") === 1
            ? "§cGrave ownership is unavailable; try again after the area loads."
            : "§7There are no stored items in this decorative gravestone.")
        return
    }
    const inventory = player.getComponent('inventory')?.container
    const item = inventory?.getItem(player.selectedSlotIndex)
    if (!ownerMining && (!item || item.typeId !== 'effect99:key')) {
        showHudNotice(player, "§7Use a grave key or hit your own gravestone to open recovery.")
        return
    }
    const keyed = item?.typeId === 'effect99:key';
    return openGraveRecovery(player, block, active, {
        getGraves: () => graveInventories(block),
        retrieved: (grave, quantity, slotCount) => {
            if (keyed) recordAndEmitGraveKeyRelease(player, block.dimension, [grave], quantity, slotCount, 'inventory_transfer_verified');
        },
        removeEmpty: () => {
            for (const grave of active) {
                const stored=grave.getComponent('inventory')?.container;
                if (!grave.hasTag(player.id) || !stored) throw Error('Grave ownership or inventory unavailable');
                for(let slot=0;slot<stored.size;slot++)if(stored.getItem(slot))throw Error('Grave still contains items');
            }
            for (const grave of active) grave.setDynamicProperty('economy:retrieving', true);
            block.dimension.setBlockType(block.location, 'minecraft:air');
            if(block.dimension.getBlock(block.location)?.typeId !== 'minecraft:air')throw Error('Grave marker removal failed');
            for(const grave of active){grave.remove();forgetGrave(grave.id);}
            markLegacyCleared(player.id, block.dimension.id, block.location.x, block.location.y, block.location.z);
            try { world.playSound('random.break', block.location, {volume:0.5}); } catch { }
            try { world.playSound('block.end_portal.spawn', block.location, {pitch:1.5}); } catch { }
            for(let i=0;i<12;i++)try{
                block.dimension.spawnParticle('effect99:souls', {...block.location,x:block.location.x+0.5,y:block.location.y+0.5,z:block.location.z+0.5},new MolangVariableMap());
            }catch{ }
            showHudNotice(player, keyed ? '§aGravestone removed. Your reusable key is kept.' : '§aGravestone removed.');
        },
    });
}

world.afterEvents.entityDie.subscribe(e => {
    try {
        const entity = e.deadEntity
        const dimension = entity?.dimension

        if (entity?.typeId === 'minecraft:player') {
            const arenaDeath=arenaRespawns.beforeDeath(entity);
            let { x, y, z } = entity.location
            x = Math.floor(x) + 0.5; y = (dimension?.id === 'minecraft:the_end') ? Math.max(Math.floor(y), 1) : Math.floor(y); z = Math.floor(z) + 0.5
            let block;try {block=dimension.getBlock({x,y,z});}catch { /* Unloaded primary position. */ }
            if (dimension.id === 'minecraft:the_end') {
                dimension.runCommand(`fill ${x + 1} 0 ${z + 1} ${x - 1} 0 ${z - 1} minecraft:end_stone`)
            }
            let setLocation = { x, y, z }
            let bankPlacementPending = false
            if (!block || graves.includes(block.typeId) || block.typeId === 'minecraft:end_portal_frame') {
                const nearby=nearbyGraveSpace(dimension,setLocation)
                if(nearby)setLocation=nearby
                else bankPlacementPending=true
            } else if (!insideBank(dimension, setLocation) && (block.typeId === 'minecraft:lava' || block.typeId === 'minecraft:flowing_lava')) {
                for (let dx=-1; dx<=1; dx++) for (let dy=-1; dy<=1; dy++) for (let dz=-1; dz<=1; dz++) {
                    const point={x:Math.floor(x)+dx,y:y+dy,z:Math.floor(z)+dz};
                    if (insideBank(dimension,point)) continue;
                    try {
                        const liquid=dimension.getBlock(point)?.typeId;
                        if (liquid==='minecraft:lava'||liquid==='minecraft:flowing_lava')
                            dimension.setBlockType(point,'minecraft:magma');
                    } catch { /* Unloaded edge cells cannot prevent grave recovery. */ }
                }
            }
            if (insideBank(dimension, setLocation)) {
                const safe = safeBankGraveLocation(dimension, setLocation)
                if (safe) {setLocation = safe;bankPlacementPending=false;}
                else bankPlacementPending = true
            }
            x = setLocation.x; y = setLocation.y; z = setLocation.z;
            if(!bankPlacementPending){
                try {block=dimension.getBlock(setLocation);}catch {block=undefined;}
                if(!block)bankPlacementPending=true
            }

            const inventory = entity.getComponent("inventory").container
            protectPlayerGraveKeys(entity)
            const graveEntity = dimension.spawnEntity('entity:grave_inventory', { x, y, z })
            const graveInventory = graveEntity.getComponent("inventory").container
            syncGraveOwnerLabel(graveEntity, entity)
            graveEntity.addTag(entity.id)
            graveEntity.setDynamicProperty("coords", setLocation)
            combatLogGraves.bindGrave(entity,graveEntity)
            if (bankPlacementPending) graveEntity.setDynamicProperty("bank_placement_pending", true)

            if (!bankPlacementPending && block.typeId != 'minecraft:air') {
                graveEntity.runCommand(`setblock ~ ~ ~ air destroy`)
            }
            const playerLevel = entity.addLevels(0)
            const graveRank = playerLevel < 12 ? 1 : playerLevel < 25 ? 2 : playerLevel < 37 ? 3 : playerLevel < 50 ? 4 : playerLevel < 62 ? 5 : playerLevel < 75 ? 6 : playerLevel < 87 ? 7 : playerLevel < 100 ? 8 : 8
            if (!bankPlacementPending) dimension.setBlockType({ x, y, z }, graves[graveRank])
            graveEntity.setProperty("grave:model", graveRank)

            if(!arenaDeath){
                for (let i = 0; i < Math.min(entity.addLevels(0) * 7, 100); i++) dimension.spawnEntity('minecraft:xp_orb', { x, y: y + 0.25, z })
                entity.addLevels(-entity.addLevels(0) - 1)
            }

            let isEmpty = true

            for (let i = 0; i < 36; i++) {
                const item = inventory.getItem(i)
                if (staysWithPlayer(item)) continue
                inventory.moveItem(i, i, graveInventory)
                if (item) isEmpty = false
            }
            const equipment = entity.getComponent('equippable')
            let i = 37
            for (const slot of equipmentSlots) {
                const item = equipment.getEquipmentSlot(slot).getItem()?.clone()
                if (staysWithPlayer(item)) { i++; continue }
                graveInventory.setItem(i, item)
                equipment.setEquipment(slot)
                if (item) isEmpty = false
                i++
            }
            // Retain empty graves so their owner label and protection survive.
            if (!bankPlacementPending) block.setPermutation(block.permutation.withState("minecraft:cardinal_direction", ["north", "south", "west", "east"][Math.floor(Math.random() * 4)]).withState("block:destructible", 1))

            {
                // Economy owns issuance. Update any retained key with this grave location.
                let keySlot = -1
                for (let slot = 0; slot < 36; slot++) {
                    if (inventory.getItem(slot)?.typeId === 'effect99:key') { keySlot = slot; break }
                }
                const offhandKey = equipment.getEquipmentSlot(EquipmentSlot.Offhand).getItem()
                const useOffhand = keySlot < 0 && offhandKey?.typeId === 'effect99:key'
                const key = keySlot >= 0 ? inventory.getItem(keySlot) : useOffhand ? offhandKey : undefined
                if (key) {
                    protectGraveKey(key)
                    if(bankPlacementPending){
                        key.setDynamicProperty(pendingMarkerKey,graveEntity.id)
                        key.setLore(["§r§eWaiting for a safe grave location",`§r§8${dimension.id}`,"§r§7Reusable: opens all YOUR gravestones"])
                    } else {
                        if(key.getDynamicProperty(pendingMarkerKey)!==undefined)key.setDynamicProperty(pendingMarkerKey,undefined)
                    key.setLore([`§r§9Place of death: §c${x - 0.5}, ${y}, ${z - 0.5}`, `§r§8${dimension.id}`, "§r§7Reusable: opens all YOUR gravestones"])
                    }
                    if (useOffhand) equipment.setEquipment(EquipmentSlot.Offhand, key)
                    else inventory.setItem(keySlot, key)
                }
            }
            try { rememberGrave(graveEntity, entity.id) } catch { /* Contents and ownership are independent of navigation. */ }
            try { unmarkLegacyCleared(entity.id, dimension.id, setLocation.x, setLocation.y, setLocation.z) } catch { }
            acknowledgeCombatLog(combatLogGraves.confirmCustody(entity,graveEntity));
        }
    }
    catch (e) { }
})

const graveStartup=system.beforeEvents?.startup ?? world.beforeEvents.worldInitialize;
graveStartup.subscribe(i => {
    i.blockComponentRegistry.registerCustomComponent(`block:interact`, {
        onPlayerInteract: function interact({player,block}) { return breakGrave(player,block,true) }
    })
})

function initializeGraveRetention() {
    world.getDimension('overworld').runCommand('gamerule keepinventory true')
    world.gameRules.keepInventory = true
}
if(world.afterEvents.worldInitialize?.subscribe)world.afterEvents.worldInitialize.subscribe(initializeGraveRetention);
else system.run(initializeGraveRetention);

// Action-bar writes go through the shared arbitration client (STYLE.md § Action bar):
// a lower-priority message can't overwrite a higher one, and '' clears only our own.
function showHudNotice(player, text, priority = 'event', ticks = 80) {
    if (text === '') return clearSharedHudNotice(player);
    return showSharedHudNotice(player, text, { priority, ticks });
}

