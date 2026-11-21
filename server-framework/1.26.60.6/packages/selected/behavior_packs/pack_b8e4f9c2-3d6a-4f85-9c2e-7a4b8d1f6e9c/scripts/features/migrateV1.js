/**
 * One-time import of BedrockAdvancements 1.x progress.
 *
 * v1 kept each player's unlocks in "ba:advancements:<id>" ({ unlocked: { <v1 id>: true,
 * "<v1 id>_timestamp": ms } }) and partial progress in "ba:<set>:<id>" JSON arrays.
 * Both packs share the same pack UUIDs, so those world properties are still
 * readable. v1 data is left in place (so a downgrade keeps working); a record
 * flag stops it from being imported twice.
 */
import { system, world } from "@minecraft/server";
import { getAdvancement, resolveLegacyId } from "../core/registry.js";
import { getRecord, saveRecord } from "../core/store.js";
import { log } from "../core/log.js";

const V1_PREFIX = "ba:advancements:";
const MIGRATED = "migrated_v1";

/** v1 progress sets -> v2 advancements whose criteria are named after the set's values. */
const SETS = {
  overworld_biomes_visited: ["minecraft:adventure/adventuring_time", "bedrock:achievements/adventuring_time", "bedrock:achievements/sail_the_seven_seas"],
  nether_biomes_visited: ["minecraft:nether/explore_nether", "bedrock:achievements/hot_tourist_destination"],
  eaten_foods: ["minecraft:husbandry/balanced_diet"],
  bred_mobs: ["minecraft:husbandry/bred_all_animals"],
  tamed_cat_variants: ["minecraft:husbandry/complete_catalogue"],
  tamed_wolf_variants: ["minecraft:husbandry/whole_pack"],
  leashed_frog_variants: ["minecraft:husbandry/leash_all_frog_variants"],
  used_trim_patterns: ["minecraft:adventure/trim_with_all_exclusive_armor_patterns", "bedrock:achievements/smithing_with_style"],
  tie_dye_armor_pieces: ["bedrock:achievements/tie_dye_outfit"],
  wax_on_wax_off_actions: ["bedrock:achievements/wax_on_wax_off"],
  killed_mobs: ["minecraft:adventure/kill_all_mobs"],
};

/** v1 sets whose size is a running count -> [advancement, criterion]. */
const COUNTS = {
  tamed_wolves_count: ["bedrock:achievements/leader_of_the_pack", "five_wolves"],
  tamed_cats_count: ["bedrock:achievements/plethora_of_cats", "twenty_cats"],
};

/** v1 numbers -> v2 record state. */
const NUMBERS = { emeralds_traded: "emeralds_traded", emeralds_obtained: "emeralds_gained" };

function readJson(key) {
  try {
    const raw = world.getDynamicProperty(key);
    return typeof raw === "string" ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/** Criterion names a v1 set value may correspond to. */
function candidates(value) {
  const s = String(value);
  const bare = s.replace(/minecraft:/g, "");
  return [s, bare, `minecraft:${bare}`, `variant_${s}`, bare.replace(/_armor_trim_smithing_template$/, "")];
}

/** @returns {boolean} true if anything was imported */
function migratePlayer(playerId) {
  const record = getRecord(playerId);
  if (record.getState(MIGRATED)) return false;
  const v1 = readJson(V1_PREFIX + playerId);
  let changed = false;

  if (v1 && typeof v1.unlocked === "object") {
    if (!record.name && typeof v1.playerName === "string") record.name = v1.playerName;
    for (const [oldId, unlocked] of Object.entries(v1.unlocked)) {
      if (unlocked !== true) continue;
      const adv = getAdvancement(resolveLegacyId(oldId) ?? "");
      if (!adv) continue;
      for (const c of adv.criterionOrder) record.addCriterion(adv.id, c);
      const at = Number(v1.unlocked[`${oldId}_timestamp`]);
      changed = record.setDone(adv.id, at > 0 ? at : Date.now()) || changed;
    }
  }

  for (const [key, advIds] of Object.entries(SETS)) {
    const values = readJson(`ba:${key}:${playerId}`);
    if (!Array.isArray(values)) continue;
    for (const advId of advIds) {
      const adv = getAdvancement(advId);
      if (!adv || record.isDone(advId)) continue;
      for (const v of values) {
        const name = candidates(v).find((c) => adv.criteria[c]);
        if (name && record.addCriterion(advId, name)) changed = true;
      }
    }
  }

  for (const [key, [advId, criterion]] of Object.entries(COUNTS)) {
    const values = readJson(`ba:${key}:${playerId}`);
    const adv = getAdvancement(advId);
    if (!Array.isArray(values) || !adv?.criteria[criterion] || record.isDone(advId)) continue;
    record.setState(`n:${advId}#${criterion}`, values.length);
    changed = true;
  }

  for (const [key, state] of Object.entries(NUMBERS)) {
    const n = Number(world.getDynamicProperty(`ba:${key}:${playerId}`));
    if (n > 0) {
      record.setState(state, n);
      changed = true;
    }
  }

  record.setState(MIGRATED, 1);
  saveRecord(record);
  return changed;
}

/** Deletes a player's v1 data (after an admin reset, so it isn't imported again). */
export function forgetV1(playerId) {
  const keys = [V1_PREFIX + playerId, ...[...Object.keys(SETS), ...Object.keys(COUNTS), ...Object.keys(NUMBERS)].map((k) => `ba:${k}:${playerId}`)];
  for (const k of keys) if (world.getDynamicProperty(k) !== undefined) world.setDynamicProperty(k, undefined);
}

/** Imports every v1 player found in the world, spread over ticks. */
export function migrateV1() {
  const ids = world
    .getDynamicPropertyIds()
    .filter((k) => k.startsWith(V1_PREFIX))
    .map((k) => k.slice(V1_PREFIX.length));
  if (!ids.length) return;
  system.runJob(
    (function* () {
      let imported = 0;
      for (const id of ids) {
        try {
          if (migratePlayer(id)) imported++;
        } catch (e) {
          log.error(`Could not import v1 progress for ${id}: ${e}`);
        }
        yield;
      }
      if (imported) log.debug(`Imported BedrockAdvancements 1.x progress for ${imported} player(s)`);
    })(),
  );
}
