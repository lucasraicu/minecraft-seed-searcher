/**
 * Triggers used by the Bedrock achievements tab (and available to plugins).
 *
 *  inventory_opened {}                       moved an item in the main inventory (Bedrock can't see the screen open)
 *  playtime { minutes }                      time played in this world
 *  ride_distance { vehicle, distance }       rode a vehicle this far from where the ride started
 *  slime_bounce { height }                   bounced this high off a slime block
 *  container_filled { block, item, amount }  a container holds this many of an item (checked when opened/closed)
 *  furnace { fuel?, taken? }                 a furnace the player has open burns `fuel` / the player takes `taken` out
 *  vehicle_hurt { vehicle, cause? }          the player's mount takes damage
 *  ate_while_starving { item? }              ate something with an empty hunger bar
 *  cauldron_dye { item }                     dyed a leather item in a cauldron
 *  entity_event { entity?, event, radius? }  a data-driven entity event (players get their own; others credit the nearest player)
 *  loom_pattern { pattern }                  used a banner pattern item at a loom
 *  trade_emeralds { amount, gainedOnly? }    emeralds earned (and spent) trading
 *  grindstone_xp {}                          gained experience from a grindstone
 *  rang_bell_after_attack {}                 rang a bell shortly after a villager was hurt nearby
 *  explored_map_structure { structures }     entered one of these structures holding a map
 *  map_wall {}                               built a 3x3 wall of maps in item frames
 *  poisoned_witch {}                         poisoned a witch with a thrown potion
 *  pearl_distance { distance }               ender pearl teleport of this length
 *  piston_inception {}                       pushed a sticky piston with a piston, then pulled with it
 *  underwater_time { seconds }               head underwater this long without surfacing
 *  kelp_only_diet { days }                   ate nothing but dried kelp for this many days
 *  opened_container_with { block?, item, beach? }  opened a container holding an item; beach: in a beach or ocean biome (buried treasure)
 *  riptide {}                                launched yourself with a riptide trident
 *  activated_conduit {}                      got Conduit Power right after building a conduit frame
 *  llama_caravan { count }                   leading a caravan of this many llamas
 *  equipment { Head?, Chest?, Legs?, Feet? } wearing these items at once
 *  lit_nether_portal {}                      lit a nether portal
 */
import { system, world, BlockVolume, EquipmentSlot } from "@minecraft/server";
import { registerTrigger, refs, pending, hit } from "../../../core/triggers/index.js";
import { onAfter, onBefore } from "../../../core/events.js";
import { everyPlayer } from "../../../core/players.js";
import { recordOf } from "../../../core/store.js";
import { matcher } from "../../../core/match.js";
import { vehicleOf, playerItems } from "../../../core/triggers/builtin.js";
import { inStructure } from "./structure.js";
import { onContainerOpen, onContainerClose } from "../../../core/containers.js";

const isPlayer = (e) => {
  try {
    return e?.typeId === "minecraft:player";
  } catch {
    return false;
  }
};
const playerById = (id) => world.getAllPlayers().find((p) => p.id === id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function award(player, type, accept = () => true) {
  let any = false;
  for (const ref of pending(player, refs(type))) if (accept(ref)) any = hit(player, ref) || any;
  return any;
}
const wants = (player, type) => pending(player, refs(type)).length > 0;

function equipped(player, slot) {
  try {
    return player.getComponent("minecraft:equippable")?.getEquipment(slot);
  } catch {
    return undefined;
  }
}

function hasEffect(player, id) {
  try {
    return !!player.getEffect(id);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
registerTrigger("inventory_opened", {
  start() {
    onAfter("playerInventoryItemChange", (ev) => {
      // Slots 0-8 are the hotbar; changes elsewhere mean the inventory screen is open.
      if (ev.slot >= 9) award(ev.player, "inventory_opened");
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("playtime", {
  start() {
    everyPlayer("playtime", 1200, (player) => {
      if (!wants(player, "playtime")) return;
      const minutes = recordOf(player).addState("playtime", 1);
      award(player, "playtime", (ref) => minutes >= (Number(ref.def.minutes) || 0));
    });
  },
});

// ---------------------------------------------------------------------------
/** player id -> { x, z, vehicle } where the current ride started */
const rides = new Map();

registerTrigger("ride_distance", {
  start() {
    everyPlayer("ride_distance", 20, (player) => {
      const todo = pending(player, refs("ride_distance"));
      if (!todo.length) return;
      const vehicle = vehicleOf(player);
      if (!vehicle) {
        rides.delete(player.id);
        return;
      }
      let r = rides.get(player.id);
      if (!r || r.vehicle !== vehicle.id) rides.set(player.id, (r = { x: player.location.x, z: player.location.z, vehicle: vehicle.id }));
      const d = Math.hypot(player.location.x - r.x, player.location.z - r.z);
      for (const ref of todo) if (matcher(ref.def.vehicle)(vehicle.typeId, vehicle) && d >= (Number(ref.def.distance) || 0)) hit(player, ref);
    });
  },
});

// ---------------------------------------------------------------------------
// slime_bounce (v1's tuned detection: landing on slime, then an upward launch)
const bounces = new Map();
const wasFalling = new Map();
const slimeLanding = new Map();

function slimeBelowY(player, depth) {
  const { x, y, z } = player.location;
  for (let d = 1; d <= depth; d++) {
    try {
      const b = player.dimension.getBlock({ x: Math.floor(x), y: Math.floor(y) - d, z: Math.floor(z) });
      if (b?.typeId === "minecraft:slime") return b.y;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

registerTrigger("slime_bounce", {
  start() {
    everyPlayer("slime_bounce", 2, (player) => {
      if (!wants(player, "slime_bounce")) return;
      const v = player.getVelocity();
      const y = player.location.y;
      const id = player.id;
      let t = bounces.get(id);
      const prevFalling = wasFalling.get(id) ?? false;
      wasFalling.set(id, player.isFalling);
      if (!t && prevFalling && player.isOnGround) {
        const s = slimeBelowY(player, 2);
        if (s !== undefined) slimeLanding.set(id, s);
        else slimeLanding.delete(id);
      }
      if (v.y > 0.5) {
        if (!t) {
          const s = slimeLanding.get(id) ?? slimeBelowY(player, 5);
          if (s !== undefined) bounces.set(id, { startY: s + 1, maxY: y, falling: false, tick: system.currentTick });
        } else t.maxY = Math.max(t.maxY, y);
      } else if (t) {
        t.maxY = Math.max(t.maxY, y);
        if (v.y < -0.1 && !t.falling) {
          t.falling = true;
          const height = t.maxY - t.startY;
          if (award(player, "slime_bounce", (ref) => height >= (Number(ref.def.height) || 30))) {
            bounces.delete(id);
            slimeLanding.delete(id);
            return;
          }
        }
        if (player.isOnGround || system.currentTick - t.tick > 300) {
          bounces.delete(id);
          slimeLanding.delete(id);
        }
      }
    });
  },
});

// ---------------------------------------------------------------------------
function containerOf(block) {
  try {
    return block.getComponent("minecraft:inventory")?.container;
  } catch {
    return undefined;
  }
}

function countInContainer(container, m) {
  let n = 0;
  for (let i = 0; i < container.size; i++) {
    const it = container.getItem(i);
    if (it && m(it.typeId, it)) n += it.amount;
  }
  return n;
}

registerTrigger("container_filled", {
  start() {
    const check = (player, block) => {
      const c = containerOf(block);
      if (!c) return;
      award(player, "container_filled", (ref) => (!ref.def.block || matcher(ref.def.block)(block.typeId)) && countInContainer(c, matcher(ref.def.item)) >= (Number(ref.def.amount) || 1));
    };
    onContainerOpen(check);
    onContainerClose(check);
  },
});

/**
 * Buried treasure is only in beaches (and the ocean at their edge), which rules out
 * players' storage chests almost everywhere. Not the blocks around it: someone
 * digging blindly for it may have cleared most of them by the time they find it.
 */
const BEACH_BIOMES = ["beach", "ocean"];

function onBeach(block) {
  try {
    const biome = block.dimension.getBiome(block.location)?.id ?? "";
    return BEACH_BIOMES.some((b) => biome.includes(b));
  } catch {
    return false;
  }
}

registerTrigger("opened_container_with", {
  start() {
    onContainerOpen((player, block, typeId) => {
      const c = containerOf(block);
      if (!c) return;
      let beach;
      award(player, "opened_container_with", (ref) => (!ref.def.block || matcher(ref.def.block)(typeId)) && countInContainer(c, matcher(ref.def.item)) > 0 && (!ref.def.beach || (beach ??= onBeach(block))));
    });
  },
});

// ---------------------------------------------------------------------------
// furnace: watch the furnace a player has open (input 0, fuel 1, output 2).
const FURNACES = new Set(["minecraft:furnace", "minecraft:lit_furnace", "minecraft:blast_furnace", "minecraft:lit_blast_furnace", "minecraft:smoker", "minecraft:lit_smoker"]);
/** player id -> { block, output: typeId of the output slot at last look } */
const furnaces = new Map();

function lookAtFurnace(player, session) {
  const c = containerOf(session.block);
  if (!c) return;
  const fuel = c.getItem(1);
  const output = c.getItem(2);
  session.lastOutput = output?.typeId;
  session.lastOutputAmount = output?.amount ?? 0;
  award(player, "furnace", (ref) => {
    if (!ref.def.fuel) return false;
    const fm = matcher(ref.def.fuel);
    // A lava bucket in the fuel slot burns and leaves an empty bucket behind.
    const fuelId = fuel?.typeId;
    const burning = session.block.typeId.startsWith("minecraft:lit_");
    if (!(fm(fuelId) || (fuelId === "minecraft:bucket" && fm("minecraft:lava_bucket") && burning))) return false;
    return !ref.def.output || matcher(ref.def.output)(output?.typeId);
  });
}

registerTrigger("furnace", {
  start() {
    onContainerOpen((player, block, typeId) => {
      if (!FURNACES.has(typeId)) return;
      const session = { block, lastOutput: undefined, lastOutputAmount: 0 };
      furnaces.set(player.id, session);
      lookAtFurnace(player, session);
    });
    onContainerClose((player) => system.runTimeout(() => furnaces.delete(player.id), 2));
    everyPlayer("furnace", 5, (player) => {
      const session = furnaces.get(player.id);
      if (!session) return;
      // The block reference goes stale when a furnace lights/unlights (it changes type).
      try {
        session.block = session.block.dimension.getBlock(session.block.location) ?? session.block;
      } catch {
        furnaces.delete(player.id);
        return;
      }
      lookAtFurnace(player, session);
    }, { when: () => furnaces.size > 0 }); // no open furnace: every call would return at once
    onAfter("playerInventoryItemChange", (ev) => {
      const session = furnaces.get(ev.player.id);
      const item = ev.itemStack;
      if (!session || !item || item.typeId !== session.lastOutput) return;
      // The player took what was in the output slot.
      award(ev.player, "furnace", (ref) => !!ref.def.taken && matcher(ref.def.taken)(item.typeId));
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("vehicle_hurt", {
  start() {
    onAfter("entityHurt", (ev) => {
      const mount = ev.hurtEntity;
      let riders;
      try {
        riders = mount.getComponent("minecraft:rideable")?.getRiders();
      } catch {
        return;
      }
      if (!riders?.length) return;
      for (const rider of riders) {
        if (!isPlayer(rider)) continue;
        award(rider, "vehicle_hurt", (ref) => matcher(ref.def.vehicle)(mount.typeId, mount) && (!ref.def.cause || ref.def.cause === ev.damageSource.cause));
      }
    });
  },
});

// ---------------------------------------------------------------------------
const startedEating = new Map();

registerTrigger("ate_while_starving", {
  start() {
    onAfter("itemStartUse", (ev) => {
      if (!isPlayer(ev.source)) return;
      let hunger = 20;
      try {
        hunger = ev.source.getComponent("minecraft:player.hunger")?.currentValue ?? 20;
      } catch {
        // Keep "full".
      }
      startedEating.set(ev.source.id, { hunger, item: ev.itemStack?.typeId, tick: system.currentTick });
    });
    onAfter("itemCompleteUse", (ev) => {
      if (!isPlayer(ev.source) || !ev.itemStack) return;
      const s = startedEating.get(ev.source.id);
      startedEating.delete(ev.source.id);
      if (!s || s.item !== ev.itemStack.typeId || s.hunger > 0) return;
      award(ev.source, "ate_while_starving", (ref) => !ref.def.item || matcher(ref.def.item)(ev.itemStack.typeId));
    });
    onAfter("itemStopUse", (ev) => {
      if (isPlayer(ev.source)) startedEating.delete(ev.source.id);
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("cauldron_dye", {
  start() {
    onBefore("playerInteractWithBlock", (ev) => {
      if (ev.block.typeId !== "minecraft:cauldron" || !ev.itemStack) return;
      let level;
      try {
        level = ev.block.permutation.getState("fill_level");
      } catch {
        return;
      }
      if (!level) return;
      const player = ev.player;
      const item = ev.itemStack.typeId;
      system.run(() => player.isValid && award(player, "cauldron_dye", (ref) => matcher(ref.def.item)(item)));
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("entity_event", {
  start() {
    onAfter("dataDrivenEntityTrigger", (ev) => {
      const id = ev.eventId;
      const list = refs("entity_event").filter((r) => r.def.event === id || `minecraft:${r.def.event}` === id);
      if (!list.length) return;
      const entity = ev.entity;
      let typeId;
      try {
        typeId = entity.typeId;
      } catch {
        return;
      }
      for (const ref of list) {
        if (ref.def.entity && !matcher(ref.def.entity)(typeId, entity)) continue;
        let player;
        if (typeId === "minecraft:player") player = entity;
        else {
          try {
            player = entity.dimension.getPlayers({ location: entity.location, maxDistance: Number(ref.def.radius) || 16, closest: 1 })[0];
          } catch {
            player = undefined;
          }
        }
        if (player) for (const r of pending(player, [ref])) hit(player, r);
      }
    });
  },
});

// ---------------------------------------------------------------------------
/** player id -> counts when a loom was opened */
const looms = new Map();

registerTrigger("loom_pattern", {
  start() {
    const count = (player, test) => playerItems(player).reduce((n, it) => n + (test(it.typeId) ? it.amount : 0), 0);
    onAfter("playerInteractWithBlock", (ev) => {
      if (ev.block.typeId !== "minecraft:loom") return;
      looms.set(ev.player.id, { tick: system.currentTick, patterns: new Map() });
      for (const ref of refs("loom_pattern")) {
        const id = `minecraft:${String(ref.def.pattern).replace(/^minecraft:/, "")}`;
        looms.get(ev.player.id).patterns.set(id, count(ev.player, (t) => t === id));
      }
    });
    onAfter("playerInventoryItemChange", (ev) => {
      const s = looms.get(ev.player.id);
      if (!s) return;
      if (system.currentTick - s.tick > 20 * 60) {
        looms.delete(ev.player.id);
        return;
      }
      if (!ev.itemStack || !/banner$/.test(ev.itemStack.typeId)) return;
      award(ev.player, "loom_pattern", (ref) => {
        const id = `minecraft:${String(ref.def.pattern).replace(/^minecraft:/, "")}`;
        // Pattern items aren't used up in Bedrock looms, so a banner made while holding one counts.
        return (s.patterns.get(id) ?? 0) > 0 || count(ev.player, (t) => t === id) > 0;
      });
    });
  },
});

// ---------------------------------------------------------------------------
const TRADERS = new Set(["minecraft:villager", "minecraft:villager_v2", "minecraft:wandering_trader"]);
/** player id -> { tick, high, low } emerald counts during a trading session */
const emeraldSessions = new Map();
const emeraldCount = (player) => playerItems(player).reduce((n, it) => n + (it.typeId === "minecraft:emerald" ? it.amount : 0), 0);

registerTrigger("trade_emeralds", {
  start() {
    onAfter("playerInteractWithEntity", (ev) => {
      if (!TRADERS.has(ev.target.typeId)) return;
      const n = emeraldCount(ev.player);
      emeraldSessions.set(ev.player.id, { tick: system.currentTick, high: n, low: n });
    });
    onAfter("playerInventoryItemChange", (ev) => {
      const s = emeraldSessions.get(ev.player.id);
      if (!s) return;
      if (system.currentTick - s.tick > 20 * 60) {
        emeraldSessions.delete(ev.player.id);
        return;
      }
      const n = emeraldCount(ev.player);
      const rec = recordOf(ev.player);
      let gained = 0;
      let spent = 0;
      if (n > s.high) {
        gained = n - s.high;
        s.high = n;
      }
      if (n < s.low) {
        spent = s.low - n;
        s.low = n;
      }
      if (!gained && !spent) return;
      const totalGained = rec.addState("emeralds_gained", gained);
      const totalTraded = rec.addState("emeralds_traded", gained + spent);
      award(ev.player, "trade_emeralds", (ref) => (ref.def.gainedOnly ? totalGained : totalTraded) >= (Number(ref.def.amount) || 1));
    });
  },
});

// ---------------------------------------------------------------------------
/** player id -> { tick, xp } when a grindstone was opened */
const grindstones = new Map();

registerTrigger("grindstone_xp", {
  start() {
    onAfter("playerInteractWithBlock", (ev) => {
      if (ev.block.typeId === "minecraft:grindstone") grindstones.set(ev.player.id, { tick: system.currentTick, xp: ev.player.getTotalXp() });
    });
    everyPlayer("grindstone_xp", 5, (player) => {
      const s = grindstones.get(player.id);
      if (!s) return;
      if (system.currentTick - s.tick > 20 * 60) {
        grindstones.delete(player.id);
        return;
      }
      if (player.getTotalXp() > s.xp && award(player, "grindstone_xp")) grindstones.delete(player.id);
    }, { when: () => grindstones.size > 0 }); // no grindstone session: every call would return at once
  },
});

// ---------------------------------------------------------------------------
/** recent villager injuries: { location, dimension, tick } */
const villagerHurts = [];

registerTrigger("rang_bell_after_attack", {
  start() {
    onAfter("entityHurt", (ev) => {
      const v = ev.hurtEntity;
      try {
        if (v.typeId !== "minecraft:villager_v2" && v.typeId !== "minecraft:villager") return;
        villagerHurts.push({ location: v.location, dimension: v.dimension.id, tick: system.currentTick });
      } catch {
        return;
      }
      while (villagerHurts.length > 16) villagerHurts.shift();
    });
    onAfter("playerInteractWithBlock", (ev) => {
      if (ev.block.typeId !== "minecraft:bell") return;
      const now = system.currentTick;
      const near = villagerHurts.some((h) => h.dimension === ev.player.dimension.id && now - h.tick <= 200 && dist(h.location, ev.block.location) <= 50);
      if (near) award(ev.player, "rang_bell_after_attack");
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("explored_map_structure", {
  start() {
    everyPlayer("explored_map_structure", 60, (player) => {
      const todo = pending(player, refs("explored_map_structure"));
      if (!todo.length) return;
      const maps = [EquipmentSlot.Mainhand, EquipmentSlot.Offhand].some((s) => equipped(player, s)?.typeId === "minecraft:filled_map");
      if (!maps) return;
      for (const ref of todo) {
        const inside = (ref.def.structures ?? []).some((s) => inStructure(player, s));
        if (inside) hit(player, ref);
      }
    });
  },
});

// ---------------------------------------------------------------------------
const FRAMES = ["minecraft:frame", "minecraft:glow_frame"];

function mapWallNear(dimension, center) {
  const v = new BlockVolume({ x: center.x - 3, y: center.y - 3, z: center.z - 3 }, { x: center.x + 3, y: center.y + 3, z: center.z + 3 });
  const withMaps = new Set();
  for (const loc of dimension.getBlocks(v, { includeTypes: FRAMES }, false).getBlockLocationIterator()) {
    try {
      if (dimension.getBlock(loc)?.permutation.getState("item_frame_map_bit")) withMaps.add(`${loc.x},${loc.y},${loc.z}`);
    } catch {
      // Unloaded.
    }
  }
  if (withMaps.size < 9) return false;
  const axes = [
    [[1, 0, 0], [0, 1, 0]],
    [[0, 0, 1], [0, 1, 0]],
    [[1, 0, 0], [0, 0, 1]],
  ];
  for (const key of withMaps) {
    const [x, y, z] = key.split(",").map(Number);
    for (const [a, b] of axes) {
      let all = true;
      for (let i = 0; i < 3 && all; i++) {
        for (let j = 0; j < 3 && all; j++) {
          if (!withMaps.has(`${x + a[0] * i + b[0] * j},${y + a[1] * i + b[1] * j},${z + a[2] * i + b[2] * j}`)) all = false;
        }
      }
      if (all) return true;
    }
  }
  return false;
}

registerTrigger("map_wall", {
  start() {
    onAfter("playerInteractWithBlock", (ev) => {
      if (!FRAMES.includes(ev.block.typeId) || !wants(ev.player, "map_wall")) return;
      const { player, block } = ev;
      const center = { ...block.location };
      system.runTimeout(() => {
        try {
          if (player.isValid && mapWallNear(block.dimension, center)) award(player, "map_wall");
        } catch {
          // Unloaded.
        }
      }, 5);
    });
  },
});

// ---------------------------------------------------------------------------
/** recent splash/lingering potions thrown by players */
const potions = [];

registerTrigger("poisoned_witch", {
  start() {
    onAfter("entitySpawn", (ev) => {
      const e = ev.entity;
      let id;
      try {
        id = e.typeId;
      } catch {
        return;
      }
      if (id !== "minecraft:splash_potion" && id !== "minecraft:lingering_potion") return;
      system.run(() => {
        if (!e.isValid) return;
        const owner = e.getComponent("minecraft:projectile")?.owner;
        if (!isPlayer(owner)) return;
        potions.push({ playerId: owner.id, entity: e, dimension: e.dimension.id, tick: system.currentTick, location: e.location });
        while (potions.length > 32) potions.shift();
      });
    });
    // The tracker ignores its player argument and every call in a tick records the same positions,
    // so it runs once per due tick (still only while a player is online).
    everyPlayer("poisoned_witch_track", 2, () => {
      for (const p of potions) if (p.entity.isValid) p.location = p.entity.location;
    }, { shared: true, when: () => potions.length > 0 });
    onAfter("effectAdd", (ev) => {
      const witch = ev.entity;
      try {
        if (witch.typeId !== "minecraft:witch") return;
        const effect = ev.effect.typeId;
        if (effect !== "poison" && effect !== "minecraft:poison") return;
      } catch {
        return;
      }
      const now = system.currentTick;
      let best;
      for (const p of potions) {
        if (now - p.tick > 200 || p.dimension !== witch.dimension.id) continue;
        const d = dist(p.location, witch.location);
        if (d < 8 && (!best || d < best.d)) best = { p, d };
      }
      const player = best && playerById(best.p.playerId);
      if (player) award(player, "poisoned_witch");
    });
  },
});

// ---------------------------------------------------------------------------
/** player id -> where the last ender pearl was thrown from */
const pearls = new Map();

registerTrigger("pearl_distance", {
  start() {
    onAfter("itemUse", (ev) => {
      if (isPlayer(ev.source) && ev.itemStack?.typeId === "minecraft:ender_pearl") {
        pearls.set(ev.source.id, { location: { ...ev.source.location }, dimension: ev.source.dimension.id, tick: system.currentTick });
      }
    });
    const landed = (ev) => {
      if (ev.projectile?.typeId !== "minecraft:ender_pearl" || !isPlayer(ev.source)) return;
      const t = pearls.get(ev.source.id);
      pearls.delete(ev.source.id);
      if (!t || t.dimension !== ev.dimension.id || system.currentTick - t.tick > 600) return;
      const d = dist(t.location, ev.location);
      award(ev.source, "pearl_distance", (ref) => d >= (Number(ref.def.distance) || 100));
    };
    onAfter("projectileHitBlock", landed);
    onAfter("projectileHitEntity", landed);
  },
});

// ---------------------------------------------------------------------------
const pushedSticky = new Map();
const FACING = { 0: [0, -1, 0], 1: [0, 1, 0], 2: [0, 0, 1], 3: [0, 0, -1], 4: [1, 0, 0], 5: [-1, 0, 0] };
const key = (l, dim) => `${Math.floor(l.x)},${Math.floor(l.y)},${Math.floor(l.z)},${dim}`;

registerTrigger("piston_inception", {
  start() {
    onAfter("pistonActivate", (ev) => {
      const block = ev.block;
      const dim = ev.dimension;
      const loc = { ...block.location };
      let facing;
      try {
        facing = FACING[block.permutation.getState("facing_direction")] ?? [0, 0, 1];
      } catch {
        facing = [0, 0, 1];
      }
      if (ev.isExpanding && block.typeId === "minecraft:piston") {
        system.runTimeout(() => {
          const to = { x: loc.x + facing[0] * 2, y: loc.y + facing[1] * 2, z: loc.z + facing[2] * 2 };
          try {
            if (dim.getBlock(to)?.typeId !== "minecraft:sticky_piston") return;
          } catch {
            return;
          }
          const player = dim.getPlayers({ location: loc, maxDistance: 16, closest: 1 })[0];
          if (player) pushedSticky.set(key(to, dim.id), { playerId: player.id, tick: system.currentTick });
        }, 5);
      } else if (!ev.isExpanding && block.typeId === "minecraft:sticky_piston") {
        const t = pushedSticky.get(key(loc, dim.id));
        if (!t) return;
        pushedSticky.delete(key(loc, dim.id));
        if (system.currentTick - t.tick > 600 || !ev.piston.getAttachedBlocksLocations().length) return;
        const player = playerById(t.playerId);
        if (player) award(player, "piston_inception");
      }
    });
  },
});

// ---------------------------------------------------------------------------
const WATERY = new Set(["minecraft:water", "minecraft:flowing_water", "minecraft:seagrass", "minecraft:tall_seagrass", "minecraft:kelp", "minecraft:sea_pickle", "minecraft:bubble_column"]);
/** player id -> tick their head went underwater */
const submerged = new Map();

function headUnderwater(player) {
  try {
    const b = player.dimension.getBlock(player.getHeadLocation());
    return !!b && (WATERY.has(b.typeId) || b.isWaterlogged);
  } catch {
    return false;
  }
}

registerTrigger("underwater_time", {
  start() {
    everyPlayer("underwater_time", 20, (player) => {
      if (!wants(player, "underwater_time")) return;
      if (!headUnderwater(player)) {
        submerged.delete(player.id);
        return;
      }
      if (!submerged.has(player.id)) submerged.set(player.id, system.currentTick);
      const seconds = (system.currentTick - submerged.get(player.id)) / 20;
      award(player, "underwater_time", (ref) => seconds >= (Number(ref.def.seconds) || 120));
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("kelp_only_diet", {
  start() {
    onAfter("itemCompleteUse", (ev) => {
      if (!isPlayer(ev.source) || !ev.itemStack) return;
      const rec = recordOf(ev.source);
      const item = ev.itemStack.typeId;
      if (item === "minecraft:dried_kelp") {
        if (rec.getState("kelp_diet") === undefined) rec.setState("kelp_diet", 0);
      } else {
        try {
          if (!ev.itemStack.getComponent("minecraft:food")) return;
        } catch {
          return;
        }
        rec.setState("kelp_diet", undefined);
      }
    });
    // Count diet time while online (game days are 24000 ticks).
    everyPlayer("kelp_only_diet", 200, (player) => {
      const rec = recordOf(player);
      if (rec.getState("kelp_diet") === undefined || !wants(player, "kelp_only_diet")) return;
      const ticks = rec.addState("kelp_diet", 200);
      award(player, "kelp_only_diet", (ref) => ticks >= (Number(ref.def.days) || 3) * 24000);
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("riptide", {
  start() {
    onAfter("itemReleaseUse", (ev) => {
      const player = ev.source;
      if (!isPlayer(player) || ev.itemStack?.typeId !== "minecraft:trident") return;
      try {
        if (!ev.itemStack.getComponent("minecraft:enchantable")?.hasEnchantment("riptide")) return;
      } catch {
        return;
      }
      // Riptide only works in water or rain, and launches the player: look for the launch.
      system.runTimeout(() => {
        if (!player.isValid) return;
        const v = player.getVelocity();
        if (Math.hypot(v.x, v.y, v.z) > 1) award(player, "riptide");
      }, 2);
    });
  },
});

// ---------------------------------------------------------------------------
const CONDUIT_FRAME = new Set(["minecraft:prismarine", "minecraft:dark_prismarine", "minecraft:prismarine_bricks", "minecraft:sea_lantern", "minecraft:conduit"]);
const building = new Map();

registerTrigger("activated_conduit", {
  start() {
    onAfter("playerPlaceBlock", (ev) => {
      if (CONDUIT_FRAME.has(ev.block.typeId)) building.set(ev.player.id, system.currentTick);
    });
    onAfter("effectAdd", (ev) => {
      const player = ev.entity;
      if (!isPlayer(player)) return;
      const t = building.get(player.id);
      if (t === undefined || system.currentTick - t > 100) return;
      const id = ev.effect.typeId;
      if (id === "conduit_power" || id === "minecraft:conduit_power") {
        building.delete(player.id);
        award(player, "activated_conduit");
      }
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("llama_caravan", {
  start() {
    everyPlayer("llama_caravan", 20, (player) => {
      const todo = pending(player, refs("llama_caravan"));
      if (!todo.length) return;
      let leading;
      try {
        leading = player.dimension.getEntities({ location: player.location, maxDistance: 12, families: ["llama"] }).filter((l) => l.getComponent("minecraft:leashable")?.leashHolder?.id === player.id);
      } catch {
        return;
      }
      if (!leading.length) return;
      // A caravan is the led llama plus the llamas following it in a chain.
      const caravan = player.dimension.getEntities({ location: leading[0].location, maxDistance: 20, families: ["llama"] }).length;
      for (const ref of todo) if (caravan >= (Number(ref.def.count) || 5)) hit(player, ref);
    });
  },
});

// ---------------------------------------------------------------------------
const ARMOR_SLOTS = { Head: EquipmentSlot.Head, Chest: EquipmentSlot.Chest, Legs: EquipmentSlot.Legs, Feet: EquipmentSlot.Feet };

function checkEquipment(player) {
  award(player, "equipment", (ref) => Object.entries(ARMOR_SLOTS).every(([k, slot]) => !ref.def[k] || matcher(ref.def[k])(equipped(player, slot)?.typeId)));
}

registerTrigger("equipment", {
  start() {
    everyPlayer("equipment", 20, (player) => {
      if (wants(player, "equipment")) checkEquipment(player);
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("lit_nether_portal", {
  start() {
    onAfter("playerInteractWithBlock", (ev) => {
      const item = ev.beforeItemStack?.typeId;
      if (item !== "minecraft:flint_and_steel" && item !== "minecraft:fire_charge") return;
      if (ev.block.typeId !== "minecraft:obsidian" || !wants(ev.player, "lit_nether_portal")) return;
      const { player, block } = ev;
      system.runTimeout(() => {
        try {
          const l = block.location;
          const v = new BlockVolume({ x: l.x - 2, y: l.y - 1, z: l.z - 2 }, { x: l.x + 2, y: l.y + 3, z: l.z + 2 });
          if (player.isValid && block.dimension.containsBlock(v, { includeTypes: ["minecraft:portal"] }, false)) award(player, "lit_nether_portal");
        } catch {
          // Unloaded.
        }
      }, 2);
    });
  },
});

onAfter("playerLeave", ({ playerId }) => {
  for (const m of [rides, bounces, wasFalling, slimeLanding, furnaces, startedEating, looms, emeraldSessions, grindstones, pearls, submerged, building]) m.delete(playerId);
});

