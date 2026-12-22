import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  openRecoveryTools,
  setAdminMilestonesCompanion,
  getAdminMilestonesCompanion,
  chunkText,
  readAuditRecords,
  appendAuditRecord,
  AUDIT_PROPERTY_KEY,
  MAX_CHUNK_LENGTH,
  MAX_AUDIT_RECORDS,
} from "../../src/gameplay/admin_recovery_tools.js";
import { world, PlayerPermissionLevel } from "@minecraft/server";
import { ActionFormData, ModalFormData, MessageFormData } from "@minecraft/server-ui";

const formShowQueue: Array<(form: any) => Promise<any>> = [];

(ActionFormData.prototype as any).show = async function () {
  const handler = formShowQueue.shift();
  return handler ? handler(this) : { canceled: true };
};
(ModalFormData.prototype as any).show = async function () {
  const handler = formShowQueue.shift();
  return handler ? handler(this) : { canceled: true };
};
(MessageFormData.prototype as any).show = async function () {
  const handler = formShowQueue.shift();
  return handler ? handler(this) : { canceled: true };
};

describe("Admin Recovery Gateway & Audit Tests", () => {
  let mockStorage: Record<string, string>;
  let sentMessages: string[];
  let mockOperator: any;
  let mockNonOperator: any;
  let mockPlatform: any;
  let mockCompanion: any;

  beforeEach(() => {
    formShowQueue.length = 0;
    sentMessages = [];
    mockStorage = {};

    (world as any).getDynamicProperty = (k: string) => mockStorage[k];
    (world as any).setDynamicProperty = (k: string, v: string) => { mockStorage[k] = v; };
    (world as any).getAllPlayers = () => [mockOperator];

    mockOperator = {
      id: "op-1",
      name: "AdminAlex",
      isValid: true,
      playerPermissionLevel: PlayerPermissionLevel.Operator,
      sendMessage: (msg: string) => sentMessages.push(msg),
    };

    mockNonOperator = {
      id: "user-1",
      name: "PlayerBob",
      isValid: true,
      playerPermissionLevel: PlayerPermissionLevel.Member,
      sendMessage: (msg: string) => sentMessages.push(msg),
    };

    mockPlatform = {
      bank: {
        isMaintenance: () => true,
        getEscrowContainer: () => ({ id: "escrow_80", size: 27 }),
      },
      account: (p: any) => p.id === "op-1" ? "acct_with_pending" : p.id,
      engine: {
        getDiagnostics: () => ({
          healthy: true,
          invariantHolds: true,
          discrepancyCoins: 0,
          totalCoins: 1000,
          reserveDiamonds: 100,
        }),
        isFrozen: () => false,
        getLedger: () => ({ corrupted: false }),
        getAuditLog: () => [],
        getFencedOpIds: () => ["op_fence_101"],
        getFencedAccounts: () => ["acct_locked_1"],
        getAccount: (id: string) => {
          if (id === "acct_with_pending") {
            return {
              accountId: "acct_with_pending",
              displayName: "AdminAlex",
              firstListingMilestonePending: true,
              hasListedBefore: true,
            };
          }
          if (id === "acct_not_pending") {
            return {
              accountId: "acct_not_pending",
              displayName: "AdminAlex",
              firstListingMilestonePending: false,
              hasListedBefore: true,
            };
          }
          return null;
        },
        reconcileFencedOperation: (admin: string, opId: string, decision: string, reason: string) => ({
          ok: true,
          value: { opId, decision, reason },
        }),
      },
    };

    mockCompanion = {
      awardCalls: [] as any[],
      reconcile8Calls: [] as any[],
      awardVerifiedMilestone(p: any, mId: string, proof: string, op: any) {
        this.awardCalls.push({ p, mId, proof, op });
        return true;
      },
      reconcilePendingMilestone8(p: any, proof: string, op: any) {
        this.reconcile8Calls.push({ p, proof, op });
        return true;
      },
    };

    setAdminMilestonesCompanion(mockCompanion);
  });

  it("chunkText bounds slices to <= 1800 characters", () => {
    const longData = "x".repeat(4000);
    const chunks = chunkText(longData, MAX_CHUNK_LENGTH);
    assert.equal(chunks.length, 3);
    assert.ok(chunks.every(c => c.length <= MAX_CHUNK_LENGTH));
    assert.equal(chunks.join(""), longData);
  });

  it("readAuditRecords and appendAuditRecord enforce 100 bounded FIFO", () => {
    for (let i = 0; i < 105; i++) {
      appendAuditRecord({
        timestamp: i,
        operatorId: "op-1",
        operatorName: "AdminAlex",
        action: "RECONCILE_DISMISS",
        targetId: `op_${i}`,
        reason: `Reason ${i}`,
        status: "COMMITTED",
      });
    }
    const records = readAuditRecords();
    assert.ok(records.length > 0 && records.length <= MAX_AUDIT_RECORDS);
    assert.ok(JSON.stringify(records).length <= 9500);
    assert.equal(records[0].targetId, `op_${105 - records.length}`);
    assert.equal(records.at(-1)?.targetId, "op_104");
  });

  it("rejects non-operator immediately on openRecoveryTools", async () => {
    await openRecoveryTools(mockNonOperator, mockPlatform);
    assert.ok(sentMessages.some(m => m.includes("Access denied")));
  });

  it("rejects fenced operations when bank maintenance mode is OFF", async () => {
    mockPlatform.bank.isMaintenance = () => false;
    await openRecoveryTools(mockOperator, mockPlatform, undefined, "fenced");
    assert.ok(sentMessages.some(m => m.includes("MAINTENANCE mode")));
  });

  it("aborts fenced reconciliation if operator permissions drop mid-form", async () => {
    formShowQueue.push(async () => {
      mockOperator.playerPermissionLevel = PlayerPermissionLevel.Member;
      return { canceled: false, formValues: [0, 0, "Detailed verification proof text"] };
    });

    await openRecoveryTools(mockOperator, mockPlatform, undefined, "fenced");
    assert.ok(sentMessages.some(m => m.includes("Operator status lost")));
  });

  it("rejects reconciliation if reason is insufficient (< 8 chars)", async () => {
    formShowQueue.push(async () => ({
      canceled: false,
      formValues: [0, 0, "short"],
    }));

    await openRecoveryTools(mockOperator, mockPlatform, undefined, "fenced");
    assert.ok(sentMessages.some(m => m.includes("Substantive investigation reason required")));
  });

  it("cancels reconciliation cleanly with zero mutation on abort", async () => {
    let reconcileCalled = false;
    mockPlatform.engine.reconcileFencedOperation = () => { reconcileCalled = true; return { ok: true }; };

    formShowQueue.push(async () => ({
      canceled: false,
      formValues: [0, 1, "Valid external offline proof 123"],
    }));
    formShowQueue.push(async () => ({
      canceled: false,
      selection: 1,
    }));

    await openRecoveryTools(mockOperator, mockPlatform, undefined, "fenced");
    assert.equal(reconcileCalled, false);
    assert.ok(sentMessages.some(m => m.includes("Reconciliation canceled by operator")));
  });

  it("fails closed if audit storage throws before mutation", async () => {
    let reconcileCalled = false;
    mockPlatform.engine.reconcileFencedOperation = () => { reconcileCalled = true; return { ok: true }; };

    (world as any).setDynamicProperty = () => { throw new Error("Storage quota exceeded"); };

    formShowQueue.push(async () => ({
      canceled: false,
      formValues: [0, 1, "Verified bank escrow state 889"],
    }));
    formShowQueue.push(async () => ({
      canceled: false,
      selection: 0,
    }));

    await openRecoveryTools(mockOperator, mockPlatform, undefined, "fenced");
    assert.equal(reconcileCalled, false);
    assert.ok(sentMessages.some(m => m.includes("CRITICAL AUDIT FAILURE")));
  });

  it("commits fenced reconciliation and logs ATTEMPTED and COMMITTED records", async () => {
    let capturedParams: any = null;
    mockPlatform.engine.reconcileFencedOperation = (admin: string, opId: string, dec: string, r: string) => {
      capturedParams = { admin, opId, dec, r };
      return { ok: true };
    };

    formShowQueue.push(async () => ({
      canceled: false,
      formValues: [0, 1, "Verified ledger invariant discrepancy 440"],
    }));
    formShowQueue.push(async () => ({
      canceled: false,
      selection: 0,
    }));

    await openRecoveryTools(mockOperator, mockPlatform, undefined, "fenced");
    assert.deepEqual(capturedParams, {
      admin: "AdminAlex",
      opId: "op_fence_101",
      dec: "RESOLVE",
      r: "Verified ledger invariant discrepancy 440",
    });

    const logs = readAuditRecords();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].status, "ATTEMPTED");
    assert.equal(logs[1].status, "COMMITTED");
  });

  it("milestone #8 rejects if account lacks hasListedBefore + pending", async () => {
    formShowQueue.push(async () => ({ canceled: false, selection: 3 }));
    formShowQueue.push(async () => ({
      canceled: false,
      formValues: ["acct_not_pending", "Verified offline BA ack"],
    }));

    await openRecoveryTools(mockOperator, mockPlatform, undefined, "milestones");
    assert.equal(mockCompanion.reconcile8Calls.length, 0);
    assert.ok(sentMessages.some(m => m.includes("hasListedBefore=true and firstListingMilestonePending=true")));
  });

  it("milestone #8 executes and sends request to BA when proof and pending present", async () => {
    formShowQueue.push(async () => ({ canceled: false, selection: 3 }));
    formShowQueue.push(async () => ({
      canceled: false,
      formValues: ["acct_with_pending", "Audited BA milestone proof 771"],
    }));

    await openRecoveryTools(mockOperator, mockPlatform, undefined, "milestones");
    assert.equal(mockCompanion.reconcile8Calls.length, 1);
    assert.ok(sentMessages.some(m => m.includes("Existing BA completion reconciled")));
  });

  it("milestone #2/#4/#6 dispatches awardVerifiedMilestone with Request sent to BA", async () => {
    formShowQueue.push(async () => ({ canceled: false, selection: 0 }));
    formShowQueue.push(async () => ({
      canceled: false,
      formValues: ["AdminAlex", "Manual operator chat log proof 99"],
    }));

    await openRecoveryTools(mockOperator, mockPlatform, undefined, "milestones");
    assert.equal(mockCompanion.awardCalls.length, 1);
    assert.equal(mockCompanion.awardCalls[0].mId, "server_milestones:loud_and_clear");
    assert.ok(sentMessages.some(m => m.includes("Request sent to BA")));
  });
});
