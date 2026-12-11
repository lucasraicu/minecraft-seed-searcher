/** Read-only access to the one authoritative claim database. Economy decides
 * teams/arena/peace; this pack enforces the native private-claim boundary. */
import { isCivicArenaCombatAuthorized } from './civic-arena-combat.js';
export function combatPlayer(source) {
    if (source?.damagingEntity?.typeId === 'minecraft:player') return source.damagingEntity;
    for (const projectile of [source?.damagingProjectile, source?.damagingEntity]) {
        if (!projectile) continue;
        try {
            const owner = projectile.getComponent('minecraft:projectile')?.owner;
            if (owner?.typeId === 'minecraft:player') return owner;
        } catch { /* No attributable player; never invent an owner. */ }
    }
    return undefined;
}
export function claimCombatDenied(victim, source, storageReady, getClaimAt, arenaContext) {
    if (victim?.typeId !== 'minecraft:player') return false;
    const attacker = combatPlayer(source);
    if (!storageReady) return !!attacker || source?.cause === 'magic';
    const protectedAt = entity => {
    const claim=getClaimAt(entity.location,entity.dimension.id);
    return claim?.flags?.pvp===false||Boolean(claim?.baseId);
  };
    // Harmful potion/effect provenance can be absent. Protected claims remain
    // protected from unattributed magic too; no guessed bounty exception.
    const denied = !attacker
        ? (source?.cause === 'magic' && protectedAt(victim))
        : (protectedAt(victim) || protectedAt(attacker));
    if (!denied) return false;
    if (arenaContext && isCivicArenaCombatAuthorized({
        victim,
        attacker,
        source,
        storageReady,
        getClaimAt,
        currentTick: arenaContext.currentTick,
        claims: arenaContext.claims,
    })) {
        return false;
    }
    return true;
}
