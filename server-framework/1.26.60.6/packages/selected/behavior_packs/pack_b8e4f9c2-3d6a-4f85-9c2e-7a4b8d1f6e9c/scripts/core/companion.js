/**
 * The optional Beta Features pack (BedrockAdvancements_Beta_BP, the Beta
 * edition) uses beta Script APIs and reports exact events to this pack over
 * script events. When it loads it says which features it covers on
 * "ba:companion": {"features": ["structures", "crafting"]} (a plain
 * "structures" from older builds works too). Triggers with a stable fallback
 * switch to the exact data for those features.
 */
import { onScriptEvent } from "./events.js";
import { log } from "./log.js";

const features = new Set();
const listeners = [];

/** Whether the Beta Features pack covers `feature` in this world. */
export function companionHas(feature) {
  return features.has(feature);
}

/** Calls fn(feature) when the Beta Features pack starts covering a feature. */
export function onCompanionFeature(fn) {
  listeners.push(fn);
}

function enable(feature) {
  if (!/^[a-z_]+$/.test(feature) || features.has(feature)) return;
  features.add(feature);
  log.debug(`Beta Features: exact ${feature} detection on`);
  for (const fn of listeners) fn(feature);
}

onScriptEvent("ba:companion", (ev) => {
  const text = ev.message.trim();
  if (!text.startsWith("{")) return enable(text);
  try {
    for (const f of JSON.parse(text).features ?? []) enable(String(f));
  } catch {
    log.warn(`ba:companion: invalid message ${text.slice(0, 80)}`);
  }
});
