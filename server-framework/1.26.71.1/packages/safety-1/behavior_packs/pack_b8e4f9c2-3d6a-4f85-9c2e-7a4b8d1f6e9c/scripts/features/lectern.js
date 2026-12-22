/**
 * Advancement lecterns: put a Book of Advancements on a lectern to show off
 * your progress. Anyone can read it; only the owner can break it. Floating
 * text above it (a TextPrimitive) shows the owner and their progress.
 *
 * Vanilla lectern conversion (`minecraft:lectern` -> `ba:advancement_lectern`)
 * coordinates with Land Claim permission authority regardless of pack load order.
 *
 * Lecterns are stored in the world property "ba2:lecterns" ({ "<dim>|x,y,z": { id, name } }).
 * v1 lecterns ("ba:lectern:x,y,z", no dimension) are imported on load; a v1 key is
 * deleted only after the consolidated store has been written and read back with the
 * same owner. Malformed or conflicting v1 keys are kept. If the consolidated store is
 * unreadable it is never overwritten and lecterns are locked until it is repaired. The text
 * used to be a name-tagged entity (ba:floating_text, v1's "ba:lt:x,y,z" tags):
 * any still in a world are removed as they load.
 */
import { world, system, BlockPermutation, TextPrimitive } from "@minecraft/server";
import { onAfter, onBefore } from "../core/events.js";
import { onComplete, onRevoke } from "../core/progress.js";
import { getSetting, onSettingChange } from "../core/settings.js";
import { getRecord } from "../core/store.js";
import { allAdvancements, isTabOpen } from "../core/registry.js";
import { openScreen } from "../ui/screen.js";
import { log, guard } from "../core/log.js";

export const BOOK = "ba:advancements_book";
const LECTERN = "ba:advancement_lectern";
const OLD_TEXT_ENTITY = "ba:floating_text";
const STORE = "ba2:lecterns";
const V1_PREFIX = "ba:lectern:";
const LANDCLAIM_CHECK_EVENT = "landclaim:lectern_convert_check";
const LANDCLAIM_CHECK_ACK_EVENT = "landclaim:lectern_convert_ack";
/** Height of the text's centre over the lectern block (a TextPrimitive is centred on its location). */
const TEXT_OFFSET = { above: 2, below: -0.5 };
const DIRECTION = { north: 0, west: 1, south: 2, east: 3 };

/** @type {Map<string, { id: string, name: string, dim?: string }>} "<dim>|x,y,z" -> owner */
let lecterns = new Map();
/**
 * Set when "ba2:lecterns" exists but cannot be read or validated. While set, the
 * stored bytes and every v1 key are left untouched, nothing writes the store, and
 * ownership, conversion, reading and breaking of advancement lecterns are refused
 * because no owner can be authenticated.
 */
let storeFault = null;
/** Bytes of "ba2:lecterns" as last loaded or written and read back by this script. */
let persistedBytes;
/**
 * Coordinates ("x,y,z") whose only ownership evidence is an unreadable v1 key. They stay
 * locked (no conversion, reading or breaking) until staff resolve the evidence.
 */
let unresolved = new Set();

const posKey = (l) => `${Math.floor(l.x)},${Math.floor(l.y)},${Math.floor(l.z)}`;
const keyOf = (dimId, l) => `${dimId}|${posKey(l)}`;
const POS_PATTERN = /^-?\d+,-?\d+,-?\d+$/;
const STORE_KEY_PATTERN = /^[^|]+\|-?\d+,-?\d+,-?\d+$/;
const STORE_UNAVAILABLE = "Advancement lectern records are unavailable. Ask staff for help.";

const isOwnerRecord = (v) =>
  !!v && typeof v === "object" && !Array.isArray(v) && typeof v.id === "string" && v.id !== "" &&
  (v.name === undefined || typeof v.name === "string");

/** Parses the consolidated store. Returns a Map, or throws with a reason when malformed. */
function parseStore(raw) {
  if (raw === undefined) return new Map();
  if (typeof raw !== "string") throw new Error(`store is ${typeof raw}`);
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("store is not an object");
  const map = new Map();
  for (const [key, owner] of Object.entries(parsed)) {
    if (!STORE_KEY_PATTERN.test(key)) throw new Error(`bad key ${JSON.stringify(key)}`);
    if (!isOwnerRecord(owner)) throw new Error(`bad owner at ${key}`);
    map.set(key, owner);
  }
  return map;
}

/** Enters fault mode: nothing writes the store again this session and lecterns lock. */
function fence(reason) {
  storeFault = { reason };
  log.warn(`Advancement lectern store "${STORE}" fenced (${reason}); lecterns are locked until it is repaired.`);
}

/**
 * Writes the store only over the exact bytes this script last verified, then reads it
 * back. Returns the persisted map, or null if it did not persist. Changed, unreadable
 * or ambiguous stored bytes fence the store instead of being overwritten.
 */
function writeStore(next) {
  if (storeFault) return null;
  const bytes = JSON.stringify(Object.fromEntries(next));
  let current;
  try {
    current = world.getDynamicProperty(STORE);
  } catch (e) {
    fence(`unreadable before write: ${e}`);
    return null;
  }
  if (current !== persistedBytes) {
    fence("stored bytes changed outside this script");
    return null;
  }
  let writeError;
  try {
    world.setDynamicProperty(STORE, bytes);
  } catch (e) {
    writeError = e;
  }
  let after;
  try {
    after = world.getDynamicProperty(STORE);
  } catch (e) {
    fence(`unreadable after write: ${e}`);
    return null;
  }
  if (after === bytes) {
    persistedBytes = bytes;
    return parseStore(after);
  }
  if (after === persistedBytes) {
    // Cleanly not written: the previous verified bytes are intact.
    log.warn(`Advancement lectern store write failed: ${writeError ?? "not persisted"}`);
    return null;
  }
  fence("ambiguous readback after write");
  return null;
}

/** Locked: the store is fenced or this coordinate has unresolved legacy evidence. */
function isLocked(location) {
  return !!storeFault || unresolved.has(posKey(location));
}

/** Persists a change to the owner map; on failure memory stays as it was and false is returned. */
function commit(next) {
  if (!writeStore(next)) return false;
  lecterns = next;
  return true;
}

function load() {
  lecterns = new Map();
  storeFault = null;
  persistedBytes = undefined;
  unresolved = new Set();
  let raw;
  try {
    raw = world.getDynamicProperty(STORE);
    lecterns = parseStore(raw);
    persistedBytes = raw;
  } catch (e) {
    // Fail closed: keep the raw bytes and every legacy key for staff recovery.
    lecterns = new Map();
    fence(`unreadable: ${String(e?.message ?? e)}`);
    return;
  }

  let ids;
  try {
    ids = world.getDynamicPropertyIds().filter((prop) => prop.startsWith(V1_PREFIX));
  } catch (e) {
    log.warn(`Could not list v1 advancement lecterns: ${e}`);
    return;
  }
  if (!ids.length) return;

  // v1 lecterns didn't record a dimension: keep them under "?" and match any.
  // A v1 key is removed only once the persisted store is read back with the same owner.
  const next = new Map(lecterns);
  const candidates = [];
  let imported = 0;
  let kept = 0;
  for (const prop of ids) {
    const pos = prop.slice(V1_PREFIX.length);
    let v1;
    try {
      v1 = JSON.parse(String(world.getDynamicProperty(prop)));
    } catch {
      v1 = undefined;
    }
    if (!POS_PATTERN.test(pos) || !v1 || typeof v1.playerId !== "string" || v1.playerId === "" ||
        (v1.playerName !== undefined && typeof v1.playerName !== "string")) {
      kept++; // Malformed v1 entry: preserved as evidence.
      // Without a verified consolidated owner here, nobody can be authenticated: lock it.
      if (POS_PATTERN.test(pos) && ![...lecterns.keys()].some((k) => k.endsWith(`|${pos}`))) unresolved.add(pos);
      continue;
    }
    const key = `?|${pos}`;
    const existing = next.get(key);
    if (existing && existing.id !== v1.playerId) {
      kept++; // Conflicting evidence: the consolidated store wins, the v1 key stays.
      continue;
    }
    if (!existing) {
      next.set(key, { id: v1.playerId, name: v1.playerName ?? "" });
      imported++;
    }
    candidates.push({ prop, key, id: v1.playerId });
  }

  let persisted = lecterns;
  if (imported) {
    persisted = writeStore(next);
    // Keep the imports in memory so these lecterns stay protected this session; the
    // v1 keys remain and the import is retried on the next load.
    lecterns = next;
    if (!persisted) {
      log.warn(`Could not persist ${imported} v1 advancement lectern(s); legacy keys kept for retry.`);
      return;
    }
    log.debug(`Imported ${imported} advancement lectern(s) from v1`);
  }
  for (const { prop, key, id } of candidates) {
    if (persisted.get(key)?.id !== id) continue;
    try {
      world.setDynamicProperty(prop, undefined);
    } catch (e) {
      kept++; // Retried on the next load.
      log.warn(`Could not remove migrated v1 lectern key ${prop}: ${e}`);
    }
  }
  if (kept) log.warn(`Kept ${kept} v1 advancement lectern key(s) that were malformed, conflicting or not yet removed.`);
}

function ownerAt(dimId, location) {
  return lecterns.get(keyOf(dimId, location)) ?? lecterns.get(`?|${posKey(location)}`);
}

function removeOwner(dimId, location) {
  if (storeFault) return;
  const next = new Map(lecterns);
  const changed = next.delete(keyOf(dimId, location)) | next.delete(`?|${posKey(location)}`);
  if (changed && !commit(next)) {
    // The block is gone; forget it in memory. The persisted row is harmless and is
    // replaced if a new advancement lectern is made here.
    lecterns = next;
  }
}

// ---------------------------------------------------------------------------
// Floating text
// ---------------------------------------------------------------------------

function textPosition(location) {
  const dy = TEXT_OFFSET[getSetting("floatingTextPosition")] ?? TEXT_OFFSET.above;
  return { x: Math.floor(location.x) + 0.5, y: Math.floor(location.y) + dy, z: Math.floor(location.z) + 0.5 };
}

function progressColor(done, total) {
  if (total <= 0) return "§7";
  const pct = done / total;
  if (pct >= 1) return "§b§l";
  if (pct >= 0.75) return "§a";
  if (pct >= 0.5) return "§e";
  if (pct >= 0.25) return "§6";
  return "§c";
}

function nameTagFor(owner) {
  const record = getRecord(owner.id);
  const name = record.name || owner.name;
  if (getSetting("floatingTextMode") === "minimal") return `§e${name}`;
  let done = 0;
  let total = 0;
  for (const adv of allAdvancements()) {
    if (!isTabOpen(adv.tab, record)) continue;
    total++;
    if (record.isDone(adv.id)) done++;
  }
  return `§e${name}\n${progressColor(done, total)}${done}§8/§7${total}`;
}

/** Lecterns within this many blocks of a player get text; it renders out to RENDER_DISTANCE. */
const RANGE = 48;
const RENDER_DISTANCE = 32;

/** @type {Map<string, { shape: TextPrimitive, owner: { id: string, name: string }, text: string }>} "<dim>|x,y,z" -> shown text */
const shown = new Map();
let capWarned = false;

function updateText(entry) {
  const text = nameTagFor(entry.owner);
  if (text === entry.text) return;
  entry.shape.setText(text);
  entry.text = text;
}

function showText(dimension, location, owner) {
  const key = keyOf(dimension.id, location);
  hideText(key);
  const text = nameTagFor(owner);
  const shape = new TextPrimitive({ dimension, ...textPosition(location) }, text);
  // The client hides it behind blocks: no raycasting needed.
  shape.depthTest = !!getSetting("floatingTextRaycast");
  shape.maximumRenderDistance = RENDER_DISTANCE;
  try {
    world.primitiveShapesManager.addText(shape, dimension);
  } catch (e) {
    // Most likely the shape limit (world.primitiveShapesManager.maxShapes).
    if (!capWarned) log.warn(`Lectern text not shown: ${e}`);
    capWarned = true;
    return;
  }
  shown.set(key, { shape, owner, text });
}

function hideText(key) {
  const entry = shown.get(key);
  if (!entry) return;
  shown.delete(key);
  try {
    entry.shape.remove();
  } catch {
    // Already gone.
  }
}

function hideAllText() {
  for (const key of [...shown.keys()]) hideText(key);
}

/**
 * Shows text above every advancement lectern near a player and drops the rest
 * (keeping the shape count low). `full` also refreshes the text and removes
 * old text entities.
 */
function sweep(full) {
  if (!getSetting("floatingText")) {
    hideAllText();
    return;
  }
  const wanted = new Set();
  for (const player of world.getAllPlayers()) {
    const dim = player.dimension;
    const at = player.location;
    for (const [key, owner] of lecterns) {
      const [d, pos] = key.split("|");
      if (d !== dim.id && d !== "?") continue;
      const [x, y, z] = pos.split(",").map(Number);
      if (Math.abs(x - at.x) > RANGE || Math.abs(z - at.z) > RANGE) continue;
      const location = { x, y, z };
      const textKey = keyOf(dim.id, location);
      if (wanted.has(textKey)) continue;
      guard("lectern text", () => {
        const entry = shown.get(textKey);
        let block;
        try {
          block = dim.getBlock(location);
        } catch {
          // Unloaded.
        }
        if (!block) {
          if (entry) wanted.add(textKey);
          return;
        }
        // Lectern gone (e.g. removed by a command): its text goes with it.
        if (block.typeId !== LECTERN) return;
        wanted.add(textKey);
        if (!entry) showText(dim, location, owner);
        else if (full) updateText(entry);
      });
    }
    if (full) removeOldTextEntities(dim, at);
  }
  for (const key of [...shown.keys()]) if (!wanted.has(key)) hideText(key);
}

/** Updates the text of one player's lecterns (after they gain or lose an advancement). */
function refreshOwner(ownerId) {
  for (const entry of shown.values()) if (entry.owner.id === ownerId) guard("lectern text", () => updateText(entry));
}

function removeOldTextEntities(dim, location) {
  try {
    for (const entity of dim.getEntities({ type: OLD_TEXT_ENTITY, location, maxDistance: RANGE })) entity.remove();
  } catch {
    // Dimension not ready.
  }
}

/** Text left over from before a /reload, if the game keeps shapes across it. */
function removeStaleShapes() {
  let shapes;
  try {
    shapes = world.primitiveShapesManager?.getShapes?.();
  } catch {
    return;
  }
  if (!shapes) return;
  const ours = new Set();
  for (const key of lecterns.keys()) {
    const [x, y, z] = key.split("|")[1].split(",").map(Number);
    for (const dy of Object.values(TEXT_OFFSET)) ours.add(`${x + 0.5},${y + dy},${z + 0.5}`);
  }
  for (const shape of shapes) {
    const l = shape.location;
    if (ours.has(`${l.x},${l.y},${l.z}`)) guard("lectern text cleanup", () => shape.remove());
  }
}

// ---------------------------------------------------------------------------

let nextRequestSeq = 1;
const pendingConversions = new Map();
const reportUnavailable = (player) => {
  if (player.isValid) player.sendMessage("Couldn’t verify lectern access. Try again.");
};

/** Places the book on a verified vanilla lectern, turning it into an advancement lectern. */
function placeBook(player, dimId, location, slotIndex = player?.selectedSlotIndex) {
  if (!player?.isValid || player.dimension?.id !== dimId) return false;
  if (Math.hypot(player.location.x - location.x, player.location.y - location.y, player.location.z - location.z) > 7) {
    return false;
  }
  const block = player.dimension.getBlock(location);
  if (!block || block.typeId !== "minecraft:lectern") return false;
  const inv = player.getComponent("minecraft:inventory")?.container;
  const held = inv?.getItem(slotIndex);
  if (!held || held.typeId !== BOOK) return false;
  if (isLocked(block.location)) {
    player.sendMessage(STORE_UNAVAILABLE);
    return false;
  }

  // Record ownership first: a lectern is converted only once its owner is persisted.
  const next = new Map(lecterns);
  next.set(keyOf(dimId, block.location), { id: player.id, name: player.name });
  if (!commit(next)) {
    player.sendMessage(storeFault ? STORE_UNAVAILABLE : "Couldn’t save lectern ownership. Try again.");
    return false;
  }
  const dir = DIRECTION[block.permutation?.getState?.("minecraft:cardinal_direction")] ?? 0;
  block.setPermutation(BlockPermutation.resolve(LECTERN, { "ba:direction": dir }));
  if (getSetting("floatingText")) showText(block.dimension, block.location, { id: player.id, name: player.name });
  if ((held.amount ?? 1) > 1) {
    held.amount -= 1;
    inv.setItem(slotIndex, held);
  } else {
    inv.setItem(slotIndex, undefined);
  }
  player.sendMessage({ translate: "ba.lectern.placed" });
  return true;
}

function requestLecternConversion(player, block) {
  const reqId = `lc_lec_${nextRequestSeq++}`;
  const loc = { x: Math.floor(block.location.x), y: Math.floor(block.location.y), z: Math.floor(block.location.z) };
  const dimId = block.dimension.id;
  const slotIndex = player.selectedSlotIndex;
  const entry = { player, dimId, loc, slotIndex };

  if (typeof system.sendScriptEvent !== "function" || typeof system.afterEvents?.scriptEventReceive?.subscribe !== "function") {
    reportUnavailable(player);
    return;
  }

  pendingConversions.set(reqId, entry);
  try {
    system.sendScriptEvent(LANDCLAIM_CHECK_EVENT, JSON.stringify({
      version: 1,
      id: reqId,
      player: player.id,
      target: { ...loc, dimension: dimId }
    }));
  } catch {
    pendingConversions.delete(reqId);
    reportUnavailable(player);
    return;
  }

  if (!pendingConversions.has(reqId)) return;
  const scheduleTimeout = typeof system.runTimeout === "function" ? (fn) => system.runTimeout(fn, 10) : (fn) => system.run(fn);
  scheduleTimeout(() => {
    const pending = pendingConversions.get(reqId);
    if (!pending) return;
    pendingConversions.delete(reqId);
    reportUnavailable(pending.player);
  });
}

const reading = new Set();

export function startLecterns() {
  load();
  pendingConversions.clear();

  system.afterEvents?.scriptEventReceive?.subscribe?.((event) => {
    if (event.sourceType !== "Server" || event.sourceEntity || event.sourceBlock) return;
    if (event.id !== LANDCLAIM_CHECK_ACK_EVENT) return;
    try {
      const ack = JSON.parse(event.message);
      const pending = typeof ack?.id === "string" ? pendingConversions.get(ack.id) : undefined;
      if (!pending) return;
      pendingConversions.delete(ack.id);
      if (ack.allowed === true) {
        guard("place lectern book", () => placeBook(pending.player, pending.dimId, pending.loc, pending.slotIndex));
      } else if (pending.player.isValid) {
        pending.player.sendMessage("Land Claim did not allow you to place a book on this lectern.");
      }
    } catch {}
  });

  onBefore("playerInteractWithBlock", (ev) => {
    if (ev.cancel) return;
    const { player, block } = ev;
    if (block.typeId === "minecraft:lectern" && ev.itemStack?.typeId === BOOK) {
      ev.cancel = true;
      if (!ev.isFirstEvent) return;
      if (isLocked(block.location)) {
        system.run(() => player.sendMessage(STORE_UNAVAILABLE));
        return;
      }
      system.run(() => guard("request lectern conversion", () => requestLecternConversion(player, block)));
      return;
    }
    if (block.typeId !== LECTERN) return;
    ev.cancel = true;
    if (!ev.isFirstEvent || reading.has(player.id)) return;
    if (isLocked(block.location)) {
      system.run(() => player.sendMessage(STORE_UNAVAILABLE));
      return;
    }
    const owner = ownerAt(block.dimension.id, block.location);
    if (!owner) return;
    reading.add(player.id);
    system.run(() => {
      const record = getRecord(owner.id);
      openScreen(player, { playerId: owner.id, owner: record.name || owner.name }).finally(() => system.runTimeout(() => reading.delete(player.id), 10));
    });
  });

  onBefore("playerBreakBlock", (ev) => {
    if (ev.block.typeId !== LECTERN) return;
    if (isLocked(ev.block.location)) {
      // No owner can be authenticated: nobody may break (and collect) the lectern.
      ev.cancel = true;
      const player = ev.player;
      system.run(() => player.sendMessage(STORE_UNAVAILABLE));
      return;
    }
    const owner = ownerAt(ev.block.dimension.id, ev.block.location);
    if (!owner || owner.id === ev.player.id) return;
    ev.cancel = true;
    const player = ev.player;
    system.run(() => player.sendMessage({ translate: "ba.lectern.not_yours", with: [owner.name] }));
  });

  onAfter("playerBreakBlock", (ev) => {
    if (ev.brokenBlockPermutation.type.id !== LECTERN) return;
    hideText(keyOf(ev.dimension.id, ev.block.location));
    removeOwner(ev.dimension.id, ev.block.location);
  });

  onAfter("entityLoad", (ev) => {
    if (ev.entity.typeId === OLD_TEXT_ENTITY) ev.entity.remove();
  });

  onComplete(({ record }) => system.run(() => refreshOwner(record.id)));
  onRevoke(({ playerId }) => system.run(() => refreshOwner(playerId)));
  onSettingChange((key) => {
    if (!key.startsWith("floatingText")) return;
    system.run(() => {
      hideAllText();
      guard("lectern text", () => sweep(true));
    });
  });
  removeStaleShapes();
  // New lecterns in range are picked up every 2s; text refreshes every 10s.
  let sweeps = 0;
  system.runInterval(() => guard("lectern text", () => sweep(sweeps++ % 5 === 0)), 40);
}
