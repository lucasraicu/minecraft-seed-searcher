/**
 * Border wall particles
 *
 * Each wall is a row of 16-block-wide, 384-block-tall billboards, tiled from
 * the wall's own start so they end exactly at the corners. Only the part of
 * a wall near the player is drawn, and only for that player.
 *
 * Everything that varies is passed to the particle files as Molang
 * variables (ported from Chunk Visualizer 1.3.0):
 *   wb_r/g/b, wb_a - tint and opacity
 *   wb_life, wb_fade - lifetime and crossfade, so each refresh fades into
 *                      the next instead of blinking
 *   wb_phase - where the scrolling texture starts, from the server tick, so a
 *              new particle carries on the scroll where the old one was
 *   wb_speed - texture rows scrolled a second; 0 for a still wall
 *   wb_w - half the tile width, so the last tile of a wall that isn't a
 *          whole number of tiles long (during a timed resize) is cut short
 *          instead of overshooting the corner
 * @module WallRenderer
 */

import { MolangVariableMap, system } from '@minecraft/server';
import { WALL, BORDER_COLORS, RESIZE_COLORS } from './constants.js';

const HALF_TILE = WALL.TILE / 2;

/** Tiles shorter than this are skipped rather than drawn as slivers. */
const MIN_TILE = 0.05;

/**
 * Particle ids for a style: one for walls running north-south, one for east-west.
 * @param {string} style
 * @returns {{ns: string, ew: string}}
 */
function particleIds(style) {
    const base = !style || style === 'default' ? 'worldborder:worldborder' : `worldborder:worldborder_${style}`;
    return { ns: base, ew: `${base}_ew` };
}

/**
 * Whether a wall is due a redraw on this pass of the wall loop. Still walls
 * refresh every WALL.REFRESH_TICKS, moving ones every WALL.MOVING_REFRESH_TICKS.
 * @param {number} pass - Count of wall loop passes
 * @param {boolean} moving
 */
export function isWallDue(pass, moving) {
    const ticks = moving ? WALL.MOVING_REFRESH_TICKS : WALL.REFRESH_TICKS;
    return pass % Math.max(1, Math.round(ticks / WALL.LOOP_TICKS)) === 0;
}

/**
 * Draw a border's walls near a player.
 * @param {import('@minecraft/server').Player} player
 * @param {{centerX: number, centerZ: number, size: number}} geometry - Size is centre-to-side, in blocks
 * @param {object} settings - Region settings (style, colour, opacity)
 * @param {number} direction - -1 while shrinking, 1 while growing, 0 when still
 */
export function drawWalls(player, geometry, settings, direction) {
    const moving = direction !== 0;
    const refreshTicks = moving ? WALL.MOVING_REFRESH_TICKS : WALL.REFRESH_TICKS;
    const fade = moving ? WALL.MOVING_FADE_SECONDS : WALL.FADE_SECONDS;

    const color = direction < 0 ? RESIZE_COLORS.SHRINKING
        : direction > 0 ? RESIZE_COLORS.GROWING
        : BORDER_COLORS.VALUES[settings.particleColor] ?? BORDER_COLORS.VALUES.blue;

    // Tints stay at or below 1: each particle is clipped at 1 before it is
    // added to the screen, so brighter tints would make the crossfade pulse.
    const vars = new MolangVariableMap();
    vars.setFloat('variable.wb_r', color.red);
    vars.setFloat('variable.wb_g', color.green);
    vars.setFloat('variable.wb_b', color.blue);
    vars.setFloat('variable.wb_a', settings.particleOpacity ?? 1.0);
    vars.setFloat('variable.wb_life', refreshTicks / 20 + fade);
    vars.setFloat('variable.wb_fade', fade);
    const animated = settings.particleAnimated !== false;
    vars.setFloat('variable.wb_phase', animated ? (system.currentTick % WALL.SCROLL_LOOP_TICKS) / 20 : 0);
    vars.setFloat('variable.wb_speed', animated ? WALL.SCROLL_SPEED : 0);
    vars.setFloat('variable.wb_w', HALF_TILE);

    const ids = particleIds(settings.particleStyle);
    const { centerX, centerZ, size } = geometry;
    const playerX = player.location.x;
    const playerZ = player.location.z;
    const visibility = WALL.VISIBILITY_CHUNKS * WALL.TILE;

    const east = centerX + size;
    const west = centerX - size;
    const south = centerZ + size;
    const north = centerZ - size;

    // Walls running north-south (east and west), then east-west (south and north)
    for (const x of [east, west]) {
        if (Math.abs(x - playerX) <= visibility) {
            drawWall(player, ids.ns, vars, north, south, playerZ, (along) => ({ x, z: along }));
        }
    }
    for (const z of [south, north]) {
        if (Math.abs(z - playerZ) <= visibility) {
            drawWall(player, ids.ew, vars, west, east, playerX, (along) => ({ x: along, z }));
        }
    }
}

/**
 * Draw the tiles of one wall within reach of the player.
 * @param {import('@minecraft/server').Player} player
 * @param {string} particleId
 * @param {MolangVariableMap} vars - wb_w is changed for a short last tile and put back
 * @param {number} wallMin - Where the wall starts, along its length
 * @param {number} wallMax - Where the wall ends
 * @param {number} playerAlong - Player position along the wall
 * @param {(along: number) => {x: number, z: number}} position - Map a point along the wall to x/z
 */
function drawWall(player, particleId, vars, wallMin, wallMax, playerAlong, position) {
    const reach = WALL.SEGMENT_CHUNKS * WALL.TILE;
    const length = wallMax - wallMin;
    const tiles = Math.ceil(length / WALL.TILE - 1e-6);
    const first = Math.max(0, Math.floor((playerAlong - reach - wallMin) / WALL.TILE));
    const last = Math.min(tiles - 1, Math.floor((playerAlong + reach - wallMin) / WALL.TILE));

    for (let tile = first; tile <= last; tile++) {
        const start = wallMin + tile * WALL.TILE;
        const tileLength = Math.min(WALL.TILE, wallMax - start);
        if (tileLength < MIN_TILE) continue;

        const short = tileLength < WALL.TILE;
        if (short) vars.setFloat('variable.wb_w', tileLength / 2);

        const { x, z } = position(start + tileLength / 2);
        try {
            player.spawnParticle(particleId, { x, y: WALL.SPAWN_Y, z }, vars);
        } catch {
            // Chunk not loaded
        }

        if (short) vars.setFloat('variable.wb_w', HALF_TILE);
    }
}
