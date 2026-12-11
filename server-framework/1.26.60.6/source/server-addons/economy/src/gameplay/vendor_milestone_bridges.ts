import {gameplayPlayers} from '../runtime/map_surveyor_identity.js';
/**
 * Central Bank & Player Economy — External Vendor Milestone Bridges
 * Connects LandClaim (Milestone #4 Homestead / staking_your_claim),
 * WorldBorder (Milestone #6 Bounced Back / bounced_back),
 * Stalkers (Milestone #11 Don't Blink / dont_blink),
 * and Gravestones (Milestone #16 Back from the Dead / back_from_the_dead)
 * via strict server-origin scriptevent hooks, durable pending proof validation,
 * retry on player join / ba:ready / interval, and confirmed ACK cleanup.
 */

import { world, system, type Player } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";
import { getUtf8ByteLength, type ServerMilestonesCompanion } from "./advancements.js";

export const STALKER_EYE_CONTACT_EVENT_ID = "economy:stalker_eye_contact_retreat";
export const STALKER_EYE_CONTACT_PENDING_PROP = "economy:stalker_eye_contact_pending";
export const GRAVE_KEY_RELEASED_EVENT_ID = "economy:grave_key_released";
export const GRAVE_KEY_RELEASE_PENDING_PROP = "economy:grave_key_release_pending";
export const GRAVE_KEY_RELEASE_ACK_EVENT_ID = "economy:grave_key_release_ack";
export const GRAVE_ORPHAN_PREFIX = "economy:grave_orphan:";

interface AwaitingProof<T> {
  readonly encounterId: string;
  readonly proof: T;
  readonly timestamp: number;
}

const companionAwaitingStalker = new WeakMap<
  ServerMilestonesCompanion,
  Map<string, AwaitingProof<StalkerEyeContactPayload>>
>();
const companionAwaitingGrave = new WeakMap<
  ServerMilestonesCompanion,
  Map<string, AwaitingProof<GraveKeyReleasedPayload>>
>();

const MAX_AWAITING_PER_COMPANION = 64;
const AWAITING_RETENTION_MS = 600000; // 10 minutes

function getStalkerAwaitingMap(
  companion: ServerMilestonesCompanion
): Map<string, AwaitingProof<StalkerEyeContactPayload>> {
  let map = companionAwaitingStalker.get(companion);
  if (!map) {
    map = new Map();
    companionAwaitingStalker.set(companion, map);
  }
  return map;
}

function getGraveAwaitingMap(
  companion: ServerMilestonesCompanion
): Map<string, AwaitingProof<GraveKeyReleasedPayload>> {
  let map = companionAwaitingGrave.get(companion);
  if (!map) {
    map = new Map();
    companionAwaitingGrave.set(companion, map);
  }
  return map;
}

function bindAwaitingStalkerProof(
  companion: ServerMilestonesCompanion,
  playerId: string,
  proof: StalkerEyeContactPayload
): void {
  const map = getStalkerAwaitingMap(companion);
  // Preserve first awaiting proof when newer proof arrives
  if (!map.has(playerId)) {
    if (map.size >= MAX_AWAITING_PER_COMPANION) {
      const oldest = map.keys().next().value;
      if (oldest) map.delete(oldest);
    }
    map.set(playerId, {
      encounterId: proof.encounterId,
      proof,
      timestamp: Date.now(),
    });
  }
}

function bindAwaitingGraveProof(
  companion: ServerMilestonesCompanion,
  playerId: string,
  proof: GraveKeyReleasedPayload
): void {
  const map = getGraveAwaitingMap(companion);
  // Preserve first awaiting proof when newer proof arrives
  if (!map.has(playerId)) {
    if (map.size >= MAX_AWAITING_PER_COMPANION) {
      const oldest = map.keys().next().value;
      if (oldest) map.delete(oldest);
    }
    map.set(playerId, {
      encounterId: proof.encounterId,
      proof,
      timestamp: Date.now(),
    });
  }
}

function cleanupDisconnectedAndStaleAwaiting(companion: ServerMilestonesCompanion): void {
  let activeIds: Set<string> | null = null;
  try {
    if (typeof world.getAllPlayers === "function") {
      const players = gameplayPlayers();
      if (Array.isArray(players) && players.length > 0) {
        activeIds = new Set(players.filter((p) => p && p.isValid).map((p) => p.id));
      }
    }
  } catch {
    // world.getAllPlayers unavailable in mock or early boot
  }

  const now = Date.now();
  const stalkerMap = companionAwaitingStalker.get(companion);
  if (stalkerMap) {
    for (const [pid, entry] of stalkerMap) {
      if (activeIds && !activeIds.has(pid)) {
        stalkerMap.delete(pid);
      } else if (now - entry.timestamp > AWAITING_RETENTION_MS) {
        stalkerMap.delete(pid);
      }
    }
  }

  const graveMap = companionAwaitingGrave.get(companion);
  if (graveMap) {
    for (const [pid, entry] of graveMap) {
      if (activeIds && !activeIds.has(pid)) {
        graveMap.delete(pid);
      } else if (now - entry.timestamp > AWAITING_RETENTION_MS) {
        graveMap.delete(pid);
      }
    }
  }
}

export interface BorderRepelledPayload {
  version: number;
  player: string;
  playerName?: string;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  center: { x: number; z: number };
  halfSize: number;
  dimension: string;
  success: boolean;
  timestamp: number;
}

export interface HomesteadSleepPayload {
  version: number;
  player: string;
  ownerName?: string;
  owner?: string;
  bedLocation: { x: number; y: number; z: number };
  dimension: string;
  timestamp: number;
}

export interface StalkerEyeContactPayload {
  version: number;
  eventId: string;
  player: string;
  playerId: string;
  entityType: string;
  entityId: string;
  dimension: string;
  durationTicks: number;
  encounterId: string;
  reason: string;
  timestamp: number;
}

export interface GraveKeyReleasedPayload {
  version: number;
  encounterId: string;
  graveId?: string;
  graveIds?: string[];
  playerId?: string;
  player?: string;
  dimension: string;
  quantity: number;
  itemCount?: number;
  time?: number;
  releasePhase?: string;
  provenReleasePhase?: string;
}

/**
 * Validates Stalker eye-contact retreat pending proof or event payload according
 * to Twixxel's Stalkers 3.0.1 producer contracts.
 * Rejects negative semantics (timeout, proximity, stalkRepel, debug, non-Overworld).
 */
export function validateStalkerPendingProof(
  raw: unknown,
  expectedPlayerId: string
): StalkerEyeContactPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Partial<StalkerEyeContactPayload>;

  if (data.version !== 1) return null;
  if (data.eventId !== STALKER_EYE_CONTACT_EVENT_ID) return null;
  if (typeof data.playerId !== "string" || data.playerId !== expectedPlayerId) return null;
  if (data.dimension !== "minecraft:overworld") return null;

  const validEntities = ["pntmc:cave_stalker", "pntmc:tree_peek"];
  if (typeof data.entityType !== "string" || !validEntities.includes(data.entityType)) return null;

  if (typeof data.entityId !== "string" || data.entityId.length === 0 || data.entityId.length > 64) return null;
  if (typeof data.encounterId !== "string" || data.encounterId.length === 0 || data.encounterId.length > 1024) return null;

  if (typeof data.durationTicks !== "number" || !Number.isSafeInteger(data.durationTicks)) return null;
  const minTicks = data.entityType === "pntmc:cave_stalker" ? 30 : 40;
  if (data.durationTicks < minTicks) return null;

  if (typeof data.reason !== "string" || data.reason.length === 0 || data.reason.length > 1024) return null;
  const lower = data.reason.toLowerCase();
  if (
    lower.includes("timeout") ||
    lower.includes("proximity") ||
    lower.includes("stalk_repel") ||
    lower.includes("stalker_repels_player") ||
    lower.includes("teleport") ||
    lower.includes("debug") ||
    lower.includes("despawn_timeout")
  ) {
    return null;
  }

  if (typeof data.timestamp !== "number" || !Number.isFinite(data.timestamp)) return null;

  return data as StalkerEyeContactPayload;
}

/**
 * Verifies live server-origin Stalker eye contact retreat event.
 * Must match exact durable pending proof recorded on the player's dynamic property.
 */
export function verifyStalkerEyeContactRetreat(
  player: Player,
  eventData: unknown,
  companion?: ServerMilestonesCompanion
): boolean {
  try {
    if (!player || !player.isValid) return false;

    const validEvent = validateStalkerPendingProof(eventData, player.id);
    if (!validEvent) return false;

    const holder = player as unknown as { getDynamicProperty?: (k: string) => unknown };
    if (typeof holder.getDynamicProperty !== "function") return false;

    const pendingRaw = holder.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP);
    if (typeof pendingRaw !== "string" || pendingRaw.length === 0) return false;
    if (getUtf8ByteLength(pendingRaw) > 1024) return false;

    let parsedPending: unknown;
    try {
      parsedPending = JSON.parse(pendingRaw);
    } catch {
      return false;
    }

    const pendingProof = validateStalkerPendingProof(parsedPending, player.id);
    if (!pendingProof) return false;

    if (
      pendingProof.encounterId !== validEvent.encounterId ||
      pendingProof.entityType !== validEvent.entityType ||
      pendingProof.entityId !== validEvent.entityId ||
      pendingProof.durationTicks !== validEvent.durationTicks ||
      pendingProof.reason !== validEvent.reason ||
      pendingProof.dimension !== validEvent.dimension
    ) {
      return false;
    }

    if (companion) {
      bindAwaitingStalkerProof(companion, player.id, pendingProof);
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Validates Gravestone key release pending proof or event payload according
 * to vendor grave.js contracts.
 * Requires own nonempty grave release and quantity > 0. New recovery proves a
 * native inventory transfer; saved legacy release receipts remain valid.
 */
export function validateGravePendingProof(
  raw: unknown,
  expectedPlayerId: string
): GraveKeyReleasedPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Partial<GraveKeyReleasedPayload>;

  if (data.version !== 1) return null;

  const pid = data.playerId ?? data.player;
  if (typeof pid !== "string" || pid !== expectedPlayerId) return null;
  if (data.playerId && data.playerId !== expectedPlayerId) return null;
  if (data.player && data.player !== expectedPlayerId) return null;

  if (typeof data.encounterId !== "string" || data.encounterId.length === 0 || data.encounterId.length > 128) return null;

  const validDimensions = ["minecraft:overworld", "minecraft:nether", "minecraft:the_end"];
  if (typeof data.dimension !== "string" || !validDimensions.includes(data.dimension)) return null;

  if (typeof data.quantity !== "number" || !Number.isSafeInteger(data.quantity) || data.quantity <= 0 || data.quantity > 1000000) {
    return null;
  }

  if (data.itemCount !== undefined) {
    if (typeof data.itemCount !== "number" || !Number.isSafeInteger(data.itemCount) || data.itemCount < 0 || data.itemCount > 1000) {
      return null;
    }
  }

  const phase = data.provenReleasePhase ?? data.releasePhase;
  if (phase !== "spawn_item_triggered" && phase !== "inventory_transfer_verified") return null;

  return data as GraveKeyReleasedPayload;
}

/**
 * Verifies live server-origin Grave key released event.
 * Must match exact durable pending proof recorded on player dynamic property or world orphan.
 */
export function verifyGraveKeyReleased(
  player: Player,
  eventData: unknown,
  companion?: ServerMilestonesCompanion
): boolean {
  try {
    if (!player || !player.isValid) return false;

    const validEvent = validateGravePendingProof(eventData, player.id);
    if (!validEvent) return false;

    const holder = player as unknown as { getDynamicProperty?: (k: string) => unknown };
    let pendingRaw = typeof holder.getDynamicProperty === "function"
      ? holder.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP)
      : undefined;

    if ((pendingRaw === undefined || pendingRaw === null) && typeof (world as any).getDynamicProperty === "function") {
      pendingRaw = (world as any).getDynamicProperty(GRAVE_ORPHAN_PREFIX + player.id);
    }

    if (typeof pendingRaw !== "string" || pendingRaw.length === 0) return false;
    if (getUtf8ByteLength(pendingRaw) > 1024) return false;

    let parsedPending: unknown;
    try {
      parsedPending = JSON.parse(pendingRaw);
    } catch {
      return false;
    }

    const pendingProof = validateGravePendingProof(parsedPending, player.id);
    if (!pendingProof) return false;

    const eventPhase = validEvent.provenReleasePhase ?? validEvent.releasePhase;
    const pendingPhase = pendingProof.provenReleasePhase ?? pendingProof.releasePhase;

    if (
      pendingProof.encounterId !== validEvent.encounterId ||
      pendingProof.dimension !== validEvent.dimension ||
      pendingProof.quantity !== validEvent.quantity ||
      eventPhase !== pendingPhase
    ) {
      return false;
    }

    if (companion) {
      bindAwaitingGraveProof(companion, player.id, pendingProof);
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Clears Stalker pending milestone proof only if local confirmed milestone is durable
 * and current dynamic property matches the expected encounter ID.
 * Fault leaves pending for retry.
 */
export function clearStalkerPendingIfConfirmed(
  player: Player,
  companion: ServerMilestonesCompanion,
  expectedEncounterId?: string
): boolean {
  if (!player || !player.isValid) return false;

  // Readback verification: confirmed property must be durable on player
  const persisted = companion.loadPersistedMilestones(player);
  if (!persisted.has("server_milestones:dont_blink")) return false;

  try {
    const holder = player as unknown as {
      getDynamicProperty?: (k: string) => unknown;
      setDynamicProperty?: (k: string, v: unknown) => void;
    };
    if (typeof holder.getDynamicProperty !== "function" || typeof holder.setDynamicProperty !== "function") {
      return false;
    }

    const raw = holder.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP);
    if (typeof raw !== "string" || raw.length === 0) return false;
    if (getUtf8ByteLength(raw) > 1024) return false;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return false;
    }

    const validProof = validateStalkerPendingProof(parsed, player.id);
    if (!validProof) return false;

    if (expectedEncounterId && validProof.encounterId !== expectedEncounterId) {
      // Newer or different encounter: do not clear newer proof accidentally
      return false;
    }

    system.sendScriptEvent("economy:stalker_eye_contact_ack",JSON.stringify({playerId:player.id,encounterId:validProof.encounterId}));
    holder.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, undefined);

    // Readback verification: property must now be undefined
    const check = holder.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP);
    if (check !== undefined) {
      return false; // Fault leaves retry
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Emits server-origin economy:grave_key_release_ack event only after local milestone #16
 * has been durably confirmed on the player.
 * Grave producer grave.js clears matching pending dynamic property upon receipt.
 */
export function emitGraveKeyReleaseAckIfConfirmed(
  player: Player,
  companion: ServerMilestonesCompanion,
  expectedEncounterId?: string
): boolean {
  if (!player || !player.isValid) return false;

  const persisted = companion.loadPersistedMilestones(player);
  if (!persisted.has("server_milestones:back_from_the_dead")) return false;

  try {
    const holder = player as unknown as { getDynamicProperty?: (k: string) => unknown };
    let raw = typeof holder.getDynamicProperty === "function"
      ? holder.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP)
      : undefined;

    if ((raw === undefined || raw === null) && typeof (world as any).getDynamicProperty === "function") {
      raw = (world as any).getDynamicProperty(GRAVE_ORPHAN_PREFIX + player.id);
    }

    if (typeof raw !== "string" || raw.length === 0) return false;
    if (getUtf8ByteLength(raw) > 1024) return false;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return false;
    }

    const validProof = validateGravePendingProof(parsed, player.id);
    if (!validProof) return false;

    // Attribute first outstanding request conservatively:
    // If expectedEncounterId is bound from the completed grant, ACK only that proof.
    // Never emit newer B encounter from old A ACK!
    // If expectedEncounterId is omitted (e.g. lateral reload cleanup of already-confirmed milestone),
    // ACK the freshly validated current producer proof.
    const encounterIdToAck = expectedEncounterId ?? validProof.encounterId;
    if (!encounterIdToAck || typeof encounterIdToAck !== "string" || encounterIdToAck.length === 0) {
      return false;
    }

    const payload = JSON.stringify({
      playerId: player.id,
      encounterId: encounterIdToAck,
    });
    system.sendScriptEvent(GRAVE_KEY_RELEASE_ACK_EVENT_ID, payload);
    if (encounterIdToAck===validProof.encounterId && player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP)===raw)
      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP,undefined);
    return true;
  } catch {
    return false;
  }
}

/**
 * Retries unacknowledged pending vendor milestones (Milestones 11 and 16) for an online player.
 * If already confirmed durably, performs ACK cleanup without duplicate grant.
 * If not confirmed and valid proof exists, replays grant.
 */
export function retryVendorPendingMilestones(
  player: Player,
  companion: ServerMilestonesCompanion
): void {
  if (!player || !player.isValid) return;

  cleanupDisconnectedAndStaleAwaiting(companion);

  // Milestone 11: Don't Blink (Stalker eye contact retreat)
  try {
    const isPersistedDurable = companion.loadPersistedMilestones(player).has("server_milestones:dont_blink");
    if (isPersistedDurable) {
      clearStalkerPendingIfConfirmed(player, companion);
    } else {
      const holder = player as unknown as { getDynamicProperty?: (k: string) => unknown };
      const raw = typeof holder.getDynamicProperty === "function"
        ? holder.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP)
        : undefined;

      if (typeof raw === "string" && raw.length > 0 && getUtf8ByteLength(raw) <= 1024) {
        try {
          const parsed = JSON.parse(raw);
          const valid = validateStalkerPendingProof(parsed, player.id);
          if (valid) {
            bindAwaitingStalkerProof(companion, player.id, valid);
            companion.grantMilestone(player, "server_milestones:dont_blink");
          }
        } catch {
          // Corrupt pending proof leaves retry
        }
      }
    }
  } catch {
    // Isolated per milestone
  }

  // Milestone 16: Back from the Dead (Grave Key release)
  try {
    const isPersistedDurable = companion.loadPersistedMilestones(player).has("server_milestones:back_from_the_dead");
    if (isPersistedDurable) {
      emitGraveKeyReleaseAckIfConfirmed(player, companion);
    } else {
      const holder = player as unknown as { getDynamicProperty?: (k: string) => unknown };
      let raw = typeof holder.getDynamicProperty === "function"
        ? holder.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP)
        : undefined;

      if ((raw === undefined || raw === null) && typeof (world as any).getDynamicProperty === "function") {
        raw = (world as any).getDynamicProperty(GRAVE_ORPHAN_PREFIX + player.id);
      }

      if (typeof raw === "string" && raw.length > 0 && getUtf8ByteLength(raw) <= 1024) {
        try {
          const parsed = JSON.parse(raw);
          const valid = validateGravePendingProof(parsed, player.id);
          if (valid) {
            bindAwaitingGraveProof(companion, player.id, valid);
            companion.grantMilestone(player, "server_milestones:back_from_the_dead");
          }
        } catch {
          // Corrupt pending proof leaves retry
        }
      }
    }
  } catch {
    // Isolated per milestone
  }
}

/**
 * Installs all external vendor milestone bridges on the companion:
 * - Milestone #2: Loud & Clear (VCMC proximity voice link)
 * - Milestone #4: Staking Your Claim (LandClaim homestead sleep)
 * - Milestone #6: Bounced Back (WorldBorder repulsion)
 * - Milestone #11: Don't Blink (Stalker eye contact retreat)
 * - Milestone #16: Back from the Dead (Grave key nonempty retrieval)
 */
function receiveVendorProof(player:Player,key:string,proof:{encounterId:string}|null):boolean {
  if (!proof) return false;
  const raw=JSON.stringify(proof);
  if (getUtf8ByteLength(raw)>1024) return false;
  const existing=player.getDynamicProperty(key);
  if (existing!==undefined && existing!==raw) return false;
  if (existing===undefined) player.setDynamicProperty(key,raw);
  return player.getDynamicProperty(key)===raw;
}

export function installVendorMilestoneBridges(
  platform: EconomyPlatform,
  companion: ServerMilestonesCompanion,
  options: { stalkerEncounters: boolean }
): void {
  // Milestone #2: VCMC voice link
  companion.registerExternalHook("loud_and_clear", "economy:voice_linked", (player, raw) => {
    const data = raw as { version?: number; player?: string; status?: string } | null;
    return Boolean(
      player.isValid &&
        data?.version === 1 &&
        data.player === player.id &&
        data.status === "verified"
    );
  });

  // Milestone #4: Homestead (staking_your_claim) — Sleep in own claim bed >200m from bank centroid inside OW border
  companion.registerExternalHook(
    "staking_your_claim",
    "economy:homestead_sleep",
    (player: Player, eventData: unknown): boolean => {
      try {
        if (!player || !player.isValid) return false;
        if (player.isSleeping !== true) return false;

        const data = eventData as HomesteadSleepPayload;
        if (!data || typeof data !== "object") return false;
        if (data.version !== 1) return false;
        if (data.player !== player.id) return false;

        const owner = data.ownerName ?? data.owner;
        if (owner !== player.name) return false;

        // Canonical dimension check (no fuzzy includes)
        if (player.dimension?.id !== "minecraft:overworld") return false;
        if (data.dimension !== "minecraft:overworld") return false;

        // Timestamp freshness check: <= 10000ms old and not in the future
        if (typeof data.timestamp !== "number" || !Number.isFinite(data.timestamp)) return false;
        const now = Date.now();
        if (data.timestamp > now || now - data.timestamp > 10000) return false;

        // Centroid coordinates MUST be finite and explicitly configured; no default 0 or centroid fallback
        const bankState = platform?.bank?.getState?.() as any;
        if (!bankState) return false;
        const cx = bankState.cx;
        const cz = bankState.cz;
        if (typeof cx !== "number" || typeof cz !== "number" || !Number.isFinite(cx) || !Number.isFinite(cz)) {
          return false;
        }

        const bed = data.bedLocation;
        if (
          !bed ||
          typeof bed.x !== "number" ||
          typeof bed.y !== "number" ||
          typeof bed.z !== "number" ||
          !Number.isFinite(bed.x) ||
          !Number.isFinite(bed.y) ||
          !Number.isFinite(bed.z)
        ) {
          return false;
        }

        const pLoc = player.location;
        if (
          !pLoc ||
          typeof pLoc.x !== "number" ||
          typeof pLoc.y !== "number" ||
          typeof pLoc.z !== "number" ||
          !Number.isFinite(pLoc.x) ||
          !Number.isFinite(pLoc.y) ||
          !Number.isFinite(pLoc.z)
        ) {
          return false;
        }

        // Player must be within 3 blocks of the bed
        const distToBedSq = (pLoc.x - bed.x) ** 2 + (pLoc.y - bed.y) ** 2 + (pLoc.z - bed.z) ** 2;
        if (distToBedSq > 9) return false;

        // Bed inside Overworld border (halfSize 1024 from centroid cx, cz)
        const bedDx = Math.abs(bed.x - cx);
        const bedDz = Math.abs(bed.z - cz);
        if (bedDx >= 1024 || bedDz >= 1024) return false;

        // Player inside Overworld border
        const playerDx = Math.abs(pLoc.x - cx);
        const playerDz = Math.abs(pLoc.z - cz);
        if (playerDx >= 1024 || playerDz >= 1024) return false;

        // Distance from bank centroid must be > 200m
        const distSq = (bed.x - cx) ** 2 + (bed.z - cz) ** 2;
        if (distSq <= 200 * 200) return false;

        return true;
      } catch {
        return false;
      }
    }
  );

  // Milestone #6: Bounced Back (bounced_back) — Verified safe world border repulsion from outside to inside
  companion.registerExternalHook(
    "bounced_back",
    "economy:border_repulsed",
    (player: Player, eventData: unknown): boolean => {
      try {
        if (!player || !player.isValid) return false;

        const data = eventData as BorderRepelledPayload;
        if (!data || typeof data !== "object") return false;
        if (data.version !== 1) return false;
        if (data.player !== player.id) return false;
        if (data.success !== true) return false;

        const dimId = player.dimension?.id;
        const isOverworld = dimId === "minecraft:overworld";
        const isNether = dimId === "minecraft:nether";
        if (!isOverworld && !isNether) return false;

        // Canonical exact match dimension check
        if (data.dimension !== dimId) return false;

        // Timestamp freshness check: <= 10000ms old and not in the future
        if (typeof data.timestamp !== "number" || !Number.isFinite(data.timestamp)) return false;
        const now = Date.now();
        if (data.timestamp > now || now - data.timestamp > 10000) return false;

        // Centroid coordinates MUST be finite and explicitly configured; no default 0 or centroid fallback
        const bankState = platform?.bank?.getState?.() as any;
        if (!bankState) return false;
        const cx = bankState.cx;
        const cz = bankState.cz;
        if (typeof cx !== "number" || typeof cz !== "number" || !Number.isFinite(cx) || !Number.isFinite(cz)) {
          return false;
        }

        // Nether uses Math.floor(cx / 8) and Math.floor(cz / 8) with half 512; Overworld uses (cx, cz) with half 1024
        const expectedCenterX = isOverworld ? cx : Math.floor(cx / 8);
        const expectedCenterZ = isOverworld ? cz : Math.floor(cz / 8);
        const expectedHalf = isOverworld ? 1024 : 512;

        if (
          !data.center ||
          typeof data.center.x !== "number" ||
          typeof data.center.z !== "number" ||
          !Number.isFinite(data.center.x) ||
          !Number.isFinite(data.center.z)
        ) {
          return false;
        }
        // Exact center coordinates; no rounding
        if (data.center.x !== expectedCenterX || data.center.z !== expectedCenterZ) {
          return false;
        }

        // Exact halfSize match
        if (typeof data.halfSize !== "number" || !Number.isFinite(data.halfSize)) return false;
        if (data.halfSize !== expectedHalf) return false;

        const from = data.from;
        const to = data.to;
        if (!from || !to) return false;
        if (
          typeof from.x !== "number" ||
          typeof from.y !== "number" ||
          typeof from.z !== "number" ||
          !Number.isFinite(from.x) ||
          !Number.isFinite(from.y) ||
          !Number.isFinite(from.z)
        ) {
          return false;
        }
        if (
          typeof to.x !== "number" ||
          typeof to.y !== "number" ||
          typeof to.z !== "number" ||
          !Number.isFinite(to.x) ||
          !Number.isFinite(to.y) ||
          !Number.isFinite(to.z)
        ) {
          return false;
        }

        const pLoc = player.location;
        if (
          !pLoc ||
          typeof pLoc.x !== "number" ||
          typeof pLoc.y !== "number" ||
          typeof pLoc.z !== "number" ||
          !Number.isFinite(pLoc.x) ||
          !Number.isFinite(pLoc.y) ||
          !Number.isFinite(pLoc.z)
        ) {
          return false;
        }

        // Must be repelled from outside (> extent) to inside safe boundary (< extent)
        const fromDx = Math.abs(from.x - expectedCenterX);
        const fromDz = Math.abs(from.z - expectedCenterZ);
        const wasOutside = fromDx > expectedHalf || fromDz > expectedHalf;
        if (!wasOutside) return false;

        const toDx = Math.abs(to.x - expectedCenterX);
        const toDz = Math.abs(to.z - expectedCenterZ);
        const isToInside = toDx < expectedHalf && toDz < expectedHalf;
        if (!isToInside) return false;

        // Current player position must also be safely inside (< extent)
        const playerDx = Math.abs(pLoc.x - expectedCenterX);
        const playerDz = Math.abs(pLoc.z - expectedCenterZ);
        const isPlayerInside = playerDx < expectedHalf && playerDz < expectedHalf;
        if (!isPlayerInside) return false;

        return true;
      } catch {
        return false;
      }
    }
  );

  // A retired encounter can still have durable proof awaiting acknowledgement.
  if (options.stalkerEncounters) {
    companion.registerExternalHook(
      "dont_blink",
      STALKER_EYE_CONTACT_EVENT_ID,
      (player, data) => verifyStalkerEyeContactRetreat(player, data, companion),
      (player,data)=>receiveVendorProof(player,STALKER_EYE_CONTACT_PENDING_PROP,validateStalkerPendingProof(data,player.id))
    );
  }

  // Milestone #16: Back from the Dead (back_from_the_dead) — Grave Key release with durable DP match
  companion.registerExternalHook(
    "back_from_the_dead",
    GRAVE_KEY_RELEASED_EVENT_ID,
    (player: Player, eventData: unknown): boolean => {
      return verifyGraveKeyReleased(player, eventData, companion);
    },
    (player,data)=>receiveVendorProof(player,GRAVE_KEY_RELEASE_PENDING_PROP,validateGravePendingProof(data,player.id))
  );

  // Confirmed milestone subscription for durable ACK / pending cleanup
  if (typeof companion.onMilestoneConfirmed === "function") {
    companion.onMilestoneConfirmed((player: Player, milestoneId: string) => {
      if (milestoneId === "server_milestones:dont_blink") {
        const map = getStalkerAwaitingMap(companion);
        const awaiting = map.get(player.id);
        if (!awaiting || !awaiting.encounterId) return;
        map.delete(player.id);
        clearStalkerPendingIfConfirmed(player, companion, awaiting.encounterId);
      } else if (milestoneId === "server_milestones:back_from_the_dead") {
        const map = getGraveAwaitingMap(companion);
        const awaiting = map.get(player.id);
        if (!awaiting || !awaiting.encounterId) return;
        map.delete(player.id);
        emitGraveKeyReleaseAckIfConfirmed(player, companion, awaiting.encounterId);
      }
    });
  }

  // Pending retry provider for player join / ba:ready / interval 200 ticks
  if (typeof companion.registerPendingRetryProvider === "function") {
    companion.registerPendingRetryProvider((player: Player) => {
      retryVendorPendingMilestones(player, companion);
    });
  }
}
