/**
 * Registry of tabs and advancements. Everything (the vanilla content and any
 * plugin) goes through defineTab()/defineAdvancement(), so plugins get exactly
 * the same features as the built-in tabs.
 */
import { log } from "./log.js";

/** @typedef {"task" | "goal" | "challenge"} Frame */

/**
 * @typedef {object} CriterionDef
 * @property {string} trigger        built-in trigger type (see core/triggers) or "custom"/"impossible"
 * @property {string} [label]        lang key or text shown in the progress checklist
 * @property {string} [icon]         texture shown next to the label in the checklist
 */

/**
 * @typedef {object} Advancement
 * @property {string} id
 * @property {string} tab
 * @property {string | undefined} parent
 * @property {string} title          lang key or plain text
 * @property {string} description    lang key or plain text
 * @property {string} icon           texture path
 * @property {Frame} frame
 * @property {boolean} hidden
 * @property {boolean} toast
 * @property {boolean} announce
 * @property {{ xp: number, run?: (player: import("@minecraft/server").Player) => void, commands?: string[] }} rewards
 * @property {Record<string, CriterionDef>} criteria
 * @property {string[][]} requirements  CNF: every group needs at least one of its criteria
 * @property {number} required        how many requirement groups must be met (default: all of them)
 * @property {string[]} criterionOrder
 * @property {number} order
 * @property {string | undefined} section   grid layout section
 * @property {{ x: number, y: number } | undefined} position  manual layout position (grid units)
 * @property {string[]} legacyIds
 * @property {string} plugin
 * @property {string} source        which pack or plugin defined it (for clash warnings)
 * @property {number} index
 */

/**
 * @typedef {object} Tab
 * @property {string} id
 * @property {string} title
 * @property {string} icon
 * @property {string} background
 * @property {number} order
 * @property {"tree" | "grid" | "manual" | "list"} layout  list: rows, like Bedrock's own achievements screen
 * @property {number} columns          grid layout columns
 * @property {{ id: string, title: string, background?: string }[]} sections   grid and list sections, in order (background: a list section title's bar)
 * @property {"java" | "first" | "all"} visibility   first: each tree's first advancement shows from the start, the rest as java
 * @property {"advancement" | "achievement"} style   toast/chat wording
 * @property {(() => boolean) | undefined} enabled
 * @property {string[]} unlockedBy    advancements a player must have before the tab opens for them
 * @property {boolean} hideBuiltIn    the pack replaces the built-in tabs: while it's loaded they're hidden
 *                                    (unless an admin shows them; content/vanilla builtInTabsShown)
 * @property {string} [iconPack]      uuid of the resource pack holding its icons, for the data-driven
 *                                    UI's images (ui/details.js iconImage); vanilla icons in it go under
 *                                    textures/ba_icons/ (textures/items/x -> textures/ba_icons/items/x.png)
 * @property {string} plugin
 * @property {string} source        which pack or plugin defined it (for clash warnings)
 * @property {number} index
 */

/** @type {Map<string, Tab>} */
const tabs = new Map();
/** @type {Map<string, Advancement>} */
const advancements = new Map();
/** @type {Map<string, string>} legacy id -> id */
const legacy = new Map();
/** @type {Map<string, string[]>} parent id -> child ids (sorted lazily) */
const children = new Map();
let childrenDirty = true;
/** @type {Tab[] | undefined} tabs with hideBuiltIn, worked out again after a change */
let hiding;
let counter = 0;
let currentPlugin = "minecraft";
let currentSource = "BedrockAdvancements";
const changeListeners = [];

const FRAMES = new Set(["task", "goal", "challenge"]);
const ID_PATTERN = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;

/**
 * Plugin namespace used for definitions made while `fn` runs. `source` names
 * who is defining them (a pack, plugin or definition item); when a different
 * source redefines an id, a warning says so.
 */
export function withPlugin(plugin, fn, source = `plugin ${plugin}`) {
  const previous = [currentPlugin, currentSource];
  currentPlugin = plugin;
  currentSource = source;
  try {
    return fn();
  } finally {
    [currentPlugin, currentSource] = previous;
  }
}

/** Two packs (or plugins) defining the same id: the later one wins, which is rarely meant. */
function warnClash(kind, id, existing) {
  if (!existing || existing.source === currentSource) return;
  log.warn(`${kind} ${id} is defined by both ${existing.source} and ${currentSource}; the later one replaces the other. Each pack needs a namespace of its own.`);
}

export function onRegistryChange(fn) {
  changeListeners.push(fn);
}

function changed() {
  childrenDirty = true;
  hiding = undefined;
  for (const fn of changeListeners) fn();
}

function normalizeId(id, kind) {
  if (typeof id !== "string" || !id) throw new Error(`${kind} needs an id`);
  const full = id.includes(":") ? id : `${currentPlugin}:${id}`;
  if (!ID_PATTERN.test(full)) throw new Error(`${kind} id "${full}" must look like "namespace:path" (lower case, digits, _ - . /)`);
  return full;
}

/**
 * Registers (or replaces) a tab.
 * @param {Partial<Tab> & { id: string }} def
 * @returns {Tab}
 */
export function defineTab(def) {
  const id = normalizeId(def.id, "Tab");
  const existing = tabs.get(id);
  warnClash("Tab", id, existing);
  /** @type {Tab} */
  const tab = {
    id,
    title: String(def.title ?? id),
    icon: String(def.icon ?? "textures/items/book_normal"),
    background: String(def.background ?? "textures/blocks/stone"),
    order: Number.isFinite(def.order) ? def.order : 1000 + counter,
    layout: ["grid", "manual", "list"].includes(def.layout) ? def.layout : "tree",
    columns: Math.max(1, Math.min(9, Math.floor(def.columns ?? 9))),
    sections: Array.isArray(def.sections) ? def.sections.map((s) => ({ id: String(s.id), title: String(s.title ?? s.id), ...(s.background ? { background: String(s.background) } : {}) })) : [],
    visibility: ["all", "first"].includes(def.visibility) ? def.visibility : "java",
    style: def.style === "achievement" ? "achievement" : "advancement",
    enabled: typeof def.enabled === "function" ? def.enabled : undefined,
    unlockedBy: (Array.isArray(def.unlockedBy) ? def.unlockedBy : def.unlockedBy ? [def.unlockedBy] : []).map((u) => normalizeId(u, "unlockedBy")),
    hideBuiltIn: def.hideBuiltIn === true,
    ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(def.iconPack ?? "")) ? { iconPack: String(def.iconPack).toLowerCase() } : {}),
    plugin: def.plugin ?? currentPlugin,
    source: currentSource,
    index: existing?.index ?? counter++,
  };
  tabs.set(id, tab);
  changed();
  return tab;
}

function normalizeRequirements(def, criteriaNames) {
  const req = def.requirements;
  // "any" with `requires: n` means "any n criteria", so each criterion keeps its own group.
  if (req === "any") return Number.isFinite(def.requires) ? criteriaNames.map((c) => [c]) : [criteriaNames.slice()];
  if (Array.isArray(req) && req.length) {
    const groups = req.map((g) => (Array.isArray(g) ? g : [g]).map(String).filter((c) => criteriaNames.includes(c))).filter((g) => g.length);
    if (groups.length) return groups;
  }
  return criteriaNames.map((c) => [c]);
}

/**
 * Registers (or replaces) an advancement.
 * @param {object} def see docs/PLUGINS.md
 * @returns {Advancement}
 */
export function defineAdvancement(def) {
  const id = normalizeId(def.id, "Advancement");
  const tabId = normalizeId(def.tab ?? `${id.split(":")[0]}:main`, "Tab");
  const existing = advancements.get(id);
  warnClash("Advancement", id, existing);

  let criteria = def.criteria && typeof def.criteria === "object" ? def.criteria : {};
  if (!Object.keys(criteria).length) criteria = { done: { trigger: "impossible" } };
  const normalized = {};
  for (const [name, c] of Object.entries(criteria)) {
    normalized[name] = typeof c === "string" ? { trigger: c } : { ...c, trigger: String(c?.trigger ?? "custom") };
  }
  const criterionOrder = Object.keys(normalized);

  /** @type {Advancement} */
  const adv = {
    id,
    tab: tabId,
    parent: def.parent ? normalizeId(def.parent, "Parent") : undefined,
    title: String(def.title ?? id),
    description: String(def.description ?? ""),
    icon: String(def.icon ?? "textures/items/book_normal"),
    discordIcon: typeof def.discordIcon === "string" ? def.discordIcon : undefined,
    frame: FRAMES.has(def.frame) ? def.frame : "task",
    hidden: !!def.hidden,
    toast: def.toast !== false,
    announce: def.announce !== false,
    rewards: {
      xp: Math.max(0, Math.floor(def.rewards?.xp ?? def.xp ?? 0)),
      run: typeof def.rewards?.run === "function" ? def.rewards.run : undefined,
      commands: Array.isArray(def.rewards?.commands) ? def.rewards.commands.map(String) : undefined,
    },
    criteria: normalized,
    requirements: normalizeRequirements(def, criterionOrder),
    required: 0,
    criterionOrder,
    order: Number.isFinite(def.order) ? def.order : 0,
    section: def.section ? String(def.section) : undefined,
    position: def.position && Number.isFinite(def.position.x) && Number.isFinite(def.position.y) ? { x: def.position.x, y: def.position.y } : undefined,
    legacyIds: Array.isArray(def.legacyIds) ? def.legacyIds.map(String) : [],
    plugin: def.plugin ?? currentPlugin,
    source: currentSource,
    index: existing?.index ?? counter++,
  };
  // { requires: n }: only n of the requirement groups are needed ("visit 17 of these biomes").
  adv.required = Number.isFinite(def.requires) ? Math.max(1, Math.min(adv.requirements.length, Math.floor(def.requires))) : adv.requirements.length;
  advancements.set(id, adv);
  for (const old of adv.legacyIds) legacy.set(old, id);
  changed();
  return adv;
}

/** Removes an advancement (stored progress is kept, so re-adding it restores it). */
export function removeAdvancement(id) {
  if (advancements.delete(id)) changed();
}

/** @returns {Tab | undefined} */
export function getTab(id) {
  return tabs.get(id);
}

/** @returns {Advancement | undefined} */
export function getAdvancement(id) {
  return advancements.get(id);
}

export function resolveLegacyId(oldId) {
  return legacy.get(oldId);
}

/** All tabs, enabled or not, in display order. */
export function allTabs() {
  return [...tabs.values()].sort((a, b) => a.order - b.order || a.index - b.index);
}

/** Tabs currently switched on (a tab's `enabled` callback can hide it, e.g. via a setting). */
export function enabledTabs() {
  return allTabs().filter((t) => {
    if (!t.enabled) return true;
    try {
      return t.enabled() !== false;
    } catch {
      return true;
    }
  });
}

/** Tabs whose pack asks for the built-in tabs to be hidden. */
export function tabsHidingBuiltIn() {
  return (hiding ??= [...tabs.values()].filter((t) => t.hideBuiltIn));
}

export function isTabEnabled(tabId) {
  const tab = tabs.get(tabId);
  if (!tab) return false;
  if (!tab.enabled) return true;
  try {
    return tab.enabled() !== false;
  } catch {
    return true;
  }
}

/**
 * Whether a tab is open for one player: switched on, and every `unlockedBy`
 * advancement is in their record. Without a record only the switch counts.
 * @param {string} tabId
 * @param {{ isDone: (id: string) => boolean } | undefined} record
 */
export function isTabOpen(tabId, record) {
  if (!isTabEnabled(tabId)) return false;
  if (!record) return true;
  return tabs.get(tabId).unlockedBy.every((id) => record.isDone(id));
}

/** @returns {Advancement[]} */
export function allAdvancements() {
  return [...advancements.values()];
}

/** @returns {Advancement[]} advancements of a tab, in registration order */
export function tabAdvancements(tabId) {
  return allAdvancements()
    .filter((a) => a.tab === tabId)
    .sort((a, b) => a.index - b.index);
}

function rebuildChildren() {
  children.clear();
  for (const adv of advancements.values()) {
    if (!adv.parent) continue;
    const parent = advancements.get(adv.parent);
    if (!parent || parent.tab !== adv.tab) continue;
    if (!children.has(adv.parent)) children.set(adv.parent, []);
    children.get(adv.parent).push(adv.id);
  }
  for (const list of children.values()) {
    list.sort((x, y) => {
      const a = advancements.get(x);
      const b = advancements.get(y);
      return a.order - b.order || a.index - b.index;
    });
  }
  childrenDirty = false;
}

/** @returns {string[]} child ids in display order */
export function childrenOf(id) {
  if (childrenDirty) rebuildChildren();
  return children.get(id) ?? [];
}

/**
 * The advancement's parent if it exists in the same tab, otherwise undefined
 * (an advancement whose parent is missing is drawn as an extra root).
 */
export function parentOf(adv) {
  if (!adv.parent) return undefined;
  const parent = advancements.get(adv.parent);
  return parent && parent.tab === adv.tab ? parent : undefined;
}

/** Roots of a tab (advancements without a parent in the same tab). */
export function tabRoots(tabId) {
  return tabAdvancements(tabId).filter((a) => !parentOf(a));
}

/** Logs definition problems once everything has registered. */
export function validate() {
  let problems = 0;
  for (const adv of advancements.values()) {
    if (!tabs.has(adv.tab)) {
      log.warn(`Advancement ${adv.id} uses unknown tab ${adv.tab}`);
      problems++;
    }
    if (adv.parent && !advancements.has(adv.parent)) {
      log.warn(`Advancement ${adv.id} has unknown parent ${adv.parent}; it is shown as a root`);
      problems++;
    }
  }
  for (const tab of tabs.values()) {
    for (const id of tab.unlockedBy) {
      const gate = advancements.get(id);
      if (!gate) log.warn(`Tab ${tab.id} is unlocked by unknown advancement ${id}; it never opens`);
      else if (gate.tab === tab.id) log.warn(`Tab ${tab.id} is unlocked by ${id}, which is inside it; it never opens`);
      else continue;
      problems++;
    }
  }
  return problems;
}

/**
 * Java's visibility rules: obtained advancements are shown; an unfinished one is
 * shown when it, its parent or its grandparent is obtained, unless a hidden,
 * unfinished advancement sits in between. Roots follow the same rule, so a tab
 * appears once its root is obtained.
 * @param {Advancement} adv
 * @param {(id: string) => boolean} isDone
 */
export function isVisibleJava(adv, isDone) {
  let node = adv;
  for (let depth = 0; depth <= 2 && node; depth++) {
    if (isDone(node.id)) return true;
    if (node.hidden) return false;
    node = parentOf(node);
  }
  return false;
}
