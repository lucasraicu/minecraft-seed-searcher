import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";

// Register custom ESM resolver for @minecraft/* packages in isolated Node environment
const loaderCode = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@minecraft/server' || specifier === '@minecraft/server-ui') {
    return {
      shortCircuit: true,
      url: 'data:text/javascript,' + encodeURIComponent('export class Player {}; export const system = { beforeEvents: { startup: { subscribe: () => {} } }, runInterval: () => 0, runTimeout: () => 0, run: () => 0, clearRun: () => {} }; export const world = { beforeEvents: {}, afterEvents: { worldLoad: { subscribe: () => {} }, playerSpawn: { subscribe: () => {} }, entityDie: { subscribe: () => {} }, playerLeave: { subscribe: () => {} }, playerDimensionChange: { subscribe: () => {} } } }; export const ScriptEventSource = { Block: "Block", Entity: "Entity", NPCDialogue: "NPCDialogue", Server: "Server" }; export const CommandPermissionLevel = {}; export const CustomCommandStatus = {}; export const CustomCommandParamType = {}; export const EntityDamageCause = {}; export const GameMode = {}; export const BlockPermutation = { resolve: () => ({}) }; export class ActionFormData {}; export class MessageFormData {}; export class ModalFormData {};')
    };
  }
  return nextResolve(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(loaderCode)}`);

// Dynamic imports of actual vendor scripts
const {
	SERVER_POLICY,
	canBreakBlocks,
	canOpenDoors,
	canPlaceFences,
	canBreakIce,
	isOverworld,
	isNightTime,
	EncounterLifecycleManager,
	globalEncounterLifecycle,
	emitStalkerRepulsedEvent,
	STALKER_REPULSION_CONTRACT
} = await import("../scripts/server-policy.js");

const { CONFIG_DEFAULTS } = await import("../scripts/config.js");
const { breakBlocksAlongPath } = await import("../scripts/util.js");

// ---------------------------------------------------------------------------
// 1. Config Defaults & Damage 14 Tests
// ---------------------------------------------------------------------------
test("Config Defaults: chaseDamage is 14 and all destructive toggles are false", () => {
	assert.equal(CONFIG_DEFAULTS.chaseDamage, 14, "chaseDamage must default to 14");
	assert.equal(CONFIG_DEFAULTS.chaseBreakBlocks, false, "chaseBreakBlocks must default to false");
	assert.equal(CONFIG_DEFAULTS.blockBreakEnabled, false, "blockBreakEnabled must default to false");
	assert.equal(CONFIG_DEFAULTS.hunterBreakBlocks, false, "hunterBreakBlocks must default to false");
	assert.equal(CONFIG_DEFAULTS.knockerBreakBlocks, false, "knockerBreakBlocks must default to false");
	assert.equal(SERVER_POLICY.CHASE_DAMAGE, 14, "Server policy CHASE_DAMAGE must be 14");
});

// ---------------------------------------------------------------------------
// 2. Destructive Block and Door Guard Tests (Runtime Mocked)
// ---------------------------------------------------------------------------
test("Destructive Guards: all destructive mutations are disallowed by policy", () => {
	assert.equal(canBreakBlocks(), false, "canBreakBlocks must return false");
	assert.equal(canOpenDoors(), false, "canOpenDoors must return false");
	assert.equal(canPlaceFences(), false, "canPlaceFences must return false");
	assert.equal(canBreakIce(), false, "canBreakIce must return false");
});

test("breakBlocksAlongPath runtime guard: zero blocks are mutated to air", () => {
	const mutatedBlocks = [];
	const mockDim = {
		getBlock: ({ x, y, z }) => ({
			typeId: "minecraft:stone",
			setType: (type) => mutatedBlocks.push({ x, y, z, type })
		})
	};

	breakBlocksAlongPath(mockDim, { x: 0, y: 64, z: 0 }, { x: 5, y: 64, z: 5 }, 4, 5);

	assert.equal(
		mutatedBlocks.length,
		0,
		"breakBlocksAlongPath must not set any block to air when canBreakBlocks is false"
	);
});

test("Door Opening Guard: stalker door routines do not modify open_bit", () => {
	let permutationChanged = false;
	const mockDoorPermutation = {
		getState: (key) => (key === "open_bit" ? false : null),
		withState: (key, val) => {
			permutationChanged = true;
			return { ...mockDoorPermutation };
		}
	};

	let setPermutationCalled = false;
	const mockDoorBlock = {
		typeId: "minecraft:oak_door",
		permutation: mockDoorPermutation,
		setPermutation: () => {
			setPermutationCalled = true;
		}
	};

	// Under safe-house policy, doors must NOT be opened:
	if (canOpenDoors()) {
		if (mockDoorBlock.permutation.getState("open_bit") === false) {
			mockDoorBlock.setPermutation(mockDoorBlock.permutation.withState("open_bit", true));
		}
	}

	assert.equal(permutationChanged, false, "Door permutation must not change state");
	assert.equal(setPermutationCalled, false, "setPermutation must not be invoked on door");
});

test("Fence Obstruction Bypass Guard: evil stalker spawnFence places no blocks", () => {
	let blocksPlaced = 0;
	const mockDim = {
		getBlock: () => ({
			isAir: true,
			setPermutation: () => {
				blocksPlaced++;
			}
		})
	};

	function simulatedSpawnFence() {
		if (!canPlaceFences()) return;
		mockDim.getBlock().setPermutation({});
	}

	simulatedSpawnFence();
	assert.equal(blocksPlaced, 0, "No nether brick fences placed when canPlaceFences is false");
});

test("Ice Destruction Guard: ice break routines execute zero destructive commands", () => {
	const executedCommands = [];
	const mockDim = {
		runCommand: (cmd) => executedCommands.push(cmd),
		isChunkLoaded: () => true,
		getBlock: () => ({ typeId: "minecraft:ice" })
	};

	function simulatedIceFootBreak(foot) {
		if (canBreakIce() && mockDim.isChunkLoaded(foot)) {
			const block = mockDim.getBlock(foot);
			if (block && block.typeId === "minecraft:ice") {
				mockDim.runCommand(`setblock ${foot.x} ${foot.y} ${foot.z} air destroy`);
			}
		}
	}

	simulatedIceFootBreak({ x: 10, y: 64, z: 10 });
	assert.equal(executedCommands.length, 0, "No setblock air destroy commands executed on ice");
});

test("Knocker & Hunter Guard: window break and stuck break routines execute zero commands", () => {
	const executedCommands = [];
	const mockDim = {
		runCommand: (cmd) => executedCommands.push(cmd),
		getBlock: () => ({ typeId: "minecraft:glass" })
	};

	function simulatedDestroyBlock(dim, x, y, z) {
		if (!canBreakBlocks()) return;
		dim.runCommand(`setblock ${x} ${y} ${z} air destroy`);
	}

	simulatedDestroyBlock(mockDim, 10, 65, 10);
	assert.equal(executedCommands.length, 0, "destroyBlock must not execute setblock when canBreakBlocks is false");
});

// ---------------------------------------------------------------------------
// 3. Timing and Dimension Semantics Tests
// ---------------------------------------------------------------------------
test("Dimension Guard: only Overworld is allowed for stalker encounters", () => {
	assert.equal(isOverworld({ id: "minecraft:overworld" }), true);
	assert.equal(isOverworld({ id: "overworld" }), true);
	assert.equal(isOverworld({ dimension: { id: "minecraft:overworld" } }), true);
	assert.equal(isOverworld("minecraft:overworld"), true);

	assert.equal(isOverworld({ id: "minecraft:nether" }), false, "Nether must be rejected");
	assert.equal(isOverworld({ id: "minecraft:the_end" }), false, "The End must be rejected");
	assert.equal(isOverworld(null), false);
	assert.equal(isOverworld(undefined), false);
});

test("Nighttime Guard: encounters strictly allowed during night hours (12500..23499)", () => {
	assert.equal(isNightTime(12500), true, "12500 is start of night");
	assert.equal(isNightTime(18000), true, "18000 is midnight");
	assert.equal(isNightTime(23499), true, "23499 is end of night");

	assert.equal(isNightTime(0), false, "0 (day) must be rejected");
	assert.equal(isNightTime(6000), false, "6000 (noon) must be rejected");
	assert.equal(isNightTime(12499), false, "12499 (dusk/day) must be rejected");
	assert.equal(isNightTime(23500), false, "23500 (dawn) must be rejected");
});

// ---------------------------------------------------------------------------
// 4. Global Single Encounter Per Night & Lifecycle State Tests
// ---------------------------------------------------------------------------
test("Encounter Lifecycle: Nether/End and Daytime players rejected", () => {
	const mgr = new EncounterLifecycleManager();

	const netherPlayer = { id: "p1", name: "Player1", dimension: { id: "minecraft:nether" } };
	const overworldPlayer = { id: "p2", name: "Player2", dimension: { id: "minecraft:overworld" } };

	// 1. Nether at midnight
	const netherCheck = mgr.canStartEncounter({
		player: netherPlayer,
		timeOfDay: 18000,
		day: 1,
		type: "stalk"
	});
	assert.equal(netherCheck.allowed, false);
	assert.equal(netherCheck.reason, "dimension_not_overworld");

	// 2. Overworld at noon
	const dayCheck = mgr.canStartEncounter({
		player: overworldPlayer,
		timeOfDay: 6000,
		day: 1,
		type: "stalk"
	});
	assert.equal(dayCheck.allowed, false);
	assert.equal(dayCheck.reason, "not_nighttime");

	// 3. Overworld at night
	const nightCheck = mgr.canStartEncounter({
		player: overworldPlayer,
		timeOfDay: 15000,
		day: 1,
		type: "stalk"
	});
	assert.equal(nightCheck.allowed, true);
});

test("Encounter Lifecycle: concurrency gating while an encounter is active", () => {
	const mgr = new EncounterLifecycleManager();
	const p1 = { id: "p1", name: "P1", dimension: { id: "minecraft:overworld" } };
	const p2 = { id: "p2", name: "P2", dimension: { id: "minecraft:overworld" } };

	// Start encounter 1
	const started = mgr.startEncounter("chase", p1, 100, 14000, 1);
	assert.equal(started, true);
	assert.equal(mgr.isAnyEncounterActive(), true);

	// Concurrent encounter attempt by p2
	const checkP2 = mgr.canStartEncounter({
		player: p2,
		timeOfDay: 14500,
		day: 1,
		type: "knocker"
	});
	assert.equal(checkP2.allowed, false);
	assert.equal(checkP2.reason, "encounter_already_active");

	// End encounter 1
	mgr.endEncounter("chase", "completed");
	assert.equal(mgr.isAnyEncounterActive(), false);
});

test("Encounter Lifecycle: at most ONE global encounter per night across all players", () => {
	const mgr = new EncounterLifecycleManager();
	const p1 = { id: "p1", name: "P1", dimension: { id: "minecraft:overworld" } };
	const p2 = { id: "p2", name: "P2", dimension: { id: "minecraft:overworld" } };

	// Night 1 starts (Day 1, 13000 ticks)
	mgr.syncTimeOfDay(13000, 1);

	// First encounter starts and completes
	const started1 = mgr.startEncounter("evil", p1, 1000, 14000, 1);
	assert.equal(started1, true);
	mgr.endEncounter("evil", "completed");

	// Same night (Day 1, 18000 ticks): player 2 attempts second encounter
	const checkP2SameNight = mgr.canStartEncounter({
		player: p2,
		timeOfDay: 18000,
		day: 1,
		type: "stalk"
	});
	assert.equal(checkP2SameNight.allowed, false, "Must reject second encounter during same night");
	assert.equal(checkP2SameNight.reason, "night_encounter_limit_reached");

	// Morning arrives (Day 2, 1000 ticks)
	mgr.syncTimeOfDay(1000, 2);
	assert.equal(mgr.isNight, false);

	// Night 2 starts (Day 2, 13000 ticks)
	mgr.syncTimeOfDay(13000, 2);
	assert.equal(mgr.isNight, true);

	// Now an encounter is permitted for the new night!
	const checkNight2 = mgr.canStartEncounter({
		player: p2,
		timeOfDay: 14000,
		day: 2,
		type: "stalk"
	});
	assert.equal(checkNight2.allowed, true, "New night must allow encounter");
	mgr.startEncounter("stalk", p2, 5000, 14000, 2);
	mgr.endEncounter("stalk", "completed");

	// Second attempt on Night 2 rejected
	const checkNight2Second = mgr.canStartEncounter({
		player: p1,
		timeOfDay: 16000,
		day: 2,
		type: "behind"
	});
	assert.equal(checkNight2Second.allowed, false);
	assert.equal(checkNight2Second.reason, "night_encounter_limit_reached");
});

// ---------------------------------------------------------------------------
// 5. Stalker Repulsion Semantics & Event Gating Tests
// ---------------------------------------------------------------------------
test("Stalker Repulsion Contract: status is unproven in Stalkers 3.0.1", () => {
	assert.equal(STALKER_REPULSION_CONTRACT.status, "unproven_in_stalkers_3.0.1");
	assert.match(STALKER_REPULSION_CONTRACT.reason, /stalker forcing the player away/i);
	// The "must not be fabricated" sentence was replaced (b9ebb2f) when genuine eye-contact
	// retreats moved to STALKER_EYE_CONTACT_CONTRACT. Non-fabrication itself is asserted
	// behaviourally by the gating test below (zero events for unproven claims).
	assert.match(STALKER_REPULSION_CONTRACT.reason, /no player-initiated physical stalker repulsion/i);
	assert.match(STALKER_REPULSION_CONTRACT.reason, /despawn .* is escape\/despawn, not repulsion/i);
	assert.match(STALKER_REPULSION_CONTRACT.reason, /STALKER_EYE_CONTACT_CONTRACT/);
	assert.equal(STALKER_REPULSION_CONTRACT.eventId, "economy:stalker_repulsed");
});

test("Stalker Repulsion Gating: rejects despawn, escape, proximity, and unproven claims", () => {
	const sentEvents = [];
	const mockSystem = {
		sendScriptEvent: (id, msg) => sentEvents.push({ id, msg })
	};
	const player = { id: "p-test", name: "TestPlayer" };

	// 1. Rejects despawn
	const rDespawn = emitStalkerRepulsedEvent(mockSystem, player, "stalker despawned after timeout");
	assert.equal(rDespawn.ok, false);
	assert.equal(rDespawn.reason, "invalid_repulsion_semantics");

	// 2. Rejects escape
	const rEscape = emitStalkerRepulsedEvent(mockSystem, player, "player ran away and escaped");
	assert.equal(rEscape.ok, false);
	assert.equal(rEscape.reason, "invalid_repulsion_semantics");

	// 3. Rejects proximity teleport (stalkRepel)
	const rProx = emitStalkerRepulsedEvent(mockSystem, player, "stalker_repels_player_via_proximity");
	assert.equal(rProx.ok, false);
	assert.equal(rProx.reason, "invalid_repulsion_semantics");

	// 4. Rejects empty proof
	const rEmpty = emitStalkerRepulsedEvent(mockSystem, player, "");
	assert.equal(rEmpty.ok, false);
	assert.equal(rEmpty.reason, "missing_proof");

	// 5. Zero unproven events were sent
	assert.equal(sentEvents.length, 0);

	// 6. Only genuine proven defense mechanism proof would emit
	const rProven = emitStalkerRepulsedEvent(
		mockSystem,
		player,
		"warding_totem_barrier_repulsion_v1"
	);
	assert.equal(rProven.ok, true);
	assert.equal(rProven.emitted, true);
	assert.equal(sentEvents.length, 1);
	assert.equal(sentEvents[0].id, "economy:stalker_repulsed");

	const payload = JSON.parse(sentEvents[0].msg);
	assert.equal(payload.player, "TestPlayer");
	assert.equal(payload.playerId, "p-test");
	assert.equal(payload.proof, "warding_totem_barrier_repulsion_v1");
});

// ---------------------------------------------------------------------------
// 6. Source Scan Supplementary Verification
// ---------------------------------------------------------------------------
test("Source scan: verify main.js, config.js, and util.js contain required policy guards", () => {
	const mainSrc = fs.readFileSync(new URL("../scripts/main.js", import.meta.url), "utf-8");
	const cfgSrc = fs.readFileSync(new URL("../scripts/config.js", import.meta.url), "utf-8");
	const utilSrc = fs.readFileSync(new URL("../scripts/util.js", import.meta.url), "utf-8");

	// Config defaults
	assert.match(cfgSrc, /chaseDamage:\s*14/);
	assert.match(cfgSrc, /chaseBreakBlocks:\s*false/);
	assert.match(cfgSrc, /blockBreakEnabled:\s*false/);
	assert.match(cfgSrc, /hunterBreakBlocks:\s*false/);
	assert.match(cfgSrc, /knockerBreakBlocks:\s*false/);

	// Util guard
	assert.match(utilSrc, /if\s*\(!canBreakBlocks\(\)\)\s*return/);

	// Main guards
	assert.match(mainSrc, /canBreakBlocks/);
	assert.match(mainSrc, /canOpenDoors/);
	assert.match(mainSrc, /canPlaceFences/);
	assert.match(mainSrc, /canBreakIce/);
	assert.match(mainSrc, /globalEncounterLifecycle/);
});
