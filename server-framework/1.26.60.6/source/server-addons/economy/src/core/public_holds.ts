import type {PublicHoldRecord} from './financial_state.js';

export const ARENA_PENDING_RESULT = 'arena:pending_result:';

/** The arena's live lookups follow ordinary hold writes and cold ledger loads. */
export class PublicHolds extends Map<string, PublicHoldRecord> {
  readonly rewardNotices = new Set<string>();
  readonly arenaPendingResults = new Set<string>();
  readonly arenaStakeMatches = new Set<string>();
  readonly arenaSpawnCleanups = new Set<string>();
  readonly arenaPracticeReturns = new Set<string>();

  constructor(entries: Iterable<readonly [string, PublicHoldRecord]> = []) {
    super();
    for (const [key, hold] of entries) this.set(key, hold);
  }

  override set(key: string, hold: PublicHoldRecord): this {
    if (key.startsWith('notice:')) this.rewardNotices.add(key);
    if (key.startsWith('arena:')) {
      if (key.startsWith(ARENA_PENDING_RESULT)) this.arenaPendingResults.add(key);
      else if (key.startsWith('arena:spawn_cleanup:')) this.arenaSpawnCleanups.add(key);
      else if (key.startsWith('arena:practice_return:')) this.arenaPracticeReturns.add(key);
      else if (key.startsWith('arena:match:')) {
        if (hold.kind === 'ARENA_ESCROW' && hold.status === 'HELD' && hold.coins > 0) this.arenaStakeMatches.add(key);
        else this.arenaStakeMatches.delete(key);
      }
    }
    return super.set(key, hold);
  }

  override delete(key: string): boolean {
    if (key.startsWith('notice:')) this.rewardNotices.delete(key);
    if (key.startsWith('arena:')) {
      this.arenaPendingResults.delete(key);
      this.arenaStakeMatches.delete(key);
      this.arenaSpawnCleanups.delete(key);
      this.arenaPracticeReturns.delete(key);
    }
    return super.delete(key);
  }

  override clear(): void {
    this.rewardNotices.clear();
    this.arenaPendingResults.clear();
    this.arenaStakeMatches.clear();
    this.arenaSpawnCleanups.clear();
    this.arenaPracticeReturns.clear();
    super.clear();
  }
}
