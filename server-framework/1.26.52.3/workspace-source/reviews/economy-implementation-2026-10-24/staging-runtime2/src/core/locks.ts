/**
 * Central Bank & Player Economy - Deterministic Resource Locking
 * Enforces lexicographical lock acquisition order to guarantee deadlock-free execution
 * with zero asynchronous awaits during critical mutation paths.
 */

import { EconomyError } from './types.js';

export class ResourceLocker {
  private readonly lockedKeys = new Set<string>();

  /**
   * Deterministically acquires locks for the given resource keys in lexicographical order.
   * Throws EconomyError with LOCK_CONTENTION if any resource is already held.
   * Returns an idempotent release function.
   */
  public acquire(keys: string[]): () => void {
    const uniqueSortedKeys = Array.from(new Set(keys)).sort();

    for (const key of uniqueSortedKeys) {
      if (this.lockedKeys.has(key)) {
        throw new EconomyError(
          'LOCK_CONTENTION',
          `Concurrent lock contention on resource '${key}'`,
          { resource: key, requestedKeys: uniqueSortedKeys }
        );
      }
    }

    for (const key of uniqueSortedKeys) {
      this.lockedKeys.add(key);
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const key of uniqueSortedKeys) {
        this.lockedKeys.delete(key);
      }
    };
  }

  /**
   * Executes synchronous action within deterministic locks, releasing in finally block.
   */
  public withLocks<T>(keys: string[], action: () => T): T {
    const release = this.acquire(keys);
    try {
      return action();
    } finally {
      release();
    }
  }

  public isLocked(key: string): boolean {
    return this.lockedKeys.has(key);
  }

  public activeLockCount(): number {
    return this.lockedKeys.size;
  }

  public clearAllForTesting(): void {
    this.lockedKeys.clear();
  }
}
