import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { ActionFormData, FormCancelationReason, MessageFormData, ModalFormData } from "@minecraft/server-ui";
import { createMockPlatform, MockPlayer } from "./mock_minecraft.js";
import { openCardUI } from "../../src/gameplay/card_ui.js";
import { formatRecoveryReason, openTellerMenu } from "../../src/gameplay/teller_ui.js";
import { BANK_CARD_OWNER_PROPERTY } from "../../src/gameplay/bank_access.js";
import { SessionManager } from "../../src/gameplay/validation.js";
import { itemIcon } from "../../src/gameplay/item_presentation.js";
import { serviceUiFixture } from "./service_fixture.js";

type CapturedForm =
  | { kind: "action"; title: string; body: string; buttons: { text: string; icon?: string }[] }
  | { kind: "modal"; title: string; controls: any[] }
  | { kind: "message"; title: string; body: string; btn1: string; btn2: string };

interface QueuedResponse {
  kind: "action" | "modal" | "message";
  response: any;
}

describe("Stage 3A Teller Stock Forms & Copy", () => {
  const captured: CapturedForm[] = [];
  const queue: QueuedResponse[] = [];

  beforeEach(() => {
    captured.length = 0;
    queue.length = 0;

    ActionFormData.prototype.show = async function () {
      const form = this as any;
      captured.push({
        kind: "action",
        title: form.titleText ?? "",
        body: form.bodyText ?? "",
        buttons: [...(form.buttons ?? [])],
      });
      const next = queue.shift();
      if (!next || next.kind !== "action") return { canceled: true, selection: undefined };
      return next.response;
    };

    ModalFormData.prototype.show = async function () {
      const form = this as any;
      captured.push({
        kind: "modal",
        title: form.titleText ?? "",
        controls: [...(form.controls ?? [])],
      });
      const next = queue.shift();
      if (!next || next.kind !== "modal") return { canceled: true, formValues: undefined };
      return next.response;
    };

    MessageFormData.prototype.show = async function () {
      const form = this as any;
      captured.push({
        kind: "message",
        title: form.titleText ?? "",
        body: form.bodyText ?? "",
        btn1: form.btn1 ?? "",
        btn2: form.btn2 ?? "",
      });
      const next = queue.shift();
      if (!next || next.kind !== "message") return { canceled: true, selection: undefined };
      return next.response;
    };
  });

  it("deposit slider shows usable diamonds and live exchange rate; review shows quantity, exchange and credit", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("dep-user", "Alice");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    env.engine.getOrCreateAccount(accountId, player.name);
    player.inventoryItems[0] = { typeId: "minecraft:diamond", amount: 7 };

    queue.push({ kind: "action", response: { canceled: false, selection: 0 } }); // Deposit
    queue.push({ kind: "modal", response: { canceled: false, formValues: [3] } }); // 3 diamonds
    queue.push({ kind: "message", response: { canceled: false, selection: 0 } }); // Confirm Deposit
    queue.push({ kind: "message", response: { canceled: false, selection: 1 } }); // Close receipt

    await openTellerMenu(player as any, env.platform);

    const modal = captured.find((f) => f.kind === "modal") as Extract<CapturedForm, { kind: "modal" }>;
    assert.ok(modal);
    assert.equal(modal.title, "Deposit Diamonds");
    assert.equal(modal.controls[0].type, "slider");
    assert.equal(modal.controls[0].min, 1);
    assert.equal(modal.controls[0].max, 7);
    assert.match(modal.controls[0].label, /Usable: 7/);
    assert.match(modal.controls[0].label, /1 diamond = 10 coins/);

    const confirm = captured.find((f) => f.kind === "message" && f.title === "Bank · Confirm deposit") as Extract<CapturedForm, { kind: "message" }>;
    assert.ok(confirm);
    assert.match(confirm.body, /3 diamonds/);
    assert.match(confirm.body, /1 diamond = 10 coins/);
    assert.match(confirm.body, /\+30 coins/);
    assert.match(confirm.body, /Available balance after deposit:.*30 coins/);
    assert.equal(confirm.btn1, "Confirm Deposit");
    assert.equal(confirm.btn2, "Cancel");

    const bal = env.engine.getBalance(accountId);
    assert.equal(bal.ok && bal.value.coins, 30);
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("deposit slider uses live config exchange rate and caps usable diamonds by balance headroom", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("dep-cap", "Alice2");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    const acc = env.engine.getOrCreateAccount(accountId, player.name);
    acc.coins = 50;
    acc.revision++;
    player.inventoryItems[0] = { typeId: "minecraft:diamond", amount: 10 };
    const realConfig = env.engine.getConfig();
    env.engine.getConfig = () => ({ ...realConfig, diamondToCoinRate: 20, maxBalanceCoins: 130 });

    // Remaining headroom: 130 - 50 = 80 coins => usable max = 4 diamonds at 20 coins/diamond
    queue.push({ kind: "action", response: { canceled: false, selection: 0 } });
    queue.push({ kind: "modal", response: { canceled: false, formValues: [2] } });
    queue.push({ kind: "message", response: { canceled: false, selection: 1 } }); // Cancel

    await openTellerMenu(player as any, env.platform);

    const modal = captured.find((f) => f.kind === "modal") as Extract<CapturedForm, { kind: "modal" }>;
    assert.ok(modal);
    assert.equal(modal.controls[0].max, 4);
    assert.match(modal.controls[0].label, /Usable: 4/);
    assert.match(modal.controls[0].label, /1 diamond = 20 coins/);

    const confirm = captured.find((f) => f.kind === "message" && f.title === "Bank · Confirm deposit") as Extract<CapturedForm, { kind: "message" }>;
    assert.ok(confirm);
    assert.match(confirm.body, /2 diamonds/);
    assert.match(confirm.body, /1 diamond = 20 coins/);
    assert.match(confirm.body, /\+40 coins/);
    assert.equal(env.engine.getBalance(accountId).ok && (env.engine.getBalance(accountId) as any).value.coins, 50);
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("withdrawal slider shows usable max and all-in cost; review shows debit, fee, balance after and space instruction", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("wdr-user", "Bob");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    player.inventoryItems[0] = { typeId: "minecraft:diamond", amount: 5 };
    assert.equal(env.engine.deposit(accountId, 5).ok, true);
    const realConfig = env.engine.getConfig();
    env.engine.getConfig = () => ({ ...realConfig, storageBackend: "cow" });

    // Balance 50 coins -> usable max at 11 coins each is 4 diamonds
    queue.push({ kind: "action", response: { canceled: false, selection: 1 } }); // Withdraw
    queue.push({ kind: "modal", response: { canceled: false, formValues: [2] } }); // 2 diamonds
    queue.push({ kind: "message", response: { canceled: false, selection: 0 } }); // Confirm Withdrawal
    queue.push({ kind: "message", response: { canceled: false, selection: 1 } }); // Close receipt

    await openTellerMenu(player as any, env.platform);

    const modal = captured.find((f) => f.kind === "modal") as Extract<CapturedForm, { kind: "modal" }>;
    assert.ok(modal);
    assert.equal(modal.title, "Withdraw Diamonds");
    assert.equal(modal.controls[0].type, "slider");
    assert.equal(modal.controls[0].min, 1);
    assert.equal(modal.controls[0].max, 4);
    assert.match(modal.controls[0].label, /Usable max: 4/);
    assert.match(modal.controls[0].label, /11 coins per diamond/);
    assert.match(modal.controls[0].label, /1-coin fee/);

    const confirm = captured.find((f) => f.kind === "message" && f.title === "Bank · Confirm withdrawal") as Extract<CapturedForm, { kind: "message" }>;
    assert.ok(confirm);
    assert.match(confirm.body, /2 diamonds/);
    assert.match(confirm.body, /-22 coins/);
    assert.match(confirm.body, /Included withdrawal fee:.*2 coins/);
    assert.match(confirm.body, /Available balance after withdrawal:.*28 coins/);
    assert.match(confirm.body, /inventory space/i);
    assert.equal(confirm.btn1, "Confirm Withdrawal");
    assert.equal(confirm.btn2, "Cancel");
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("earnings review shows pending amount and resulting available balance without implying wealth/rank change", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("earn-user", "Cara");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    const acc = env.engine.getOrCreateAccount(accountId, player.name);
    acc.coins = 25;
    acc.pendingCoins = 40;
    acc.revision++;

    queue.push({ kind: "action", response: { canceled: false, selection: 3 } }); // Collect earnings
    queue.push({ kind: "message", response: { canceled: false, selection: 1 } }); // Cancel

    await openTellerMenu(player as any, env.platform);

    const confirm = captured.find((f) => f.kind === "message" && f.title === "Collect earnings") as Extract<CapturedForm, { kind: "message" }>;
    assert.ok(confirm);
    assert.match(confirm.body, /Pending earnings:.*40 coins/);
    assert.match(confirm.body, /Available balance after collection:.*65 coins/);
    assert.match(confirm.body, /total wealth and leaderboard rank stay the same/i);
    assert.equal(env.engine.getBalance(accountId).ok && (env.engine.getBalance(accountId) as any).value.pendingCoins, 40);
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("in-inventory Server Card stock notice identifies paired reusable card, free/no-column rule, and Back/Close while preserving ownership", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("card-user", "Dan");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    env.engine.getOrCreateAccount(accountId, player.name);
    const realConfig = env.engine.getConfig();
    env.engine.getConfig = () => ({ ...realConfig, storageBackend: "cow" });

    // Place a paired Server Card AND a foreign player's card in inventory
    const ownProps = new Map<string, unknown>([[BANK_CARD_OWNER_PROPERTY, accountId]]);
    const foreignProps = new Map<string, unknown>([[BANK_CARD_OWNER_PROPERTY, "acc_other"]]);
    player.inventoryItems[0] = {
      typeId: "economy:bank_card",
      amount: 1,
      getDynamicProperty: (k: string) => ownProps.get(k),
      setDynamicProperty: (k: string, v: unknown) => ownProps.set(k, v),
    } as any;
    player.inventoryItems[1] = {
      typeId: "economy:bank_card",
      amount: 1,
      getDynamicProperty: (k: string) => foreignProps.get(k),
      setDynamicProperty: (k: string, v: unknown) => foreignProps.set(k, v),
    } as any;

    queue.push({ kind: "action", response: { canceled: false, selection: 4 } }); // Activate or replace card
    queue.push({ kind: "message", response: { canceled: false, selection: 0 } }); // Back to Teller
    queue.push({ kind: "action", response: { canceled: true } }); // Close teller on reopen

    await openTellerMenu(player as any, env.platform);

    const notice = captured.find((f) => f.kind === "message" && f.title === "Server Card In Inventory") as Extract<CapturedForm, { kind: "message" }>;
    assert.ok(notice, "Must show Server Card In Inventory notice in cow mode");
    assert.match(notice.body, /reusable Server Card/i);
    assert.match(notice.body, /paired to your account/i);
    assert.match(notice.body, /free/i);
    assert.match(notice.body, /no stall or storage column/i);
    assert.match(notice.body, /replacement/i);
    assert.equal(notice.btn1, "Back to Teller");
    assert.equal(notice.btn2, "Close");
    assert.equal(captured.filter((f) => f.kind === "action" && f.title === "Bank · Teller").length, 2);
    assert.equal(env.engine.getAccount(accountId)?.bankCardActivated, true);
    assert.equal(foreignProps.get(BANK_CARD_OWNER_PROPERTY), "acc_other", "Foreign card ownership must be preserved");
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("Pending Recoveries maps all required reason codes to plain copy and hides raw codes and internal keys", () => {
    assert.equal(formatRecoveryReason("BUY_PARTIAL_DELIVERY_REMAINDER"), "Part of a purchase didn’t fit in your inventory");
    assert.equal(formatRecoveryReason("DELIST_PARTIAL_DELIVERY_REMAINDER"), "Part of a removed listing didn’t fit");
    assert.equal(formatRecoveryReason("STALL_ABANDONED"), "Your stall closed, so its stock was returned");
    assert.equal(formatRecoveryReason("STALL_FORECLOSED: unpaid upkeep"), "Your stall closed, so its stock was returned");
    assert.equal(formatRecoveryReason("PACK_LISTING_INCOMPLETE_REAL_STOCK"), "A pack listing was missing stock, so its items were returned");
    assert.equal(
      formatRecoveryReason("BUY_DELIVERY_AMBIGUITY: inventory threw [REVIEWED: APPROVE by op1: column_4]"),
      "A delivery couldn’t be confirmed, so it’s held safely for you"
    );
    assert.equal(formatRecoveryReason("CLAIM_PARTIAL_AMBIGUITY: count mismatch"), "A delivery couldn’t be confirmed, so it’s held safely for you");
    assert.equal(formatRecoveryReason("LEGACY_UNKNOWN_CODE_99"), "Held safely for your account");
    assert.equal(formatRecoveryReason(undefined), "Held safely for your account");
  });

  it("Pending Recoveries paginates stock rows with item icons, friendly names, plain reasons, safe Back/Cancel and real claim", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("rec-user", "Eve");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    env.engine.getOrCreateAccount(accountId, player.name);

    const escrow = (env.engine as any).escrowPort;
    const ledger = env.engine.getLedger();
    const reasons = [
      "BUY_PARTIAL_DELIVERY_REMAINDER",
      "DELIST_PARTIAL_DELIVERY_REMAINDER",
      "STALL_ABANDONED",
      "STALL_FORECLOSED: unpaid",
      "PACK_LISTING_INCOMPLETE_REAL_STOCK",
      "BUY_DELIVERY_AMBIGUITY: timeout [REVIEWED: APPROVE by admin_op: column_3]",
      "LEGACY_CUSTOM_REASON",
      "BUY_PARTIAL_DELIVERY_REMAINDER",
      "STALL_ABANDONED",
    ];
    for (let i = 0; i < 9; i++) {
      const slotKey = `esc_stall_01_lot_${i}`;
      const typeId = i === 8 ? "minecraft:diamond_sword" : "minecraft:diamond";
      escrow.deposit(slotKey, { typeId, amount: i + 1 });
      ledger.recoveries.set(`rec_secret_${i}`, {
        recoveryId: `rec_secret_${i}`,
        originStallId: "stall_01",
        ownerAccountId: accountId,
        opId: `op_secret_${i}`,
        escrowSlotKey: slotKey,
        itemPreview: { typeId, amount: i + 1 },
        count: i + 1,
        reason: reasons[i],
        status: "PENDING",
        createdAt: 1000 + i,
      });
    }

    queue.push({ kind: "action", response: { canceled: false, selection: 6 } }); // Recover items
    queue.push({ kind: "action", response: { canceled: false, selection: 8 } }); // Next page (8 items + Next + Back -> index 8 is Next)
    queue.push({ kind: "action", response: { canceled: false, selection: 0 } }); // Item 9 (9 x Diamond Sword) on Page 2
    queue.push({ kind: "message", response: { canceled: false, selection: 1 } }); // Cancel on confirm -> back to Page 2
    queue.push({ kind: "action", response: { canceled: false, selection: 0 } }); // Select Item 9 again on Page 2
    queue.push({ kind: "message", response: { canceled: false, selection: 0 } }); // Confirm Claim into inventory

    await openTellerMenu(player as any, env.platform);

    const recoveryPages = captured.filter((f) => f.kind === "action" && f.title === "Pending Item Recoveries") as Extract<CapturedForm, { kind: "action" }>[];
    assert.equal(recoveryPages.length, 3, "Page 1, Page 2, and Page 2 again after Cancel");

    assert.match(recoveryPages[0].body, /Page 1 of 2/);
    assert.equal(recoveryPages[0].buttons[0].icon, itemIcon("minecraft:diamond"));
    assert.match(recoveryPages[0].buttons[0].text, /^1 × Diamond/);
    assert.equal(recoveryPages[0].buttons[8].text, "Next page");
    assert.equal(recoveryPages[0].buttons[9].text, "Back");

    assert.match(recoveryPages[1].body, /Page 2 of 2/);
    assert.equal(recoveryPages[1].buttons[0].icon, itemIcon("minecraft:diamond_sword"));
    assert.match(recoveryPages[1].buttons[0].text, /^9 × Diamond Sword/);
    assert.equal(recoveryPages[1].buttons[1].text, "Previous page");
    assert.equal(recoveryPages[1].buttons[2].text, "Back");

    const allUiText = [
      ...captured.flatMap((f) => f.kind === "action" ? [f.title, f.body, ...f.buttons.map((b) => b.text)] : f.kind === "message" ? [f.title, f.body, f.btn1, f.btn2] : [f.title]),
      ...player.messagesSent,
    ].join("\n");
    for (const forbidden of [
      "BUY_PARTIAL_DELIVERY_REMAINDER",
      "DELIST_PARTIAL_DELIVERY_REMAINDER",
      "STALL_ABANDONED",
      "STALL_FORECLOSED",
      "PACK_LISTING_INCOMPLETE_REAL_STOCK",
      "BUY_DELIVERY_AMBIGUITY",
      "LEGACY_CUSTOM_REASON",
      "rec_secret_",
      "op_secret_",
      "esc_stall_01",
      "column_3",
      "admin_op",
      "minecraft:diamond_sword",
    ]) {
      assert.equal(allUiText.includes(forbidden), false, `Player UI must never expose: ${forbidden}`);
    }

    const claimConfirm = captured.find((f) => f.kind === "message" && f.title === "Bank · Claim recovery item") as Extract<CapturedForm, { kind: "message" }>;
    assert.ok(claimConfirm);
    assert.match(claimConfirm.body, /Diamond Sword/);
    assert.match(claimConfirm.body, /9 items/);
    assert.match(claimConfirm.body, /Your stall closed, so its stock was returned/);
    assert.match(claimConfirm.body, /inventory space/i);
    assert.equal(claimConfirm.btn1, "Claim into inventory");
    assert.equal(claimConfirm.btn2, "Cancel");

    assert.equal(ledger.recoveries.get("rec_secret_8")?.status, "CLAIMED");
    assert.equal(player.inventoryItems.some((it) => it?.typeId === "minecraft:diamond_sword" && it.amount === 9), true);
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("aborts recovery claim without engine mutation if entry changes or is claimed during confirmation", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("rec-stale", "Frank");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    env.engine.getOrCreateAccount(accountId, player.name);

    const escrow = (env.engine as any).escrowPort;
    const slotKey = "esc_stall_01_lot_stale";
    escrow.deposit(slotKey, { typeId: "minecraft:emerald", amount: 4 });
    const entry = {
      recoveryId: "rec_stale_1",
      originStallId: "stall_01",
      ownerAccountId: accountId,
      opId: "op_stale_1",
      escrowSlotKey: slotKey,
      itemPreview: { typeId: "minecraft:emerald", amount: 4 },
      count: 4,
      reason: "DELIST_PARTIAL_DELIVERY_REMAINDER",
      status: "PENDING" as const,
      createdAt: 1000,
    };
    env.engine.getLedger().recoveries.set(entry.recoveryId, entry);

    let claimCalls = 0;
    const origClaim = env.engine.claimRecoveryItem.bind(env.engine);
    env.engine.claimRecoveryItem = (acc, id) => { claimCalls++; return origClaim(acc, id); };

    const origMsgShow = MessageFormData.prototype.show;
    MessageFormData.prototype.show = async function () {
      entry.count = 2;
      return { canceled: false, selection: 0 } as any;
    };

    try {
      queue.push({ kind: "action", response: { canceled: false, selection: 6 } });
      queue.push({ kind: "action", response: { canceled: false, selection: 0 } });
      await openTellerMenu(player as any, env.platform);
    } finally {
      MessageFormData.prototype.show = origMsgShow;
    }

    assert.equal(claimCalls, 0, "Stale recovery must not call claimRecoveryItem");
    assert.equal(player.messagesSent.some((m) => m.includes("changed before confirmation")), true);
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("Pending Recoveries Back returns to Teller and busy confirmation exits cleanly", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("rec-back", "Grace");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    env.engine.getOrCreateAccount(accountId, player.name);

    const escrow = (env.engine as any).escrowPort;
    const slotKey = "esc_stall_01_lot_back";
    escrow.deposit(slotKey, { typeId: "minecraft:iron_ingot", amount: 3 });
    env.engine.getLedger().recoveries.set("rec_back_1", {
      recoveryId: "rec_back_1",
      originStallId: "stall_01",
      ownerAccountId: accountId,
      opId: "op_back_1",
      escrowSlotKey: slotKey,
      itemPreview: { typeId: "minecraft:iron_ingot", amount: 3 },
      count: 3,
      reason: "PACK_LISTING_INCOMPLETE_REAL_STOCK",
      status: "PENDING",
      createdAt: 1000,
    });

    queue.push({ kind: "action", response: { canceled: false, selection: 6 } }); // Recover
    queue.push({ kind: "action", response: { canceled: false, selection: 1 } }); // Back on Pending Item Recoveries
    queue.push({ kind: "action", response: { canceled: false, selection: 6 } }); // Recover again from reopened Teller
    queue.push({ kind: "action", response: { canceled: false, selection: 0 } }); // Select item
    queue.push({ kind: "message", response: { canceled: true, cancelationReason: FormCancelationReason.UserBusy } }); // Busy exits cleanly

    await openTellerMenu(player as any, env.platform);

    assert.equal(captured.filter((f) => f.kind === "action" && f.title === "Bank · Teller").length, 2);
    assert.equal(env.engine.getLedger().recoveries.get("rec_back_1")?.status, "PENDING");
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("Pending Recoveries reports blocked deliveries safely when none are ready and formats composite cargo cleanly", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("rec-blocked", "Hank");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    env.engine.getOrCreateAccount(accountId, player.name);

    const ledger = env.engine.getLedger();
    ledger.recoveries.set("rec_blocked_1", {
      recoveryId: "rec_blocked_1",
      originStallId: "stall_01",
      ownerAccountId: accountId,
      opId: "op_blocked_1",
      escrowSlotKey: "",
      itemPreview: { typeId: "minecraft:diamond", amount: 5 },
      count: 5,
      reason: "BUY_DELIVERY_AMBIGUITY: vault error column_9",
      status: "BLOCKED",
      createdAt: 1000,
    });

    queue.push({ kind: "action", response: { canceled: false, selection: 6 } }); // Recover
    queue.push({ kind: "message", response: { canceled: false, selection: 1 } }); // Close

    await openTellerMenu(player as any, env.platform);

    const emptyNotice = captured.find((f) => f.kind === "message" && f.title === "Item Recovery Vault") as Extract<CapturedForm, { kind: "message" }>;
    assert.ok(emptyNotice);
    assert.match(emptyNotice.body, /1 held delivery is awaiting operator review/);
    assert.equal(emptyNotice.body.includes("BUY_DELIVERY_AMBIGUITY"), false);
    assert.equal(emptyNotice.body.includes("column_9"), false);
    assert.equal(emptyNotice.body.includes("rec_blocked_1"), false);
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("Teller Transfer Back reopens Teller once in the same session, while native X exits cleanly without moving coins", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("teller-tr-back", "Alice");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const senderId = env.platform.account(player as any);
    const alice = env.engine.getOrCreateAccount(senderId, "Alice");
    alice.coins = 100;
    alice.bankCardActivated = true;
    alice.revision++;
    const bob = env.engine.getOrCreateAccount("acc_bob", "Bob");
    bob.coins = 10;
    const cardProps = new Map<string, unknown>([[BANK_CARD_OWNER_PROPERTY, senderId]]);
    player.inventoryItems[0] = {
      typeId: "economy:bank_card",
      amount: 1,
      getDynamicProperty: (k: string) => cardProps.get(k),
      setDynamicProperty: (k: string, v: unknown) => cardProps.set(k, v),
    } as any;
    const realConfig = env.engine.getConfig();
    env.engine.getConfig = () => ({ ...realConfig, storageBackend: "cow" });

    const seenTokens: Array<{ title: string; token: number | undefined }> = [];
    const origActionShow = ActionFormData.prototype.show;
    ActionFormData.prototype.show = async function () {
      const form = this as any;
      seenTokens.push({ title: form.titleText ?? "", token: SessionManager.token(player as any) });
      return origActionShow.call(this, player as any);
    };

    try {
      // 1. Explicit Back on Transfer recipient list -> reopens Teller once in same session
      queue.push({ kind: "action", response: { canceled: false, selection: 2 } }); // Transfer coins
      queue.push({ kind: "action", response: { canceled: false, selection: 1 } }); // Back on recipient list (Bob=0, Back=1)
      queue.push({ kind: "action", response: { canceled: false, selection: 9 } }); // Close Teller (or let native X close)

      await openTellerMenu(player as any, env.platform);

      assert.deepEqual(
        seenTokens.map((s) => s.title),
        ["Bank · Teller", "Bank · Transfer coins", "Bank · Teller"]
      );
      assert.ok(seenTokens[0].token !== undefined);
      assert.equal(seenTokens[1].token, seenTokens[0].token);
      assert.equal(seenTokens[2].token, seenTokens[0].token);
      assert.equal(env.engine.getAccount(senderId)?.coins, 100);
      assert.equal(env.engine.getAccount("acc_bob")?.coins, 10);
      assert.equal(SessionManager.isBusy(player as any), false);

      // 2. Native X close on Transfer recipient list -> exits without reopening Teller
      captured.length = 0;
      seenTokens.length = 0;
      queue.push({ kind: "action", response: { canceled: false, selection: 2 } }); // Transfer coins
      queue.push({ kind: "action", response: { canceled: true, cancelationReason: FormCancelationReason.UserClosed } }); // Native X

      await openTellerMenu(player as any, env.platform);

      assert.deepEqual(
        seenTokens.map((s) => s.title),
        ["Bank · Teller", "Bank · Transfer coins"]
      );
      assert.equal(env.engine.getAccount(senderId)?.coins, 100);
      assert.equal(env.engine.getAccount("acc_bob")?.coins, 10);
      assert.equal(SessionManager.isBusy(player as any), false);
    } finally {
      ActionFormData.prototype.show = origActionShow;
    }
  });

  it("Teller Services Back reopens Teller once in the same session, while native X exits cleanly", async () => {
    const f = serviceUiFixture();
    SessionManager.release(f.player as any);
    const seenTokens: Array<{ title: string; token: number | undefined }> = [];
    const origActionShow = ActionFormData.prototype.show;
    ActionFormData.prototype.show = async function () {
      const form = this as any;
      seenTokens.push({ title: form.titleText ?? "", token: SessionManager.token(f.player as any) });
      return origActionShow.call(this, f.player as any);
    };

    try {
      // 1. Explicit Back on Services -> reopens Teller once in same session
      queue.push({ kind: "action", response: { canceled: false, selection: 5 } }); // Services
      queue.push({ kind: "action", response: { canceled: false, selection: 3 } }); // Back on Services
      queue.push({ kind: "action", response: { canceled: true, cancelationReason: FormCancelationReason.UserClosed } }); // Close reopened Teller

      await openTellerMenu(f.player as any, f.platform);

      assert.deepEqual(
        seenTokens.map((s) => s.title),
        ["Bank · Teller", "Bank · Services", "Bank · Teller"]
      );
      assert.ok(seenTokens[0].token !== undefined);
      assert.equal(seenTokens[1].token, seenTokens[0].token);
      assert.equal(seenTokens[2].token, seenTokens[0].token);
      assert.equal(f.services.binding(f.account), undefined);
      assert.equal(f.engine.getAccount(f.account)?.coins, 100);
      assert.equal(SessionManager.isBusy(f.player as any), false);

      // 2. Native X on Services -> exits without reopening Teller
      seenTokens.length = 0;
      queue.push({ kind: "action", response: { canceled: false, selection: 5 } }); // Services
      queue.push({ kind: "action", response: { canceled: true, cancelationReason: FormCancelationReason.UserClosed } }); // Native X

      await openTellerMenu(f.player as any, f.platform);

      assert.deepEqual(
        seenTokens.map((s) => s.title),
        ["Bank · Teller", "Bank · Services"]
      );
      assert.equal(f.services.binding(f.account), undefined);
      assert.equal(f.engine.getAccount(f.account)?.coins, 100);
      assert.equal(SessionManager.isBusy(f.player as any), false);
    } finally {
      ActionFormData.prototype.show = origActionShow;
    }
  });

  it("Card Transfer Back reopens Server Card once in the same session and never opens Teller; native X exits cleanly", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("card-tr-back", "Alice");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const senderId = env.platform.account(player as any);
    const alice = env.engine.getOrCreateAccount(senderId, "Alice");
    alice.coins = 100;
    alice.bankCardActivated = true;
    alice.revision++;
    const bob = env.engine.getOrCreateAccount("acc_bob", "Bob");
    bob.coins = 10;
    const cardProps = new Map<string, unknown>([[BANK_CARD_OWNER_PROPERTY, senderId]]);
    player.inventoryItems[0] = {
      typeId: "economy:bank_card",
      amount: 1,
      getDynamicProperty: (k: string) => cardProps.get(k),
      setDynamicProperty: (k: string, v: unknown) => cardProps.set(k, v),
    } as any;
    const realConfig = env.engine.getConfig();
    env.engine.getConfig = () => ({ ...realConfig, storageBackend: "cow" });

    const seenTokens: Array<{ title: string; token: number | undefined }> = [];
    const origActionShow = ActionFormData.prototype.show;
    ActionFormData.prototype.show = async function () {
      const form = this as any;
      seenTokens.push({ title: form.titleText ?? "", token: SessionManager.token(player as any) });
      return origActionShow.call(this, player as any);
    };

    try {
      // 1. Explicit Back on Card Transfer -> reopens Server Card once (never Teller)
      // Server Card buttons in cow mode: 0=Wealth Rankings, 1=My profile, 2=Transfer Coins, 3=Ready to collect, ...
      queue.push({ kind: "action", response: { canceled: false, selection: 2 } }); // Transfer Coins
      queue.push({ kind: "action", response: { canceled: false, selection: 1 } }); // Back on recipient list
      queue.push({ kind: "action", response: { canceled: true, cancelationReason: FormCancelationReason.UserClosed } }); // Close reopened Server Card

      await openCardUI(player as any, env.platform);

      assert.deepEqual(
        seenTokens.map((s) => s.title),
        ["Server Card", "Bank · Transfer coins", "Server Card"]
      );
      assert.equal(seenTokens.some((s) => s.title.includes("Teller")), false);
      assert.ok(seenTokens[0].token !== undefined);
      assert.equal(seenTokens[1].token, seenTokens[0].token);
      assert.equal(seenTokens[2].token, seenTokens[0].token);
      assert.equal(env.engine.getAccount(senderId)?.coins, 100);
      assert.equal(env.engine.getAccount("acc_bob")?.coins, 10);
      assert.equal(SessionManager.isBusy(player as any), false);

      // 2. Native X on Card Transfer -> exits without reopening Server Card
      seenTokens.length = 0;
      queue.push({ kind: "action", response: { canceled: false, selection: 2 } }); // Transfer Coins
      queue.push({ kind: "action", response: { canceled: true, cancelationReason: FormCancelationReason.UserClosed } }); // Native X

      await openCardUI(player as any, env.platform);

      assert.deepEqual(
        seenTokens.map((s) => s.title),
        ["Server Card", "Bank · Transfer coins"]
      );
      assert.equal(env.engine.getAccount(senderId)?.coins, 100);
      assert.equal(env.engine.getAccount("acc_bob")?.coins, 10);
      assert.equal(SessionManager.isBusy(player as any), false);
    } finally {
      ActionFormData.prototype.show = origActionShow;
    }
  });

  it("Close-only Teller notices show one real Close button without OK and release session cleanly", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("teller-close-notice", "Ivy");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    env.engine.getOrCreateAccount(accountId, player.name);

    const origGetBalance = env.engine.getBalance.bind(env.engine);
    env.engine.getBalance = () => ({ ok: false, error: { code: "NOT_FOUND", message: "Account ledger offline" } } as any);

    // 1. Top-level Account Unavailable notice uses one-button ActionFormData ("Close")
    queue.push({ kind: "action", response: { canceled: false, selection: 0 } });
    await openTellerMenu(player as any, env.platform);

    assert.equal(captured.length, 1);
    assert.equal(captured[0].kind, "action");
    const topNotice = captured[0] as Extract<CapturedForm, { kind: "action" }>;
    assert.equal(topNotice.title, "Account Unavailable");
    assert.match(topNotice.body, /Account ledger offline/);
    assert.deepEqual(topNotice.buttons, [{ text: "Close", icon: "textures/ui/cancel" }]);
    assert.equal(captured.some((f) => f.kind === "message"), false);
    assert.equal(SessionManager.isBusy(player as any), false);

    // 2. Withdraw Account Unavailable notice (after opening Teller) also uses one-button Close
    captured.length = 0;
    let balanceChecks = 0;
    env.engine.getBalance = (id: string) => {
      balanceChecks++;
      if (balanceChecks === 1) return origGetBalance(id);
      return { ok: false, error: { code: "UNAVAILABLE", message: "Balance read paused" } } as any;
    };
    queue.push({ kind: "action", response: { canceled: false, selection: 1 } }); // Withdraw
    queue.push({ kind: "action", response: { canceled: false, selection: 0 } }); // Close on Account Unavailable

    await openTellerMenu(player as any, env.platform);

    const withdrawNotice = captured.find((f) => f.kind === "action" && f.title === "Account Unavailable") as Extract<CapturedForm, { kind: "action" }>;
    assert.ok(withdrawNotice);
    assert.match(withdrawNotice.body, /Balance read paused/);
    assert.deepEqual(withdrawNotice.buttons, [{ text: "Close", icon: "textures/ui/cancel" }]);
    assert.equal(captured.some((f) => f.kind === "message"), false);
    assert.equal(SessionManager.isBusy(player as any), false);
  });

  it("Teller Rules & fees preserves existing button order, opens read-only with live config, and handles Back and native X", async () => {
    const env = createMockPlatform();
    const player = new MockPlayer("teller-rules-nav", "Jules");
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    const acc = env.engine.getOrCreateAccount(accountId, player.name);
    acc.coins = 75;
    acc.revision++;
    const realConfig = env.engine.getConfig();
    env.engine.getConfig = () => ({ ...realConfig, storageBackend: "cow", diamondToCoinRate: 18 });

    queue.push({ kind: "action", response: { canceled: false, selection: 12 } }); // Rules & fees
    queue.push({ kind: "action", response: { canceled: false, selection: 0 } }); // Back -> Teller
    queue.push({ kind: "action", response: { canceled: true, cancelationReason: FormCancelationReason.UserClosed } }); // Close Teller

    await openTellerMenu(player as any, env.platform);

    const teller = captured[0] as Extract<CapturedForm, { kind: "action" }>;
    assert.equal(teller.title, "Bank · Teller");
    assert.match(teller.buttons[0].text, /^Deposit diamonds/);
    assert.match(teller.buttons[8].text, /^Ready to collect/);
    assert.match(teller.buttons[12].text, /^Rules & fees/);
    assert.equal(teller.buttons[13].text, "Close");

    const rules = captured[1] as Extract<CapturedForm, { kind: "action" }>;
    assert.equal(rules.title, "Bank · Rules & fees");
    assert.match(rules.body, /1 ordinary diamond = 18 coins/);
    assert.match(rules.body, /Current \(active\): 11 coins per diamond/);
    assert.deepEqual(rules.buttons.map((b) => b.text), ["Back"]);
    assert.equal(captured[2].title, "Bank · Teller");
    assert.equal(env.engine.getAccount(accountId)?.coins, 75);
    assert.equal(SessionManager.isBusy(player as any), false);
  });
});
