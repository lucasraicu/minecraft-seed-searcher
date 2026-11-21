// Standalone disposable BDS native wallboard and lottery terminal fixture probe.
// Target API: @minecraft/server 2.11.0-beta.
// Runs strictly in isolated, disposable qualification test worlds; never execute in production/live worlds.
// Uses only headless server APIs; no API that requires a connected player.

import { world, system, BlockPermutation } from "@minecraft/server";

const RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";
const waitTicks = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));

const BOARD_IDS = [
  "economy:market_board",
  "economy:wealth_board",
  "economy:job_board",
];

const TERMINAL_ID = "economy:lottery_terminal";

const ALL_FIXTURE_IDS = [
  "economy:market_board",
  "economy:wealth_board",
  "economy:job_board",
  "economy:lottery_terminal",
];

const CARDINAL_DIRECTIONS = ["north", "south", "east", "west"];

async function runBoardFixtureProbe() {
  const receipt = {
    probe: "native-board-fixture-probe-v1",
    timestamp: new Date().toISOString(),
    target_api: "@minecraft/server 2.11.0-beta",
    registered_blocks_verified: false,
    resolutions: {},
    placements: [],
    all_placements_verified: false,
    all_readbacks_verified: false,
    clean_removal_verified: false,
    headless_limitations: [
      "Headless BDS runtime: Client rendering, resource pack block models, and textures cannot be displayed or visually verified.",
      "Raycasting and crosshair targeting require an attached client and camera view vector; not verifiable headless.",
      "Block collision and selection boxes are defined in block JSON but cannot be raycast or interactively queried via server Script API in headless BDS.",
    ],
    passed: false,
    errors: [],
    executionStatus: "DISPOSABLE_PROBE_STANDALONE_READY",
  };

  const dimension = world.getDimension("overworld");
  const manager = world.tickingAreaManager;
  const areaName = "economy_board_fixture_probe";
  const baseOrigin = { x: 5200, y: 150, z: 5200 };

  try {
    // 1. Create dedicated ticking area for isolated scratch fixture verification
    try {
      await manager.createTickingArea(areaName, {
        dimension,
        from: { x: baseOrigin.x - 8, y: baseOrigin.y - 4, z: baseOrigin.z - 8 },
        to: { x: baseOrigin.x + 32, y: baseOrigin.y + 16, z: baseOrigin.z + 32 },
      });
    } catch (_) {
      // Area may already exist in reused test world
    }

    await waitTicks(5);

    // 2. Verify registered BlockPermutation.resolve for all 4 custom block fixture IDs
    for (const id of ALL_FIXTURE_IDS) {
      try {
        const perm = BlockPermutation.resolve(id);
        if (!perm) {
          receipt.errors.push(`BlockPermutation.resolve returned null/undefined for ${id}`);
        } else {
          receipt.resolutions[id] = {
            resolved: true,
            typeId: perm.type?.id || id,
          };
        }
      } catch (resErr) {
        receipt.errors.push(`BlockPermutation.resolve failed for ${id}: ${resErr}`);
      }
    }
    receipt.registered_blocks_verified =
      ALL_FIXTURE_IDS.every((id) => receipt.resolutions[id]?.resolved === true) &&
      receipt.errors.length === 0;

    // 3. Prepare placement test matrix: 3 boards x 4 cardinal states + 1 lottery terminal (13 fixtures total)
    const testPlacements = [];
    let offsetZ = 0;
    for (const boardId of BOARD_IDS) {
      let offsetX = 0;
      for (const dir of CARDINAL_DIRECTIONS) {
        testPlacements.push({
          kind: "board",
          id: boardId,
          direction: dir,
          pos: { x: baseOrigin.x + offsetX, y: baseOrigin.y, z: baseOrigin.z + offsetZ },
        });
        offsetX += 2;
      }
      offsetZ += 2;
    }
    testPlacements.push({
      kind: "terminal",
      id: TERMINAL_ID,
      pos: { x: baseOrigin.x, y: baseOrigin.y, z: baseOrigin.z + offsetZ },
    });

    // 4. Set support floor underneath and clear fixture placement cells
    for (const fixture of testPlacements) {
      dimension.getBlock({ x: fixture.pos.x, y: fixture.pos.y - 1, z: fixture.pos.z }).setType("minecraft:quartz_block");
      dimension.getBlock(fixture.pos).setType("minecraft:air");
      dimension.getBlock({ x: fixture.pos.x, y: fixture.pos.y + 1, z: fixture.pos.z }).setType("minecraft:air");
    }
    await waitTicks(3);

    // 5. Place all fixtures with resolved permutations
    for (const fixture of testPlacements) {
      const spot = dimension.getBlock(fixture.pos);
      let perm;
      if (fixture.kind === "board") {
        perm = BlockPermutation.resolve(fixture.id, {
          "minecraft:cardinal_direction": fixture.direction,
        });
      } else {
        perm = BlockPermutation.resolve(fixture.id);
      }
      spot.setPermutation(perm);
    }
    await waitTicks(4);

    // 6. Read back and verify placed block state and permutation invariants
    let allPlacementsOk = true;
    let allReadbacksOk = true;

    for (const fixture of testPlacements) {
      const block = dimension.getBlock(fixture.pos);
      const record = {
        id: fixture.id,
        kind: fixture.kind,
        pos: fixture.pos,
        placed: false,
        readback_typeId_match: false,
        readback_state_match: fixture.kind === "terminal" ? true : false,
      };

      if (!block) {
        allPlacementsOk = false;
        allReadbacksOk = false;
        receipt.errors.push(`Block at ${JSON.stringify(fixture.pos)} was null/unloaded`);
      } else {
        record.placed = block.typeId === fixture.id;
        if (!record.placed) {
          allPlacementsOk = false;
          receipt.errors.push(`Placed block typeId mismatch at ${JSON.stringify(fixture.pos)}: expected ${fixture.id}, got ${block.typeId}`);
        } else {
          record.readback_typeId_match = true;
          if (fixture.kind === "board") {
            const stateVal = block.permutation?.getState("minecraft:cardinal_direction");
            if (stateVal === fixture.direction) {
              record.readback_state_match = true;
            } else {
              allReadbacksOk = false;
              receipt.errors.push(`Placed board cardinal state mismatch at ${JSON.stringify(fixture.pos)}: expected ${fixture.direction}, got ${stateVal}`);
            }
          }
        }
      }
      receipt.placements.push(record);
    }
    receipt.all_placements_verified = allPlacementsOk;
    receipt.all_readbacks_verified = allReadbacksOk && allPlacementsOk;

    // 7. Clean removal of all placed fixtures
    for (const fixture of testPlacements) {
      dimension.getBlock(fixture.pos).setType("minecraft:air");
      dimension.getBlock({ x: fixture.pos.x, y: fixture.pos.y - 1, z: fixture.pos.z }).setType("minecraft:air");
    }
    await waitTicks(3);

    let allRemovedClean = true;
    for (const fixture of testPlacements) {
      const spot = dimension.getBlock(fixture.pos);
      if (!spot || spot.typeId !== "minecraft:air") {
        allRemovedClean = false;
        receipt.errors.push(`Fixture at ${JSON.stringify(fixture.pos)} not cleanly restored to air: got ${spot?.typeId}`);
      }
    }
    receipt.clean_removal_verified = allRemovedClean;

    // 8. Assert all acceptance invariants
    receipt.passed =
      receipt.registered_blocks_verified &&
      receipt.all_placements_verified &&
      receipt.all_readbacks_verified &&
      receipt.clean_removal_verified &&
      receipt.placements.length === 13 &&
      receipt.errors.length === 0;
  } catch (err) {
    receipt.errors.push(`probe_fatal_error: ${err}`);
    receipt.passed = false;
  } finally {
    try {
      await manager.removeTickingArea(areaName);
    } catch (_) {}
    console.warn(`${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`);
  }
}

let probeStarted = false;
function launchBoardFixtureProbe() {
  if (probeStarted) return;
  probeStarted = true;
  system.runTimeout(() => {
    runBoardFixtureProbe();
  }, 10);
}

if (
  typeof world !== "undefined" &&
  world.afterEvents &&
  world.afterEvents.worldLoad &&
  typeof world.afterEvents.worldLoad.subscribe === "function"
) {
  try {
    world.afterEvents.worldLoad.subscribe(() => {
      launchBoardFixtureProbe();
    });
  } catch (_) {
    launchBoardFixtureProbe();
  }
} else {
  system.runTimeout(launchBoardFixtureProbe, 20);
}
// Guard fallback in case worldLoad already fired before script evaluation
system.runTimeout(launchBoardFixtureProbe, 100);
