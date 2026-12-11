/**
 * ScriptEvent API for BedrockWorldBorder
 *
 * Lets command blocks, functions and other addons drive the world border:
 *
 *   /scriptevent worldborder:<action> <arguments>
 *
 * e.g. a repeating command block that shrinks the overworld by one chunk:
 *   /scriptevent worldborder:shrink overworld 1
 * or a battle-royale border that closes in over 20 minutes:
 *   /scriptevent worldborder:resize overworld 2 20m
 *
 * Run `/scriptevent worldborder:help` for the full list.
 * @module scriptevents
 */

import { system } from '@minecraft/server';
import { COLORS, PARTICLE_STYLES, BORDER_COLORS, ACTIONS, MESSAGES } from './constants.js';
import { parseBoolean, parseDuration } from './utils.js';

const NAMESPACE = 'worldborder';

const DIM_ARG = '<all|overworld|nether|end|area-id>';

/**
 * Usage lines shown by `worldborder:help` and on argument errors.
 * Keyed by action name.
 */
const USAGE = {
    enable:       `${DIM_ARG}`,
    disable:      `${DIM_ARG}`,
    toggle:       `${DIM_ARG}`,
    size:         `${DIM_ARG} <chunks>`,
    shrink:       `${DIM_ARG} <chunks> [time]`,
    grow:         `${DIM_ARG} <chunks> [time]`,
    resize:       `<end|area-id> <chunks> <time> | stop | finish   (time: 90, 30s, 10m, 2h, 1h30m; Overworld & Nether fixed)`,
    center:       `${DIM_ARG} <x> <z>`,
    action:       `<end|area-id> <${ACTIONS.OPTIONS.join('|')}>   (Overworld & Nether fixed to teleport)`,
    damage:       `${DIM_ARG} <safe-zone-blocks> <damage-per-block>`,
    follow:       `<on|off>   (Nether border is locked independent by server policy)`,
    warning:      `${DIM_ARG} <on|off>`,
    warndistance: `${DIM_ARG} <blocks>`,
    particles:    `${DIM_ARG} <on|off>`,
    interaction:  `<end|area-id> <on|off>   (Overworld & Nether locked on)`,
    animated:     `${DIM_ARG} <on|off>`,
    style:        `${DIM_ARG} <${PARTICLE_STYLES.OPTIONS.join('|')}>`,
    color:        `${DIM_ARG} <${BORDER_COLORS.OPTIONS.join('|')}>`,
    opacity:      `${DIM_ARG} <0-100>`,
    whitelist:    `<add|remove|clear|list> [player]   (End/areas for ops, creative, or spectator only)`,
    area:         `create <id> <overworld|nether|end> <x> <z> <chunks> [display name] | delete <id> | rename <id> <name> | list`,
    status:       ``,
    help:         ``,
};

function usage(action) {
    return { ok: false, message: `${COLORS.ERROR}Usage: /scriptevent worldborder:${action} ${USAGE[action]}`.trimEnd() };
}

function requireArgs(action, args, count) {
    return args.length >= count ? null : usage(action);
}

function requireBool(action, value) {
    const parsed = parseBoolean(value);
    return parsed === null ? usage(action) : parsed;
}

/**
 * Dispatch a parsed scriptevent to the manager.
 * @param {import('./WorldBorderManager.js').WorldBorderManager} manager
 * @param {string} action - id with the namespace stripped, lower-cased
 * @param {string[]} args - whitespace-split message
 * @returns {{ok: boolean, message: string}}
 */
export function handleScriptEvent(manager, action, args) {
    const [dim, a1, a2] = args;

    switch (action) {
        case 'enable':
        case 'disable':
            return requireArgs(action, args, 1) ?? manager.setEnabled(dim, action === 'enable');
        case 'toggle':
            return requireArgs(action, args, 1) ?? manager.toggleBorder(dim);
        case 'size':
            return requireArgs(action, args, 2) ?? manager.setSize(dim, a1);
        case 'shrink':
        case 'grow': {
            const err = requireArgs(action, args, 2);
            if (err) return err;
            const n = parseInt(a1);
            if (isNaN(n) || n <= 0) return usage(action);
            let ms = 0;
            if (a2 !== undefined) {
                ms = parseDuration(a2);
                if (ms === null) return { ok: false, message: MESSAGES.INVALID_DURATION };
            }
            return manager.adjustSize(dim, action === 'shrink' ? -n : n, ms);
        }
        case 'resize': {
            const err = requireArgs(action, args, 2);
            if (err) return err;
            const sub = String(a1).toLowerCase();
            if (sub === 'stop') return manager.stopResize(dim);
            if (sub === 'finish') return manager.finishResize(dim);
            if (args.length < 3) return usage(action);
            const ms = parseDuration(args.slice(2).join(''));
            if (ms === null) return { ok: false, message: MESSAGES.INVALID_DURATION };
            return manager.startResize(dim, a1, ms);
        }
        case 'center':
            return requireArgs(action, args, 3) ?? manager.setCenter(dim, a1, a2);
        case 'action':
            return requireArgs(action, args, 2) ?? manager.setAction(dim, a1);
        case 'damage':
            return requireArgs(action, args, 3) ?? manager.setDamage(dim, a1, a2);
        case 'follow': {
            // Only the Nether can follow, so the one argument is on/off
            const err = requireArgs(action, args, 1);
            if (err) return err;
            const enabled = requireBool(action, dim);
            return typeof enabled === 'boolean' ? manager.setFollowOverworld(enabled) : enabled;
        }
        case 'warning': {
            const err = requireArgs(action, args, 2);
            if (err) return err;
            const enabled = requireBool(action, a1);
            return typeof enabled === 'boolean' ? manager.setWarning(dim, enabled) : enabled;
        }
        case 'warndistance':
            return requireArgs(action, args, 2) ?? manager.setWarnDistance(dim, a1);
        case 'particles': {
            const err = requireArgs(action, args, 2);
            if (err) return err;
            const enabled = requireBool(action, a1);
            return typeof enabled === 'boolean' ? manager.setParticles(dim, enabled) : enabled;
        }
        case 'animated': {
            const err = requireArgs(action, args, 2);
            if (err) return err;
            const enabled = requireBool(action, a1);
            return typeof enabled === 'boolean' ? manager.setAnimated(dim, enabled) : enabled;
        }
        case 'interaction': {
            const err = requireArgs(action, args, 2);
            if (err) return err;
            const enabled = requireBool(action, a1);
            return typeof enabled === 'boolean' ? manager.setInteractionPrevention(dim, enabled) : enabled;
        }
        case 'style':
            // Display names can contain spaces ("Glass Circle"), so join the remainder
            return requireArgs(action, args, 2) ?? manager.setStyle(dim, args.slice(1).join(' '));
        case 'color':
        case 'colour':
            return requireArgs('color', args, 2) ?? manager.setColor(dim, a1);
        case 'opacity':
            return requireArgs(action, args, 2) ?? manager.setOpacity(dim, a1);

        case 'whitelist': {
            // Here `dim` is actually the sub-action and `a1` the player name.
            // Gamertags can contain spaces, so re-join everything after the sub-action.
            const sub = String(dim ?? '').toLowerCase();
            const name = args.slice(1).join(' ');
            if (sub === 'add') return name ? manager.whitelistAdd(name) : usage(action);
            if (sub === 'remove') return name ? manager.whitelistRemove(name) : usage(action);
            if (sub === 'clear') return manager.whitelistClear();
            if (sub === 'list') {
                const names = manager.whitelist.length ? manager.whitelist.join(', ') : '(none)';
                return { ok: true, message: `${COLORS.WARNING}Bypass whitelist: ${COLORS.INFO}${names}` };
            }
            return usage(action);
        }

        case 'area': {
            const sub = String(dim ?? '').toLowerCase();
            if (sub === 'create') {
                // create <id> <dim> <x> <z> <chunks> [display name...]
                if (args.length < 6) return usage(action);
                const [, id, areaDim, x, z, chunks, ...nameParts] = args;
                return manager.createArea(id, nameParts.join(' '), areaDim, x, z, chunks);
            }
            if (sub === 'delete') return a1 ? manager.deleteArea(a1) : usage(action);
            if (sub === 'rename') return a1 && a2 ? manager.renameArea(a1, args.slice(2).join(' ')) : usage(action);
            if (sub === 'list') {
                if (!manager.areas.length) return { ok: true, message: `${COLORS.WARNING}Custom areas: ${COLORS.NEUTRAL}(none)` };
                const lines = [`${COLORS.WARNING}Custom areas:`];
                for (const area of manager.areas) {
                    const status = area.settings.enabled ? `${COLORS.SUCCESS}enabled` : `${COLORS.ERROR}disabled`;
                    lines.push(`${COLORS.NEUTRAL}- ${COLORS.INFO}${area.id} ${COLORS.NEUTRAL}(${area.name}) ${area.dimension} @ ${area.settings.centerX}, ${area.settings.centerZ}, ${area.settings.sizeChunks} chunks, ${status}`);
                }
                return { ok: true, message: lines.join('\n') };
            }
            return usage(action);
        }

        case 'status':
            return { ok: true, message: manager.getStatusLines().join('\n') };

        case 'help': {
            const lines = [`${COLORS.HIGHLIGHT}=== World Border ScriptEvents ===`];
            for (const [name, args] of Object.entries(USAGE)) {
                lines.push(`${COLORS.WARNING}/scriptevent worldborder:${name} ${COLORS.NEUTRAL}${args}`.trimEnd());
            }
            return { ok: true, message: lines.join('\n') };
        }

        default:
            return {
                ok: false,
                message: `${COLORS.ERROR}Unknown world border action '${action}'. Run /scriptevent worldborder:help for a list.`
            };
    }
}

/**
 * Subscribe to scriptevents in the `worldborder:` namespace.
 * @param {import('./WorldBorderManager.js').WorldBorderManager} manager
 */
export function registerScriptEvents(manager) {
    system.afterEvents.scriptEventReceive.subscribe((event) => {
        const action = event.id.slice(NAMESPACE.length + 1).toLowerCase();
        const args = event.message.trim().split(/\s+/).filter(Boolean);

        let result;
        try {
            result = handleScriptEvent(manager, action, args);
        } catch (error) {
            result = { ok: false, message: `${COLORS.ERROR}World border scriptevent failed: ${error}` };
        }

        // Reply to a player if one triggered it; always log so command-block
        // and addon-driven calls are visible in the content log.
        const source = event.sourceEntity;
        if (source?.typeId === 'minecraft:player') {
            try { source.sendMessage(result.message); } catch {}
        }
        const plain = result.message.replace(/§./g, '');
        if (result.ok) {
            console.log(`[WorldBorder] ${event.id} ${event.message}: ${plain}`);
        } else {
            console.warn(`[WorldBorder] ${event.id} ${event.message}: ${plain}`);
        }
    }, { namespaces: [NAMESPACE] });
}
