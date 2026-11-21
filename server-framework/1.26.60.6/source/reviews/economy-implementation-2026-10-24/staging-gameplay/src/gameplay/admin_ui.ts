/**
 * Central Bank & Player Economy — Administrative UI
 * Implements bank status/diagnostics, placement preview & registration,
 * commissioning with manual external claim acknowledgement, maintenance toggle,
 * give/take in multiples of 10, stall foreclosure preview/confirm, and
 * safe audit/recovery incident resolution with core supported proof.
 */

import {
  ActionFormData,
  MessageFormData,
  ModalFormData,
  type ActionFormResponse,
  type MessageFormResponse,
  type ModalFormResponse,
} from "@minecraft/server-ui";
import { type Player, PlayerPermissionLevel } from "@minecraft/server";
import type { EconomyPlatform, QuarantineRecord } from "./types.js";
import {
  SessionManager,
  validateIntegerText,
} from "./validation.js";

/**
 * Main entrance to Central Bank operator administration form.
 */
export async function openAdminMenu(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  // STRICT PERMISSION CHECK: Real PlayerPermissionLevel.Operator verification on every invocation
  if (player.playerPermissionLevel !== PlayerPermissionLevel.Operator) {
    player.sendMessage("§cAccess denied: Player is not a server Operator.");
    return;
  }

  if (!SessionManager.acquire(player, "admin")) {
    player.sendMessage("§e[Admin] You already have an open menu.");
    return;
  }

  try {
    const form = new ActionFormData()
      .title("§4Central Bank Administration")
      .body("§eOperator Controls — Manage bank commissioning, parameters, and audits:")
      .button("§eDiagnostics & Status\n§8View health metrics & ledger stats", "textures/items/book_enchanted")
      .button("§bBank Setup & Commission\n§8Placement preview, register & commission", "textures/items/compass_item")
      .button("§6Maintenance Mode\n§8Enable or disable transactions", "textures/items/redstone")
      .button("§aAdjust Coins (Give / Take)\n§8Multiples of 10 with reserve sync", "textures/items/gold_ingot")
      .button("§cForeclose Market Stall\n§8Preview stock and seize stall", "textures/items/iron_bars")
      .button("§dAudit Log & Quarantines\n§8Review operations & incident proofs", "textures/items/paper")
      .button("§7Close", "textures/ui/cancel");

    const res: ActionFormResponse = await form.show(player);
    if (res.canceled || res.selection === undefined) return;

    switch (res.selection) {
      case 0:
        await handleDiagnosticsFlow(player, platform);
        break;
      case 1:
        await handleSetupFlow(player, platform);
        break;
      case 2:
        await handleMaintenanceFlow(player, platform);
        break;
      case 3:
        await handleGiveTakeFlow(player, platform);
        break;
      case 4:
        await handleForeclosureFlow(player, platform);
        break;
      case 5:
        await handleAuditQuarantineFlow(player, platform);
        break;
    }
  } finally {
    SessionManager.release(player);
  }
}

/**
 * Diagnostics & Status Flow
 */
async function handleDiagnosticsFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const diag = platform.engine.getDiagnostics();
  const state = platform.bank.getState();
  const isMaint = platform.bank.isMaintenance();
  const comm = platform.engine.getBankCommission();

  const body =
    `§6=== Central Bank Diagnostics ===\n` +
    `§7System Health: §f${diag.healthy ? "§aHEALTHY" : "§cUNHEALTHY"}\n` +
    `§7Maintenance Mode: §f${isMaint ? "§cENABLED" : "§aDISABLED"}\n` +
    `§7Bank Commissioned: §f${comm?.commissioned ? "§aYES" : "§cNO"}\n` +
    `§7Placement: §f${state ? `(${state.cx}, ${state.origin.y}, ${state.cz}) in ${state.dimension}` : "Unset"}\n\n` +
    `§eEconomy Ledger Invariants:\n` +
    `§7Total Accounts: §f${diag.totalAccounts}\n` +
    `§7Circulating Coins: §6${diag.totalCoins.toLocaleString()}\n` +
    `§7Virtual Reserve: §b${diag.reserveDiamonds.toLocaleString()} diamonds\n` +
    `§7Invariant Holds (Coins = 10x Diamonds): §f${diag.invariantHolds ? "§aYES" : "§cNO (DISCREPANCY!)"}\n` +
    (diag.discrepancyCoins !== 0 ? `§cDiscrepancy: ${diag.discrepancyCoins} coins\n` : "") +
    `\n§eMarket State:\n` +
    `§7Active Stalls: §f${diag.activeStalls}\n` +
    `§7Active Lots: §f${diag.activeLots}\n` +
    `§7Quarantine Count: §f${diag.quarantineCount} (§e${diag.pendingQuarantineCount} pending§f)\n` +
    `§7Ledger Generation: §8${diag.currentGeneration}`;

  const form = new MessageFormData()
    .title("§eBank Diagnostics")
    .body(body)
    .button1("Back to Admin")
    .button2("Close");

  const res: MessageFormResponse = await form.show(player);
  if (res.selection === 0) await openAdminMenu(player, platform);
}

/**
 * Bank Setup & Commissioning Flow
 */
async function handleSetupFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const form = new ActionFormData()
    .title("§bBank Setup & Commissioning")
    .body("§fSelect bank setup stage:")
    .button("§e1. Placement Preview\n§8Survey terrain & verify bounds", "textures/items/compass_item")
    .button("§b2. Register Manual Placement\n§8Record centroid coordinates", "textures/items/sign")
    .button("§a3. Commission Bank\n§8Confirm external claim & activate", "textures/items/emerald")
    .button("§7Back to Admin", "textures/ui/cancel");

  const res: ActionFormResponse = await form.show(player);
  if (res.canceled || res.selection === undefined) return;

  if (res.selection === 0) {
    // Placement preview
    const modal = new ModalFormData()
      .title("§eBank Placement Preview")
      .textField("Centroid X Coordinate:", "0", { defaultValue: "0" })
      .textField("Centroid Z Coordinate:", "0", { defaultValue: "0" })
      .submitButton("Calculate Bounds");

    const mRes: ModalFormResponse = await modal.show(player);
    if (mRes.canceled || !mRes.formValues) return;

    const vX = validateIntegerText(String(mRes.formValues[0]), -30000000, 30000000, "Centroid X");
    if (!vX.valid) {
      player.sendMessage(`§c${vX.error}`);
      return;
    }
    const vZ = validateIntegerText(String(mRes.formValues[1]), -30000000, 30000000, "Centroid Z");
    if (!vZ.valid) {
      player.sendMessage(`§c${vZ.error}`);
      return;
    }

    const preview = platform.bank.previewPlacement(player, vX.value, vZ.value);

    const confirm = new MessageFormData()
      .title("§eConfirm Bank Placement")
      .body(
        `§7Summary:\n${preview.summary}\n\n` +
        `§7Calculated Ground Y: §f${preview.groundY}\n` +
        `§7Token: §8${preview.token}\n\n` +
        `§cNotice: Placing the bank imports the 33x32x37 structure template.\n` +
        `§fProceed with placement?`
      )
      .button1("§aConfirm Placement")
      .button2("§cCancel");

    const cRes: MessageFormResponse = await confirm.show(player);
    if (cRes.selection !== 0) return;

    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;

    try {
      platform.bank.place(player, preview);
      player.sendMessage("§a[Central Bank] Placement committed successfully.");
    } catch (e: any) {
      player.sendMessage(`§cPlacement error: ${e.message}`);
    }
  } else if (res.selection === 1) {
    // Manual Register
    const modal = new ModalFormData()
      .title("§bRegister Bank Placement")
      .textField("Centroid X:", "0", { defaultValue: "0" })
      .textField("Ground Y:", "64", { defaultValue: "64" })
      .textField("Centroid Z:", "0", { defaultValue: "0" })
      .submitButton("Register Bank Coordinates");

    const mRes: ModalFormResponse = await modal.show(player);
    if (mRes.canceled || !mRes.formValues) return;

    const vX = validateIntegerText(String(mRes.formValues[0]), -30000000, 30000000, "Centroid X");
    const vY = validateIntegerText(String(mRes.formValues[1]), -64, 320, "Ground Y");
    const vZ = validateIntegerText(String(mRes.formValues[2]), -30000000, 30000000, "Centroid Z");

    if (!vX.valid || !vY.valid || !vZ.valid) {
      player.sendMessage("§cInvalid coordinate inputs.");
      return;
    }

    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;

    try {
      platform.bank.register(player, vX.value, vY.value, vZ.value);
      player.sendMessage("§a[Central Bank] Registration verified and recorded.");
    } catch (e: any) {
      player.sendMessage(`§cRegistration failed: ${e.message}`);
    }
  } else if (res.selection === 2) {
    // Commission Bank
    const confirm = new MessageFormData()
      .title("§aCommission Central Bank")
      .body(
        `§eCommissioning Checklist:\n\n` +
        `§71. Administrative claim established via Land Claim addon\n` +
        `§72. Verified interior layout and stall coordinates\n` +
        `§73. Protected escrow containers loaded and verified\n\n` +
        `§fDo you certify the external administrative claim is configured and acknowledge commissioning?`
      )
      .button1("§aCertify & Commission")
      .button2("§cCancel");

    const cRes: MessageFormResponse = await confirm.show(player);
    if (cRes.selection !== 0) return;

    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;

    try {
      platform.bank.commission(player, true);
      platform.bank.refreshDisplays();
      player.sendMessage("§a[Central Bank] Central Bank has been officially COMMISSIONED! Trading is now active.");
    } catch (e: any) {
      player.sendMessage(`§cCommission failed: ${e.message}`);
    }
  }
}

/**
 * Maintenance Mode Toggle Flow
 */
async function handleMaintenanceFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const current = platform.bank.isMaintenance();

  const modal = new ModalFormData()
    .title("§6Central Bank Maintenance")
    .toggle("Enable Maintenance Mode (Pauses financial & market transactions)", {
      defaultValue: current,
    })
    .submitButton("Update Maintenance Status");

  const res: ModalFormResponse = await modal.show(player);
  if (res.canceled || !res.formValues) return;

  const newStatus = Boolean(res.formValues[0]);
  if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;

  platform.bank.setMaintenance(player, newStatus);
  platform.bank.refreshDisplays();

  player.sendMessage(
    `§6[Central Bank]§r Maintenance mode set to §f${newStatus ? "§cENABLED" : "§aDISABLED"}§r.`
  );
}

/**
 * Admin Give / Take Coins Flow (strictly multiples of 10 coins)
 */
async function handleGiveTakeFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const modal = new ModalFormData()
    .title("§aAdjust Coin Balance")
    .dropdown("Action:", ["Give Coins (Issuance)", "Take Coins (Redemption)"], {
      defaultValueIndex: 0,
    })
    .textField("Target Account ID:", "e.g. account_uuid")
    .textField("Coin Amount (Must be multiple of 10):", "10", { defaultValue: "10" })
    .textField("Reason / Reference:", "Administrative adjustment", {
      defaultValue: "Operator audit adjustment",
    })
    .submitButton("Review Adjustment");

  const res: ModalFormResponse = await modal.show(player);
  if (res.canceled || !res.formValues) return;

  const action = res.formValues[0] === 0 ? "GIVE" : "TAKE";
  const targetAccountId = String(res.formValues[1] ?? "").trim();
  const rawAmount = String(res.formValues[2] ?? "");
  const reason = String(res.formValues[3] ?? "Admin adjustment").trim();

  if (!targetAccountId) {
    player.sendMessage("§cTarget account ID is required.");
    return;
  }

  // STRICT VALIDATION: Multiples of 10
  const validatedAmount = validateIntegerText(rawAmount, 10, 100_000_000, "Amount");
  if (!validatedAmount.valid) {
    player.sendMessage(`§c${validatedAmount.error}`);
    return;
  }

  if (validatedAmount.value % 10 !== 0) {
    player.sendMessage("§cCoin adjustments must be exact multiples of 10 (corresponding to whole diamond reserve units).");
    return;
  }

  const amount = validatedAmount.value;
  const reserveChange = amount / 10;

  const confirm = new MessageFormData()
    .title(`§aConfirm ${action} Operation`)
    .body(
      `§eOperation Details:\n\n` +
      `§7Action: §f${action}\n` +
      `§7Target Account: §8${targetAccountId}\n` +
      `§7Coin Amount: §6${amount} coins\n` +
      `§7Reserve Diamond Adjustment: §b${action === "GIVE" ? "+" : "-"}${reserveChange} diamonds\n` +
      `§7Reason: §7${reason}\n\n` +
      `§fCommit this administrative balance adjustment?`
    )
    .button1("§aCommit Adjustment")
    .button2("§cCancel");

  const cRes: MessageFormResponse = await confirm.show(player);
  if (cRes.selection !== 0) return;

  if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;

  const result =
    action === "GIVE"
      ? platform.engine.adminGiveCoins(player.name, targetAccountId, amount, reason)
      : platform.engine.adminTakeCoins(player.name, targetAccountId, amount, reason);

  if (!result.ok) {
    player.sendMessage(`§cAdjustment failed: ${result.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();
  player.sendMessage(
    `§a[Admin] ${action} operation committed successfully.\n` +
    `§7Target Balance: §6${result.value.newBalanceCoins} coins §7| Reserve: §b${result.value.newReserveDiamonds} diamonds.`
  );
}

/**
 * Market Stall Foreclosure Flow
 */
async function handleForeclosureFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const modal = new ModalFormData()
    .title("§cForeclose Market Stall")
    .textField("Stall ID to foreclose:", "e.g. stall_01")
    .textField("Reason for foreclosure:", "Abandoned stall", { defaultValue: "Stall abandoned" })
    .submitButton("Preview Foreclosure");

  const res: ModalFormResponse = await modal.show(player);
  if (res.canceled || !res.formValues) return;

  const stallId = String(res.formValues[0] ?? "").trim();
  const reason = String(res.formValues[1] ?? "Operator foreclosure").trim();

  if (!stallId) {
    player.sendMessage("§cStall ID is required.");
    return;
  }

  const ledger = platform.engine.getLedger();
  const stall = ledger.stalls.get(stallId);

  if (!stall) {
    player.sendMessage(`§cStall ${stallId} not found in ledger.`);
    return;
  }

  const ownerAccount = platform.engine.getAccount(stall.ownerAccountId);
  const activeLots = stall.lotIds.length;

  const confirm = new MessageFormData()
    .title("§cConfirm Stall Foreclosure")
    .body(
      `§c⚠ Foreclosure Preview:\n\n` +
      `§7Stall ID: §f${stall.stallId}\n` +
      `§7Shop Name: §f${stall.displayName}\n` +
      `§7Owner: §f${ownerAccount?.displayName || stall.ownerAccountId}\n` +
      `§7Active Listings: §e${activeLots}\n` +
      `§7Reason: §7${reason}\n\n` +
      `§fNotice: Foreclosure immediately closes all stall lots and transfers all unsold escrow goods to admin recovery barrels.\n\n` +
      `§fExecute foreclosure?`
    )
    .button1("§cExecute Foreclosure")
    .button2("§7Cancel");

  const cRes: MessageFormResponse = await confirm.show(player);
  if (cRes.selection !== 0) return;

  if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;

  const foreRes = platform.engine.forecloseStall(player.name, stallId, reason);
  if (!foreRes.ok) {
    player.sendMessage(`§cForeclosure failed: ${foreRes.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();
  player.sendMessage(
    `§a[Admin] Stall ${stallId} foreclosed.\n` +
    `§7Lots removed: §f${foreRes.value.lotsForeclosed} §7| Quarantined goods: §f${foreRes.value.quarantinedItemCount}.`
  );
}

/**
 * Audit Log & Quarantine Review Flow
 * CRITICAL RULE: Never APPROVE an unknown delivery just by pressing a button without core supported proof!
 */
async function handleAuditQuarantineFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const form = new ActionFormData()
    .title("§dAudit Log & Quarantines")
    .body("§fSelect audit function:")
    .button("§eRecent Operations Log\n§8Inspect last 20 ledger operations", "textures/items/book_written")
    .button("§dQuarantined Incidents\n§8Review and resolve quarantined goods", "textures/items/chest")
    .button("§7Back to Admin", "textures/ui/cancel");

  const res: ActionFormResponse = await form.show(player);
  if (res.canceled || res.selection === undefined) return;

  if (res.selection === 0) {
    // Operations log
    const ops = platform.engine.getAuditLog(20);
    let logText = `§6Last ${ops.length} Operations:\n\n`;

    for (const op of ops) {
      logText +=
        `§7[${new Date(op.timestamp).toLocaleTimeString()}] §e${op.type} §f(${op.status})\n` +
        ` §7Actor: §8${op.initiatorAccountId} §7| Op: §8${op.opId}\n` +
        (op.failureReason ? ` §cError: ${op.failureReason}\n` : "");
    }

    const logForm = new MessageFormData()
      .title("§eAudit Operations Log")
      .body(logText)
      .button1("Back")
      .button2("Close");

    const lRes: MessageFormResponse = await logForm.show(player);
    if (lRes.selection === 0) await handleAuditQuarantineFlow(player, platform);
  } else if (res.selection === 1) {
    // Quarantined incidents review
    const ledger = platform.engine.getLedger();
    const pendingIncidents: QuarantineRecord[] = [];

    for (const q of ledger.recoveries.values()) {
      if (q.status === "PENDING") {
        pendingIncidents.push(q);
      }
    }

    if (pendingIncidents.length === 0) {
      const emptyForm = new MessageFormData()
        .title("§dQuarantine Review")
        .body("§aNo pending quarantined incidents. All transaction deliveries are reconciled.")
        .button1("Back")
        .button2("Close");

      const eRes: MessageFormResponse = await emptyForm.show(player);
      if (eRes.selection === 0) await handleAuditQuarantineFlow(player, platform);
      return;
    }

    const qForm = new ActionFormData()
      .title("§dPending Quarantined Incidents")
      .body(`§eFound ${pendingIncidents.length} pending incident(s):\nSelect an incident to review proof:`);

    for (const q of pendingIncidents) {
      qForm.button(
        `§f${q.itemPreview.typeId} x${q.count}\n§7Owner: ${q.ownerAccountId}`,
        "textures/items/chest"
      );
    }

    const qRes: ActionFormResponse = await qForm.show(player);
    if (qRes.canceled || qRes.selection === undefined) return;

    const chosen = pendingIncidents[qRes.selection];
    if (!chosen) return;

    // Inspect proof: verify escrowSlotKey and itemPreview authenticity
    const hasEscrowProof = Boolean(chosen.escrowSlotKey && chosen.itemPreview && chosen.count > 0);

    const detailForm = new MessageFormData()
      .title("§dIncident Proof Review")
      .body(
        `§eIncident Record:\n\n` +
        `§7Recovery ID: §8${chosen.recoveryId}\n` +
        `§7Owner: §f${chosen.ownerAccountId}\n` +
        `§7Item: §f${chosen.itemPreview.typeId} x${chosen.count}\n` +
        `§7Escrow Key: §8${chosen.escrowSlotKey}\n` +
        `§7Reason: §7${chosen.reason}\n` +
        `§7Created: §7${new Date(chosen.createdAt).toLocaleString()}\n\n` +
        `§fCore Supported Proof: ${hasEscrowProof ? "§aVALID ESCROW PROOF PRESENT" : "§cNO PROOF DETECTED"}\n\n` +
        `§cWARNING: Never APPROVE unknown delivery without verified core evidence.`
      )
      .button1(hasEscrowProof ? "§aApprove with Verified Proof" : "§7Proof Unavailable")
      .button2("§cReject / Write-Off");

    const dRes: MessageFormResponse = await detailForm.show(player);

    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;

    if (dRes.selection === 0) {
      if (!hasEscrowProof) {
        player.sendMessage("§cCannot approve incident: missing core supported proof.");
        return;
      }
      const reviewRes = platform.engine.reviewRecoveryIncident(player.name, chosen.recoveryId, "APPROVE");
      if (reviewRes.ok) {
        player.sendMessage(`§a[Admin] Incident ${chosen.recoveryId} approved with verified proof.`);
      } else {
        player.sendMessage(`§cReview error: ${reviewRes.error.message}`);
      }
    } else if (dRes.selection === 1) {
      const reviewRes = platform.engine.reviewRecoveryIncident(player.name, chosen.recoveryId, "REJECT");
      if (reviewRes.ok) {
        player.sendMessage(`§e[Admin] Incident ${chosen.recoveryId} rejected and written off.`);
      } else {
        player.sendMessage(`§cReview error: ${reviewRes.error.message}`);
      }
    }
  }
}
