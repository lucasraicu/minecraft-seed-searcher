/**
 * Slash commands.
 *
 *   /ba:advancements                     open the advancement screen
 *   /ba:progress                         list advancements in progress
 *   /ba:admin                            admin menu (game directors)
 *   /ba:grant <players> <advancement>    grant ("everything", a tab id or an advancement id)
 *   /ba:revoke <players> <advancement>   revoke (same targets)
 */
import { system, CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus } from "@minecraft/server";
import { allAdvancements, getAdvancement, resolveLegacyId, getTab, tabAdvancements } from "../core/registry.js";
import { grant, revoke } from "../core/progress.js";
import { openScreen } from "../ui/screen.js";
import { showInProgress } from "../ui/inProgress.js";
import { showAdminMenu } from "./admin.js";
import { log } from "../core/log.js";

/**
 * Finds advancements matching a command argument.
 * @returns {import("../core/registry.js").Advancement[]}
 */
export function resolveTargets(query) {
  const q = String(query ?? "").trim();
  if (!q) return [];
  if (q === "everything" || q === "*") return allAdvancements();
  const tab = getTab(q) ?? getTab(`minecraft:${q}`) ?? getTab(`bedrock:${q}`);
  if (tab) return tabAdvancements(tab.id);
  const exact = getAdvancement(q) ?? getAdvancement(`minecraft:${q}`) ?? getAdvancement(`bedrock:${q}`);
  if (exact) return [exact];
  const legacy = resolveLegacyId(q);
  if (legacy) return [getAdvancement(legacy)];
  const suffix = allAdvancements().filter((a) => a.id.endsWith(`/${q}`) || a.id.endsWith(`:${q}`));
  return suffix.length === 1 ? suffix : [];
}

function playerOf(origin) {
  const e = origin.sourceEntity ?? origin.initiator;
  return e?.typeId === "minecraft:player" ? e : undefined;
}

const ok = (message) => ({ status: CustomCommandStatus.Success, message });
const fail = (message) => ({ status: CustomCommandStatus.Failure, message });

export function registerCommands() {
  system.beforeEvents.startup.subscribe(({ customCommandRegistry: reg }) => {
    reg.registerCommand(
      { name: "ba:advancements", description: "Open the advancements screen", permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false },
      (origin) => {
        const player = playerOf(origin);
        if (!player) return fail("Run this as a player");
        system.run(() => openScreen(player));
        return ok();
      },
    );

    reg.registerCommand(
      { name: "ba:progress", description: "List advancements you have started", permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false },
      (origin) => {
        const player = playerOf(origin);
        if (!player) return fail("Run this as a player");
        system.run(() => showInProgress(player));
        return ok();
      },
    );

    reg.registerCommand(
      { name: "ba:admin", description: "BedrockAdvancements admin menu", permissionLevel: CommandPermissionLevel.GameDirectors, cheatsRequired: false },
      (origin) => {
        const player = playerOf(origin);
        if (!player) return fail("Run this as a player");
        system.run(() => showAdminMenu(player));
        return ok();
      },
    );

    for (const action of ["grant", "revoke"]) {
      reg.registerCommand(
        {
          name: `ba:${action}`,
          description: `${action === "grant" ? "Grant" : "Revoke"} advancements: an id, a tab id or "everything"`,
          permissionLevel: CommandPermissionLevel.GameDirectors,
          cheatsRequired: true,
          mandatoryParameters: [
            { name: "players", type: CustomCommandParamType.PlayerSelector },
            { name: "advancement", type: CustomCommandParamType.String },
          ],
        },
        (origin, players, query) => {
          const targets = resolveTargets(query);
          if (!targets.length) {
            const q = String(query ?? "").trim();
            const similar = allAdvancements().filter((a) => a.id.endsWith(`/${q}`) || a.id.endsWith(`:${q}`));
            if (similar.length > 1) return fail(`"${q}" matches several advancements. Use the full id in quotes: ${similar.map((a) => `"${a.id}"`).join(" or ")}`);
            return fail(`No advancement or tab matches "${query}"`);
          }
          if (!players?.length) return fail("No players matched");
          system.run(() => {
            let changed = 0;
            for (const p of players) {
              if (!p.isValid) continue;
              for (const adv of targets) changed += (action === "grant" ? grant(p, adv.id, "command") : revoke(p, adv.id)) ? 1 : 0;
            }
            log.info(`${action}: ${changed} change(s) for ${players.length} player(s), query "${query}"`);
          });
          return ok(`${action === "grant" ? "Granting" : "Revoking"} ${targets.length} advancement(s) for ${players.length} player(s)`);
        },
      );
    }
  });
}
