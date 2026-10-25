import { world, EquipmentSlot, ItemStack, ItemLockMode, system, MolangVariableMap } from "@minecraft/server"
const equipmentSlots = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand]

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
function safeBankGraveLocation(dimension, location) {
    const zone = readBankZone(); if (invalidBankZone) return undefined; if (!zone || dimension.id !== zone.dimension) return location;
    const {min,max}=zone.bounds, cx=Math.floor((min.x+max.x)/2), cz=Math.floor((min.z+max.z)/2);
    const positions=[];
    for(const d of [0,2,-2,4,-4])positions.push([min.x-2,cz+d],[max.x+2,cz+d],[cx+d,min.z-2],[cx+d,max.z+2]);
    for(const [x,z] of positions)for(const dy of [0,1,-1,2,-2,3,-3,4,-4,5,-5,6,-6,7,-7,8,-8]) {
        const p={x:x+0.5,y:zone.origin.y+1+dy,z:z+0.5};
        try {
            const b=dimension.getBlock(p),h=dimension.getBlock({...p,y:p.y+1}),floor=dimension.getBlock({...p,y:p.y-1});
            if(b?.isAir && h?.isAir && floor?.isSolid && !floor.isLiquid && !dimension.getEntitiesAtBlockLocation(p).some(e=>e.typeId==='entity:grave_inventory') && !['minecraft:magma','minecraft:cactus','minecraft:campfire','minecraft:soul_campfire'].includes(floor.typeId)) return p;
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
    const zone=readBankZone();if(!zone)return;
    let dimension;try {dimension=world.getDimension(zone.dimension);}catch(_){return;}
    for(const grave of dimension.getEntities({type:'entity:grave_inventory'})) {
        if(!grave.getDynamicProperty('bank_placement_pending'))continue;
        try {
            const p=grave.location,b=dimension.getBlock(p);
            const intended=grave.getDynamicProperty('bank_placement_target');
            const sameTarget=intended && Math.floor(p.x)===Math.floor(intended.x) && Math.floor(p.y)===Math.floor(intended.y) && Math.floor(p.z)===Math.floor(intended.z);
            const ownMarker=sameTarget && !insideBank(dimension,p) && b?.typeId===graves[grave.getProperty('grave:model')] &&
                dimension.getEntitiesAtBlockLocation(p).filter(e=>e.typeId==='entity:grave_inventory').every(e=>e.id===grave.id);
            if(ownMarker) {b.setPermutation(b.permutation.withState('block:destructible',1));grave.setDynamicProperty('bank_placement_pending',undefined);grave.setDynamicProperty('bank_placement_target',undefined);continue;}
            const target=safeBankGraveLocation(dimension,p);if(!target)continue;
            grave.setDynamicProperty('bank_placement_target',target);
            grave.setDynamicProperty('coords',target);grave.teleport(target,{dimension});
            try { const record=navigationRecords().get(grave.id);if(record)rememberGrave(grave,record.owner); } catch {}
            dimension.setBlockType(target,graves[grave.getProperty('grave:model')]);
            const placed=dimension.getBlock(target);
            if(placed?.typeId!==graves[grave.getProperty('grave:model')])throw new Error('Pending grave placement unverified');
            placed.setPermutation(placed.permutation.withState('block:destructible',1));
            grave.setDynamicProperty('bank_placement_pending',undefined);
            grave.setDynamicProperty('bank_placement_target',undefined);
        }catch(_){/* Keep real contents held for the next bounded attempt. */}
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
const portableItems = new Set(['effect99:key', 'economy:bank_card', 'ba:advancements_book'])
function protectGraveKey(item) {
    if (!portableItems.has(item?.typeId)) return false
    if (item.lockMode === ItemLockMode.inventory && item.keepOnDeath === true) return false
    item.lockMode = ItemLockMode.inventory
    item.keepOnDeath = true
    return true
}

function protectPlayerGraveKeys(player) {
    const inventory = player.getComponent('inventory').container
    for (let slot = 0; slot < Math.min(36, inventory.size); slot++) {
        const item = inventory.getItem(slot)
        if (protectGraveKey(item)) inventory.setItem(slot, item)
    }
    const equipment = player.getComponent('equippable')
    const offhand = equipment.getEquipmentSlot(EquipmentSlot.Offhand).getItem()
    if (protectGraveKey(offhand)) equipment.setEquipment(EquipmentSlot.Offhand, offhand)
}

world.afterEvents.playerSpawn.subscribe(({ player }) => protectPlayerGraveKeys(player))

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
        try { breakGrave(player, block, true) } catch { }
    })
})

// Persist navigation separately from inventory/ownership. Unloaded graves remain
// recorded across restarts; clearing a newer grave can reveal an older one.
const NAV_PREFIX = "economy:grave_nav:"
let navigation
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

system.runInterval(() => {
    for (const player of world.getAllPlayers()) {
        try {
            protectPlayerGraveKeys(player)
            const item = player.getComponent('inventory').container.getItem(player.selectedSlotIndex)
            if (item?.typeId !== 'effect99:key') continue
            let message
            try { message = graveCardMessage(player, item) }
            catch { message = '§7Grave status is unavailable.\nYour card still opens your graves.' }
            showHudNotice(player, message)
        } catch { /* A player may disconnect during the update. */ }
    }
}, 20)

system.afterEvents.scriptEventReceive.subscribe(e => {
    const entity = e.sourceEntity
    if (!entity || entity.typeId !== 'entity:grave_inventory') return
    // A queued model-repair event must not rebuild a grave being retrieved.
    if (entity.getDynamicProperty("economy:retrieving") === true) return
    if (entity.getDynamicProperty("bank_placement_pending") || insideBank(entity.dimension, entity.location)) return
    if (e.id === "grave:model") entity.runCommand(`setblock ~ ~ ~ ${graves[entity.getProperty("grave:model")]} [\"block:destructible\"=1]`)
    else if (e.id === "grave:immovable") {
        entity.teleport(entity.getDynamicProperty("coords") ?? centerCoords(entity.location), { keepVelocity: false })
        syncGraveOwnerLabel(entity)
    }
})

function centerCoords({ x, y, z }) {
    x = Math.floor(x) + 0.5; y = Math.floor(y) + 0.1; z = Math.floor(z) + 0.5
    return { x, y, z }
}

world.afterEvents.itemStartUseOn.subscribe(i => {
    try { const block = i.block; if (graves.includes(block.typeId)) breakGrave(i.source, block) } catch (e) { }
})

world.afterEvents.entityHitBlock.subscribe(e => {
    try { const block = e.hitBlock; if (graves.includes(block.typeId)) breakGrave(e.damagingEntity, block, true) } catch (e) { }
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
    const inventory = player.getComponent('inventory').container
    const item = inventory.getItem(player.selectedSlotIndex)
    if (!ownerMining && (!item || item.typeId !== 'effect99:key')) {
        showHudNotice(player, "§7Use a grave key to retrieve your items.")
        return
    }
    // A key is reusable; only the grave's player-id tag authorizes retrieval.
    // Transformation is deferred by the engine, so fence repeated hit/use events.
    if (active.some(entity => entity.getDynamicProperty("economy:retrieving") === true)) return
    for (const entity of active) entity.setDynamicProperty("economy:retrieving", true)
    for (const entity of active) entity.triggerEvent("spawn_item")
    const { x, y, z } = block.location
    const dimension = block.dimension
    // Remove the marker without dropping a decorative grave item. The publisher's
    // transformation above releases the stored inventory and despawns its nameplate.
    dimension.setBlockType({ x, y, z }, 'minecraft:air')
    for (const grave of active) {
        try { forgetGrave(grave.id) } catch { /* Navigation must not interrupt retrieval. */ }
    }
    try { markLegacyCleared(player.id, dimension.id, x, y, z) } catch { /* Navigation must not interrupt retrieval. */ }
    world.playSound('random.break', { x, y, z }, { volume: 0.5 })
    world.playSound('block.end_portal.spawn', { x, y, z }, { pitch: 1.5 })
    for (let i = 0; i < 12; i++) {
        dimension.spawnParticle('effect99:souls', { x: x + 0.5, y: y + 0.5, z: z + 0.5 }, new MolangVariableMap())
    }
    showHudNotice(player, "§aGravestone removed and items released. Your reusable key is kept.")
}

world.afterEvents.entityDie.subscribe(e => {
    try {
        const entity = e.deadEntity
        const dimension = entity?.dimension

        if (entity?.typeId === 'minecraft:player') {
            let { x, y, z } = entity.location
            x = Math.floor(x) + 0.5; y = (dimension?.id === 'minecraft:the_end') ? Math.max(Math.floor(y), 1) : Math.floor(y); z = Math.floor(z) + 0.5
            let block = dimension.getBlock({ x, y, z })
            if (dimension.id === 'minecraft:the_end') {
                dimension.runCommand(`fill ${x + 1} 0 ${z + 1} ${x - 1} 0 ${z - 1} minecraft:end_stone`)
            }
            let setLocation = { x, y, z }
            if (graves.includes(block.typeId) || block.typeId === 'minecraft:end_portal_frame') {
                function newLocation({ x, y, z }) {
                    const locations = [{ x: x + 1, y, z }, { x: x - 1, y, z }, { x, y, z: z + 1 }, { x, y, z: z - 1 }, { x: x + 1, y, z: z + 1 }, { x: x - 1, y, z: z - 1 }, { x: x - 1, y, z: z + 1 }, { x: x + 1, y, z: z - 1 }]
                    const graveFounds = []
                    let notFound = true

                    for (const { x, y, z } of locations) {
                        const isGrave = dimension.getBlock({ x, y, z }).typeId
                        if (!graves.includes(isGrave) && isGrave != 'minecraft:end_portal_frame') {
                            setLocation = { x, y, z }
                            notFound = false
                            break
                        }
                        else { graveFounds.push({ x, y, z }) }
                    }
                    if (notFound) {
                        newLocation(graveFounds[Math.floor(Math.random() * graveFounds.length)])
                    }
                }
                newLocation({ x, y, z })
            }
            else if (!insideBank(dimension, setLocation) && (block.typeId === 'minecraft:lava' || block.typeId === 'minecraft:flowing_lava')) {
                entity.runCommand(`fill ~1 ~1 ~1 ~-1 ~-1 ~-1 magma replace lava`)
                entity.runCommand(`fill ~1 ~1 ~1 ~-1 ~-1 ~-1 magma replace flowing_lava`)
            }
            let bankPlacementPending = false
            if (insideBank(dimension, setLocation)) {
                const safe = safeBankGraveLocation(dimension, setLocation)
                if (safe) setLocation = safe
                else bankPlacementPending = true
            }
            x = setLocation.x; y = setLocation.y; z = setLocation.z;
            block = dimension.getBlock(setLocation)

            const inventory = entity.getComponent("inventory").container
            protectPlayerGraveKeys(entity)
            const graveEntity = dimension.spawnEntity('entity:grave_inventory', { x, y, z })
            const graveInventory = graveEntity.getComponent("inventory").container
            syncGraveOwnerLabel(graveEntity, entity)
            graveEntity.addTag(entity.id)
            graveEntity.setDynamicProperty("coords", setLocation)
            if (bankPlacementPending) graveEntity.setDynamicProperty("bank_placement_pending", true)

            if (!bankPlacementPending && block.typeId != 'minecraft:air') {
                graveEntity.runCommand(`setblock ~ ~ ~ air destroy`)
            }
            const playerLevel = entity.addLevels(0)
            const graveRank = playerLevel < 12 ? 1 : playerLevel < 25 ? 2 : playerLevel < 37 ? 3 : playerLevel < 50 ? 4 : playerLevel < 62 ? 5 : playerLevel < 75 ? 6 : playerLevel < 87 ? 7 : playerLevel < 100 ? 8 : 8
            if (!bankPlacementPending) dimension.setBlockType({ x, y, z }, graves[graveRank])
            graveEntity.setProperty("grave:model", graveRank)

            for (let i = 0; i < Math.min(entity.addLevels(0) * 7, 100); i++) dimension.spawnEntity('minecraft:xp_orb', { x, y: y + 0.25, z })
            entity.addLevels(-entity.addLevels(0) - 1)

            let isEmpty = true

            for (let i = 0; i < 36; i++) {
                const item = inventory.getItem(i)
                if (portableItems.has(item?.typeId)) continue
                inventory.moveItem(i, i, graveInventory)
                if (item) isEmpty = false
            }
            const equipment = entity.getComponent('equippable')
            let i = 37
            for (const slot of equipmentSlots) {
                const item = equipment.getEquipmentSlot(slot).getItem()?.clone()
                if (portableItems.has(item?.typeId)) { i++; continue }
                graveInventory.setItem(i, item)
                equipment.setEquipment(slot)
                if (item) isEmpty = false
                i++
            }
            // Retain empty graves so their owner label and protection survive.
            const permutation = block.permutation
            if (!bankPlacementPending) block.setPermutation(permutation.withState("minecraft:cardinal_direction", ["north", "south", "west", "east"][Math.floor(Math.random() * 4)]).withState("block:destructible", 1))

            {
                // Empty graves also need a key so their owner can remove them.
                let keySlot = -1
                for (let slot = 0; slot < 36; slot++) {
                    if (inventory.getItem(slot)?.typeId === 'effect99:key') { keySlot = slot; break }
                }
                const offhandKey = equipment.getEquipmentSlot(EquipmentSlot.Offhand).getItem()
                const useOffhand = keySlot < 0 && offhandKey?.typeId === 'effect99:key'
                const key = keySlot >= 0 ? inventory.getItem(keySlot) : useOffhand ? offhandKey : new ItemStack('effect99:key')
                protectGraveKey(key)
                key.setLore([`§r§9Place of death: §c${x - 0.5}, ${y}, ${z - 0.5}`, `§r§8${dimension.id}`, "§r§7Reusable: opens all YOUR gravestones"])
                if (keySlot >= 0) inventory.setItem(keySlot, key)
                else if (useOffhand) equipment.setEquipment(EquipmentSlot.Offhand, key)
                else {
                    const leftover = inventory.addItem(key)
                    if (leftover) dimension.spawnItem(leftover, setLocation)
                }
            }
            try { rememberGrave(graveEntity, entity.id) } catch { /* Contents and ownership are independent of navigation. */ }
            try { unmarkLegacyCleared(entity.id, dimension.id, setLocation.x, setLocation.y, setLocation.z) } catch { }
        }
    }
    catch (e) { }
})

world.beforeEvents.worldInitialize.subscribe(i => {
    i.blockComponentRegistry.registerCustomComponent(`block:interact`, {
        onPlayerInteract: function interact() { }
    })
})

world.afterEvents.worldInitialize.subscribe(() => {
    world.getDimension('overworld').runCommand('gamerule keepinventory true')
    world.gameRules.keepInventory = true
})

// Let the economy HUD yield while a warning or navigation message is visible.
function showHudNotice(player, text) {
    try {
        if (typeof system.sendScriptEvent === 'function') {
            system.sendScriptEvent("economy:hud_notice", JSON.stringify({ player: player.id, ticks: 80 }));
        } else {
            const dimension = player?.dimension ?? world.getDimension('minecraft:overworld');
            dimension.runCommand('scriptevent economy:hud_notice ' + JSON.stringify({ player: player.id, ticks: 80 }));
        }
    } catch { /* The original message still works without the economy bridge. */ }
    player.onScreenDisplay.setActionBar(text);
}

