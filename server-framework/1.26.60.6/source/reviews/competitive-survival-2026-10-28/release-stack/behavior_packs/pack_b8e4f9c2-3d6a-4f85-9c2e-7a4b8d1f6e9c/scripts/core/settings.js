/**
 * World settings, changed from the admin menu (/ba:admin). Stored as one JSON
 * dynamic property. v1 settings are carried over the first time 2.0 loads.
 */
import { world } from "@minecraft/server";
import { setDebug } from "./log.js";

const KEY = "ba2:settings";

export const DEFAULTS = Object.freeze({
  /** Progress can be made in Creative mode. */
  creativeProgress: true,
  /**
   * Show the Bedrock Achievements tab and award achievements. Off by default: the
   * tab's 132 buttons make the screen slow to open. Admins switch it on in Settings.
   */
  achievements: false,
  /** Show Java Edition's five advancement tabs and award their advancements. */
  javaAdvancements: true,
  /**
   * The built-in tabs (Java's five and achievements): "auto" shows them unless a loaded pack
   * replaces them (a tab with hideBuiltIn), "show" and "hide" are the admin overruling that.
   */
  builtinTabs: "auto",
  /** Announce completions in chat. */
  announce: true,
  /** Show toast notifications. */
  toasts: true,
  /** Show every advancement instead of Java's "discover as you go" visibility. */
  revealAll: false,
  /** Award the XP rewards of challenges. */
  xpRewards: true,
  /** Post completions to Discord through BedrockRelay when it's in the world. */
  discord: true,
  /** Floating text above advancement lecterns. */
  floatingText: true,
  floatingTextMode: "normal",
  floatingTextPosition: "above",
  floatingTextRaycast: true,
  /** Verbose logging. */
  debug: false,
  /** Where debug logging goes: the content log, admins' chat (for Realms), or both. */
  debugOutput: "console",
});

let current = { ...DEFAULTS };
const listeners = [];

function legacyBoolean(key) {
  const v = world.getDynamicProperty(key);
  return typeof v === "boolean" ? v : undefined;
}

export function loadSettings() {
  const stored = world.getDynamicProperty(KEY);
  if (typeof stored === "string") {
    try {
      current = { ...DEFAULTS, ...JSON.parse(stored) };
    } catch {
      current = { ...DEFAULTS };
    }
  } else {
    // First run of 2.0: inherit v1 settings.
    const v1 = {
      creativeProgress: legacyBoolean("ba:creative_grants"),
      achievements: legacyBoolean("ba:achievements_enabled"),
      floatingText: legacyBoolean("ba:floating_text_enabled"),
      floatingTextRaycast: legacyBoolean("ba:raycast_enabled"),
      debug: legacyBoolean("ba:debugging"),
    };
    const mode = world.getDynamicProperty("ba:floating_text_mode");
    const position = world.getDynamicProperty("ba:floating_text_position");
    current = { ...DEFAULTS };
    for (const [k, v] of Object.entries(v1)) if (v !== undefined) current[k] = v;
    if (mode === "minimal" || mode === "normal") current.floatingTextMode = mode;
    if (position === "above" || position === "below") current.floatingTextPosition = position;
    save();
  }
  setDebug(current.debug, current.debugOutput);
}

function save() {
  world.setDynamicProperty(KEY, JSON.stringify(current));
}

/** @template {keyof typeof DEFAULTS} K @param {K} key @returns {(typeof DEFAULTS)[K]} */
export function getSetting(key) {
  return current[key];
}

export function setSetting(key, value) {
  if (!(key in DEFAULTS)) throw new Error(`Unknown setting ${key}`);
  current[key] = value;
  save();
  if (key === "debug" || key === "debugOutput") setDebug(current.debug, current.debugOutput);
  for (const fn of listeners) fn(key, value);
}

export function onSettingChange(fn) {
  listeners.push(fn);
}
