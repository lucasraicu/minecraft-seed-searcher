/**
 * Central Bank & Player Economy — Authoritative Verified Wealth Snapshot
 *
 * Implements approved specification for verified wealth calculation:
 * - Computes fresh authoritative wealth: available + pendingCoins + own-funded request holds.
 * - Counts each coin exactly once across all registered accounts (including offline).
 * - Strictly excludes public treasury (ROYAL_TREASURY), burns, and other players.
 * - Safe display name fallback: NEVER exposes internal account IDs (e.g. falls back to "Unknown").
 * - Validates strict nonfinancial engine health, invariant holds, and discrepancy checks.
 * - Defines explicit typed WealthContributionAdapter interface from shared root to allow
 *   future item Special Requests holds (Wave 2) without invented private coin sources.
 * - Single authoritative calculation shared by daily announcements and terminal leaderboard.
 */

import type { AccountRecord, DiagnosticsReport } from "../core/types.js";
import type { EconomyPlatform } from "./types.js";
import { truncateSurrogateSafe } from "./daily_wealth_announcements.js";

/**
 * Authoritative ranked wealth entry consumed by daily announcements and leaderboard UI.
 */
export interface RankedWealthEntry {
  readonly accountId: string;
  readonly displayName: string;
  readonly totalWealth: number; // available + pendingCoins + own funded request rewards
  readonly availableCoins: number;
  readonly pendingCoins: number;
  readonly holdCoins: number;
}

export type RankingSnapshotResult =
  | { readonly status: "healthy"; readonly entries: readonly RankedWealthEntry[] }
  | { readonly status: "unhealthy"; readonly reason: string }
  | { readonly status: "unverified"; readonly reason: string };

/**
 * Typed wealth contribution adapter from shared root.
 * Allows future Special Requests service (Wave 2) to contribute own-funded request holds
 * without inventing private coin sources or bypassing the single authoritative financial root.
 *
 * How to supply it:
 * Implement WealthContributionAdapter and register via `registerWealthContributionAdapter(adapter)`
 * or attach `platform.wealthContributionAdapter = adapter`.
 * The adapter queries the shared root (e.g. ledger.publicHolds or request escrow committed in
 * the authoritative transaction root) for coins held on behalf of the account.
 */
export interface WealthContributionAdapter {
  getOwnFundedRequestHolds(accountId: string, platform: EconomyPlatform): number;
}

let registeredContributionAdapter: WealthContributionAdapter | undefined;

/**
 * Registers an authoritative WealthContributionAdapter for Special Requests holds.
 */
export function registerWealthContributionAdapter(adapter: WealthContributionAdapter | undefined): void {
  registeredContributionAdapter = adapter;
}

/**
 * Resolves own-funded request holds for an account from the registered adapter or shared root.
 * Strictly excludes public treasury, fee/ticket burns, and other players' holdings.
 */
export function getAccountRequestHolds(accountId: string, platform: EconomyPlatform): number {
  if (registeredContributionAdapter) {
    const val = registeredContributionAdapter.getOwnFundedRequestHolds(accountId, platform);
    return Number.isSafeInteger(val) && val >= 0 ? val : 0;
  }

  const platformAdapter = (platform as any)?.wealthContributionAdapter as WealthContributionAdapter | undefined;
  if (platformAdapter && typeof platformAdapter.getOwnFundedRequestHolds === "function") {
    const val = platformAdapter.getOwnFundedRequestHolds(accountId, platform);
    return Number.isSafeInteger(val) && val >= 0 ? val : 0;
  }

  // Default shared-root inspection: check ledger.publicHolds for account-owned request holds.
  // Exclude ROYAL_TREASURY, burns, other players, and settled holds.
  try {
    const ledger = platform.engine?.getLedger();
    if (!ledger?.publicHolds) return 0;
    let holdTotal = 0;
    for (const hold of ledger.publicHolds.values()) {
      if (
        hold.ownerAccountId === accountId &&
        hold.status === "HELD" &&
        hold.kind !== "ROYAL_TREASURY" &&
        (hold.kind === "SERVICE_STATE" || (hold as any).kind === "REQUEST_ESCROW")
      ) {
        if (Number.isSafeInteger(hold.coins) && hold.coins > 0) {
          holdTotal += hold.coins;
        }
      }
    }
    return holdTotal;
  } catch {
    return 0;
  }
}

/**
 * Sanitizes a display name safely.
 * Strips formatting codes (§), control characters, collapses whitespace, and limits length.
 * NEVER falls back to internal account IDs; returns "Unknown" if rawName is empty or missing.
 */
export function sanitizeSafeDisplayName(rawName: string | undefined | null): string {
  if (typeof rawName !== "string") return "Unknown";
  let cleaned = rawName.replace(/§./g, "");
  cleaned = cleaned.replace(/[\r\n\x00-\x1f\x7f-\x9f]/g, " ");
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  cleaned = truncateSurrogateSafe(cleaned, 32);
  return cleaned.length > 0 ? cleaned : "Unknown";
}

/**
 * Computes authoritative ranked wealth entries across all registered accounts (including offline).
 * Wealth = available + pendingCoins + own funded request holds.
 * Stable sort by totalWealth descending, tie-breaking by accountId ascending.
 */
export function computeRankedWealthEntries(platform: EconomyPlatform): RankedWealthEntry[] {
  const entries: RankedWealthEntry[] = [];
  try {
    const ledger = platform.engine?.getLedger();
    if (!ledger?.accounts) return [];

    const accounts = Array.from(ledger.accounts.values()) as AccountRecord[];
    for (const acc of accounts) {
      if (!acc || typeof acc.accountId !== "string" || !acc.accountId) continue;

      const available = Number.isSafeInteger(acc.coins) && acc.coins >= 0 ? acc.coins : 0;
      const pending = Number.isSafeInteger(acc.pendingCoins) && acc.pendingCoins >= 0 ? acc.pendingCoins : 0;
      const holds = getAccountRequestHolds(acc.accountId, platform);

      const totalWealth = available + pending + holds;
      if (!Number.isSafeInteger(totalWealth) || totalWealth < 0) continue;

      entries.push({
        accountId: acc.accountId,
        displayName: sanitizeSafeDisplayName(acc.displayName),
        totalWealth,
        availableCoins: available,
        pendingCoins: pending,
        holdCoins: holds,
      });
    }
  } catch {
    return [];
  }

  // Stable deterministic sorting:
  // Descending by totalWealth; stable tie-break by accountId ascending (never exposed in displayName)
  entries.sort(
    (a, b) =>
      b.totalWealth - a.totalWealth ||
      (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0)
  );

  return entries;
}

/**
 * Computes a fresh, verified authoritative ranking snapshot from the platform engine.
 * Requires healthy engine, monetary invariant hold, and zero discrepancy.
 * Returns { status: "healthy", entries } or { status: "unhealthy", reason }.
 */
export function getVerifiedWealthRanking(platform: EconomyPlatform): RankingSnapshotResult {
  if (!platform || !platform.engine) {
    return { status: "unhealthy", reason: "Platform or engine unavailable" };
  }

  let diag: DiagnosticsReport;
  try {
    diag = platform.engine.getDiagnostics();
  } catch (err) {
    return { status: "unhealthy", reason: `Failed to retrieve engine diagnostics: ${String(err)}` };
  }

  if (!diag) {
    return { status: "unhealthy", reason: "Engine diagnostics missing" };
  }

  if (!diag.healthy || !diag.invariantHolds || diag.discrepancyCoins !== 0) {
    return {
      status: "unhealthy",
      reason: `Engine unhealthy or monetary invariant failed (healthy=${diag.healthy}, invariantHolds=${diag.invariantHolds}, discrepancy=${diag.discrepancyCoins})`,
    };
  }

  if (
    diag.warnings &&
    diag.warnings.some(
      (w) =>
        w.includes("DATA_CORRUPTION") ||
        w.includes("INVARIANT_DISCREPANCY") ||
        w.includes("GATEWAY_FROZEN")
    )
  ) {
    return {
      status: "unhealthy",
      reason: `Diagnostics warnings indicate corruption or frozen state: ${diag.warnings.join("; ")}`,
    };
  }

  let ledger: any;
  try {
    ledger = platform.engine.getLedger();
  } catch (err) {
    return { status: "unhealthy", reason: `Failed to access ledger: ${String(err)}` };
  }

  if (!ledger || ledger.corrupted) {
    return { status: "unhealthy", reason: `Ledger corrupted or missing: ${ledger?.corruptionReason ?? "unknown"}` };
  }

  const engineAny = platform.engine as any;
  if (engineAny.frozen === true) {
    return { status: "unhealthy", reason: `Gateway frozen: ${engineAny.freezeReason ?? "unknown"}` };
  }

  if (engineAny.fencedOpIds && engineAny.fencedOpIds.size > 0) {
    return { status: "unhealthy", reason: `Fenced operations pending: ${engineAny.fencedOpIds.size}` };
  }

  const entries = computeRankedWealthEntries(platform);
  return { status: "healthy", entries };
}
