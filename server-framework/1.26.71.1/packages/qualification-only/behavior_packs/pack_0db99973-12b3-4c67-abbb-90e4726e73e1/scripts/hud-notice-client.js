// Shared action-bar arbitration client for vendor packs (STYLE.md § Notices).
//
// Canonical copy. Vendor packs that write the action bar get an identical copy in
// their scripts/ folder; tests/hud_notice_client_test.mjs keeps every copy in sync.
// The rules match Economy's src/runtime/hud_notice.ts:
//   - priorities, highest first: critical, event (default), direction
//   - take the bar only when no lease is active or your priority is at least the
//     active one (newest wins at equal priority)
//   - clear the bar only while you still own the lease
// Every write is announced on `economy:hud_notice`, and every pack keeps the same
// lease table from those announcements. Without Economy installed, writes still work.
import { system, ScriptEventSource } from '@minecraft/server';

export const HUD_NOTICE_EVENT = 'economy:hud_notice';
export const HUD_PRIORITY_RANK = Object.freeze({ direction: 1, event: 2, critical: 3 });
export const MAX_NOTICE_TICKS = 100;

const leases = new Map();
let installedSource;
let nextToken = 1;

function tick() { return Number(system.currentTick) || 0; }

function current(id) {
    const lease = leases.get(id);
    if (!lease) return undefined;
    if (lease.until <= tick()) { leases.delete(id); return undefined; }
    return lease;
}

/** Drop every expired lease, so players who left don't stay in the table. */
function pruneExpired() {
    const now = tick();
    for (const [id, lease] of leases) if (lease.until <= now) leases.delete(id);
}

function announce(player, message) {
    const payload = JSON.stringify(message);
    try {
        if (typeof system.sendScriptEvent === 'function') system.sendScriptEvent(HUD_NOTICE_EVENT, payload);
        else player.dimension.runCommand(`scriptevent ${HUD_NOTICE_EVENT} ${payload}`);
    } catch { /* Economy absent: local arbitration still applies. */ }
}

/** Parse an announcement; undefined when malformed. Same rules as Economy's parser. */
export function parseHudNoticeMessage(message) {
    if (typeof message !== 'string' || message.length > 512) return undefined;
    let data;
    try { data = JSON.parse(message); } catch { return undefined; }
    if (!data || typeof data !== 'object' || typeof data.player !== 'string' || !data.player) return undefined;
    const source = data.source === undefined ? 'unknown' : data.source;
    if (typeof source !== 'string' || !/^[a-z0-9_.:-]{1,32}$/.test(source)) return undefined;
    if (data.release === true) return source === 'unknown' ? undefined : { kind: 'release', player: data.player, source };
    const priority = data.priority === undefined ? 'event' : data.priority;
    if (!Object.prototype.hasOwnProperty.call(HUD_PRIORITY_RANK, priority)) return undefined;
    if (!Number.isInteger(data.ticks) || data.ticks < 1 || data.ticks > MAX_NOTICE_TICKS) return undefined;
    return { kind: 'reserve', player: data.player, ticks: data.ticks, priority, source };
}

/** Subscribe once per pack. `source` names this pack in announcements, e.g. 'grave'. */
export function installHudNoticeClient(source) {
    if (installedSource) return;
    installedSource = source;
    const signal = system.afterEvents?.scriptEventReceive;
    if (typeof signal?.subscribe !== 'function') return;
    signal.subscribe((event) => {
        if (event.id !== HUD_NOTICE_EVENT) return;
        if (typeof ScriptEventSource !== 'undefined' && ScriptEventSource && event.sourceType !== ScriptEventSource.Server) return;
        const message = parseHudNoticeMessage(event.message);
        if (!message || message.source === installedSource) return;
        pruneExpired();
        if (message.kind === 'release') {
            const lease = current(message.player);
            if (lease && lease.source === message.source) leases.delete(message.player);
        } else {
            leases.set(message.player, { until: tick() + message.ticks, priority: message.priority, source: message.source });
        }
    });
}

/** Whether a write at `priority` may take this player's action bar now. */
export function canShowHudNotice(playerId, priority = 'event') {
    const lease = current(playerId);
    return !lease || HUD_PRIORITY_RANK[priority] >= HUD_PRIORITY_RANK[lease.priority];
}

/**
 * Write `text` to the action bar if arbitration allows. Returns a token for this exact
 * write (a positive number), or 0 if it did not write. Pass the token to
 * clearSharedHudNotice so a delayed clear only removes this write, not a newer one
 * from the same pack. The write is announced so the other packs hold off.
 */
export function showSharedHudNotice(player, text, { priority = 'event', ticks = 80 } = {}) {
    if (!player || player.isValid === false || !installedSource) return 0;
    pruneExpired();
    if (!HUD_PRIORITY_RANK[priority] || !canShowHudNotice(player.id, priority)) return 0;
    const leaseTicks = Math.max(1, Math.min(MAX_NOTICE_TICKS, Math.floor(ticks)));
    const token = nextToken++;
    leases.set(player.id, { until: tick() + leaseTicks, priority, source: installedSource, token });
    announce(player, { player: player.id, ticks: leaseTicks, priority, source: installedSource });
    try { player.onScreenDisplay.setActionBar(text); return token; }
    catch { return 0; }
}

/**
 * Clear this pack's action-bar message only if it still owns the bar. With a token,
 * only that exact write is cleared, so an old timer can't erase a newer message from
 * the same pack. Without a token, any message from this pack is cleared. Returns
 * whether it cleared.
 */
export function clearSharedHudNotice(player, token) {
    if (!player || player.isValid === false || !installedSource) return false;
    const lease = current(player.id);
    if (!lease || lease.source !== installedSource) return false;
    if (token !== undefined && lease.token !== token) return false;
    leases.delete(player.id);
    announce(player, { player: player.id, release: true, source: installedSource });
    try { player.onScreenDisplay.setActionBar(''); return true; }
    catch { return false; }
}

/** Test hook: forget all leases. */
export function resetHudNoticeClientForTests() { leases.clear(); installedSource = undefined; nextToken = 1; }
export function hudLeaseCountForTests() { return leases.size; }
