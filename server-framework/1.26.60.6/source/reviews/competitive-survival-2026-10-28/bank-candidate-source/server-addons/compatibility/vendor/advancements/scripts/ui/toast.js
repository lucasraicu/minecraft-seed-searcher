/**
 * Toast notifications in the top-right corner, drawn by the RP's ui/ba_toast.json
 * from a HUD title: "CUSTOMHUD:ba_toast:" + state(3) + category(20) + title(200) + icon(200).
 * The RP keeps the last such title, so other add-ons' titles (JAWA's overlay) don't cut a
 * toast short. Each toast is sent twice: state "[i]" slides it in, "[o]" slides it out; after
 * the last one, "[h]" hides it (the kept "[o]" would otherwise leave it showing wherever the slide
 * ended, which on some phones is still on screen).
 * Each send replaces the other add-ons' titles, so it's announced with a "customhud:busy"
 * scriptevent ("<player id> <ticks>"): add-ons that draw from titles hold theirs for that long,
 * so they don't cut the slide short, then re-send them.
 * Toasts queue per player so several completions show one after another.
 */
import { system, world } from "@minecraft/server";

const TOAST_PREFIX = "CUSTOMHUD:ba_toast:";
// Server readability preference: 10 seconds at 20 ticks/second.
const DURATION_TICKS = 200;
/** Slide in or out (0.5s in ui/ba_toast.json) */
const SLIDE_TICKS = 10;
/** Between toasts, so the slide out finishes */
const GAP_TICKS = SLIDE_TICKS;
/** After the last slide out, with a margin for a client that's behind */
const HIDE_TICKS = SLIDE_TICKS + 5;
const SOUNDS = {
  task: "random.toast_recipe_unlocking_in",
  goal: "random.toast_recipe_unlocking_in",
  challenge: "ui.toast.challenge_complete",
  achievement: "ui.toast.achievement",
};

/**
 * A player's queue exists while their toasts are showing, gaps included (showNext removes it
 * once it's empty), so a toast added mid-gap waits its turn instead of starting a second run.
 * @type {Map<string, { category: string, title: string, icon: string }[]>}
 */
const queues = new Map();

const pad = (s, n) => String(s ?? "").replace(/\$/g, "").slice(0, n).padEnd(n, "$");

function playerById(id) {
  return world.getAllPlayers().find((p) => p.id === id);
}

function announceBusy(playerId, ticks) {
  system.sendScriptEvent("customhud:busy", `${playerId} ${ticks}`);
}

function showNext(playerId) {
  const queue = queues.get(playerId);
  const player = playerById(playerId);
  if (!queue?.length || !player) {
    queues.delete(playerId);
    return;
  }
  const toast = queue[0];
  const fields = `${pad(toast.category, 20)}${pad(toast.title, 200)}${pad(toast.icon, 200)}`;
  player.onScreenDisplay.setTitle(`${TOAST_PREFIX}[i]${fields}`);
  player.playSound(SOUNDS[toast.category] ?? SOUNDS.task);
  announceBusy(playerId, SLIDE_TICKS + 1);
  system.runTimeout(() => {
    const p = playerById(playerId);
    p?.onScreenDisplay.setTitle(`${TOAST_PREFIX}[o]${fields}`, { fadeInDuration: 0, stayDuration: 1, fadeOutDuration: 0 });
    p?.playSound("random.toast_recipe_unlocking_out");
    queue.shift();
    const more = queue.length > 0;
    // With another toast to come, other add-ons wait through its slide in too, else through the hide
    if (p) announceBusy(playerId, (more ? GAP_TICKS + SLIDE_TICKS : HIDE_TICKS) + 1);
    system.runTimeout(() => {
      if (!queue.length) {
        playerById(playerId)?.onScreenDisplay.setTitle(`${TOAST_PREFIX}[h]`, { fadeInDuration: 0, stayDuration: 1, fadeOutDuration: 0 });
      }
      showNext(playerId);
    }, more ? GAP_TICKS : HIDE_TICKS);
  }, DURATION_TICKS);
}

/**
 * Queues a toast.
 * @param {import("@minecraft/server").Player} player
 * @param {"task" | "goal" | "challenge" | "achievement"} category
 * @param {string} title lang key or text
 * @param {string} icon texture path
 */
export function showToast(player, category, title, icon) {
  if (!player?.isValid) return;
  let queue = queues.get(player.id);
  const start = !queue;
  if (!queue) queues.set(player.id, (queue = []));
  queue.push({ category, title, icon });
  // Defer: completions can happen inside read-only before-events.
  if (start) system.run(() => showNext(player.id));
}
