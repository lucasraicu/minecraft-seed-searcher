/**
 * Central Bank & Player Economy — Daily Day-Counter & Richest-Player Announcement
 * Implements approved DAILY_WEALTH_ANNOUNCEMENT.md specification.
 *
 * Announce each new Minecraft day (Overworld world-day transition including sleep skips),
 * displaying one-based world age (world.getDay() + 1) and the richest player's verified wealth.
 *
 * Strict nonfinancial boundary:
 * - Read-only ranking snapshot consumption; no balance mutations, no inventory/chest scans.
 * - Nonmonetary world-property checkpoint with checksum and readback verification.
 * - Pure number formatting without Intl dependencies.
 * - Future A supplies verified ranking snapshot; Future E wires startup integration in main.ts.
 */

import { world, system } from "@minecraft/server";

export const DAILY_ANNOUNCEMENT_CHECKPOINT_KEY = "economy:daily_wealth_announcement_checkpoint";
export const MAX_CHECKPOINT_BYTES = 1024;

/**
 * World-day and time provider port.
 * Uses Overworld authoritative getDay() (0-based world age) and getTimeOfDay().
 */
export interface WorldDayPort {
  /** Authoritative 0-based world day counter (e.g. world.getDay()). */
  getDay(): number;
  /** Current time of day in ticks (0..23999) (e.g. world.getTimeOfDay()). */
  getTimeOfDay(): number;
}

/**
 * Audience query port. Online players across all dimensions receive broadcasts.
 */
export interface AudiencePort {
  /** Count of online players. */
  getOnlinePlayerCount(): number;
}

/**
 * Chat broadcast port. Both lines sent in one call to all online players.
 */
export interface BroadcastPort {
  /** Broadcasts announcement text in a single call. */
  broadcast(message: string): void;
}

/**
 * Authoritative ranked wealth entry provided by future financial snapshot (Owner A).
 * Accounts include all registered owners (including offline).
 * accountId is strictly private and used ONLY for stable internal tie-breaking.
 */
export interface RankedWealthEntry {
  readonly accountId: string;
  readonly displayName: string;
  readonly totalWealth: number; // available + pending + own FUNDED holds
}

export type RankingSnapshotResult =
  | { readonly status: "healthy"; readonly entries: readonly RankedWealthEntry[] }
  | { readonly status: "unhealthy"; readonly reason?: string }
  | { readonly status: "unverified"; readonly reason?: string };

/**
 * Verified ranking snapshot port (supplied by Owner A).
 */
export interface DailyRankingSnapshotPort {
  getWealthRanking(): RankingSnapshotResult;
}

/**
 * Checkpoint storage port. Scoped nonfinancial world property storage.
 */
export interface DailyCheckpointStoragePort {
  loadCheckpoint(key: string): string | null;
  saveCheckpoint(key: string, data: string): void;
}

/**
 * Scheduler timer port for interval execution (defaults to system.runInterval).
 */
export interface SchedulerPort {
  runInterval(callback: () => void, intervalTicks: number): number | { dispose(): void };
  clearRun?(handle: number): void;
  clearInterval?(handle: any): void;
}

/**
 * Versioned, bounded, nonmonetary checkpoint payload.
 */
export interface DailyAnnouncementCheckpointPayload {
  readonly version: 1;
  readonly worldId: string;
  readonly highWaterDay: number;
  readonly lastAttemptedDay: number;
  readonly lastObservedDay: number;
}

export interface DailyAnnouncementCheckpointEnvelope {
  readonly payload: DailyAnnouncementCheckpointPayload;
  readonly checksum: string;
}

/**
 * Computes exact UTF-8 byte count of a string without external dependencies.
 * Handles single-byte ASCII, multi-byte sequences, and surrogate pairs.
 */
export function getUtf8ByteLength(str: string): number {
  if (typeof str !== "string") return 0;
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      // High surrogate
      if (i + 1 < str.length) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++; // Skip low surrogate
          continue;
        }
      }
      bytes += 3; // Lone surrogate
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Truncates a string to at most maxLength characters without splitting surrogate pairs.
 */
export function truncateSurrogateSafe(str: string, maxLength = 32): string {
  if (str.length <= maxLength) return str;
  const code = str.charCodeAt(maxLength - 1);
  if (code >= 0xd800 && code <= 0xdbff) {
    return str.slice(0, maxLength - 1);
  }
  return str.slice(0, maxLength);
}

/**
 * Formats an integer with commas without using Intl or Node Buffer.
 */
export function formatIntegerWithoutIntl(val: number): string {
  if (!Number.isFinite(val)) return "0";
  const isNegative = val < 0;
  const abs = Math.floor(Math.abs(val));
  const s = abs.toString();
  let res = "";
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) {
      res += ",";
    }
    res += s[i];
  }
  return isNegative ? `-${res}` : res;
}

/**
 * Sanitizes a player display name:
 * - Strips Minecraft section color formatting codes (§.)
 * - Strips newlines, carriage returns, tabs, and control characters
 * - Collapses consecutive whitespace
 * - Bounds length surrogate-safely (max 32 characters)
 */
export function sanitizeDisplayName(name: string): string {
  if (typeof name !== "string") return "Unknown";
  let cleaned = name.replace(/§./g, "");
  cleaned = cleaned.replace(/[\r\n\x00-\x1f\x7f-\x9f]/g, " ");
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  cleaned = truncateSurrogateSafe(cleaned, 32);
  return cleaned.length > 0 ? cleaned : "Unknown";
}

/**
 * Computes deterministic 32-bit FNV-1a checksum hex string for checkpoint validation.
 */
export function computeCheckpointChecksum(payloadString: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < payloadString.length; i++) {
    h1 ^= payloadString.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0");
}

/**
 * Formats the tied leaders list according to specification:
 * - 2 names: "Alex and Steve"
 * - 3 names: "Alex, Steve and Notch"
 * - >3 names: bound to at most 3 names, followed by "and N others" (or "and 1 other")
 */
export function formatTieLeaderList(sortedTied: readonly RankedWealthEntry[]): string {
  const sanitizedNames = sortedTied.map((e) => sanitizeDisplayName(e.displayName));

  if (sanitizedNames.length <= 1) {
    return sanitizedNames[0] ?? "Unknown";
  }

  if (sanitizedNames.length === 2) {
    return `${sanitizedNames[0]} and ${sanitizedNames[1]}`;
  }

  if (sanitizedNames.length === 3) {
    return `${sanitizedNames[0]}, ${sanitizedNames[1]} and ${sanitizedNames[2]}`;
  }

  const top3 = sanitizedNames.slice(0, 3);
  const remainder = sanitizedNames.length - 3;
  const othersText = remainder === 1 ? "1 other" : `${formatIntegerWithoutIntl(remainder)} others`;
  return `${top3.join(", ")} and ${othersText}`;
}

/**
 * Validates ranking snapshot entries strictly:
 * - Must be an array.
 * - Every entry must have a non-empty string accountId.
 * - No duplicate accountIds allowed.
 * - Every entry must have a string displayName.
 * - totalWealth must be a safe integer >= 0 (no fractions, no negative wealth, no NaN, no unsafe integers).
 */
export function validateRankedWealthEntries(entries: unknown): entries is readonly RankedWealthEntry[] {
  if (!Array.isArray(entries)) return false;
  const seenAccountIds = new Set<string>();
  for (const e of entries) {
    if (!e || typeof e !== "object") return false;
    const accountId = (e as any).accountId;
    if (typeof accountId !== "string" || accountId.trim().length === 0) {
      return false;
    }
    if (seenAccountIds.has(accountId)) {
      return false; // Duplicate account ID
    }
    seenAccountIds.add(accountId);

    if (typeof (e as any).displayName !== "string") {
      return false;
    }

    const wealth = (e as any).totalWealth;
    if (typeof wealth !== "number" || !Number.isSafeInteger(wealth) || wealth < 0) {
      return false; // Fractional, unsafe integer, negative, or NaN
    }
  }
  return true;
}

/**
 * Formats the two-line public announcement:
 * Line 1: Day <N> has begun!
 * Line 2: Richest player(s), zero wealth notice, or rankings unavailable.
 */
export function formatDailyAnnouncementMessage(
  displayDay: number,
  rankingResult: RankingSnapshotResult
): string {
  const line1 = `Day ${displayDay} has begun!`;

  if (!rankingResult || rankingResult.status !== "healthy") {
    return `${line1}\nWealth rankings are temporarily unavailable.`;
  }

  const entries = rankingResult.entries;
  if (!entries || !validateRankedWealthEntries(entries)) {
    return `${line1}\nWealth rankings are temporarily unavailable.`;
  }

  if (entries.length === 0) {
    return `${line1}\nNo player has a positive bank balance yet.`;
  }

  // Find maximum total wealth across strictly validated entries
  let maxWealth = 0;
  for (const e of entries) {
    if (e.totalWealth > maxWealth) {
      maxWealth = e.totalWealth;
    }
  }

  if (maxWealth === 0) {
    return `${line1}\nNo player has a positive bank balance yet.`;
  }

  // Filter leaders tied for max wealth
  const tied = entries.filter((e) => e.totalWealth === maxWealth);
  if (tied.length === 0) {
    return `${line1}\nNo player has a positive bank balance yet.`;
  }

  // Stable internal ordering by accountId (ascending), NEVER exposing accountId in output
  const sortedTied = [...tied].sort((a, b) =>
    a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0
  );

  const coinWord = maxWealth === 1 ? "coin" : "coins";
  const formattedWealth = formatIntegerWithoutIntl(maxWealth);

  if (sortedTied.length === 1) {
    const leaderName = sanitizeDisplayName(sortedTied[0].displayName);
    return `${line1}\n${leaderName} is the richest player with ${formattedWealth} ${coinWord}.`;
  }

  const namesList = formatTieLeaderList(sortedTied);
  return `${line1}\n${namesList} are tied for richest with ${formattedWealth} ${coinWord} each.`;
}

/**
 * Checkpoint Manager:
 * Handles versioned, checksummed, bounded nonmonetary persistence.
 * Enforces fail-closed semantics on malformed or corrupted data (no reset/overwrite).
 * Enforces claim ATTEMPTED with durable read-back verification before send.
 */
export class DailyAnnouncementCheckpointManager {
  private corrupted = false;
  private currentPayload: DailyAnnouncementCheckpointPayload | null = null;

  constructor(
    private readonly storagePort: DailyCheckpointStoragePort,
    private readonly worldId: string,
    private readonly storageKey: string = DAILY_ANNOUNCEMENT_CHECKPOINT_KEY
  ) {
    if (typeof worldId !== "string" || worldId.trim().length === 0 || worldId.length > 128) {
      this.corrupted = true;
    }
  }

  public isCorrupted(): boolean {
    return this.corrupted;
  }

  public getPayload(): DailyAnnouncementCheckpointPayload | null {
    return this.currentPayload ? { ...this.currentPayload } : null;
  }

  /**
   * Initializes checkpoint.
   * If existing checkpoint found: loads, parses, and validates checksum and worldId.
   * If malformed or corrupted: FAILS CLOSED without resetting.
   * If absent (first install): baselines to initialDay and persists with read-back.
   */
  public initialize(initialDay: number): { ok: boolean; error?: string } {
    if (this.corrupted) {
      return { ok: false, error: "Checkpoint manager is corrupted; failing closed" };
    }

    if (!Number.isSafeInteger(initialDay) || initialDay < 0) {
      return { ok: false, error: "Invalid initialDay: must be a non-negative safe integer" };
    }

    let raw: string | null = null;
    try {
      raw = this.storagePort.loadCheckpoint(this.storageKey);
    } catch (err) {
      this.corrupted = true;
      return { ok: false, error: `Storage load error: ${String(err)}` };
    }

    if (raw !== null && raw.trim().length > 0) {
      const parsed = this.parseAndValidate(raw);
      if (!parsed.ok) {
        this.corrupted = true;
        return { ok: false, error: parsed.error };
      }
      this.currentPayload = parsed.payload;
      return { ok: true };
    }

    // First install: baseline to current day
    const baselinePayload: DailyAnnouncementCheckpointPayload = {
      version: 1,
      worldId: this.worldId,
      highWaterDay: initialDay,
      lastAttemptedDay: initialDay,
      lastObservedDay: initialDay,
    };

    const saveResult = this.persistAndVerifyReadback(baselinePayload);
    if (!saveResult.ok) {
      return { ok: false, error: `Failed to persist baseline checkpoint: ${saveResult.error}` };
    }

    this.currentPayload = baselinePayload;
    return { ok: true };
  }

  /**
   * Durably claims day as ATTEMPTED with read-back verification.
   */
  public claimDay(day: number): { ok: boolean; error?: string } {
    if (this.corrupted) {
      return { ok: false, error: "Checkpoint is corrupted; failing closed" };
    }

    if (!Number.isSafeInteger(day) || day < 0) {
      return { ok: false, error: "Invalid day to claim: must be a non-negative safe integer" };
    }

    const prevHighWater = this.currentPayload?.highWaterDay ?? -1;
    const newHighWater = Math.max(prevHighWater, day);

    const newPayload: DailyAnnouncementCheckpointPayload = {
      version: 1,
      worldId: this.worldId,
      highWaterDay: newHighWater,
      lastAttemptedDay: day,
      lastObservedDay: Math.max(this.currentPayload?.lastObservedDay ?? -1, day),
    };

    const saveResult = this.persistAndVerifyReadback(newPayload);
    if (!saveResult.ok) {
      return { ok: false, error: saveResult.error };
    }

    this.currentPayload = newPayload;
    return { ok: true };
  }

  /**
   * Explicit administrative reset procedure.
   * Never invoked automatically or on corrupted data.
   */
  public adminResetDeduplication(targetDay = -1): { ok: boolean; error?: string } {
    if (
      typeof targetDay !== "number" ||
      !Number.isSafeInteger(targetDay) ||
      (targetDay < 0 && targetDay !== -1)
    ) {
      return { ok: false, error: "Invalid targetDay: must be -1 or a non-negative safe integer" };
    }

    const newPayload: DailyAnnouncementCheckpointPayload = {
      version: 1,
      worldId: this.worldId,
      highWaterDay: targetDay,
      lastAttemptedDay: targetDay,
      lastObservedDay: targetDay,
    };

    const saveResult = this.persistAndVerifyReadback(newPayload);
    if (saveResult.ok) {
      this.corrupted = false;
      this.currentPayload = newPayload;
    }
    return saveResult;
  }

  private persistAndVerifyReadback(
    payload: DailyAnnouncementCheckpointPayload
  ): { ok: boolean; error?: string } {
    const payloadStr = JSON.stringify(payload);
    const checksum = computeCheckpointChecksum(payloadStr);
    const envelope: DailyAnnouncementCheckpointEnvelope = {
      payload,
      checksum,
    };
    const serialized = JSON.stringify(envelope);

    if (getUtf8ByteLength(serialized) > MAX_CHECKPOINT_BYTES) {
      return { ok: false, error: `Serialized checkpoint exceeded ${MAX_CHECKPOINT_BYTES} bytes` };
    }

    try {
      this.storagePort.saveCheckpoint(this.storageKey, serialized);
    } catch (err) {
      return { ok: false, error: `saveCheckpoint threw: ${String(err)}` };
    }

    // Readback verification
    let readbackRaw: string | null = null;
    try {
      readbackRaw = this.storagePort.loadCheckpoint(this.storageKey);
    } catch (err) {
      return { ok: false, error: `Readback loadCheckpoint threw: ${String(err)}` };
    }

    if (!readbackRaw) {
      return { ok: false, error: "Readback returned null" };
    }

    const validated = this.parseAndValidate(readbackRaw);
    if (!validated.ok) {
      return { ok: false, error: `Readback validation failed: ${validated.error}` };
    }

    if (
      validated.payload.version !== payload.version ||
      validated.payload.worldId !== payload.worldId ||
      validated.payload.highWaterDay !== payload.highWaterDay ||
      validated.payload.lastAttemptedDay !== payload.lastAttemptedDay ||
      validated.payload.lastObservedDay !== payload.lastObservedDay
    ) {
      return { ok: false, error: "Readback payload fields mismatch" };
    }

    return { ok: true };
  }

  private parseAndValidate(
    raw: string
  ): { ok: true; payload: DailyAnnouncementCheckpointPayload } | { ok: false; error: string } {
    if (getUtf8ByteLength(raw) > MAX_CHECKPOINT_BYTES) {
      return { ok: false, error: "Checkpoint raw string exceeds byte limit" };
    }

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, error: "Invalid JSON in checkpoint" };
    }

    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "Checkpoint envelope is not an object" };
    }

    if (typeof parsed.checksum !== "string" || !parsed.checksum) {
      return { ok: false, error: "Missing checksum in checkpoint envelope" };
    }

    const payload = parsed.payload;
    if (!payload || typeof payload !== "object") {
      return { ok: false, error: "Missing payload in checkpoint envelope" };
    }

    if (payload.version !== 1) {
      return { ok: false, error: `Unsupported checkpoint version: ${payload.version}` };
    }

    if (
      typeof payload.worldId !== "string" ||
      payload.worldId.trim().length === 0 ||
      payload.worldId.length > 128
    ) {
      return { ok: false, error: "Checkpoint worldId is invalid or exceeds bounds" };
    }

    if (payload.worldId !== this.worldId) {
      return { ok: false, error: `World ID mismatch: expected '${this.worldId}', got '${payload.worldId}'` };
    }

    const h = payload.highWaterDay;
    const a = payload.lastAttemptedDay;
    const o = payload.lastObservedDay;

    if (
      typeof h !== "number" ||
      !Number.isSafeInteger(h) ||
      typeof a !== "number" ||
      !Number.isSafeInteger(a) ||
      typeof o !== "number" ||
      !Number.isSafeInteger(o)
    ) {
      return { ok: false, error: "Day counters in checkpoint must be safe integers" };
    }

    if (h === -1 || a === -1 || o === -1) {
      if (h !== -1 || a !== -1 || o !== -1) {
        return { ok: false, error: "Incoherent reset state: all counters must be -1 if any is -1" };
      }
    } else {
      if (h < 0 || a < 0 || o < 0) {
        return { ok: false, error: "Day counters in checkpoint must be non-negative" };
      }
      if (a > h) {
        return { ok: false, error: "Incoherent counters: lastAttemptedDay exceeds highWaterDay" };
      }
      if (a > o) {
        return { ok: false, error: "Incoherent counters: lastAttemptedDay exceeds lastObservedDay" };
      }
    }

    const expectedChecksum = computeCheckpointChecksum(JSON.stringify(payload));
    if (parsed.checksum !== expectedChecksum) {
      return { ok: false, error: "Checksum validation failed" };
    }

    return { ok: true, payload };
  }
}

export type AnnouncementPollResult =
  | { readonly status: "idle"; readonly currentDay: number; readonly highWaterDay: number }
  | { readonly status: "announced"; readonly day: number; readonly displayDay: number; readonly message: string }
  | { readonly status: "skipped_empty_server"; readonly day: number; readonly claimSuccess: boolean }
  | { readonly status: "claim_failed"; readonly day: number; readonly error?: string }
  | { readonly status: "broadcast_error"; readonly day: number; readonly displayDay: number; readonly error: string }
  | { readonly status: "blocked"; readonly reason: string; readonly error?: string }
  | { readonly status: "ignored"; readonly reason: string };

export interface DailyWealthAnnouncementOptions {
  readonly worldId: string;
  readonly worldDayPort: WorldDayPort;
  readonly audiencePort: AudiencePort;
  readonly broadcastPort: BroadcastPort;
  readonly rankingSnapshotPort: DailyRankingSnapshotPort;
  readonly storagePort: DailyCheckpointStoragePort;
  readonly schedulerPort?: SchedulerPort;
}

/**
 * Bounded scheduler observing authoritative world-day transitions every 20 ticks.
 * - Idempotent install / dispose.
 * - Baselines to current day on install / reload.
 * - Durably claims ATTEMPTED with read-back verification before sending.
 * - No catch-up flood on empty server or forward jumps.
 * - High-water mark prevents replay on backward time changes.
 * - Never retries failed send attempts or corrupted checkpoints.
 * - Purely nonfinancial: zero balance mutations, zero container scans.
 */
export class DailyWealthAnnouncementScheduler {
  private readonly checkpointManager: DailyAnnouncementCheckpointManager;
  private intervalHandle: any = null;
  private installed = false;
  private blockedUntilReconciliation = false;
  private blockedReason: string | null = null;

  constructor(private readonly options: DailyWealthAnnouncementOptions) {
    this.checkpointManager = new DailyAnnouncementCheckpointManager(
      options.storagePort,
      options.worldId
    );
  }

  public getCheckpointManager(): DailyAnnouncementCheckpointManager {
    return this.checkpointManager;
  }

  public isInstalled(): boolean {
    return this.installed;
  }

  public isBlocked(): boolean {
    return this.blockedUntilReconciliation || this.checkpointManager.isCorrupted();
  }

  public reconcile(): boolean {
    this.blockedUntilReconciliation = false;
    this.blockedReason = null;
    let currentDay = 0;
    try {
      currentDay = this.options.worldDayPort.getDay();
    } catch {
      return false;
    }
    const initRes = this.checkpointManager.initialize(currentDay);
    return initRes.ok;
  }

  /**
   * Idempotently starts the 20-tick polling scheduler.
   */
  public install(): boolean {
    if (this.installed) return false;

    let currentDay: number;
    try {
      currentDay = this.options.worldDayPort.getDay();
    } catch {
      return false;
    }

    if (!Number.isSafeInteger(currentDay) || currentDay < 0) {
      return false;
    }

    const initRes = this.checkpointManager.initialize(currentDay);
    if (!initRes.ok) {
      // Rollback state: do not set installed, do not schedule interval
      return false;
    }

    const scheduler = this.options.schedulerPort ?? system;
    if (scheduler && typeof scheduler.runInterval === "function") {
      try {
        this.intervalHandle = scheduler.runInterval(() => {
          try {
            this.poll();
          } catch {
            // Timer exceptions safe: cannot escape timer or crash server
          }
        }, 20);
      } catch {
        this.intervalHandle = null;
        return false;
      }
    }

    this.installed = true;
    return true;
  }

  /**
   * Idempotently stops and disposes the scheduler.
   */
  public dispose(): void {
    if (!this.installed && this.intervalHandle === null) return;
    this.installed = false;

    if (this.intervalHandle !== null) {
      const scheduler = (this.options.schedulerPort ?? system) as any;
      try {
        if (typeof scheduler.clearRun === "function" && typeof this.intervalHandle === "number") {
          scheduler.clearRun(this.intervalHandle);
        } else if (typeof scheduler.clearInterval === "function") {
          scheduler.clearInterval(this.intervalHandle);
        } else if (typeof (this.intervalHandle as any)?.dispose === "function") {
          (this.intervalHandle as any).dispose();
        }
      } catch {
        // safe ignore
      }
      this.intervalHandle = null;
    }
  }

  /**
   * Synchronous polling step executed every 20 ticks (or stepped manually in tests).
   */
  public poll(): AnnouncementPollResult {
    let currentDay: number;
    try {
      currentDay = this.options.worldDayPort.getDay();
    } catch (err) {
      return { status: "blocked", reason: "world_day_port_error", error: String(err) };
    }

    if (!Number.isSafeInteger(currentDay) || currentDay < 0) {
      return { status: "ignored", reason: "invalid_world_day" };
    }

    let currentTime: number;
    try {
      currentTime = this.options.worldDayPort.getTimeOfDay();
    } catch (err) {
      return { status: "blocked", reason: "world_time_port_error", error: String(err) };
    }

    if (!Number.isSafeInteger(currentTime) || currentTime < 0) {
      return { status: "ignored", reason: "invalid_world_time" };
    }

    if (this.checkpointManager.isCorrupted()) {
      return { status: "blocked", reason: "corrupted_checkpoint" };
    }

    if (this.blockedUntilReconciliation) {
      return { status: "blocked", reason: this.blockedReason ?? "unreconciled_claim_failure" };
    }

    let payload = this.checkpointManager.getPayload();
    if (!payload) {
      const initRes = this.checkpointManager.initialize(currentDay);
      if (!initRes.ok) {
        return { status: "blocked", reason: "checkpoint_init_failed", error: initRes.error };
      }
      payload = this.checkpointManager.getPayload();
      if (!payload) {
        return { status: "blocked", reason: "checkpoint_payload_missing" };
      }
    }

    // High-water mark deduplication check:
    // If currentDay <= highWaterDay: no announcement, no idle writes!
    if (currentDay <= payload.highWaterDay) {
      return { status: "idle", currentDay, highWaterDay: payload.highWaterDay };
    }

    // Authoritative new day transition detected!
    // Natural dawn or sleep skip transition check:
    // In Minecraft Bedrock: tick 0 is dawn (6:00 AM).
    // Dawn window: 0 <= (currentTime % 24000) < 1000.
    // Noon is 6000; sunset is 12000; night is 13000..23000.
    // Artificial jumps to noon/night must NOT broadcast "Day N has begun!".
    const normalizedTime = currentTime % 24000;
    const isDawn = normalizedTime >= 0 && normalizedTime < 1000;

    if (!isDawn) {
      return { status: "idle", currentDay, highWaterDay: payload.highWaterDay };
    }

    // Check online audience across dimensions:
    let onlineCount: number;
    try {
      onlineCount = this.options.audiencePort.getOnlinePlayerCount();
    } catch (err) {
      return { status: "blocked", reason: "audience_port_error", error: String(err) };
    }

    if (!Number.isSafeInteger(onlineCount) || onlineCount < 0) {
      return { status: "blocked", reason: "invalid_audience_count" };
    }

    if (onlineCount <= 0) {
      // Empty server: skip that day's message; joining later does not replay it.
      const skipClaim = this.checkpointManager.claimDay(currentDay);
      if (!skipClaim.ok) {
        this.blockedUntilReconciliation = true;
        this.blockedReason = `empty_server_claim_failed: ${skipClaim.error ?? "storage write failed"}`;
        return {
          status: "skipped_empty_server",
          day: currentDay,
          claimSuccess: false,
        };
      }
      return {
        status: "skipped_empty_server",
        day: currentDay,
        claimSuccess: true,
      };
    }

    // Display day is one-based world age: displayDay = world.getDay() + 1
    const displayDay = currentDay + 1;

    // 1. Compute fresh verified ranking snapshot immediately before claim/send
    let rankingResult: RankingSnapshotResult;
    try {
      rankingResult = this.options.rankingSnapshotPort.getWealthRanking();
    } catch (err) {
      rankingResult = { status: "unhealthy", reason: String(err) };
    }

    // 2. Format two-line announcement text
    const message = formatDailyAnnouncementMessage(displayDay, rankingResult);

    // 3. Durably claim ATTEMPTED with verified read-back before broadcasting
    const claimRes = this.checkpointManager.claimDay(currentDay);
    if (!claimRes.ok) {
      this.blockedUntilReconciliation = true;
      this.blockedReason = `claim_failed: ${claimRes.error ?? "storage write failed"}`;
      // A failed claim sends nothing
      return { status: "claim_failed", day: currentDay, error: claimRes.error };
    }

    // 4. Send both lines in one chat call
    try {
      this.options.broadcastPort.broadcast(message);
    } catch (err) {
      // Send throws: no automatic retry (already claimed as ATTEMPTED)
      return {
        status: "broadcast_error",
        day: currentDay,
        displayDay,
        error: String(err),
      };
    }

    return {
      status: "announced",
      day: currentDay,
      displayDay,
      message,
    };
  }
}

/**
 * Factory helper for constructing the daily wealth announcement scheduler.
 */
export function createDailyWealthAnnouncementScheduler(
  options: DailyWealthAnnouncementOptions
): DailyWealthAnnouncementScheduler {
  return new DailyWealthAnnouncementScheduler(options);
}

/**
 * Standard Bedrock Script API adapter factories for world day, audience, broadcast, and storage.
 * Used for future startup integration (Owner E).
 */
export function createBedrockWorldDayPort(worldInstance = world): WorldDayPort {
  return {
    getDay(): number {
      try {
        const val = (worldInstance as any).getDay?.();
        return typeof val === "number" && Number.isSafeInteger(val) && val >= 0 ? val : 0;
      } catch {
        return 0;
      }
    },
    getTimeOfDay(): number {
      try {
        const val = (worldInstance as any).getTimeOfDay?.();
        return typeof val === "number" && Number.isSafeInteger(val) && val >= 0 ? val : 0;
      } catch {
        return 0;
      }
    },
  };
}

export function createBedrockAudiencePort(worldInstance = world): AudiencePort {
  return {
    getOnlinePlayerCount(): number {
      try {
        const players = (worldInstance as any).getAllPlayers?.();
        if (!Array.isArray(players)) return 0;
        const validCount = players.filter((p: any) => p && p.isValid).length;
        return Number.isSafeInteger(validCount) && validCount >= 0 ? validCount : 0;
      } catch {
        return 0;
      }
    },
  };
}

export function createBedrockBroadcastPort(worldInstance = world): BroadcastPort {
  return {
    broadcast(message: string): void {
      (worldInstance as any).sendMessage?.(message);
    },
  };
}

export function createBedrockDynamicPropertyStoragePort(
  worldInstance = world
): DailyCheckpointStoragePort {
  return {
    loadCheckpoint(key: string): string | null {
      try {
        const val = (worldInstance as any).getDynamicProperty?.(key);
        return typeof val === "string" ? val : null;
      } catch {
        return null;
      }
    },
    saveCheckpoint(key: string, data: string): void {
      try {
        (worldInstance as any).setDynamicProperty?.(key, data);
      } catch (err) {
        throw new Error(
          `Failed to save dynamic property '${key}': ${err instanceof Error ? err.message : String(err)}`
        );
      }
    },
  };
}
