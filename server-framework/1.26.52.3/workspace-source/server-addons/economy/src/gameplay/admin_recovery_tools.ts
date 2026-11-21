import {
  ActionFormData,
  MessageFormData,
  ModalFormData,
  type ActionFormResponse,
  type MessageFormResponse,
  type ModalFormResponse,
} from "@minecraft/server-ui";
import {
  world,
  type Player,
  PlayerPermissionLevel,
} from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";

export interface AdminMilestonesCompanion {
  awardVerifiedMilestone(
    player: Player,
    milestoneId: string,
    proof: string,
    operator?: Player
  ): boolean;
  reconcilePendingMilestone8(
    player: Player,
    proof: string,
    operator?: Player
  ): boolean;
}

export interface OperatorAuditRecord {
  timestamp: number;
  operatorId: string;
  operatorName: string;
  action: "RECONCILE_DISMISS" | "RECONCILE_RESOLVE" | "MILESTONE_AWARD" | "MILESTONE_RECONCILE_8" | "RECOVERY_APPROVE" | "RECOVERY_REJECT";
  targetId: string;
  reason: string;
  status: "ATTEMPTED" | "COMMITTED" | "FAILED";
  error?: string;
}

export const AUDIT_PROPERTY_KEY = "bank:op_audit_records";
export const MAX_AUDIT_RECORDS = 100;
export const MAX_CHUNK_LENGTH = 1800;

let adminMilestonesCompanion: AdminMilestonesCompanion | null = null;

export function setAdminMilestonesCompanion(companion: AdminMilestonesCompanion | null): void {
  adminMilestonesCompanion = companion;
}

export function getAdminMilestonesCompanion(): AdminMilestonesCompanion | null {
  return adminMilestonesCompanion;
}

export function isOperator(player: Player): boolean {
  return Boolean(
    player &&
    player.isValid &&
    player.playerPermissionLevel === PlayerPermissionLevel.Operator
  );
}

export function readAuditRecords(): OperatorAuditRecord[] {
  const raw = world.getDynamicProperty(AUDIT_PROPERTY_KEY);
  if (raw === undefined) return [];
  if (typeof raw !== "string") throw new Error("Operator audit property has invalid type");
  const records = JSON.parse(raw);
  if (!Array.isArray(records) || records.length > MAX_AUDIT_RECORDS || records.some(record => !record || typeof record.reason !== "string" || typeof record.operatorId !== "string" || typeof record.action !== "string")) throw new Error("Operator audit is corrupt; restore matching backup before changes");
  return records;
}

export function appendAuditRecord(record: OperatorAuditRecord): boolean {
  try {
    const records = readAuditRecords();
    records.push({ ...record, reason: record.reason.slice(0, 512), error: record.error?.slice(0, 256) });
    while (records.length > MAX_AUDIT_RECORDS || JSON.stringify(records).length > 9500) records.shift();
    const payload = JSON.stringify(records);
    world.setDynamicProperty(AUDIT_PROPERTY_KEY, payload);
    return world.getDynamicProperty(AUDIT_PROPERTY_KEY) === payload;
  } catch { return false; }
}

function recoveryReady(platform: EconomyPlatform): boolean {
  const engine = platform.engine;
  if (!platform.bank.isMaintenance() || !engine.getDiagnostics().invariantHolds || engine.isFrozen() || engine.getLedger().corrupted) return false;
  for (let index = 0; index < 80; index++) {
    const container = platform.bank.getEscrowContainer(index);
    if (!container || container.size !== 27) return false;
  }
  return true;
}

export function chunkText(text: string, maxLen = MAX_CHUNK_LENGTH): string[] {
  if (!text || text.length === 0) return ["{}"];
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += maxLen) {
    chunks.push(text.slice(i, i + maxLen));
  }
  return chunks;
}

export async function openRecoveryTools(
  player: Player,
  platform: EconomyPlatform,
  companion?: AdminMilestonesCompanion,
  initialView?: "diagnostics" | "fenced" | "milestones" | "audit"
): Promise<void> {
  if (!isOperator(player)) {
    player.sendMessage("§cAccess denied: Player is not a server Operator.");
    return;
  }

  const comp = companion ?? adminMilestonesCompanion;

  if (initialView === "milestones") {
    await handleMilestonesFlow(player, platform, comp);
    return;
  }
  if (initialView === "fenced") {
    await handleFencedOpsFlow(player, platform);
    return;
  }
  if (initialView === "diagnostics") {
    await handleDiagnosticsChunksFlow(player, platform);
    return;
  }
  if (initialView === "audit") {
    await handleAuditHistoryFlow(player);
    return;
  }

  const menu = new ActionFormData()
    .title("§4Recovery & Admin Audit Tools")
    .body("§eOperator Gateway — Fenced operation recovery, diagnostics chunks & milestone attestations:")
    .button("§eMachine Diagnostics Chunks\n§8Copyable JSON slices (<=1800 chars)", "textures/items/book_enchanted")
    .button("§cFenced Operations Recovery\n§8Reconcile frozen transactions (Maint mode)", "textures/items/recovery_compass_item")
    .button("§dOperator Audit History\n§8Inspect 100 dynamic property records", "textures/items/paper")
    .button("§bMilestone Attestation Gateway\n§8Verify BA milestones (#2, #4, #6, #8)", "textures/items/totem")
    .button("§7Close", "textures/ui/cancel");

  const res: ActionFormResponse = await menu.show(player);
  if (!isOperator(player)) return;
  if (res.canceled || res.selection === undefined) return;

  switch (res.selection) {
    case 0:
      await handleDiagnosticsChunksFlow(player, platform);
      break;
    case 1:
      await handleFencedOpsFlow(player, platform);
      break;
    case 2:
      await handleAuditHistoryFlow(player);
      break;
    case 3:
      await handleMilestonesFlow(player, platform, comp);
      break;
  }
}

async function handleDiagnosticsChunksFlow(
  player: Player,
  platform: EconomyPlatform,
  chunkIndex = 0
): Promise<void> {
  if (!isOperator(player)) return;

  const diag = platform.engine.getDiagnostics();
  const eng = platform.engine as any;
  const fencedOps: string[] = typeof eng.getFencedOpIds === "function" ? eng.getFencedOpIds() : [];
  const fencedAccts: string[] = typeof eng.getFencedAccounts === "function" ? eng.getFencedAccounts() : [];
  const audit = platform.engine.getAuditLog(15);

  const payload = JSON.stringify({
    timestamp: Date.now(),
    healthy: diag.healthy,
    invariantHolds: diag.invariantHolds,
    discrepancyCoins: diag.discrepancyCoins,
    totalCoins: diag.totalCoins,
    reserveDiamonds: diag.reserveDiamonds,
    fencedOperationCount: fencedOps.length,
    fencedOperationIds: fencedOps,
    fencedAccountCount: fencedAccts.length,
    fencedAccounts: fencedAccts,
    recentAuditSample: audit.map((op: any) => ({
      opId: op.opId,
      type: op.type,
      status: op.status,
      initiator: op.initiatorAccountId,
    })),
  }, null, 2);

  const chunks = chunkText(payload, MAX_CHUNK_LENGTH);
  const safeIndex = Math.max(0, Math.min(chunkIndex, chunks.length - 1));
  const currentChunk = chunks[safeIndex] ?? "{}";

  const form = new ModalFormData()
    .title(`§eDiagnostics JSON (${safeIndex + 1}/${chunks.length})`)
    .textField(
      `§7Machine diagnostic chunk (${currentChunk.length} chars, max ${MAX_CHUNK_LENGTH}):`,
      currentChunk,
      { defaultValue: currentChunk }
    )
    .toggle("Next chunk (ON) or previous chunk (OFF)?", { defaultValue: safeIndex + 1 < chunks.length })
    .submitButton("Navigate / Done");

  const res: ModalFormResponse = await form.show(player);
  if (!isOperator(player)) return;
  if (res.canceled || !res.formValues) return;

  const goNext = Boolean(res.formValues[1]);
  const nextTarget = goNext ? safeIndex + 1 : safeIndex - 1;
  if (nextTarget >= 0 && nextTarget < chunks.length && nextTarget !== safeIndex) {
    await handleDiagnosticsChunksFlow(player, platform, nextTarget);
  }
}

async function handleFencedOpsFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!isOperator(player)) {
    player.sendMessage("§cAccess denied: Operator permissions required.");
    return;
  }

  if (!platform.bank.isMaintenance()) {
    player.sendMessage("§cOperation blocked: Central Bank must be in active MAINTENANCE mode to reconcile fenced operations.");
    return;
  }

  if (!recoveryReady(platform)) {
    player.sendMessage("§cRecovery requires maintenance, intact ledger invariants, and all 80 loaded escrow barrels.");
    return;
  }

  const eng = platform.engine as any;
  const fencedIds: string[] = typeof eng.getFencedOpIds === "function" ? eng.getFencedOpIds() : [];

  if (fencedIds.length === 0) {
    player.sendMessage("§aNo operations are currently fenced in ledger.");
    return;
  }

  const selectForm = new ModalFormData()
    .title("§cFenced Operation Reconciliation")
    .dropdown("Select Fenced Operation:", fencedIds, { defaultValueIndex: 0 })
    .dropdown("Resolution Action:", ["DISMISS (mark failed; no refund)", "RESOLVE (Finalize manual state)"], { defaultValueIndex: 0 })
    .textField("Investigation Reason / Evidence:", "Investigated external transaction proof")
    .submitButton("Review Safety Warning");

  const res: ModalFormResponse = await selectForm.show(player);
  if (!isOperator(player)) {
    player.sendMessage("§cOperation aborted: Operator status lost during form interaction.");
    return;
  }
  if (res.canceled || !res.formValues) return;

  const chosenOpId = fencedIds[Number(res.formValues[0])];
  const decision: "DISMISS" | "RESOLVE" = res.formValues[1] === 1 ? "RESOLVE" : "DISMISS";
  const reason = String(res.formValues[2] ?? "").trim();

  if (!chosenOpId) {
    player.sendMessage("§cInvalid operation selection.");
    return;
  }

  if (reason.length < 8 || reason.length > 512) {
    player.sendMessage("§cOperation rejected: Substantive investigation reason required (min 8 chars).");
    return;
  }

  const confirmForm = new MessageFormData()
    .title("§4⚠ RECONCILIATION SAFETY ATTESTATION")
    .body(
      `§cCRITICAL RECONCILIATION SAFETY ATTESTATION:\n\n` +
      `§eOp ID: §f${chosenOpId}\n` +
      `§eAction: §f${decision}\n` +
      `§eDocumented Reason: §7${reason}\n\n` +
      `§4WARNING:\n` +
      `§c- Operator attestation does NOT prove undelivered external items.\n` +
      `§c- NEVER trigger automatic refund, retry, mint, or stock cloning.\n` +
      `§c- Only manual trusted operator ledger marking permitted after verified offline audit.\n\n` +
      `§fDo you certify offline investigation and commit ledger reconciliation?`
    )
    .button1("§aCommit Manual Reconcile")
    .button2("§cAbort");

  const cRes: MessageFormResponse = await confirmForm.show(player);
  if (!isOperator(player)) {
    player.sendMessage("§cOperation aborted: Operator status lost before commit.");
    return;
  }
  if (cRes.selection !== 0) {
    player.sendMessage("§eReconciliation canceled by operator. No mutations executed.");
    return;
  }

  if (!recoveryReady(platform)) {
    player.sendMessage("§cOperation aborted: Bank maintenance mode was turned off during dialog.");
    return;
  }

  const currentFenced: string[] = typeof eng.getFencedOpIds === "function" ? eng.getFencedOpIds() : [];
  if (!currentFenced.includes(chosenOpId)) {
    player.sendMessage("§cOperation aborted: Operation is no longer fenced.");
    return;
  }

  const auditAttempt = appendAuditRecord({
    timestamp: Date.now(),
    operatorId: player.id,
    operatorName: player.name,
    action: decision === "RESOLVE" ? "RECONCILE_RESOLVE" : "RECONCILE_DISMISS",
    targetId: chosenOpId,
    reason,
    status: "ATTEMPTED",
  });

  if (!auditAttempt) {
    player.sendMessage("§cCRITICAL AUDIT FAILURE: Dynamic property audit record failed. Aborting without ledger mutation.");
    return;
  }

  try {
    const outcome = eng.reconcileFencedOperation(player.name, chosenOpId, decision, reason);
    const isOk = outcome?.ok === true;
    const errMsg = outcome && outcome.error ? outcome.error.message : undefined;

    appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: decision === "RESOLVE" ? "RECONCILE_RESOLVE" : "RECONCILE_DISMISS",
      targetId: chosenOpId,
      reason,
      status: isOk ? "COMMITTED" : "FAILED",
      error: errMsg,
    });

    if (isOk) {
      player.sendMessage(`§a[Admin Recovery] Fenced operation ${chosenOpId} reconciled as ${decision}.`);
    } else {
      player.sendMessage(`§c[Admin Recovery] Engine rejected reconciliation: ${errMsg || "Unknown error"}`);
    }
  } catch (err: any) {
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: decision === "RESOLVE" ? "RECONCILE_RESOLVE" : "RECONCILE_DISMISS",
      targetId: chosenOpId,
      reason,
      status: "FAILED",
      error: err.message,
    });
    player.sendMessage(`§c[Admin Recovery] Reconciliation failed with error: ${err.message}`);
  }
}

async function handleMilestonesFlow(
  player: Player,
  platform: EconomyPlatform,
  companion?: AdminMilestonesCompanion | null
): Promise<void> {
  if (!isOperator(player)) {
    player.sendMessage("§cAccess denied: Operator permissions required.");
    return;
  }

  if (!companion) {
    player.sendMessage("§cMilestone companion not configured. Set via setAdminMilestonesCompanion.");
    return;
  }

  const form = new ActionFormData()
    .title("§bMilestone Attestation Gateway")
    .body("§eOperator Milestone Gateway (Grants send request to BA only):\n§7Attestation records manual proof; never fake automatic verification.")
    .button("§e#2 Loud and Clear\n§8Dispatch server_milestones:loud_and_clear", "textures/items/sign")
    .button("§a#4 Staking Your Claim\n§8Dispatch server_milestones:staking_your_claim", "textures/items/compass_item")
    .button("§c#6 Bounced Back\n§8Dispatch server_milestones:bounced_back", "textures/items/iron_sword")
    .button("§6#8 Reconcile First Listing\n§8Audit & clear pending first listing", "textures/items/emerald")
    .button("§7Back", "textures/ui/cancel");

  const res: ActionFormResponse = await form.show(player);
  if (!isOperator(player)) return;
  if (res.canceled || res.selection === undefined || res.selection === 4) return;

  if (res.selection === 3) {
    const m8Form = new ModalFormData()
      .title("§6Reconcile Milestone #8")
      .textField("Target Account ID:", "Account UUID")
      .textField("Operator Audit Proof:", "Verified BA achievement completion reference")
      .submitButton("Audit & Reconcile");

    const mRes: ModalFormResponse = await m8Form.show(player);
    if (!isOperator(player)) return;
    if (mRes.canceled || !mRes.formValues) return;

    const targetAcctId = String(mRes.formValues[0] ?? "").trim();
    const proof = String(mRes.formValues[1] ?? "").trim();

    if (!targetAcctId || proof.length < 8 || proof.length > 512) {
      player.sendMessage("§cTarget account ID and non-empty audit proof are required.");
      return;
    }

    const account = platform.engine.getAccount(targetAcctId);
    if (!account) {
      player.sendMessage(`§cAccount ${targetAcctId} not found in ledger.`);
      return;
    }

    if (!account.firstListingMilestonePending || !(account as any).hasListedBefore) {
      player.sendMessage("§cCannot reconcile milestone #8: Account must have hasListedBefore=true and firstListingMilestonePending=true.");
      return;
    }

    const targetPlayer = (world as any).getAllPlayers?.().find((p: Player) => p.isValid && platform.account(p) === targetAcctId);
    if (!targetPlayer) {
      player.sendMessage("§cTarget player must be online to receive Bedrock Achievement milestone dispatch.");
      return;
    }

    const preAudit = appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: "MILESTONE_RECONCILE_8",
      targetId: targetAcctId,
      reason: proof,
      status: "ATTEMPTED",
    });
    if (!preAudit) {
      player.sendMessage("§cAudit storage unavailable. Aborting milestone #8 reconciliation.");
      return;
    }

    const ack = companion.reconcilePendingMilestone8(targetPlayer, proof, player);
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: "MILESTONE_RECONCILE_8",
      targetId: targetAcctId,
      reason: proof,
      status: ack ? "COMMITTED" : "FAILED",
    });

    if (ack) {
      player.sendMessage("§a[Milestone #8] Existing BA completion reconciled; local pending flag cleared.");
    } else {
      player.sendMessage("§c[Milestone #8] Reconcile request refused or rejected by companion.");
    }
  } else {
    const milestones = [
      { id: "server_milestones:loud_and_clear", label: "#2 Loud and Clear" },
      { id: "server_milestones:staking_your_claim", label: "#4 Staking Your Claim" },
      { id: "server_milestones:bounced_back", label: "#6 Bounced Back" },
    ];
    const targetMilestone = milestones[res.selection];
    if (!targetMilestone) return;

    const mForm = new ModalFormData()
      .title(`§bAttest ${targetMilestone.label}`)
      .textField("Target Player Name:", "Player name")
      .textField("Manual Operator Proof Attestation:", "Documented external event evidence")
      .submitButton("Send Request to BA");

    const mRes: ModalFormResponse = await mForm.show(player);
    if (!isOperator(player)) return;
    if (mRes.canceled || !mRes.formValues) return;

    const targetName = String(mRes.formValues[0] ?? "").trim();
    const proof = String(mRes.formValues[1] ?? "").trim();

    if (!targetName || proof.length < 8 || proof.length > 512) {
      player.sendMessage("§cTarget player and non-empty proof attestation required.");
      return;
    }

    const targetPlayer = (world as any).getAllPlayers?.().find((p: Player) => p.name === targetName || p.id === targetName);
    if (!targetPlayer) {
      player.sendMessage(`§cPlayer ${targetName} not found online.`);
      return;
    }

    const preAudit = appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: "MILESTONE_AWARD",
      targetId: `${targetPlayer.id}:${targetMilestone.id}`,
      reason: proof,
      status: "ATTEMPTED",
    });
    if (!preAudit) {
      player.sendMessage("§cAudit storage unavailable. Aborting milestone dispatch.");
      return;
    }

    const sent = companion.awardVerifiedMilestone(targetPlayer, targetMilestone.id, proof, player);
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: "MILESTONE_AWARD",
      targetId: `${targetPlayer.id}:${targetMilestone.id}`,
      reason: proof,
      status: sent ? "COMMITTED" : "FAILED",
    });

    if (sent) {
      player.sendMessage(`§a[Milestones] Request sent to BA for ${targetMilestone.label}.`);
    } else {
      player.sendMessage("§c[Milestones] Request refused by companion.");
    }
  }
}

async function handleAuditHistoryFlow(player: Player): Promise<void> {
  if (!isOperator(player)) return;

  const records = readAuditRecords();
  if (records.length === 0) {
    player.sendMessage("§7No operator audit records stored in world dynamic property.");
    return;
  }

  let text = `§6Last ${records.length} Operator Audit Events (Max 100):\n\n`;
  for (let i = records.length - 1; i >= Math.max(0, records.length - 12); i--) {
    const r = records[i];
    text += `§7[${new Date(r.timestamp).toLocaleTimeString()}] §e${r.action} §f(${r.status})\n` +
      ` §7Op: §8${r.operatorName} §7| Target: §8${r.targetId}\n` +
      ` §7Reason: §7${r.reason}\n` +
      (r.error ? ` §cError: ${r.error}\n` : "");
  }

  const form = new MessageFormData()
    .title("§dOperator Audit History")
    .body(text)
    .button1("Back")
    .button2("Close");

  await form.show(player);
}
