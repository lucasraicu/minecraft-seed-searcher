/**
 * "In progress" list, in the data-driven UI: every started, unfinished multi-step
 * advancement with its count, leading to the details checklist. DDUI buttons show plain
 * text and no icons, so each is its title and count, with its tab as the tooltip.
 */
import { system } from "@minecraft/server";
import { CustomForm } from "@minecraft/server-ui";
import { allAdvancements, getTab, isTabOpen } from "../core/registry.js";
import { recordOf } from "../core/store.js";
import { progressOf } from "../core/progress.js";
import { rawOf } from "./text.js";
import { showDetails } from "./details.js";
import { present } from "../features/admin.js";

/** @param {import("@minecraft/server").Player} player */
export async function showInProgress(player) {
  const record = recordOf(player);
  const started = allAdvancements()
    .filter((a) => isTabOpen(a.tab, record) && !record.isDone(a.id) && a.requirements.length > 1)
    .map((a) => ({ adv: a, prog: progressOf(record, a) }))
    .filter((e) => e.prog.done > 0)
    .sort((x, y) => y.prog.done / y.prog.total - x.prog.done / x.prog.total);

  const form = new CustomForm(player, { translate: "ba.progress.title" });
  let chosen;
  if (!started.length) form.label({ translate: "ba.progress.no_progress" });
  else {
    form.label({ translate: "ba.progress.select" }).divider();
    for (const { adv, prog } of started) {
      const tab = getTab(adv.tab);
      form.button(
        { rawtext: [rawOf(adv.title), { text: ` (${prog.done}/${prog.total})` }] },
        () => {
          chosen = adv.id;
          if (form.isShowing()) form.close();
        },
        tab ? { tooltip: { rawtext: [rawOf(tab.title)] } } : undefined
      );
    }
  }
  form.closeButton();
  await present(form);
  if (!chosen || !player.isValid) return;
  const back = await showDetails(player, record, chosen);
  if (back && player.isValid) system.run(() => showInProgress(player));
}
