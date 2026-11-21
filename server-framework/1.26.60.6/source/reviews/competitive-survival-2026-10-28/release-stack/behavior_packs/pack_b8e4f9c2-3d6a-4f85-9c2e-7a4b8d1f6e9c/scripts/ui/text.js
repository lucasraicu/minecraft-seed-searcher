/**
 * Helpers for turning definition strings and game ids into RawMessage parts.
 */

/** A definition string is a lang key when it has a dot and no spaces. */
export function isLangKey(text) {
  return typeof text === "string" && /^[A-Za-z0-9_.:-]+$/.test(text) && text.includes(".");
}

/** @returns {import("@minecraft/server").RawMessage} */
export function rawOf(text) {
  return isLangKey(text) ? { translate: text } : { text: String(text ?? "") };
}

// Vanilla ids whose lang keys don't follow the item.<id>.name pattern.
const ITEM_KEY_OVERRIDES = {
  cod: "fish",
  cooked_cod: "cooked_fish",
  tropical_fish: "clownfish",
  mutton: "muttonRaw",
  cooked_mutton: "muttonCooked",
  enchanted_golden_apple: "appleEnchanted",
  golden_apple: "appleGold",
  melon_slice: "melon",
  porkchop: "porkchop",
  cooked_porkchop: "porkchop_cooked",
  beef: "beef",
  cooked_beef: "cooked_beef",
  rotten_flesh: "rotten_flesh",
  glistering_melon_slice: "speckled_melon",
  golden_carrot: "golden_carrot",
  baked_potato: "baked_potato",
  poisonous_potato: "poisonous_potato",
  pumpkin_pie: "pumpkin_pie",
  rabbit_stew: "rabbit_stew",
  mushroom_stew: "mushroom_stew",
  beetroot_soup: "beetroot_soup",
  suspicious_stew: "suspicious_stew",
  chorus_fruit: "chorus_fruit",
  sweet_berries: "sweet_berries",
  glow_berries: "glow_berries",
  honey_bottle: "honey_bottle",
  dried_kelp: "dried_kelp",
};
const BIOME_KEY_OVERRIDES = { hell: "nether_wastes" };

const strip = (id) => String(id).replace(/^minecraft:/, "");

/** @returns {import("@minecraft/server").RawMessage} */
export function itemName(id) {
  const s = strip(id);
  return { translate: `item.${ITEM_KEY_OVERRIDES[s] ?? s}.name` };
}

/** @returns {import("@minecraft/server").RawMessage} */
export function blockName(id) {
  return { translate: `tile.${strip(id)}.name` };
}

/** @returns {import("@minecraft/server").RawMessage} */
export function entityName(id) {
  return { translate: `entity.${strip(id)}.name` };
}

/** @returns {import("@minecraft/server").RawMessage} */
export function biomeName(id) {
  const s = strip(id);
  return { translate: `biome.minecraft.${BIOME_KEY_OVERRIDES[s] ?? s}` };
}

/** Lang key for the label a criterion shows in progress lists. */
export function criterionLabel(adv, name) {
  const def = adv.criteria[name];
  if (def?.label) return rawOf(def.label);
  return { text: name.replace(/^minecraft:/, "").replace(/_/g, " ") };
}
