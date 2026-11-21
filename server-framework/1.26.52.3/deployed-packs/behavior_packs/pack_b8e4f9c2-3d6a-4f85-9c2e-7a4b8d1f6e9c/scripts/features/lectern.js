/**
 * Advancement lecterns: put a Book of Advancements on a lectern to show off
 * your progress. Anyone can read it; only the owner can break it. Floating
 * text above it (a TextPrimitive) shows the owner and their progress.
 *
 * Lecterns are stored in the world property "ba2:lecterns" ({ "<dim>|x,y,z": { id, name } }).
 * v1 lecterns ("ba:lectern:x,y,z", no dimension) are imported on load. The text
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
/** Height of the text's centre over the lectern block (a TextPrimitive is centred on its location). */
const TEXT_OFFSET = { above: 2, below: -0.5 };
const DIRECTION ={ north: 0, west: 1, south: 2, east: 3 };

/** @type {Map<string, { id: string, name: string, dim?: string }>} "<dim>|x,y,z" -> owner */
let lecterns = new Map();

const posKey = (l) => `${Math.floor(l.x)},${Math.floor(l.y)},${Math.floor(l.z)}`;
const keyOf = (dimId, l) => `${dimId}|${posKey(l)}`;

function save() {
  world.setDynamicProperty(STORE, JSON.stringify(Object.fromEntries(lecterns)));
}

function load() {
  try {
    lecterns = new Map(Object.entries(JSON.parse(String(world.getDynamicProperty(STORE) ?? "{}"))));
  } catch {
    lecterns = new Map();
  }
  // v1 lecterns didn't record a dimension: keep them under "?" and match any.
  let imported = 0;
  for (const prop of world.getDynamicPropertyIds()) {
    if (!prop.startsWith(V1_PREFIX)) continue;
    try {
      const v1 = JSON.parse(String(world.getDynamicProperty(prop)));
      const key = `?|${prop.slice(V1_PREFIX.length)}`;
      if (v1?.playerId && !lecterns.has(key)) {
        lecterns.set(key, { id: v1.playerId, name: v1.playerName ?? "" });
        imported++;
      }
    } catch {
      // Malformed v1 entry.
    }
    world.setDynamicProperty(prop, undefined);
  }
  if (imported) {
    save();
    log.debug(`Imported ${imported} advancement lectern(s) from v1`);
  }
}

function ownerAt(dimId, location) {
  return lecterns.get(keyOf(dimId, location)) ?? lecterns.get(`?|${posKey(location)}`);
}

function removeOwner(dimId, location) {
  const changed = lecterns.delete(keyOf(dimId, location)) | lecterns.delete(`?|${posKey(location)}`);
  if (changed) save();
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
    shapes = world.primitiveShapesManager.getShapes();
  } catch {
    return;
  }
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

/** Places the book on a vanilla lectern, turning it into an advancement lectern. */
function placeBook(player, block) {
  const dir = DIRECTION[block.permutation.getState("minecraft:cardinal_direction")] ?? 0;
  block.setPermutation(BlockPermutation.resolve(LECTERN, { "ba:direction": dir }));
  lecterns.set(keyOf(block.dimension.id, block.location), { id: player.id, name: player.name });
  save();
  if (getSetting("floatingText")) showText(block.dimension, block.location, { id: player.id, name: player.name });
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (inv && inv.getItem(player.selectedSlotIndex)?.typeId === BOOK) inv.setItem(player.selectedSlotIndex, undefined);
  player.sendMessage({ translate: "ba.lectern.placed" });
}

const reading = new Set();

export function startLecterns() {
  load();

  onBefore("playerInteractWithBlock", (ev) => {
    const { player, block } = ev;
    if (block.typeId === "minecraft:lectern" && ev.itemStack?.typeId === BOOK) {
      ev.cancel = true;
      if (!ev.isFirstEvent) return;
      system.run(() => guard("place lectern book", () => placeBook(player, block)));
      return;
    }
    if (block.typeId !== LECTERN) return;
    ev.cancel = true;
    if (!ev.isFirstEvent || reading.has(player.id)) return;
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
