/**
 * Adventure tab: Java Edition advancements. Sorted by id (Java's sibling order).
 */
import { BlockVolume } from "@minecraft/server";
import { OVERWORLD_BIOMES, HOSTILE_MOBS, EXCLUSIVE_TRIMS, criteriaFor } from "./data.js";
import { biomeName, entityName } from "../../ui/text.js";

const COPPER_BULBS = ["copper_bulb", "exposed_copper_bulb", "weathered_copper_bulb", "oxidized_copper_bulb", "waxed_copper_bulb", "waxed_exposed_copper_bulb", "waxed_weathered_copper_bulb", "waxed_oxidized_copper_bulb"];
const AXES = ["wooden_axe", "stone_axe", "copper_axe", "iron_axe", "golden_axe", "diamond_axe", "netherite_axe"];
const COMPARATORS = ["unpowered_comparator", "powered_comparator"];

const isMusicDisc = (item) => !!item && item.typeId.startsWith("minecraft:music_disc_");
const horizontalDistance = (a, b) => Math.hypot(a.location.x - b.location.x, a.location.z - b.location.z);

function inBiome(player, biome) {
  try {
    return player.dimension.getBiome(player.location).id === biome;
  } catch {
    return false;
  }
}

function wears(player, slot, typeId) {
  try {
    return player.getComponent("minecraft:equippable")?.getEquipment(slot)?.typeId === typeId;
  } catch {
    return false;
  }
}

function isRaidCaptain(entity) {
  try {
    return entity.hasComponent("minecraft:is_illager_captain");
  } catch {
    return false;
  }
}

function nearSculkCatalyst(entity) {
  try {
    if (entity.hasComponent("minecraft:is_baby")) return false;
    const l = entity.location;
    const volume = new BlockVolume({ x: l.x - 8, y: l.y - 8, z: l.z - 8 }, { x: l.x + 8, y: l.y + 8, z: l.z + 8 });
    return entity.dimension.containsBlock(volume, { includeTypes: ["minecraft:sculk_catalyst"] }, false);
  } catch {
    return false;
  }
}

const isPaleOakLog = (b) => b?.typeId === "minecraft:pale_oak_log";

/** A creaking heart sits between pale oak logs (above and below). */
function betweenPaleOakLogs(heart) {
  try {
    return isPaleOakLog(heart.above()) && isPaleOakLog(heart.below());
  } catch {
    return false;
  }
}

/** Placing a pale oak log finishes a heart sandwich above or below it. */
function completesHeart(log) {
  try {
    const up = log.above();
    const down = log.below();
    return (up?.typeId === "minecraft:creaking_heart" && betweenPaleOakLogs(up)) || (down?.typeId === "minecraft:creaking_heart" && betweenPaleOakLogs(down));
  } catch {
    return false;
  }
}
export const ADVANCEMENTS = [
  {
    id: "adventure/adventuring_time",
    parent: "adventure/sleep_in_bed",
    title: "advancement.adventure.adventuring_time.title",
    description: "advancement.adventure.adventuring_time.desc",
    icon: "textures/items/diamond_boots",
    frame: "challenge",
    rewards: { xp: 500 },
    legacyIds: ["adventure_adventuring_time"],
    criteria: criteriaFor(OVERWORLD_BIOMES, (b) => ({ trigger: "location", dimension: "overworld", biome: b, label: biomeName(b).translate })),
  },
  {
    id: "adventure/arbalistic",
    parent: "adventure/ol_betsy",
    title: "advancement.adventure.arbalistic.title",
    description: "advancement.adventure.arbalistic.desc",
    icon: "textures/items/crossbow_standby",
    frame: "challenge",
    hidden: true,
    rewards: { xp: 85 },
    legacyIds: ["adventure_arbalistic"],
    criteria: { arbalistic: { trigger: "killed_by_arrow", weapon: "crossbow", uniqueTypes: 5 } },
  },
  {
    id: "adventure/avoid_vibration",
    parent: "adventure/root",
    title: "advancement.adventure.sneak_100.title",
    description: "advancement.adventure.sneak_100.desc",
    icon: "textures/ba/icons/advancements/sculk_sensor",
    legacyIds: ["adventure_sneak_100"],
    criteria: { avoid_vibration: { trigger: "avoid_vibration" } },
  },
  {
    id: "adventure/blowback",
    parent: "adventure/minecraft_trials_edition",
    title: "advancement.adventure.blowback.title",
    description: "advancement.adventure.blowback.desc",
    icon: "textures/items/wind_charge",
    frame: "challenge",
    rewards: { xp: 40 },
    legacyIds: ["adventure_blowback"],
    criteria: { blowback: { trigger: "player_killed_entity", entity: "breeze", projectile: ["breeze_wind_charge_projectile", "wind_charge_projectile"] } },
  },
  {
    id: "adventure/brush_armadillo",
    parent: "adventure/root",
    title: "advancement.adventure.isnt_it_scute.title",
    description: "advancement.adventure.isnt_it_scute.desc",
    icon: "textures/items/armadillo_scute",
    legacyIds: ["adventure_isnt_it_scute"],
    criteria: { brush_armadillo: { trigger: "interacted_with_entity", entity: "armadillo", item: "brush" } },
  },
  {
    id: "adventure/bullseye",
    parent: "adventure/shoot_arrow",
    title: "advancement.adventure.bullseye.title",
    description: "advancement.adventure.bullseye.desc",
    icon: "textures/ba/icons/advancements/target",
    frame: "challenge",
    rewards: { xp: 50 },
    legacyIds: ["adventure_bullseye"],
    criteria: { bullseye: { trigger: "target_hit", signal: 15, distance: 30 } },
  },
  {
    id: "adventure/craft_decorated_pot_using_only_sherds",
    parent: "adventure/salvage_sherd",
    title: "advancement.adventure.careful_restoration.title",
    description: "advancement.adventure.careful_restoration.desc",
    icon: "textures/ba/icons/advancements/decorated_pot",
    legacyIds: ["adventure_careful_restoration"],
    criteria: { pot_crafted_using_only_sherds: { trigger: "crafted_sherd_pot" } },
  },
  {
    id: "adventure/crafters_crafting_crafters",
    parent: "adventure/root",
    title: "advancement.adventure.crafters_crafting_crafters.title",
    description: "advancement.adventure.crafters_crafting_crafters.desc",
    icon: "textures/ba/icons/advancements/crafter",
    legacyIds: ["adventure_crafters_crafting_crafters"],
    criteria: { crafter_crafted_crafter: { trigger: "crafter_crafted", item: "crafter" } },
  },
  {
    id: "adventure/fall_from_world_height",
    parent: "adventure/root",
    title: "advancement.adventure.caves_and_cliffs.title",
    description: "advancement.adventure.caves_and_cliffs.desc",
    icon: "textures/items/bucket_water",
    legacyIds: ["adventure_caves_and_cliffs"],
    criteria: { fall_from_world_height: { trigger: "fall_from_height", fromY: 319, toY: -59 } },
  },
  {
    id: "adventure/heart_transplanter",
    parent: "adventure/root",
    title: "advancement.adventure.heart_transplanter.title",
    description: "advancement.adventure.heart_transplanter.desc",
    icon: "textures/ba/icons/advancements/creaking_heart",
    legacyIds: ["adventure_heart_transplanter"],
    criteria: {
      place_creaking_heart: { trigger: "placed_block", block: "creaking_heart", test: (b) => betweenPaleOakLogs(b) },
      place_pale_oak_log: { trigger: "placed_block", block: "pale_oak_log", test: (b) => completesHeart(b) },
    },
    requirements: "any",
  },
  {
    id: "adventure/hero_of_the_village",
    parent: "adventure/voluntary_exile",
    title: "advancement.adventure.hero_of_the_village.title",
    description: "advancement.adventure.hero_of_the_village.desc",
    icon: "textures/items/banner_pattern",
    frame: "challenge",
    hidden: true,
    rewards: { xp: 100 },
    legacyIds: ["adventure_hero_of_the_village"],
    criteria: { hero_of_the_village: { trigger: "effects_changed", effect: "village_hero" } },
  },
  {
    id: "adventure/honey_block_slide",
    parent: "adventure/root",
    title: "advancement.adventure.sticky_situation.title",
    description: "advancement.adventure.sticky_situation.desc",
    icon: "textures/ba/icons/advancements/honey_block",
    legacyIds: ["adventure_sticky_situation"],
    criteria: { honey_block_slide: { trigger: "slide_down_block", block: "honey_block" } },
  },
  {
    id: "adventure/kill_a_mob",
    parent: "adventure/root",
    title: "advancement.adventure.monster_hunter.title",
    description: "advancement.adventure.monster_hunter.desc",
    icon: "textures/items/iron_sword",
    legacyIds: ["adventure_monster_hunter"],
    criteria: { killed_hostile: { trigger: "player_killed_entity", entity: HOSTILE_MOBS } },
  },
  {
    id: "adventure/kill_all_mobs",
    parent: "adventure/kill_a_mob",
    title: "advancement.adventure.monsters_hunted.title",
    description: "advancement.adventure.monsters_hunted.desc",
    icon: "textures/items/diamond_sword",
    frame: "challenge",
    rewards: { xp: 100 },
    legacyIds: ["adventure_monsters_hunted"],
    criteria: criteriaFor(HOSTILE_MOBS, (e) => ({ trigger: "player_killed_entity", entity: e, label: entityName(e).translate })),
  },
  {
    id: "adventure/kill_mob_near_sculk_catalyst",
    parent: "adventure/kill_a_mob",
    title: "advancement.adventure.it_spreads.title",
    description: "advancement.adventure.it_spreads.desc",
    icon: "textures/ba/icons/advancements/sculk_catalyst",
    frame: "challenge",
    legacyIds: ["adventure_it_spreads"],
    criteria: { kill_mob_near_sculk_catalyst: { trigger: "player_killed_entity", test: (dead) => nearSculkCatalyst(dead) } },
  },
  {
    id: "adventure/lighten_up",
    parent: "adventure/minecraft_trials_edition",
    title: "advancement.adventure.lighten_up.title",
    description: "advancement.adventure.lighten_up.desc",
    icon: "textures/ba/icons/advancements/copper_bulb",
    legacyIds: ["adventure_lighten_up"],
    criteria: { lighten_up: { trigger: "item_used_on_block", block: COPPER_BULBS, item: AXES, state: { lit: true } } },
  },
  {
    id: "adventure/lightning_rod_with_villager_no_fire",
    parent: "adventure/root",
    title: "advancement.adventure.surge_protector.title",
    description: "advancement.adventure.surge_protector.desc",
    icon: "textures/ba/icons/advancements/lightning_rod",
    legacyIds: ["adventure_surge_protector"],
    criteria: { lightning_rod_with_villager_no_fire: { trigger: "lightning_strike" } },
  },
  {
    id: "adventure/minecraft_trials_edition",
    parent: "adventure/root",
    title: "advancement.adventure.minecraft_trials_edition.title",
    description: "advancement.adventure.minecraft_trials_edition.desc",
    icon: "textures/ba/icons/advancements/chiseled_tuff",
    legacyIds: ["adventure_minecraft_trials_edition"],
    criteria: { minecraft_trials_edition: { trigger: "structure", structure: "trial_chambers" } },
  },
  {
    id: "adventure/ol_betsy",
    parent: "adventure/root",
    title: "advancement.adventure.ol_betsy.title",
    description: "advancement.adventure.ol_betsy.desc",
    icon: "textures/items/crossbow_standby",
    legacyIds: ["adventure_ol_betsy"],
    criteria: { shot_crossbow: { trigger: "shot_crossbow" } },
  },
  {
    id: "adventure/overoverkill",
    parent: "adventure/minecraft_trials_edition",
    title: "advancement.adventure.over_overkill.title",
    description: "advancement.adventure.over_overkill.desc",
    icon: "textures/items/mace",
    frame: "challenge",
    rewards: { xp: 50 },
    legacyIds: ["adventure_over_overkill"],
    criteria: { overoverkill: { trigger: "player_hurt_entity", weapon: "mace", minDamage: 100 } },
  },
  {
    id: "adventure/play_jukebox_in_meadows",
    parent: "adventure/sleep_in_bed",
    title: "advancement.adventure.sound_of_music.title",
    description: "advancement.adventure.sound_of_music.desc",
    icon: "textures/ba/icons/advancements/jukebox",
    legacyIds: ["adventure_sound_of_music"],
    criteria: { play_jukebox_in_meadows: { trigger: "item_used_on_block", block: "jukebox", test: (p, b, item) => isMusicDisc(item) && inBiome(p, "minecraft:meadow") } },
  },
  {
    id: "adventure/read_power_of_chiseled_bookshelf",
    parent: "adventure/root",
    title: "advancement.adventure.the_power_of_books.title",
    description: "advancement.adventure.the_power_of_books.desc",
    icon: "textures/ba/icons/advancements/chiseled_bookshelf",
    legacyIds: ["adventure_the_power_of_books"],
    criteria: {
      chiseled_bookshelf: { trigger: "placed_block", block: "chiseled_bookshelf", adjacent: COMPARATORS },
      comparator: { trigger: "placed_block", block: COMPARATORS, adjacent: "chiseled_bookshelf" },
    },
    requirements: "any",
  },
  {
    id: "adventure/revaulting",
    parent: "adventure/under_lock_and_key",
    title: "advancement.adventure.revaulting.title",
    description: "advancement.adventure.revaulting.desc",
    icon: "textures/items/ominous_trial_key",
    frame: "goal",
    legacyIds: ["adventure_revaulting"],
    criteria: { revaulting: { trigger: "item_used_on_block", block: "vault", item: "ominous_trial_key", state: { ominous: true, vault_state: "unlocking" } } },
  },
  {
    id: "adventure/root",
    title: "advancement.adventure.root.title",
    description: "advancement.adventure.root.desc",
    icon: "textures/items/map_filled",
    legacyIds: ["adventure_root"],
    criteria: {
      killed_something: { trigger: "player_killed_entity" },
      killed_by_something: { trigger: "entity_killed_player" },
    },
    requirements: "any",
  },
  {
    id: "adventure/salvage_sherd",
    parent: "adventure/root",
    title: "advancement.adventure.respecting_the_remnants.title",
    description: "advancement.adventure.respecting_the_remnants.desc",
    icon: "textures/ba/icons/advancements/decorated_pot",
    legacyIds: ["adventure_respecting_the_remnants"],
    criteria: { has_sherd: { trigger: "brushed_sherd" } },
  },
  {
    id: "adventure/shoot_arrow",
    parent: "adventure/kill_a_mob",
    title: "advancement.adventure.take_aim.title",
    description: "advancement.adventure.take_aim.desc",
    icon: "textures/items/arrow",
    legacyIds: ["adventure_take_aim"],
    criteria: { shot_arrow: { trigger: "projectile_hit_entity", projectile: "arrow" } },
  },
  {
    id: "adventure/sleep_in_bed",
    parent: "adventure/root",
    title: "advancement.adventure.sweet_dreams.title",
    description: "advancement.adventure.sweet_dreams.desc",
    icon: "textures/ba/icons/advancements/bed",
    legacyIds: ["adventure_sweet_dreams"],
    criteria: { slept_in_bed: { trigger: "slept_in_bed" } },
  },
  {
    id: "adventure/sniper_duel",
    parent: "adventure/shoot_arrow",
    title: "advancement.adventure.sniper_duel.title",
    description: "advancement.adventure.sniper_duel.desc",
    icon: "textures/items/bow_standby",
    frame: "challenge",
    rewards: { xp: 50 },
    legacyIds: ["adventure_sniper_duel"],
    criteria: { killed_skeleton: { trigger: "player_killed_entity", entity: "skeleton", projectile: "*", test: (dead, killer) => horizontalDistance(dead, killer) >= 50 } },
  },
  {
    id: "adventure/spear_many_mobs",
    parent: "adventure/kill_a_mob",
    title: "advancement.adventure.mob_kabob.title",
    description: "advancement.adventure.mob_kabob.desc",
    icon: "textures/ba/icons/advancements/spear",
    frame: "goal",
    legacyIds: ["adventure_mob_kabob"],
    criteria: { spear_many_mobs: { trigger: "spear_mobs", count: 5 } },
  },
  {
    id: "adventure/spyglass_at_dragon",
    parent: "adventure/spyglass_at_ghast",
    title: "advancement.adventure.is_it_a_plane.title",
    description: "advancement.adventure.is_it_a_plane.desc",
    icon: "textures/items/spyglass",
    legacyIds: ["adventure_is_it_a_plane"],
    criteria: { spyglass_at_dragon: { trigger: "spyglass_at", entity: "ender_dragon" } },
  },
  {
    id: "adventure/spyglass_at_ghast",
    parent: "adventure/spyglass_at_parrot",
    title: "advancement.adventure.is_it_a_balloon.title",
    description: "advancement.adventure.is_it_a_balloon.desc",
    icon: "textures/items/spyglass",
    legacyIds: ["adventure_is_it_a_balloon"],
    criteria: { spyglass_at_ghast: { trigger: "spyglass_at", entity: "ghast" } },
  },
  {
    id: "adventure/spyglass_at_parrot",
    parent: "adventure/root",
    title: "advancement.adventure.is_it_a_bird.title",
    description: "advancement.adventure.is_it_a_bird.desc",
    icon: "textures/items/spyglass",
    legacyIds: ["adventure_is_it_a_bird"],
    criteria: { spyglass_at_parrot: { trigger: "spyglass_at", entity: "parrot" } },
  },
  {
    id: "adventure/summon_iron_golem",
    parent: "adventure/trade",
    title: "advancement.adventure.hired_help.title",
    description: "advancement.adventure.hired_help.desc",
    icon: "textures/ba/icons/advancements/carved_pumpkin",
    frame: "goal",
    legacyIds: ["adventure_hired_help"],
    criteria: { summoned_golem: { trigger: "summoned_entity", entity: "iron_golem" } },
  },
  {
    id: "adventure/throw_trident",
    parent: "adventure/kill_a_mob",
    title: "advancement.adventure.a_throwaway_joke.title",
    description: "advancement.adventure.a_throwaway_joke.desc",
    icon: "textures/items/trident",
    legacyIds: ["adventure_a_throwaway_joke"],
    criteria: { shot_trident: { trigger: "projectile_hit_entity", projectile: "thrown_trident" } },
  },
  {
    id: "adventure/totem_of_undying",
    parent: "adventure/kill_a_mob",
    title: "advancement.adventure.postmortal.title",
    description: "advancement.adventure.postmortal.desc",
    icon: "textures/items/totem",
    frame: "goal",
    legacyIds: ["adventure_postmortal"],
    criteria: { used_totem: { trigger: "used_totem" } },
  },
  {
    id: "adventure/trade",
    parent: "adventure/root",
    title: "advancement.adventure.what_a_deal.title",
    description: "advancement.adventure.what_a_deal.desc",
    icon: "textures/items/emerald",
    legacyIds: ["adventure_what_a_deal"],
    criteria: { traded: { trigger: "villager_trade" } },
  },
  {
    id: "adventure/trade_at_world_height",
    parent: "adventure/trade",
    title: "advancement.adventure.star_trader.title",
    description: "advancement.adventure.star_trader.desc",
    icon: "textures/items/emerald",
    legacyIds: ["adventure_star_trader"],
    criteria: { trade_at_world_height: { trigger: "villager_trade", minY: 319 } },
  },
  {
    id: "adventure/trim_with_all_exclusive_armor_patterns",
    parent: "adventure/trim_with_any_armor_pattern",
    title: "advancement.adventure.smithing_with_style.title",
    description: "advancement.adventure.smithing_with_style.desc",
    icon: "textures/items/dune_armor_trim_smithing_template",
    frame: "challenge",
    rewards: { xp: 150 },
    legacyIds: ["adventure_smithing_with_style"],
    criteria: criteriaFor(EXCLUSIVE_TRIMS, (t) => ({ trigger: "smithing_trim", pattern: t, label: "trim_pattern." + t + ".name" })),
  },
  {
    id: "adventure/trim_with_any_armor_pattern",
    parent: "adventure/root",
    title: "advancement.adventure.crafting_a_new_look.title",
    description: "advancement.adventure.crafting_a_new_look.desc",
    icon: "textures/items/silence_armor_trim_smithing_template",
    legacyIds: ["adventure_crafting_a_new_look"],
    criteria: { armor_trimmed: { trigger: "smithing_trim" } },
  },
  {
    id: "adventure/two_birds_one_arrow",
    parent: "adventure/ol_betsy",
    title: "advancement.adventure.two_birds_one_arrow.title",
    description: "advancement.adventure.two_birds_one_arrow.desc",
    icon: "textures/items/crossbow_standby",
    frame: "challenge",
    rewards: { xp: 65 },
    legacyIds: ["adventure_two_birds_one_arrow"],
    criteria: { two_birds: { trigger: "killed_by_arrow", weapon: "crossbow", entity: "phantom", kills: 2 } },
  },
  {
    id: "adventure/under_lock_and_key",
    parent: "adventure/minecraft_trials_edition",
    title: "advancement.adventure.under_lock_and_key.title",
    description: "advancement.adventure.under_lock_and_key.desc",
    icon: "textures/items/trial_key",
    legacyIds: ["adventure_under_lock_and_key"],
    criteria: { under_lock_and_key: { trigger: "item_used_on_block", block: "vault", item: "trial_key", state: { ominous: false, vault_state: "unlocking" } } },
  },
  {
    id: "adventure/use_lodestone",
    parent: "adventure/root",
    title: "advancement.adventure.country_lode_take_me_home.title",
    description: "advancement.adventure.country_lode_take_me_home.desc",
    icon: "textures/ba/icons/advancements/lodestone",
    legacyIds: ["adventure_country_lode_take_me_home"],
    criteria: { use_lodestone: { trigger: "item_used_on_block", block: "lodestone", item: "compass" } },
  },
  {
    id: "adventure/very_very_frightening",
    parent: "adventure/throw_trident",
    title: "advancement.adventure.very_very_frightening.title",
    description: "advancement.adventure.very_very_frightening.desc",
    icon: "textures/items/trident",
    legacyIds: ["adventure_very_very_frightening"],
    criteria: { struck_villager: { trigger: "channeled_lightning", entity: ["villager_v2", "villager"] } },
  },
  {
    id: "adventure/voluntary_exile",
    parent: "adventure/root",
    title: "advancement.adventure.voluntary_exile.title",
    description: "advancement.adventure.voluntary_exile.desc",
    icon: "textures/ba/icons/advancements/ominous_banner",
    hidden: true,
    legacyIds: ["adventure_voluntary_exile"],
    criteria: { voluntary_exile: { trigger: "player_killed_entity", entity: ["pillager", "vindicator", "evocation_illager"], test: (dead) => isRaidCaptain(dead) } },
  },
  {
    id: "adventure/walk_on_powder_snow_with_leather_boots",
    parent: "adventure/sleep_in_bed",
    title: "advancement.adventure.light_as_a_rabbit.title",
    description: "advancement.adventure.light_as_a_rabbit.desc",
    icon: "textures/ba/icons/advancements/leather_boots",
    legacyIds: ["adventure_light_as_a_rabbit"],
    criteria: { walk_on_powder_snow_with_leather_boots: { trigger: "location", standingOn: "powder_snow", test: (p) => wears(p, "Feet", "minecraft:leather_boots") } },
  },
  {
    id: "adventure/who_needs_rockets",
    parent: "adventure/minecraft_trials_edition",
    title: "advancement.adventure.who_needs_rockets.title",
    description: "advancement.adventure.who_needs_rockets.desc",
    icon: "textures/items/wind_charge",
    legacyIds: ["adventure_who_needs_rockets"],
    criteria: { who_needs_rockets: { trigger: "wind_charge_launch", height: 7 } },
  },
  {
    id: "adventure/whos_the_pillager_now",
    parent: "adventure/ol_betsy",
    title: "advancement.adventure.whos_the_pillager_now.title",
    description: "advancement.adventure.whos_the_pillager_now.desc",
    icon: "textures/items/crossbow_standby",
    legacyIds: ["adventure_whos_the_pillager_now"],
    criteria: { kill_pillager: { trigger: "killed_by_arrow", weapon: "crossbow", entity: "pillager" } },
  },
];
