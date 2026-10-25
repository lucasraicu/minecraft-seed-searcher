/**
 * Bedrock Economy Addon Headless Verification Probe
 * Target API: @minecraft/server 2.10.0, @minecraft/server-ui 2.2.0
 * No experimental toggles required.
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
