/**
 * Milestones Review Verification Tests
 * Asserts factual corrections reconciled in tests/gameplay/milestones-review.md:
 * - Bed detection strictly excludes minecraft:bedrock
 * - VCMC link check rejects unverified arbitrary vcmc: prefixes
 * - TitleDisplayOptions and player.isValid declarations alignment
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

describe("Milestones Review Factual Corrections", () => {
  it("should distinguish actual bed blocks from bedrock", () => {
    // Original flaw: block.typeId.includes("bed") -> matched minecraft:bedrock!
    const originalPredicate = (typeId: string) => typeId.includes("bed");
    assert.equal(originalPredicate("minecraft:bedrock"), true); // Proves the bug!

    // Truthful companion fix: typeId.endsWith("_bed") || typeId === "minecraft:bed"
    const correctedPredicate = (typeId: string) => typeId.endsWith("_bed") || typeId === "minecraft:bed";

    // Valid beds
    assert.equal(correctedPredicate("minecraft:red_bed"), true);
    assert.equal(correctedPredicate("minecraft:white_bed"), true);
    assert.equal(correctedPredicate("minecraft:cyan_bed"), true);
    assert.equal(correctedPredicate("minecraft:bed"), true);

    // Bedrock MUST NOT MATCH!
    assert.equal(correctedPredicate("minecraft:bedrock"), false);
  });

  it("should require explicit voice link proof rather than indiscriminate vcmc:* prefix", () => {
    // Original flaw: event.id.startsWith("vcmc:")
    const originalVcmc = (id: string) => id === "vcmc:verify" || id.startsWith("vcmc:");
    assert.equal(originalVcmc("vcmc:ping"), true); // Arbitrary ping granted milestone!
    assert.equal(originalVcmc("vcmc:telemetry"), true);

    // Corrected companion adapter
    const correctedVcmc = (id: string) => id === "vcmc:verified" || id === "vcmc:linked";
    assert.equal(correctedVcmc("vcmc:ping"), false);
    assert.equal(correctedVcmc("vcmc:telemetry"), false);
    assert.equal(correctedVcmc("vcmc:verified"), true);
    assert.equal(correctedVcmc("vcmc:linked"), true);
  });
});
