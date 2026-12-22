import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  playTransactionSuccessFeedback,
  notifyMarketStorageFull,
  resetTransactionFeedbackStateForTesting,
  DEFAULT_FEEDBACK_COOLDOWN_MS,
} from "../../src/gameplay/transaction_feedback.js";
import type { EconomyPlatform } from "../../src/gameplay/types.js";

function createFeedbackTestPlayer(id = "p1", name = "Steve") {
  const soundsPlayed: { sound: string; options?: any }[] = [];
  const particlesSpawned: { effect: string; location: any }[] = [];

  const player: any = {
    id,
    name,
    isValid: true,
    location: { x: 10, y: 64, z: 20 },
    dimension: {
      id: "minecraft:overworld",
      spawnParticle(effect: string, location: any) {
        particlesSpawned.push({ effect, location });
      },
    },
    playSound(sound: string, options?: any) {
      soundsPlayed.push({ sound, options });
    },
    soundsPlayed,
    particlesSpawned,
  };

  return player;
}

function createFeedbackTestPlatform(playerAccountMap: Record<string, string> = { p1: "acc_p1", p2: "acc_p2" }): EconomyPlatform {
  return {
    account(player: any): string {
      return playerAccountMap[player.id] ?? `acc_${player.id}`;
    },
  } as unknown as EconomyPlatform;
}

describe("Cosmetic Transaction Feedback Module Tests", () => {
  beforeEach(() => {
    resetTransactionFeedbackStateForTesting();
  });

  it("plays private sound and spawns villager_happy particles on confirmed commit", () => {
    const player = createFeedbackTestPlayer("p1", "Steve");
    const platform = createFeedbackTestPlatform();

    const played = playTransactionSuccessFeedback(
      player,
      platform,
      { opId: "op_001", accountId: "acc_p1" },
      { sound: "random.orb", pitch: 1.0, volume: 1.0 }
    );

    assert.strictEqual(played, true);
    assert.strictEqual(player.soundsPlayed.length, 1);
    assert.strictEqual(player.soundsPlayed[0].sound, "random.orb");
    assert.strictEqual(player.particlesSpawned.length, 1);
    assert.strictEqual(player.particlesSpawned[0].effect, "minecraft:villager_happy");
    assert.deepStrictEqual(player.particlesSpawned[0].location, { x: 10, y: 65, z: 20 });
  });

  it("supports note.harp sound for bank/recovery completions", () => {
    const player = createFeedbackTestPlayer("p1", "Steve");
    const platform = createFeedbackTestPlatform();

    const played = playTransactionSuccessFeedback(
      player,
      platform,
      { opId: "op_rec_001", accountId: "acc_p1" },
      { sound: "note.harp" }
    );

    assert.strictEqual(played, true);
    assert.strictEqual(player.soundsPlayed.length, 1);
    assert.strictEqual(player.soundsPlayed[0].sound, "note.harp");
    assert.strictEqual(player.particlesSpawned.length, 1);
    assert.strictEqual(player.particlesSpawned[0].effect, "minecraft:villager_happy");
  });

  it("deduplicates duplicate opId calls without repeating sound or particles", () => {
    const player = createFeedbackTestPlayer("p1", "Steve");
    const platform = createFeedbackTestPlatform();

    const first = playTransactionSuccessFeedback(
      player,
      platform,
      { opId: "op_dedupe_test", accountId: "acc_p1" },
      { sound: "random.orb" }
    );
    assert.strictEqual(first, true);
    assert.strictEqual(player.soundsPlayed.length, 1);
    assert.strictEqual(player.particlesSpawned.length, 1);

    // Duplicate call with same opId
    const second = playTransactionSuccessFeedback(
      player,
      platform,
      { opId: "op_dedupe_test", accountId: "acc_p1" },
      { sound: "random.orb" }
    );
    assert.strictEqual(second, false, "Duplicate opId must be deduped");
    assert.strictEqual(player.soundsPlayed.length, 1, "Must not repeat sound");
    assert.strictEqual(player.particlesSpawned.length, 1, "Must not repeat particles");
  });

  it("enforces per-player cooldown for rapid bursts without opId", () => {
    const player = createFeedbackTestPlayer("p1", "Steve");
    const platform = createFeedbackTestPlatform();

    const first = playTransactionSuccessFeedback(player, platform, { accountId: "acc_p1" });
    assert.strictEqual(first, true);

    // Immediate second call within cooldown window
    const second = playTransactionSuccessFeedback(player, platform, { accountId: "acc_p1" });
    assert.strictEqual(second, false, "Must be throttled by cooldown");
    assert.strictEqual(player.soundsPlayed.length, 1);
  });

  it("allows different players to receive feedback independently without cross-player blocking", () => {
    const p1 = createFeedbackTestPlayer("p1", "Alice");
    const p2 = createFeedbackTestPlayer("p2", "Bob");
    const platform = createFeedbackTestPlatform();

    const res1 = playTransactionSuccessFeedback(p1, platform, { opId: "op_p1", accountId: "acc_p1" });
    const res2 = playTransactionSuccessFeedback(p2, platform, { opId: "op_p2", accountId: "acc_p2" });

    assert.strictEqual(res1, true);
    assert.strictEqual(res2, true);
    assert.strictEqual(p1.soundsPlayed.length, 1);
    assert.strictEqual(p2.soundsPlayed.length, 1);
  });

  it("verifies identity: rejects mismatched receipt account without guessing player name", () => {
    const player = createFeedbackTestPlayer("p1", "Steve");
    const platform = createFeedbackTestPlatform({ p1: "opaque_uuid_account_99" });

    // Attempting to match receipt for wrong account
    const res = playTransactionSuccessFeedback(player, platform, {
      opId: "op_mismatch",
      accountId: "Steve", // Guessing accountId from player.name must fail!
    });
    assert.strictEqual(res, false, "Mismatched account ID must not receive feedback");
    assert.strictEqual(player.soundsPlayed.length, 0);
    assert.strictEqual(player.particlesSpawned.length, 0);

    // Buyer account mismatch
    const buyerRes = playTransactionSuccessFeedback(player, platform, {
      opId: "op_buyer_mismatch",
      buyerAccountId: "opaque_uuid_other",
    });
    assert.strictEqual(buyerRes, false, "Mismatched buyerAccountId must not receive feedback");
    assert.strictEqual(player.soundsPlayed.length, 0);
  });

  it("handles buyerAccountId on purchase receipts when verified against platform", () => {
    const buyer = createFeedbackTestPlayer("p1", "Buyer");
    const platform = createFeedbackTestPlatform({ p1: "acc_buyer_1" });

    const res = playTransactionSuccessFeedback(buyer, platform, {
      opId: "op_buy_lot_1",
      buyerAccountId: "acc_buyer_1",
    });

    assert.strictEqual(res, true);
    assert.strictEqual(buyer.soundsPlayed.length, 1);
    assert.strictEqual(buyer.particlesSpawned.length, 1);
  });

  it("ignores invalid or disconnected player (isValid === false)", () => {
    const player = createFeedbackTestPlayer("p1", "Steve");
    player.isValid = false;
    const platform = createFeedbackTestPlatform();

    const res = playTransactionSuccessFeedback(player, platform, { opId: "op_invalid", accountId: "acc_p1" });
    assert.strictEqual(res, false);
    assert.strictEqual(player.soundsPlayed.length, 0);
  });

  it("absorbs sound API exceptions without throwing or breaking callers", () => {
    const player = createFeedbackTestPlayer("p1", "Steve");
    player.playSound = () => {
      throw new Error("Simulated Bedrock native audio driver crash");
    };
    const platform = createFeedbackTestPlatform();

    let threw = false;
    let res = false;
    try {
      res = playTransactionSuccessFeedback(player, platform, { opId: "op_err_sound", accountId: "acc_p1" });
    } catch {
      threw = true;
    }

    assert.strictEqual(threw, false, "Cosmetic sound throw must never escape to caller");
    assert.strictEqual(res, true, "Feedback continues to process particles and returns gracefully");
    assert.strictEqual(player.particlesSpawned.length, 1);
  });

  it("absorbs particle API exceptions without throwing", () => {
    const player = createFeedbackTestPlayer("p1", "Steve");
    player.dimension.spawnParticle = () => {
      throw new Error("Simulated Particle render failure");
    };
    const platform = createFeedbackTestPlatform();

    let threw = false;
    let res = false;
    try {
      res = playTransactionSuccessFeedback(player, platform, { opId: "op_err_part", accountId: "acc_p1" });
    } catch {
      threw = true;
    }

    assert.strictEqual(threw, false, "Cosmetic particle throw must never escape to caller");
    assert.strictEqual(res, true);
    assert.strictEqual(player.soundsPlayed.length, 1);
  });

  it("absorbs missing optional methods safely", () => {
    const strippedPlayer: any = {
      id: "p_stripped",
      isValid: true,
      // no playSound, no dimension, no location
    };
    const platform = createFeedbackTestPlatform({ p_stripped: "acc_stripped" });

    let threw = false;
    let res = false;
    try {
      res = playTransactionSuccessFeedback(strippedPlayer, platform, { accountId: "acc_stripped" });
    } catch {
      threw = true;
    }

    assert.strictEqual(threw, false);
    assert.strictEqual(res, true);
  });

  it("bounds memory: maintains bounded cache when large numbers of opIds and players are recorded", () => {
    const platform = createFeedbackTestPlatform();

    // Emitting 1,200 unique opIds across unique players
    for (let i = 0; i < 1200; i++) {
      const p = createFeedbackTestPlayer(`player_${i}`);
      playTransactionSuccessFeedback(p, platform, { opId: `op_bulk_${i}`, accountId: `acc_player_${i}` });
    }

    // Attempting duplicate on an opId within recent window should be deduped
    const recentPlayer = createFeedbackTestPlayer("player_1199");
    const duplicateRecent = playTransactionSuccessFeedback(recentPlayer, platform, {
      opId: "op_bulk_1199",
      accountId: "acc_player_1199",
    });
    assert.strictEqual(duplicateRecent, false, "Recent opId in bounded cache must be deduped");
  });
});

it('full market storage gives a private owner notice and does not misreport unavailable storage as full',()=>{
 const player=createFeedbackTestPlayer('p1'),platform=createFeedbackTestPlatform(),messages:string[]=[];
 player.sendMessage=(message:string)=>messages.push(message);
 platform.marketStorageStatus=()=> 'FULL';assert.equal(notifyMarketStorageFull(player,platform,'acc_p1'),true);
 assert.equal(messages.length,1);assert.match(messages[0],/162 slots/);assert.match(messages[0],/request chest is unaffected/);
 assert.equal(notifyMarketStorageFull(player,platform,'another_account'),false);assert.equal(messages.length,1);
 platform.marketStorageStatus=()=> 'UNAVAILABLE';assert.equal(notifyMarketStorageFull(player,platform,'acc_p1'),false);assert.equal(messages.length,1);
});
