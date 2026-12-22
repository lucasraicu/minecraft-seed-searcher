import { test } from "node:test"
import assert from "node:assert/strict"
import {
	EncounterLifecycleManager,
	SERVER_POLICY,
	LIFECYCLE_STORAGE_KEY,
	MAX_LIFECYCLE_HISTORY
} from "../vendor/stalkers/scripts/server-policy.js"

class MockPropertyStorage {
	constructor(initial = undefined) {
		this.data = initial
		this.failWrites = false
		this.writeCount = 0
		this.readCount = 0
	}
	get() {
		this.readCount++
		return this.data
	}
	set(val) {
		if (this.failWrites) {
			throw new Error("Simulated world dynamic property write failure")
		}
		this.writeCount++
		this.data = val
	}
}

export function runStalkerPersistenceTests() {
	const fakePlayer = { id: "player-test-1", name: "Alex", dimension: { id: "minecraft:overworld" } }

	// Test 1: First-night start counts
	{
		const store = new MockPropertyStorage()
		const mgr = new EncounterLifecycleManager(store)
		const check = mgr.canStartEncounter({ player: fakePlayer, timeOfDay: 13000, day: 1, type: "enc" })
		assert.equal(check.allowed, true, "First night encounter should be allowed")
		const started = mgr.startEncounter("enc", fakePlayer, 100, 13000, 1)
		assert.equal(started, true, "startEncounter should succeed")
		assert.equal(mgr.getState().encountersThisNight, 1)
		assert.equal(mgr.isAnyEncounterActive(), true)
		assert.ok(store.data, "Storage must receive state payload")
		const persisted = JSON.parse(store.data)
		assert.equal(persisted.encountersThisNight, 1)
		assert.equal(persisted.currentNightDay, 1)
		assert.equal(persisted.activeEncounter.type, "enc")
	}

	// Test 2: Restart denies same-night duplicate quota
	{
		const store = new MockPropertyStorage(JSON.stringify({
			version: 1,
			encountersThisNight: 1,
			currentNightDay: 1,
			isNight: true,
			activeEncounter: { type: "enc", targetId: "player-test-1", startedAtDay: 1, startedAtTick: 100 },
			history: []
		}))
		const restartedMgr = new EncounterLifecycleManager(store)
		const checkActive = restartedMgr.canStartEncounter({ player: fakePlayer, timeOfDay: 14000, day: 1, type: "enc" })
		assert.equal(checkActive.allowed, false, "Active encounter on reload must deny new spawns")
		assert.equal(checkActive.reason, "encounter_already_active")

		restartedMgr.endEncounter("enc", "completed")
		const checkConsumed = restartedMgr.canStartEncounter({ player: fakePlayer, timeOfDay: 15000, day: 1, type: "enc" })
		assert.equal(checkConsumed.allowed, false, "Same-night restart must not reset consumed quota")
		assert.equal(checkConsumed.reason, "night_encounter_limit_reached")
		const started = restartedMgr.startEncounter("enc", fakePlayer, 200, 15000, 1)
		assert.equal(started, false, "startEncounter must fail when night quota reached")
	}

	// Test 3: Next day resets appropriately
	{
		const store = new MockPropertyStorage(JSON.stringify({
			version: 1,
			encountersThisNight: 1,
			currentNightDay: 1,
			isNight: true,
			activeEncounter: { type: "enc", targetId: "player-test-1", startedAtDay: 1, startedAtTick: 100 },
			history: []
		}))
		const mgr = new EncounterLifecycleManager(store)
		const checkDay2 = mgr.canStartEncounter({ player: fakePlayer, timeOfDay: 13000, day: 2, type: "enc" })
		assert.equal(checkDay2.allowed, true, "Encounter on next day must be permitted")
		assert.equal(mgr.getState().encountersThisNight, 0, "Quota must reset on new day")
		const started = mgr.startEncounter("enc", fakePlayer, 300, 13000, 2)
		assert.equal(started, true, "Encounter starts cleanly on day 2")
		assert.equal(mgr.getState().encountersThisNight, 1)
		assert.equal(mgr.getState().currentNightDay, 2)
		assert.equal(mgr.history.length, 1, "Stale active from day 1 must transition to history")
		assert.equal(mgr.history[0].reason, "stale_restart_day_transition")
	}

	// Test 4: Failed write doesn't spawn / counter retry
	{
		const store = new MockPropertyStorage()
		const mgr = new EncounterLifecycleManager(store)
		store.failWrites = true
		const started = mgr.startEncounter("enc", fakePlayer, 400, 13000, 1)
		assert.equal(started, false, "Spawn commit must fail if property persistence fails")
		assert.equal(mgr.getState().encountersThisNight, 0, "Counter must roll back on failed write")
		assert.equal(mgr.isAnyEncounterActive(), false, "Active encounter must not persist in memory on write error")

		store.failWrites = false
		assert.equal(mgr.startEncounter("enc", fakePlayer, 401, 13000, 1), false, "Failed storage remains fenced until reload")
		const reloaded = new EncounterLifecycleManager(store)
		assert.equal(reloaded.startEncounter("enc", fakePlayer, 401, 13000, 1), true, "Reload succeeds once persistence is restored")
		assert.equal(reloaded.getState().encountersThisNight, 1)
	}

	// Test 5: Corrupt store blocked (fail closed)
	{
		const store = new MockPropertyStorage("{malformed_json: true,")
		const mgr = new EncounterLifecycleManager(store)
		const check = mgr.canStartEncounter({ player: fakePlayer, timeOfDay: 13000, day: 1, type: "enc" })
		assert.equal(check.allowed, false, "Corrupt persistent state must fail closed")
		assert.equal(check.reason, "storage_corrupted")
		const started = mgr.startEncounter("enc", fakePlayer, 500, 13000, 1)
		assert.equal(started, false, "startEncounter must refuse to spawn on corrupt state")
	}

	// Test 6: Bounded history cap
	{
		const store = new MockPropertyStorage()
		const mgr = new EncounterLifecycleManager(store)
		for (let i = 0; i < 75; i++) {
			mgr.canStartEncounter({ player: fakePlayer, timeOfDay: 13000, day: i + 1, type: `enc_${i}` })
			mgr.startEncounter(`enc_${i}`, fakePlayer, i * 1000, 13000, i + 1)
			mgr.endEncounter(`enc_${i}`, "completed")
		}
		assert.equal(mgr.history.length, MAX_LIFECYCLE_HISTORY, "In-memory history must be capped at 64")
		const persisted = JSON.parse(store.data)
		assert.equal(persisted.history.length, MAX_LIFECYCLE_HISTORY, "Persisted history array must be capped at 64")
	}
}

test("persistent quota regression scenarios", runStalkerPersistenceTests)
