/**
 * Husbandry tab: Java Edition advancements. Sorted by id (Java's sibling order).
 */
import { FOODS, BREEDABLE_MOBS, CAT_VARIANTS, WOLF_VARIANTS, FROG_VARIANTS, SEED_CROPS, criteriaFor } from "./data.js";
import { itemName, entityName } from "../../ui/text.js";

/** One criterion per variant: { "variant_<n>": ... } labelled with the variant's name. */
function variantCriteria(variants, make) {
  const out = {};
  for (const [value, label] of Object.entries(variants)) out[`variant_${value}`] = { ...make(Number(value)), label };
  return out;
}

const isBaby = (e) => {
  try {
    return e.hasComponent("minecraft:is_baby");
  } catch {
    return false;
  }
};

const isSign = (block) => {
  try {
    return !!block.getComponent("minecraft:sign");
  } catch {
    return false;
  }
};

function hasEnchantment(item, id) {
  try {
    return !!item?.getComponent("minecraft:enchantable")?.hasEnchantment(id);
  } catch {
    return false;
  }
}

/** Only big sulfur cubes swallow TNT (small ones are babies or low on health). */
function isAdultSulfurCube(cube) {
  try {
    if (cube.hasComponent("minecraft:is_baby")) return false;
    const max = cube.getComponent("minecraft:health")?.effectiveMax;
    return max === undefined || max >= 6;
  } catch {
    return false;
  }
}
export const ADVANCEMENTS = [
  {
    id: "husbandry/allay_deliver_cake_to_note_block",
    parent: "husbandry/allay_deliver_item_to_player",
    title: "advancement.husbandry.birthday_song.title",
    description: "advancement.husbandry.birthday_song.desc",
    icon: "textures/items/cake",
    hidden: true,
    legacyIds: ["husbandry_birthday_song"],
    criteria: { allay_deliver_cake_to_note_block: { trigger: "allay_delivered", item: "cake", toNoteBlock: true } },
  },
  {
    id: "husbandry/allay_deliver_item_to_player",
    parent: "husbandry/root",
    title: "advancement.husbandry.youve_got_a_friend_in_me.title",
    description: "advancement.husbandry.youve_got_a_friend_in_me.desc",
    icon: "textures/items/cookie",
    hidden: true,
    legacyIds: ["husbandry_youve_got_a_friend_in_me"],
    criteria: { allay_deliver_item_to_player: { trigger: "allay_delivered" } },
  },
  {
    id: "husbandry/axolotl_in_a_bucket",
    parent: "husbandry/tactical_fishing",
    title: "advancement.husbandry.the_cutest_predator.title",
    description: "advancement.husbandry.the_cutest_predator.desc",
    icon: "textures/items/bucket_axolotl",
    legacyIds: ["husbandry_the_cutest_predator"],
    criteria: { axolotl_bucket: { trigger: "inventory_changed", item: "axolotl_bucket" } },
  },
  {
    id: "husbandry/balanced_diet",
    parent: "husbandry/plant_seed",
    title: "advancement.husbandry.a_balanced_diet.title",
    description: "advancement.husbandry.a_balanced_diet.desc",
    icon: "textures/items/apple",
    frame: "challenge",
    rewards: { xp: 100 },
    legacyIds: ["husbandry_a_balanced_diet"],
    criteria: criteriaFor(FOODS, (f) => ({ trigger: "consume_item", item: f, label: itemName(f).translate })),
  },
  {
    id: "husbandry/bred_all_animals",
    parent: "husbandry/breed_an_animal",
    title: "advancement.husbandry.two_by_two.title",
    description: "advancement.husbandry.two_by_two.desc",
    icon: "textures/items/wheat",
    frame: "challenge",
    rewards: { xp: 100 },
    legacyIds: ["husbandry_two_by_two"],
    criteria: criteriaFor(BREEDABLE_MOBS, (e) => ({ trigger: "bred_animals", entity: e, label: entityName(e).translate })),
  },
  {
    id: "husbandry/breed_an_animal",
    parent: "husbandry/root",
    title: "advancement.husbandry.the_parrots_and_the_bats.title",
    description: "advancement.husbandry.the_parrots_and_the_bats.desc",
    icon: "textures/items/wheat",
    legacyIds: ["husbandry_the_parrots_and_the_bats"],
    criteria: { bred: { trigger: "bred_animals" } },
  },
  {
    id: "husbandry/complete_catalogue",
    parent: "husbandry/tame_an_animal",
    title: "advancement.husbandry.a_complete_catalogue.title",
    description: "advancement.husbandry.a_complete_catalogue.desc",
    icon: "textures/items/fish_raw",
    frame: "challenge",
    rewards: { xp: 50 },
    legacyIds: ["husbandry_a_complete_catalogue"],
    criteria: variantCriteria(CAT_VARIANTS, (v) => ({ trigger: "tame_animal", entity: "cat", variant: v })),
  },
  {
    id: "husbandry/feed_snifflet",
    parent: "husbandry/obtain_sniffer_egg",
    title: "advancement.husbandry.little_sniffs.title",
    description: "advancement.husbandry.little_sniffs.desc",
    icon: "textures/items/torchflower_seeds",
    hidden: true,
    legacyIds: ["husbandry_little_sniffs"],
    criteria: { feed_snifflet: { trigger: "interacted_with_entity", entity: "sniffer", item: "torchflower_seeds", test: (e) => isBaby(e) } },
  },
  {
    id: "husbandry/fishy_business",
    parent: "husbandry/root",
    title: "advancement.husbandry.fishy_business.title",
    description: "advancement.husbandry.fishy_business.desc",
    icon: "textures/items/fishing_rod_uncast",
    legacyIds: ["husbandry_fishy_business"],
    criteria: { fish: { trigger: "fishing_catch", item: ["cod", "salmon", "tropical_fish", "pufferfish"] } },
  },
  {
    id: "husbandry/froglights",
    parent: "husbandry/leash_all_frog_variants",
    title: "advancement.husbandry.with_our_powers_combined.title",
    description: "advancement.husbandry.with_our_powers_combined.desc",
    icon: "textures/ba/icons/advancements/froglight",
    frame: "challenge",
    legacyIds: ["husbandry_with_our_powers_combined"],
    criteria: { froglights: { trigger: "inventory_changed", items: ["pearlescent_froglight", "ochre_froglight", "verdant_froglight"] } },
  },
  {
    id: "husbandry/kill_axolotl_target",
    parent: "husbandry/axolotl_in_a_bucket",
    title: "advancement.husbandry.the_healing_power_of_friendship.title",
    description: "advancement.husbandry.the_healing_power_of_friendship.desc",
    icon: "textures/items/bucket_axolotl",
    legacyIds: ["husbandry_the_healing_power_of_friendship"],
    criteria: { kill_axolotl_target: { trigger: "assisted_kill", helper: "axolotl" } },
  },
  {
    id: "husbandry/leash_all_frog_variants",
    parent: "husbandry/tadpole_in_a_bucket",
    title: "advancement.husbandry.when_the_squad_hops_into_town.title",
    description: "advancement.husbandry.when_the_squad_hops_into_town.desc",
    icon: "textures/items/lead",
    legacyIds: ["husbandry_when_the_squad_hops_into_town"],
    criteria: variantCriteria(FROG_VARIANTS, (v) => ({ trigger: "leashed_entity", entity: "frog", variant: v })),
  },
  {
    id: "husbandry/make_a_sign_glow",
    parent: "husbandry/root",
    title: "advancement.husbandry.glow_and_behold.title",
    description: "advancement.husbandry.glow_and_behold.desc",
    icon: "textures/ba/icons/advancements/glow_ink_sac",
    legacyIds: ["husbandry_glow_and_behold"],
    criteria: { make_a_sign_glow: { trigger: "item_used_on_block", item: "glow_ink_sac", test: (p, b) => isSign(b) } },
  },
  {
    id: "husbandry/obtain_netherite_hoe",
    parent: "husbandry/plant_seed",
    title: "advancement.husbandry.serious_dedication.title",
    description: "advancement.husbandry.serious_dedication.desc",
    icon: "textures/items/netherite_hoe",
    frame: "challenge",
    rewards: { xp: 100 },
    legacyIds: ["husbandry_serious_dedication"],
    criteria: { netherite_hoe: { trigger: "inventory_changed", item: "netherite_hoe" } },
  },
  {
    id: "husbandry/obtain_sniffer_egg",
    parent: "husbandry/root",
    title: "advancement.husbandry.smells_interesting.title",
    description: "advancement.husbandry.smells_interesting.desc",
    icon: "textures/items/sniffer_egg",
    hidden: true,
    legacyIds: ["husbandry_smells_interesting"],
    criteria: { obtain_sniffer_egg: { trigger: "inventory_changed", item: "sniffer_egg" } },
  },
  {
    id: "husbandry/place_dried_ghast_in_water",
    parent: "husbandry/root",
    title: "advancement.husbandry.stay_hydrated.title",
    description: "advancement.husbandry.stay_hydrated.desc",
    icon: "textures/ba/icons/advancements/dried_ghast",
    legacyIds: ["husbandry_stay_hydrated"],
    criteria: { place_dried_ghast_in_water: { trigger: "hydrated_dried_ghast" } },
  },
  {
    id: "husbandry/plant_any_sniffer_seed",
    parent: "husbandry/feed_snifflet",
    title: "advancement.husbandry.planting_the_past.title",
    description: "advancement.husbandry.planting_the_past.desc",
    icon: "textures/items/pitcher_pod",
    hidden: true,
    legacyIds: ["husbandry_planting_the_past"],
    criteria: { sniffer_seed: { trigger: "placed_block", block: ["torchflower_crop", "pitcher_crop"] } },
  },
  {
    id: "husbandry/plant_seed",
    parent: "husbandry/root",
    title: "advancement.husbandry.a_seedy_place.title",
    description: "advancement.husbandry.a_seedy_place.desc",
    icon: "textures/items/wheat",
    legacyIds: ["husbandry_a_seedy_place"],
    criteria: { seed: { trigger: "placed_block", block: SEED_CROPS } },
  },
  {
    id: "husbandry/remove_wolf_armor",
    parent: "husbandry/tame_an_animal",
    title: "advancement.husbandry.shear_brilliance.title",
    description: "advancement.husbandry.shear_brilliance.desc",
    icon: "textures/items/shears",
    legacyIds: ["husbandry_shear_brilliance"],
    criteria: { remove_wolf_armor: { trigger: "sheared_wolf_armor" } },
  },
  {
    id: "husbandry/repair_wolf_armor",
    parent: "husbandry/tame_an_animal",
    title: "advancement.husbandry.good_as_new.title",
    description: "advancement.husbandry.good_as_new.desc",
    icon: "textures/items/armadillo_scute",
    legacyIds: ["husbandry_good_as_new"],
    criteria: { repair_wolf_armor: { trigger: "interacted_with_entity", entity: "wolf", item: "armadillo_scute", consumed: true } },
  },
  {
    id: "husbandry/ride_a_boat_with_a_goat",
    parent: "husbandry/root",
    title: "advancement.husbandry.whatever_floats_your_goat.title",
    description: "advancement.husbandry.whatever_floats_your_goat.desc",
    icon: "textures/items/boat_oak",
    legacyIds: ["husbandry_whatever_floats_your_goat"],
    criteria: { ride_a_boat_with_a_goat: { trigger: "riding", vehicle: ["boat", "chest_boat"], passenger: "goat" } },
  },
  {
    id: "husbandry/root",
    title: "advancement.husbandry.root.title",
    description: "advancement.husbandry.root.desc",
    icon: "textures/ba/icons/advancements/hay_bale",
    legacyIds: ["husbandry_root"],
    criteria: { consumed_item: { trigger: "consume_item" } },
  },
  {
    id: "husbandry/safely_harvest_honey",
    parent: "husbandry/root",
    title: "advancement.husbandry.bee_our_guest.title",
    description: "advancement.husbandry.bee_our_guest.desc",
    icon: "textures/items/honey_bottle",
    legacyIds: ["husbandry_bee_our_guest"],
    criteria: { safely_harvest_honey: { trigger: "harvested_honey" } },
  },
  {
    id: "husbandry/silk_touch_nest",
    parent: "husbandry/root",
    title: "advancement.husbandry.total_beelocation.title",
    description: "advancement.husbandry.total_beelocation.desc",
    icon: "textures/ba/icons/advancements/bee_nest",
    legacyIds: ["husbandry_total_beelocation"],
    criteria: { silk_touch_nest: { trigger: "broke_block", block: "bee_nest", test: (b, p, tool) => hasEnchantment(tool, "silk_touch") } },
  },
  {
    id: "husbandry/tactical_fishing",
    parent: "husbandry/fishy_business",
    title: "advancement.husbandry.tactical_fishing.title",
    description: "advancement.husbandry.tactical_fishing.desc",
    icon: "textures/items/bucket_water",
    legacyIds: ["husbandry_tactical_fishing"],
    criteria: { fish_bucket: { trigger: "inventory_changed", anyOf: ["cod_bucket", "salmon_bucket", "pufferfish_bucket", "tropical_fish_bucket"] } },
  },
  {
    id: "husbandry/tadpole_in_a_bucket",
    parent: "husbandry/root",
    title: "advancement.husbandry.bukkit_bukkit.title",
    description: "advancement.husbandry.bukkit_bukkit.desc",
    icon: "textures/items/bucket_tadpole",
    legacyIds: ["husbandry_bukkit_bukkit"],
    criteria: { tadpole_bucket: { trigger: "inventory_changed", item: "tadpole_bucket" } },
  },
  {
    id: "husbandry/tame_an_animal",
    parent: "husbandry/root",
    title: "advancement.husbandry.best_friends_forever.title",
    description: "advancement.husbandry.best_friends_forever.desc",
    icon: "textures/items/lead",
    legacyIds: ["husbandry_best_friends_forever"],
    criteria: { tamed_animal: { trigger: "tame_animal" } },
  },
  {
    id: "husbandry/uh_oh",
    parent: "husbandry/root",
    title: "advancement.husbandry.uh_oh.title",
    description: "advancement.husbandry.uh_oh.desc",
    icon: "textures/ba/icons/advancements/tnt",
    legacyIds: ["husbandry_uh_oh"],
    criteria: {
      give_tnt_directly: { trigger: "interacted_with_entity", entity: "sulfur_cube", item: "tnt", test: (e) => isAdultSulfurCube(e) },
      pick_up_dropped_tnt: { trigger: "thrown_item_picked_up_by_entity", entity: "sulfur_cube", item: "tnt", test: (e) => isAdultSulfurCube(e) },
    },
    requirements: "any",
  },
  {
    id: "husbandry/wax_off",
    parent: "husbandry/wax_on",
    title: "advancement.husbandry.wax_off.title",
    description: "advancement.husbandry.wax_off.desc",
    icon: "textures/items/iron_axe",
    legacyIds: ["husbandry_wax_off"],
    criteria: { wax_off: { trigger: "unwaxed_block" } },
  },
  {
    id: "husbandry/wax_on",
    parent: "husbandry/safely_harvest_honey",
    title: "advancement.husbandry.wax_on.title",
    description: "advancement.husbandry.wax_on.desc",
    icon: "textures/items/honeycomb",
    legacyIds: ["husbandry_wax_on"],
    criteria: { wax_on: { trigger: "waxed_block" } },
  },
  {
    id: "husbandry/whole_pack",
    parent: "husbandry/tame_an_animal",
    title: "advancement.husbandry.the_whole_pack.title",
    description: "advancement.husbandry.the_whole_pack.desc",
    icon: "textures/items/lead",
    frame: "challenge",
    rewards: { xp: 50 },
    legacyIds: ["husbandry_the_whole_pack"],
    criteria: variantCriteria(WOLF_VARIANTS, (v) => ({ trigger: "tame_animal", entity: "wolf", variant: v })),
  },
];
