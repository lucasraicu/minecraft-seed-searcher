/**
 * Utility functions for BedrockWorldBorder
 * @module utils
 */

import { LiquidType } from '@minecraft/server';

/**
 * Gets the dimension key from a dimension ID
 * @param {string} dimensionId - The full dimension ID
 * @returns {string} The dimension key
 */
export function getDimensionKey(dimensionId) {
    if (dimensionId.includes('nether')) return 'nether';
    if (dimensionId.includes('end')) return 'end';
    return 'overworld';
}

/**
 * Validates and parses numeric input
 * @param {any} value - The value to validate
 * @param {number} min - Minimum allowed value
 * @param {number} max - Maximum allowed value
 * @param {string} fieldName - Name of the field for error messages
 * @returns {{valid: boolean, value?: number, error?: string}}
 */
export function validateNumericInput(value, min, max, fieldName) {
    const num = typeof value === 'string' ? parseInt(value) : value;

    if (isNaN(num)) {
        return { valid: false, error: `${fieldName} must be a valid number.` };
    }

    if (num < min || num > max) {
        return { valid: false, error: `${fieldName} must be between ${min} and ${max}.` };
    }

    return { valid: true, value: num };
}

/**
 * Parses an on/off style boolean from text
 * @param {string} value
 * @returns {boolean|null} null if unrecognised
 */
export function parseBoolean(value) {
    const v = String(value ?? '').trim().toLowerCase();
    if (['on', 'true', '1', 'yes', 'enable', 'enabled'].includes(v)) return true;
    if (['off', 'false', '0', 'no', 'disable', 'disabled'].includes(v)) return false;
    return null;
}

/**
 * Whether a player can stand with their feet or head in this block: air,
 * water, or something water would wash away (grass, flowers, torches...).
 * @param {import('@minecraft/server').Block|undefined} block
 */
function isPassable(block) {
    if (!block) return false;
    const typeId = block.typeId || '';
    if (typeId.includes('fire') || typeId === 'minecraft:magma_block' || typeId.includes('portal') || typeId.includes('gateway') || (block.isLiquid && typeId !== 'minecraft:water' && typeId !== 'minecraft:flowing_water')) return false;
    if (block.isAir) return true;
    if (block.isLiquid) return block.typeId === 'minecraft:water' || block.typeId === 'minecraft:flowing_water';
    try {
        return block.canBeDestroyedByLiquidSpread(LiquidType.Water);
    } catch {
        return false;
    }
}

/**
 * Whether a player can stand on top of this block.
 * @param {import('@minecraft/server').Block|undefined} block
 */
function isGround(block) {
    const typeId = block?.typeId || '';
    if (typeId.includes('fire') || typeId === 'minecraft:magma_block' || typeId.includes('portal') || typeId.includes('gateway')) return false;
    return !!block && !block.isAir && !block.isLiquid && !isPassable(block);
}

/**
 * Read blocks in one column, returning undefined for unloaded chunks and
 * heights outside the world.
 * @param {import('@minecraft/server').Dimension} dimension
 * @param {number} x
 * @param {number} z
 */
function columnReader(dimension, x, z) {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    const { min, max } = dimension.heightRange;
    return (by) => {
        if (by < min || by >= max) return undefined;
        try {
            return dimension.getBlock({ x: bx, y: by, z: bz });
        } catch {
            return undefined;
        }
    };
}

/**
 * Nearest height above or below `y` in column (x, z) with ground underfoot
 * and two free blocks to stand in. getTopmostBlock isn't used: in the Nether
 * it is the bedrock roof.
 * @param {import('@minecraft/server').Dimension} dimension
 * @param {number} x
 * @param {number} z
 * @param {number} y - Height to search out from
 * @param {number} range - How far up and down to search
 * @returns {number|null} Feet height, or null if there is none in range (or the column isn't loaded)
 */
export function findGround(dimension, x, z, y, range) {
    const block = columnReader(dimension, x, z);
    const startY = Math.floor(y);
    for (let offset = 0; offset <= range; offset++) {
        for (const by of offset === 0 ? [startY] : [startY + offset, startY - offset]) {
            if (isGround(block(by - 1)) && isPassable(block(by)) && isPassable(block(by + 1))) {
                return by;
            }
        }
    }
    return null;
}

/**
 * Pick the height to put a player at in column (x, z).
 *
 * If there is room for them at their current height (open ground, a cave,
 * mid-air while flying), they stay at it, so nobody is lifted out of a mine
 * or dropped out of the sky. Otherwise the nearest spot with ground
 * underfoot is used (see findGround).
 * @param {import('@minecraft/server').Dimension} dimension
 * @param {number} x
 * @param {number} z
 * @param {number} y - The player's current height
 * @param {number} range - How far up and down to search
 * @returns {number|null} Feet height, or null if the column isn't loaded or has no room
 */
export function findSafeY(dimension, x, z, y, range) {
    const block = columnReader(dimension, x, z);
    const startY = Math.floor(y);
    const feet = block(startY);
    if (feet) {
        if (isPassable(feet) && isPassable(block(startY + 1))) return y;
    } else {
        const { min, max } = dimension.heightRange;
        // Unloaded column: can't tell yet
        if (startY >= min && startY < max) return null;
    }
    return findGround(dimension, x, z, y, range);
}

/**
 * Parse a duration such as "90", "30s", "10m", "1.5h" or "1h30m".
 * A bare number is seconds.
 * @param {string} text
 * @returns {number|null} Milliseconds, or null if it isn't a positive duration
 */
export function parseDuration(text) {
    const value = String(text ?? '').trim().toLowerCase().replace(/\s+/g, '');
    if (!value) return null;
    if (/^\d+(\.\d+)?$/.test(value)) {
        const seconds = parseFloat(value);
        return seconds > 0 ? Math.round(seconds * 1000) : null;
    }
    const units = { h: 3600000, m: 60000, s: 1000 };
    let total = 0;
    let rest = value;
    const part = /^(\d+(?:\.\d+)?)([hms])/;
    while (rest) {
        const match = rest.match(part);
        if (!match) return null;
        total += parseFloat(match[1]) * units[match[2]];
        rest = rest.slice(match[0].length);
    }
    return total > 0 ? Math.round(total) : null;
}

/**
 * Format milliseconds for people, e.g. "1h 5m", "12m 30s", "45s".
 * @param {number} ms
 * @returns {string}
 */
export function formatDuration(ms) {
    let seconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(seconds / 3600);
    seconds -= hours * 3600;
    const minutes = Math.floor(seconds / 60);
    seconds -= minutes * 60;
    if (hours) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
    if (minutes) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
    return `${seconds}s`;
}

/**
 * Sanitizes player name input
 * @param {string} name
 * @returns {string}
 */
export function sanitizePlayerName(name) {
    return name.trim().substring(0, 16);
}