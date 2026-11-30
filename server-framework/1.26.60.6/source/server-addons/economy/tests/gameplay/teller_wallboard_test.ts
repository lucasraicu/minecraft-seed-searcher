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
  let screen = 0;
  ActionFormData.prototype.show = async function () {
    const labels = (this as any).buttons.map((b: any) => b.text.replace(/§./g, "").split("\n")[0]);
    assert.ok(labels.every((label: string) => !/rank|registry|leaderboard/i.test(label)));
    if (++screen === 1) {
      // Frequent services first; the rest one level down under More services.
      assert.equal((this as any).titleText, "Bank · Teller");
      assert.deepEqual(labels, ["Deposit diamonds", "Withdraw diamonds", "Transfer coins", "Collect earnings", "Crown Auction", "More services", "Close"]);
      return { canceled: false, selection: 5 } as any;
    }
    assert.equal((this as any).titleText, "Bank · More services");
    assert.deepEqual(labels, ["Activate or replace card", "Bank Card Services", "Recover items", "Netherite Upgrade Template", "Back"]);
    return { canceled: true } as any;
  };
  try {
    await openTellerMenu(player as any, platform);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally { ActionFormData.prototype.show = original; }
});

for (const [path, expected] of [[[5, 0], "Bank Card In Inventory"], [[5, 2], "Item Recovery Vault"], [[3], "No pending earnings"]] as const) {
  const selection = path.join(" → ");
  test(`teller selection ${selection} reaches ${expected} after removing rankings`, async () => {
    const { platform, inventory } = createMockPlatform();
    const player = new MockPlayer(`teller-routing-${selection}`, "Viewer");
    inventory.registerPlayer(player);
    platform.engine.getOrCreateAccount(platform.account(player as any), player.name);
    platform.bank.canUseTeller = () => true;
    if (expected === "Bank Card In Inventory") player.inventoryItems[0] = { typeId: "economy:bank_card", amount: 1 };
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
