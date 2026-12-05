// Inventory reads are for redraw only. The action retains ownership of all item
// transfers and financial records. Never restore an earlier copy into a slot.
function slotState(item) {
    if (!item) return '';
    return JSON.stringify([item.typeId, item.amount, item.nameTag, item.getLore?.(),
        item.getComponent?.('minecraft:durability')?.damage,
        item.getComponent?.('minecraft:enchantable')?.getEnchantments?.().map(e => [e.type.id, e.level]),
        item.getDynamicPropertyIds?.().sort().map(id => [id, item.getDynamicProperty(id)]),
        item.keepOnDeath, item.lockMode]);
}

const equipmentSlots = ['Head', 'Chest', 'Legs', 'Feet', 'Offhand'];

function inventoryView(player) {
    const slots = new Map();
    function observe(slot, read) {
        try { slots.set(slot, slotState(read())); } catch { /* Only redraw comparable slots. */ }
    }
    try {
        const inventory = player.getComponent?.('minecraft:inventory')?.container;
        for (let slot = 0; slot < (inventory?.size ?? 0); slot++)
            observe(slot, () => inventory.getItem(slot));
        const equipment = player.getComponent?.('minecraft:equippable');
        if (equipment?.getEquipment)
            for (const slot of equipmentSlots) observe(slot, () => equipment.getEquipment(slot));
    } catch (error) { console.warn('[Inventory redraw]', String(error)); }
    return slots;
}

function redraw(player, slots) {
    if (player.isValid === false) return;
    for (const slot of slots) {
        try {
            if (typeof slot === 'number') {
                const inventory = player.getComponent('minecraft:inventory')?.container;
                if (inventory) inventory.setItem(slot, inventory.getItem(slot));
            } else {
                const equipment = player.getComponent('minecraft:equippable');
                if (equipment) equipment.setEquipment(slot, equipment.getEquipment(slot));
            }
        } catch (error) { console.warn('[Inventory redraw]', String(error)); }
    }
}

export async function afterMenuInventoryChange(player, nextTick, change) {
    await new Promise(resolve => nextTick(resolve));
    if (player.isValid === false) throw Error('Player left before the inventory action.');
    const before = inventoryView(player);
    try {
        return await change();
    } finally {
        // A redraw failure must not turn a committed purchase into a retry.
        try {
            if (player.isValid !== false) {
                const changed = [];
                for (const [slot, state] of inventoryView(player))
                    if (before.has(slot) && before.get(slot) !== state) changed.push(slot);
                if (changed.length) nextTick(() => redraw(player, changed));
            }
        } catch (error) { console.warn('[Inventory redraw]', String(error)); }
    }
}
