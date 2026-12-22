/**
 * Java-equivalent triggers used by the end tab (and available to plugins):
 *
 *  - levitation { distance }   rise at least this many blocks while levitating
 */
import { registerTrigger, refs, pending, hit } from "../../../core/triggers/index.js";
import { onAfter } from "../../../core/events.js";
import { everyPlayer } from "../../../core/players.js";

/** player id -> y when levitation started */
const levitating = new Map();

function hasLevitation(player) {
  try {
    return player.getEffects().some((e) => e.typeId === "levitation" || e.typeId === "minecraft:levitation");
  } catch {
    return false;
  }
}

registerTrigger("levitation", {
  start() {
    onAfter("effectAdd", (ev) => {
      const e = ev.entity;
      if (e?.typeId !== "minecraft:player") return;
      const id = ev.effect.typeId;
      if ((id === "levitation" || id === "minecraft:levitation") && !levitating.has(e.id)) levitating.set(e.id, e.location.y);
    });
    everyPlayer("levitation", 10, (player) => {
      const startY = levitating.get(player.id);
      if (startY === undefined) return;
      if (!hasLevitation(player)) {
        levitating.delete(player.id);
        return;
      }
      const risen = player.location.y - startY;
      for (const ref of pending(player, refs("levitation"))) if (risen >= (Number(ref.def.distance) || 50)) hit(player, ref);
    });
  },
});
