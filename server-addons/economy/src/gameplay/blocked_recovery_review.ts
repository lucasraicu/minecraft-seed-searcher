import { ModalFormData } from "@minecraft/server-ui";
import { appendAuditRecord, isOperator } from "./admin_recovery_tools.js";

export type RecoveryAuditAction =
  | "RECONCILE_DISMISS"
  | "RECONCILE_RESOLVE"
  | "MILESTONE_AWARD"
  | "MILESTONE_RECONCILE_8"
  | "RECOVERY_APPROVE"
  | "RECOVERY_REJECT";

export function isRecoveryReady(platform: any): boolean {
  try {
    const bank = platform?.bank;
    const engine = platform?.engine;
    if (!bank || !engine) return false;
    if (typeof bank.isMaintenance !== "function" || !bank.isMaintenance()) return false;
    const diag = engine.getDiagnostics?.();
    if (!diag?.invariantHolds || engine.isFrozen?.() || engine.getLedger?.()?.corrupted) return false;
    if (typeof engine.getFencedOpIds === "function") {
      const fenced = engine.getFencedOpIds();
      if (Array.isArray(fenced) && fenced.length > 0) return false;
    }
    if (typeof bank.getEscrowContainer !== "function") return false;
    for (let index = 0; index < 80; index++) {
      const container = bank.getEscrowContainer(index);
      if (!container || container.size !== 27) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function reviewBlockedRecovery(
  player: any,
  platform: any,
  recoveryId: string
): Promise<void> {
  if (!isOperator(player)) return;

  if (!isRecoveryReady(platform)) {
    player.sendMessage("§cRecovery not ready: bank maintenance, vault availability, or engine health check failed.");
    return;
  }

  const ledger = platform?.engine?.getLedger?.();
  const initialRecord = ledger?.recoveries?.get?.(recoveryId);
  if (!initialRecord || (initialRecord.status !== "BLOCKED")) {
    player.sendMessage(`§cCannot review incident ${recoveryId}: record not found or not in reviewable blocked state.`);
    return;
  }

  const snapshot = {
    serialized: JSON.stringify(initialRecord),
    status: initialRecord.status,
    opId: initialRecord.opId,
    count: initialRecord.count,
    escrowSlotKey: initialRecord.escrowSlotKey,
    reason: initialRecord.reason,
    ownerAccountId: initialRecord.ownerAccountId,
  };

  const notice =
    "§cMANUAL EXTERNAL PROOF ONLY — NOT A MATHEMATICAL OR CRYPTOGRAPHIC GUARANTEE\n" +
    "§eAPPROVE requires physical proof. REJECT writes off entitlement with a documented reason. System will NOT mint, reissue, or refund items.\n\n" +
    `§7Incident: §f${recoveryId} §7| Owner: §f${snapshot.ownerAccountId ?? "unknown"}\n` +
    `§7Item: §f${initialRecord.itemPreview?.typeId ?? "item"} x${snapshot.count} §7| Key: §8${snapshot.escrowSlotKey ?? "none"}\n` +
    `§7Original Reason: §7${snapshot.reason ?? "none"}\n\n` +
    "§fSelect explicit review action:";

  const form = new ModalFormData()
    .title("§dBlocked Recovery Review")
    .dropdown(notice, ["-- Select Action --", "APPROVE", "REJECT"], { defaultValueIndex: 0 })
    .textField(
      "§eExternal Investigation Reason (16-512 chars):\n§7Document off-chain / ticket / physical check details",
      "Enter reason (min 16 chars)...",
      { defaultValue: "" }
    )
    .toggle("§c[Required for APPROVE] Physical untouched escrow verified in loaded vault", { defaultValue: false })
    .toggle("§c[Required for APPROVE] Confirmed no source or recipient duplication", { defaultValue: false })
    .toggle("§c[Required for REJECT] Acknowledge irreversible entitlement loss (items stay reserved)", { defaultValue: false });

  if (!isOperator(player)) return;
  const res = await form.show(player);
  if (!isOperator(player)) return;

  if (res.canceled || !res.formValues) return;

  const [actionIdx, rawReason, untouchedVerified, noDupVerified, irreversibleLossConfirmed] = res.formValues;

  let action: "APPROVE" | "REJECT";
  if (actionIdx === 1) {
    action = "APPROVE";
  } else if (actionIdx === 2) {
    action = "REJECT";
  } else {
    player.sendMessage("§cReview refused: must explicitly select APPROVE or REJECT.");
    return;
  }

  const reason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (reason.length < 16 || reason.length > 512) {
    player.sendMessage("§cReview refused: external investigation reason must be between 16 and 512 characters.");
    return;
  }

  if (action === "APPROVE" && untouchedVerified !== true) {
    player.sendMessage("§cReview refused: physical untouched escrow verification required.");
    return;
  }

  if (action === "APPROVE" && noDupVerified !== true) {
    player.sendMessage("§cReview refused: no duplicate delivery confirmation required.");
    return;
  }

  if (action === "REJECT" && irreversibleLossConfirmed !== true) {
    player.sendMessage("§cReview refused: REJECT write-off requires explicit acknowledgment of irreversible entitlement loss.");
    return;
  }

  if (!isRecoveryReady(platform)) {
    player.sendMessage("§cRecovery aborted: bank or engine state became unhealthy during review.");
    return;
  }

  const currentRecord = platform?.engine?.getLedger?.()?.recoveries?.get?.(recoveryId);
  if (
    !currentRecord ||
    JSON.stringify(currentRecord) !== snapshot.serialized ||
    currentRecord.status !== snapshot.status ||
    currentRecord.opId !== snapshot.opId ||
    currentRecord.count !== snapshot.count ||
    currentRecord.escrowSlotKey !== snapshot.escrowSlotKey ||
    currentRecord.reason !== snapshot.reason ||
    currentRecord.ownerAccountId !== snapshot.ownerAccountId
  ) {
    player.sendMessage("§cRecovery aborted: incident record was modified or removed during review.");
    return;
  }

  if (action === "APPROVE" && (!currentRecord.escrowSlotKey || currentRecord.escrowSlotKey.trim() === "")) {
    player.sendMessage("§cCannot approve incident: missing or empty escrow slot key.");
    return;
  }

  const auditAction: RecoveryAuditAction = action === "APPROVE" ? "RECOVERY_APPROVE" : "RECOVERY_REJECT";
  const operatorId = player.id ?? player.name;

  const attemptOk = appendAuditRecord({
    timestamp: Date.now(),
    operatorId,
    operatorName: player.name,
    action: auditAction,
    targetId: recoveryId,
    reason,
    status: "ATTEMPTED",
  });

  if (!attemptOk) {
    player.sendMessage("§cAudit write failure: action refused before execution.");
    return;
  }

  const result = platform.engine.reviewRecoveryIncident(operatorId, recoveryId, action);
  if (result && result.ok === true) {
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId,
      operatorName: player.name,
      action: auditAction,
      targetId: recoveryId,
      reason,
      status: "COMMITTED",
    });
    player.sendMessage(`§a[Admin] Incident ${recoveryId} ${action === "APPROVE" ? "approved" : "rejected and written off"}.`);
  } else {
    const errorMsg = result?.error?.message ?? (typeof result?.error === "string" ? result.error : "Engine rejected recovery review");
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId,
      operatorName: player.name,
      action: auditAction,
      targetId: recoveryId,
      reason,
      status: "FAILED",
      error: String(errorMsg).slice(0, 256),
    });
    player.sendMessage(`§cReview error: ${errorMsg}`);
  }
}
