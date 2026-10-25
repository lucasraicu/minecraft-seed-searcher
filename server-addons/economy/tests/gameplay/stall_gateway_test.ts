import test from "node:test";
import assert from "node:assert/strict";
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";
import { handleStallInteraction } from "../../src/gameplay/stall_ui.js";

// Shared queued form response pipeline for @minecraft/server-ui
const formQueue: any[] = [];
const shownModals: any[] = [];
function queueResponse(resp: any) {
  formQueue.push(resp);
}

ActionFormData.prototype.show = async function (_player: any) {
  const response = formQueue.shift();
  return typeof response === "function" ? response() : response ?? { canceled: true };
};
MessageFormData.prototype.show = async function (_player: any) {
  const response = formQueue.shift();
  return typeof response === "function" ? response() : response ?? { canceled: true };
};
ModalFormData.prototype.show = async function (_player: any) {
  shownModals.push((this as any).controls);
  const response = formQueue.shift();
  return typeof response === "function" ? response() : response ?? { canceled: true };
};

test("invalid stall name retains draft until correction and makes one claim", async () => {
  formQueue.length = 0;
  shownModals.length = 0;
  const { player } = createFakePlayer({ x: 1, y: 0, z: 1 });
  const { platform, calls } = createFakePlatform();
  queueResponse({ canceled: false, formValues: ["   "] });
  queueResponse({ canceled: false, formValues: [" Corrected Shop "] });
  queueResponse({ canceled: false, selection: 0 });
  await handleStallInteraction(player, {} as any, platform);
  assert.equal(shownModals.length, 2);
  assert.equal(shownModals[1][0].options.defaultValue, "   ");
  assert.equal(calls.claimStall.length, 1);
  assert.equal(calls.claimStall[0].name, "Corrected Shop");
});

test("unaffordable lot never opens a negative-balance purchase confirmation", async () => {
  formQueue.length = 0;
  const { player, messages } = createFakePlayer({ id: "buyer-preview", x: 1, y: 0, z: 1 });
  const { platform, calls, stalls, lots } = createFakePlatform({ buyerCoins: 10 });
  stalls.set("stall-001", { stallId: "stall-001", ownerAccountId: "owner", displayName: "Shop", lotIds: ["expensive"] });
  lots.set("expensive", { lotId: "expensive", stallId: "stall-001", status: "ACTIVE", priceCoins: 80, count: 1, revision: 1, itemPreview: { typeId: "minecraft:diamond" } });
  queueResponse({ canceled: false, selection: 0 });
  queueResponse({ canceled: false, selection: 0 });
  await handleStallInteraction(player, {} as any, platform);
  assert.equal(calls.buyLot.length, 0);
  assert.equal(formQueue.length, 1, "confirmation response must remain unused");
  assert.ok(messages.some(message => message.includes("insufficient coin balance")));
  formQueue.length = 0;
});

function createFakePlayer(opts: {
  id?: string;
  name?: string;
  x?: number;
  y?: number;
  z?: number;
  dimensionId?: string;
  items?: any[];
}) {
  const messages: string[] = [];
  const items = opts.items ? [...opts.items] : [];
  const player: any = {
    id: opts.id ?? "acc-uuid-owner-1",
    name: opts.name ?? "Steve",
    isValid: true,
    location: {
      x: opts.x ?? 0,
      y: opts.y ?? 0,
      z: opts.z ?? 0,
    },
    dimension: {
      id: opts.dimensionId ?? "minecraft:overworld",
    },
    sendMessage(msg: string) {
      messages.push(msg);
    },
    getComponent(id: string) {
      if (id === "minecraft:inventory") {
        return {
          container: {
            size: 36,
            getItem(slot: number) {
              return items[slot];
            },
          },
        };
      }
      return undefined;
    },
  };
  return { player, messages, items };
}

function createFakePlatform(opts?: {
  canMutate?: boolean;
  buyerCoins?: number;
  stalls?: Map<string, any>;
  lots?: Map<string, any>;
}) {
  let canMutate = opts?.canMutate ?? true;
  let coins = opts?.buyerCoins ?? 500;
  const stalls = opts?.stalls ?? new Map();
  const lots = opts?.lots ?? new Map();
  const accounts = new Map<string, any>([
    ["acc-uuid-owner-1", { displayName: "MerchantSteve" }],
    ["acc-uuid-buyer-2", { displayName: "BuyerAlex" }],
  ]);

  const calls = {
    claimStall: [] as any[],
    listLot: [] as any[],
    repriceLot: [] as any[],
    delistLot: [] as any[],
    renameStall: [] as any[],
    abandonStall: [] as any[],
    buyLot: [] as any[],
    refreshDisplays: 0,
  };

  let containerRef: any[] = [];

  const platform: any = {
    account(p: any) {
      return p.id;
    },
    bank: {
      canMutate(_p: any) {
        return canMutate;
      },
      stallAt(_b: any) {
        return {
          id: "stall-001",
          location: { dimension: "minecraft:overworld", x: 0, y: 0, z: 0 },
        };
      },
      refreshDisplays() {
        calls.refreshDisplays++;
      },
    },
    inventory: {
      selectStack(_accountId: string, slot: number) {
        return containerRef[slot] ?? null;
      },
    },
    engine: {
      getConfig() { return {maxLotsPerStall:20}; },
      getLedger() {
        return { stalls, lots };
      },
      getAccount(accId: string) {
        return accounts.get(accId);
      },
      getBalance(_accId: string) {
        return { ok: true, value: { coins } };
      },
      claimStall(accountId: string, stallId: string, name: string, location: any) {
        calls.claimStall.push({ accountId, stallId, name, location });
        return { ok: true, value: { stallId } };
      },
      listLot(accountId: string, stallId: string, itemStack: any, priceCoins: number, count: number) {
        calls.listLot.push({ accountId, stallId, itemStack, priceCoins, count });
        return { ok: true, value: { lotId: "lot-1", firstListingMilestonePending: false } };
      },
      repriceLot(accountId: string, lotId: string, newPrice: number, rev: number) {
        calls.repriceLot.push({ accountId, lotId, newPrice, rev });
        return { ok: true, value: { lotId } };
      },
      delistLot(accountId: string, lotId: string, rev: number) {
        calls.delistLot.push({ accountId, lotId, rev });
        return { ok: true, value: { returnedCount: 1 } };
      },
      renameStall(accountId: string, stallId: string, newName: string) {
        calls.renameStall.push({ accountId, stallId, newName });
        return { ok: true, value: { stallId } };
      },
      abandonStall(accountId: string, stallId: string) {
        calls.abandonStall.push({ accountId, stallId });
        return { ok: true, value: { stallId } };
      },
      buyLot(accountId: string, lotId: string, options: any) {
        calls.buyLot.push({ accountId, lotId, options });
        return { ok: true, value: { quarantined: false, count: 1, priceCoins: options.expectedPrice } };
      },
    },
    setContainer(arr: any[]) {
      containerRef = arr;
    },
    setCoins(c: number) {
      coins = c;
    },
    setCanMutate(m: boolean) {
      canMutate = m;
    },
  };

  return { platform, calls, stalls, lots };
}

test("assertopaqueaccountUUID: claim stall passes exact opaque account UUID to engine boundary", async () => {
  formQueue.length = 0;
  const { player } = createFakePlayer({ id: "acc-uuid-owner-1", x: 1, y: 0, z: 1 });
  const { platform, calls } = createFakePlatform();
  const fakeBlock: any = { location: { x: 0, y: 0, z: 0 } };

  queueResponse({ canceled: false, formValues: ["Opaque Stall"] });
  queueResponse({ canceled: false, selection: 0 });

  await handleStallInteraction(player, fakeBlock, platform);

  assert.equal(calls.claimStall.length, 1);
  assert.equal(calls.claimStall[0].accountId, "acc-uuid-owner-1");
  assert.equal(calls.claimStall[0].stallId, "stall-001");
});

test("swappeditem: rejects listing when item in slot is swapped before confirmation", async () => {
  formQueue.length = 0;
  const diamondItem: any = {
    typeId: "minecraft:diamond",
    amount: 10,
    clone() {
      return { ...this };
    },
  };
  const dirtItem: any = {
    typeId: "minecraft:dirt",
    amount: 10,
    clone() {
      return { ...this };
    },
  };

  const { player, messages, items } = createFakePlayer({
    id: "acc-uuid-owner-1",
    x: 1,
    y: 0,
    z: 1,
    items: [diamondItem],
  });
  const { platform, calls, stalls } = createFakePlatform();
  platform.setContainer(items);
  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds: [],
  });

  queueResponse({ canceled: false, selection: 1 }); // List New Lot
  queueResponse({ canceled: false, formValues: [0, "5", "50"] }); // select slot 0, qty 5
  // Player swaps diamond with dirt while confirmation dialog is open
  queueResponse(() => { items[0] = dirtItem; return { canceled: false, selection: 0 }; }); // Confirm Listing

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(calls.listLot.length, 0, "listLot engine mutation must not be called");
  assert.ok(messages.some((m) => m.includes("moved or modified")), "Player notified of slot modification");
});

test("unchangedlistingactualenginecall: unstackable items (tools/books/maps) are listed with actual opaque stack without rejection", async () => {
  formQueue.length = 0;
  const swordItem: any = {
    typeId: "minecraft:diamond_sword",
    amount: 1,
    getLore() {
      return ["Legendary blade"];
    },
    getComponent(c: string) {
      if (c === "minecraft:durability") return { damage: 5 };
      return undefined;
    },
    clone() {
      return {
        ...this,
        getLore: this.getLore,
        getComponent: this.getComponent,
      };
    },
  };

  const { player, items } = createFakePlayer({
    id: "acc-uuid-owner-1",
    x: 1,
    y: 0,
    z: 1,
    items: [swordItem],
  });
  const { platform, calls, stalls } = createFakePlatform();
  platform.setContainer(items);
  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds: [],
  });

  queueResponse({ canceled: false, selection: 1 }); // List New Lot
  queueResponse({ canceled: false, formValues: [0, "1", "150"] });
  queueResponse({ canceled: false, selection: 0 }); // Confirm

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(calls.listLot.length, 1, "listLot called successfully for unstackable item");
  assert.equal(calls.listLot[0].itemStack, swordItem, "Preserves opaque actual stack reference");
  assert.equal(calls.listLot[0].priceCoins, 150);
});

test("walkawayclaim: rejects claim when player walks away (>8 blocks) before confirmation", async () => {
  formQueue.length = 0;
  const { player, messages } = createFakePlayer({ id: "acc-uuid-owner-1", x: 1, y: 0, z: 1 });
  const { platform, calls } = createFakePlatform();

  queueResponse({ canceled: false, formValues: ["Walkaway Stall"] });
  queueResponse(() => { player.location.x = 25; return { canceled: false, selection: 0 }; });

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(calls.claimStall.length, 0, "Claim must be rejected when player moves away");
  assert.ok(messages.some((m) => m.includes("moved too far")));
});

test("walkawaybuy: rejects purchase when buyer walks away (>8 blocks) before purchase confirmation", async () => {
  formQueue.length = 0;
  const { player, messages } = createFakePlayer({ id: "acc-uuid-buyer-2", x: 1, y: 0, z: 1 });
  const { platform, calls, stalls, lots } = createFakePlatform();
  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds: ["lot-10"],
  });
  lots.set("lot-10", {
    lotId: "lot-10",
    stallId: "stall-001",
    status: "ACTIVE",
    priceCoins: 30,
    count: 1,
    revision: 1,
    itemPreview: { typeId: "minecraft:apple" },
  });

  queueResponse({ canceled: false, selection: 0 }); // Choose lot
  queueResponse(() => { player.location.z = 50; return { canceled: false, selection: 0 }; }); // Confirm purchase

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(calls.buyLot.length, 0, "buyLot must not be called when buyer walks away");
  assert.ok(messages.some((m) => m.includes("moved too far")));
});

test("rejectbalancechanges: rejects purchase when buyer coins drop below lot price after modal await", async () => {
  formQueue.length = 0;
  const { player, messages } = createFakePlayer({ id: "acc-uuid-buyer-2", x: 1, y: 0, z: 1 });
  const { platform, calls, stalls, lots } = createFakePlatform({ buyerCoins: 100 });
  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds: ["lot-10"],
  });
  lots.set("lot-10", {
    lotId: "lot-10",
    stallId: "stall-001",
    status: "ACTIVE",
    priceCoins: 80,
    count: 1,
    revision: 1,
    itemPreview: { typeId: "minecraft:iron_sword" },
  });

  queueResponse({ canceled: false, selection: 0 }); // Choose lot
  // Coins drop while dialog is open
  queueResponse(() => { platform.setCoins(20); return { canceled: false, selection: 0 }; }); // Confirm purchase

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(calls.buyLot.length, 0, "buyLot must not be called with stale balance");
  assert.ok(messages.some((m) => m.includes("insufficient coin balance")));
});

test("guardselfpurchase: rejects buyer purchase if buyer is stall owner", async () => {
  formQueue.length = 0;
  const { player, messages } = createFakePlayer({ id: "acc-uuid-owner-1", x: 1, y: 0, z: 1 });
  const { platform, calls, stalls, lots } = createFakePlatform();
  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds: ["lot-10"],
  });
  lots.set("lot-10", {
    lotId: "lot-10",
    stallId: "stall-001",
    status: "ACTIVE",
    priceCoins: 10,
    count: 1,
    revision: 1,
    itemPreview: { typeId: "minecraft:apple" },
  });

  // Even if routed directly to purchase confirmation, self purchase is guarded
  queueResponse({ canceled: false, selection: 0 });
  await handleStallInteraction(player, {} as any, platform);

  assert.equal(calls.buyLot.length, 0);
});

test("allowreadonlycatalogduringmaintenance: allows buyer catalog browsing during maintenance but blocks purchase mutation", async () => {
  formQueue.length = 0;
  const { player, messages } = createFakePlayer({ id: "acc-uuid-buyer-2", x: 1, y: 0, z: 1 });
  const { platform, calls, stalls, lots } = createFakePlatform({ canMutate: false });
  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds: ["lot-10"],
  });
  lots.set("lot-10", {
    lotId: "lot-10",
    stallId: "stall-001",
    status: "ACTIVE",
    priceCoins: 25,
    count: 1,
    revision: 1,
    itemPreview: { typeId: "minecraft:bread" },
  });

  queueResponse({ canceled: false, selection: 0 }); // Buyer browses catalog and selects lot
  queueResponse({ canceled: false, selection: 0 }); // Buyer tries to purchase

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(calls.buyLot.length, 0, "buyLot must not be called during maintenance");
  assert.ok(messages.some((m) => m.includes("bank conditions changed")));
});
