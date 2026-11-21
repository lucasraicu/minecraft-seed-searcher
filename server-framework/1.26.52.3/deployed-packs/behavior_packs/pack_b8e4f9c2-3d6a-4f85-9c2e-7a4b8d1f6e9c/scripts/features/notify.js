/**
 * What happens when an advancement is completed: toast, chat announcement,
 * XP reward and any custom rewards.
 */
import { world, system } from "@minecraft/server";
import { onComplete } from "../core/progress.js";
import { getSetting } from "../core/settings.js";
import { getTab } from "../core/registry.js";
import { showToast } from "../ui/toast.js";
import { rawOf } from "../ui/text.js";
import { guard } from "../core/log.js";

/** Players can turn their own toasts off from the book menu. */
export const NO_TOASTS_TAG = "ba:notifications_disabled";

const ANNOUNCE_KEY = { task: "ba.broadcast.advancement", goal: "ba.broadcast.goal", challenge: "ba.broadcast.challenge", achievement: "ba.broadcast.achievement" };

/** Bedrock achievements use their own toast and wording. */
export function categoryOf(adv) {
  return getTab(adv.tab)?.style === "achievement" ? "achievement" : adv.frame;
}

export function startNotifications() {
  onComplete(({ player, advancement: adv, source }) => {
    if (!player) return;
    const category = categoryOf(adv);
    if (adv.toast && getSetting("toasts") && !player.hasTag(NO_TOASTS_TAG)) showToast(player, category, adv.title, adv.icon);
    if (adv.announce && getSetting("announce")) {
      world.sendMessage({ rawtext: [{ translate: ANNOUNCE_KEY[category], with: { rawtext: [{ text: player.name }, rawOf(adv.title)] } }] });
    }
    if (source === "criteria" || source === "command") {
      system.run(() => {
        if (!player.isValid) return;
        if (adv.rewards.xp > 0 && getSetting("xpRewards")) guard("xp reward", () => player.addExperience(adv.rewards.xp));
        if (adv.rewards.run) guard(`reward of ${adv.id}`, () => adv.rewards.run(player));
        for (const cmd of adv.rewards.commands ?? []) guard(`reward command of ${adv.id}`, () => player.runCommand(cmd));
      });
    }
  });
}
