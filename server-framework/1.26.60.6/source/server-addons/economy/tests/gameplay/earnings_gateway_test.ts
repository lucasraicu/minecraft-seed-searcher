import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { createMockPlatform, MockPlayer, PlayerPermissionLevel } from "./mock_minecraft.js";
import { openTellerMenu } from "../../src/gameplay/teller_ui.js";
import { openCardUI } from "../../src/gameplay/card_ui.js";
import { getRankedLeaderboard } from "../../src/gameplay/leaderboard_ui.js";
import { SessionManager } from "../../src/gameplay/validation.js";

const seen: { title: string; body: string; buttons?: { text: string }[] }[] = [];
let actionResponse: () => any;
let messageResponse: (form: any) => any;
beforeEach(() => {
  seen.length = 0;
  actionResponse = () => ({ canceled: true });
  messageResponse = () => ({ canceled: true });
  ActionFormData.prototype.show = async function () {
    const form = this as any;
    seen.push({ title: form.titleText, body: form.bodyText, buttons: form.buttons });
    return actionResponse();
  };
  MessageFormData.prototype.show = async function () {
    const form = this as any;
    seen.push({ title: form.titleText, body: form.bodyText });
    return messageResponse(form);
  };
});

function fixture(withSale = true) {
  const env = createMockPlatform();
  const seller = new MockPlayer("earnings_seller", "Seller");
  const buyer = new MockPlayer("earnings_buyer", "Buyer");
  SessionManager.release(seller as any);
  env.inventory.registerPlayer(seller);
  env.inventory.registerPlayer(buyer);
  const sellerId = env.platform.account(seller as any);
  const buyerId = env.platform.account(buyer as any);
  buyer.inventoryItems[0] = { typeId: "minecraft:diamond", amount: 10 };
  assert.equal(env.engine.deposit(buyerId, 10).ok, true);
  assert.equal(env.engine.claimStall(sellerId, "stall_01", "Seller", {
    dimension: "minecraft:overworld", x: 0, y: 64, z: 0,
  }).ok, true);
  function sale() {
    const stack = { typeId: "minecraft:iron_ingot", amount: 1 };
    seller.inventoryItems[0] = stack;
    const listing = env.engine.listLot(sellerId, "stall_01", stack, 10, 1);
    assert.equal(listing.ok, true);
    if (!listing.ok) throw new Error(listing.error.message);
    assert.equal(env.engine.buyLot(buyerId, listing.value.lotId).ok, true);
  }
  if (withSale) sale();
  env.bank.canUseTeller = (player: any) => env.bank.canMutate(player) &&
    player.dimension.id === "minecraft:overworld" && Math.abs(player.location.x) <= 8;
  let collects = 0;
  const collect = env.engine.collectEarnings.bind(env.engine);
  env.engine.collectEarnings = (id, revision) => { collects++; return collect(id, revision); };
  let choseEarnings = false;
  actionResponse = () => {
    if (choseEarnings) return { canceled: true };
    choseEarnings = true;
    return { canceled: false, selection: 3 }; // Collect earnings
  };
  return { ...env, seller, buyer, sellerId, buyerId, sale, collects: () => collects };
}

test("teller collects actual sale earnings exactly once without changing reserve, inventory, wealth or rank", async () => {
  const f = fixture();
  const before = getRankedLeaderboard(f.platform, true);
  const reserve = f.engine.getLedger().reserveDiamonds;
  const inventory = JSON.stringify([f.seller.inventoryItems, f.buyer.inventoryItems]);
  messageResponse = form => form.titleText === "Collect earnings"
    ? { canceled: false, selection: 0 } : { canceled: true };
  await openTellerMenu(f.seller as any, f.platform);
  assert.equal(f.collects(), 1);
  const balance = f.engine.getBalance(f.sellerId);
  assert.equal(balance.ok, true);
  if (!balance.ok) return;
  assert.equal(balance.value.coins, 10);
  assert.equal(balance.value.pendingCoins, 0);
  assert.equal(balance.value.totalWealth, 10);
  assert.equal(f.engine.getLedger().reserveDiamonds, reserve);
  assert.deepEqual(getRankedLeaderboard(f.platform, true).entries, before.entries);
  assert.equal(JSON.stringify([f.seller.inventoryItems, f.buyer.inventoryItems]), inventory);
  assert.equal(f.bank.displaysRefreshed, 1);
  assert.match(seen[0].body, /Balance:.*0 coins/);
  assert.match(seen[0].body, /Pending earnings:.*10 coins/);
  assert.equal(SessionManager.isBusy(f.seller as any), false);
});

for (const change of ["walk away", "dimension change", "maintenance", "disconnect"]) {
  test(`earnings confirmation rechecks ${change} before collection`, async () => {
    const f = fixture();
    messageResponse = () => {
      if (change === "walk away") f.seller.location.x = 9;
      if (change === "dimension change") f.seller.dimension.id = "minecraft:nether";
      if (change === "maintenance") f.bank.maintenance = true;
      if (change === "disconnect") f.seller.isValid = false;
      return { canceled: false, selection: 0 };
    };
    await openTellerMenu(f.seller as any, f.platform);
    assert.equal(f.collects(), 0);
    assert.equal(f.engine.getLedger().accounts.get(f.sellerId)?.pendingCoins, 10);
    assert.equal(f.bank.displaysRefreshed, 0);
    assert.equal(SessionManager.isBusy(f.seller as any), false);
  });
}

test("another sale during earnings confirmation invalidates the shown revision without collecting unseen earnings", async () => {
  const f = fixture();
  messageResponse = () => { f.sale(); return { canceled: false, selection: 0 }; };
  await openTellerMenu(f.seller as any, f.platform);
  assert.equal(f.collects(), 1);
  assert.equal(f.engine.getLedger().accounts.get(f.sellerId)?.pendingCoins, 20);
  assert.equal(f.engine.getLedger().accounts.get(f.sellerId)?.coins, 0);
  assert.ok(f.seller.messagesSent.some(m => m.includes("Collection failed")));
  assert.equal(f.bank.displaysRefreshed, 0);
  assert.equal(SessionManager.isBusy(f.seller as any), false);
});

test("zero pending earnings never calls collection or presents a misleading success", async () => {
  const f = fixture(false);
  await openTellerMenu(f.seller as any, f.platform);
  assert.equal(f.collects(), 0);
  assert.ok(seen.some(form => form.title === "No pending earnings"));
  assert.ok(seen.every(form => form.title !== "Earnings collected"));
});

test("canceled earnings confirmation leaves pending untouched and releases its menu session", async () => {
  const f = fixture();
  messageResponse = () => ({ canceled: true, selection: 0 });
  await openTellerMenu(f.seller as any, f.platform);
  assert.equal(f.collects(), 0);
  assert.equal(f.engine.getLedger().accounts.get(f.sellerId)?.pendingCoins, 10);
  assert.equal(SessionManager.isBusy(f.seller as any), false);
});

test("bank card exposes pending separately and has no remote collection action", async () => {
  const f = fixture();
  actionResponse = () => ({ canceled: true });
  await openCardUI(f.seller as any, f.platform);
  assert.equal(f.collects(), 0);
  assert.match(seen[0].body, /Available:.*0 coins/);
  assert.match(seen[0].body, /Pending:.*10 coins/);
  assert.match(seen[0].body, /Total wealth:.*10 coins/);
  assert.ok(seen[0].buttons?.some(button => /Close/.test(button.text)));
  assert.ok(seen[0].buttons?.every(button => /Close|Wealth Rankings|My profile|Ready to collect|Calendar|Rules Guide|HUD Settings|Teams|Land claims|Bounties/.test(button.text)), "Portable card must expose only read-only financial navigation and personal settings");
});

test("bank card opens wealth rankings after releasing its session and never collects earnings", async () => {
  const f = fixture();
  let first = true;
  actionResponse = () => {
    if (!first) return { canceled: true };
    first = false;
    return { canceled: false, selection: 0 };
  };
  await openCardUI(f.seller as any, f.platform);
  assert.equal(seen.length, 2);
  assert.match(seen[1].title, /Wealth Registry/);
  assert.match(seen[1].body, /available \+ pending/);
  assert.equal(f.collects(), 0);
  assert.equal(SessionManager.isBusy(f.seller as any), false);
});

test('opening a pending sale through a remote card shows teller directions and keeps the full balance pending',async()=>{
 const f=fixture();
 f.seller.location.x=20;
 const choices=[2,0];
 actionResponse=()=>({canceled:false,selection:choices.shift()});
 await openCardUI(f.seller as any,f.platform);
 assert.match(seen[1].title,/Ready to collect/);
 assert.ok(f.seller.messagesSent.some(msg=>msg.includes('downstairs Central Bank teller')));
 assert.equal(f.collects(),0);
 assert.equal(f.engine.getAccount(f.sellerId)?.pendingCoins,10);
});

test("the card's Land claims button opens Land Claim through the player's own scriptevent, for a non-operator", async () => {
  const f = fixture(false), commands: string[] = [];
  assert.notEqual(f.seller.playerPermissionLevel, PlayerPermissionLevel.Operator);
  (f.seller as any).runCommand = (command: string) => { commands.push(command); return { successCount: 1 }; };
  actionResponse = () => seen.length === 1
    ? { canceled: false, selection: seen[0].buttons!.findIndex(button => /Land claims/.test(button.text)) }
    : { canceled: true };
  await openCardUI(f.seller as any, f.platform);
  assert.deepEqual(commands, ["scriptevent nasa:claims"]);
  assert.equal(f.seller.messagesSent.some(message => /compass or stick/.test(message)), false);
  assert.equal(SessionManager.isBusy(f.seller as any), false);
  (f.seller as any).runCommand = () => { throw Error("Command permission denied"); };
  seen.length = 0;
  await openCardUI(f.seller as any, f.platform);
  assert.ok(f.seller.messagesSent.some(message => message === "Open Land claims with a compass or stick."));
});
