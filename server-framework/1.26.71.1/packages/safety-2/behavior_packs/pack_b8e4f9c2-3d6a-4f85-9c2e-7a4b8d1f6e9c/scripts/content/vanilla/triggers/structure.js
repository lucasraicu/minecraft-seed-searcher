/**
 * "structure" trigger: { trigger: "structure", structure: "stronghold" }.
 *
 * Exact structure lookups (Dimension.getGeneratedStructures) are still a beta
 * API, so this pack recognises structures by their building blocks: a volume
 * around the player must contain enough of a structure's signature blocks.
 *
 * The Beta Features pack (Beta edition, core/companion.js) reports exact
 * results with the "ba:structure" script event; once it covers "structures",
 * the block heuristics switch off.
 */
import { BlockVolume, world } from "@minecraft/server";
import { registerTrigger, refs, pending, hit } from "../../../core/triggers/index.js";
import { everyPlayer } from "../../../core/players.js";
import { onScriptEvent } from "../../../core/events.js";
import { companionHas } from "../../../core/companion.js";
import { log, isDebug, debugThrottled } from "../../../core/log.js";

const ids = (...names) => names.map((n) => `minecraft:${n}`);

/**
 * Signature of each structure. `blocks` are counted in a box of `radius`
 * (horizontal) and `height` around the player; `required` must contain at
 * least one block from the list; `underground` needs zero sky light.
 */
export const STRUCTURES = {
  stronghold: {
    dimension: "minecraft:overworld",
    blocks: ids("stone_bricks", "mossy_stone_bricks", "cracked_stone_bricks", "chiseled_stone_bricks", "infested_stone_bricks", "infested_mossy_stone_bricks", "infested_cracked_stone_bricks", "end_portal_frame", "stone_brick_stairs", "stone_brick_slab", "iron_bars"),
    required: ids("mossy_stone_bricks", "cracked_stone_bricks", "infested_stone_bricks", "end_portal_frame"),
    min: 40,
    radius: 5,
    height: 3,
    underground: true,
  },
  fortress: {
    dimension: "minecraft:nether",
    blocks: ids("nether_brick", "nether_brick_fence", "nether_brick_stairs", "nether_brick_slab", "nether_wart"),
    required: ids("nether_brick_fence", "nether_brick_stairs"),
    min: 30,
    radius: 5,
    height: 3,
  },
  bastion_remnant: {
    dimension: "minecraft:nether",
    blocks: ids("polished_blackstone_bricks", "cracked_polished_blackstone_bricks", "chiseled_polished_blackstone", "gilded_blackstone", "polished_blackstone_brick_stairs", "polished_blackstone_brick_slab", "polished_blackstone_brick_wall", "blackstone", "polished_basalt", "basalt"),
    required: ids("cracked_polished_blackstone_bricks", "gilded_blackstone", "chiseled_polished_blackstone"),
    min: 35,
    radius: 5,
    height: 3,
  },
  end_city: {
    dimension: "minecraft:the_end",
    blocks: ids("purpur_block", "purpur_pillar", "purpur_stairs", "purpur_slab", "end_bricks", "end_rod", "end_stone_brick_slab", "magenta_stained_glass"),
    required: ids("purpur_block", "purpur_pillar"),
    min: 25,
    radius: 5,
    height: 3,
  },
  trial_chambers: {
    dimension: "minecraft:overworld",
    blocks: ids(
      "tuff_bricks", "chiseled_tuff", "chiseled_tuff_bricks", "polished_tuff", "tuff_brick_stairs", "tuff_brick_slab", "tuff_brick_wall",
      "waxed_copper_grate", "waxed_exposed_copper_grate", "waxed_weathered_copper_grate", "waxed_oxidized_copper_grate",
      "waxed_chiseled_copper", "waxed_cut_copper", "waxed_copper_bulb", "trial_spawner", "vault",
    ),
    required: ids("tuff_bricks", "chiseled_tuff", "chiseled_tuff_bricks", "trial_spawner", "vault"),
    min: 30,
    radius: 5,
    height: 3,
    underground: true,
  },
  ancient_city: {
    dimension: "minecraft:overworld",
    blocks: ids("deepslate_bricks", "deepslate_tiles", "cracked_deepslate_bricks", "cracked_deepslate_tiles", "polished_deepslate", "reinforced_deepslate", "sculk", "sculk_vein", "sculk_sensor", "sculk_shrieker", "soul_lantern", "dark_oak_planks", "gray_wool"),
    required: ids("reinforced_deepslate", "sculk_shrieker", "cracked_deepslate_tiles"),
    min: 40,
    radius: 5,
    height: 3,
    underground: true,
  },
  ocean_ruins: {
    dimension: "minecraft:overworld",
    blocks: ids("stone_bricks", "mossy_stone_bricks", "cracked_stone_bricks", "chiseled_stone_bricks", "stone_brick_slab", "stone_brick_stairs", "sandstone", "cut_sandstone", "chiseled_sandstone", "smooth_sandstone", "sandstone_slab", "sandstone_stairs"),
    required: ids("mossy_stone_bricks", "cracked_stone_bricks", "chiseled_stone_bricks", "cut_sandstone", "chiseled_sandstone"),
    min: 15,
    radius: 6,
    height: 4,
    biomes: ["ocean"],
    underwater: true,
  },
  shipwreck: {
    dimension: "minecraft:overworld",
    blocks: ids(
      "oak_planks", "spruce_planks", "birch_planks", "jungle_planks", "acacia_planks", "dark_oak_planks",
      "oak_log", "spruce_log", "birch_log", "jungle_log", "acacia_log", "dark_oak_log",
      "stripped_oak_log", "stripped_spruce_log", "stripped_birch_log", "stripped_jungle_log", "stripped_acacia_log", "stripped_dark_oak_log",
      "oak_stairs", "spruce_stairs", "birch_stairs", "jungle_stairs", "acacia_stairs", "dark_oak_stairs",
      "oak_slab", "spruce_slab", "birch_slab", "jungle_slab", "acacia_slab", "dark_oak_slab",
      "oak_fence", "spruce_fence", "birch_fence", "jungle_fence", "acacia_fence", "dark_oak_fence",
      "trapdoor", "spruce_trapdoor", "birch_trapdoor", "jungle_trapdoor", "acacia_trapdoor", "dark_oak_trapdoor",
    ),
    // Shapes no tree or ocean floor makes (many wrecks are broken halves with no chest).
    required: ids(
      "chest",
      "oak_stairs", "spruce_stairs", "birch_stairs", "jungle_stairs", "acacia_stairs", "dark_oak_stairs",
      "oak_slab", "spruce_slab", "birch_slab", "jungle_slab", "acacia_slab", "dark_oak_slab",
      "oak_fence", "spruce_fence", "birch_fence", "jungle_fence", "acacia_fence", "dark_oak_fence",
      "trapdoor", "spruce_trapdoor", "birch_trapdoor", "jungle_trapdoor", "acacia_trapdoor", "dark_oak_trapdoor",
    ),
    min: 30,
    radius: 6,
    height: 4,
    biomes: ["ocean", "beach"],
    underwater: true,
  },
  woodland_mansion: {
    dimension: "minecraft:overworld",
    blocks: ids("dark_oak_planks", "dark_oak_log", "birch_planks", "cobblestone", "white_wool", "white_carpet", "dark_oak_stairs", "dark_oak_fence", "cobblestone_wall", "glass_pane"),
    required: ids("birch_planks", "white_carpet"),
    min: 45,
    radius: 6,
    height: 3,
    biomes: ["roofed_forest"],
  },
  jungle_pyramid: {
    dimension: "minecraft:overworld",
    blocks: ids("cobblestone", "mossy_cobblestone", "chiseled_stone_bricks", "stone_brick_stairs", "stone_stairs", "mossy_cobblestone_stairs", "tripwire_hook", "dispenser", "lever", "sticky_piston"),
    required: ids("mossy_cobblestone", "chiseled_stone_bricks"),
    min: 30,
    radius: 6,
    height: 4,
    biomes: ["jungle", "bamboo_jungle"],
  },
  swamp_hut: {
    dimension: "minecraft:overworld",
    blocks: ids("spruce_planks", "spruce_stairs", "spruce_slab", "oak_log", "oak_fence", "cauldron", "flower_pot", "crafting_table"),
    required: ids("cauldron", "spruce_planks"),
    min: 25,
    radius: 5,
    height: 3,
    biomes: ["swamp"],
  },
  ocean_monument: {
    dimension: "minecraft:overworld",
    blocks: ids("prismarine", "prismarine_bricks", "dark_prismarine", "sea_lantern"),
    required: ids("prismarine_bricks", "dark_prismarine"),
    min: 30,
    radius: 5,
    height: 3,
  },
};

/** @type {Map<string, Set<string>>} player id -> structures reported by the companion pack */
const reported = new Map();

/**
 * Signature blocks around the player: whether one of the required blocks is
 * there, and how many signature blocks there are (only counted when a required
 * block is there, unless `always`).
 */
function countSignature(player, sig, always = false) {
  const { x, y, z } = player.location;
  const volume = new BlockVolume(
    { x: Math.floor(x) - sig.radius, y: Math.floor(y) - sig.height, z: Math.floor(z) - sig.radius },
    { x: Math.floor(x) + sig.radius, y: Math.floor(y) + sig.height, z: Math.floor(z) + sig.radius },
  );
  const dim = player.dimension;
  const required = dim.containsBlock(volume, { includeTypes: sig.required }, false);
  const count = required || always ? dim.getBlocks(volume, { includeTypes: sig.blocks }, false).getCapacity() : 0;
  return { required, count };
}

/** Debug output for a structure check: what was measured and the result (throttled). */
function explain(player, structure, result, detail) {
  debugThrottled(`structure:${player.id}:${structure}`, `${result}:${detail.replace(/\d+/g, "#")}`, () => `${player.name}: structure ${structure} ${result ? "found" : "not found"}: ${detail}`);
}

export function looksLikeStructure(player, structure) {
  const sig = STRUCTURES[structure];
  if (!sig || player.dimension.id !== sig.dimension) return false;
  const debug = isDebug();
  if (sig.biomes) {
    let biome;
    try {
      biome = player.dimension.getBiome(player.location)?.id ?? "";
    } catch {
      return false;
    }
    if (!sig.biomes.some((b) => biome.includes(b))) {
      if (debug) explain(player, structure, false, `biome ${biome} isn't one of ${sig.biomes.join(", ")}`);
      return false;
    }
  }
  if (sig.underwater && !player.isInWater) {
    if (debug) explain(player, structure, false, "not in water");
    return false;
  }
  if (sig.underground) {
    let light;
    try {
      light = player.dimension.getSkyLightLevel(player.getHeadLocation());
    } catch {
      return false;
    }
    if (light > 0) {
      if (debug) explain(player, structure, false, `not underground (sky light ${light} at head)`);
      return false;
    }
  }
  try {
    const { required, count } = countSignature(player, sig, debug);
    const found = required && count >= sig.min;
    if (debug) explain(player, structure, found, `${count}/${sig.min} signature blocks within ${sig.radius} across and ${sig.height} up/down, ${required ? "a required block" : "no required block"} (${sig.required.map((b) => b.replace("minecraft:", "")).join(", ")})`);
    return found;
  } catch (e) {
    // Unloaded chunks at the edge of the box are expected; anything else (say, a block
    // id the game doesn't know) would silently fail every check, so say so once.
    if (!/unloaded|LocationInUnloadedChunk|LocationOutOfWorldBounds/i.test(`${e?.name} ${e?.message ?? e}`) && !reportedErrors.has(structure)) {
      reportedErrors.add(structure);
      log.warn(`Structure check for ${structure} failed: ${e}`);
    }
    return false;
  }
}

const reportedErrors = new Set();

/** Awards structure criteria for a player who is in `structure`. */
function reachedStructure(player, structure) {
  for (const ref of pending(player, refs("structure"))) {
    const wanted = String(ref.def.structure).replace(/^minecraft:/, "");
    if (wanted === structure) hit(player, ref);
  }
}

registerTrigger("structure", {
  start() {
    everyPlayer("structure", 40, (player) => {
      if (companionHas("structures")) return;
      const todo = pending(player, refs("structure"));
      if (!todo.length) return;
      const checked = new Set();
      for (const ref of todo) {
        const s = String(ref.def.structure).replace(/^minecraft:/, "");
        if (checked.has(s)) continue;
        checked.add(s);
        if (looksLikeStructure(player, s)) reachedStructure(player, s);
      }
    });
  },
});

// {"player": "<id>", "structures": ["fortress", ...]}: everything the player is inside right now.
// (A plain "<structure>" message from a player-run /scriptevent also works.)
onScriptEvent("ba:structure", (ev) => {
  const text = ev.message.trim();
  let player;
  let list;
  if (text.startsWith("{")) {
    try {
      const msg = JSON.parse(text);
      player = world.getAllPlayers().find((p) => p.id === String(msg.player));
      list = Array.isArray(msg.structures) ? msg.structures.map(String) : [];
    } catch {
      return;
    }
  } else {
    player = ev.sourceEntity?.typeId === "minecraft:player" ? ev.sourceEntity : undefined;
    list = [text];
  }
  if (!player) return;
  const now = new Set(list.map((s) => s.replace(/^minecraft:/, "")));
  debugThrottled(`structure-exact:${player.id}`, [...now].sort().join(","), () => `${player.name}: Beta Features reports structures: ${[...now].join(", ") || "none"}`);
  reported.set(player.id, now);
  for (const s of now) reachedStructure(player, s);
});

/** Structures the companion pack last reported the player inside (for other triggers). */
export function companionStructures(player) {
  return reported.get(player.id) ?? new Set();
}

export function hasExactStructures() {
  return companionHas("structures");
}

/** Whether a player is inside a structure: exact when the companion pack runs, else by block signature. */
export function inStructure(player, structure) {
  const s = String(structure).replace(/^minecraft:/, "");
  return companionHas("structures") ? companionStructures(player).has(s) : looksLikeStructure(player, s);
}
