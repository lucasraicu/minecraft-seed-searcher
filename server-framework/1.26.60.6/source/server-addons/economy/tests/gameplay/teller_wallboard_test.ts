import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { createMockPlatform, MockPlayer } from "./mock_minecraft.js";
import { openTellerMenu } from "../../src/gameplay/teller_ui.js";
import { SessionManager } from "../../src/gameplay/validation.js";

test("teller offers its services and transfers without a leaderboard action and releases canceled sessions", async () => {
  const { platform } = createMockPlatform();
  const player = new MockPlayer("teller-five-services", "Viewer");
  platform.engine.getOrCreateAccount(platform.account(player as any), player.name);
  const original = ActionFormData.prototype.show;
  ActionFormData.prototype.show = async function () {
    const labels = (this as any).buttons.map((b: any) => b.text.replace(/§./g, ""));
    assert.equal(labels.length, 9);
    assert.match(labels[8], /Netherite Upgrade Template/);
    assert.match(labels[7], /Bank Card Services/);
    assert.match(labels[6],/Crown Auction/);
    assert.match(labels[0], /Deposit/);
    assert.match(labels[1], /Withdraw/);
    assert.match(labels[5], /Activate \/ Replace Bank Card/);
    assert.match(labels[3], /Recover Items/);
    assert.match(labels[4], /Collect Earnings/);
    assert.match(labels[2], /Transfer Coins/);
    assert.ok(labels.every((label: string) => !/rank|registry|leaderboard/i.test(label)));
    return { canceled: true } as any;
  };
  try {
    await openTellerMenu(player as any, platform);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally { ActionFormData.prototype.show = original; }
});

for (const [selection, expected] of [[5, "Bank Card In Inventory"], [3, "Item Recovery Vault"], [4, "No pending earnings"]] as const) {
  test(`teller selection ${selection} reaches ${expected} after removing rankings`, async () => {
    const { platform, inventory } = createMockPlatform();
    const player = new MockPlayer(`teller-routing-${selection}`, "Viewer");
    inventory.registerPlayer(player);
    platform.engine.getOrCreateAccount(platform.account(player as any), player.name);
    platform.bank.canUseTeller = () => true;
    if (selection === 5) player.inventoryItems[0] = { typeId: "economy:bank_card", amount: 1 };
    const action = ActionFormData.prototype.show, message = MessageFormData.prototype.show;
    let seen = false;
    ActionFormData.prototype.show = async () => ({ canceled: false, selection } as any);
    MessageFormData.prototype.show = async function () {
      assert.match((this as any).titleText.replace(/§./g, ""), new RegExp(expected));
      seen = true;
      return { canceled: true } as any;
    };
    try {
      await openTellerMenu(player as any, platform);
      assert.equal(seen, true);
      assert.equal(SessionManager.isBusy(player as any), false);
    } finally {
      ActionFormData.prototype.show = action;
      MessageFormData.prototype.show = message;
    }
  });
}
