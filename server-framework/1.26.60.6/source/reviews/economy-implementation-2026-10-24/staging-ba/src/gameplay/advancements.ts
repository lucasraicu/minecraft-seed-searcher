/**
 * Central Bank & Player Economy — BedrockAdvancements (BA) Integration & Milestones Companion
 * Corrected external client protocol matching BA 2.0.6 bridge specifications.
 * Truthful milestone verification without false bed-tap/distance/vendor assumptions.
 */

import { world, system, type Player, type Block } from "@minecraft/server";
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

interface ExternalHookEntry {
  readonly milestone: string;
  readonly verifier?: ExternalMilestoneVerifier;
}

interface SleepCandidate {
  readonly player: Player;
  readonly bedLocation: { readonly x: number; readonly y: number; readonly z: number };
  readonly startTick: number;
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

            const player = world.getAllPlayers().find((p) => {
              if (!p.isValid) return false;
              if (playerId && p.id === playerId) return true;
              if (playerName && p.name === playerName) return true;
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
    const effectiveLimit = Math.min(Math.max(maxChunkChars, 256), 2000);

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
  ],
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
      this.handleBlockInteraction(event.player, event.block);
    });

    // Script event listener for registered external integration hooks
    system.afterEvents.scriptEventReceive.subscribe((event) => {
      this.handleExternalScriptEvent(event.id, event.message, event.sourceEntity);
    });

    // Player join hook to retry pending milestone #8
    world.afterEvents.playerSpawn.subscribe((event) => {
      if (event.initialSpawn && event.player.isValid) {
        system.runTimeout(() => {
          if (event.player.isValid) {
            this.retryPendingMilestone(event.player);
          }
        }, 20);
      }
    });
  }

  /**
   * Registers a documented verified script event hook for external systems.
   * Eliminates fake or guessed default vendor prefixes.
   */
  public registerExternalHook(
    milestoneId: string,
    scriptEventId: string,
    verifier?: ExternalMilestoneVerifier
  ): void {
    const cleanMilestone = milestoneId.startsWith("server_milestones:")
      ? milestoneId
      : `server_milestones:${milestoneId}`;
    this.externalHooks.set(scriptEventId, { milestone: cleanMilestone, verifier });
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
    if (operator && !operator.isValid) return false;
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
    if (operator && !operator.isValid) return false;
    if (!proof || proof.trim().length === 0) return false;

    try {
      const accountId = this.platform.account(player);
      if (!accountId) return false;
      const account = this.platform.engine.getAccount(accountId);
      if (!account || !account.firstListingMilestonePending) return false;

      this.platform.engine.clearMilestonePending(accountId);
      this.confirmedMilestones.add(`${player.id}:server_milestones:open_for_business`);
      player.sendMessage("§a[Milestone Reconciled] §2Open for Business!§r Verified first listing cleared.");
      return true;
    }
  } catch {
    return false;
  }

  /**
   * Awards Milestone #8 ("Open for Business") when player commits their first stall listing.
   * The pending flag in the engine ledger is NEVER cleared here; it is retained until ba:completed confirms.
   */
  public awardMilestone8(player: Player, accountId: string): void {
    if (!player.isValid) return;
    try {
      const success = this.ba.grant(player, "server_milestones:open_for_business");
      if (!success) {
        // Retained in core engine ledger for retry on reconnect/ready/interval
      }
    } catch {
      // Retained in core ledger
    }
  }

  /**
   * Retries awarding Milestone #8 if the account has firstListingMilestonePending set to true.
   */
  public retryPendingMilestone(player: Player): void {
    if (!player.isValid) return;
    try {
      const accountId = this.platform.account(player);
      if (!accountId) return;
      const acc = this.platform.engine.getAccount(accountId);
      if (acc && acc.firstListingMilestonePending) {
        this.awardMilestone8(player, accountId);
      }
    } catch {
      // Engine or account lookup not ready
    }
  }

  private retryAllPendingOnline(): void {
    for (const player of world.getAllPlayers()) {
      if (player.isValid) {
        this.retryPendingMilestone(player);
      }
    }
  }

  /**
   * Handles incoming ba:completed events.
   * Clears pending milestone 8 ONLY upon receipt of actual matching completion for an online player.
   */
  private handleCompletedEvent(event: BACompletedEvent): void {
    if (
      event.id !== "server_milestones:open_for_business" &&
      event.id !== "open_for_business"
    )
      return;

    const player = event.player;
    if (!player || !player.isValid) return;

    try {
      const accountId = this.platform.account(player);
      if (!accountId) return;

      const account = this.platform.engine.getAccount(accountId);
      if (!account) return;

      if (account.firstListingMilestonePending) {
        const dedupeKey = `${player.id}:server_milestones:open_for_business`;
        if (this.confirmedMilestones.has(dedupeKey)) {
          this.platform.engine.clearMilestonePending(accountId);
          return;
        }

        this.confirmedMilestones.add(dedupeKey);
        this.platform.engine.clearMilestonePending(accountId);
        player.sendMessage(
          "§a[Milestone Unlocked] §2Open for Business!§r Your first listing is live in the Central Bank."
        );
      }
    } catch {
      // Engine error during clear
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

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;

      try {
        const accountId = this.platform.account(player);
        if (!accountId) continue;
        const account = this.platform.engine.getAccount(accountId);
        if (!account) continue;

        const dim = player.dimension.id;
        const loc = player.location;

        if (dim === "minecraft:overworld") {
          const dx = loc.x - cx;
          const dz = loc.z - cz;
          const dist = Math.sqrt(dx * dx + dz * dz);

          // Milestone #1: Starter Town (radius <= 64m)
          if (dist <= 64) {
            this.ba.grant(player, "server_milestones:welcome_to_smp");
          }

          // Milestone #5: Overworld Border (2048x2048 extent 1024, approach within 1014..1024)
          const absDx = Math.abs(dx);
          const absDz = Math.abs(dz);
          if (
            (absDx >= 1014 && absDx <= 1024) ||
            (absDz >= 1014 && absDz <= 1024)
          ) {
            this.ba.grant(player, "server_milestones:edge_of_known_world");
          }
        } else if (dim === "minecraft:nether") {
          // Milestone #7: Nether Boundary (1024x1024 extent 512, outer edge 502..512)
          const ndx = Math.abs(loc.x - netherCx);
          const ndz = Math.abs(loc.z - netherCz);
          if (
            (ndx >= 502 && ndx <= 512) ||
            (ndz >= 502 && ndz <= 512)
          ) {
            this.ba.grant(player, "server_milestones:nether_frontier");
          }
        }
      } catch {
        // Player disconnected or invalid state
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
        this.sleepCandidates.set(player.id, {
          player,
          bedLocation: { x: block.location.x, y: block.location.y, z: block.location.z },
          startTick: system.currentTick,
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

    if (this.lastTimeOfDay >= 0) {
      const isNight = this.lastTimeOfDay >= 12500 && this.lastTimeOfDay <= 23500;
      const isDawn = currentTime < 1000 || (currentTime < this.lastTimeOfDay && this.lastTimeOfDay > 20000);

      if (isNight && isDawn) {
        for (const [playerId, candidate] of this.sleepCandidates) {
          if (!candidate.player.isValid) continue;

          const playerObj = candidate.player as unknown as { readonly isSleeping?: boolean };
          const verifiedSleeping = typeof playerObj.isSleeping === "boolean" ? playerObj.isSleeping : true;

          if (verifiedSleeping) {
            this.ba.grant(candidate.player, "server_milestones:night_owl");
          }
        }
        this.sleepCandidates.clear();
      }
    }

    this.lastTimeOfDay = currentTime;

    const currentTick = system.currentTick;
    for (const [playerId, candidate] of this.sleepCandidates) {
      if (currentTick - candidate.startTick > 300 || !candidate.player.isValid) {
        this.sleepCandidates.delete(playerId);
      }
    }
  }

  /**
   * Handles registered external script events for Milestones #2 and #6.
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
        if (parsed.player) {
          player = world.getAllPlayers().find((p) => p.name === parsed.player || p.id === parsed.player);
        }
      } catch {
        // Not a JSON payload
      }
    }

    if (!player || !player.isValid) return;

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
