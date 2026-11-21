/**
 * Central Bank & Player Economy - COW Publication State Machine & 3-Way Ambiguity Handling
 * 1. Data pages written and verified FIRST
 * 2. Master root written and verified SECOND
 * 3. Stable pointer econ_meta written and read back LAST
 * 4. Outcomes strictly classified: COMMITTED / PROVEN_NOT_PUBLISHED / AMBIGUOUS
 */

import { COW_CONSTANTS, PUBLICATION_OUTCOMES, computeChecksum, utf8ByteLength, getMonotonicNow } from './constants.mjs';
import { scanAllEntriesInTree, COW_COUNTERS } from './tree.mjs';

export class AmbiguousPublicationError extends Error {
  /**
   * @param {string} message
   * @param {string} candidateRootKey
   * @param {string | null} previousRootKey
   * @param {any} [dualEvidence]
   */
  constructor(message, candidateRootKey, previousRootKey, dualEvidence = null) {
    super(message);
    this.name = 'AmbiguousPublicationError';
    this.outcome = PUBLICATION_OUTCOMES.AMBIGUOUS;
    this.candidateRootKey = candidateRootKey;
    this.previousRootKey = previousRootKey;
    this.dualEvidence = dualEvidence;
  }
}

export class ExecutionFence {
  constructor() {
    this._isFenced = false;
    this._fenceReason = '';
    this._dualEvidence = null;
  }

  isFenced() {
    return this._isFenced;
  }

  getReason() {
    return this._fenceReason;
  }

  getDualEvidence() {
    return this._dualEvidence;
  }

  /**
   * Enters fail-closed execution fence.
   * @param {string} reason
   * @param {any} [dualEvidence]
   */
  fence(reason, dualEvidence = null) {
    this._isFenced = true;
    this._fenceReason = reason;
    this._dualEvidence = dualEvidence;
  }

  clearFence() {
    this._isFenced = false;
    this._fenceReason = '';
    this._dualEvidence = null;
  }

  assertNotFenced() {
    if (this._isFenced) {
      throw new Error(
        `EXECUTION_FENCED: Economic engine is fenced due to ambiguous publication state: ${this._fenceReason}`
      );
    }
  }
}

function safeTimestamp(clockFn) {
  try {
    const t = clockFn();
    return typeof t === 'number' ? t : 0;
  } catch (_) {
    return 0;
  }
}

function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object' || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return obj;
}

export const ROOT_TOTAL_FIELDS = Object.freeze([
  'reserveDiamonds',
  'withdrawalBurnCoins',
  'marketTaxBurnCoins',
  'ticketBurnCoins',
  'otherFeeBurnCoins',
  'jobHeldCoins',
  'lotteryPotCoins',
  'lotteryReservedCoins',
  'lotteryClaimsCoins',
  'publicHeldCoins',
  'marketTaxSplitBit',
]);

function extractTotalsSnapshot(root) {
  const snapshot = {};
  for (const f of ROOT_TOTAL_FIELDS) {
    snapshot[f] = root[f] ?? 0;
  }
  return snapshot;
}

function extractCategoryDescriptors(categoryRoots) {
  if (!categoryRoots || typeof categoryRoots !== 'object') return null;
  const snapshot = {};
  for (const [prefix, desc] of Object.entries(categoryRoots)) {
    if (desc && typeof desc === 'object') {
      snapshot[prefix] = {
        pageKey: desc.pageKey,
        checksum: desc.checksum,
        depth: desc.depth,
        count: desc.count,
      };
    }
  }
  return snapshot;
}

// Unforgeable private WeakMap for verified pre-encoded root objects created by trusted components
const opaqueEncodedRoots = new WeakMap();

/**
 * Creates an immutable encoded master root descriptor and sealed candidate root object.
 * Serializes, measures bytes, and computes checksum ONCE.
 * Allocates rootKey using the precomputed checksum (eliminating duplicate hash).
 * Binds pageKey to the candidate and deep-freezes it to guarantee alias immutability.
 * Registers candidate in opaqueEncodedRoots.
 *
 * @param {object} masterRoot
 * @param {any} keyAllocator
 * @param {number} [generation]
 * @returns {{
 *   candidate: object,
 *   masterRoot: object,
 *   rootKey: string,
 *   rootRaw: string,
 *   rootBytes: number,
 *   bytes: number,
 *   rootChecksum: string,
 *   hash: string,
 *   checksum: string,
 * }}
 */
export function createEncodedRoot(masterRoot, keyAllocator, generation = null) {
  if (!masterRoot || typeof masterRoot !== 'object') {
    throw new TypeError('STORAGE_ERROR: Invalid masterRoot provided to createEncodedRoot');
  }
  if (!keyAllocator || typeof keyAllocator.allocateRootKey !== 'function') {
    throw new TypeError('STORAGE_ERROR: Invalid keyAllocator provided to createEncodedRoot');
  }
  const gen = Number.isSafeInteger(generation) ? generation : masterRoot.generation;
  if (!Number.isSafeInteger(gen) || gen < 0) {
    throw new TypeError(`STORAGE_ERROR: Invalid generation provided to createEncodedRoot (${gen})`);
  }

  // Ensure candidate is an owned object and generation is set
  const candidate = Object.isFrozen(masterRoot) ? { ...masterRoot } : masterRoot;
  candidate.generation = gen;
  delete candidate.pageKey;

  COW_COUNTERS.encodeCount++;
  const rootRaw = JSON.stringify(candidate);
  const rootBytes = utf8ByteLength(rootRaw);
  COW_COUNTERS.hashCount++;
  const rootChecksum = computeChecksum(rootRaw);

  const rootKey = keyAllocator.allocateRootKey(gen, rootRaw, rootChecksum);
  candidate.pageKey = rootKey;
  deepFreeze(candidate);

  const descriptor = {
    rootRaw,
    byteLength: rootBytes,
    checksum: rootChecksum,
    rootKey,
    generation: gen,
    phase: candidate.phase || 'FINAL',
    seqHWM: candidate.seqHWM,
    totals: Object.freeze(extractTotalsSnapshot(candidate)),
    categoryRoots: extractCategoryDescriptors(candidate.categoryRoots),
  };

  opaqueEncodedRoots.set(candidate, descriptor);
  if (masterRoot !== candidate && !Object.isFrozen(masterRoot)) {
    masterRoot.pageKey = rootKey;
    deepFreeze(masterRoot);
    opaqueEncodedRoots.set(masterRoot, descriptor);
  }

  return {
    candidate,
    masterRoot: candidate,
    rootKey,
    rootRaw,
    rootBytes,
    bytes: rootBytes,
    rootChecksum,
    hash: rootChecksum,
    checksum: rootChecksum,
  };
}

/**
 * Registers an unforgeable pre-encoded master root descriptor.
 * Validates integrity at creation time so hot-path publication avoids redundant parsing/hashing.
 * Validates candidate vs raw ALL semantics and freezes candidate to prevent post-registration mutation.
 * @param {object} masterRoot
 * @param {string} rootRaw
 * @param {string} rootKey
 * @param {number} [byteLength]
 * @param {string} [checksum]
 * @returns {{ rootRaw: string, rootBytes: number, rootChecksum: string }}
 */
export function registerPreencodedRoot(masterRoot, rootRaw, rootKey, byteLength = null, checksum = null) {
  if (!masterRoot || typeof masterRoot !== 'object') {
    throw new TypeError('STORAGE_ERROR: Invalid masterRoot provided to registerPreencodedRoot');
  }
  if (typeof rootRaw !== 'string') {
    throw new TypeError('STORAGE_ERROR: Invalid rootRaw provided to registerPreencodedRoot');
  }
  const realBytes = (typeof byteLength === 'number') ? byteLength : utf8ByteLength(rootRaw);
  if (typeof byteLength === 'number' && byteLength !== utf8ByteLength(rootRaw)) {
    throw new Error(`STORAGE_ERROR: rootBytes mismatch at registration (${byteLength} !== ${utf8ByteLength(rootRaw)})`);
  }
  const realChecksum = (typeof checksum === 'string') ? checksum : computeChecksum(rootRaw);
  if (typeof checksum === 'string' && checksum !== computeChecksum(rootRaw)) {
    throw new Error(`STORAGE_ERROR: rootChecksum mismatch at registration (${checksum} !== ${computeChecksum(rootRaw)})`);
  }

  // Parse rootRaw to validate candidate vs raw ALL semantics
  let parsed;
  try {
    parsed = JSON.parse(rootRaw);
  } catch (err) {
    throw new Error(`STORAGE_ERROR: Corrupted rootRaw JSON at registration: ${err}`);
  }

  if (parsed.generation !== masterRoot.generation) {
    throw new Error(
      `STORAGE_ERROR: rootRaw generation mismatch (${parsed.generation} !== ${masterRoot.generation})`
    );
  }
  if (parsed.schemaVersion !== masterRoot.schemaVersion || parsed.layout !== masterRoot.layout) {
    throw new Error('STORAGE_ERROR: rootRaw schema/layout mismatch');
  }
  if (parsed.phase && masterRoot.phase && parsed.phase !== masterRoot.phase) {
    throw new Error(
      `STORAGE_ERROR: rootRaw phase mismatch (${parsed.phase} !== ${masterRoot.phase})`
    );
  }
  if (parsed.seqHWM !== undefined && masterRoot.seqHWM !== undefined && parsed.seqHWM !== masterRoot.seqHWM) {
    throw new Error(
      `STORAGE_ERROR: rootRaw seqHWM mismatch (${parsed.seqHWM} !== ${masterRoot.seqHWM})`
    );
  }

  for (const f of ROOT_TOTAL_FIELDS) {
    if (masterRoot[f] !== undefined && parsed[f] !== masterRoot[f]) {
      throw new Error(
        `STORAGE_ERROR: rootRaw total mismatch for ${f} (${parsed[f]} !== ${masterRoot[f]})`
      );
    }
  }

  if (masterRoot.categoryRoots && parsed.categoryRoots) {
    for (const [prefix, rDesc] of Object.entries(masterRoot.categoryRoots)) {
      const pDesc = parsed.categoryRoots[prefix];
      if (!pDesc) {
        throw new Error(`STORAGE_ERROR: rootRaw missing categoryRoot for ${prefix}`);
      }
      if (rDesc && (rDesc.pageKey !== pDesc.pageKey || rDesc.checksum !== pDesc.checksum)) {
        throw new Error(`STORAGE_ERROR: rootRaw categoryRoots mismatch for ${prefix}`);
      }
    }
  }

  if (rootKey) {
    if (parsed.pageKey && parsed.pageKey !== rootKey) {
      throw new Error(
        `STORAGE_ERROR: rootRaw pageKey mismatch (expected '${rootKey}', got '${parsed.pageKey}')`
      );
    }
    if (parsed.currentRootKey && parsed.currentRootKey !== rootKey) {
      throw new Error(
        `STORAGE_ERROR: rootRaw currentRootKey mismatch (expected '${rootKey}', got '${parsed.currentRootKey}')`
      );
    }
    if (!masterRoot.pageKey && !Object.isFrozen(masterRoot)) {
      masterRoot.pageKey = rootKey;
    }
  }

  // Freeze candidate to prevent post-registration mutation
  deepFreeze(masterRoot);

  opaqueEncodedRoots.set(masterRoot, {
    rootRaw,
    byteLength: realBytes,
    checksum: realChecksum,
    rootKey,
    generation: masterRoot.generation,
    phase: masterRoot.phase || 'FINAL',
    seqHWM: masterRoot.seqHWM,
    totals: Object.freeze(extractTotalsSnapshot(masterRoot)),
    categoryRoots: extractCategoryDescriptors(masterRoot.categoryRoots),
  });

  return { rootRaw, rootBytes: realBytes, rootChecksum: realChecksum };
}

/**
 * Synchronously publishes a candidate COW root following the strict publication order.
 * @param {{
 *   loadShard: (k: string) => string | null,
 *   saveShard: (k: string, v: string) => void
 * }} storagePort
 * @param {object} candidateMasterRoot
 * @param {string} candidateRootKey
 * @param {Array<{ key: string, raw: string, byteLength: number, checksum: string }>} candidatePages
 * @param {object | null} previousMeta
 * @param {ExecutionFence} fence
 * @param {object} [options={}]
 * @returns {{
 *   outcome: 'COMMITTED' | 'PROVEN_NOT_PUBLISHED' | 'AMBIGUOUS',
 *   meta: object,
 *   writtenKeys: string[],
 *   timing?: { pagePublishReadbackMs: number, rootPublishReadbackMs: number, metaPublishReadbackMs: number, totalPublishMs: number }
 * }}
 */
export function publishCandidateRoot(
  storagePort,
  candidateMasterRoot,
  candidateRootKey,
  candidatePages,
  previousMeta,
  fence,
  options = {}
) {
  fence.assertNotFenced();

  if (!candidateMasterRoot || typeof candidateMasterRoot !== 'object') {
    throw new TypeError('STORAGE_ERROR: Invalid candidateMasterRoot');
  }
  if (!candidateRootKey || typeof candidateRootKey !== 'string') {
    throw new TypeError('STORAGE_ERROR: Invalid candidateRootKey');
  }

  if (options && options.candidateRootKey && options.candidateRootKey !== candidateRootKey) {
    throw new Error(
      `STORAGE_ERROR: candidateRootKey option mismatch (expected '${candidateRootKey}', got '${options.candidateRootKey}')`
    );
  }

  if (!Object.isFrozen(candidateMasterRoot)) {
    candidateMasterRoot.pageKey = candidateRootKey;
  } else if (candidateMasterRoot.pageKey && candidateMasterRoot.pageKey !== candidateRootKey) {
    throw new Error(
      `STORAGE_ERROR: candidateRootKey mismatch with candidateMasterRoot.pageKey (expected '${candidateRootKey}', got '${candidateMasterRoot.pageKey}')`
    );
  }

  const now = (options && options.now) ? options.now : getMonotonicNow;
  const safeNow = options.detailedTiming === false ? () => 0 : () => safeTimestamp(now);

  const writtenKeys = [];
  let candidateRootRaw;
  let candidateRootBytes;
  let candidateRootChecksum;

  // Check if candidateMasterRoot was registered with unforgeable opaque pre-encoded descriptor
  const opaque = opaqueEncodedRoots.get(candidateMasterRoot);
  const hasOptionsRaw = options && typeof options.rootRaw === 'string';

  if (opaque) {
    if (hasOptionsRaw && options.rootRaw !== opaque.rootRaw) {
      throw new Error(
        `STORAGE_ERROR: rootRaw option mismatch (expected '${opaque.rootRaw}', got '${options.rootRaw}')`
      );
    }
    // Verified owned opaque pre-encoded root descriptor from trusted component
    if (opaque.rootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: candidateRootKey mismatch with preencoded rootKey (expected '${opaque.rootKey}', got '${candidateRootKey}')`
      );
    }
    if (opaque.generation !== candidateMasterRoot.generation) {
      throw new Error(
        `STORAGE_ERROR: generation mismatch with preencoded root (expected ${opaque.generation}, got ${candidateMasterRoot.generation})`
      );
    }
    if (opaque.phase !== (candidateMasterRoot.phase || 'FINAL')) {
      throw new Error(
        `STORAGE_ERROR: phase mismatch with preencoded root (expected '${opaque.phase}', got '${candidateMasterRoot.phase}')`
      );
    }
    if (opaque.seqHWM !== undefined && candidateMasterRoot.seqHWM !== undefined && opaque.seqHWM !== candidateMasterRoot.seqHWM) {
      throw new Error(
        `STORAGE_ERROR: seqHWM mismatch with preencoded root (expected ${opaque.seqHWM}, got ${candidateMasterRoot.seqHWM})`
      );
    }
    if (opaque.totals) {
      for (const f of ROOT_TOTAL_FIELDS) {
        if ((candidateMasterRoot[f] ?? 0) !== (opaque.totals[f] ?? 0)) {
          throw new Error(
            `STORAGE_ERROR: rootRaw total mismatch for ${f} (${opaque.totals[f]} !== ${candidateMasterRoot[f]})`
          );
        }
      }
    }
    if (opaque.categoryRoots && candidateMasterRoot.categoryRoots) {
      for (const prefix of Object.keys(opaque.categoryRoots)) {
        const curDesc = candidateMasterRoot.categoryRoots[prefix];
        const origDesc = opaque.categoryRoots[prefix];
        if (!curDesc && origDesc) {
          throw new Error(`STORAGE_ERROR: categoryRoots mismatch with preencoded root: missing ${prefix}`);
        }
        if (curDesc && origDesc) {
          if (curDesc.pageKey !== origDesc.pageKey || curDesc.checksum !== origDesc.checksum) {
            throw new Error(`STORAGE_ERROR: categoryRoots mismatch with preencoded root for ${prefix}`);
          }
        }
      }
    }
    if (options && typeof options.rootBytes === 'number' && options.rootBytes !== opaque.byteLength) {
      throw new Error(
        `STORAGE_ERROR: rootBytes option mismatch (${options.rootBytes} !== ${opaque.byteLength})`
      );
    }
    if (options && typeof options.rootChecksum === 'string' && options.rootChecksum !== opaque.checksum) {
      throw new Error(
        `STORAGE_ERROR: rootChecksum option mismatch (${options.rootChecksum} !== ${opaque.checksum})`
      );
    }
    if (options && options.candidateRootKey && options.candidateRootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: candidateRootKey option mismatch (expected '${candidateRootKey}', got '${options.candidateRootKey}')`
      );
    }

    candidateRootRaw = opaque.rootRaw;
    candidateRootBytes = opaque.byteLength;
    candidateRootChecksum = opaque.checksum;
  } else if (hasOptionsRaw) {
    // Untrusted options with rootRaw: MUST NOT assume validity or comparison tautology.
    // Perform rigorous validation against actual bytes, real checksum, and candidateMasterRoot.
    candidateRootRaw = options.rootRaw;
    const actualBytes = utf8ByteLength(candidateRootRaw);
    if (typeof options.rootBytes === 'number' && options.rootBytes !== actualBytes) {
      throw new Error(
        `STORAGE_ERROR: rootBytes option mismatch (${options.rootBytes} !== ${actualBytes})`
      );
    }
    candidateRootBytes = actualBytes;

    COW_COUNTERS.hashCount++;
    const actualChecksum = computeChecksum(candidateRootRaw);
    if (typeof options.rootChecksum === 'string' && options.rootChecksum !== actualChecksum) {
      throw new Error(
        `STORAGE_ERROR: rootChecksum option mismatch (${options.rootChecksum} !== ${actualChecksum})`
      );
    }
    candidateRootChecksum = actualChecksum;

    if (options.candidateRootKey && options.candidateRootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: candidateRootKey option mismatch (expected '${candidateRootKey}', got '${options.candidateRootKey}')`
      );
    }

    // Parse untrusted rootRaw to verify all fields against candidateMasterRoot
    let parsedRoot;
    try {
      parsedRoot = JSON.parse(candidateRootRaw);
    } catch (err) {
      throw new Error(`STORAGE_ERROR: Corrupted candidate rootRaw JSON: ${err}`);
    }

    if (parsedRoot.generation !== candidateMasterRoot.generation) {
      throw new Error(
        `STORAGE_ERROR: rootRaw generation mismatch (${parsedRoot.generation} !== ${candidateMasterRoot.generation})`
      );
    }
    if (parsedRoot.pageKey && parsedRoot.pageKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: rootRaw pageKey mismatch (expected '${candidateRootKey}', got '${parsedRoot.pageKey}')`
      );
    }
    if (parsedRoot.currentRootKey && parsedRoot.currentRootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: rootRaw currentRootKey mismatch (expected '${candidateRootKey}', got '${parsedRoot.currentRootKey}')`
      );
    }
    if (parsedRoot.phase && candidateMasterRoot.phase && parsedRoot.phase !== candidateMasterRoot.phase) {
      throw new Error(
        `STORAGE_ERROR: rootRaw phase mismatch (${parsedRoot.phase} !== ${candidateMasterRoot.phase})`
      );
    }
    if (parsedRoot.schemaVersion !== candidateMasterRoot.schemaVersion || parsedRoot.layout !== candidateMasterRoot.layout) {
      throw new Error('STORAGE_ERROR: rootRaw schema/layout mismatch');
    }

    // Validate all monetary total fields against candidateMasterRoot
    for (const f of ROOT_TOTAL_FIELDS) {
      if (candidateMasterRoot[f] !== undefined && parsedRoot[f] !== candidateMasterRoot[f]) {
        throw new Error(
          `STORAGE_ERROR: rootRaw total mismatch for ${f} (${parsedRoot[f]} !== ${candidateMasterRoot[f]})`
        );
      }
    }
  } else {
    COW_COUNTERS.encodeCount++;
    candidateRootRaw = JSON.stringify(candidateMasterRoot);
    candidateRootBytes = utf8ByteLength(candidateRootRaw);
    COW_COUNTERS.hashCount++;
    candidateRootChecksum = computeChecksum(candidateRootRaw);
  }

  if (candidateRootBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(
      `STORAGE_ERROR: Master root exceeds property limit (${candidateRootBytes} > ${COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES})`
    );
  }

  // STEP 1: Write all new child pages FIRST and verify readback immediately
  const tPagesStart = safeNow();
  for (const page of candidatePages) {
    try {
      COW_COUNTERS.pageWriteCount++;
      storagePort.saveShard(page.key, page.raw);
    } catch (err) {
      // Failed before econ_meta was touched -> PROVEN_NOT_PUBLISHED
      return {
        outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
        meta: previousMeta,
        writtenKeys,
        error: err,
      };
    }
    writtenKeys.push(page.key);

    const readback = storagePort.loadShard(page.key);
    if (readback !== page.raw) {
      return {
        outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
        meta: previousMeta,
        writtenKeys,
        error: new Error(`Readback mismatch on child page '${page.key}'`),
      };
    }
  }
  const pagePublishReadbackMs = Math.max(0, safeNow() - tPagesStart);

  // STEP 2: Write candidate Master Root SECOND and verify readback
  const tRootStart = safeNow();
  try {
    COW_COUNTERS.pageWriteCount++;
    storagePort.saveShard(candidateRootKey, candidateRootRaw);
  } catch (err) {
    return {
      outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
      meta: previousMeta,
      writtenKeys,
      error: err,
    };
  }
  writtenKeys.push(candidateRootKey);

  const readMaster = storagePort.loadShard(candidateRootKey);
  if (readMaster !== candidateRootRaw) {
    return {
      outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
      meta: previousMeta,
      writtenKeys,
      error: new Error(`Readback mismatch on master root '${candidateRootKey}'`),
    };
  }
  const rootPublishReadbackMs = Math.max(0, safeNow() - tRootStart);

  // STEP 3: Publish stable pointer econ_meta LAST (atomic gate transition)
  const tMetaStart = safeNow();
  const candidateMeta = {
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: candidateMasterRoot.generation,
    phase: candidateMasterRoot.phase || 'FINAL',
    currentRootKey: candidateRootKey,
    previousRootKey: previousMeta ? previousMeta.currentRootKey : null,
    rootChecksum: candidateRootChecksum,
    rootByteLength: candidateRootBytes,
  };
  COW_COUNTERS.encodeCount++;
  const candidateMetaRaw = JSON.stringify(candidateMeta);

  let metaWriteThrew = false;
  let metaWriteError = null;

  try {
    COW_COUNTERS.pageWriteCount++;
    storagePort.saveShard('econ_meta', candidateMetaRaw);
  } catch (err) {
    metaWriteThrew = true;
    metaWriteError = err;
  }

  // STEP 4: Read back and classify outcome
  let readMeta = null;
  try {
    readMeta = storagePort.loadShard('econ_meta');
  } catch (readErr) {
    // Readback threw -> AMBIGUOUS (fence must be set before throwing, profiling must never mask)
    fence.fence(
      `Failed to read back econ_meta after write: ${readErr}`,
      { previousMeta, candidateMeta, candidateMasterRoot }
    );
    throw new AmbiguousPublicationError(
      `AMBIGUOUS publication: readback of econ_meta failed: ${readErr}`,
      candidateRootKey,
      previousMeta ? previousMeta.currentRootKey : null,
      { previousMeta, candidateMeta }
    );
  }
  const metaPublishReadbackMs = Math.max(0, safeNow() - tMetaStart);

  if (readMeta === candidateMetaRaw) {
    // Pointer matches candidate CURRENT root -> COMMITTED
    writtenKeys.push('econ_meta');
    return {
      outcome: PUBLICATION_OUTCOMES.COMMITTED,
      meta: candidateMeta,
      writtenKeys,
      timing: {
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs: pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs,
      },
    };
  }

  const previousMetaRaw = previousMeta ? JSON.stringify(previousMeta) : null;
  if (!metaWriteThrew && previousMetaRaw && readMeta === previousMetaRaw) {
    // Write did not land and previous is intact -> PROVEN_NOT_PUBLISHED
    return {
      outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
      meta: previousMeta,
      writtenKeys,
      timing: {
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs: pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs,
      },
    };
  }

  // Indeterminate / corrupted readback -> FAIL-CLOSED AMBIGUOUS
  const fenceMsg = metaWriteThrew
    ? `Write threw (${metaWriteError}) and readback did not confirm COMMITTED`
    : `Readback mismatch on econ_meta (unexpected state: ${readMeta})`;

  fence.fence(fenceMsg, { previousMeta, candidateMeta, candidateMasterRoot });
  throw new AmbiguousPublicationError(
    `AMBIGUOUS publication: ${fenceMsg}`,
    candidateRootKey,
    previousMeta ? previousMeta.currentRootKey : null,
    { previousMeta, candidateMeta }
  );
}

/**
 * Recovers publication state on startup or operator audit.
 * @param {{ loadShard: (k: string) => string | null }} storagePort
 * @returns {{ meta: object, masterRoot: object } | null}
 */
export function recoverPublicationState(storagePort) {
  const metaRaw = storagePort.loadShard('econ_meta');
  if (metaRaw === null) {
    return null;
  }

  let meta;
  try {
    meta = JSON.parse(metaRaw);
  } catch (e) {
    throw new Error(`RECOVERY_ERROR: Malformed econ_meta JSON: ${e}`);
  }

  if (meta.schemaVersion !== COW_CONSTANTS.SCHEMA_VERSION) {
    throw new Error(`RECOVERY_ERROR: Unsupported schemaVersion ${meta.schemaVersion}; expected 3`);
  }
  if (meta.layout !== COW_CONSTANTS.LAYOUT_DISCRIMINATOR) {
    throw new Error(`RECOVERY_ERROR: Unknown layout '${meta.layout}'; expected '${COW_CONSTANTS.LAYOUT_DISCRIMINATOR}'`);
  }

  const rootRaw = storagePort.loadShard(meta.currentRootKey);
  if (rootRaw === null) {
    throw new Error(`RECOVERY_ERROR: Missing currentRootKey '${meta.currentRootKey}'`);
  }

  const actualBytes = utf8ByteLength(rootRaw);
  if (meta.rootByteLength && actualBytes !== meta.rootByteLength) {
    throw new Error(`RECOVERY_ERROR: Root byte length mismatch (expected ${meta.rootByteLength}, got ${actualBytes})`);
  }

  const actualChecksum = computeChecksum(rootRaw);
  if (actualChecksum !== meta.rootChecksum) {
    throw new Error(`RECOVERY_ERROR: Root checksum mismatch (expected ${meta.rootChecksum}, got ${actualChecksum})`);
  }

  let masterRoot;
  try {
    masterRoot = JSON.parse(rootRaw);
  } catch (e) {
    throw new Error(`RECOVERY_ERROR: Corrupted master root JSON: ${e}`);
  }

  // Validate embedded pointer in masterRoot fails closed on mismatch
  if (masterRoot.pageKey && masterRoot.pageKey !== meta.currentRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded pageKey mismatch in master root (expected '${meta.currentRootKey}', got '${masterRoot.pageKey}')`
    );
  }
  if (masterRoot.currentRootKey && masterRoot.currentRootKey !== meta.currentRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded currentRootKey mismatch in master root (expected '${meta.currentRootKey}', got '${masterRoot.currentRootKey}')`
    );
  }
  // Authoritatively rehydrate root identity from verified meta
  masterRoot.pageKey = meta.currentRootKey;

  // Load and verify PREVIOUS root if present
  let previousMasterRoot = null;
  if (meta.previousRootKey) {
    const prevRaw = storagePort.loadShard(meta.previousRootKey);
    if (prevRaw === null) {
      throw new Error(`RECOVERY_ERROR: Missing previousRootKey '${meta.previousRootKey}'`);
    }
    const prevBytes = utf8ByteLength(prevRaw);
    if (prevBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
      throw new Error(`RECOVERY_ERROR: Previous root exceeds property limit (${prevBytes} > 29999)`);
    }
    try {
      previousMasterRoot = JSON.parse(prevRaw);
    } catch (e) {
      throw new Error(`RECOVERY_ERROR: Corrupted previous master root JSON: ${e}`);
    }
    if (previousMasterRoot.schemaVersion !== COW_CONSTANTS.SCHEMA_VERSION || previousMasterRoot.layout !== COW_CONSTANTS.LAYOUT_DISCRIMINATOR) {
      throw new Error('RECOVERY_ERROR: Invalid schemaVersion or layout in previous master root');
    }

    // Validate embedded pointer in previousMasterRoot fails closed on mismatch
    if (previousMasterRoot.pageKey && previousMasterRoot.pageKey !== meta.previousRootKey) {
      throw new Error(
        `RECOVERY_ERROR: Embedded pageKey mismatch in previous master root (expected '${meta.previousRootKey}', got '${previousMasterRoot.pageKey}')`
      );
    }
    if (previousMasterRoot.currentRootKey && previousMasterRoot.currentRootKey !== meta.previousRootKey) {
      throw new Error(
        `RECOVERY_ERROR: Embedded currentRootKey mismatch in previous master root (expected '${meta.previousRootKey}', got '${previousMasterRoot.currentRootKey}')`
      );
    }
    // Authoritatively rehydrate previous root identity from verified meta
    previousMasterRoot.pageKey = meta.previousRootKey;
  }

  return { meta, masterRoot, previousMasterRoot, phase: masterRoot.phase || meta.phase || 'FINAL' };
}

/**
 * Distinguishes INTENT vs FINAL recovery with journal proof from econ_op.
 * @param {{ loadShard: (k: string) => string | null }} storagePort
 * @returns {{
 *   state: 'INTENT_PENDING' | 'FINAL_COMMITTED',
 *   meta: object,
 *   masterRoot?: object,
 *   previousMasterRoot?: object | null,
 *   intentRoot?: object,
 *   pendingOp?: any,
 *   previousRootKey?: string | null
 * } | null}
 */
export function recoverIntentVsFinal(storagePort) {
  const recovered = recoverPublicationState(storagePort);
  if (!recovered) return null;

  const { meta, masterRoot, previousMasterRoot, phase } = recovered;
  if (phase === 'INTENT' || masterRoot.phase === 'INTENT') {
    let pendingOp = null;
    if (masterRoot.categoryRoots && masterRoot.categoryRoots.econ_op) {
      const opDesc = masterRoot.categoryRoots.econ_op;
      const ops = scanAllEntriesInTree(storagePort, opDesc);
      pendingOp = ops.find((o) => o.data?.status === 'INTENT') || null;
    }

    return {
      state: 'INTENT_PENDING',
      meta,
      intentRoot: masterRoot,
      masterRoot,
      previousMasterRoot,
      pendingOp: pendingOp ? pendingOp.data : null,
      previousRootKey: meta.previousRootKey,
    };
  }

  return {
    state: 'FINAL_COMMITTED',
    meta,
    masterRoot,
    previousMasterRoot,
  };
}

/**
 * Safely rolls back an unfinished INTENT to its previous authoritative root.
 * @param {{ loadShard: (k: string) => string | null, saveShard: (k: string, v: string) => void }} storagePort
 * @param {{ state: string, previousRootKey: string }} recoveredIntent
 * @returns {{ meta: object, masterRoot: object }}
 */
export function rollbackUnfinishedIntent(storagePort, recoveredIntent) {
  if (!recoveredIntent || recoveredIntent.state !== 'INTENT_PENDING') {
    throw new Error('RECOVERY_ERROR: Can only roll back when in INTENT_PENDING state');
  }
  const prevRootKey = recoveredIntent.previousRootKey;
  if (!prevRootKey) {
    throw new Error('RECOVERY_ERROR: No previousRootKey found in intent metadata');
  }
  const prevRootRaw = storagePort.loadShard(prevRootKey);
  if (!prevRootRaw) {
    throw new Error(`RECOVERY_ERROR: Missing previous root '${prevRootKey}'`);
  }
  let prevRoot;
  try {
    prevRoot = JSON.parse(prevRootRaw);
  } catch (e) {
    throw new Error(`RECOVERY_ERROR: Corrupted previous master root JSON: ${e}`);
  }

  // Validate embedded pointer fails closed on mismatch
  if (prevRoot.pageKey && prevRoot.pageKey !== prevRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded pageKey mismatch in previous master root (expected '${prevRootKey}', got '${prevRoot.pageKey}')`
    );
  }
  if (prevRoot.currentRootKey && prevRoot.currentRootKey !== prevRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded currentRootKey mismatch in previous master root (expected '${prevRootKey}', got '${prevRoot.currentRootKey}')`
    );
  }
  // Authoritatively rehydrate root identity from verified target key
  prevRoot.pageKey = prevRootKey;

  const rollbackMeta = {
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: prevRoot.generation,
    phase: prevRoot.phase || 'FINAL',
    currentRootKey: prevRootKey,
    previousRootKey: null,
    rootChecksum: computeChecksum(prevRootRaw),
    rootByteLength: utf8ByteLength(prevRootRaw),
  };
  storagePort.saveShard('econ_meta', JSON.stringify(rollbackMeta));
  return { meta: rollbackMeta, masterRoot: prevRoot };
}
