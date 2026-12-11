import test from "node:test";
import assert from "node:assert/strict";
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";
import { handleStallInteraction } from "../../src/gameplay/stall_ui.js";

// Shared queued form response pipeline for @minecraft/server-ui
const formQueue: any[] = [];
const shownModals: any[] = [];
const shownMessages: { title?: string; body?: string }[] = [];
const shownActions: { title?: string; body?: string }[] = [];
function queueResponse(resp: any) {
  formQueue.push(resp);
}

ActionFormData.prototype.show = async function (_player: any) {
  shownActions.push({title:(this as any).titleText,body:(this as any).bodyText});
  const response = formQueue.shift();
  return typeof response === "function" ? response() : response ?? { canceled: true };
};
MessageFormData.prototype.show = async function (_player: any) {
  shownMessages.push({ title: (this as any).titleText, body: (this as any).bodyText });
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
  maxLotsPerStall?: number;
}) {
  let canMutate = opts?.canMutate ?? true;
  let coins = opts?.buyerCoins ?? 500;
  const stalls = opts?.stalls ?? new Map();
  const lots = opts?.lots ?? new Map();
  const maxLots = opts?.maxLotsPerStall ?? 20;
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
      getConfig() { return { maxLotsPerStall: maxLots }; },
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
        const st = stalls.get(stallId);
        let activeLots = 0;
        if (st) {
          for (const lid of st.lotIds) {
            const l = lots.get(lid);
            if (l && l.status === "ACTIVE") activeLots++;
          }
        }
        if (activeLots >= maxLots) {
          return {
            ok: false,
            error: {
              code: "LOT_LIMIT_EXCEEDED",
              message: `Stall reached maximum capacity of ${maxLots} lots`,
            },
          };
        }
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

test("listing capacity: 10 ACTIVE lots under configured 20 allows opening new listing form and listing successfully", async () => {
  formQueue.length = 0;
  shownModals.length = 0;
  shownMessages.length = 0;

  const sampleItem: any = {
    typeId: "minecraft:iron_ingot",
    amount: 10,
    clone() { return { ...this }; },
  };
  const { player, items } = createFakePlayer({
    id: "acc-uuid-owner-1",
    x: 1, y: 0, z: 1,
    items: [sampleItem],
  });
  const { platform, calls, stalls, lots } = createFakePlatform({ maxLotsPerStall: 20 });
  platform.setContainer(items);

  const lotIds: string[] = [];
  for (let i = 0; i < 10; i++) {
    const id = `lot-active-${i}`;
    lotIds.push(id);
    lots.set(id, { lotId: id, stallId: "stall-001", status: "ACTIVE", priceCoins: 10, count: 1 });
  }
  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    tier: 20,
    lotIds,
  });

  // Owner menu -> button 1 ("List New Lot")
  queueResponse({ canceled: false, selection: 1 });
  // Modal listing form -> slot 0, qty 2, price 25
  queueResponse({ canceled: false, formValues: [0, "2", "25"] });
  // Confirmation dialog -> confirm
  queueResponse({ canceled: false, selection: 0 });

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(shownModals.length, 1, "Item selection modal opened successfully");
  assert.equal(calls.listLot.length, 1, "listLot called");
  assert.equal(calls.listLot[0].priceCoins, 25);
  assert.equal(calls.listLot[0].count, 2);
  assert.equal(shownMessages.filter(m => m.title?.includes("Listing Limit Reached")).length, 0);
});

test("listing capacity: 19 active lots plus old SOLD/DELISTED lots (>20 total lotIds) is not blocked under cap of 20", async () => {
  formQueue.length = 0;
  shownModals.length = 0;
  shownMessages.length = 0;

  const sampleItem: any = {
    typeId: "minecraft:gold_ingot",
    amount: 5,
    clone() { return { ...this }; },
  };
  const { player, items } = createFakePlayer({
    id: "acc-uuid-owner-1",
    x: 1, y: 0, z: 1,
    items: [sampleItem],
  });
  const { platform, calls, stalls, lots } = createFakePlatform({ maxLotsPerStall: 20 });
  platform.setContainer(items);

  const lotIds: string[] = [];
  for (let i = 0; i < 19; i++) {
    const id = `lot-active-${i}`;
    lotIds.push(id);
    lots.set(id, { lotId: id, stallId: "stall-001", status: "ACTIVE", priceCoins: 10, count: 1 });
  }
  for (let i = 0; i < 5; i++) {
    const id = `lot-sold-${i}`;
    lotIds.push(id);
    lots.set(id, { lotId: id, stallId: "stall-001", status: "SOLD", priceCoins: 10, count: 1 });
  }
  for (let i = 0; i < 5; i++) {
    const id = `lot-delisted-${i}`;
    lotIds.push(id);
    lots.set(id, { lotId: id, stallId: "stall-001", status: "DELISTED", priceCoins: 10, count: 1 });
  }
  assert.equal(lotIds.length, 29); // 29 total IDs, but 19 active

  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    tier: 20,
    lotIds,
  });

  queueResponse({ canceled: false, selection: 1 });
  queueResponse({ canceled: false, formValues: [0, "1", "100"] });
  queueResponse({ canceled: false, selection: 0 });

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(shownModals.length, 1, "Item selection modal opened without being blocked");
  assert.equal(calls.listLot.length, 1, "listLot called");
  assert.equal(shownMessages.filter(m => m.title?.includes("Listing Limit Reached")).length, 0);
});

test("listing capacity: configured cap of a custom number (e.g. 5) allows listing when active count < cap", async () => {
  formQueue.length = 0;
  shownModals.length = 0;
  shownMessages.length = 0;

  const sampleItem: any = {
    typeId: "minecraft:emerald",
    amount: 16,
    clone() { return { ...this }; },
  };
  const { player, items } = createFakePlayer({
    id: "acc-uuid-owner-1",
    x: 1, y: 0, z: 1,
    items: [sampleItem],
  });
  const { platform, calls, stalls, lots } = createFakePlatform({ maxLotsPerStall: 5 });
  platform.setContainer(items);

  const lotIds: string[] = [];
  for (let i = 0; i < 4; i++) {
    const id = `lot-active-${i}`;
    lotIds.push(id);
    lots.set(id, { lotId: id, stallId: "stall-001", status: "ACTIVE", priceCoins: 15, count: 1 });
  }
  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds,
  });

  queueResponse({ canceled: false, selection: 1 });
  queueResponse({ canceled: false, formValues: [0, "1", "50"] });
  queueResponse({ canceled: false, selection: 0 });

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(shownModals.length, 1, "Opens modal under custom cap");
  assert.equal(calls.listLot.length, 1, "listLot called under custom cap");
});

test("listing capacity: stall at configured cap blocks opening new listing with truthful message showing actual configured number", async () => {
  formQueue.length = 0;
  shownModals.length = 0;
  shownActions.length = 0;

  const sampleItem: any = {
    typeId: "minecraft:diamond",
    amount: 5,
    clone() { return { ...this }; },
  };
  const { player, items } = createFakePlayer({
    id: "acc-uuid-owner-1",
    x: 1, y: 0, z: 1,
    items: [sampleItem],
  });
  const { platform, calls, stalls, lots } = createFakePlatform({ maxLotsPerStall: 5 });
  platform.setContainer(items);

  const lotIds: string[] = [];
  for (let i = 0; i < 5; i++) {
    const id = `lot-active-${i}`;
    lotIds.push(id);
    lots.set(id, { lotId: id, stallId: "stall-001", status: "ACTIVE", priceCoins: 10, count: 1 });
  }
  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds,
  });

  // Owner menu -> button 1 ("List New Lot")
  queueResponse({ canceled: false, selection: 1 });
  // Notice dialog response
  queueResponse({ canceled: false, selection: 0 });

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(shownModals.length, 0, "Item selection modal must NEVER open when at cap");
  assert.equal(calls.listLot.length, 0, "listLot must not be called");
  assert.equal(shownActions.filter(row=>row.title==="Listing Limit Reached").length,1);
  assert.equal(shownActions.at(-1)!.title, "Listing Limit Reached");
  assert.equal(
    shownActions.at(-1)!.body,
    "This stall already has the maximum of 5 active listings.",
    "Message must contain truthful actual configured limit, no hardcoded 10"
  );
  assert.equal(items[0].amount, 5);
});

test("listing capacity: inactive (sold/delisted) and missing/archived lot IDs do not consume active quota", async () => {
  formQueue.length = 0;
  shownModals.length = 0;
  shownMessages.length = 0;

  const sampleItem: any = {
    typeId: "minecraft:copper_ingot",
    amount: 8,
    clone() { return { ...this }; },
  };
  const { player, items } = createFakePlayer({
    id: "acc-uuid-owner-1",
    x: 1, y: 0, z: 1,
    items: [sampleItem],
  });
  const { platform, calls, stalls, lots } = createFakePlatform({ maxLotsPerStall: 5 });
  platform.setContainer(items);

  const lotIds: string[] = [];
  for (let i = 0; i < 2; i++) {
    const id = `lot-active-${i}`;
    lotIds.push(id);
    lots.set(id, { lotId: id, stallId: "stall-001", status: "ACTIVE", priceCoins: 10, count: 1 });
  }
  for (let i = 0; i < 3; i++) {
    const id = `lot-sold-${i}`;
    lotIds.push(id);
    lots.set(id, { lotId: id, stallId: "stall-001", status: "SOLD", priceCoins: 10, count: 1 });
  }
  for (let i = 0; i < 2; i++) {
    const id = `lot-delisted-${i}`;
    lotIds.push(id);
    lots.set(id, { lotId: id, stallId: "stall-001", status: "DELISTED", priceCoins: 10, count: 1 });
  }
  lotIds.push("missing-archived-001", "missing-archived-002", "missing-archived-003");

  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds,
  });

  queueResponse({ canceled: false, selection: 1 });
  queueResponse({ canceled: false, formValues: [0, "1", "20"] });
  queueResponse({ canceled: false, selection: 0 });

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(shownModals.length, 1, "Opens modal because active count (2) is below cap (5)");
  assert.equal(calls.listLot.length, 1, "listLot called");
  assert.equal(shownMessages.filter(m => m.title?.includes("Listing Limit Reached")).length, 0);
});

test("listing capacity race: another transaction fills last slot while form awaits -> engine check refuses with no item removal/currency change", async () => {
  formQueue.length = 0;
  shownModals.length = 0;
  shownMessages.length = 0;

  const initialAmount = 10;
  const initialCoins = 500;
  const diamondItem: any = {
    typeId: "minecraft:diamond",
    amount: initialAmount,
    clone() { return { ...this }; },
  };
  const { player, messages, items } = createFakePlayer({
    id: "acc-uuid-owner-1",
    x: 1, y: 0, z: 1,
    items: [diamondItem],
  });
  const { platform, calls, stalls, lots } = createFakePlatform({ buyerCoins: initialCoins, maxLotsPerStall: 3 });
  platform.setContainer(items);

  const lotIds = ["lot-1", "lot-2"];
  lots.set("lot-1", { lotId: "lot-1", stallId: "stall-001", status: "ACTIVE", priceCoins: 10, count: 1 });
  lots.set("lot-2", { lotId: "lot-2", stallId: "stall-001", status: "ACTIVE", priceCoins: 20, count: 1 });

  stalls.set("stall-001", {
    stallId: "stall-001",
    ownerAccountId: "acc-uuid-owner-1",
    displayName: "Steve Shop",
    lotIds,
  });

  queueResponse({ canceled: false, selection: 1 });
  queueResponse({ canceled: false, formValues: [0, "2", "100"] });
  queueResponse(() => {
    const concurrentLotId = "lot-concurrent-3";
    stalls.get("stall-001").lotIds.push(concurrentLotId);
    lots.set(concurrentLotId, {
      lotId: concurrentLotId,
      stallId: "stall-001",
      status: "ACTIVE",
      priceCoins: 50,
      count: 1,
    });
    return { canceled: false, selection: 0 };
  });

  await handleStallInteraction(player, {} as any, platform);

  assert.equal(calls.listLot.length, 1, "Engine listLot was invoked for authoritative submission check");
  assert.equal(items[0].amount, initialAmount, "Item amount must be untouched");
  assert.equal(items[0].typeId, "minecraft:diamond", "Item type untouched");
  const bal = platform.engine.getBalance("acc-uuid-owner-1");
  assert.equal(bal.value.coins, initialCoins, "Balance untouched");
  assert.ok(
    messages.some((m) => m.includes("Listing failed") && m.includes("maximum capacity of 3 lots")),
    `Player notified of engine capacity rejection: ${JSON.stringify(messages)}`
  );
});
