// Actual container custody only. A saved intent is a fence, never a second copy
// of the items. Native transferItem performs the source/destination movement.
const STATE = 'economy:grave_recovery';

function state(grave) {
    const raw = grave.getDynamicProperty(STATE);
    if (raw === undefined) return { version: 1, revision: 0, phase: 'READY' };
    const saved = JSON.parse(String(raw));
    if (saved.version !== 1 || !Number.isSafeInteger(saved.revision) || saved.revision < 0 ||
        !['READY', 'TRANSFER', 'DISCARD', 'HELD'].includes(saved.phase)) throw Error('Invalid grave recovery state');
    return saved;
}

function save(grave, next) {
    const raw = JSON.stringify(next);
    grave.setDynamicProperty(STATE, raw);
    if (grave.getDynamicProperty(STATE) !== raw) throw Error('Grave recovery save could not be verified');
}

function authorized(grave, player) {
    if (!player || player.typeId !== 'minecraft:player' || !grave.hasTag(player.id)) throw Error('Only the grave owner may retrieve or discard its items');
    if (grave.getDynamicProperty('economy:retrieving') === true) throw Error('This grave is already being removed');
}

function container(grave) {
    const value = grave.getComponent('inventory')?.container;
    if (!value || !Number.isSafeInteger(value.size) || value.size < 1) throw Error('Grave inventory is unavailable');
    return value;
}

function items(value) {
    const result = [];
    for (let slot = 0; slot < value.size; slot++) {
        const item = value.getItem(slot);
        if (item) {
            if (!Number.isSafeInteger(item.amount) || item.amount < 1) throw Error('Invalid grave item quantity');
            result.push({ slot, item });
        }
    }
    return result;
}

function preview(item) {
    const durability = item.getComponent?.('minecraft:durability');
    const enchantments = item.getComponent?.('minecraft:enchantable')?.getEnchantments?.() ?? [];
    const properties = (item.getDynamicPropertyIds?.() ?? []).sort().map(key => [key, item.getDynamicProperty(key)]);
    return JSON.stringify([item.typeId, item.amount, item.nameTag ?? '', item.getLore?.() ?? [],
        durability?.damage, enchantments.map(value => [value.type.id, value.level]).sort(), properties]);
}

// Native stacking comparison also checks hidden data for stackable items. For
// nonstackables it always returns false: compare the displayed item details and
// the grave's authoritative revision instead. Transfer the original native stack,
// never use these observations to reconstruct one.
function unchanged(value, snapshot) {
    const current = items(value);
    return current.length === snapshot.length && current.every((entry, i) => {
        const previous = snapshot[i];
        return entry.slot === previous.slot && preview(entry.item) === preview(previous.item) &&
            (!entry.item.isStackable || entry.item.isStackableWith(previous.item));
    });
}

export function observeGrave(grave, player) {
    authorized(grave, player);
    const saved = state(grave);
    if (saved.phase !== 'READY') throw Error('Grave recovery is held for operator review; no items will be retried');
    return { graveId: grave.id, owner: player.id, revision: saved.revision, contents: items(container(grave)) };
}

function validateObservation(grave, player, observation) {
    authorized(grave, player);
    const saved = state(grave);
    if (saved.phase !== 'READY' || observation.graveId !== grave.id || observation.owner !== player.id ||
        observation.revision !== saved.revision || !unchanged(container(grave), observation.contents)) {
        throw Error('Grave contents changed. Open the grave again before continuing');
    }
    return saved;
}

function hold(grave, saved) {
    try { save(grave, { version: 1, revision: saved.revision + 1, phase: 'HELD' }); } catch { /* Existing durable intent still fences replay. */ }
}

export function recoverGrave(grave, player, observation) {
    let saved = validateObservation(grave, player, observation);
    const source = container(grave), destination = player.getComponent('inventory')?.container;
    if (!destination || typeof source.transferItem !== 'function') throw Error('Native inventory transfer is unavailable');
    let transferred = 0;
    for (const { slot } of observation.contents) {
        const before = source.getItem(slot);
        if (!before) continue;
        save(grave, { version: 1, revision: saved.revision, phase: 'TRANSFER', slot });
        try {
            source.transferItem(slot, destination);
            const after = source.getItem(slot);
            if (after && (after.typeId !== before.typeId || after.amount > before.amount ||
                (after.isStackable && !after.isStackableWith(before)))) throw Error('Unexpected grave transfer result');
            transferred += before.amount - (after?.amount ?? 0);
            saved = { version: 1, revision: saved.revision + 1, phase: 'READY' };
            save(grave, saved);
        } catch (error) { hold(grave, saved); throw error; }
    }
    return { transferred, empty: items(source).length === 0 };
}

export function discardGraveContents(grave, player, observation) {
    const saved = validateObservation(grave, player, observation), source = container(grave);
    save(grave, { version: 1, revision: saved.revision, phase: 'DISCARD' });
    try {
        for (const { slot } of observation.contents) source.setItem(slot, undefined);
        if (items(source).length) throw Error('Grave contents could not be fully discarded');
        save(grave, { version: 1, revision: saved.revision + 1, phase: 'READY' });
        return { empty: true };
    } catch (error) { hold(grave, saved); throw error; }
}
