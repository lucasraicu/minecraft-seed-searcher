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
    const labels = (this as any).buttons.map((b: any) => b.text.replace(/§./g, "").split("\n")[0]);
    assert.ok(labels.every((label: string) => !/rank|registry|leaderboard/i.test(label)));
    assert.equal((this as any).titleText, "Bank · Teller");
    assert.deepEqual(labels, ["Deposit diamonds", "Withdraw diamonds", "Transfer coins", "Collect earnings", "Activate Server Card", "Server Card Services", "Recover items", "Netherite Upgrade Template", "Ready to collect", "Teams", "Land claims", "Bounties", "Rules & fees", "Close"]);
    return { canceled: true } as any;
  };
  try {
    await openTellerMenu(player as any, platform);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally { ActionFormData.prototype.show = original; }
});

for (const [path, expected] of [[[4], "Server Card In Inventory"], [[6], "Item Recovery Vault"], [[3], "No pending earnings"]] as const) {
  const selection = path.join(" → ");
  test(`teller selection ${selection} reaches ${expected} after removing rankings`, async () => {
    const { platform, inventory } = createMockPlatform();
    const player = new MockPlayer(`teller-routing-${selection}`, "Viewer");
    inventory.registerPlayer(player);
    platform.engine.getOrCreateAccount(platform.account(player as any), player.name);
    platform.bank.canUseTeller = () => true;
    if (expected === "Server Card In Inventory") player.inventoryItems[0] = { typeId: "economy:bank_card", amount: 1 };
    const action = ActionFormData.prototype.show, message = MessageFormData.prototype.show;
    let seen = false;
    let step = 0;
    ActionFormData.prototype.show = async () => (step < path.length ? { canceled: false, selection: path[step++] } : { canceled: true }) as any;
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
