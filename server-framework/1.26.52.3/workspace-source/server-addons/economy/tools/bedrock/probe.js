/**
 * Bedrock Economy Addon Headless Verification Probe
 * Target API: @minecraft/server 2.11.0-beta, @minecraft/server-ui 2.3.0-beta
 * Runs only in disposable worlds with explicitly approved Beta APIs.
 */
import { world, system, CommandPermissionLevel, CustomCommandStatus } from "@minecraft/server";
import * as serverUi from "@minecraft/server-ui";

const RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";

let startupRegistrationSuccess = false;
let startupRegistrationError = null;

try {
  system.beforeEvents.startup.subscribe((ev) => {
    try {
      ev.customCommandRegistry.registerCommand(
        {
          name: "economy:probe",
          description: "Economy probe verification command",
          permissionLevel: CommandPermissionLevel.Any,
          cheatsRequired: false
        },
        () => ({ status: CustomCommandStatus.Success })
      );
      startupRegistrationSuccess = true;
    } catch (regErr) {
      startupRegistrationError = String(regErr);
    }
  });
} catch (subErr) {
  startupRegistrationError = `startup_subscribe_failed: ${subErr}`;
}

function emitReceipt(receipt) {
  const line = `${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`;
  console.warn(line);
}

function runProbe() {
  const receipt = {
    timestamp: new Date().toISOString(),
    probe_version: "1.0.0",
    modules: {
      server: "2.10.0",
      server_ui: "2.2.0"
    },
    api_availability: {
      world: typeof world !== "undefined",
      system: typeof system !== "undefined",
      serverUi: typeof serverUi !== "undefined",
      CommandPermissionLevel: typeof CommandPermissionLevel !== "undefined",
      CustomCommandStatus: typeof CustomCommandStatus !== "undefined"
    },
    ui_forms: {
      ActionFormData: typeof serverUi?.ActionFormData === "function",
      MessageFormData: typeof serverUi?.MessageFormData === "function",
      ModalFormData: typeof serverUi?.ModalFormData === "function"
    },
    custom_command: {
      attempted: true,
      registered: startupRegistrationSuccess,
      cheatsRequiredFalseAccepted: startupRegistrationSuccess,
      detail: startupRegistrationSuccess
        ? "customCommandRegistry.registerCommand succeeded with cheatsRequired: false"
        : (startupRegistrationError || "Custom command registration failed during startup")
    },
    dynamic_properties: {
      supported: false,
      setSuccess: false,
      getSuccess: false,
      detail: ""
    },
    structure_manager: {
      supported: false,
      bankFound: false,
      sizeVerified: false,
      size: null,
      status: "uninitialized",
      placement_status: "unattempted",
      detail: ""
    },
    headless_limitations: [
      "No client attached: UI forms cannot be displayed or interactively validated.",
      "Offline-identity and player permissions unproven without authenticating client session.",
      "Chunk generation requires player presence; structure placement unresolved in unloaded chunks."
    ],
    errors: []
  };

  try {
    if (!startupRegistrationSuccess) {
      receipt.errors.push(`custom_command_registration_failed: ${startupRegistrationError || "startup_event_unregistered"}`);
    }

    // 1. Dynamic Properties Test
    try {
      if (typeof world.setDynamicProperty === "function" && typeof world.getDynamicProperty === "function") {
        receipt.dynamic_properties.supported = true;
        const testKey = "economy:probe_test";
        const testVal = 100;
        world.setDynamicProperty(testKey, testVal);
        receipt.dynamic_properties.setSuccess = true;
        const readVal = world.getDynamicProperty(testKey);
        if (readVal === testVal) {
          receipt.dynamic_properties.getSuccess = true;
          receipt.dynamic_properties.detail = "Dynamic property set and get verified";
        } else {
          receipt.dynamic_properties.detail = `Value mismatch: expected ${testVal}, got ${readVal}`;
          receipt.errors.push(`dynamic_property_mismatch: got ${readVal}`);
        }
      } else {
        receipt.dynamic_properties.detail = "Dynamic properties API not available";
        receipt.errors.push("dynamic_properties_unavailable");
      }
    } catch (dpErr) {
      receipt.dynamic_properties.detail = `Dynamic property exception: ${dpErr}`;
      receipt.errors.push(`dynamic_property_exception: ${dpErr}`);
    }

    // 2. Structure Manager / Bank mcstructure Test
    try {
      if (world.structureManager && typeof world.structureManager.get === "function") {
        receipt.structure_manager.supported = true;
        const bankStruct = world.structureManager.get("mystructure:bank") || world.structureManager.get("bank");
        if (bankStruct) {
          receipt.structure_manager.bankFound = true;
          const sz = bankStruct.size;
          if (sz) {
            receipt.structure_manager.size = { x: sz.x, y: sz.y, z: sz.z };
          }
          if (sz && sz.x === 33 && sz.y === 32 && sz.z === 37) {
            receipt.structure_manager.sizeVerified = true;
            receipt.structure_manager.status = "loaded_size_verified";
            receipt.structure_manager.detail = "Bank structure loaded with verified size 33x32x37";

            try {
              const overworld = world.getDimension("overworld");
              if (overworld && typeof world.structureManager.place === "function") {
                world.structureManager.place(bankStruct, overworld, { x: 0, y: 64, z: 0 });
                receipt.structure_manager.placement_status = "placed";
                receipt.structure_manager.detail += "; placed in overworld";
              } else {
                receipt.structure_manager.placement_status = "unresolved_dimension_or_api";
              }
            } catch (placeErr) {
              receipt.structure_manager.placement_status = "unresolved_unloaded_chunks";
              receipt.structure_manager.detail += `; placement unresolved in unloaded chunks: ${placeErr}`;
            }
          } else {
            receipt.structure_manager.sizeVerified = false;
            receipt.structure_manager.status = "malformed_size";
            const actualSizeStr = sz ? `${sz.x},${sz.y},${sz.z}` : "unknown";
            receipt.structure_manager.detail = `Bank structure size mismatch: expected 33,32,37, got ${actualSizeStr}`;
            receipt.errors.push(`bank_structure_malformed_size: ${actualSizeStr}`);
          }
        } else {
          receipt.structure_manager.bankFound = false;
          receipt.structure_manager.status = "structure_not_found";
          receipt.structure_manager.detail = "Bank structure mystructure:bank not found in structureManager";
          receipt.errors.push("bank_structure_not_found");
        }
      } else {
        receipt.structure_manager.status = "unsupported";
        receipt.structure_manager.detail = "world.structureManager API unavailable";
        receipt.errors.push("structure_manager_unavailable");
      }
    } catch (structErr) {
      receipt.structure_manager.status = "error";
      receipt.structure_manager.detail = `Structure manager error: ${structErr}`;
      receipt.errors.push(`structure_manager_error: ${structErr}`);
    }
  } catch (fatalErr) {
    receipt.errors.push(`probe_fatal: ${fatalErr}`);
  } finally {
    emitReceipt(receipt);
  }
}

system.runTimeout(() => {
  runProbe();
}, 20);

;(() => {
  const BORDER_PROBE_PREFIX = "[ECONOMY_BORDER_ENGINE_PROBE]";

  function emitBorderProbeReceipt(receipt) {
    try {
      console.warn(`${BORDER_PROBE_PREFIX} ${JSON.stringify(receipt)}`);
    } catch (e) {
      console.warn(`${BORDER_PROBE_PREFIX} {\"ok\":false,\"dimensions\":[],\"error\":\"receipt_serialization_failed\"}`);
    }
  }

  system.runTimeout(async () => {
    const probeReceipt = {
      ok: false,
      dimensions: [],
      error: null
    };

    const ownedAreaIds = new Set();

    try {
      if (!world.tickingAreaManager || typeof world.tickingAreaManager.createTickingArea !== "function") {
        probeReceipt.error = "ticking_area_manager_unavailable";
        return;
      }

      const testStages = [
        {
          id: "overworld",
          from: { x: 4096, y: -64, z: 4096 },
          to: { x: 4111, y: 319, z: 4111 }
        },
        {
          id: "nether",
          from: { x: 4096, y: 0, z: 4096 },
          to: { x: 4111, y: 127, z: 4111 }
        }
      ];

      for (const stage of testStages) {
        const dimRecord = {
          id: stage.id,
          loaded: false,
          blockReadable: false,
          removed: false
        };
        probeReceipt.dimensions.push(dimRecord);

        let dimension;
        try {
          dimension = world.getDimension(stage.id);
        } catch (getDimErr) {
          probeReceipt.error = `dimension_get_failed_${stage.id}: ${getDimErr}`;
          return;
        }

        if (!dimension) {
          probeReceipt.error = `dimension_unavailable_${stage.id}`;
          return;
        }

        const areaId = `probe_ta_${stage.id}_${Date.now()}`;
        ownedAreaIds.add(areaId);

        try {
          const options = { dimension, from: stage.from, to: stage.to };
          if (!world.tickingAreaManager.hasCapacity(options)) throw new Error("No ticking area capacity");
          await world.tickingAreaManager.createTickingArea(areaId, options);
          dimRecord.loaded = true;

          try {
            const sampleBlock = dimension.getBlock({ x: 4096, y: 64, z: 4096 });
            if (sampleBlock && typeof sampleBlock.typeId === "string") {
              dimRecord.blockReadable = true;
            } else if (typeof dimension.getTopmostBlock === "function") {
              const topBlock = dimension.getTopmostBlock({ x: 4096, z: 4096 });
              if (topBlock && typeof topBlock.typeId === "string") {
                dimRecord.blockReadable = true;
              }
            }
          } catch (readErr) {
            dimRecord.blockReadable = false;
          }
        } catch (createErr) {
          probeReceipt.error = `create_ticking_area_failed_${stage.id}: ${createErr}`;
          return;
        } finally {
          try {
            if (typeof world.tickingAreaManager.removeTickingArea === "function") {
              world.tickingAreaManager.removeTickingArea(areaId);
              dimRecord.removed = true;
              ownedAreaIds.delete(areaId);

            }
          } catch (removeErr) {
            dimRecord.removed = false;
          }
        }
      }

      const allPassed = probeReceipt.dimensions.length === 2 &&
        probeReceipt.dimensions.every(d => d.loaded && d.blockReadable && d.removed);
      probeReceipt.ok = allPassed && !probeReceipt.error;
    } catch (uncaughtErr) {
      probeReceipt.error = `engine_probe_exception: ${uncaughtErr}`;
      probeReceipt.ok = false;
    } finally {
      for (const remainingId of ownedAreaIds) {
        try {
          if (typeof world.tickingAreaManager?.removeTickingArea === "function") {
            world.tickingAreaManager.removeTickingArea(remainingId);

          }
        } catch (_) {}
      }
      emitBorderProbeReceipt(probeReceipt);
    }
  }, 40);
})();
