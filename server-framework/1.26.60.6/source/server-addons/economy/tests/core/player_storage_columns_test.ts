/**
 * Player Storage Columns - Unit & Invariant Contract Tests
 *
 * Verifies:
 * - 20-column slot model (3240 market + 1080 job = 4320 slots).
 * - Registry lifecycle: BUILDING (0..20 complete columns) vs READY (requires exactly 20).
 * - Operator coordinates: adjacency, integer coordinates, orientation vs facing (North/South/West/East).
 * - Identity and collisions: coordinate collisions, duplicate unit/column/stall IDs, role collisions (3 market + 1 job).
 * - Server-authenticated identity: validates server-authenticated string account tokens, rejects item text/payloads.
 *   (Note: strings themselves cannot authenticate a player; this validates server-supplied tokens).
 * - Ownership & service isolation: stall-first, job-first (does not unlock stall), shared owner second service.
 * - 20-column capacity: 21st account refused before allocation, existing owner second service succeeds.
 * - Native witness verification: cold/unloaded (unavailable), 54 vs 27 slots, reverse halves identity, safe 0..54 slot count fail-closed.
 * - True immutable ReadonlyMap facade: no raw Map internal slot, mutation prevention, input protection.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  TOTAL_COLUMNS,
  MARKET_UNITS_PER_COLUMN,
  JOB_UNITS_PER_COLUMN,
  UNITS_PER_COLUMN,
  SLOTS_PER_DOUBLE_CHEST,
  MARKET_SLOTS_PER_COLUMN,
  JOB_SLOTS_PER_COLUMN,
  TOTAL_SLOTS_PER_COLUMN,
  TOTAL_MARKET_UNITS,
  TOTAL_JOB_UNITS,
  TOTAL_UNITS,
  TOTAL_MARKET_SLOTS,
  TOTAL_JOB_SLOTS,
  TOTAL_STORAGE_SLOTS,
  VALID_FACINGS,
  COLUMN_UNIT_ROLES,
  VALID_BINDING_STATUSES,
  ColumnError,
  validateAuthenticatedAccountId,
  validateChestPairing,
  validateColumnRegistry,
  createReadonlyBindings,
  validateReadonlyBindings,
  getOwnedColumn,
  getServiceUnits,
  resolveColumnForService,
  resolveNextAvailableColumn,
  validateNativeWitness,
  validateColumnNativeWitnesses,
  PlayerStorageColumns,
  ReadonlyMapFacade,
  type BlockCoord,
  type ChestFacing,
  type ColumnUnitSpec,
  type StorageColumnSpec,
  type ColumnRegistry,
  type ColumnBindingRecord,
  type ColumnBindingStatus,
  type NativeChestWitness,
  type NativeColumnWitnessPort,
  type ReadonlyColumnBindings,
} from '../../src/core/player_storage_columns.js';

// ============================================================================
// Fixture Helpers
// ============================================================================

function createUnit(
  unitId: string,
  role: 'market1' | 'market2' | 'market3' | 'job',
  a: BlockCoord,
  b: BlockCoord,
  facing: ChestFacing = 2
): ColumnUnitSpec {
  return { unitId, role, a, b, facing };
}

function createColumn(index: number, baseX: number, baseZ: number): StorageColumnSpec {
  const colId = `col_${index}`;
  const stallId = `stall_${index}`;
  // 4 units stacked along Z, facing North(2) with halves along X
  return {
    columnId: colId,
    stallId: stallId,
    units: [
      createUnit(`u_${index}_m1`, 'market1', { x: baseX, y: 10, z: baseZ }, { x: baseX + 1, y: 10, z: baseZ }, 2),
      createUnit(`u_${index}_m2`, 'market2', { x: baseX, y: 10, z: baseZ + 2 }, { x: baseX + 1, y: 10, z: baseZ + 2 }, 2),
      createUnit(`u_${index}_m3`, 'market3', { x: baseX, y: 10, z: baseZ + 4 }, { x: baseX + 1, y: 10, z: baseZ + 4 }, 2),
      createUnit(`u_${index}_job`, 'job', { x: baseX, y: 10, z: baseZ + 6 }, { x: baseX + 1, y: 10, z: baseZ + 6 }, 2),
    ],
  };
}

function create20ColumnsRegistry(phase: 'BUILDING' | 'READY' = 'READY'): ColumnRegistry {
  const columns: StorageColumnSpec[] = [];
  for (let i = 1; i <= 20; i++) {
    // Spaced along X by 3 blocks so no chest coordinates overlap
    columns.push(createColumn(i, i * 3, 10));
  }
  return {
    version: 1,
    bankId: 'bank_main',
    dimension: 'minecraft:overworld',
    revision: 1,
    phase,
    columns,
  };
}

function expectErrorCode(fn: () => void, expectedCode: string): void {
  let threw = false;
  try {
    fn();
  } catch (err: any) {
    threw = true;
    assert.equal(err instanceof ColumnError, true);
    assert.equal(err.code, expectedCode);
  }
  assert.equal(threw, true);
}

// ============================================================================
// Test Suites
// ============================================================================

describe('Player Storage Columns - Domain Constants & Slot Model', () => {
  it('freezes the exact 20-column upstairs layout numbers', () => {
    assert.equal(TOTAL_COLUMNS, 20);
    assert.equal(MARKET_UNITS_PER_COLUMN, 3);
    assert.equal(JOB_UNITS_PER_COLUMN, 1);
    assert.equal(UNITS_PER_COLUMN, 4);
    assert.equal(SLOTS_PER_DOUBLE_CHEST, 54);

    assert.equal(MARKET_SLOTS_PER_COLUMN, 162);
    assert.equal(JOB_SLOTS_PER_COLUMN, 54);
    assert.equal(TOTAL_SLOTS_PER_COLUMN, 216);

    assert.equal(TOTAL_MARKET_UNITS, 60);
    assert.equal(TOTAL_JOB_UNITS, 20);
    assert.equal(TOTAL_UNITS, 80);

    assert.equal(TOTAL_MARKET_SLOTS, 3240);
    assert.equal(TOTAL_JOB_SLOTS, 1080);
    assert.equal(TOTAL_STORAGE_SLOTS, 4320);

    assert.deepEqual([...VALID_FACINGS], [2, 3, 4, 5]);
    assert.deepEqual([...COLUMN_UNIT_ROLES], ['market1', 'market2', 'market3', 'job']);
    assert.deepEqual([...VALID_BINDING_STATUSES], ['RESERVED', 'ACTIVE', 'HELD', 'PENDING']);
  });
});

describe('Player Storage Columns - Registry Lifecycle (BUILDING vs READY)', () => {
  it('permits 0..20 complete columns in BUILDING phase', () => {
    const emptyReg: ColumnRegistry = {
      version: 1,
      bankId: 'bank_1',
      dimension: 'minecraft:overworld',
      revision: 0,
      phase: 'BUILDING',
      columns: [],
    };
    validateColumnRegistry(emptyReg);

    const halfReg: ColumnRegistry = {
      ...emptyReg,
      columns: [createColumn(1, 10, 10), createColumn(2, 14, 10)],
    };
    validateColumnRegistry(halfReg);

    const fullBuilding = create20ColumnsRegistry('BUILDING');
    validateColumnRegistry(fullBuilding);
  });

  it('rejects more than 20 columns in BUILDING phase', () => {
    const full = create20ColumnsRegistry('BUILDING');
    const extra = createColumn(21, 100, 10);
    const oversized: ColumnRegistry = {
      ...full,
      columns: [...full.columns, extra],
    };
    expectErrorCode(() => validateColumnRegistry(oversized), 'INVALID_REGISTRY');
  });

  it('strictly requires exactly 20 complete columns in READY phase (final layout goal)', () => {
    const full = create20ColumnsRegistry('READY');
    validateColumnRegistry(full);

    // 19 columns in READY phase fails
    const partial: ColumnRegistry = {
      ...full,
      columns: full.columns.slice(0, 19),
    };
    expectErrorCode(() => validateColumnRegistry(partial), 'REGISTRY_NOT_READY');

    // 0 columns in READY phase fails
    const empty: ColumnRegistry = {
      ...full,
      columns: [],
    };
    expectErrorCode(() => validateColumnRegistry(empty), 'REGISTRY_NOT_READY');
  });

  it('rejects malformed registry metadata', () => {
    const valid = create20ColumnsRegistry('READY');

    expectErrorCode(() => validateColumnRegistry({ ...valid, version: 2 as 1 }), 'INVALID_REGISTRY');
    expectErrorCode(() => validateColumnRegistry({ ...valid, bankId: 'invalid bank id with spaces!' }), 'INVALID_REGISTRY');
    expectErrorCode(() => validateColumnRegistry({ ...valid, dimension: '' }), 'INVALID_REGISTRY');
    expectErrorCode(() => validateColumnRegistry({ ...valid, revision: -1 }), 'INVALID_REGISTRY');
    expectErrorCode(() => validateColumnRegistry({ ...valid, phase: 'UNKNOWN' as 'READY' }), 'INVALID_REGISTRY');
  });
});

describe('Player Storage Columns - Coordinate & Facing Pairing Contracts', () => {
  it('validates proper horizontal adjacent halves for all 4 valid facings', () => {
    // North (2) - chest halves along X axis
    validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 11, y: 15, z: 20 }, 2);
    validateChestPairing({ x: 11, y: 15, z: 20 }, { x: 10, y: 15, z: 20 }, 2);

    // South (3) - chest halves along X axis
    validateChestPairing({ x: 5, y: 15, z: 30 }, { x: 6, y: 15, z: 30 }, 3);

    // West (4) - chest halves along Z axis
    validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 10, y: 15, z: 21 }, 4);

    // East (5) - chest halves along Z axis
    validateChestPairing({ x: 10, y: 15, z: 25 }, { x: 10, y: 15, z: 24 }, 5);
  });

  it('rejects non-integer coordinates', () => {
    expectErrorCode(() => validateChestPairing({ x: 10.5, y: 15, z: 20 }, { x: 11.5, y: 15, z: 20 }, 2), 'INVALID_CHEST_PAIR');
    expectErrorCode(() => validateChestPairing({ x: NaN, y: 15, z: 20 }, { x: 11, y: 15, z: 20 }, 2), 'INVALID_CHEST_PAIR');
  });

  it('rejects non-adjacent halves or vertical splits', () => {
    // Different Y
    expectErrorCode(() => validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 11, y: 16, z: 20 }, 2), 'INVALID_CHEST_PAIR');

    // Manhattan distance > 1
    expectErrorCode(() => validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 12, y: 15, z: 20 }, 2), 'INVALID_CHEST_PAIR');

    // Diagonal distance (dx=1, dz=1)
    expectErrorCode(() => validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 11, y: 15, z: 21 }, 2), 'INVALID_CHEST_PAIR');

    // Same block (distance 0)
    expectErrorCode(() => validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 10, y: 15, z: 20 }, 2), 'INVALID_CHEST_PAIR');
  });

  it('rejects orientation mismatches relative to chest facing', () => {
    // Facing North (2), but halves are side-by-side along Z axis instead of X
    expectErrorCode(() => validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 10, y: 15, z: 21 }, 2), 'INVALID_CHEST_PAIR');

    // Facing South (3), but halves along Z
    expectErrorCode(() => validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 10, y: 15, z: 21 }, 3), 'INVALID_CHEST_PAIR');

    // Facing West (4), but halves along X
    expectErrorCode(() => validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 11, y: 15, z: 20 }, 4), 'INVALID_CHEST_PAIR');

    // Facing East (5), but halves along X
    expectErrorCode(() => validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 11, y: 15, z: 20 }, 5), 'INVALID_CHEST_PAIR');

    // Invalid facing number (e.g. 1 or 6)
    expectErrorCode(() => validateChestPairing({ x: 10, y: 15, z: 20 }, { x: 11, y: 15, z: 20 }, 1 as ChestFacing), 'INVALID_CHEST_PAIR');
  });
});

describe('Player Storage Columns - Collisions & Aliasing Across Units & Columns', () => {
  it('detects and rejects coordinate collisions between any chests', () => {
    const reg = create20ColumnsRegistry('BUILDING');
    // Force unit 1 in column 2 to share coordinates with unit 1 in column 1
    const corrupted: ColumnRegistry = {
      ...reg,
      columns: [
        reg.columns[0],
        {
          ...reg.columns[1],
          units: [
            {
              ...reg.columns[1].units[0],
              a: { ...reg.columns[0].units[0].a },
              b: { ...reg.columns[0].units[0].b }, // Valid chest pair, but overlaps column 1 unit 1
            },
            ...reg.columns[1].units.slice(1),
          ],
        },
      ],
    };

    expectErrorCode(() => validateColumnRegistry(corrupted), 'COORDINATE_COLLISION');
  });

  it('rejects globally duplicate unit IDs across columns, including untrimmed alias dups', () => {
    const reg = create20ColumnsRegistry('BUILDING');
    const corrupted: ColumnRegistry = {
      ...reg,
      columns: [
        reg.columns[0],
        {
          ...reg.columns[1],
          units: [
            {
              ...reg.columns[1].units[0],
              unitId: reg.columns[0].units[0].unitId, // Duplicate unitId
            },
            ...reg.columns[1].units.slice(1),
          ],
        },
      ],
    };

    expectErrorCode(() => validateColumnRegistry(corrupted), 'INVALID_REGISTRY');

    // Unit ID alias with whitespace
    const aliasCorrupted: ColumnRegistry = {
      ...reg,
      columns: [
        reg.columns[0],
        {
          ...reg.columns[1],
          units: [
            {
              ...reg.columns[1].units[0],
              unitId: `  ${reg.columns[0].units[0].unitId}  `,
            },
            ...reg.columns[1].units.slice(1),
          ],
        },
      ],
    };
    expectErrorCode(() => validateColumnRegistry(aliasCorrupted), 'INVALID_REGISTRY');
  });

  it('rejects duplicate columnId or stallId, including untrimmed alias dups', () => {
    const reg = create20ColumnsRegistry('BUILDING');
    const dupColumn: ColumnRegistry = {
      ...reg,
      columns: [reg.columns[0], { ...reg.columns[1], columnId: reg.columns[0].columnId }],
    };
    expectErrorCode(() => validateColumnRegistry(dupColumn), 'INVALID_REGISTRY');

    // Untrimmed columnId alias
    const aliasDupColumn: ColumnRegistry = {
      ...reg,
      columns: [reg.columns[0], { ...reg.columns[1], columnId: `  ${reg.columns[0].columnId}  ` }],
    };
    expectErrorCode(() => validateColumnRegistry(aliasDupColumn), 'INVALID_REGISTRY');

    const dupStall: ColumnRegistry = {
      ...reg,
      columns: [reg.columns[0], { ...reg.columns[1], stallId: reg.columns[0].stallId }],
    };
    expectErrorCode(() => validateColumnRegistry(dupStall), 'INVALID_REGISTRY');

    // Untrimmed stallId alias
    const aliasDupStall: ColumnRegistry = {
      ...reg,
      columns: [reg.columns[0], { ...reg.columns[1], stallId: `  ${reg.columns[0].stallId}  ` }],
    };
    expectErrorCode(() => validateColumnRegistry(aliasDupStall), 'INVALID_REGISTRY');
  });

  it('enforces exact roles (3 market1/2/3 + 1 job) and rejects aliasing', () => {
    const reg = create20ColumnsRegistry('BUILDING');

    // Missing job chest (4 market units)
    const missingJob: ColumnRegistry = {
      ...reg,
      columns: [
        {
          ...reg.columns[0],
          units: [
            reg.columns[0].units[0],
            reg.columns[0].units[1],
            reg.columns[0].units[2],
            { ...reg.columns[0].units[3], role: 'market1' }, // Duplicate market1, no job
          ],
        },
      ],
    };
    expectErrorCode(() => validateColumnRegistry(missingJob), 'ROLE_COLLISION');

    // Missing market chest (2 job units)
    const missingMarket: ColumnRegistry = {
      ...reg,
      columns: [
        {
          ...reg.columns[0],
          units: [
            { ...reg.columns[0].units[0], role: 'job' }, // Duplicate job
            reg.columns[0].units[1],
            reg.columns[0].units[2],
            reg.columns[0].units[3],
          ],
        },
      ],
    };
    expectErrorCode(() => validateColumnRegistry(missingMarket), 'ROLE_COLLISION');

    // Column with 3 units instead of 4
    const threeUnits: ColumnRegistry = {
      ...reg,
      columns: [
        {
          ...reg.columns[0],
          units: reg.columns[0].units.slice(0, 3),
        },
      ],
    };
    expectErrorCode(() => validateColumnRegistry(threeUnits), 'ROLE_COLLISION');
  });
});

describe('Player Storage Columns - Server-Authenticated Identity Validation', () => {
  it('trusts ONLY server-authenticated string account IDs', () => {
    assert.equal(validateAuthenticatedAccountId('player_abc_123'), 'player_abc_123');
    assert.equal(validateAuthenticatedAccountId(' 42 '), '42');

    // Reject non-string inputs
    expectErrorCode(() => validateAuthenticatedAccountId(null), 'MISSING_ACTIVATION');
    expectErrorCode(() => validateAuthenticatedAccountId(undefined), 'MISSING_ACTIVATION');
    expectErrorCode(() => validateAuthenticatedAccountId(12345), 'MISSING_ACTIVATION');
    expectErrorCode(() => validateAuthenticatedAccountId({ accountId: 'player_1' }), 'MISSING_ACTIVATION');

    // Reject empty/whitespace tokens
    expectErrorCode(() => validateAuthenticatedAccountId(''), 'MISSING_ACTIVATION');
    expectErrorCode(() => validateAuthenticatedAccountId('   '), 'MISSING_ACTIVATION');

    // Reject item text, serialized payloads, or multi-line strings
    expectErrorCode(() => validateAuthenticatedAccountId('{"item":"minecraft:diamond"}'), 'MISSING_ACTIVATION');
    expectErrorCode(() => validateAuthenticatedAccountId('[tag:bearer]'), 'MISSING_ACTIVATION');
    expectErrorCode(() => validateAuthenticatedAccountId('player_1\nadmin=true'), 'MISSING_ACTIVATION');
  });

  it('canonicalizes whitespace consistently across map keys, payload, and query without alias duplication', () => {
    const reg = create20ColumnsRegistry('READY');
    const records: ColumnBindingRecord[] = [
      {
        accountId: '  player_canon  ',
        columnId: ' col_1 ',
        stallId: ' stall_1 ',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ];

    const bindings = createReadonlyBindings(records);

    // Map keys and stored payload fields are consistently canonicalized
    assert.equal(bindings.byAccountId.has('player_canon'), true);
    assert.equal(bindings.byAccountId.get('player_canon')?.accountId, 'player_canon');
    assert.equal(bindings.byAccountId.get('player_canon')?.columnId, 'col_1');
    assert.equal(bindings.byAccountId.get('player_canon')?.stallId, 'stall_1');

    assert.equal(bindings.byColumnId.has('col_1'), true);
    assert.equal(bindings.byColumnId.get('col_1')?.columnId, 'col_1');

    // Query with untrimmed or canonical identity resolves to the exact same column
    const colTrimmed = getOwnedColumn('player_canon', reg, bindings);
    const colUntrimmed = getOwnedColumn('  player_canon  ', reg, bindings);
    assert.equal(colTrimmed.columnId, 'col_1');
    assert.equal(colUntrimmed.columnId, 'col_1');

    // Untrimmed alias dup for account is rejected
    const aliasDupAccountRecords: ColumnBindingRecord[] = [
      {
        accountId: 'player_dup',
        columnId: 'col_1',
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
      {
        accountId: '  player_dup  ', // Alias duplicate
        columnId: 'col_2',
        stallId: 'stall_2',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ];
    expectErrorCode(() => createReadonlyBindings(aliasDupAccountRecords), 'OWNERSHIP_COLLISION');

    // Untrimmed alias dup for column is rejected
    const aliasDupColumnRecords: ColumnBindingRecord[] = [
      {
        accountId: 'player_a',
        columnId: 'col_1',
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
      {
        accountId: 'player_b',
        columnId: ' col_1 ', // Column alias duplicate
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ];
    expectErrorCode(() => createReadonlyBindings(aliasDupColumnRecords), 'OWNERSHIP_COLLISION');
  });
});

describe('Player Storage Columns - Ownership Bindings & Read-Only Resolution', () => {
  it('enforces strictly one-to-one account <-> column binding', () => {
    const records: ColumnBindingRecord[] = [
      {
        accountId: 'acc_1',
        columnId: 'col_1',
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
      {
        accountId: 'acc_1', // Duplicate account!
        columnId: 'col_2',
        stallId: 'stall_2',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ];
    expectErrorCode(() => createReadonlyBindings(records), 'OWNERSHIP_COLLISION');

    const duplicateColumnRecords: ColumnBindingRecord[] = [
      {
        accountId: 'acc_1',
        columnId: 'col_1',
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
      {
        accountId: 'acc_2',
        columnId: 'col_1', // Duplicate column!
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ];
    expectErrorCode(() => createReadonlyBindings(duplicateColumnRecords), 'OWNERSHIP_COLLISION');
  });

  it('rejects bindings pointing to non-existent columns or mismatched stallId', () => {
    const reg = create20ColumnsRegistry('READY');
    const badColBindings = createReadonlyBindings([
      {
        accountId: 'acc_1',
        columnId: 'col_999', // Non-existent
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ]);
    expectErrorCode(() => validateReadonlyBindings(reg, badColBindings), 'INVALID_REGISTRY');

    const badStallBindings = createReadonlyBindings([
      {
        accountId: 'acc_1',
        columnId: 'col_1',
        stallId: 'stall_wrong', // Mismatched
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ]);
    expectErrorCode(() => validateReadonlyBindings(reg, badStallBindings), 'INVALID_REGISTRY');
  });

  it('validates forward and reverse maps: sizes, keys, symmetry, and strict status/timestamps', () => {
    const reg = create20ColumnsRegistry('READY');
    const validRec: ColumnBindingRecord = {
      accountId: 'acc_valid',
      columnId: 'col_1',
      stallId: 'stall_1',
      status: 'ACTIVE',
      marketEnabled: true,
      specialRequestsEnabled: false,
      boundAt: 1000,
      updatedAt: 1050,
    };

    // Strict status rejection
    expectErrorCode(() => {
      createReadonlyBindings([{ ...validRec, status: 'INVALID_STATUS' as ColumnBindingStatus }]);
    }, 'OWNERSHIP_COLLISION');

    // Non-boolean flags rejection
    expectErrorCode(() => {
      createReadonlyBindings([{ ...validRec, marketEnabled: 'yes' as unknown as boolean }]);
    }, 'OWNERSHIP_COLLISION');

    // Malformed / non-safe-integer / negative timestamp rejection
    expectErrorCode(() => {
      createReadonlyBindings([{ ...validRec, boundAt: -10 }]);
    }, 'OWNERSHIP_COLLISION');
    expectErrorCode(() => {
      createReadonlyBindings([{ ...validRec, updatedAt: 900 }]); // updatedAt < boundAt
    }, 'OWNERSHIP_COLLISION');

    // All 4 strict statuses are accepted in valid records
    for (const st of ['RESERVED', 'ACTIVE', 'HELD', 'PENDING'] as const) {
      const b = createReadonlyBindings([{ ...validRec, status: st }]);
      validateReadonlyBindings(reg, b);
      assert.equal(b.byAccountId.get('acc_valid')?.status, st);
    }

    // Manual asymmetric binding verification (e.g. forward and reverse map mismatch)
    const forwardMap = new Map<string, ColumnBindingRecord>();
    const reverseMap = new Map<string, ColumnBindingRecord>();
    forwardMap.set('acc_valid', validRec);
    // reverseMap empty -> size mismatch
    const asymmetricSizeBindings: ReadonlyColumnBindings = {
      byAccountId: new ReadonlyMapFacade(forwardMap),
      byColumnId: new ReadonlyMapFacade(reverseMap),
    };
    expectErrorCode(() => validateReadonlyBindings(reg, asymmetricSizeBindings), 'INVALID_REGISTRY');

    // Asymmetric content between forward and reverse
    const mismatchedReverse: ColumnBindingRecord = { ...validRec, status: 'HELD' };
    reverseMap.set('col_1', mismatchedReverse);
    const asymmetricContentBindings: ReadonlyColumnBindings = {
      byAccountId: new ReadonlyMapFacade(forwardMap),
      byColumnId: new ReadonlyMapFacade(reverseMap),
    };
    expectErrorCode(() => validateReadonlyBindings(reg, asymmetricContentBindings), 'INVALID_REGISTRY');
  });

  it('throws COLUMN_NOT_ASSIGNED when account has no column binding', () => {
    const reg = create20ColumnsRegistry('READY');
    const bindings = createReadonlyBindings([]);
    expectErrorCode(() => getOwnedColumn('acc_unassigned', reg, bindings), 'COLUMN_NOT_ASSIGNED');
  });

  it('throws MISSING_ACTIVATION when account has card activation but zero services enabled', () => {
    const reg = create20ColumnsRegistry('READY');
    const bindings = createReadonlyBindings([
      {
        accountId: 'acc_inactive',
        columnId: 'col_1',
        stallId: 'stall_1',
        status: 'RESERVED',
        marketEnabled: false,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ]);
    expectErrorCode(() => getOwnedColumn('acc_inactive', reg, bindings), 'MISSING_ACTIVATION');
  });

  it('resolves market-first account: accesses 3 market chests; job chest throws SERVICE_NOT_ENABLED', () => {
    const reg = create20ColumnsRegistry('READY');
    const bindings = createReadonlyBindings([
      {
        accountId: 'acc_market_first',
        columnId: 'col_1',
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: false,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ]);

    const col = getOwnedColumn('acc_market_first', reg, bindings);
    assert.equal(col.columnId, 'col_1');

    const marketUnits = getServiceUnits('acc_market_first', 'MARKET', reg, bindings);
    assert.equal(marketUnits.length, 3);
    assert.deepEqual(marketUnits.map((u) => u.role), ['market1', 'market2', 'market3']);

    // Job chest is reserved for this owner but service is NOT enabled
    expectErrorCode(() => getServiceUnits('acc_market_first', 'SPECIAL_REQUESTS', reg, bindings), 'SERVICE_NOT_ENABLED');
  });

  it('resolves job-first account: accesses job chest; stall chests throw SERVICE_NOT_ENABLED (no free stall unlock)', () => {
    const reg = create20ColumnsRegistry('READY');
    const bindings = createReadonlyBindings([
      {
        accountId: 'acc_job_first',
        columnId: 'col_2',
        stallId: 'stall_2',
        status: 'ACTIVE',
        marketEnabled: false,
        specialRequestsEnabled: true,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ]);

    const col = getOwnedColumn('acc_job_first', reg, bindings);
    assert.equal(col.columnId, 'col_2');

    const jobUnits = getServiceUnits('acc_job_first', 'SPECIAL_REQUESTS', reg, bindings);
    assert.equal(jobUnits.length, 1);
    assert.equal(jobUnits[0].role, 'job');

    // Job-first does NOT grant free stall opening or market chest access
    expectErrorCode(() => getServiceUnits('acc_job_first', 'MARKET', reg, bindings), 'SERVICE_NOT_ENABLED');
  });

  it('resolves both services to the SAME column for the shared owner', () => {
    const reg = create20ColumnsRegistry('READY');
    const bindings = createReadonlyBindings([
      {
        accountId: 'acc_dual',
        columnId: 'col_3',
        stallId: 'stall_3',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: true,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ]);

    const col = getOwnedColumn('acc_dual', reg, bindings);
    assert.equal(col.columnId, 'col_3');

    const marketUnits = getServiceUnits('acc_dual', 'MARKET', reg, bindings);
    const jobUnits = getServiceUnits('acc_dual', 'SPECIAL_REQUESTS', reg, bindings);

    assert.equal(marketUnits.length, 3);
    assert.equal(jobUnits.length, 1);
    // All 4 units belong to column col_3
    assert.equal(marketUnits[0].unitId.startsWith('u_3_'), true);
    assert.equal(jobUnits[0].unitId, 'u_3_job');
  });
});

describe('Player Storage Columns - 20-Column Pool & Allocation Lifecycle (BUILDING vs READY)', () => {
  it('requires READY phase for allocation; BUILDING phase throws REGISTRY_NOT_READY not misleading pool full', () => {
    const buildingReg = create20ColumnsRegistry('BUILDING');
    const bindings = createReadonlyBindings([]);

    // Allocation in BUILDING phase fails with REGISTRY_NOT_READY
    expectErrorCode(() => resolveNextAvailableColumn(buildingReg, bindings), 'REGISTRY_NOT_READY');
    expectErrorCode(() => resolveColumnForService('new_acc', 'MARKET', buildingReg, bindings), 'REGISTRY_NOT_READY');

    const manager = new PlayerStorageColumns(buildingReg, bindings);
    expectErrorCode(() => manager.resolveNextAvailableColumn(), 'REGISTRY_NOT_READY');
    expectErrorCode(() => manager.resolveColumnForService('new_acc', 'MARKET'), 'REGISTRY_NOT_READY');
  });

  it('assigns 20 columns; rejects 21st account; reuses assigned column on second service', () => {
    const reg = create20ColumnsRegistry('READY');
    const records: ColumnBindingRecord[] = [];

    // Assign all 20 columns to 20 distinct accounts with various active/reserved statuses
    const statuses: ColumnBindingStatus[] = ['ACTIVE', 'RESERVED', 'HELD', 'PENDING'];
    for (let i = 1; i <= 20; i++) {
      records.push({
        accountId: `owner_${i}`,
        columnId: `col_${i}`,
        stallId: `stall_${i}`,
        status: statuses[(i - 1) % statuses.length],
        marketEnabled: i !== 5, // owner_5 has only job enabled
        specialRequestsEnabled: i === 5 || i % 3 === 0,
        boundAt: 1000,
        updatedAt: 1000,
      });
    }

    const bindings = createReadonlyBindings(records);
    const columnsManager = new PlayerStorageColumns(reg, bindings);

    assert.equal(columnsManager.getAssignedColumnCount(), 20);
    assert.equal(columnsManager.getAvailableColumnCount(), 0);
    assert.equal(columnsManager.getAssignedColumnCount() + columnsManager.getAvailableColumnCount(), 20);

    // All four binding statuses (RESERVED, ACTIVE, HELD, PENDING) make column unavailable
    for (let i = 1; i <= 20; i++) {
      assert.equal(columnsManager.isColumnAssigned(`col_${i}`), true);
    }

    // 21st new account attempt to resolve next available column must fail closed with COLUMN_POOL_FULL
    expectErrorCode(() => resolveNextAvailableColumn(reg, bindings), 'COLUMN_POOL_FULL');
    expectErrorCode(() => columnsManager.resolveColumnForService('owner_21', 'MARKET'), 'COLUMN_POOL_FULL');
    expectErrorCode(() => resolveColumnForService('owner_21', 'MARKET', reg, bindings), 'COLUMN_POOL_FULL');

    // Existing owner (owner_5 who only had special requests enabled) requests MARKET (second service):
    // Must SUCCEED and return their EXISTING column (col_5), not blocked by full pool!
    const resolution1 = columnsManager.resolveColumnForService('owner_5', 'MARKET');
    assert.equal(resolution1.isExistingAssignment, true);
    assert.equal(resolution1.column.columnId, 'col_5');

    const resolution2 = resolveColumnForService('owner_5', 'MARKET', reg, bindings);
    assert.equal(resolution2.isExistingAssignment, true);
    assert.equal(resolution2.column.columnId, 'col_5');
  });
});

describe('Player Storage Columns - Native Witness Validation (Cold / 54 vs 27 / Safe Slots Count)', () => {
  const dummyUnit = createUnit('u_test', 'market1', { x: 10, y: 10, z: 10 }, { x: 11, y: 10, z: 10 }, 2);

  it('fails closed when native container is cold, unloaded, or non-boolean loaded (STORAGE_NATIVE_UNAVAILABLE)', () => {
    // Undefined witness
    expectErrorCode(() => validateNativeWitness(dummyUnit, undefined), 'STORAGE_NATIVE_UNAVAILABLE');

    // Unloaded container
    const unloaded: NativeChestWitness = {
      unitId: 'u_test',
      loaded: false,
      size: 0,
      halvesMatched: false,
      emptySlotsCount: 0,
      error: 'Chunk not loaded',
    };
    expectErrorCode(() => validateNativeWitness(dummyUnit, unloaded), 'STORAGE_NATIVE_UNAVAILABLE');

    // Non-boolean loaded flag (truthy non-true value) fails closed
    const pseudoLoaded = {
      unitId: 'u_test',
      loaded: 'yes' as unknown as boolean,
      size: 54,
      halvesMatched: true,
      emptySlotsCount: 54,
    };
    expectErrorCode(() => validateNativeWitness(dummyUnit, pseudoLoaded as NativeChestWitness), 'STORAGE_NATIVE_UNAVAILABLE');
  });

  it('rejects split 27-slot single chest instead of joined 54-slot double chest (INVALID_CHEST_PAIR)', () => {
    const singleChest: NativeChestWitness = {
      unitId: 'u_test',
      loaded: true,
      size: 27, // Single chest!
      halvesMatched: true,
      emptySlotsCount: 27,
    };
    expectErrorCode(() => validateNativeWitness(dummyUnit, singleChest), 'INVALID_CHEST_PAIR');
  });

  it('rejects unjoined halves where reverse inspection does not match (INVALID_CHEST_PAIR)', () => {
    const mismatchedHalves: NativeChestWitness = {
      unitId: 'u_test',
      loaded: true,
      size: 54,
      halvesMatched: false, // Halves do not resolve to same container
      emptySlotsCount: 54,
    };
    expectErrorCode(() => validateNativeWitness(dummyUnit, mismatchedHalves), 'INVALID_CHEST_PAIR');

    // Non-boolean halvesMatched flag
    const pseudoMatched = {
      unitId: 'u_test',
      loaded: true,
      size: 54,
      halvesMatched: 'matched' as unknown as boolean,
      emptySlotsCount: 54,
    };
    expectErrorCode(() => validateNativeWitness(dummyUnit, pseudoMatched as NativeChestWitness), 'INVALID_CHEST_PAIR');
  });

  it('enforces safe emptySlotsCount in range 0..54 even without requireEmpty', () => {
    // Negative empty slot count fails closed
    const negativeSlots: NativeChestWitness = {
      unitId: 'u_test',
      loaded: true,
      size: 54,
      halvesMatched: true,
      emptySlotsCount: -1,
    };
    expectErrorCode(() => validateNativeWitness(dummyUnit, negativeSlots), 'STORAGE_NATIVE_UNAVAILABLE');

    // Overflow empty slot count (>54) fails closed
    const overflowSlots: NativeChestWitness = {
      unitId: 'u_test',
      loaded: true,
      size: 54,
      halvesMatched: true,
      emptySlotsCount: 55,
    };
    expectErrorCode(() => validateNativeWitness(dummyUnit, overflowSlots), 'STORAGE_NATIVE_UNAVAILABLE');

    // Non-safe-integer / NaN fails closed
    const nanSlots: NativeChestWitness = {
      unitId: 'u_test',
      loaded: true,
      size: 54,
      halvesMatched: true,
      emptySlotsCount: NaN,
    };
    expectErrorCode(() => validateNativeWitness(dummyUnit, nanSlots), 'STORAGE_NATIVE_UNAVAILABLE');

    // Floating point slot count fails closed
    const floatSlots: NativeChestWitness = {
      unitId: 'u_test',
      loaded: true,
      size: 54,
      halvesMatched: true,
      emptySlotsCount: 27.5,
    };
    expectErrorCode(() => validateNativeWitness(dummyUnit, floatSlots), 'STORAGE_NATIVE_UNAVAILABLE');

    // Valid intermediate count (e.g. 40 free slots out of 54) passes routine check
    const partiallyOccupied: NativeChestWitness = {
      unitId: 'u_test',
      loaded: true,
      size: 54,
      halvesMatched: true,
      emptySlotsCount: 40,
    };
    validateNativeWitness(dummyUnit, partiallyOccupied);
  });

  it('fails closed on non-empty containers during initial clean column adoption (STORAGE_NOT_EMPTY)', () => {
    const occupiedChest: NativeChestWitness = {
      unitId: 'u_test',
      loaded: true,
      size: 54,
      halvesMatched: true,
      emptySlotsCount: 50, // 4 items inside!
    };

    // When requireEmpty is requested, must throw STORAGE_NOT_EMPTY
    expectErrorCode(() => validateNativeWitness(dummyUnit, occupiedChest, { requireEmpty: true }), 'STORAGE_NOT_EMPTY');

    // Without requireEmpty (routine operation), passes
    validateNativeWitness(dummyUnit, occupiedChest);
  });

  it('validates all 4 chest units in a column via NativeColumnWitnessPort', () => {
    const col = createColumn(1, 10, 10);
    const mockPort: NativeColumnWitnessPort = {
      queryUnitWitness(_dim, unit) {
        return {
          unitId: unit.unitId,
          loaded: true,
          size: 54,
          halvesMatched: true,
          emptySlotsCount: 54,
        };
      },
    };

    validateColumnNativeWitnesses(col, 'minecraft:overworld', mockPort, { requireEmpty: true });

    // If one unit in column is cold, validation fails closed
    const flawedPort: NativeColumnWitnessPort = {
      queryUnitWitness(_dim, unit) {
        if (unit.role === 'job') {
          return undefined; // Job chest unloaded
        }
        return {
          unitId: unit.unitId,
          loaded: true,
          size: 54,
          halvesMatched: true,
          emptySlotsCount: 54,
        };
      },
    };

    expectErrorCode(() => validateColumnNativeWitnesses(col, 'minecraft:overworld', flawedPort), 'STORAGE_NATIVE_UNAVAILABLE');
  });
});

describe('Player Storage Columns - True ReadonlyMap Facade & Caller Object Protection', () => {
  it('enforces true ReadonlyMap facade with NO raw Map internal slot, forbidding .set, .delete, .clear and prototype calls', () => {
    const bindings = createReadonlyBindings([
      {
        accountId: 'acc_immutable',
        columnId: 'col_1',
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: true,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ]);

    const byAccountId = bindings.byAccountId;
    assert.equal(byAccountId instanceof ReadonlyMapFacade, true);
    assert.equal(byAccountId instanceof Map, false); // Does not inherit from Map; no raw Map internal slot

    // Method calls on facade throw TypeError
    assert.throws(() => (byAccountId as any).set('evil', {}), TypeError);
    assert.throws(() => (byAccountId as any).delete('acc_immutable'), TypeError);
    assert.throws(() => (byAccountId as any).clear(), TypeError);

    // Map.prototype methods called via Function.prototype.call throw TypeError due to missing internal slot
    assert.throws(() => Map.prototype.set.call(byAccountId, 'evil', {}), TypeError);
    assert.throws(() => Map.prototype.delete.call(byAccountId, 'acc_immutable'), TypeError);
    assert.throws(() => Map.prototype.clear.call(byAccountId), TypeError);

    // forEach third argument is strictly the ReadonlyMap facade itself, not an internal Map
    let forEachCalls = 0;
    byAccountId.forEach((val, key, m) => {
      forEachCalls++;
      assert.equal(key, 'acc_immutable');
      assert.equal(val.columnId, 'col_1');
      assert.equal(m, byAccountId);
      assert.throws(() => (m as any).set('leak', {}), TypeError);
      assert.throws(() => Map.prototype.set.call(m, 'leak', {}), TypeError);
    });
    assert.equal(forEachCalls, 1);
  });

  it('prevents caller mutation leakage from input records array and does not freeze caller-owned objects', () => {
    const callerRecord: ColumnBindingRecord = {
      accountId: 'acc_caller_mutate',
      columnId: 'col_1',
      stallId: 'stall_1',
      status: 'ACTIVE',
      marketEnabled: true,
      specialRequestsEnabled: false,
      boundAt: 1000,
      updatedAt: 1000,
    };
    const callerRecords = [callerRecord];

    const bindings = createReadonlyBindings(callerRecords);

    // Caller-owned objects are NOT frozen
    assert.equal(Object.isFrozen(callerRecords), false);
    assert.equal(Object.isFrozen(callerRecord), false);

    // Caller mutates their input record afterwards
    (callerRecord as any).status = 'HELD';
    (callerRecord as any).marketEnabled = false;

    // Internal bindings remain unmutated and active
    const stored = bindings.byAccountId.get('acc_caller_mutate');
    assert.equal(stored?.status, 'ACTIVE');
    assert.equal(stored?.marketEnabled, true);
  });

  it('prevents caller mutation of registry coordinates and does not freeze caller registry objects', () => {
    const reg = create20ColumnsRegistry('READY');
    const callerCoord = reg.columns[0].units[0].a;
    const originalX = callerCoord.x;

    const bindings = createReadonlyBindings([
      {
        accountId: 'acc_caller_reg',
        columnId: 'col_1',
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: true,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ]);

    const manager = new PlayerStorageColumns(reg, bindings);

    // Caller-owned registry and coordinate objects are NOT frozen
    assert.equal(Object.isFrozen(reg), false);
    assert.equal(Object.isFrozen(callerCoord), false);

    // Caller mutates their coordinate
    (callerCoord as { x: number }).x = 999;

    // Manager's internal registry remains intact at original coordinate
    const internalUnitA = manager.getRegistry().columns[0].units[0].a;
    assert.equal(internalUnitA.x, originalX);

    // getBindings() returns true ReadonlyMap facade with no mutable Map leaks
    const managerBindings = manager.getBindings();
    assert.throws(() => (managerBindings.byAccountId as any).set('leak', {}), TypeError);
    assert.throws(() => Map.prototype.set.call(managerBindings.byAccountId, 'leak', {}), TypeError);
  });

  it('deeply freezes returned views to prevent caller mutation', () => {
    const reg = create20ColumnsRegistry('READY');
    const bindings = createReadonlyBindings([
      {
        accountId: 'acc_immutable',
        columnId: 'col_1',
        stallId: 'stall_1',
        status: 'ACTIVE',
        marketEnabled: true,
        specialRequestsEnabled: true,
        boundAt: 1000,
        updatedAt: 1000,
      },
    ]);

    const col = getOwnedColumn('acc_immutable', reg, bindings);
    assert.equal(Object.isFrozen(col), true);
    assert.equal(Object.isFrozen(col.units), true);
    assert.equal(Object.isFrozen(col.units[0]), true);
    assert.equal(Object.isFrozen(col.units[0].a), true);

    // Mutation throws in strict mode
    assert.throws(() => {
      (col as unknown as { columnId: string }).columnId = 'col_hacked';
    });
    assert.throws(() => {
      (col.units as unknown as ColumnUnitSpec[]).push(col.units[0]);
    });
  });
});

it('snapshots retain the forty-bay capacity in a complete READY registry',()=>{
 const reg:ColumnRegistry={...create20ColumnsRegistry('READY'),capacity:40,
  columns:Array.from({length:40},(_,i)=>createColumn(i+1,10+i*4,10))};
 const snapshot=new PlayerStorageColumns(reg,createReadonlyBindings([])).getRegistry();
 assert.equal(snapshot.capacity,40);validateColumnRegistry(snapshot);
});
