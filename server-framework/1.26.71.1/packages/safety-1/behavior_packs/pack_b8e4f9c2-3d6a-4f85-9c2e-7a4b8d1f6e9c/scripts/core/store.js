import { isMapSurveyor } from "./map-surveyor.js";
/**
 * Player progress storage.
 *
 * Each player has one record in a world dynamic property (so admins can manage
 * offline players). Records are cached in memory and only written back when
 * dirty (every couple of seconds, when the player leaves and on shutdown), so
 * frequent criterion updates cost nothing extra. Records larger than a dynamic
 * property's string limit are split into chunks.
 */
import { system, world } from "@minecraft/server";
import { log } from "./log.js";
import { passValue, checkedInPass } from "./pass.js";
import { sessionIdentity } from "./identity.js";

const PREFIX = "ba2:p:";
const CHUNK_PREFIX = "ba2:pc:";
const CHUNK_SIZE = 30000;
const FLUSH_INTERVAL_TICKS = 40;

export class PlayerRecord {
  /**
   * @param {string} id
   * @param {object} raw
   */
  constructor(id, raw = {}, available = true) {
    this.available = available;
    this.id = id;
    this.name = raw.n ?? "";
    /** @type {Map<string, number>} advancement id -> completion time (ms) */
    this.done = new Map(Object.entries(raw.d ?? {}));
    /** @type {Map<string, Set<string>>} advancement id -> completed criteria */
    this.criteria = new Map(Object.entries(raw.c ?? {}).map(([k, v]) => [k, new Set(v)]));
    /** @type {Map<string, any>} free-form trigger state */
    this.state = new Map(Object.entries(raw.s ?? {}));
    this.dirty = false;
  }

  isDone(advId) {
    return this.done.has(advId);
  }

  doneAt(advId) {
    return this.done.get(advId);
  }

  /** @returns {Set<string>} */
  criteriaOf(advId) {
    return this.criteria.get(advId) ?? EMPTY;
  }

  hasCriterion(advId, name) {
    return this.criteria.get(advId)?.has(name) ?? false;
  }

  addCriterion(advId, name) {
    if (!this.available) return false;
    let set = this.criteria.get(advId);
    if (!set) {
      set = new Set();
      this.criteria.set(advId, set);
    }
    if (set.has(name)) return false;
    set.add(name);
    this.dirty = true;
    scheduleSave(this);
    return true;
  }

  removeCriterion(advId, name) {
    if (!this.available) return false;
    const set = this.criteria.get(advId);
    if (!set || !set.delete(name)) return false;
    if (!set.size) this.criteria.delete(advId);
    this.dirty = true;
    scheduleSave(this);
    return true;
  }

  setDone(advId, time = Date.now()) {
    if (!this.available) return false;
    if (this.done.has(advId)) return false;
    this.done.set(advId, time);
    this.dirty = true;
    scheduleSave(this);
    return true;
  }

  /** Removes completion and all criterion progress of an advancement. */
  reset(advId) {
    if (!this.available) return false;
    const had = this.done.delete(advId) | this.criteria.delete(advId);
    if (had) {
      this.dirty = true;
      scheduleSave(this);
    }
    return !!had;
  }

  getState(key, fallback) {
    return this.state.has(key) ? this.state.get(key) : fallback;
  }

  setState(key, value) {
    if (!this.available) return;
    if (value === undefined) this.state.delete(key);
    else this.state.set(key, value);
    this.dirty = true;
  }

  /** Number-keyed helper for counters. */
  addState(key, amount = 1) {
    const next = (Number(this.state.get(key)) || 0) + amount;
    this.setState(key, next);
    return next;
  }

  clearAll() {
    if (!this.available) return;
    this.done.clear();
    this.criteria.clear();
    this.state.clear();
    this.dirty = true;
    scheduleSave(this);
  }

  toJSON() {
    const c = {};
    for (const [k, v] of this.criteria) if (v.size) c[k] = [...v];
    return { v: 2, n: this.name, d: Object.fromEntries(this.done), c, s: Object.fromEntries(this.state) };
  }
}

const EMPTY = new Set();

/** @type {Map<string, PlayerRecord>} */
const cache = new Map();
/** Records whose stored copy could not be read. They are never written over; a rejoin retries the read. */
/** @type {Set<PlayerRecord> | undefined} */
let pendingSaves;

/**
 * Unlocks and criterion progress schedule an early save on the script queue. Counters in `state` change often
 * and stay on the periodic flush (FLUSH_INTERVAL_TICKS), on leave and on shutdown.
 */
function scheduleSave(rec) {
  if (cache.get(rec.id) !== rec) return;
  if (!pendingSaves) {
    pendingSaves = new Set();
    try {
      system.run(() => {
        const due = pendingSaves;
        pendingSaves = undefined;
        for (const r of due ?? []) if (cache.get(r.id) === r) saveRecord(r);
      });
    } catch {
      // The periodic flush still saves it.
      pendingSaves = undefined;
      return;
    }
  }
  pendingSaves.add(rec);
}

function readRaw(id) {
  const head = world.getDynamicProperty(PREFIX + id);
  if (head === undefined) return undefined;
  if (typeof head !== "string" || !head) throw new Error("invalid progress property");
  if (head[0] !== "#") return head;
  const count = Number(head.slice(1));
  if (!/^#[1-9]\d*$/.test(head) || !Number.isSafeInteger(count)) throw new Error("invalid progress chunk header");
  let text = "";
  for (let i = 0; i < count; i++) {
    const part = world.getDynamicProperty(`${CHUNK_PREFIX}${id}:${i}`);
    // A stored record with a missing chunk is unreadable, not absent: it must never be replaced by an empty one.
    if (typeof part !== "string") throw new Error(`missing chunk ${i} of ${count}`);
    text += part;
  }
  return text;
}

function writeRaw(id, text) {
  const oldHead = world.getDynamicProperty(PREFIX + id);
  const oldCount = typeof oldHead === "string" && oldHead[0] === "#" ? parseInt(oldHead.slice(1), 10) : 0;
  if (text.length <= CHUNK_SIZE) {
    world.setDynamicProperty(PREFIX + id, text);
    for (let i = 0; i < oldCount; i++) world.setDynamicProperty(`${CHUNK_PREFIX}${id}:${i}`, undefined);
    return;
  }
  const count = Math.ceil(text.length / CHUNK_SIZE);
  for (let i = 0; i < count; i++) world.setDynamicProperty(`${CHUNK_PREFIX}${id}:${i}`, text.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
  for (let i = count; i < oldCount; i++) world.setDynamicProperty(`${CHUNK_PREFIX}${id}:${i}`, undefined);
  world.setDynamicProperty(PREFIX + id, `#${count}`);
}

function loadRecord(id) {
  const text = readRaw(id);
  if (text === undefined) return new PlayerRecord(id);
  const raw = JSON.parse(text);
  const dictionary = value => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!dictionary(raw) || (raw.n !== undefined && typeof raw.n !== "string")
      || ["d", "c", "s"].some(key => raw[key] !== undefined && !dictionary(raw[key]))
      || Object.values(raw.c ?? {}).some(values => !Array.isArray(values) || values.some(value => typeof value !== "string"))) {
    throw new Error("invalid progress record");
  }
  return new PlayerRecord(id, raw);
}

/**
 * Loads (or creates) a player's record.
 * @param {string} id player id
 * @returns {PlayerRecord}
 */
export function getRecord(id) {
  let rec = cache.get(id);
  if (rec) return rec;
  try {
    rec = loadRecord(id);
  } catch (e) {
    rec = new PlayerRecord(id, {}, false);
    log.error(`Could not read progress for ${id}; the stored copy is kept and progress is unavailable: ${e}`);
  }
  cache.set(id, rec);
  return rec;
}

/**
 * Reads a record without keeping it in memory (admin views over every player).
 * @param {string} id
 * @returns {PlayerRecord}
 */
export function peekRecord(id) {
  const cached = cache.get(id);
  if (cached) return cached;
  try {
    return loadRecord(id);
  } catch {
    return new PlayerRecord(id, {}, false);
  }
}

/** @param {import("@minecraft/server").Player} player */
const ephemeral = new WeakSet();
export function recordOf(player) {
  // Inside a scheduler pass the surveyor check, id and name are read once per player and reused by
  // every task; they cannot change during the pass. Outside a pass they are read live as before.
  if (passValue(player, "surveyor", () => isMapSurveyor(player))) {
    const rec = new PlayerRecord(player.id);
    ephemeral.add(rec);
    return rec;
  }
  // A player the scheduler confirmed online in this pass uses the id and name read once for the
  // session (identity.js): the id is the same persistent key the record is saved under, and neither
  // can change while connected. Any other caller reads them exactly as before.
  const session = checkedInPass(player) ? sessionIdentity(player) : undefined;
  const rec = getRecord(session ? session.id : passValue(player, "id", () => player.id));
  const name = session ? session.name : passValue(player, "name", () => player.name);
  if (rec.available && rec.name !== name) {
    rec.name = name;
    rec.dirty = true;
  }
  return rec;
}

/** True if a record exists on disk or in memory. */
export function hasRecord(id) {
  return cache.has(id) || world.getDynamicProperty(PREFIX + id) !== undefined;
}

export function saveRecord(rec) {
  if (!rec.dirty || ephemeral.has(rec) || !rec.available) return;
  try {
    writeRaw(rec.id, JSON.stringify(rec.toJSON()));
    rec.dirty = false;
  } catch (e) {
    log.error(`Could not save progress for ${rec.name || rec.id}: ${e}`);
  }
}

export function flushAll() {
  for (const rec of cache.values()) saveRecord(rec);
}

/** Saves and drops a record from memory (player left). */
export function evict(id) {
  const rec = cache.get(id);
  if (!rec) return;
  saveRecord(rec);
  cache.delete(id);
}

/** Deletes a player's stored progress entirely. */
export function deleteRecord(id) {
  cache.delete(id);
  const head = world.getDynamicProperty(PREFIX + id);
  if (typeof head === "string" && head[0] === "#") {
    const count = parseInt(head.slice(1), 10);
    for (let i = 0; i < count; i++) world.setDynamicProperty(`${CHUNK_PREFIX}${id}:${i}`, undefined);
  }
  world.setDynamicProperty(PREFIX + id, undefined);
}

/** Ids of every player with stored progress. */
export function storedPlayerIds() {
  const ids = new Set(cache.keys());
  for (const key of world.getDynamicPropertyIds()) if (key.startsWith(PREFIX)) ids.add(key.slice(PREFIX.length));
  return [...ids];
}

export function startStore() {
  system.runInterval(flushAll, FLUSH_INTERVAL_TICKS);
  world.afterEvents.playerLeave.subscribe(({ playerId }) => evict(playerId));
  system.beforeEvents.shutdown.subscribe(() => {
    try {
      flushAll();
    } catch {
      // Writes may be disallowed this late; the periodic flush keeps loss to a couple of seconds.
    }
  });
}
