/**
 * Details view for one advancement, in the data-driven UI: its icon, description, status,
 * reward and criteria checklist. Opened from the in-progress list.
 *
 * DDUI images only load from a resource pack the form names: ours (by its header uuid,
 * tools/test/smoke.mjs checks it against the manifest). Icons from vanilla textures use the
 * copies tools/build/gen_vanilla_icons.mjs puts in it. A tab can name its own resource pack
 * (iconPack): its icons load from there, vanilla ones from textures/ba_icons/ in it (the
 * creator's exports do this). Any other icon is left out.
 */
import { CustomForm } from "@minecraft/server-ui";
import { getAdvancement, getTab } from "../core/registry.js";
import { progressOf } from "../core/progress.js";
import { rawOf, criterionLabel } from "./text.js";
import { present } from "../features/admin.js";
import { VANILLA_ICONS } from "../generated/vanillaIcons.js";

/** BedrockAdvancements_RP's header uuid. */
export const RESOURCE_PACK = "c7d8e9f1-4a5b-6c2d-3e4f-9a8b7c6d5e4f";
const NBSP = " "; // DDUI drops a plain space next to a § code
const FRAME_COLOUR = { task: "§a", goal: "§a", challenge: "§5" };

function formatDate(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/**
 * The image an icon can show as in a DDUI form ({ src, pack }), or undefined.
 * @param {string} icon
 * @param {string} [iconPack]  the tab's resource pack (Tab.iconPack)
 */
export function iconImage(icon, iconPack) {
  const path = String(icon ?? "");
  if (path.startsWith("textures/ba/")) return { src: `${path}.png`, pack: RESOURCE_PACK };
  const vanilla = /^textures\/(items|blocks)\//.test(path);
  if (iconPack) return { src: vanilla ? `textures/ba_icons/${path.slice("textures/".length)}.png` : `${path}.png`, pack: iconPack };
  if (VANILLA_ICONS.has(path)) return { src: `textures/ba/vanilla/${path.slice("textures/".length)}.png`, pack: RESOURCE_PACK };
  return undefined;
}

const line = (colour, message) => ({ rawtext: [{ text: colour }, message] });

/**
 * @param {import("@minecraft/server").Player} viewer
 * @param {import("../core/store.js").PlayerRecord} record
 * @param {string} advId
 * @returns {Promise<boolean>} true if the player chose "Back"
 */
export async function showDetails(viewer, record, advId) {
  const adv = getAdvancement(advId);
  if (!adv) return true;
  const tab = getTab(adv.tab);
  const done = record.isDone(adv.id);
  const prog = progressOf(record, adv);
  let back = false;

  const form = new CustomForm(viewer, { rawtext: [rawOf(adv.title)] });
  const image = iconImage(adv.icon, tab?.iconPack);
  if (image) form.image(image.src, image.pack, { width: 0.18 });
  form.label(line(FRAME_COLOUR[adv.frame] ?? "§a", rawOf(adv.description))).divider();
  if (tab) form.label(line("§7", { translate: "ba.details.tab", with: { rawtext: [rawOf(tab.title)] } }));
  form.label(line("§7", { translate: `ba.details.frame.${tab?.style === "achievement" ? "achievement" : adv.frame}` }));
  if (done) {
    const at = record.doneAt(adv.id);
    form.label(line("§a", { translate: "ba.details.completed", with: [at ? formatDate(at) : "?"] }));
  } else if (prog.total > 1) form.label(line("§e", { translate: "ba.details.progress", with: [String(prog.done), String(prog.total)] }));
  else form.label(line("§7", { translate: "ba.details.not_completed" }));
  if (adv.rewards.xp > 0) form.label(line("§b", { translate: "ba.details.reward_xp", with: [String(adv.rewards.xp)] }));

  if (adv.criterionOrder.length > 1) {
    const have = record.criteriaOf(adv.id);
    const doneList = [];
    const todoList = [];
    for (const name of adv.criterionOrder) (done || have.has(name) ? doneList : todoList).push(name);
    if (doneList.length) {
      form.divider().header({ translate: "ba.progress.completed" });
      for (const name of doneList) form.label({ rawtext: [{ text: `§a✔${NBSP}§f` }, criterionLabel(adv, name)] });
    }
    if (todoList.length) {
      form.divider().header({ translate: "ba.progress.remaining" });
      for (const name of todoList) form.label({ rawtext: [{ text: `§c✘${NBSP}§7` }, criterionLabel(adv, name)] });
    }
  }

  form
    .divider()
    .button({ translate: "ba.details.back" }, () => {
      back = true;
      if (form.isShowing()) form.close();
    })
    .closeButton();
  await present(form);
  return back;
}
