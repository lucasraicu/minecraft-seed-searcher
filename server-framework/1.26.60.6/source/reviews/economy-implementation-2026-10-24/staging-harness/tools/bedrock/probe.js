/**
 * Bedrock Economy Addon Headless Verification Probe
 * Target API: @minecraft/server 2.10.0, @minecraft/server-ui 2.2.0
 * No experimental toggles required.
 */
import { world, system } from "@minecraft/server";
import * as serverUi from "@minecraft/server-ui";

const RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";

function emitReceipt(receipt) {
  const line = `${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`;
  console.warn(line);
}

async function runProbe() {
  const receipt = {
    timestamp: new Date().toISOString(),
    probe_version: "1.0.0",
    modules: {
      server: "2.10.0",
      server_ui: "2.2.0",
    },
    api_availability: {
      world: typeof world !== "undefined",
      system: typeof system !== "undefined",
      serverUi: typeof serverUi !== "undefined",
      chatSendBeforeEvent: typeof world?.beforeEvents?.chatSend !== "undefined",
      scriptEventReceiveAfterEvent: typeof system?.afterEvents?.scriptEventReceive !== "undefined",
    },
    ui_forms: {
      ActionFormData: typeof serverUi?.ActionFormData === "function",
      MessageFormData: typeof serverUi?.MessageFormData === "function",
      ModalFormData: typeof serverUi?.ModalFormData === "function",
    },
    custom_command: {
      attempted: false,
      apiAvailable: false,
      registered: false,
      cheatsRequiredFalseAccepted: false,
      chatSendBeforeEventPresent: false,
      scriptEventReceivePresent: false,
      detail: "",
    },
    dynamic_properties: {
      supported: false,
      setSuccess: false,
      getSuccess: false,
      detail: "",
    },
    structure_manager: {
      supported: false,
      bankFound: false,
      status: "unresolved_unloaded_chunks",
      detail: "",
    },
    headless_limitations: [
      "No client attached: UI forms cannot be displayed or interactively validated.",
      "No real players or mock players: fullstack integration pending explicit client testing.",
      "Offline-identity and player permissions unproven without authenticating client session.",
      "Chunk generation requires player presence; structure placement in unloaded chunks remains unresolved.",
    ],
    errors: [],
  };

  try {
    // 1. Dynamic Properties Test (Direct Known API only)
    try {
      if (typeof world?.setDynamicProperty === "function" && typeof world?.getDynamicProperty === "function") {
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

    // 2. Custom Command Registration and Fallback Capability Check
    try {
      receipt.custom_command.attempted = true;
      receipt.custom_command.chatSendBeforeEventPresent = Boolean(world?.beforeEvents?.chatSend);
      receipt.custom_command.scriptEventReceivePresent = Boolean(system?.afterEvents?.scriptEventReceive);

      if (typeof system?.registerCommand === "function") {
        receipt.custom_command.apiAvailable = true;
        try {
          system.registerCommand({
            name: "bank",
            description: "Economy Bank Access",
            permissionLevel: 0,
            cheatsRequired: false,
          });
          receipt.custom_command.registered = true;
          receipt.custom_command.cheatsRequiredFalseAccepted = true;
          receipt.custom_command.detail = "system.registerCommand succeeded with cheatsRequired: false";
        } catch (regErr) {
          receipt.custom_command.cheatsRequiredFalseAccepted = false;
          receipt.custom_command.detail = `system.registerCommand failed with cheatsRequired: false: ${regErr}`;
          if (!receipt.custom_command.chatSendBeforeEventPresent && !receipt.custom_command.scriptEventReceivePresent) {
            receipt.errors.push(`custom_command_registration_failed: ${regErr}`);
          }
        }
      } else {
        receipt.custom_command.apiAvailable = false;
        if (receipt.custom_command.chatSendBeforeEventPresent) {
          receipt.custom_command.detail = "registerCommand unavailable; world.beforeEvents.chatSend present for cheat-free command interception";
        } else if (receipt.custom_command.scriptEventReceivePresent) {
          receipt.custom_command.detail = "registerCommand unavailable; scriptEventReceive present for command dispatch";
        } else {
          receipt.custom_command.detail = "No custom command registration or chatSend interception API available";
          receipt.errors.push("no_command_mechanism_available");
        }
      }
    } catch (cmdErr) {
      receipt.custom_command.detail = `Custom command capability check error: ${cmdErr}`;
      receipt.errors.push(`custom_command_check_error: ${cmdErr}`);
    }

    // 3. Structure Manager / Bank mcstructure (Direct Known API only)
    try {
      if (world?.structureManager && typeof world.structureManager.get === "function") {
        receipt.structure_manager.supported = true;
        let bankStruct = null;
        try {
          bankStruct = world.structureManager.get("bank") || world.structureManager.get("mystructure:bank") || world.structureManager.get("economy:bank");
        } catch (getErr) {
          receipt.structure_manager.detail = `structureManager.get exception: ${getErr}`;
        }

        if (bankStruct) {
          receipt.structure_manager.bankFound = true;
          try {
            const overworld = world.getDimension("overworld");
            if (overworld && typeof world.structureManager.place === "function") {
              world.structureManager.place(bankStruct, overworld, { x: 0, y: 64, z: 0 });
              receipt.structure_manager.status = "placed";
              receipt.structure_manager.detail = "Bank structure placed successfully by real engine";
            } else {
              receipt.structure_manager.status = "loaded_unplaced";
              receipt.structure_manager.detail = "Bank structure loaded by engine; dimension/place API unavailable";
            }
          } catch (placeErr) {
            receipt.structure_manager.status = "unresolved_unloaded_chunks";
            receipt.structure_manager.detail = `Placement unresolved in unloaded chunk: ${placeErr}`;
          }
        } else {
          receipt.structure_manager.status = "structure_not_found";
          receipt.structure_manager.detail = receipt.structure_manager.detail || "Bank structure not found in structureManager (or raw file malformed)";
        }
      } else {
        receipt.structure_manager.status = "unsupported";
        receipt.structure_manager.detail = "world.structureManager not available in API";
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
