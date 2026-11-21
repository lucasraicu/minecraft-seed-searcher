/**
 * BedrockAdvancements public API: the single import for plugins that live in
 * this pack (scripts/plugins/<name>/). Plugins in their own behaviour pack use
 * the scriptevent bridge instead (see api/bridge.js and docs/PLUGINS.md).
 *
 *   import { BA } from "../../api/index.js";
 *
 *   BA.plugin("myplugin", () => {
 *     BA.tab({ id: "main", title: "My Tab", icon: "textures/items/emerald", background: "textures/blocks/gold_block" });
 *     BA.advancement({
 *       id: "first_emerald", tab: "main", title: "Shiny!", description: "Get an emerald",
 *       icon: "textures/items/emerald",
 *       criteria: { emerald: { trigger: "inventory_changed", item: "emerald" } },
 *     });
 *   });
 */
import { defineTab, defineAdvancement, removeAdvancement, withPlugin, getAdvancement, getTab, allAdvancements, enabledTabs } from "../core/registry.js";
import { registerTrigger, refs, pending, hit } from "../core/triggers/index.js";
import { emitEvent, playerItems } from "../core/triggers/builtin.js";
import { awardCriterion, grant, revoke, revokeCriterion, isDone, hasCriterion, onComplete, onCriterion, progressOf } from "../core/progress.js";
import { recordOf, getRecord } from "../core/store.js";
import { getSetting } from "../core/settings.js";
import { onAfter, onBefore } from "../core/events.js";
import { everyPlayer, onlinePlayers } from "../core/players.js";
import { matcher } from "../core/match.js";
import { openScreen } from "../ui/screen.js";
import { showToast } from "../ui/toast.js";
import { addEnglish } from "../features/discord.js";
import { VERSION } from "../version.js";

export const BA = Object.freeze({
  version: VERSION,

  // --- Definitions -------------------------------------------------------
  /** Runs fn with `namespace` as the default namespace for ids defined inside it. */
  plugin: (namespace, fn) => withPlugin(namespace, fn),
  tab: defineTab,
  advancement: defineAdvancement,
  /** Defines many advancements; each inherits `tab` (and other shared fields) from `defaults`. */
  advancements: (defaults, list) => list.map((def) => defineAdvancement({ ...defaults, ...def })),
  remove: removeAdvancement,
  getAdvancement,
  getTab,
  allAdvancements,
  tabs: enabledTabs,

  // --- Progress ----------------------------------------------------------
  /** Completes one criterion (the advancement completes when its requirements are met). */
  award: awardCriterion,
  /** Completes a whole advancement. */
  grant,
  revoke,
  revokeCriterion,
  isDone,
  hasCriterion,
  /** { done, total } requirement groups for a player (or player id). */
  progress: (target, advId) => {
    const adv = getAdvancement(advId);
    const rec = typeof target === "string" ? getRecord(target) : recordOf(target);
    return adv ? progressOf(rec, adv) : { done: 0, total: 0 };
  },
  /** Per-player storage for plugin trigger state: BA.data(player).getState(key) / setState(key, value). */
  data: (player) => recordOf(player),
  /** Fires a custom event for criteria using { trigger: "event", event: name }. */
  emit: emitEvent,

  // --- Hooks -------------------------------------------------------------
  onComplete,
  onCriterion,
  registerTrigger,
  /** Helpers for custom trigger types. */
  triggers: Object.freeze({ refs, pending, hit, matcher, playerItems }),
  events: Object.freeze({ onAfter, onBefore, everyPlayer, onlinePlayers }),

  // --- UI ----------------------------------------------------------------
  open: openScreen,
  toast: showToast,
  setting: getSetting,
  /** English text for your lang keys, used where the game can't translate (Discord). */
  english: addEnglish,
});
