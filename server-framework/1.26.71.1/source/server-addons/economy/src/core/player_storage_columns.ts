/**
 * Central Bank & Player Economy - Player Storage Columns Contract
 *
 * Pure Minecraft-free domain contract, types, validators, and read-only resolvers
 * for the 20 player storage columns:
 * - 20 columns total (3240 market slots + 1080 job slots = 4320 total slots).
 * - Each column contains:
 *   - 3 market double chests (roles: 'market1', 'market2', 'market3' -> 162 slots)
 *   - 1 separate special requests double chest (role: 'job' -> 54 slots)
 * - Operator-placed integer coordinates with explicit facing; no automatic layout solver.
 * - Column assigned once on first confirmed service (stall OR special requests).
 * - Shared owner: second service uses the same assigned column.
 * - Card activation alone assigns no column; job-first does not free-unlock market stall.
 * - Native 54-slot / reverse-halves identity verified via typed runtime witness port.
 * - Read-only resolution trusts ONLY server-authenticated account inputs.
 */

import type { BlockCoord } from './types.js';
export type { BlockCoord };

// ============================================================================
// Domain Constants & Slot Model
// ============================================================================

export const TOTAL_COLUMNS = 20;
/** Legacy records omit capacity and retain their original20-column contract. */
export const MAX_COLUMNS = 40;
export const MARKET_UNITS_PER_COLUMN = 3;
export const JOB_UNITS_PER_COLUMN = 1;
export const UNITS_PER_COLUMN = 4;
export const SLOTS_PER_DOUBLE_CHEST = 54;

export const MARKET_SLOTS_PER_COLUMN = 162; // 3 * 54
export const JOB_SLOTS_PER_COLUMN = 54;    // 1 * 54
export const TOTAL_SLOTS_PER_COLUMN = 216;  // 162 + 54

export const TOTAL_MARKET_UNITS = 60;       // 20 * 3
export const TOTAL_JOB_UNITS = 20;          // 20 * 1
export const TOTAL_UNITS = 80;              // 60 + 20

export const TOTAL_MARKET_SLOTS = 3240;     // 60 * 54
export const TOTAL_JOB_SLOTS = 1080;        // 20 * 54
export const TOTAL_STORAGE_SLOTS = 4320;    // 3240 + 1080

// Minecraft horizontal chest facing directions: North=2, South=3, West=4, East=5
export type ChestFacing = 2 | 3 | 4 | 5;
export const VALID_FACINGS: readonly ChestFacing[] = Object.freeze([2, 3, 4, 5]);

export type ColumnUnitRole = 'market1' | 'market2' | 'market3' | 'job';
export const COLUMN_UNIT_ROLES: readonly ColumnUnitRole[] = Object.freeze([
  'market1',
  'market2',
  'market3',
  'job',
]);
export const MARKET_ROLES: readonly ColumnUnitRole[] = Object.freeze([
  'market1',
  'market2',
  'market3',
]);
export const JOB_ROLE: ColumnUnitRole = 'job';

// ============================================================================
// Core Data Contracts
// ============================================================================

export interface ColumnUnitSpec {
  readonly unitId: string;
  readonly role: ColumnUnitRole;
  readonly a: BlockCoord;
  readonly b: BlockCoord;
  readonly facing: ChestFacing;
}

export interface StorageColumnSpec {
  readonly columnId: string;
  readonly stallId: string;
  readonly units: readonly ColumnUnitSpec[];
}

export type ColumnRegistryPhase = 'BUILDING' | 'READY';

export interface ColumnRegistry {
  readonly version: 1;
  readonly bankId: string;
  readonly dimension: string;
  readonly revision: number;
  readonly phase: ColumnRegistryPhase;
  readonly columns: readonly StorageColumnSpec[];
  readonly capacity?:20|40;
}
export function columnCapacity(registry:Pick<ColumnRegistry,'capacity'>):20|40 {
  if(registry.capacity!==undefined&&registry.capacity!==20&&registry.capacity!==40)throw new ColumnError('INVALID_REGISTRY','Unsupported storage capacity');
  return registry.capacity??TOTAL_COLUMNS;
}

export type ColumnServiceType = 'MARKET' | 'SPECIAL_REQUESTS';

export type ColumnBindingStatus = 'RESERVED' | 'ACTIVE' | 'HELD' | 'PENDING';
export const VALID_BINDING_STATUSES: readonly ColumnBindingStatus[] = Object.freeze([
  'RESERVED',
  'ACTIVE',
  'HELD',
  'PENDING',
]);

export interface ColumnBindingRecord {
  readonly accountId: string;
  readonly columnId: string;
  readonly stallId: string;
  readonly status: ColumnBindingStatus;
  readonly marketEnabled: boolean;
  readonly specialRequestsEnabled: boolean;
  readonly boundAt: number;
  readonly updatedAt: number;
}

export interface ReadonlyColumnBindings {
  readonly byAccountId: ReadonlyMap<string, ColumnBindingRecord>;
  readonly byColumnId: ReadonlyMap<string, ColumnBindingRecord>;
}

// ============================================================================
// ReadonlyMap Facade (True Immutable Facade with NO raw Map internal slot)
// ============================================================================

export class ReadonlyMapFacade<K, V> implements ReadonlyMap<K, V> {
  readonly #entries: Map<K, V>;

  constructor(entries: Iterable<readonly [K, V]>) {
    this.#entries = new Map(entries);
    Object.freeze(this);
  }

  get size(): number {
    return this.#entries.size;
  }

  get(key: K): V | undefined {
    return this.#entries.get(key);
  }

  has(key: K): boolean {
    return this.#entries.has(key);
  }

  entries(): IterableIterator<[K, V]> {
    return this.#entries.entries();
  }

  keys(): IterableIterator<K> {
    return this.#entries.keys();
  }

  values(): IterableIterator<V> {
    return this.#entries.values();
  }

  [Symbol.iterator](): IterableIterator<[K, V]> {
    return this.#entries[Symbol.iterator]();
  }

  forEach(callbackfn: (value: V, key: K, map: ReadonlyMap<K, V>) => void, thisArg?: unknown): void {
    for (const [key, value] of this.#entries) {
      callbackfn.call(thisArg, value, key, this);
    }
  }

  get [Symbol.toStringTag](): string {
    return 'Map';
  }

  set(_key: K, _value: V): never {
    throw new TypeError('ReadonlyMapFacade is read-only; mutation via set() is forbidden');
  }

  delete(_key: K): never {
    throw new TypeError('ReadonlyMapFacade is read-only; mutation via delete() is forbidden');
  }

  clear(): never {
    throw new TypeError('ReadonlyMapFacade is read-only; mutation via clear() is forbidden');
  }
}

// ============================================================================
// Native Witness Contract (typed port for runtime integration)
// ============================================================================

export interface NativeChestWitness {
  readonly unitId: string;
  readonly loaded: boolean;
  readonly size: number; // 54 for joined double chest, 27 for single
  readonly halvesMatched: boolean; // both a and b resolve to identical native container
  readonly emptySlotsCount: number; // 54 if completely empty
  readonly error?: string;
}

export interface NativeColumnWitnessPort {
  /** Freshly inspects native container state for a registered storage unit. */
  queryUnitWitness(dimension: string, unit: ColumnUnitSpec): NativeChestWitness | undefined;
}

// ============================================================================
// Typed Error Model
// ============================================================================

export type ColumnErrorCode =
  | 'MISSING_ACTIVATION'
  | 'SERVICE_NOT_ENABLED'
  | 'COLUMN_NOT_ASSIGNED'
  | 'COLUMN_POOL_FULL'
  | 'STORAGE_NATIVE_UNAVAILABLE'
  | 'INVALID_CHEST_PAIR'
  | 'STORAGE_FULL'
  | 'REGISTRY_NOT_READY'
  | 'INVALID_REGISTRY'
  | 'OWNERSHIP_COLLISION'
  | 'COORDINATE_COLLISION'
  | 'ROLE_COLLISION'
  | 'STORAGE_NOT_EMPTY';

export class ColumnError extends Error {
  constructor(
    public readonly code: ColumnErrorCode,
    message: string,
    public readonly details?: Readonly<Record<string, unknown>>
  ) {
    super(message);
    this.name = 'ColumnError';
  }
}

// ============================================================================
// Immutability & View Helpers
// ============================================================================

export function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = (obj as Record<string, unknown>)[key];
    if (val !== null && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj as Readonly<T>;
}

function cloneCoord(c: BlockCoord): BlockCoord {
  return { x: c.x, y: c.y, z: c.z };
}

function cloneUnit(u: ColumnUnitSpec): ColumnUnitSpec {
  return {
    unitId: u.unitId.trim(),
    role: u.role,
    a: cloneCoord(u.a),
    b: cloneCoord(u.b),
    facing: u.facing,
  };
}

export function cloneColumn(col: StorageColumnSpec): StorageColumnSpec {
  return {
    columnId: col.columnId.trim(),
    stallId: col.stallId.trim(),
    units: col.units.map(cloneUnit),
  };
}

function cloneRegistry(reg: ColumnRegistry): ColumnRegistry {
  return {
    version: reg.version,
    bankId: reg.bankId,
    dimension: reg.dimension,
    revision: reg.revision,
    phase: reg.phase,
    ...(reg.capacity === undefined ? {} : {capacity: reg.capacity}),
    columns: reg.columns.map(cloneColumn),
  };
}

function cloneBindingRecord(record: ColumnBindingRecord): ColumnBindingRecord {
  return {
    accountId: record.accountId.trim(),
    columnId: record.columnId.trim(),
    stallId: record.stallId.trim(),
    status: record.status,
    marketEnabled: record.marketEnabled,
    specialRequestsEnabled: record.specialRequestsEnabled,
    boundAt: record.boundAt,
    updatedAt: record.updatedAt,
  };
}

function cloneReadonlyBindings(bindings: ReadonlyColumnBindings): ReadonlyColumnBindings {
  const byAccountIdMap = new Map<string, ColumnBindingRecord>();
  const byColumnIdMap = new Map<string, ColumnBindingRecord>();

  for (const [accId, record] of bindings.byAccountId.entries()) {
    const canonicalAccId = validateAuthenticatedAccountId(accId);
    const clonedRecord = deepFreeze(cloneBindingRecord(record));
    byAccountIdMap.set(canonicalAccId, clonedRecord);
  }

  for (const [colId, record] of bindings.byColumnId.entries()) {
    const canonicalColId = colId.trim();
    const existing = byAccountIdMap.get(record.accountId.trim());
    const clonedRecord = existing ?? deepFreeze(cloneBindingRecord(record));
    byColumnIdMap.set(canonicalColId, clonedRecord);
  }

  return deepFreeze({
    byAccountId: new ReadonlyMapFacade(byAccountIdMap),
    byColumnId: new ReadonlyMapFacade(byColumnIdMap),
  });
}

// ============================================================================
// Server-Authenticated Identity Guard
// ============================================================================

/**
 * Validates that the input is strictly a server-authenticated account ID string.
 * Disallows item text, JSON, gamertag/XUID structures, or empty/whitespace tokens.
 * Note: strings cannot authenticate by themselves; this validates server-supplied identity tokens.
 */
export function validateAuthenticatedAccountId(accountId: unknown): string {
  if (typeof accountId !== 'string') {
    throw new ColumnError(
      'MISSING_ACTIVATION',
      'Account identity must be a server-authenticated string',
      { receivedType: typeof accountId }
    );
  }
  const trimmed = accountId.trim();
  if (trimmed.length === 0 || trimmed.length > 128) {
    throw new ColumnError(
      'MISSING_ACTIVATION',
      'Account identity length out of valid range (1..128)',
      { length: trimmed.length }
    );
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.includes('\n') || trimmed.includes('\r')) {
    throw new ColumnError(
      'MISSING_ACTIVATION',
      'Account identity cannot be serialized item data or multi-line text',
      { accountId: trimmed.slice(0, 32) }
    );
  }
  return trimmed;
}

export function validateColumnId(id: unknown): string {
  if (typeof id !== 'string') {
    throw new ColumnError('INVALID_REGISTRY', 'columnId must be a string');
  }
  const trimmed = id.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || trimmed.includes('\n') || trimmed.includes('\r')) {
    throw new ColumnError('INVALID_REGISTRY', 'columnId invalid format or length out of range (1..128)');
  }
  return trimmed;
}

export function validateStallId(id: unknown): string {
  if (typeof id !== 'string') {
    throw new ColumnError('INVALID_REGISTRY', 'stallId must be a string');
  }
  const trimmed = id.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || trimmed.includes('\n') || trimmed.includes('\r')) {
    throw new ColumnError('INVALID_REGISTRY', 'stallId invalid format or length out of range (1..128)');
  }
  return trimmed;
}

export function validateUnitId(id: unknown): string {
  if (typeof id !== 'string') {
    throw new ColumnError('INVALID_REGISTRY', 'unitId must be a string');
  }
  const trimmed = id.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || trimmed.includes('\n') || trimmed.includes('\r')) {
    throw new ColumnError('INVALID_REGISTRY', 'unitId invalid format or length out of range (1..128)');
  }
  return trimmed;
}

// ============================================================================
// Coordinate & Chest Pairing Validation
// ============================================================================

export function coordKey(p: BlockCoord): string {
  return `${p.x},${p.y},${p.z}`;
}

export function isValidIntegerCoord(p: unknown): p is BlockCoord {
  if (!p || typeof p !== 'object') return false;
  const c = p as Record<string, unknown>;
  return (
    typeof c.x === 'number' &&
    Number.isSafeInteger(c.x) &&
    typeof c.y === 'number' &&
    Number.isSafeInteger(c.y) &&
    typeof c.z === 'number' &&
    Number.isSafeInteger(c.z)
  );
}

export function validateChestPairing(a: BlockCoord, b: BlockCoord, facing: ChestFacing): void {
  if (!isValidIntegerCoord(a) || !isValidIntegerCoord(b)) {
    throw new ColumnError('INVALID_CHEST_PAIR', 'Chest coordinates must be safe integers', { a, b });
  }
  if (!VALID_FACINGS.includes(facing)) {
    throw new ColumnError('INVALID_CHEST_PAIR', `Invalid chest facing ${facing}; must be 2, 3, 4, or 5`, { facing });
  }
  if (a.y !== b.y) {
    throw new ColumnError('INVALID_CHEST_PAIR', 'Chest halves must reside on the same Y elevation', { aY: a.y, bY: b.y });
  }
  const dx = Math.abs(a.x - b.x);
  const dz = Math.abs(a.z - b.z);
  if (dx + dz !== 1) {
    throw new ColumnError('INVALID_CHEST_PAIR', 'Chest halves must be directly adjacent (Manhattan distance exactly 1)', { dx, dz });
  }
  // Orientation relative to facing:
  // North(2)/South(3) -> chest opens along Z axis, halves must be side-by-side along X axis (same Z)
  // West(4)/East(5)   -> chest opens along X axis, halves must be side-by-side along Z axis (same X)
  if (facing === 2 || facing === 3) {
    if (a.z !== b.z || dx !== 1) {
      throw new ColumnError('INVALID_CHEST_PAIR', `Chest facing ${facing} (North/South) requires halves side-by-side along X axis`, { a, b, facing });
    }
  } else {
    if (a.x !== b.x || dz !== 1) {
      throw new ColumnError('INVALID_CHEST_PAIR', `Chest facing ${facing} (West/East) requires halves side-by-side along Z axis`, { a, b, facing });
    }
  }
}

// ============================================================================
// Registry Validator
// ============================================================================

export function validateColumnRegistry(registry: ColumnRegistry): void {
  if (!registry || typeof registry !== 'object') {
    throw new ColumnError('INVALID_REGISTRY', 'Registry must be an object');
  }
  if (registry.version !== 1) {
    throw new ColumnError('INVALID_REGISTRY', `Unsupported registry version ${registry.version}`);
  }
  if (typeof registry.bankId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(registry.bankId)) {
    throw new ColumnError('INVALID_REGISTRY', 'Invalid bankId format');
  }
  if (typeof registry.dimension !== 'string' || registry.dimension.trim().length === 0) {
    throw new ColumnError('INVALID_REGISTRY', 'Invalid dimension string');
  }
  if (!Number.isSafeInteger(registry.revision) || registry.revision < 0) {
    throw new ColumnError('INVALID_REGISTRY', 'Invalid revision; must be non-negative integer');
  }
  if (registry.phase !== 'BUILDING' && registry.phase !== 'READY') {
    throw new ColumnError('INVALID_REGISTRY', `Unknown registry phase: ${registry.phase}`);
  }
  if (!Array.isArray(registry.columns)) {
    throw new ColumnError('INVALID_REGISTRY', 'Columns must be an array');
  }

  // Phase constraints:
  // BUILDING: 0..20 complete columns permitted during construction
  // READY: requires exactly 20 complete columns (user layout goal)
  const capacity=columnCapacity(registry);
  if (registry.phase === 'BUILDING') {
    if (registry.columns.length > capacity) {
      throw new ColumnError('INVALID_REGISTRY', `Registry exceeds maximum ${capacity} columns in BUILDING phase`, {
        count: registry.columns.length,
      });
    }
  } else {
    if (registry.columns.length !== capacity) {
      throw new ColumnError('REGISTRY_NOT_READY', `READY phase requires exactly ${capacity} complete columns (found ${registry.columns.length})`, {
        count: registry.columns.length,
        required: capacity,
      });
    }
  }

  const seenColumnIds = new Set<string>();
  const seenStallIds = new Set<string>();
  const seenUnitIds = new Set<string>();
  const seenCoords = new Set<string>();

  for (const col of registry.columns) {
    if (!col || typeof col !== 'object') {
      throw new ColumnError('INVALID_REGISTRY', 'Column specification must be an object');
    }
    const colId = validateColumnId(col.columnId);
    if (seenColumnIds.has(colId)) {
      throw new ColumnError('INVALID_REGISTRY', `Duplicate columnId: ${colId}`);
    }
    seenColumnIds.add(colId);

    const stallId = validateStallId(col.stallId);
    if (seenStallIds.has(stallId)) {
      throw new ColumnError('INVALID_REGISTRY', `Duplicate stallId: ${stallId}`);
    }
    seenStallIds.add(stallId);

    if (!Array.isArray(col.units) || col.units.length !== UNITS_PER_COLUMN) {
      throw new ColumnError('ROLE_COLLISION', `Column ${colId} must contain exactly ${UNITS_PER_COLUMN} units (3 market + 1 job)`, {
        columnId: colId,
        unitCount: Array.isArray(col.units) ? col.units.length : 0,
      });
    }

    const columnRoles = new Set<ColumnUnitRole>();
    for (const unit of col.units) {
      if (!unit || typeof unit !== 'object') {
        throw new ColumnError('INVALID_REGISTRY', `Invalid unit in column ${colId}`);
      }
      const unitId = validateUnitId(unit.unitId);
      if (seenUnitIds.has(unitId)) {
        throw new ColumnError('INVALID_REGISTRY', `Globally duplicate unitId: ${unitId}`);
      }
      seenUnitIds.add(unitId);

      if (!COLUMN_UNIT_ROLES.includes(unit.role)) {
        throw new ColumnError('ROLE_COLLISION', `Invalid unit role ${unit.role} in column ${colId}`, { role: unit.role });
      }
      if (columnRoles.has(unit.role)) {
        throw new ColumnError('ROLE_COLLISION', `Duplicate role ${unit.role} within column ${colId}`, { role: unit.role });
      }
      columnRoles.add(unit.role);

      // Validate geometric pairing
      validateChestPairing(unit.a, unit.b, unit.facing);

      // Validate dimension-aware coordinate collision
      for (const p of [unit.a, unit.b]) {
        const key = coordKey(p);
        if (seenCoords.has(key)) {
          throw new ColumnError('COORDINATE_COLLISION', `Coordinate ${key} overlaps another registered storage chest`, {
            coord: key,
            unitId: unitId,
            columnId: colId,
          });
        }
        seenCoords.add(key);
      }
    }

    // Explicit role verification: exactly 3 market + 1 job
    for (const requiredRole of COLUMN_UNIT_ROLES) {
      if (!columnRoles.has(requiredRole)) {
        throw new ColumnError('ROLE_COLLISION', `Column ${colId} is missing required role: ${requiredRole}`, {
          columnId: colId,
          missingRole: requiredRole,
        });
      }
    }
  }
}

// ============================================================================
// Read-Only Bindings Management
// ============================================================================

export function createReadonlyBindings(records: readonly ColumnBindingRecord[]): ReadonlyColumnBindings {
  if (!Array.isArray(records)) {
    throw new ColumnError('OWNERSHIP_COLLISION', 'Records must be an array');
  }

  const byAccountIdMap = new Map<string, ColumnBindingRecord>();
  const byColumnIdMap = new Map<string, ColumnBindingRecord>();

  for (const r of records) {
    if (!r || typeof r !== 'object') {
      throw new ColumnError('OWNERSHIP_COLLISION', 'Binding record must be an object');
    }

    const canonicalAccountId = validateAuthenticatedAccountId(r.accountId);
    const canonicalColumnId = validateColumnId(r.columnId);
    const canonicalStallId = validateStallId(r.stallId);

    if (!VALID_BINDING_STATUSES.includes(r.status)) {
      throw new ColumnError('OWNERSHIP_COLLISION', `Invalid binding status: ${String(r.status)}`, { status: r.status });
    }
    if (typeof r.marketEnabled !== 'boolean') {
      throw new ColumnError('OWNERSHIP_COLLISION', 'marketEnabled must be a boolean');
    }
    if (typeof r.specialRequestsEnabled !== 'boolean') {
      throw new ColumnError('OWNERSHIP_COLLISION', 'specialRequestsEnabled must be a boolean');
    }
    if (!Number.isSafeInteger(r.boundAt) || r.boundAt < 0) {
      throw new ColumnError('OWNERSHIP_COLLISION', 'boundAt must be a non-negative safe integer timestamp', { boundAt: r.boundAt });
    }
    if (!Number.isSafeInteger(r.updatedAt) || r.updatedAt < 0) {
      throw new ColumnError('OWNERSHIP_COLLISION', 'updatedAt must be a non-negative safe integer timestamp', { updatedAt: r.updatedAt });
    }
    if (r.updatedAt < r.boundAt) {
      throw new ColumnError('OWNERSHIP_COLLISION', 'updatedAt must be greater than or equal to boundAt', {
        boundAt: r.boundAt,
        updatedAt: r.updatedAt,
      });
    }

    if (byAccountIdMap.has(canonicalAccountId)) {
      throw new ColumnError('OWNERSHIP_COLLISION', `Account ${canonicalAccountId} is bound to multiple columns (one-to-one violation)`, {
        accountId: canonicalAccountId,
      });
    }
    if (byColumnIdMap.has(canonicalColumnId)) {
      throw new ColumnError('OWNERSHIP_COLLISION', `Column ${canonicalColumnId} is bound to multiple accounts (one-to-one violation)`, {
        columnId: canonicalColumnId,
      });
    }

    const frozenRecord = deepFreeze({
      accountId: canonicalAccountId,
      columnId: canonicalColumnId,
      stallId: canonicalStallId,
      status: r.status,
      marketEnabled: r.marketEnabled,
      specialRequestsEnabled: r.specialRequestsEnabled,
      boundAt: r.boundAt,
      updatedAt: r.updatedAt,
    });

    byAccountIdMap.set(canonicalAccountId, frozenRecord);
    byColumnIdMap.set(canonicalColumnId, frozenRecord);
  }

  return deepFreeze({
    byAccountId: new ReadonlyMapFacade(byAccountIdMap),
    byColumnId: new ReadonlyMapFacade(byColumnIdMap),
  });
}

export function validateReadonlyBindings(registry: ColumnRegistry, bindings: ReadonlyColumnBindings): void {
  if (!bindings || typeof bindings !== 'object' || !bindings.byAccountId || !bindings.byColumnId) {
    throw new ColumnError('INVALID_REGISTRY', 'Bindings must contain byAccountId and byColumnId');
  }

  if (bindings.byAccountId.size !== bindings.byColumnId.size) {
    throw new ColumnError('INVALID_REGISTRY', `Bindings size mismatch: byAccountId (${bindings.byAccountId.size}) vs byColumnId (${bindings.byColumnId.size})`);
  }

  const registryColumnMap = new Map<string, StorageColumnSpec>();
  for (const col of registry.columns) {
    registryColumnMap.set(col.columnId.trim(), col);
  }

  const seenColumns = new Set<string>();
  for (const [keyAccountId, binding] of bindings.byAccountId.entries()) {
    if (!binding || typeof binding !== 'object') {
      throw new ColumnError('INVALID_REGISTRY', 'Binding record must be an object');
    }

    const canonicalAccountId = validateAuthenticatedAccountId(binding.accountId);
    if (keyAccountId !== canonicalAccountId) {
      throw new ColumnError('INVALID_REGISTRY', `Key in byAccountId (${keyAccountId}) does not match record accountId (${binding.accountId})`);
    }

    const canonicalColumnId = binding.columnId.trim();
    const col = registryColumnMap.get(canonicalColumnId);
    if (!col) {
      throw new ColumnError('INVALID_REGISTRY', `Binding references non-existent column ${binding.columnId}`, {
        columnId: binding.columnId,
        accountId: binding.accountId,
      });
    }

    if (col.stallId.trim() !== binding.stallId.trim()) {
      throw new ColumnError('INVALID_REGISTRY', `Binding stallId ${binding.stallId} mismatches registry column stallId ${col.stallId}`, {
        bindingStallId: binding.stallId,
        columnStallId: col.stallId,
      });
    }

    if (!VALID_BINDING_STATUSES.includes(binding.status)) {
      throw new ColumnError('INVALID_REGISTRY', `Invalid binding status: ${String(binding.status)}`, { status: binding.status });
    }
    if (typeof binding.marketEnabled !== 'boolean' || typeof binding.specialRequestsEnabled !== 'boolean') {
      throw new ColumnError('INVALID_REGISTRY', 'Binding service enablement flags must be booleans');
    }
    if (!Number.isSafeInteger(binding.boundAt) || binding.boundAt < 0 || !Number.isSafeInteger(binding.updatedAt) || binding.updatedAt < 0) {
      throw new ColumnError('INVALID_REGISTRY', 'Binding timestamps must be non-negative safe integers');
    }
    if (binding.updatedAt < binding.boundAt) {
      throw new ColumnError('INVALID_REGISTRY', 'Binding updatedAt must be >= boundAt', { boundAt: binding.boundAt, updatedAt: binding.updatedAt });
    }

    if (seenColumns.has(canonicalColumnId)) {
      throw new ColumnError('OWNERSHIP_COLLISION', `Multiple accounts bound to same column ${canonicalColumnId}`);
    }
    seenColumns.add(canonicalColumnId);

    // Cross-check reverse map
    const reverse = bindings.byColumnId.get(canonicalColumnId);
    if (!reverse) {
      throw new ColumnError('INVALID_REGISTRY', `Reverse binding missing in byColumnId for column ${canonicalColumnId}`);
    }
    if (
      reverse.accountId.trim() !== canonicalAccountId ||
      reverse.columnId.trim() !== canonicalColumnId ||
      reverse.stallId.trim() !== binding.stallId.trim() ||
      reverse.status !== binding.status ||
      reverse.marketEnabled !== binding.marketEnabled ||
      reverse.specialRequestsEnabled !== binding.specialRequestsEnabled ||
      reverse.boundAt !== binding.boundAt ||
      reverse.updatedAt !== binding.updatedAt
    ) {
      throw new ColumnError('INVALID_REGISTRY', `Asymmetric binding record between byAccountId and byColumnId for column ${canonicalColumnId}`);
    }
  }

  const seenAccounts = new Set<string>();
  for (const [keyColumnId, binding] of bindings.byColumnId.entries()) {
    if (!binding || typeof binding !== 'object') {
      throw new ColumnError('INVALID_REGISTRY', 'Binding record must be an object');
    }

    const canonicalColumnId = binding.columnId.trim();
    if (keyColumnId !== canonicalColumnId) {
      throw new ColumnError('INVALID_REGISTRY', `Key in byColumnId (${keyColumnId}) does not match record columnId (${binding.columnId})`);
    }

    const col = registryColumnMap.get(canonicalColumnId);
    if (!col) {
      throw new ColumnError('INVALID_REGISTRY', `Reverse binding references non-existent column ${canonicalColumnId}`);
    }

    const canonicalAccountId = validateAuthenticatedAccountId(binding.accountId);
    if (seenAccounts.has(canonicalAccountId)) {
      throw new ColumnError('OWNERSHIP_COLLISION', `Account ${canonicalAccountId} bound to multiple columns in reverse map`);
    }
    seenAccounts.add(canonicalAccountId);

    const forward = bindings.byAccountId.get(canonicalAccountId);
    if (!forward) {
      throw new ColumnError('INVALID_REGISTRY', `Forward binding missing in byAccountId for account ${canonicalAccountId}`);
    }
    if (forward.columnId.trim() !== canonicalColumnId) {
      throw new ColumnError('INVALID_REGISTRY', `Asymmetric reverse binding for account ${canonicalAccountId}`);
    }
  }
}

// ============================================================================
// Read-Only Resolution Functions
// ============================================================================

/**
 * Resolves the player column assigned to an authenticated account.
 * Trusts ONLY server-authenticated account input; no item text, gamertag, or XUID parameters.
 */
export function getOwnedColumn(
  authenticatedAccountId: string,
  registry: ColumnRegistry,
  bindings: ReadonlyColumnBindings
): StorageColumnSpec {
  const accountId = validateAuthenticatedAccountId(authenticatedAccountId);
  const binding = bindings.byAccountId.get(accountId);

  if (!binding) {
    throw new ColumnError('COLUMN_NOT_ASSIGNED', `No storage column assigned to account ${accountId}`, { accountId });
  }

  // Card activation alone reserves no column: at least one service must be active/reserved
  if (!binding.marketEnabled && !binding.specialRequestsEnabled) {
    throw new ColumnError('MISSING_ACTIVATION', `Account ${accountId} has no active storage services enabled`, { accountId });
  }

  const column = registry.columns.find((c) => c.columnId.trim() === binding.columnId.trim());
  if (!column) {
    throw new ColumnError('INVALID_REGISTRY', `Assigned column ${binding.columnId} not found in authoritative registry`, {
      columnId: binding.columnId,
      accountId,
    });
  }

  return deepFreeze(cloneColumn(column));
}

/**
 * Resolves storage units for a specific service on an account's column.
 * - 'MARKET' returns the 3 market double chest units (162 slots).
 * - 'SPECIAL_REQUESTS' returns the 1 separate job double chest unit (54 slots).
 * Enforces that the requested service is actually enabled; job-first does NOT unlock market stall.
 */
export function getServiceUnits(
  authenticatedAccountId: string,
  service: ColumnServiceType,
  registry: ColumnRegistry,
  bindings: ReadonlyColumnBindings
): readonly ColumnUnitSpec[] {
  const accountId = validateAuthenticatedAccountId(authenticatedAccountId);
  const binding = bindings.byAccountId.get(accountId);

  if (!binding) {
    throw new ColumnError('COLUMN_NOT_ASSIGNED', `No storage column assigned to account ${accountId}`, { accountId });
  }

  if (service === 'MARKET') {
    if (!binding.marketEnabled) {
      throw new ColumnError('SERVICE_NOT_ENABLED', `Market stall storage service is not enabled for account ${accountId}`, {
        accountId,
        service,
      });
    }
  } else if (service === 'SPECIAL_REQUESTS') {
    if (!binding.specialRequestsEnabled) {
      throw new ColumnError('SERVICE_NOT_ENABLED', `Special requests storage service is not enabled for account ${accountId}`, {
        accountId,
        service,
      });
    }
  } else {
    throw new ColumnError('SERVICE_NOT_ENABLED', `Unknown service type: ${String(service)}`);
  }

  const column = getOwnedColumn(accountId, registry, bindings);
  if (service === 'MARKET') {
    const marketUnits = column.units.filter((u) => u.role === 'market1' || u.role === 'market2' || u.role === 'market3');
    return deepFreeze(marketUnits.map(cloneUnit));
  } else {
    const jobUnits = column.units.filter((u) => u.role === 'job');
    return deepFreeze(jobUnits.map(cloneUnit));
  }
}

/**
 * Checks resolution for a service request:
 * - Requires READY phase for allocations / service enabling.
 * - If account already has a column assigned, reuses that column (second service uses existing column).
 * - If account is new, verifies an unassigned column exists in the pool (fails closed if full).
 */
export function resolveColumnForService(
  authenticatedAccountId: string,
  service: ColumnServiceType,
  registry: ColumnRegistry,
  bindings: ReadonlyColumnBindings
): { column: StorageColumnSpec; isExistingAssignment: boolean } {
  if (service !== 'MARKET' && service !== 'SPECIAL_REQUESTS') {
    throw new ColumnError('SERVICE_NOT_ENABLED', `Unknown service type: ${String(service)}`);
  }
  const accountId = validateAuthenticatedAccountId(authenticatedAccountId);
  const existingBinding = bindings.byAccountId.get(accountId);

  if (existingBinding) {
    const column = registry.columns.find((c) => c.columnId.trim() === existingBinding.columnId.trim());
    if (!column) {
      throw new ColumnError('INVALID_REGISTRY', `Existing assigned column ${existingBinding.columnId} not in registry`, {
        columnId: existingBinding.columnId,
      });
    }
    return {
      column: deepFreeze(cloneColumn(column)),
      isExistingAssignment: true,
    };
  }

  // Account has no column yet: allocation requires registry phase to be READY
  if (registry.phase !== 'READY') {
    throw new ColumnError(
      'REGISTRY_NOT_READY',
      `Storage column allocation requires registry phase to be READY (found ${registry.phase})`,
      { phase: registry.phase }
    );
  }

  // Look for an available column in registry
  const assignedColumnIds = new Set<string>();
  for (const b of bindings.byColumnId.values()) {
    // RESERVED, ACTIVE, HELD, PENDING are all unavailable
    if (b.status === 'RESERVED' || b.status === 'ACTIVE' || b.status === 'HELD' || b.status === 'PENDING') {
      assignedColumnIds.add(b.columnId.trim());
    }
  }

  const available = registry.columns.find((c) => !assignedColumnIds.has(c.columnId.trim()));
  if (!available) {
    throw new ColumnError('COLUMN_POOL_FULL', `All ${columnCapacity(registry)} player storage columns are assigned or reserved`, {
      totalColumns: columnCapacity(registry),
      assignedCount: assignedColumnIds.size,
    });
  }

  return {
    column: deepFreeze(cloneColumn(available)),
    isExistingAssignment: false,
  };
}

/**
 * Locates the next eligible unassigned column in the pool, or throws COLUMN_POOL_FULL.
 * Requires registry phase to be READY; throws REGISTRY_NOT_READY otherwise.
 */
export function resolveNextAvailableColumn(
  registry: ColumnRegistry,
  bindings: ReadonlyColumnBindings
): StorageColumnSpec {
  if (registry.phase !== 'READY') {
    throw new ColumnError(
      'REGISTRY_NOT_READY',
      `Storage column allocation requires registry phase to be READY (found ${registry.phase})`,
      { phase: registry.phase }
    );
  }

  const assignedColumnIds = new Set<string>();
  for (const b of bindings.byColumnId.values()) {
    if (b.status === 'RESERVED' || b.status === 'ACTIVE' || b.status === 'HELD' || b.status === 'PENDING') {
      assignedColumnIds.add(b.columnId.trim());
    }
  }

  const available = registry.columns.find((c) => !assignedColumnIds.has(c.columnId.trim()));
  if (!available) {
    throw new ColumnError('COLUMN_POOL_FULL', `All ${columnCapacity(registry)} player storage columns are assigned or reserved`, {
      totalColumns: columnCapacity(registry),
      assignedCount: assignedColumnIds.size,
    });
  }

  return deepFreeze(cloneColumn(available));
}

// ============================================================================
// Native Witness Validation
// ============================================================================

/**
 * Validates a fresh native witness record for a storage unit.
 * Enforces:
 * - Container is loaded and available in the world (witness.loaded strictly === true).
 * - Container is a joined 54-slot double chest (witness.size === 54).
 * - Reverse halves identity: inspecting both halves resolves to the exact same native container (witness.halvesMatched strictly === true).
 * - emptySlotsCount is a safe integer in 0..54 even without requireEmpty.
 * - Optional eligibility check: container must be empty before initial adoption (STORAGE_NOT_EMPTY).
 */
export function validateNativeWitness(
  unit: ColumnUnitSpec,
  witness: NativeChestWitness | undefined,
  options?: { requireEmpty?: boolean }
): void {
  if (!witness || witness.loaded !== true) {
    throw new ColumnError('STORAGE_NATIVE_UNAVAILABLE', `Native chest witness unavailable or unloaded for unit ${unit.unitId}`, {
      unitId: unit.unitId,
      error: witness?.error,
    });
  }
  if (witness.size !== SLOTS_PER_DOUBLE_CHEST) {
    throw new ColumnError(
      'INVALID_CHEST_PAIR',
      `Chest unit ${unit.unitId} is not a joined 54-slot pair (found ${witness.size} slots)`,
      { unitId: unit.unitId, size: witness.size, expectedSize: SLOTS_PER_DOUBLE_CHEST }
    );
  }
  if (witness.halvesMatched !== true) {
    throw new ColumnError(
      'INVALID_CHEST_PAIR',
      `Chest unit ${unit.unitId} halves do not resolve to the same native container`,
      { unitId: unit.unitId }
    );
  }
  if (
    typeof witness.emptySlotsCount !== 'number' ||
    !Number.isSafeInteger(witness.emptySlotsCount) ||
    witness.emptySlotsCount < 0 ||
    witness.emptySlotsCount > SLOTS_PER_DOUBLE_CHEST
  ) {
    throw new ColumnError(
      'STORAGE_NATIVE_UNAVAILABLE',
      `Chest unit ${unit.unitId} reports invalid empty slot count: ${witness.emptySlotsCount}`,
      { unitId: unit.unitId, emptySlotsCount: witness.emptySlotsCount }
    );
  }
  if (options?.requireEmpty && witness.emptySlotsCount !== SLOTS_PER_DOUBLE_CHEST) {
    throw new ColumnError(
      'STORAGE_NOT_EMPTY',
      `Unit ${unit.unitId} contains items; new column allocation requires empty containers (${witness.emptySlotsCount}/${SLOTS_PER_DOUBLE_CHEST} free slots)`,
      { unitId: unit.unitId, emptySlotsCount: witness.emptySlotsCount, expected: SLOTS_PER_DOUBLE_CHEST }
    );
  }
}

/**
 * Validates fresh witnesses for all 4 chest units of a column via the runtime port.
 */
export function validateColumnNativeWitnesses(
  column: StorageColumnSpec,
  dimension: string,
  port: NativeColumnWitnessPort,
  options?: { requireEmpty?: boolean }
): void {
  for (const unit of column.units) {
    const witness = port.queryUnitWitness(dimension, unit);
    validateNativeWitness(unit, witness, options);
  }
}

// ============================================================================
// PlayerStorageColumns Facade
// ============================================================================

export class PlayerStorageColumns {
  private readonly frozenRegistry: ColumnRegistry;
  private readonly frozenBindings: ReadonlyColumnBindings;

  constructor(
    registry: ColumnRegistry,
    bindings: ReadonlyColumnBindings,
    private readonly witnessPort?: NativeColumnWitnessPort
  ) {
    validateColumnRegistry(registry);
    validateReadonlyBindings(registry, bindings);
    // Deep clone registry and bindings before freezing to protect caller objects from mutation/freezing
    this.frozenRegistry = deepFreeze(cloneRegistry(registry));
    this.frozenBindings = cloneReadonlyBindings(bindings);
  }

  getRegistry(): ColumnRegistry {
    return this.frozenRegistry;
  }

  getBindings(): ReadonlyColumnBindings {
    return this.frozenBindings;
  }

  getOwnedColumn(authenticatedAccountId: string): StorageColumnSpec {
    return getOwnedColumn(authenticatedAccountId, this.frozenRegistry, this.frozenBindings);
  }

  getServiceUnits(authenticatedAccountId: string, service: ColumnServiceType): readonly ColumnUnitSpec[] {
    return getServiceUnits(authenticatedAccountId, service, this.frozenRegistry, this.frozenBindings);
  }

  resolveColumnForService(
    authenticatedAccountId: string,
    service: ColumnServiceType
  ): { column: StorageColumnSpec; isExistingAssignment: boolean } {
    return resolveColumnForService(authenticatedAccountId, service, this.frozenRegistry, this.frozenBindings);
  }

  resolveNextAvailableColumn(): StorageColumnSpec {
    return resolveNextAvailableColumn(this.frozenRegistry, this.frozenBindings);
  }

  validateColumnWitnesses(columnId: string, options?: { requireEmpty?: boolean }): void {
    if (!this.witnessPort) {
      throw new ColumnError('STORAGE_NATIVE_UNAVAILABLE', 'Native column witness port not supplied to resolver');
    }
    const colId = columnId.trim();
    const column = this.frozenRegistry.columns.find((c) => c.columnId.trim() === colId);
    if (!column) {
      throw new ColumnError('INVALID_REGISTRY', `Column ${colId} not found in registry`, { columnId: colId });
    }
    validateColumnNativeWitnesses(column, this.frozenRegistry.dimension, this.witnessPort, options);
  }

  getAssignedColumnCount(): number {
    let assigned = 0;
    for (const col of this.frozenRegistry.columns) {
      if (this.isColumnAssigned(col.columnId)) {
        assigned++;
      }
    }
    return assigned;
  }

  getAvailableColumnCount(): number {
    let available = 0;
    for (const col of this.frozenRegistry.columns) {
      if (!this.isColumnAssigned(col.columnId)) {
        available++;
      }
    }
    return available;
  }

  isColumnAssigned(columnId: string): boolean {
    const colId = columnId.trim();
    const b = this.frozenBindings.byColumnId.get(colId);
    return !!b && (b.status === 'RESERVED' || b.status === 'ACTIVE' || b.status === 'HELD' || b.status === 'PENDING');
  }
}
