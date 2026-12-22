import { isMapSurveyor, isGameplayPlayer } from "./map-surveyor.js";
/**
 * Shared event hub. Each world/system event is subscribed natively at most
 * once, then fanned out to every listener with errors isolated per listener.
 */
import { system, world } from "@minecraft/server";
import { guard, log } from "./log.js";

/**
 * An entity gone between the event and the listener reading it (an item merging
 * or being picked up the tick it spawned) is a normal race, not a bug: debug
 * output only. Anything else is logged as an error, as guard() does.
 */
function listen(name, fn, ev) {
  try {
    fn(ev);
  } catch (e) {
    if (/InvalidEntity|has the Entity been removed/i.test(`${e?.name} ${e?.message ?? e}`)) log.debug(`${name} listener: entity gone before it was read`);
    else log.error(`${name} listener: ${e}${e?.stack ? "\n" + e.stack : ""}`);
  }
}

const after = new Map();
const before = new Map();

function hub(map, source, name) {
  let entry = map.get(name);
  if (entry) return entry;
  const signal = source[name];
  if (!signal) throw new Error(`Unknown event ${name}`);
  entry = { listeners: [] };
  signal.subscribe((ev) => {
    // A player who spawned and disconnected in the same tick is already gone.
    if (name === "playerSpawn" && !ev.player?.isValid) return;
    if (name === "playerInventoryItemChange" && !ev?.player?.isValid) return;
    if (name === "playerSpawn" && ev.player.name === "TownMapSurveyor") {
      const player = ev.player, initialSpawn = ev.initialSpawn;
      system.run(() => {
        if (player.isValid && isGameplayPlayer(player))
          for (const fn of entry.listeners) listen(name, fn, {player, initialSpawn});
      });
      return;
    }
    if (isMapSurveyor(ev.player) || isMapSurveyor(ev.source) || isMapSurveyor(ev.entity)) return;
    for (const fn of entry.listeners) listen(name, fn, ev);
  });
  map.set(name, entry);
  return entry;
}

/**
 * Subscribes to world.afterEvents[name].
 * @param {keyof import("@minecraft/server").WorldAfterEvents} name
 * @param {(ev: any) => void} fn
 */
export function onAfter(name, fn) {
  hub(after, world.afterEvents, name).listeners.push(fn);
}

/**
 * Subscribes to world.beforeEvents[name]. Listeners run in read-only mode:
 * defer world changes with system.run().
 * @param {keyof import("@minecraft/server").WorldBeforeEvents} name
 */
export function onBefore(name, fn) {
  hub(before, world.beforeEvents, name).listeners.push(fn);
}

const scriptEvents = new Map();
let scriptEventsHooked = false;

/** Subscribes to /scriptevent messages with the given id. */
export function onScriptEvent(id, fn) {
  if (!scriptEvents.has(id)) scriptEvents.set(id, []);
  scriptEvents.get(id).push(fn);
  if (scriptEventsHooked) return;
  scriptEventsHooked = true;
  system.afterEvents.scriptEventReceive.subscribe((ev) => {
    const list = scriptEvents.get(ev.id);
    if (list) for (const f of list) guard(`scriptevent ${ev.id}`, () => f(ev));
  });
}
