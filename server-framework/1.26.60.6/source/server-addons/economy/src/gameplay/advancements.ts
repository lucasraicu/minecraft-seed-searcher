import {gameplayPlayers,afterGameplaySpawn,isMapSurveyor} from '../runtime/map_surveyor_identity.js';
/**
 * Central Bank & Player Economy — BedrockAdvancements (BA) Integration & Milestones Companion
 * Corrected external client protocol matching BA 2.0.6 bridge specifications.
 * Truthful milestone verification without false bed-tap/distance/vendor assumptions.
 */

import { PlayerPermissionLevel, ScriptEventSource, world, system, type Player, type Block } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";

export interface BATabDefinition {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly background?: string;
  readonly order?: number;
  readonly visibility?: "java" | "first" | "all";
}

export interface BAAdvancementCriterion {
  readonly trigger: string;
  readonly [key: string]: unknown;
}

export interface BAAdvancementDefinition {
  readonly id: string;
  readonly tab: string;
  readonly parent?: string;
  readonly title: string;
  readonly description: string;
  readonly icon: string;
  readonly frame?: "task" | "goal" | "challenge";
  readonly hidden?: boolean;
  readonly toast?: boolean;
  readonly announce?: boolean;
  readonly criteria?: Record<string, BAAdvancementCriterion>;
}

export interface BADefinitions {
  readonly tabs: BATabDefinition[];
  readonly advancements: BAAdvancementDefinition[];
  readonly english?: Record<string, string>;
}

export interface BACompletedEvent {
  readonly player: Player;
  readonly playerId: string;
  readonly id: string;
  readonly tab: string;
  readonly frame: string;
}

export interface ExternalMilestoneDiagnostic {
  readonly milestoneId: number;
  readonly id: string;
  readonly status: "pending_integration" | "operator_audited_only";
  readonly reason: string;
}

/**
 * Diagnostic record of external milestones requiring documented integration hooks.
 * Milestone 2 (VCMC), Milestone 4 (Homestead claim), and Milestone 6 (World Border repel)
 * do not falsely auto-grant without verified proof.
 */
export const EXTERNAL_MILESTONES_STATUS: Record<string, ExternalMilestoneDiagnostic> = {
  loud_and_clear: {
    milestoneId: 2,
    id: "server_milestones:loud_and_clear",
    status: "pending_integration",
    reason: "Requires documented VCMC proximity voice chat link verification hook via registerExternalHook() or awardVerifiedMilestone()",
  },
  staking_your_claim: {
    milestoneId: 4,
    id: "server_milestones:staking_your_claim",
    status: "pending_integration",
    reason: "Requires land claim ownership verification proof; automatic distance proxy removed to prevent false awards",
  },
  bounced_back: {
    milestoneId: 6,
    id: "server_milestones:bounced_back",
    status: "pending_integration",
    reason: "Requires documented world border collision/repel hook registration via registerExternalHook() or awardVerifiedMilestone()",
  },
};

export type ExternalMilestoneVerifier = (player: Player, eventData: unknown) => boolean;

export type MilestoneConfirmedListener = (player: Player, milestoneId: string) => void;
export type PendingRetryProvider = (player: Player) => void;

interface ExternalHookEntry {
  readonly milestone: string;
  readonly verifier?: ExternalMilestoneVerifier;
  readonly receiveProof?: ExternalMilestoneVerifier;
}

interface SleepCandidate {
  readonly player: Player;
  readonly bedLocation: { readonly x: number; readonly y: number; readonly z: number };
  readonly startTick: number;
  observedTick?: number;
}

export const CONFIRMED_MILESTONES_PROPERTY = "server_milestones:confirmed";
const LEGACY_STALKER_MILESTONE = "server_milestones:dont_blink";

export const ALLOWED_MILESTONE_IDS: readonly string[] = [
  "server_milestones:welcome_to_smp",
  "server_milestones:loud_and_clear",
  "server_milestones:night_owl",
  "server_milestones:staking_your_claim",
  "server_milestones:edge_of_known_world",
  "server_milestones:bounced_back",
  "server_milestones:nether_frontier",
  "server_milestones:open_for_business",
  "server_milestones:market_maker",
  "server_milestones:special_delivery",
  LEGACY_STALKER_MILESTONE,
  "server_milestones:central_banker",
  "server_milestones:back_in_stock",
  "server_milestones:help_wanted",
  "server_milestones:reliable_courier",
  "server_milestones:back_from_the_dead",
] as const;

export const ALLOWED_MILESTONE_SET = new Set<string>(ALLOWED_MILESTONE_IDS);

export const MAX_CONFIRMED_MILESTONES = ALLOWED_MILESTONE_IDS.length;
export const CURRENT_MILESTONE_IDS = ALLOWED_MILESTONE_IDS.filter(id => id !== LEGACY_STALKER_MILESTONE);
export const APPLICATION_UTF8_BUDGET = 1024;

/**
 * Calculates exact UTF-8 byte length of a string without Node Buffer or TextEncoder dependency.
 */
export function getUtf8ByteLength(str: string): number {
  if (typeof str !== "string") return 0;
  let bytes = 0;
  const len = str.length;
  for (let i = 0; i < len; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < len) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
          continue;
        }
      }
      bytes += 3;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function normalizeMilestoneId(id: string): string {
  return id.startsWith("server_milestones:") ? id : `server_milestones:${id}`;
}

/**
 * Official BedrockAdvancements external pack script client.
 * Strictly adheres to BA bridge protocol (~<key>:<i>/<n>:<part>) under Bedrock's 2048-char limit.
 */
export class BAClient {
  private readonly plugin: string;
  private readonly options?: { readonly pack?: string };
  private registeredDefinitions?: BADefinitions;
  private readonly completedListeners: ((e: BACompletedEvent) => void)[] = [];
  private readonly readyListeners: (() => void)[] = [];
  private listenerInstalled = false;
  private chunkCounter = 0;

  constructor(plugin: string, options?: { readonly pack?: string }) {
    this.plugin = plugin;
    this.options = options;
  }

  /**
   * Registers tabs and advancements with BedrockAdvancements.
   * Chunks large payloads using the exact ~key:i/n:part protocol.
   * Subscribes once to ba:ready and ba:completed events.
   */
  public register(definitions: BADefinitions): void {
    this.registeredDefinitions = definitions;
    this.sendRegistrationChunks(definitions);

    if (!this.listenerInstalled) {
      this.listenerInstalled = true;
      system.afterEvents.scriptEventReceive.subscribe((event) => {
        if (event.sourceType !== ScriptEventSource.Server || event.sourceEntity || (event as any).sourceBlock) return;
        if (event.id === "ba:ready") {
          if (this.registeredDefinitions) {
            this.sendRegistrationChunks(this.registeredDefinitions);
          }
          system.runTimeout(() => {
            for (const listener of this.readyListeners) {
              try {
                listener();
              } catch {
                // Ignore listener exceptions
              }
            }
          }, 2);
        } else if (event.id === "ba:completed") {
          try {
            const data = JSON.parse(event.message);
            if (!data || typeof data !== "object") return;

            const advId = typeof data.id === "string" ? data.id : "";
            const tab = typeof data.tab === "string" ? data.tab : "";
            const frame = typeof data.frame === "string" ? data.frame : "";
            const playerId = typeof data.playerId === "string" ? data.playerId : "";
            const playerName = typeof data.player === "string" ? data.player : "";

            if (!advId) return;

            const player = gameplayPlayers().find((p) => {
              if (!p.isValid) return false;
              if (playerId && p.id === playerId) return true;
              if (!playerId && playerName && p.name === playerName) return true;
              return false;
            });

            if (player) {
              const compEvent: BACompletedEvent = {
                player,
                playerId: playerId || player.id,
                id: advId,
                tab,
                frame,
              };
              for (const listener of this.completedListeners) {
                try {
                  listener(compEvent);
                } catch {
                  // Ignore listener exceptions
                }
              }
            }
          } catch {
            // Malformed, stale or unparseable ba:completed payload
          }
        }
      });
    }
  }

  /**
   * Serializes the full definitions payload once and splits across bounded chunks
   * using the bridge protocol ~<key>:<i>/<n>:<part> (max 2048 chars, 512 chunks cap).
   */
  public sendRegistrationChunks(definitions: BADefinitions, maxChunkChars = 1800): void {
    const payloadObj: Record<string, unknown> = {
      plugin: this.plugin,
      tabs: definitions.tabs,
      advancements: definitions.advancements,
    };
    if (this.options?.pack) {
      payloadObj.source = this.options.pack;
    }
    if (definitions.english) {
      payloadObj.english = definitions.english;
    }

    const serialized = JSON.stringify(payloadObj);
    if (!Number.isFinite(maxChunkChars)) throw new Error('Chunk limit must be finite');
    const effectiveLimit = Math.min(Math.max(Math.floor(maxChunkChars), 256), 2000);

    if (serialized.length <= effectiveLimit) {
      try {
        system.sendScriptEvent("ba:register", serialized);
      } catch {
        // Script event unavailable during early boot
      }
      return;
    }

    this.chunkCounter = (this.chunkCounter + 1) % 10000;
    const sanitizedPlugin = this.plugin.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 16) || "reg";
    const key = `${sanitizedPlugin}_${Date.now().toString(36)}_${this.chunkCounter}`;

    const headerReserve = 64;
    const sliceCapacity = effectiveLimit - headerReserve;
    const totalParts = Math.ceil(serialized.length / sliceCapacity);

    if (totalParts > 512) {
      throw new Error(`Definitions payload requires ${totalParts} chunks, exceeding BA 512 chunk limit`);
    }

    for (let i = 0; i < totalParts; i++) {
      const start = i * sliceCapacity;
      const part = serialized.slice(start, start + sliceCapacity);
      const chunkMessage = `~${key}:${i}/${totalParts}:${part}`;

      if (chunkMessage.length > 2048) {
        throw new Error(`Registration chunk exceeded 2048 character limit (${chunkMessage.length} chars)`);
      }

      try {
        system.sendScriptEvent("ba:register", chunkMessage);
      } catch {
        // Stop transmitting on engine script event error
        break;
      }
    }
  }

  public award(player: Player, id: string, criterion: string): boolean {
    if (!player.isValid) return false;
    try {
      system.sendScriptEvent(
        "ba:award",
        JSON.stringify({ player: player.name, id, criterion })
      );
      return true;
    } catch {
      return false;
    }
  }

  public grant(player: Player, id: string): boolean {
    if (!player.isValid) return false;
    try {
      system.sendScriptEvent(
        "ba:grant",
        JSON.stringify({ player: player.name, id })
      );
      return true;
    } catch {
      return false;
    }
  }

  public revoke(player: Player, id: string): boolean {
    if (!player.isValid) return false;
    try {
      system.sendScriptEvent(
        "ba:revoke",
        JSON.stringify({ player: player.name, id })
      );
      return true;
    } catch {
      return false;
    }
  }

  public emit(player: Player, event: string, data?: string | number): boolean {
    if (!player.isValid) return false;
    try {
      system.sendScriptEvent(
        "ba:event",
        JSON.stringify({ player: player.name, event, data, amount: 1 })
      );
      return true;
    } catch {
      return false;
    }
  }

  public open(player: Player, tabId: string): boolean {
    if (!player.isValid) return false;
    try {
      system.sendScriptEvent(
        "ba:open",
        JSON.stringify({ player: player.name, tab: tabId })
      );
      return true;
    } catch {
      return false;
    }
  }

  public onCompleted(callback: (e: BACompletedEvent) => void): void {
    this.completedListeners.push(callback);
  }

  public onReady(callback: () => void): void {
    this.readyListeners.push(callback);
  }
}

/**
 * Standard definitions for the unified Server Milestones tab (#1–#8).
 * Advancements use LOCAL IDs so BA namespace qualification does not double-prefix.
 */
export const SERVER_MILESTONES_DEFINITIONS: BADefinitions = {
  tabs: [
    {
      id: "server_milestones",
      title: "Server Milestones",
      icon: "textures/items/compass_item",
      background: "textures/blocks/stone",
      visibility: "all",
    },
  ],
  advancements: [
    {
      id: "welcome_to_smp",
      tab: "server_milestones",
      title: "Welcome to the SMP",
      description: "Join the server and step into the central starter town.",
      icon: "textures/items/compass_item",
      frame: "task",
      criteria: { join: { trigger: "event", event: "server_milestones:welcome" } },
    },
    {
      id: "loud_and_clear",
      tab: "server_milestones",
      title: "Loud & Clear",
      description: "Successfully link your account to VCMC proximity voice chat.",
      icon: "textures/items/record_cat",
      frame: "task",
      criteria: { link: { trigger: "event", event: "server_milestones:vcmc_linked" } },
    },
    {
      id: "night_owl",
      tab: "server_milestones",
      title: "Night Owl",
      description: "Sleep in a bed and help skip the night under the 25% sleep rule.",
      icon: "textures/items/bed_red",
      frame: "task",
      criteria: { sleep: { trigger: "event", event: "server_milestones:night_owl" } },
    },
    {
      id: "staking_your_claim",
      tab: "server_milestones",
      title: "Staking Your Claim",
      description: "Sleep in a bed at your own homestead outside the starter town (>200m).",
      icon: "textures/items/banner_pattern",
      frame: "goal",
      criteria: { claim: { trigger: "event", event: "server_milestones:homestead" } },
    },
    {
      id: "edge_of_known_world",
      tab: "server_milestones",
      title: "Edge of the Known World",
      description: "Discover and approach the Overworld 2048x2048 world border.",
      icon: "textures/items/ender_eye",
      frame: "challenge",
      criteria: { border: { trigger: "event", event: "server_milestones:ow_border" } },
    },
    {
      id: "bounced_back",
      tab: "server_milestones",
      title: "Bounced Back",
      description: "Get safely repelled by the world border particle wall.",
      icon: "textures/items/slimeball",
      frame: "task",
      criteria: { repel: { trigger: "event", event: "server_milestones:repelled" } },
    },
    {
      id: "nether_frontier",
      tab: "server_milestones",
      title: "Nether Frontier",
      description: "Reach the outer edge of the 1024x1024 Nether boundary.",
      icon: "textures/items/netherite_scrap",
      frame: "challenge",
      criteria: { nether: { trigger: "event", event: "server_milestones:nether_border" } },
    },
    {
      id: "open_for_business",
      tab: "server_milestones",
      title: "Open for Business",
      description: "List your first item lot for sale in a Central Bank market stall.",
      icon: "textures/items/emerald",
      frame: "goal",
      criteria: { list: { trigger: "event", event: "server_milestones:first_listing" } },
    },
    {
      id: "market_maker",
      tab: "server_milestones",
      parent: "open_for_business",
      title: "Market Maker",
      description: "Accumulate 500 coins in verified completed gross stall sales.",
      icon: "textures/items/gold_ingot",
      frame: "goal",
      criteria: { gross_sales: { trigger: "event", event: "server_milestones:market_maker" } },
    },
    {
      id: "special_delivery",
      tab: "server_milestones",
      parent: "welcome_to_smp",
      title: "Special Delivery",
      description: "Fulfill and deliver your first paid eligible Special Request.",
      icon: "textures/items/bundle",
      frame: "task",
      criteria: { fulfilled_request: { trigger: "event", event: "server_milestones:special_delivery" } },
    },
    {
      id: "dont_blink",
      tab: "server_milestones",
      parent: "welcome_to_smp",
      title: "Don't Blink",
      description: "Legacy milestone earned during a Stalker encounter.",
      icon: "textures/items/ender_pearl",
      frame: "challenge",
      hidden: true,
      toast: false,
      announce: false,
      criteria: { stalker_retreat: { trigger: "event", event: "server_milestones:dont_blink" } },
    },
    {
      id: "central_banker",
      tab: "server_milestones",
      parent: "open_for_business",
      title: "Central Banker",
      description: "Accumulate 500 verified wealth coins across available, pending, and funded request rewards.",
      icon: "textures/items/diamond",
      frame: "challenge",
      criteria: { verified_wealth: { trigger: "event", event: "server_milestones:central_banker" } },
    },
    {
      id: "back_in_stock",
      tab: "server_milestones",
      parent: "open_for_business",
      title: "Back in Stock",
      description: "Complete the first delivered sale of an auto-refilled restocked bundle.",
      icon: "textures/items/hopper",
      frame: "task",
      criteria: { auto_restock_sale: { trigger: "event", event: "server_milestones:back_in_stock" } },
    },
    {
      id: "help_wanted",
      tab: "server_milestones",
      parent: "special_delivery",
      title: "Help Wanted",
      description: "Have your own posted request fulfilled and paid by another player.",
      icon: "textures/items/sign",
      frame: "task",
      criteria: { request_paid: { trigger: "event", event: "server_milestones:help_wanted" } },
    },
    {
      id: "reliable_courier",
      tab: "server_milestones",
      parent: "special_delivery",
      title: "Reliable Courier",
      description: "Complete 5 distinct job requests total (same poster allowed).",
      icon: "textures/items/feather",
      frame: "goal",
      criteria: { requests_completed: { trigger: "event", event: "server_milestones:reliable_courier" } },
    },
    {
      id: "back_from_the_dead",
      tab: "server_milestones",
      parent: "welcome_to_smp",
      title: "Back from the Dead",
      description: "Use a Grave Key on your own nonempty grave to release stored items.",
      icon: "textures/items/totem",
      frame: "goal",
      criteria: { grave_released: { trigger: "event", event: "server_milestones:back_from_the_dead" } },
    },
  ],
  english: {
    "server_milestones.title": "Server Milestones",
    "server_milestones:welcome_to_smp.title": "Welcome to the SMP",
    "server_milestones:welcome_to_smp.description": "Join the server and step into the central starter town.",
    "server_milestones:loud_and_clear.title": "Loud & Clear",
    "server_milestones:loud_and_clear.description": "Successfully link your account to VCMC proximity voice chat.",
    "server_milestones:night_owl.title": "Night Owl",
    "server_milestones:night_owl.description": "Sleep in a bed and help skip the night under the 25% sleep rule.",
    "server_milestones:staking_your_claim.title": "Staking Your Claim",
    "server_milestones:staking_your_claim.description": "Sleep in a bed at your own homestead outside the starter town (>200m).",
    "server_milestones:edge_of_known_world.title": "Edge of the Known World",
    "server_milestones:edge_of_known_world.description": "Discover and approach the Overworld 2048x2048 world border.",
    "server_milestones:bounced_back.title": "Bounced Back",
    "server_milestones:bounced_back.description": "Get safely repelled by the world border particle wall.",
    "server_milestones:nether_frontier.title": "Nether Frontier",
    "server_milestones:nether_frontier.description": "Reach the outer edge of the 1024x1024 Nether boundary.",
    "server_milestones:open_for_business.title": "Open for Business",
    "server_milestones:open_for_business.description": "List your first item lot for sale in a Central Bank market stall.",
    "server_milestones:market_maker.title": "Market Maker",
    "server_milestones:market_maker.description": "Accumulate 500 coins in verified completed gross stall sales.",
    "server_milestones:special_delivery.title": "Special Delivery",
    "server_milestones:special_delivery.description": "Fulfill and deliver your first paid eligible Special Request.",
    "server_milestones:dont_blink.title": "Don't Blink",
    "server_milestones:dont_blink.description": "Legacy milestone earned during a Stalker encounter.",
    "server_milestones:central_banker.title": "Central Banker",
    "server_milestones:central_banker.description": "Accumulate 500 verified wealth coins across available, pending, and funded request rewards.",
    "server_milestones:back_in_stock.title": "Back in Stock",
    "server_milestones:back_in_stock.description": "Complete the first delivered sale of an auto-refilled restocked bundle.",
    "server_milestones:help_wanted.title": "Help Wanted",
    "server_milestones:help_wanted.description": "Have your own posted request fulfilled and paid by another player.",
    "server_milestones:reliable_courier.title": "Reliable Courier",
    "server_milestones:reliable_courier.description": "Complete 5 distinct job requests total (same poster allowed).",
    "server_milestones:back_from_the_dead.title": "Back from the Dead",
    "server_milestones:back_from_the_dead.description": "Use a Grave Key on your own nonempty grave to release stored items.",
  },
};

/**
 * Server Milestones Companion Adapter
 * Coordinates milestone lifecycle, truthful state tracking, and retry for Milestone #8.
 */
export class ServerMilestonesCompanion {
  private readonly ba: BAClient;
  private readonly platform: EconomyPlatform;
  private readonly externalHooks = new Map<string, ExternalHookEntry>();
  private readonly confirmedMilestones = new Set<string>();
  private readonly sleepCandidates = new Map<string, SleepCandidate>();
  private readonly proximityGrantAttempts = new Map<string, number>();
  private readonly milestoneConfirmedListeners: MilestoneConfirmedListener[] = [];
  private readonly pendingRetryProviders: PendingRetryProvider[] = [];
  private lastTimeOfDay = -1;

  constructor(platform: EconomyPlatform) {
    this.platform = platform;
    this.ba = new BAClient("server_milestones", { pack: "Central Bank & Economy" });
  }

  public initialize(): void {
    // Register definitions with BA
    this.ba.register(SERVER_MILESTONES_DEFINITIONS);

    // Re-register and retry pending online accounts on ba:ready after tick delay
    this.ba.onReady(() => {
      this.retryAllPendingOnline();
    });

    // Milestone #8 completion confirmation listener
    this.ba.onCompleted((event) => {
      this.handleCompletedEvent(event);
    });

    // Proximity check loop every 20 ticks (1s)
    system.runInterval(() => {
      this.checkProximityMilestones();
    }, 20);

    // Sleep tracking loop every 10 ticks for Milestone #3 night-to-dawn transition
    system.runInterval(() => {
      this.checkSleepTransitions();
    }, 10);

    // Throttled retry loop every 200 ticks (10s) for unacknowledged pending milestones
    system.runInterval(() => {
      this.retryAllPendingOnline();
    }, 200);

    // Block interaction listener (afterEvent to avoid phantom cancel triggers)
    world.afterEvents.playerInteractWithBlock.subscribe((event) => {
      if(!isMapSurveyor(event.player))this.handleBlockInteraction(event.player, event.block);
    });

    // Script event listener for registered external integration hooks
    system.afterEvents.scriptEventReceive.subscribe((event) => {
      if (event.sourceType !== ScriptEventSource.Server || event.sourceEntity || (event as any).sourceBlock) return;
      this.handleExternalScriptEvent(event.id, event.message);
    });

    // Player join hook to load persisted milestones and retry pending milestone #8
    world.afterEvents.playerSpawn.subscribe((event) => afterGameplaySpawn(event.player,()=>{
      if (event.initialSpawn && event.player.isValid) {
        this.loadPlayerConfirmedMilestones(event.player);
        system.runTimeout(() => {
          if (event.player.isValid) {
            this.retryPendingMilestone(event.player);
          }
        }, 20);
      }
    }));
  }

  /**
   * Registers a documented verified script event hook for external systems.
   * Eliminates fake or guessed default vendor prefixes.
   */
  public registerExternalHook(
    milestoneId: string,
    scriptEventId: string,
    verifier?: ExternalMilestoneVerifier,
    receiveProof?: ExternalMilestoneVerifier
  ): void {
    const cleanMilestone = milestoneId.startsWith("server_milestones:")
      ? milestoneId
      : `server_milestones:${milestoneId}`;
    this.externalHooks.set(scriptEventId, { milestone: cleanMilestone, verifier, receiveProof });
  }

  public onMilestoneConfirmed(callback: MilestoneConfirmedListener): void {
    this.milestoneConfirmedListeners.push(callback);
  }

  public registerPendingRetryProvider(provider: PendingRetryProvider): void {
    this.pendingRetryProviders.push(provider);
  }

  public grantMilestone(player: Player, milestoneId: string): boolean {
    if (!player.isValid) return false;
    const cleanId = normalizeMilestoneId(milestoneId);
    if (!ALLOWED_MILESTONE_SET.has(cleanId)) return false;
    return this.ba.grant(player, cleanId);
  }

  public notifyMilestoneConfirmed(player: Player, milestoneId: string): void {
    const cleanId = normalizeMilestoneId(milestoneId);
    for (const listener of this.milestoneConfirmedListeners) {
      try {
        listener(player, cleanId);
      } catch {
        // Safe fail-closed: listener errors do not disrupt companion
      }
    }
  }

  /**
   * Awards an audited milestone verified by an operator or external system.
   * This is a server adapter authorization, not a member self-grant.
   */
  public awardVerifiedMilestone(
    player: Player,
    milestoneId: string,
    proof: string,
    operator?: Player
  ): boolean {
    if (!player.isValid) return false;
    if (!operator?.isValid || operator.playerPermissionLevel !== PlayerPermissionLevel.Operator) return false;
    if (!proof || proof.trim().length === 0) return false;

    const cleanId = milestoneId.startsWith("server_milestones:")
      ? milestoneId
      : `server_milestones:${milestoneId}`;

    return this.ba.grant(player, cleanId);
  }

  /**
   * Reconciles Milestone #8 if BA previously marked it completed but the local engine
   * pending flag was not cleared due to an unacknowledged event or query absence.
   */
  public reconcilePendingMilestone8(
    player: Player,
    proof: string,
    operator?: Player
  ): boolean {
    if (!player.isValid) return false;
    if (!operator?.isValid || operator.playerPermissionLevel !== PlayerPermissionLevel.Operator) return false;
    if (!proof || proof.trim().length === 0) return false;

    try {
      const accountId = this.platform.account(player);
      if (!accountId) return false;
      const account = this.platform.engine.getAccount(accountId);
      if (!account || !account.hasListedBefore || !account.firstListingMilestonePending) return false;

      const cleared = this.platform.engine.clearMilestonePending(accountId);
      if (!cleared.ok) return false;
      this.confirmedMilestones.add(`${player.id}:server_milestones:open_for_business`);
      player.sendMessage("§a[Milestone Reconciled] §2Open for Business!§r Verified first listing cleared.");
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Awards Milestone #8 ("Open for Business") when player commits their first stall listing.
   * The pending flag in the engine ledger is NEVER cleared here; it is retained until ba:completed confirms.
   */
  public awardMilestone8(player: Player, accountId: string): void {
    if (!player.isValid) return;
    try {
      if (this.platform.account(player) !== accountId) return;
      const account = this.platform.engine.getAccount(accountId);
      if (!account?.hasListedBefore || !account.firstListingMilestonePending) return;
      const success = this.ba.grant(player, "server_milestones:open_for_business");
      if (!success) {
        // Retained in core engine ledger for retry on reconnect/ready/interval
      }
    } catch {
      // Retained in core ledger
    }
  }

  /**
   * Retries awarding Milestone #8 if the account has firstListingMilestonePending set to true,
   * and runs registered vendor pending retry providers for online players.
   */
  public retryPendingMilestone(player: Player): void {
    if (!player.isValid) return;
    try {
      const accountId = this.platform.account(player);
      if (accountId) {
        const acc = this.platform.engine.getAccount(accountId);
        if (acc && acc.firstListingMilestonePending) {
          this.awardMilestone8(player, accountId);
        }
      }
    } catch {
      // Engine or account lookup not ready
    }

    for (const provider of this.pendingRetryProviders) {
      try {
        provider(player);
      } catch {
        // Ignore provider errors
      }
    }
  }

  private retryAllPendingOnline(): void {
    for (const player of gameplayPlayers()) {
      if (player.isValid) {
        this.retryPendingMilestone(player);
      }
    }
  }

  public loadPersistedMilestones(player: Player): Set<string> {
    const result = new Set<string>();
    if (!player.isValid) return result;
    try {
      const holder = player as unknown as { getDynamicProperty?: (id: string) => unknown };
      if (typeof holder.getDynamicProperty !== "function") return result;
      const raw = holder.getDynamicProperty(CONFIRMED_MILESTONES_PROPERTY);
      if (
        typeof raw !== "string" ||
        raw.length === 0 ||
        raw.length > APPLICATION_UTF8_BUDGET ||
        getUtf8ByteLength(raw) > APPLICATION_UTF8_BUDGET
      ) {
        return result;
      }

      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length <= MAX_CONFIRMED_MILESTONES) {
        for (const item of parsed) {
          if (typeof item === "string") {
            const normalized = normalizeMilestoneId(item);
            if (ALLOWED_MILESTONE_SET.has(normalized)) {
              result.add(normalized);
              if (result.size >= MAX_CONFIRMED_MILESTONES) break;
            }
          } 
        }
      }
    } catch {
      // Corrupted or invalid JSON: bounded fail-controlled, do not throw
    }
    return result;
  }

  public persistConfirmedMilestone(player: Player, milestoneId: string): boolean {
    if (!player.isValid) return false;
    const normalized = normalizeMilestoneId(milestoneId);
    if (!ALLOWED_MILESTONE_SET.has(normalized)) return false;

    try {
      const holder = player as unknown as { setDynamicProperty?: (id: string, val: unknown) => void };
      if (typeof holder.setDynamicProperty !== "function") {
        console.warn(
          `[ServerMilestones] setDynamicProperty unavailable on player ${player.id}. Milestone '${normalized}' retained in memory only.`
        );
        return false;
      }
      const existing = this.loadPersistedMilestones(player);
      existing.add(normalized);
      const serialized = JSON.stringify(Array.from(existing));
      if (
        serialized.length > APPLICATION_UTF8_BUDGET ||
        getUtf8ByteLength(serialized) > APPLICATION_UTF8_BUDGET
      ) {
        console.warn(
          `[ServerMilestones] Serialized confirmed milestones exceeded ${APPLICATION_UTF8_BUDGET} bytes for player ${player.id}. Retained in memory only.`
        );
        return false;
      }
      holder.setDynamicProperty(CONFIRMED_MILESTONES_PROPERTY, serialized);
      const readback = this.loadPersistedMilestones(player);
      if (!readback.has(normalized)) {
        console.warn(
          `[ServerMilestones] Readback verification failed for player ${player.id} milestone '${normalized}'. Retained in memory only.`
        );
        return false;
      }
      return true;
    } catch (err) {
      console.warn(
        `[ServerMilestones] Failed to persist dynamic property for player ${player.id}: ${err instanceof Error ? err.message : String(err)}. Retained in memory only.`
      );
      return false;
    }
  }

  public isMilestoneConfirmed(player: Player, milestoneId: string): boolean {
    if (!player.isValid) return false;
    const normalized = normalizeMilestoneId(milestoneId);
    const key = `${player.id}:${normalized}`;
    if (this.confirmedMilestones.has(key)) return true;

    const persisted = this.loadPersistedMilestones(player);
    if (persisted.has(normalized)) {
      for (const id of persisted) {
        this.confirmedMilestones.add(`${player.id}:${id}`);
      }
      return true;
    }
    return false;
  }

  public loadPlayerConfirmedMilestones(player: Player): void {
    if (!player.isValid) return;
    const persisted = this.loadPersistedMilestones(player);
    for (const id of persisted) {
      this.confirmedMilestones.add(`${player.id}:${id}`);
    }
  }

  /**
   * Handles incoming ba:completed events.
   * Persists trusted BA completed acks for allowed milestones and clears pending milestone #8.
   * For other milestones with registered confirmation listeners, notifies them after verified durable persistence.
   */
  private handleCompletedEvent(event: BACompletedEvent): void {
    const rawId = typeof event.id === "string" ? event.id : "";
    if (!rawId) return;
    const normalized = normalizeMilestoneId(rawId);
    if (!ALLOWED_MILESTONE_SET.has(normalized)) return;

    const player = event.player;
    if (!player || !player.isValid) return;

    const dedupeKey = `${player.id}:${normalized}`;
    const wasAlreadyConfirmed = this.confirmedMilestones.has(dedupeKey);
    this.confirmedMilestones.add(dedupeKey);
    const persisted = this.persistConfirmedMilestone(player, normalized);
    if (!persisted && typeof (player as any).setDynamicProperty === "function") {
      this.confirmedMilestones.delete(dedupeKey);
    }

    if (normalized === "server_milestones:open_for_business") {
      try {
        const accountId = this.platform.account(player);
        if (!accountId) return;

        const account = this.platform.engine.getAccount(accountId);
        if (!account) return;

        if (account.firstListingMilestonePending) {
          if (wasAlreadyConfirmed) {
            this.platform.engine.clearMilestonePending(accountId);
            return;
          }

          const cleared = this.platform.engine.clearMilestonePending(accountId);
          if (!cleared.ok) return;
          player.sendMessage(
            "§a[Milestone Unlocked] §2Open for Business!§r Your first listing is live in the Central Bank."
          );
        }
      } catch {
        // Engine error during clear
      }
      return;
    }

    // Only notify vendor completion / ACK listeners if confirmed DP was read back successfully (durable)
    const isDurable = this.loadPersistedMilestones(player).has(normalized);
    if (isDurable) {
      this.notifyMilestoneConfirmed(player, normalized);
    }
  }

  /**
   * Proximity checks for Milestones #1, #5, #7.
   * Requires configured bank centroid before awarding. Coordinates are in block units.
   */
  private checkProximityMilestones(): void {
    const bankState = this.platform.bank.getState();
    if (!bankState || typeof bankState.cx !== "number" || typeof bankState.cz !== "number") {
      return; // Do not award before configured centroid
    }

    const cx = bankState.cx;
    const cz = bankState.cz;
    const netherCx = Math.floor(cx / 8);
    const netherCz = Math.floor(cz / 8);
    const currentTick = system.currentTick;
    const activePlayerIds = new Set<string>();

    for (const player of gameplayPlayers()) {
      if (!player.isValid) continue;
      activePlayerIds.add(player.id);

      try {
        const accountId = this.platform.account(player);
        if (!accountId) continue;
        const account = this.platform.engine.getAccount(accountId);
        if (!account) continue;

        const dim = player.dimension.id;
        const loc = player.location;

        const tryGrantProximity = (milestoneId: string, condition: boolean) => {
          if (!condition) return;
          if (this.isMilestoneConfirmed(player, milestoneId)) return;
          const key = `${player.id}:${milestoneId}`;
          const lastAttempt = this.proximityGrantAttempts.get(key) ?? -400;
          if (currentTick - lastAttempt < 400) return; // 20s cooldown between grant retries
          this.proximityGrantAttempts.set(key, currentTick);
          this.ba.grant(player, milestoneId);
        };

        if (dim === "minecraft:overworld") {
          const dx = loc.x - cx;
          const dz = loc.z - cz;
          const absDx = Math.abs(dx);
          const absDz = Math.abs(dz);
          const inOverworldBounds = absDx <= 1024 && absDz <= 1024;

          // Milestone #1: Starter Town (radius <= 64m inside Overworld bounds)
          const dist = Math.sqrt(dx * dx + dz * dz);
          tryGrantProximity("server_milestones:welcome_to_smp", inOverworldBounds && dist <= 64);

          // Milestone #5: Overworld Border (2048x2048 extent 1024, approach within 1014..1024)
          tryGrantProximity("server_milestones:edge_of_known_world", inOverworldBounds && (absDx >= 1014 || absDz >= 1014));
        } else if (dim === "minecraft:nether") {
          // Milestone #7: Nether Boundary (1024x1024 extent 512, outer edge 504..512)
          const ndx = Math.abs(loc.x - netherCx);
          const ndz = Math.abs(loc.z - netherCz);
          const inNetherBounds = ndx <= 512 && ndz <= 512;
          tryGrantProximity("server_milestones:nether_frontier", inNetherBounds && (ndx >= 504 || ndz >= 504));
        }
      } catch {
        // Player disconnected or invalid state
      }
    }

    for (const key of this.confirmedMilestones) {
      if (![...activePlayerIds].some(id => key.startsWith(`${id}:`))) this.confirmedMilestones.delete(key);
    }
    // Cleanup disconnected players (bounded to active online players, max 20)
    for (const key of this.proximityGrantAttempts.keys()) {
      if (![...activePlayerIds].some(id => key.startsWith(`${id}:`))) {
        this.proximityGrantAttempts.delete(key);
      }
    }
  }

  /**
   * Tracks bed interaction candidate for Milestone #3 (Night Owl).
   * Does NOT falsely grant immediately on click.
   */
  private handleBlockInteraction(player: Player, block: Block): void {
    try {
      if (!player.isValid || !block.isValid) return;

      const typeId = block.typeId;
      const isActualBed = typeId.endsWith("_bed") || typeId === "minecraft:bed";
      if (!isActualBed) return;

      if (player.dimension.id !== "minecraft:overworld") return;

      let timeOfDay = -1;
      try {
        timeOfDay = world.getTimeOfDay();
      } catch {
        // getTimeOfDay unavailable
      }

      // Night time in Bedrock tick cycle is ~12541 to 23458
      if (timeOfDay >= 12500 && timeOfDay <= 23500) {
        const playerObj = player as unknown as { readonly isSleeping?: boolean };
        this.sleepCandidates.set(player.id, {
          player,
          bedLocation: { x: block.location.x, y: block.location.y, z: block.location.z },
          startTick: system.currentTick,
          observedTick: playerObj.isSleeping === true ? system.currentTick : undefined,
        });
      }
    } catch {
      // Ignored
    }
  }

  /**
   * Validates actual sleep completion by tracking night-to-dawn transition under the 25% sleep rule.
   * Avoids false sound or toast before confirmed dawn skip.
   */
  private checkSleepTransitions(): void {
    let currentTime = -1;
    try {
      currentTime = world.getTimeOfDay();
    } catch {
      return;
    }

    const currentTick = system.currentTick;

    for (const candidate of this.sleepCandidates.values()) {
      if (!candidate.player.isValid) continue;
      const playerObj = candidate.player as unknown as { readonly isSleeping?: boolean };
      if (playerObj.isSleeping === true) {
        candidate.observedTick = currentTick;
      }
    }

    if (this.lastTimeOfDay >= 0) {
      const isNight = this.lastTimeOfDay >= 12500 && this.lastTimeOfDay <= 23500;
      const isDawn = currentTime < 1000 || (currentTime < this.lastTimeOfDay && this.lastTimeOfDay > 20000);

      if (isNight && isDawn) {
        for (const [playerId, candidate] of this.sleepCandidates) {
          if (!candidate.player.isValid) continue;

          const playerObj = candidate.player as unknown as { readonly isSleeping?: boolean };
          const verifiedSleeping =
            playerObj.isSleeping === true ||
            (candidate.observedTick !== undefined && currentTick - candidate.observedTick <= 40);

          if (verifiedSleeping) {
            this.ba.grant(candidate.player, "server_milestones:night_owl");
          }
        }
        this.sleepCandidates.clear();
      }
    }

    this.lastTimeOfDay = currentTime;

    for (const [playerId, candidate] of this.sleepCandidates) {
      if (!candidate.player.isValid) {
        this.sleepCandidates.delete(playerId);
        continue;
      }

      const playerObj = candidate.player as unknown as { readonly isSleeping?: boolean };
      if (playerObj.isSleeping === true) {
        // Retain actual sleep arbitrarily while waiting for 25% threshold
        continue;
      }

      if (candidate.observedTick !== undefined) {
        // After wake, retain only during the existing 40-tick dawn proof window
        if (currentTick - candidate.observedTick > 40) {
          this.sleepCandidates.delete(playerId);
        }
      } else if (currentTick - candidate.startTick > 300) {
        // Bed tap or interaction without actual sleep expires after 300 ticks
        this.sleepCandidates.delete(playerId);
      }
    }
  }

  /**
   * Handles registered external script events for external milestone hooks.
   */
  private handleExternalScriptEvent(eventId: string, message: string, sourceEntity?: unknown): void {
    const hook = this.externalHooks.get(eventId);
    if (!hook) return;

    let player: Player | undefined;
    if (sourceEntity && typeof sourceEntity === "object" && (sourceEntity as Player).typeId === "minecraft:player") {
      player = sourceEntity as Player;
    } else {
      try {
        const parsed = JSON.parse(message);
        const pid = typeof parsed.playerId === "string" ? parsed.playerId : "";
        const pname = typeof parsed.player === "string" ? parsed.player : "";
        if (pid) {
          player = gameplayPlayers().find((p) => p.id === pid);
        } else if (pname) {
          player = gameplayPlayers().find((p) => p.name === pname || p.id === pname);
        }
      } catch {
        // Not a JSON payload
      }
    }

    if (!player || !player.isValid) return;

    if (hook.receiveProof) {
      try {
        if (!hook.receiveProof(player, JSON.parse(message))) return;
      } catch { return; }
    }

    // If milestone is already confirmed durably, run confirmation cleanup and do not grant again
    if (this.loadPersistedMilestones(player).has(hook.milestone)) {
      this.notifyMilestoneConfirmed(player, hook.milestone);
      return;
    }

    if (hook.verifier) {
      let eventData: unknown = message;
      try {
        eventData = JSON.parse(message);
      } catch {
        // Pass raw string if not JSON
      }
      if (!hook.verifier(player, eventData)) {
        return;
      }
    }

    this.ba.grant(player, hook.milestone);
  }
}
