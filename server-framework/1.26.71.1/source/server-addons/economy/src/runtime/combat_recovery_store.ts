/**
 * Combat Recovery Transport Store
 *
 * Provides a crash-safe, dual-slot + root publication protocol for persisting
 * non-monetary recovery markers and combat session consequences across server restarts.
 *
 * Architectural & Safety Guarantees:
 * 1. Bounded Non-Financial Storage:
 *    - Strictly non-monetary namespace and storage keys.
 *    - Absolutely no currency, balances, accounts, or financial claims in this store.
 *    - Arbitrary financial key configuration is rejected fail-closed.
 *    - NOTE: Namespace checking is a structural safeguard for storage keys only.
 *      Domain payload boundaries and non-monetary invariants are enforced by the
 *      consumer's strict RecoveryDomainCodec<T>.
 * 2. Immutable Envelope & Integrity:
 *    - Enforces max envelope byte size (bounded envelope, default 28,000 bytes).
 *    - Dual-level checksum verification (payload checksum and root descriptor checksum).
 *    - Explicit envelope versioning and domain schema versioning.
 *    - SafeInteger verification on sequence numbers, versions, and timestamps.
 * 3. Two-Slot + Root Publication & Readback Protocol:
 *    - Alternating slots ('0' and '1') for atomic state publication.
 *    - Slot is written and read back to verify data integrity before root is touched.
 *    - If slot write/readback fails, the root is never updated, preserving the last known valid snapshot.
 * 4. Fencing on Ambiguous Root Publication & Deleted Root Protection:
 *    - If root write or root readback fails or mismatches, the store enters FENCED state.
 *    - In FENCED state, further mutations fail closed, strictly preventing rollback to older state
 *      that could replay spent acknowledgments or duplicate consequences.
 *    - If storage root is deleted/missing after a previous validated published state, the store
 *      fences immediately and refuses to reset cachedSeq to 0, preventing spent ack re-execution.
 * 5. Pre-Write Roundtrip Decode/Validate Verification:
 *    - Before touching storage shards, save() validates, encodes, decodes, re-validates, checks
 *      deep equality with input data, and verifies canonical re-encoding.
 *    - Throwing, invalid, unequal, or non-canonical codec decodes are rejected before any write.
 * 6. Root Identity Binding & Pre-Publication Concurrency Recheck:
 *    - Exact root identity and checksum are bound with SafeInteger sequence numbers.
 *    - Root identity is re-checked immediately before root publication to catch reentrant or
 *      concurrent changes, ensuring an active slot is never overwritten after external change.
 * 7. Bounded Load Limits & Deeply Immutable Snapshots:
 *    - Enforces MAX_ROOT_BYTES and maxEnvelopeBytes limits on raw storage reads.
 *    - Returned snapshots and metadata records are deeply frozen to protect internal state.
 * 8. Independent of Domain Interfaces:
 *    - Generic over domain state T, requiring an explicit RecoveryDomainCodec<T>.
 *    - Permissive identity defaults are strictly rejected; codec probe errors are fatal.
 */

import type { StoragePort } from '../core/ports.js';

// ============================================================================
// Constants & Configuration
// ============================================================================

export const CURRENT_ENVELOPE_VERSION = 1;
export const CURRENT_ROOT_VERSION = 1;
export const DEFAULT_RECOVERY_NAMESPACE = 'combat_recovery';
export const DEFAULT_MAX_ENVELOPE_BYTES = 28000;
export const MAX_NAMESPACE_LENGTH = 32;
export const MAX_ROOT_BYTES = 2048;

export const DISALLOWED_FINANCIAL_KEYWORDS: readonly string[] = Object.freeze([
  'bank',
  'treasury',
  'balance',
  'ledger',
  'coins',
  'money',
  'currency',
  'escrow',
  'payout',
  'wallet',
  'account',
  'deposit',
  'withdraw',
  'transfer',
  'financial',
  'monetary',
  'stake',
  'fee',
]);

export type RecoverySlotId = '0' | '1';

// ============================================================================
// Error Types
// ============================================================================

export type CombatRecoveryStoreErrorCode =
  | 'INVALID_CONFIG'
  | 'FINANCIAL_KEY_DISALLOWED'
  | 'OVERSIZE_ENVELOPE'
  | 'CORRUPT_ROOT'
  | 'CORRUPT_SLOT'
  | 'CHECKSUM_MISMATCH'
  | 'UNSUPPORTED_VERSION'
  | 'VALIDATION_FAILED'
  | 'STORE_FENCED'
  | 'CONCURRENCY_CONFLICT'
  | 'SLOT_WRITE_FAILED'
  | 'ROOT_WRITE_FAILED';

export class CombatRecoveryStoreError extends Error {
  constructor(
    public readonly code: CombatRecoveryStoreErrorCode,
    message: string,
    public readonly cause?: unknown
  ) {
    super(`[CombatRecoveryStore:${code}] ${message}`);
    this.name = 'CombatRecoveryStoreError';
  }
}

// ============================================================================
// Codec & Domain Interfaces
// ============================================================================

export interface RecoveryDomainCodec<T> {
  /**
   * Positive integer representing domain schema version.
   */
  readonly schemaVersion: number;

  /**
   * Serializes domain data into string format.
   * Throws if data cannot be encoded.
   */
  encode(data: T): string;

  /**
   * Deserializes and validates raw string into domain data T.
   * Throws if schema version is unsupported or data is invalid.
   */
  decode(raw: string, schemaVersion: number): T;

  /**
   * Type-guard validating that data adheres strictly to domain schema T.
   * Unknown validation errors must throw fatal exceptions.
   */
  validate(data: unknown): data is T;
}

// ============================================================================
// Envelope & Root Records
// ============================================================================

export interface RecoveryEnvelope<T> {
  readonly envelopeVersion: number;
  readonly schemaVersion: number;
  readonly sequenceNumber: number;
  readonly slot: RecoverySlotId;
  readonly timestamp: number;
  readonly checksum: string;
  readonly payloadBytes: number;
  readonly payload: string;
}

export interface RootRecord {
  readonly rootVersion: number;
  readonly activeSlot: RecoverySlotId;
  readonly sequenceNumber: number;
  readonly slotChecksum: string;
  readonly publishedAt: number;
  readonly checksum: string;
}

export interface StoreMetadata {
  readonly namespace: string;
  readonly sequenceNumber: number;
  readonly activeSlot: RecoverySlotId | null;
  readonly lastPublishedAt: number | null;
  readonly isFenced: boolean;
}

export interface RecoveryReadResult<T> {
  readonly state: T | null;
  readonly sequenceNumber: number;
  readonly activeSlot: RecoverySlotId | null;
  readonly publishedAt: number | null;
  readonly schemaVersion: number | null;
}

export interface CombatRecoveryStoreOptions {
  readonly namespace?: string;
  readonly maxEnvelopeBytes?: number;
}

// ============================================================================
// Pure Helpers: Checksum, Byte Length, Namespace, Deep Freeze & Deep Equal
// ============================================================================

/**
 * Computes deterministic 64-bit hex checksum (Murmur-like 32x2) without Node crypto.
 */
export function computeRecoveryChecksum(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ (code & 0xff), 0x01000193);
    h2 = Math.imul(h2 ^ ((code >> 8) & 0xff), 0x5bd1e995);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Accurately measures UTF-8 byte length of a string.
 */
export function utf8ByteLength(str: string): number {
  let s = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) s += 1;
    else if (code <= 0x7ff) s += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      s += 4;
      i++;
    } else s += 3;
  }
  return s;
}

/**
 * Recursively freezes an object and its nested properties.
 */
export function deepFreeze<V>(val: V): V {
  if (val === null || typeof val !== 'object') {
    return val;
  }
  if (Object.isFrozen(val)) {
    return val;
  }
  Object.freeze(val);
  for (const key of Object.keys(val)) {
    const prop = (val as Record<string, unknown>)[key];
    if (prop !== null && typeof prop === 'object') {
      deepFreeze(prop);
    }
  }
  return val;
}

/**
 * Robust structural deep equality helper for validating domain roundtrip fidelity.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  if (Array.isArray(a)) {
    const arrB = b as unknown[];
    if (a.length !== arrB.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], arrB[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, k)) return false;
    if (!deepEqual(objA[k], objB[k])) return false;
  }
  return true;
}

/**
 * Validates recovery namespace to ensure it is bounded and non-financial.
 */
export function validateRecoveryNamespace(ns: string): void {
  if (typeof ns !== 'string' || ns.length === 0 || ns.length > MAX_NAMESPACE_LENGTH) {
    throw new CombatRecoveryStoreError(
      'INVALID_CONFIG',
      `Namespace must be a non-empty string of at most ${MAX_NAMESPACE_LENGTH} characters (got: '${ns}')`
    );
  }
  if (!/^[a-z0-9_:-]+$/i.test(ns)) {
    throw new CombatRecoveryStoreError(
      'INVALID_CONFIG',
      `Namespace '${ns}' contains invalid characters. Only alphanumeric, colon, underscore, and dash are permitted.`
    );
  }
  const lower = ns.toLowerCase();
  for (const forbidden of DISALLOWED_FINANCIAL_KEYWORDS) {
    if (lower.includes(forbidden)) {
      throw new CombatRecoveryStoreError(
        'FINANCIAL_KEY_DISALLOWED',
        `Namespace '${ns}' contains disallowed financial term '${forbidden}'. CombatRecoveryStore is strictly non-monetary.`
      );
    }
  }
}

/**
 * Convenience helper to create a strongly-typed, non-permissive domain codec.
 */
export function createStrictDomainCodec<T>(config: {
  schemaVersion: number;
  encode: (data: T) => string;
  decode: (raw: string, schemaVersion: number) => T;
  validate: (data: unknown) => data is T;
}): RecoveryDomainCodec<T> {
  if (
    typeof config.schemaVersion !== 'number' ||
    !Number.isSafeInteger(config.schemaVersion) ||
    config.schemaVersion <= 0
  ) {
    throw new CombatRecoveryStoreError(
      'INVALID_CONFIG',
      `Codec schemaVersion must be a positive safe integer (got: ${config.schemaVersion})`
    );
  }
  if (
    typeof config.encode !== 'function' ||
    typeof config.decode !== 'function' ||
    typeof config.validate !== 'function'
  ) {
    throw new CombatRecoveryStoreError('INVALID_CONFIG', 'Codec encode, decode, and validate must be functions');
  }
  return Object.freeze({
    schemaVersion: config.schemaVersion,
    encode: config.encode,
    decode: config.decode,
    validate: config.validate,
  });
}

// ============================================================================
// CombatRecoveryStore Class
// ============================================================================

export class CombatRecoveryStore<T> {
  public readonly namespace: string;
  public readonly maxEnvelopeBytes: number;

  private readonly storage: StoragePort;
  private readonly codec: RecoveryDomainCodec<T>;

  private isFencedFlag = false;
  private fenceReason?: string;
  private cachedSeq = 0;
  private cachedSlot: RecoverySlotId | null = null;
  private lastPublishedAt: number | null = null;
  private lastValidatedRootRaw: string | null = null;
  private lastValidatedRootChecksum: string | null = null;
  private hasKnownPublication = false;
  private operationInProgress = false;
  private initialized = false;

  constructor(
    storage: StoragePort,
    codec: RecoveryDomainCodec<T>,
    options?: CombatRecoveryStoreOptions
  ) {
    if (!storage || typeof storage.loadShard !== 'function' || typeof storage.saveShard !== 'function') {
      throw new CombatRecoveryStoreError(
        'INVALID_CONFIG',
        'CombatRecoveryStore requires a valid StoragePort with loadShard and saveShard functions'
      );
    }
    this.storage = storage;

    // Validate domain codec
    if (!codec || typeof codec !== 'object') {
      throw new CombatRecoveryStoreError(
        'INVALID_CONFIG',
        'CombatRecoveryStore requires a valid domain codec'
      );
    }
    if (
      typeof codec.schemaVersion !== 'number' ||
      !Number.isSafeInteger(codec.schemaVersion) ||
      codec.schemaVersion <= 0
    ) {
      throw new CombatRecoveryStoreError(
        'INVALID_CONFIG',
        `Codec schemaVersion must be a positive safe integer (got: ${codec.schemaVersion})`
      );
    }
    if (typeof codec.encode !== 'function') {
      throw new CombatRecoveryStoreError('INVALID_CONFIG', 'Codec encode must be a function');
    }
    if (typeof codec.decode !== 'function') {
      throw new CombatRecoveryStoreError('INVALID_CONFIG', 'Codec decode must be a function');
    }
    if (typeof codec.validate !== 'function') {
      throw new CombatRecoveryStoreError('INVALID_CONFIG', 'Codec validate must be a function');
    }

    // Reject permissive identity defaults
    if ((codec.encode as unknown) === (codec.decode as unknown)) {
      throw new CombatRecoveryStoreError(
        'INVALID_CONFIG',
        'Codec cannot be an identity function; explicit domain codec/validator is required'
      );
    }

    // Probe codec validate against null and undefined.
    // Errors during probing are FATAL (no silent catch).
    let acceptsNull: boolean;
    try {
      acceptsNull = codec.validate(null);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'INVALID_CONFIG',
        `Codec validate probe threw fatal error on null: ${err}`,
        err
      );
    }
    if (acceptsNull === true) {
      throw new CombatRecoveryStoreError(
        'INVALID_CONFIG',
        'Codec validate must not accept null or undefined; explicit domain validation required'
      );
    }

    let acceptsUndefined: boolean;
    try {
      acceptsUndefined = codec.validate(undefined);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'INVALID_CONFIG',
        `Codec validate probe threw fatal error on undefined: ${err}`,
        err
      );
    }
    if (acceptsUndefined === true) {
      throw new CombatRecoveryStoreError(
        'INVALID_CONFIG',
        'Codec validate must not accept null or undefined; explicit domain validation required'
      );
    }

    this.codec = codec;

    const ns = options?.namespace ?? DEFAULT_RECOVERY_NAMESPACE;
    validateRecoveryNamespace(ns);
    this.namespace = ns;

    const maxBytes = options?.maxEnvelopeBytes ?? DEFAULT_MAX_ENVELOPE_BYTES;
    if (
      typeof maxBytes !== 'number' ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes <= 0 ||
      maxBytes > 30000
    ) {
      throw new CombatRecoveryStoreError(
        'INVALID_CONFIG',
        `maxEnvelopeBytes must be a safe integer between 1 and 30000 (got: ${maxBytes})`
      );
    }
    this.maxEnvelopeBytes = maxBytes;
  }

  // --------------------------------------------------------------------------
  // Key Namespacing Helpers
  // --------------------------------------------------------------------------

  private getSlotKey(slot: RecoverySlotId): string {
    return `${this.namespace}:slot_${slot}`;
  }

  private getRootKey(): string {
    return `${this.namespace}:root`;
  }

  // --------------------------------------------------------------------------
  // Fencing Helpers
  // --------------------------------------------------------------------------

  public isFenced(): boolean {
    return this.isFencedFlag;
  }

  public getFenceReason(): string | undefined {
    return this.fenceReason;
  }

  private fence(reason: string): void {
    this.isFencedFlag = true;
    this.fenceReason = reason;
  }

  // --------------------------------------------------------------------------
  // Inspection Methods
  // --------------------------------------------------------------------------

  public getSequenceNumber(): number {
    return this.cachedSeq;
  }

  public getActiveSlot(): RecoverySlotId | null {
    return this.cachedSlot;
  }

  public getMetadata(): StoreMetadata {
    return Object.freeze({
      namespace: this.namespace,
      sequenceNumber: this.cachedSeq,
      activeSlot: this.cachedSlot,
      lastPublishedAt: this.lastPublishedAt,
      isFenced: this.isFencedFlag,
    });
  }

  // --------------------------------------------------------------------------
  // Root Record Parsing & Strict Schema/Checksum Validation
  // --------------------------------------------------------------------------

  private parseAndValidateRoot(rawRoot: string): RootRecord {
    const rootBytes = utf8ByteLength(rawRoot);
    if (rootBytes > MAX_ROOT_BYTES) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Root shard size (${rootBytes} bytes) exceeds maximum allowed ${MAX_ROOT_BYTES} bytes`
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawRoot);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Corrupted recovery root record (JSON parse failed): ${err}`,
        err
      );
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        'Root record is not a valid JSON object'
      );
    }

    const { rootVersion, activeSlot, sequenceNumber, slotChecksum, publishedAt, checksum } = parsed;

    if (rootVersion !== CURRENT_ROOT_VERSION) {
      throw new CombatRecoveryStoreError(
        'UNSUPPORTED_VERSION',
        `Unsupported rootVersion ${rootVersion} (expected ${CURRENT_ROOT_VERSION})`
      );
    }

    if (activeSlot !== '0' && activeSlot !== '1') {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Invalid activeSlot in root record: ${activeSlot}`
      );
    }

    if (
      typeof sequenceNumber !== 'number' ||
      !Number.isSafeInteger(sequenceNumber) ||
      sequenceNumber < 1
    ) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Invalid sequenceNumber in root record: ${sequenceNumber}`
      );
    }

    if (typeof slotChecksum !== 'string' || !/^[0-9a-f]{16}$/.test(slotChecksum)) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Invalid or missing slotChecksum in root record: ${slotChecksum}`
      );
    }

    if (
      typeof publishedAt !== 'number' ||
      !Number.isSafeInteger(publishedAt) ||
      publishedAt <= 0
    ) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Invalid publishedAt timestamp in root record: ${publishedAt}`
      );
    }

    if (typeof checksum !== 'string' || !/^[0-9a-f]{16}$/.test(checksum)) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Invalid or missing root checksum: ${checksum}`
      );
    }

    const bodyToCheck = JSON.stringify({
      rootVersion,
      activeSlot,
      sequenceNumber,
      slotChecksum,
      publishedAt,
    });
    const expectedChecksum = computeRecoveryChecksum(bodyToCheck);
    if (checksum !== expectedChecksum) {
      throw new CombatRecoveryStoreError(
        'CHECKSUM_MISMATCH',
        `Root checksum mismatch: expected ${expectedChecksum}, got ${checksum}`
      );
    }

    return parsed as unknown as RootRecord;
  }

  // --------------------------------------------------------------------------
  // Recovery Loading
  // --------------------------------------------------------------------------

  public load(): RecoveryReadResult<T> {
    return this.exclusive(() => this.loadInternal());
  }

  private exclusive<R>(operation: () => R): R {
    if (this.operationInProgress) {
      throw new CombatRecoveryStoreError('CONCURRENCY_CONFLICT', 'Reentrant recovery operation rejected');
    }
    this.operationInProgress = true;
    try { return operation(); } finally { this.operationInProgress = false; }
  }

  private loadInternal(): RecoveryReadResult<T> {
    if (this.isFencedFlag) {
      throw new CombatRecoveryStoreError(
        'STORE_FENCED',
        `CombatRecoveryStore is fenced: ${this.fenceReason}`
      );
    }

    let rawRoot: string | null;
    try {
      rawRoot = this.storage.loadShard(this.getRootKey());
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Failed to load recovery root shard: ${err}`,
        err
      );
    }

    if (rawRoot === null) {
      if (!this.hasKnownPublication && (this.storage.loadShard(this.getSlotKey('0')) !== null ||
        this.storage.loadShard(this.getSlotKey('1')) !== null)) {
        this.fence('Recovery root missing while recovery slot evidence remains');
        throw new CombatRecoveryStoreError('CORRUPT_ROOT', this.fenceReason!);
      }
      if (this.hasKnownPublication || this.cachedSeq > 0) {
        this.fence(
          `Storage root was deleted after previous validated published state (sequence ${this.cachedSeq}); reset disallowed to prevent resurrecting spent acknowledgments`
        );
        throw new CombatRecoveryStoreError(
          'CORRUPT_ROOT',
          `Storage root was deleted after previous validated published state at sequence ${this.cachedSeq}; failing closed`
        );
      }
      this.cachedSeq = 0;
      this.cachedSlot = null;
      this.lastPublishedAt = null;
      this.lastValidatedRootRaw = null;
      this.lastValidatedRootChecksum = null;
      this.initialized = true;
      return Object.freeze({
        state: null,
        sequenceNumber: 0,
        activeSlot: null,
        publishedAt: null,
        schemaVersion: null,
      });
    }

    const rootRecord = this.parseAndValidateRoot(rawRoot);
    if (this.hasKnownPublication && (rootRecord.sequenceNumber < this.cachedSeq ||
      (rootRecord.sequenceNumber === this.cachedSeq && rawRoot !== this.lastValidatedRootRaw))) {
      this.fence('Published recovery root regressed or changed at the same sequence');
      throw new CombatRecoveryStoreError('CONCURRENCY_CONFLICT', this.fenceReason!);
    }

    // Load active slot pointed to by root
    let rawSlot: string | null;
    try {
      rawSlot = this.storage.loadShard(this.getSlotKey(rootRecord.activeSlot));
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_SLOT',
        `Failed to load active slot ${rootRecord.activeSlot}: ${err}`,
        err
      );
    }

    if (rawSlot === null) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_SLOT',
        `Active slot ${rootRecord.activeSlot} pointed to by root does not exist in storage`
      );
    }

    // Bounded load size limit check on raw slot shard
    const slotBytes = utf8ByteLength(rawSlot);
    if (slotBytes > this.maxEnvelopeBytes) {
      throw new CombatRecoveryStoreError(
        'OVERSIZE_ENVELOPE',
        `Active slot ${rootRecord.activeSlot} byte length (${slotBytes}) exceeds maximum envelope limit (${this.maxEnvelopeBytes})`
      );
    }

    // Verify slot checksum against root's recorded slotChecksum
    const actualSlotChecksum = computeRecoveryChecksum(rawSlot);
    if (actualSlotChecksum !== rootRecord.slotChecksum) {
      throw new CombatRecoveryStoreError(
        'CHECKSUM_MISMATCH',
        `Slot checksum mismatch for slot ${rootRecord.activeSlot}: expected ${rootRecord.slotChecksum}, got ${actualSlotChecksum}`
      );
    }

    // Parse and validate slot envelope
    let envelope: RecoveryEnvelope<unknown>;
    try {
      const parsed = JSON.parse(rawSlot);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Slot envelope is not an object');
      }
      if (parsed.envelopeVersion !== CURRENT_ENVELOPE_VERSION) {
        throw new CombatRecoveryStoreError(
          'UNSUPPORTED_VERSION',
          `Unsupported envelopeVersion ${parsed.envelopeVersion} (expected ${CURRENT_ENVELOPE_VERSION})`
        );
      }
      if (parsed.slot !== rootRecord.activeSlot) {
        throw new Error(`Envelope slot ${parsed.slot} does not match activeSlot ${rootRecord.activeSlot}`);
      }
      if (parsed.sequenceNumber !== rootRecord.sequenceNumber) {
        throw new Error(`Envelope sequenceNumber ${parsed.sequenceNumber} does not match root ${rootRecord.sequenceNumber}`);
      }
      if (
        typeof parsed.schemaVersion !== 'number' ||
        !Number.isSafeInteger(parsed.schemaVersion) ||
        parsed.schemaVersion <= 0
      ) {
        throw new Error(`Invalid schemaVersion in envelope: ${parsed.schemaVersion}`);
      }
      if (
        typeof parsed.timestamp !== 'number' ||
        !Number.isSafeInteger(parsed.timestamp) ||
        parsed.timestamp <= 0
      ) {
        throw new Error(`Invalid timestamp in envelope: ${parsed.timestamp}`);
      }
      if (
        typeof parsed.payloadBytes !== 'number' ||
        !Number.isSafeInteger(parsed.payloadBytes) ||
        parsed.payloadBytes < 0
      ) {
        throw new Error(`Invalid payloadBytes in envelope: ${parsed.payloadBytes}`);
      }
      if (typeof parsed.payload !== 'string') {
        throw new Error('Envelope payload is not a string');
      }
      if (typeof parsed.checksum !== 'string' || !/^[0-9a-f]{16}$/.test(parsed.checksum)) {
        throw new Error(`Invalid envelope checksum: ${parsed.checksum}`);
      }

      // Verify payload checksum
      const actualPayloadChecksum = computeRecoveryChecksum(parsed.payload);
      if (actualPayloadChecksum !== parsed.checksum) {
        throw new CombatRecoveryStoreError(
          'CHECKSUM_MISMATCH',
          `Envelope payload checksum mismatch: expected ${parsed.checksum}, got ${actualPayloadChecksum}`
        );
      }

      // Verify payload byte length
      const actualPayloadBytes = utf8ByteLength(parsed.payload);
      if (actualPayloadBytes !== parsed.payloadBytes) {
        throw new CombatRecoveryStoreError(
          'CHECKSUM_MISMATCH',
          `Envelope payload byte length mismatch: recorded ${parsed.payloadBytes}, actual ${actualPayloadBytes}`
        );
      }

      envelope = parsed as RecoveryEnvelope<unknown>;
    } catch (err) {
      if (err instanceof CombatRecoveryStoreError) {
        throw err;
      }
      throw new CombatRecoveryStoreError(
        'CORRUPT_SLOT',
        `Corrupted slot ${rootRecord.activeSlot} envelope, failing closed: ${err}`,
        err
      );
    }

    // Schema version validation
    if (envelope.schemaVersion !== this.codec.schemaVersion) {
      throw new CombatRecoveryStoreError(
        'UNSUPPORTED_VERSION',
        `Envelope schemaVersion ${envelope.schemaVersion} does not match codec schemaVersion ${this.codec.schemaVersion}`
      );
    }

    // Decode domain data
    let decoded: T;
    try {
      decoded = this.codec.decode(envelope.payload, envelope.schemaVersion);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        `Domain codec decode failed on schema version ${envelope.schemaVersion}: ${err}`,
        err
      );
    }

    // Strict validation: fatal on validation failure or unknown errors
    let isValid = false;
    try {
      isValid = this.codec.validate(decoded);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        `Domain codec validate threw fatal error: ${err}`,
        err
      );
    }
    if (!isValid) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        `Decoded payload failed domain validation for schema version ${envelope.schemaVersion}`
      );
    }

    this.cachedSeq = rootRecord.sequenceNumber;
    this.cachedSlot = rootRecord.activeSlot;
    this.lastPublishedAt = rootRecord.publishedAt;
    this.lastValidatedRootRaw = rawRoot;
    this.lastValidatedRootChecksum = rootRecord.checksum;
    this.hasKnownPublication = true;
    this.initialized = true;

    return Object.freeze({
      state: deepFreeze(decoded),
      sequenceNumber: rootRecord.sequenceNumber,
      activeSlot: rootRecord.activeSlot,
      publishedAt: rootRecord.publishedAt,
      schemaVersion: envelope.schemaVersion,
    });
  }

  // --------------------------------------------------------------------------
  // Recovery Saving (Two-Slot + Root Write/Readback Protocol)
  // --------------------------------------------------------------------------

  public save(domainData: T, expectedSequence?: number): StoreMetadata {
    return this.exclusive(() => this.saveInternal(domainData, expectedSequence));
  }

  private saveInternal(domainData: T, expectedSequence?: number): StoreMetadata {
    if (this.isFencedFlag) {
      throw new CombatRecoveryStoreError(
        'STORE_FENCED',
        `CombatRecoveryStore is fenced: ${this.fenceReason}`
      );
    }

    if (!this.initialized) {
      this.loadInternal();
    }

    // Stale concurrency check on in-memory expected sequence
    if (expectedSequence !== undefined) {
      if (
        typeof expectedSequence !== 'number' ||
        !Number.isSafeInteger(expectedSequence) ||
        expectedSequence < 0
      ) {
        throw new CombatRecoveryStoreError(
          'CONCURRENCY_CONFLICT',
          `Invalid expectedSequence: must be a non-negative safe integer (got: ${expectedSequence})`
        );
      }
      if (expectedSequence !== this.cachedSeq) {
        throw new CombatRecoveryStoreError(
          'CONCURRENCY_CONFLICT',
          `Stale concurrency detected: expected sequence ${expectedSequence}, but store is at sequence ${this.cachedSeq}`
        );
      }
    }

    // Verify current sequence number integrity
    if (!Number.isSafeInteger(this.cachedSeq) || this.cachedSeq < 0) {
      throw new CombatRecoveryStoreError(
        'CONCURRENCY_CONFLICT',
        `Current store sequence is not a safe non-negative integer: ${this.cachedSeq}`
      );
    }

    const nextSeq = this.cachedSeq + 1;
    if (!Number.isSafeInteger(nextSeq)) {
      throw new CombatRecoveryStoreError(
        'CONCURRENCY_CONFLICT',
        `Next sequence number exceeds Number.MAX_SAFE_INTEGER: ${nextSeq}`
      );
    }

    // Optimistic concurrency check against current storage root
    let currentRawRoot: string | null;
    try {
      currentRawRoot = this.storage.loadShard(this.getRootKey());
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Failed to verify current storage root before save: ${err}`,
        err
      );
    }

    if (currentRawRoot === null) {
      if (this.hasKnownPublication || this.cachedSeq !== 0) {
        this.fence(
          `Storage root was deleted after previous validated publication (in-memory sequence was ${this.cachedSeq})`
        );
        throw new CombatRecoveryStoreError(
          'CORRUPT_ROOT',
          `Storage root was deleted after previous validated publication (in-memory sequence was ${this.cachedSeq})`
        );
      }
    } else {
      if (!this.hasKnownPublication && this.cachedSeq === 0) {
        throw new CombatRecoveryStoreError(
          'CONCURRENCY_CONFLICT',
          'Storage root exists on disk but store is uninitialized at sequence 0'
        );
      }

      // Parse and strictly validate current root record on disk
      const currentRootRecord = this.parseAndValidateRoot(currentRawRoot);

      if (currentRootRecord.sequenceNumber !== this.cachedSeq) {
        throw new CombatRecoveryStoreError(
          'CONCURRENCY_CONFLICT',
          `Concurrent modification detected in storage root: storage has sequence ${currentRootRecord.sequenceNumber}, but in-memory is ${this.cachedSeq}`
        );
      }

      // Exact root identity and checksum binding:
      // Even if sequence matches, reject any changed or tampered root!
      if (
        currentRawRoot !== this.lastValidatedRootRaw ||
        currentRootRecord.checksum !== this.lastValidatedRootChecksum ||
        currentRootRecord.activeSlot !== this.cachedSlot
      ) {
        throw new CombatRecoveryStoreError(
          'CONCURRENCY_CONFLICT',
          `Storage root identity/checksum mismatch at sequence ${this.cachedSeq}: storage root was altered externally`
        );
      }
    }

    // Validate domain data before serialization
    let isValid = false;
    try {
      isValid = this.codec.validate(domainData);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        `Domain codec validate threw fatal error before save: ${err}`,
        err
      );
    }
    if (!isValid) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        'Domain data failed validation before save'
      );
    }

    // Encode domain data
    let encodedPayload: string;
    try {
      encodedPayload = this.codec.encode(domainData);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        `Domain codec encode failed: ${err}`,
        err
      );
    }

    if (typeof encodedPayload !== 'string') {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        'Domain codec encode must return a string'
      );
    }

    // Roundtrip verification: decode, validate, deep equality, and canonical re-encode check
    // Reject throwing, invalid, unequal, or non-canonical codec decodes BEFORE touching any storage shard!
    let decodedRoundtrip: T;
    try {
      decodedRoundtrip = this.codec.decode(encodedPayload, this.codec.schemaVersion);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        `Domain codec decode failed on roundtrip verification before write: ${err}`,
        err
      );
    }

    let isRoundtripValid = false;
    try {
      isRoundtripValid = this.codec.validate(decodedRoundtrip);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        `Domain codec validate threw fatal error during roundtrip verification before write: ${err}`,
        err
      );
    }
    if (!isRoundtripValid) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        'Decoded roundtrip domain data failed validation before write'
      );
    }

    if (!deepEqual(decodedRoundtrip, domainData)) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        'Domain codec decode produced state unequal to input domain data on roundtrip verification'
      );
    }

    let reEncoded: string;
    try {
      reEncoded = this.codec.encode(decodedRoundtrip);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        `Domain codec re-encode failed during canonical roundtrip verification: ${err}`,
        err
      );
    }
    if (reEncoded !== encodedPayload) {
      throw new CombatRecoveryStoreError(
        'VALIDATION_FAILED',
        'Domain codec roundtrip encoding is non-canonical: re-encoded payload does not match original encoded payload'
      );
    }

    const payloadBytes = utf8ByteLength(encodedPayload);
    const payloadChecksum = computeRecoveryChecksum(encodedPayload);
    const nextSlot: RecoverySlotId = this.cachedSlot === '0' ? '1' : '0';
    const now = Date.now();

    const envelope: RecoveryEnvelope<unknown> = {
      envelopeVersion: CURRENT_ENVELOPE_VERSION,
      schemaVersion: this.codec.schemaVersion,
      sequenceNumber: nextSeq,
      slot: nextSlot,
      timestamp: now,
      checksum: payloadChecksum,
      payloadBytes,
      payload: encodedPayload,
    };

    const serializedEnvelope = JSON.stringify(envelope);
    const totalEnvelopeBytes = utf8ByteLength(serializedEnvelope);
    if (totalEnvelopeBytes > this.maxEnvelopeBytes) {
      throw new CombatRecoveryStoreError(
        'OVERSIZE_ENVELOPE',
        `Envelope size ${totalEnvelopeBytes} bytes exceeds maximum allowed ${this.maxEnvelopeBytes} bytes`
      );
    }

    // Step 1: Write unpublished slot shard
    // One synchronous store owner per namespace is required; this is not cross-process CAS.
    if (this.storage.loadShard(this.getRootKey()) !== currentRawRoot) {
      throw new CombatRecoveryStoreError('CONCURRENCY_CONFLICT', 'Root changed during codec validation');
    }
    try {
      this.storage.saveShard(this.getSlotKey(nextSlot), serializedEnvelope);
    } catch (err) {
      // Slot write failed: Root pointer is untouched. Last known valid snapshot is completely preserved!
      throw new CombatRecoveryStoreError(
        'SLOT_WRITE_FAILED',
        `Failed to write unpublished slot ${nextSlot}: ${err}`,
        err
      );
    }

    // Step 2: Read back slot shard to verify data write
    let slotReadBack: string | null;
    try {
      slotReadBack = this.storage.loadShard(this.getSlotKey(nextSlot));
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'SLOT_WRITE_FAILED',
        `Failed to read back unpublished slot ${nextSlot} after write: ${err}`,
        err
      );
    }

    if (slotReadBack !== serializedEnvelope) {
      throw new CombatRecoveryStoreError(
        'SLOT_WRITE_FAILED',
        `Readback mismatch on unpublished slot ${nextSlot}; last known valid preserved`
      );
    }

    // Step 3: Re-verify root identity before root publication to catch reentrant or concurrent external changes
    // during slot write/readback without overwriting active slot!
    let prePublishRawRoot: string | null;
    try {
      prePublishRawRoot = this.storage.loadShard(this.getRootKey());
    } catch (err) {
      throw new CombatRecoveryStoreError(
        'CORRUPT_ROOT',
        `Failed to re-verify root shard before publication: ${err}`,
        err
      );
    }

    if (prePublishRawRoot !== currentRawRoot) {
      throw new CombatRecoveryStoreError(
        'CONCURRENCY_CONFLICT',
        'Storage root was modified externally during slot write/readback before root publication'
      );
    }

    // Step 4: Prepare root descriptor
    const slotChecksum = computeRecoveryChecksum(serializedEnvelope);
    const rootBody = {
      rootVersion: CURRENT_ROOT_VERSION,
      activeSlot: nextSlot,
      sequenceNumber: nextSeq,
      slotChecksum,
      publishedAt: now,
    };
    const rootChecksum = computeRecoveryChecksum(JSON.stringify(rootBody));
    const serializedRoot = JSON.stringify({
      ...rootBody,
      checksum: rootChecksum,
    });

    // Step 5: Write root shard & readback with fencing on failure
    try {
      this.storage.saveShard(this.getRootKey(), serializedRoot);
    } catch (err) {
      // Root write threw: State is ambiguous! FENCE immediately to prevent rollback to spent acks!
      this.fence(`Root publication write threw error: ${err}`);
      throw new CombatRecoveryStoreError(
        'ROOT_WRITE_FAILED',
        `Root publication write failed, store is FENCED to prevent rollback to spent acks: ${err}`,
        err
      );
    }

    let rootReadBack: string | null;
    try {
      rootReadBack = this.storage.loadShard(this.getRootKey());
    } catch (err) {
      this.fence(`Root readback threw exception after write: ${err}`);
      throw new CombatRecoveryStoreError(
        'ROOT_WRITE_FAILED',
        `Root readback failed after write, store is FENCED to prevent rollback to spent acks: ${err}`,
        err
      );
    }

    if (rootReadBack !== serializedRoot) {
      this.fence(
        `Root readback mismatch after write (expected ${rootChecksum}, got ${
          rootReadBack ? computeRecoveryChecksum(rootReadBack) : 'null'
        })`
      );
      throw new CombatRecoveryStoreError(
        'ROOT_WRITE_FAILED',
        'Root readback verification mismatch, store is FENCED to prevent rollback to spent acks'
      );
    }

    // Step 6: Successful publication
    this.cachedSeq = nextSeq;
    this.cachedSlot = nextSlot;
    this.lastPublishedAt = now;
    this.lastValidatedRootRaw = serializedRoot;
    this.lastValidatedRootChecksum = rootChecksum;
    this.hasKnownPublication = true;

    return Object.freeze({
      namespace: this.namespace,
      sequenceNumber: nextSeq,
      activeSlot: nextSlot,
      lastPublishedAt: now,
      isFenced: false,
    });
  }
}
