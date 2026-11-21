/**
 * Builds and shows the advancement screen: a server form whose buttons carry
 * the encoded tabs and nodes the RP's ui/ba_screen.json draws.
 *
 * Button order: [meta] [16 tab slots] [nodes...]. Only the selected tab's nodes
 * are sent: every form button costs the client a few hundred controls, so a
 * screen with every tab's nodes took seconds to open. Clicking a tab submits
 * the form and the screen reopens on that tab; clicking a node opens its details.
 */
import { ActionFormData, FormCancelationReason } from "@minecraft/server-ui";
import { system } from "@minecraft/server";
import { enabledTabs, isTabOpen, tabAdvancements, childrenOf, isVisibleJava, parentOf, onRegistryChange, getAdvancement } from "../core/registry.js";
import { getRecord, recordOf } from "../core/store.js";
import { progressOf } from "../core/progress.js";
import { getSetting } from "../core/settings.js";
import { layoutTab, nodeGeometry } from "./tabLayout.js";
import { encodeNode, encodeTab, encodeMeta } from "./screenEncoder.js";
import { SPEC } from "./screenSpec.js";
import { log } from "../core/log.js";

/** @type {Map<string, import("./tabLayout.js").Layout>} */
const layoutCache = new Map();
onRegistryChange(() => layoutCache.clear());

/** @returns {import("./tabLayout.js").Layout} */
function layoutFor(tab) {
  const cached = layoutCache.get(tab.id);
  if (cached) return cached;
  const layout = layoutTab(tab, tabAdvancements(tab.id));
  for (const w of layout.warnings) log.warn(`Tab ${tab.id} is ${w}`);
  layoutCache.set(tab.id, layout);
  return layout;
}

function isVisible(adv, tab, record) {
  if (record.isDone(adv.id)) return true;
  if (tab.visibility === "all" || getSetting("revealAll")) return true;
  // "first": where each tree starts is always shown (unless it's a hidden one), so players know where to begin.
  if (tab.visibility === "first" && !parentOf(adv) && !adv.hidden) return true;
  return isVisibleJava(adv, (id) => record.isDone(id));
}

/**
 * @typedef {object} ScreenModel
 * @property {ActionFormData} form
 * @property {(string | undefined)[]} buttons  advancement id (or "section:<id>", a list tab's section title) per button index
 * @property {(string | undefined)[]} tabButtons  tab id per button index
 * @property {string | undefined} tabId  the tab shown
 */

/**
 * The form title: server_form.json shows the screen for "CUSTOMUI:BA", and ba_screen.json reads
 * how many records its tree and its list collections should make: "CUSTOMUI:BAT0153L0000".
 */
export function screenTitle(list, count) {
  const n = String(Math.min(count, 9999)).padStart(4, "0");
  return `CUSTOMUI:BAT${list ? "0000" : n}L${list ? n : "0000"}`;
}

/** A list tab's sections with their advancements, in order (an unlisted section joins the last). */
function listSections(tab) {
  const advs = tabAdvancements(tab.id);
  if (!tab.sections?.length) return [{ id: "", title: "", members: advs }];
  const known = new Set(tab.sections.map((s) => s.id));
  const last = tab.sections[tab.sections.length - 1];
  return tab.sections
    .map((s) => ({ ...s, members: advs.filter((a) => a.section === s.id || (s === last && !known.has(a.section))) }))
    .filter((s) => s.members.length);
}

/** buttons[] entries for a list tab's section titles. */
const SECTION = "section:";
/** The section each viewer last opened, per tab ("<player id> <tab id>" -> section id). */
const openSections = new Map();

/** What the window shows before any tab has something in it. */
const NO_TAB = { id: undefined, title: "ba.gui.advancements", background: "textures/blocks/stone" };

/**
 * @param {import("../core/store.js").PlayerRecord} record whose progress to show
 * @param {{ tabId?: string, title?: string, owner?: string, section?: string }} opts  section: a list tab's open section
 * @returns {ScreenModel}
 */
export function buildScreen(record, opts = {}) {
  const form = new ActionFormData().body("");
  const buttons = [];
  const tabButtons = [];

  // Tabs with something to show (Java hides a tab until its root is visible).
  const tabs = enabledTabs().filter((t) => isTabOpen(t.id, record) && tabAdvancements(t.id).some((a) => isVisible(a, t, record)));
  const shown = tabs.slice(0, SPEC.TAB_SLOTS);
  if (tabs.length > shown.length) log.warn(`${tabs.length} tabs registered; only ${shown.length} fit on the screen`);
  const tab = shown.find((t) => t.id === opts.tabId) ?? shown[0] ?? NO_TAB;
  const empty = tab === NO_TAB;
  const layout = empty ? { pos: new Map(), labels: [], height: 0 } : layoutFor(tab);

  form.button(
    encodeMeta({
      title: tab.title,
      owner: opts.owner,
      height: layout.height,
      background: tab.background,
      empty,
    }),
    "",
  );
  buttons.push(undefined);
  tabButtons.push(undefined);

  for (let k = 0; k < SPEC.TAB_SLOTS; k++) {
    const t = shown[k];
    form.button(encodeTab(t ? { selected: t === tab, title: t.title } : { unused: true }), t?.icon ?? "");
    buttons.push(undefined);
    tabButtons.push(t?.id);
  }
  if (empty) return { form: form.title(screenTitle(false, buttons.length)), buttons, tabButtons, tabId: tab.id };

  const visible = (id) => {
    const a = getAdvancement(id);
    return !!a && a.tab === tab.id && layout.pos.has(id) && isVisible(a, tab, record);
  };
  const addLabel = (label) => {
    form.button(encodeNode({ tab: 0, x: label.x, y: label.y, label: true, frame: "", title: label.title, description: "" }), "");
    buttons.push(undefined);
    tabButtons.push(undefined);
  };
  const addNode = (adv) => {
    if (!isVisible(adv, tab, record) || !layout.pos.has(adv.id)) return;
    const g = nodeGeometry(tab.layout, layout, adv, childrenOf(adv.id).map(getAdvancement), visible);
    const done = record.isDone(adv.id);
    const prog = progressOf(record, adv);
    const multi = prog.total > 1;
    form.button(
      encodeNode({
        tab: 0,
        ...g,
        frame: `${adv.frame}_${done ? "obtained" : "unobtained"}`,
        challenge: adv.frame === "challenge",
        obtained: done,
        // A § prefix keeps JSON-UI from treating "3/17" as a number.
        progress: multi ? `§f${prog.done}/${prog.total}` : "",
        percent: done ? 100 : multi ? (prog.done / prog.total) * 100 : 0,
        title: adv.title,
        description: adv.description,
      }),
      adv.icon,
    );
    buttons.push(adv.id);
    tabButtons.push(undefined);
  };

  if (tab.layout === "list") {
    // One section open at a time (an accordion): every section's title is a button, with the
    // open one's rows under it, so the screen only builds a section's worth of rows.
    const all = listSections(tab);
    const open = all.find((s) => s.id === opts.section)?.id ?? all[0]?.id;
    // The open section goes first: reopening the form scrolls back to the top, and there's no
    // setting the scroll position, so this way what was just opened is in view.
    const sections = [...all.filter((s) => s.id === open), ...all.filter((s) => s.id !== open)];
    for (const s of sections) {
      if (sections.length > 1 || s.title) {
        const done = s.members.filter((a) => record.isDone(a.id)).length;
        form.button(encodeNode({ tab: 0, x: 0, y: 0, label: true, frame: "", selected: s.id === open, progress: `§f${done}/${s.members.length}`, title: s.title, description: "" }), s.background ?? "textures/ba/ui/section/grey");
        buttons.push(`${SECTION}${s.id}`);
        tabButtons.push(undefined);
      }
      if (s.id === open) for (const adv of s.members) addNode(adv);
    }
  } else {
    for (const label of layout.labels) addLabel(label);
    for (const adv of tabAdvancements(tab.id)) addNode(adv);
  }
  form.title(screenTitle(tab.layout === "list", buttons.length));
  return { form, buttons, tabButtons, tabId: tab.id };
}

/**
 * Shows the advancement screen.
 * @param {import("@minecraft/server").Player} viewer
 * @param {{ tabId?: string, playerId?: string, owner?: string }} [opts]  playerId: show someone else's progress (owner: their name for the header)
 */
export async function openScreen(viewer, opts = {}) {
  const record = opts.playerId && opts.playerId !== viewer.id ? getRecord(opts.playerId) : recordOf(viewer);
  const remembered = (tabId) => openSections.get(`${viewer.id} ${tabId}`);
  const model = buildScreen(record, { ...opts, section: opts.section ?? remembered(opts.tabId) });
  const response = await model.form.show(viewer);
  if (response.canceled) {
    const tries = opts.tries ?? 0;
    if (response.cancelationReason === FormCancelationReason.UserBusy && tries < 20) {
      // Another screen (chat, inventory) was open: retry shortly, for up to 10 seconds.
      system.runTimeout(() => viewer.isValid && openScreen(viewer, { ...opts, tries: tries + 1 }), 10);
    }
    return;
  }
  const selection = response.selection ?? -1;
  const tabId = model.tabButtons[selection];
  if (tabId) {
    // A tab was clicked: reopen on it.
    if (viewer.isValid) openScreen(viewer, { ...opts, tries: 0, tabId });
    return;
  }
  // A list tab's section title: open that section.
  const pick = model.buttons[selection];
  if (typeof pick === "string" && pick.startsWith(SECTION)) {
    const tabId = model.tabId;
    openSections.set(`${viewer.id} ${tabId}`, pick.slice(SECTION.length));
    if (viewer.isValid) openScreen(viewer, { ...opts, tries: 0, tabId, section: pick.slice(SECTION.length) });
  }
  // Nodes don't submit the form (they're buttons only for their hover tooltip).
}
