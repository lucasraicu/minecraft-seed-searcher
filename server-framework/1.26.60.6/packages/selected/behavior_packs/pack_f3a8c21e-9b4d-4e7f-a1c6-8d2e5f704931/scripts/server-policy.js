/**
 * Server Safety and Safe-House / Bank Policy Enforcement for Twixxel's Stalkers 3.0.1.
 *
 * Implements strict survival safe-house/bank policies:
 * 1. Zero destructive block changes (no block break, no opening doors, no ice breaking, no fence placement/deletion).
 * 2. Chase damage configured to 14.
 * 3. Enforces Overworld-only nighttime encounters.
 * 4. At most ONE global encounter per night using actual lifecycle state (not per-player assumptions).
 * 5. Documented stalker retreat vs repulsion semantics: Stalkers 3.0.1 contains no player-initiated
 *    physical repulsion (stalkRepel teleports player away; despawn/timeout/proximity is not repulsion).
 *    Genuine player-caused retreats occur via direct eye-contact stare: cave stalker (~30 ticks)
 *    and tree peek (~40 ticks) produce economy:stalker_eye_contact_retreat for Milestone 11.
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
	try {
		const id = dimOrEntity.dimension?.id ?? dimOrEntity.id ?? dimOrEntity
		if (typeof id !== "string") return false
		return id === "minecraft:overworld" || id === "overworld"
	} catch {
		return false
	}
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
 * Stalkers 3.0.1 contains NO player-initiated physical stalker repulsion mechanics.
 * The `stalkRepel` routine teleports the PLAYER away when the player approaches within
 * proximity distance (the stalker repels the player, not vice versa). Despawn on timeout
 * or proximity is escape/despawn, not repulsion.
 *
 * Blanket 'no player repulsion' is updated: genuine player eye-contact caused retreats
 * (cave stalker stare retreat ~30 ticks in tickCave and tree peek stare retreat ~40 ticks
 * in tickTreePeekEntity/startTreeRetreat) are qualified and handled separately via
 * STALKER_EYE_CONTACT_CONTRACT (economy:stalker_eye_contact_retreat).
 *
 * Emitting a fake repulsion event on despawn or escape under economy:stalker_repulsed remains strictly prohibited.
 */
export const STALKER_REPULSION_CONTRACT = {
	eventId: "economy:stalker_repulsed",
	status: "unproven_in_stalkers_3.0.1",
	reason:
		"Stalkers 3.0.1 contains no player-initiated physical stalker repulsion mechanism. " +
		"The 'stalkRepel' routine is the stalker forcing the player away via teleportation upon proximity. " +
		"Despawn on timeout or proximity is escape/despawn, not repulsion. " +
		"Genuine player eye-contact caused retreats are handled under STALKER_EYE_CONTACT_CONTRACT.",
	feasibleIntegration:
		"If genuine player defense mechanics are implemented (e.g. warding item, attack, or safe-house barrier interaction), " +
		"emitStalkerRepulsedEvent() can emit economy:stalker_repulsed with verified player identification and proof token."
}

/**
 * Emits the trusted server-origin script event 'economy:stalker_repulsed'
 * ONLY if genuinely proven with valid player and non-despawn proof.
 * Preserves strict reject semantics for backwards compatibility.
 */
export function emitStalkerRepulsedEvent(systemInstance, player, proof) {
	try {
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
	} catch (err) {
		return { ok: false, reason: "invalid_player", error: err instanceof Error ? err.message : String(err) }
	}
}

/**
 * Milestone 11 ("Don't Blink") Eye-Contact Retreat Contract and Producer.
 *
 * Genuine eye-contact retreat criteria:
 * 1. Player directly maintains eye contact (in player view / fov) with an eligible stalker.
 * 2. Eligible Overworld vendor entities:
 *    - 'pntmc:cave_stalker' in tickCave: looked at for >= 30 ticks causing stare retreat despawn.
 *    - 'pntmc:tree_peek' in tickTreePeekEntity/startTreeRetreat: looked at for >= 40 ticks causing physical retreat.
 * 3. Rejects timeouts (life >= max), proximity despawns, stalkRepel player teleportation,
 *    and debug/scripted removals.
 * 4. Durably records bounded pending milestone evidence (economy:stalker_eye_contact_pending)
 *    on the player dynamic property BEFORE dispatching the script event.
 * 5. Fails closed on persistence failure (no false grant or event emission).
 * 6. Deduplicates per encounter (exact-once emission).
 */
export const STALKER_EYE_CONTACT_EVENT_ID = "economy:stalker_eye_contact_retreat"
export const STALKER_EYE_CONTACT_PENDING_PROP = "economy:stalker_eye_contact_pending"
export const MAX_EYE_CONTACT_PAYLOAD_BYTES = 1024
export const MAX_EMITTED_ENCOUNTERS_HISTORY = 64

/**
 * Calculates the exact UTF-8 byte length of a JavaScript string.
 * Local SDK-safe implementation without Node Buffer or TextEncoder dependency.
 * Correctly accounts for 1-byte ASCII (0..0x7F), 2-byte (0x80..0x7FF),
 * 3-byte (0x800..0xFFFF BMP excluding surrogates, and lone surrogates),
 * and 4-byte astral code points represented by surrogate pairs (0xD800..0xDBFF + 0xDC00..0xDFFF).
 *
 * @param {string} str - Input string
 * @returns {number} Byte length in UTF-8
 */
export function getUtf8ByteLength(str) {
	if (typeof str !== "string") return 0
	let bytes = 0
	const len = str.length
	for (let i = 0; i < len; i++) {
		const code = str.charCodeAt(i)
		if (code <= 0x7f) {
			bytes += 1
		} else if (code <= 0x7ff) {
			bytes += 2
		} else if (code >= 0xd800 && code <= 0xdbff) {
			if (i + 1 < len) {
				const next = str.charCodeAt(i + 1)
				if (next >= 0xdc00 && next <= 0xdfff) {
					bytes += 4
					i++
					continue
				}
			}
			bytes += 3
		} else {
			bytes += 3
		}
	}
	return bytes
}

export const STALKER_EYE_CONTACT_CONTRACT = {
	eventId: STALKER_EYE_CONTACT_EVENT_ID,
	pendingProperty: STALKER_EYE_CONTACT_PENDING_PROP,
	version: 1,
	status: "implemented_milestone_11",
	eligibleEntities: ["pntmc:cave_stalker", "pntmc:tree_peek"],
	requiredDimension: "minecraft:overworld",
	minDurationTicks: {
		"pntmc:cave_stalker": 30,
		"pntmc:tree_peek": 40
	},
	description:
		"Trusted server-origin event emitted when a player maintains genuine direct eye contact with an eligible " +
		"Overworld stalker entity until the stalker retreats. Bounded player pending milestone evidence is durably " +
		"recorded prior to event dispatch to support companion retry and ACK lifecycle."
}

const emittedEncounters = new Set()

export function hasEmittedEncounter(encounterId) {
	if (!encounterId) return false
	return emittedEncounters.has(encounterId)
}

export function recordEmittedEncounter(encounterId) {
	if (!encounterId) return
	if (emittedEncounters.size >= MAX_EMITTED_ENCOUNTERS_HISTORY) {
		const first = emittedEncounters.values().next().value
		if (first) emittedEncounters.delete(first)
	}
	emittedEncounters.add(encounterId)
}

export function resetEmittedEncountersForTesting() {
	emittedEncounters.clear()
}

/**
 * Emits the trusted server-origin event 'economy:stalker_eye_contact_retreat'
 * and records durable player pending milestone state.
 * Always nonthrowing and fails closed on all proof / persistence failures with bounded error code.
 *
 * @param {object} systemInstance - Bedrock system instance (with sendScriptEvent)
 * @param {object} player - Minecraft player instance
 * @param {object} entity - Stalker entity instance
 * @param {object} details - Details including durationTicks, reason, encounterId, debug flag
 */
export function emitStalkerEyeContactRetreatEvent(systemInstance, player, entity, details = {}) {
	try {
		const safeDetails = details && typeof details === "object" ? details : {}

		// 1. Validate player
		let playerId
		let playerValid
		try {
			if (!player || typeof player !== "object") {
				return { ok: false, reason: "invalid_player" }
			}
			playerId = player.id
			playerValid = player.isValid
		} catch (err) {
			return {
				ok: false,
				reason: "invalid_player",
				error: err instanceof Error ? err.message : String(err)
			}
		}
		if (!playerId || playerValid === false) {
			return { ok: false, reason: "invalid_player" }
		}

		// 2. Validate entity
		let entityId
		let entityTypeId
		let entityValid
		try {
			if (!entity || typeof entity !== "object") {
				return { ok: false, reason: "invalid_entity" }
			}
			entityId = entity.id
			entityTypeId = entity.typeId
			entityValid = entity.isValid
		} catch (err) {
			return {
				ok: false,
				reason: "invalid_entity",
				error: err instanceof Error ? err.message : String(err)
			}
		}
		if (!entityId || !entityTypeId || entityValid === false) {
			return { ok: false, reason: "invalid_entity" }
		}
		if (!STALKER_EYE_CONTACT_CONTRACT.eligibleEntities.includes(entityTypeId)) {
			return { ok: false, reason: "ineligible_entity_type", typeId: entityTypeId }
		}

		// 3. Overworld check for both player and entity
		let pDim
		let eDim
		try {
			pDim = player.dimension
			eDim = entity.dimension
		} catch (err) {
			return {
				ok: false,
				reason: "proof_read_failure",
				error: err instanceof Error ? err.message : String(err)
			}
		}
		if (!isOverworld(pDim) || !isOverworld(eDim)) {
			return { ok: false, reason: "dimension_not_overworld" }
		}

		// 4. Debug / scripted check
		let isDebug = false
		try {
			if (safeDetails.debug === true) {
				isDebug = true
			} else if (typeof entity.hasTag === "function" && entity.hasTag("pntmc_debug")) {
				isDebug = true
			} else if (typeof entity.getDynamicProperty === "function") {
				if (
					entity.getDynamicProperty("pntmc:debug") === true ||
					entity.getDynamicProperty("pntmc:scripted") === true
				) {
					isDebug = true
				}
			}
		} catch (err) {
			return {
				ok: false,
				reason: "proof_read_failure",
				error: err instanceof Error ? err.message : String(err)
			}
		}
		if (isDebug) {
			return { ok: false, reason: "debug_or_scripted_not_eligible" }
		}

		// 5. Negative / invalid retreat semantics (timeouts, proximity, stalkRepel)
		if (safeDetails.timeout === true || safeDetails.proximity === true || safeDetails.stalkRepel === true) {
			return { ok: false, reason: "invalid_retreat_semantics" }
		}
		const reason = typeof safeDetails.reason === "string" ? safeDetails.reason : "eye_contact_retreat"
		const lowerReason = reason.toLowerCase()
		if (
			lowerReason.includes("timeout") ||
			lowerReason.includes("proximity") ||
			lowerReason.includes("stalk_repel") ||
			lowerReason.includes("stalker_repels_player") ||
			lowerReason.includes("teleport") ||
			lowerReason.includes("debug") ||
			lowerReason.includes("despawn_timeout")
		) {
			return { ok: false, reason: "invalid_retreat_semantics", details: reason }
		}

		// 6. Duration check
		const durationTicks = typeof safeDetails.durationTicks === "number" ? safeDetails.durationTicks : 0
		const minTicks = STALKER_EYE_CONTACT_CONTRACT.minDurationTicks[entityTypeId] ?? 30
		if (!Number.isFinite(durationTicks) || durationTicks < minTicks) {
			return { ok: false, reason: "insufficient_stare_duration", durationTicks, requiredTicks: minTicks }
		}

		// 7. Dedup check (exact-once per encounter)
		let spawnTick = 0
		try {
			if (typeof entity.getDynamicProperty === "function") {
				spawnTick = (entity.getDynamicProperty("pntmc:stk_spawn_tick") ?? entity.getDynamicProperty("pntmc:spawn_tick")) ?? 0
				if (entity.getDynamicProperty("economy:eye_contact_emitted") === true) {
					return { ok: false, reason: "encounter_already_emitted", encounterId: `${entityTypeId}:${entityId}:${spawnTick}` }
				}
			}
		} catch (err) {
			return {
				ok: false,
				reason: "proof_read_failure",
				error: err instanceof Error ? err.message : String(err)
			}
		}

		const encounterId = typeof safeDetails.encounterId === "string" && safeDetails.encounterId.trim().length > 0
			? safeDetails.encounterId.trim()
			: `${entityTypeId}:${entityId}:${spawnTick}`

		if (hasEmittedEncounter(encounterId)) {
			return { ok: false, reason: "encounter_already_emitted", encounterId }
		}

		// 8. Construct sanitized, capped JSON payload
		let playerName = ""
		try {
			playerName = String(player.name ?? playerId).slice(0, 64)
		} catch (err) {
			return {
				ok: false,
				reason: "proof_read_failure",
				error: err instanceof Error ? err.message : String(err)
			}
		}

		const payloadObj = {
			version: 1,
			eventId: STALKER_EYE_CONTACT_EVENT_ID,
			player: playerName,
			playerId: String(playerId).slice(0, 64),
			entityType: String(entityTypeId),
			entityId: String(entityId).slice(0, 64),
			dimension: "minecraft:overworld",
			durationTicks: Math.floor(durationTicks),
			encounterId: String(encounterId).slice(0, 1024),
			reason: String(reason).slice(0, 1024),
			timestamp: Date.now()
		}

		let payloadJson
		try {
			payloadJson = JSON.stringify(payloadObj)
		} catch (err) {
			return {
				ok: false,
				reason: "payload_serialization_failure",
				error: err instanceof Error ? err.message : String(err)
			}
		}

		if (getUtf8ByteLength(payloadJson) > MAX_EYE_CONTACT_PAYLOAD_BYTES) {
			return { ok: false, reason: "payload_exceeds_byte_limit" }
		}

		// 9. Durably record bounded player pending milestone evidence BEFORE event dispatch (fail closed)
		if (typeof player.setDynamicProperty === "function") {
			try {
				player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, payloadJson)
			} catch (err) {
				return {
					ok: false,
					reason: "persistence_failure",
					error: err instanceof Error ? err.message : String(err)
				}
			}
		} else {
			return { ok: false, reason: "persistence_unavailable" }
		}

		// Mark encounter as emitted
		if (typeof entity.setDynamicProperty === "function") {
			try {
				entity.setDynamicProperty("economy:eye_contact_emitted", true)
			} catch {}
		}
		recordEmittedEncounter(encounterId)

		// 10. Dispatch event (catch throw so durable pending is retained and normal retreat proceeds)
		let eventDispatched = false
		let eventError = null
		if (systemInstance && typeof systemInstance.sendScriptEvent === "function") {
			try {
				systemInstance.sendScriptEvent(STALKER_EYE_CONTACT_EVENT_ID, payloadJson)
				eventDispatched = true
			} catch (err) {
				eventError = err instanceof Error ? err.message : String(err)
			}
		} else {
			eventError = "event_system_unavailable"
		}

		return {
			ok: true,
			emitted: eventDispatched,
			eventId: STALKER_EYE_CONTACT_EVENT_ID,
			pendingRecorded: true,
			eventError,
			payload: payloadObj
		}
	} catch (topErr) {
		return {
			ok: false,
			reason: "unexpected_error",
			error: topErr instanceof Error ? topErr.message : String(topErr)
		}
	}
}

/**
 * Reads pending eye-contact milestone evidence from player dynamic property.
 */
export function getStalkerEyeContactPending(player) {
	if (!player) return null
	try {
		if (typeof player.getDynamicProperty !== "function") return null
		const raw = player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP)
		if (typeof raw !== "string" || !raw) return null
		return JSON.parse(raw)
	} catch {
		return null
	}
}

/**
 * Clears pending eye-contact milestone evidence from player dynamic property upon ACK.
 */
export function clearStalkerEyeContactPending(player) {
	if (!player) return false
	try {
		if (typeof player.setDynamicProperty !== "function") return false
		player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, undefined)
		return true
	} catch {
		return false
	}
}
