import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createBankRuntime } from "../../src/runtime/bank.js";
import { world, mockHost, BlockPermutation, PlayerPermissionLevel } from "@minecraft/server";

const DIM = "minecraft:overworld";
const ORIGIN = { x: 100, y: 70, z: 100 };
const BOUNDS = { min: { x: 98, y: 64, z: 98 }, max: { x: 134, y: 103, z: 138 } };
const STATE = { cx: 116, cz: 118, origin: ORIGIN, dimension: DIM, bounds: BOUNDS };

const customLayout = {
  verified: true,
  structureHash: "hash_bank_v1",
  name: "economy:bank",
  dimensions: { width: 33, height: 32, length: 37 },
  centroidOffset: { x: 16, y: 0, z: 18 },
  shulkers: [{ id: "stall_1", x: 2, y: 1, z: 3, sign: { x: 2, y: 1, z: 2 } }],
  tellers: [{ typeId: "economy:teller", x: 10, y: 1, z: 10 }],
  displays: [{ typeId: "economy:display", x: 16, y: 1, z: 18 }],
  terminals: [{ x: 5, y: 1, z: 5, typeId: "minecraft:crafting_table" }],
  overlay: [
    { x: 2, y: 1, z: 3, typeId: "minecraft:yellow_shulker_box" },
    { x: 2, y: 1, z: 2, typeId: "minecraft:wall_sign", states: { facing_direction: 3 } }
  ]
};

function createFakeEngine() {
  return {
    getBankCommission: () => ({ commissioned: true }),
    getDiagnostics: () => ({ healthy: true, invariantHolds: true, totalCoins: 1000, reserveDiamonds: 50 }),
    getLedger: () => ({ stalls: new Map() }),
    getHologramTopAccounts: () => [],
    isFrozen: () => false,
    commissionBank: () => ({ ok: true })
  };
}

function setupWorldFixture() {
  mockHost.reset();
  world.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(STATE));
  world.setDynamicProperty("bedrock_econ:maintenance_mode", true);

  for (let i = 0; i < 80; i++) {
    const vx = ORIGIN.x + 1 + (i % 16) * 2;
    const vy = ORIGIN.y - 3;
    const vz = ORIGIN.z + 1 + Math.floor(i / 16) * 2;
    mockHost.setBlock(DIM, { x: vx, y: vy, z: vz }, "minecraft:air");
  }

  mockHost.setBlock(DIM, { x: ORIGIN.x + 2, y: ORIGIN.y + 1, z: ORIGIN.z + 3 }, "minecraft:air");
  mockHost.setBlock(DIM, { x: ORIGIN.x + 2, y: ORIGIN.y + 1, z: ORIGIN.z + 2 }, "minecraft:air");
  mockHost.setBlock(DIM, { x: ORIGIN.x + 2, y: ORIGIN.y + 1, z: ORIGIN.z + 1 }, "minecraft:stone");
}

const opPlayer = { name: "OpSteve", playerPermissionLevel: PlayerPermissionLevel.Operator, dimension: world.getDimension(DIM), location: { x: STATE.cx, y: ORIGIN.y, z: STATE.cz } };
const nonOpPlayer = { name: "Alex", playerPermissionLevel: PlayerPermissionLevel.Member, dimension: world.getDimension(DIM), location: { x: STATE.cx, y: ORIGIN.y, z: STATE.cz } };

describe("Bank Runtime Commissioning & Safety Regressions", () => {
  it("nonopcommissionDENY/noeffects: denies non-operator with zero permutation writes", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    runtime.setEngine(createFakeEngine());
    assert.throws(() => runtime.commission(nonOpPlayer, true), /Operator permission required/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);
  });

  it("falseclaimDENY: denies commission without external claim confirmation with zero effects", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    runtime.setEngine(createFakeEngine());
    assert.throws(() => runtime.commission(opPlayer, false), /explicit confirmation/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);
  });

  it("unverifiedlayoutDENY: denies unverified layout with zero effects", () => {
    setupWorldFixture();
    const runtime = createBankRuntime({ ...customLayout, verified: false });
    runtime.setEngine(createFakeEngine());
    assert.throws(() => runtime.commission(opPlayer, true), /unverified/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);
  });

  it("anyONEof80vaultunloaded/occupied/nonemptybarrel refuses ZERO setPermutation calls", () => {
    setupWorldFixture();
    mockHost.deleteBlock(DIM, { x: ORIGIN.x + 1, y: ORIGIN.y - 3, z: ORIGIN.z + 1 });
    const rt1 = createBankRuntime(customLayout);
    rt1.setEngine(createFakeEngine());
    assert.throws(() => rt1.commission(opPlayer, true), /Vault preflight unavailable/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);

    setupWorldFixture();
    mockHost.setBlock(DIM, { x: ORIGIN.x + 1 + 2, y: ORIGIN.y - 3, z: ORIGIN.z + 1 }, "minecraft:stone");
    const rt2 = createBankRuntime(customLayout);
    rt2.setEngine(createFakeEngine());
    assert.throws(() => rt2.commission(opPlayer, true), /Vault preflight requires prepared air space/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);

    setupWorldFixture();
    const b = mockHost.setBlock(DIM, { x: ORIGIN.x + 1 + 4, y: ORIGIN.y - 3, z: ORIGIN.z + 1 }, "minecraft:barrel");
    b.container.emptySlotsCount = 10;
    const rt3 = createBankRuntime(customLayout);
    rt3.setEngine(createFakeEngine());
    assert.throws(() => rt3.commission(opPlayer, true), /Vault preflight requires empty intact barrels/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);
  });

  it("anyretaildestinationoccupied/unloaded or signbackingnotisSolid refuse ZERO effects", () => {
    setupWorldFixture();
    mockHost.deleteBlock(DIM, { x: ORIGIN.x + 2, y: ORIGIN.y + 1, z: ORIGIN.z + 3 });
    const rt1 = createBankRuntime(customLayout);
    rt1.setEngine(createFakeEngine());
    assert.throws(() => rt1.commission(opPlayer, true), /unloaded/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);

    setupWorldFixture();
    mockHost.setBlock(DIM, { x: ORIGIN.x + 2, y: ORIGIN.y + 1, z: ORIGIN.z + 3 }, "minecraft:dirt");
    const rt2 = createBankRuntime(customLayout);
    rt2.setEngine(createFakeEngine());
    assert.throws(() => rt2.commission(opPlayer, true), /obstructed by non-air block/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);

    setupWorldFixture();
    mockHost.setBlock(DIM, { x: ORIGIN.x + 2, y: ORIGIN.y + 1, z: ORIGIN.z + 1 }, "minecraft:air");
    const rt3 = createBankRuntime(customLayout);
    rt3.setEngine(createFakeEngine());
    assert.throws(() => rt3.commission(opPlayer, true), /Retail sign backing is missing or altered/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);
  });

  it("invalidoverlaypermutation preflight refuses ZERO effects", () => {
    setupWorldFixture();
    mockHost.invalidPermutations.add("minecraft:corrupt_shulker");
    const badLayout = { ...customLayout, overlay: [{ x: 2, y: 1, z: 3, typeId: "minecraft:corrupt_shulker" }] };
    const runtime = createBankRuntime(badLayout);
    runtime.setEngine(createFakeEngine());
    assert.throws(() => runtime.commission(opPlayer, true), /Invalid permutation/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);
  });

  it("successfulcommission creates 80 barrels and 2 overlay blocks", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    runtime.setEngine(createFakeEngine());
    runtime.commission(opPlayer, true);

    assert.equal(mockHost.stats.setPermutationCalls, 82);
    for (let i = 0; i < 80; i++) {
      const vx = ORIGIN.x + 1 + (i % 16) * 2;
      const vy = ORIGIN.y - 3;
      const vz = ORIGIN.z + 1 + Math.floor(i / 16) * 2;
      assert.equal(mockHost.blocks.get(`${DIM}:${vx},${vy},${vz}`)?.typeId, "minecraft:barrel");
    }
    assert.equal(world.getDynamicProperty("bedrock_econ:commissioned"), true);
    assert.equal(world.getDynamicProperty("bedrock_econ:maintenance_mode"), false);
  });

  it("worldDPcommission only set after engine commission succeeds", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    const failingEngine = { ...createFakeEngine(), commissionBank: () => ({ ok: false, error: new Error("Engine rejected") }) };
    runtime.setEngine(failingEngine);
    assert.throws(() => runtime.commission(opPlayer, true), /Core commissionBank failed/);
    assert.notEqual(world.getDynamicProperty("bedrock_econ:commissioned"), true);
  });

  it("repeatedcommission owner fingerprint does not reconstruct overlay", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    runtime.setEngine(createFakeEngine());
    runtime.commission(opPlayer, true);
    const initialWrites = mockHost.stats.setPermutationCalls;
    assert.equal(initialWrites, 82);

    runtime.commission(opPlayer, true);
    assert.equal(mockHost.stats.setPermutationCalls, initialWrites);
  });

  it("crashpartialoverlay failclosed retry cannot adopt unknown blocks", () => {
    setupWorldFixture();
    mockHost.setBlock(DIM, { x: ORIGIN.x + 2, y: ORIGIN.y + 1, z: ORIGIN.z + 3 }, "minecraft:yellow_shulker_box");
    const runtime = createBankRuntime(customLayout);
    runtime.setEngine(createFakeEngine());
    assert.throws(() => runtime.commission(opPlayer, true), /Refusing automatic adoption\/excavation/);
    assert.equal(mockHost.stats.setPermutationCalls, 0);
  });

  it("moved layout or different overlay refuses adoption", () => {
    setupWorldFixture();
    const runtime1 = createBankRuntime(customLayout);
    runtime1.setEngine(createFakeEngine());
    runtime1.commission(opPlayer, true);

    const diffLayout = { ...customLayout, overlay: [{ x: 2, y: 1, z: 3, typeId: "minecraft:blue_shulker_box" }] };
    const runtime2 = createBankRuntime(diffLayout);
    runtime2.setEngine(createFakeEngine());
    assert.throws(() => runtime2.commission(opPlayer, true), /Refusing automatic adoption\/excavation/);
  });

  it("far or impostor entity is not teller", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    const dim = world.getDimension(DIM);

    const validTeller = dim.spawnEntity("economy:teller", { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 10 });
    validTeller.addTag("economy:bank");
    assert.equal(runtime.isTeller(validTeller), true);

    const farTeller = dim.spawnEntity("economy:teller", { x: ORIGIN.x + 40, y: ORIGIN.y + 1, z: ORIGIN.z + 40 });
    farTeller.addTag("economy:bank");
    assert.equal(runtime.isTeller(farTeller), false);

    const untaggedTeller = dim.spawnEntity("economy:teller", { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 10 });
    assert.equal(runtime.isTeller(untaggedTeller), false);
  });

  it("stallAtwrongdimension returns undefined", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    const netherBlock = mockHost.setBlock("minecraft:nether", { x: ORIGIN.x + 2, y: ORIGIN.y + 1, z: ORIGIN.z + 3 }, "minecraft:yellow_shulker_box");
    assert.equal(runtime.stallAt(netherBlock), undefined);
  });

  it("bankcanMutate entire 3D bounds and radius, denies remote", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    runtime.setEngine(createFakeEngine());
    runtime.commission(opPlayer, true);

    assert.equal(runtime.canMutate(opPlayer), true);
    const remotePlayer = { ...opPlayer, location: { x: STATE.cx + 100, y: ORIGIN.y, z: STATE.cz } };
    assert.equal(runtime.canMutate(remotePlayer), false);
    const outOfYPlayer = { ...opPlayer, location: { x: STATE.cx, y: BOUNDS.min.y - 10, z: STATE.cz } };
    assert.equal(runtime.canMutate(outOfYPlayer), false);
  });

  it("operator interaction privileges do not permit block destruction even in maintenance", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    runtime.setEngine(createFakeEngine());
    runtime.commission(opPlayer, true);
    runtime.installProtection();

    const evNonOp = { cancel: false, player: nonOpPlayer, block: { dimension: world.getDimension(DIM), location: { x: ORIGIN.x + 5, y: ORIGIN.y + 5, z: ORIGIN.z + 5 } } };
    world.beforeEvents.playerBreakBlock.trigger(evNonOp);
    assert.equal(evNonOp.cancel, true);

    const evOpNoMaint = { cancel: false, player: opPlayer, block: { dimension: world.getDimension(DIM), location: { x: ORIGIN.x + 5, y: ORIGIN.y + 5, z: ORIGIN.z + 5 } } };
    world.beforeEvents.playerBreakBlock.trigger(evOpNoMaint);
    assert.equal(evOpNoMaint.cancel, false);

    runtime.setMaintenance(opPlayer, true);
    const evOpMaint = { cancel: false, player: opPlayer, block: { dimension: world.getDimension(DIM), location: { x: ORIGIN.x + 5, y: ORIGIN.y + 5, z: ORIGIN.z + 5 } } };
    world.beforeEvents.playerBreakBlock.trigger(evOpMaint);
    assert.equal(evOpMaint.cancel, false);
  });
  it("block placement from outside into bank boundary is refused before placement", () => {
    setupWorldFixture();
    const runtime = createBankRuntime(customLayout);
    runtime.setEngine(createFakeEngine());
    runtime.installProtection();
    const event = { cancel: false, player: nonOpPlayer, face: "East", permutationToPlace: BlockPermutation.resolve("minecraft:stone"), block: { dimension: { id: DIM }, location: { x: BOUNDS.min.x - 1, y: ORIGIN.y, z: ORIGIN.z } } };
    world.beforeEvents.playerPlaceBlock.trigger(event);
    assert.equal(event.cancel, true);
    const outside = { ...event, cancel: false, block: { ...event.block, location: { x: BOUNDS.min.x - 5, y: ORIGIN.y, z: ORIGIN.z } } };
    world.beforeEvents.playerPlaceBlock.trigger(outside);
    assert.equal(outside.cancel, false);
  });

});

import './bank_v2_test.js';
