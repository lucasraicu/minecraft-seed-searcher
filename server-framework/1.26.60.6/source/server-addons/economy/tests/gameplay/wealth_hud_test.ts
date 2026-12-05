import { test } from "node:test";
import assert from "node:assert/strict";
import { ScriptEventSource, system, world } from "@minecraft/server";
import { refreshWealthHud, installWealthHud, HUD_NOTICE_EVENT } from "../../src/gameplay/wealth_hud.js";

function fixture() {
  const text: string[] = [];
  let coins = 1250, pendingCoins = 300, currentStreak = 5;
  const player = { id: "hud_player", isValid: true,
    getDynamicProperty: () => "account-id",
    onScreenDisplay: { setActionBar: (value: string) => text.push(value) } };
  const platform = { account: () => { throw new Error("HUD must never create or commit an account"); },
    services: { gateway: { read: (key: string) => {
      assert.equal(key, "combat:profile:account-id");
      return { streak: { currentStreak } };
    } } },
    engine: { getBalance: (id: string) => {
      assert.equal(id, "account-id");
      return { ok: true, value: { coins, pendingCoins } };
    } } };
  return { player, platform, text, collect: () => { coins += pendingCoins; pendingCoins = 0; currentStreak++; } };
}

test("HUD shows available coins and pending separately and reads fresh values after collection", () => {
  const f = fixture();
  refreshWealthHud(f.player as any, f.platform as any);
  assert.match(f.text[0], /Coins:.*1,250.*Pending:.*300.*Streak:.*5/);
  f.collect();
  refreshWealthHud(f.player as any, f.platform as any);
  assert.match(f.text[1], /Coins:.*1,550.*Pending:.*0.*Streak:.*6/);
});

test("HUD yields to server notices, ignores forged/invalid holds, and resumes afterward", () => {
  const f = fixture();
  const originalPlayers = world.getAllPlayers, originalInterval = system.runInterval;
  let tick = () => {};
  (world as any).getAllPlayers = () => [f.player];
  (system as any).runInterval = (fn: () => void, ticks: number) => { assert.equal(ticks, 40); tick = fn; return 0; };
  (system as any).currentTick = 0;
  try {
    installWealthHud(f.platform as any);
    const callback = (system.afterEvents.scriptEventReceive as any).listeners.at(-1);
    const notice = (sourceType: any, ticks: any) => callback({ id: HUD_NOTICE_EVENT, sourceType, message: JSON.stringify({ player: f.player.id, ticks }) });
    notice(ScriptEventSource.Entity, 80); tick();
    assert.equal(f.text.length, 1);
    notice(ScriptEventSource.Server, 1000); tick();
    assert.equal(f.text.length, 2);
    notice(ScriptEventSource.Server, 80); tick();
    assert.equal(f.text.length, 2);
    (system as any).currentTick = 80; tick();
    assert.equal(f.text.length, 3);
    (system as any).currentTick = 100;
    notice(ScriptEventSource.Server, 80);
    (world as any).getAllPlayers = () => []; tick();
    (world as any).getAllPlayers = () => [f.player]; tick();
    assert.equal(f.text.length, 4, "disconnect removes old holds");
  } finally {
    world.getAllPlayers = originalPlayers;
    system.runInterval = originalInterval;
  }
});

test("each protected hotbar selection hides the entire line for 60 ticks and newer selections replace the timer", () => {
  const f = fixture();
  const original = {players: world.getAllPlayers, interval: system.runInterval, timeout: system.runTimeout};
  const events = world.afterEvents as any;
  const originalHotbar = events.playerHotbarSelectedSlotChange;
  let tick: () => void = () => {};
  let selected: (event: any) => void = () => {};
  const scheduled: Array<{ at: number; callback: () => void }> = [];
  events.playerHotbarSelectedSlotChange = {subscribe: (fn: typeof selected) => { selected = fn; }};
  (world as any).getAllPlayers = () => [f.player];
  (system as any).runInterval = (fn: () => void) => { tick = fn; return 0; };
  (system as any).runTimeout = (callback: () => void, ticks: number) => {
    assert.equal(ticks, 60);
    scheduled.push({at: system.currentTick + ticks, callback});
    return 0;
  };
  const at = (now: number) => {
    (system as any).currentTick = now;
    while (scheduled[0]?.at <= now) scheduled.shift()!.callback();
  };
  const select = (typeId: string, newSlotSelected = 2) =>
    selected({player: f.player, itemStack: {typeId}, previousSlotSelected: 0, newSlotSelected});
  try {
    at(0);
    installWealthHud(f.platform as any);
    const noticeSignal = (system.afterEvents.scriptEventReceive as any).listeners;
    const announce = noticeSignal.at(-1);
    tick();
    for (const [i, item] of ['economy:bank_card','ba:advancements_book','effect99:key','economy:rules_guide'].entries()) {
      const start = 100 * i;
      at(start);
      select(item);
      assert.equal(f.text.at(-1), '');
      at(start + 59); tick();
      assert.equal(f.text.at(-1), '');
      at(start + 60);
      assert.match(f.text.at(-1)!, /Coins:.*Pending:.*Streak:/);
    }
    at(400);
    const prior = f.text.length;
    select('economy:bounty_compass');
    select('economy:rules_guide', 0);
    assert.equal(f.text.length, prior, 'compass and same-slot updates do not hide this line');
    select('economy:rules_guide');
    at(420);
    select('effect99:key');
    at(460); tick();
    assert.equal(f.text.at(-1), '', 'old reveal does not end the new window');
    at(479);
    assert.equal(f.text.at(-1), '');
    at(480);
    assert.match(f.text.at(-1)!, /Streak:/);

    // The whole currency line remains hidden while a higher-priority notice owns the bar.
    at(500);
    announce({id: HUD_NOTICE_EVENT, sourceType: ScriptEventSource.Server, message: JSON.stringify({player:f.player.id,ticks:80})});
    const beforeNotice = f.text.length;
    select('effect99:key');
    at(560); tick();
    assert.equal(f.text.length, beforeNotice, 'never clear or replace a leased notice');
    at(580); tick();
    assert.match(f.text.at(-1)!, /Streak:/);
  } finally {
    world.getAllPlayers = original.players;
    system.runInterval = original.interval;
    system.runTimeout = original.timeout;
    events.playerHotbarSelectedSlotChange = originalHotbar;
  }
});
