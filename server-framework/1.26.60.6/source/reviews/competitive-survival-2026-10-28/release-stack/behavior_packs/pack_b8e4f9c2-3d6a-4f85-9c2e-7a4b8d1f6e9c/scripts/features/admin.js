/**
 * Admin menu (/ba:admin, or the book menu for operators): player progress,
 * statistics, world settings, resets, and About (version, edition, credits).
 *
 * Built with the data-driven UI (DDUI) in stable @minecraft/server-ui:
 * CustomForm, with observables for anything that changes while a
 * screen is open (labels, button text, disabled and visible states, control
 * values). Buttons run their own callbacks; moving to another screen closes the
 * current one first (go()).
 */
import { world, system, CommandPermissionLevel } from "@minecraft/server";
import { CustomForm, ObservableBoolean, ObservableNumber, ObservableString, ObservableUIRawMessage, DataDrivenScreenClosedReason } from "@minecraft/server-ui";
import { allTabs, tabAdvancements, getAdvancement, allAdvancements, isTabEnabled, tabsHidingBuiltIn } from "../core/registry.js";
import { grant, revoke } from "../core/progress.js";
import { peekRecord, getRecord, storedPlayerIds, deleteRecord, saveRecord } from "../core/store.js";
import { getSetting, setSetting } from "../core/settings.js";
import { forgetV1 } from "./migrateV1.js";
import { rawOf } from "../ui/text.js";
import { log } from "../core/log.js";
import { VERSION } from "../version.js";
import { companionHas } from "../core/companion.js";

const tr = (key, ...args) => ({ translate: key, with: { rawtext: args.map((a) => (typeof a === "object" ? a : { text: String(a) })) } });
const text = (key) => ({ translate: key });
const wait = (ticks) => new Promise((res) => system.runTimeout(res, ticks));

export function isAdmin(player) {
  try {
    return player.commandPermissionLevel >= CommandPermissionLevel.GameDirectors;
  } catch {
    return false;
  }
}

/** Shows a DDUI screen, retrying while the player has another screen open. Resolves when it closes. */
export async function present(form) {
  for (let i = 0; i < 20; i++) {
    const result = await form.show();
    const reason = typeof result === "object" ? result.closeReason : result;
    if (reason !== DataDrivenScreenClosedReason.UserBusy) return result;
    await wait(10);
  }
  return undefined;
}

/** Closes `form` and opens the next screen. */
export function go(form, next) {
  if (form.isShowing()) form.close();
  system.run(next);
}

/**
 * A yes/no question. Resolves true for "yes". A CustomForm whose buttons run
 * callbacks, rather than a MessageBox: MessageBoxResult.selection is "the index
 * of the button", and treating 0 as the first button left changes unapplied.
 */
async function confirm(admin, title, body, yes) {
  let answer = false;
  const form = new CustomForm(admin, title);
  form
    .label(body)
    .button(yes, () => {
      answer = true;
      if (form.isShowing()) form.close();
    })
    .button(text("ba.admin.cancel"), () => {
      if (form.isShowing()) form.close();
    });
  await present(form);
  return answer;
}

/** Name for a player id: online name, else the stored one. */
function nameOf(id) {
  return world.getAllPlayers().find((p) => p.id === id)?.name || peekRecord(id).name || id;
}

function formatDate(ms) {
  if (!ms) return "?";
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function isOnline(id) {
  return world.getAllPlayers().some((p) => p.id === id);
}

/** Every player with progress (and everyone online), online first, then by name. */
function playerIds() {
  const online = new Set(world.getAllPlayers().map((p) => p.id));
  return [...new Set([...online, ...storedPlayerIds()])].sort((a, b) => Number(online.has(b)) - Number(online.has(a)) || nameOf(a).localeCompare(nameOf(b)));
}

// ---------------------------------------------------------------------------

export async function showAdminMenu(player) {
  if (!isAdmin(player)) return;
  const tabs = allTabs();
  const form = new CustomForm(player, text("ba.admin.menu.title"));
  form
    .label(tr("ba.admin.dd.summary", playerIds().length, allAdvancements().length, tabs.length))
    .divider()
    .button(text("ba.admin.dd.players"), () => go(form, () => showPlayers(player)), { tooltip: text("ba.admin.dd.players.tip") })
    .button(text("ba.admin.dd.statistics"), () => go(form, () => showStats(player)), { tooltip: text("ba.admin.dd.statistics.tip") })
    .button(text("ba.admin.dd.settings"), () => go(form, () => showSettings(player)), { tooltip: text("ba.admin.dd.settings.tip") })
    .divider()
    .button(text("ba.admin.dd.reset"), () => go(form, () => showGlobalReset(player)), { tooltip: text("ba.admin.dd.reset.tip") })
    .button(text("ba.admin.dd.about"), () => go(form, () => showAbout(player)), { tooltip: text("ba.admin.dd.about.tip") })
    .closeButton();
  await present(form);
}

/** A tab's name, marked when it's switched off (it still has players' progress). */
const tabName = (tab) => (isTabEnabled(tab.id) ? rawOf(tab.title) : tr("ba.admin.dd.tab_off", rawOf(tab.title)));

// --- Players: pick a player, see their tabs ------------------------------------------

/** One screen: a player dropdown, and a button per tab showing that player's progress. */
export async function showPlayers(admin, selectedId) {
  const ids = playerIds();
  const form = new CustomForm(admin, text("ba.admin.view.title"));
  if (!ids.length) {
    form.label(text("ba.admin.view.no_data_body")).button(text("ba.admin.dd.back"), () => go(form, () => showAdminMenu(admin)));
    await present(form);
    return;
  }
  const tabs = allTabs();
  const index = new ObservableNumber(Math.max(0, ids.indexOf(selectedId)), { clientWritable: true });
  const status = new ObservableUIRawMessage({ text: "" });
  const tabLabels = tabs.map(() => new ObservableUIRawMessage({ text: "" }));
  const selected = () => ids[Math.min(ids.length - 1, Math.max(0, Math.round(Number(index.getData()) || 0)))];
  const refresh = () => {
    const id = selected();
    const rec = peekRecord(id);
    status.setData(tr("ba.admin.dd.player_status", nameOf(id), text(isOnline(id) ? "ba.admin.dd.online" : "ba.admin.dd.offline"), rec.done.size));
    tabs.forEach((tab, k) => {
      const advs = tabAdvancements(tab.id);
      tabLabels[k].setData(tr("ba.admin.dd.tab_button", tabName(tab), advs.filter((a) => rec.isDone(a.id)).length, advs.length));
    });
  };
  index.subscribe(refresh);
  refresh();

  form
    .dropdown(
      text("ba.admin.dd.player"),
      index,
      // Dropdown entries (like buttons) show formatting codes literally, so plain text only.
      ids.map((id, i) => ({ label: `${isOnline(id) ? "●" : "○"} ${nameOf(id)}`, value: i }))
    )
    .label(status)
    .divider();
  tabs.forEach((tab, k) => form.button(tabLabels[k], () => go(form, () => showPlayerTab(admin, selected(), tab.id))));
  form
    .divider()
    .button(text("ba.admin.dd.reset_player"), () => go(form, () => confirmResetPlayer(admin, selected())))
    .button(text("ba.admin.dd.back"), () => go(form, () => showAdminMenu(admin)));
  await present(form);
}

/** Controls per page in long lists: building a form with every advancement is slow. */
const PAGE = 16;

/** Page label and Previous/Next buttons (disabled at the ends) for a paged screen. */
function pager(form, page, pages, open) {
  if (pages <= 1) return;
  form
    .label(tr("ba.admin.dd.page", page + 1, pages))
    .button(text("ba.admin.dd.prev"), () => go(form, () => open(page - 1)), { disabled: page === 0 })
    .button(text("ba.admin.dd.next"), () => go(form, () => open(page + 1)), { disabled: page >= pages - 1 });
}

/**
 * A player's advancements in one tab as toggles, a page at a time. Changes are
 * collected across pages and applied together (after a confirmation), because
 * granting runs the full flow: toast, chat, Discord and rewards.
 * @param {Map<string, boolean>} [pending] advancement id -> wanted state, for changed ones only
 */
export async function showPlayerTab(admin, id, tabId, page = 0, pending = new Map()) {
  const rec = peekRecord(id);
  const tab = allTabs().find((t) => t.id === tabId);
  const advs = tabAdvancements(tabId);
  const pages = Math.max(1, Math.ceil(advs.length / PAGE));
  page = Math.min(Math.max(0, page), pages - 1);
  const applyLabel = new ObservableUIRawMessage(text("ba.admin.dd.apply_none"));
  const nothing = new ObservableBoolean(true);
  const update = () => {
    applyLabel.setData(pending.size ? tr("ba.admin.dd.apply", pending.size) : text("ba.admin.dd.apply_none"));
    nothing.setData(pending.size === 0);
  };
  update();

  const form = new CustomForm(admin, tr("ba.admin.dd.player_tab_title", nameOf(id), rawOf(tab?.title ?? tabId)));
  form.label(text("ba.admin.dd.player_tab_help"));
  for (const adv of advs.slice(page * PAGE, (page + 1) * PAGE)) {
    const at = rec.doneAt(adv.id);
    const on = new ObservableBoolean(pending.has(adv.id) ? pending.get(adv.id) : !!at, { clientWritable: true });
    on.subscribe((value) => {
      if (!!value === !!at) pending.delete(adv.id);
      else pending.set(adv.id, !!value);
      update();
    });
    form.toggle(rawOf(adv.title), on, { description: at ? tr("ba.admin.dd.done_on", formatDate(at)) : rawOf(adv.description) });
  }
  form.divider();
  pager(form, page, pages, (p) => showPlayerTab(admin, id, tabId, p, pending));
  form
    .button(applyLabel, () => go(form, () => applyChanges(admin, id, tabId, page, pending)), { disabled: nothing })
    .button(text("ba.admin.dd.back"), () => go(form, () => showPlayers(admin, id)));
  await present(form);
}

async function applyChanges(admin, id, tabId, page, changes) {
  if (!isAdmin(admin)) return;
  const grants = [...changes].filter(([, on]) => on).map(([advId]) => advId);
  const revokes = [...changes].filter(([, on]) => !on).map(([advId]) => advId);
  const name = nameOf(id);
  if (!(await confirm(admin, text("ba.admin.dd.apply_title"), tr("ba.admin.dd.apply_body", grants.length, revokes.length, name), text("ba.admin.dd.apply_yes")))) {
    // Cancelled: back to the same page with the changes still pending.
    return showPlayerTab(admin, id, tabId, page, changes);
  }
  const online = world.getAllPlayers().find((p) => p.id === id);
  let granted = 0;
  for (const advId of grants) if (grant(online ?? id, advId, "command")) granted++;
  let revoked = 0;
  for (const advId of revokes) if (revoke(id, advId)) revoked++;
  log.debug(`admin apply for ${name}: granted ${granted}/${grants.length}, revoked ${revoked}/${revokes.length}`);
  saveRecord(getRecord(id));
  admin.sendMessage(tr("ba.admin.dd.applied", granted, revokes.length, name));
  log.info(`${admin.name} granted ${granted} and revoked ${revokes.length} advancements for ${name}`);
  return showPlayerTab(admin, id, tabId, page);
}

async function confirmResetPlayer(admin, id) {
  const name = nameOf(id);
  if (await confirm(admin, text("ba.admin.reset_player.title"), tr("ba.admin.reset_player.body", name), text("ba.admin.reset_player.button"))) {
    if (!isAdmin(admin)) return;
    resetPlayer(id);
    admin.sendMessage(tr("ba.admin.reset_player.success", name));
    log.info(`${admin.name} reset all advancements of ${name}`);
  }
  return showPlayers(admin, id);
}

function resetPlayer(id) {
  const name = nameOf(id);
  deleteRecord(id);
  forgetV1(id);
  const rec = getRecord(id);
  rec.name = name;
  rec.dirty = true;
  saveRecord(rec);
}

// --- Statistics: one screen, a tab dropdown, details shown in place --------------------

function detailsOf(adv, ids) {
  const winners = [];
  for (const id of ids) {
    const at = peekRecord(id).doneAt(adv.id);
    if (at) winners.push({ id, at });
  }
  winners.sort((a, b) => a.at - b.at);
  const rate = ids.length ? Math.round((winners.length / ids.length) * 100) : 0;
  const body = [
    tr("ba.admin.dd.stats_detail_title", rawOf(adv.title)),
    tr("ba.admin.stats.detail_desc", rawOf(adv.description)),
    tr("ba.admin.stats.total_players", ids.length),
    tr("ba.admin.stats.players_unlocked", winners.length),
    tr("ba.admin.stats.unlock_rate", rate),
  ];
  if (winners.length) {
    body.push(tr("ba.admin.stats.first_player", nameOf(winners[0].id)), tr("ba.admin.stats.first_unlock", formatDate(winners[0].at)), text("ba.admin.stats.players_list"));
    winners.slice(0, 20).forEach((w, i) => body.push(tr("ba.admin.stats.player_entry", i + 1, nameOf(w.id))));
    if (winners.length > 20) body.push(tr("ba.admin.stats.and_more", winners.length - 20));
  } else body.push(text("ba.admin.stats.no_players"));
  return { rawtext: body };
}

/** Statistics for one tab, a page at a time; picking another tab reopens the screen on it. */
export async function showStats(admin, tabIndex = 0, page = 0) {
  const tabs = allTabs();
  tabIndex = Math.min(Math.max(0, tabIndex), tabs.length - 1);
  const tab = tabs[tabIndex];
  const ids = storedPlayerIds();
  const counts = new Map();
  for (const id of ids) for (const advId of peekRecord(id).done.keys()) counts.set(advId, (counts.get(advId) ?? 0) + 1);
  const advs = tabAdvancements(tab.id);
  const pages = Math.max(1, Math.ceil(advs.length / PAGE));
  page = Math.min(Math.max(0, page), pages - 1);

  const selectedTab = new ObservableNumber(tabIndex, { clientWritable: true });
  const details = new ObservableUIRawMessage(text("ba.admin.dd.stats_pick"));
  const form = new CustomForm(admin, text("ba.admin.stats.title"));
  selectedTab.subscribe((v) => {
    const k = Math.round(Number(v));
    if (k !== tabIndex && tabs[k]) go(form, () => showStats(admin, k, 0));
  });
  form
    .dropdown(text("ba.admin.dd.tab"), selectedTab, tabs.map((t, i) => ({ label: tabName(t), value: i })))
    .label(details)
    .divider();
  for (const adv of advs.slice(page * PAGE, (page + 1) * PAGE)) {
    form.button(tr("ba.admin.dd.stats_button", rawOf(adv.title), counts.get(adv.id) ?? 0, ids.length), () => details.setData(detailsOf(adv, ids)));
  }
  form.divider();
  pager(form, page, pages, (p) => showStats(admin, tabIndex, p));
  form.button(text("ba.admin.dd.back"), () => go(form, () => showAdminMenu(admin)));
  await present(form);
}

// --- Settings: saved as they change ----------------------------------------------------

/** "Automatic" says what it comes to: shown, or hidden by which packs. */
function builtinTabsLabel(v) {
  if (v !== "auto") return text(`ba.settings.builtinTabs.${v}`);
  const packs = [...new Set(tabsHidingBuiltIn().map((t) => t.plugin))];
  return packs.length ? tr("ba.settings.builtinTabs.auto_hidden", packs.join(", ")) : text("ba.settings.builtinTabs.auto_shown");
}

/** Shown before the toggles, next to the achievements tab's. */
const LEAD_CHOICES = {
  builtinTabs: { options: ["auto", "show", "hide"], label: builtinTabsLabel },
};
const TOGGLES = ["javaAdvancements", "achievements", "creativeProgress", "announce", "toasts", "xpRewards", "revealAll", "discord", "floatingText", "floatingTextRaycast", "debug"];
const CHOICES = {
  debugOutput: { options: ["console", "chat", "both"], label: (v) => text(`ba.settings.debugOutput.${v}`) },
  floatingTextMode: { options: ["normal", "minimal"], label: (v) => text(`ba.settings.mode.${v}`) },
  floatingTextPosition: { options: ["above", "below"], label: (v) => text(`ba.settings.position.${v}`) },
};

export async function showSettings(admin) {
  const form = new CustomForm(admin, text("ba.settings.title"));
  form.label(text("ba.admin.dd.settings_help"));
  const choice = (key, { options, label }) => {
    const value = new ObservableNumber(Math.max(0, options.indexOf(getSetting(key))), { clientWritable: true });
    value.subscribe((v) => {
      const picked = options[Math.round(Number(v))];
      if (isAdmin(admin) && picked && getSetting(key) !== picked) setSetting(key, picked);
    });
    form.dropdown(text(`ba.settings.${key}`), value, options.map((o, i) => ({ label: label(o), value: i })));
  };
  for (const [key, def] of Object.entries(LEAD_CHOICES)) choice(key, def);
  for (const key of TOGGLES) {
    const value = new ObservableBoolean(!!getSetting(key), { clientWritable: true });
    value.subscribe((v) => {
      if (isAdmin(admin) && getSetting(key) !== !!v) setSetting(key, !!v);
    });
    form.toggle(text(`ba.settings.${key}`), value);
  }
  for (const [key, def] of Object.entries(CHOICES)) choice(key, def);
  form.divider().button(text("ba.admin.dd.back"), () => go(form, () => showAdminMenu(admin)));
  await present(form);
}

// --- About: version, edition, credits and links -------------------------------------------

export async function showAbout(admin) {
  const beta = ["structures", "crafting"].filter((f) => companionHas(f));
  const form = new CustomForm(admin, text("ba.admin.dd.about_title"));
  form
    .label(tr("ba.admin.dd.about_version", VERSION))
    .label(tr("ba.admin.dd.about_edition", text(beta.length ? "ba.admin.dd.about_beta" : "ba.admin.dd.about_standard")));
  for (const f of beta) form.label(text(`ba.admin.dd.about_exact_${f}`));
  form
    .divider()
    .header(text("ba.admin.dd.about_credits"))
    .label(text("accessibility.about.creator"))
    .label(text("ba.admin.dd.about_website"))
    .label(text("accessibility.about.discord"))
    .label(text("ba.admin.dd.about_translate"))
    .divider()
    .button(text("ba.admin.dd.back"), () => go(form, () => showAdminMenu(admin)));
  await present(form);
}

// --- Global reset: the button unlocks once CONFIRM is typed ------------------------------

export async function showGlobalReset(admin) {
  const typed = new ObservableString("", { clientWritable: true });
  const locked = new ObservableBoolean(true);
  const confirmed = () => String(typed.getData() ?? "").trim() === "CONFIRM";
  typed.subscribe(() => locked.setData(!confirmed()));
  const form = new CustomForm(admin, text("ba.admin.global_reset.title"));
  form
    .label(text("ba.admin.global_reset.body"))
    .textField(text("ba.admin.global_reset.placeholder"), typed)
    .button(
      text("ba.admin.dd.reset_all_button"),
      () => {
        if (!confirmed() || !isAdmin(admin)) return;
        const ids = new Set(storedPlayerIds());
        for (const key of world.getDynamicPropertyIds()) if (key.startsWith("ba:advancements:")) ids.add(key.slice("ba:advancements:".length));
        for (const id of ids) resetPlayer(id);
        log.info(`${admin.name} reset all advancement data (${ids.size} players)`);
        admin.sendMessage(tr("ba.admin.global_reset.result", ids.size));
        go(form, () => showAdminMenu(admin));
      },
      { disabled: locked }
    )
    .button(text("ba.admin.dd.back"), () => go(form, () => showAdminMenu(admin)));
  await present(form);
}
