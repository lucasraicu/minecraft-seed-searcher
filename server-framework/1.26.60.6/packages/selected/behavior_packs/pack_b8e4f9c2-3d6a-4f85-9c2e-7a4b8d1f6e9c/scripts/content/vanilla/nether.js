/**
 * Nether tab: Java Edition advancements. Sorted by id (Java's sibling order).
 */
import { NETHER_BIOMES, criteriaFor } from "./data.js";
import { biomeName } from "../../ui/text.js";

/** Items piglins admire (Java's #piglin_loved). */
const PIGLIN_LOVED = [
  "gold_ingot", "gold_block", "gold_nugget", "golden_apple", "enchanted_golden_apple", "golden_carrot", "glistering_melon_slice",
  "golden_axe", "golden_pickaxe", "golden_shovel", "golden_hoe", "golden_sword", "golden_spear",
  "golden_helmet", "golden_chestplate", "golden_leggings", "golden_boots", "golden_horse_armor", "golden_nautilus_armor",
  "gold_ore", "nether_gold_ore", "deepslate_gold_ore", "raw_gold", "raw_gold_block", "gilded_blackstone",
  "clock", "bell", "light_weighted_pressure_plate",
];

const isBaby = (e) => {
  try {
    return e.hasComponent("minecraft:is_baby");
  } catch {
    return false;
  }
};

/** Effects for "A Furious Cocktail" (every potion effect). */
const POTION_EFFECTS = ["fire_resistance", "infested", "invisibility", "jump_boost", "night_vision", "oozing", "poison", "regeneration", "resistance", "slow_falling", "slowness", "speed", "strength", "water_breathing", "weakness", "weaving", "wind_charged"];

/** Effects for "How Did We Get Here?": Java's list minus Dolphin's Grace and Glowing, which Bedrock doesn't have. */
const ALL_EFFECTS = [
  "absorption", "bad_omen", "blindness", "breath_of_the_nautilus", "conduit_power", "darkness", "fire_resistance", "haste", "village_hero",
  "hunger", "infested", "invisibility", "jump_boost", "levitation", "mining_fatigue", "nausea", "night_vision", "oozing", "poison", "raid_omen",
  "regeneration", "resistance", "slow_falling", "slowness", "speed", "strength", "trial_omen", "water_breathing", "weakness", "weaving",
  "wind_charged", "wither",
];

export const ADVANCEMENTS = [
  {
    id: "nether/all_effects",
    parent: "nether/all_potions",
    title: "advancement.nether.how_did_we_get_here.title",
    description: "advancement.nether.how_did_we_get_here.desc",
    icon: "textures/items/bucket_empty",
    frame: "challenge",
    hidden: true,
    rewards: { xp: 1000 },
    legacyIds: ["nether_how_did_we_get_here"],
    criteria: { all_effects: { trigger: "effects_changed", effects: ALL_EFFECTS } },
  },
  {
    id: "nether/all_potions",
    parent: "nether/brew_potion",
    title: "advancement.nether.a_furious_cocktail.title",
    description: "advancement.nether.a_furious_cocktail.desc",
    icon: "textures/items/bucket_milk",
    frame: "challenge",
    rewards: { xp: 100 },
    legacyIds: ["nether_a_furious_cocktail"],
    criteria: { all_effects: { trigger: "effects_changed", effects: POTION_EFFECTS } },
  },
  {
    id: "nether/brew_potion",
    parent: "nether/obtain_blaze_rod",
    title: "advancement.nether.local_brewery.title",
    description: "advancement.nether.local_brewery.desc",
    icon: "textures/items/potion_bottle_drinkable",
    legacyIds: ["nether_local_brewery"],
    criteria: { potion: { trigger: "brewed_potion" } },
  },
  {
    id: "nether/charge_respawn_anchor",
    parent: "nether/obtain_crying_obsidian",
    title: "advancement.nether.not_quite_nine_lives.title",
    description: "advancement.nether.not_quite_nine_lives.desc",
    icon: "textures/ba/icons/advancements/respawn_anchor",
    legacyIds: ["nether_not_quite_nine_lives"],
    criteria: { charge_respawn_anchor: { trigger: "item_used_on_block", block: "respawn_anchor", item: "glowstone", state: { respawn_anchor_charge: 4 } } },
  },
  {
    id: "nether/create_beacon",
    parent: "nether/summon_wither",
    title: "advancement.nether.bring_home_the_beacon.title",
    description: "advancement.nether.bring_home_the_beacon.desc",
    icon: "textures/ba/icons/advancements/beacon",
    legacyIds: ["nether_bring_home_the_beacon"],
    criteria: { beacon: { trigger: "construct_beacon", level: 1 } },
  },
  {
    id: "nether/create_full_beacon",
    parent: "nether/create_beacon",
    title: "advancement.nether.beaconator.title",
    description: "advancement.nether.beaconator.desc",
    icon: "textures/ba/icons/advancements/beacon",
    frame: "goal",
    legacyIds: ["nether_beaconator"],
    criteria: { beacon: { trigger: "construct_beacon", level: 4 } },
  },
  {
    id: "nether/distract_piglin",
    parent: "nether/root",
    title: "advancement.nether.oh_shiny.title",
    description: "advancement.nether.oh_shiny.desc",
    icon: "textures/items/gold_ingot",
    legacyIds: ["nether_oh_shiny"],
    criteria: {
      distract_piglin: { trigger: "thrown_item_picked_up_by_entity", entity: "piglin", item: PIGLIN_LOVED, test: (e) => !isBaby(e) },
      distract_piglin_directly: { trigger: "interacted_with_entity", entity: "piglin", item: PIGLIN_LOVED, test: (e) => !isBaby(e) },
    },
    requirements: "any",
  },
  {
    id: "nether/explore_nether",
    parent: "nether/ride_strider",
    title: "advancement.nether.hot_tourist_destinations.title",
    description: "advancement.nether.hot_tourist_destinations.desc",
    icon: "textures/items/netherite_boots",
    frame: "challenge",
    rewards: { xp: 500 },
    legacyIds: ["nether_hot_tourist_destinations"],
    criteria: criteriaFor(NETHER_BIOMES, (b) => ({ trigger: "location", dimension: "nether", biome: b, label: biomeName(b).translate })),
  },
  {
    id: "nether/fast_travel",
    parent: "nether/root",
    title: "advancement.nether.subspace_bubble.title",
    description: "advancement.nether.subspace_bubble.desc",
    icon: "textures/items/map_empty",
    frame: "challenge",
    rewards: { xp: 100 },
    legacyIds: ["nether_subspace_bubble"],
    criteria: { travelled: { trigger: "nether_travel", distance: 7000 } },
  },
  {
    id: "nether/find_bastion",
    parent: "nether/root",
    title: "advancement.nether.those_were_the_days.title",
    description: "advancement.nether.those_were_the_days.desc",
    icon: "textures/ba/icons/advancements/blackstone_brick",
    legacyIds: ["nether_those_were_the_days"],
    criteria: { bastion: { trigger: "structure", structure: "bastion_remnant" } },
  },
  {
    id: "nether/find_fortress",
    parent: "nether/root",
    title: "advancement.nether.a_terrible_fortress.title",
    description: "advancement.nether.a_terrible_fortress.desc",
    icon: "textures/ba/icons/advancements/nether_brick",
    legacyIds: ["nether_a_terrible_fortress"],
    criteria: { fortress: { trigger: "structure", structure: "fortress" } },
  },
  {
    id: "nether/get_wither_skull",
    parent: "nether/find_fortress",
    title: "advancement.nether.spooky_scary_skeleton.title",
    description: "advancement.nether.spooky_scary_skeleton.desc",
    icon: "textures/ba/icons/advancements/wither_skull",
    legacyIds: ["nether_spooky_scary_skeleton"],
    criteria: { wither_skull: { trigger: "inventory_changed", item: "wither_skeleton_skull" } },
  },
  {
    id: "nether/loot_bastion",
    parent: "nether/find_bastion",
    title: "advancement.nether.war_pigs.title",
    description: "advancement.nether.war_pigs.desc",
    icon: "textures/ba/icons/advancements/chest",
    legacyIds: ["nether_war_pigs"],
    criteria: { loot_bastion: { trigger: "opened_loot_container", structure: "bastion_remnant" } },
  },
  {
    id: "nether/netherite_armor",
    parent: "nether/obtain_ancient_debris",
    title: "advancement.nether.cover_me_in_debris.title",
    description: "advancement.nether.cover_me_in_debris.desc",
    icon: "textures/items/netherite_chestplate",
    frame: "challenge",
    rewards: { xp: 100 },
    legacyIds: ["nether_cover_me_in_debris"],
    criteria: { netherite_armor: { trigger: "inventory_changed", items: ["netherite_helmet", "netherite_chestplate", "netherite_leggings", "netherite_boots"] } },
  },
  {
    id: "nether/obtain_ancient_debris",
    parent: "nether/root",
    title: "advancement.nether.hidden_in_the_depths.title",
    description: "advancement.nether.hidden_in_the_depths.desc",
    icon: "textures/ba/icons/advancements/ancient_debris",
    legacyIds: ["nether_hidden_in_the_depths"],
    criteria: { ancient_debris: { trigger: "inventory_changed", item: "ancient_debris" } },
  },
  {
    id: "nether/obtain_blaze_rod",
    parent: "nether/find_fortress",
    title: "advancement.nether.into_fire.title",
    description: "advancement.nether.into_fire.desc",
    icon: "textures/items/blaze_rod",
    legacyIds: ["nether_into_fire"],
    criteria: { blaze_rod: { trigger: "inventory_changed", item: "blaze_rod" } },
  },
  {
    id: "nether/obtain_crying_obsidian",
    parent: "nether/root",
    title: "advancement.nether.who_is_cutting_onions.title",
    description: "advancement.nether.who_is_cutting_onions.desc",
    icon: "textures/ba/icons/advancements/crying_obsidian",
    legacyIds: ["nether_who_is_cutting_onions"],
    criteria: { crying_obsidian: { trigger: "inventory_changed", item: "crying_obsidian" } },
  },
  {
    id: "nether/return_to_sender",
    parent: "nether/root",
    title: "advancement.nether.return_to_sender.title",
    description: "advancement.nether.return_to_sender.desc",
    icon: "textures/items/fireball",
    frame: "challenge",
    rewards: { xp: 50 },
    legacyIds: ["nether_return_to_sender"],
    criteria: { killed_ghast: { trigger: "player_killed_entity", entity: "ghast", projectile: "fireball" } },
  },
  {
    id: "nether/ride_strider",
    parent: "nether/root",
    title: "advancement.nether.this_boat_has_legs.title",
    description: "advancement.nether.this_boat_has_legs.desc",
    icon: "textures/items/warped_fungus_on_a_stick",
    legacyIds: ["nether_this_boat_has_legs"],
    // As in Java: the stick has to be used (the boost), not just held.
    criteria: { used_warped_fungus_on_a_stick: { trigger: "item_used", item: "warped_fungus_on_a_stick", riding: "strider" } },
  },
  {
    id: "nether/ride_strider_in_overworld_lava",
    parent: "nether/ride_strider",
    title: "advancement.nether.feels_like_home.title",
    description: "advancement.nether.feels_like_home.desc",
    icon: "textures/items/warped_fungus_on_a_stick",
    legacyIds: ["nether_feels_like_home"],
    criteria: { ride_entity_distance: { trigger: "ride_entity_in_lava", entity: "strider", dimension: "overworld", distance: 50 } },
  },
  {
    id: "nether/root",
    title: "advancement.nether.root.title",
    description: "advancement.nether.root.desc",
    icon: "textures/ba/icons/advancements/red_nether_brick",
    legacyIds: ["nether_root"],
    criteria: { entered_nether: { trigger: "changed_dimension", to: "nether" } },
  },
  {
    id: "nether/summon_wither",
    parent: "nether/get_wither_skull",
    title: "advancement.nether.withering_heights.title",
    description: "advancement.nether.withering_heights.desc",
    icon: "textures/items/nether_star",
    legacyIds: ["nether_withering_heights"],
    criteria: { summoned: { trigger: "summoned_entity", entity: "wither" } },
  },
  {
    id: "nether/uneasy_alliance",
    parent: "nether/return_to_sender",
    title: "advancement.nether.uneasy_alliance.title",
    description: "advancement.nether.uneasy_alliance.desc",
    icon: "textures/items/ghast_tear",
    frame: "challenge",
    rewards: { xp: 100 },
    legacyIds: ["nether_uneasy_alliance"],
    criteria: { killed_ghast: { trigger: "player_killed_entity", entity: "ghast", dimension: "overworld" } },
  },
];
