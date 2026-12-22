/**
 * Id lists for multi-criteria advancements, in Bedrock ids. Criterion names
 * are the Bedrock ids so v1 progress (stored as the same ids) carries over.
 * Java Edition 26.2 lists, plus Bedrock 26.50's Dappled Forest.
 */

/** Adventuring Time: Java biome -> Bedrock biome id. */
export const OVERWORLD_BIOMES = [
  "minecraft:mesa", // badlands
  "minecraft:bamboo_jungle",
  "minecraft:beach",
  "minecraft:birch_forest",
  "minecraft:cherry_grove",
  "minecraft:cold_ocean",
  "minecraft:dappled_forest", // Wilderness Bound (26.3 / Bedrock 26.50)
  "minecraft:roofed_forest", // dark_forest
  "minecraft:deep_cold_ocean",
  "minecraft:deep_dark",
  "minecraft:deep_frozen_ocean",
  "minecraft:deep_lukewarm_ocean",
  "minecraft:deep_ocean",
  "minecraft:desert",
  "minecraft:dripstone_caves",
  "minecraft:mesa_bryce", // eroded_badlands
  "minecraft:flower_forest",
  "minecraft:forest",
  "minecraft:frozen_ocean",
  "minecraft:frozen_peaks",
  "minecraft:frozen_river",
  "minecraft:grove",
  "minecraft:ice_plains_spikes", // ice_spikes
  "minecraft:jagged_peaks",
  "minecraft:jungle",
  "minecraft:lukewarm_ocean",
  "minecraft:lush_caves",
  "minecraft:mangrove_swamp",
  "minecraft:meadow",
  "minecraft:mushroom_island", // mushroom_fields
  "minecraft:ocean",
  "minecraft:birch_forest_mutated", // old_growth_birch_forest
  "minecraft:mega_taiga", // old_growth_pine_taiga
  "minecraft:redwood_taiga_mutated", // old_growth_spruce_taiga
  "minecraft:pale_garden",
  "minecraft:plains",
  "minecraft:river",
  "minecraft:savanna",
  "minecraft:savanna_plateau",
  "minecraft:cold_beach", // snowy_beach
  "minecraft:ice_plains", // snowy_plains
  "minecraft:snowy_slopes",
  "minecraft:cold_taiga", // snowy_taiga
  "minecraft:jungle_edge", // sparse_jungle
  "minecraft:stony_peaks",
  "minecraft:stone_beach", // stony_shore
  "minecraft:sulfur_caves", // Chaos Cubed (26.2 / Bedrock 26.30)
  "minecraft:sunflower_plains",
  "minecraft:swampland", // swamp
  "minecraft:taiga",
  "minecraft:warm_ocean",
  "minecraft:extreme_hills_plus_trees", // windswept_forest
  "minecraft:extreme_hills_mutated", // windswept_gravelly_hills
  "minecraft:extreme_hills", // windswept_hills
  "minecraft:savanna_mutated", // windswept_savanna
  "minecraft:mesa_plateau_stone", // wooded_badlands
];

/** Hot Tourist Destinations. */
export const NETHER_BIOMES = ["minecraft:basalt_deltas", "minecraft:crimson_forest", "minecraft:hell", "minecraft:soulsand_valley", "minecraft:warped_forest"];

/** Sail the Seven Seas (achievement). */
export const OCEAN_BIOMES = [
  "minecraft:ocean",
  "minecraft:deep_ocean",
  "minecraft:frozen_ocean",
  "minecraft:deep_frozen_ocean",
  "minecraft:cold_ocean",
  "minecraft:deep_cold_ocean",
  "minecraft:lukewarm_ocean",
  "minecraft:deep_lukewarm_ocean",
  "minecraft:warm_ocean",
];

/** Monsters Hunted: Java's 41 hostile mobs in Bedrock ids. */
export const HOSTILE_MOBS = [
  "minecraft:blaze",
  "minecraft:bogged",
  "minecraft:breeze",
  "minecraft:camel_husk",
  "minecraft:cave_spider",
  "minecraft:creaking",
  "minecraft:creeper",
  "minecraft:drowned",
  "minecraft:elder_guardian",
  "minecraft:ender_dragon",
  "minecraft:enderman",
  "minecraft:endermite",
  "minecraft:evocation_illager", // evoker
  "minecraft:ghast",
  "minecraft:guardian",
  "minecraft:hoglin",
  "minecraft:husk",
  "minecraft:magma_cube",
  "minecraft:parched",
  "minecraft:phantom",
  "minecraft:piglin",
  "minecraft:piglin_brute",
  "minecraft:pillager",
  "minecraft:ravager",
  "minecraft:shulker",
  "minecraft:silverfish",
  "minecraft:skeleton",
  "minecraft:slime",
  "minecraft:spider",
  "minecraft:stray",
  "minecraft:vex",
  "minecraft:vindicator",
  "minecraft:witch",
  "minecraft:wither",
  "minecraft:wither_skeleton",
  "minecraft:zoglin",
  "minecraft:zombie",
  "minecraft:zombie_horse",
  "minecraft:zombie_nautilus",
  "minecraft:zombie_villager_v2", // zombie_villager
  "minecraft:zombie_pigman", // zombified_piglin
];

/** Two by Two. */
export const BREEDABLE_MOBS = [
  "minecraft:armadillo",
  "minecraft:axolotl",
  "minecraft:bee",
  "minecraft:camel",
  "minecraft:cat",
  "minecraft:chicken",
  "minecraft:cow",
  "minecraft:donkey",
  "minecraft:fox",
  "minecraft:frog",
  "minecraft:goat",
  "minecraft:hoglin",
  "minecraft:horse",
  "minecraft:llama",
  "minecraft:mooshroom",
  "minecraft:mule",
  "minecraft:nautilus",
  "minecraft:ocelot",
  "minecraft:panda",
  "minecraft:pig",
  "minecraft:rabbit",
  "minecraft:sheep",
  "minecraft:sniffer",
  "minecraft:strider",
  "minecraft:turtle",
  "minecraft:wolf",
];

/** A Balanced Diet. */
export const FOODS = [
  "minecraft:apple",
  "minecraft:baked_potato",
  "minecraft:beef",
  "minecraft:beetroot",
  "minecraft:beetroot_soup",
  "minecraft:bread",
  "minecraft:carrot",
  "minecraft:chicken",
  "minecraft:chorus_fruit",
  "minecraft:cod",
  "minecraft:cooked_beef",
  "minecraft:cooked_chicken",
  "minecraft:cooked_cod",
  "minecraft:cooked_mutton",
  "minecraft:cooked_porkchop",
  "minecraft:cooked_rabbit",
  "minecraft:cooked_salmon",
  "minecraft:cookie",
  "minecraft:dried_kelp",
  "minecraft:enchanted_golden_apple",
  "minecraft:glow_berries",
  "minecraft:golden_apple",
  "minecraft:golden_carrot",
  "minecraft:honey_bottle",
  "minecraft:melon_slice",
  "minecraft:mushroom_stew",
  "minecraft:mutton",
  "minecraft:poisonous_potato",
  "minecraft:porkchop",
  "minecraft:potato",
  "minecraft:pufferfish",
  "minecraft:pumpkin_pie",
  "minecraft:rabbit",
  "minecraft:rabbit_stew",
  "minecraft:rotten_flesh",
  "minecraft:salmon",
  "minecraft:spider_eye",
  "minecraft:suspicious_stew",
  "minecraft:sweet_berries",
  "minecraft:tropical_fish",
];

/** A Complete Catalogue: cat variant component value -> lang key. */
export const CAT_VARIANTS = {
  0: "ba.variant.cat.white",
  1: "ba.variant.cat.tuxedo",
  2: "ba.variant.cat.red",
  3: "ba.variant.cat.siamese",
  4: "ba.variant.cat.british_shorthair",
  5: "ba.variant.cat.calico",
  6: "ba.variant.cat.persian",
  7: "ba.variant.cat.ragdoll",
  8: "ba.variant.cat.tabby",
  9: "ba.variant.cat.black",
  10: "ba.variant.cat.jellie",
};

/** The Whole Pack: wolf variant -> lang key. */
export const WOLF_VARIANTS = {
  0: "ba.variant.wolf.pale",
  1: "ba.variant.wolf.ashen",
  2: "ba.variant.wolf.black",
  3: "ba.variant.wolf.chestnut",
  4: "ba.variant.wolf.rusty",
  5: "ba.variant.wolf.snowy",
  6: "ba.variant.wolf.spotted",
  7: "ba.variant.wolf.striped",
  8: "ba.variant.wolf.woods",
};

/** When the Squad Hops into Town: frog variant -> lang key. */
export const FROG_VARIANTS = {
  0: "ba.variant.frog.temperate",
  1: "ba.variant.frog.cold",
  2: "ba.variant.frog.warm",
};

/** Smithing with Style: the eight exclusive trim patterns. */
export const EXCLUSIVE_TRIMS = ["spire", "snout", "rib", "ward", "silence", "vex", "tide", "wayfinder"];

/** A Seedy Place: anything placed from a seed. */
export const SEED_CROPS = ["minecraft:wheat", "minecraft:pumpkin_stem", "minecraft:melon_stem", "minecraft:beetroot", "minecraft:nether_wart", "minecraft:torchflower_crop", "minecraft:pitcher_crop"];

export const COPPER_WAXABLE = [
  "copper_block",
  "exposed_copper",
  "weathered_copper",
  "oxidized_copper",
  "cut_copper",
  "exposed_cut_copper",
  "weathered_cut_copper",
  "oxidized_cut_copper",
  "cut_copper_stairs",
  "exposed_cut_copper_stairs",
  "weathered_cut_copper_stairs",
  "oxidized_cut_copper_stairs",
  "cut_copper_slab",
  "exposed_cut_copper_slab",
  "weathered_cut_copper_slab",
  "oxidized_cut_copper_slab",
];

/** Turns a list into criteria with one entry per id. */
export function criteriaFor(ids, make) {
  const out = {};
  for (const id of ids) out[id] = make(id);
  return out;
}
