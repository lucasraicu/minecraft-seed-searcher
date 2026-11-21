/**
 * The Book of Advancements: use it to open the advancements screen, or sneak
 * and use it for the menu (progress list, own pop-ups, admin menu).
 */
import { system } from "@minecraft/server";
import { CustomForm, ObservableBoolean } from "@minecraft/server-ui";
import { onAfter } from "../core/events.js";
import { enabledTabs, tabAdvancements } from "../core/registry.js";
import { recordOf } from "../core/store.js";
import { openScreen } from "../ui/screen.js";
import { showInProgress } from "../ui/inProgress.js";
import { NO_TOASTS_TAG } from "./notify.js";
import { showAdminMenu, isAdmin, present, go } from "./admin.js";
import { BOOK } from "./lectern.js";

const LECTERNS = new Set(["minecraft:lectern", "ba:advancement_lectern"]);
const text = (key) => ({ translate: key });
const tr = (key, ...args) => ({ translate: key, with: { rawtext: args.map((a) => ({ text: String(a) })) } });

/**
 * The book's sneak menu, in the data-driven UI like the admin menu: how far you've got, the
 * screen, your in-progress list, your own pop-ups (saved as you flip it) and, for operators,
 * the admin menu. DDUI buttons and toggles show text only, so descriptions are tooltips.
 */
export async function showBookMenu(player) {
  const record = recordOf(player);
  const all = enabledTabs().flatMap((t) => tabAdvancements(t.id));
  const done = all.filter((a) => record.isDone(a.id)).length;
  const toasts = new ObservableBoolean(!player.hasTag(NO_TOASTS_TAG), { clientWritable: true });
  toasts.subscribe((on) => {
    if (!player.isValid) return;
    if (on) player.removeTag(NO_TOASTS_TAG);
    else player.addTag(NO_TOASTS_TAG);
  });
  const form = new CustomForm(player, text("ba.book.menu.title"));
  form
    .label(tr("ba.book.dd.summary", done, all.length))
    .divider()
    .button(text("ba.book.dd.advancements"), () => go(form, () => openScreen(player)), { tooltip: text("ba.book.dd.advancements.tip") })
    .button(text("ba.book.dd.in_progress"), () => go(form, () => showInProgress(player)), { tooltip: text("ba.book.dd.in_progress.tip") })
    .toggle(text("ba.book.dd.toasts"), toasts, { description: text("ba.book.dd.toasts.tip") });
  if (isAdmin(player)) form.divider().button(text("ba.book.dd.admin"), () => go(form, () => showAdminMenu(player)), { tooltip: text("ba.book.dd.admin.tip") });
  form.closeButton();
  await present(form);
}

export function startBook() {
  onAfter("itemUse", (ev) => {
    if (ev.itemStack?.typeId !== BOOK) return;
    const player = ev.source;
    // Using the book on a lectern places it there instead (handled in lectern.js).
    try {
      if (LECTERNS.has(player.getBlockFromViewDirection({ maxDistance: 7 })?.block.typeId)) return;
    } catch {
      // No block in view.
    }
    const sneaking = player.isSneaking;
    system.run(() => (sneaking ? showBookMenu(player) : openScreen(player)));
  });
}
