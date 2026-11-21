/**
 * Discord announcements through BedrockRelay (https://bedrockrelay.com).
 *
 * Relay's pack announces itself with the "discord:ready" script event; after that each
 * completion is sent as a "discord:embed" (Relay posts it to channels with the
 * "Other addons" event on). Discord can't read lang keys, so
 * titles are resolved to English (plugins can add strings with BA.english()).
 */
import { system } from "@minecraft/server";
import { onComplete } from "../core/progress.js";
import { onScriptEvent } from "../core/events.js";
import { getSetting } from "../core/settings.js";
import { log, guard } from "../core/log.js";
import { isLangKey } from "../ui/text.js";
import { categoryOf } from "./notify.js";
import { EN } from "../generated/en.js";

// bedrockadvancements.com serves every icon below enlarged for Discord (site/server/icons.js).
const ICON_BASE = "https://bedrockadvancements.com/icons/";
const extra = new Map();
let relayReady = false;

/** Adds English strings for lang keys used by a plugin's titles and descriptions. */
export function addEnglish(strings) {
  for (const [k, v] of Object.entries(strings)) extra.set(k, String(v));
}

export function english(text) {
  if (!isLangKey(text)) return String(text ?? "");
  return extra.get(text) ?? EN[text] ?? text;
}

/** Public URL of the advancement's icon: its own `discordIcon` (a creator pack's image), or the site's copy. */
function iconUrl(adv) {
  if (adv.discordIcon) return adv.discordIcon;
  const icon = String(adv.icon ?? "").replace(/\.png$/, "");
  return /^textures\/(ba|items|blocks)\/[a-z0-9_/]+$/.test(icon) ? `${ICON_BASE}${icon}.png` : undefined;
}

const STYLE = {
  task: { color: 0x55ff55, title: "Advancement Made!", verb: "has made the advancement" },
  goal: { color: 0xffd700, title: "Goal Reached!", verb: "has reached the goal" },
  challenge: { color: 0xa020f0, title: "Challenge Complete!", verb: "has completed the challenge" },
  achievement: { color: 0x55ff55, title: "Achievement Get!", verb: "has earned the achievement" },
};

export function isRelayReady() {
  return relayReady;
}

export function startDiscord() {
  onScriptEvent("discord:ready", () => {
    if (!relayReady) log.debug("BedrockRelay detected: completions will be posted to Discord");
    relayReady = true;
  });
  onComplete(({ player, record, advancement: adv, source }) => {
    if (!relayReady || !getSetting("discord") || !adv.announce || source === "api") return;
    guard("discord embed", () => {
      const style = STYLE[categoryOf(adv)] ?? STYLE.task;
      const name = player?.name ?? record.name;
      const embed = {
        author: "Bedrock Advancements",
        embed: {
          title: style.title,
          description: `${name} ${style.verb} **${english(adv.title)}**\n\n*${english(adv.description)}*`,
          color: style.color,
        },
      };
      const url = iconUrl(adv);
      if (url) embed.embed.thumbnail = { url };
      system.sendScriptEvent("discord:embed", JSON.stringify(embed));
    });
  });
}
