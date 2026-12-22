import assert from "node:assert/strict";
import { test } from "node:test";
import { world, system, CustomCommandSource, CustomCommandStatus } from "@minecraft/server";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { createMockPlatform, MockPlayer } from "./mock_minecraft.js";
import { openTellerMenu } from "../../src/gameplay/teller_ui.js";
import { openTerminalLeaderboard } from "../../src/gameplay/leaderboard_ui.js";
import { SessionManager } from "../../src/gameplay/validation.js";
import { initializeChatAndBroadcasts, registerCustomCommands, setGameplayPlatform } from "../../src/gameplay/chat_and_commands.js";

test("failed balance cannot display zero or open teller transaction choices", async () => {
  const { platform } = createMockPlatform();
  const actionShow = ActionFormData.prototype.show;
  const messageShow = MessageFormData.prototype.show;
  try {
    for (const response of [{ canceled: true }, { canceled: false, selection: 0 }] as const) {
      const player = new MockPlayer("unavailable", "Unavailable", false);
      (platform.engine as any).getBalance = () => ({ ok: false, error: { message: "Ledger unavailable" } });
      const notices: any[] = [];
      ActionFormData.prototype.show = async function () { notices.push(this); return response as any; };
      MessageFormData.prototype.show = async function () { assert.fail("The unavailable balance uses a single Close action"); };
      await openTellerMenu(player as any, platform);
      assert.equal(notices.length, 1);
      const [notice] = notices;
      assert.equal(notice.titleText, "Account Unavailable");
      assert.deepEqual(notice.buttons.map((button: {text: string}) => button.text), ["Close"]);
      assert.match(notice.bodyText, /Ledger unavailable/);
      assert.doesNotMatch(notice.bodyText, /0 coins/);
      assert.equal(SessionManager.isBusy(player as any), false);
    }
  } finally {
    ActionFormData.prototype.show = actionShow;
    MessageFormData.prototype.show = messageShow;
  }
});

test("native balance command reports account failure", () => {
  const { platform } = createMockPlatform();
  const player = new MockPlayer("command-failure", "Member", false);
  (platform.engine as any).getBalance = () => ({ ok: false, error: { message: "Ledger unavailable" } });
  setGameplayPlatform(platform);
  const callbacks = new Map<string, Function>();
  registerCustomCommands({ registerCommand: (definition: any, callback: Function) => callbacks.set(definition.name, callback) } as any);
  const result = callbacks.get("economy:balance")!({ sourceType: CustomCommandSource.Entity, sourceEntity: player });
  assert.equal(result.status, CustomCommandStatus.Failure);
  assert.match(result.message, /Ledger unavailable/);
  assert.equal(player.messagesSent.some(message => message.includes("0 coins")), false);
});

test("chat aliases preserve unrelated text and enforce admin permission", () => {
  const { platform } = createMockPlatform();
  const player = new MockPlayer("chat-member", "Member", false);
  const signal = world.beforeEvents.chatSend as any;
  const saved = signal.listeners;
  signal.listeners = [];
  (platform.engine as any).getBalance = () => ({ ok: false, error: { message: "Ledger unavailable" } });
  try {
    initializeChatAndBroadcasts(platform);
    const send = (message: string) => {
      const event = { sender: player, message, cancel: false };
      for (const callback of signal.listeners) callback(event);
      return event;
    };
    assert.equal(send("!administrator").cancel, false);
    assert.equal(send("!shopping").cancel, false);
    assert.equal(send("!admin").cancel, true);
    assert.ok(player.messagesSent.some(message => message.includes("Operator")));
    assert.equal(send("!balance").cancel, true);
    assert.ok(player.messagesSent.some(message => message.includes("Ledger unavailable")));
    assert.equal(player.messagesSent.some(message => message.includes("0 coins")), false);
  } finally { signal.listeners = saved; }
});

test("chat aliases capture the sender before leaving the before-event callback", () => {
  const { platform } = createMockPlatform();
  const player = new MockPlayer("deferred-chat", "Member", false);
  const signal = world.beforeEvents.chatSend as any;
  const listeners = signal.listeners;
  const run = system.run;
  const deferred: Function[] = [];
  signal.listeners = [];
  system.run = (fn: Function) => { deferred.push(fn); return 0; };
  try {
    initializeChatAndBroadcasts(platform);
    let callbackReturned = false;
    const event = {
      get sender() {
        assert.equal(callbackReturned, false, "event must not be read after callback");
        return player;
      },
      message: "!admin", cancel: false,
    };
    for (const callback of signal.listeners) callback(event);
    callbackReturned = true;
    assert.equal(event.cancel, true);
    for (const fn of deferred) fn();
    assert.ok(player.messagesSent.some(message => message.includes("Operator")));
  } finally {
    system.run = run;
    signal.listeners = listeners;
  }
});

test("Back to Teller reloads the menu and releases its session after cancellation", async () => {
  const { platform } = createMockPlatform();
  const player = new MockPlayer("back-navigation", "Member", false);
  (platform.engine as any).getBalance = () => ({ ok: true, value: { coins: 10, pendingCoins: 0, totalWealth: 10 } });
  platform.bank.canMutate = () => false;
  const actionShow = ActionFormData.prototype.show, messageShow = MessageFormData.prototype.show;
  let menus = 0;
  ActionFormData.prototype.show = async function () {
    return (++menus === 1 ? { canceled: false, selection: 0 } : { canceled: true }) as any;
  };
  MessageFormData.prototype.show = async function () {
    assert.equal((this as any).btn1, "Back to Teller");
    return { canceled: false, selection: 0 } as any;
  };
  try {
    await openTellerMenu(player as any, platform);
    assert.equal(menus, 2);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = actionShow;
    MessageFormData.prototype.show = messageShow;
  }
});

test("leaderboard account details return to the selected page without exposing account IDs", async () => {
  const { platform } = createMockPlatform();
  const player = new MockPlayer("registry-viewer", "Viewer", false);
  const ledger: any = platform.engine.getLedger();
  ledger.accounts.clear();
  for (let i = 0; i < 11; i++) ledger.accounts.set(`private-id-${i}`, {
    accountId: `private-id-${i}`, displayName: `Holder ${i}`, coins: 110 - i, pendingCoins: 0,
  });
  const savedShow = ActionFormData.prototype.show;
  const bodies: string[] = [];
  ActionFormData.prototype.show = async function () {
    bodies.push((this as any).bodyText);
    return (bodies.length <= 2 ? { canceled: false, selection: 0 } : { canceled: true }) as any;
  };
  try {
    await openTerminalLeaderboard(player as any, platform, 1);
    assert.equal(bodies.length, 3);
    assert.match(bodies[0], /2 \/ 2/);
    assert.match(bodies[1], /Holder 10/);
    assert.match(bodies[2], /2 \/ 2/);
    assert.equal(bodies.some(body => body.includes("private-id-")), false);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally { ActionFormData.prototype.show = savedShow; }
});
