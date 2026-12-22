import * as mc from "@minecraft/server"
const {
	CommandPermissionLevel,
	CustomCommandStatus,
	Player,
	PlayerPermissionLevel,
	system,
	world
} = mc
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui"

const OPERATOR_LEVEL = PlayerPermissionLevel?.Operator ?? 2

export function isStalkerConfigOperator(player) {
	return player instanceof Player && Boolean(player.isValid) && (
		player.playerPermissionLevel === OPERATOR_LEVEL ||
		player.isOp?.() === true
	)
}

function denyNonOperator(player) {
	try {
		if (player instanceof Player && player.isValid) player.sendMessage?.("§cOperators only.")
	} catch {}
}

export const CONFIG_DEFAULTS = {
	encGapMinMinutes: 8,
	encGapMaxMinutes: 15,
	stalkRollMinMinutes: 8,
	stalkRollMaxMinutes: 10,
	distantStalkDistance: 45,
	distantMinPlayerDistance: 22,
	closeStalkDistance: 18,
	proximityDespawn: 8,
	stalkRepelEnabled: true,
	stalkRepelDistance: 40,
	behindScareCooldownMinMinutes: 10,
	behindScareCooldownMaxMinutes: 12,
	chaseCooldownMinMinutes: 20,
	chaseCooldownMaxMinutes: 25,
	chaseDurationSeconds: 60,
	chaseSpawnDistance: 20,
	chaseTeleportStep: 10,
	chaseTeleportIntervalSeconds: 2,
	chaseAttackRange: 2,
	chaseDamage: 14,
	chaseFovThreshold: 60,
	chaseBreakBlocks: false,
	blockBreakEnabled: false,
	hunterBreakBlocks: false,
	knockerBreakBlocks: false,
	closeEnabled: true,
	distantEnabled: true,
	behindEnabled: true,
	chaseEnabled: true,
	breakEventEnabled: true,
	ambientWatchEnabled: true,
	chaseBreakAmount: 4,
	chaseBreakWidth: 5,
	breakEventMinMinutes: 6,
	breakEventMaxMinutes: 15,
	stalkLifetimeTicks: 1560,
	behindScareTicks: 100,
	stalkCoverEnabled: true,
	stalkWindowEnabled: true,
	stalkDarkEnabled: true,
	stalkElevatedEnabled: true,
	stalkCornerEnabled: true,
	stalkDoorEnabled: true,
	stalkRingEnabled: true,
	shadowStalkerEnabled: true,
	shadowStalkerChance: 20,
	onlyHeadEnabled: true,
	onlyHeadChance: 20,
	stalkElevatedMinBlocks: 2,
	stalkDoorMaxDistance: 14,
	encEnabled: true,
	caveEnabled: true,
	peekWindowEnabled: true,
	handEnabled: true,
	holePeekEnabled: true,
	hunterEnabled: true,
	knockerEnabled: true,
	evilStalkerEnabled: true,
	evilStalkerCooldownMinMinutes: 20,
	evilStalkerCooldownMaxMinutes: 30,
	evilStalkerChance: 45,
	evilStalkerNightOnly: true,
	underBedEnabled: true,
	underBedChance: 45,
	underBedStartDays: 2,
	easterEggEnabled: true,
	horrorWomanEnabled: true,
	horrorWomanChance: 15,
	iceStalkerEnabled: true,
	iceStalkerChance: 3,
	waterHeadEnabled: true,
	waterHeadChance: 10,
	holeStalker2Enabled: true,
	holeStalker2Chance: 25
}

export const CONFIG_BOOL_KEYS = new Set([
	"stalkCoverEnabled",
	"stalkWindowEnabled",
	"stalkDarkEnabled",
	"stalkElevatedEnabled",
	"stalkCornerEnabled",
	"stalkDoorEnabled",
	"stalkRingEnabled",
	"shadowStalkerEnabled",
	"onlyHeadEnabled",
	"stalkRepelEnabled",
	"encEnabled",
	"caveEnabled",
	"peekWindowEnabled",
	"handEnabled",
	"holePeekEnabled",
	"hunterEnabled",
	"knockerEnabled",
	"evilStalkerEnabled",
	"evilStalkerNightOnly",
	"underBedEnabled",
	"easterEggEnabled",
	"horrorWomanEnabled",
	"iceStalkerEnabled",
	"waterHeadEnabled",
	"holeStalker2Enabled",
	"chaseBreakBlocks",
	"blockBreakEnabled",
	"hunterBreakBlocks",
	"knockerBreakBlocks",
	"closeEnabled",
	"distantEnabled",
	"behindEnabled",
	"chaseEnabled",
	"breakEventEnabled",
	"ambientWatchEnabled"
])

export const CONFIG_LIMITS = {
	encGapMinMinutes: [1, 120],
	encGapMaxMinutes: [2, 180],
	stalkRollMinMinutes: [1, 120],
	stalkRollMaxMinutes: [2, 180],
	distantStalkDistance: [1, 200],
	distantMinPlayerDistance: [10, 100],
	closeStalkDistance: [1, 100],
	proximityDespawn: [1, 20],
	stalkRepelDistance: [10, 120],
	behindScareCooldownMinMinutes: [1, 300],
	behindScareCooldownMaxMinutes: [2, 300],
	chaseCooldownMinMinutes: [1, 300],
	chaseCooldownMaxMinutes: [2, 300],
	chaseDurationSeconds: [5, 600],
	chaseSpawnDistance: [5, 100],
	chaseTeleportStep: [1, 50],
	chaseTeleportIntervalSeconds: [1, 30],
	chaseAttackRange: [0.5, 10],
	chaseDamage: [0, 100],
	chaseFovThreshold: [10, 180],
	chaseBreakAmount: [1, 8],
	chaseBreakWidth: [5, 7],
	breakEventMinMinutes: [1, 120],
	breakEventMaxMinutes: [2, 180],
	stalkLifetimeTicks: [100, 72000],
	behindScareTicks: [20, 1200],
	stalkElevatedMinBlocks: [1, 8],
	stalkDoorMaxDistance: [5, 30],
	evilStalkerCooldownMinMinutes: [5, 300],
	evilStalkerCooldownMaxMinutes: [10, 300],
	evilStalkerChance: [0, 100],
	underBedChance: [0, 100],
	underBedStartDays: [0, 30],
	shadowStalkerChance: [0, 100],
	onlyHeadChance: [0, 100],
	horrorWomanChance: [0, 100],
	iceStalkerChance: [0, 100],
	waterHeadChance: [0, 100],
	holeStalker2Chance: [0, 100]
}
let cached = null

function clampBool(key, value) {
	if (value === true || value === 1) return true
	if (value === false || value === 0) return false
	return CONFIG_DEFAULTS[key] === true
}

function clampField(key, value) {
	if (CONFIG_BOOL_KEYS.has(key)) return clampBool(key, value)
	const limits = CONFIG_LIMITS[key]
	if (!limits) return value
	const [min, max] = limits
	const n = Number(value)
	if (Number.isNaN(n)) return CONFIG_DEFAULTS[key]
	return Math.min(max, Math.max(min, n))
}

function sanitize(raw) {
	const out = { ...CONFIG_DEFAULTS }
	if (!raw || typeof raw !== "object") return out
	for (const key of Object.keys(CONFIG_DEFAULTS)) {
		if (raw[key] === undefined) continue
		out[key] = clampField(key, raw[key])
	}
	migrateLegacyTiming(raw, out)
	const pairs = [
		["encGapMinMinutes", "encGapMaxMinutes"],
		["stalkRollMinMinutes", "stalkRollMaxMinutes"],
		["behindScareCooldownMinMinutes", "behindScareCooldownMaxMinutes"],
		["chaseCooldownMinMinutes", "chaseCooldownMaxMinutes"],
		["breakEventMinMinutes", "breakEventMaxMinutes"],
		["evilStalkerCooldownMinMinutes", "evilStalkerCooldownMaxMinutes"]
	]
	for (const [minK, maxK] of pairs) {
		if (out[maxK] < out[minK]) out[maxK] = out[minK]
	}
	return out
}

function migrateLegacyTiming(raw, out) {
	if (raw.rollIntervalMinutes !== undefined && raw.stalkRollMinMinutes === undefined) {
		const v = Number(raw.rollIntervalMinutes)
		out.stalkRollMinMinutes = v
		out.stalkRollMaxMinutes = v
	}
	if (raw.behindScareCooldownMinutes !== undefined && raw.behindScareCooldownMinMinutes === undefined) {
		const v = Number(raw.behindScareCooldownMinutes)
		out.behindScareCooldownMinMinutes = v
		out.behindScareCooldownMaxMinutes = v
	}
	if (raw.chaseCooldownMinutes !== undefined && raw.chaseCooldownMinMinutes === undefined) {
		const v = Number(raw.chaseCooldownMinutes)
		out.chaseCooldownMinMinutes = v
		out.chaseCooldownMaxMinutes = v
	}
	if (raw.breakEventIntervalMinutes !== undefined && raw.breakEventMinMinutes === undefined) {
		const v = Number(raw.breakEventIntervalMinutes)
		out.breakEventMinMinutes = v
		out.breakEventMaxMinutes = v
	}
	if (raw.evilStalkerCooldownMinutes !== undefined && raw.evilStalkerCooldownMinMinutes === undefined) {
		const v = Number(raw.evilStalkerCooldownMinutes)
		out.evilStalkerCooldownMinMinutes = v
		out.evilStalkerCooldownMaxMinutes = v
	}
	if (raw.encEnabled === false && raw.caveEnabled === undefined) {
		out.caveEnabled = false
		out.peekWindowEnabled = false
		out.handEnabled = false
		out.holePeekEnabled = false
		out.hunterEnabled = false
		out.knockerEnabled = false
	}
}

function parseStoredConfig(raw) {
	if (typeof raw === "string" && raw.length > 0) {
				return sanitize(JSON.parse(raw))
	}
	if (raw && typeof raw === "object") {
		return sanitize(raw)
	}
	return null
}

export function loadStalkerConfig() {
	const raw = world.getDynamicProperty("pntmc:stalker_config")
	const parsed = parseStoredConfig(raw)
	if (parsed) {
		cached = parsed
		return cached
	}
	if (raw === undefined) {
		cached = { ...CONFIG_DEFAULTS }
		saveStalkerConfig()
		return cached
	}
	console.warn("[stalker config] invalid stored config — keeping in-memory copy")
	if (!cached) cached = { ...CONFIG_DEFAULTS }
	return cached
}

export function reloadStalkerConfig() {
	cached = null
	return loadStalkerConfig()
}

export function getStalkerConfig() {
	if (!cached) loadStalkerConfig()
	return cached
}

export function saveStalkerConfig() {
	world.setDynamicProperty("pntmc:stalker_config", JSON.stringify(getStalkerConfig()))
}

export function resetStalkerConfig(actor = undefined) {
	if (actor !== undefined && !isStalkerConfigOperator(actor)) {
		denyNonOperator(actor)
		return null
	}
	cached = { ...CONFIG_DEFAULTS }
	saveStalkerConfig()
	return cached
}

export function applyConfigPatch(patch, actor = undefined) {
	if (actor !== undefined && !isStalkerConfigOperator(actor)) {
		denyNonOperator(actor)
		return null
	}
	if (!patch || typeof patch !== "object") return getStalkerConfig()
	const c = getStalkerConfig()
	for (const key of Object.keys(CONFIG_DEFAULTS)) {
		if (patch[key] === undefined) continue
		c[key] = clampField(key, patch[key])
	}
	const pairs = [
		["encGapMinMinutes", "encGapMaxMinutes"],
		["stalkRollMinMinutes", "stalkRollMaxMinutes"],
		["behindScareCooldownMinMinutes", "behindScareCooldownMaxMinutes"],
		["chaseCooldownMinMinutes", "chaseCooldownMaxMinutes"],
		["breakEventMinMinutes", "breakEventMaxMinutes"],
		["evilStalkerCooldownMinMinutes", "evilStalkerCooldownMaxMinutes"]
	]
	for (const [minK, maxK] of pairs) {
		if (c[maxK] < c[minK]) c[maxK] = c[minK]
	}
	saveStalkerConfig()
	return c
}

function randomRangeMinutesTicks(minKey, maxKey) {
	const c = getStalkerConfig()
	const minM = c[minKey]
	const maxM = Math.max(minM, c[maxKey])
	const minutes = minM + Math.random() * (maxM - minM)
	return Math.floor(minutes * 60 * 20)
}

export function stalkRollIntervalTicks() {
	return randomRangeMinutesTicks("stalkRollMinMinutes", "stalkRollMaxMinutes")
}

export function behindScareCooldownTicks() {
	return randomRangeMinutesTicks("behindScareCooldownMinMinutes", "behindScareCooldownMaxMinutes")
}

export function chaseCooldownTicks() {
	return randomRangeMinutesTicks("chaseCooldownMinMinutes", "chaseCooldownMaxMinutes")
}

export function chaseDurationTicks() {
	const c = getStalkerConfig()
	return c.chaseDurationSeconds * 20
}

export function chaseIntervalTicks() {
	const c = getStalkerConfig()
	return c.chaseTeleportIntervalSeconds * 20
}

export function breakEventIntervalTicks() {
	return randomRangeMinutesTicks("breakEventMinMinutes", "breakEventMaxMinutes")
}

export function evilStalkerCooldownTicks() {
	return randomRangeMinutesTicks("evilStalkerCooldownMinMinutes", "evilStalkerCooldownMaxMinutes")
}

export function encGapMinTicks() {
	return getStalkerConfig().encGapMinMinutes * 60 * 20
}

export function encGapMaxTicks() {
	return getStalkerConfig().encGapMaxMinutes * 60 * 20
}
const SECTIONS = {
	general: {
		modalTitle: "General",
		subtitle: "",
		fields: [
			{ key: "blockBreakEnabled", label: "Allow block breaking", type: "toggle" },
			{ key: "easterEggEnabled", label: "Easter egg", type: "toggle" },
			{ key: "encGapMinMinutes", label: "Encounters: min minutes", type: "slider", min: 1, max: 120, step: 1 },
			{ key: "encGapMaxMinutes", label: "Encounters: max minutes", type: "slider", min: 2, max: 180, step: 1 },
			{ key: "stalkRollMinMinutes", label: "Stalk roll: min minutes", type: "slider", min: 1, max: 120, step: 1 },
			{ key: "stalkRollMaxMinutes", label: "Stalk roll: max minutes", type: "slider", min: 2, max: 180, step: 1 },
			{ key: "behindScareCooldownMinMinutes", label: "Behind: min minutes", type: "slider", min: 1, max: 300, step: 1 },
			{ key: "behindScareCooldownMaxMinutes", label: "Behind: max minutes", type: "slider", min: 2, max: 300, step: 1 },
			{ key: "chaseCooldownMinMinutes", label: "Chase: min minutes", type: "slider", min: 1, max: 300, step: 1 },
			{ key: "chaseCooldownMaxMinutes", label: "Chase: max minutes", type: "slider", min: 2, max: 300, step: 1 },
			{ key: "breakEventMinMinutes", label: "Break sound: min minutes", type: "slider", min: 1, max: 120, step: 1 },
			{ key: "breakEventMaxMinutes", label: "Break sound: max minutes", type: "slider", min: 2, max: 180, step: 1 },
			{ key: "evilStalkerCooldownMinMinutes", label: "Evil Stalker: min minutes", type: "slider", min: 5, max: 300, step: 5 },
			{ key: "evilStalkerCooldownMaxMinutes", label: "Evil Stalker: max minutes", type: "slider", min: 10, max: 300, step: 5 }
		]
	},
	underbed: {
		modalTitle: "Under Bed",
		subtitle: "The Stalker under your bed",
		fields: [
			{ key: "underBedEnabled", label: "Enabled", type: "toggle" },
			{ key: "underBedChance", label: "Chance per night (percent)", type: "slider", min: 0, max: 100, step: 5 },
			{ key: "underBedStartDays", label: "Days before it can start", type: "slider", min: 0, max: 30, step: 1 }
		]
	},
	evil: {
		modalTitle: "Evil Stalker",
		subtitle: "The Stalker from the hell",
		fields: [
			{ key: "evilStalkerEnabled", label: "Enabled", type: "toggle" },
			{ key: "evilStalkerNightOnly", label: "Night only", type: "toggle" },
			{ key: "evilStalkerChance", label: "Chance per roll (percent)", type: "slider", min: 0, max: 100, step: 5 }
		]
	},
	cave: {
		modalTitle: "Cave Stalker",
		subtitle: "The stalker watching you in the cave",
		fields: [{ key: "caveEnabled", label: "Enabled", type: "toggle" }]
	},
	peekwindow: {
		modalTitle: "Window peek",
		subtitle: "",
		fields: [{ key: "peekWindowEnabled", label: "Enabled", type: "toggle" }]
	},
	hand: {
		modalTitle: "Hand peek",
		subtitle: "Stalker Hand",
		fields: [{ key: "handEnabled", label: "Enabled", type: "toggle" }]
	},
	holex: {
		modalTitle: "Hole peek 1",
		subtitle: "Peek from a side hole",
		fields: [{ key: "holePeekEnabled", label: "Enabled", type: "toggle" }]
	},
	hunter: {
		modalTitle: "Hunter",
		subtitle: "",
		fields: [
			{ key: "hunterEnabled", label: "Enabled", type: "toggle" },
			{ key: "hunterBreakBlocks", label: "Break blocks when stuck", type: "toggle", breakToggle: true }
		]
	},
	knocker: {
		modalTitle: "Knocker",
		subtitle: "",
		fields: [
			{ key: "knockerEnabled", label: "Enabled", type: "toggle" },
			{ key: "knockerBreakBlocks", label: "Break glass, doors, lights", type: "toggle", breakToggle: true }
		]
	},
	close: {
		modalTitle: "Close stalker",
		subtitle: "Stalker spawns nearby",
		fields: [
			{ key: "closeEnabled", label: "Enabled", type: "toggle" },
			{ key: "closeStalkDistance", label: "Spawn distance (blocks)", type: "slider", min: 1, max: 100, step: 1 },
			{ key: "proximityDespawn", label: "Despawn when this close", type: "slider", min: 1, max: 20, step: 1 },
			{ key: "stalkRepelEnabled", label: "Repel", type: "toggle" },
			{ key: "stalkRepelDistance", label: "Repel distance", type: "slider", min: 10, max: 120, step: 1 },
			{ key: "stalkLifetimeTicks", label: "Lifetime (ticks)", type: "slider", min: 100, max: 72000, step: 20 }
		]
	},
	distant: {
		modalTitle: "Distant stalker",
		subtitle: "Stalker spawns far away",
		fields: [
			{ key: "distantEnabled", label: "Enabled", type: "toggle" },
			{ key: "distantStalkDistance", label: "Spawn distance (blocks)", type: "slider", min: 1, max: 200, step: 1 },
			{ key: "distantMinPlayerDistance", label: "Min distance (blocks)", type: "slider", min: 10, max: 100, step: 1 },
			{ key: "proximityDespawn", label: "Despawn when this close", type: "slider", min: 1, max: 20, step: 1 },
			{ key: "stalkRepelEnabled", label: "Repel", type: "toggle" },
			{ key: "stalkRepelDistance", label: "Repel distance", type: "slider", min: 10, max: 120, step: 1 },
			{ key: "stalkLifetimeTicks", label: "Lifetime (ticks)", type: "slider", min: 100, max: 72000, step: 20 }
		]
	},
	behind: {
		modalTitle: "Behind",
		subtitle: "Appears behind you",
		fields: [
			{ key: "behindEnabled", label: "Enabled", type: "toggle" },
			{ key: "behindScareTicks", label: "Visible time (ticks)", type: "slider", min: 20, max: 1200, step: 5 }
		]
	},
	chase: {
		modalTitle: "Chase stalker",
		subtitle: "Runs at you",
		fields: [
			{ key: "chaseEnabled", label: "Enabled", type: "toggle" },
			{ key: "chaseDurationSeconds", label: "Duration (seconds)", type: "slider", min: 5, max: 600, step: 5 },
			{ key: "chaseSpawnDistance", label: "Spawn distance", type: "slider", min: 5, max: 100, step: 1 },
			{ key: "chaseTeleportStep", label: "Teleport step", type: "slider", min: 1, max: 50, step: 1 },
			{ key: "chaseTeleportIntervalSeconds", label: "Teleport interval (seconds)", type: "slider", min: 1, max: 30, step: 1 },
			{ key: "chaseAttackRange", label: "Attack range", type: "float", min: 0.5, max: 10, step: 0.5 },
			{ key: "chaseDamage", label: "Damage", type: "slider", min: 0, max: 100, step: 1 },
			{ key: "chaseFovThreshold", label: "View angle (degrees)", type: "slider", min: 10, max: 180, step: 5 },
			{ key: "chaseBreakBlocks", label: "Break blocks on the path", type: "toggle", breakToggle: true },
			{ key: "chaseBreakAmount", label: "Break height", type: "slider", min: 1, max: 8, step: 1 },
			{ key: "chaseBreakWidth", label: "Break width", type: "slider", min: 5, max: 7, step: 1 }
		]
	},
	break: {
		modalTitle: "Break",
		subtitle: "Random break sound",
		fields: [{ key: "breakEventEnabled", label: "Enabled", type: "toggle" }]
	},
	door: {
		modalTitle: "Door",
		subtitle: "Outside a door",
		fields: [
			{ key: "stalkDoorEnabled", label: "Enabled", type: "toggle" },
			{ key: "stalkDoorMaxDistance", label: "Search distance", type: "slider", min: 5, max: 30, step: 1 }
		]
	},
	window: {
		modalTitle: "Window",
		subtitle: "Outside windows",
		fields: [{ key: "stalkWindowEnabled", label: "Enabled", type: "toggle" }]
	},
	cover: {
		modalTitle: "Tree stalker",
		subtitle: "Behind a tree",
		fields: [{ key: "stalkCoverEnabled", label: "Enabled", type: "toggle" }]
	},
	corner: {
		modalTitle: "Corner",
		subtitle: "Peeks from a corner",
		fields: [{ key: "stalkCornerEnabled", label: "Enabled", type: "toggle" }]
	},
	ambientwatch: {
		modalTitle: "Ambient watch",
		subtitle: "Figure in the distance",
		fields: [{ key: "ambientWatchEnabled", label: "Enabled", type: "toggle" }]
	},
	shadow: {
		modalTitle: "Shadow stalkers",
		subtitle: "Only in low light",
		fields: [
			{ key: "shadowStalkerEnabled", label: "Enabled", type: "toggle" },
			{ key: "shadowStalkerChance", label: "Chance (percent)", type: "slider", min: 0, max: 100, step: 5 }
		]
	},
	onlyhead: {
		modalTitle: "Stalker Head",
		subtitle: "A head on the ground",
		fields: [
			{ key: "onlyHeadEnabled", label: "Enabled", type: "toggle" },
			{ key: "onlyHeadChance", label: "Chance (percent)", type: "slider", min: 0, max: 100, step: 5 }
		]
	},
	horrorwoman: {
		modalTitle: "Horror woman",
		subtitle: "Watches from a tree",
		fields: [
			{ key: "horrorWomanEnabled", label: "Enabled", type: "toggle" },
			{ key: "horrorWomanChance", label: "Chance each night (percent)", type: "slider", min: 0, max: 100, step: 5 }
		]
	},
	icestalker: {
		modalTitle: "Stalker under ice",
		subtitle: "Waits under the ice",
		fields: [
			{ key: "iceStalkerEnabled", label: "Enabled", type: "toggle" },
			{ key: "iceStalkerChance", label: "Chance (percent)", type: "slider", min: 0, max: 100, step: 1 }
		]
	},
	waterhead: {
		modalTitle: "Stalker Head on water/lava",
		subtitle: "Rises from water or lava",
		fields: [
			{ key: "waterHeadEnabled", label: "Enabled", type: "toggle" },
			{ key: "waterHeadChance", label: "Chance (percent)", type: "slider", min: 0, max: 100, step: 1 }
		]
	},
	holey: {
		modalTitle: "Hole peek 2",
		subtitle: "Face over a shaft",
		fields: [
			{ key: "holeStalker2Enabled", label: "Enabled", type: "toggle" },
			{ key: "holeStalker2Chance", label: "Chance (percent)", type: "slider", min: 0, max: 100, step: 1 }
		]
	},
	dark: {
		modalTitle: "Dark",
		subtitle: "Shade, cave, or lower ground",
		fields: [{ key: "stalkDarkEnabled", label: "Enabled", type: "toggle" }]
	},
	elevated: {
		modalTitle: "Elevated",
		subtitle: "Roof or high spot",
		fields: [
			{ key: "stalkElevatedEnabled", label: "Enabled", type: "toggle" },
			{ key: "stalkElevatedMinBlocks", label: "Min blocks above you", type: "slider", min: 1, max: 8, step: 1 }
		]
	},
	ring: {
		modalTitle: "Ring",
		subtitle: "Plain circle when nothing else fits",
		fields: [{ key: "stalkRingEnabled", label: "Enabled", type: "toggle" }]
	}
}

const EVENT_BUTTONS = [
	["underbed", "Under Bed"],
	["evil", "Evil Stalker"],
	["cave", "Cave Stalker"],
	["peekwindow", "Window peek"],
	["hand", "Hand peek"],
	["holex", "Hole peek 1"],
	["holey", "Hole peek 2"],
	["hunter", "Hunter"],
	["knocker", "Knocker"],
	["chase", "Chase stalker"],
	["shadow", "Shadow stalkers"],
	["onlyhead", "Stalker Head"],
	["horrorwoman", "Horror woman"],
	["icestalker", "Stalker under ice"],
	["waterhead", "Stalker Head on water/lava"],
	["close", "Close stalker"],
	["distant", "Distant stalker"],
	["behind", "Behind"],
	["break", "Break"],
	["door", "Door"],
	["window", "Window"],
	["cover", "Tree stalker"],
	["corner", "Corner"],
	["elevated", "Elevated"]
]

function snapSlider(val, min, max, step = 1) {
	const n = Number(val)
	if (Number.isNaN(n)) return min
	const snapped = Math.round(n / step) * step
	return Math.min(max, Math.max(min, snapped))
}

function buildSectionForm(sectionId, cfg) {
	const section = SECTIONS[sectionId]
	const onlyToggle = section.fields.length === 1 && section.fields[0].type === "toggle"
	let text = section.subtitle ? `§6${section.subtitle}` : ""
	if (onlyToggle) {
		const extra = "§r§oOther configuration sections will be added in a future version!"
		text = text ? `${text}\n${extra}` : extra
	}
	let form = new ModalFormData().title(section.modalTitle)
	if (text) form = form.label(text)
	if (section.fields.some((field) => field.breakToggle) && !cfg.blockBreakEnabled) {
		form = form.label("§7Block breaking is off in General.")
	}
	const ordered = [
		...section.fields.filter((field) => field.type === "toggle"),
		...section.fields.filter((field) => field.type !== "toggle")
	]
	const visible = []
	for (const field of ordered) {
		if (field.breakToggle && !cfg.blockBreakEnabled) continue
		visible.push(field)
		const val = cfg[field.key]
		if (field.type === "toggle") {
			form = form.toggle(field.label, { defaultValue: val === true })
		} else if (field.type === "float") {
			form = form.textField(field.label, `${field.min} - ${field.max}`, { defaultValue: String(val) })
		} else {
			const step = field.step ?? 1
			form = form.slider(field.label, field.min, field.max, {
				defaultValue: snapSlider(val, field.min, field.max, step),
				valueStep: step
			})
		}
	}
	return { form, fields: visible }
}

function parseSectionValues(fields, formValues) {
	if (!formValues) return null
	const inputs = formValues.filter((v) => v !== undefined)
	const patch = {}
	for (let i = 0; i < fields.length; i++) {
		const field = fields[i]
		const raw = inputs[i]
		if (raw === undefined) continue
		if (field.type === "toggle") {
			patch[field.key] = raw === true
			continue
		}
		const n = Number(raw)
		if (Number.isNaN(n)) continue
		patch[field.key] = n
	}
	return Object.keys(patch).length ? patch : null
}

async function goBack(player, backTo) {
	if (backTo === "events") await openEventsMenu(player)
	else if (backTo === "menu") await openStalkerConfigMenu(player)
}

async function showSectionForm(player, sectionId, opts = {}) {
	if (!isStalkerConfigOperator(player)) {
		denyNonOperator(player)
		return
	}
	const section = SECTIONS[sectionId]
	if (!section) return
	if (!section.fields.length) {
		const empty = new ActionFormData().title(section.modalTitle).body(section.note ?? "No settings.").button("Back")
		await empty.show(player)
		if (!isStalkerConfigOperator(player)) return
		await goBack(player, opts.backTo)
		return
	}
	reloadStalkerConfig()
	const cfg = getStalkerConfig()
	const { form, fields } = buildSectionForm(sectionId, cfg)
	if (!fields.length) {
		const response = await form.show(player)
		if (!isStalkerConfigOperator(player)) return
		if (!response.canceled) console.warn(`[stalker config] ${sectionId} has no editable fields`)
		await goBack(player, opts.backTo)
		return
	}
	const response = await form.show(player)
	if (!isStalkerConfigOperator(player)) {
		denyNonOperator(player)
		return
	}
	if (response.canceled) {
		await goBack(player, opts.backTo)
		return
	}
	const patch = parseSectionValues(fields, response.formValues)
	if (patch) applyConfigPatch(patch, player)
	else console.warn(`[stalker config] submit ignored — no valid values (${sectionId})`)
	await goBack(player, opts.backTo)
}

async function confirmReset(player) {
	if (!isStalkerConfigOperator(player)) {
		denyNonOperator(player)
		return
	}
	const msg = new MessageFormData()
		.title("Reset to defaults")
		.body("Reset all values?")
		.button1("§aYes")
		.button2("§cNo")
	const response = await msg.show(player)
	if (!isStalkerConfigOperator(player)) {
		denyNonOperator(player)
		return
	}
	if (response.canceled || response.selection !== 0) {
		await openStalkerConfigMenu(player)
		return
	}
	if (resetStalkerConfig(player)) console.warn("[stalker config] reset to defaults (form)")
	await openStalkerConfigMenu(player)
}

export async function openStalkerConfigMain(player) {
	if (!isStalkerConfigOperator(player)) {
		denyNonOperator(player)
		return false
	}
	reloadStalkerConfig()
	await openStalkerConfigMenu(player)
	return true
}

async function openStalkerConfigMenu(player) {
	if (!isStalkerConfigOperator(player)) {
		denyNonOperator(player)
		return
	}
	const menu = new ActionFormData()
		.title("Twixxel's Stalkers Config")
		.body("Pick a section to edit")
		.button("General")
		.button("Events")
		.button("§eReset to defaults")
		.button("§cClose")
	const response = await menu.show(player)
	if (!isStalkerConfigOperator(player)) return
	if (response.canceled || response.selection === undefined) return
	if (response.selection === 0) await showSectionForm(player, "general", { backTo: "menu" })
	else if (response.selection === 1) await openEventsMenu(player)
	else if (response.selection === 2) await confirmReset(player)
}

async function openEventsMenu(player) {
	if (!isStalkerConfigOperator(player)) {
		denyNonOperator(player)
		return
	}
	reloadStalkerConfig()
	const cfg = getStalkerConfig()
	let menu = new ActionFormData().title("Events").body("Pick an event")
	for (const [id, label] of EVENT_BUTTONS) {
		const enabled = SECTIONS[id].fields.find((field) => field.label === "Enabled")
		const off = enabled && cfg[enabled.key] !== true
		menu = menu.button(off ? `§c${label}` : label)
	}
	menu = menu.button("§cBack")
	const response = await menu.show(player)
	if (!isStalkerConfigOperator(player)) return
	if (response.canceled || response.selection === undefined) return
	if (response.selection >= EVENT_BUTTONS.length) {
		await openStalkerConfigMenu(player)
		return
	}
	await showSectionForm(player, EVENT_BUTTONS[response.selection][0], { backTo: "events" })
}

export function registerStalkerConfigCommands() {
	system.beforeEvents.startup.subscribe(({ customCommandRegistry: reg }) => {
		reg.registerCommand(
			{
				name: "pntmc:stalker_config",
				description: "Open stalker config form.",
				permissionLevel: CommandPermissionLevel?.GameDirectors ?? 1,
				cheatsRequired: false,
				mandatoryParameters: []
			},
			(origin) => {
				const p = origin.initiator ?? origin.sourceEntity
				if (!(p instanceof Player)) {
					return { status: CustomCommandStatus.Failure, message: "Players only." }
				}
				if (!isStalkerConfigOperator(p)) {
					return { status: CustomCommandStatus.Failure, message: "Operators only." }
				}
				system.run(() => openStalkerConfigMain(p))
				return { status: CustomCommandStatus.Success, message: "Opening config..." }
			}
		)
	})
}

