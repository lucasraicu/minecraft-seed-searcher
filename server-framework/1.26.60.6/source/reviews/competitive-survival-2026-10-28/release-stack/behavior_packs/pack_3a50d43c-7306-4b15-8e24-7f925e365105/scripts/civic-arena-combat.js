export const CIVIC_ARENA_COMBAT_EVENT = 'economy:civic_arena_combat';
export const MAX_CIVIC_ARENA_MESSAGE_BYTES = 2048;
export const MAX_CIVIC_ARENA_LEASE_TICKS = 40;
const ALLOWED_DIMENSIONS = new Set(['minecraft:overworld', 'minecraft:nether', 'minecraft:the_end']);
const ACTIVE_KEYS = new Set([
    'version', 'action', 'sessionId', 'matchId', 'tick', 'expiresTick',
    'dimension', 'bounds', 'sections', 'fighters',
]);
const CLEAR_KEYS = new Set(['version', 'action', 'sessionId', 'tick', 'matchId']);

let activeLease = null;
const clearedSessions = new Map();
const MAX_CLEARED_SESSIONS = 64;

function recordSessionClear(sessionId, tick, matchId) {
    const prev = clearedSessions.get(sessionId);
    if (prev) {
        if (tick < prev.tick) return;
        clearedSessions.delete(sessionId);
        if (tick === prev.tick) {
            const mergedMatchId = prev.matchId === undefined || matchId === undefined || prev.matchId !== matchId
                ? undefined
                : matchId;
            clearedSessions.set(sessionId, { tick, matchId: mergedMatchId });
            return;
        }
    } else if (clearedSessions.size >= MAX_CLEARED_SESSIONS) {
        const oldestKey = clearedSessions.keys().next().value;
        if (oldestKey !== undefined) clearedSessions.delete(oldestKey);
    }
    clearedSessions.set(sessionId, { tick, matchId });
}

export function resetCivicArenaCombat() {
    activeLease = null;
    clearedSessions.clear();
}

export function getCivicArenaCombatLease() {
    return activeLease;
}

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyAllowedKeys(obj, allowed) {
    for (const key of Object.keys(obj)) {
        if (!allowed.has(key)) return false;
    }
    return true;
}

function isFinitePoint(loc) {
    return Boolean(loc) && Number.isFinite(loc.x) && Number.isFinite(loc.y) && Number.isFinite(loc.z);
}

function parseBox(raw, bounds) {
    if (!Array.isArray(raw)) return null;
    let minX, minY, minZ, maxX, maxY, maxZ;
    if (raw.length === 6) {
        [minX, minY, minZ, maxX, maxY, maxZ] = raw;
    } else if (raw.length === 4 && bounds) {
        [minX, minZ, maxX, maxZ] = raw;
        minY = bounds.min.y;
        maxY = bounds.max.y;
    } else {
        return null;
    }
    if (![minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite)) return null;
    if (minX >= maxX || minY >= maxY || minZ >= maxZ) return null;
    if (Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minZ), Math.abs(maxZ)) > 30000000) return null;
    if (minY < -64 || maxY > 319) return null;
    if (maxX - minX > 64 || maxY - minY > 64 || maxZ - minZ > 64) return null;
    if (bounds) {
        if (minX < bounds.min.x || maxX > bounds.max.x ||
            minY < bounds.min.y || maxY > bounds.max.y ||
            minZ < bounds.min.z || maxZ > bounds.max.z) {
            return null;
        }
    }
    return Object.freeze({
        min: Object.freeze({ x: minX, y: minY, z: minZ }),
        max: Object.freeze({ x: maxX, y: maxY, z: maxZ }),
    });
}

function insideBox(loc, box) {
    return isFinitePoint(loc) &&
        loc.x >= box.min.x && loc.x <= box.max.x &&
        loc.y >= box.min.y && loc.y <= box.max.y &&
        loc.z >= box.min.z && loc.z <= box.max.z;
}

function isInsidePit(loc, lease) {
    if (!insideBox(loc, lease.bounds)) return false;
    if (!lease.sections) return true;
    return lease.sections.some(section => insideBox(loc, section));
}

function findRegisteredArenaClaim(claims, expectedDimension) {
    if (!Array.isArray(claims)) return null;
    const matches = claims.filter(c =>
        c &&
        c.id === 'civic:arena' &&
        c.owner === 'Server' &&
        c.civicManaged === true &&
        c.civicKind === 'arena' &&
        !c.baseId
    );
    if (matches.length !== 1) return null;
    const claim = matches[0];
    const dim = claim.dimension || 'minecraft:overworld';
    if (expectedDimension && dim !== expectedDimension) return null;
    if (claim.flags?.pvp !== false) return null;
    if (!claim.min || !claim.max || ![claim.min.x, claim.min.z, claim.max.x, claim.max.z].every(Number.isSafeInteger)) {
        return null;
    }
    if (claim.baseY !== undefined && !Number.isSafeInteger(claim.baseY)) return null;
    return claim;
}

function isCivicTownOrArenaClaim(claim) {
    return Boolean(
        claim &&
        claim.owner === 'Server' &&
        claim.civicManaged === true &&
        (claim.civicKind === 'arena' || claim.civicKind === 'town') &&
        !claim.baseId
    );
}

/**
 * Ingests a trusted server-only scriptevent updating or clearing the active
 * arena combat projection. Rejects untrusted, malformed, oversized, stale,
 * cross-dimension, or unbacked payloads without widening claim permissions.
 */
export function handleCivicArenaCombatEvent(event, currentTick, claims, storageReady) {
    if (!event || event.id !== CIVIC_ARENA_COMBAT_EVENT) return false;
    if (event.sourceType !== 'Server' || event.sourceEntity || event.sourceBlock) return false;
    if (typeof event.message !== 'string' || event.message.length === 0 || event.message.length > MAX_CIVIC_ARENA_MESSAGE_BYTES) {
        return false;
    }

    let data;
    try {
        data = JSON.parse(event.message);
    } catch {
        return false;
    }

    if (!isPlainObject(data) || data.version !== 1) return false;
    if (typeof data.sessionId !== 'string' || data.sessionId.length < 1 || data.sessionId.length > 128) return false;
    if (!Number.isSafeInteger(data.tick) || data.tick < 0) return false;

    if (data.action === 'CLEAR') {
        if (!hasOnlyAllowedKeys(data, CLEAR_KEYS)) return false;
        if (data.matchId !== undefined && (typeof data.matchId !== 'string' || data.matchId.length < 1 || data.matchId.length > 64)) {
            return false;
        }
        if (Number.isSafeInteger(currentTick) && currentTick >= 0 && data.tick > currentTick) {
            return false;
        }
        if (activeLease && activeLease.sessionId === data.sessionId && data.tick < activeLease.tick) {
            return false;
        }
        const prevCleared = clearedSessions.get(data.sessionId);
        if (prevCleared && data.tick < prevCleared.tick) {
            return false;
        }
        recordSessionClear(data.sessionId, data.tick, data.matchId);
        if (data.matchId === undefined || !activeLease || activeLease.matchId === data.matchId || activeLease.sessionId === data.sessionId) {
            activeLease = null;
        }
        return true;
    }

    if (data.action !== 'ACTIVE') return false;
    if (!hasOnlyAllowedKeys(data, ACTIVE_KEYS)) return false;
    if (storageReady !== true) return false;
    if (!Number.isSafeInteger(currentTick) || currentTick < 0) return false;
    if (data.tick > currentTick) return false;
    if (!Number.isSafeInteger(data.expiresTick) || data.expiresTick < data.tick ||
        (data.expiresTick - data.tick) > MAX_CIVIC_ARENA_LEASE_TICKS || currentTick > data.expiresTick) {
        return false;
    }
    if (activeLease && activeLease.sessionId === data.sessionId && data.tick < activeLease.tick) {
        return false;
    }
    if (typeof data.matchId !== 'string' || data.matchId.length < 1 || data.matchId.length > 64) return false;
    const prevCleared = clearedSessions.get(data.sessionId);
    if (prevCleared && (
        data.tick < prevCleared.tick ||
        (data.tick === prevCleared.tick && (prevCleared.matchId === undefined || prevCleared.matchId === data.matchId))
    )) {
        return false;
    }
    if (!ALLOWED_DIMENSIONS.has(data.dimension)) return false;

    const arenaClaim = findRegisteredArenaClaim(claims, data.dimension);
    if (!arenaClaim) return false;

    const bounds = parseBox(data.bounds, null);
    if (!bounds) return false;
    if (bounds.min.x < arenaClaim.min.x || bounds.max.x > arenaClaim.max.x ||
        bounds.min.z < arenaClaim.min.z || bounds.max.z > arenaClaim.max.z) {
        return false;
    }
    if (typeof arenaClaim.baseY === 'number' && bounds.min.y < arenaClaim.baseY - 35) {
        return false;
    }

    let sections = null;
    if (data.sections !== undefined) {
        if (!Array.isArray(data.sections) || data.sections.length < 1 || data.sections.length > 64) return false;
        sections = [];
        for (const rawSection of data.sections) {
            const parsed = parseBox(rawSection, bounds);
            if (!parsed) return false;
            sections.push(parsed);
        }
        sections = Object.freeze(sections);
    }

    if (!Array.isArray(data.fighters) || data.fighters.length < 2 || data.fighters.length > 8) return false;
    const fighters = new Map();
    const teams = new Set();
    for (const entry of data.fighters) {
        if (!Array.isArray(entry) || entry.length !== 2) return false;
        const [entityId, team] = entry;
        if (typeof entityId !== 'string' || entityId.length < 1 || entityId.length > 64 || fighters.has(entityId)) return false;
        if (typeof team !== 'string' || team.length < 1 || team.length > 32) return false;
        fighters.set(entityId, team);
        teams.add(team);
    }
    if (teams.size < 2) return false;

    activeLease = Object.freeze({
        sessionId: data.sessionId,
        matchId: data.matchId,
        tick: data.tick,
        expiresTick: data.expiresTick,
        dimension: data.dimension,
        bounds,
        sections,
        fighters,
    });
    return true;
}

export function isSafeArenaMagicCause(source) {
    if (source?.cause !== 'magic') return false;
    if (source?.damagingProjectile) {
        const typeId = source.damagingProjectile.typeId;
        if (typeId !== 'minecraft:splash_potion' && typeId !== 'minecraft:lingering_potion') return false;
    }
    return true;
}

export function isSafeArenaCombatCause(source) {
    const cause = source?.cause;
    if (cause === 'entityAttack' && !source?.damagingProjectile && !source?.isProjectile) {
        return 'melee';
    }
    if (cause === 'projectile' && (Boolean(source?.damagingProjectile) || Boolean(source?.isProjectile) || Boolean(source?.damagingEntity))) {
        return 'projectile';
    }
    return undefined;
}

/**
 * Re-verifies the active lease, tick window, registered civic:arena claim,
 * exact pit geometry, live positions, narrow source-native causes, and
 * participant rosters before permitting arena pit combat inside claims.
 */
export function isCivicArenaCombatAuthorized({ victim, attacker, source, storageReady, getClaimAt, currentTick, claims }) {
    if (storageReady !== true || !activeLease) return false;
    if (!Number.isSafeInteger(currentTick) || currentTick < activeLease.tick || currentTick > activeLease.expiresTick) {
        return false;
    }
    if (victim?.typeId !== 'minecraft:player' || victim?.isValid === false || typeof victim?.id !== 'string') {
        return false;
    }
    if (victim.dimension?.id !== activeLease.dimension || !isFinitePoint(victim.location)) return false;

    const arenaClaim = findRegisteredArenaClaim(claims, activeLease.dimension);
    if (!arenaClaim) return false;

    const victimClaim = getClaimAt(victim.location, victim.dimension.id);
    if (!victimClaim || victimClaim.id !== arenaClaim.id || victimClaim.civicManaged !== true || victimClaim.civicKind !== 'arena' || victimClaim.baseId) {
        return false;
    }
    if (!isInsidePit(victim.location, activeLease)) return false;

    const victimTeam = activeLease.fighters.get(victim.id);
    if (!victimTeam) return false;

    if (isSafeArenaMagicCause(source)) {
        if (attacker) {
            if (attacker.typeId !== 'minecraft:player' || attacker.isValid === false) return false;
            const attackerDim = attacker.dimension?.id;
            if (!attackerDim || !isFinitePoint(attacker.location)) return false;
            const attackerClaim = getClaimAt(attacker.location, attackerDim);
            if (attackerClaim && !isCivicTownOrArenaClaim(attackerClaim)) return false;
        }
        return true;
    }

    const combatKind = isSafeArenaCombatCause(source);
    if (!combatKind) return false;
    if (!attacker || attacker.typeId !== 'minecraft:player' || attacker.isValid === false || typeof attacker.id !== 'string') {
        return false;
    }
    if (attacker.id === victim.id) return false;
    if (attacker.dimension?.id !== activeLease.dimension || !isFinitePoint(attacker.location)) return false;

    const attackerClaim = getClaimAt(attacker.location, attacker.dimension.id);
    if (!attackerClaim || attackerClaim.id !== arenaClaim.id || attackerClaim.civicManaged !== true || attackerClaim.civicKind !== 'arena' || attackerClaim.baseId) {
        return false;
    }
    if (!isInsidePit(attacker.location, activeLease)) return false;

    const attackerTeam = activeLease.fighters.get(attacker.id);
    if (!attackerTeam || attackerTeam === victimTeam) return false;

    return true;
}
