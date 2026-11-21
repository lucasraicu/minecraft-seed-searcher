import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyBankZone,
  isInsideBank,
  isInsideExtractionBuffer,
  getSafePublicLanding,
  isAuthorizedWallboard,
  isAuthorizedStall,
  isAuthorizedLotteryTerminal,
  isAuthorizedMapMonumentFixture,
  isAuthorizedBountyMonumentFixture,
  isAuthorizedBankFixture,
  isAuthorizedBankEntity,
  filterExplosionBlocks,
  isMovementItem,
  isDestructiveItem,
  isExtractionHazard,
  BANNED_MOVEMENT_ITEMS,
  BANNED_DESTRUCTIVE_ITEMS,
  EXTRACTION_HAZARD_ITEMS,
  STANDARD_WALLBOARD_OFFSETS
} from '../../src/runtime/bank_access_policy.js';
import { normalizeBankFixtures } from '../../src/runtime/bank_protection_bridge.js';
import type { BankState, BankLayoutConfig } from '../../src/runtime/bank.js';

const DIM = 'minecraft:overworld';
const ORIGIN = { x: 100, y: 70, z: 200 };
const BOUNDS = {
  min: { x: ORIGIN.x - 2, y: ORIGIN.y - 4 - 2, z: ORIGIN.z - 2 },
  max: { x: ORIGIN.x + 33 - 1 + 2, y: ORIGIN.y + 32 - 1 + 2, z: ORIGIN.z + 37 - 1 + 2 }
};
const STATE: BankState = {
  cx: ORIGIN.x + 16,
  cz: ORIGIN.z + 18,
  origin: ORIGIN,
  dimension: DIM,
  bounds: BOUNDS
};

const LAYOUT: BankLayoutConfig = {
  verified: true,
  name: 'economy:bank_empty',
  dimensions: { width: 33, height: 32, length: 37 },
  centroidOffset: { x: 16, y: 0, z: 18 },
  staffMinY: 6,
  shulkers: [
    { id: 'stall_1', x: 3, y: 1, z: 15, blockType: 'economy:market_stall' },
    { id: 'stall_2', x: 5, y: 1, z: 15, blockType: 'economy:market_stall' }
  ],
  tellers: [
    { typeId: 'economy:teller', x: 16.5, y: 1.0, z: 12.0 }
  ],
  displays: [
    { typeId: 'economy:display', x: 16.5, y: 4.0, z: 18.0 }
  ],
  terminals: [
    { typeId: 'economy:market_board', x: 3, y: 2, z: 22 },
    { typeId: 'economy:wealth_board', x: 31, y: 2, z: 22 },
    { typeId: 'economy:job_board', x: 4, y: 3, z: 15 }
  ]
};

describe('Bank Access Policy - Zone Classification & Boundaries', () => {
  it('classifies public concourse correctly for visitors walking downstairs at local z >= 14', () => {
    const concoursePoint = { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 };
    assert.equal(classifyBankZone(concoursePoint, STATE, 6), 'public_concourse');

    const boundaryPoint = { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 14 };
    assert.equal(classifyBankZone(boundaryPoint, STATE, 6), 'public_concourse');
  });

  it('classifies restricted staff quarters behind counter for downstairs local z < 14', () => {
    const counterPoint = { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 12 };
    assert.equal(classifyBankZone(counterPoint, STATE, 6), 'staff_quarters');

    const chairPoint = { x: ORIGIN.x + 11, y: ORIGIN.y + 1, z: ORIGIN.z + 11 };
    assert.equal(classifyBankZone(chairPoint, STATE, 6), 'staff_quarters');
  });

  it('classifies restricted upstairs storage at or above staffMinY (origin.y + 6)', () => {
    const storagePoint = { x: ORIGIN.x + 16, y: ORIGIN.y + 6, z: ORIGIN.z + 18 };
    assert.equal(classifyBankZone(storagePoint, STATE, 6), 'staff_storage');

    const roofLevel = { x: ORIGIN.x + 16, y: ORIGIN.y + 20, z: ORIGIN.z + 18 };
    assert.equal(classifyBankZone(roofLevel, STATE, 6), 'staff_storage');
  });

  it('classifies basement vault below origin.y as restricted storage', () => {
    const vaultPoint = { x: ORIGIN.x + 16, y: ORIGIN.y - 3, z: ORIGIN.z + 18 };
    assert.equal(classifyBankZone(vaultPoint, STATE, 6), 'staff_storage');
  });

  it('classifies coordinates outside bank bounds as outside', () => {
    const outsideFar = { x: ORIGIN.x + 100, y: ORIGIN.y + 1, z: ORIGIN.z + 100 };
    assert.equal(classifyBankZone(outsideFar, STATE, 6), 'outside');

    const justOutsideZ = { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: STATE.bounds.min.z - 1 };
    assert.equal(classifyBankZone(justOutsideZ, STATE, 6), 'outside');
  });

  it('safe landing is in public concourse and matches authoritative coordinates', () => {
    const landing = getSafePublicLanding(STATE);
    assert.deepEqual(landing, {
      x: ORIGIN.x + 16.5,
      y: ORIGIN.y + 2,
      z: ORIGIN.z + 15.5
    });
    assert.equal(classifyBankZone(landing, STATE, 6), 'public_concourse');
  });

  it('isInsideExtractionBuffer validates 12-block buffer around bank bounds', () => {
    const insideBuffer = { x: STATE.bounds.min.x - 10, y: ORIGIN.y, z: ORIGIN.z };
    assert.equal(isInsideExtractionBuffer(insideBuffer, STATE, 12), true);

    const outsideBuffer = { x: STATE.bounds.min.x - 15, y: ORIGIN.y, z: ORIGIN.z };
    assert.equal(isInsideExtractionBuffer(outsideBuffer, STATE, 12), false);
  });
});

describe('Bank Access Policy - Fixture Authorization & Rogue Rejection', () => {
  it('authorizes registered wallboards at certified bank coordinates', () => {
    const marketBoard = {
      location: { x: ORIGIN.x + STANDARD_WALLBOARD_OFFSETS.MARKET_BOARD.x, y: ORIGIN.y + 2, z: ORIGIN.z + STANDARD_WALLBOARD_OFFSETS.MARKET_BOARD.z },
      dimension: { id: DIM },
      typeId: 'economy:market_board'
    };
    assert.equal(isAuthorizedWallboard(marketBoard, STATE, LAYOUT), true);

    const wealthBoard = {
      location: { x: ORIGIN.x + STANDARD_WALLBOARD_OFFSETS.WEALTH_BOARD.x, y: ORIGIN.y + 2, z: ORIGIN.z + STANDARD_WALLBOARD_OFFSETS.WEALTH_BOARD.z },
      dimension: { id: DIM },
      typeId: 'economy:wealth_board'
    };
    assert.equal(isAuthorizedWallboard(wealthBoard, STATE, LAYOUT), true);

    const jobBoard = {
      location: { x: ORIGIN.x + STANDARD_WALLBOARD_OFFSETS.JOB_BOARD.x, y: ORIGIN.y + STANDARD_WALLBOARD_OFFSETS.JOB_BOARD.y, z: ORIGIN.z + STANDARD_WALLBOARD_OFFSETS.JOB_BOARD.z },
      dimension: { id: DIM },
      typeId: 'economy:job_board'
    };
    assert.equal(isAuthorizedWallboard(jobBoard, STATE, LAYOUT), true);
  });

  it('rejects tagged rogue wallboard fixtures at unauthorized coordinates and fallback cells', () => {
    const rogueMarketBoard = {
      location: { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 10 },
      dimension: { id: DIM },
      typeId: 'economy:market_board'
    };
    assert.equal(isAuthorizedWallboard(rogueMarketBoard, STATE, LAYOUT), false);
    assert.equal(isAuthorizedBankFixture(rogueMarketBoard, STATE, LAYOUT), false);

    // Adjacent ghost cells (relY=3 or relZ=23) are rejected; single exact registered coordinate required
    const ghostCell1 = {
      location: { x: ORIGIN.x + 2, y: ORIGIN.y + 3, z: ORIGIN.z + 22 },
      dimension: { id: DIM },
      typeId: 'economy:market_board'
    };
    assert.equal(isAuthorizedWallboard(ghostCell1, STATE, LAYOUT), false);

    const ghostCell2 = {
      location: { x: ORIGIN.x + 2, y: ORIGIN.y + 2, z: ORIGIN.z + 23 },
      dimension: { id: DIM },
      typeId: 'economy:market_board'
    };
    assert.equal(isAuthorizedWallboard(ghostCell2, STATE, LAYOUT), false);
  });

  it('fails closed when layout registry is missing or layout has empty terminals', () => {
    const marketBoard = {
      location: { x: ORIGIN.x + 2, y: ORIGIN.y + 2, z: ORIGIN.z + 22 },
      dimension: { id: DIM },
      typeId: 'economy:market_board'
    };
    assert.equal(isAuthorizedWallboard(marketBoard, STATE, undefined), false);
    const emptyLayout = { ...LAYOUT, terminals: [] };
    assert.equal(isAuthorizedWallboard(marketBoard, STATE, emptyLayout), false);
    assert.equal(isAuthorizedBankFixture(marketBoard, STATE, emptyLayout), false);
  });

  it('denies arbitrary terminal types and malicious blocks from bank fixture authorization', () => {
    const layoutWithArbitrary = {
      ...LAYOUT,
      terminals: [
        { typeId: 'minecraft:enchanting_table', x: 29, y: 1, z: 4 },
        { typeId: 'minecraft:crafting_table', x: 5, y: 1, z: 5 },
        { typeId: 'minecraft:tnt', x: 10, y: 1, z: 10 }
      ]
    };
    const enchantBlock = {
      location: { x: ORIGIN.x + 29, y: ORIGIN.y + 1, z: ORIGIN.z + 4 },
      dimension: { id: DIM },
      typeId: 'minecraft:enchanting_table'
    };
    assert.equal(isAuthorizedWallboard(enchantBlock, STATE, layoutWithArbitrary), false);
    assert.equal(isAuthorizedBankFixture(enchantBlock, STATE, layoutWithArbitrary), false);

    const tntBlock = {
      location: { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 10 },
      dimension: { id: DIM },
      typeId: 'minecraft:tnt'
    };
    assert.equal(isAuthorizedBankFixture(tntBlock, STATE, layoutWithArbitrary), false);
  });

  it('normalizes bounded bank fixtures and enforces hard limits and bounds', () => {
    // 20 stalls + 3 boards
    const stalls20 = Array.from({ length: 20 }, (_, i) => ({
      id: `s_${i}`,
      x: 3 + (i % 5) * 2,
      y: 1,
      z: 15 + Math.floor(i / 5) * 2,
      blockType: 'economy:market_stall'
    }));
    const validLayout: BankLayoutConfig = {
      ...LAYOUT,
      layoutVersion: 2,
      shulkers: stalls20,
      terminals: [
        { typeId: 'economy:market_board', x: 3, y: 2, z: 22 },
        { typeId: 'economy:wealth_board', x: 31, y: 2, z: 22 },
        { typeId: 'economy:job_board', x: 4, y: 3, z: 15 },
        { typeId: 'minecraft:enchanting_table', x: 29, y: 1, z: 4 } // should be ignored
      ]
    };

    const norm = normalizeBankFixtures(STATE, validLayout);
    assert.ok(norm);
    assert.equal(norm.fixtures.stalls.length, 20);
    assert.equal(norm.fixtures.boards.length, 3);
    assert.equal(norm.fixtures.boards.every(b => ['economy:market_board', 'economy:wealth_board', 'economy:job_board'].includes(b.typeId)), true);
    assert.ok(norm.fixtureHash.length > 0);

    // Exceeding 20 stalls fails normalization
    const stalls40 = Array.from({length:40},(_,i)=>({id:`s_${i}`,x:1+i%20,y:1,z:1+Math.floor(i/20),blockType:'economy:market_stall'}));
    assert.equal(normalizeBankFixtures(STATE,{...validLayout,shulkers:stalls40})!.fixtures.stalls.length,40);
    assert.equal(normalizeBankFixtures(STATE,{...validLayout,shulkers:[...stalls40,{id:'extra',x:25,y:1,z:25,blockType:'economy:market_stall'}]}),undefined);

    // Duplicate stalls coords fails normalization
    const duplicateStalls = [...stalls20.slice(0, 19), { ...stalls20[0], id: 'dupe' }];
    assert.equal(normalizeBankFixtures(STATE, { ...validLayout, shulkers: duplicateStalls }), undefined);

    // Out of bounds stall fails normalization
    const oobStalls = [{ id: 'oob', x: 200, y: 1, z: 200, blockType: 'economy:market_stall' }];
    assert.equal(normalizeBankFixtures(STATE, { ...validLayout, shulkers: oobStalls }), undefined);

    // Invalid stall type in v2 fails normalization
    const wrongTypeStalls = [{ id: 'wrong', x: 3, y: 1, z: 15, blockType: 'minecraft:stone' }];
    assert.equal(normalizeBankFixtures(STATE, { ...validLayout, shulkers: wrongTypeStalls }), undefined);
  });

  it('authorizes registered stalls and rejects unregistered stall coordinates or wrong block types', () => {
    const regStall = {
      location: { x: ORIGIN.x + 3, y: ORIGIN.y + 1, z: ORIGIN.z + 15 },
      dimension: { id: DIM },
      typeId: 'economy:market_stall'
    };
    assert.equal(isAuthorizedStall(regStall, STATE, LAYOUT), true);

    const wrongTypeStall = {
      location: { x: ORIGIN.x + 3, y: ORIGIN.y + 1, z: ORIGIN.z + 15 },
      dimension: { id: DIM },
      typeId: 'minecraft:stone'
    };
    assert.equal(isAuthorizedStall(wrongTypeStall, STATE, LAYOUT), false);

    const tntStall = {
      location: { x: ORIGIN.x + 3, y: ORIGIN.y + 1, z: ORIGIN.z + 15 },
      dimension: { id: DIM },
      typeId: 'minecraft:tnt'
    };
    assert.equal(isAuthorizedStall(tntStall, STATE, LAYOUT), false);

    const fakeStall = {
      location: { x: ORIGIN.x + 9, y: ORIGIN.y + 1, z: ORIGIN.z + 9 },
      dimension: { id: DIM },
      typeId: 'economy:market_stall'
    };
    assert.equal(isAuthorizedStall(fakeStall, STATE, LAYOUT), false);
  });

  it('denies lottery terminal inside bank concourse without gazebo zone policy', () => {
    const terminalInsideBank = {
      location: { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 20 },
      dimension: { id: DIM },
      typeId: 'economy:lottery_terminal'
    };
    // No blanket typeID authorization in bank
    assert.equal(isAuthorizedLotteryTerminal(terminalInsideBank), false);
    assert.equal(isAuthorizedBankFixture(terminalInsideBank, STATE, LAYOUT), false);
  });

  it('authorizes lottery terminal only where owned registered gazebo policy allows', () => {
    const gazeboPolicy = {
      dimension: DIM,
      origin: { x: 500, y: 64, z: 500 },
      bounds: { min: { x: 495, y: 60, z: 495 }, max: { x: 505, y: 70, z: 505 } },
      terminalOffset: { x: 2, y: 1, z: 2 }
    };
    const validGazeboTerminal = {
      location: { x: 502, y: 65, z: 502 },
      dimension: { id: DIM },
      typeId: 'economy:lottery_terminal'
    };
    assert.equal(isAuthorizedLotteryTerminal(validGazeboTerminal, gazeboPolicy), true);

    const rogueGazeboTerminal = {
      location: { x: 504, y: 65, z: 504 },
      dimension: { id: DIM },
      typeId: 'economy:lottery_terminal'
    };
    assert.equal(isAuthorizedLotteryTerminal(rogueGazeboTerminal, gazeboPolicy), false);
  });

  it('authorizes map monument fixtures only where registered monument policy allows', () => {
    const mapPolicy = {
      dimension: DIM,
      origin: { x: 300, y: 64, z: 300 },
      bounds: { min: { x: 295, y: 60, z: 295 }, max: { x: 315, y: 80, z: 315 } }
    };
    for (const validTypeId of ['minecraft:frame', 'minecraft:glow_frame', 'minecraft:cartography_table']) {
      const validBlock = {
        location: { x: 305, y: 66, z: 305 },
        dimension: { id: DIM },
        typeId: validTypeId
      };
      assert.equal(isAuthorizedMapMonumentFixture(validBlock, mapPolicy), true);
      assert.equal(isAuthorizedBankFixture(validBlock, STATE, LAYOUT, undefined, mapPolicy), true);
    }

    // Rogue block outside monument bounds or wrong type
    const oobBlock = {
      location: { x: 350, y: 66, z: 350 },
      dimension: { id: DIM },
      typeId: 'minecraft:frame'
    };
    assert.equal(isAuthorizedMapMonumentFixture(oobBlock, mapPolicy), false);

    const wrongTypeBlock = {
      location: { x: 305, y: 66, z: 305 },
      dimension: { id: DIM },
      typeId: 'minecraft:furnace'
    };
    assert.equal(isAuthorizedMapMonumentFixture(wrongTypeBlock, mapPolicy), false);
  });

  it('authorizes bounty board monument fixtures only where registered bounty policy allows', () => {
    const bountyPolicy = {
      dimension: DIM,
      origin: { x: 400, y: 64, z: 400 },
      bounds: { min: { x: 395, y: 60, z: 395 }, max: { x: 415, y: 80, z: 415 } }
    };
    for (const validTypeId of ['economy:job_board', 'minecraft:lectern', 'minecraft:frame', 'minecraft:glow_frame']) {
      const validBlock = {
        location: { x: 405, y: 66, z: 405 },
        dimension: { id: DIM },
        typeId: validTypeId
      };
      assert.equal(isAuthorizedBountyMonumentFixture(validBlock, bountyPolicy), true);
      assert.equal(isAuthorizedBankFixture(validBlock, STATE, LAYOUT, undefined, undefined, bountyPolicy), true);
    }

    // Rogue block outside bounty bounds or wrong type
    const oobBlock = {
      location: { x: 450, y: 66, z: 450 },
      dimension: { id: DIM },
      typeId: 'economy:job_board'
    };
    assert.equal(isAuthorizedBountyMonumentFixture(oobBlock, bountyPolicy), false);

    const wrongTypeBlock = {
      location: { x: 405, y: 66, z: 405 },
      dimension: { id: DIM },
      typeId: 'minecraft:tnt'
    };
    assert.equal(isAuthorizedBountyMonumentFixture(wrongTypeBlock, bountyPolicy), false);
  });

  it('authorizes registered tellers and rejects rogue / untagged tellers', () => {
    const validTeller = {
      location: { x: ORIGIN.x + 16.5, y: ORIGIN.y + 1.0, z: ORIGIN.z + 12.0 },
      dimension: { id: DIM },
      typeId: 'economy:teller',
      hasTag: (t: string) => t === 'economy:bank',
      isValid: true
    };
    assert.equal(isAuthorizedBankEntity(validTeller, STATE, LAYOUT), true);

    const untaggedTeller = { ...validTeller, hasTag: () => false };
    assert.equal(isAuthorizedBankEntity(untaggedTeller, STATE, LAYOUT), false);

    const farTeller = { ...validTeller, location: { x: ORIGIN.x + 40, y: ORIGIN.y + 1, z: ORIGIN.z + 40 } };
    assert.equal(isAuthorizedBankEntity(farTeller, STATE, LAYOUT), false);

    const rogueEntity = { ...validTeller, typeId: 'minecraft:villager' };
    assert.equal(isAuthorizedBankEntity(rogueEntity, STATE, LAYOUT), false);

    const throwingEntity = {
      get location(): any { throw new Error('Entity location unavailable'); },
      dimension: { id: DIM },
      typeId: 'economy:teller',
      hasTag: () => true,
      isValid: true
    };
    assert.equal(isAuthorizedBankEntity(throwingEntity, STATE, LAYOUT), false);
  });
});

describe('Bank Access Policy - Explosion Filtering & Item Interception', () => {
  it('filterExplosionBlocks denies inside bank blocks while preserving outside blocks', () => {
    const blocks = [
      { x: ORIGIN.x + 5, y: ORIGIN.y + 1, z: ORIGIN.z + 18 }, // inside bank
      { x: ORIGIN.x + 10, y: ORIGIN.y + 5, z: ORIGIN.z + 20 }, // inside bank
      { x: ORIGIN.x - 10, y: ORIGIN.y + 1, z: ORIGIN.z + 18 }, // outside bank
      { x: ORIGIN.x + 50, y: ORIGIN.y + 1, z: ORIGIN.z + 18 }  // outside bank
    ];
    const { inside, outside } = filterExplosionBlocks(STATE, blocks);
    assert.equal(inside.length, 2);
    assert.equal(outside.length, 2);
    assert.deepEqual(outside[0], { x: ORIGIN.x - 10, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
    assert.deepEqual(outside[1], { x: ORIGIN.x + 50, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
  });

  it('classifies movement, destructive, and extraction hazard items correctly', () => {
    for (const item of BANNED_MOVEMENT_ITEMS) {
      assert.equal(isMovementItem(item), true, `Movement item: ${item}`);
    }
    for (const item of BANNED_DESTRUCTIVE_ITEMS) {
      assert.equal(isDestructiveItem(item), true, `Destructive item: ${item}`);
    }
    for (const item of EXTRACTION_HAZARD_ITEMS) {
      assert.equal(isExtractionHazard(item), true, `Extraction hazard: ${item}`);
    }

    assert.equal(isMovementItem('minecraft:diamond'), false);
    assert.equal(isDestructiveItem('minecraft:apple'), false);
    assert.equal(isExtractionHazard('minecraft:quartz_block'), false);
  });
});
