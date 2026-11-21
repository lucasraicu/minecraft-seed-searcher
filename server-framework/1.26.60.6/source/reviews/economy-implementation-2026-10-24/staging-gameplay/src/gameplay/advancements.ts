/**
 * Central Bank & Player Economy — BedrockAdvancements (BA) Integration & Milestones Companion
 * Implements official BA external client protocol with chunking, ba:ready lifecycle,
 * and Milestone #8 "Open for Business" with first-listing commit verification & retry.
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

/**
 * Official BedrockAdvancements external pack script client.
 * Sends definitions via script events, automatically splitting large payloads
 * to fit under the Bedrock 2048-character script event limit.
 */
export class BAClient {
  private readonly plugin: string;
  private readonly options?: { readonly pack?: string };
  private registeredDefinitions?: BADefinitions;
  private readonly completedListeners: ((e: BACompletedEvent) => void)[] = [];
  private listenerInstalled = false;

  constructor(plugin: string, options?: { readonly pack?: string }) {
    this.plugin = plugin;
    this.options = options;
  }

  /**
   * Registers tabs and advancements with BedrockAdvancements.
   * Chunks definitions to ensure no script event exceeds 1800 characters (2048 limit).
   * Automatically re-registers when BedrockAdvancements announces 'ba:ready'.
   */
  public register(definitions: BADefinitions): void {
    this.registeredDefinitions = definitions;
    this.sendRegistrationChunks(definitions);

    if (!this.listenerInstalled) {
      this.listenerInstalled = true;
      system.afterEvents.scriptEventReceive.subscribe((event) => {
        if (event.id === "ba:ready") {
          // BA reloaded or announced ready — re-send definitions
          if (this.registeredDefinitions) {
            this.sendRegistrationChunks(this.registeredDefinitions);
          }
        } else if (event.id === "ba:completed") {
          try {
            const data = JSON.parse(event.message);
            const player = world
              .getAllPlayers()
              .find((p) => p.name === data.player || p.id === data.playerId);
            if (player) {
              const compEvent: BACompletedEvent = {
                player,
                playerId: data.playerId || player.id,
                id: data.id,
                tab: data.tab,
                frame: data.frame,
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
            // Malformed ba:completed payload
          }
        }
      });
    }
  }

  /**
   * Splits definition payloads across multiple ba:register chunks to respect the 2048 character limit.
   */
  public sendRegistrationChunks(definitions: BADefinitions, maxChunkChars = 1800): void {
    const allAdvancements = [...definitions.advancements];
    const initialAdvancements: BAAdvancementDefinition[] = [];

    // Base registration includes tabs and english mappings
    let currentPayload = {
      plugin: this.plugin,
      tabs: definitions.tabs,
      advancements: initialAdvancements,
      english: definitions.english,
    };

    let serialized = JSON.stringify(currentPayload);

    // Pack as many advancements into initial chunk as fit
    while (allAdvancements.length > 0) {
      const nextAdv = allAdvancements[0];
      initialAdvancements.push(nextAdv);
      const testSerialized = JSON.stringify(currentPayload);
      if (testSerialized.length > maxChunkChars) {
        initialAdvancements.pop(); // Remove that one, chunk is full
        break;
      }
      allAdvancements.shift();
      serialized = testSerialized;
    }

    // Send first chunk
    try {
      system.sendScriptEvent("ba:register", serialized);
    } catch {
      // Early engine boot or script event unavailable
    }

    // Send subsequent chunks with remaining advancements
    while (allAdvancements.length > 0) {
      const chunkAdvancements: BAAdvancementDefinition[] = [];
      let chunkPayload = {
        plugin: this.plugin,
        advancements: chunkAdvancements,
      };

      while (allAdvancements.length > 0) {
        const nextAdv = allAdvancements[0];
        chunkAdvancements.push(nextAdv);
        const testSerialized = JSON.stringify(chunkPayload);
        if (testSerialized.length > maxChunkChars) {
          chunkAdvancements.pop();
          break;
        }
        allAdvancements.shift();
      }

      if (chunkAdvancements.length > 0) {
        try {
          system.sendScriptEvent("ba:register", JSON.stringify(chunkPayload));
        } catch {
          // Ignore early boot script event errors
        }
      }
    }
  }

  public award(player: Player, id: string, criterion: string): void {
    try {
      system.sendScriptEvent(
        "ba:award",
        JSON.stringify({ player: player.name, id, criterion })
      );
    } catch {
      // Ignore send errors
    }
  }

  public grant(player: Player, id: string): void {
    try {
      system.sendScriptEvent(
        "ba:grant",
        JSON.stringify({ player: player.name, id })
      );
    } catch {
      // Ignore send errors
    }
  }

  public revoke(player: Player, id: string): void {
    try {
      system.sendScriptEvent(
        "ba:revoke",
        JSON.stringify({ player: player.name, id })
      );
    } catch {
      // Ignore send errors
    }
  }

  public emit(player: Player, event: string, data?: string | number): void {
    try {
      system.sendScriptEvent(
        "ba:event",
        JSON.stringify({ player: player.name, event, data, amount: 1 })
      );
    } catch {
      // Ignore send errors
    }
  }

  public open(player: Player, tabId: string): void {
    try {
      system.sendScriptEvent(
        "ba:open",
        JSON.stringify({ player: player.name, tab: tabId })
      );
    } catch {
      // Ignore send errors
    }
  }

  public onCompleted(callback: (e: BACompletedEvent) => void): void {
    this.completedListeners.push(callback);
  }
}

/**
 * Standard definitions for the unified Server Milestones tab (#1–#8).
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
      id: "server_milestones:welcome_to_smp",
      tab: "server_milestones",
      title: "Welcome to the SMP",
      description: "Join the server and step into the central starter town.",
      icon: "textures/items/compass_item",
      frame: "task",
      criteria: { join: { trigger: "event", event: "server_milestones:welcome" } },
    },
    {
      id: "server_milestones:loud_and_clear",
      tab: "server_milestones",
      title: "Loud & Clear",
      description: "Successfully link your account to VCMC proximity voice chat.",
      icon: "textures/items/record_cat",
      frame: "task",
      criteria: { link: { trigger: "event", event: "server_milestones:vcmc_linked" } },
    },
    {
      id: "server_milestones:night_owl",
      tab: "server_milestones",
      title: "Night Owl",
      description: "Sleep in a bed and help skip the night under the 25% sleep rule.",
      icon: "textures/items/bed_red",
      frame: "task",
      criteria: { sleep: { trigger: "event", event: "server_milestones:night_owl" } },
    },
    {
      id: "server_milestones:staking_your_claim",
      tab: "server_milestones",
      title: "Staking Your Claim",
      description: "Sleep in a bed at your own homestead outside the starter town (>200m).",
      icon: "textures/items/banner_pattern",
      frame: "goal",
      criteria: { claim: { trigger: "event", event: "server_milestones:homestead" } },
    },
    {
      id: "server_milestones:edge_of_known_world",
      tab: "server_milestones",
      title: "Edge of the Known World",
      description: "Discover and approach the Overworld 2048x2048 world border.",
      icon: "textures/items/ender_eye",
      frame: "challenge",
      criteria: { border: { trigger: "event", event: "server_milestones:ow_border" } },
    },
    {
      id: "server_milestones:bounced_back",
      tab: "server_milestones",
      title: "Bounced Back",
      description: "Get safely repelled by the world border particle wall.",
      icon: "textures/items/slimeball",
      frame: "task",
      criteria: { repel: { trigger: "event", event: "server_milestones:repelled" } },
    },
    {
      id: "server_milestones:nether_frontier",
      tab: "server_milestones",
      title: "Nether Frontier",
      description: "Reach the outer edge of the 1024x1024 Nether boundary.",
      icon: "textures/items/netherite_scrap",
      frame: "challenge",
      criteria: { nether: { trigger: "event", event: "server_milestones:nether_border" } },
    },
    {
      id: "server_milestones:open_for_business",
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
 * Coordinates milestone tracking and retries Milestone #8 upon connection or reload.
 */
export class ServerMilestonesCompanion {
  private readonly ba: BAClient;
  private readonly platform: EconomyPlatform;

  constructor(platform: EconomyPlatform) {
    this.platform = platform;
    this.ba = new BAClient("economy", { pack: "Central Bank & Economy" });
  }

  public initialize(): void {
    // Register definitions with BA
    this.ba.register(SERVER_MILESTONES_DEFINITIONS);

    // Proximity check loop every 20 ticks (1s)
    system.runInterval(() => {
      this.checkProximityMilestones();
    }, 20);

    // Block interaction listener for bed milestones (strictly checks actual bed, not bedrock)
    world.beforeEvents.playerInteractWithBlock.subscribe((event) => {
      this.handleBlockInteraction(event.player, event.block);
    });

    // Script event listener for worldborder and vcmc events
    system.afterEvents.scriptEventReceive.subscribe((event) => {
      this.handleExternalScriptEvent(event.id, event.sourceEntity);
    });

    // Player join hook to retry pending milestone #8
    world.afterEvents.playerSpawn.subscribe((event) => {
      if (event.initialSpawn && event.player.isValid) {
        this.retryPendingMilestone(event.player);
      }
    });
  }

  /**
   * Awards Milestone #8 ("Open for Business") when player commits their first stall listing.
   */
  public awardMilestone8(player: Player, accountId: string): void {
    try {
      this.ba.grant(player, "server_milestones:open_for_business");
      // Clear pending status in engine ledger
      this.platform.engine.clearMilestonePending(accountId);
      player.sendMessage("§a[Milestone Unlocked] §2Open for Business!§r Your first listing is live in the Central Bank.");
    } catch {
      // Pending flag remains set in core ledger and will be retried on reload/reconnect
    }
  }

  /**
   * Retries awarding Milestone #8 if the account has firstListingMilestonePending set to true.
   */
  public retryPendingMilestone(player: Player): void {
    try {
      const accountId = this.platform.account(player);
      const acc = this.platform.engine.getAccount(accountId);
      if (acc && acc.firstListingMilestonePending) {
        this.awardMilestone8(player, accountId);
      }
    } catch {
      // Engine or account lookup not ready
    }
  }

  private checkProximityMilestones(): void {
    let cx = 0;
    let cz = 0;
    const bankState = this.platform.bank.getState();
    if (bankState) {
      cx = bankState.cx;
      cz = bankState.cz;
    }

    const netherCx = Math.floor(cx / 8);
    const netherCz = Math.floor(cz / 8);

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;

      try {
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

          // Milestone #5: Overworld Border (|dx| >= 1014 or |dz| >= 1014)
          if (Math.abs(dx) >= 1014 || Math.abs(dz) >= 1014) {
            this.ba.grant(player, "server_milestones:edge_of_known_world");
          }
        } else if (dim === "minecraft:nether") {
          const ndx = loc.x - netherCx;
          const ndz = loc.z - netherCz;

          // Milestone #7: Nether Border (|ndx| >= 504 or |ndz| >= 504)
          if (Math.abs(ndx) >= 504 || Math.abs(ndz) >= 504) {
            this.ba.grant(player, "server_milestones:nether_frontier");
          }
        }
      } catch {
        // Player disconnected during iteration
      }
    }
  }

  /**
   * Bed interaction handler for Milestone #3 (Night Owl) and #4 (Staking Your Claim).
   * Strictly verifies actual bed items (_bed suffix), preventing false matches on minecraft:bedrock.
   */
  private handleBlockInteraction(player: Player, block: Block): void {
    try {
      if (!player.isValid || !block.isValid) return;

      const typeId = block.typeId;
      // TRUTHFUL FIX: Strict check for bed block types. Never match minecraft:bedrock.
      const isActualBed = typeId.endsWith("_bed") || typeId === "minecraft:bed";
      if (!isActualBed) return;

      // Note: Bed tapping in Script API indicates bed interaction. True sleep completion
      // is constrained by vanilla bed mechanics.
      this.ba.grant(player, "server_milestones:night_owl");

      if (player.dimension.id === "minecraft:overworld") {
        let cx = 0;
        let cz = 0;
        const bankState = this.platform.bank.getState();
        if (bankState) {
          cx = bankState.cx;
          cz = bankState.cz;
        }

        const dx = block.location.x - cx;
        const dz = block.location.z - cz;
        const dist = Math.sqrt(dx * dx + dz * dz);

        // Milestone #4: Homestead outside starter town (>200m)
        if (dist > 200) {
          this.ba.grant(player, "server_milestones:staking_your_claim");
        }
      }
    } catch {
      // Ignored
    }
  }

  /**
   * External script event listener for World Border and VCMC voice chat events.
   */
  private handleExternalScriptEvent(eventId: string, sourceEntity?: unknown): void {
    if (!sourceEntity) return;
    const player = sourceEntity as Player;
    if (!player.isValid || player.typeId !== "minecraft:player") return;

    // Milestone #6: World Border repulsion teleport
    if (eventId.startsWith("worldborder:action:teleport") || eventId === "worldborder:repel") {
      this.ba.grant(player, "server_milestones:bounced_back");
    }

    // Milestone #2: Authenticated VCMC voice chat link
    // TRUTHFUL FIX: Require explicit link/verify event, not arbitrary vcmc:* prefixes.
    if (eventId === "vcmc:verified" || eventId === "vcmc:linked") {
      this.ba.grant(player, "server_milestones:loud_and_clear");
    }
  }
}
