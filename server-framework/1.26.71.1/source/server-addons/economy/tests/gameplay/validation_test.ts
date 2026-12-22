/**
 * Validation & Session Unit Tests
 * Tests strict integer parsing (no parseInt truncation), display name sanitization,
 * and concurrent form session lifecycle management.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  validateIntegerText,
  sanitizeDisplayName,
  SessionManager,
  isPlayerInProximity,
} from "../../src/gameplay/validation.js";
import { MockPlayer } from "./mock_minecraft.js";

describe("Validation & Session Management", () => {
  describe("validateIntegerText", () => {
    it("should accept valid positive integers within range", () => {
      const res = validateIntegerText("10", 1, 100, "Price");
      assert.equal(res.valid, true);
      if (res.valid) assert.equal(res.value, 10);
    });

    it("should accept boundary values (min and max)", () => {
      const resMin = validateIntegerText("1", 1, 9999, "Price");
      assert.equal(resMin.valid, true);
      if (resMin.valid) assert.equal(resMin.value, 1);

      const resMax = validateIntegerText("9999", 1, 9999, "Price");
      assert.equal(resMax.valid, true);
      if (resMax.valid) assert.equal(resMax.value, 9999);
    });

    it("should reject parseInt truncation (e.g. '12abc', '100coins')", () => {
      // In loose implementations parseInt('12abc') returns 12, but our strict parser rejects it!
      const res1 = validateIntegerText("12abc", 1, 1000, "Price");
      assert.equal(res1.valid, false);
      if (!res1.valid) {
        assert.match(res1.error, /must be a valid whole number/);
      }

      const res2 = validateIntegerText("100coins", 1, 1000, "Price");
      assert.equal(res2.valid, false);
    });

    it("should reject decimals and floating point numbers", () => {
      const res1 = validateIntegerText("12.5", 1, 1000, "Quantity");
      assert.equal(res1.valid, false);

      const res2 = validateIntegerText("10.0", 1, 1000, "Quantity");
      assert.equal(res2.valid, false);
    });

    it("should reject negative numbers and signs", () => {
      const res1 = validateIntegerText("-5", 1, 100, "Amount");
      assert.equal(res1.valid, false);

      const res2 = validateIntegerText("+10", 1, 100, "Amount");
      assert.equal(res2.valid, false);
    });

    it("should reject empty, whitespace, null, or undefined inputs", () => {
      assert.equal(validateIntegerText("", 1, 100).valid, false);
      assert.equal(validateIntegerText("   ", 1, 100).valid, false);
      assert.equal(validateIntegerText(null, 1, 100).valid, false);
      assert.equal(validateIntegerText(undefined, 1, 100).valid, false);
    });

    it("should reject numbers outside bounds", () => {
      const resLow = validateIntegerText("0", 1, 100, "Amount");
      assert.equal(resLow.valid, false);
      if (!resLow.valid) assert.match(resLow.error, /at least 1/);

      const resHigh = validateIntegerText("101", 1, 100, "Amount");
      assert.equal(resHigh.valid, false);
      if (!resHigh.valid) assert.match(resHigh.error, /cannot exceed 100/);
    });
  });

  describe("sanitizeDisplayName", () => {
    it("should strip formatting codes (§)", () => {
      const sanitized = sanitizeDisplayName("§aSuper §lShop§r");
      assert.equal(sanitized, "Super Shop");
    });

    it("should strip control characters and trim whitespace", () => {
      const sanitized = sanitizeDisplayName("   Shop\x00Name\x1F   ");
      assert.equal(sanitized, "ShopName");
    });

    it("should enforce maximum character limit", () => {
      const longName = "A".repeat(50);
      const sanitized = sanitizeDisplayName(longName, 24);
      assert.equal(sanitized.length, 24);
      assert.equal(sanitized, "A".repeat(24));
    });
  });

  describe("SessionManager", () => {
    it("rejects a delayed confirmation after release and reacquisition", () => {
      const player = new MockPlayer("session_token", "Alice") as any;
      assert.equal(SessionManager.acquire(player,"admin"),true);
      const previous=SessionManager.token(player);
      assert.equal(SessionManager.isCurrent(player,previous),true);
      SessionManager.release(player);
      assert.equal(SessionManager.acquire(player,"admin"),true);
      assert.equal(SessionManager.isCurrent(player,previous),false);
      assert.equal(SessionManager.isCurrent(player,SessionManager.token(player)),true);
      SessionManager.release(player);
    });
    it("should acquire session and block concurrent sessions for the same player", () => {
      const player = new MockPlayer("p1", "Alice") as any;

      assert.equal(SessionManager.acquire(player, "teller"), true);
      assert.equal(SessionManager.isBusy(player), true);

      // Concurrent acquire fails
      assert.equal(SessionManager.acquire(player, "stall"), false);

      // Release frees session
      SessionManager.release(player);
      assert.equal(SessionManager.isBusy(player), false);

      // Can acquire again
      assert.equal(SessionManager.acquire(player, "stall"), true);
      SessionManager.release(player);
    });
  });

  describe("isPlayerInProximity", () => {
    it("should return true when player is within max distance and same dimension", () => {
      const player = new MockPlayer("p1", "Alice") as any;
      player.location = { x: 10, y: 64, z: 10 };
      player.dimension = { id: "minecraft:overworld" };

      const target = { dimension: "minecraft:overworld", x: 12, y: 64, z: 12 };
      assert.equal(isPlayerInProximity(player, target, 8), true);
    });

    it("should return false when player is too far or in a different dimension", () => {
      const player = new MockPlayer("p1", "Alice") as any;
      player.location = { x: 10, y: 64, z: 10 };
      player.dimension = { id: "minecraft:overworld" };

      // Too far
      assert.equal(isPlayerInProximity(player, { dimension: "minecraft:overworld", x: 50, y: 64, z: 50 }, 8), false);

      // Different dimension
      assert.equal(isPlayerInProximity(player, { dimension: "minecraft:nether", x: 10, y: 64, z: 10 }, 8), false);
    });
  });
});

import {validateCoordinateText} from '../../src/gameplay/validation.js';
it('signed coordinate validation preserves unsigned money validation and strict syntax',()=>{
  for(const value of ['-30000000','-100','0','30000000']) assert.equal(validateCoordinateText(value,-30000000,30000000).valid,true,value);
  for(const value of ['-30000001','30000001','1.5','~','1e2','12abc','', '9007199254740993']) assert.equal(validateCoordinateText(value,-30000000,30000000).valid,false,value);
  assert.equal(validateIntegerText('-100',-30000000,30000000).valid,false);
  assert.equal(validateIntegerText('-10',1,100).valid,false);
});
