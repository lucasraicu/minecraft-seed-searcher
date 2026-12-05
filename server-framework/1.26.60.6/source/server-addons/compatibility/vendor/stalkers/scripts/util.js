import {isMapSurveyor,isGameplayPlayer} from './map-surveyor.js';
import { installHudNoticeClient, showSharedHudNotice, clearSharedHudNotice } from './hud-notice-client.js';
installHudNoticeClient('stalkers');
import { system, world } from "@minecraft/server"
import { getStalkerConfig } from "./config.js"
import { canBreakBlocks } from "./server-policy.js"
const UNBREAKABLE = new Set([
	"minecraft:bedrock",
	"minecraft:barrier",
	"minecraft:command_block",
	"minecraft:chain_command_block",
	"minecraft:repeating_command_block",
	"minecraft:structure_block",
	"minecraft:jigsaw",
	"minecraft:end_portal_frame",
	"minecraft:reinforced_deepslate"
])

export function randomInt(min, max) {
	return Math.floor(Math.random() * (max - min + 1)) + min
}

export function randomPlayer(players) {
	if (!players.length) return null
	return players[Math.floor(Math.random() * players.length)]
}

export function horizontalLook(player) {
	const v = player.getViewDirection()
	const len = Math.hypot(v.x, v.z)
	if (len < 1e-4) return { x: 0, z: 1 }
	return { x: v.x / len, z: v.z / len }
}
const WORLD_Y_MIN = -64
const WORLD_Y_MAX = 320

function clampWorldY(y) {
	return Math.max(WORLD_Y_MIN + 1, Math.min(WORLD_Y_MAX - 2, Math.floor(y)))
}

function safeGetBlock(dim, x, y, z) {
	const cy = clampWorldY(y)
		return dim.getBlock({ x: Math.floor(x), y: cy, z: Math.floor(z) })
}

export function isSolidGround(block) {
	if (!block || isAir(block)) return false
	const id = block.typeId
		if (block.isLiquid) return false
	if (id.includes("water") || id.includes("lava")) return false
	if (
		id.includes("button") ||
		id.includes("pressure") ||
		id.includes("sign") ||
		id.includes("torch") ||
		id.includes("flower") ||
		id.includes("sapling") ||
		id.includes("mushroom") ||
		id.includes("_rail") ||
		id.endsWith("rail")
	) {
		return false
	}
		if (block.isSolid === false) return false
	return true
}

export function findGround(dim, x, startY, z, range = 16) {
	const bx = Math.floor(x)
	const bz = Math.floor(z)
	const by = clampWorldY(startY)
	const maxDown = Math.min(range, by - WORLD_Y_MIN - 1)
	const maxUp = Math.min(range, WORLD_Y_MAX - 2 - by)
	const isStandable = (y) => {
		if (y < WORLD_Y_MIN + 1 || y > WORLD_Y_MAX - 2) return false
		const floor = safeGetBlock(dim, bx, y - 1, bz)
		const feet = safeGetBlock(dim, bx, y, bz)
		const head = safeGetBlock(dim, bx, y + 1, bz)
		if (!floor || !feet || !head) return false
		return isAir(feet) && isAir(head) && isSolidGround(floor)
	}
	for (let dy = 0; dy <= maxDown; dy++) {
		if (isStandable(by - dy)) return { x: bx, y: by - dy, z: bz }
	}
	for (let dy = 1; dy <= maxUp; dy++) {
		if (isStandable(by + dy)) return { x: bx, y: by + dy, z: bz }
	}
	return null
}

function isLavaBlock(block) {
	if (!block) return false
	const id = block.typeId
	return id?.includes("lava") ?? false
}

export function isWaterBlock(block) {
	if (!block) return false
	const id = block.typeId
	return id?.includes("water") ?? false
}

function isBodySpace(block) {
	if (!block) return true
	return isAir(block) || isWaterBlock(block)
}

function isSurvivableAt(dim, bx, y, bz) {
	const floor = safeGetBlock(dim, bx, y - 1, bz)
	const feet = safeGetBlock(dim, bx, y, bz)
	const head = safeGetBlock(dim, bx, y + 1, bz)
	if (!feet || !head) return false
	if (isLavaBlock(floor) || isLavaBlock(feet) || isLavaBlock(head)) return false
	if (!isBodySpace(feet) || !isBodySpace(head)) return false
	if (floor && isSolidGround(floor) && isAir(feet) && isAir(head)) return true
	if (isWaterBlock(feet)) return true
	return false
}

export function findSurvivableSpot(dim, x, startY, z, range = 24) {
	const bx = Math.floor(x)
	const bz = Math.floor(z)
	const by = clampWorldY(startY)
	const maxDown = Math.min(range, by - WORLD_Y_MIN - 1)
	const maxUp = Math.min(range, WORLD_Y_MAX - 2 - by)
	for (let dy = 0; dy <= maxDown; dy++) {
		const y = by - dy
		if (isSurvivableAt(dim, bx, y, bz)) {
			return { x: bx + 0.5, y: y + STALKER_SPAWN_Y_OFFSET, z: bz + 0.5 }
		}
	}
	for (let dy = 1; dy <= maxUp; dy++) {
		const y = by + dy
		if (isSurvivableAt(dim, bx, y, bz)) {
			return { x: bx + 0.5, y: y + STALKER_SPAWN_Y_OFFSET, z: bz + 0.5 }
		}
	}
	return null
}

export function isAir(block) {
	if (!block) return true
	const id = block.typeId
	return !id || id === "minecraft:air"
}

export const STALKER_SPAWN_Y_OFFSET = 0.13

export function spawnRingPos(player, distance) {
	const angle = Math.random() * Math.PI * 2
	return {
		x: player.location.x + Math.cos(angle) * distance,
		z: player.location.z + Math.sin(angle) * distance,
		y: player.location.y
	}
}

export function isInPlayerView(player, entityLoc, entityHeight, fovThreshold, dim) {
	const eye = player.getHeadLocation()
	const centerY = entityLoc.y + entityHeight * 0.5
	const toX = entityLoc.x - eye.x
	const toY = centerY - eye.y
	const toZ = entityLoc.z - eye.z
	const dist = Math.hypot(toX, toY, toZ)
	if (dist < 0.01) return true
	const look = player.getViewDirection()
	const dot =
		(look.x * toX + look.y * toY + look.z * toZ) / dist
	const angleDeg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI
	if (angleDeg >= fovThreshold) return false
	return !rayBlocked(dim, eye, { x: entityLoc.x, y: centerY, z: entityLoc.z }, dist)
}

function rayBlocked(dim, from, to, maxDist) {
	const dx = to.x - from.x
	const dy = to.y - from.y
	const dz = to.z - from.z
	const steps = Math.ceil(maxDist / 0.35)
	for (let i = 1; i <= steps; i++) {
		const t = i / steps
		const bx = Math.floor(from.x + dx * t)
		const by = Math.floor(from.y + dy * t)
		const bz = Math.floor(from.z + dz * t)
		const block = dim.getBlock({ x: bx, y: by, z: bz })
		if (block && !isAir(block) && !isSeeThrough(block.typeId)) {
			const hitDist = Math.hypot(bx + 0.5 - from.x, by + 0.5 - from.y, bz + 0.5 - from.z)
			return hitDist < maxDist - 0.5
		}
	}
	return false
}

function isSeeThrough(typeId) {
	if (!typeId || typeId === "minecraft:air") return true
	if (typeId.includes("glass") || typeId.includes("leaves") || typeId.includes("fence")) return true
	if (typeId.includes("grass") || typeId.includes("flower") || typeId.includes("fern")) return true
	return false
}

export function breakBlocksAlongPath(dim, from, to, height = 4, width = 5) {
	if (!canBreakBlocks()) return
	const dx = to.x - from.x
	const dy = to.y - from.y
	const dz = to.z - from.z
	const length = Math.hypot(dx, dy, dz)
	if (length < 0.01) return
	const stepX = dx / length
	const stepY = dy / length
	const stepZ = dz / length
	const steps = Math.floor(length / 0.5) + 1
	const renderedHeight = Math.max(0, Math.floor(height))
	const span = Math.max(1, Math.floor(width))
	const side = -Math.floor((span - 1) / 2)
	for (let i = 0; i <= steps; i++) {
		const px = from.x + stepX * i * 0.5
		const py = from.y + stepY * i * 0.5
		const pz = from.z + stepZ * i * 0.5
		for (let oy = 0; oy < renderedHeight; oy++) {
			for (let ox = 0; ox < span; ox++) {
				for (let oz = 0; oz < span; oz++) {
					const bx = Math.floor(px) + side + ox
					const by = Math.floor(py + oy)
					const bz = Math.floor(pz) + side + oz
					const block = dim.getBlock({ x: bx, y: by, z: bz })
					if (!block || isAir(block) || UNBREAKABLE.has(block.typeId)) continue
					block.setType("minecraft:air")
				}
			}
		}
	}
}

export function stalkerHeightWithTier(index, scaleTier = 0) {
	const h = stalkerHeightForIndex(index)
	if (scaleTier === 2) return h * 1.5
	if (scaleTier === 1) return h * 1.25
	return h
}

export function stalkerHeightForIndex(index) {
	switch (index) {
		case 0:
			return 5
		case 1:
			return 4
		case 2:
			return 8
		case 3:
			return 4
		case 4:
			return 4
		case 5:
			return 3
		case 6:
			return 4
		case 7:
			return 4
		case 8:
			return 4
		case 9:
			return 5
		case 10:
			return 5
		default:
			return 4
	}
}

export const STALKER_DOOR_ID = "pntmc:stalker_door"

const STYLE_PICK_WEIGHT = {
	window: 100,
	dark: 100,
	door: 100,
	elevated: 100,
	corner: 100,
	ring: 100
}
const PRIORITY_CHANCE = 0.72
const STYLE_TEXTURES = {
	window: { priority: [0, 5, 6, 7, 8, 9, 10], fallback: [0, 5, 6, 9] },
	dark: { priority: [4, 5, 6, 9, 10], fallback: [0, 1, 2, 3] },
	elevated: { priority: [1, 2, 3, 6, 9, 10], fallback: [0, 4, 5] },
	corner: { priority: [4, 5, 6, 9, 10], fallback: [0, 1, 2, 3] },
	ring: { priority: [1, 2, 3, 4, 5, 6, 9, 10], fallback: [0] }
}

const DOOR_WATCH_FAR_DESPAWN = 32
const DOOR_WATCH_FACE_FOV = 50
const DOOR_WATCH_RENDER_HEIGHT = 3.5

function getBlock(dim, x, y, z) {
		return dim.getBlock({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) })
}

function isDoorBlock(block) {
	if (!block) return false
	const id = block.typeId
	return id.includes("door") && !id.includes("trapdoor")
}

function getDoorOpenBit(block) {
	if (!block || !isDoorBlock(block)) return null
		return block.permutation.getState("open_bit")
}

function getDoorBaseCoords(dim, bx, by, bz) {
	const door = getBlock(dim, bx, by, bz)
	if (!isDoorBlock(door)) return null
		if (door.permutation.getState("upper_block_bit") === true) {
		return { x: bx, y: by - 1, z: bz }
	}
	const below = getBlock(dim, bx, by - 1, bz)
	if (isDoorBlock(below)) return { x: bx, y: by - 1, z: bz }
	return { x: bx, y: by, z: bz }
}

function findNearestDoorBlock(dim, x, y, z, radius) {
	const fx = Math.floor(x)
	const fy = Math.floor(y)
	const fz = Math.floor(z)
	let best = null
	let bestDist = radius + 1
	for (let dx = -radius; dx <= radius; dx++) {
		for (let dz = -radius; dz <= radius; dz++) {
			for (let dy = -2; dy <= 2; dy++) {
				const bx = fx + dx
				const by = fy + dy
				const bz = fz + dz
				const door = getBlock(dim, bx, by, bz)
				if (!isDoorBlock(door)) continue
				const base = getDoorBaseCoords(dim, bx, by, bz)
				if (!base) continue
				const dist = Math.hypot(base.x + 0.5 - x, base.z + 0.5 - z)
				if (dist < bestDist) {
					bestDist = dist
					best = base
				}
			}
		}
	}
	return best
}

function isWindowBlock(typeId) {
	if (!typeId || typeId === "minecraft:air") return false
	if (typeId.includes("glass") || typeId.includes("glass_pane")) return true
	if (typeId.includes("iron_bars") || typeId.includes("copper_bars")) return true
	if (typeId.includes("fence") && !typeId.includes("gate")) return true
	return false
}

function isSolidBlock(block) {
	if (!block) return false
	const id = block.typeId
	if (isAir(block)) return false
		if (block.isLiquid) return false
	if (id.includes("water") || id.includes("lava")) return false
	if (isWindowBlock(id)) return false
	if (id.includes("slab") || id.includes("stairs") || id.includes("carpet")) return true
	if (id.includes("button") || id.includes("pressure") || id.includes("sign")) return false
	return true
}

function standable(dim, bx, by, bz) {
	const floor = getBlock(dim, bx, by - 1, bz)
	const feet = getBlock(dim, bx, by, bz)
	const head = getBlock(dim, bx, by + 1, bz)
	const top = getBlock(dim, bx, by + 2, bz)
	if (!floor || !feet || !head) return false
	if (!isSolidBlock(floor)) return false
	return isAir(feet) && isAir(head) && isAir(top)
}

function stalkerStandable(dim, bx, by, bz, clearance = 6) {
	if (!standable(dim, bx, by, bz)) return false
	for (let dy = 3; dy < clearance; dy++) {
		const block = getBlock(dim, bx, by + dy, bz)
		if (block && !isAir(block)) return false
	}
	return true
}

function distHoriz(ax, az, bx, bz) {
	return Math.hypot(ax - bx, az - bz)
}

export function pickPreferredImageIndex(style) {
	const cfg = STYLE_TEXTURES[style] ?? STYLE_TEXTURES.ring
	const pool = Math.random() < PRIORITY_CHANCE ? cfg.priority : cfg.fallback
	return pool[randomInt(0, pool.length - 1)]
}

export function pickElevatedScaleTier() {
	return Math.random() < 0.5 ? 1 : 2
}

export function yawToward(fromX, fromZ, toX, toZ) {
	const dx = toX - fromX
	const dz = toZ - fromZ
	return (Math.atan2(-dx, dz) * 180) / Math.PI
}

function skyBlocked(dim, x, y, z, steps = 12) {
	for (let i = 1; i <= steps; i++) {
		const block = getBlock(dim, x, y + i, z)
		if (block && isSolidBlock(block)) return true
	}
	return false
}

export function hasWindowBetween(dim, from, to) {
	const dx = to.x - from.x
	const dy = to.y - from.y
	const dz = to.z - from.z
	const len = Math.hypot(dx, dy, dz)
	if (len < 0.6) return false
	const steps = Math.ceil(len / 0.35)
	let sawWindow = false
	for (let i = 1; i < steps; i++) {
		const t = i / steps
		const block = getBlock(
			dim,
			from.x + dx * t,
			from.y + dy * t,
			from.z + dz * t
		)
		if (!block) continue
		if (isWindowBlock(block.typeId)) sawWindow = true
		else if (isSolidBlock(block) && !isWindowBlock(block.typeId)) {
			if (sawWindow) return true
		}
	}
	return sawWindow
}

function isCornerPeek(dim, bx, by, bz) {
	const horiz = [
		[1, 0],
		[-1, 0],
		[0, 1],
		[0, -1]
	]
	let solidCount = 0
	for (const [ox, oz] of horiz) {
		const block = getBlock(dim, bx + ox, by, bz + oz)
		if (block && isSolidBlock(block) && !isAir(block)) solidCount++
	}
	return solidCount >= 2
}

function isDoorClosedAt(dim, bx, by, bz) {
	const base = getDoorBaseCoords(dim, bx, by, bz)
	if (!base) return false
	return getDoorOpenBit(getBlock(dim, base.x, base.y, base.z)) === false
}

export function findDoorWatchSpot(dim, player, minD, maxD) {
	const pl = player.location
	const px = pl.x
	const py = pl.y
	const pz = pl.z
	const radius = Math.max(14, maxD + 4)
	const minSpawnDist = Math.max(2, minD * 0.35)
		const candidates = []
	for (let dx = -radius; dx <= radius; dx++) {
		for (let dz = -radius; dz <= radius; dz++) {
			for (let dy = -3; dy <= 4; dy++) {
				const bx = Math.floor(px) + dx
				const by = Math.floor(py) + dy
				const bz = Math.floor(pz) + dz
				const door = getBlock(dim, bx, by, bz)
				if (!isDoorBlock(door)) continue
				if (!isDoorClosedAt(dim, bx, by, bz)) continue
				const doorBase = getDoorBaseCoords(dim, bx, by, bz) ?? { x: bx, y: by, z: bz }
				const doorDist = distHoriz(doorBase.x + 0.5, doorBase.z + 0.5, px, pz)
				if (doorDist > maxD + 6) continue
				const doorInView = isInPlayerView(
					player,
					{ x: doorBase.x + 0.5, y: doorBase.y, z: doorBase.z + 0.5 },
					2,
					110,
					dim
				)
				if (!doorInView && doorDist > 10) continue
				const dirs = [
					[1, 0],
					[-1, 0],
					[0, 1],
					[0, -1]
				]
				for (const [ox, oz] of dirs) {
					const sx = bx + ox
					const sz = bz + oz
					if (!standable(dim, sx, by, sz)) continue
					const spawnDist = distHoriz(sx + 0.5, sz + 0.5, px, pz)
					if (spawnDist < minSpawnDist || spawnDist > maxD + 6) continue
					const toPlayerX = px - (sx + 0.5)
					const toPlayerZ = pz - (sz + 0.5)
					if (toPlayerX * ox + toPlayerZ * oz >= 0) continue
					candidates.push({
						x: sx + 0.5,
						y: by,
						z: sz + 0.5,
						yaw: yawToward(sx + 0.5, sz + 0.5, px, pz),
						style: "door",
						score: STYLE_PICK_WEIGHT.door,
						useDoorEntity: true,
						doorBlock: doorBase
					})
				}
			}
		}
	}
	if (!candidates.length) return null
	candidates.sort((a, b) => b.score - a.score)
	return candidates[0]
}

export const WINDOW_STALK_TEXTURE_INDICES = [0, 5, 6, 7, 8, 9, 10]

export function pickWindowStalkImageIndex() {
	const pool = WINDOW_STALK_TEXTURE_INDICES
	return pool[randomInt(0, pool.length - 1)]
}

export const WINDOW_STALK_SCALE_X10 = 20

export function pickWindowEventScaleX10() {
	return WINDOW_STALK_SCALE_X10
}

function windowSpawnClear(dim, bx, by, bz) {
	const feet = getBlock(dim, bx, by, bz)
	const head = getBlock(dim, bx, by + 1, bz)
	if (!feet || !head) return false
	if (isSolidBlock(feet) && !isWindowBlock(feet.typeId)) return false
	if (isSolidBlock(head) && !isWindowBlock(head.typeId)) return false
	return true
}

function isWindowFrameBlock(block) {
	if (!block || isAir(block)) return false
	const id = block.typeId
	if (isWindowBlock(id)) return false
	return isSolidBlock(block)
}

function findLowestWindowY(dim, wx, wz, nearY, maxScan = 6) {
	let lowest = nearY
	for (let dy = 0; dy <= maxScan; dy++) {
		const y = nearY - dy
		const block = getBlock(dim, wx, y, wz)
		if (block && isWindowBlock(block.typeId)) {
			lowest = y
		} else if (dy > 0) {
			break
		}
	}
	return lowest
}

function findBottomFrameBlock(dim, wx, lowestGlassY, wz) {
	const sillY = lowestGlassY - 1
	const checks = [
		[0, 0],
		[1, 0],
		[-1, 0],
		[0, 1],
		[0, -1]
	]
	for (const [ox, oz] of checks) {
		const block = getBlock(dim, wx + ox, sillY, wz + oz)
		if (isWindowFrameBlock(block)) {
			return { x: wx + ox, y: sillY, z: wz + oz }
		}
	}
	return null
}

function resolveWindowSpawnY(dim, wx, wy, wz) {
	const lowestGlassY = findLowestWindowY(dim, wx, wz, wy)
	const frame = findBottomFrameBlock(dim, wx, lowestGlassY, wz)
	if (frame) {
		return { spawnY: frame.y, lowestGlassY, usedFrame: true }
	}
	return { spawnY: lowestGlassY, lowestGlassY, usedFrame: false }
}
const WINDOW_OUTSIDE_DISTANCES = [3]

function windowSpawnHasHeadroom(dim, bx, by, bz, clearance = 6) {
	if (!windowSpawnClear(dim, bx, by, bz)) return false
	for (let dy = 2; dy < clearance; dy++) {
		const block = getBlock(dim, bx, by + dy, bz)
		if (block && isSolidBlock(block) && !isWindowBlock(block.typeId)) return false
	}
	return true
}

function tryWindowOutsideSpawn(dim, wx, wy, wz, outOx, outOz, frameY, distances = WINDOW_OUTSIDE_DISTANCES) {
	for (const dist of distances) {
		const spawnX = wx + 0.5 + outOx * dist
		const spawnZ = wz + 0.5 + outOz * dist
		const bx = Math.floor(spawnX)
		const bz = Math.floor(spawnZ)
		if (!windowSpawnHasHeadroom(dim, bx, frameY, bz)) continue
		return { x: spawnX, y: frameY, z: spawnZ, dist }
	}
	return null
}

export function findWindowWatchSpot(dim, player, maxDist = 18, outsideDistances = WINDOW_OUTSIDE_DISTANCES) {
	const px = player.location.x
	const py = player.location.y
	const pz = player.location.z
	const eye = player.getHeadLocation()
	const radius = Math.min(8, Math.ceil(maxDist))
	const seen = new Set()
	let windowsFound = 0
	let frameBlocksFound = 0
	let clearSpots = 0
		const candidates = []
	for (let dx = -radius; dx <= radius; dx++) {
		for (let dz = -radius; dz <= radius; dz++) {
			for (let dy = -3; dy <= 4; dy++) {
				const bx = Math.floor(px) + dx
				const by = Math.floor(py) + dy
				const bz = Math.floor(pz) + dz
				const key = `${bx},${by},${bz}`
				if (seen.has(key)) continue
				seen.add(key)
				const block = getBlock(dim, bx, by, bz)
				if (!block || !isWindowBlock(block.typeId)) continue
				windowsFound++
				for (const [ox, oz] of [
					[1, 0],
					[-1, 0],
					[0, 1],
					[0, -1]
				]) {
					const playerSide =
						(px - (bx + 0.5)) * ox + (pz - (bz + 0.5)) * oz
					if (playerSide > 0.35) continue
					const { spawnY, lowestGlassY, usedFrame } = resolveWindowSpawnY(
						dim,
						bx,
						by,
						bz
					)
					if (usedFrame) frameBlocksFound++
					const spawn = tryWindowOutsideSpawn(dim, bx, by, bz, ox, oz, spawnY, outsideDistances)
					if (!spawn) continue
					clearSpots++
					const dist = Math.hypot(spawn.x - px, spawn.z - pz)
					if (dist > maxDist + 2) continue
					const stalkerMid = {
						x: spawn.x,
						y: spawn.y + 1.0,
						z: spawn.z
					}
					if (!hasWindowBetween(dim, eye, stalkerMid)) continue
					candidates.push({
						x: spawn.x,
						y: spawn.y,
						z: spawn.z,
						yaw: yawToward(spawn.x, spawn.z, px, pz),
						style: "window",
						score:
							100 -
							spawn.dist * 25 -
							(usedFrame ? 0 : 8) -
							Math.abs(lowestGlassY - by) * 3 -
							dist * 0.3,
						imageIndex: pickWindowStalkImageIndex(),
						windowBlock: { x: bx, y: lowestGlassY, z: bz },
						useDoorEntity: false
					})
				}
			}
		}
	}
	if (!candidates.length) {
		console.warn(
			`[stalker window] no spot — windows: ${windowsFound}, frames: ${frameBlocksFound}, clear outside: ${clearSpots}`
		)
		return null
	}
	candidates.sort((a, b) => b.score - a.score)
	return candidates[0]
}

export const STALK_WINDOW_PEEK_VARIANT = 4

export const STALK_WINDOW_PEEK2_VARIANT = 5

export const STALK_WINDOW_WIN_TEX_PEEK = 0

export const STALK_WINDOW_WIN_TEX_PEEK2 = 1

export const STALK_WINDOW_WIN_TEX_PEEK3 = 2

export const STALK_WINDOW_WIN_TEX_PEEK4 = 3
const STALK_WINDOW_BOTTOM_WIN_TEX = [STALK_WINDOW_WIN_TEX_PEEK, STALK_WINDOW_WIN_TEX_PEEK3]
const STALK_WINDOW_TOP_WIN_TEX = [STALK_WINDOW_WIN_TEX_PEEK2, STALK_WINDOW_WIN_TEX_PEEK4]

const STALK_WINDOW_TOP_CHANCE = 0.45

export function pickStalkWindowWinTex(slidesUp) {
	const pool = slidesUp ? STALK_WINDOW_TOP_WIN_TEX : STALK_WINDOW_BOTTOM_WIN_TEX
	return pool[randomInt(0, pool.length - 1)]
}

export function stalkWindowRenderVariant(slidesUp) {
	return slidesUp ? STALK_WINDOW_PEEK2_VARIANT : STALK_WINDOW_PEEK_VARIANT
}

function findHighestWindowY(dim, wx, wz, seedY) {
	let highest = null
	for (let dy = -4; dy <= 8; dy++) {
		const y = seedY + dy
		const block = getBlock(dim, wx, y, wz)
		if (block && isWindowBlock(block.typeId)) highest = y
	}
	return highest
}

function isRisingPassable(block) {
	if (!block || isAir(block)) return true
	const id = block.typeId
	if (isWindowBlock(id)) return false
	if (
		id.includes("leaves") ||
		id.includes("grass") ||
		id.includes("flower") ||
		id.includes("fern") ||
		id.includes("vine")
	) {
		return true
	}
	return false
}

function tryWindowTopPeekSpawn(dim, wx, highestGlassY, wz, outOx, outOz, px, pz, eye, maxDist) {
	const sideX = wx + outOx
	const sideZ = wz + outOz
	const cy = highestGlassY
	if (!isRisingPassable(getBlock(dim, sideX, cy, sideZ))) return null
	if (!isRisingPassable(getBlock(dim, sideX, cy + 1, sideZ))) return null
	if (!isRisingPassable(getBlock(dim, sideX, cy - 1, sideZ))) return null
	const spawnX = sideX + 0.5
	const spawnY = highestGlassY - 0.48
	const spawnZ = sideZ + 0.5
	const dist = Math.hypot(spawnX - px, spawnZ - pz)
	if (dist > maxDist + 2) return null
	const stalkerMid = { x: spawnX, y: spawnY + 1.0, z: spawnZ }
	if (!hasWindowBetween(dim, eye, stalkerMid)) return null
	return {
		x: spawnX,
		y: spawnY,
		z: spawnZ,
		yaw: yawToward(spawnX, spawnZ, px, pz),
		slidesUp: true,
		score: 110 - dist * 0.3 + highestGlassY * 0.5
	}
}

export function findStalkWindowPeekSpot(dim, player, maxDist = 24) {
	const px = player.location.x
	const py = player.location.y
	const pz = player.location.z
	const eye = player.getHeadLocation()
	const radius = Math.min(8, Math.ceil(maxDist))
	const seen = new Set()
		const bottomCandidates = []
		const topCandidates = []
	for (let dx = -radius; dx <= radius; dx++) {
		for (let dz = -radius; dz <= radius; dz++) {
			for (let dy = -3; dy <= 4; dy++) {
				const bx = Math.floor(px) + dx
				const by = Math.floor(py) + dy
				const bz = Math.floor(pz) + dz
				const key = `${bx},${by},${bz}`
				if (seen.has(key)) continue
				seen.add(key)
				const block = getBlock(dim, bx, by, bz)
				if (!block || !isWindowBlock(block.typeId)) continue
				for (const [ox, oz] of [
					[1, 0],
					[-1, 0],
					[0, 1],
					[0, -1]
				]) {
					const playerSide = (px - (bx + 0.5)) * ox + (pz - (bz + 0.5)) * oz
					if (playerSide > 0.35) continue
					const { spawnY, lowestGlassY, usedFrame } = resolveWindowSpawnY(
						dim,
						bx,
						by,
						bz
					)
					const spawn = tryWindowOutsideSpawn(dim, bx, by, bz, ox, oz, spawnY)
					if (spawn) {
						const dist = Math.hypot(spawn.x - px, spawn.z - pz)
						if (dist <= maxDist + 2) {
							const stalkerMid = {
								x: spawn.x,
								y: spawn.y + 1.0,
								z: spawn.z
							}
							if (hasWindowBetween(dim, eye, stalkerMid)) {
								bottomCandidates.push({
									x: spawn.x,
									y: spawn.y,
									z: spawn.z,
									yaw: yawToward(spawn.x, spawn.z, px, pz),
									slidesUp: false,
									score:
										100 -
										spawn.dist * 25 -
										(usedFrame ? 0 : 8) -
										Math.abs(lowestGlassY - by) * 3 -
										dist * 0.3
								})
							}
						}
					}
					const highestGlassY = findHighestWindowY(dim, bx, bz, by)
					if (highestGlassY !== null) {
						const top = tryWindowTopPeekSpawn(
							dim,
							bx,
							highestGlassY,
							bz,
							ox,
							oz,
							px,
							pz,
							eye,
							maxDist
						)
						if (top) topCandidates.push(top)
					}
				}
			}
		}
	}
	const pickBest = (list) => {
		if (!list.length) return null
		list.sort((a, b) => b.score - a.score)
		return list[0]
	}
	const bestBottom = pickBest(bottomCandidates)
	const bestTop = pickBest(topCandidates)
	const preferTop = Math.random() < STALK_WINDOW_TOP_CHANCE
	const spot = preferTop ? bestTop ?? bestBottom : bestBottom ?? bestTop
	if (!spot) {
		console.warn(`[stalkEnc window] no peek spot`)
		return null
	}
	spot.winTex = pickStalkWindowWinTex(spot.slidesUp)
	spot.variant = stalkWindowRenderVariant(spot.slidesUp)
	if (spot.slidesUp) {
		if (spot.winTex === STALK_WINDOW_WIN_TEX_PEEK2) {
			const peek2YOffsets = [-0.2, -0.3, -0.75]
			spot.y += peek2YOffsets[randomInt(0, peek2YOffsets.length - 1)]
		} else {
			const topYOffsets = [-0.2, -0.5, -1, -0.75]
			spot.y += topYOffsets[randomInt(0, topYOffsets.length - 1)]
		}
	} else {
		const bottomYOffsets = [0.2, 0.3, 0.5, 0.75]
		spot.y += bottomYOffsets[randomInt(0, bottomYOffsets.length - 1)]
	}
	return spot
}

function isLadderBlock(block) {
	if (!block) return false
	const id = block.typeId
	return id === "minecraft:ladder" || id.endsWith(":ladder")
}

function isShaftWallAt(dim, x, y, z) {
	const b = getBlock(dim, x, y, z)
	return !!b && !isAir(b)
}

function ladderFacingXZ(facing) {
	switch (facing) {
		case 2:
			return { x: 0, z: -1 }
		case 3:
			return { x: 0, z: 1 }
		case 4:
			return { x: -1, z: 0 }
		case 5:
			return { x: 1, z: 0 }
		default:
			return { x: 0, z: 1 }
	}
}

function getLadderFacing(block) {
		return block.permutation.getState("facing_direction") ?? 3
}

function isLadderShaftSpot(dim, x, y, z) {
	const ladder = getBlock(dim, x, y, z)
	if (!isLadderBlock(ladder)) return null
	const facing = getLadderFacing(ladder)
	const open = ladderFacingXZ(facing)
	const wall = { x: -open.x, z: -open.z }
	if (!isShaftWallAt(dim, x + wall.x, y, z + wall.z)) return null
	if (!isAir(getBlock(dim, x + open.x, y, z + open.z))) return null
	if (!isAir(getBlock(dim, x + open.x, y + 1, z + open.z))) return null
	let walls = 0
	for (const [dx, dz] of [
		[1, 0],
		[-1, 0],
		[0, 1],
		[0, -1]
	]) {
		if (dx === open.x && dz === open.z) continue
		if (isShaftWallAt(dim, x + dx, y, z + dz)) walls++
	}
	if (walls !== 2 && walls !== 4) return null
	const below = getBlock(dim, x, y - 1, z)
	const above = getBlock(dim, x, y + 1, z)
	if (!isLadderBlock(below) && !isLadderBlock(above)) return null
	return { facing, open, wall }
}

export function findHandPeekSpot(dim, player, radius = 20) {
	const pl = player.location
	const candidates = []
	const px = Math.floor(pl.x)
	const py = Math.floor(pl.y)
	const pz = Math.floor(pl.z)
	const r = Math.floor(radius)
	for (let dx = -r; dx <= r; dx++) {
		for (let dz = -r; dz <= r; dz++) {
			for (let dy = -6; dy <= 8; dy++) {
				const x = px + dx
				const y = py + dy
				const z = pz + dz
				const shaft = isLadderShaftSpot(dim, x, y, z)
				if (!shaft) continue
				const dist = Math.hypot(x + 0.5 - pl.x, y + 0.5 - pl.y, z + 0.5 - pl.z)
				if (dist < 3 || dist > radius) continue
				const open = shaft.open
				const sx = x + 0.5 + open.x * 0.28
				const sy = y + 0.5
				const sz = z + 0.5 + open.z * 0.28
				const yaw = (Math.atan2(open.x, open.z) * 180) / Math.PI
				candidates.push({
					x: sx,
					y: sy,
					z: sz,
					yaw,
					spawnY: y + 0.5,
					score: 100 - dist
				})
			}
		}
	}
	if (!candidates.length) {
		console.warn(`[stalkEnc hand] no ladder shaft spot`)
		return null
	}
	candidates.sort((a, b) => b.score - a.score)
	return candidates[0]
}

function isHoleSolidAt(dim, x, y, z) {
	const b = getBlock(dim, x, y, z)
	return !!b && !isAir(b)
}

export function evaluateHoleSpot(dim, x, y, z, pl, radius) {
	const here = getBlock(dim, x, y, z)
	if (!here || !isAir(here)) return null
	if (!isHoleSolidAt(dim, x, y + 1, z)) return null
	if (!isHoleSolidAt(dim, x, y - 1, z)) return null
	const north = isHoleSolidAt(dim, x, y, z - 1)
	const south = isHoleSolidAt(dim, x, y, z + 1)
	const east = isHoleSolidAt(dim, x + 1, y, z)
	const west = isHoleSolidAt(dim, x - 1, y, z)
	const nsSolid = north && south
	const ewSolid = east && west
	let openDir = null
	if (nsSolid && !ewSolid) {

		const eAir = !east
		const wAir = !west
		if (!eAir && !wAir) return null
		let ox
		if (eAir && wAir) ox = pl.x >= x + 0.5 ? 1 : -1
		else ox = eAir ? 1 : -1
		openDir = { x: ox, z: 0 }
	} else if (ewSolid && !nsSolid) {

		const nAir = !north
		const sAir = !south
		if (!nAir && !sAir) return null
		let oz
		if (nAir && sAir) oz = pl.z >= z + 0.5 ? 1 : -1
		else oz = sAir ? 1 : -1
		openDir = { x: 0, z: oz }
	} else {
		return null
	}
	const sx = x + 0.5 + openDir.x * 0.3
	const sy = y + 0.5
	const sz = z + 0.5 + openDir.z * 0.3
	const dist = Math.hypot(sx - pl.x, sy - pl.y, sz - pl.z)
	if (dist < 3 || dist > radius) return null
	const yaw = (Math.atan2(openDir.x, openDir.z) * 180) / Math.PI
	return { x: sx, y: sy, z: sz, yaw, spawnY: y + 0.5, score: 100 - dist }
}

function pickFromStyleMatches(matches) {
	if (!matches.length) return null
	const total = matches.reduce((s, m) => s + (STYLE_PICK_WEIGHT[m.style] ?? 100), 0)
	let roll = Math.random() * total
	for (const m of matches) {
		roll -= STYLE_PICK_WEIGHT[m.style] ?? 100
		if (roll <= 0) return m
	}
	return matches[matches.length - 1]
}

function classifyCandidate(dim, player, ground, minD, maxD, requiredStyle = null) {
	const cfg = getStalkerConfig()
	const pl = player.location
	const dist = distHoriz(ground.x + 0.5, ground.z + 0.5, pl.x, pl.z)
	if (dist < minD || dist > maxD) return null
	const loc = { x: ground.x, y: ground.y, z: ground.z }
	const ringIndex = pickPreferredImageIndex("ring")
	if (!isInPlayerView(player, loc, stalkerHeightWithTier(ringIndex, 0), 100, dim)) {
		return null
	}
		const matches = []
	const elevatedMin = cfg.stalkElevatedMinBlocks ?? 2
	const elevated = ground.y >= Math.floor(pl.y) + elevatedMin
	const low = ground.y <= Math.floor(pl.y) - 1
	const dark = skyBlocked(dim, ground.x, ground.y, ground.z) || low
	const eye = player.getHeadLocation()
	const window = hasWindowBetween(dim, loc, eye)
	const corner = isCornerPeek(dim, ground.x, ground.y, ground.z)
	if (cfg.stalkWindowEnabled && window) {
		matches.push({
			style: "window",
			yOff: 0,
			imageIndex: pickWindowStalkImageIndex()
		})
	}
	if (cfg.stalkDarkEnabled && dark) {
		matches.push({
			style: "dark",
			yOff: -0.6,
			imageIndex: pickPreferredImageIndex("dark")
		})
	}
	if (cfg.stalkElevatedEnabled && elevated) {
		const idx = pickPreferredImageIndex("elevated")
		matches.push({
			style: "elevated",
			yOff: 0,
			imageIndex: idx,
			scaleTier: pickElevatedScaleTier()
		})
	}
	if (cfg.stalkCornerEnabled && corner) {
		matches.push({
			style: "corner",
			yOff: -0.4,
			imageIndex: pickPreferredImageIndex("corner"),
			cornerGeo: true
		})
	}
	if (!matches.length && cfg.stalkRingEnabled && !requiredStyle) {
		matches.push({ style: "ring", yOff: 0, imageIndex: ringIndex })
	}
	if (!matches.length) return null
	const best = requiredStyle
		? matches.find((m) => m.style === requiredStyle) ?? null
		: pickFromStyleMatches(matches)
	if (!best) return null
	const viewH = stalkerHeightWithTier(best.imageIndex, best.scaleTier ?? 0)
	if (!isInPlayerView(player, loc, viewH, 100, dim)) return null
	const spawnY = Math.floor(ground.y + best.yOff)
	if (!stalkerStandable(dim, ground.x, spawnY, ground.z)) return null
	return {
		x: ground.x + 0.5,
		y: ground.y + best.yOff,
		z: ground.z + 0.5,
		yaw: yawToward(ground.x + 0.5, ground.z + 0.5, pl.x, pl.z),
		style: best.style,
		score: STYLE_PICK_WEIGHT[best.style] ?? 100,
		imageIndex: best.imageIndex,
		cornerGeo: best.cornerGeo === true,
		scaleTier: best.scaleTier ?? 0,
		useDoorEntity: false
	}
}

function pickWeighted(candidates) {
	if (!candidates.length) return null
	const top = candidates.slice(0, 6)
	const total = top.reduce((s, c) => s + c.score, 0)
	let roll = Math.random() * total
	for (const c of top) {
		roll -= c.score
		if (roll <= 0) return c
	}
	return top[0]
}

export function findStalkPlacement(player, targetDistance, options = {}) {
	if (!player?.isValid) return null
	const dim = player.dimension
	const defaultMin = Math.max(5, targetDistance * 0.45)
	const minD =
		options.minPlayerDist != null
			? Math.max(options.minPlayerDist, defaultMin)
			: defaultMin
	const maxD = targetDistance * 1.1
	const preferFar = options.minPlayerDist != null
	const attempts = options.attempts ?? (preferFar ? 55 : 40)
	const candidates = []
	const cfg = getStalkerConfig()
	if (cfg.stalkDoorEnabled) {
		const doorMax = Math.min(maxD, cfg.stalkDoorMaxDistance ?? 14)
		if (doorMax >= minD) {
			const door = findDoorWatchSpot(dim, player, minD, doorMax)
			if (door) candidates.push(door)
		}
	}
	const look = horizontalLook(player)
	for (let i = 0; i < attempts; i++) {
		const angle = Math.random() * Math.PI * 2
		const dist = preferFar
			? minD + Math.pow(Math.random(), 0.45) * (maxD - minD)
			: minD + Math.random() * (maxD - minD)
		let x = player.location.x + Math.cos(angle) * dist
		let z = player.location.z + Math.sin(angle) * dist
		let y = player.location.y
		if (Math.random() < 0.28) {
			y += randomInt(2, 6)
		}
		if (Math.random() < 0.35) {
			x += look.x * randomInt(2, 6)
			z += look.z * randomInt(2, 6)
		}
		const ground = findGround(dim, x, y, z, 18)
		if (!ground) continue
		if (!stalkerStandable(dim, ground.x, ground.y, ground.z)) continue
		const c = classifyCandidate(dim, player, ground, minD, maxD)
		if (!c) continue
		if (preferFar && c.cornerGeo) continue
		candidates.push(c)
	}
	if (!candidates.length) return null
	return pickWeighted(candidates)
}

const TREE_SEARCH_RADIUS = 20
const MIN_TRUNK_LOGS = 3
const MIN_LEAVES_NEAR_TREE = 6
const BEHIND_DISTANCE = 0.85
const SIDE_DISTANCE = 1.05
const MIN_TREE_DISTANCE = 1.22

function isTreeLogId(typeId) {
	if (!typeId) return false
	if (typeId.includes("planks") || typeId.includes("wooden") || typeId.includes("woodland")) return false
	if (typeId.includes("log")) return true
	if (typeId.includes("wood")) return true
	if (typeId.includes("stem") || typeId.includes("hyphae")) return true
	return false
}

function isLeavesId(typeId) {
	return !!(typeId && typeId.includes("leaves"))
}

function isTreeLogBlock(block) {
	return !!(block && isTreeLogId(block.typeId))
}

function isLeavesBlock(block) {
	return !!(block && isLeavesId(block.typeId))
}

function isSupportGround(block) {
	if (!block || isAir(block)) return false
	if (isLeavesBlock(block) || isTreeLogBlock(block)) return false
	return true
}

function findTreeBase(dim, x, y, z) {
	let cy = y
	while (cy > -64) {
		const below = getBlock(dim, x, cy - 1, z)
		if (!isTreeLogBlock(below)) return { x, y: cy, z }
		cy--
	}
	return { x, y: cy, z }
}

function countVerticalLogs(dim, base) {
	let count = 0
	for (let i = 0; i < 10; i++) {
		if (!isTreeLogBlock(getBlock(dim, base.x, base.y + i, base.z))) break
		count++
	}
	return count
}

function countLeavesNearTree(dim, base, trunkLogs) {
	let count = 0
	const topY = base.y + Math.max(1, trunkLogs - 1)
	for (let dx = -3; dx <= 3; dx++) {
		for (let dy = -1; dy <= 4; dy++) {
			for (let dz = -3; dz <= 3; dz++) {
				if (isLeavesBlock(getBlock(dim, base.x + dx, topY + dy, base.z + dz))) count++
			}
		}
	}
	return count
}

function hasSolidSupportAround(dim, cx, cy, cz) {
	let support = 0
	for (let dx = -1; dx <= 1; dx++) {
		for (let dz = -1; dz <= 1; dz++) {
			const b = getBlock(dim, cx + dx, cy, cz + dz)
			if (isSupportGround(b)) support++
		}
	}
	return support >= 2
}

function hasFlatGroundAroundTree(dim, base) {
	const groundY = base.y - 1
	for (let ox = -2; ox <= 2; ox++) {
		for (let oz = -2; oz <= 2; oz++) {
			const ground = getBlock(dim, base.x + ox, groundY, base.z + oz)
			if (!isSupportGround(ground)) return false
			if (ox !== 0 || oz !== 0) {
				const space = getBlock(dim, base.x + ox, groundY + 1, base.z + oz)
				if (space && !isAir(space) && isTreeLogBlock(space)) return false
				if (space && !isAir(space) && !isLeavesBlock(space)) {

										if (space.isSolid) return false
				}
			}
		}
	}
	return true
}

function isRealTree(dim, base) {
	const trunkLogs = countVerticalLogs(dim, base)
	if (trunkLogs < MIN_TRUNK_LOGS) return false
	if (!hasSolidSupportAround(dim, base.x, base.y - 1, base.z)) return false
	if (!hasFlatGroundAroundTree(dim, base)) return false
	return countLeavesNearTree(dim, base, trunkLogs) >= MIN_LEAVES_NEAR_TREE
}

function isFreeStandingSpot(dim, x, y, z) {
	const feet = getBlock(dim, x, y, z)
	const head = getBlock(dim, x, y + 1, z)
	const ground = getBlock(dim, x, y - 1, z)
	if (!isAir(feet) || !isAir(head)) return false
	if (!isSupportGround(ground)) return false
	return hasSolidSupportAround(dim, x, y - 1, z)
}

function findGroundSpot(dim, x, startY, z) {
	for (let y = startY + 1; y >= startY - 3; y--) {
		if (isFreeStandingSpot(dim, x, y, z)) return { x, y, z }
	}
	return null
}

function isFarEnoughFromTree(x, z, treeX, treeZ) {
	const dx = x - treeX
	const dz = z - treeZ
	return dx * dx + dz * dz >= MIN_TREE_DISTANCE * MIN_TREE_DISTANCE
}

function findSafeBehindTree(dim, tree, playerX, playerY, playerZ, sideSign) {
	const treeX = tree.x + 0.5
	const treeZ = tree.z + 0.5
	let tx = playerX - treeX
	let tz = playerZ - treeZ
	const len = Math.hypot(tx, tz)
	if (len < 0.001) {
		tx = 1
		tz = 0
	} else {
		tx /= len
		tz /= len
	}

	const bx = -tx
	const bz = -tz
	const sx = -tz
	const sz = tx
	const x = treeX + bx * BEHIND_DISTANCE + sx * SIDE_DISTANCE * sideSign
	const z = treeZ + bz * BEHIND_DISTANCE + sz * SIDE_DISTANCE * sideSign
	if (!isFarEnoughFromTree(x, z, treeX, treeZ)) return null
	const ground = findGroundSpot(dim, Math.floor(x), tree.y, Math.floor(z))
	if (!ground) return null
	if (ground.y < playerY - 2 || ground.y > playerY + 5) return null
	if (!isAir(getBlock(dim, Math.floor(x), ground.y, Math.floor(z)))) return null
	if (!isAir(getBlock(dim, Math.floor(x), ground.y + 1, Math.floor(z)))) return null
	return {
		x,
		y: ground.y,
		z,
		yaw: yawToward(x, z, playerX, playerZ),
		kind: "pillar",
		treeX: tree.x,
		treeY: tree.y,
		treeZ: tree.z
	}
}

function listRealTrees(player) {
	const dim = player.dimension
	const pl = player.location
	const px = Math.floor(pl.x)
	const py = Math.floor(pl.y)
	const pz = Math.floor(pl.z)
	const r = TREE_SEARCH_RADIUS
	const trees = []
	const seen = new Set()
	for (let dx = -r; dx <= r; dx++) {
		for (let dz = -r; dz <= r; dz++) {
			for (let dy = -3; dy <= 6; dy++) {
				const bx = px + dx
				const by = py + dy
				const bz = pz + dz
				if (!isTreeLogBlock(getBlock(dim, bx, by, bz))) continue
				const base = findTreeBase(dim, bx, by, bz)
				const key = `${base.x},${base.y},${base.z}`
				if (seen.has(key)) continue
				seen.add(key)
				if (!isRealTree(dim, base)) continue
				const dist = distHoriz(base.x + 0.5, base.z + 0.5, pl.x, pl.z)
				trees.push({ ...base, dist })
			}
		}
	}
	return trees
}

function spotBehindTree(dim, tree, pl) {
	return (
		findSafeBehindTree(dim, tree, pl.x, pl.y, pl.z, 1) ??
		findSafeBehindTree(dim, tree, pl.x, pl.y, pl.z, -1) ??
		findSafeBehindTree(dim, tree, pl.x, pl.y, pl.z, 0)
	)
}

export function findTreePeekSpot(player) {
	if (!player?.isValid) return null
	const dim = player.dimension
	const pl = player.location
	const trees = listRealTrees(player)
	if (!trees.length) return null
	trees.sort((a, b) => a.dist - b.dist)
	const order = []
	const mid = Math.floor(trees.length / 2)
	order.push(trees[mid])
	for (let i = 0; i < trees.length; i++) {
		if (i !== mid) order.push(trees[i])
	}
	for (const tree of order) {
		const spot = spotBehindTree(dim, tree, pl)
		if (spot) return spot
	}
	return null
}

export function findTreePeekSpotAtTree(player, treeX, treeY, treeZ) {
	if (!player?.isValid) return null
	return (
		findSafeBehindTree(player.dimension, { x: treeX, y: treeY, z: treeZ }, player.location.x, player.location.y, player.location.z, 1) ??
		findSafeBehindTree(player.dimension, { x: treeX, y: treeY, z: treeZ }, player.location.x, player.location.y, player.location.z, -1) ??
		findSafeBehindTree(player.dimension, { x: treeX, y: treeY, z: treeZ }, player.location.x, player.location.y, player.location.z, 0)
	)
}

export function findStalkPlacementForStyle(player, targetDistance, style, options = {}) {
	if (!player?.isValid) return null
	if (style === "window") {
		return findWindowWatchSpot(
			player.dimension,
			player,
			Math.min(targetDistance * 1.15, 22)
		)
	}
	const dim = player.dimension
	const defaultMin = Math.max(5, targetDistance * 0.45)
	const minD =
		options.minPlayerDist != null
			? Math.max(options.minPlayerDist, defaultMin)
			: defaultMin
	const maxD = targetDistance * 1.1
	const attempts = options.attempts ?? 80
	const candidates = []
	const look = horizontalLook(player)
	for (let i = 0; i < attempts; i++) {
		const angle = Math.random() * Math.PI * 2
		const dist = minD + Math.random() * (maxD - minD)
		let x = player.location.x + Math.cos(angle) * dist
		let z = player.location.z + Math.sin(angle) * dist
		let y = player.location.y
		if (Math.random() < 0.35) {
			x += look.x * randomInt(2, 6)
			z += look.z * randomInt(2, 6)
		}
		const ground = findGround(dim, x, y, z, 18)
		if (!ground) continue
		if (!stalkerStandable(dim, ground.x, ground.y, ground.z)) continue
		const c = classifyCandidate(dim, player, ground, minD, maxD, style)
		if (c?.style === style) candidates.push(c)
	}
	if (!candidates.length) return null
	return pickWeighted(candidates)
}

export function storeDoorWatchBlock(entity, doorBlock) {
	if (!entity?.isValid || !doorBlock) return
		entity.setDynamicProperty("pntmc:door_block_x", doorBlock.x)
	entity.setDynamicProperty("pntmc:door_block_y", doorBlock.y)
	entity.setDynamicProperty("pntmc:door_block_z", doorBlock.z)
}

export function shouldDespawnDoorWatch(dim, entity) {
	if (!entity?.isValid) return true
	if (isDoorWatchDoorOpen(dim, entity)) return true
	const eloc = entity.location
	let nearestDist = Infinity
	let faceToFace = false
	for (const player of world.getPlayers().filter(isGameplayPlayer)) {
		if (!player.isValid || player.dimension !== dim) continue
		const pl = player.location
		const dist = Math.hypot(pl.x - eloc.x, pl.y - eloc.y, pl.z - eloc.z)
		if (dist < nearestDist) nearestDist = dist
		if (
			isInPlayerView(
				player,
				eloc,
				DOOR_WATCH_RENDER_HEIGHT,
				DOOR_WATCH_FACE_FOV,
				dim
			)
		) {
			faceToFace = true
		}
	}
	if (nearestDist === Infinity) return true
	if (nearestDist > DOOR_WATCH_FAR_DESPAWN) return true
	return faceToFace
}

export function isDoorWatchDoorOpen(dim, entity) {
	if (!entity?.isValid) return false
	let x = entity.getDynamicProperty("pntmc:door_block_x")
	let y = entity.getDynamicProperty("pntmc:door_block_y")
	let z = entity.getDynamicProperty("pntmc:door_block_z")
	if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") {
		const loc = entity.location
		const found = findNearestDoorBlock(dim, loc.x, loc.y, loc.z, 3)
		if (!found) return false
		x = found.x
		y = found.y
		z = found.z
	}
	const base = getDoorBaseCoords(dim, x, y, z) ?? { x, y, z }
	if (getDoorOpenBit(getBlock(dim, base.x, base.y, base.z)) === true) return true
	for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
		const neighbor = getBlock(dim, base.x + ox, base.y, base.z + oz)
		if (!isDoorBlock(neighbor)) continue
		const wing = getDoorBaseCoords(dim, base.x + ox, base.y, base.z + oz)
		if (!wing) continue
		if (getDoorOpenBit(getBlock(dim, wing.x, wing.y, wing.z)) === true) return true
	}
	return false
}

export function doorWatchMatchesClicked(dim, entity, bx, by, bz) {
	if (!isDoorWatchEntity(entity)) return false
	const clicked = getDoorBaseCoords(dim, bx, by, bz)
	if (!clicked) return false
	let x = entity.getDynamicProperty("pntmc:door_block_x")
	let y = entity.getDynamicProperty("pntmc:door_block_y")
	let z = entity.getDynamicProperty("pntmc:door_block_z")
	if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return false
	const watched = getDoorBaseCoords(dim, x, y, z) ?? { x, y, z }
	if (clicked.x === watched.x && clicked.y === watched.y && clicked.z === watched.z) return true
	if (clicked.y !== watched.y) return false
	const dx = Math.abs(clicked.x - watched.x)
	const dz = Math.abs(clicked.z - watched.z)
	return (dx === 1 && dz === 0) || (dx === 0 && dz === 1)
}

export function storeWindowBlock(entity, windowBlock) {
	if (!entity?.isValid || !windowBlock) return
		entity.setDynamicProperty("pntmc:window_block_x", windowBlock.x)
	entity.setDynamicProperty("pntmc:window_block_y", windowBlock.y)
	entity.setDynamicProperty("pntmc:window_block_z", windowBlock.z)
}

export function applyWindowStalkSetup(entity, placement) {
	if (!entity?.isValid) return
	const scaleX10 = pickWindowEventScaleX10()
		entity.addTag("pntmc_window_stalk")
		entity.setProperty("pntmc:window_stalk", true)
		entity.setProperty("pntmc:window_scale_x10", scaleX10)
	if (placement?.windowBlock) storeWindowBlock(entity, placement.windowBlock)
}

export function isWindowStalkEntity(entity) {
	return !!entity?.isValid && entity.hasTag("pntmc_window_stalk")
}

export function applyStalkSpawnMeta(entity, placement) {
	if (!entity?.isValid) return
		entity.setDynamicProperty("pntmc:spawn_style", placement.style)
	if (entity.typeId === STALKER_DOOR_ID) {
		if (placement.doorBlock) storeDoorWatchBlock(entity, placement.doorBlock)
		return
	}
		entity.setProperty("pntmc:corner_geo", placement.cornerGeo === true)
		entity.setProperty("pntmc:scale_tier", placement.scaleTier ?? 0)
	if (placement.style === "window" && placement.windowBlock) {
		applyWindowStalkSetup(entity, placement)
	}
}

export function isDoorWatchEntity(entity) {
	if (!entity?.isValid) return false
	return entity.typeId === STALKER_DOOR_ID
}

export function playDoorKnock(player) {
	if (!player?.isValid) return
		player.playSound("pntmc.stalker.break_event_4", { volume: 1, pitch: 1 })
}

const SCARE_UI_CLEAR_TICKS = 70

function showHudJumpscare(player, uiKey) {
	if (!player?.isValid || !uiKey) return
	// The scare payload is drawn by the Stalkers RP HUD. Clear it afterwards only if it is
	// still ours: a newer message from another pack must not be wiped (STYLE.md).
	const token = showSharedHudNotice(player, uiKey, { priority: "event", ticks: SCARE_UI_CLEAR_TICKS + 10 })
	if (!token) return
	const playerId = player.id
	system.runTimeout(() => {
		for (const p of world.getAllPlayers().filter(isGameplayPlayer)) {
			if (p.id !== playerId || !p.isValid) continue
			clearSharedHudNotice(p, token)
			return
		}
	}, SCARE_UI_CLEAR_TICKS)
}

export function showUnderBedJumpscareUi(player) {
	showHudJumpscare(player, "pntmcstkbed")
}

export function showEvilStalkerJumpscareUi(player) {
	showHudJumpscare(player, "pntmcstkevil")
}

