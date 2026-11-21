/**
 * Central Bank & Player Economy - Reference-Safe Dual-Root Mark/Sweep GC
 * Strictly forbids age-based pruning.
 * Always pins CURRENT root, PREVIOUS root, active in-flight drafts, and pinned reconciliation snapshots.
 * Carries expected checksums, descriptors, depth bounds, and aborts all deletions if any pinned subtree is unverified.
 * Implements actual incremental mark AND sweep with persistent/in-memory GC session, work budgets,
 * generation barrier protection, and interleaved new root detection.
 */

import { COW_CONSTANTS, computeChecksum, utf8ByteLength, getMonotonicNow } from './constants.mjs';
import { loadVerifiedPage } from './tree.mjs';
import { parseKey } from './keys.mjs';

function verifySegmentIntegrity(storagePort, segKey, expectedRecordKey = null) {
  const segRaw = storagePort.loadShard(segKey);
  if (segRaw === null) {
    throw new Error(`STORAGE_ERROR: Missing segment page '${segKey}'`);
  }
  const segBytes = utf8ByteLength(segRaw);
  if (segBytes > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
    throw new Error(`STORAGE_ERROR: Segment page '${segKey}' exceeds 16KiB ceiling: ${segBytes}`);
  }
  if (segBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(`STORAGE_ERROR: Segment page '${segKey}' exceeds property limit: ${segBytes}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(segRaw);
  } catch (e) {
    throw new Error(`STORAGE_ERROR: Corrupted JSON in segment page '${segKey}': ${e.message}`);
  }
  if (!parsed || parsed.type !== 'segment') {
    throw new Error(`STORAGE_ERROR: Invalid segment header type in '${segKey}'`);
  }
  if (expectedRecordKey && parsed.recordKey !== expectedRecordKey) {
    throw new Error(`STORAGE_ERROR: Segment '${segKey}' recordKey mismatch: expected ${expectedRecordKey}, got ${parsed.recordKey}`);
  }
  const parsedKey = parseKey(segKey);
  if (parsedKey && parsedKey.hash8) {
    const calcHash8 = computeChecksum(segRaw).slice(0, 8);
    if (calcHash8 !== parsedKey.hash8) {
      throw new Error(`STORAGE_ERROR: Segment '${segKey}' hash8 mismatch: declared ${parsedKey.hash8}, calculated ${calcHash8}`);
    }
  }
  return parsed;
}

// Scoped per-store verified subtree cache: WeakMap<storagePort, Map<cacheKey, Set<string>>>
const storeSubtreeCaches = new WeakMap();
const fallbackSubtreeCache = new Map();
const MAX_SUBTREE_CACHE_SIZE = 500;

function getStoreCache(storagePort) {
  if (!storagePort) return null;
  if (typeof storagePort === 'object' || typeof storagePort === 'function') {
    let cache = storeSubtreeCaches.get(storagePort);
    if (!cache) {
      cache = new Map();
      storeSubtreeCaches.set(storagePort, cache);
    }
    return cache;
  }
  return fallbackSubtreeCache;
}

export function clearReachablePageCache(storagePort = null) {
  if (storagePort) {
    const cache = getStoreCache(storagePort);
    if (cache) cache.clear();
  } else {
    fallbackSubtreeCache.clear();
  }
}

function getCachedSubtree(storagePort, pageKey, checksum, depth) {
  const cache = getStoreCache(storagePort);
  if (!cache) return null;
  const cacheKey = `${pageKey}:${checksum || ''}:${depth ?? ''}`;
  return cache.get(cacheKey) || null;
}

function setCachedSubtree(storagePort, pageKey, checksum, depth, keys) {
  const cache = getStoreCache(storagePort);
  if (!cache) return;
  if (cache.size >= MAX_SUBTREE_CACHE_SIZE) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
  const cacheKey = `${pageKey}:${checksum || ''}:${depth ?? ''}`;
  cache.set(cacheKey, new Set(keys));
}

/**
 * Traverses all reachable pages from a master root, carrying expected checksums,
 * descriptors, depth bounds, and segment descriptors.
 * Returns an iterable Set with .verified and .error properties attached.
 * Sets verified = false if ANY referenced page fails load, checksum, or descriptor verification.
 * Scoped by storagePort and expected checksum/depth to prevent cross-store or stale descriptor bypass.
 *
 * @param {{ loadShard: (k: string) => string | null }} storagePort
 * @param {object} masterRoot
 * @returns {Set<string> & { verified: boolean, error?: Error }}
 */
export function collectReachablePageKeys(storagePort, masterRoot) {
  const reachable = new Set();
  reachable.verified = true;
  reachable.error = null;
  reachable.reachable = reachable;

  if (!masterRoot || typeof masterRoot !== 'object') {
    return reachable;
  }

  try {
    if (masterRoot.currentRootKey) {
      reachable.add(masterRoot.currentRootKey);
    }
    if (masterRoot.pageKey) {
      reachable.add(masterRoot.pageKey);
    }

    const categoryRoots = masterRoot.categoryRoots || {};
    for (const catKey of Object.keys(categoryRoots)) {
      const catDesc = categoryRoots[catKey];
      if (!catDesc || !catDesc.pageKey) continue;

      // Fast-path: category root unchanged and its complete subtree is already verified for this exact store & descriptor
      const cached = getCachedSubtree(storagePort, catDesc.pageKey, catDesc.checksum, catDesc.depth);
      if (cached) {
        for (const k of cached) {
          reachable.add(k);
        }
        continue;
      }

      const queue = [
        {
          pageKey: catDesc.pageKey,
          checksum: catDesc.checksum,
          depth: catDesc.depth,
          byteLength: catDesc.byteLength,
        },
      ];

      const categoryKeys = new Set();

      while (queue.length > 0) {
        const item = queue.shift();
        if (!item || !item.pageKey) continue;
        if (reachable.has(item.pageKey)) {
          categoryKeys.add(item.pageKey);
          continue;
        }

        const cachedItem = getCachedSubtree(storagePort, item.pageKey, item.checksum, item.depth);
        if (cachedItem) {
          for (const k of cachedItem) {
            reachable.add(k);
            categoryKeys.add(k);
          }
          continue;
        }

        reachable.add(item.pageKey);
        categoryKeys.add(item.pageKey);

        // Load and verify page with expected checksum and depth
        // If checksum, load, or ceiling check fails, loadVerifiedPage THROWS
        const node = loadVerifiedPage(storagePort, item.pageKey, item.checksum, item.depth);

        if (node.type === 'cow_index') {
          if (!Array.isArray(node.children)) {
            throw new Error(`STORAGE_ERROR: Index page '${item.pageKey}' missing children array`);
          }
          for (const child of node.children) {
            if (!child || !child.pageKey) {
              throw new Error(`STORAGE_ERROR: Corrupted child pointer in index page '${item.pageKey}'`);
            }
            if (child.byteLength > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
              throw new Error(
                `STORAGE_ERROR: Child page '${child.pageKey}' exceeds 16KiB ceiling: ${child.byteLength}`
              );
            }
            queue.push({
              pageKey: child.pageKey,
              checksum: child.checksum,
              depth: node.depth - 1,
              byteLength: child.byteLength,
            });
          }
        } else if (node.type === 'cow_leaf') {
          if (!Array.isArray(node.entries)) {
            throw new Error(`STORAGE_ERROR: Leaf page '${item.pageKey}' missing entries array`);
          }
          const leafSubtree = new Set([item.pageKey]);
          for (const entry of node.entries) {
            if (entry && entry.isSegmented && Array.isArray(entry.segmentKeys)) {
              for (const segKey of entry.segmentKeys) {
                reachable.add(segKey);
                categoryKeys.add(segKey);
                leafSubtree.add(segKey);
                // Verify segment page exists, has valid structure and checksum
                verifySegmentIntegrity(storagePort, segKey, entry.key);
              }
            }
          }
          setCachedSubtree(storagePort, item.pageKey, item.checksum, item.depth, leafSubtree);
        } else {
          throw new Error(`STORAGE_ERROR: Unknown node type '${node.type}' in page '${item.pageKey}'`);
        }
      }

      // Memoize the verified reachable keys for this immutable category root on this storagePort
      setCachedSubtree(storagePort, catDesc.pageKey, catDesc.checksum, catDesc.depth, categoryKeys);
    }

    return reachable;
  } catch (err) {
    clearReachablePageCache(storagePort);
    reachable.verified = false;
    reachable.error = err;
    return reachable;
  }
}

/**
 * Incremental GC Session managing bounded Mark and Sweep cycles across ticks.
 * Supports persistent serialization, work budgets, generation barriers,
 * and interleaved root updates so newly published roots are never swept.
 */
export class GCSession {
  /**
   * @param {{
   *   loadShard: (k: string) => string | null,
   *   deleteShard: (k: string) => void,
   *   listShardKeys?: (prefix: string) => string[]
   * }} storagePort
   * @param {object} [options]
   */
  constructor(storagePort, options = {}) {
    this.storagePort = storagePort;
    this.phase = 'IDLE'; // 'IDLE' | 'MARK' | 'SWEEP' | 'ABORTED'
    this.markQueue = []; // array of { pageKey, checksum, depth, byteLength }
    this.pinnedKeys = new Set();
    this.pinnedKeys.add('econ_meta');
    this.scannedCandidateKeys = null;
    this.sweepCursor = 0;
    this.sweptKeys = [];
    this.currentRootKey = null;
    this.previousRootKey = null;
    this.auditRootKeys = new Set();
    this.generationBarrier = null;
    this.aborted = false;
    this.abortReason = '';
    this.markSteps = 0;
    this.sweepSteps = 0;
    this.pendingCachedKeys = null;
    this.pendingSegmentVerifications = null;
    this.listShardKeysCostMs = 0;
  }

  /**
   * Starts a fresh GC cycle.
   */
  startCycle(currentMasterRoot, previousMasterRoot, options = {}) {
    this.phase = 'MARK';
    this.aborted = false;
    this.abortReason = '';
    this.markQueue = [];
    this.pinnedKeys = new Set();
    this.pinnedKeys.add('econ_meta');
    this.scannedCandidateKeys = null;
    this.sweepCursor = 0;
    this.sweptKeys = [];
    this.currentRootKey = null;
    this.previousRootKey = null;
    this.auditRootKeys.clear();
    this.generationBarrier = options.generationBarrier ?? null;
    this.markSteps = 0;
    this.sweepSteps = 0;
    this.pendingCachedKeys = null;
    this.pendingSegmentVerifications = null;
    this.listShardKeysCostMs = 0;

    this.registerRoots(currentMasterRoot, previousMasterRoot, options);
  }

  /**
   * Registers or updates roots, detecting interleaved root commits.
   * If a new root was published, pins it immediately and queues its category roots
   * so newly published refs are NEVER swept!
   */
  registerRoots(currentMasterRoot, previousMasterRoot, options = {}) {
    const inFlightKeys = options.inFlightKeys || [];
    const pinnedKeysExtra = options.pinnedKeys || [];
    const auditRoots = options.auditRoots || [];
    if (options.generationBarrier !== undefined && options.generationBarrier !== null) {
      this.generationBarrier = options.generationBarrier;
    }

    // Pin in-flight and extra keys immediately
    for (const k of inFlightKeys) this.pinnedKeys.add(k);
    for (const k of pinnedKeysExtra) this.pinnedKeys.add(k);

    let newRootsEnqueued = false;

    // Register / update CURRENT master root
    if (currentMasterRoot) {
      const curKey = currentMasterRoot.pageKey || currentMasterRoot.currentRootKey;
      if (curKey && curKey !== this.currentRootKey) {
        // Interleaved root change detected!
        this.currentRootKey = curKey;
        this.pinnedKeys.add(curKey);
        this._enqueueRoot(currentMasterRoot);
        newRootsEnqueued = true;
      } else if (!this.currentRootKey && curKey) {
        this.currentRootKey = curKey;
        this.pinnedKeys.add(curKey);
        this._enqueueRoot(currentMasterRoot);
        newRootsEnqueued = true;
      }
    }

    // Register / update PREVIOUS master root
    if (previousMasterRoot) {
      const prevKey = previousMasterRoot.pageKey || previousMasterRoot.currentRootKey;
      if (prevKey && prevKey !== this.previousRootKey) {
        this.previousRootKey = prevKey;
        this.pinnedKeys.add(prevKey);
        this._enqueueRoot(previousMasterRoot);
        newRootsEnqueued = true;
      } else if (!this.previousRootKey && prevKey) {
        this.previousRootKey = prevKey;
        this.pinnedKeys.add(prevKey);
        this._enqueueRoot(previousMasterRoot);
        newRootsEnqueued = true;
      }
    }

    // Register audit roots
    for (const auditRoot of auditRoots) {
      const aKey = auditRoot.pageKey || auditRoot.currentRootKey;
      if (aKey && !this.auditRootKeys.has(aKey)) {
        this.auditRootKeys.add(aKey);
        this.pinnedKeys.add(aKey);
        this._enqueueRoot(auditRoot);
        newRootsEnqueued = true;
      }
    }

    // SAFETY CRITICAL: If ANY new root was registered, or if mark queue has pending items,
    // deletions MUST be suspended immediately!
    if (newRootsEnqueued || this.markQueue.length > 0 || (this.pendingCachedKeys && this.pendingCachedKeys.length > 0) || this.pendingSegmentVerifications) {
      if (this.phase === 'SWEEP') {
        this.phase = 'MARK';
      }
    }
  }

  _enqueueRoot(root) {
    if (!root || typeof root !== 'object') return;
    if (root.pageKey) this.pinnedKeys.add(root.pageKey);
    if (root.currentRootKey) this.pinnedKeys.add(root.currentRootKey);

    const categoryRoots = root.categoryRoots || {};
    for (const catKey of Object.keys(categoryRoots)) {
      const catDesc = categoryRoots[catKey];
      if (catDesc && catDesc.pageKey) {
        this.pinnedKeys.add(catDesc.pageKey);
        this.markQueue.push({
          pageKey: catDesc.pageKey,
          checksum: catDesc.checksum,
          depth: catDesc.depth,
          byteLength: catDesc.byteLength,
        });
      }
    }
  }

  /**
   * Executes a bounded slice of mark work.
   * @param {number} budget Max nodes to process
   * @returns {{ stepsDone: number, done: boolean, error?: Error }}
   */
  stepMark(budget = 50) {
    if (this.phase !== 'MARK') {
      return { stepsDone: 0, done: this.phase !== 'MARK' };
    }

    let steps = 0;
    try {
      // 1. Drain pending cached keys first, counting steps towards budget
      if (this.pendingCachedKeys && this.pendingCachedKeys.length > 0) {
        while (this.pendingCachedKeys.length > 0 && steps < budget) {
          const k = this.pendingCachedKeys.shift();
          this.pinnedKeys.add(k);
          steps++;
          this.markSteps++;
        }
        if (this.pendingCachedKeys.length > 0) {
          return { stepsDone: steps, done: false };
        }
        this.pendingCachedKeys = null;
      }

      // 2. Drain pending segment verifications for a leaf, counting each segment load towards budget
      if (this.pendingSegmentVerifications) {
        const p = this.pendingSegmentVerifications;
        while (p.segIndex < p.segments.length && steps < budget) {
          const { segKey, recordKey } = p.segments[p.segIndex];
          this.pinnedKeys.add(segKey);
          p.leafKeys.push(segKey);
          verifySegmentIntegrity(this.storagePort, segKey, recordKey);
          p.segIndex++;
          steps++;
          this.markSteps++;
        }
        if (p.segIndex < p.segments.length) {
          return { stepsDone: steps, done: false };
        }
        setCachedSubtree(this.storagePort, p.leafKey, p.checksum, p.depth, p.leafKeys);
        this.pendingSegmentVerifications = null;
      }

      // 3. Process markQueue
      while (this.markQueue.length > 0 && steps < budget) {
        const item = this.markQueue.shift();
        if (!item || !item.pageKey) continue;

        // Check scoped cache
        const cached = getCachedSubtree(this.storagePort, item.pageKey, item.checksum, item.depth);
        if (cached) {
          const keys = Array.from(cached);
          const take = Math.min(keys.length, budget - steps);
          for (let i = 0; i < take; i++) {
            this.pinnedKeys.add(keys[i]);
            steps++;
            this.markSteps++;
          }
          if (take < keys.length) {
            this.pendingCachedKeys = keys.slice(take);
            return { stepsDone: steps, done: false };
          }
          continue;
        }

        this.pinnedKeys.add(item.pageKey);
        steps++;
        this.markSteps++;

        // Load and verify page with expected checksum and depth
        const node = loadVerifiedPage(this.storagePort, item.pageKey, item.checksum, item.depth);

        if (node.type === 'cow_index') {
          if (!Array.isArray(node.children)) {
            throw new Error(`STORAGE_ERROR: Index page '${item.pageKey}' missing children array`);
          }
          for (const child of node.children) {
            if (!child || !child.pageKey) {
              throw new Error(`STORAGE_ERROR: Corrupted child pointer in index page '${item.pageKey}'`);
            }
            if (child.byteLength > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
              throw new Error(`STORAGE_ERROR: Child page '${child.pageKey}' exceeds 16KiB ceiling: ${child.byteLength}`);
            }
            this.pinnedKeys.add(child.pageKey);
            this.markQueue.push({
              pageKey: child.pageKey,
              checksum: child.checksum,
              depth: node.depth - 1,
              byteLength: child.byteLength,
            });
          }
        } else if (node.type === 'cow_leaf') {
          if (!Array.isArray(node.entries)) {
            throw new Error(`STORAGE_ERROR: Leaf page '${item.pageKey}' missing entries array`);
          }
          const leafKeys = [item.pageKey];
          const segmentsToVerify = [];
          for (const entry of node.entries) {
            if (entry && entry.isSegmented && Array.isArray(entry.segmentKeys)) {
              for (const segKey of entry.segmentKeys) {
                segmentsToVerify.push({ segKey, recordKey: entry.key });
              }
            }
          }

          if (segmentsToVerify.length === 0) {
            setCachedSubtree(this.storagePort, item.pageKey, item.checksum, item.depth, leafKeys);
          } else {
            let segIdx = 0;
            while (segIdx < segmentsToVerify.length && steps < budget) {
              const { segKey, recordKey } = segmentsToVerify[segIdx];
              this.pinnedKeys.add(segKey);
              leafKeys.push(segKey);
              verifySegmentIntegrity(this.storagePort, segKey, recordKey);
              segIdx++;
              steps++;
              this.markSteps++;
            }
            if (segIdx < segmentsToVerify.length) {
              this.pendingSegmentVerifications = {
                leafKey: item.pageKey,
                checksum: item.checksum,
                depth: item.depth,
                segments: segmentsToVerify,
                segIndex: segIdx,
                leafKeys,
              };
              return { stepsDone: steps, done: false };
            }
            setCachedSubtree(this.storagePort, item.pageKey, item.checksum, item.depth, leafKeys);
          }
        } else {
          throw new Error(`STORAGE_ERROR: Unknown node type '${node.type}' in page '${item.pageKey}'`);
        }
      }

      if (this.markQueue.length === 0 && !this.pendingCachedKeys && !this.pendingSegmentVerifications) {
        this.phase = 'SWEEP';
        return { stepsDone: steps, done: true };
      }
      return { stepsDone: steps, done: false };
    } catch (err) {
      // FAIL-CLOSED: Corrupt node or unreadable page aborts ALL deletions!
      this.aborted = true;
      this.abortReason = `Mark traversal verification failed: ${err.message}`;
      this.phase = 'ABORTED';
      this.markQueue = [];
      this.pendingCachedKeys = null;
      this.pendingSegmentVerifications = null;
      clearReachablePageCache(this.storagePort);
      return { stepsDone: steps, done: true, error: err };
    }
  }

  /**
   * Executes a bounded slice of sweep work.
   * @param {number} maxDeletions Max keys to delete in this slice
   * @param {number} batchSize Max keys to inspect in this slice
   * @param {string[]} [keysToScan]
   * @returns {{ sweptKeys: string[], done: boolean, unpinnedRemaining: number, listKeysCostMs?: number }}
   */
  stepSweep(maxDeletions = 50, batchSize = 100, keysToScan = null) {
    if (this.phase !== 'SWEEP') {
      return { sweptKeys: [], done: this.phase === 'IDLE' || this.aborted, unpinnedRemaining: 0 };
    }

    if (this.markQueue.length > 0 || (this.pendingCachedKeys && this.pendingCachedKeys.length > 0) || this.pendingSegmentVerifications) {
      this.phase = 'MARK';
      return { sweptKeys: [], done: false, unpinnedRemaining: 0 };
    }

    if (this.scannedCandidateKeys === null) {
      const tListStart = getMonotonicNow();
      if (keysToScan) {
        this.scannedCandidateKeys = keysToScan;
      } else if (typeof this.storagePort.listShardKeys === 'function') {
        this.scannedCandidateKeys = this.storagePort.listShardKeys('econ_') || [];
      } else {
        this.phase = 'IDLE';
        return { sweptKeys: [], done: true, unpinnedRemaining: 0 };
      }
      this.listShardKeysCostMs = Math.max(0, getMonotonicNow() - tListStart);
      this.sweepCursor = 0;
    }

    const allKeys = this.scannedCandidateKeys;
    let inspected = 0;
    const sliceSwept = [];

    while (this.sweepCursor < allKeys.length && inspected < batchSize && sliceSwept.length < maxDeletions) {
      const key = allKeys[this.sweepCursor];
      this.sweepCursor++;
      inspected++;

      if (key.startsWith('econ_p_') || key.startsWith('econ_seg_') || key.startsWith('econ_root_')) {
        if (!this.pinnedKeys.has(key)) {
          if (this.generationBarrier !== null && this.generationBarrier !== undefined) {
            const parsed = parseKey(key);
            if (parsed && parsed.generation >= this.generationBarrier) {
              continue;
            }
          }
          this.storagePort.deleteShard(key);
          sliceSwept.push(key);
          this.sweptKeys.push(key);
        }
      }
    }

    this.sweepSteps += sliceSwept.length;
    const done = this.sweepCursor >= allKeys.length;
    if (done) {
      this.phase = 'IDLE';
    }

    return {
      sweptKeys: sliceSwept,
      done,
      unpinnedRemaining: Math.max(0, allKeys.length - this.sweepCursor),
      listKeysCostMs: this.listShardKeysCostMs || 0,
    };
  }

  /**
   * Serializes session state to plain JSON-serializable object for optional persistence.
   */
  serialize() {
    return {
      phase: this.phase,
      markQueue: this.markQueue,
      pinnedKeys: Array.from(this.pinnedKeys),
      currentRootKey: this.currentRootKey,
      previousRootKey: this.previousRootKey,
      auditRootKeys: Array.from(this.auditRootKeys),
      generationBarrier: this.generationBarrier,
      sweepCursor: this.sweepCursor,
      sweptKeys: this.sweptKeys,
      aborted: this.aborted,
      abortReason: this.abortReason,
      markSteps: this.markSteps,
      sweepSteps: this.sweepSteps,
      pendingCachedKeys: this.pendingCachedKeys ? [...this.pendingCachedKeys] : null,
      pendingSegmentVerifications: this.pendingSegmentVerifications ? JSON.parse(JSON.stringify(this.pendingSegmentVerifications)) : null,
      listShardKeysCostMs: this.listShardKeysCostMs || 0,
    };
  }

  /**
   * Restores session state from serialized object.
   */
  static deserialize(data, storagePort) {
    const session = new GCSession(storagePort);
    if (!data || typeof data !== 'object') return session;
    session.phase = data.phase || 'IDLE';
    session.markQueue = Array.isArray(data.markQueue) ? [...data.markQueue] : [];
    session.pinnedKeys = new Set(data.pinnedKeys || ['econ_meta']);
    session.currentRootKey = data.currentRootKey || null;
    session.previousRootKey = data.previousRootKey || null;
    session.auditRootKeys = new Set(data.auditRootKeys || []);
    session.generationBarrier = data.generationBarrier ?? null;
    session.sweepCursor = data.sweepCursor || 0;
    session.sweptKeys = Array.isArray(data.sweptKeys) ? [...data.sweptKeys] : [];
    session.aborted = !!data.aborted;
    session.abortReason = data.abortReason || '';
    session.markSteps = data.markSteps || 0;
    session.sweepSteps = data.sweepSteps || 0;
    session.pendingCachedKeys = Array.isArray(data.pendingCachedKeys) ? [...data.pendingCachedKeys] : null;
    session.pendingSegmentVerifications = data.pendingSegmentVerifications ? JSON.parse(JSON.stringify(data.pendingSegmentVerifications)) : null;
    session.listShardKeysCostMs = data.listShardKeysCostMs || 0;
    return session;
  }
}

// Active sessions per storagePort
const activeSessions = new WeakMap();
const fallbackSessionMap = new Map();

export function getOrCreateGCSession(storagePort, options = {}) {
  let session = null;
  if (storagePort && (typeof storagePort === 'object' || typeof storagePort === 'function')) {
    session = activeSessions.get(storagePort);
    if (!session) {
      session = new GCSession(storagePort, options);
      activeSessions.set(storagePort, session);
    }
  } else {
    session = fallbackSessionMap.get('default');
    if (!session) {
      session = new GCSession(storagePort, options);
      fallbackSessionMap.set('default', session);
    }
  }
  return session;
}

/**
 * Runs reference-safe Mark/Sweep Garbage Collection across storage.
 * Strictly aborts all deletions if ANY pinned root or subtree is unverified or fails checksum.
 * Executes in actual incremental bounded slices with generation barrier protection and GC session.
 *
 * @param {{
 *   loadShard: (k: string) => string | null,
 *   deleteShard: (k: string) => void,
 *   listShardKeys?: (prefix: string) => string[]
 * }} storagePort
 * @param {object | null} currentMasterRoot
 * @param {object | null} previousMasterRoot
 * @param {object} [options]
 * @param {GCSession} [options.session]
 * @param {boolean} [options.freshCycle=false]
 * @param {boolean} [options.incremental=false]
 * @param {number} [options.markBudget]
 * @param {number} [options.maxDeletions=500]
 * @param {number} [options.batchSize=100]
 * @param {number} [options.generationBarrier]
 * @param {string[]} [options.inFlightKeys]
 * @param {string[]} [options.pinnedKeys]
 * @param {object[]} [options.auditRoots]
 * @param {string[]} [options.keysToScan]
 * @returns {{
 *   phase: string,
 *   pinnedCount: number,
 *   sweptKeys: string[],
 *   unpinnedRemaining: number,
 *   nextCursor?: number,
 *   hasMore: boolean,
 *   aborted: boolean,
 *   reason?: string,
 *   session: GCSession
 * }}
 */
export function runDualRootMarkSweepGC(storagePort, currentMasterRoot, previousMasterRoot, options = {}) {
  const session = options.session || getOrCreateGCSession(storagePort, options);

  // If session is IDLE or starting fresh cycle
  if (session.phase === 'IDLE' || options.freshCycle) {
    session.startCycle(currentMasterRoot, previousMasterRoot, options);
  } else {
    // Interleaved root check / register new roots & in-flight pins
    session.registerRoots(currentMasterRoot, previousMasterRoot, options);
  }

  if (session.aborted) {
    return {
      phase: session.phase,
      pinnedCount: session.pinnedKeys.size,
      sweptKeys: [],
      unpinnedRemaining: 0,
      nextCursor: 0,
      hasMore: false,
      aborted: true,
      reason: session.abortReason,
      session,
    };
  }

  const markBudget = options.markBudget ?? (options.incremental ? (options.batchSize ?? 50) : 500);
  const maxDeletions = options.maxDeletions ?? 500;
  const batchSize = options.batchSize ?? 100;

  // 1. Mark phase step
  let markFinishedThisSlice = false;
  if (session.phase === 'MARK') {
    session.stepMark(markBudget);
    if (session.phase === 'SWEEP') {
      markFinishedThisSlice = true;
    }
  }

  if (session.aborted) {
    return {
      phase: session.phase,
      pinnedCount: session.pinnedKeys.size,
      sweptKeys: [],
      unpinnedRemaining: 0,
      nextCursor: 0,
      hasMore: false,
      aborted: true,
      reason: session.abortReason,
      session,
    };
  }

  // 2. Sweep phase step if mark is complete
  let sweepRes = { sweptKeys: [], done: false, unpinnedRemaining: 0 };
  if (session.phase === 'SWEEP' && (!options.incremental || !markFinishedThisSlice)) {
    sweepRes = session.stepSweep(maxDeletions, batchSize, options.keysToScan);
  }

  const hasMore = (session.phase === 'MARK' || session.phase === 'SWEEP') && !session.aborted;

  return {
    phase: session.phase,
    pinnedCount: session.pinnedKeys.size,
    sweptKeys: sweepRes.sweptKeys,
    unpinnedRemaining: sweepRes.unpinnedRemaining,
    nextCursor: session.sweepCursor,
    hasMore,
    aborted: false,
    session,
  };
}
