/**
 * Scriptevent bridge: lets addons in their own behaviour pack add content and
 * report progress without importing this pack's scripts.
 *
 * Incoming (send with system.sendScriptEvent, or /scriptevent as a player):
 *   ba:register  {"plugin": "ns", "tabs": [...], "advancements": [...], "english": {...}}
 *                 Definitions are JSON (no functions). Payloads over the 2048
 *                 character limit are split by the client helper into chunks
 *                 "~<key>:<i>/<n>:<part>" that are joined here.
 *   ba:award     {"player": "<name or id>", "id": "<advancement>", "criterion": "<name>"}
 *   ba:grant     {"player": ..., "id": ...}         (or plain "<id>" when run as a player)
 *   ba:revoke    {"player": ..., "id": ...}
 *   ba:event     {"player": ..., "event": "<name>", "data": ..., "amount": 1}
 *   ba:open      {"player": ..., "tab": "<tab id>"}
 *   ba:remove    {"id": "<advancement>"}
 *
 * Outgoing:
 *   ba:ready     sent once the world has loaded; re-send your ba:register on it
 *   ba:completed {"player", "playerId", "id", "tab", "frame"} on every completion
 */
import { system, world } from "@minecraft/server";
import { onScriptEvent } from "../core/events.js";
import { defineTab, defineAdvancement, removeAdvancement, withPlugin } from "../core/registry.js";
import { awardCriterion, grant, revoke, onComplete } from "../core/progress.js";
import { emitEvent } from "../core/triggers/builtin.js";
import { addEnglish } from "../features/discord.js";
import { openScreen } from "../ui/screen.js";
import { log, guard } from "../core/log.js";

/** key -> { parts: string[], got: number, tick } for chunked messages */
const chunks = new Map();

/** Joins chunked payloads; returns the full text once every part has arrived. */
function assemble(message) {
  const m = /^~([^:]{1,64}):(\d+)\/(\d+):([\s\S]*)$/.exec(message);
  if (!m) return message;
  const [, key, i, n, part] = m;
  const total = Math.min(Number(n), 512);
  let c = chunks.get(key);
  if (!c || c.parts.length !== total) chunks.set(key, (c = { parts: new Array(total), got: 0, tick: system.currentTick }));
  if (c.parts[Number(i)] === undefined) c.got++;
  c.parts[Number(i)] = part;
  if (c.got < total) return undefined;
  chunks.delete(key);
  return c.parts.join("");
}

function parse(ev) {
  const text = assemble(ev.message.trim());
  if (text === undefined) return undefined;
  if (!text.startsWith("{")) return { id: text };
  try {
    return JSON.parse(text);
  } catch (e) {
    log.warn(`${ev.id}: invalid JSON (${e})`);
    return undefined;
  }
}

/** The player a message is about: "player" (name or id), else whoever ran the command. */
function targetOf(msg, ev) {
  if (msg.player !== undefined) {
    const who = String(msg.player);
    return world.getAllPlayers().find((p) => p.id === who || p.name === who);
  }
  const src = ev.sourceEntity;
  return src?.typeId === "minecraft:player" ? src : undefined;
}

/**
 * Registers a JSON definitions payload ({ plugin, tabs, advancements, english }).
 * Shared by ba:register and data-only definition items (api/itemDefinitions.js).
 * @param {string} source where the payload came from, for log messages
 * @returns {boolean} whether it was accepted
 */
export function registerDefinitions(msg, source = "ba:register") {
  const ns = String(msg.plugin ?? "").trim();
  if (!/^[a-z0-9_.-]+$/.test(ns)) {
    log.warn(`${source} needs "plugin": a lowercase namespace (got "${ns}")`);
    return false;
  }
  // msg.source (sent by baClient.js) tells packs sharing a namespace apart in clash warnings.
  const who = msg.source ? `${String(msg.source)} (${source})` : source === "ba:register" ? `${source} ${ns}` : source;
  withPlugin(ns, () => {
    for (const tab of msg.tabs ?? []) guard(`${source}: tab ${tab?.id}`, () => defineTab(tab));
    for (const adv of msg.advancements ?? []) guard(`${source}: advancement ${adv?.id}`, () => defineAdvancement(adv));
  }, who);
  if (msg.english && typeof msg.english === "object") addEnglish(msg.english);
  log.debug(`${source} ${ns}: ${(msg.tabs ?? []).length} tabs, ${(msg.advancements ?? []).length} advancements`);
  return true;
}

const HANDLERS = {
  "ba:register": (msg) => registerDefinitions(msg),
  "ba:award": (msg, ev) => {
    const p = targetOf(msg, ev);
    if (p) awardCriterion(p, String(msg.id), String(msg.criterion));
  },
  "ba:grant": (msg, ev) => {
    const p = targetOf(msg, ev);
    if (p) grant(p, String(msg.id), "command");
  },
  "ba:revoke": (msg, ev) => {
    const p = targetOf(msg, ev);
    if (p) revoke(p, String(msg.id));
  },
  "ba:event": (msg, ev) => {
    const p = targetOf(msg, ev);
    if (p) emitEvent(p, String(msg.event ?? msg.id), msg.data, Number(msg.amount) || 1);
  },
  "ba:open": (msg, ev) => {
    const p = targetOf(msg, ev);
    if (p) openScreen(p, { tabId: msg.tab ?? msg.id });
  },
  "ba:remove": (msg) => removeAdvancement(String(msg.id)),
};

export function startBridge() {
  for (const [id, handle] of Object.entries(HANDLERS)) {
    onScriptEvent(id, (ev) => {
      const msg = parse(ev);
      if (msg) guard(id, () => handle(msg, ev));
    });
  }
  // Drop chunked messages that never completed.
  system.runInterval(() => {
    for (const [k, c] of chunks) if (system.currentTick - c.tick > 200) chunks.delete(k);
  }, 200);
  onComplete(({ player, record, advancement: adv }) => {
    const payload = { player: player?.name ?? record.name, playerId: record.id, id: adv.id, tab: adv.tab, frame: adv.frame };
    system.run(() => system.sendScriptEvent("ba:completed", JSON.stringify(payload)));
  });
  system.run(() => system.sendScriptEvent("ba:ready", "2"));
}
