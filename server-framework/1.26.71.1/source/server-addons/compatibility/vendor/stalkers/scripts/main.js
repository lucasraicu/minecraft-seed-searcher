import {isMapSurveyor,isGameplayPlayer} from './map-surveyor.js';
import { installHudNoticeClient, showSharedHudNotice, clearSharedHudNotice } from './hud-notice-client.js';
installHudNoticeClient('stalkers');
import {
	BlockPermutation,
	CommandPermissionLevel,
	CustomCommandParamType,
	CustomCommandStatus,
	EntityDamageCause,
	GameMode,
	Player,
	system,
	world
} from "@minecraft/server"
import {
	canBreakBlocks,
	canOpenDoors,
	canPlaceFences,
	canBreakIce,
	isOverworld,
	isNightTime,
	globalEncounterLifecycle,
	emitStalkerRepulsedEvent,
	STALKER_REPULSION_CONTRACT,
	emitStalkerEyeContactRetreatEvent,
	STALKER_EYE_CONTACT_CONTRACT,
	STALKER_EYE_CONTACT_EVENT_ID,
	STALKER_EYE_CONTACT_PENDING_PROP,
	LIFECYCLE_STORAGE_KEY
} from "./server-policy.js"
// Lazy callbacks perform no engine property reads during module initialization.
globalEncounterLifecycle.setStorageAdapter({
    get: () => world.getDynamicProperty(LIFECYCLE_STORAGE_KEY),
    set: value => world.setDynamicProperty(LIFECYCLE_STORAGE_KEY, value)
})
import {
	getStalkerConfig,
	loadStalkerConfig,
	behindScareCooldownTicks,
	breakEventIntervalTicks,
	chaseCooldownTicks,
	chaseDurationTicks,
	chaseIntervalTicks,
	evilStalkerCooldownTicks,
	stalkRollIntervalTicks,
	encGapMinTicks,
	encGapMaxTicks,
	registerStalkerConfigCommands
} from "./config.js"
import {
	showEvilStalkerJumpscareUi,
	showUnderBedJumpscareUi,
	STALKER_DOOR_ID,
	applyStalkSpawnMeta,
	findDoorWatchSpot,
	findStalkPlacement,
	findStalkPlacementForStyle,
	findTreePeekSpot,
	findTreePeekSpotAtTree,
	findWindowWatchSpot,
	hasWindowBetween,
	isDoorWatchEntity,
	isWindowStalkEntity,
	pickWindowEventScaleX10,
	pickWindowStalkImageIndex,
	playDoorKnock,
	pickPreferredImageIndex,
	shouldDespawnDoorWatch,
	yawToward,
	breakBlocksAlongPath,
	findGround,
	isSolidGround,
	horizontalLook,
	isInPlayerView,
	randomInt,
	randomPlayer,
	spawnRingPos,
	stalkerHeightForIndex,
	STALKER_SPAWN_Y_OFFSET,
	isAir,
	evaluateHoleSpot,
	findHandPeekSpot,
	findSurvivableSpot,
	findStalkWindowPeekSpot,
	STALK_WINDOW_PEEK2_VARIANT,
	doorWatchMatchesClicked
} from "./util.js"

const TUNING = {
	behindStillSpeed: 0.08,
	behindLookEvery: 2,
	windowGlassLookTicks: 50,
	windowDoorChance: 0.5,
	treeStareTicks: 40,
	treeRetreatSteps: 6,
	treeRetreatBlocks: 4,
	cavePeekCave: 0.55,
	closeNightChance: 0.5,
	closeNightTime: 13000,
	bedHideSuffocateEvery: 8,
	bedHideSuffocateGrace: 3,
	underbedClickIdleTicks: 3000,
	underbed1Sound1Delay: 60,
	underbed1Sound2Delay: 30,
	underbed1EmergeTicks: 20,
	underbed1CrawlTicks: 40,
	underbed1CrawlBlocks: 2,
	underbed1ScareHoldTicks: 60,
	underbed1ChaseTicks: 600,
	eggChickenCount: 36,
	eggChickenLife: 24000,
	shadowMaxLight: 8,
	shadowLifeTicks: 100,
	shadowNearBlocks: 2,
	shadowCheckTicks: 2,
	onlyHeadFovMax: 55,
	onlyHeadLookTicks: 100,
	onlyHeadNearBlocks: 4,
	onlyHeadLifeTicks: 900,
	onlyHeadCheckTicks: 4,
	onlyHeadBurrowTicks: 20,
	waterHeadRadius: 24,
	waterHeadClear: 4,
	waterHeadPad: 1,
	waterHeadChecks: 240,
	waterHeadFov: 90,
	waterHeadRollTicks: 200,
	waterHeadFailCooldown: 200,
	waterHeadCooldownMin: 12000,
	waterHeadCooldownMax: 18000,
	waterHeadEmergeTicks: 8,
	waterHeadHoldTicks: 30,
	waterHeadBurrowTicks: 7,
	waterHeadStingVol: 1,
	waterHeadStingPitch: 1,
	waterHeadOverworld: true,
	waterHeadAllow: [],
	holeStalker2MinDepth: 6,
	holeStalker2MaxScan: 40,
	holeStalker2Cardinal: 3,
	holeStalker2Around: 6,
	holeStalker2MouthRun: 2,
	holeStalker2OpenAbove: 3,
	holeStalker2CheckTicks: 10,
	holeStalker2CacheTicks: 20,
	holeStalker2Stable: 2,
	holeStalker2ArmedTicks: 1800,
	holeStalker2LookUp: -25,
	holeStalker2LookDeg: 30,
	holeStalker2LookTicks: 80,
	holeStalker2LookMiss: 10,
	holeStalker2LookEvery: 5,
	holeStalker2Near: 2,
	holeStalker2Life: 600,
	holeStalker2Cooldown: 12000,
	holeStalker2YOffset: -0.5625,
	holeStalker2RetreatTicks: 10,
	holeStalker2Overworld: true,
	holeStalker2AirAllow: [],
	horrorWomanNear: 5,
	horrorWomanLife: 1200,
	horrorWomanFar: 40,
	horrorWomanDelayMin: 200,
	horrorWomanDelayMax: 4000,
	horrorWomanCheckTicks: 10,
	horrorWomanScreamVol: 1,
	horrorWomanNoiseVol: 0.45,
	horrorWomanPitch: 1,
	iceStalkerUpDist: 4,
	iceStalkerUpTicks: 180,
	iceFootBreakTick: 60,
	iceStalkerFarDespawn: 64,
	iceStalkerIdleLife: 12000,
	iceStalkerRollTicks: 1000,
	iceChaseLife: 2400,
	iceBreakRadius: 3,
	iceBreakJitterMin: 0.8,
	iceBreakJitterMax: 1.25,
	iceBreakDirMin: 8,
	iceBreakDirMax: 12,
	iceBreakDepth: 1,
	iceCrackMin: 3,
	iceCrackMax: 5,
	iceCrackLenMin: 1,
	iceCrackLenMax: 3,
	iceBreakClear: 1.82,
	iceBreakSpread: 15,
	iceBreakStuckTicks: 600,
	iceBreakPerTick: 40
}

function isStalkerAdmin(player) {
	return player instanceof Player && player.isValid && player.hasTag("pntmc.admin")
}

function requireStalkerAdmin(origin) {
	const p = origin.initiator ?? origin.sourceEntity
	if (!(p instanceof Player)) {
		return { ok: false, result: { status: CustomCommandStatus.Failure, message: "Players only." } }
	}
	if (!isStalkerAdmin(p)) {
		return { ok: false, result: { status: CustomCommandStatus.Failure, message: "Requires pntmc.admin tag." } }
	}
	return { ok: true, player: p }
}
const CLEANUP_TICKS = 1200

function pruneAmbientControllers() {
	const dim = world.getDimension("overworld")
	let list
	list = dim.getEntities({ type: "pntmc:ambient_system" })
	let keeper = null
	for (const entity of list) {
		if (!entity?.isValid) continue
		if (!keeper) {
			keeper = entity
			continue
		}
		entity.remove()
	}
	if (keeper) return
	const anchor = world.getPlayers().filter(isGameplayPlayer).find((p) => p.isValid && p.dimension.id === dim.id)
	if (!anchor || !dim.isChunkLoaded(anchor.location)) return
	dim.spawnEntity("pntmc:ambient_system", {
		x: anchor.location.x,
		y: anchor.location.y,
		z: anchor.location.z
	})
}

function capAmbientWatches() {
	const MAX_NEAR_PLAYER = 2
	const NEAR_RADIUS = 48
	for (const player of world.getPlayers().filter(isGameplayPlayer)) {
		if (!player.isValid) continue
		let watches
		watches = player.dimension.getEntities({
			type: "pntmc:ambient_watch",
			location: player.location,
			maxDistance: NEAR_RADIUS
		})
		if (!getStalkerConfig().ambientWatchEnabled) {
			for (const w of watches) {
				if (w?.isValid && !w.hasTag("pntmc_debug")) w.triggerEvent("pntmc:despawn")
			}
			continue
		}
		if (watches.length <= MAX_NEAR_PLAYER) continue
		for (let i = MAX_NEAR_PLAYER; i < watches.length; i++) {
			const w = watches[i]
			if (!w?.isValid) continue
			w.triggerEvent("pntmc:despawn")
		}
	}
}

export function registerAmbientSys() {
	world.afterEvents.entitySpawn.subscribe((ev) => {
		const spawned = ev.entity
		if (!spawned?.isValid || spawned.typeId !== "pntmc:ambient_watch") return
		if (spawned.hasTag("pntmc_debug") || getStalkerConfig().ambientWatchEnabled) return
		spawned.triggerEvent("pntmc:despawn")
	})
	system.runTimeout(pruneAmbientControllers, 40)
	system.runTimeout(pruneAmbientControllers, 200)
	system.runInterval(() => {
		pruneAmbientControllers()
		capAmbientWatches()
	}, CLEANUP_TICKS)
	system.runInterval(() => {
		if (getStalkerConfig().ambientWatchEnabled) return
		for (const player of world.getPlayers().filter(isGameplayPlayer)) {
			if (!player.isValid) continue
			for (const watch of player.dimension.getEntities({ type: "pntmc:ambient_watch" })) {
				if (watch.isValid && !watch.hasTag("pntmc_debug")) watch.triggerEvent("pntmc:despawn")
			}
		}
	}, 40)
}
const SIT_SEAT_ID = "pntmc:sit_seat"
const BED_HIDE_TAG = "pntmc_bed_hide"
const BED_KEY_PROP = "pntmc:bed_key"
const SCAN_RADIUS = 14
const SCAN_INTERVAL = 240
const ANCHOR_EVERY_N_SCANS = 3
let scanPlayerIndex = 0
let scanGeneration = 0
const scanKeysThisTick = new Set()
const isBed = (typeId) => !!typeId && (typeId === "minecraft:bed" || typeId.endsWith("_bed"))

function headDirFromPermutation(perm) {
	const card = perm.getState("minecraft:cardinal_direction")
	if (typeof card === "string") {
		switch (card) {
			case "south":
				return { x: 0, z: 1 }
			case "north":
				return { x: 0, z: -1 }
			case "east":
				return { x: 1, z: 0 }
			case "west":
				return { x: -1, z: 0 }
			default:
				break
		}
	}
	const d = perm.getState("direction")
	if (typeof d === "number") {
		switch (d) {
			case 0:
				return { x: 0, z: 1 }
			case 1:
				return { x: -1, z: 0 }
			case 2:
				return { x: 0, z: -1 }
			case 3:
				return { x: 1, z: 0 }
			default:
				break
		}
	}
	return { x: 0, z: 1 }
}

function headDirFromBlock(block) {
	return headDirFromPermutation(block.permutation)
}

function isHeadFromPermutation(perm) {
	const v = perm.getState("head_piece_bit")
	return v === true || v === 1
}

function getFootBlock(bedBlock, dim) {
	const headDir = headDirFromPermutation(bedBlock.permutation)
	const { x, y, z } = bedBlock.location
	if (isHeadFromPermutation(bedBlock.permutation)) {
		return dim.getBlock({ x: x - headDir.x, y, z: z - headDir.z }) ?? bedBlock
	}
	return bedBlock
}

function bedFootKey(dim, footLoc) {
	return `${dim.id}:${footLoc.x},${footLoc.y},${footLoc.z}`
}

function getBedCenterPos(footBlock, headDir) {
	const { x, y, z } = footBlock.location
	return {
		x: x + 0.5 + headDir.x * 0.5,
		y: y - 1 + 0.01,
		z: z + 0.5 + headDir.z * 0.5
	}
}

function parseBedFootKey(key) {
	const m = /^([^:]+):(-?\d+),(-?\d+),(-?\d+)$/.exec(key)
	if (!m) return null
	return {
		dimId: m[1],
		x: Number(m[2]),
		y: Number(m[3]),
		z: Number(m[4])
	}
}

function anchorHideSeatToBed(seat, dim) {
	if (!seat?.isValid || !seat.hasTag(BED_HIDE_TAG)) return
	const key = seat.getDynamicProperty(BED_KEY_PROP)
	if (typeof key !== "string") return
	const parsed = parseBedFootKey(key)
	if (!parsed) return
	const foot = dim.getBlock({ x: parsed.x, y: parsed.y, z: parsed.z })
	if (!foot || !isBed(foot.typeId)) return
	const headDir = headDirFromBlock(foot)
	const center = getBedCenterPos(foot, headDir)
	const yaw = (Math.atan2(headDir.x, headDir.z) * 180) / Math.PI
	seat.teleport(center, { dimension: dim, rotation: { x: 0, y: yaw } })
}

function findSeatByBedKey(dim, bedKey, center) {
	const list = dim.getEntities({
		type: SIT_SEAT_ID,
		tags: [BED_HIDE_TAG],
		location: center,
		maxDistance: 2
	})
	for (const e of list) {
		if (!e.isValid) continue
		if (e.getDynamicProperty(BED_KEY_PROP) === bedKey) return e
	}
	return null
}

function isBedStillAtFoot(dim, footLoc) {
	const b = dim.getBlock(footLoc)
	return !!(b && isBed(b.typeId))
}

function ensureHideSeatForBedBlock(bedBlock, dim) {
	if (!bedBlock || !isBed(bedBlock.typeId)) return null
	const foot = getFootBlock(bedBlock, dim)
	const key = bedFootKey(dim, foot.location)
	if (scanKeysThisTick.has(key)) {
		return findSeatByBedKey(dim, key, getBedCenterPos(foot, headDirFromBlock(foot)))
	}
	scanKeysThisTick.add(key)
	if (!isBedStillAtFoot(dim, foot.location)) return null
	const headDir = headDirFromBlock(foot)
	const center = getBedCenterPos(foot, headDir)
	const existing = findSeatByBedKey(dim, key, center)
	if (existing?.isValid) {
		anchorHideSeatToBed(existing, dim)
		return existing
	}
	let seat
	seat = dim.spawnEntity(SIT_SEAT_ID, center)
	seat.addTag(BED_HIDE_TAG)
	seat.setDynamicProperty(BED_KEY_PROP, key)
	anchorHideSeatToBed(seat, dim)
	return seat
}

function removeHideSeatByFootKey(dim, footLoc) {
	const key = bedFootKey(dim, footLoc)
	const seats = dim.getEntities({ type: SIT_SEAT_ID, tags: [BED_HIDE_TAG] })
	for (const seat of seats) {
		if (!seat.isValid) continue
		if (seat.getDynamicProperty(BED_KEY_PROP) === key) {
			seat.remove()
			return
		}
	}
}

function cleanupOrphanHideSeat(seat) {
	if (!seat?.isValid || !seat.hasTag(BED_HIDE_TAG)) return
	const key = seat.getDynamicProperty(BED_KEY_PROP)
	if (typeof key !== "string") {
		seat.remove()
		return
	}
	const parsed = parseBedFootKey(key)
	if (!parsed) return
	let dim
	dim = world.getDimension(parsed.dimId)
	if (!isBedStillAtFoot(dim, { x: parsed.x, y: parsed.y, z: parsed.z })) {
		seat.remove()
	}
}

function scanBedsAround(loc, dim, radius) {
	const px = Math.floor(loc.x)
	const py = Math.floor(loc.y)
	const pz = Math.floor(loc.z)
	for (let dx = -radius; dx <= radius; dx++) {
		for (let dy = -2; dy <= 2; dy++) {
			for (let dz = -radius; dz <= radius; dz++) {
				let block
				block = dim.getBlock({ x: px + dx, y: py + dy, z: pz + dz })
				if (block && isBed(block.typeId)) {
					ensureHideSeatForBedBlock(block, dim)
				}
			}
		}
	}
}

function scanPlayersForBeds() {
	scanKeysThisTick.clear()
	scanGeneration++
	const players = world.getPlayers().filter(isGameplayPlayer).filter((p) => p.isValid)
	if (!players.length) return
	scanPlayerIndex = scanPlayerIndex % players.length
	const player = players[scanPlayerIndex++]
	scanBedsAround(player.location, player.dimension, SCAN_RADIUS)
	const shouldAnchor = scanGeneration % ANCHOR_EVERY_N_SCANS === 0
	const dim = player.dimension
	const seats = dim.getEntities({ type: SIT_SEAT_ID, tags: [BED_HIDE_TAG] })
	for (const seat of seats) {
		const parsed = parseBedFootKey(seat.getDynamicProperty(BED_KEY_PROP))
		if (parsed && isBedStillAtFoot(dim, parsed)) {
			if (shouldAnchor) anchorHideSeatToBed(seat, dim)
		} else {
			cleanupOrphanHideSeat(seat)
		}
	}
}

function getRidingEntity(player) {
	return player.getComponent("minecraft:riding")?.entityRidingOn ?? null
}

function isPlayerJumpscareLocked(player) {
	if (!(player instanceof Player) || !player.isValid) return false
	return player.getDynamicProperty("pntmc:jumpscare_lock") === true
}

function rideHideSeatCommand(player, seat) {
	const loc = seat.location
	const x = loc.x.toFixed(2)
	const y = loc.y.toFixed(2)
	const z = loc.z.toFixed(2)
	player.runCommand(
		`execute positioned ${x} ${y} ${z} run ride @s start_riding @e[type=${SIT_SEAT_ID},tag=${BED_HIDE_TAG},r=1,c=1]`
	)
	return true
}

function tryEnterBedHide(player, bedBlock) {
	if (!(player instanceof Player) || !player.isValid) return false
	if (!bedBlock || !isBed(bedBlock.typeId)) return false
	if (!player.isSneaking) return false
	const mount = getRidingEntity(player)
	if (mount?.isValid) return false
	const seat = ensureHideSeatForBedBlock(bedBlock, player.dimension)
	if (!seat?.isValid) return false
	if (!rideHideSeatCommand(player, seat)) return false
	system.runTimeout(() => {
		if (!player.isValid) return
		if (getRidingEntity(player)?.isValid) return
		player.mount(seat)
	}, 2)
	watchBedHide(player, seat)
	return true
}

const bedHideRiders = new Map()
let bedHideLoop = null

function clearBedHideRider(id) {
	const rec = bedHideRiders.get(id)
	if (!rec) return
	bedHideRiders.delete(id)
	if (rec.toggled && rec.seat?.isValid) rec.seat.triggerEvent("pntmc:set_seat_hold")
	if (!bedHideRiders.size && bedHideLoop !== null) {
		system.clearRun(bedHideLoop)
		bedHideLoop = null
	}
}

function watchBedHide(player, seat) {
	bedHideRiders.set(player.id, {
		seat,
		since: system.currentTick,
		toggled: false,
		choking: false,
		switching: false
	})
	if (bedHideLoop !== null) return
	bedHideLoop = system.runInterval(tickBedHideSeats, TUNING.bedHideSuffocateEvery)
}

function tickBedHideSeats() {
	const n = system.currentTick
	const alive = new Set()
	for (const player of world.getAllPlayers().filter(isGameplayPlayer)) {
		if (!player.isValid) continue
		alive.add(player.id)
		const rec = bedHideRiders.get(player.id)
		if (!rec || rec.switching) continue
		const seat = getRidingEntity(player)
		if (!seat?.isValid || seat.id !== rec.seat.id) {
			clearBedHideRider(player.id)
			continue
		}
		if (rec.toggled || n - rec.since < TUNING.bedHideSuffocateGrace || !rec.choking) continue
		rec.toggled = true
		rec.switching = true
		seat.triggerEvent("pntmc:set_seat_toggle")
		const seats = seat.getComponent("minecraft:rideable").getSeats()
		const y = seats.length ? seats[0].position.y : "?"
		console.warn(`[bedHide] toggle seat y=${y} player=${player.name}`)
		player.runCommand("ride @s stop_riding")
		system.run(() => {
			rec.switching = false
			if (!player.isValid || !seat.isValid) return
			const ride = seat.getComponent("minecraft:rideable")
			if (ride.addRider(player)) return
			const loc = seat.location
			player.runCommand(
				`execute positioned ${loc.x.toFixed(2)} ${loc.y.toFixed(2)} ${loc.z.toFixed(2)} run ride @s start_riding @e[type=${SIT_SEAT_ID},tag=${BED_HIDE_TAG},r=1,c=1]`
			)
		})
	}
	for (const id of [...bedHideRiders.keys()]) {
		if (!alive.has(id)) clearBedHideRider(id)
	}
}

export function registerBedHide() {
	world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
		if (ev.isFirstEvent === false) return
		const { block, player } = ev
		if (!(player instanceof Player) || !block) return
		if (!isBed(block.typeId)) return
		const mount = getRidingEntity(player)
		if (mount?.isValid && mount.hasTag(BED_HIDE_TAG)) {
			ev.cancel = true
			if (isPlayerJumpscareLocked(player)) return
			return
		}
		if (!player.isSneaking) return
		ev.cancel = true
		system.run(() => tryEnterBedHide(player, block))
	})
	world.afterEvents.playerPlaceBlock.subscribe((ev) => {
		const { block, player } = ev
		if (!block || !isBed(block.typeId)) return
		const dim = player?.dimension ?? block.dimension
		system.run(() => ensureHideSeatForBedBlock(block, dim))
	})
	world.afterEvents.playerBreakBlock.subscribe((ev) => {
		const { brokenBlockPermutation, block, dimension } = ev
		if (!block || !brokenBlockPermutation || !isBed(brokenBlockPermutation.type?.id)) return
		const headDir = headDirFromPermutation(brokenBlockPermutation)
		const loc = block.location
		const footLoc = isHeadFromPermutation(brokenBlockPermutation)
			? { x: loc.x - headDir.x, y: loc.y, z: loc.z - headDir.z }
			: { x: loc.x, y: loc.y, z: loc.z }
		removeHideSeatByFootKey(dimension, footLoc)
	})
	system.runInterval(scanPlayersForBeds, SCAN_INTERVAL)
	world.afterEvents.worldLoad.subscribe(() => {
		system.runTimeout(scanPlayersForBeds, 40)
	})
	world.afterEvents.entityHurt.subscribe((ev) => {
		if (ev.damageSource.cause !== EntityDamageCause.suffocation) return
		const rec = bedHideRiders.get(ev.hurtEntity.id)
		if (!rec || rec.toggled) return
		rec.choking = true
	}, { entityTypes: ["minecraft:player"] })
	world.afterEvents.entityDie.subscribe((ev) => {
		if (ev.deadEntity?.typeId !== "minecraft:player") return
		clearBedHideRider(ev.deadEntity.id)
	})
	world.afterEvents.playerLeave.subscribe((ev) => {
		clearBedHideRider(ev.playerId)
	})
	world.afterEvents.playerDimensionChange.subscribe((ev) => {
		clearBedHideRider(ev.player.id)
	})
}
const DP_START_DAY = "pntmc:underbed_start_day"
const DP_SKIP_NEXT = "pntmc:underbed_skip_next"
const DP_ACTIVE = "pntmc:underbed_active"
const DP_LAST_NIGHT = "pntmc:underbed_last_night"
const DP_CLICK3 = "pntmc:underbed_click3"
const UNDERBED_ID = "pntmc:underbed_stalker"
const ubIsBed = (typeId) => !!typeId && (typeId === "minecraft:bed" || typeId.endsWith("_bed"))
const clicks = new Map()
const wasNight = new Map()
const ubSeq = new Map()

function underbedDaysReady(player) {
	const start = player.getDynamicProperty(DP_START_DAY)
	const need = getStalkerConfig().underBedStartDays
	return typeof start === "number" && world.getDay() - start >= need
}

function stopUnderbedSeq(id) {
	const seq = ubSeq.get(id)
	if (!seq) return
	ubSeq.delete(id)
	for (const run of seq.runs) system.clearRun(run)
	if (seq.entity?.isValid) seq.entity.triggerEvent("pntmc:despawn")
	globalEncounterLifecycle.endEncounter("underbed", "completed")
}

function underbedFootStill(dim, foot) {
	const block = dim.getBlock(foot)
	return !!(block && ubIsBed(block.typeId))
}

function findUnderbedCrawlSpot(dim, bedBlock) {
	const foot = getFootBlock(bedBlock, dim)
	const headDir = headDirFromBlock(foot)
	const fx = foot.location.x
	const fy = foot.location.y
	const fz = foot.location.z
	const dir = { x: -headDir.x, z: -headDir.z }
	const exitX = fx + dir.x
	const exitZ = fz + dir.z
	const feet = dim.getBlock({ x: exitX, y: fy, z: exitZ })
	const above = dim.getBlock({ x: exitX, y: fy + 1, z: exitZ })
	if (!feet?.isAir || !above?.isAir) return null
	const pos = { x: fx + headDir.x + 0.5, y: fy, z: fz + headDir.z + 0.5 }
	if (!dim.isChunkLoaded(pos)) return null
	const yaw = (Math.atan2(-dir.x, dir.z) * 180) / Math.PI
	return { pos, dir, yaw, foot: { x: fx, y: fy, z: fz } }
}

function finishUnderbedScare(player, seq) {
	if (seq.scared) return
	seq.scared = true
	if (!player.isValid || player.dimension.id !== seq.dimId) {
		stopUnderbedSeq(player.id)
		return
	}
	player.setDynamicProperty(DP_CLICK3, true)
	showUnderBedJumpscareUi(player)
	player.playSound("pntmc.stalker.alternate_jumpscare", { volume: 1, pitch: 1 })
	const playerId = player.id
	const dimId = seq.dimId
	stopUnderbedSeq(player.id)
	system.runTimeout(() => {
		for (const p of world.getAllPlayers().filter(isGameplayPlayer)) {
			if (p.id !== playerId || !p.isValid || p.dimension.id !== dimId) continue
			p.kill()
			return
		}
	}, TUNING.underbed1ScareHoldTicks)
}

function beginUnderbedChase(player, seq) {
	const entity = seq.entity
	if (!player.isValid || !entity?.isValid || player.dimension.id !== seq.dimId) {
		stopUnderbedSeq(player.id)
		return
	}
	seq.chasing = true
	seq.chaseTick = 0
	entity.triggerEvent("pntmc:set_chase")
	const chase = system.runInterval(() => {
		if (!player.isValid || !entity.isValid || player.dimension.id !== seq.dimId) {
			stopUnderbedSeq(player.id)
			return
		}
		seq.chaseTick += EVIL_TICK
		if (seq.chaseTick < TUNING.underbed1ChaseTicks) return
		console.warn(`[underbed] 30s elapsed without a hit — player=${player.name}`)
		stopUnderbedSeq(player.id)
	}, EVIL_TICK)
	seq.runs.push(chase)
}

function beginUnderbedCrawl(player, seq) {
	const entity = seq.entity
	if (!player.isValid || !entity?.isValid || player.dimension.id !== seq.dimId) {
		stopUnderbedSeq(player.id)
		return
	}
	if (!underbedFootStill(player.dimension, seq.foot)) {
		console.warn(`[underbed] bed gone before the crawl — player=${player.name}`)
		stopUnderbedSeq(player.id)
		clicks.delete(player.id)
		return
	}
	entity.setProperty("pntmc:anim", 2)
	const from = entity.location
	const steps = Math.max(1, Math.floor(TUNING.underbed1CrawlTicks / 2))
	let step = 0
	const crawl = system.runInterval(() => {
		step++
		if (!player.isValid || !entity.isValid || player.dimension.id !== seq.dimId) {
			stopUnderbedSeq(player.id)
			return
		}
		if (!underbedFootStill(player.dimension, seq.foot)) {
			console.warn(`[underbed] bed gone during the crawl — player=${player.name}`)
			stopUnderbedSeq(player.id)
			clicks.delete(player.id)
			return
		}
		const t = step / steps
		entity.teleport(
			{
				x: from.x + seq.dir.x * TUNING.underbed1CrawlBlocks * t,
				y: from.y,
				z: from.z + seq.dir.z * TUNING.underbed1CrawlBlocks * t
			},
			{ rotation: { x: 0, y: seq.yaw } }
		)
		if (step < steps) return
		system.clearRun(crawl)
		beginUnderbedChase(player, seq)
	}, 2)
	seq.runs.push(crawl)
}

function startUnderbed1(player, bedBlock) {
	if (ubSeq.has(player.id)) return
	let tod = 0
	try { tod = world.getTimeOfDay() } catch {}
	let day = 0
	try { day = world.getDay() } catch {}
	if (!globalEncounterLifecycle.canStartEncounter({ player, dimension: player?.dimension, timeOfDay: tod, day, type: "underbed" }).allowed) return
	if (!globalEncounterLifecycle.startEncounter("underbed", player, system.currentTick, tod, day)) return
	const useFirst = Math.random() < 0.5
	const pre = useFirst ? "pntmc.stalker.underbed_1" : "pntmc.stalker.underbed_2"
	const soundDelay = useFirst ? TUNING.underbed1Sound1Delay : TUNING.underbed1Sound2Delay
	player.playSound(pre, { volume: 1, pitch: 1 })
	const footNow = getFootBlock(bedBlock, player.dimension).location
	const footLoc = { x: footNow.x, y: footNow.y, z: footNow.z }
	const seq = {
		runs: [],
		entity: null,
		dimId: player.dimension.id,
		dir: { x: 0, z: 1 },
		yaw: 0,
		foot: footLoc
	}
	ubSeq.set(player.id, seq)
	const wait = system.runTimeout(() => {
		if (!player.isValid || player.dimension.id !== seq.dimId) {
			stopUnderbedSeq(player.id)
			return
		}
		const dim = player.dimension
		const live = dim.getBlock(footLoc)
		if (!live || !ubIsBed(live.typeId)) {
			console.warn(`[underbed] bed gone before emerging — player=${player.name}`)
			stopUnderbedSeq(player.id)
			clicks.delete(player.id)
			return
		}
		const spot = findUnderbedCrawlSpot(dim, live)
		if (!spot) {
			console.warn(`[underbed] no open block past the foot — player=${player.name}`)
			stopUnderbedSeq(player.id)
			clicks.delete(player.id)
			return
		}
		seq.dir = spot.dir
		seq.yaw = spot.yaw
		seq.foot = spot.foot
		const entity = dim.spawnEntity(UNDERBED_ID, spot.pos)
		entity.teleport(spot.pos, { rotation: { x: 0, y: spot.yaw } })
		seq.entity = entity
		const show = system.run(() => {
			if (entity.isValid) entity.setProperty("pntmc:anim", 1)
		})
		seq.runs.push(show)
		const emerge = system.runTimeout(() => beginUnderbedCrawl(player, seq), TUNING.underbed1EmergeTicks)
		seq.runs.push(emerge)
	}, soundDelay)
	seq.runs.push(wait)
}

function armUnderbed(player) {
	const day = world.getDay()
	const need = getStalkerConfig().underBedStartDays
	player.setDynamicProperty(DP_START_DAY, day - need)
	player.setDynamicProperty(DP_LAST_NIGHT, day)
	player.setDynamicProperty(DP_SKIP_NEXT, false)
	player.setDynamicProperty(DP_CLICK3, false)
	player.setDynamicProperty(DP_ACTIVE, true)
	clicks.delete(player.id)
	wasNight.set(player.id, world.getTimeOfDay() >= 12500 && world.getTimeOfDay() < 23500)
}

export function registerUnderBedStalker() {
	world.afterEvents.playerSpawn.subscribe(({ player }) => {
	if (!player?.isValid || isMapSurveyor(player)) return;
		if (!(player instanceof Player)) return
		system.run(() => {
			if (!player.isValid) return
			if (player.getDynamicProperty(DP_START_DAY) == null) {
				player.setDynamicProperty(DP_START_DAY, world.getDay())
			}
			wasNight.set(player.id, world.getTimeOfDay() >= 12500 && world.getTimeOfDay() < 23500)
		})
	})
	world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
		if (ev.isFirstEvent === false) return
		const { block, player } = ev
		if (!(player instanceof Player) || !block) return
		if (!ubIsBed(block.typeId)) return
		if (player.isSneaking) return
		if (player.getDynamicProperty(DP_ACTIVE) !== true) return
		if (!underbedDaysReady(player)) {
			console.warn(
				`[underbed] active but not enough days — player=${player.name} day=${world.getDay()} start=${player.getDynamicProperty(DP_START_DAY)}`
			)
			return
		}
		ev.cancel = true
		console.warn(`[underbed] cancel sleep — player=${player.name}`)
		system.run(() => {
			if (!player.isValid) return
			if (ubSeq.has(player.id)) return
			let s = clicks.get(player.id)
			if (!s) {
				s = { clicks: 0, lastClickTick: 0 }
				clicks.set(player.id, s)
			}
			const tick = system.currentTick
			const idle = s.lastClickTick > 0 && tick - s.lastClickTick >= TUNING.underbedClickIdleTicks
			if (idle && s.clicks >= 1 && s.clicks < 3) {
				s.clicks = 2
				s.lastClickTick = tick
				showHudNotice(player, 
					"§4something is under your bed...\n       you can't fall asleep"
				)
				return
			}
			s.clicks++
			s.lastClickTick = tick
			if (s.clicks === 1) {
				console.warn(`[underbed] first bed click — player=${player.name}`)
				showHudNotice(player, "i think i shouldn't sleep tonight")
				return
			}
			if (s.clicks === 2) {
				showHudNotice(player, "something is so weird...")
				return
			}
			startUnderbed1(player, block)
		})
	})
	system.runInterval(() => {
		const tod = world.getTimeOfDay()
		const night = tod >= 12500 && tod < 23500
		const day = world.getDay()
		for (const player of world.getAllPlayers().filter(isGameplayPlayer)) {
			if (!(player instanceof Player) || !player.isValid || !isOverworld(player.dimension)) continue
			if (player.getDynamicProperty(DP_START_DAY) == null) {
				player.setDynamicProperty(DP_START_DAY, day)
			}
			const prev = wasNight.get(player.id) ?? false
			wasNight.set(player.id, night)
			if (!prev && night) {
				if (player.getDynamicProperty(DP_LAST_NIGHT) === day) continue
				stopUnderbedSeq(player.id)
				player.setDynamicProperty(DP_LAST_NIGHT, day)
				player.setDynamicProperty(DP_ACTIVE, false)
				player.setDynamicProperty(DP_CLICK3, false)
				clicks.delete(player.id)
				if (!underbedDaysReady(player)) continue
				if (player.getDynamicProperty(DP_SKIP_NEXT) === true) {
					player.setDynamicProperty(DP_SKIP_NEXT, false)
					continue
				}
				const ubCfg = getStalkerConfig()
				if (ubCfg.underBedEnabled && Math.random() * 100 < ubCfg.underBedChance) {
					player.setDynamicProperty(DP_ACTIVE, true)
				}
				continue
			}
			if (prev && !night) {
				stopUnderbedSeq(player.id)
				if (player.getDynamicProperty(DP_ACTIVE) === true && player.getDynamicProperty(DP_CLICK3) !== true) {
					player.sendMessage(
						"§o§4You survived!§7 The Stalker was under your bed yesterday...§r"
					)
					player.setDynamicProperty(DP_SKIP_NEXT, true)
				}
				player.setDynamicProperty(DP_ACTIVE, false)
				player.setDynamicProperty(DP_CLICK3, false)
				clicks.delete(player.id)
			}
		}
	}, 40)
	world.afterEvents.entityDie.subscribe((ev) => {
		if (ev.deadEntity?.typeId !== "minecraft:player") return
		stopUnderbedSeq(ev.deadEntity.id)
	})
	world.afterEvents.playerLeave.subscribe((ev) => {
		stopUnderbedSeq(ev.playerId)
	})
	world.afterEvents.playerDimensionChange.subscribe((ev) => {
		stopUnderbedSeq(ev.player.id)
	})
	world.afterEvents.entityHitEntity.subscribe((ev) => {
		const mob = ev.damagingEntity
		const hit = ev.hitEntity
		if (!mob?.isValid || mob.typeId !== UNDERBED_ID) return
		if (!(hit instanceof Player) || !hit.isValid) return
		const seq = ubSeq.get(hit.id)
		if (!seq?.chasing || seq.entity?.id !== mob.id) return
		finishUnderbedScare(hit, seq)
	})
}

const EFFECT_RADIUS = 40
const COUNTER_START_DIST = 300
const FAST_PHASE_START = 200
const COUNTER_DURATION = 360
const SPAWN_THRESHOLD = 8
const SPAWN_SEARCH_RADIUS = 6
const CATCH_DIST = 2.2
const EVIL_TICK = 2
const GRACE_TICKS = 60
const MAX_DIST = 150
const HUNT_DURATION = 1400
const TELEPORT_FAR = 45
const TELEPORT_INTERVAL = 40
const FENCE_INTERVAL = 120
const FENCE_LIFETIME = 160
const MUSIC_INTERVAL = 640
const WATER_CHECK_INTERVAL = 10
const COUNTER_SLOWNESS_AMP = 3

const FLASH_CYCLE = 160
const FLASH_A = 60
const FLASH_B = 100
const FLASH_HOLD = 12
const ES_SND = {
	near: "pntmc.stalker.es_near",
	chase: "pntmc.stalker.es_chase1",
	glitch: "pntmc.stalker.es_glitch",
	teleport: "pntmc.stalker.es_teleport",
	step1: "pntmc.stalker.es_step1",
	step2: "pntmc.stalker.es_step2",
	catch: "pntmc.stalker.hole_scream"
}

const active = new Map()

function dist3(a, b) {
	return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function nearbyPlayers(dim, loc, radius) {
	const out = []
	for (const p of world.getAllPlayers().filter(isGameplayPlayer)) {
		if (!p.isValid || p.dimension.id !== dim.id) continue
		if (dist3(p.location, loc) <= radius) out.push(p)
	}
	return out
}

function findSafeSpawn(dim, player, radius) {
	const base = player.location
	for (let i = 0; i < 40; i++) {
		const ang = Math.random() * Math.PI * 2
		const d = 3 + Math.random() * radius
		const x = base.x + Math.cos(ang) * d
		const z = base.z + Math.sin(ang) * d
		const g = findGround(dim, x, base.y + 3, z, 12)
		if (g) return { x: g.x + 0.5, y: g.y, z: g.z + 0.5 }
	}
	return { x: base.x, y: base.y, z: base.z }
}

function findDry(dim, x, y, z) {
	const g = findGround(dim, x, y + 3, z, 16)
	if (g) return { x: g.x + 0.5, y: g.y, z: g.z + 0.5 }
	return { x: Math.floor(x) + 0.5, y, z: Math.floor(z) + 0.5 }
}

const NO_BREAK = new Set([
	"minecraft:air",
	"minecraft:bedrock",
	"minecraft:barrier",
	"minecraft:obsidian",
	"minecraft:crying_obsidian",
	"minecraft:ancient_debris",
	"minecraft:netherite_block",
	"minecraft:ender_chest",
	"minecraft:end_portal_frame",
	"minecraft:reinforced_deepslate",
	"minecraft:command_block",
	"minecraft:chain_command_block",
	"minecraft:repeating_command_block",
	"minecraft:structure_block",
	"minecraft:jigsaw",
	"minecraft:water",
	"minecraft:flowing_water",
	"minecraft:lava",
	"minecraft:flowing_lava"
])

function canBreak(typeId) {
	if (!canBreakBlocks()) return false
	if (!typeId || NO_BREAK.has(typeId)) return false
	if (typeId.includes("command_block") || typeId.includes("portal")) return false
	if (typeId.includes("water") || typeId.includes("lava")) return false
	return true
}

function esDestroyBlock(dim, x, y, z) {
	if (!canBreakBlocks()) return
	dim.runCommand(`setblock ${Math.floor(x)} ${Math.floor(y)} ${Math.floor(z)} air destroy`)
}

function breakBlockingBlock(mob, player) {
	if (!canBreakBlocks()) return false
	const dim = mob.dimension
	const f = mob.location
	const t = player.location
	let dirX = t.x - f.x
	let dirZ = t.z - f.z
	const len = Math.hypot(dirX, dirZ)
	if (len < 0.001) {
		const v = mob.getViewDirection()
		dirX = v.x
		dirZ = v.z
	} else {
		dirX /= len
		dirZ /= len
	}
	const hLen = Math.hypot(dirX, dirZ) || 1
	dirX /= hLen
	dirZ /= hLen
	const sideX = -dirZ
	const sideZ = dirX
	const baseY = Math.floor(f.y)
	let broken = 0
	for (let dd = 0.7; dd <= 2.2; dd += 0.5) {
		const cx = f.x + dirX * dd
		const cz = f.z + dirZ * dd
		for (let sideOffset = -1; sideOffset <= 1; sideOffset++) {
			const bx = Math.floor(cx + sideX * sideOffset * 0.65)
			const bz = Math.floor(cz + sideZ * sideOffset * 0.65)
			for (let yOff = 0; yOff <= 3; yOff++) {
				const by = baseY + yOff
				const b = dim.getBlock({ x: bx, y: by, z: bz })
				if (b && canBreak(b.typeId)) {
					esDestroyBlock(dim, bx, by, bz)
					broken++
					if (broken >= 6) return true
				}
			}
		}
	}
	return broken > 0
}

function tickBlockBreaking(mob, player) {
	if (!canBreakBlocks()) return
	let cd = mob.getDynamicProperty("pntmc:brk_cd") ?? 0
	if (cd > 0) {
		mob.setDynamicProperty("pntmc:brk_cd", cd - 1)
		return
	}
	const f = mob.location
	const t = player.location
	const d = Math.hypot(t.x - f.x, t.y - f.y, t.z - f.z)
	const lastX = mob.getDynamicProperty("pntmc:last_x") ?? f.x
	const lastZ = mob.getDynamicProperty("pntmc:last_z") ?? f.z
	const dx = f.x - lastX
	const dz = f.z - lastZ
	let stuck = mob.getDynamicProperty("pntmc:stuck_t") ?? 0
	if (dx * dx + dz * dz < 0.000144 && d > 4) stuck++
	else stuck = 0
	mob.setDynamicProperty("pntmc:last_x", f.x)
	mob.setDynamicProperty("pntmc:last_z", f.z)
	mob.setDynamicProperty("pntmc:stuck_t", stuck)
	if (stuck >= 12 && breakBlockingBlock(mob, player)) {
		mob.setDynamicProperty("pntmc:stuck_t", 0)
		mob.setDynamicProperty("pntmc:brk_cd", 4)
	}
}

class EvilStalkerHunt {
	constructor(primary) {
		this.primaryId = primary.id
		this.dim = primary.dimension
		this.timer = 0
		this.counterTick = 0
		this.counterDone = false
		this.mob = undefined
		this.spawnTick = 0
		this.tpTimer = 0
		this.fenceTimer = 0
		this.musicTimer = MUSIC_INTERVAL
		this.waterTimer = 0
		this.warnedRun = false
		this.nearSoundPlayed = false
	}
	primary() {
		const p = world.getAllPlayers().filter(isGameplayPlayer).find((x) => x.id === this.primaryId && x.isValid)
		return p ?? null
	}
	players() {
		const p = this.primary()
		if (!p) return []
		return nearbyPlayers(this.dim, p.location, EFFECT_RADIUS)
	}
	tick() {
		const primary = this.primary()
		if (!primary || primary.dimension.id !== this.dim.id) return true
		this.timer += EVIL_TICK
		if (!this.counterDone) return this.tickCounter(primary)
		if (this.timer > HUNT_DURATION) {
			this.notifySurvived()
			return true
		}
		if (!this.mob || !this.mob.isValid) return true
		this.waterTimer += EVIL_TICK
		if (this.waterTimer >= WATER_CHECK_INTERVAL) {
			this.waterTimer = 0
			this.keepMobDry()
		}
		return this.tickChase(primary)
	}
	tickCounter(primary) {
		this.counterTick += EVIL_TICK
		if (!this.nearSoundPlayed) {
			this.nearSoundPlayed = true
			for (const p of this.players()) {
				p.playSound(ES_SND.near)
			}
		}
		let d
		if (this.counterTick <= FAST_PHASE_START) {
			const t = this.counterTick / FAST_PHASE_START
			d = Math.floor(COUNTER_START_DIST - t * t * t * 200)
		} else {
			const t = (this.counterTick - FAST_PHASE_START) / 160
			d = Math.floor(100 - t * 92)
		}
		d = Math.max(d, SPAWN_THRESHOLD)
		for (const p of this.players()) {
			showHudNotice(p, `\u00A7fIt is ${d} blocks away from you`)
			p.addEffect("blindness", 40, { amplifier: 0, showParticles: false })
			p.addEffect("slowness", 40, { amplifier: COUNTER_SLOWNESS_AMP, showParticles: false })
			if (d <= 20) {
				p.addEffect("mining_fatigue", 40, { amplifier: 128, showParticles: false })
			}
		}
		if (d <= SPAWN_THRESHOLD || this.counterTick >= COUNTER_DURATION) {
			this.spawnMob(primary)
			this.counterDone = true
			this.spawnTick = this.timer
			this.startChase()
		}
		return false
	}
	spawnMob(primary) {
		const pos = findSafeSpawn(this.dim, primary, SPAWN_SEARCH_RADIUS)
		const e = this.dim.spawnEntity("pntmc:evil_stalker", pos)
		e.teleport(e.location, { dimension: this.dim, rotation: { x: 0, y: Math.random() * 360 } })
		e.setProperty("pntmc:running", 1)
		this.mob = e
		console.warn(
			`[evilStalker] spawn: player=${primary.name} x=${pos.x.toFixed(1)} y=${pos.y.toFixed(1)} z=${pos.z.toFixed(1)}`
		)
	}
	startChase() {
		for (const p of this.players()) {
			p.removeEffect("slowness")
			p.removeEffect("blindness")
			p.removeEffect("mining_fatigue")
			p.addEffect("slowness", 99999, { amplifier: 1, showParticles: false })
			p.onScreenDisplay.setTitle(`${"pntmces."}DO NOT HIDE!`, {
				fadeInDuration: 5,
				stayDuration: 30,
				fadeOutDuration: 10
			})
			p.playSound(ES_SND.glitch)
		}
	}
	tickChase(primary) {
		const mob = this.mob
		const d = dist3(primary.location, mob.location)
		tickBlockBreaking(mob, primary)
		this.musicTimer += EVIL_TICK
		if (this.musicTimer >= MUSIC_INTERVAL) {
			this.musicTimer = 0
			for (const p of this.players()) {
				p.playSound(ES_SND.chase, { volume: 0.35 })
			}
		}

		if (d <= 10 && this.timer % 8 === 0) {
			const step = this.timer % 16 === 0 ? ES_SND.step1 : ES_SND.step2
			const vol = Math.max(0.3, (1 - d / 10) * 1.2 + 0.3)
			this.dim.playSound(step, mob.location, { volume: vol, pitch: 0.85 + Math.random() * 0.3 })
		}
		if (d > MAX_DIST) {

			this.teleportCloser(primary)
		}
		const runT = this.timer - this.spawnTick
		const c = runT % FLASH_CYCLE
		const inFlash =
			(c >= FLASH_A && c < FLASH_A + FLASH_HOLD) ||
			(c >= FLASH_B && c < FLASH_B + FLASH_HOLD)
		const flashSetThisTick = c === FLASH_A || c === FLASH_B
		for (const p of this.players()) {
			if (inFlash) {
				if (flashSetThisTick) {
					showHudNotice(p, "pntmcstkflash")
					p.playSound(ES_SND.glitch, { volume: 0.8 })
				}
			} else {
				const pd = Math.floor(dist3(p.location, mob.location))
				showHudNotice(p, `\u00A74IT IS ${pd} BLOCKS AWAY FROM YOU`)
			}
		}
		this.tpTimer += EVIL_TICK
		if (this.tpTimer >= TELEPORT_INTERVAL) {
			this.tpTimer = 0
			if (d > TELEPORT_FAR) this.teleportCloser(primary)
		}
		this.fenceTimer += EVIL_TICK
		if (this.fenceTimer >= FENCE_INTERVAL) {
			this.fenceTimer = 0
			this.spawnFence(primary)
		}

		for (const p of this.players()) {
			if (p.isInWater) {
				const safe = findDry(this.dim, p.location.x, p.location.y, p.location.z)
				p.teleport(safe, { dimension: this.dim })
			}
		}
		if (this.timer - this.spawnTick > GRACE_TICKS) {
			for (const p of this.players()) {
				if (dist3(p.location, mob.location) <= CATCH_DIST) {
					this.onCaught(p)
					return true
				}
			}
		}
		return false
	}
	teleportCloser(primary) {
		if (!this.mob?.isValid) return
		const yaw = (primary.getRotation().y * Math.PI) / 180
		const dx = -Math.sin(yaw)
		const dz = Math.cos(yaw)
		const bx = primary.location.x + dx * 14
		const bz = primary.location.z + dz * 14
		const safe = findDry(this.dim, bx, primary.location.y, bz)
		this.mob.teleport(safe, { dimension: this.dim })
		this.dim.playSound(ES_SND.teleport, safe, { volume: 1 })
		for (let i = 0; i < 8; i++) {
			this.dim.spawnParticle("minecraft:portal_particle", {
				x: safe.x + (Math.random() - 0.5),
				y: safe.y + Math.random() * 1.5,
				z: safe.z + (Math.random() - 0.5)
			})
		}
	}
	keepMobDry() {
		if (!this.mob?.isValid) return
		const hp = this.mob.location
		const at = this.dim.getBlock(hp)
		const above = this.dim.getBlock({ x: hp.x, y: hp.y + 1, z: hp.z })
		if ((at && at.isLiquid) || (above && above.isLiquid)) {
			const dry = findDry(this.dim, hp.x, hp.y, hp.z)
			this.mob.teleport(dry, { dimension: this.dim })
		}
	}
	spawnFence(primary) {
		if (!canPlaceFences()) return
		const yaw = (primary.getRotation().y * Math.PI) / 180
		const dx = -Math.sin(yaw)
		const dz = Math.cos(yaw)
		const bx = Math.floor(primary.location.x + dx * 8)
		const by = Math.floor(primary.location.y)
		const bz = Math.floor(primary.location.z + dz * 8)
		const px = dz
		const pz = -dx
		let fencePerm
		let airPerm
		fencePerm = BlockPermutation.resolve("minecraft:nether_brick_fence")
		airPerm = BlockPermutation.resolve("minecraft:air")
		for (let i = -4; i <= 4; i++) {
			const fx = bx + Math.round(px * i)
			const fz = bz + Math.round(pz * i)
			for (let h = 0; h < 4; h++) {
				const pos = { x: fx, y: by + h, z: fz }
				const blk = this.dim.getBlock(pos)
				if (!blk || (!blk.isAir && !blk.isLiquid)) continue
				blk.setPermutation(fencePerm)
				const cap = { ...pos }
				system.runTimeout(() => {
					const cur = this.dim.getBlock(cap)
					if (cur && cur.typeId === "minecraft:nether_brick_fence") cur.setPermutation(airPerm)
				}, FENCE_LIFETIME)
			}
		}
	}
	onCaught(player) {
		showEvilStalkerJumpscareUi(player)
		player.playSound(ES_SND.catch, { volume: 1 })
		system.runTimeout(() => {
			if (player.isValid) player.kill()
		}, 8)
	}
	notifySurvived() {
		for (const p of this.players()) {
			p.onScreenDisplay.setTitle("\u00A7o\u00A77You survived...", {
				fadeInDuration: 5,
				stayDuration: 60,
				fadeOutDuration: 10
			})
		}
	}
	cleanup() {
		const p = this.primary()
		const list = p ? this.players() : []
		for (const pl of list) {
			pl.removeEffect("slowness")
			pl.removeEffect("blindness")
			pl.removeEffect("mining_fatigue")
			showHudNotice(pl, "")
			pl.runCommand(`stopsound @s ${ES_SND.chase}`)
		}
		if (this.mob?.isValid) {
			this.mob.triggerEvent("pntmc:despawn")
			system.run(() => {
				if (this.mob?.isValid) this.mob.remove()
			})
		}
	}
}

function startEvilStalker(player) {
	if (!(player instanceof Player) || !player.isValid) return false
	if (active.has(player.id)) return false
	active.set(player.id, new EvilStalkerHunt(player))
	console.warn(`[evilStalker] start: player=${player.name}`)
	return true
}

function stopEvilStalker(playerId) {
	const hunt = active.get(playerId)
	if (!hunt) return
	hunt.cleanup()
	active.delete(playerId)
	globalEncounterLifecycle.endEncounter("evil", "completed")
	console.warn(`[evilStalker] stopped (player died): ${playerId}`)
}

export function registerEvilStalker() {

	world.afterEvents.entityDie.subscribe(
		({ deadEntity }) => {
			if (deadEntity?.typeId === "minecraft:player") stopEvilStalker(deadEntity.id)
		},
		{ entityTypes: ["minecraft:player"] }
	)
	system.runInterval(() => {
		if (active.size === 0) return
		for (const [id, hunt] of active) {
			let done = false
			done = hunt.tick()
			if (done) {
				hunt.cleanup()
				active.delete(id)
			}
		}
	}, EVIL_TICK)

	system.runInterval(() => {
		const legal = new Set()
		for (const hunt of active.values()) {
			if (hunt.mob?.isValid) legal.add(hunt.mob.id)
		}
		for (const dimId of ["overworld", "nether", "the_end"]) {
			const dim = world.getDimension(dimId)
			for (const e of dim.getEntities({ type: "pntmc:evil_stalker" })) {
				if (!legal.has(e.id)) {
					e.remove()
				}
			}
		}
	}, 100)

	let esNextRoll = 0
	system.runInterval(() => {
		const cfg = getStalkerConfig()
		if (!cfg.evilStalkerEnabled) return
		const n = system.currentTick
		const cd = evilStalkerCooldownTicks()
		if (esNextRoll === 0) {
			esNextRoll = n + cd
			return
		}
		if (n < esNextRoll) return
		esNextRoll = n + evilStalkerCooldownTicks()
		if (active.size > 0) return
		if (cfg.evilStalkerNightOnly) {
			const tod = world.getTimeOfDay()
			if (!(tod >= 12500 && tod < 23500)) return
		}
		if (Math.random() * 100 >= cfg.evilStalkerChance) return
		const plist = world.getAllPlayers().filter(isGameplayPlayer).filter((p) => p.isValid && isOverworld(p.dimension))
		if (!plist.length) return
		const target = plist[Math.floor(Math.random() * plist.length)]
		let tod = 0
		try { tod = world.getTimeOfDay() } catch {}
		let day = 0
		try { day = world.getDay() } catch {}
		if (!globalEncounterLifecycle.canStartEncounter({ player: target, dimension: target.dimension, timeOfDay: tod, day, type: "evil" }).allowed) return
		queueGlobalEvent("evil", () => startEvilStalker(target), target)
	}, 200)
}
const PEEK = "pntmc:stalk_peek"
const LITTLE = "pntmc:little_stalker"
const CAVE = "pntmc:cave_stalker"
const HUNT = "pntmc:stalk_hunt"
const HAND_PEEK = "pntmc:hand_peek"
const HOLE_PEEK = "pntmc:hole_peek"
const KIND = "pntmc:stk_kind"
const STATE = "pntmc:stk_state"
const TIMER = "pntmc:stk_timer"
const SPAWN = "pntmc:stk_spawn_tick"
const TARGET = "pntmc:stk_target"
const PHASE = "pntmc:stk_phase"
const PENDING_MINE = "pntmc:mine_little_pending"
const MINE_LITTLE_TICKS = 30
const MINE_LITTLE_CHANCE = 0.05
const TICK = 12
const SCHED = 200
const KNOCKER_TICK = 5
const LITTLE_MINE_TICK = 5
const HT = {
	hunter: 0,
	hunter_run: 1,
	knocker: 6,
	kn_w1: 7,
	kn_w2: 8
}
const SND = {
	hunt_glance: "pntmc.stalker.hunt_glance",
	hunt_tension: "pntmc.stalker.hunt_tension",
	hunt_scream: "pntmc.stalker.bonecracked",
	hunt_chase: "pntmc.stalker.hunt_chase",
	hunt_music_box: "pntmc.stalker.hunt_music_box",
	hunt_run_warn: "pntmc.stalker.hunt_run_warn",
	hunt_run_pulse: "pntmc.stalker.hunt_run_pulse",
	win_peek_leave: "pntmc.stalker.bonecracked",
	win_peek_spotted: "pntmc.stalker.win_peek_spotted",
	win_peek_start: "pntmc.stalker.win_peek_start",
	cave_emerge: "pntmc.stalker.bonecracked",
	win_knock_loop: "pntmc.stalker.win_knock_loop",
	door_knock: "pntmc.stalker.door_knock",
	knock_smash: "pntmc.stalker.knock_smash",
	knock_spotted: "pntmc.stalker.knock_spotted",
	knock_scream: "pntmc.stalker.knock_scream",
	cave_mine: "pntmc.stalker.cave_mine",
	pulse: "pntmc.stalker.pulse",
	pulse_fast: "pntmc.stalker.pulse_fast",
	knock_glass_scare: "pntmc.stalker.knock_glass_scare",
	cave_jumpscare: "pntmc.stalker.cave_jumpscare",
	door_open: "random.door_open",
	whispering: "pntmc.stalker.whispering",
	hole_scream: "pntmc.stalker.hole_scream"
}
let nextSpawnAt = 0

function now() {
	return system.currentTick
}

function players() {
	return world.getAllPlayers().filter(isGameplayPlayer)
}

function targetOf(e, list) {
	const id = e.getDynamicProperty(TARGET)
	if (typeof id === "string") {
		const p = list.find((x) => x.id === id && x.isValid)
		if (p) return p
	}
	let best = null
	let bd = Infinity
	const loc = e.location
	for (const p of list) {
		if (!p.isValid) continue
		const d = Math.hypot(p.location.x - loc.x, p.location.y - loc.y, p.location.z - loc.z)
		if (d < bd) {
			bd = d
			best = p
		}
	}
	if (best) e.setDynamicProperty(TARGET, best.id)
	return best
}

function looks(p, e, fov = 32) {
	if (!p?.isValid || !e?.isValid) return false
	const h = e.getComponent("minecraft:collision_box")?.height ?? 2
	return isInPlayerView(p, e.location, h, fov, e.dimension)
}

function looksHunter(p, e, fov = 16) {
	if (!p?.isValid || !e?.isValid) return false
	return isInPlayerView(p, e.location, 2.4, fov, e.dimension)
}

function sndNear(centerPlayer, sound, radius = 32, vol = 1) {
	if (!centerPlayer?.isValid || !sound) return
	const loc = centerPlayer.location
	const dimId = centerPlayer.dimension.id
	for (const p of players()) {
		if (!p.isValid || p.dimension.id !== dimId) continue
		const d = Math.hypot(p.location.x - loc.x, p.location.y - loc.y, p.location.z - loc.z)
		if (d <= radius) snd(p, sound, vol)
	}
}

function stopSnd(p, sound) {
	if (!p?.isValid) return
	if (sound) p.runCommand(`stopsound @s ${sound}`)
	else p.runCommand("stopsound @s")
}

function stopSndNear(centerPlayer, sound, radius = 32) {
	if (!centerPlayer?.isValid) return
	const loc = centerPlayer.location
	const dimId = centerPlayer.dimension.id
	for (const p of players()) {
		if (!p.isValid || p.dimension.id !== dimId) continue
		const d = Math.hypot(p.location.x - loc.x, p.location.y - loc.y, p.location.z - loc.z)
		if (d <= radius) stopSnd(p, sound)
	}
}

function looksFov(p, e, fov = 40) {
	if (!p?.isValid || !e?.isValid) return false
	const eye = p.getHeadLocation()
	const loc = e.location
	const h = e.getComponent("minecraft:collision_box")?.height ?? 2
	const toX = loc.x - eye.x
	const toY = loc.y + h * 0.5 - eye.y
	const toZ = loc.z - eye.z
	const dist = Math.hypot(toX, toY, toZ)
	if (dist < 0.01) return true
	const look = p.getViewDirection()
	const dot = (look.x * toX + look.y * toY + look.z * toZ) / dist
	const angle = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI
	return angle < fov
}

function snd(p, s, vol = 1) {
	if (!p?.isValid || !s) return
	p.playSound(s, { volume: vol, pitch: 1 })
}

function sndAt(e, s, vol = 1) {
	if (!e?.isValid || !s) return
	e.dimension.playSound(s, e.location, { volume: vol, pitch: 1 })
}

function knockWithSpotted(e) {
	sndAt(e, SND.door_knock)
	const delay = 10 + Math.floor(Math.random() * 11)
	system.runTimeout(() => {
		if (!e?.isValid) return
		sndAt(e, SND.win_peek_spotted)
	}, delay)
}

function scream(e, sound = SND.hunt_scream) {
	sndAt(e, sound)
}

function warn(p, text, t = 50) {
	if (!p?.isValid) return
	// The delayed clear removes only this warning, never a newer Stalkers message.
	const token = showHudNotice(p, text)
	if (!token) return
	const id = p.id
	system.runTimeout(() => {
		for (const x of players()) {
			if (x.id === id && x.isValid) {
				clearSharedHudNotice(x, token)
				break
			}
		}
	}, t)
}

function fx(p, effect, ticks, amp = 0) {
	if (!p?.isValid) return
	p.addEffect(effect, ticks, { amplifier: amp, showParticles: false })
}

function clearKnockerSlowness(anchor, dim) {
	for (const x of players()) {
		if (!x.isValid || x.dimension.id !== dim.id) continue
		if (Math.hypot(x.location.x - anchor.x, x.location.z - anchor.z) > 32) continue
		x.removeEffect("slowness")
	}
}

function knockerAnchor(e) {
	return {
		x: e.getDynamicProperty("pntmc:kx") ?? e.location.x,
		y: e.getDynamicProperty("pntmc:ky") ?? e.location.y,
		z: e.getDynamicProperty("pntmc:kz") ?? e.location.z
	}
}

function saveKnockerYaw(e, p) {
	const anchor = knockerAnchor(e)
	const yaw = (Math.atan2(p.location.x - anchor.x, p.location.z - anchor.z) * 180) / Math.PI
	e.setDynamicProperty("pntmc:kyaw", yaw)
	return yaw
}

function freezeKnocker(e, anchor, faceOrYaw) {
	if (!e?.isValid) return
	e.triggerEvent("pntmc:set_idle")
	if (typeof faceOrYaw === "number") {
		e.teleport(anchor, { rotation: { x: 0, y: faceOrYaw } })
	} else if (faceOrYaw) {
		e.teleport(anchor, { facing: faceOrYaw })
	} else {
		e.teleport(anchor)
	}
}

function removeNow(e) {
	if (!e?.isValid) return
	if (isKnockerEntity(e)) despawnKnockerHand(e)
	e.triggerEvent("pntmc:despawn")
	system.run(() => {
		if (!e.isValid) return
		e.remove()
	})
}

function isKnockerEntity(e) {
	if (e.getDynamicProperty(KIND) === "knocker") return true
	const v = e.getProperty("pntmc:variant")
	return v === HT.knocker || v === HT.kn_w1 || v === HT.kn_w2
}

function despawn(e) {
	if (!e?.isValid) return
	if (isKnockerEntity(e)) {
		const st = e.getDynamicProperty(STATE)
		if (st === "door" && (e.getDynamicProperty("pntmc:saw") ?? 0)) {
			clearKnockerSlowness(knockerAnchor(e), e.dimension)
		}
		removeNow(e)
		return
	}
	if (e.typeId === LITTLE || e.typeId === HAND_PEEK || e.typeId === HOLE_PEEK || e.typeId === CAVE) {
		removeNow(e)
		return
	}
	playDespawnAnim(e, peekDespawnMode(e), peekDespawnTicks(e))
}

function peekVariant(e) {
	return Number(e.getProperty("pntmc:variant"))
}

function peekDespawnTicks(e) {
	return 16
}

function peekDespawnMode(e) {
	if (e.getDynamicProperty(KIND) !== "window") return 1
	return peekVariant(e) === STALK_WINDOW_PEEK2_VARIANT ? 2 : 1
}

function playDespawnAnim(e, mode, ticks, onDone) {
	if (!e?.isValid) return
	if (e.getDynamicProperty("pntmc:dying")) return
	e.setDynamicProperty("pntmc:dying", true)
	e.setProperty("pntmc:anim", mode)
	if (e.typeId === HUNT) e.triggerEvent("pntmc:set_idle")
	system.run(() => {
		if (!e.isValid) return
		e.setProperty("pntmc:anim", mode)
	})
	system.runTimeout(() => {
		removeNow(e)
		onDone?.()
	}, ticks)
}

function setTex(e, slot) {
	e.setProperty("pntmc:variant", slot)
}

function setHand(e, slot, side = 0, slide = 0) {
	e.setProperty("pntmc:hand_slot", slot)
	e.setProperty("pntmc:hand_side", side)
	e.setProperty("pntmc:hand_slide", Math.max(0, Math.min(14, Math.floor(slide))))
}

function hunterChaseOn(e) {
	e.setProperty("pntmc:running", true)
	e.triggerEvent("pntmc:set_hunter_chase")
}

function isDarkCave(p) {
	if (p.location.y > 48) return false
	const dim = p.dimension
	const { x, y, z } = p.location
	for (let dy = 1; dy <= 10; dy++) {
		const b = dim.getBlock({ x: Math.floor(x), y: Math.floor(y + dy), z: Math.floor(z) })
		if (b && !isAir(b)) return true
	}
	return false
}

function getBlockAt(dim, x, y, z) {
	return dim.getBlock({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) })
}

function isSolidBlock(block) {
	if (!block || isAir(block)) return false
	const id = block.typeId
	if (id.includes("glass") || id.includes("glass_pane")) return false
	if (id.includes("leaves") || id.includes("fence") || id.includes("gate")) return false
	if (id.includes("button") || id.includes("pressure") || id.includes("sign")) return false
	if (id.includes("torch") || id.includes("flower") || id.includes("sapling")) return false
	if (id.includes("rail") || id.includes("carpet") || id.includes("banner")) return false
	return true
}
function littleWallRotation(nx, ny, nz) {
	if (ny > 0) return { x: -90, y: 0 }
	if (ny < 0) return { x: 90, y: 0 }
	return { x: 0, y: (Math.atan2(-nx, nz) * 180) / Math.PI }
}

function littleWallPos(ax, ay, az, nx, ny, nz) {
	return {
		x: ax + 0.5 - nx * 0.46,
		y: ay + 0.5 - ny * 0.46,
		z: az + 0.5 - nz * 0.46
	}
}

function saveLittleMineAnchor(e, spot) {
	e.setDynamicProperty("pntmc:mix", spot.ax)
	e.setDynamicProperty("pntmc:miy", spot.ay)
	e.setDynamicProperty("pntmc:miz", spot.az)
	e.setDynamicProperty("pntmc:mnx", spot.nx)
	e.setDynamicProperty("pntmc:mny", spot.ny)
	e.setDynamicProperty("pntmc:mnz", spot.nz)
	e.setDynamicProperty("pntmc:mwx", spot.bx)
	e.setDynamicProperty("pntmc:mwy", spot.by)
	e.setDynamicProperty("pntmc:mwz", spot.bz)
}

function freezeLittleMine(e) {
	const ax = e.getDynamicProperty("pntmc:mix")
	if (ax === undefined) return
	const ay = e.getDynamicProperty("pntmc:miy")
	const az = e.getDynamicProperty("pntmc:miz")
	const nx = e.getDynamicProperty("pntmc:mnx")
	const ny = e.getDynamicProperty("pntmc:mny")
	const nz = e.getDynamicProperty("pntmc:mnz")
	const pos = littleWallPos(ax, ay, az, nx, ny, nz)
	const rot = littleWallRotation(nx, ny, nz)
	e.teleport(pos, { rotation: rot })
}

function hiddenSpot(p, minD, maxD) {
	const dim = p.dimension
	for (let i = 0; i < 10; i++) {
		const d = minD + Math.random() * (maxD - minD)
		const ring = spawnRingPos(p, d)
		const g = findGround(dim, ring.x, p.location.y, ring.z, 8)
		if (!g) continue
		const loc = { x: g.x + 0.5, y: g.y, z: g.z + 0.5 }
		if (!isInPlayerView(p, loc, 2, 50, dim)) return loc
	}
	return null
}

function visibleSpot(p, minD, maxD) {
	const dim = p.dimension
	for (let i = 0; i < 10; i++) {
		const d = minD + Math.random() * (maxD - minD)
		const ring = spawnRingPos(p, d)
		const g = findGround(dim, ring.x, p.location.y, ring.z, 8)
		if (!g) continue
		const loc = { x: g.x + 0.5, y: g.y, z: g.z + 0.5 }
		if (isInPlayerView(p, loc, 2, 28, dim)) return loc
	}
	return null
}

function behindPlayer(p, minD = 12, maxD = 22) {
	const look = horizontalLook(p)
	const d = minD + Math.random() * (maxD - minD)
	const dim = p.dimension
	const tx = p.location.x - look.x * d
	const tz = p.location.z - look.z * d
	const g = findGround(dim, tx, p.location.y, tz, 10)
	return g ? { x: g.x + 0.5, y: g.y, z: g.z + 0.5 } : null
}

function destroyBlock(dim, x, y, z) {
	if (!canBreakBlocks()) return
	dim.runCommand(`setblock ${Math.floor(x)} ${Math.floor(y)} ${Math.floor(z)} air destroy`)
}
const KNOCKER_BREAK_RADIUS = 20

function isKnockerLightBlock(typeId) {
	if (typeId.includes("torch")) return true
	if (typeId.includes("lantern")) return true
	if (typeId.includes("candle")) return true
	if (typeId.includes("glowstone")) return true
	if (typeId.includes("shroomlight")) return true
	if (typeId.includes("end_rod")) return true
	if (typeId.includes("froglight")) return true
	if (typeId.includes("redstone_lamp")) return true
	if (typeId.includes("campfire")) return true
	if (typeId === "minecraft:sea_lantern" || typeId === "minecraft:jack_o_lantern") return true
	return false
}

function isKnockerBreakable(typeId) {
	if (!canBreakBlocks()) return false
	if (!typeId || typeId === "minecraft:air") return false
	if (typeId.includes("glass")) return true
	if (typeId.includes("door") || typeId.includes("trapdoor")) return true
	if (isKnockerLightBlock(typeId)) return true
	return false
}

function breakKnockerWindowArea(dim, x, y, z) {
	if (!canBreakBlocks()) return
	const gx = Math.floor(x)
	const gy = Math.floor(y)
	const gz = Math.floor(z)
	const r = KNOCKER_BREAK_RADIUS
	for (let dx = -r; dx <= r; dx++) {
		for (let dy = -r; dy <= r; dy++) {
			for (let dz = -r; dz <= r; dz++) {
				const bx = gx + dx
				const by = gy + dy
				const bz = gz + dz
				const b = dim.getBlock({ x: bx, y: by, z: bz })
				if (b && isKnockerBreakable(b.typeId)) {
					destroyBlock(dim, bx, by, bz)
				}
			}
		}
	}
}

const HUNTER_NO_BREAK = new Set([
	"minecraft:air",
	"minecraft:bedrock",
	"minecraft:barrier",
	"minecraft:obsidian",
	"minecraft:crying_obsidian",
	"minecraft:ancient_debris",
	"minecraft:netherite_block",
	"minecraft:ender_chest",
	"minecraft:end_portal_frame",
	"minecraft:reinforced_deepslate",
	"minecraft:command_block",
	"minecraft:chain_command_block",
	"minecraft:repeating_command_block",
	"minecraft:structure_block",
	"minecraft:jigsaw",
	"minecraft:water",
	"minecraft:flowing_water",
	"minecraft:lava",
	"minecraft:flowing_lava"
])

function canHunterBreakBlock(typeId) {
	if (!typeId || HUNTER_NO_BREAK.has(typeId)) return false
	if (typeId.includes("command_block") || typeId.includes("portal")) return false
	if (typeId.includes("water") || typeId.includes("lava")) return false
	return true
}

function breakHunterBlockingBlock(e, p) {
	if (!canBreakBlocks()) return false
	const dim = e.dimension
	const f = e.location
	const t = p.location
	let dirX = t.x - f.x
	let dirZ = t.z - f.z
	const len = Math.hypot(dirX, dirZ)
	if (len < 0.001) {
		const v = e.getViewDirection()
		dirX = v.x
		dirZ = v.z
	} else {
		dirX /= len
		dirZ /= len
	}
	const hLen = Math.hypot(dirX, dirZ) || 1
	dirX /= hLen
	dirZ /= hLen
	const sideX = -dirZ
	const sideZ = dirX
	const baseY = Math.floor(f.y)
	let broken = 0
	for (let dist = 0.7; dist <= 2.2; dist += 0.5) {
		const cx = f.x + dirX * dist
		const cz = f.z + dirZ * dist
		for (let sideOffset = -1; sideOffset <= 1; sideOffset++) {
			const colX = cx + sideX * sideOffset * 0.65
			const colZ = cz + sideZ * sideOffset * 0.65
			const bx = Math.floor(colX)
			const bz = Math.floor(colZ)
			for (let yOff = 0; yOff <= 3; yOff++) {
				const by = baseY + yOff
				const b = dim.getBlock({ x: bx, y: by, z: bz })
				if (b && canHunterBreakBlock(b.typeId)) {
					destroyBlock(dim, bx, by, bz)
					broken++
					if (broken >= 6) return true
				}
			}
		}
	}
	return broken > 0
}

function tickHunterBlockBreaking(e, p) {
	let cd = e.getDynamicProperty("pntmc:brk_cd") ?? 0
	if (cd > 0) {
		e.setDynamicProperty("pntmc:brk_cd", cd - 1)
		return
	}
	const f = e.location
	const t = p.location
	const d = Math.hypot(t.x - f.x, t.y - f.y, t.z - f.z)
	const lastX = e.getDynamicProperty("pntmc:last_x") ?? f.x
	const lastZ = e.getDynamicProperty("pntmc:last_z") ?? f.z
	const dx = f.x - lastX
	const dz = f.z - lastZ
	let stuck = e.getDynamicProperty("pntmc:stuck_t") ?? 0
	if (dx * dx + dz * dz < 0.000144 && d > 4) {
		stuck++
	} else {
		stuck = 0
	}
	e.setDynamicProperty("pntmc:last_x", f.x)
	e.setDynamicProperty("pntmc:last_z", f.z)
	e.setDynamicProperty("pntmc:stuck_t", stuck)
	if (stuck >= 12 && getStalkerConfig().blockBreakEnabled && getStalkerConfig().hunterBreakBlocks && breakHunterBlockingBlock(e, p)) {
		e.setDynamicProperty("pntmc:stuck_t", 0)
		e.setDynamicProperty("pntmc:brk_cd", 4)
	}
}

function pickWindowPeekScaleX10() {
	return Math.round(18 + Math.random() * 2)
}

function spawnPeek(dim, loc, variant, kind, pid, winTex = 0) {
	const e = dim.spawnEntity(PEEK, loc)
	setTex(e, variant)
	e.setProperty("pntmc:win_tex", winTex)
	e.setProperty("pntmc:anim", 0)
	e.setDynamicProperty(KIND, kind)
	e.setDynamicProperty(TARGET, pid)
	e.setDynamicProperty(SPAWN, now())
	e.setDynamicProperty(TIMER, 0)
	e.setDynamicProperty(STATE, "idle")
	return e
}

function spawnLittleMineEntity(dim, loc, pid) {
	const e = dim.spawnEntity(LITTLE, loc)
	e.setDynamicProperty(KIND, "little_mine")
	e.setDynamicProperty(TARGET, pid)
	e.setDynamicProperty(SPAWN, now())
	e.setDynamicProperty(STATE, "idle")
	return e
}

function spawnHuntEntity(dim, loc, variant, kind, pid, state = "idle") {
	const e = dim.spawnEntity(HUNT, loc)
	setTex(e, variant)
	e.setDynamicProperty(KIND, kind)
	e.setDynamicProperty(TARGET, pid)
	e.setDynamicProperty(SPAWN, now())
	e.setDynamicProperty(TIMER, now())
	e.setDynamicProperty(STATE, state)
	e.triggerEvent("pntmc:set_idle")
	return e
}

function caveSpot(p) {
	for (let i = 0; i < 20; i++) {
		const loc = hiddenSpot(p, 18, 30) ?? visibleSpot(p, 16, 36)
		if (loc) return loc
	}
	return null
}

function spawnCaveEntity(dim, loc, pid) {
	const g = findGround(dim, loc.x, loc.y, loc.z, 8)
	const spawnLoc = g ? { x: g.x + 0.5, y: g.y, z: g.z + 0.5 } : loc
	const e = dim.spawnEntity(CAVE, spawnLoc)
	e.setDynamicProperty(TARGET, pid)
	e.setDynamicProperty(SPAWN, now())
	e.setDynamicProperty(TIMER, 0)
	e.setDynamicProperty(STATE, "idle")
	return e
}

function spawnCave(p) {
	const loc = caveSpot(p)
	if (!loc) {
		console.warn(`[stalkEnc] cave spawn failed: no spot`)
		return null
	}
	const e = spawnCaveEntity(p.dimension, loc, p.id)
	if (e) {
		console.warn(
			`[stalkEnc] cave spawn: player=${p.name} x=${loc.x.toFixed(2)} y=${loc.y.toFixed(2)} z=${loc.z.toFixed(2)}`
		)
		sndAt(e, SND.cave_emerge)
	}
	return e
}

const MINE_STONE_IDS = new Set([
	"minecraft:stone",
	"minecraft:cobblestone",
	"minecraft:mossy_cobblestone",
	"minecraft:deepslate",
	"minecraft:cobbled_deepslate",
	"minecraft:polished_deepslate",
	"minecraft:tuff",
	"minecraft:calcite",
	"minecraft:dripstone_block",
	"minecraft:granite",
	"minecraft:diorite",
	"minecraft:andesite",
	"minecraft:polished_granite",
	"minecraft:polished_diorite",
	"minecraft:polished_andesite",
	"minecraft:smooth_basalt",
	"minecraft:basalt",
	"minecraft:blackstone",
	"minecraft:netherrack",
	"minecraft:sculk"
])

function isMineLittleBlock(typeId) {
	if (!typeId || typeId === "minecraft:air") return false
	if (typeId.includes("_ore")) return true
	if (MINE_STONE_IDS.has(typeId)) return true
	if (typeId.includes("deepslate") && !typeId.includes("brick") && !typeId.includes("tile")) return true
	return false
}

function isHorizontalMineFace(player, block) {
	const face = horizontalFaceTowardPlayer(player, block.location.x, block.location.y, block.location.z)
	return face !== null
}

function horizontalFaceTowardPlayer(player, bx, by, bz) {
	const eye = player.getHeadLocation()
	const dx = eye.x - (bx + 0.5)
	const dy = eye.y - (by + 0.5)
	const dz = eye.z - (bz + 0.5)
	const ax = Math.abs(dx)
	const ay = Math.abs(dy)
	const az = Math.abs(dz)
	if (ay >= ax && ay >= az) return null
	if (ax < 0.12 && az < 0.12) return null
	if (ax >= az) return { nx: dx > 0 ? 1 : -1, ny: 0, nz: 0 }
	return { nx: 0, ny: 0, nz: dz > 0 ? 1 : -1 }
}

function clearMineLittleSpawn(dim, ax, ay, az, nx, ny, nz) {
	if (!canBreakBlocks()) return
	const bx = ax - nx
	const by = ay - ny
	const bz = az - nz
	const cells = [
		[bx, by, bz]
	]
	for (const [x, y, z] of cells) {
		const b = getBlockAt(dim, x, y, z)
		if (b && !isAir(b)) destroyBlock(dim, x, y, z)
	}
}

function spawnLittleFromMine(player, dim, ax, ay, az, nx, ny, nz) {
	const bx = ax - nx
	const by = ay - ny
	const bz = az - nz
	const backBx = bx - nx
	const backBy = by - ny
	const backBz = bz - nz
	if (!isSolidBlock(getBlockAt(dim, backBx, backBy, backBz))) return null
	clearMineLittleSpawn(dim, ax, ay, az, nx, ny, nz)
	if (!isAir(getBlockAt(dim, bx, by, bz))) return null
	const pos = littleWallPos(bx, by, bz, nx, ny, nz)
	const rot = littleWallRotation(nx, ny, nz)
	const e = spawnLittleMineEntity(dim, pos, player.id)
	if (!e) return null
	saveLittleMineAnchor(e, { ax: bx, ay: by, az: bz, bx: backBx, by: backBy, bz: backBz, nx, ny, nz })
	e.teleport(pos, { rotation: rot })
	sndAt(e, SND.cave_mine)
	const pid = player.id
	system.runTimeout(() => {
		if (!e?.isValid) return
		removeNow(e)
		const p = players().find((x) => x.id === pid)
		if (p?.isValid) snd(p, SND.pulse)
	}, MINE_LITTLE_TICKS)
	return e
}

function registerMineLittleEvents() {
	world.beforeEvents.playerBreakBlock.subscribe((ev) => {
		const { block, player } = ev
		if (!block || !player?.isValid) return
		if (!isMineLittleBlock(block.typeId)) return
		if (!isHorizontalMineFace(player, block)) return
		const { x, y, z } = block.location
		const face = horizontalFaceTowardPlayer(player, x, y, z)
		if (!face) return
		if (Math.random() >= MINE_LITTLE_CHANCE) return
		player.setDynamicProperty(
			PENDING_MINE,
			JSON.stringify({ x, y, z, nx: face.nx, ny: face.ny, nz: face.nz })
		)
	})
	world.afterEvents.playerBreakBlock.subscribe((ev) => {
		const { block, player, dimension } = ev
		if (!block || !player?.isValid) return
		const raw = player.getDynamicProperty(PENDING_MINE)
		player.setDynamicProperty(PENDING_MINE, undefined)
		if (!raw) return
		let data
		data = JSON.parse(raw)
		const { x, y, z } = block.location
		if (data.x !== x || data.y !== y || data.z !== z) return
		if (!isMineLittleBlock(ev.brokenBlockPermutation?.type?.id ?? "")) return
		system.run(() => {
			spawnLittleFromMine(player, dimension, x, y, z, data.nx, data.ny, data.nz)
		})
	})
}

function spawnWindowPeek(p) {
	const spot = findStalkWindowPeekSpot(p.dimension, p, 24)
	if (!spot) return null
	const e = spawnPeek(
		p.dimension,
		{ x: spot.x, y: spot.y, z: spot.z },
		spot.variant,
		"window",
		p.id,
		spot.winTex ?? 0
	)
	if (e) {
		sndAt(e, SND.win_peek_start)
		e.setProperty("pntmc:scale_x10", pickWindowPeekScaleX10())
		e.teleport(
			{ x: spot.x, y: spot.y, z: spot.z },
			{ rotation: { x: 0, y: spot.yaw } }
		)
	}
	return e
}
const HAND_PEEK_NEAR = 2.75
const HAND_PEEK_BLIND_TICKS = 260
const HAND_PEEK_DAMAGE = 0.05
const HAND_PEEK_MAX_LIFE = 1200

function setHandPeekPointUp(e, p) {
	const spawnY = e.getDynamicProperty("pntmc:hand_spawn_y") ?? e.location.y
	const pointUp = p.location.y >= spawnY - 0.25 ? 1 : 0
	e.setProperty("pntmc:point_up", pointUp)
}

function triggerHandPeekScare(p, e) {
	if (!p?.isValid || !e?.isValid || e.getDynamicProperty("pntmc:scared")) return
	e.setDynamicProperty("pntmc:scared", true)
	fx(p, "blindness", HAND_PEEK_BLIND_TICKS)
	snd(p, SND.whispering, 1)
	let hits = 0
	const id = system.runInterval(() => {
		if (!p.isValid || hits >= 6) {
			system.clearRun(id)
			return
		}
		p.applyDamage(HAND_PEEK_DAMAGE, { cause: EntityDamageCause.override })
		hits++
	}, 10)
	despawn(e)
}

function spawnHandPeek(p) {
	const spot = findHandPeekSpot(p.dimension, p, 22)
	if (!spot) return null
	const e = p.dimension.spawnEntity(HAND_PEEK, { x: spot.x, y: spot.y, z: spot.z })
	e.setDynamicProperty(KIND, "hand_peek")
	e.setDynamicProperty(TARGET, p.id)
	e.setDynamicProperty(SPAWN, now())
	e.setDynamicProperty("pntmc:hand_spawn_y", spot.spawnY)
	e.setDynamicProperty(STATE, "idle")
	e.setProperty("pntmc:point_up", 0)
	setHandPeekPointUp(e, p)
	e.teleport(
		{ x: spot.x, y: spot.y, z: spot.z },
		{ rotation: { x: 0, y: spot.yaw } }
	)
	console.warn(
		`[stalkEnc] hand peek spawn: player=${p.name} up=${e.getProperty("pntmc:point_up")} x=${spot.x.toFixed(2)} y=${spot.y.toFixed(2)} z=${spot.z.toFixed(2)} yaw=${spot.yaw.toFixed(1)}`
	)
	return e
}

function tickHandPeek(e, p, n) {
	const spawnT = e.getDynamicProperty(SPAWN) ?? n
	const life = n - spawnT
	const loc = e.location
	const d = Math.hypot(p.location.x - loc.x, p.location.y - loc.y, p.location.z - loc.z)
	setHandPeekPointUp(e, p)
	if (d <= HAND_PEEK_NEAR) {
		triggerHandPeekScare(p, e)
	}
	if (d > 28 || life >= HAND_PEEK_MAX_LIFE) despawn(e)
}
const HOLE_PEEK_NEAR = 2.75
const HOLE_PEEK_BLIND_TICKS = 260
const HOLE_PEEK_DAMAGE = 0.05
const HOLE_PEEK_MAX_LIFE = 1200
const HOLE_PEEK_RADIUS = 22
const HOLE_SCAN_TICKS = 200

let holeSearching = false

function triggerHolePeekScare(p, e) {
	if (!p?.isValid || !e?.isValid || e.getDynamicProperty("pntmc:scared")) return
	e.setDynamicProperty("pntmc:scared", true)
	fx(p, "blindness", HOLE_PEEK_BLIND_TICKS)
	snd(p, SND.hole_scream, 1.5)
	let hits = 0
	const id = system.runInterval(() => {
		if (!p.isValid || hits >= 6) {
			system.clearRun(id)
			return
		}
		p.applyDamage(HOLE_PEEK_DAMAGE, { cause: EntityDamageCause.override })
		hits++
	}, 10)
	despawn(e)
}

function spawnHoleAt(p, spot) {
	const e = p.dimension.spawnEntity(HOLE_PEEK, { x: spot.x, y: spot.y, z: spot.z })
	e.setDynamicProperty(KIND, "hole_peek")
	e.setDynamicProperty(TARGET, p.id)
	e.setDynamicProperty(SPAWN, now())
	e.setDynamicProperty(STATE, "idle")
	e.teleport(
		{ x: spot.x, y: spot.y, z: spot.z },
		{ rotation: { x: 0, y: spot.yaw } }
	)
	console.warn(
		`[stalkEnc] hole peek spawn: player=${p.name} x=${spot.x.toFixed(2)} y=${spot.y.toFixed(2)} z=${spot.z.toFixed(2)} yaw=${spot.yaw.toFixed(1)}`
	)
	return e
}

function spawnHolePeek(p) {
	if (holeSearching) return { pending: true }
	holeSearching = true
	const dim = p.dimension
	const r = HOLE_PEEK_RADIUS
	const start = now()
	const px = Math.floor(p.location.x)
	const py = Math.floor(p.location.y)
	const pz = Math.floor(p.location.z)
	let dx = -r
	let best = null
	const colsPerTick = Math.max(1, Math.ceil((2 * r + 1) / HOLE_SCAN_TICKS))
	const id = system.runInterval(() => {
		if (!p.isValid) {
			system.clearRun(id)
			holeSearching = false
			return
		}

		let cols = 0
		while (dx <= r && cols < colsPerTick) {
			for (let dz = -r; dz <= r; dz++) {
				for (let dy = -5; dy <= 5; dy++) {
					const cand = evaluateHoleSpot(dim, px + dx, py + dy, pz + dz, p.location, r)
					if (cand && (!best || cand.score > best.score)) best = cand
				}
			}
			dx++
			cols++
		}
		const scanDone = dx > r
		const elapsed = now() - start
		if (scanDone && elapsed >= HOLE_SCAN_TICKS) {
			system.clearRun(id)
			holeSearching = false
			if (best) spawnHoleAt(p, best)
			else console.warn(`[stalkEnc hole] no hole spot (10s scan) player=${p.name}`)
		}
	}, 1)
	return { pending: true }
}

function tickHolePeek(e, p, n) {
	const spawnT = e.getDynamicProperty(SPAWN) ?? n
	const life = n - spawnT
	const loc = e.location
	const d = Math.hypot(p.location.x - loc.x, p.location.y - loc.y, p.location.z - loc.z)
	if (d <= HOLE_PEEK_NEAR) {
		triggerHolePeekScare(p, e)
	}
	if (d > 28 || life >= HOLE_PEEK_MAX_LIFE) despawn(e)
}

function spawnHunter(p) {
	const loc = (isDarkCave(p) ? behindPlayer(p, 20, 40) : null) ?? visibleSpot(p, 20, 40) ?? hiddenSpot(p, 20, 40)
	if (!loc) return null
	const e = spawnHuntEntity(p.dimension, loc, HT.hunter, "hunter", p.id, "idle")
	if (e) {

		sndNear(p, SND.hunt_music_box, 32, 0.9)
	}
	return e
}

function spawnKnocker(p) {
	const door = findDoorWatchSpot(p.dimension, p, 2, 6)
	if (!door) return null
	const loc = { x: door.x, y: door.y, z: door.z }
	const e = spawnHuntEntity(p.dimension, loc, HT.knocker, "knocker", p.id, "door")
	if (e) {
		e.setDynamicProperty("pntmc:kx", loc.x)
		e.setDynamicProperty("pntmc:ky", loc.y)
		e.setDynamicProperty("pntmc:kz", loc.z)
		e.teleport(loc, { facing: p.location })
		saveKnockerYaw(e, p)
		e.setProperty("pntmc:kn_window", false)
		let handSide = p.location.x - loc.x >= 0 ? 1 : -1
		if (door?.doorBlock) {
			const toDoorX = door.doorBlock.x + 0.5 - loc.x
			const toDoorZ = door.doorBlock.z + 0.5 - loc.z
			const toPlayerX = p.location.x - loc.x
			const toPlayerZ = p.location.z - loc.z
			const len = Math.hypot(toPlayerX, toPlayerZ) || 1
			const rightX = toPlayerZ / len
			const rightZ = -toPlayerX / len
			handSide = toDoorX * rightX + toDoorZ * rightZ >= 0 ? 1 : -1
		}
		const handOff = Math.random() < 0.45 ? 1 : 2
		e.setDynamicProperty("pntmc:hand_off", handOff)
		e.setDynamicProperty("pntmc:hand_side_saved", handSide)
		if (door?.doorBlock) {
			e.setDynamicProperty("pntmc:dx", door.doorBlock.x)
			e.setDynamicProperty("pntmc:dy", door.doorBlock.y)
			e.setDynamicProperty("pntmc:dz", door.doorBlock.z)
		}
	}
	return e
}

function findKnockerHandSpot(dim, doorBlock, player) {
	const dx = doorBlock.x
	const dy = doorBlock.y
	const dz = doorBlock.z
	const cx = dx + 0.5
	const cz = dz + 0.5

	const inX = player.location.x - cx
	const inZ = player.location.z - cz
	let nx = 0
	let nz = 0
	if (Math.abs(inX) >= Math.abs(inZ)) nx = inX >= 0 ? 1 : -1
	else nz = inZ >= 0 ? 1 : -1

	const wAx = -nz
	const wAz = nx

	for (const dist of [1, 2]) {
		for (const oy of [1, 0, 2]) {
			for (const s of [1, -1]) {
				const wx = dx + wAx * s * dist
				const wz = dz + wAz * s * dist
				const wy = dy + oy
				const b = dim.getBlock({ x: wx, y: wy, z: wz })
				const id = b?.typeId ?? ""
				if (b && !isAir(b) && !id.includes("door") && !id.includes("glass")) {
					return {
						x: wx + 0.5 + nx * 0.51,
						y: wy + 0.1,
						z: wz + 0.5 + nz * 0.51,
						side: -s,
						inX: nx,
						inZ: nz
					}
				}
			}
		}
	}
	return { x: cx + nx * 0.55, y: dy + 0.1, z: cz + nz * 0.55, side: 1, inX: nx, inZ: nz }
}

function handWallYaw(inX, inZ) {
	return (Math.atan2(-inX, inZ) * 180) / Math.PI
}

function spawnKnockerHand(dim, loc, slot, side, pid, inX, inZ) {
	const e = dim.spawnEntity("pntmc:knocker_hand", loc)
	setHand(e, slot, side, 0)
	e.setDynamicProperty(TARGET, pid)
	e.setDynamicProperty("pntmc:hand_k", slot * 10 + side)
	e.teleport(loc, { rotation: { x: 0, y: handWallYaw(inX, inZ) } })
	return e
}

function getKnockerHand(knocker) {
	const id = knocker.getDynamicProperty("pntmc:hand_ent")
	if (!id) return null
	const h = world.getEntity(id)
	return h?.isValid ? h : null
}

function despawnKnockerHand(knocker) {
	const h = getKnockerHand(knocker)
	if (h) removeNow(h)
	knocker.setDynamicProperty("pntmc:hand_ent", undefined)
}

function spawnWindowKnocker(dim, p, pid) {
	const win = findWindowWatchSpot(dim, p, 12, [0.65, 0.9, 1.2])
	if (!win) return null
	const ne = spawnHuntEntity(
		dim,
		{ x: win.x, y: win.y, z: win.z },
		HT.kn_w1,
		"knocker",
		pid,
		"window_idle"
	)
	if (ne) {
		setTex(ne, HT.kn_w1)
		ne.setProperty("pntmc:kn_window", true)
		sndAt(ne, SND.win_knock_loop)
	}
	return ne
}

function swapKnockerToWindow(e, p) {
	if (!e?.isValid) return
	if (e.getDynamicProperty("pntmc:swapped")) return
	e.setDynamicProperty("pntmc:swapped", true)
	const dim = e.dimension
	const pid = p.id
	const anchor = knockerAnchor(e)
	clearKnockerSlowness(anchor, dim)
	removeNow(e)
	const tp = players().find((x) => x.id === pid)
	if (tp?.isValid) spawnWindowKnocker(dim, tp, pid)
}

function openDoorAt(e) {
	const dx = e.getDynamicProperty("pntmc:dx")
	if (dx === undefined) return
	const dy = e.getDynamicProperty("pntmc:dy")
	const dz = e.getDynamicProperty("pntmc:dz")
	const dim = e.dimension
	let opened = false
	if (canOpenDoors()) {
		for (const oy of [0, 1, -1]) {
			const b = dim.getBlock({ x: dx, y: dy + oy, z: dz })
			if (b?.typeId?.includes("door") && b.permutation.getState("open_bit") === false) {
				b.setPermutation(b.permutation.withState("open_bit", true))
				opened = true
			}
		}
	}
	if (opened) {
		dim.playSound(SND.door_open, { x: dx + 0.5, y: dy + 0.5, z: dz + 0.5 }, { volume: 1, pitch: 1 })
	} else {
		dim.playSound("pntmc.stalker.break_event_4", { x: dx + 0.5, y: dy + 0.5, z: dz + 0.5 }, { volume: 1, pitch: 1 })
	}
}

function scatterPlayerFromCave(p, fromLoc) {
	if (!p?.isValid) return null
	const dim = p.dimension
	for (let i = 0; i < 20; i++) {
		const dist = 45 + Math.random() * 19
		const ang = Math.random() * Math.PI * 2
		const tx = fromLoc.x + Math.cos(ang) * dist
		const tz = fromLoc.z + Math.sin(ang) * dist
		const g = findGround(dim, tx, fromLoc.y, tz, 16)
		if (!g) continue
		const dest = { x: g.x + 0.5, y: g.y, z: g.z + 0.5 }
		p.teleport(dest)
		return dest
	}
	return null
}

function caveNearScare(e, p) {
	const loc = e.location
	snd(p, SND.pulse_fast)
	snd(p, SND.cave_jumpscare)
	const dest = scatterPlayerFromCave(p, loc)
	if (dest) {
		console.warn(
			`[stalkEnc] cave near scare: player=${p.name} -> x=${dest.x.toFixed(2)} y=${dest.y.toFixed(2)} z=${dest.z.toFixed(2)}`
		)
	} else {
		console.warn(`[stalkEnc] cave near scare: player=${p.name} tp failed`)
	}
	despawn(e)
}

function tickCave(e, p, n) {
	if (e.getDynamicProperty("pntmc:dying")) return
	const spawnT = e.getDynamicProperty(SPAWN) ?? n
	const life = n - spawnT
	const loc = e.location
	const d = Math.hypot(p.location.x - loc.x, p.location.y - loc.y, p.location.z - loc.z)
	if (d < 4) {
		console.warn(`[stalkEnc] cave near: player=${p.name} d=${d.toFixed(2)}`)
		caveNearScare(e, p)
		return
	}
	if (life >= 3600) {
		console.warn(`[stalkEnc] cave despawn: life=${life}`)
		despawn(e)
		return
	}
	if (looks(p, e, 34)) {
		let t = e.getDynamicProperty(TIMER) ?? 0
		if (!t) {
			console.warn(`[stalkEnc] cave seen: player=${p.name}`)
			e.setDynamicProperty(TIMER, n)
		} else if (n - t >= 30) {
			console.warn(`[stalkEnc] cave stare_bye/despawn: player=${p.name} looked_for=${n - t}`)
			emitStalkerEyeContactRetreatEvent(system, p, e, {
				durationTicks: n - t,
				reason: "cave_stare_retreat"
			})
			sndAt(e, SND.win_peek_leave)
			despawn(e)
		}
	} else {
		const t = e.getDynamicProperty(TIMER) ?? 0
		if (t) console.warn(`[stalkEnc] cave lost sight: player=${p.name}`)
		e.setDynamicProperty(TIMER, 0)
	}
}

function tickPeek(e, p, n, plist) {
	if (e.getDynamicProperty("pntmc:dying")) return
	const kind = e.getDynamicProperty(KIND)
	const st = e.getDynamicProperty(STATE) ?? "idle"
	const spawnT = e.getDynamicProperty(SPAWN) ?? n
	const life = n - spawnT
	const loc = e.location
	const d = Math.hypot(p.location.x - loc.x, p.location.y - loc.y, p.location.z - loc.z)
	if (kind === "window") {
		if (st === "gone") return
		if (!horrorRoofed(p.dimension, p.location.x, p.location.y, p.location.z)) {
			removeNow(e)
			return
		}
		if (life % 200 === 6) sndAt(e, SND.win_knock_loop)
		if (looks(p, e, 30)) {
			let t = e.getDynamicProperty(TIMER) ?? 0
			if (!t) {
				e.setDynamicProperty(TIMER, n)
				sndAt(e, SND.win_peek_spotted)
				warn(p, "§4DO NOT LET IT IN...", 80)
			} else if (n - t >= 28) {
				e.setDynamicProperty(STATE, "gone")
				despawn(e)
				return
			}
		} else e.setDynamicProperty(TIMER, 0)
		if (life >= 1200) despawn(e)
	}
}

function tickLittleMine(e, p, n) {
	if (e.getDynamicProperty("pntmc:dying")) return
	freezeLittleMine(e)
}

function tickLittleMineAll() {
	const n = now()
	const plist = players()
	if (!plist.length) return
	const dims = new Set()
	for (const p of plist) {
		if (!p.isValid) continue
		const dim = p.dimension
		if (dims.has(dim.id)) continue
		dims.add(dim.id)
		let littleList
		littleList = dim.getEntities({ type: LITTLE })
		for (const e of littleList) {
			if (!e.isValid) continue
			if (e.getDynamicProperty(KIND) !== "little_mine") continue
			const tp = targetOf(e, plist)
			if (!tp) {
				removeNow(e)
				continue
			}
			tickLittleMine(e, tp, n)
		}
	}
}

function tickHunterEntity(e, p, n) {
	if (e.getDynamicProperty("pntmc:dying")) return
	const kind = e.getDynamicProperty(KIND)
	const st = e.getDynamicProperty(STATE) ?? "idle"
	const spawnT = e.getDynamicProperty(SPAWN) ?? n
	const life = n - spawnT
	const loc = e.location
	const d = Math.hypot(p.location.x - loc.x, p.location.y - loc.y, p.location.z - loc.z)
	if (kind === "hunter") {
		if (st === "idle") {
			if (life >= 1800) {
				despawn(e)
				return
			}

			if (looksHunter(p, e, 16)) {
				e.setDynamicProperty(STATE, "watched")
				e.setDynamicProperty(TIMER, n)
				stopSndNear(p, SND.hunt_music_box, 32)
				sndAt(e, SND.hunt_glance)
				sndNear(p, SND.hunt_tension, 32, 0.85)
			}
			return
		}
		if (st === "watched") {
			const t = e.getDynamicProperty(TIMER) ?? n

			if (n - t >= 40) {
				e.setDynamicProperty(STATE, "screaming")
				e.setDynamicProperty(TIMER, n)
				setTex(e, HT.hunter_run)
				sndNear(p, SND.hunt_run_warn, 32, 1)
				scream(e, SND.hunt_scream)
			}
			return
		}
		if (st === "screaming") {
			const t = e.getDynamicProperty(TIMER) ?? n

			if (n - t >= 20) {
				e.setDynamicProperty(STATE, "chase")
				e.setDynamicProperty(TIMER, n)
				e.setDynamicProperty(PHASE, 0)
				e.setDynamicProperty("pntmc:run_lk", n)
				e.setDynamicProperty("pntmc:late_warn", 0)
				e.setDynamicProperty("pntmc:run_alt", 0)
				e.setDynamicProperty("pntmc:last_x", e.location.x)
				e.setDynamicProperty("pntmc:last_z", e.location.z)
				e.setDynamicProperty("pntmc:stuck_t", 0)
				e.setDynamicProperty("pntmc:brk_cd", 0)
				hunterChaseOn(e)
				sndNear(p, SND.hunt_chase, 32, 0.9)
				sndNear(p, SND.hunt_run_pulse, 32, 1)

				fx(p, "blindness", 100)
				fx(p, "darkness", 28)
				warn(p, "§4§oDO NOT HIDE JUST RUN !!", 60)
			}
			return
		}
		const ct = e.getDynamicProperty(TIMER) ?? n
		if (n - ct >= 600 || d > 60) {
			despawn(e)
			return
		}

		tickHunterBlockBreaking(e, p)
		const runElapsed = n - ct
		if (runElapsed >= 50 && !e.getDynamicProperty("pntmc:late_warn")) {
			e.setDynamicProperty("pntmc:late_warn", 1)
			warn(p, "§4§oRUN BEFORE IT'S TOO LATE!", 60)
		}
		if (runElapsed < 300) {
			const lk = e.getDynamicProperty("pntmc:run_lk") ?? ct
			const wt = n - lk
			let kc = e.getDynamicProperty(PHASE) ?? 0
			const delay = kc < 3 ? 20 : Math.max(4, 14 - (kc - 3))
			if (wt >= delay) {
				kc++
				e.setDynamicProperty(PHASE, kc)
				e.setDynamicProperty("pntmc:run_lk", n)
				sndNear(p, SND.hunt_run_pulse, 32, 1)
				if (runElapsed >= 50) {
					const alt = e.getDynamicProperty("pntmc:run_alt") ?? 0
					warn(p, alt ? "§mRUN !" : "§4RUN !", 5)
					e.setDynamicProperty("pntmc:run_alt", alt ? 0 : 1)
				}
			}
		}
		fx(p, "darkness", 28)
		return
	}
	if (kind === "knocker") return
}

function tickKnocker(e, p, n) {
	if (e.getDynamicProperty("pntmc:dying")) return
	const kind = e.getDynamicProperty(KIND)
	if (kind !== "knocker") return
	const st = e.getDynamicProperty(STATE) ?? "door"
	const loc = e.location
	const anchor = knockerAnchor(e)
	const pt = n - (e.getDynamicProperty(TIMER) ?? n)
	if (st === "door") {
		setTex(e, HT.knocker)
		freezeKnocker(e, anchor, p.location)
		let saw = e.getDynamicProperty("pntmc:saw") ?? 0
		if (looksFov(p, e, 45) && !saw) {
			saw = n
			e.setDynamicProperty("pntmc:saw", n)
			saveKnockerYaw(e, p)
			sndAt(e, SND.knock_spotted)
			for (const x of players()) {
				if (Math.hypot(x.location.x - anchor.x, x.location.z - anchor.z) <= 32) fx(x, "slowness", 50, 7)
			}
		}
		if (saw) {
			const elapsed = n - saw
			if (!e.getDynamicProperty("pntmc:swapped")) {
				for (const x of players()) {
					if (Math.hypot(x.location.x - anchor.x, x.location.z - anchor.z) <= 32) fx(x, "slowness", 50, 7)
				}
			}

			if (elapsed >= 100 && elapsed < 230) {
				if (!e.getDynamicProperty("pntmc:dropen")) {
					e.setDynamicProperty("pntmc:dropen", true)
					openDoorAt(e)
				}
				const dx = e.getDynamicProperty("pntmc:dx")
				let hand = getKnockerHand(e)
				if (!hand && dx !== undefined) {
					const spot = findKnockerHandSpot(
						e.dimension,
						{ x: dx, y: e.getDynamicProperty("pntmc:dy"), z: e.getDynamicProperty("pntmc:dz") },
						p
					)

					hand = spawnKnockerHand(e.dimension, spot, 1, spot.side, p.id, spot.inX, spot.inZ)
					if (hand) {
						e.setDynamicProperty("pntmc:hand_ent", hand.id)
						e.setDynamicProperty("pntmc:hand_side_v", spot.side)
					}
				}
				if (hand) {
					const slot = elapsed >= 165 ? 2 : 1
					const side = e.getDynamicProperty("pntmc:hand_side_v") ?? 1
					const key = slot * 10 + side
					if (hand.getDynamicProperty("pntmc:hand_k") !== key) {
						hand.setDynamicProperty("pntmc:hand_k", key)
						setHand(hand, slot, side, 0)
					}
				}
			}
			if (elapsed >= 230) {
				swapKnockerToWindow(e, p)
			}
			return
		}
		if (pt > 0 && pt % 44 === 0) knockWithSpotted(e)
		if (pt >= 500) despawn(e)
		return
	}
	if (st === "window_idle") {
		setTex(e, HT.kn_w1)
		if (looks(p, e, 36)) {
			e.setDynamicProperty(STATE, "window_knocks")
			e.setDynamicProperty(TIMER, n)
			e.setDynamicProperty(PHASE, 0)
			e.setDynamicProperty("pntmc:lk", n)
			setTex(e, HT.kn_w2)
			sndAt(e, SND.knock_smash)
		}
		if (pt > 200) despawn(e)
		return
	}
	if (st === "window_knocks") {
		const lk = e.getDynamicProperty("pntmc:lk") ?? n
		const wt = n - lk
		let kc = e.getDynamicProperty(PHASE) ?? 0
		const delay = kc < 3 ? 20 : Math.max(4, 14 - (kc - 3))

		const hit = Math.max(1, Math.min(4, Math.floor(delay / 2)))
		setTex(e, wt < hit ? HT.kn_w2 : HT.kn_w1)
		if (kc < 18 && wt >= delay) {
			kc++
			e.setDynamicProperty(PHASE, kc)
			e.setDynamicProperty("pntmc:lk", n)
			setTex(e, HT.kn_w2)
			sndAt(e, SND.knock_smash)
		}
		if (kc >= 18 && wt >= 8) {
			const brk = getStalkerConfig()
			if (brk.blockBreakEnabled && brk.knockerBreakBlocks) breakKnockerWindowArea(e.dimension, loc.x, loc.y, loc.z)
			scream(e, SND.knock_scream)
			sndAt(e, SND.knock_glass_scare)
			fx(p, "blindness", 160)
			p.runCommand("camerashake add @s 0.5 1.5 positional")
			despawn(e)
		}
	}
}

function tickKnockerAll() {
	const n = now()
	const plist = players()
	if (!plist.length) return
	const dims = new Set()
	for (const p of plist) {
		if (!p.isValid) continue
		const dim = p.dimension
		if (dims.has(dim.id)) continue
		dims.add(dim.id)
		let huntList
		huntList = dim.getEntities({ type: HUNT })
		for (const e of huntList) {
			if (!e.isValid || e.getDynamicProperty(KIND) !== "knocker") continue
			const tp = targetOf(e, plist)
			if (!tp) {
				despawn(e)
				continue
			}
			tickKnocker(e, tp, n)
		}
	}
}

function tickAll() {
	const n = now()
	const plist = players()
	if (!plist.length) return
	const dims = new Set()
	for (const p of plist) {
		if (!p.isValid) continue
		const dim = p.dimension
		if (dims.has(dim.id)) continue
		dims.add(dim.id)
		let peekList, huntList, littleList, caveList, handPeekList, holePeekList
		peekList = dim.getEntities({ type: PEEK })
		huntList = dim.getEntities({ type: HUNT })
		littleList = dim.getEntities({ type: LITTLE })
		caveList = dim.getEntities({ type: CAVE })
		handPeekList = dim.getEntities({ type: HAND_PEEK })
		holePeekList = dim.getEntities({ type: HOLE_PEEK })
		for (const e of holePeekList) {
			if (!e.isValid) continue
			const p = targetOf(e, plist)
			if (!p) {
				despawn(e)
				continue
			}
			tickHolePeek(e, p, n)
		}
		for (const e of handPeekList) {
			if (!e.isValid) continue
			const p = targetOf(e, plist)
			if (!p) {
				despawn(e)
				continue
			}
			tickHandPeek(e, p, n)
		}
		for (const e of caveList) {
			if (!e.isValid) continue
			const p = targetOf(e, plist)
			if (!p) {
				despawn(e)
				continue
			}
			tickCave(e, p, n)
		}
		for (const e of littleList) {
			if (!e.isValid) continue
			if (e.getDynamicProperty(KIND) === "little_mine") continue
			despawn(e)
		}
		for (const e of peekList) {
			if (!e.isValid) continue
			const p = targetOf(e, plist)
			if (!p) {
				despawn(e)
				continue
			}
			tickPeek(e, p, n, plist)
		}
		for (const e of huntList) {
			if (!e.isValid) continue
			if (e.getDynamicProperty(KIND) === "knocker") continue
			const p = targetOf(e, plist)
			if (!p) {
				despawn(e)
				continue
			}
			tickHunterEntity(e, p, n)
		}
	}
}

function encCount() {
	let c = holeSearching ? 1 : 0
	const dims = new Set()
	for (const p of players()) {
		if (dims.has(p.dimension.id)) continue
		dims.add(p.dimension.id)
		c += p.dimension.getEntities({ type: PEEK }).length
		c += p.dimension.getEntities({ type: LITTLE }).length
		c += p.dimension.getEntities({ type: CAVE }).length
		c += p.dimension.getEntities({ type: HUNT }).length
		c += p.dimension.getEntities({ type: HAND_PEEK }).length
		c += p.dimension.getEntities({ type: HOLE_PEEK }).length
		c += p.dimension.getEntities({ type: "pntmc:hole_stalker2" }).length
	}
	return c
}

function scheduleNext(n, extra = 0) {
	const min = encGapMinTicks()
	const max = Math.max(min + 1, encGapMaxTicks())
	nextSpawnAt = n + extra + min + Math.floor(Math.random() * (max - min))
}

function encPick(rows) {
	let total = 0
	for (const row of rows) total += row[1]
	let roll = Math.random() * total
	for (const row of rows) {
		roll -= row[1]
		if (roll <= 0) return row[0]
	}
	return rows[rows.length - 1][0]
}

function schedRoll() {
	const cfg = getStalkerConfig()
	if (!cfg.caveEnabled && !cfg.peekWindowEnabled && !cfg.handEnabled && !cfg.holePeekEnabled && !cfg.hunterEnabled && !cfg.knockerEnabled) return
	const n = now()
	if (encCount() > 0) {
		if (nextSpawnAt < n) nextSpawnAt = n + encGapMinTicks()
		return
	}
	if (nextSpawnAt === 0) {
		scheduleNext(n)
		return
	}
	if (n < nextSpawnAt) return
	const plist = players().filter((p) => p.isValid && isOverworld(p.dimension))
	if (!plist.length) {
		scheduleNext(n)
		return
	}
	const p = plist[Math.floor(Math.random() * plist.length)]
	let tod = 0
	try { tod = world.getTimeOfDay() } catch {}
	let day = 0
	try { day = world.getDay() } catch {}
	if (!globalEncounterLifecycle.canStartEncounter({ player: p, dimension: p.dimension, timeOfDay: tod, day, type: "enc" }).allowed) {
		scheduleNext(n)
		return
	}
	scheduleNext(n)
	queueGlobalEvent("enc", () => {
		const dark = isDarkCave(p)
		const peek = []
		if (dark) {
			if (cfg.caveEnabled) peek.push(["cave", TUNING.cavePeekCave])
			if (cfg.holePeekEnabled) peek.push(["hole", 1 - TUNING.cavePeekCave])
		} else {
			if (cfg.peekWindowEnabled) peek.push(["window", 0.47])
			if (cfg.holePeekEnabled) peek.push(["hole", 0.26])
			if (cfg.handEnabled) peek.push(["hand", 0.27])
		}
		const hunt = []
		if (cfg.hunterEnabled) hunt.push(["hunter", 0.5])
		if (cfg.knockerEnabled) hunt.push(["knocker", 0.5])
		const branches = []
		if (peek.length) branches.push(["peek", 0.65])
		if (hunt.length) branches.push(["hunt", 0.35])
		if (!branches.length) return
		const branch = encPick(branches)
		const choice = encPick(branch === "peek" ? peek : hunt)
		let e = null
		if (choice === "cave") e = spawnCave(p)
		else if (choice === "hole") e = spawnHolePeek(p)
		else if (choice === "window") e = spawnWindowPeek(p)
		else if (choice === "hand") e = spawnHandPeek(p)
		else if (choice === "hunter") e = spawnHunter(p)
		else e = spawnKnocker(p)
		if (!e) nextSpawnAt = n + SCHED * 2
	})
}

function clearEnc() {
	const dims = new Set()
	for (const p of players()) {
		if (dims.has(p.dimension.id)) continue
		dims.add(p.dimension.id)
		for (const id of [PEEK, LITTLE, CAVE, HUNT, "pntmc:knocker_hand", HAND_PEEK, HOLE_PEEK, "pntmc:hole_stalker2"]) {
			for (const e of p.dimension.getEntities({ type: id })) removeNow(e)
		}
	}
}

function registerHunterKillStopSound() {
	world.afterEvents.entityDie.subscribe((ev) => {
		const dead = ev.deadEntity
		if (!(dead instanceof Player)) return
		const src = ev.damageSource?.damagingEntity
		if (!src?.isValid || src.typeId !== HUNT) return
		if (src.getDynamicProperty(KIND) !== "hunter") return
		const hunter = src
		dead.runCommand("stopsound @s")
		system.run(() => {
			if (dead.isValid) dead.runCommand("stopsound @s")
			despawn(hunter)
		})
	})
}

export function registerStalkEncounters() {
	registerHunterKillStopSound()
	system.runInterval(tickAll, TICK)
	system.runInterval(tickKnockerAll, KNOCKER_TICK)
	system.runInterval(tickLittleMineAll, LITTLE_MINE_TICK)
	system.runInterval(schedRoll, SCHED)
	registerMineLittleEvents()
}

export const STALKER_ID = "pntmc:stalker"

const CHASE_TARGET_PROP = "pntmc:chase_target"
const SPAWN_TICK_PROP = "pntmc:spawn_tick"
const TP_TIMER_PROP = "pntmc:tp_timer"
const TREE_PEEK_STARE_PROP = "pntmc:tree_peek_stare"
const COVER_SEARCH_TICKS = 600
const TREE_PEEK_MAX_LIFE = 600
const TREE_PEEK_HEIGHT = 2.5
const BREAK_RANDOM_SOUNDS = [
	"pntmc.stalker.break_event_1",
	"pntmc.stalker.break_event_2",
	"pntmc.stalker.runongrass",
	"pntmc.stalker.stingbreak4"
]
const aliveStalkerIds = new Set()
const RELOAD_DESPAWN_IDS = new Set([
	"pntmc:stalker",
	"pntmc:stalker_door",
	"pntmc:tree_peek",
	"pntmc:horror_woman",
	"pntmc:shadow_stalker",
	"pntmc:only_head",
	"pntmc:evil_stalker",
	"pntmc:underbed_stalker",
	"pntmc:hole_stalker2"
])
const spawnedThisSession = new Set()
const reloadCleared = new Set()
const SCHEDULER_TICKS = 40
const ENTITY_TICKS = 15
const DOOR_VIEW_CHECK_TICKS = 25
let behindHold = false
let behindHoldId = ""
let behindLookLoop = 0
let treeRetreatLoop = 0
let serverStartTick = -1
let lastStalkTick = Number.MIN_SAFE_INTEGER
let spawnedStalkId = null
let stalkActive = false
let lastBehindScareTick = Number.MIN_SAFE_INTEGER
let lastChaseTick = Number.MIN_SAFE_INTEGER
let chaseEntityId = null
let lastBreakEventTick = Number.MIN_SAFE_INTEGER
let coverPending = null
let horrorActive = false
let nextBreakTicks = 0
let nextBehindTicks = 0
let nextChaseTicks = 0
let nextStalkRollTicks = 0
const GLOBAL_EVENT_GAP = 1000
const GLOBAL_EVENT_QUEUE_MAX = 2
let globalEventQueue = []
let globalEventCooldownUntil = 0
let globalEventRunnerBusy = false
let globalEventWasRunning = false

function isGlobalEventRunning() {
	if (globalEncounterLifecycle.isAnyEncounterActive()) return true
	if (globalEventRunnerBusy) return true
	if (encCount() > 0) return true
	if (coverPending) return true
	if (horrorActive) return true
	if (waterHeadBusy) return true
	if (stalkActive) return true
	if (behindHold) return true
	if (aliveStalkerIds.size > 0) return true
	if (active.size > 0) return true
	if (iceIds.size > 0) return true
	if (ubSeq.size > 0) return true
	return false
}

function runGlobalEventNow(label, run, targetPlayer) {
	const now = nowTick()
	let tod = 0
	try { tod = world.getTimeOfDay() } catch {}
	let day = 0
	try { day = world.getDay() } catch {}
	if (!globalEncounterLifecycle.startEncounter(label, targetPlayer, now, tod, day)) {
		return
	}
	globalEventRunnerBusy = true
	try {
		run()
	} finally {
		globalEventRunnerBusy = false
	}
	if (!isGlobalEventRunning()) {
		globalEventCooldownUntil = now + GLOBAL_EVENT_GAP
		globalEncounterLifecycle.endEncounter(label, "completed")
	}
}

function queueGlobalEvent(label, run, targetPlayer) {
	const now = nowTick()
	let tod = 0
	try { tod = world.getTimeOfDay() } catch {}
	let day = 0
	try { day = world.getDay() } catch {}
	const check = globalEncounterLifecycle.canStartEncounter({
		player: targetPlayer,
		dimension: targetPlayer?.dimension,
		timeOfDay: tod,
		day,
		type: label
	})
	if (!check.allowed) {
		return false
	}
	if (!isGlobalEventRunning() && now >= globalEventCooldownUntil && globalEventQueue.length === 0) {
		runGlobalEventNow(label, run, targetPlayer)
		return true
	}
	if (globalEventQueue.length >= GLOBAL_EVENT_QUEUE_MAX) {
		console.warn(`[globalEvent] queue full — dropped: ${label}`)
		return false
	}
	globalEventQueue.push({ label, run, target: targetPlayer })
	return true
}

function tickGlobalEventCoordinator() {
	let tod = 0
	try { tod = world.getTimeOfDay() } catch {}
	let day = 0
	try { day = world.getDay() } catch {}
	globalEncounterLifecycle.syncTimeOfDay(tod, day)

	const running = isGlobalEventRunning()
	const now = nowTick()
	if (globalEventWasRunning && !running) {
		globalEventCooldownUntil = now + GLOBAL_EVENT_GAP
		if (globalEncounterLifecycle.activeEncounter) {
			globalEncounterLifecycle.endEncounter(globalEncounterLifecycle.activeEncounter.type, "completed")
		}
	}
	globalEventWasRunning = running
	if (running) return
	if (now < globalEventCooldownUntil) return
	if (!globalEventQueue.length) return
	const item = globalEventQueue.shift()
	if (item) {
		const check = globalEncounterLifecycle.canStartEncounter({
			player: item.target,
			dimension: item.target?.dimension,
			timeOfDay: tod,
			day,
			type: item.label
		})
		if (check.allowed) {
			runGlobalEventNow(item.label, item.run, item.target)
		}
	}
}

function nowTick() {
	return system.currentTick
}

function trackStalker(entity) {
	if (!entity?.isValid) return
	entity.addTag("pntmc_stalker_live")
	aliveStalkerIds.add(entity.id)
}

function untrackStalker(entity) {
	if (!entity) return
	aliveStalkerIds.delete(entity.id)
}

function despawnStalker(entity) {
	if (!entity?.isValid) return
	untrackStalker(entity)
	entity.triggerEvent("pntmc:despawn")
}

function despawnReloadLeftover(entity) {
	if (!entity?.isValid || spawnedThisSession.has(entity.id) || reloadCleared.has(entity.id)) return false
	reloadCleared.add(entity.id)
	if (entity.typeId === "pntmc:only_head") entity.removeTag("pntmc_waterhead")
	if (entity.typeId === "pntmc:evil_stalker") {
		for (const player of world.getPlayers().filter(isGameplayPlayer)) {
			if (!player.isValid) continue
			player.removeEffect("slowness")
			player.removeEffect("blindness")
			player.removeEffect("mining_fatigue")
		}
	}
	if (entity.typeId === "pntmc:stalker" || entity.typeId === STALKER_DOOR_ID || entity.typeId === "pntmc:tree_peek") {
		despawnStalker(entity)
	} else entity.triggerEvent("pntmc:despawn")
	return true
}

function sweepReloadLeftovers() {
	let n = 0
	for (const name of ["overworld", "nether", "the_end"]) {
		const dim = world.getDimension(name)
		for (const typeId of RELOAD_DESPAWN_IDS) {
			for (const entity of dim.getEntities({ type: typeId })) {
				if (despawnReloadLeftover(entity)) n++
			}
		}
	}
	if (n) console.warn(`[reload] removed ${n} leftover event entities`)
}

function setupStalkerProps(entity, mode, imageIndex, chaseTargetId = "", extras = {}) {
	if (entity.typeId !== STALKER_DOOR_ID) {
		entity.setProperty("pntmc:mode", mode)
	}
	if (entity.typeId !== STALKER_DOOR_ID) {
		entity.setProperty("pntmc:image_index", imageIndex)
		entity.setProperty("pntmc:corner_geo", extras.cornerGeo === true)
		entity.setProperty("pntmc:scale_tier", extras.scaleTier ?? 0)
		if (extras.windowStalk === true) {
			entity.setProperty("pntmc:window_stalk", true)
			entity.setProperty(
				"pntmc:window_scale_x10",
				extras.windowScaleX10 ?? pickWindowEventScaleX10()
			)
		}
	}
	entity.setDynamicProperty(SPAWN_TICK_PROP, nowTick())
	entity.setDynamicProperty(TP_TIMER_PROP, 0)
	entity.setDynamicProperty(CHASE_TARGET_PROP, chaseTargetId)
}

function spawnStalkerAt(dim, loc, yaw, mode, imageIndex, chaseTargetId = "", extras = {}) {
	const spawnLoc = { x: loc.x, y: loc.y + STALKER_SPAWN_Y_OFFSET, z: loc.z }
	let entity
	entity = dim.spawnEntity(STALKER_ID, spawnLoc)
	trackStalker(entity)
	setupStalkerProps(entity, mode, imageIndex, chaseTargetId, extras)
	entity.teleport(spawnLoc, { dimension: dim, rotation: { x: 0, y: yaw } })
	return entity
}

function spawnDoorStalkerAt(dim, loc, yaw) {
	const spawnLoc = { x: loc.x, y: loc.y + STALKER_SPAWN_Y_OFFSET, z: loc.z }
	let entity
	entity = dim.spawnEntity(STALKER_DOOR_ID, spawnLoc)
	trackStalker(entity)
	setupStalkerProps(entity, "stalk", 3)
	entity.teleport(spawnLoc, { dimension: dim, rotation: { x: 0, y: yaw } })
	return entity
}

function getPlayerById(id) {
	if (!id) return null
	for (const p of world.getPlayers().filter(isGameplayPlayer)) {
		if (p.id === id) return p
	}
	return null
}

function isPlayerAlive(player) {
	if (!(player instanceof Player) || !player.isValid) return false
	const health = player.getComponent("minecraft:health")
	if (health) return health.currentValue > 0
	return true
}

function despawnChaseForTargetId(targetId) {
	if (!targetId) return
	for (const dimId of ["overworld", "nether", "the_end"]) {
		let dim
		dim = world.getDimension(dimId)
		let entities
		entities = dim.getEntities({ type: STALKER_ID, tags: ["pntmc_stalker_live"] })
		for (const entity of entities) {
			if (!entity.isValid) continue
			let mode = "stalk"
			mode = entity.getProperty("pntmc:mode") ?? "stalk"
			if (mode !== "chase") continue
			const chaseTarget = entity.getDynamicProperty(CHASE_TARGET_PROP)
			if (chaseTarget !== targetId) continue
			despawnStalker(entity)
			if (chaseEntityId === entity.id) {
				chaseEntityId = null
				lastChaseTick = nowTick()
			}
		}
	}
}

export function triggerDistantStalk(player) {
	const c = getStalkerConfig()
	return spawnStalk(player, c.distantStalkDistance, {
		minPlayerDist: c.distantMinPlayerDistance ?? 22,
		repelNear: true
	})
}

export function triggerCloseStalk(player) {
	return spawnStalk(player, getStalkerConfig().closeStalkDistance, { repelNear: true })
}

export function triggerWindowStalk(player) {
	if (!(player instanceof Player) || !player.isValid) {
		return { ok: false, message: "Invalid player." }
	}
	const placement = findWindowWatchSpot(
		player.dimension,
		player,
		getStalkerConfig().closeStalkDistance + 4
	)
	if (!placement) {
		const msg =
			"No window spot: stand inside near glass/fence (within ~close range)."
		console.warn(`[stalker window] ${msg}`)
		return { ok: false, message: msg }
	}
	const entity = spawnStalkerAt(
		player.dimension,
		{ x: placement.x, y: placement.y, z: placement.z },
		placement.yaw,
		"stalk",
		placement.imageIndex ?? pickWindowStalkImageIndex(),
		"",
		{ windowStalk: true, windowScaleX10: pickWindowEventScaleX10() }
	)
	if (!entity) {
		return { ok: false, message: "Spawn failed." }
	}
	applyStalkSpawnMeta(entity, placement)
	return { ok: true, message: "Window stalk spawned at glass.", id: entity.id }
}

export function triggerCoverStalk(player) {
	if (!(player instanceof Player) || !player.isValid) {
		return { ok: false, message: "Invalid player." }
	}
	return startCoverPending(player)
}

function startCoverPending(player, debug = false) {
	if (coverPending || stalkActive) {
		const msg = "Cover event already active or another stalk is running."
		console.warn(`[stalker cover] ${msg}`)
		return { ok: false, message: msg }
	}
	coverPending = {
		playerId: player.id,
		deadline: nowTick() + COVER_SEARCH_TICKS,
		debug: !!debug
	}
	stalkActive = true
	spawnedStalkId = "cover_pending"
	console.warn(`[stalker cover] pending 30s: player=${player.name}`)
	return { ok: true, message: "Cover event started — searching real tree for 30s." }
}

function clearCoverPending(reason) {
	if (coverPending) console.warn(`[stalker cover] end pending: ${reason}`)
	coverPending = null
	if (spawnedStalkId === "cover_pending") {
		spawnedStalkId = null
		stalkActive = false
		lastStalkTick = nowTick()
	}
}

function spawnTreePeekAt(player, spot, debug = false) {
	const dim = player.dimension
	const spawnLoc = { x: spot.x, y: spot.y + STALKER_SPAWN_Y_OFFSET, z: spot.z }
	let entity
	entity = dim.spawnEntity("pntmc:tree_peek", spawnLoc)
	const variant = randomInt(0, 3)
	entity.setProperty("pntmc:variant", variant)
	entity.teleport(spawnLoc, {
		dimension: dim,
		rotation: { x: 0, y: spot.yaw ?? yawToward(spot.x, spot.z, player.location.x, player.location.z) }
	})
	entity.setDynamicProperty(SPAWN_TICK_PROP, nowTick())
	entity.setDynamicProperty(TREE_PEEK_STARE_PROP, 0)
	entity.setDynamicProperty("pntmc:tree_x", spot.treeX)
	entity.setDynamicProperty("pntmc:tree_y", spot.treeY)
	entity.setDynamicProperty("pntmc:tree_z", spot.treeZ)
	entity.setDynamicProperty(CHASE_TARGET_PROP, player.id)
	if (debug) entity.setDynamicProperty("pntmc:debug", true)
	trackStalker(entity)
	playTreePeekSoundAt(dim, "pntmc.stalker.loud_bone_crack", spawnLoc)
	const eid = entity.id
	system.runTimeout(() => {
		let e
		e = world.getEntity(eid)
		if (!e?.isValid) return
		playTreePeekSoundAt(e.dimension, "pntmc.stalker.iknowyourhere", e.location)
	}, 30)
	console.warn(
		`[stalker cover] tree=${spot.treeX},${spot.treeY},${spot.treeZ} spawn x=${spot.x.toFixed(1)} y=${spot.y.toFixed(1)} z=${spot.z.toFixed(1)}`
	)
	return entity
}

function playTreePeekSoundAt(dim, soundId, loc) {
	if (!dim || !soundId || !loc) return
	dim.playSound(soundId, { x: loc.x, y: loc.y, z: loc.z }, { volume: 3, pitch: 1 })
	console.warn(`[stalker cover] playAt ${soundId} x=${loc.x.toFixed(1)} y=${loc.y.toFixed(1)} z=${loc.z.toFixed(1)}`)
}

function tickCoverPending() {
	tickTreePeekAll()
	if (!coverPending) return
	const n = nowTick()
	if (n >= coverPending.deadline) {
		clearCoverPending("timeout 30s")
		return
	}
	const player = getPlayerById(coverPending.playerId)
	if (!player?.isValid) {
		clearCoverPending("player gone")
		return
	}
	const spot = findTreePeekSpot(player)
	if (!spot) return
	const isDebug = coverPending.debug === true
	const entity = spawnTreePeekAt(player, spot, isDebug)
	if (!entity) return
	coverPending = null
	spawnedStalkId = entity.id
	stalkActive = true
}

function tickTreePeekEntity(entity, playersInDim, stepTicks = 5) {
	if (entity.getDynamicProperty("pntmc:tree_out") === 1) return
	const spawnTick = entity.getDynamicProperty(SPAWN_TICK_PROP) ?? nowTick()
	const life = nowTick() - spawnTick
	if (life >= TREE_PEEK_MAX_LIFE) {
		despawnStalker(entity)
		clearActiveStalkIf(entity)
		return
	}
	const treeX = entity.getDynamicProperty("pntmc:tree_x")
	const treeY = entity.getDynamicProperty("pntmc:tree_y")
	const treeZ = entity.getDynamicProperty("pntmc:tree_z")
	let target = null
	const tid = entity.getDynamicProperty(CHASE_TARGET_PROP)
	if (typeof tid === "string") {
		target = playersInDim.find((p) => p.id === tid && p.isValid) ?? null
	}
	if (!target) {
		let best = Infinity
		for (const p of playersInDim) {
			if (!p?.isValid) continue
			const d = Math.hypot(p.location.x - entity.location.x, p.location.z - entity.location.z)
			if (d < best) {
				best = d
				target = p
			}
		}
	}
	if (!target) {
		despawnStalker(entity)
		clearActiveStalkIf(entity)
		return
	}

	if (treeX !== undefined && treeY !== undefined && treeZ !== undefined) {
		const spot = findTreePeekSpotAtTree(target, treeX, treeY, treeZ)
		if (spot) {
			entity.teleport(
				{ x: spot.x, y: spot.y + STALKER_SPAWN_Y_OFFSET, z: spot.z },
				{ rotation: { x: 0, y: spot.yaw } }
			)
		}
	}

	let stare = entity.getDynamicProperty(TREE_PEEK_STARE_PROP) ?? 0
	const looking = isInPlayerView(target, entity.location, TREE_PEEK_HEIGHT, 28, entity.dimension)
	if (looking) {
		stare += stepTicks
		if (stare >= TUNING.treeStareTicks) {
			console.warn(`[stalker cover] stare retreat`)
			startTreeRetreat(entity, target, stare)
			return
		}
	} else {
		stare = 0
	}
	entity.setDynamicProperty(TREE_PEEK_STARE_PROP, stare)
}

function startTreeRetreat(entity, target = null, stareTicks = TUNING.treeStareTicks) {
	if (!entity?.isValid || entity.getDynamicProperty("pntmc:tree_out") === 1) return
	entity.setDynamicProperty("pntmc:tree_out", 1)
	entity.setDynamicProperty("pntmc:tree_from_x", entity.location.x)
	entity.setDynamicProperty("pntmc:tree_from_y", entity.location.y)
	entity.setDynamicProperty("pntmc:tree_from_z", entity.location.z)
	entity.setDynamicProperty("pntmc:tree_step", 0)

	const playerTarget = target ?? (entity.getDynamicProperty(CHASE_TARGET_PROP) ? getPlayerById(entity.getDynamicProperty(CHASE_TARGET_PROP)) : null)
	if (playerTarget?.isValid) {
		emitStalkerEyeContactRetreatEvent(system, playerTarget, entity, {
			durationTicks: stareTicks,
			reason: "tree_stare_retreat"
		})
	}

	ensureTreeRetreatLoop()
}

function ensureTreeRetreatLoop() {
	if (treeRetreatLoop) return
	treeRetreatLoop = system.runInterval(() => {
		let any = false
		for (const id of [...aliveStalkerIds]) {
			const e = world.getEntity(id)
			if (!e?.isValid || e.typeId !== "pntmc:tree_peek") continue
			if (e.getDynamicProperty("pntmc:tree_out") !== 1) continue
			const tid = e.getDynamicProperty(CHASE_TARGET_PROP)
			const target = typeof tid === "string" ? getPlayerById(tid) : null
			if (!target?.isValid || target.dimension !== e.dimension || !isPlayerAlive(target)) {
				despawnStalker(e)
				clearActiveStalkIf(e)
				continue
			}
			any = true
			let step = e.getDynamicProperty("pntmc:tree_step") ?? 0
			step += 1
			const fx = e.getDynamicProperty("pntmc:tree_from_x")
			const fy = e.getDynamicProperty("pntmc:tree_from_y")
			const fz = e.getDynamicProperty("pntmc:tree_from_z")
			const t = Math.min(1, step / TUNING.treeRetreatSteps)
			const px = target.location.x
			const pz = target.location.z
			let ax = fx - px
			let az = fz - pz
			const alen = Math.hypot(ax, az) || 1
			ax /= alen
			az /= alen
			if (typeof fx === "number") {
				e.teleport({
					x: fx + ax * TUNING.treeRetreatBlocks * t,
					y: fy,
					z: fz + az * TUNING.treeRetreatBlocks * t
				})
			}
			e.setDynamicProperty("pntmc:tree_step", step)
			if (step >= TUNING.treeRetreatSteps) {
				despawnStalker(e)
				clearActiveStalkIf(e)
			}
		}
		if (!any) {
			system.clearRun(treeRetreatLoop)
			treeRetreatLoop = 0
		}
	}, 2)
}

function tickTreePeekAll() {
	if (aliveStalkerIds.size === 0) return
	const players = world.getPlayers().filter(isGameplayPlayer).filter((p) => p.isValid)
	if (!players.length) return
		const byDim = new Map()
	for (const p of players) {
		if (!byDim.has(p.dimension.id)) byDim.set(p.dimension.id, [])
		byDim.get(p.dimension.id).push(p)
	}
	for (const id of [...aliveStalkerIds]) {
		let entity
		entity = world.getEntity(id)
		if (!entity?.isValid || entity.typeId !== "pntmc:tree_peek") continue
		tickTreePeekEntity(entity, byDim.get(entity.dimension.id) ?? [], 5)
	}
}

export function triggerCornerStalk(player) {
	if (!(player instanceof Player) || !player.isValid) {
		return { ok: false, message: "Invalid player." }
	}
	const id = spawnStalk(player, getStalkerConfig().closeStalkDistance, { style: "corner" })
	if (!id) {
		const msg = "No corner spot: stand near wall corners."
		console.warn(`[stalker corner] ${msg}`)
		return { ok: false, message: msg }
	}
	return { ok: true, message: "Corner stalk spawned.", id }
}

export function triggerDoorWatchStalk(player) {
	if (!(player instanceof Player) || !player.isValid) {
		return { ok: false, message: "Invalid player." }
	}
	const placement = findDoorWatchSpot(player.dimension, player, 2, 16)
	if (!placement) {
		const msg =
			"No spot: stand inside near a closed door (within ~16b). Command: /pntmc:stalkerdebug door"
		console.warn(`[stalker door] ${msg}`)
		return { ok: false, message: msg }
	}
	const entity = spawnDoorStalkerAt(
		player.dimension,
		{ x: placement.x, y: placement.y, z: placement.z },
		placement.yaw
	)
	if (!entity) {
		const msg = "Spawn failed (check BP entity pntmc:stalker_door)."
		console.warn(`[stalker door] ${msg}`)
		return { ok: false, message: msg }
	}
	applyStalkSpawnMeta(entity, placement)
	playDoorKnock(player)
	return { ok: true, message: "Door stalk spawned — listen for knock.", id: entity.id }
}

function spawnStalk(player, distance, options = {}) {
	if (!(player instanceof Player) || !player.isValid) return null
	const dim = player.dimension
	let placement = options.style
		? findStalkPlacementForStyle(player, distance, options.style, options)
		: findStalkPlacement(player, distance, options)
	if (!placement && options.style) {
		console.warn(`[stalker] no ${options.style} placement found`)
		return null
	}
	if (!placement && options.minPlayerDist != null) {
		placement = findStalkPlacement(player, distance, {
			...options,
			attempts: 75
		})
	}
	if (placement?.style === "window" && !placement.windowBlock) {
		const windowSpot = findWindowWatchSpot(
			dim,
			player,
			Math.min(distance * 1.15, 22)
		)
		if (windowSpot) placement = windowSpot
	}
	let spawnX
	let spawnY
	let spawnZ
	let yaw
	let imageIndex
	if (placement) {
		spawnX = placement.x
		spawnY = placement.y
		spawnZ = placement.z
		yaw = placement.yaw
		imageIndex = placement.imageIndex
	} else {
		const minRing =
			options.minPlayerDist ?? Math.max(5, distance * 0.45)
		const ringDist =
			options.minPlayerDist != null
				? minRing + Math.random() * (distance * 1.1 - minRing)
				: distance
		const ring = spawnRingPos(player, ringDist)
		const ground = findGround(dim, ring.x, ring.y, ring.z)
		if (!ground) {

			return null
		}
		spawnY = ground.y
		spawnX = ground.x + 0.5
		spawnZ = ground.z + 0.5
		yaw = Math.random() * 360
		imageIndex = pickPreferredImageIndex("ring")
	}
	let entity
	if (placement?.useDoorEntity) {
		entity = spawnDoorStalkerAt(
			dim,
			{ x: spawnX, y: spawnY, z: spawnZ },
			yaw
		)
		if (entity) {
			applyStalkSpawnMeta(entity, placement)
			playDoorKnock(player)
		}
	} else {
		entity = spawnStalkerAt(
			dim,
			{ x: spawnX, y: spawnY, z: spawnZ },
			yaw,
			"stalk",
			imageIndex,
			"",
			{
				cornerGeo: placement?.cornerGeo === true,
				scaleTier: placement?.scaleTier ?? 0
			}
		)
		if (entity && placement) {
			applyStalkSpawnMeta(entity, placement)
		}
	}
	if (entity && options.repelNear) {
		entity.setDynamicProperty("pntmc:repel_near", true)
	}
	return entity?.id ?? null
}

const CHICKEN_ID = "pntmc:chicken_stalker"
const DP_EGGS = "pntmc:egg_throws"
const DP_CHICKEN = "pntmc:chicken_id"
const chickenIds = new Set()
const thrownEggs = new Map()
const thrownEggIds = new Set()
let chickenLoop = null

function ensureChickenLoop() {
	if (chickenLoop !== null) return
	chickenLoop = system.runInterval(tickChickens, 20)
}

function forgetChicken(id) {
	chickenIds.delete(id)
	for (const player of world.getPlayers().filter(isGameplayPlayer)) {
		if (player.getDynamicProperty(DP_CHICKEN) === id) player.setDynamicProperty(DP_CHICKEN, "")
	}
}

function playerHasChicken(player) {
	const id = player.getDynamicProperty(DP_CHICKEN)
	if (typeof id === "string" && id) {
		const live = world.getEntity(id)
		if (live?.isValid) return true
		const dimId = player.getDynamicProperty("pntmc:chicken_dim")
		const posRaw = player.getDynamicProperty("pntmc:chicken_pos")
		if (player.dimension.id === dimId && typeof posRaw === "string") {
			const parts = posRaw.split(",")
			const pos = { x: Number(parts[0]), y: Number(parts[1]), z: Number(parts[2]) }
			if (!player.dimension.isChunkLoaded(pos)) return true
		}
		player.setDynamicProperty(DP_CHICKEN, "")
	}
	for (const entity of player.dimension.getEntities({ type: CHICKEN_ID })) {
		if (entity.getDynamicProperty("pntmc:chicken_owner") !== player.id) continue
		player.setDynamicProperty(DP_CHICKEN, entity.id)
		chickenIds.add(entity.id)
		ensureChickenLoop()
		return true
	}
	return false
}

function chickenGround(dim, x, y, z) {
	const ground = findGround(dim, x, y, z, 8)
	if (!ground) return null
	const pos = { x: ground.x + 0.5, y: ground.y, z: ground.z + 0.5 }
	if (!dim.isChunkLoaded(pos)) return null
	return pos
}

function spawnChickenStalker(player, dim, hit) {
	let pos = hit ? chickenGround(dim, hit.x, hit.y, hit.z) : null
	if (!pos) {
		const view = player.getViewDirection()
		const dist = 3 + Math.random() * 2
		pos = chickenGround(dim, player.location.x + view.x * dist, player.location.y, player.location.z + view.z * dist)
	}
	if (!pos) {
		console.warn(`[chicken] no place to stand — player=${player.name}`)
		return null
	}
	const yaw = (Math.atan2(-(player.location.x - pos.x), player.location.z - pos.z) * 180) / Math.PI
	const entity = dim.spawnEntity(CHICKEN_ID, pos)
	entity.setDynamicProperty("pntmc:chicken_owner", player.id)
	entity.setDynamicProperty("pntmc:chicken_born", world.getAbsoluteTime())
	entity.teleport(pos, { dimension: dim, rotation: { x: 0, y: yaw } })
	player.setDynamicProperty(DP_CHICKEN, entity.id)
	player.setDynamicProperty("pntmc:chicken_dim", dim.id)
	player.setDynamicProperty("pntmc:chicken_pos", `${Math.floor(pos.x)},${Math.floor(pos.y)},${Math.floor(pos.z)}`)
	chickenIds.add(entity.id)
	ensureChickenLoop()
	console.warn(`[chicken] spawn player=${player.name}`)
	return entity
}

function tickChickens() {
	if (!chickenIds.size) {
		system.clearRun(chickenLoop)
		chickenLoop = null
		return
	}
	const now = world.getAbsoluteTime()
	for (const id of [...chickenIds]) {
		const entity = world.getEntity(id)
		if (!entity?.isValid) continue
		const born = entity.getDynamicProperty("pntmc:chicken_born") ?? now
		if (now - born >= TUNING.eggChickenLife) {
			forgetChicken(id)
			entity.triggerEvent("pntmc:despawn")
			continue
		}
		for (const player of world.getPlayers().filter(isGameplayPlayer)) {
			if (player.getDynamicProperty(DP_CHICKEN) !== id) continue
			const loc = entity.location
			player.setDynamicProperty("pntmc:chicken_dim", entity.dimension.id)
			player.setDynamicProperty("pntmc:chicken_pos", `${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`)
		}
	}
}

function rememberThrownEgg(entity) {
	if (!entity?.isValid || entity.typeId !== "minecraft:egg") return
	thrownEggIds.add(entity.id)
	const owner = entity.getComponent("minecraft:projectile")?.owner
	if (owner instanceof Player && owner.isValid) thrownEggs.set(entity.id, owner.id)
}

function countPlayerEgg(ev) {
	const eggId = ev.projectile?.id
	if (!eggId || !thrownEggIds.delete(eggId)) return
	const playerId = thrownEggs.get(eggId)
	thrownEggs.delete(eggId)
	let src = ev.source
	if (playerId && (!(src instanceof Player) || src.id !== playerId)) {
		src = null
		for (const player of world.getPlayers().filter(isGameplayPlayer)) {
			if (player.id === playerId) src = player
		}
	}
	if (!(src instanceof Player) || !src.isValid) return
	if (!getStalkerConfig().easterEggEnabled) return
	const next = (src.getDynamicProperty(DP_EGGS) ?? 0) + 1
	if (next < TUNING.eggChickenCount) {
		src.setDynamicProperty(DP_EGGS, next)
		return
	}
	src.setDynamicProperty(DP_EGGS, 0)
	if (playerHasChicken(src)) {
		console.warn(`[chicken] one is already out — player=${src.name}`)
		return
	}
	spawnChickenStalker(src, ev.dimension, ev.location)
}

export function registerChickenEgg() {
	world.afterEvents.entitySpawn.subscribe(({ entity }) => rememberThrownEgg(entity))
	world.afterEvents.projectileHitBlock.subscribe(countPlayerEgg)
	world.afterEvents.projectileHitEntity.subscribe(countPlayerEgg)
	world.afterEvents.entityDie.subscribe((ev) => {
		if (ev.deadEntity?.typeId !== CHICKEN_ID) return
		forgetChicken(ev.deadEntity.id)
	})
	world.afterEvents.playerSpawn.subscribe(({ player }) => {
	if (!player?.isValid || isMapSurveyor(player)) return;
		const id = player.getDynamicProperty(DP_CHICKEN)
		if (typeof id !== "string" || !id) return
		chickenIds.add(id)
		ensureChickenLoop()
	})
}

const HW_ID = "pntmc:horror_woman"
const HW_DAY = "pntmc:hw_day"
const HW_WHEN = "pntmc:hw_when"
const HW_SPAWNED = "pntmc:hw_spawned"
const HW_SKIP = "pntmc:hw_skip"
const horrorIds = new Set()
let horrorLoop = null
let hwWasNight = false
let hwQueued = false

function horrorIsNight(tod) {
	return tod >= 12500 && tod < 23500
}

function horrorRoofed(dim, x, y, z) {
	const pos = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }
	if (!dim.isChunkLoaded(pos)) return false
	for (let i = 2; i <= 8; i++) {
		const at = { x: pos.x, y: pos.y + i, z: pos.z }
		if (!dim.isChunkLoaded(at)) continue
		const block = dim.getBlock(at)
		if (!block || block.isAir || block.isLiquid) continue
		const id = block.typeId
		if (id.includes("leaves") || id.includes("log") || id.includes("stem")) continue
		if (id.includes("glass") || id.includes("fence") || id.includes("door")) continue
		return true
	}
	return false
}

function horrorClearLine(dim, from, to) {
	const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
	const steps = Math.max(1, Math.ceil(dist))
	for (let i = 1; i < steps; i++) {
		const t = i / steps
		const at = {
			x: Math.floor(from.x + (to.x - from.x) * t),
			y: Math.floor(from.y + 1 + (to.y - from.y) * t),
			z: Math.floor(from.z + (to.z - from.z) * t)
		}
		if (!dim.isChunkLoaded(at)) return false
		const block = dim.getBlock(at)
		const id = block?.typeId ?? ""
		const plant = (id.includes("grass") && !id.includes("grass_block")) || id.includes("fern")
		if (
			!block ||
			block.isAir ||
			block.isLiquid ||
			id.includes("glass") ||
			id.includes("leaves") ||
			id.includes("water") ||
			plant
		) continue
		if (!isSolidGround(block)) continue
		return false
	}
	return true
}

function pickHorrorSpot(player) {
	const dim = player.dimension
	const origin = player.location
	for (let i = 0; i < 24; i++) {
		const dist = 18 + Math.random() * 18
		const ang = Math.random() * Math.PI * 2
		const ground = findGround(dim, origin.x + Math.cos(ang) * dist, origin.y, origin.z + Math.sin(ang) * dist, 8)
		if (!ground) continue
		const spot = { x: ground.x + 0.5, y: ground.y, z: ground.z + 0.5 }
		if (horrorRoofed(dim, spot.x, spot.y, spot.z)) continue
		if (!horrorClearLine(dim, origin, spot)) continue
		const yaw = (Math.atan2(origin.x - spot.x, origin.z - spot.z) * 180) / Math.PI
		return { x: spot.x, y: spot.y, z: spot.z, yaw }
	}
	return null
}

function ensureHorrorLoop() {
	if (horrorLoop !== null) return
	horrorLoop = system.runInterval(tickHorrorWomen, TUNING.horrorWomanCheckTicks)
}

function endHorror(entity) {
	if (!entity?.isValid) return
	horrorIds.delete(entity.id)
	entity.triggerEvent("pntmc:despawn")
	if (!horrorIds.size) horrorActive = false
}

function spawnHorrorWoman(player, spot, debug) {
	if (!(player instanceof Player) || !player.isValid) return null
	const picked = spot ?? pickHorrorSpot(player)
	if (!picked) {
		console.warn(`[horrorwoman] no open ground — player=${player.name}`)
		return null
	}
	if (horrorIds.size) {
		console.warn(`[horrorwoman] one is already out — player=${player.name}`)
		return null
	}
	const dim = player.dimension
	const loc = { x: picked.x, y: picked.y + STALKER_SPAWN_Y_OFFSET, z: picked.z }
	if (!dim.isChunkLoaded(loc)) return null
	const entity = dim.spawnEntity(HW_ID, loc)
	entity.teleport(loc, { dimension: dim, rotation: { x: 0, y: picked.yaw ?? 0 } })
	entity.setDynamicProperty(SPAWN_TICK_PROP, nowTick())
	entity.setDynamicProperty(CHASE_TARGET_PROP, player.id)
	if (debug) entity.setDynamicProperty("pntmc:hw_debug", 1)
	horrorIds.add(entity.id)
	horrorActive = true
	ensureHorrorLoop()
	dim.playSound("pntmc.stalker.horrorwoman_scream", loc, {
		volume: TUNING.horrorWomanScreamVol,
		pitch: TUNING.horrorWomanPitch
	})
	player.playSound("pntmc.stalker.horrorwoman_whitenoise", {
		volume: TUNING.horrorWomanNoiseVol,
		pitch: TUNING.horrorWomanPitch
	})
	console.warn(`[horrorwoman] spawn player=${player.name}`)
	return entity
}

function tickHorrorWomen() {
	if (!horrorIds.size) {
		system.clearRun(horrorLoop)
		horrorLoop = null
		horrorActive = false
		return
	}
	const n = nowTick()
	const night = horrorIsNight(world.getTimeOfDay())
	for (const id of [...horrorIds]) {
		const entity = world.getEntity(id)
		if (!entity?.isValid) {
			horrorIds.delete(id)
			continue
		}
		const owner = getPlayerById(entity.getDynamicProperty(CHASE_TARGET_PROP))
		const born = entity.getDynamicProperty(SPAWN_TICK_PROP) ?? n
		const debugHold = entity.getDynamicProperty("pntmc:hw_debug") === 1
		if (!isPlayerAlive(owner) || owner.dimension.id !== entity.dimension.id) {
			endHorror(entity)
			continue
		}
		if ((!debugHold && !night) || n - born >= TUNING.horrorWomanLife) {
			endHorror(entity)
			continue
		}
		const dist = Math.hypot(
			owner.location.x - entity.location.x,
			owner.location.y - entity.location.y,
			owner.location.z - entity.location.z
		)
		if (dist <= TUNING.horrorWomanNear || dist >= TUNING.horrorWomanFar) {
			endHorror(entity)
		}
	}
	if (!horrorIds.size) horrorActive = false
}

function clearHorrorFor(playerId) {
	for (const id of [...horrorIds]) {
		const entity = world.getEntity(id)
		if (!entity?.isValid) continue
		if (entity.getDynamicProperty(CHASE_TARGET_PROP) !== playerId) continue
		endHorror(entity)
	}
}

function armHorrorNight(day) {
	if (world.getDynamicProperty(HW_DAY) === day) return
	const cfg = getStalkerConfig()
	if (!cfg.horrorWomanEnabled) return
	if (world.getDynamicProperty(HW_SKIP) === day) {
		world.setDynamicProperty(HW_SKIP, 0)
		world.setDynamicProperty(HW_DAY, day)
		world.setDynamicProperty(HW_SPAWNED, 2)
		console.warn(`[horrorwoman] skip night ${day}`)
		return
	}
	if (Math.random() * 100 >= cfg.horrorWomanChance) {
		world.setDynamicProperty(HW_DAY, day)
		world.setDynamicProperty(HW_SPAWNED, 2)
		return
	}
	const wait = TUNING.horrorWomanDelayMin + Math.floor(Math.random() * (TUNING.horrorWomanDelayMax - TUNING.horrorWomanDelayMin))
	world.setDynamicProperty(HW_DAY, day)
	world.setDynamicProperty(HW_SPAWNED, 0)
	world.setDynamicProperty(HW_WHEN, world.getAbsoluteTime() + wait)
	console.warn(`[horrorwoman] night ${day} picked, wait ${wait} ticks`)
}

function spawnHorrorFromNight() {
	const players = world.getPlayers().filter(isGameplayPlayer).filter((p) => p.isValid && isPlayerAlive(p) && p.dimension.id === "minecraft:overworld")
	for (let i = players.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1))
		const swap = players[i]
		players[i] = players[j]
		players[j] = swap
	}
	for (const player of players) {
		const spot = pickHorrorSpot(player)
		if (!spot) continue
		const entity = spawnHorrorWoman(player, spot, false)
		if (!entity) continue
		world.setDynamicProperty(HW_SPAWNED, 1)
		world.setDynamicProperty(HW_SKIP, world.getDay() + 1)
		return
	}
}

function tickHorrorNight() {
	const tod = world.getTimeOfDay()
	const night = horrorIsNight(tod)
	const day = world.getDay()
	const prev = hwWasNight
	hwWasNight = night
	if (!prev && night) armHorrorNight(day)
	if (!night || world.getDynamicProperty(HW_DAY) !== day || world.getDynamicProperty(HW_SPAWNED) !== 0) return
	if (world.getAbsoluteTime() < (world.getDynamicProperty(HW_WHEN) ?? 0)) return
	if (hwQueued || isGlobalEventRunning()) return
	hwQueued = true
	const queued = queueGlobalEvent("horrorwoman", () => {
		hwQueued = false
		if (world.getDynamicProperty(HW_SPAWNED) !== 0) return
		spawnHorrorFromNight()
	})
	if (!queued) hwQueued = false
}

function registerHorrorWoman() {
	system.runInterval(tickHorrorNight, 40)
	world.afterEvents.playerLeave.subscribe((ev) => clearHorrorFor(ev.playerId))
	world.afterEvents.entityDie.subscribe((ev) => {
		if (ev.deadEntity?.typeId !== "minecraft:player") return
		clearHorrorFor(ev.deadEntity.id)
	})
	world.afterEvents.playerDimensionChange.subscribe((ev) => clearHorrorFor(ev.player.id))
}

const ICE_ID = "pntmc:ice_stalker"
const ICE_BLOCKS = ["minecraft:ice", "minecraft:packed_ice", "minecraft:blue_ice", "minecraft:frosted_ice"]
const iceIds = new Set()
const iceMem = new Map()
const iceBreaks = []
let iceLoop = null
let iceBreakLoop = null

function iceState(entity) {
	return entity.getProperty("pntmc:ice_state") ?? "idle"
}

function iceMemory(id) {
	let row = iceMem.get(id)
	if (!row) {
		row = { born: nowTick(), upAt: 0, chaseAt: 0, lock: null, rot: null, center: null, dim: null, footBroke: false, breakCells: null, breaking: false, nextWatch: 0, stuckWarned: false }
		iceMem.set(id, row)
	}
	return row
}

function nearestIcePlayer(entity) {
	let best = null
	let bestD = Infinity
	for (const player of world.getPlayers().filter(isGameplayPlayer)) {
		if (!isPlayerAlive(player) || player.dimension.id !== entity.dimension.id) continue
		const d = Math.hypot(player.location.x - entity.location.x, player.location.y - entity.location.y, player.location.z - entity.location.z)
		if (d < bestD) {
			bestD = d
			best = player
		}
	}
	return best ? { player: best, dist: bestD } : null
}

function playersNearIce(entity, radius, skipId) {
	const list = []
	for (const player of world.getPlayers().filter(isGameplayPlayer)) {
		if (!isPlayerAlive(player) || player.id === skipId) continue
		if (player.dimension.id !== entity.dimension.id) continue
		const d = Math.hypot(player.location.x - entity.location.x, player.location.y - entity.location.y, player.location.z - entity.location.z)
		if (d <= radius) list.push(player)
	}
	return list
}

function endIce(entity) {
	if (entity?.id) {
		const row = iceMem.get(entity.id)
		if (canBreakIce() && row) queueIceBreak(row, row.dim, true)
		iceIds.delete(entity.id)
		iceMem.delete(entity.id)
		globalEncounterLifecycle.endEncounter("ice", "completed")
	}
	if (entity?.isValid) entity.triggerEvent("pntmc:despawn")
}

function ensureIceLoop() {
	if (iceLoop !== null) return
	iceLoop = system.runInterval(tickIceStalkers, 2)
}

function noteIce(entity) {
	if (!entity?.isValid || entity.typeId !== ICE_ID) return
	if (iceIds.has(entity.id)) return
	iceIds.add(entity.id)
	const row = iceMemory(entity.id)
	row.dim = entity.dimension
	loadIceShape(entity, row)
	if (iceState(entity) === "up") {
		const foot = row.center
		if (canBreakIce() && foot && entity.dimension.isChunkLoaded(foot)) {
			const block = entity.dimension.getBlock(foot)
			if (block && ICE_BLOCKS.includes(block.typeId)) entity.dimension.runCommand(`setblock ${foot.x} ${foot.y} ${foot.z} air destroy`)
		}
		entity.triggerEvent("pntmc:ice_chase")
	}
	ensureIceLoop()
}

function faceIce(entity, player) {
	const dx = player.location.x - entity.location.x
	const dz = player.location.z - entity.location.z
	const dy = player.location.y - entity.location.y
	const horizontal = Math.hypot(dx, dz) || 0.001
	const yRot = (Math.atan2(dz, dx) * 180) / Math.PI - 90
	const xRot = -(Math.atan2(dy, horizontal) * 180) / Math.PI
	entity.setRotation({ x: xRot, y: yRot })
}

function iceRadiusMul(radii, ang) {
	const dirs = radii.length
	let u = (ang / (Math.PI * 2)) * dirs
	u = ((u % dirs) + dirs) % dirs
	const i = Math.floor(u)
	const f = u - i
	return radii[i] + (radii[(i + 1) % dirs] - radii[i]) * f
}

function iceRand(seed) {
	let s = seed >>> 0
	return () => {
		s = (Math.imul(1664525, s) + 1013904223) >>> 0
		return s / 4294967296
	}
}

function planIceBreak(center, seed) {
	const rand = iceRand(seed)
	const dirs = TUNING.iceBreakDirMin + Math.floor(rand() * (TUNING.iceBreakDirMax - TUNING.iceBreakDirMin + 1))
	const radii = []
	for (let i = 0; i < dirs; i++) radii.push(TUNING.iceBreakJitterMin + rand() * (TUNING.iceBreakJitterMax - TUNING.iceBreakJitterMin))
	const cracks = TUNING.iceCrackMin + Math.floor(rand() * (TUNING.iceCrackMax - TUNING.iceCrackMin + 1))
	const cy = center.y
	const reach = Math.ceil(TUNING.iceBreakRadius * TUNING.iceBreakJitterMax) + TUNING.iceCrackLenMax
	const cells = []
	const seen = new Set()
	const add = (x, y, z, dist) => {
		const key = `${x},${y},${z}`
		if (seen.has(key)) return
		seen.add(key)
		cells.push({ x, y, z, dist, at: 0 })
	}
	for (let x = center.x - reach; x <= center.x + reach; x++) {
		for (let z = center.z - reach; z <= center.z + reach; z++) {
			const dx = x + 0.5 - (center.x + 0.5)
			const dz = z + 0.5 - (center.z + 0.5)
			const dist = Math.hypot(dx, dz)
			const rad = TUNING.iceBreakRadius * iceRadiusMul(radii, Math.atan2(dz, dx))
			if (dist > rad) continue
			const t = rad <= 0 ? 1 : dist / rad
			const half = TUNING.iceBreakDepth * (1 - t)
			for (let y = Math.round(cy - half); y <= Math.round(cy + half); y++) add(x, y, z, dist)
		}
	}
	for (let c = 0; c < cracks; c++) {
		const ang = rand() * Math.PI * 2
		const len = TUNING.iceCrackLenMin + Math.floor(rand() * (TUNING.iceCrackLenMax - TUNING.iceCrackLenMin + 1))
		const bend = (rand() - 0.5) * 0.45
		let heading = ang + (rand() - 0.5) * 0.8
		let x = center.x + 0.5 + Math.cos(ang) * TUNING.iceBreakRadius * iceRadiusMul(radii, ang)
		let z = center.z + 0.5 + Math.sin(ang) * TUNING.iceBreakRadius * iceRadiusMul(radii, ang)
		for (let s = 1; s <= len; s++) {
			heading += bend
			x += Math.cos(heading)
			z += Math.sin(heading)
			if (s > 1 && rand() < (s - 1) / len) continue
			add(Math.floor(x), cy, Math.floor(z), TUNING.iceBreakRadius + s)
		}
	}
	let maxDist = 0
	for (const cell of cells) if (cell.dist > maxDist) maxDist = cell.dist
	const span = TUNING.iceBreakSpread
	for (const cell of cells) cell.at = span === 0 || maxDist <= 0 ? 0 : Math.round((cell.dist / maxDist) * span)
	cells.sort((a, b) => a.at - b.at || a.dist - b.dist)
	console.warn(`[icestalker] shape seed=${seed} dirs=${dirs} cracks=${cracks} cells=${cells.length}`)
	return cells
}

function loadIceShape(entity, row) {
	if (row.breakCells) return
	const seed = entity.getDynamicProperty("pntmc:ice_seed")
	const center = entity.getDynamicProperty("pntmc:ice_center")
	if (typeof seed !== "number" || !center) return
	row.center = { x: center.x, y: center.y, z: center.z }
	row.dim = entity.dimension
	row.breakCells = planIceBreak(row.center, seed)
}

function queueIceBreak(row, dim, immediate) {
	if (!row || row.breaking || !row.breakCells || !dim) return
	row.breaking = true
	row.dim = dim
	iceBreaks.push({ cells: row.breakCells, i: 0, dim, start: nowTick(), immediate })
	if (iceBreakLoop === null) iceBreakLoop = system.runInterval(tickIceBreaks, 1)
	console.warn(`[icestalker] break ${immediate ? "now" : "spread"} cells=${row.breakCells.length}`)
}

function tickIceBreaks() {
	if (!canBreakIce()) {
		iceBreaks.length = 0
		if (iceBreakLoop !== null) {
			system.clearRun(iceBreakLoop)
			iceBreakLoop = null
		}
		return
	}
	const n = nowTick()
	let left = TUNING.iceBreakPerTick
	let busy = false
	for (const job of iceBreaks) {
		while (left > 0 && job.i < job.cells.length) {
			const cell = job.cells[job.i]
			if (!job.immediate && n < job.start + cell.at) break
			job.i++
			left--
			const pos = { x: cell.x, y: cell.y, z: cell.z }
			if (!job.dim.isChunkLoaded(pos)) continue
			const block = job.dim.getBlock(pos)
			if (!block || !ICE_BLOCKS.includes(block.typeId)) continue
			job.dim.runCommand(`setblock ${cell.x} ${cell.y} ${cell.z} air destroy`)
		}
		if (job.i < job.cells.length) busy = true
	}
	if (!busy && iceBreakLoop !== null) {
		iceBreaks.length = 0
		system.clearRun(iceBreakLoop)
		iceBreakLoop = null
	}
}

function beginIceUp(entity, player) {
	const row = iceMemory(entity.id)
	if (row.upAt) return
	const loc = entity.location
	const rot = entity.getRotation()
	row.lock = { x: loc.x, y: loc.y, z: loc.z }
	row.rot = { x: rot.x, y: rot.y }
	row.upAt = nowTick()
	row.footBroke = false
	const center = { x: Math.floor(loc.x), y: Math.floor(loc.y) - 1, z: Math.floor(loc.z) }
	const seed = Math.floor(Math.random() * 1000000000) + 1
	row.center = center
	row.dim = entity.dimension
	row.breakCells = planIceBreak(center, seed)
	row.breaking = false
	entity.setDynamicProperty("pntmc:ice_seed", seed)
	entity.setDynamicProperty("pntmc:ice_center", center)
	entity.triggerEvent("pntmc:ice_up")
	player.runCommand("playsound pntmc.stalker.icestalker_chase @s ~ ~ ~ 2.0 1.0 2.0")
	console.warn(`[icestalker] up player=${player.name}`)
}

function findIceSpawn(player) {
	const dim = player.dimension
	const ang = Math.random() * Math.PI * 2
	const dist = 10 + Math.random() * 5
	const x = Math.floor(player.location.x + Math.cos(ang) * dist)
	const z = Math.floor(player.location.z + Math.sin(ang) * dist)
	for (let yOffset = 2; yOffset >= -3; yOffset--) {
		const pos = { x, y: Math.floor(player.location.y) + yOffset, z }
		if (!dim.isChunkLoaded(pos)) continue
		const block = dim.getBlock(pos)
		if (!block || !ICE_BLOCKS.includes(block.typeId)) continue
		return { x: x + 0.5, y: pos.y + 1, z: z + 0.5 }
	}
	return null
}

function spawnIceStalker(player, pos) {
	if (!(player instanceof Player) || !player.isValid) return null
	if (iceIds.size) {
		console.warn(`[icestalker] one is already in the world`)
		return null
	}
	if (!player.dimension.isChunkLoaded(pos)) return null
	const entity = player.dimension.spawnEntity(ICE_ID, pos)
	entity.triggerEvent("pntmc:ice_idle")
	noteIce(entity)
	console.warn(`[icestalker] spawn player=${player.name} x=${pos.x.toFixed(1)} y=${pos.y.toFixed(1)} z=${pos.z.toFixed(1)}`)
	return entity
}

function spawnIceDebug(player) {
	const pos = { x: player.location.x + 2, y: player.location.y, z: player.location.z + 2 }
	spawnIceStalker(player, pos)
}

function resetIceIdle(entity) {
	const row = iceMemory(entity.id)
	row.lock = null
	row.rot = null
	row.center = null
	row.upAt = 0
	row.chaseAt = 0
	row.footBroke = false
	row.breakCells = null
	row.breaking = false
	row.nextWatch = 0
	row.stuckWarned = false
	if (iceState(entity) !== "idle") entity.triggerEvent("pntmc:ice_idle")
}

function stopIceChaseSound(player) {
	if (!player?.isValid) return
	player.runCommand("stopsound @s pntmc.stalker.icestalker_chase")
}

function releaseIcePlayer(playerId, keepChase) {
	const player = getPlayerById(playerId)
	stopIceChaseSound(player)
	for (const id of [...iceIds]) {
		const entity = world.getEntity(id)
		if (!entity?.isValid) continue
		if (player?.isValid && player.dimension.id === entity.dimension.id) {
			const d = Math.hypot(player.location.x - entity.location.x, player.location.y - entity.location.y, player.location.z - entity.location.z)
			if (d > TUNING.iceStalkerFarDespawn) continue
		}
		const row = iceMemory(id)
		const others = playersNearIce(entity, TUNING.iceStalkerFarDespawn, playerId)
		queueIceBreak(row, entity.dimension, true)
		if (!others.length) endIce(entity)
		else if (!(keepChase && iceState(entity) === "chasing")) resetIceIdle(entity)
	}
}

function tickIceStalkers() {
	if (!iceIds.size) {
		system.clearRun(iceLoop)
		iceLoop = null
		return
	}
	const n = nowTick()
	for (const id of [...iceIds]) {
		const entity = world.getEntity(id)
		if (!entity?.isValid) {
			iceIds.delete(id)
			iceMem.delete(id)
			continue
		}
		const state = iceState(entity)
		const row = iceMemory(id)
		const near = nearestIcePlayer(entity)
		if (state === "idle") {
			if (!near || near.dist > TUNING.iceStalkerFarDespawn || n - row.born >= TUNING.iceStalkerIdleLife) {
				endIce(entity)
				continue
			}
			faceIce(entity, near.player)
			if (near.dist <= TUNING.iceStalkerUpDist) beginIceUp(entity, near.player)
			continue
		}
		if (state === "up") {
			if (row.lock) entity.teleport(row.lock, { rotation: row.rot })
			if (!row.footBroke && row.center && n - row.upAt >= TUNING.iceFootBreakTick) {
				row.footBroke = true
				const foot = row.center
				if (canBreakIce() && entity.dimension.isChunkLoaded(foot)) {
					const block = entity.dimension.getBlock(foot)
					if (block && ICE_BLOCKS.includes(block.typeId)) entity.dimension.runCommand(`setblock ${foot.x} ${foot.y} ${foot.z} air destroy`)
				}
			}
			if (row.upAt && n - row.upAt >= TUNING.iceStalkerUpTicks) entity.triggerEvent("pntmc:ice_chase")
			continue
		}
		if (state === "chasing") {
			if (!row.chaseAt) row.chaseAt = n
			if (!row.breakCells) loadIceShape(entity, row)
			if (!near || near.dist > TUNING.iceStalkerFarDespawn || n - row.chaseAt >= TUNING.iceChaseLife) {
				endIce(entity)
				continue
			}
			if (!row.breaking && row.breakCells && n - row.chaseAt >= TUNING.iceBreakStuckTicks) {
				if (!row.stuckWarned) console.warn(`[icestalker] stuck ${TUNING.iceBreakStuckTicks} ticks, break now`)
				row.stuckWarned = true
				if (canBreakIce()) queueIceBreak(row, entity.dimension, true)
			} else if (!row.breaking && row.breakCells && n >= row.nextWatch) {
				row.nextWatch = n + 5
				let outside = true
				for (const cell of row.breakCells) {
					if (Math.hypot(cell.x + 0.5 - entity.location.x, cell.z + 0.5 - entity.location.z) <= TUNING.iceBreakClear) {
						outside = false
						break
					}
				}
				if (outside && canBreakIce()) queueIceBreak(row, entity.dimension, false)
			}
		}
	}
}

function rollIceStalkers() {
	const cfg = getStalkerConfig()
	if (!cfg.iceStalkerEnabled || iceIds.size) return
	let tod = 0
	try { tod = world.getTimeOfDay() } catch {}
	let day = 0
	try { day = world.getDay() } catch {}
	for (const player of world.getPlayers().filter(isGameplayPlayer)) {
		if (!isPlayerAlive(player) || !isOverworld(player.dimension)) continue
		if (active.has(player.id)) continue
		if (Math.random() * 100 >= cfg.iceStalkerChance) continue
		const who = player
		if (!globalEncounterLifecycle.canStartEncounter({ player: who, dimension: who.dimension, timeOfDay: tod, day, type: "ice" }).allowed) return
		queueGlobalEvent("ice", () => {
			if (!who.isValid || active.has(who.id) || iceIds.size) return
			if (!isOverworld(who.dimension)) return
			const pos = findIceSpawn(who)
			if (!pos) return
			spawnIceStalker(who, pos)
		}, who)
		return
	}
}

function registerIceStalker() {
	system.runInterval(rollIceStalkers, TUNING.iceStalkerRollTicks)
	system.run(() => {
		for (const entity of world.getDimension("overworld").getEntities({ type: ICE_ID })) noteIce(entity)
	})
	world.afterEvents.entityLoad.subscribe((ev) => noteIce(ev.entity))
	world.afterEvents.playerLeave.subscribe((ev) => releaseIcePlayer(ev.playerId, false))
	world.afterEvents.entityDie.subscribe((ev) => {
		if (ev.deadEntity?.typeId === ICE_ID) {
			const row = iceMem.get(ev.deadEntity.id)
			if (row) queueIceBreak(row, row.dim, true)
			iceIds.delete(ev.deadEntity.id)
			iceMem.delete(ev.deadEntity.id)
			return
		}
		if (ev.deadEntity?.typeId !== "minecraft:player") return
		releaseIcePlayer(ev.deadEntity.id, true)
	})
	world.afterEvents.playerDimensionChange.subscribe((ev) => releaseIcePlayer(ev.player.id, false))
}

const SHADOW_ID = "pntmc:shadow_stalker"
const shadowIds = new Set()
let shadowLoop = null

function blockLightAt(dim, x, y, z) {
	const pos = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }
	if (!dim.isChunkLoaded(pos)) return null
	const block = dim.getBlock(pos)
	if (!block) return null
	return block.getLightLevel()
}

function ensureShadowLoop() {
	if (shadowLoop !== null) return
	shadowLoop = system.runInterval(tickShadows, TUNING.shadowCheckTicks)
}

function despawnShadow(entity) {
	shadowIds.delete(entity.id)
	if (entity?.isValid) entity.triggerEvent("pntmc:despawn")
}

function spawnShadowStalker(player) {
	if (!(player instanceof Player) || !player.isValid) return null
	const dim = player.dimension
	const distance = Math.random() < 0.58 ? getStalkerConfig().closeStalkDistance : getStalkerConfig().distantStalkDistance
	let spot = null
	for (let i = 0; i < 8; i++) {
		const placement = findStalkPlacement(player, distance, { attempts: 12 })
		if (!placement) continue
		const light = blockLightAt(dim, placement.x, placement.y, placement.z)
		if (light === null || light > TUNING.shadowMaxLight) continue
		spot = placement
		break
	}
	if (!spot) {
		console.warn(`[shadow] no block at light <= ${TUNING.shadowMaxLight} — player=${player.name}`)
		return null
	}
	const yaw = yawToward(spot.x, spot.z, player.location.x, player.location.z)
	const spawnLoc = { x: spot.x, y: spot.y + STALKER_SPAWN_Y_OFFSET, z: spot.z }
	const entity = dim.spawnEntity(SHADOW_ID, spawnLoc)
	entity.setProperty("pntmc:skin", Math.floor(Math.random() * 3))
	entity.setDynamicProperty(SPAWN_TICK_PROP, nowTick())
	entity.teleport(spawnLoc, { dimension: dim, rotation: { x: 0, y: yaw } })
	shadowIds.add(entity.id)
	ensureShadowLoop()
	console.warn(`[shadow] spawn player=${player.name} skin=${entity.getProperty("pntmc:skin")}`)
	return entity.id
}

function tickShadows() {
	if (!shadowIds.size) {
		system.clearRun(shadowLoop)
		shadowLoop = null
		return
	}
	const n = nowTick()
	for (const id of [...shadowIds]) {
		const entity = world.getEntity(id)
		if (!entity?.isValid) {
			shadowIds.delete(id)
			continue
		}
		const born = entity.getDynamicProperty(SPAWN_TICK_PROP) ?? n
		if (n - born >= TUNING.shadowLifeTicks) {
			despawnShadow(entity)
			continue
		}
		const dim = entity.dimension
		const loc = entity.location
		const light = blockLightAt(dim, loc.x, loc.y, loc.z)
		if (light !== null && light > TUNING.shadowMaxLight) {
			despawnShadow(entity)
			continue
		}
		for (const player of world.getPlayers().filter(isGameplayPlayer)) {
			if (!player.isValid || player.dimension.id !== dim.id) continue
			const dist = Math.hypot(player.location.x - loc.x, player.location.y - loc.y, player.location.z - loc.z)
			if (dist > TUNING.shadowNearBlocks) continue
			despawnShadow(entity)
			break
		}
	}
}

const ONLY_HEAD_ID = "pntmc:only_head"
const onlyHeadIds = new Set()
let onlyHeadLoop = null

function onlyHeadFloorOk(block) {
	if (!isSolidGround(block)) return false
	if (block.isLiquid || block.isWaterlogged) return false
	const id = block.typeId
	if (id === "minecraft:grass_block") return true
	if (id.includes("leaves") || id.includes("glass") || id.includes("ice")) return false
	if (id.includes("slab") || id.includes("stairs") || id.includes("fence") || id.includes("wall")) return false
	if (id.includes("door") || id.includes("trapdoor") || id.includes("carpet") || id.includes("snow")) return false
	if (id.includes("short_grass") || id.includes("tall_grass") || id.includes("fern") || id.includes("flower")) return false
	if (id.includes("vine") || id.includes("sapling") || id === "minecraft:grass") return false
	return true
}

function viewAngleDeg(player, loc) {
	const eye = player.getHeadLocation()
	const toX = loc.x - eye.x
	const toY = loc.y + 1.2 - eye.y
	const toZ = loc.z - eye.z
	const dist = Math.hypot(toX, toY, toZ)
	if (dist < 0.01) return 0
	const look = player.getViewDirection()
	const dot = (look.x * toX + look.y * toY + look.z * toZ) / dist
	return { deg: (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI, dist, eye, dir: { x: toX / dist, y: toY / dist, z: toZ / dist } }
}

function onlyHeadRayClear(dim, aim) {
	if (!dim.isChunkLoaded(aim.eye)) return false
	const hit = dim.getBlockFromRay(aim.eye, aim.dir, { maxDistance: aim.dist, includePassableBlocks: false, includeLiquidBlocks: false })
	if (!hit?.block) return true
	const b = hit.block.location
	const hitDist = Math.hypot(b.x + 0.5 - aim.eye.x, b.y + 0.5 - aim.eye.y, b.z + 0.5 - aim.eye.z)
	return hitDist > aim.dist - 1.2
}

function findOnlyHeadSpot(player) {
	const cfg = getStalkerConfig()
	const dim = player.dimension
	const distance = cfg.distantStalkDistance
	const minD = Math.max(cfg.distantMinPlayerDistance ?? 22, distance * 0.45)
	const maxD = distance * 1.1
	for (let i = 0; i < 24; i++) {
		const ang = Math.random() * Math.PI * 2
		const dist = minD + Math.random() * (maxD - minD)
		const x = player.location.x + Math.cos(ang) * dist
		const z = player.location.z + Math.sin(ang) * dist
		const ground = findGround(dim, x, player.location.y, z, 16)
		if (!ground) continue
		const floor = dim.getBlock({ x: ground.x, y: ground.y - 1, z: ground.z })
		const feet = dim.getBlock({ x: ground.x, y: ground.y, z: ground.z })
		const head = dim.getBlock({ x: ground.x, y: ground.y + 1, z: ground.z })
		if (!onlyHeadFloorOk(floor) || !feet?.isAir || !head?.isAir) continue
		if (feet.isLiquid || feet.isWaterlogged || head.isLiquid || head.isWaterlogged) continue
		const pos = { x: ground.x + 0.5, y: ground.y, z: ground.z + 0.5 }
		const aim = viewAngleDeg(player, pos)
		if (!onlyHeadRayClear(dim, aim)) continue
		return pos
	}
	return null
}

function ensureOnlyHeadLoop() {
	if (onlyHeadLoop !== null) return
	onlyHeadLoop = system.runInterval(tickOnlyHeads, TUNING.onlyHeadCheckTicks)
}

function buryOnlyHead(entity) {
	if (!entity?.isValid) return
	if (entity.getDynamicProperty("pntmc:burying")) return
	entity.setDynamicProperty("pntmc:burying", true)
	entity.setProperty("pntmc:anim", 2)
	const id = entity.id
	system.runTimeout(() => {
		onlyHeadIds.delete(id)
		const live = world.getEntity(id)
		if (live?.isValid) live.triggerEvent("pntmc:despawn")
	}, TUNING.onlyHeadBurrowTicks - 2)
}

function dropOnlyHead(entity) {
	onlyHeadIds.delete(entity.id)
	if (entity?.isValid) entity.triggerEvent("pntmc:despawn")
}

function spawnOnlyHead(player) {
	if (!(player instanceof Player) || !player.isValid) return null
	const pos = findOnlyHeadSpot(player)
	if (!pos) {
		console.warn(`[onlyhead] no high spot at the edge of view — player=${player.name}`)
		return null
	}
	const dim = player.dimension
	if (!dim.isChunkLoaded(pos)) return null
	const yaw = yawToward(pos.x, pos.z, player.location.x, player.location.z)
	const entity = dim.spawnEntity(ONLY_HEAD_ID, pos)
	entity.setProperty("pntmc:skin", Math.floor(Math.random() * 3))
	entity.setProperty("pntmc:anim", 1)
	entity.setDynamicProperty(SPAWN_TICK_PROP, nowTick())
	entity.setDynamicProperty("pntmc:only_owner", player.id)
	entity.setDynamicProperty("pntmc:look_ticks", 0)
	entity.teleport(pos, { dimension: dim, rotation: { x: 0, y: yaw } })
	onlyHeadIds.add(entity.id)
	ensureOnlyHeadLoop()
	const id = entity.id
	system.runTimeout(() => {
		const live = world.getEntity(id)
		if (!live?.isValid || live.getDynamicProperty("pntmc:burying")) return
		live.setProperty("pntmc:anim", 0)
	}, TUNING.onlyHeadBurrowTicks)
	console.warn(`[onlyhead] spawn player=${player.name} skin=${entity.getProperty("pntmc:skin")}`)
	return entity.id
}

function tickOnlyHeads() {
	if (!onlyHeadIds.size) {
		system.clearRun(onlyHeadLoop)
		onlyHeadLoop = null
		return
	}
	const n = nowTick()
	for (const id of [...onlyHeadIds]) {
		const entity = world.getEntity(id)
		if (!entity?.isValid) {
			onlyHeadIds.delete(id)
			continue
		}
		if (entity.getDynamicProperty("pntmc:burying")) continue
		const ownerId = entity.getDynamicProperty("pntmc:only_owner")
		let owner = null
		for (const player of world.getPlayers().filter(isGameplayPlayer)) {
			if (player.id === ownerId) owner = player
		}
		if (!isPlayerAlive(owner) || owner.dimension.id !== entity.dimension.id) {
			dropOnlyHead(entity)
			continue
		}
		const born = entity.getDynamicProperty(SPAWN_TICK_PROP) ?? n
		const loc = entity.location
		const dist = Math.hypot(owner.location.x - loc.x, owner.location.y - loc.y, owner.location.z - loc.z)
		if (n - born >= TUNING.onlyHeadLifeTicks || dist <= TUNING.onlyHeadNearBlocks) {
			buryOnlyHead(entity)
			continue
		}
		const aim = viewAngleDeg(owner, loc)
		const looking = aim.deg <= TUNING.onlyHeadFovMax && onlyHeadRayClear(owner.dimension, aim)
		const looked = looking ? (entity.getDynamicProperty("pntmc:look_ticks") ?? 0) + TUNING.onlyHeadCheckTicks : 0
		entity.setDynamicProperty("pntmc:look_ticks", looked)
		if (looked >= TUNING.onlyHeadLookTicks) buryOnlyHead(entity)
	}
}

const WATER_HEAD_LIQUIDS = ["minecraft:water", "minecraft:flowing_water", "minecraft:lava", "minecraft:flowing_lava"]
const waterHeadJobs = new Map()
let waterHeadBusy = false
let waterHeadId = ""
let waterHeadOwner = ""

function waterHeadOpen(block) {
	if (!block) return false
	if (TUNING.waterHeadAllow.includes(block.typeId)) return true
	return block.isAir && !block.isLiquid && !block.isWaterlogged
}

function waterHeadColumnClear(dim, x, y, z) {
	const pad = TUNING.waterHeadPad
	for (let dx = -pad; dx <= pad; dx++) {
		for (let dz = -pad; dz <= pad; dz++) {
			for (let dy = 1; dy <= TUNING.waterHeadClear; dy++) {
				const pos = { x: x + dx, y: y + dy, z: z + dz }
				if (!dim.isChunkLoaded(pos)) return false
				if (!waterHeadOpen(dim.getBlock(pos))) return false
			}
		}
	}
	return true
}

function findWaterHeadSpot(player) {
	const dim = player.dimension
	const r = TUNING.waterHeadRadius
	const px = player.location.x
	const py = player.location.y
	const pz = player.location.z
	let liquids = 0
	let blocked = 0
	let checks = 0
	const found = []
	while (checks < TUNING.waterHeadChecks) {
		const x = Math.floor(px + (Math.random() * 2 - 1) * r)
		const z = Math.floor(pz + (Math.random() * 2 - 1) * r)
		if (Math.hypot(x + 0.5 - px, z + 0.5 - pz) > r) continue
		for (let y = Math.floor(py) + 8; y >= Math.floor(py) - 16 && checks < TUNING.waterHeadChecks; y--) {
			if (Math.hypot(x + 0.5 - px, y + 0.5 - py, z + 0.5 - pz) > r) continue
			const pos = { x, y, z }
			if (!dim.isChunkLoaded(pos)) break
			checks++
			const block = dim.getBlock(pos)
			if (!block || !WATER_HEAD_LIQUIDS.includes(block.typeId)) continue
			const above = dim.getBlock({ x, y: y + 1, z })
			if (!above || above.isLiquid || WATER_HEAD_LIQUIDS.includes(above.typeId)) continue
			liquids++
			if (!waterHeadColumnClear(dim, x, y, z)) {
				blocked++
				continue
			}
			found.push({ x: x + 0.5, y: y + 1, z: z + 0.5 })
		}
	}
	if (!found.length) {
		if (!liquids) return { pos: null, reason: "no water or lava surface within 24 blocks" }
		return { pos: null, reason: "liquid found but the space above is blocked" }
	}
	found.sort((a, b) => {
		const aa = viewAngleDeg(player, a)
		const bb = viewAngleDeg(player, b)
		const as = aa.deg <= TUNING.waterHeadFov && onlyHeadRayClear(dim, aa) ? 0 : 1
		const bs = bb.deg <= TUNING.waterHeadFov && onlyHeadRayClear(dim, bb) ? 0 : 1
		return as - bs
	})
	return { pos: found[0], reason: "" }
}

function waterHeadLater(id, ticks, fn) {
	const handle = system.runTimeout(fn, ticks)
	const list = waterHeadJobs.get(id) ?? []
	list.push(handle)
	waterHeadJobs.set(id, list)
}

function clearWaterHeadJobs(id) {
	const list = waterHeadJobs.get(id)
	if (!list) return
	for (const handle of list) system.clearRun(handle)
	waterHeadJobs.delete(id)
}

function endWaterHead() {
	clearWaterHeadJobs(waterHeadId)
	const player = getPlayerById(waterHeadOwner)
	if (player?.isValid) player.runCommand("stopsound @s pntmc.stalker.sting1")
	const entity = world.getEntity(waterHeadId)
	if (entity?.isValid) {
		entity.removeTag("pntmc_waterhead")
		entity.triggerEvent("pntmc:despawn")
	}
	waterHeadBusy = false
	waterHeadId = ""
	waterHeadOwner = ""
	globalEncounterLifecycle.endEncounter("waterhead", "completed")
}

function spawnWaterHead(player, debug) {
	if (!(player instanceof Player) || !player.isValid) return "no player"
	if (!isPlayerAlive(player)) return "player is dead"
	if (!debug && player.getGameMode() === GameMode.spectator) return "spectator"
	if (!debug && TUNING.waterHeadOverworld && player.dimension.id !== "minecraft:overworld") return "not in the overworld"
	if (waterHeadBusy) return "another liquid head is already out"
	const spot = findWaterHeadSpot(player)
	if (!spot.pos) return spot.reason
	const pos = spot.pos
	const dim = player.dimension
	if (!dim.isChunkLoaded(pos)) return "chunk not loaded"
	const yaw = yawToward(pos.x, pos.z, player.location.x, player.location.z)
	const entity = dim.spawnEntity(ONLY_HEAD_ID, pos)
	entity.setProperty("pntmc:mode", 1)
	entity.setProperty("pntmc:skin", Math.floor(Math.random() * 3))
	entity.setProperty("pntmc:anim", 1)
	entity.triggerEvent("pntmc:water_scare")
	entity.addTag("pntmc_waterhead")
	entity.teleport(pos, { dimension: dim, rotation: { x: 0, y: yaw } })
	waterHeadBusy = true
	waterHeadId = entity.id
	waterHeadOwner = player.id
	player.playSound("pntmc.stalker.sting1", { volume: TUNING.waterHeadStingVol, pitch: TUNING.waterHeadStingPitch })
	player.runCommand("gamerule sendcommandfeedback false")
	player.runCommand("execute as @s at @s run teleport @s ~ ~ ~ facing @e[type=pntmc:only_head,tag=pntmc_waterhead,r=25,c=1]")
	player.runCommand("gamerule sendcommandfeedback true")
	entity.removeTag("pntmc_waterhead")
	const id = entity.id
	if (!debug) {
		const wait = TUNING.waterHeadCooldownMin + Math.floor(Math.random() * (TUNING.waterHeadCooldownMax - TUNING.waterHeadCooldownMin + 1))
		player.setDynamicProperty("pntmc:wh_until", world.getAbsoluteTime() + wait)
	}
	waterHeadLater(id, TUNING.waterHeadEmergeTicks, () => {
		const live = world.getEntity(id)
		if (live?.isValid) live.setProperty("pntmc:anim", 0)
	})
	waterHeadLater(id, TUNING.waterHeadEmergeTicks + TUNING.waterHeadHoldTicks, () => {
		const live = world.getEntity(id)
		if (live?.isValid) live.setProperty("pntmc:anim", 2)
	})
	waterHeadLater(id, TUNING.waterHeadEmergeTicks + TUNING.waterHeadHoldTicks + TUNING.waterHeadBurrowTicks - 1, () => endWaterHead())
	console.warn(`[waterhead] spawn player=${player.name} x=${pos.x.toFixed(1)} y=${pos.y.toFixed(1)} z=${pos.z.toFixed(1)}`)
	return ""
}

function cancelWaterHeadFor(playerId) {
	if (!waterHeadBusy || playerId !== waterHeadOwner) return
	endWaterHead()
}

function rollWaterHeads() {
	const cfg = getStalkerConfig()
	if (!cfg.waterHeadEnabled || waterHeadBusy) return
	const now = world.getAbsoluteTime()
	let tod = 0
	try { tod = world.getTimeOfDay() } catch {}
	let day = 0
	try { day = world.getDay() } catch {}
	for (const player of world.getPlayers().filter(isGameplayPlayer)) {
		if (!isPlayerAlive(player) || player.getGameMode() === GameMode.spectator) continue
		if (!isOverworld(player.dimension)) continue
		if (now < (player.getDynamicProperty("pntmc:wh_until") ?? 0)) continue
		if (Math.random() * 100 >= cfg.waterHeadChance) {
			player.setDynamicProperty("pntmc:wh_until", now + TUNING.waterHeadFailCooldown)
			continue
		}
		const who = player
		if (!globalEncounterLifecycle.canStartEncounter({ player: who, dimension: who.dimension, timeOfDay: tod, day, type: "waterhead" }).allowed) {
			continue
		}
		const queued = queueGlobalEvent("waterhead", () => {
			if (!who.isValid || waterHeadBusy) return
			const reason = spawnWaterHead(who, false)
			if (!reason) return
			if (who.isValid) who.setDynamicProperty("pntmc:wh_until", world.getAbsoluteTime() + TUNING.waterHeadFailCooldown)
			console.warn(`[waterhead] ${reason} — player=${who.name}`)
		}, who)
		if (!queued && who.isValid) who.setDynamicProperty("pntmc:wh_until", now + TUNING.waterHeadFailCooldown)
		return
	}
}

function registerWaterHead() {
	system.runInterval(rollWaterHeads, TUNING.waterHeadRollTicks)
	world.afterEvents.playerLeave.subscribe((ev) => cancelWaterHeadFor(ev.playerId))
	world.afterEvents.entityDie.subscribe((ev) => {
		if (ev.deadEntity?.typeId !== "minecraft:player") return
		cancelWaterHeadFor(ev.deadEntity.id)
	})
	world.afterEvents.playerDimensionChange.subscribe((ev) => cancelWaterHeadFor(ev.player.id))
}

function clearBehindHold() {
	behindHold = false
	behindHoldId = ""
}

function beginBehindWhenStill(player) {
	if (!(player instanceof Player) || !player.isValid) return
	behindHold = true
	behindHoldId = player.id
	const dimId = player.dimension.id
	const check = (left) => {
		const p = getPlayerById(behindHoldId)
		if (!behindHold) return
		if (!p?.isValid || p.dimension.id !== dimId || !isPlayerAlive(p)) {
			console.warn("[stalker behind] cancelled while waiting")
			clearBehindHold()
			return
		}
		const v = p.getVelocity()
		if (Math.hypot(v.x, v.z) < TUNING.behindStillSpeed) {
			clearBehindHold()
			triggerBehindScare(p)
			return
		}
		if (left <= 1) {
			console.warn("[stalker behind] not still after 3 checks")
			clearBehindHold()
			return
		}
		system.runTimeout(() => check(left - 1), 20)
	}
	check(3)
}

function ensureBehindLookLoop() {
	if (behindLookLoop) return
	behindLookLoop = system.runInterval(() => {
		let any = false
		for (const id of [...aliveStalkerIds]) {
			const e = world.getEntity(id)
			if (!e?.isValid || e.getProperty("pntmc:mode") !== "behind") continue
			any = true
			const height = stalkerHeightForIndex(0)
			for (const p of world.getPlayers().filter(isGameplayPlayer)) {
				if (!p.isValid || p.dimension !== e.dimension) continue
				if (!isInPlayerView(p, e.location, height, 38, e.dimension)) continue
				despawnStalker(e)
				break
			}
		}
		if (!any) {
			system.clearRun(behindLookLoop)
			behindLookLoop = 0
		}
	}, TUNING.behindLookEvery)
}

export function triggerBehindScare(player) {
	if (!(player instanceof Player) || !player.isValid) return
	const dim = player.dimension
	const look = horizontalLook(player)
	const spawnX = player.location.x - look.x
	const spawnZ = player.location.z - look.z
	const spawnY = player.location.y
	spawnStalkerAt(
		dim,
		{ x: spawnX, y: spawnY, z: spawnZ },
		Math.random() * 360,
		"behind",
		0
	)
	ensureBehindLookLoop()
}

export function triggerChase(player) {
	if (!(player instanceof Player) || !player.isValid) return null
	const dim = player.dimension
	const ring = spawnRingPos(player, getStalkerConfig().chaseSpawnDistance)
	const ground = findGround(dim, ring.x, ring.y, ring.z)
	if (!ground) return null
	const entity = spawnStalkerAt(
		dim,
		{ x: ground.x + 0.5, y: ground.y, z: ground.z + 0.5 },
		Math.random() * 360,
		"chase",
		5,
		player.id
	)
	return entity?.id ?? null
}

function playBreakEventToAll(players) {
	if (!players.length) return
	let sound = BREAK_RANDOM_SOUNDS[randomInt(0, BREAK_RANDOM_SOUNDS.length - 1)]
	const sample = players[0]
	if (sample?.isValid) {
		const nearDoor = findDoorWatchSpot(sample.dimension, sample, 0, 10)
		if (nearDoor) sound = "pntmc.stalker.break_event_4"
	}
	for (const player of players) {
		if (!player.isValid) continue
		player.playSound(sound, { volume: 1, pitch: 1 })
	}
}

export function triggerBreakEvent(player) {
	if (!(player instanceof Player) || !player.isValid) return
	player.playSound(BREAK_RANDOM_SOUNDS[randomInt(0, BREAK_RANDOM_SOUNDS.length - 1)], { volume: 1, pitch: 1 })
}

function getWindowStalkLookMode(player, entity, dim) {
	if (!player?.isValid || !entity?.isValid) return null
	const eloc = entity.location
	const eye = player.getHeadLocation()
	const scale = (entity.getProperty("pntmc:window_scale_x10") ?? 20) / 10
	const top = Math.max(2, scale * 2)
	const dist = Math.hypot(
		player.location.x - eloc.x,
		player.location.y - eloc.y,
		player.location.z - eloc.z
	)
	let glass = false
	let face = false
	for (const frac of [0.35, 0.6, 0.85]) {
		const lift = top * frac
		if (!isInPlayerView(player, eloc, lift * 2, 70, dim)) continue
		const point = { x: eloc.x, y: eloc.y + lift, z: eloc.z }
		if (hasWindowBetween(dim, point, eye)) glass = true
		if (dist <= 10 && isInPlayerView(player, eloc, lift * 2, 38, dim)) face = true
	}
	if (glass) return "glass"
	if (face) return "face"
	return null
}

function runWindowStalkDoorEvent(player) {
	const door = findDoorWatchSpot(player.dimension, player, 2, 18)
	if (!door) return
	const doorEnt = spawnDoorStalkerAt(
		player.dimension,
		{ x: door.x, y: door.y, z: door.z },
		door.yaw
	)
	if (doorEnt) {
		applyStalkSpawnMeta(doorEnt, door)
		playDoorKnock(player)
	}
}

function triggerWindowStalkEvent(player, entity) {
	const breaks = [
		"pntmc.stalker.break_event_1",
		"pntmc.stalker.break_event_2",
		"pntmc.stalker.break_event_3",
		"pntmc.stalker.break_event_4"
	]
	player.playSound(breaks[Math.floor(Math.random() * breaks.length)], { volume: 1, pitch: 1 })
	if (Math.random() < TUNING.windowDoorChance) runWindowStalkDoorEvent(player)
	despawnStalker(entity)
	clearActiveStalkIf(entity)
}

function tickWindowStalkEntity(entity, playersInDim) {
	const dim = entity.dimension
	for (const player of playersInDim) {
		if (!player.isValid) continue
		const away = Math.hypot(
			player.location.x - entity.location.x,
			player.location.y - entity.location.y,
			player.location.z - entity.location.z
		)
		if (away > 32) continue
		if (horrorRoofed(dim, player.location.x, player.location.y, player.location.z)) continue
		const breaks = [
			"pntmc.stalker.break_event_1",
			"pntmc.stalker.break_event_2",
			"pntmc.stalker.break_event_3",
			"pntmc.stalker.break_event_4"
		]
		player.playSound(breaks[Math.floor(Math.random() * breaks.length)], { volume: 1, pitch: 1 })
		despawnStalker(entity)
		clearActiveStalkIf(entity)
		return
	}
	const spawnTick = entity.getDynamicProperty(SPAWN_TICK_PROP) ?? nowTick()
	const age = nowTick() - spawnTick
	const cfg = getStalkerConfig()
	let glassLook = entity.getDynamicProperty("pntmc:window_glass_look") ?? 0
	let faceLook = entity.getDynamicProperty("pntmc:window_face_look") ?? 0
	let watching = false
	for (const player of playersInDim) {
		if (!player.isValid) continue
		const mode = getWindowStalkLookMode(player, entity, dim)
		if (mode === "glass") {
			glassLook += ENTITY_TICKS
			faceLook = 0
			watching = true
			if (glassLook >= TUNING.windowGlassLookTicks) {
				triggerWindowStalkEvent(player, entity)
				return
			}
		} else if (mode === "face") {
			faceLook += ENTITY_TICKS
			glassLook = 0
			watching = true
			if (faceLook >= 20) {
				triggerWindowStalkEvent(player, entity)
				return
			}
		}
	}
	if (!watching) {
		glassLook = 0
		faceLook = 0
	}
	entity.setDynamicProperty("pntmc:window_glass_look", glassLook)
	entity.setDynamicProperty("pntmc:window_face_look", faceLook)
	if (age >= cfg.stalkLifetimeTicks) {
		despawnStalker(entity)
		clearActiveStalkIf(entity)
	}
}

function clearActiveStalkIf(entity) {
	if (spawnedStalkId === entity.id) {
		spawnedStalkId = null
		stalkActive = false
		lastStalkTick = nowTick()
	}
}

function repelPlayerFromStalker(player, entity, distance) {
	const dim = entity.dimension
	const el = entity.location
	const pl = player.location
	let dx = pl.x - el.x
	let dz = pl.z - el.z
	let len = Math.hypot(dx, dz)
	if (len < 0.5) {
		const ang = Math.random() * Math.PI * 2
		dx = Math.cos(ang)
		dz = Math.sin(ang)
		len = 1
	} else {
		dx /= len
		dz /= len
	}
	const startY = pl.y
	for (let i = 0; i < 32; i++) {
		const spread = (Math.random() - 0.5) * 1.2
		const ang = Math.atan2(dz, dx) + spread
		const dist = distance * (0.85 + Math.random() * 0.3)
		const x = pl.x + Math.cos(ang) * dist
		const z = pl.z + Math.sin(ang) * dist
		const spot = findSurvivableSpot(dim, x, startY, z, 32)
		if (!spot) continue
		player.teleport(spot, { dimension: dim })
		player.playSound("pntmc.stalker.whispering", { volume: 1 })
		player.addEffect("darkness", 100, { amplifier: 0, showParticles: false })
		return true
	}
	console.warn(`[stalker repel] no survivable spot for ${player.name}`)
	return false
}

function tickStalkEntity(entity, playersInDim) {
	const dim = entity.dimension
	const spawnTick = entity.getDynamicProperty(SPAWN_TICK_PROP) ?? nowTick()
	const age = nowTick() - spawnTick
	if (isDoorWatchEntity(entity)) {
		const lastCheck = entity.getDynamicProperty("pntmc:door_view_chk") ?? 0
		const tick = nowTick()
		if (tick - lastCheck >= DOOR_VIEW_CHECK_TICKS) {
			entity.setDynamicProperty("pntmc:door_view_chk", tick)
			if (shouldDespawnDoorWatch(dim, entity)) {
				despawnStalker(entity)
				clearActiveStalkIf(entity)
			}
		}
		return
	}
	if (isWindowStalkEntity(entity)) {
		tickWindowStalkEntity(entity, playersInDim)
		return
	}
	const cfg = getStalkerConfig()
	let nearest = null
	let nearestDist = cfg.proximityDespawn + 1
	for (const player of playersInDim) {
		if (!player.isValid) continue
		const dx = player.location.x - entity.location.x
		const dy = player.location.y - entity.location.y
		const dz = player.location.z - entity.location.z
		const dist = Math.hypot(dx, dy, dz)
		if (dist < nearestDist) {
			nearestDist = dist
			nearest = player
		}
	}
	if (nearest && nearestDist <= cfg.proximityDespawn && Math.random() < TUNING.closeNightChance) {
		// Close stalker night time manipulation disabled under safe-house policy
	}
	if (
		cfg.stalkRepelEnabled &&
		entity.getDynamicProperty("pntmc:repel_near") === true &&
		nearest &&
		nearestDist <= cfg.proximityDespawn
	) {
		if (repelPlayerFromStalker(nearest, entity, cfg.stalkRepelDistance)) {
			despawnStalker(entity)
			clearActiveStalkIf(entity)
			return
		}
	}
	if (nearest && nearestDist <= cfg.proximityDespawn) {
		nearest.addEffect("darkness", 100, { amplifier: 0, showParticles: false })
		despawnStalker(entity)
		clearActiveStalkIf(entity)
		return
	}
	if (!isDoorWatchEntity(entity) && age >= cfg.stalkLifetimeTicks) {
		despawnStalker(entity)
		clearActiveStalkIf(entity)
	}
}

function tickBehindEntity(entity, playersInDim) {
	const now = nowTick()
	const spawnTick = entity.getDynamicProperty(SPAWN_TICK_PROP) ?? now
	if (now - spawnTick >= getStalkerConfig().behindScareTicks) {
		despawnStalker(entity)
		return
	}
}

function tickChaseEntity(entity) {
	const targetId = entity.getDynamicProperty(CHASE_TARGET_PROP)
	const target = getPlayerById(typeof targetId === "string" ? targetId : "")
	if (!target || !isPlayerAlive(target)) {
		despawnStalker(entity)
		if (chaseEntityId === entity.id) {
			chaseEntityId = null
			lastChaseTick = nowTick()
		}
		return
	}
	const spawnTick = entity.getDynamicProperty(SPAWN_TICK_PROP) ?? nowTick()
	if (nowTick() - spawnTick >= chaseDurationTicks()) {
		despawnStalker(entity)
		if (chaseEntityId === entity.id) {
			chaseEntityId = null
			lastChaseTick = nowTick()
		}
		return
	}
	const dim = entity.dimension
	const eloc = entity.location
	const tloc = target.location
	const dist = Math.hypot(tloc.x - eloc.x, tloc.y - eloc.y, tloc.z - eloc.z)
	const chaseCfg = getStalkerConfig()
	if (dist <= chaseCfg.chaseAttackRange) {
		target.applyDamage(chaseCfg.chaseDamage ?? 14)
	}
	let tpTimer = entity.getDynamicProperty(TP_TIMER_PROP) ?? 0
	tpTimer += ENTITY_TICKS
	entity.setDynamicProperty(TP_TIMER_PROP, tpTimer)
	if (tpTimer < chaseIntervalTicks()) return
	entity.setDynamicProperty(TP_TIMER_PROP, 0)
	const imageIndex = entity.getProperty("pntmc:image_index") ?? 5
	const height = stalkerHeightForIndex(imageIndex)
	if (
		isInPlayerView(
			target,
			eloc,
			height,
			chaseCfg.chaseFovThreshold,
			dim
		)
	) {
		return
	}
	const dirX = eloc.x - tloc.x
	const dirY = eloc.y - tloc.y
	const dirZ = eloc.z - tloc.z
	const len = Math.hypot(dirX, dirY, dirZ) || 1
	const newDist = Math.max(0, dist - chaseCfg.chaseTeleportStep)
	const newPos = {
		x: tloc.x + (dirX / len) * newDist,
		y: tloc.y + (dirY / len) * newDist,
		z: tloc.z + (dirZ / len) * newDist
	}
	if (canBreakBlocks() && chaseCfg.blockBreakEnabled && chaseCfg.chaseBreakBlocks) breakBlocksAlongPath(dim, eloc, newPos, chaseCfg.chaseBreakAmount, chaseCfg.chaseBreakWidth)
	const ground = findGround(dim, newPos.x, newPos.y, newPos.z, 8)
	const finalPos = ground
		? { x: ground.x + 0.5, y: ground.y + STALKER_SPAWN_Y_OFFSET, z: ground.z + 0.5 }
		: newPos
	entity.teleport(finalPos, { dimension: dim })
}

function tickStalkerEntities() {
	if (aliveStalkerIds.size === 0) return
	const players = world.getPlayers().filter(isGameplayPlayer)
	if (!players.length) return
		const playersByDim = new Map()
	for (const player of players) {
		if (!player.isValid) continue
		const dimId = player.dimension.id
		if (!playersByDim.has(dimId)) playersByDim.set(dimId, [])
		playersByDim.get(dimId).push(player)
	}
	for (const id of [...aliveStalkerIds]) {
		let entity
		entity = world.getEntity(id)
		if (!entity?.isValid) {
			aliveStalkerIds.delete(id)
			continue
		}
		if (entity.typeId !== STALKER_ID && entity.typeId !== STALKER_DOOR_ID) {
			continue
		}
		const dimPlayers = playersByDim.get(entity.dimension.id) ?? []
		if (entity.typeId === STALKER_DOOR_ID) {
			tickStalkEntity(entity, dimPlayers)
			continue
		}
		let mode = "stalk"
		mode = entity.getProperty("pntmc:mode") ?? "stalk"
		if (mode === "chase") tickChaseEntity(entity)
		else if (mode === "behind") tickBehindEntity(entity, dimPlayers)
		else tickStalkEntity(entity, dimPlayers)
	}
}

function isStalkerAlive(id) {
	if (!id || !aliveStalkerIds.has(id)) return false
	const entity = world.getEntity(id)
	if (entity?.isValid) return true
	aliveStalkerIds.delete(id)
	return false
}

function resetScheduler() {
	const now = nowTick()
	serverStartTick = now
	lastStalkTick = now
	lastBehindScareTick = now
	lastChaseTick = now
	lastBreakEventTick = now
	spawnedStalkId = null
	chaseEntityId = null
	stalkActive = false
	coverPending = null
	aliveStalkerIds.clear()
	nextBreakTicks = breakEventIntervalTicks()
	nextBehindTicks = behindScareCooldownTicks()
	nextChaseTicks = chaseCooldownTicks()
	nextStalkRollTicks = stalkRollIntervalTicks()
	globalEventQueue = []
	globalEventCooldownUntil = 0
	globalEventRunnerBusy = false
	globalEventWasRunning = false
}

function tickScheduler() {
	if (serverStartTick < 0) return
	const now = nowTick()
	const players = world.getPlayers().filter(isGameplayPlayer).filter((p) => p.isValid && isOverworld(p.dimension))
	if (!players.length) return
	if (getStalkerConfig().breakEventEnabled && now - lastBreakEventTick >= nextBreakTicks) {
		queueGlobalEvent("break", () => playBreakEventToAll(players), players[0])
		lastBreakEventTick = now
		nextBreakTicks = breakEventIntervalTicks()
	}
	if (getStalkerConfig().behindEnabled && now - lastBehindScareTick >= nextBehindTicks) {
		const target = randomPlayer(players)
		if (target) queueGlobalEvent("behind", () => beginBehindWhenStill(target), target)
		lastBehindScareTick = now
		nextBehindTicks = behindScareCooldownTicks()
	}
	if (chaseEntityId) {
		if (!isStalkerAlive(chaseEntityId)) {
			chaseEntityId = null
			lastChaseTick = now
		}
	} else if (getStalkerConfig().chaseEnabled && now - lastChaseTick >= nextChaseTicks) {
		const target = randomPlayer(players)
		if (target) {
			queueGlobalEvent("chase", () => {
				const id = triggerChase(target)
				if (id) chaseEntityId = id
			}, target)
		}
		lastChaseTick = now
		nextChaseTicks = chaseCooldownTicks()
	}
	if (stalkActive && spawnedStalkId) {
		if (spawnedStalkId === "cover_pending") {
			if (!coverPending) {
				spawnedStalkId = null
				stalkActive = false
				lastStalkTick = now
			}
		} else if (!isStalkerAlive(spawnedStalkId)) {
			spawnedStalkId = null
			stalkActive = false
			lastStalkTick = now
		}
	} else if (stalkActive && !spawnedStalkId) {
		stalkActive = false
		lastStalkTick = now
	} else if (!stalkActive && now - lastStalkTick >= nextStalkRollTicks) {
		if (Math.random() < 0.75) {
			const target = randomPlayer(players)
			if (target) {
				queueGlobalEvent("stalk", () => {
					const c = getStalkerConfig()
					if (c.shadowStalkerEnabled && Math.random() * 100 < c.shadowStalkerChance) {
						spawnShadowStalker(target)
						return
					}
					if (c.onlyHeadEnabled && Math.random() * 100 < c.onlyHeadChance) {
						spawnOnlyHead(target)
						return
					}
					let started = false
					if (c.stalkCoverEnabled && Math.random() < 0.14) {
						started = startCoverPending(target).ok
					}
					if (!started) {
						let isClose = Math.random() < 0.58
						if (isClose && !c.closeEnabled) isClose = false
						if (!isClose && !c.distantEnabled) isClose = true
						if ((isClose && c.closeEnabled) || (!isClose && c.distantEnabled)) {
							const distance = isClose
								? c.closeStalkDistance
								: c.distantStalkDistance
							const id = spawnStalk(
								target,
								distance,
								isClose
									? { repelNear: true }
									: {
											minPlayerDist: c.distantMinPlayerDistance ?? 22,
											repelNear: true
										}
							)
							if (id) {
								spawnedStalkId = id
								stalkActive = true
							}
						}
					}
				}, target)
			}
		}
		lastStalkTick = now
		nextStalkRollTicks = stalkRollIntervalTicks()
	}
}

const HOLE2_ID = "pntmc:hole_stalker2"
const HOLE2_AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
const hole2Mem = new Map()
let hole2LookLoop = null

function hole2Row(id) {
	let row = hole2Mem.get(id)
	if (!row) {
		row = {
			inHole: false,
			okStreak: 0,
			failStreak: 0,
			armed: false,
			armedAt: 0,
			entityId: "",
			lookTicks: 0,
			missTicks: 0,
			cooldownUntil: 0,
			lastBlock: "",
			cache: null,
			cacheUntil: 0,
			born: 0,
			retreating: false,
			debug: false
		}
		hole2Mem.set(id, row)
	}
	return row
}

function hole2CenterOpen(block) {
	if (!block) return false
	if (TUNING.holeStalker2AirAllow.includes(block.typeId)) return true
	return block.isAir && !block.isLiquid && !block.isWaterlogged
}

function hole2Solid(block) {
	if (!block || block.isAir || block.isLiquid || block.isWaterlogged) return false
	const id = block.typeId
	if (id.includes("leaves") || id.includes("slab") || id.includes("stairs")) return false
	if (id.includes("water") || id.includes("lava")) return false
	return true
}

function hole2Counts(dim, x, y, z) {
	let card = 0
	let around = 0
	for (const [dx, dz] of HOLE2_AROUND) {
		const pos = { x: x + dx, y, z: z + dz }
		if (!dim.isChunkLoaded(pos)) return null
		if (!hole2Solid(dim.getBlock(pos))) continue
		around++
		if (Math.abs(dx) + Math.abs(dz) === 1) card++
	}
	return { card, around }
}

function evalHole2(player) {
	const dim = player.dimension
	const x = Math.floor(player.location.x)
	const feet = Math.floor(player.location.y)
	const z = Math.floor(player.location.z)
	const fail = (reason) => ({ ok: false, depth: 0, mouthY: 0, center: null, reason })
	for (const y of [feet, feet + 1]) {
		const pos = { x, y, z }
		if (!dim.isChunkLoaded(pos)) return fail("chunk not loaded")
		if (!hole2CenterOpen(dim.getBlock(pos))) return fail("not inside a hole")
		const n = hole2Counts(dim, x, y, z)
		if (!n || n.card < TUNING.holeStalker2Cardinal) return fail("not inside a hole")
	}
	let failRun = 0
	let mouthY = 0
	for (let y = feet; y < feet + TUNING.holeStalker2MaxScan; y++) {
		const pos = { x, y, z }
		if (!dim.isChunkLoaded(pos)) return fail("chunk not loaded")
		if (!hole2CenterOpen(dim.getBlock(pos))) return fail(`column blocked at Y=${y}`)
		const n = hole2Counts(dim, x, y, z)
		if (!n) return fail("chunk not loaded")
		const wall = n.card >= TUNING.holeStalker2Cardinal && n.around >= TUNING.holeStalker2Around
		if (wall) {
			failRun = 0
			continue
		}
		failRun++
		if (failRun === 1) mouthY = y
		if (failRun >= TUNING.holeStalker2MouthRun) break
	}
	if (failRun < TUNING.holeStalker2MouthRun) return fail("hole mouth not found")
	const depth = mouthY - feet
	if (depth < TUNING.holeStalker2MinDepth) return fail(`depth ${depth} < ${TUNING.holeStalker2MinDepth}`)
	for (let i = 1; i <= TUNING.holeStalker2OpenAbove; i++) {
		const pos = { x, y: mouthY + i, z }
		if (!dim.isChunkLoaded(pos)) return fail("chunk not loaded")
		if (!hole2CenterOpen(dim.getBlock(pos))) return fail(`mouth blocked at Y=${mouthY + i}`)
	}
	return {
		ok: true,
		depth,
		mouthY,
		center: { x: x + 0.5, y: mouthY + TUNING.holeStalker2YOffset, z: z + 0.5 },
		reason: ""
	}
}

function hole2LookDeg(player, loc) {
	const eye = player.getHeadLocation()
	const dx = loc.x - eye.x
	const dy = loc.y - eye.y
	const dz = loc.z - eye.z
	const dist = Math.hypot(dx, dy, dz) || 0.001
	const look = player.getViewDirection()
	const dot = (look.x * dx + look.y * dy + look.z * dz) / dist
	return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI
}

function hole2Finish(playerId) {
	const row = hole2Mem.get(playerId)
	if (!row || row.settled) return
	if (!row.entityId && !row.retreating) return
	row.settled = true
	const debug = row.debug
	row.entityId = ""
	row.retreating = false
	row.armed = false
	row.lookTicks = 0
	row.missTicks = 0
	row.debug = false
	row.settled = false
	globalEncounterLifecycle.endEncounter("holestalker2", "completed")
	if (!debug) {
		row.cooldownUntil = nowTick() + TUNING.holeStalker2Cooldown
		scheduleNext(nowTick())
	}
}

function hole2Drop(playerId) {
	const row = hole2Mem.get(playerId)
	if (!row?.entityId) return
	const entity = world.getEntity(row.entityId)
	if (entity?.isValid) entity.triggerEvent("pntmc:despawn")
	hole2Finish(playerId)
}

function hole2Retreat(playerId) {
	const row = hole2Mem.get(playerId)
	if (!row?.entityId || row.retreating) return
	const entity = world.getEntity(row.entityId)
	row.retreating = true
	row.armed = false
	if (!entity?.isValid) {
		hole2Finish(playerId)
		return
	}
	entity.triggerEvent("pntmc:hs2_retreat")
	const id = row.entityId
	system.runTimeout(() => {
		const live = world.getEntity(id)
		if (live?.isValid) live.triggerEvent("pntmc:despawn")
		const cur = hole2Mem.get(playerId)
		if (cur?.entityId === id) hole2Finish(playerId)
	}, TUNING.holeStalker2RetreatTicks)
}

function spawnHoleStalker2(player, scan, debug) {
	const row = hole2Row(player.id)
	if (row.entityId) return "hole stalker 2 is already out"
	const pos = scan.center
	if (!player.dimension.isChunkLoaded(pos)) return "chunk not loaded"
	const yaw = player.getRotation().y
	let tod = 0
	try { tod = world.getTimeOfDay() } catch {}
	let day = 0
	try { day = world.getDay() } catch {}
	if (!globalEncounterLifecycle.startEncounter("holestalker2", player, nowTick(), tod, day)) return "encounter unavailable"
	const entity = player.dimension.spawnEntity(HOLE2_ID, pos)
	entity.teleport(pos, { dimension: player.dimension, rotation: { x: 0, y: yaw } })
	player.playSound("pntmc.stalker.sting2", { volume: 1, pitch: 1 })
	row.entityId = entity.id
	row.armed = false
	row.lookTicks = 0
	row.missTicks = 0
	row.born = nowTick()
	row.retreating = false
	row.debug = !!debug
	if (hole2LookLoop === null) hole2LookLoop = system.runInterval(tickHole2Entities, TUNING.holeStalker2LookEvery)
	console.warn(`[holestalker2] spawn player=${player.name} y=${pos.y.toFixed(2)} yaw=${yaw.toFixed(0)} depth=${scan.depth}`)
	return ""
}

function hole2TryArm(player, row) {
	if (row.armed || row.entityId) return
	if (nowTick() < row.cooldownUntil) return
	if (!getStalkerConfig().holeStalker2Enabled) return
	if (!isOverworld(player.dimension)) return
	let tod = 0
	try { tod = world.getTimeOfDay() } catch {}
	let day = 0
	try { day = world.getDay() } catch {}
	if (!globalEncounterLifecycle.canStartEncounter({ player, dimension: player.dimension, timeOfDay: tod, day, type: "holestalker2" }).allowed) return
	if (isGlobalEventRunning() || encCount() > 0) return
	if (Math.random() * 100 >= getStalkerConfig().holeStalker2Chance) return
	row.armed = true
	row.armedAt = nowTick()
	console.warn(`[holestalker2] armed player=${player.name}`)
}

function tickHole2Players() {
	const now = nowTick()
	for (const player of world.getPlayers().filter(isGameplayPlayer)) {
		const row = hole2Row(player.id)
		const alive = isPlayerAlive(player) && player.getGameMode() !== GameMode.spectator
		const over = !TUNING.holeStalker2Overworld || player.dimension.id === "minecraft:overworld"
		if (!alive || !over) {
			if (row.entityId && !row.retreating) hole2Drop(player.id)
			row.inHole = false
			row.armed = false
			row.okStreak = 0
			continue
		}
		const key = `${Math.floor(player.location.x)},${Math.floor(player.location.y)},${Math.floor(player.location.z)}`
		if (key !== row.lastBlock || now >= row.cacheUntil || !row.cache) {
			row.cache = evalHole2(player)
			row.cacheUntil = now + TUNING.holeStalker2CacheTicks
			row.lastBlock = key
		}
		const scan = row.cache
		if (scan.ok) {
			row.failStreak = 0
			row.okStreak++
			if (row.okStreak >= TUNING.holeStalker2Stable && !row.inHole) {
				row.inHole = true
				hole2TryArm(player, row)
			}
		} else {
			row.okStreak = 0
			row.failStreak++
			if (row.failStreak >= TUNING.holeStalker2Stable && row.inHole) {
				row.inHole = false
				row.armed = false
				if (row.entityId && !row.retreating) hole2Retreat(player.id)
			}
		}
		if (row.armed && now - row.armedAt >= TUNING.holeStalker2ArmedTicks) row.armed = false
		if (row.armed && !row.entityId && scan.ok && player.getRotation().x <= TUNING.holeStalker2LookUp) spawnHoleStalker2(player, scan, false)
	}
}

function tickHole2Entities() {
	let any = false
	const now = nowTick()
	for (const [playerId, row] of hole2Mem) {
		if (!row.entityId) continue
		any = true
		const entity = world.getEntity(row.entityId)
		if (!entity?.isValid) {
			hole2Finish(playerId)
			continue
		}
		if (row.retreating) continue
		const player = getPlayerById(playerId)
		if (!player?.isValid || !isPlayerAlive(player) || player.dimension.id !== entity.dimension.id) {
			hole2Drop(playerId)
			continue
		}
		const dist = Math.hypot(player.location.x - entity.location.x, player.location.y - entity.location.y, player.location.z - entity.location.z)
		if (dist <= TUNING.holeStalker2Near || now - row.born >= TUNING.holeStalker2Life) {
			hole2Retreat(playerId)
			continue
		}
		const deg = hole2LookDeg(player, entity.location)
		if (deg <= TUNING.holeStalker2LookDeg) {
			row.missTicks = 0
			row.lookTicks += TUNING.holeStalker2LookEvery
			if (row.lookTicks >= TUNING.holeStalker2LookTicks) hole2Retreat(playerId)
		} else {
			row.missTicks += TUNING.holeStalker2LookEvery
			if (row.missTicks > TUNING.holeStalker2LookMiss) row.lookTicks = 0
		}
	}
	if (!any && hole2LookLoop !== null) {
		system.clearRun(hole2LookLoop)
		hole2LookLoop = null
	}
}

function hole2Forget(playerId) {
	const row = hole2Mem.get(playerId)
	if (!row) return
	row.inHole = false
	row.armed = false
	if (row.entityId && !row.retreating) hole2Drop(playerId)
	else if (row.entityId) hole2Drop(playerId)
}

function registerHoleStalker2() {
	system.runInterval(tickHole2Players, TUNING.holeStalker2CheckTicks)
	world.afterEvents.playerLeave.subscribe((ev) => hole2Forget(ev.playerId))
	world.afterEvents.entityDie.subscribe((ev) => {
		if (ev.deadEntity?.typeId !== "minecraft:player") return
		hole2Forget(ev.deadEntity.id)
	})
	world.afterEvents.playerDimensionChange.subscribe((ev) => hole2Forget(ev.player.id))
}

const STALKER_DEBUG_IDS = [
	"scanbedhide",
	"underbed1",
	"evil",
	"cave",
	"peekwindow",
	"hand",
	"holex",
	"hunter",
	"knocker",
	"encclear",
	"close",
	"distant",
	"behind",
	"chase",
	"break",
	"door",
	"window",
	"cover",
	"corner",
	"ambientwatch",
	"chicken",
	"shadow",
	"onlyhead",
	"horrorwoman",
	"icestalker",
	"waterhead",
	"holey",
	"list"
]

function stalkerDebugList() {
	return STALKER_DEBUG_IDS.join(", ")
}

function runStalkerDebug(player, eventId) {
	if (eventId === "scanbedhide") {
		scanKeysThisTick.clear()
		scanBedsAround(player.location, player.dimension, SCAN_RADIUS)
		return
	}
	if (eventId === "icestalker") {
		spawnIceDebug(player)
		return
	}
	if (eventId === "waterhead") {
		const reason = spawnWaterHead(player, true)
		if (reason) console.warn(`[waterhead] ${reason} — player=${player.name}`)
		return
	}
	if (eventId === "holey") {
		const scan = evalHole2(player)
		if (!scan.ok) {
			console.warn(`[holestalker2] ${scan.reason} — player=${player.name}`)
			return
		}
		const reason = spawnHoleStalker2(player, scan, true)
		if (reason) console.warn(`[holestalker2] ${reason} — player=${player.name}`)
		return
	}
	if (eventId === "horrorwoman") {
		spawnHorrorWoman(player, null, true)
		return
	}
	if (eventId === "onlyhead") {
		spawnOnlyHead(player)
		return
	}
	if (eventId === "shadow") {
		const light = blockLightAt(player.dimension, player.location.x, player.location.y, player.location.z)
		if (light === null) {
			console.warn(`[shadow] could not read light at your feet — player=${player.name}`)
			return
		}
		if (light > TUNING.shadowMaxLight) {
			console.warn(`[shadow] standing light is ${light}, need <= ${TUNING.shadowMaxLight} — player=${player.name}`)
			return
		}
		if (!spawnShadowStalker(player)) {
			console.warn(`[shadow] feet are dark enough but no dark spawn block — player=${player.name}`)
		}
		return
	}
	if (eventId === "chicken") {
		if (playerHasChicken(player)) {
			console.warn(`[chicken] one is already out — player=${player.name}`)
			return
		}
		spawnChickenStalker(player, player.dimension, null)
		return
	}
	if (eventId === "underbed1") {
		armUnderbed(player)
		console.warn(`[underbed] test under bed 1 — player=${player.name}`)
		return
	}
	if (eventId === "evil") return startEvilStalker(player)
	if (eventId === "cave") {
		const e = spawnCave(player)
		if (e?.isValid) e.setDynamicProperty("pntmc:debug", true)
		return e
	}
	if (eventId === "peekwindow") return spawnWindowPeek(player)
	if (eventId === "hand") return spawnHandPeek(player)
	if (eventId === "holex") return spawnHolePeek(player)
	if (eventId === "hunter") return spawnHunter(player)
	if (eventId === "knocker") return spawnKnocker(player)
	if (eventId === "encclear") return clearEnc()
	if (eventId === "close") return triggerCloseStalk(player)
	if (eventId === "distant") return triggerDistantStalk(player)
	if (eventId === "behind") return triggerBehindScare(player)
	if (eventId === "chase") return triggerChase(player)
	if (eventId === "break") return triggerBreakEvent(player)
	if (eventId === "door") return triggerDoorWatchStalk(player)
	if (eventId === "window") return triggerWindowStalk(player)
	if (eventId === "cover") {
		if (player instanceof Player && player.isValid) return startCoverPending(player, true)
		return { ok: false, message: "Invalid player." }
	}
	if (eventId === "corner") return triggerCornerStalk(player)
	if (eventId === "ambientwatch") {
		const watch = player.dimension.spawnEntity("pntmc:ambient_watch", player.location)
		watch.addTag("pntmc_debug")
	}
}

function registerStalkerDebugCommand() {
	system.beforeEvents.startup.subscribe(({ customCommandRegistry }) => {
		customCommandRegistry.registerEnum("pntmc:eventid", STALKER_DEBUG_IDS)
		customCommandRegistry.registerCommand(
			{
				name: "pntmc:stalkerdebug",
				description: "Run one stalker debug event after an optional delay in ticks.",
				permissionLevel: CommandPermissionLevel.Any,
				cheatsRequired: false,
				mandatoryParameters: [
					{ type: CustomCommandParamType.Enum, name: "pntmc:eventid" }
				],
				optionalParameters: [
					{ type: CustomCommandParamType.Integer, name: "delayTicks" }
				]
			},
			(origin, eventId, delayTicks) => {
				const gate = requireStalkerAdmin(origin)
				if (!gate.ok) return gate.result
				if (eventId === "list") {
					return { status: CustomCommandStatus.Success, message: stalkerDebugList() }
				}
				if (!STALKER_DEBUG_IDS.includes(eventId)) {
					return {
						status: CustomCommandStatus.Failure,
						message: `Unknown eventid. Valid: ${stalkerDebugList()}`
					}
				}
				const delay = delayTicks ?? 0
				if (delay < 0) return { status: CustomCommandStatus.Failure, message: "delayTicks must be >= 0." }
				const player = gate.player
				const run = () => {
					if (player.isValid) runStalkerDebug(player, eventId)
				}
				if (delay === 0) system.run(run)
				else {
					console.warn(`[stalkerdebug] ${eventId} in ${delay} ticks — player=${player.name}`)
					system.runTimeout(run, delay)
				}
				return { status: CustomCommandStatus.Success }
			}
		)
	})
}

export function registerStalker() {
	world.afterEvents.entitySpawn.subscribe((ev) => {
		const entity = ev.entity
		if (!entity?.isValid || !RELOAD_DESPAWN_IDS.has(entity.typeId)) return
		spawnedThisSession.add(entity.id)
	})
	world.afterEvents.entityLoad.subscribe((ev) => {
		const entity = ev.entity
		if (!entity?.isValid || !RELOAD_DESPAWN_IDS.has(entity.typeId)) return
		const id = entity.id
		system.run(() => {
			const live = world.getEntity(id)
			if (!despawnReloadLeftover(live)) return
			console.warn(`[reload] removed leftover ${live.typeId}`)
		})
	})
	system.run(() => {
		loadStalkerConfig()
		resetScheduler()
		sweepReloadLeftovers()
	})
	world.afterEvents.worldLoad.subscribe(() => {
		system.runTimeout(() => {
			loadStalkerConfig()
			resetScheduler()
			sweepReloadLeftovers()
		}, 1)
	})
	registerStalkerConfigCommands()
	world.afterEvents.entityDie.subscribe((ev) => {
		const dead = ev.deadEntity
		if (dead?.typeId !== "minecraft:player") return
		if (dead.id === behindHoldId) clearBehindHold()
		system.run(() => despawnChaseForTargetId(dead.id))
	})
	world.afterEvents.playerLeave.subscribe((ev) => {
		if (ev.playerId === behindHoldId) clearBehindHold()
	})
	world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
		if (ev.isFirstEvent === false) return
		const { block, player } = ev
		if (!(player instanceof Player) || !block) return
		if (!block.typeId.includes("door") || block.typeId.includes("trapdoor")) return
		if (block.permutation.getState("open_bit") === true) return
		const dim = player.dimension
		const bx = Math.floor(block.location.x)
		const by = Math.floor(block.location.y)
		const bz = Math.floor(block.location.z)
		system.run(() => {
			for (const entity of dim.getEntities({ type: STALKER_DOOR_ID })) {
				if (!doorWatchMatchesClicked(dim, entity, bx, by, bz)) continue
				despawnStalker(entity)
				clearActiveStalkIf(entity)
			}
		})
	})
	system.runInterval(tickScheduler, SCHEDULER_TICKS)
	system.runInterval(tickGlobalEventCoordinator, 20)
	system.runInterval(tickStalkerEntities, ENTITY_TICKS)
	system.runInterval(tickCoverPending, 5)
	registerStalkerDebugCommand()
}
registerAmbientSys()
registerUnderBedStalker()
registerEvilStalker()
registerBedHide()
registerStalker()
registerStalkEncounters()
registerChickenEgg()
registerHorrorWoman()
registerIceStalker()
registerWaterHead()
registerHoleStalker2()

function resetHud(player) {
	if (!player?.isValid) return
	player.onScreenDisplay.setTitle("pntmc", {
		fadeInDuration: 0,
		stayDuration: 0,
		fadeOutDuration: 0
	})
	showHudNotice(player, "pntmc")
}
world.afterEvents.entityDie.subscribe(
	({ deadEntity }) => {
		resetHud(deadEntity)
	},
	{ entityTypes: ["minecraft:player"] }
)
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
	if (!player?.isValid || isMapSurveyor(player)) return;
	if (!initialSpawn) resetHud(player)
})
world.afterEvents.playerSpawn.subscribe(({ player }) => {
	if (!player?.isValid || isMapSurveyor(player)) return;
	if (player.getDynamicProperty("pntmc:initalspawn_twixxelstalkers") === true) return
	player.setDynamicProperty("pntmc:initalspawn_twixxelstalkers", true)
	system.runTimeout(() => {
		world.sendMessage(
			"§o§7Thank You For Playing §4Twixxel's Stalkers 3.0.1 §7by §l§f@PnTMC§r"
		)
	}, 60)
})


// Action-bar writes go through the shared arbitration client (STYLE.md § Action bar):
// a lower-priority message can't overwrite a higher one, and '' clears only our own.
function showHudNotice(player, text, priority = 'event', ticks = 80) {
    if (text === '') return clearSharedHudNotice(player);
    return showSharedHudNotice(player, text, { priority, ticks });
}

export { tickCave, startTreeRetreat, tickTreePeekEntity, TUNING }


// Pending evidence belongs to Stalkers. Economy receives a server event and
// acknowledges the encounter only after the player's milestone is durable.
system.runInterval(()=>{
  for(const player of world.getAllPlayers().filter(isGameplayPlayer)){
    try{
      const raw=player.getDynamicProperty("economy:stalker_eye_contact_pending");
      if(typeof raw==="string"&&raw.length<=1024)
        system.sendScriptEvent("economy:stalker_eye_contact_retreat",raw);
    }catch{ /* Keep the outbox for the next retry if this player disconnects. */ }
  }
},200);
system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=="economy:stalker_eye_contact_ack"||event.sourceType!=="Server"||event.sourceEntity||event.sourceBlock)return;
  try{
    const ack=JSON.parse(event.message);
    const player=world.getAllPlayers().filter(isGameplayPlayer).find(p=>p.id===ack.playerId);
    const raw=player?.getDynamicProperty("economy:stalker_eye_contact_pending");
    if(typeof raw==="string"&&typeof ack.encounterId==="string"&&JSON.parse(raw).encounterId===ack.encounterId)
      player.setDynamicProperty("economy:stalker_eye_contact_pending",undefined);
  }catch{ /* Retain pending evidence for retry. */ }
});
