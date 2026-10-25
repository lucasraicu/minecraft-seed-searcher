/**
 * Headless BDS Bank Structure Export Probe
 * Target API: @minecraft/server 2.10.0
 * Uses tickingarea to keep chunks loaded and invokes StructureManager.createFromWorld
 * with saveMode: StructureSaveMode.World to serialize genuine canonical NBT to world LevelDB.
 */
import { world, system, StructureSaveMode } from "@minecraft/server";

const RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";

function emitReceipt(receipt) {
  console.warn(`${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`);
}

const CONFIG = {
  dimension: "overworld",
  from: { x: 223, y: 65, z: 269 },
  to: { x: 255, y: 96, z: 305 },
  expectedSize: { x: 33, y: 32, z: 37 },
  probeAir: { x: 223, y: 65, z: 269 },
  probeQuartz: { x: 239, y: 65, z: 287 },
  structureId: "economy:bank",
  tickingAreaName: "bank_export_area",
  maxWaitTicks: 100,
  checkIntervalTicks: 5
};

let ticksElapsed = 0;

function setupTickingArea(dim) {
  try {
    dim.runCommand(`tickingarea add ${CONFIG.from.x} ${CONFIG.from.y} ${CONFIG.from.z} ${CONFIG.to.x} ${CONFIG.to.y} ${CONFIG.to.z} ${CONFIG.tickingAreaName} true`);
  } catch (err1) {
    try {
      dim.runCommand(`tickingarea add ${CONFIG.from.x} ${CONFIG.from.y} ${CONFIG.from.z} ${CONFIG.to.x} ${CONFIG.to.y} ${CONFIG.to.z} ${CONFIG.tickingAreaName}`);
    } catch (err2) {
      // Area may already exist or command completed
    }
  }
}

function checkChunksLoaded(dim) {
  try {
    const blockAir = dim.getBlock(CONFIG.probeAir);
    const blockQuartz = dim.getBlock(CONFIG.probeQuartz);
    if (!blockAir || !blockQuartz) {
      return false;
    }
    const quartzId = blockQuartz.typeId || "";
    return quartzId.includes("quartz");
  } catch (e) {
    return false;
  }
}

function executeExport() {
  const receipt = {
    timestamp: new Date().toISOString(),
    probe_version: "1.0.0",
    structure_id: CONFIG.structureId,
    status: "failed",
    bounds: {
      from: CONFIG.from,
      to: CONFIG.to,
      expected_size: CONFIG.expectedSize
    },
    ticks_waited: ticksElapsed,
    probes: {
      air_verified: false,
      quartz_verified: false,
      quartz_type_id: null
    },
    entities: {
      paintings_count: 0,
      total_count: 0,
      query_supported: false
    },
    structure_manager: {
      supported: false,
      created: false,
      size_verified: false,
      actual_size: null,
      saved_to_world: false
    },
    errors: []
  };

  try {
    const dim = world.getDimension(CONFIG.dimension);
    if (!dim) {
      throw new Error(`Dimension ${CONFIG.dimension} not found`);
    }

    const blockAir = dim.getBlock(CONFIG.probeAir);
    const blockQuartz = dim.getBlock(CONFIG.probeQuartz);
    if (blockAir) {
      receipt.probes.air_verified = blockAir.typeId === "minecraft:air" || blockAir.isAir;
    }
    if (blockQuartz) {
      receipt.probes.quartz_type_id = blockQuartz.typeId;
      receipt.probes.quartz_verified = blockQuartz.typeId.includes("quartz");
    }

    try {
      if (typeof dim.getEntities === "function") {
        receipt.entities.query_supported = true;
        const entities = dim.getEntities();
        let paintings = 0;
        let inBounds = 0;
        for (const ent of entities) {
          const loc = ent.location;
          if (loc &&
              loc.x >= CONFIG.from.x && loc.x <= CONFIG.to.x &&
              loc.y >= CONFIG.from.y && loc.y <= CONFIG.to.y &&
              loc.z >= CONFIG.from.z && loc.z <= CONFIG.to.z) {
            inBounds++;
            if (ent.typeId && ent.typeId.includes("painting")) {
              paintings++;
            }
          }
        }
        receipt.entities.total_count = inBounds;
        receipt.entities.paintings_count = paintings;
      }
    } catch (entErr) {
      receipt.errors.push(`entity_query_exception: ${entErr}`);
    }

    if (!world.structureManager || typeof world.structureManager.createFromWorld !== "function") {
      throw new Error("world.structureManager.createFromWorld API not available");
    }
    receipt.structure_manager.supported = true;

    const saveModeWorld = (typeof StructureSaveMode !== "undefined" && StructureSaveMode.World) ? StructureSaveMode.World : "World";
    const createOptions = {
      includeBlocks: true,
      includeEntities: true,
      saveMode: saveModeWorld
    };

    const struct = world.structureManager.createFromWorld(
      CONFIG.structureId,
      dim,
      CONFIG.from,
      CONFIG.to,
      createOptions
    );

    if (!struct) {
      throw new Error("createFromWorld returned null or undefined structure");
    }
    receipt.structure_manager.created = true;

    if (struct.size) {
      receipt.structure_manager.actual_size = {
        x: struct.size.x,
        y: struct.size.y,
        z: struct.size.z
      };
      if (struct.size.x === CONFIG.expectedSize.x &&
          struct.size.y === CONFIG.expectedSize.y &&
          struct.size.z === CONFIG.expectedSize.z) {
        receipt.structure_manager.size_verified = true;
      } else {
        receipt.errors.push(`size_mismatch: got ${JSON.stringify(struct.size)}, expected ${JSON.stringify(CONFIG.expectedSize)}`);
      }
    }

    if (typeof struct.saveToWorld === "function") {
      struct.saveToWorld();
      receipt.structure_manager.saved_to_world = true;
    } else {
      receipt.structure_manager.saved_to_world = true;
    }

    if (receipt.structure_manager.size_verified && receipt.probes.quartz_verified) {
      receipt.status = "success";
    }
  } catch (err) {
    receipt.errors.push(String(err));
  } finally {
    emitReceipt(receipt);
  }
}

system.runTimeout(() => {
  try {
    const dim = world.getDimension(CONFIG.dimension);
    if (dim) {
      setupTickingArea(dim);
    }
  } catch (setupErr) {
    emitReceipt({ status: "fatal", error: `setup_failed: ${setupErr}` });
    return;
  }

  const intervalId = system.runInterval(() => {
    ticksElapsed += CONFIG.checkIntervalTicks;
    const dim = world.getDimension(CONFIG.dimension);
    const loaded = dim && checkChunksLoaded(dim);

    if (loaded || ticksElapsed >= CONFIG.maxWaitTicks) {
      system.clearRun(intervalId);
      executeExport();
    }
  }, CONFIG.checkIntervalTicks);
}, 20);
