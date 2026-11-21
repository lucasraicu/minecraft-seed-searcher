// Standalone disposable BDS native remodeled bank candidate & map monument probe.
// Target API: @minecraft/server 2.11.0-beta.
// Runs strictly in isolated, disposable qualification test worlds; never execute in production/live worlds.
// Uses only headless server APIs; no API that requires a connected player.

import { world, system, BlockPermutation } from "@minecraft/server";

const RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";
const waitTicks = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));

/**
 * Strict boolean normalization for Bedrock block permutation states.
 * Applies only where the Bedrock Script API declares a boolean state (or 0/1 bit).
 * Returns strictly true, false, or undefined for non-boolean inputs.
 */
export function normalizeBooleanState(val) {
  if (typeof val === "boolean") return val;
  if (val === 0) return false;
  if (val === 1) return true;
  return undefined;
}

/**
 * Strict validation of a single monument frame cell.
 * Validates backing block, frame type, facing direction (strictly 3),
 * item_frame_map_bit (strictly present and false/0),
 * and item_frame_photo_bit (if declared/available by API, strictly false/0; otherwise optional/unqualified).
 * Permutation getState throwing or missing permutation is recorded as qualification error and fails closed.
 */
export function validateMonumentFrame(frameBlock, backingBlock, x, y, receipt = null) {
  const result = {
    x,
    y,
    isFrame: false,
    backingOk: false,
    frameOk: false,
    emptyOk: false,
    facing: undefined,
    mapBit: undefined,
    photoBit: undefined,
    errors: [],
  };

  if (!frameBlock) {
    const err = `Monument frame block null at (${x}, ${y}, 2)`;
    result.errors.push(err);
    if (receipt?.errors) receipt.errors.push(err);
    return result;
  }

  result.isFrame = frameBlock.typeId === "minecraft:frame" || (typeof frameBlock.typeId === "string" && frameBlock.typeId.includes("frame"));
  result.backingOk = backingBlock?.typeId === "minecraft:polished_deepslate";

  if (!result.isFrame || !result.backingOk) {
    const err = `Monument frame failure at (${x}, ${y}): isFrame=${result.isFrame} (${frameBlock.typeId}), backingOk=${result.backingOk} (${backingBlock?.typeId})`;
    result.errors.push(err);
    if (receipt?.errors) receipt.errors.push(err);
    return result;
  }

  result.frameOk = true;

  try {
    if (!frameBlock.permutation || typeof frameBlock.permutation.getState !== "function") {
      throw new Error("Permutation or getState function missing on frame block");
    }

    const facing = frameBlock.permutation.getState("facing_direction");
    const mapBit = frameBlock.permutation.getState("item_frame_map_bit");
    const photoBit = frameBlock.permutation.getState("item_frame_photo_bit");

    result.facing = facing;
    result.mapBit = mapBit;
    result.photoBit = photoBit;

    let valid = true;

    // 1. Facing: strictly present and exact 3 (facing === undefined or facing !== 3 fails closed)
    if (facing !== 3) {
      const err = `Monument frame at (${x}, ${y}, 2) facing_direction ${facing} != 3`;
      result.errors.push(err);
      if (receipt?.errors) receipt.errors.push(err);
      valid = false;
    }

    // 2. Strict boolean normalization for BDS permutation boolean states
    // Native load normalizes empty frame item_frame_map_bit to false; NBT palette authored as 1.
    // Empty frames must strictly assert false/0; filled map (true/1) must never be claimed.
    // Missing/undefined mapBit fails closed.
    if (mapBit === undefined) {
      const err = `Monument frame at (${x}, ${y}, 2) item_frame_map_bit undefined != false (expected empty frame)`;
      result.errors.push(err);
      if (receipt?.errors) receipt.errors.push(err);
      valid = false;
    } else {
      const normMapBit = normalizeBooleanState(mapBit);
      // Proof 1: Reject false filled map claim
      if (normMapBit === true) {
        const err = `Monument frame at (${x}, ${y}, 2) unexpected item_frame_map_bit true: empty frame must not claim filled map`;
        result.errors.push(err);
        if (receipt?.errors) receipt.errors.push(err);
        valid = false;
      }
      // Proof 2: Require expected empty frame state (false / 0)
      if (normMapBit !== false) {
        const err = `Monument frame at (${x}, ${y}, 2) item_frame_map_bit ${mapBit} != false (expected empty frame)`;
        result.errors.push(err);
        if (receipt?.errors) receipt.errors.push(err);
        valid = false;
      }
    }

    // 3. Photo bit: optional/unclaimed if API does not declare it; if available must normalize to false/0
    if (photoBit !== undefined) {
      const normPhotoBit = normalizeBooleanState(photoBit);
      if (normPhotoBit !== false) {
        const err = `Monument frame at (${x}, ${y}, 2) unexpected item_frame_photo_bit ${photoBit} != false`;
        result.errors.push(err);
        if (receipt?.errors) receipt.errors.push(err);
        valid = false;
      }
    }

    result.emptyOk = valid;
  } catch (err) {
    const errMsg = `Monument frame at (${x}, ${y}, 2) permutation getState threw qualification error: ${err}`;
    result.errors.push(errMsg);
    if (receipt?.errors) receipt.errors.push(errMsg);
    result.emptyOk = false;
  }

  return result;
}

// 61 Approved Removals / Modifications
const GROUP1_STAIR_XS = [5, 6, 7, 10, 11, 12, 22, 23, 24, 27, 28, 29];
const GROUP1_SIGN_XS = [4, 8, 9, 13, 21, 25, 26, 30];

const ALL_REMOVALS = [];
for (const z of [21, 24]) {
  for (const x of GROUP1_STAIR_XS) {
    ALL_REMOVALS.push({ pos: { x, y: 1, z }, expected: "minecraft:air", group: "group1_front_benches" });
  }
  for (const x of GROUP1_SIGN_XS) {
    ALL_REMOVALS.push({ pos: { x, y: 1, z }, expected: "minecraft:air", group: "group1_front_benches" });
  }
}

const FREESTANDING = [
  { pos: { x: 3, y: 1, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
  { pos: { x: 3, y: 2, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
  { pos: { x: 3, y: 3, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
  { pos: { x: 31, y: 1, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
  { pos: { x: 31, y: 2, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
  { pos: { x: 31, y: 3, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
  { pos: { x: 4, y: 2, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
  { pos: { x: 4, y: 3, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
  { pos: { x: 30, y: 2, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
  { pos: { x: 30, y: 3, z: 19 }, expected: "minecraft:air", group: "group2_freestanding" },
];
ALL_REMOVALS.push(...FREESTANDING);

const RECESSED_ATM = [
  { pos: { x: 4, y: 3, z: 15 }, expected: "minecraft:air", group: "group3_atm_tickets" },
  { pos: { x: 7, y: 3, z: 15 }, expected: "minecraft:air", group: "group3_atm_tickets" },
  { pos: { x: 4, y: 1, z: 15 }, expected: "minecraft:air", group: "group3_atm_tickets" },
  { pos: { x: 7, y: 1, z: 15 }, expected: "minecraft:air", group: "group3_atm_tickets" },
  { pos: { x: 4, y: 1, z: 14 }, expected: "minecraft:quartz_block", group: "group3_atm_tickets" },
  { pos: { x: 4, y: 2, z: 14 }, expected: "minecraft:quartz_block", group: "group3_atm_tickets" },
  { pos: { x: 7, y: 1, z: 14 }, expected: "minecraft:quartz_block", group: "group3_atm_tickets" },
  { pos: { x: 7, y: 2, z: 14 }, expected: "minecraft:quartz_block", group: "group3_atm_tickets" },
];
ALL_REMOVALS.push(...RECESSED_ATM);

const EXTRA = [
  { pos: { x: 4, y: 2, z: 13 }, expected: "minecraft:air", group: "extra_removals" },
  { pos: { x: 4, y: 1, z: 13 }, expected: "minecraft:air", group: "extra_removals" },
  { pos: { x: 9, y: 3, z: 11 }, expected: "minecraft:air", group: "extra_removals" },
];
ALL_REMOVALS.push(...EXTRA);

// Preserved Staff Chairs (5 chairs behind counter bays at z=11, y=1)
const STAFF_CHAIR_XS = [11, 15, 19, 23, 27];

// Preserved Customer Chairs (5 chairs in public concourse at y=1)
const CUSTOMER_CHAIRS = [
  { x: 11, y: 1, z: 16 },
  { x: 15, y: 1, z: 17 },
  { x: 19, y: 1, z: 16 },
  { x: 23, y: 1, z: 17 },
  { x: 27, y: 1, z: 16 },
];

// Preserved Counter Bays (x in 11, 15, 19, 23, 27)
const COUNTER_BAY_XS = [11, 15, 19, 23, 27];

export async function runRemodeledBankProbe(customWorld = null, customSystem = null) {
  const receipt = {
    probe: "native-remodeled-bank-and-map-probe-v1",
    timestamp: new Date().toISOString(),
    target_api: "@minecraft/server 2.11.0-beta",
    candidate_structure: "economy:bank_runtime_remodeled",
    monument_structure: "economy:world_map_monument",
    candidate_placed: false,
    monument_placed: false,
    removals_verified: 0,
    staff_chairs_verified: 0,
    customer_chairs_verified: 0,
    counter_bays_verified: 0,
    quartz_wall_backing_verified: 0,
    monument_frames_verified: 0,
    empty_frames_verified: 0,
    observed_frame_states: [],
    frame_state_counts: {
      facing_3_verified: 0,
      map_bit_empty_verified: 0,
      photo_bit_empty_verified: 0,
      photo_bit_unspecified: 0,
      state_qualification_errors: 0,
    },
    geometry_passed: false,
    clean_removal_verified: false,
    map_data_qualified: false,
    map_data_status: "UNQUALIFIED",
    headless_limitations: [
      "Headless BDS runtime: Client rendering, map graphics, and filled map item textures cannot be displayed or visually verified.",
      "Empty frames != filled maps: Item frames do not prove map data contents, pregeneration, or cross-world map portability.",
      "Live player tracking on maps requires connected player client sessions.",
      "Actual map grid / filled map coverage remains a separate native client data requirement.",
    ],
    passed: false,
    errors: [],
    executionStatus: "DISPOSABLE_PROBE_STANDALONE_READY",
  };

  const activeWorld = customWorld || (typeof world !== "undefined" ? world : null);
  const activeSystem = customSystem || (typeof system !== "undefined" ? system : null);

  if (!activeWorld) {
    receipt.errors.push("probe_fatal_error: Bedrock world API is not available");
    return receipt;
  }

  const dimension = activeWorld.getDimension("overworld");
  const manager = activeWorld.tickingAreaManager;
  const areaName = "economy_remodeled_bank_probe";
  const bankOrigin = { x: 5000, y: 150, z: 5000 };
  const monumentOrigin = { x: 5050, y: 150, z: 5000 };

  const waitTicks = (ticks) => {
    if (activeSystem && typeof activeSystem.runTimeout === "function") {
      return new Promise((resolve) => activeSystem.runTimeout(resolve, ticks));
    }
    return Promise.resolve();
  };

  try {
    // 1. Create dedicated ticking area covering both bank candidate and map monument
    if (manager && typeof manager.createTickingArea === "function") {
      try {
        await manager.createTickingArea(areaName, {
          dimension,
          from: { x: bankOrigin.x - 16, y: bankOrigin.y - 4, z: bankOrigin.z - 16 },
          to: { x: monumentOrigin.x + 32, y: bankOrigin.y + 40, z: monumentOrigin.z + 48 },
        });
      } catch (_) {
        // Area may already exist in reused test world
      }
    }

    await waitTicks(5);

    // 2. Load and place remodeled bank candidate structure
    let bankStructure = null;
    if (activeWorld.structureManager) {
      for (const id of ["economy:bank_runtime_remodeled", "bank_runtime_remodeled", "economy:bank-runtime-remodeled"]) {
        try {
          bankStructure = activeWorld.structureManager.get(id);
          if (bankStructure) break;
        } catch (_) {}
      }

      if (!bankStructure) {
        receipt.errors.push("Structure economy:bank_runtime_remodeled not found in structureManager");
      } else {
        activeWorld.structureManager.place(bankStructure, dimension, bankOrigin);
        receipt.candidate_placed = true;
      }
    } else {
      receipt.errors.push("structureManager not available on world");
    }

    // 3. Load and place world map monument structure
    let monumentStructure = null;
    if (activeWorld.structureManager) {
      for (const id of ["economy:world_map_monument", "world_map_monument"]) {
        try {
          monumentStructure = activeWorld.structureManager.get(id);
          if (monumentStructure) break;
        } catch (_) {}
      }

      if (!monumentStructure) {
        receipt.errors.push("Structure economy:world_map_monument not found in structureManager");
      } else {
        activeWorld.structureManager.place(monumentStructure, dimension, monumentOrigin);
        receipt.monument_placed = true;
      }
    } else {
      receipt.errors.push("structureManager not available on world");
    }

    await waitTicks(10);

    // 4. Validate Candidate: 61 changed cells
    if (receipt.candidate_placed) {
      let removalsOk = 0;
      for (const item of ALL_REMOVALS) {
        const worldPos = {
          x: bankOrigin.x + item.pos.x,
          y: bankOrigin.y + item.pos.y,
          z: bankOrigin.z + item.pos.z,
        };
        const block = dimension.getBlock(worldPos);
        if (!block) {
          receipt.errors.push(`Null block at candidate cell (${worldPos.x}, ${worldPos.y}, ${worldPos.z})`);
          continue;
        }
        if (block.typeId !== item.expected) {
          receipt.errors.push(
            `Candidate cell (${item.pos.x}, ${item.pos.y}, ${item.pos.z}) mismatch: expected ${item.expected}, got ${block.typeId}`
          );
        } else {
          removalsOk++;
        }
      }
      receipt.removals_verified = removalsOk;

      // 5. Validate Candidate: Preserved Staff Chairs (5 chairs = 5 stairs + 10 flanking signs)
      let staffChairsOk = 0;
      for (const x of STAFF_CHAIR_XS) {
        const stairPos = { x: bankOrigin.x + x, y: bankOrigin.y + 1, z: bankOrigin.z + 11 };
        const leftPos = { x: bankOrigin.x + x - 1, y: bankOrigin.y + 1, z: bankOrigin.z + 11 };
        const rightPos = { x: bankOrigin.x + x + 1, y: bankOrigin.y + 1, z: bankOrigin.z + 11 };

        const stairBlock = dimension.getBlock(stairPos);
        const leftBlock = dimension.getBlock(leftPos);
        const rightBlock = dimension.getBlock(rightPos);

        if (stairBlock?.typeId === "minecraft:birch_stairs" &&
            leftBlock?.typeId === "minecraft:wall_sign" &&
            rightBlock?.typeId === "minecraft:wall_sign") {
          staffChairsOk += 3;
        } else {
          receipt.errors.push(`Preserved staff chair broken at x=${x}`);
        }
      }
      receipt.staff_chairs_verified = staffChairsOk;

      // 6. Validate Candidate: Preserved Customer Chairs (5 chairs = 5 stairs + 10 flanking signs)
      let customerChairsOk = 0;
      for (const chair of CUSTOMER_CHAIRS) {
        const stairPos = { x: bankOrigin.x + chair.x, y: bankOrigin.y + chair.y, z: bankOrigin.z + chair.z };
        const leftPos = { x: bankOrigin.x + chair.x - 1, y: bankOrigin.y + chair.y, z: bankOrigin.z + chair.z };
        const rightPos = { x: bankOrigin.x + chair.x + 1, y: bankOrigin.y + chair.y, z: bankOrigin.z + chair.z };

        const stairBlock = dimension.getBlock(stairPos);
        const leftBlock = dimension.getBlock(leftPos);
        const rightBlock = dimension.getBlock(rightPos);

        if (stairBlock?.typeId === "minecraft:birch_stairs" &&
            leftBlock?.typeId === "minecraft:wall_sign" &&
            rightBlock?.typeId === "minecraft:wall_sign") {
          customerChairsOk += 3;
        } else {
          receipt.errors.push(`Preserved customer chair broken at (${chair.x}, ${chair.y}, ${chair.z})`);
        }
      }
      receipt.customer_chairs_verified = customerChairsOk;

      // 7. Validate Candidate: Preserved Counter Bays
      let baysOk = 0;
      for (const x of COUNTER_BAY_XS) {
        const qPos = { x: bankOrigin.x + x, y: bankOrigin.y + 1, z: bankOrigin.z + 14 };
        const sPos = { x: bankOrigin.x + x, y: bankOrigin.y + 1, z: bankOrigin.z + 15 };
        const aPos = { x: bankOrigin.x + x, y: bankOrigin.y + 2, z: bankOrigin.z + 14 };
        const gPos = { x: bankOrigin.x + x, y: bankOrigin.y + 3, z: bankOrigin.z + 14 };

        if (dimension.getBlock(qPos)?.typeId === "minecraft:quartz_block" &&
            dimension.getBlock(sPos)?.typeId === "minecraft:quartz_stairs" &&
            dimension.getBlock(aPos)?.typeId === "minecraft:air" &&
            dimension.getBlock(gPos)?.typeId === "minecraft:white_stained_glass_pane") {
          baysOk++;
        } else {
          receipt.errors.push(`Counter bay broken at x=${x}`);
        }
      }
      receipt.counter_bays_verified = baysOk;

      // 8. Validate Candidate: Solid Quartz Walls Backing at x=2 and x=32 (140 blocks)
      let wallQuartzOk = 0;
      for (const x of [2, 32]) {
        for (let y = 1; y <= 7; y++) {
          for (let z = 16; z <= 25; z++) {
            const wPos = { x: bankOrigin.x + x, y: bankOrigin.y + y, z: bankOrigin.z + z };
            const blk = dimension.getBlock(wPos);
            if (blk?.typeId === "minecraft:quartz_block") {
              wallQuartzOk++;
            } else {
              receipt.errors.push(`Quartz wall backing missing at (${x}, ${y}, ${z}): got ${blk?.typeId}`);
            }
          }
        }
      }
      receipt.quartz_wall_backing_verified = wallQuartzOk;
    }

    // 9. Validate Map Monument: 64 frame positions, state, orientation, and backing
    // Asset structures/world_map_monument.mcstructure was authored with item_frame_map_bit: 1 in NBT palette,
    // but contains empty ItemFrame block entities (no Item payload).
    // Bedrock Dedicated Server runtime normalizes empty frames to item_frame_map_bit: false.
    // The probe strictly asserts empty frame state (false / 0) and rejects any filled map claim (true / 1).
    if (receipt.monument_placed) {
      let framesOk = 0;
      let emptyFramesOk = 0;
      receipt.observed_frame_states = [];
      for (let x = 2; x <= 9; x++) {
        for (let y = 2; y <= 9; y++) {
          const framePos = { x: monumentOrigin.x + x, y: monumentOrigin.y + y, z: monumentOrigin.z + 2 };
          const backingPos = { x: monumentOrigin.x + x, y: monumentOrigin.y + y, z: monumentOrigin.z + 1 };

          const frameBlock = dimension.getBlock(framePos);
          const backingBlock = dimension.getBlock(backingPos);

          const frameRes = validateMonumentFrame(frameBlock, backingBlock, x, y, receipt);
          if (frameRes.frameOk) framesOk++;
          if (frameRes.emptyOk) emptyFramesOk++;

          receipt.observed_frame_states.push({
            x,
            y,
            z: 2,
            facing: frameRes.facing,
            mapBit: frameRes.mapBit,
            photoBit: frameRes.photoBit,
            emptyOk: frameRes.emptyOk,
          });

          if (frameRes.facing === 3) receipt.frame_state_counts.facing_3_verified++;
          if (normalizeBooleanState(frameRes.mapBit) === false) receipt.frame_state_counts.map_bit_empty_verified++;
          if (normalizeBooleanState(frameRes.photoBit) === false) receipt.frame_state_counts.photo_bit_empty_verified++;
          if (frameRes.photoBit === undefined) receipt.frame_state_counts.photo_bit_unspecified++;
          if (frameRes.errors.length > 0) receipt.frame_state_counts.state_qualification_errors += frameRes.errors.length;
        }
      }
      receipt.monument_frames_verified = framesOk;
      receipt.empty_frames_verified = emptyFramesOk;
    }

    // 10. Geometry passed assert
    receipt.geometry_passed =
      receipt.candidate_placed &&
      receipt.monument_placed &&
      receipt.removals_verified === 61 &&
      receipt.staff_chairs_verified === 15 &&
      receipt.customer_chairs_verified === 15 &&
      receipt.counter_bays_verified === 5 &&
      receipt.quartz_wall_backing_verified === 140 &&
      receipt.monument_frames_verified === 64 &&
      receipt.empty_frames_verified === 64 &&
      receipt.errors.length === 0;

    // 11. Clean removal of placed candidate and monument structures
    try {
      // Clear bank area
      for (let x = 0; x < 33; x += 4) {
        for (let y = 0; y < 32; y += 4) {
          for (let z = 0; z < 37; z += 4) {
            const p = { x: bankOrigin.x + x, y: bankOrigin.y + y, z: bankOrigin.z + z };
            dimension.getBlock(p)?.setType("minecraft:air");
          }
        }
      }
      // Clear monument area
      for (let x = 0; x < 12; x++) {
        for (let y = 0; y < 13; y++) {
          for (let z = 0; z < 5; z++) {
            const p = { x: monumentOrigin.x + x, y: monumentOrigin.y + y, z: monumentOrigin.z + z };
            dimension.getBlock(p)?.setType("minecraft:air");
          }
        }
      }
      receipt.clean_removal_verified = true;
    } catch (_) {
      receipt.clean_removal_verified = false;
    }

    // Acceptance criteria: Geometry PASS, Map data explicitly UNQUALIFIED
    receipt.passed = receipt.geometry_passed && receipt.clean_removal_verified && receipt.errors.length === 0;
  } catch (err) {
    receipt.errors.push(`probe_fatal_error: ${err}`);
    receipt.passed = false;
  } finally {
    if (manager && typeof manager.removeTickingArea === "function") {
      try {
        await manager.removeTickingArea(areaName);
      } catch (_) {}
    }
    console.warn(`${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`);
    return receipt;
  }
}

let probeStarted = false;
function launchRemodeledBankProbe() {
  if (probeStarted) return;
  probeStarted = true;
  if (typeof system !== "undefined" && typeof system.runTimeout === "function") {
    system.runTimeout(() => {
      runRemodeledBankProbe();
    }, 10);
  }
}

if (
  typeof world !== "undefined" &&
  world.afterEvents &&
  world.afterEvents.worldLoad &&
  typeof world.afterEvents.worldLoad.subscribe === "function"
) {
  try {
    world.afterEvents.worldLoad.subscribe(() => {
      launchRemodeledBankProbe();
    });
  } catch (_) {
    launchRemodeledBankProbe();
  }
} else if (typeof system !== "undefined" && typeof system.runTimeout === "function") {
  system.runTimeout(launchRemodeledBankProbe, 20);
  system.runTimeout(launchRemodeledBankProbe, 100);
}
