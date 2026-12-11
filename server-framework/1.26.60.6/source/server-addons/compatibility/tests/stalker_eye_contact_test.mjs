import { isGameplayPlayer, isMapSurveyor } from '../vendor/stalkers/scripts/map-surveyor.js';
import { hudClientPrelude } from './helpers/hud_client_inline.mjs';
import test, { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import {
	STALKER_EYE_CONTACT_CONTRACT,
	STALKER_REPULSION_CONTRACT,
	STALKER_EYE_CONTACT_EVENT_ID,
	STALKER_EYE_CONTACT_PENDING_PROP,
	MAX_EYE_CONTACT_PAYLOAD_BYTES,
	getUtf8ByteLength,
	emitStalkerEyeContactRetreatEvent,
	emitStalkerRepulsedEvent,
	getStalkerEyeContactPending,
	clearStalkerEyeContactPending,
	resetEmittedEncountersForTesting,
	isOverworld
} from "../vendor/stalkers/scripts/server-policy.js";

const mainJsPath = fileURLToPath(
	new URL("../vendor/stalkers/scripts/main.js", import.meta.url)
);

class MockEntity {
	constructor(
		id,
		typeId,
		location = { x: 10, y: 64, z: 10 },
		dimension = { id: "minecraft:overworld" }
	) {
		this.id = id;
		this.typeId = typeId;
		this.location = { ...location };
		this.dimension = {
			id: typeof dimension === "string" ? dimension : (dimension?.id ?? "minecraft:overworld"),
			playSound: () => {},
			runCommand: () => {},
			...(typeof dimension === "object" ? dimension : {})
		};
		this.isValid = true;
		this.props = new Map();
		this.dynamicProps = new Map();
		this.tags = new Set();
		this.despawned = false;
		this.removed = false;
		this.failWrites = false;
	}
	getProperty(k) {
		return this.props.get(k);
	}
	setProperty(k, v) {
		this.props.set(k, v);
	}
	getDynamicProperty(k) {
		return this.dynamicProps.get(k);
	}
	setDynamicProperty(k, v) {
		if (this.failWrites) {
			throw new Error("Simulated entity property write failure");
		}
		if (v === undefined) this.dynamicProps.delete(k);
		else this.dynamicProps.set(k, v);
	}
	hasTag(t) {
		return this.tags.has(t);
	}
	addTag(t) {
		this.tags.add(t);
	}
	triggerEvent(evt) {
		if (evt === "pntmc:despawn") {
			this.despawned = true;
		}
	}
	teleport(loc, opts) {
		if (loc) {
			this.location = { ...this.location, ...loc };
		}
	}
	remove() {
		this.removed = true;
		this.isValid = false;
	}
	getComponent() {
		return null;
	}
	getViewDirection() {
		return { x: 0, y: 0, z: 1 };
	}
}

class MockPlayer {
	constructor(
		id,
		name = "Alex",
		location = { x: 0, y: 64, z: 0 },
		dimension = { id: "minecraft:overworld" }
	) {
		this.id = id;
		this.name = name;
		this.location = { ...location };
		this.dimension = dimension;
		this.isValid = true;
		this.dynamicProps = new Map();
		this.failWrites = false;
		this.effects = [];
		this.sounds = [];
		this.commands = [];
	}
	getDynamicProperty(k) {
		return this.dynamicProps.get(k);
	}
	setDynamicProperty(k, v) {
		if (this.failWrites) {
			throw new Error("Simulated player dynamic property write failure");
		}
		if (v === undefined) this.dynamicProps.delete(k);
		else this.dynamicProps.set(k, v);
	}
	addEffect(eff, ticks, opts) {
		this.effects.push({ eff, ticks, opts });
	}
	playSound(snd, opts) {
		this.sounds.push({ snd, opts });
	}
	runCommand(cmd) {
		this.commands.push(cmd);
	}
	teleport(loc, opts) {
		this.location = { ...loc };
	}
	getHeadLocation() {
		return { x: this.location.x, y: this.location.y + 1.62, z: this.location.z };
	}
	getViewDirection() {
		return { x: 0, y: 0, z: 1 };
	}
	getRotation() {
		return { x: 0, y: 0 };
	}
	getVelocity() {
		return { x: 0, y: 0, z: 0 };
	}
	getGameMode() {
		return 0;
	}
}

function loadMainJsInVm(customSandbox = {}) {
	const rawCode = fs.readFileSync(mainJsPath, "utf8");

	let transformed = rawCode.replace(
		/import\s+[\s\S]*?from\s+['"][^'"]+['"];?/g,
		""
	);
	transformed = transformed.replace(
		/export\s+function\s+([a-zA-Z0-9_$]+)/g,
		"function $1"
	);
	transformed = transformed.replace(
		/export\s+const\s+([a-zA-Z0-9_$]+)/g,
		"const $1"
	);
	transformed = transformed.replace(
		/export\s*\{\s*([^}]+)\s*\};?/g,
		(_, exportsList) => {
			return exportsList
				.split(",")
				.map((s) => `globalThis.${s.trim()} = ${s.trim()};`)
				.join("\n");
		}
	);

	const dummySub = { subscribe: () => {} };
	const mockWorld = {
		afterEvents: {
			entitySpawn: dummySub,
			entityLoad: dummySub,
			worldLoad: dummySub,
			entityDie: dummySub,
			playerLeave: dummySub,
			playerDimensionChange: dummySub,
			playerInteractWithBlock: dummySub,
			playerPlaceBlock: dummySub,
			playerBreakBlock: dummySub,
			entityHurt: dummySub,
			entityHitEntity: dummySub,
			projectileHitBlock: dummySub,
			projectileHitEntity: dummySub,
			playerSpawn: dummySub
		},
		beforeEvents: {
			playerInteractWithBlock: dummySub,
			playerBreakBlock: dummySub,
			startup: dummySub
		},
		getDimension: () => ({
			id: "minecraft:overworld",
			getEntities: () => [],
			spawnEntity: () => new MockEntity("spawned", "pntmc:stalker"),
			playSound: () => {},
			runCommand: () => {}
		}),
		getAllPlayers: () => [],
		getPlayers: () => [],
		getEntity: () => null,
		getDay: () => 1,
		getTimeOfDay: () => 13000,
		getAbsoluteTime: () => 1000,
		getDynamicProperty: () => undefined,
		setDynamicProperty: () => {}
	};

	const intervals = new Map();
	const timeouts = new Map();
	let nextRunId = 1;

	const mockSystem = {
		afterEvents: {scriptEventReceive: dummySub},
		currentTick: 100,
		run: (fn) => fn(),
		runTimeout: (fn, ticks) => {
			const id = nextRunId++;
			timeouts.set(id, fn);
			return id;
		},
		runInterval: (fn, ticks) => {
			const id = nextRunId++;
			intervals.set(id, fn);
			return id;
		},
		clearRun: (id) => {
			intervals.delete(id);
			timeouts.delete(id);
		},
		sendScriptEvent: () => {},
		beforeEvents: {
			startup: dummySub
		}
	};

	class MockPlayerClass {}

	const baseSandbox = {
		Date,
		Math,
		JSON,
		Number,
		Boolean,
		String,
		Map,
		Set,
		Array,
		Object,
		RegExp,
		console,
		world: mockWorld,
		system: mockSystem,
		Player: MockPlayerClass,
		BlockPermutation: { resolve: () => ({ getState: () => false }) },
		CommandPermissionLevel: { Any: 0 },
		CustomCommandParamType: { Enum: 0, Integer: 1 },
		CustomCommandStatus: { Success: 1, Failure: 0 },
		EntityDamageCause: { override: "override", suffocation: "suffocation" },
		GameMode: { spectator: 3, survival: 0 },
		// Server-policy exports
		canBreakBlocks: () => false,
		canOpenDoors: () => false,
		canPlaceFences: () => false,
		canBreakIce: () => false,
		isOverworld: (d) => isOverworld(d),
		isNightTime: () => true,
		globalEncounterLifecycle: {
			setStorageAdapter: () => {},
			isAnyEncounterActive: () => false,
			canStartEncounter: () => ({ allowed: true }),
			startEncounter: () => true,
			endEncounter: () => true,
			syncTimeOfDay: () => {}
		},
		emitStalkerRepulsedEvent,
		STALKER_REPULSION_CONTRACT,
		emitStalkerEyeContactRetreatEvent,
		STALKER_EYE_CONTACT_CONTRACT,
		STALKER_EYE_CONTACT_EVENT_ID,
		STALKER_EYE_CONTACT_PENDING_PROP,
		MAX_EYE_CONTACT_PAYLOAD_BYTES,
		getUtf8ByteLength,
		LIFECYCLE_STORAGE_KEY: "stalkers:encounter_lifecycle_v1",
		// Config mocks
		getStalkerConfig: () => ({
			blockBreakEnabled: false,
			hunterBreakBlocks: false,
			knockerBreakBlocks: false,
			ambientWatchEnabled: false,
			underBedEnabled: false,
			underBedChance: 0,
			underBedStartDays: 0,
			evilStalkerEnabled: false,
			evilStalkerChance: 0,
			evilStalkerNightOnly: true,
			caveEnabled: true,
			peekWindowEnabled: true,
			handEnabled: true,
			holePeekEnabled: true,
			hunterEnabled: true,
			knockerEnabled: true,
			stalkLifetimeTicks: 600,
			distantStalkDistance: 32,
			closeStalkDistance: 12,
			distantMinPlayerDistance: 22,
			stalkRepelEnabled: false,
			stalkRepelDistance: 8,
			proximityDespawn: 6,
			chaseEnabled: false,
			breakEventEnabled: false,
			behindEnabled: false,
			behindScareTicks: 80,
			easterEggEnabled: false,
			horrorWomanEnabled: false,
			horrorWomanChance: 0,
			iceStalkerEnabled: false,
			iceStalkerChance: 0,
			shadowStalkerEnabled: false,
			shadowStalkerChance: 0,
			onlyHeadEnabled: false,
			onlyHeadChance: 0,
			stalkCoverEnabled: false,
			waterHeadEnabled: false,
			waterHeadChance: 0,
			holeStalker2Enabled: false,
			holeStalker2Chance: 0
		}),
		loadStalkerConfig: () => {},
		behindScareCooldownTicks: () => 200,
		breakEventIntervalTicks: () => 200,
		chaseCooldownTicks: () => 200,
		chaseDurationTicks: () => 200,
		chaseIntervalTicks: () => 20,
		evilStalkerCooldownTicks: () => 200,
		stalkRollIntervalTicks: () => 200,
		encGapMinTicks: () => 20,
		encGapMaxTicks: () => 40,
		registerStalkerConfigCommands: () => {},
		// Util mocks
		showEvilStalkerJumpscareUi: () => {},
		showUnderBedJumpscareUi: () => {},
		STALKER_DOOR_ID: "pntmc:stalker_door",
		applyStalkSpawnMeta: () => {},
		findDoorWatchSpot: () => null,
		findStalkPlacement: () => null,
		findStalkPlacementForStyle: () => null,
		findTreePeekSpot: () => null,
		findTreePeekSpotAtTree: () => null,
		findWindowWatchSpot: () => null,
		hasWindowBetween: () => false,
		isDoorWatchEntity: () => false,
		isWindowStalkEntity: () => false,
		pickWindowEventScaleX10: () => 20,
		pickWindowStalkImageIndex: () => 0,
		playDoorKnock: () => {},
		pickPreferredImageIndex: () => 0,
		shouldDespawnDoorWatch: () => false,
		yawToward: () => 0,
		breakBlocksAlongPath: () => {},
		findGround: () => null,
		isSolidGround: () => true,
		horizontalLook: () => ({ x: 0, z: 1 }),
		isInPlayerView: () => true,
		randomInt: (min, max) => min,
		randomPlayer: (arr) => arr[0] ?? null,
		spawnRingPos: () => ({ x: 0, y: 64, z: 0 }),
		stalkerHeightForIndex: () => 2,
		STALKER_SPAWN_Y_OFFSET: 0,
		isAir: () => true,
		evaluateHoleSpot: () => null,
		findHandPeekSpot: () => null,
		findSurvivableSpot: () => null,
		findStalkWindowPeekSpot: () => null,
		STALK_WINDOW_PEEK2_VARIANT: 1,
		doorWatchMatchesClicked: () => false,
		...customSandbox,
		system: {
			...mockSystem,
			...(customSandbox.system || {})
		},
		world: {
			...mockWorld,
			...(customSandbox.world || {})
		}
	};

	const context = vm.createContext(Object.assign(baseSandbox,{isGameplayPlayer,isMapSurveyor}));
	vm.runInContext(hudClientPrelude() + transformed, context);
	return baseSandbox;
}

describe("Milestone 11 ('Don't Blink') Eye-Contact Retreat Producer Tests", () => {
	beforeEach(() => {
		resetEmittedEncountersForTesting();
	});

	describe("1. Contract and Diagnostics Specification", () => {
		it("exports STALKER_EYE_CONTACT_CONTRACT with full milestone 11 attributes", () => {
			assert.strictEqual(STALKER_EYE_CONTACT_CONTRACT.eventId, "economy:stalker_eye_contact_retreat");
			assert.strictEqual(STALKER_EYE_CONTACT_CONTRACT.pendingProperty, "economy:stalker_eye_contact_pending");
			assert.strictEqual(STALKER_EYE_CONTACT_CONTRACT.version, 1);
			assert.strictEqual(STALKER_EYE_CONTACT_CONTRACT.status, "implemented_milestone_11");
			assert.deepStrictEqual(STALKER_EYE_CONTACT_CONTRACT.eligibleEntities, [
				"pntmc:cave_stalker",
				"pntmc:tree_peek"
			]);
			assert.strictEqual(STALKER_EYE_CONTACT_CONTRACT.requiredDimension, "minecraft:overworld");
			assert.strictEqual(STALKER_EYE_CONTACT_CONTRACT.minDurationTicks["pntmc:cave_stalker"], 30);
			assert.strictEqual(STALKER_EYE_CONTACT_CONTRACT.minDurationTicks["pntmc:tree_peek"], 40);
			assert.ok(STALKER_EYE_CONTACT_CONTRACT.description.length > 20);
		});

		it("preserves emitStalkerRepulsedEvent strict reject semantics for old clients", () => {
			const player = new MockPlayer("p1", "Steve");
			const mockSystem = { sendScriptEvent: () => {} };

			const rej1 = emitStalkerRepulsedEvent(mockSystem, player, "despawn on timeout");
			assert.strictEqual(rej1.ok, false);
			assert.strictEqual(rej1.reason, "invalid_repulsion_semantics");

			const rej2 = emitStalkerRepulsedEvent(mockSystem, player, "stalker_repels_player proximity");
			assert.strictEqual(rej2.ok, false);
			assert.strictEqual(rej2.reason, "invalid_repulsion_semantics");

			const rej3 = emitStalkerRepulsedEvent(mockSystem, player, "unproven escape");
			assert.strictEqual(rej3.ok, false);
			assert.strictEqual(rej3.reason, "invalid_repulsion_semantics");

			const rej4 = emitStalkerRepulsedEvent(mockSystem, null, "valid_proof");
			assert.strictEqual(rej4.ok, false);
			assert.strictEqual(rej4.reason, "invalid_player");
		});

		it("preserves updated diagnostic on STALKER_REPULSION_CONTRACT", () => {
			assert.ok(STALKER_REPULSION_CONTRACT.reason.includes("STALKER_EYE_CONTACT_CONTRACT"));
			assert.strictEqual(STALKER_REPULSION_CONTRACT.status, "unproven_in_stalkers_3.0.1");
		});
	});

	describe("2. emitStalkerEyeContactRetreatEvent Validation and Boundaries", () => {
		let mockSystem;
		let dispatchedEvents;

		beforeEach(() => {
			dispatchedEvents = [];
			mockSystem = {
				sendScriptEvent: (id, payloadStr) => {
					dispatchedEvents.push({ id, payload: JSON.parse(payloadStr) });
				}
			};
		});

		it("rejects invalid or dead player", () => {
			const entity = new MockEntity("c1", "pntmc:cave_stalker");
			const r1 = emitStalkerEyeContactRetreatEvent(mockSystem, null, entity, { durationTicks: 30 });
			assert.strictEqual(r1.ok, false);
			assert.strictEqual(r1.reason, "invalid_player");

			const invalidP = new MockPlayer("p1", "Steve");
			invalidP.isValid = false;
			const r2 = emitStalkerEyeContactRetreatEvent(mockSystem, invalidP, entity, { durationTicks: 30 });
			assert.strictEqual(r2.ok, false);
			assert.strictEqual(r2.reason, "invalid_player");
		});

		it("rejects ineligible entity types (e.g. evil_stalker, knocker, regular stalker)", () => {
			const player = new MockPlayer("p1", "Steve");
			const ineligible = new MockEntity("e1", "pntmc:evil_stalker");
			const r = emitStalkerEyeContactRetreatEvent(mockSystem, player, ineligible, { durationTicks: 40 });
			assert.strictEqual(r.ok, false);
			assert.strictEqual(r.reason, "ineligible_entity_type");
			assert.strictEqual(dispatchedEvents.length, 0);
		});

		it("rejects wrong dimension (Nether or The End)", () => {
			const player = new MockPlayer("p1", "Steve", { x: 0, y: 64, z: 0 }, { id: "minecraft:nether" });
			const entity = new MockEntity("c1", "pntmc:cave_stalker", { x: 5, y: 64, z: 5 }, { id: "minecraft:nether" });

			const r = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30 });
			assert.strictEqual(r.ok, false);
			assert.strictEqual(r.reason, "dimension_not_overworld");
			assert.strictEqual(dispatchedEvents.length, 0);
		});

		it("rejects debug-spawned or scripted entities", () => {
			const player = new MockPlayer("p1", "Steve");
			const debugEntity = new MockEntity("c1", "pntmc:cave_stalker");
			debugEntity.addTag("pntmc_debug");

			const r1 = emitStalkerEyeContactRetreatEvent(mockSystem, player, debugEntity, { durationTicks: 30 });
			assert.strictEqual(r1.ok, false);
			assert.strictEqual(r1.reason, "debug_or_scripted_not_eligible");

			const debugPropEntity = new MockEntity("c2", "pntmc:cave_stalker");
			debugPropEntity.setDynamicProperty("pntmc:debug", true);
			const r2 = emitStalkerEyeContactRetreatEvent(mockSystem, player, debugPropEntity, { durationTicks: 30 });
			assert.strictEqual(r2.ok, false);
			assert.strictEqual(r2.reason, "debug_or_scripted_not_eligible");

			const normalEntity = new MockEntity("c3", "pntmc:cave_stalker");
			const r3 = emitStalkerEyeContactRetreatEvent(mockSystem, player, normalEntity, { durationTicks: 30, debug: true });
			assert.strictEqual(r3.ok, false);
			assert.strictEqual(r3.reason, "debug_or_scripted_not_eligible");
		});

		it("rejects timeouts, proximity, and stalkRepel semantics", () => {
			const player = new MockPlayer("p1", "Steve");
			const entity = new MockEntity("c1", "pntmc:cave_stalker");

			const r1 = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30, timeout: true });
			assert.strictEqual(r1.ok, false);
			assert.strictEqual(r1.reason, "invalid_retreat_semantics");

			const r2 = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30, proximity: true });
			assert.strictEqual(r2.ok, false);
			assert.strictEqual(r2.reason, "invalid_retreat_semantics");

			const r3 = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30, stalkRepel: true });
			assert.strictEqual(r3.ok, false);
			assert.strictEqual(r3.reason, "invalid_retreat_semantics");

			const r4 = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30, reason: "stalker_repels_player" });
			assert.strictEqual(r4.ok, false);
			assert.strictEqual(r4.reason, "invalid_retreat_semantics");
		});

		it("rejects insufficient stare duration", () => {
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("c1", "pntmc:cave_stalker");
			const tree = new MockEntity("t1", "pntmc:tree_peek");

			const rCave = emitStalkerEyeContactRetreatEvent(mockSystem, player, cave, { durationTicks: 29 });
			assert.strictEqual(rCave.ok, false);
			assert.strictEqual(rCave.reason, "insufficient_stare_duration");

			const rTree = emitStalkerEyeContactRetreatEvent(mockSystem, player, tree, { durationTicks: 39 });
			assert.strictEqual(rTree.ok, false);
			assert.strictEqual(rTree.reason, "insufficient_stare_duration");
		});

		it("fails closed on player dynamic property write failure", () => {
			const player = new MockPlayer("p1", "Steve");
			player.failWrites = true;
			const cave = new MockEntity("c1", "pntmc:cave_stalker");

			const r = emitStalkerEyeContactRetreatEvent(mockSystem, player, cave, { durationTicks: 30 });
			assert.strictEqual(r.ok, false);
			assert.strictEqual(r.reason, "persistence_failure");
			assert.strictEqual(dispatchedEvents.length, 0, "Must NOT dispatch script event when persistence fails");
		});

		it("retains durable pending record when system.sendScriptEvent throws", () => {
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("c1", "pntmc:cave_stalker");

			const throwingSystem = {
				sendScriptEvent: () => {
					throw new Error("Event delivery pipeline failed");
				}
			};

			const r = emitStalkerEyeContactRetreatEvent(throwingSystem, player, cave, { durationTicks: 30 });
			assert.strictEqual(r.ok, true);
			assert.strictEqual(r.emitted, false);
			assert.strictEqual(r.pendingRecorded, true);
			assert.strictEqual(r.eventError, "Event delivery pipeline failed");

			// Pending property must still be durably present on player
			const pending = getStalkerEyeContactPending(player);
			assert.ok(pending);
			assert.strictEqual(pending.playerId, "p1");
			assert.strictEqual(pending.durationTicks, 30);
		});

		it("emits exact-once and deduplicates repeated encounters", () => {
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("c1", "pntmc:cave_stalker");

			const r1 = emitStalkerEyeContactRetreatEvent(mockSystem, player, cave, { durationTicks: 30 });
			assert.strictEqual(r1.ok, true);
			assert.strictEqual(dispatchedEvents.length, 1);

			// Second attempt with same encounter fails dedup
			const r2 = emitStalkerEyeContactRetreatEvent(mockSystem, player, cave, { durationTicks: 30 });
			assert.strictEqual(r2.ok, false);
			assert.strictEqual(r2.reason, "encounter_already_emitted");
			assert.strictEqual(dispatchedEvents.length, 1);
		});

		it("allows clearing pending evidence upon BA ACK", () => {
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("c1", "pntmc:cave_stalker");

			emitStalkerEyeContactRetreatEvent(mockSystem, player, cave, { durationTicks: 30 });
			assert.ok(getStalkerEyeContactPending(player));

			const cleared = clearStalkerEyeContactPending(player);
			assert.strictEqual(cleared, true);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("correctly calculates UTF-8 byte length matching Buffer.byteLength for ASCII and multibyte strings", () => {
			const samples = [
				"",
				"hello world",
				"1234567890!@#$%^&*()_+",
				"café au lait",
				"naïve Señor",
				"Привет мир",
				"こんにちは",
				"你好世界",
				"😀",
				"🎉🚀✨🔥",
				"Player_🎮_Test_测试_123",
				"\uD800",
				"\uDC00",
				"a\uD800b\uDC00c",
				"Emoji \uD83D\uDE00 in text"
			];
			for (const s of samples) {
				const expected = Buffer.byteLength(s, "utf8");
				const actual = getUtf8ByteLength(s);
				assert.strictEqual(actual, expected, `Mismatch for string "${s}": expected ${expected}, got ${actual}`);
			}
		});

		it("enforces 1024-byte payload limit using exact UTF-8 byte counter with multibyte and ASCII payloads", () => {
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("c1", "pntmc:cave_stalker");

			// 1. Valid multibyte payload within 1024 bytes
			const validMultibyte = "洞窟_Stalker_👻_123";
			const rValid = emitStalkerEyeContactRetreatEvent(mockSystem, player, cave, {
				durationTicks: 30,
				encounterId: validMultibyte
			});
			assert.strictEqual(rValid.ok, true);
			assert.strictEqual(dispatchedEvents.length, 1);
			resetEmittedEncountersForTesting();

			// 2. Multibyte payload where JS length < 1024 but UTF-8 bytes > 1024
			// 64 emojis in player name (256 bytes) + 128 emojis in encounterId (512 bytes) + 64 emojis in reason (256 bytes) = 1024 bytes.
			// Plus JSON overhead (~150 bytes) = ~1174 UTF-8 bytes > 1024, while JS length is ~400 (< 1024).
			const pMultibyte = new MockPlayer("p-multi", "😀".repeat(64));
			const caveOver = new MockEntity("c-over", "pntmc:cave_stalker");
			const rOver = emitStalkerEyeContactRetreatEvent(mockSystem, pMultibyte, caveOver, {
				durationTicks: 30,
				encounterId: "😀".repeat(128),
				reason: "😀".repeat(64)
			});
			assert.strictEqual(rOver.ok, false);
			assert.strictEqual(rOver.reason, "payload_exceeds_byte_limit");
			assert.strictEqual(dispatchedEvents.length, 1, "Must not emit when payload exceeds 1024 UTF-8 bytes");
			resetEmittedEncountersForTesting();

			// 3. Exact boundary test
			const testEntity1024 = new MockEntity("c-bound", "pntmc:cave_stalker");
			const dummyPayload = {
				version: 1,
				eventId: STALKER_EYE_CONTACT_EVENT_ID,
				player: "Steve",
				playerId: "p1",
				entityType: "pntmc:cave_stalker",
				entityId: testEntity1024.id,
				dimension: "minecraft:overworld",
				durationTicks: 30,
				encounterId: "",
				reason: "eye_contact_retreat",
				timestamp: 1700000000000
			};
			const baseJson = JSON.stringify(dummyPayload);
			const baseBytes = Buffer.byteLength(baseJson, "utf8");
			const neededFor1024 = 1024 - baseBytes;

			const exactEncounterId = "A".repeat(neededFor1024);
			const origDateNow = Date.now;
			Date.now = () => 1700000000000;
			try {
				const r1024 = emitStalkerEyeContactRetreatEvent(mockSystem, player, testEntity1024, {
					durationTicks: 30,
					encounterId: exactEncounterId
				});
				assert.strictEqual(r1024.ok, true, "Exactly 1024 UTF-8 bytes must be accepted");

				const testEntity1025 = new MockEntity("c-bound-2", "pntmc:cave_stalker");
				const r1025 = emitStalkerEyeContactRetreatEvent(mockSystem, player, testEntity1025, {
					durationTicks: 30,
					encounterId: exactEncounterId + "B"
				});
				assert.strictEqual(r1025.ok, false);
				assert.strictEqual(r1025.reason, "payload_exceeds_byte_limit");
			} finally {
				Date.now = origDateNow;
			}
		});

		it("fails closed without throwing when entity.dimension getter throws", () => {
			const player = new MockPlayer("p1", "Steve");
			const entity = new MockEntity("c1", "pntmc:cave_stalker");
			Object.defineProperty(entity, "dimension", {
				get: () => { throw new Error("Simulated entity.dimension read error"); }
			});

			const r = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30 });
			assert.strictEqual(r.ok, false);
			assert.strictEqual(r.reason, "proof_read_failure");
			assert.strictEqual(dispatchedEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("fails closed without throwing when player.dimension getter throws", () => {
			const player = new MockPlayer("p1", "Steve");
			const entity = new MockEntity("c1", "pntmc:cave_stalker");
			Object.defineProperty(player, "dimension", {
				get: () => { throw new Error("Simulated player.dimension read error"); }
			});

			const r = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30 });
			assert.strictEqual(r.ok, false);
			assert.strictEqual(r.reason, "proof_read_failure");
			assert.strictEqual(dispatchedEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("fails closed without throwing when entity.hasTag throws", () => {
			const player = new MockPlayer("p1", "Steve");
			const entity = new MockEntity("c1", "pntmc:cave_stalker");
			entity.hasTag = () => { throw new Error("Simulated entity.hasTag error"); };

			const r = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30 });
			assert.strictEqual(r.ok, false);
			assert.strictEqual(r.reason, "proof_read_failure");
			assert.strictEqual(dispatchedEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("fails closed without throwing when entity.getDynamicProperty throws", () => {
			const player = new MockPlayer("p1", "Steve");
			const entity = new MockEntity("c1", "pntmc:cave_stalker");
			entity.getDynamicProperty = () => { throw new Error("Simulated entity.getDynamicProperty error"); };

			const r = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30 });
			assert.strictEqual(r.ok, false);
			assert.strictEqual(r.reason, "proof_read_failure");
			assert.strictEqual(dispatchedEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("fails closed without throwing when player.name getter throws", () => {
			const player = new MockPlayer("p1", "Steve");
			const entity = new MockEntity("c1", "pntmc:cave_stalker");
			Object.defineProperty(player, "name", {
				get: () => { throw new Error("Simulated player.name read error"); }
			});

			const r = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30 });
			assert.strictEqual(r.ok, false);
			assert.strictEqual(r.reason, "proof_read_failure");
			assert.strictEqual(dispatchedEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("fails closed without throwing when player or entity is invalidated between checks", () => {
			const player = new MockPlayer("p1", "Steve");
			const entity = new MockEntity("c1", "pntmc:cave_stalker");
			Object.defineProperty(player, "isValid", {
				get: () => { throw new Error("Player invalidated"); }
			});

			const r1 = emitStalkerEyeContactRetreatEvent(mockSystem, player, entity, { durationTicks: 30 });
			assert.strictEqual(r1.ok, false);
			assert.strictEqual(r1.reason, "invalid_player");

			const validPlayer = new MockPlayer("p2", "Alex");
			Object.defineProperty(entity, "isValid", {
				get: () => { throw new Error("Entity invalidated"); }
			});
			const r2 = emitStalkerEyeContactRetreatEvent(mockSystem, validPlayer, entity, { durationTicks: 30 });
			assert.strictEqual(r2.ok, false);
			assert.strictEqual(r2.reason, "invalid_entity");
		});

		it("overwrites single pending milestone evidence cleanly for subsequent unlocks", () => {
			const player = new MockPlayer("p1", "Steve");
			const cave1 = new MockEntity("c1", "pntmc:cave_stalker");
			const cave2 = new MockEntity("c2", "pntmc:cave_stalker");

			// First encounter
			const r1 = emitStalkerEyeContactRetreatEvent(mockSystem, player, cave1, { durationTicks: 30 });
			assert.strictEqual(r1.ok, true);
			const pending1 = getStalkerEyeContactPending(player);
			assert.strictEqual(pending1.entityId, "c1");

			// Second encounter before ACK - overwrites single pending record
			const r2 = emitStalkerEyeContactRetreatEvent(mockSystem, player, cave2, { durationTicks: 35 });
			assert.strictEqual(r2.ok, true);
			const pending2 = getStalkerEyeContactPending(player);
			assert.strictEqual(pending2.entityId, "c2");
			assert.strictEqual(pending2.durationTicks, 35);
		});
	});

	describe("3. Cave Stalker (tickCave) Modified Branch Behavioral Tests", () => {
		let scriptEvents;
		let mockSystem;
		let lookResult;

		beforeEach(() => {
			scriptEvents = [];
			lookResult = true;
			mockSystem = {
				currentTick: 100,
				run: (fn) => fn(),
				runTimeout: (fn) => 1,
				runInterval: () => 1,
				clearRun: () => {},
				sendScriptEvent: (id, payloadStr) => {
					scriptEvents.push({ id, payload: JSON.parse(payloadStr) });
				}
			};
		});

		function makeCaveVm() {
			return loadMainJsInVm({
				system: mockSystem,
				isInPlayerView: () => lookResult
			});
		}

		it("qualifies genuine Overworld eye contact stare >= 30 ticks and emits once", () => {
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve", { x: 0, y: 64, z: 0 });
			const cave = new MockEntity("cave-1", "pntmc:cave_stalker", { x: 10, y: 64, z: 0 });
			cave.setDynamicProperty("pntmc:stk_spawn_tick", 50);

			// Tick 1: seen at tick 100 -> records TIMER = 100
			sandbox.tickCave(cave, player, 100);
			assert.strictEqual(cave.getDynamicProperty("pntmc:stk_timer"), 100);
			assert.strictEqual(scriptEvents.length, 0, "No event on first sight");
			assert.strictEqual(cave.despawned, false);

			// Tick 2: looked for 15 ticks (tick 115) -> still looking, no event
			sandbox.tickCave(cave, player, 115);
			assert.strictEqual(scriptEvents.length, 0, "No event before 30 ticks");
			assert.strictEqual(cave.despawned, false);

			// Tick 3: looked for 30 ticks (tick 130) -> QUALIFIES!
			sandbox.tickCave(cave, player, 130);
			assert.strictEqual(scriptEvents.length, 1, "Must emit script event on 30 ticks stare");
			assert.strictEqual(scriptEvents[0].id, "economy:stalker_eye_contact_retreat");
			assert.strictEqual(scriptEvents[0].payload.version, 1);
			assert.strictEqual(scriptEvents[0].payload.playerId, "p1");
			assert.strictEqual(scriptEvents[0].payload.entityType, "pntmc:cave_stalker");
			assert.strictEqual(scriptEvents[0].payload.dimension, "minecraft:overworld");
			assert.strictEqual(scriptEvents[0].payload.durationTicks, 30);
			assert.strictEqual(cave.despawned, true, "Cave stalker must despawn on stare retreat");

			// Player durable pending evidence must be recorded
			const pending = getStalkerEyeContactPending(player);
			assert.ok(pending);
			assert.strictEqual(pending.playerId, "p1");
			assert.strictEqual(pending.entityId, "cave-1");
			assert.strictEqual(pending.durationTicks, 30);

			// Tick 4: repeated tick does NOT re-emit (exact-once)
			sandbox.tickCave(cave, player, 131);
			assert.strictEqual(scriptEvents.length, 1, "Must not emit duplicate event");
		});

		it("resets TIMER to 0 when player looks away (notlooking)", () => {
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("cave-2", "pntmc:cave_stalker", { x: 10, y: 64, z: 0 });

			// Seen at tick 100
			sandbox.tickCave(cave, player, 100);
			assert.strictEqual(cave.getDynamicProperty("pntmc:stk_timer"), 100);

			// Looks away
			lookResult = false;
			sandbox.tickCave(cave, player, 110);
			assert.strictEqual(cave.getDynamicProperty("pntmc:stk_timer"), 0, "TIMER must reset to 0 when sight is lost");
			assert.strictEqual(scriptEvents.length, 0);
		});

		it("does not qualify if player is in wrong dimension", () => {
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve", { x: 0, y: 64, z: 0 }, { id: "minecraft:nether" });
			const cave = new MockEntity("cave-dim", "pntmc:cave_stalker", { x: 10, y: 64, z: 0 }, { id: "minecraft:nether" });

			sandbox.tickCave(cave, player, 100);
			sandbox.tickCave(cave, player, 130);

			assert.strictEqual(scriptEvents.length, 0, "Must not emit event in Nether");
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("despawns on timeout (life >= 3600) without emitting eye-contact event", () => {
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("cave-to", "pntmc:cave_stalker", { x: 10, y: 64, z: 0 });
			cave.setDynamicProperty("pntmc:stk_spawn_tick", 0);

			sandbox.tickCave(cave, player, 3601);
			assert.strictEqual(cave.despawned, true, "Must despawn on timeout");
			assert.strictEqual(scriptEvents.length, 0, "Timeout despawn must NOT emit eye-contact event");
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("triggers near-scare on proximity (d < 4) without emitting eye-contact event", () => {
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve", { x: 0, y: 64, z: 0 });
			// Close distance (d = 2)
			const cave = new MockEntity("cave-prox", "pntmc:cave_stalker", { x: 2, y: 64, z: 0 });

			sandbox.tickCave(cave, player, 100);
			assert.strictEqual(cave.despawned, true, "Near scare must despawn cave stalker");
			assert.strictEqual(scriptEvents.length, 0, "Proximity scare must NOT emit eye-contact event");
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("fails closed when player dynamic property write fails", () => {
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve");
			player.failWrites = true;
			const cave = new MockEntity("cave-fail", "pntmc:cave_stalker", { x: 10, y: 64, z: 0 });

			sandbox.tickCave(cave, player, 100);
			sandbox.tickCave(cave, player, 130);

			assert.strictEqual(scriptEvents.length, 0, "Persistence write failure must NOT dispatch event");
			assert.strictEqual(cave.despawned, true, "Normal despawn proceeds despite event persistence failure");
		});

		it("retains durable pending record and despawns normally when sendScriptEvent throws", () => {
			mockSystem.sendScriptEvent = () => {
				throw new Error("Event send error");
			};
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("cave-throw", "pntmc:cave_stalker", { x: 10, y: 64, z: 0 });

			sandbox.tickCave(cave, player, 100);
			sandbox.tickCave(cave, player, 130);

			assert.strictEqual(cave.despawned, true, "Normal retreat despawn must proceed without throwing");
			const pending = getStalkerEyeContactPending(player);
			assert.ok(pending, "Durable pending record must be retained on player");
			assert.strictEqual(pending.playerId, "p1");
			assert.strictEqual(pending.entityType, "pntmc:cave_stalker");
		});

		it("cave stalker still retreats and despawns normally when hasTag throws", () => {
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("cave-throw-tag", "pntmc:cave_stalker", { x: 10, y: 64, z: 0 });
			cave.hasTag = () => { throw new Error("Simulated cave hasTag throw"); };

			sandbox.tickCave(cave, player, 100);
			sandbox.tickCave(cave, player, 130);

			assert.strictEqual(cave.despawned, true, "Cave stalker must still despawn normally on stare retreat");
			assert.strictEqual(scriptEvents.length, 0, "No event dispatched when proof read throws");
			assert.strictEqual(getStalkerEyeContactPending(player), null, "Milestone evidence unavailable");
		});

		it("cave stalker still retreats and despawns normally when dimension getter throws between checks", () => {
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve");
			const cave = new MockEntity("cave-throw-dim", "pntmc:cave_stalker", { x: 10, y: 64, z: 0 });
			let dimReads = 0;
			Object.defineProperty(cave, "dimension", {
				get: () => {
					dimReads++;
					if (dimReads === 3) {
						throw new Error("Simulated cave dimension throw between checks");
					}
					return {
						id: "minecraft:overworld",
						playSound: () => {},
						runCommand: () => {}
					};
				}
			});

			sandbox.tickCave(cave, player, 100);
			sandbox.tickCave(cave, player, 130);

			assert.strictEqual(cave.despawned, true, "Cave stalker must still despawn normally");
			assert.strictEqual(scriptEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("cave stalker still retreats and despawns normally when player name throws between checks", () => {
			const sandbox = makeCaveVm();
			const player = new MockPlayer("p1", "Steve");
			let nameReads = 0;
			Object.defineProperty(player, "name", {
				get: () => {
					nameReads++;
					if (nameReads >= 3) {
						throw new Error("Simulated player name throw between checks");
					}
					return "Steve";
				}
			});
			const cave = new MockEntity("cave-throw-name", "pntmc:cave_stalker", { x: 10, y: 64, z: 0 });

			sandbox.tickCave(cave, player, 100);
			sandbox.tickCave(cave, player, 130);

			assert.strictEqual(cave.despawned, true, "Cave stalker must still despawn normally");
			assert.strictEqual(scriptEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});
	});

	describe("4. Tree Peek (tickTreePeekEntity / startTreeRetreat) Modified Branch Behavioral Tests", () => {
		let scriptEvents;
		let mockSystem;
		let lookResult;

		beforeEach(() => {
			scriptEvents = [];
			lookResult = true;
			mockSystem = {
				currentTick: 200,
				run: (fn) => fn(),
				runTimeout: (fn) => 1,
				runInterval: () => 1,
				clearRun: () => {},
				sendScriptEvent: (id, payloadStr) => {
					scriptEvents.push({ id, payload: JSON.parse(payloadStr) });
				}
			};
		});

		function makeTreeVm() {
			return loadMainJsInVm({
				system: mockSystem,
				isInPlayerView: () => lookResult
			});
		}

		it("qualifies genuine Overworld stare >= 40 ticks (TUNING.treeStareTicks) and retreats", () => {
			const sandbox = makeTreeVm();
			const player = new MockPlayer("p1", "Steve", { x: 0, y: 64, z: 0 });
			const tree = new MockEntity("tree-1", "pntmc:tree_peek", { x: 15, y: 64, z: 0 });
			tree.setDynamicProperty("pntmc:chase_target", "p1");
			tree.setDynamicProperty("pntmc:spawn_tick", 100);

			// Ticks 1-7: accumulating stare (5 ticks per step)
			for (let i = 1; i <= 7; i++) {
				sandbox.tickTreePeekEntity(tree, [player], 5);
				assert.strictEqual(scriptEvents.length, 0, `Tick ${i} (stare = ${i * 5}) must not emit yet`);
				assert.strictEqual(tree.getDynamicProperty("pntmc:tree_out"), undefined);
			}

			// Tick 8: reaches 40 ticks stare (>= TUNING.treeStareTicks = 40)
			sandbox.tickTreePeekEntity(tree, [player], 5);
			assert.strictEqual(tree.getDynamicProperty("pntmc:tree_out"), 1, "Must set tree_out = 1 on retreat");
			assert.strictEqual(scriptEvents.length, 1, "Must emit script event on qualified tree retreat");
			assert.strictEqual(scriptEvents[0].id, "economy:stalker_eye_contact_retreat");
			assert.strictEqual(scriptEvents[0].payload.playerId, "p1");
			assert.strictEqual(scriptEvents[0].payload.entityType, "pntmc:tree_peek");
			assert.strictEqual(scriptEvents[0].payload.dimension, "minecraft:overworld");
			assert.strictEqual(scriptEvents[0].payload.durationTicks, 40);

			// Player durable pending evidence must be recorded
			const pending = getStalkerEyeContactPending(player);
			assert.ok(pending);
			assert.strictEqual(pending.playerId, "p1");
			assert.strictEqual(pending.entityId, "tree-1");
			assert.strictEqual(pending.durationTicks, 40);

			// Repeated call does not re-emit (tree_out guard & dedup)
			sandbox.tickTreePeekEntity(tree, [player], 5);
			assert.strictEqual(scriptEvents.length, 1);
		});

		it("resets stare to 0 when player looks away", () => {
			const sandbox = makeTreeVm();
			const player = new MockPlayer("p1", "Steve");
			const tree = new MockEntity("tree-2", "pntmc:tree_peek", { x: 15, y: 64, z: 0 });
			tree.setDynamicProperty("pntmc:chase_target", "p1");

			sandbox.tickTreePeekEntity(tree, [player], 5);
			assert.strictEqual(tree.getDynamicProperty("pntmc:tree_peek_stare"), 5);

			lookResult = false;
			sandbox.tickTreePeekEntity(tree, [player], 5);
			assert.strictEqual(tree.getDynamicProperty("pntmc:tree_peek_stare"), 0, "Stare must reset when not looking");
			assert.strictEqual(scriptEvents.length, 0);
		});

		it("despawns on timeout (life >= 600) without emitting event", () => {
			const sandbox = makeTreeVm();
			const player = new MockPlayer("p1", "Steve");
			const tree = new MockEntity("tree-to", "pntmc:tree_peek", { x: 15, y: 64, z: 0 });
			tree.setDynamicProperty("pntmc:chase_target", "p1");
			tree.setDynamicProperty("pntmc:spawn_tick", 0);
			sandbox.system.currentTick = 601;

			sandbox.tickTreePeekEntity(tree, [player], 5);
			assert.strictEqual(tree.despawned, true);
			assert.strictEqual(scriptEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("does not emit for debug-spawned tree peek", () => {
			const sandbox = makeTreeVm();
			const player = new MockPlayer("p1", "Steve");
			const tree = new MockEntity("tree-dbg", "pntmc:tree_peek", { x: 15, y: 64, z: 0 });
			tree.setDynamicProperty("pntmc:chase_target", "p1");
			tree.setDynamicProperty("pntmc:debug", true);

			for (let i = 1; i <= 8; i++) {
				sandbox.tickTreePeekEntity(tree, [player], 5);
			}

			assert.strictEqual(tree.getDynamicProperty("pntmc:tree_out"), 1, "Debug tree peek can retreat mechanically");
			assert.strictEqual(scriptEvents.length, 0, "Debug tree peek must NOT emit milestone event");
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("retains durable pending record and proceeds with retreat loop when sendScriptEvent throws", () => {
			mockSystem.sendScriptEvent = () => {
				throw new Error("Script event throw");
			};
			const sandbox = makeTreeVm();
			const player = new MockPlayer("p1", "Steve");
			const tree = new MockEntity("tree-throw", "pntmc:tree_peek", { x: 15, y: 64, z: 0 });
			tree.setDynamicProperty("pntmc:chase_target", "p1");

			for (let i = 1; i <= 8; i++) {
				sandbox.tickTreePeekEntity(tree, [player], 5);
			}

			assert.strictEqual(tree.getDynamicProperty("pntmc:tree_out"), 1, "Tree retreat must proceed normally");
			const pending = getStalkerEyeContactPending(player);
			assert.ok(pending, "Durable pending milestone must be retained");
			assert.strictEqual(pending.playerId, "p1");
			assert.strictEqual(pending.entityType, "pntmc:tree_peek");
		});

		it("tree peek still retreats normally when hasTag throws", () => {
			const sandbox = makeTreeVm();
			const player = new MockPlayer("p1", "Steve");
			const tree = new MockEntity("tree-throw-tag", "pntmc:tree_peek", { x: 15, y: 64, z: 0 });
			tree.setDynamicProperty("pntmc:chase_target", "p1");
			tree.hasTag = () => { throw new Error("Simulated tree hasTag throw"); };

			for (let i = 1; i <= 8; i++) {
				sandbox.tickTreePeekEntity(tree, [player], 5);
			}

			assert.strictEqual(tree.getDynamicProperty("pntmc:tree_out"), 1, "Tree retreat must proceed normally");
			assert.strictEqual(scriptEvents.length, 0, "No event dispatched when proof read throws");
			assert.strictEqual(getStalkerEyeContactPending(player), null, "Milestone evidence unavailable");
		});

		it("tree peek still retreats normally when dimension getter throws between checks", () => {
			const sandbox = makeTreeVm();
			const player = new MockPlayer("p1", "Steve");
			const tree = new MockEntity("tree-throw-dim", "pntmc:tree_peek", { x: 15, y: 64, z: 0 });
			tree.setDynamicProperty("pntmc:chase_target", "p1");
			let dimReads = 0;
			Object.defineProperty(tree, "dimension", {
				get: () => {
					dimReads++;
					if (dimReads >= 9) {
						throw new Error("Simulated tree dimension throw between checks");
					}
					return { id: "minecraft:overworld" };
				}
			});

			for (let i = 1; i <= 8; i++) {
				sandbox.tickTreePeekEntity(tree, [player], 5);
			}

			assert.strictEqual(tree.getDynamicProperty("pntmc:tree_out"), 1, "Tree retreat must proceed normally");
			assert.strictEqual(scriptEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});

		it("tree peek still retreats normally when player name throws", () => {
			const sandbox = makeTreeVm();
			const player = new MockPlayer("p1", "Steve");
			Object.defineProperty(player, "name", {
				get: () => { throw new Error("Simulated player name throw"); }
			});
			const tree = new MockEntity("tree-throw-name", "pntmc:tree_peek", { x: 15, y: 64, z: 0 });
			tree.setDynamicProperty("pntmc:chase_target", "p1");

			for (let i = 1; i <= 8; i++) {
				sandbox.tickTreePeekEntity(tree, [player], 5);
			}

			assert.strictEqual(tree.getDynamicProperty("pntmc:tree_out"), 1, "Tree retreat must proceed normally");
			assert.strictEqual(scriptEvents.length, 0);
			assert.strictEqual(getStalkerEyeContactPending(player), null);
		});
	});
});

it('the Stalkers outbox retries online and clears only the matching server acknowledgement',()=>{
 let ack,retry,raw=JSON.stringify({encounterId:'encounter-7'});const sent=[];
 const player={id:'p',getDynamicProperty:()=>raw,setDynamicProperty:(_,value)=>{raw=value;}};
 loadMainJsInVm({world:{getAllPlayers:()=>[player]},system:{
  runInterval:(fn,interval)=>{if(interval===200)retry=fn;return 1;},
  sendScriptEvent:(id,message)=>sent.push([id,message]),
  afterEvents:{scriptEventReceive:{subscribe:handler=>{ack=handler;}}}
 }});
 retry();assert.deepEqual(sent,[['economy:stalker_eye_contact_retreat',raw]]);
 const event={id:'economy:stalker_eye_contact_ack',message:JSON.stringify({playerId:'p',encounterId:'encounter-7'}),sourceType:'Server'};
 ack({...event,sourceEntity:player});assert.ok(raw);
 ack({...event,message:JSON.stringify({playerId:'p',encounterId:'stale'})});assert.ok(raw);
 ack(event);assert.equal(raw,undefined);retry();assert.equal(sent.length,1);
});

it('every Stalkers spawn handler returns quietly for a player who disconnected in the same tick',()=>{
 const spawns=[],dummy={subscribe:()=>{}};
 const sandbox=loadMainJsInVm({world:{afterEvents:new Proxy({},{get:(_,name)=>name==='playerSpawn'?{subscribe:fn=>spawns.push(fn)}:dummy})}});
 assert.ok(spawns.length>=3,'Expected the Stalkers spawn subscriptions');
 const gone=new Proxy(Object.create(sandbox.Player.prototype),{get:(target,key)=>{
  if(key==='isValid')return false;if(key===Symbol.toPrimitive||key==='then')return undefined;
  throw new Error("InvalidEntityError: Failed to get property '"+String(key)+"'");
 }});
 for(const initialSpawn of [true,false])for(const fn of spawns)assert.doesNotThrow(()=>fn({player:gone,initialSpawn}));
 const properties=new Map(),player=Object.assign(Object.create(sandbox.Player.prototype),{id:'p1',name:'Alex',isValid:true,hasTag:()=>false,
  getDynamicProperty:key=>properties.get(key),setDynamicProperty:(key,value)=>properties.set(key,value),onScreenDisplay:{setTitle(){}}});
 for(const fn of spawns)fn({player,initialSpawn:true});
 assert.equal(properties.get('pntmc:initalspawn_twixxelstalkers'),true,'A valid player still gets the first-join marker');
});
