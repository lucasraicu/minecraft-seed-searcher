/**
 * Central Bank & Player Economy - Copy-On-Write (COW) Hierarchical Engine Constants
 * Portable ES module for Node qualification tests and Bedrock runtime.
 */

import {
  computeChecksum as baseChecksum,
  utf8ByteLength,
  PERSISTENCE_CEILINGS,
  CATEGORY_DEFINITIONS,
} from '../persistence_envelope.mjs';

import { measured } from "./profiling.mjs";
export function computeChecksum(text) { return measured("checksum", () => baseChecksum(text)); }

export {
  utf8ByteLength,
  PERSISTENCE_CEILINGS,
  CATEGORY_DEFINITIONS,
};

/**
 * Portable timestamp helper for execution profiling.
 * Uses performance.now() if available; falls back to Date.now() in BDS.
 * Note: Date.now() is a non-monotonic wall-clock fallback with ~1ms resolution in Bedrock;
 * callers should clamp elapsed durations (Math.max(0, now - start)).
 * @returns {number}
 */
export function getMonotonicNow() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Discloses truthful clock source, resolution, and monotonicity characteristics.
 * Date.now() fallback does not make a universal monotonic guarantee.
 * @returns {{ label: string, isHighRes: boolean, isMonotonic: boolean, resolutionMs: number }}
 */
export function getClockDisclosure() {
  const isHighRes = typeof performance !== 'undefined' && typeof performance.now === 'function';
  return {
    label: isHighRes ? 'performance.now' : 'Date.now_fallback (non-monotonic wall-clock)',
    isHighRes,
    isMonotonic: isHighRes,
    resolutionMs: isHighRes ? 0.001 : 1.0,
  };
}

export const COW_CONSTANTS = Object.freeze({
  SCHEMA_VERSION: 3,
  LAYOUT_DISCRIMINATOR: 'cow_v1',
  TARGET_PAGE_BYTES: 4096,
  MAX_PAGE_CEILING_BYTES: 16384,
  STRICT_PROPERTY_LIMIT_BYTES: 29999,
  MAX_SEGMENT_BYTES: 4096,
  NODE_FANOUT: 16,
  MAX_TREE_DEPTH: 4,
  MAX_RECEIPTS_RING: 20,
  TARGET_TX_P50_MS: 15,
  TARGET_TX_P95_MS: 25,
  TARGET_TX_MAX_MS: 50,
  TARGET_NOTIFICATION_P95_MS: 10,
});

export const PUBLICATION_OUTCOMES = Object.freeze({
  COMMITTED: 'COMMITTED',
  PROVEN_NOT_PUBLISHED: 'PROVEN_NOT_PUBLISHED',
  AMBIGUOUS: 'AMBIGUOUS',
});

export const TRANSACTION_PHASES = Object.freeze({
  INTENT: 'INTENT',
  FINAL: 'FINAL',
});

export const CATEGORY_PREFIXES = Object.freeze([
  'econ_acc',
  'econ_stl',
  'econ_lot',
  'econ_rec',
  'econ_op',
  'econ_job',
  'econ_tpl',
  'econ_sale',
  'econ_ret',
  'econ_lottery',
  'econ_cfg',
  'econ_hold',
  'econ_auction',
]);

export const COW_OPTIMIZATIONS = {
  factorA: false, // Segment memoization (segmentation.mjs)
  factorB: false, // Share gateway-owned immutable subtrees (gateway.mjs)
  factorC: false, // Verified boot page cache promotion (tree.mjs)
  factorD: false, // Canonical encoded node/entry reuse (tree.mjs)
  factorE: false, // Revision-bound verified financial aggregates (gateway.mjs)
};

export function setOptimizationMask(mask) {
  let num = 0;
  if (typeof mask === 'string') {
    if (mask.length === 5) {
      num = parseInt(mask, 2);
    } else {
      num = parseInt(mask, 10);
    }
  } else if (typeof mask === 'number') {
    num = mask;
  }
  COW_OPTIMIZATIONS.factorA = Boolean((num >> 4) & 1);
  COW_OPTIMIZATIONS.factorB = Boolean((num >> 3) & 1);
  COW_OPTIMIZATIONS.factorC = Boolean((num >> 2) & 1);
  COW_OPTIMIZATIONS.factorD = Boolean((num >> 1) & 1);
  COW_OPTIMIZATIONS.factorE = Boolean(num & 1);
}

export function getOptimizationMaskString() {
  return (
    (COW_OPTIMIZATIONS.factorA ? '1' : '0') +
    (COW_OPTIMIZATIONS.factorB ? '1' : '0') +
    (COW_OPTIMIZATIONS.factorC ? '1' : '0') +
    (COW_OPTIMIZATIONS.factorD ? '1' : '0') +
    (COW_OPTIMIZATIONS.factorE ? '1' : '0')
  );
}

export function resetOptimizations() {
  setOptimizationMask(0);
}

// Default to corrected baseline mask 00000 (all optimizations off by default)
const initialMask =
  (typeof process !== 'undefined' && process.env && process.env.COW_FACTOR_MASK) ||
  (typeof globalThis !== 'undefined' && globalThis.__COW_FACTOR_MASK__) ||
  '00000';
setOptimizationMask(initialMask);
