import { test } from "node:test";
import assert from "node:assert/strict";
import { ScriptEventSource, system, world } from "@minecraft/server";
import { refreshWealthHud, installWealthHud, HUD_NOTICE_EVENT } from "../../src/gameplay/wealth_hud.js";

function fixture() {
  const text: string[] = [];
  let coins = 1250, pendingCoins = 300;
  const player = { id: "hud_player", isValid: true,
    getDynamicProperty: () => "account-id",
    onScreenDisplay: { setActionBar: (value: string) => text.push(value) } };
  const platform = { account: () => { throw new Error("HUD must never create or commit an account"); },
    engine: { getBalance: (id: string) => {
      assert.equal(id, "account-id");
      return { ok: true, value: { coins, pendingCoins } };
    } } };
  return { player, platform, text, collect: () => { coins += pendingCoins; pendingCoins = 0; } };
}

test("HUD shows available coins and pending separately and reads fresh values after collection", () => {
  const f = fixture();
  refreshWealthHud(f.player as any, f.platform as any);
  assert.match(f.text[0], /Coins:.*1,250.*Pending:.*300/);
  f.collect();
  refreshWealthHud(f.player as any, f.platform as any);
  assert.match(f.text[1], /Coins:.*1,550.*Pending:.*0/);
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
