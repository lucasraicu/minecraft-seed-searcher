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

export async function afterMenuInventoryChange(player, nextTick, change, lootTable = 'central_town/economy_inventory_refresh') {
    await new Promise(resolve => nextTick(resolve));
    if (player.isValid === false) throw Error('Player left before the inventory action.');
    const before = inventoryView(player);
    let observed = false;
    function afterTransfer() {
        if (observed || player.isValid === false) return;
        observed = true;
        try {
            const changed = [...inventoryView(player)].some(([slot, state]) => before.has(slot) && before.get(slot) !== state);
            if (!changed) return;
            nextTick(() => {
                if (player.isValid === false) return;
                try {
                    // An empty loot table sends the current inventory, even when every slot is occupied.
                    // The command gives no items and does not rewrite or reconstruct any stack.
                    const result = player.runCommand('loot give @s loot "' + lootTable + '"');
                    if (result.successCount !== 1) console.warn('[Inventory sync] Empty loot command failed');
                } catch (error) { console.warn('[Inventory sync]', String(error)); }
            });
        } catch (error) { console.warn('[Inventory sync]', String(error)); }
    }
    try {
        return await change(afterTransfer);
    } finally {
        // Async shelf operations can report the transfer before their display work finishes.
        // Other operations use the final state, including any partial transfer before an error.
        afterTransfer();
    }
}
