const BLOCKED_COMPONENTS = new Set([
    "minecraft:inventory"
]);

const NO_PLACEMENT = new Set([
    "minecraft:amethyst_cluster",
    "minecraft:iron_bars",
    "minecraft:stonecutter_block",
    "minecraft:brewing_stand",
    "minecraft:cauldron",
    "minecraft:lectern",
    "minecraft:bell",
    "minecraft:enchanting_table",
    "minecraft:grindstone",
    "minecraft:tall_grass",
    "minecraft:bamboo",
    "minecraft:web",
    "minecraft:scaffolding",
    "minecraft:ladder",
    "minecraft:sea_pickle",
    "minecraft:pointed_dripstone",
    "amethyst_bud",
    "button",
    "pressure_plate",
    "anvil",
    "slab",
    "_shelf",
    "campfire",
    "stairs",
    "_chain"
]);

const UP_ONLY = new Set([
    "fence",
    "fence_gate",
    "wall"
]);

function matchesSet(typeId, set) {
    if (set.has(typeId)) return true;

    for (const key of set) {
        if (!key.includes(":") && typeId.endsWith(key)) return true;
    }
    return false;
}

export function isPlacementAllowed(typeId, face) {
    if (matchesSet(typeId, NO_PLACEMENT)) return false;

    if (matchesSet(typeId, UP_ONLY)) {
        return face === "Up";
    }

    return true;
}

export function hasBlockedComponent(block) {
    for (const comp of BLOCKED_COMPONENTS) {
        if (block.getComponent(comp)?.isValid) return true;
    }
    return false;
}