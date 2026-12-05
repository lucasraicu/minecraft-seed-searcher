import { configureTestStreak } from './streak_test_mode.js';
import { financialServices } from './financial_gameplay.js';
import { clearPortableIssuance } from './portable_items.js';
import {openCommunityLink} from './community_links.js';
import {openRulesGuide} from './rules_guide_ui.js';
import {openStartGuide} from './start_guide.js';
/**
 * Central Bank & Player Economy — Custom Commands, Chat Aliases & Leaderboard Broadcasts
 * Registers namespaced custom commands via actualCustomCommandRegistry during startup beforeEvents.
 * Implements strict PlayerPermissionLevel.Operator checks, distinct console origin handling,
 * bang chat aliases (!rich, !bal, !bank, !shop), rate-limited leaderboard, and 30-min broadcasts.
 */

import {
  world,
  system,
  type Player,
  PlayerPermissionLevel,
  CommandPermissionLevel,
  CustomCommandParamType,
  CustomCommandSource,
  CustomCommandStatus,
  type CustomCommandOrigin,
  type CustomCommandResult,
  type CustomCommandRegistry,
} from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";
import { getRankedLeaderboard } from "./leaderboard_ui.js";
import { openAdminMenu } from "./admin_ui.js";
import { handleCombatChatCommand } from "./combat_integration.js";
import { getVerifiedWealthRanking } from "./verified_wealth_snapshot.js";
import {
  createDailyWealthAnnouncementScheduler,
  createBedrockWorldDayPort,
  createBedrockAudiencePort,
  createBedrockBroadcastPort,
  createBedrockDynamicPropertyStoragePort,
  type RankedWealthEntry,
  type RankingSnapshotResult,
} from "./daily_wealth_announcements.js";

// Rate limiting for !rich / !leaderboard (10 seconds cooldown per player)
const richCooldowns = new Map<string, number>();
const RICH_COOLDOWN_MS = 10_000;

let registeredPlatform: EconomyPlatform | undefined;

/**
 * Stores the platform reference once world is ready.
 */
export function setGameplayPlatform(platform: EconomyPlatform): void {
  registeredPlatform = platform;
}

/**
 * Registers namespaced custom commands during system.beforeEvents.startup.
 * cheatsRequired is strictly false.
 */
export function registerCustomCommands(registry: CustomCommandRegistry): void {
  // 1. /economy:bank
  registry.registerCommand(
    {
      name: "economy:bank",
      description: "Inspect Central Bank status or view teller information.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    (origin: CustomCommandOrigin): CustomCommandResult => {
      const platform = registeredPlatform;
      if (!platform) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Central Bank engine initializing...",
        };
      }

      const status = platform.status();
      const state = platform.bank.getState();
      const isMaint = platform.bank.isMaintenance();

      const msg =
        `§6[Central Bank]§r Status: §f${status}§r | Maintenance: §f${isMaint ? "§cENABLED" : "§aDISABLED"}§r\n` +
        (state
          ? `§7Location: §f(${state.cx}, ${state.origin.y}, ${state.cz}) §7in §f${state.dimension}§r`
          : `§eBank structure uncommissioned.`);

      if (origin.sourceType === CustomCommandSource.Entity && origin.sourceEntity) {
        const player = origin.sourceEntity as Player;
        if (player.isValid && player.typeId === "minecraft:player") {
          player.sendMessage(msg);
          return { status: CustomCommandStatus.Success };
        }
      }

      return { status: CustomCommandStatus.Success, message: msg };
    }
  );

  // 2. /economy:balance
  registry.registerCommand(
    {
      name: "economy:balance",
      description: "View your personal coin balance, diamond equivalent, and recovery status.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    (origin: CustomCommandOrigin): CustomCommandResult => {
      const platform = registeredPlatform;
      if (!platform) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Central Bank engine initializing...",
        };
      }

      if (origin.sourceType !== CustomCommandSource.Entity || !origin.sourceEntity) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Command /economy:balance must be executed by a player.",
        };
      }

      const player = origin.sourceEntity as Player;
      if (!player.isValid || player.typeId !== "minecraft:player") {
        return { status: CustomCommandStatus.Failure, message: "Invalid player entity." };
      }

      const accountId = platform.account(player);
      const balRes = platform.engine.getBalance(accountId);
      if (!balRes.ok) return { status: CustomCommandStatus.Failure, message: `Account unavailable: ${balRes.error.message}` };
      const coins = balRes.value.coins;
      const diamonds = coins / 10;
      const recoveries = platform.engine.getRecoveryEntries(accountId).filter((r) => r.status === "PENDING").length;

      let msg = `§6[Central Bank]§r Available: §6${coins.toLocaleString()} coins §7(§b${diamonds.toLocaleString()} diamonds§7)\n§7Pending: §6${balRes.value.pendingCoins.toLocaleString()} coins §7— collect at the bank\n§7Total wealth: §6${balRes.value.totalWealth.toLocaleString()} coins`;
      if (recoveries > 0) {
        msg += `\n§d⚠ You have ${recoveries} quarantined item(s) awaiting claim at the Bank Teller!`;
      }

      player.sendMessage(msg);
      return { status: CustomCommandStatus.Success };
    }
  );

  // 3. /economy:leaderboard
  registry.registerCommand(
    {
      name: "economy:leaderboard",
      description: "View top server accounts and circulating currency supply.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    (origin: CustomCommandOrigin): CustomCommandResult => {
      const platform = registeredPlatform;
      if (!platform) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Central Bank engine initializing...",
        };
      }

      const player =
        origin.sourceType === CustomCommandSource.Entity && origin.sourceEntity
          ? (origin.sourceEntity as Player)
          : undefined;

      executeLeaderboardCommand(player, platform);
      return { status: CustomCommandStatus.Success };
    }
  );

  // 4. /economy:shop
  registry.registerCommand(
    {
      name: "economy:shop",
      description: "Market stall help and administrative foreclosure controls.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    (origin: CustomCommandOrigin): CustomCommandResult => {
      const msg =
        `§6[Market Stalls]§r Visit the Central Bank to claim a market stall and list goods.\n` +
        `§7Commands: §f/economy:balance§7, §f/economy:leaderboard§7, §f/economy:bank§7.\n` +
        `§7Operators can foreclose abandoned stalls via §f/economy:admin foreclose <stall_id> <reason>§7.`;

      if (origin.sourceType === CustomCommandSource.Entity && origin.sourceEntity) {
        const player = origin.sourceEntity as Player;
        if (player.isValid && player.typeId === "minecraft:player") {
          player.sendMessage(msg);
          return { status: CustomCommandStatus.Success };
        }
      }

      return { status: CustomCommandStatus.Success, message: msg };
    }
  );

  // 5. /economy:admin
  registry.registerCommand(
    {
      name: "economy:admin",
      description: "Central Bank administrative tools (Operators only).",
      permissionLevel: CommandPermissionLevel.GameDirectors,
      cheatsRequired: false,
      optionalParameters: [
        { name: "action", type: CustomCommandParamType.String },
        { name: "arg1", type: CustomCommandParamType.String },
        { name: "arg2", type: CustomCommandParamType.String },
        { name: "arg3", type: CustomCommandParamType.String },
      ],
    },
    (origin: CustomCommandOrigin, action?: string, arg1?: string, arg2?: string, arg3?: string): CustomCommandResult => {
      const platform = registeredPlatform;
      if (!platform) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Central Bank engine initializing...",
        };
      }

      // STRICT PERMISSION CHECK: Must be Server (Console) or Player with Operator permission level
      const isConsole = origin.sourceType === CustomCommandSource.Server;
      let player: Player | undefined;

      if (!isConsole) {
        if (origin.sourceType !== CustomCommandSource.Entity || !origin.sourceEntity) {
          return {
            status: CustomCommandStatus.Failure,
            message: "Administrative commands require Operator permissions.",
          };
        }
        player = origin.sourceEntity as Player;
        if (!player.isValid || player.typeId !== "minecraft:player") {
          return {
            status: CustomCommandStatus.Failure,
            message: "Administrative commands require a valid player or server console.",
          };
        }
        // REAL PlayerPermissionLevel check on every invocation!
        if (player.playerPermissionLevel !== PlayerPermissionLevel.Operator) {
          player.sendMessage("§cYou must be a server Operator to use Central Bank admin tools.");
          return {
            status: CustomCommandStatus.Failure,
            message: "Permission denied: Player is not an Operator.",
          };
        }
      }

      const adminId = player ? player.name : "ServerConsole";

      // If player executed without action, open Admin UI form
      if (player && (!action || action === "menu")) {
        console.warn("[ECONOMY_ADMIN] route=slash operator=true");
        system.run(() => {
          void openAdminMenu(player!, platform);
        });
        return { status: CustomCommandStatus.Success };
      }

      // Handle CLI subactions for Console or Operator
      return handleAdminCliCommand(adminId, action, arg1, arg2, arg3, platform, player);
    }
  );
}

/**
 * Handles CLI execution of /economy:admin for Console and Operators.
 */
export function handleAdminCliCommand(
  adminId: string,
  action?: string,
  arg1?: string,
  arg2?: string,
  arg3?: string,
  platform?: EconomyPlatform,
  player?: Player
): CustomCommandResult {
  if (!platform) {
    return { status: CustomCommandStatus.Failure, message: "Platform unavailable." };
  }

  const act = action?.toLowerCase();

  switch (act) {
    case "teststreak": {
      if (!player?.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator || !arg1) {
        return { status: CustomCommandStatus.Failure, message: 'Operator usage: /economy:admin teststreak <enable|disable|0|3|5|7> [online gamertag]' };
      }
      system.run(() => {
        if (!player.isValid) return;
        try {
          const target = arg2 ? world.getAllPlayers().find(candidate => candidate.name.toLowerCase() === arg2.toLowerCase()) : player;
          if (!target) throw Error('The player must be online');
          const finance = financialServices();
          const targetAccount=finance&&platform.account(target);
          const inWilderness = !!targetAccount && finance?.classify?.(target) === 'WILDERNESS' &&
            !finance.combat.isArenaAdmitted(targetAccount) && (finance.combatTagUntil?.(targetAccount)??0)<=Date.now() &&
            !finance.combatLog?.recovery.blocksGameplay(targetAccount);
          player.sendMessage(configureTestStreak(player, target, arg1.toLowerCase(), inWilderness));
        } catch (error) {
          player.sendMessage(String(error));
        }
      });
      return { status: CustomCommandStatus.Success };
    }
    case "reissueitem": {
      if (!player?.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator || !arg1 || !arg2) {
        return { status: CustomCommandStatus.Failure, message: 'Operator usage: /economy:admin reissueitem <online gamertag> <item id>' };
      }
      system.run(() => {
        if (!player.isValid) return;
        try {
          const target = world.getAllPlayers().find(candidate => candidate.name.toLowerCase() === arg1.toLowerCase());
          if (!target) throw Error('The player must be online');
          const changed = clearPortableIssuance(player, target, arg2);
          player.sendMessage(changed ? 'Cleared one issuance record. The next inventory refresh checks for the item.' : 'No issuance record exists for that player and item.');
        } catch (error) {
          player.sendMessage(String(error));
        }
      });
      return { status: CustomCommandStatus.Success };
    }
    case "status": {
      const diag = platform.engine.getDiagnostics();
      const isMaint = platform.bank.isMaintenance();
      const comm = platform.engine.getBankCommission();

      const out =
        `§6--- Central Bank Status ---\n` +
        `§7Health: §f${diag.healthy ? "§aHEALTHY" : "§cUNHEALTHY"}\n` +
        `§7Maintenance: §f${isMaint ? "§cENABLED" : "§aDISABLED"}\n` +
        `§7Commissioned: §f${comm?.commissioned ? "§aYES" : "§cNO"}\n` +
        `§7Total Accounts: §f${diag.totalAccounts}\n` +
        `§7Circulating Coins: §6${diag.totalCoins.toLocaleString()}\n` +
        `§7Reserve Diamonds: §b${diag.reserveDiamonds.toLocaleString()}\n` +
        `§7Active Stalls / Lots: §f${diag.activeStalls} / ${diag.activeLots}\n` +
        `§7Quarantined Items: §f${diag.quarantineCount} (${diag.pendingQuarantineCount} pending)`;

      if (player) player.sendMessage(out);
      return { status: CustomCommandStatus.Success, message: out };
    }

    case "maintenance": {
      const setting = arg1?.toLowerCase();
      if (setting !== "enable" && setting !== "disable") {
        return {
          status: CustomCommandStatus.Failure,
          message: "Usage: /economy:admin maintenance <enable|disable>",
        };
      }
      const enable = setting === "enable";
      if (!player) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Maintenance toggle requires player operator context.",
        };
      }
      platform.bank.setMaintenance(player, enable);
      const out = `§6[Central Bank]§r Maintenance mode set to §f${enable ? "§cENABLED" : "§aDISABLED"}§r.`;
      player.sendMessage(out);
      return { status: CustomCommandStatus.Success, message: out };
    }

    case "give":
    case "take": {
      const targetAccount = arg1;
      const rawAmount = arg2;
      const reason = arg3 || "Admin adjustment";

      if (!targetAccount || !rawAmount) {
        return {
          status: CustomCommandStatus.Failure,
          message: `Usage: /economy:admin ${act} <targetAccount> <amount> [reason]`,
        };
      }

      const amount = Number(rawAmount);
      // STRICT RULE: Multiples of 10 coins!
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount % 10 !== 0) {
        const err = `Amount must be a positive integer multiple of 10 coins (e.g. 10, 20, 100). Received: ${rawAmount}`;
        if (player) player.sendMessage(`§c${err}`);
        return { status: CustomCommandStatus.Failure, message: err };
      }

      const res =
        act === "give"
          ? platform.engine.adminGiveCoins(adminId, targetAccount, amount, reason)
          : platform.engine.adminTakeCoins(adminId, targetAccount, amount, reason);

      if (!res.ok) {
        const err = `Operation failed: ${res.error.message}`;
        if (player) player.sendMessage(`§c${err}`);
        return { status: CustomCommandStatus.Failure, message: err };
      }

      platform.bank.refreshDisplays();
      const out =
        `§a[Admin] ${act.toUpperCase()} ${amount} coins for ${targetAccount} committed.\n` +
        `New Balance: ${res.value.newBalanceCoins} coins | New Reserve: ${res.value.newReserveDiamonds} diamonds.`;

      if (player) player.sendMessage(out);
      return { status: CustomCommandStatus.Success, message: out };
    }

    case "foreclose": {
      const stallId = arg1;
      const reason = arg2 || "Admin foreclosure";

      if (!stallId) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Usage: /economy:admin foreclose <stall_id> [reason]",
        };
      }

      const res = platform.engine.forecloseStall(adminId, stallId, reason);
      if (!res.ok) {
        const err = `Foreclosure failed: ${res.error.message}`;
        if (player) player.sendMessage(`§c${err}`);
        return { status: CustomCommandStatus.Failure, message: err };
      }

      platform.stallSelection?.reconcile();
      platform.bank.refreshDisplays();
      const out =
        `§a[Admin] Stall ${stallId} foreclosed.\n` +
        `Lots foreclosed: ${res.value.lotsForeclosed} | Goods moved to recovery: ${res.value.quarantinedItemCount}.`;

      if (player) player.sendMessage(out);
      return { status: CustomCommandStatus.Success, message: out };
    }

    default:
      return {
        status: CustomCommandStatus.Failure,
        message: "Available subcommands: status, maintenance <enable|disable>, give, take, foreclose, menu.",
      };
  }
}

/**
 * Initializes chat listeners (for bang aliases !rich, !bal, !bank, !shop)
 * and periodic 30-minute leaderboard broadcasts.
 */
export function initializeChatAndBroadcasts(platform: EconomyPlatform): void {
  setGameplayPlatform(platform);

  // Hook chatSend beforeEvent if supported on this Bedrock runtime
  const beforeEvents = world.beforeEvents as unknown as Record<string, unknown> | undefined;
  if (beforeEvents && typeof beforeEvents["chatSend"] === "object" && beforeEvents["chatSend"] !== null) {
    const chatSignal = beforeEvents["chatSend"] as {
      subscribe: (cb: (ev: { sender: Player; message: string; cancel: boolean }) => void) => void;
    };

    chatSignal.subscribe((ev) => {
      const msg = ev.message.trim();
      if (!msg.startsWith("!")) return;

      const lower = msg.toLowerCase();
      if (
        lower === "!rich" ||
        lower === "!leaderboard" ||
        lower === "!bal" ||
        lower === "!balance" ||
        lower === "!bank" ||
        lower === "!claims" || lower === "!help" || lower === "!rules" || lower === "!shop" ||
        lower === "!admin" ||
        lower === "!arena" ||
        lower === "!colosseum" ||
        lower === "!leavepractice" ||
        lower === "!bounty" ||
        lower === "!bounties" ||
        lower === "!mega" ||
        lower === "!lottery" ||
        lower === "!daily" ||
        lower === "!profile" || lower === "!team" || lower === "!teams" || lower === "!crowns" || lower === "!teamcache" ||
        lower === "!treasury" ||
        lower === "!auction" ||
        lower === "!auctionclaims" ||
        lower === "!slayer" ||
        lower === "!glory"
      ) {
        // CANCELED: suppress public chat broadcast of command
        ev.cancel = true;
        const sender = ev.sender;
        if (lower === "!admin") console.warn("[ECONOMY_ADMIN] chat received");
        system.run(() => {
          handleChatAlias(sender, msg, platform);
        });
      }
    });
    console.warn("[ECONOMY_COMMANDS] chat aliases subscribed");
  } else {
    // If chatSend beforeEvent is not exposed in the runtime, inform on startup
    // Players use native /economy:* custom slash commands instead
  }

  // Daily-only world-day wealth announcement scheduler (observes world-day transitions every 20 ticks)
  // Approved spec removes old 30-min parallel broadcast while preserving on-demand player command aliases.
  try {
    const dailyScheduler = createDailyWealthAnnouncementScheduler({
      worldId: "overworld",
      worldDayPort: createBedrockWorldDayPort(world),
      audiencePort: createBedrockAudiencePort(world),
      broadcastPort: createBedrockBroadcastPort(world),
      rankingSnapshotPort: {
        getWealthRanking(): RankingSnapshotResult {
          return getVerifiedWealthRanking(platform);
        },
      },
      storagePort: createBedrockDynamicPropertyStoragePort(world),
    });

    dailyScheduler.install();
  } catch (err) {
    console.warn(`[ECONOMY] Failed to initialize daily wealth scheduler: ${String(err)}`);
  }
}

/**
 * Handles chat bang aliases.
 */
function handleChatAlias(sender: Player, message: string, platform: EconomyPlatform): void {
  if (!sender.isValid) return;
  const parts = message.split(" ");
  const cmd = parts[0].toLowerCase();

  switch (cmd) {
    case "!claims":
      void openCommunityLink(sender,'claims');break;
    case "!help":
      void openStartGuide(sender).catch(error=>console.warn('[Start guide] '+String(error)));break;
    case "!admin":
      console.warn(`[ECONOMY_ADMIN] route=chat operator=${sender.playerPermissionLevel === PlayerPermissionLevel.Operator}`);
      if (sender.playerPermissionLevel !== PlayerPermissionLevel.Operator) {
        sender.sendMessage("§cYou must be a server Operator to use Central Bank admin tools.");
        return;
      }
      sender.sendMessage("§7[Admin] Opening menu; close chat if it is still open.");
      void openAdminMenu(sender, platform);
      break;

    case "!rich":
    case "!leaderboard":
      executeLeaderboardCommand(sender, platform);
      break;

    case "!bal":
    case "!balance": {
      const accountId = platform.account(sender);
      const balRes = platform.engine.getBalance(accountId);
      if (!balRes.ok) {
        sender.sendMessage(`§cAccount unavailable: ${balRes.error.message}. Try again later.`);
        return;
      }
      const coins = balRes.value.coins;
      const diamonds = coins / 10;
      const recoveries = platform.engine.getRecoveryEntries(accountId).filter((r) => r.status === "PENDING").length;

      let msg = `§6[Central Bank]§r Available: §6${coins.toLocaleString()} coins §7(§b${diamonds.toLocaleString()} diamonds§7)\n§7Pending: §6${balRes.value.pendingCoins.toLocaleString()} coins §7— collect at the bank\n§7Total wealth: §6${balRes.value.totalWealth.toLocaleString()} coins`;
      if (recoveries > 0) {
        msg += `\n§d⚠ You have ${recoveries} quarantined item(s) awaiting claim at the Bank Teller!`;
      }
      sender.sendMessage(msg);
      break;
    }

    case "!bank": {
      const status = platform.status();
      const state = platform.bank.getState();
      const isMaint = platform.bank.isMaintenance();

      sender.sendMessage(
        `§6[Central Bank]§r Status: §f${status}§r | Maintenance: §f${isMaint ? "§cENABLED" : "§aDISABLED"}§r\n` +
        (state
          ? `§7Location: §f(${state.cx}, ${state.origin.y}, ${state.cz}) in §f${state.dimension}§r`
          : `§eBank structure uncommissioned.`)
      );
      break;
    }

    case "!rules":
      void openRulesGuide(sender, platform, { retryOnBusy: true });
      break;

    case "!shop": {
      sender.sendMessage(
        `§6[Market Stalls]§r Visit the Central Bank to claim a stall and list items.\n` +
        `§7Commands: §f!balance§7, §f!rich§7, §f!bank§7.`
      );
      break;
    }

    default:
      void handleCombatChatCommand(sender, cmd);
      break;
  }
}

/**
 * Broadcasts top 5 accounts in public chat and sends private own rank line to the requester.
 */
function executeLeaderboardCommand(player: Player | undefined, platform: EconomyPlatform): void {
  const now = Date.now();

  // Cooldown check if invoked by player
  if (player) {
    const lastTime = richCooldowns.get(player.id) ?? 0;
    if (now - lastTime < RICH_COOLDOWN_MS) {
      const remainingSec = Math.ceil((RICH_COOLDOWN_MS - (now - lastTime)) / 1000);
      player.sendMessage(`§7Please wait §e${remainingSec}s§7 before requesting the public leaderboard again.`);
      return;
    }
    richCooldowns.set(player.id, now);
  }

  const snapshot = getVerifiedWealthRanking(platform);
  if (snapshot.status !== "healthy") {
    const unavail = "§c[SMP Wealth Registry] Wealth rankings are temporarily unavailable.";
    if (player && player.isValid) player.sendMessage(unavail);
    else world.sendMessage(unavail);
    return;
  }

  const data = getRankedLeaderboard(platform);
  const top5 = data.entries.slice(0, 5);

  // Public broadcast: top 5 accounts and circulating supply
  let publicMsg = `§6[SMP Wealth Registry]§r Top Accounts:\n`;
  for (const e of top5) {
    publicMsg += ` §e#${e.rank} §f${e.displayName} §7— §6${e.coins.toLocaleString()} coins §7(§b${e.diamonds} dia§7)\n`;
  }
  publicMsg += `§7Circulating Supply: §6${data.totalCoins.toLocaleString()} coins §7(§b${data.totalDiamonds.toLocaleString()} diamonds§7)`;

  world.sendMessage(publicMsg);

  // Private line for requester
  if (player && player.isValid) {
    const myAccountId = platform.account(player);
    const myEntry = data.entries.find((e) => e.accountId === myAccountId);
    if (myEntry) {
      player.sendMessage(
        `§e[Your Wealth] §7Rank: §f#${myEntry.rank} §7| Balance: §6${myEntry.coins.toLocaleString()} coins §7(§b${myEntry.diamonds} diamonds§7, §a${myEntry.percentOfSupply} of supply§7)`
      );
    } else {
      player.sendMessage("§e[Your Wealth] §7No account recorded in registry.");
    }
  }
}
