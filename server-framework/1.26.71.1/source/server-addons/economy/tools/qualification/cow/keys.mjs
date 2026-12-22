/**
 * Monotonic Unique Key Allocation & Recovery for COW Storage
 * Prevents key collisions across crashes, restarts, and orphan drafts.
 */

import { computeChecksum } from './constants.mjs';

export class MonotonicKeyAllocator {
  /**
   * @param {number} [initialSeqHWM=0]
   */
  constructor(initialSeqHWM = 0) {
    if (!Number.isSafeInteger(initialSeqHWM) || initialSeqHWM < 0) {
      throw new TypeError(`initialSeqHWM must be a non-negative safe integer; got ${initialSeqHWM}`);
    }
    this._seqHWM = initialSeqHWM;
  }

  getSeqHWM() {
    return this._seqHWM;
  }

  advanceSeqHWM(seq) {
    if (Number.isSafeInteger(seq) && seq > this._seqHWM) {
      this._seqHWM = seq;
    }
  }

  /**
   * Allocates next unique monotonic sequence number.
   * @returns {number}
   */
  nextSequence() {
    this._seqHWM += 1;
    return this._seqHWM;
  }

  /**
   * Allocates an immutable page key: econ_p_<generation>_<seq>_<hash8>
   * @param {number} generation
   * @param {string} payloadRaw
   * @param {string} [prefix='econ_p']
   * @param {string} [precomputedChecksum=null]
   * @returns {string}
   */
  allocatePageKey(generation, payloadRaw, prefix = 'econ_p', precomputedChecksum = null) {
    if (!Number.isSafeInteger(generation) || generation < 0) {
      throw new TypeError(`generation must be non-negative integer; got ${generation}`);
    }
    const seq = this.nextSequence();
    const hash8 = (precomputedChecksum || computeChecksum(payloadRaw)).slice(0, 8);
    return `${prefix}_${generation}_${seq}_${hash8}`;
  }

  /**
   * Allocates an immutable master root key: econ_root_<generation>_<seq>_<hash8>
   * @param {number} generation
   * @param {string} payloadRaw
   * @param {string} [precomputedChecksum=null]
   * @returns {string}
   */
  allocateRootKey(generation, payloadRaw, precomputedChecksum = null) {
    return this.allocatePageKey(generation, payloadRaw, 'econ_root', precomputedChecksum);
  }

  /**
   * Allocates an immutable segment key: econ_seg_<generation>_<seq>_<hash8>
   * @param {number} generation
   * @param {string} payloadRaw
   * @param {string} [precomputedChecksum=null]
   * @returns {string}
   */
  allocateSegmentKey(generation, payloadRaw, precomputedChecksum = null) {
    return this.allocatePageKey(generation, payloadRaw, 'econ_seg', precomputedChecksum);
  }
}

/**
 * Parses a COW key into its structural components.
 * @param {string} key
 * @returns {{ prefix: string, generation: number, sequence: number, hash8: string } | null}
 */
export function parseKey(key) {
  if (typeof key !== 'string') return null;
  const match = /^(econ_[a-z0-9]+)_(\d+)_(\d+)_([0-9a-f]{8})$/.exec(key);
  if (!match) return null;
  return {
    prefix: match[1],
    generation: parseInt(match[2], 10),
    sequence: parseInt(match[3], 10),
    hash8: match[4],
  };
}

/**
 * Recovers sequence HWM by inspecting valid roots and storage keys.
 * Advances sequence past all known allocated keys to guarantee collision immunity.
 * @param {{ loadShard: (k: string) => string | null, listShardKeys?: (p: string) => string[] }} storagePort
 * @param {string[]} [seedKeys=[]]
 * @returns {number}
 */
export function recoverSeqHWM(storagePort, seedKeys = []) {
  let maxSeq = 0;

  for (const k of seedKeys) {
    const parsed = parseKey(k);
    if (parsed && parsed.sequence > maxSeq) {
      maxSeq = parsed.sequence;
    }
  }

  if (storagePort && typeof storagePort.listShardKeys === 'function') {
    const allKeys = storagePort.listShardKeys('econ_') || [];
    for (const k of allKeys) {
      const parsed = parseKey(k);
      if (parsed && parsed.sequence > maxSeq) {
        maxSeq = parsed.sequence;
      }
    }
  }

  return maxSeq;
}
