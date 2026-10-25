/**
 * Server Safety and Safe-House / Bank Policy Enforcement for Twixxel's Stalkers 3.0.1.
 *
 * Implements strict survival safe-house/bank policies:
 * 1. Zero destructive block changes (no block break, no opening doors, no ice breaking, no fence placement/deletion).
 * 2. Chase damage configured to 14.
 * 3. Enforces Overworld-only nighttime encounters.
 * 4. At most ONE global encounter per night using actual lifecycle state (not per-player assumptions).
 * 5. Documented unproven player repulsion semantics: Stalkers 3.0.1 contains no player-initiated repulsion,
 *    and despawn/escape/stalker-teleporting-player does not count as repulsion.
 */

export const SERVER_POLICY = {
	SAFE_HOUSE_PREVENT_BLOCK_BREAK: true,
	SAFE_HOUSE_PREVENT_DOOR_OPEN: true,
	SAFE_HOUSE_PREVENT_FENCE_TRAP: true,
	SAFE_HOUSE_PREVENT_ICE_BREAK: true,
	SAFE_HOUSE_PREVENT_OBSTRUCTION_BYPASS: true,
	CHASE_DAMAGE: 14,
	OVERWORLD_ONLY: true,
	NIGHT_TIME_ONLY: true,
	MAX_GLOBAL_ENCOUNTERS_PER_NIGHT: 1,
	NIGHT_START_TIME: 12500,
	NIGHT_END_TIME: 23500
}

/**
 * Returns whether any stalker routine is permitted to break blocks.
 * Always false under survival safe-house policy.
 */
export function canBreakBlocks() {
	return !SERVER_POLICY.SAFE_HOUSE_PREVENT_BLOCK_BREAK
}

/**
 * Returns whether stalkers are permitted to open doors or toggle door permutations.
 * Always false under survival safe-house policy.
 */
export function canOpenDoors() {
	return !SERVER_POLICY.SAFE_HOUSE_PREVENT_DOOR_OPEN
}

/**
 * Returns whether stalkers may place temporary obstruction fences or replace world blocks.
 * Always false under survival safe-house policy (prevents deleting player blocks on cleanup).
 */
export function canPlaceFences() {
	return !SERVER_POLICY.SAFE_HOUSE_PREVENT_FENCE_TRAP
}

/**
 * Returns whether stalkers may destroy ice blocks.
 * Always false under survival safe-house policy.
 */
export function canBreakIce() {
	return !SERVER_POLICY.SAFE_HOUSE_PREVENT_ICE_BREAK
}

/**
 * Checks whether an entity or dimension is in the Overworld.
 */
export function isOverworld(dimOrEntity) {
	if (!dimOrEntity) return false
	const id = dimOrEntity.dimension?.id ?? dimOrEntity.id ?? dimOrEntity
	if (typeof id !== "string") return false
	return id === "minecraft:overworld" || id === "overworld"
}

/**
 * Checks whether the given Minecraft time of day falls strictly within nighttime.
 * Night cycle in Bedrock is ticks 12500..23499.
 */
export function isNightTime(timeOfDay) {
	if (typeof timeOfDay !== "number" || Number.isNaN(timeOfDay)) return false
	return timeOfDay >= SERVER_POLICY.NIGHT_START_TIME && timeOfDay < SERVER_POLICY.NIGHT_END_TIME
}

/**
 * Global Encounter Lifecycle Manager.
 * Coordinates global encounter limits across all players:
 * - At most 1 global encounter per night.
 * - Active lifecycle state tracking (IDLE -> ACTIVE -> COMPLETED).
 * - Concurrency gating: no new encounter while any encounter is already active.
 * - Day/night transitions reset the single encounter allowance.
 */
export const LIFECYCLE_STORAGE_KEY = "stalkers:encounter_lifecycle_v1"
export const MAX_LIFECYCLE_HISTORY = 64

export class EncounterLifecycleManager {
	constructor(storageAdapter = null) {
		this.storage = storageAdapter
		this.activeEncounter = null
		this.encountersThisNight = 0
		this.currentNightDay = -1
		this.isNight = false
		this.history = []
		this.storageLoaded = false
		this.storageCorrupt = false
	}

	setStorageAdapter(storageAdapter) {
		this.storage = storageAdapter
		this.storageLoaded = false
		this.storageCorrupt = false
	}

	loadFromStorage() {
		if (!this.storage) return true
		try {
			const raw = this.storage.get()
			if (raw === undefined) {
				this.storageLoaded = true
				return true
			}
			if (typeof raw !== "string") throw new Error("Invalid lifecycle storage type")
			const data = JSON.parse(raw)
			if (!data || typeof data !== "object" || Array.isArray(data) || data.version !== 1 || !Number.isInteger(data.encountersThisNight) || data.encountersThisNight < 0 || data.encountersThisNight > 1 || !Number.isInteger(data.currentNightDay) || data.currentNightDay < -1 || typeof data.isNight !== "boolean" || !Array.isArray(data.history) || data.history.length > MAX_LIFECYCLE_HISTORY || (data.activeEncounter !== null && (!data.activeEncounter || typeof data.activeEncounter.type !== "string" || !Number.isInteger(data.activeEncounter.startedAtDay)))) {
				this.storageCorrupt = true
				return false
			}
			if (typeof data.encountersThisNight === "number") {
				this.encountersThisNight = data.encountersThisNight
			}
			if (typeof data.currentNightDay === "number") {
				this.currentNightDay = data.currentNightDay
			}
			if (typeof data.isNight === "boolean") {
				this.isNight = data.isNight
			}
			if (data.activeEncounter !== undefined) {
				this.activeEncounter = data.activeEncounter ? { ...data.activeEncounter } : null
			}
			if (Array.isArray(data.history)) {
				this.history = data.history.slice(-MAX_LIFECYCLE_HISTORY)
			}
			this.storageLoaded = true
			return true
		} catch {
			this.storageCorrupt = true
			return false
		}
	}

	persistState() {
		if (!this.storage) return true
		try {
			const payload = JSON.stringify({
				version: 1,
				encountersThisNight: this.encountersThisNight,
				currentNightDay: this.currentNightDay,
				isNight: this.isNight,
				activeEncounter: this.activeEncounter,
				history: this.history.slice(-MAX_LIFECYCLE_HISTORY)
			})
			this.storage.set(payload)
			return true
		} catch {
			this.storageCorrupt = true
			return false
		}
	}

	ensureLoaded() {
		if (!this.storageLoaded && !this.storageCorrupt && this.storage) {
			this.loadFromStorage()
		}
	}

	/**
	 * Synchronizes the current world day and time of day to detect day/night transitions.
	 */
	syncTimeOfDay(timeOfDay, day = 0) {
		this.ensureLoaded()
		if (this.storageCorrupt) return
		const nightNow = isNightTime(timeOfDay)
		if (!this.isNight && nightNow) {
			this.isNight = true
			if (this.currentNightDay !== day) {
				if (this.activeEncounter !== null && this.activeEncounter.startedAtDay !== day) {
					this.history.push({
						...this.activeEncounter,
						endedAt: Date.now(),
						reason: "stale_restart_day_transition"
					})
					if (this.history.length > MAX_LIFECYCLE_HISTORY) {
						this.history.splice(0, this.history.length - MAX_LIFECYCLE_HISTORY)
					}
					this.activeEncounter = null
				}
				this.currentNightDay = day
				this.encountersThisNight = 0
			}
			this.persistState()
		} else if (this.isNight && !nightNow) {
			this.isNight = false
			if (this.activeEncounter !== null) {
				this.endEncounter(this.activeEncounter.type, "dawn_timeout")
			} else {
				this.persistState()
			}
		}
	}

	/**
	 * Evaluates whether an encounter can be initiated according to policy:
	 * 1. Dimension must be Overworld.
	 * 2. Time must be nighttime.
	 * 3. No other encounter is currently active.
	 * 4. At most 1 global encounter has occurred this night.
	 */
	canStartEncounter({ player, dimension, timeOfDay, day = 0, type = "unknown" } = {}) {
		this.ensureLoaded()
		if (this.storageCorrupt) {
			return { allowed: false, reason: "storage_corrupted", type }
		}

		const dim = dimension ?? player?.dimension
		if (!isOverworld(dim)) {
			return { allowed: false, reason: "dimension_not_overworld", type }
		}

		if (!isNightTime(timeOfDay)) {
			return { allowed: false, reason: "not_nighttime", type }
		}

		if (this.currentNightDay !== day) {
			if (this.activeEncounter !== null) {
				this.history.push({
					...this.activeEncounter,
					endedAt: Date.now(),
					reason: "stale_restart_day_transition"
				})
				if (this.history.length > MAX_LIFECYCLE_HISTORY) {
					this.history.splice(0, this.history.length - MAX_LIFECYCLE_HISTORY)
				}
				this.activeEncounter = null
			}
			this.currentNightDay = day
			this.encountersThisNight = 0
			this.isNight = true
		}

		if (this.activeEncounter !== null) {
			return {
				allowed: false,
				reason: "encounter_already_active",
				activeType: this.activeEncounter.type,
				type
			}
		}

		if (this.encountersThisNight >= SERVER_POLICY.MAX_GLOBAL_ENCOUNTERS_PER_NIGHT) {
			return {
				allowed: false,
				reason: "night_encounter_limit_reached",
				encountersThisNight: this.encountersThisNight,
				type
			}
		}

		return { allowed: true, type }
	}

	/**
	 * Records the start of an encounter, setting active state and consuming the night's allowance.
	 * Persists allowance before spawn can commit; fails closed on write failure.
	 */
	startEncounter(type, player, tick = 0, timeOfDay = 13000, day = 0) {
		this.ensureLoaded()
		if (this.storageCorrupt) return false

		const check = this.canStartEncounter({ player, dimension: player?.dimension, timeOfDay, day, type })
		if (!check.allowed) return false

		const prevActive = this.activeEncounter
		const prevCount = this.encountersThisNight
		const prevDay = this.currentNightDay
		const prevIsNight = this.isNight

		this.activeEncounter = {
			type,
			targetId: player?.id ?? null,
			targetName: player?.name ?? null,
			startedAtTick: tick,
			startedAtDay: day
		}
		this.encountersThisNight++
		this.isNight = true
		this.currentNightDay = day

		const persisted = this.persistState()
		if (!persisted) {
			this.activeEncounter = prevActive
			this.encountersThisNight = prevCount
			this.currentNightDay = prevDay
			this.isNight = prevIsNight
			return false
		}
		return true
	}

	/**
	 * Records the end of an encounter, transitioning lifecycle state back to IDLE.
	 * The night's encounter count remains consumed until dawn skips.
	 */
	endEncounter(type, reason = "completed") {
		this.ensureLoaded()
		if (this.storageCorrupt) return false
		if (this.activeEncounter !== null) {
			if (type && this.activeEncounter.type !== type) {
				return false
			}
			this.history.push({
				...this.activeEncounter,
				endedAt: Date.now(),
				reason
			})
			if (this.history.length > MAX_LIFECYCLE_HISTORY) {
				this.history.splice(0, this.history.length - MAX_LIFECYCLE_HISTORY)
			}
			this.activeEncounter = null
			this.persistState()
			return true
		}
		return false
	}

	/**
	 * Returns whether any global encounter is currently running in its active lifecycle.
	 */
	isAnyEncounterActive() {
		this.ensureLoaded()
		return this.activeEncounter !== null
	}

	/**
	 * Returns current state snapshot.
	 */
	getState() {
		this.ensureLoaded()
		return {
			activeEncounter: this.activeEncounter ? { ...this.activeEncounter } : null,
			encountersThisNight: this.encountersThisNight,
			currentNightDay: this.currentNightDay,
			isNight: this.isNight,
			storageCorrupt: this.storageCorrupt
		}
	}

	/**
	 * Resets all state (for tests and environment reload).
	 */
	resetForTesting() {
		this.activeEncounter = null
		this.encountersThisNight = 0
		this.currentNightDay = -1
		this.isNight = false
		this.history = []
		this.storageLoaded = false
		this.storageCorrupt = false
		if (this.storage) {
			try { this.storage.set(null) } catch {}
		}
	}
}

export const globalEncounterLifecycle = new EncounterLifecycleManager()

/**
 * Diagnostic and contract definition for Stalker Repulsion.
 *
 * Exhaustive audit evidence:
 * Stalkers 3.0.1 contains NO player-initiated stalker repulsion mechanics.
 * The `stalkRepel` routine teleports the PLAYER away when the player approaches within
 * proximity distance (the stalker repels the player, not vice versa). Despawn on timeout
 * or proximity is escape/despawn, not repulsion.
 *
 * Emitting a fake repulsion event on despawn or escape is strictly prohibited.
 */
export const STALKER_REPULSION_CONTRACT = {
	eventId: "economy:stalker_repulsed",
	status: "unproven_in_stalkers_3.0.1",
	reason:
		"Stalkers 3.0.1 contains no player-initiated stalker repulsion mechanism. " +
		"The 'stalkRepel' routine is the stalker forcing the player away via teleportation upon proximity. " +
		"Despawn on timeout or proximity is escape/despawn, not repulsion. " +
		"Under explicit project rules, unproven repulsion events must not be fabricated.",
	feasibleIntegration:
		"If genuine player defense mechanics are implemented (e.g. warding item, attack, or safe-house barrier interaction), " +
		"emitStalkerRepulsedEvent() can emit economy:stalker_repulsed with verified player identification and proof token."
}

/**
 * Emits the trusted server-origin script event 'economy:stalker_repulsed'
 * ONLY if genuinely proven with valid player and non-despawn proof.
 */
export function emitStalkerRepulsedEvent(systemInstance, player, proof) {
	if (!player || typeof player !== "object" || !player.id) {
		return { ok: false, reason: "invalid_player" }
	}

	if (typeof proof !== "string" || proof.trim().length === 0) {
		return { ok: false, reason: "missing_proof" }
	}

	const lower = proof.toLowerCase()
	if (
		lower.includes("despawn") ||
		lower.includes("escape") ||
		lower.includes("proximity") ||
		lower.includes("timeout") ||
		lower.includes("unproven") ||
		lower.includes("stalker_repels_player")
	) {
		return {
			ok: false,
			reason: "invalid_repulsion_semantics",
			details: "Despawn, escape, or stalker-teleporting-player cannot be counted as player repulsion.",
			proof
		}
	}

	if (systemInstance && typeof systemInstance.sendScriptEvent === "function") {
		const payload = JSON.stringify({
			player: player.name ?? player.id,
			playerId: player.id,
			proof,
			timestamp: Date.now()
		})
		systemInstance.sendScriptEvent("economy:stalker_repulsed", payload)
		return { ok: true, emitted: true, eventId: "economy:stalker_repulsed" }
	}

	return { ok: false, reason: "event_system_unavailable" }
}
