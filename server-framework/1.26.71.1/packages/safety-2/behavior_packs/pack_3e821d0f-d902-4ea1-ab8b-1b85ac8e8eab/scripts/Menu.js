/**
 * World Border menus
 *
 * Data-driven UI (DDUI) CustomForms from @minecraft/server-ui 2.2.0.
 * Settings are not saved as they are changed: a border's settings depend on
 * each other (size, centre, timed resizes), so each settings screen has a
 * Save button, and only the settings that were actually changed are applied.
 * Observables are still used while a screen is open, to show controls only
 * when they apply (damage settings for the Damage action, say).
 *
 * Layout rules learned in game (Unknown Block Remover, Chunk Loader, Chunk
 * Visualizer): § codes render only in labels, headers and titles, so control
 * text stays plain; toggles, sliders and dropdowns draw their own borders,
 * so they are separated with spacers, never dividers; a label or header next
 * to another needs a spacer too.
 * @module Menu
 */

import { world } from '@minecraft/server';
import { CustomForm, ObservableBoolean, ObservableNumber, ObservableString } from '@minecraft/server-ui';
import {
    VERSION,
    CHUNK_SIZE,
    chunkCount,
    DEFAULTS,
    COLORS,
    ACTIONS,
    DAMAGE,
    PARTICLE_STYLES,
    BORDER_COLORS,
    DIMENSIONS,
    DIMENSION_NAMES,
    DIMENSION_COLORS,
    TOOLTIPS,
    RESOURCE_PACK_UUID,
    stylePreviewPath,
} from './constants.js';
import { getDimensionKey, parseDuration, formatDuration } from './utils.js';
import { rich, present, go, live, confirm } from './ddui.js';
import { isPolicyLockedRegion, POLICY_LOCKED_MESSAGE } from './server-policy.js';

const CLIENT_WRITABLE = { clientWritable: true };

/** Units for the resize time dropdown, in milliseconds. */
const TIME_UNITS = [
    { name: 'Seconds', ms: 1000 },
    { name: 'Minutes', ms: 60000 },
    { name: 'Hours', ms: 3600000 },
];

/** Opacity slider step, in percent. */
const OPACITY_STEP = 5;

const WHOLE_NUMBER = /^\d+$/;
const COORDINATE = /^-?\d+$/;

/**
 * Damage per hit at a distance beyond the safe zone, as applied by
 * WorldBorderManager.applyBorderDamage.
 */
const damageAt = (blocks, rate) => Math.max(1, Math.floor(blocks * rate));

/** Hearts a second for a hit size: 2 hits a second, 2 points a heart. */
const heartsPerSecond = (points) => `${points} ${points === 1 ? 'heart' : 'hearts'} a second`;

export class BorderMenu {
    /**
     * @param {import('./WorldBorderManager.js').WorldBorderManager} manager
     */
    constructor(manager) {
        this.manager = manager;
    }

    // ==========================================
    // MAIN
    // ==========================================

    /**
     * Status of every dimension, for the main screen.
     */
    overviewText() {
        const m = this.manager;
        const lines = [];
        for (const dim of DIMENSIONS) {
            const s = m.config[dim];
            const state = s.enabled ? `${COLORS.SUCCESS}On` : `${COLORS.ERROR}Off`;
            const { centerX, centerZ } = m.geometry(s);
            const follows = m.followsOverworld(s) ? `${COLORS.NEUTRAL}, follows the Overworld` : '';
            const locked = dim === 'overworld' || dim === 'nether' ? `${COLORS.DARK_GRAY} · server policy` : '';
            lines.push(`${DIMENSION_COLORS[dim]}${DIMENSION_NAMES[dim]}${COLORS.NEUTRAL}: ${state}${follows}${locked}`);
            lines.push(`${COLORS.INFO}${m.sizeText(s)} ${COLORS.NEUTRAL}around ${COLORS.INFO}${Math.round(centerX)}, ${Math.round(centerZ)}`);
        }
        const areas = m.areas.length;
        const enabledAreas = m.areas.filter(a => a.settings.enabled).length;
        lines.push('');
        lines.push(`${COLORS.NEUTRAL}Custom areas: ${COLORS.WHITE}${areas}${areas ? `${COLORS.NEUTRAL}, ${enabledAreas} on` : ''}`);
        lines.push(`${COLORS.NEUTRAL}Bypass whitelist (End/areas only): ${COLORS.WHITE}${m.whitelist.length} ${m.whitelist.length === 1 ? 'player' : 'players'}`);
        return rich(lines.join('\n'));
    }

    /**
     * The main menu.
     * @param {import('@minecraft/server').Player} player
     */
    async openMain(player) {
        const form = new CustomForm(player, `${COLORS.HIGHLIGHT}World Border`);
        const status = new ObservableString('');

        form
            .label(status)
            .spacer()
            .header('Borders')
            .spacer();
        for (const dim of DIMENSIONS) {
            form.button(DIMENSION_NAMES[dim], () => go(form, () => this.openRegion(player, dim)));
        }
        form
            .button('All dimensions', () => go(form, () => this.openRegion(player, 'all')), {
                tooltip: 'Change a setting in all three dimensions at once.',
            })
            .spacer()
            .button('Custom areas', () => go(form, () => this.openAreas(player)), {
                tooltip: 'Separate bordered regions, such as a PvP arena far from your main world.',
            })
            .button('Bypass whitelist', () => go(form, () => this.openWhitelist(player)), {
                tooltip: 'Applies only in The End and custom areas for operators, creative, or spectator players. Overworld and Nether forbid all bypasses.',
            })
            .spacer()
            .label(rich(`${COLORS.DARK_GRAY}v${VERSION} · mygen.co.uk`))
            .closeButton();

        const stop = live(form, () => status.setData(this.overviewText()));
        await present(form);
        stop();
    }

    // ==========================================
    // BORDER SETTINGS (dimensions, 'all', and areas)
    // ==========================================

    /**
     * Settings for one border, or for all three dimensions at once.
     * @param {import('@minecraft/server').Player} player
     * @param {string} target - 'all', a dimension key, or an area id
     */
    async openRegion(player, target) {
        const m = this.manager;
        const regions = m.resolveTargets(target);
        if (!regions) return this.openMain(player);

        const isAll = target === 'all';
        const primary = regions[0];
        const s = primary.settings;
        const isArea = !isAll && !primary.isMain;
        const isNether = !isAll && primary.isMain && primary.dimension === 'nether';
        const isPolicyLocked = !isAll && isPolicyLockedRegion(primary);
        const back = () => (isArea ? this.openAreas(player) : this.openMain(player));

        // Damage rates: the presets, plus whatever a scriptevent set if it isn't one
        const rates = [...DAMAGE.RATES];
        if (!rates.some(r => r.value === s.damagePerBlock)) {
            rates.push({ value: s.damagePerBlock, name: `Custom (${s.damagePerBlock} per block)` });
        }

        const initial = {
            name: isArea ? primary.name : '',
            enabled: !!s.enabled,
            follow: !!s.followOverworld,
            size: String(s.sizeChunks),
            centerX: String(s.centerX),
            centerZ: String(s.centerZ),
            action: Math.max(0, ACTIONS.OPTIONS.indexOf(s.action)),
            damageBuffer: Math.round(s.damageBuffer ?? DAMAGE.DEFAULT_BUFFER),
            damageRate: Math.max(0, rates.findIndex(r => r.value === s.damagePerBlock)),
            preventInteraction: !!s.preventInteraction,
            warning: !!s.warning,
            warnDistance: s.warnDistance,
            particles: s.particlesEnabled ?? true,
            animated: s.particleAnimated !== false,
            style: Math.max(0, PARTICLE_STYLES.OPTIONS.indexOf(s.particleStyle)),
            color: Math.max(0, BORDER_COLORS.OPTIONS.indexOf(s.particleColor)),
            opacity: Math.round((s.particleOpacity ?? 1) * 100 / OPACITY_STEP) * OPACITY_STEP,
        };

        const v = {
            name: new ObservableString(initial.name, CLIENT_WRITABLE),
            enabled: new ObservableBoolean(initial.enabled, CLIENT_WRITABLE),
            follow: new ObservableBoolean(initial.follow, CLIENT_WRITABLE),
            size: new ObservableString(initial.size, CLIENT_WRITABLE),
            centerX: new ObservableString(initial.centerX, CLIENT_WRITABLE),
            centerZ: new ObservableString(initial.centerZ, CLIENT_WRITABLE),
            action: new ObservableNumber(initial.action, CLIENT_WRITABLE),
            damageBuffer: new ObservableNumber(initial.damageBuffer, CLIENT_WRITABLE),
            damageRate: new ObservableNumber(initial.damageRate, CLIENT_WRITABLE),
            preventInteraction: new ObservableBoolean(initial.preventInteraction, CLIENT_WRITABLE),
            warning: new ObservableBoolean(initial.warning, CLIENT_WRITABLE),
            warnDistance: new ObservableNumber(initial.warnDistance, CLIENT_WRITABLE),
            particles: new ObservableBoolean(initial.particles, CLIENT_WRITABLE),
            animated: new ObservableBoolean(initial.animated, CLIENT_WRITABLE),
            style: new ObservableNumber(initial.style, CLIENT_WRITABLE),
            color: new ObservableNumber(initial.color, CLIENT_WRITABLE),
            opacity: new ObservableNumber(initial.opacity, CLIENT_WRITABLE),
        };

        // Which controls apply, kept in step with the choices above them
        const ownGeometry = new ObservableBoolean(!initial.follow);
        const isDamage = new ObservableBoolean(ACTIONS.OPTIONS[initial.action] === 'damage');
        const warnOff = new ObservableBoolean(!initial.warning);
        const wallOff = new ObservableBoolean(!initial.particles);
        v.follow.subscribe(value => ownGeometry.setData(!value));
        v.action.subscribe(value => isDamage.setData(ACTIONS.OPTIONS[Math.round(Number(value))] === 'damage'));
        v.warning.subscribe(value => warnOff.setData(!value));
        v.particles.subscribe(value => wallOff.setData(!value));

        // Preview of the chosen style in the chosen colour, a PNG from the
        // resource pack (font glyphs show as boxes in DDUI)
        const previewSrc = new ObservableString('');
        const wallOn = new ObservableBoolean(initial.particles);
        const showPreview = () => {
            const style = PARTICLE_STYLES.OPTIONS[Math.round(Number(v.style.getData()))] ?? PARTICLE_STYLES.OPTIONS[0];
            const color = BORDER_COLORS.OPTIONS[Math.round(Number(v.color.getData()))] ?? BORDER_COLORS.OPTIONS[0];
            previewSrc.setData(stylePreviewPath(style, color));
        };
        v.style.subscribe(showPreview);
        v.color.subscribe(showPreview);
        v.particles.subscribe(value => wallOn.setData(!!value));
        showPreview();

        const message = new ObservableString('');
        const resizeStatus = new ObservableString('');
        const resizing = new ObservableBoolean(false);

        const title = isAll ? 'All Dimensions' : primary.name;
        const form = new CustomForm(player, `${COLORS.HIGHLIGHT}${title}`);

        // ---- Border ----
        if (isAll) {
            form.label(rich(`${COLORS.NEUTRAL}Applies only unlocked settings across dimensions. Server policy fixes Overworld (64 chunks) and The Nether (32 chunks) limits, action, and block protection.`))
                .spacer();
        } else if (isArea) {
            form.label(rich(`${COLORS.NEUTRAL}Area ${COLORS.INFO}${primary.id} ${COLORS.NEUTRAL}in ${DIMENSION_COLORS[primary.dimension]}${DIMENSION_NAMES[primary.dimension]}`))
                .spacer()
                .textField('Name', v.name, { description: TOOLTIPS.AREA_NAME });
        }

        if (isPolicyLocked) {
            form
                .label(rich(`${COLORS.NEUTRAL}Fixed by server policy: ${COLORS.SUCCESS}Border On ${COLORS.NEUTRAL}· ${COLORS.INFO}${s.sizeChunks} chunks (${s.sizeChunks * CHUNK_SIZE} blocks) ${COLORS.NEUTRAL}· ${COLORS.WHITE}Teleport back ${COLORS.NEUTRAL}· ${COLORS.SUCCESS}Protect blocks outside: On${isNether ? ` ${COLORS.NEUTRAL}· Independent of Overworld` : ''}`))
                .spacer({ visible: ownGeometry })
                .textField('Centre X', v.centerX, { description: TOOLTIPS.CENTER_X, visible: ownGeometry })
                .textField('Centre Z', v.centerZ, { description: TOOLTIPS.CENTER_Z, visible: ownGeometry })
                .button('Centre on me', () => {
                    v.centerX.setData(String(Math.floor(player.location.x)));
                    v.centerZ.setData(String(Math.floor(player.location.z)));
                    message.setData(rich(`${COLORS.NEUTRAL}Centre set to where you stand. Save to apply it.`));
                }, { tooltip: 'Fill in the centre with your position. Nothing changes until you save.', visible: ownGeometry });
        } else {
            form.toggle('Border on', v.enabled, { description: TOOLTIPS.ENABLED });

            if (isNether) {
                form.spacer().toggle('Follow the Overworld', v.follow, { description: TOOLTIPS.FOLLOW });
            }

            if (!isAll) {
                const sizeHelp = s.resize
                    ? `${TOOLTIPS.SIZE} Saving a different size here stops the timed resize under way.`
                    : TOOLTIPS.SIZE;
                form
                    .spacer({ visible: ownGeometry })
                    .textField('Size (chunks)', v.size, { description: sizeHelp, visible: ownGeometry })
                    .textField('Centre X', v.centerX, { description: TOOLTIPS.CENTER_X, visible: ownGeometry })
                    .textField('Centre Z', v.centerZ, { description: TOOLTIPS.CENTER_Z, visible: ownGeometry })
                    .button('Centre on me', () => {
                        v.centerX.setData(String(Math.floor(player.location.x)));
                        v.centerZ.setData(String(Math.floor(player.location.z)));
                        message.setData(rich(`${COLORS.NEUTRAL}Centre set to where you stand. Save to apply it.`));
                    }, { tooltip: 'Fill in the centre with your position. Nothing changes until you save.', visible: ownGeometry })
                    .label(resizeStatus, { visible: resizing });
            }

            // ---- Players outside ----
            form
                .spacer()
                .header('Players outside')
                .spacer()
                .dropdown('Action', v.action, ACTIONS.NAMES.map((name, index) => ({
                    label: name,
                    value: index,
                    description: ACTIONS.DESCRIPTIONS[index],
                })))
                .slider('Safe zone (blocks)', v.damageBuffer, 0, DAMAGE.MAX_BUFFER, {
                    description: TOOLTIPS.DAMAGE_BUFFER,
                    visible: isDamage,
                })
                .dropdown('Damage', v.damageRate, rates.map((rate, index) => ({
                    label: rate.name,
                    value: index,
                    description: `${heartsPerSecond(damageAt(1, rate.value))} just past the safe zone, `
                        + `${heartsPerSecond(damageAt(20, rate.value))} 20 blocks past it.`,
                })), { visible: isDamage })
                .spacer()
                .toggle('Protect blocks outside', v.preventInteraction, { description: TOOLTIPS.PREVENT_INTERACTION });
        }

        // ---- Warnings ----
        form
            .spacer()
            .header('Warnings')
            .spacer()
            .toggle('Warn players near the border', v.warning, { description: TOOLTIPS.WARNING })
            .slider('Warning distance (blocks)', v.warnDistance, 0, DEFAULTS.MAX_WARN_DISTANCE, {
                description: TOOLTIPS.WARN_DISTANCE,
                disabled: warnOff,
            });

        // ---- Wall ----
        form
            .spacer()
            .header('Wall')
            .spacer()
            .toggle('Show the wall', v.particles, { description: TOOLTIPS.PARTICLES })
            .toggle('Animated', v.animated, {
                description: TOOLTIPS.ANIMATED,
                disabled: wallOff,
            })
            .spacer()
            .dropdown('Style', v.style, PARTICLE_STYLES.NAMES.map((name, index) => ({ label: name, value: index })), {
                description: TOOLTIPS.STYLE,
                disabled: wallOff,
            })
            .dropdown('Colour', v.color, BORDER_COLORS.NAMES.map((name, index) => ({ label: name, value: index })), {
                description: TOOLTIPS.COLOR,
                disabled: wallOff,
            })
            .spacer({ visible: wallOn })
            .image(previewSrc, RESOURCE_PACK_UUID, { width: 0.5, visible: wallOn })
            .spacer({ visible: wallOn })
            .slider('Opacity (%)', v.opacity, 0, 100, {
                step: OPACITY_STEP,
                description: TOOLTIPS.OPACITY,
                disabled: wallOff,
            });

        // ---- Save and other actions ----
        const save = () => {
            const result = this.saveRegion(target, regions, initial, v, rates, isArea, isNether, isAll);
            if (!result.ok) {
                message.setData(rich(result.message));
                return;
            }
            go(form, () => {
                if (result.message) player.sendMessage(result.message);
                back();
            });
        };

        form
            .spacer()
            .label(message)
            .button('Save', save, { tooltip: 'Apply the settings you changed.' });
        if (!isPolicyLocked) {
            form
                .spacer()
                .button('Resize over time', () => go(form, () => this.openResize(player, target)), {
                    tooltip: 'Shrink or grow unlocked borders gradually, as in Java Edition. Overworld and Nether cannot be resized.',
                    visible: ownGeometry,
                });
        }
        if (!isAll) {
            form.button('Teleport to centre', () => go(form, () => {
                const region = m.getRegion(primary.id);
                if (region) m.teleportToCenter(player, region);
            }), { tooltip: 'Unsaved changes here are discarded.' });
        }
        if (isArea) {
            form.button('Delete area', () => go(form, () => this.confirmDeleteArea(player, primary.id)));
        }
        form
            .button('Back', () => go(form, back), { tooltip: 'Unsaved changes are discarded.' })
            .closeButton();

        const refresh = () => {
            if (isAll) return;
            const region = m.getRegion(primary.id);
            const info = region && !m.followsOverworld(region.settings) ? m.resizeInfo(region.settings) : null;
            resizing.setData(!!info);
            if (info) resizeStatus.setData(rich(`${COLORS.WARNING}Resizing: ${COLORS.INFO}${m.sizeText(region.settings)}`));
        };
        const stop = live(form, refresh);
        await present(form);
        stop();
    }

    /**
     * Validate a settings screen and apply what changed.
     * @returns {{ok: boolean, message: string}} message is an error, or a chat summary ('' if nothing changed)
     */
    saveRegion(target, regions, initial, v, rates, isArea, isNether, isAll) {
        const m = this.manager;
        const changed = (key) => v[key].getData() !== initial[key];
        const text = (key) => String(v[key].getData() ?? '').trim();
        const index = (key) => Math.round(Number(v[key].getData()));
        const follow = isNether && !!v.follow.getData();

        // Validate everything first, so nothing is half-saved
        if (isArea && !text('name')) return m.fail(`${COLORS.ERROR}Give the area a name.`);
        if (!isAll && !follow) {
            if (!WHOLE_NUMBER.test(text('size')) || parseInt(text('size')) < DEFAULTS.MIN_BORDER_SIZE_CHUNKS) {
                return m.fail(`${COLORS.ERROR}Size must be a whole number of chunks, at least ${DEFAULTS.MIN_BORDER_SIZE_CHUNKS}.`);
            }
            if (!COORDINATE.test(text('centerX')) || !COORDINATE.test(text('centerZ'))) {
                return m.fail(`${COLORS.ERROR}Centre X and Z must be whole numbers.`);
            }
        }

        const label = isAll ? 'all dimensions' : regions[0].name;
        const done = [];
        const failures = [];
        const apply = (what, result) => (result.ok ? done.push(what) : failures.push(result.message));

        if (isArea && text('name') !== initial.name) apply('name', m.renameArea(target, text('name')));
        if (isNether && changed('follow')) apply('follow the Overworld', m.setFollowOverworld(follow));
        if (!isAll && !follow) {
            if (text('size') !== initial.size) apply('size', m.setSize(target, parseInt(text('size'))));
            if (text('centerX') !== initial.centerX || text('centerZ') !== initial.centerZ) {
                apply('centre', m.setCenter(target, parseInt(text('centerX')), parseInt(text('centerZ'))));
            }
        }
        if (changed('enabled')) apply(v.enabled.getData() ? 'turned on' : 'turned off', m.setEnabled(target, !!v.enabled.getData()));
        if (changed('action')) apply('action', m.setAction(target, ACTIONS.OPTIONS[index('action')]));
        if (changed('damageBuffer') || changed('damageRate')) {
            const regionsBuffer = changed('damageBuffer') ? index('damageBuffer') : undefined;
            const regionsRate = changed('damageRate') ? rates[index('damageRate')]?.value : undefined;
            // Each region keeps whichever half of the damage settings wasn't changed
            for (const region of regions) {
                apply('damage', m.setDamage(region.id,
                    regionsBuffer ?? region.settings.damageBuffer,
                    regionsRate ?? region.settings.damagePerBlock));
            }
        }
        if (changed('preventInteraction')) apply('block protection', m.setInteractionPrevention(target, !!v.preventInteraction.getData()));
        if (changed('warning')) apply('warnings', m.setWarning(target, !!v.warning.getData()));
        if (changed('warnDistance')) apply('warning distance', m.setWarnDistance(target, index('warnDistance')));
        if (changed('particles')) apply('wall', m.setParticles(target, !!v.particles.getData()));
        if (changed('animated')) apply('animation', m.setAnimated(target, !!v.animated.getData()));
        if (changed('style')) apply('style', m.setStyle(target, PARTICLE_STYLES.OPTIONS[index('style')]));
        if (changed('color')) apply('colour', m.setColor(target, BORDER_COLORS.OPTIONS[index('color')]));
        if (changed('opacity')) apply('opacity', m.setOpacity(target, index('opacity')));

        if (failures.length) return m.fail(failures.join('\n'));
        if (!done.length) return m.ok('');
        const what = [...new Set(done)].join(', ');
        return m.ok(`${COLORS.SUCCESS}Saved ${COLORS.INFO}${label}${COLORS.SUCCESS}: ${COLORS.WHITE}${what}${COLORS.SUCCESS}.`);
    }

    // ==========================================
    // TIMED RESIZE
    // ==========================================

    /**
     * Shrink or grow a border over time.
     * @param {import('@minecraft/server').Player} player
     * @param {string} target
     */
    async openResize(player, target) {
        const m = this.manager;
        const { regions, error } = m.resolveGeometryTargets(target);
        if (error) {
            player.sendMessage(error.message);
            return this.openRegion(player, target);
        }
        if (regions.some(isPolicyLockedRegion)) {
            player.sendMessage(POLICY_LOCKED_MESSAGE);
            return this.openRegion(player, target);
        }

        const isAll = target === 'all';
        const primary = regions[0];
        const title = isAll ? 'All Dimensions' : primary.name;

        const status = new ObservableString('');
        const running = new ObservableBoolean(false);
        const message = new ObservableString('');
        const preview = new ObservableString('');
        const size = new ObservableString(String(primary.settings.sizeChunks), CLIENT_WRITABLE);
        const time = new ObservableString('10', CLIENT_WRITABLE);
        const unit = new ObservableNumber(1, CLIENT_WRITABLE);

        /** Duration from the time field and unit, or null. A plain number uses the unit. */
        const duration = () => {
            const value = String(time.getData() ?? '').trim();
            if (/^\d+(\.\d+)?$/.test(value)) {
                const ms = parseFloat(value) * TIME_UNITS[Math.round(Number(unit.getData()))].ms;
                return ms > 0 ? ms : null;
            }
            return parseDuration(value);
        };

        const updatePreview = () => {
            const chunksText = String(size.getData() ?? '').trim();
            const ms = duration();
            if (!WHOLE_NUMBER.test(chunksText) || parseInt(chunksText) < DEFAULTS.MIN_BORDER_SIZE_CHUNKS) {
                preview.setData(rich(`${COLORS.NEUTRAL}Enter the size to end at, in whole chunks.`));
                return;
            }
            if (ms === null) {
                preview.setData(rich(`${COLORS.NEUTRAL}Enter how long it should take, e.g. 10, or 1h30m.`));
                return;
            }
            const chunks = parseInt(chunksText);
            if (isAll) {
                preview.setData(rich(`${COLORS.NEUTRAL}Each dimension goes from its current size to ${COLORS.INFO}${chunkCount(chunks)} ${COLORS.NEUTRAL}over ${COLORS.INFO}${formatDuration(ms)}${COLORS.NEUTRAL}.`));
                return;
            }
            const fromBlocks = m.currentSize(primary.settings);
            const toBlocks = chunks * CHUNK_SIZE;
            if (Math.abs(fromBlocks - toBlocks) < 1e-6) {
                preview.setData(rich(`${COLORS.NEUTRAL}The border is already ${chunkCount(chunks)}.`));
                return;
            }
            const speed = Math.abs(toBlocks - fromBlocks) / (ms / 1000);
            const speedText = speed >= 0.1 ? `${Math.round(speed * 10) / 10} blocks a second` : `${Math.round(speed * 600) / 10} blocks a minute`;
            const verb = toBlocks < fromBlocks ? 'Shrinks' : 'Grows';
            preview.setData(rich(`${COLORS.NEUTRAL}${verb} from ${COLORS.INFO}${Math.round(fromBlocks / CHUNK_SIZE * 10) / 10} ${COLORS.NEUTRAL}to ${COLORS.INFO}${chunkCount(chunks)} ${COLORS.NEUTRAL}over ${COLORS.INFO}${formatDuration(ms)}${COLORS.NEUTRAL}: each wall moves ${COLORS.INFO}${speedText}${COLORS.NEUTRAL}.`));
        };
        size.subscribe(updatePreview);
        time.subscribe(updatePreview);
        unit.subscribe(updatePreview);
        updatePreview();

        const form = new CustomForm(player, `${COLORS.HIGHLIGHT}Resize ${title}`);
        form
            .label(status)
            .spacer()
            .button('Stop here', () => {
                const result = m.stopResize(target);
                message.setData(rich(result.message));
                updatePreview();
            }, { tooltip: 'Keep the border at its current size, to the nearest chunk.', visible: running })
            .button('Finish now', () => {
                const result = m.finishResize(target);
                message.setData(rich(result.message));
                updatePreview();
            }, { tooltip: 'Jump straight to the size the border is heading for.', visible: running })
            .spacer({ visible: running })
            .header('New resize')
            .spacer()
            .textField('Size to end at (chunks)', size, { description: TOOLTIPS.RESIZE_TARGET })
            .textField('Time', time, { description: `${TOOLTIPS.RESIZE_TIME} You can also type a mix such as 1h30m.` })
            .dropdown('Unit', unit, TIME_UNITS.map((u, index) => ({ label: u.name, value: index })))
            .spacer()
            .label(preview)
            .spacer()
            .label(rich(`${COLORS.NEUTRAL}The wall turns ${COLORS.ERROR}red ${COLORS.NEUTRAL}while it shrinks and ${COLORS.SUCCESS}green ${COLORS.NEUTRAL}while it grows. Players it passes are dealt with by the border's action: ${COLORS.WHITE}Damage ${COLORS.NEUTRAL}suits a shrinking border, as in Java Edition.`))
            .spacer()
            .label(message)
            .button('Start resize', () => {
                const chunksText = String(size.getData() ?? '').trim();
                const ms = duration();
                if (!WHOLE_NUMBER.test(chunksText) || ms === null) {
                    message.setData(rich(`${COLORS.ERROR}Enter a size in whole chunks and a time first.`));
                    return;
                }
                const result = m.startResize(target, parseInt(chunksText), ms);
                message.setData(rich(result.message));
            }, { tooltip: 'Starts from the current size. Replaces a resize that is already running.' })
            .button('Back', () => go(form, () => this.openRegion(player, target)))
            .closeButton();

        const refresh = () => {
            const lines = [];
            let anyRunning = false;
            for (const region of regions) {
                const current = m.getRegion(region.id);
                if (!current) continue;
                if (current.settings.resize) anyRunning = true;
                const name = current.isMain
                    ? `${DIMENSION_COLORS[current.dimension]}${DIMENSION_NAMES[current.dimension]}`
                    : `${COLORS.HIGHLIGHT}${current.name}`;
                lines.push(`${name}${COLORS.NEUTRAL}: ${COLORS.INFO}${m.sizeText(current.settings)}`);
            }
            if (isAll && m.followsOverworld(m.config.nether)) {
                lines.push(`${DIMENSION_COLORS.nether}${DIMENSION_NAMES.nether}${COLORS.NEUTRAL}: follows the Overworld`);
            }
            running.setData(anyRunning);
            status.setData(rich(lines.join('\n')));
        };
        const stop = live(form, refresh);
        await present(form);
        stop();
    }

    // ==========================================
    // CUSTOM AREAS
    // ==========================================

    /**
     * List of areas, grouped by dimension.
     * @param {import('@minecraft/server').Player} player
     */
    async openAreas(player) {
        const m = this.manager;
        const form = new CustomForm(player, `${COLORS.HIGHLIGHT}Custom Areas`);
        form
            .label(rich(`${COLORS.NEUTRAL}Custom areas are separate bordered regions, such as a PvP arena far from your main world. Each has its own settings, and players are always returned to the area they were last inside.`))
            .spacer()
            .button('Create area', () => go(form, () => this.openCreateArea(player)));

        for (const dim of DIMENSIONS) {
            const areas = m.getAreasInDimension(dim).sort((a, b) => a.name.localeCompare(b.name));
            if (!areas.length) continue;
            form.spacer().header(`${DIMENSION_COLORS[dim]}${DIMENSION_NAMES[dim]}`).spacer();
            for (const area of areas) {
                const s = area.settings;
                const { centerX, centerZ } = m.geometry(s);
                form.button(area.name, () => go(form, () => this.openRegion(player, area.id)), {
                    tooltip: `${s.enabled ? 'On' : 'Off'}: ${m.sizeText(s).replace(/§./g, '')} around ${Math.round(centerX)}, ${Math.round(centerZ)}. Id: ${area.id}`,
                });
            }
        }
        if (!m.areas.length) {
            form.spacer().label(rich(`${COLORS.NEUTRAL}No areas yet.`));
        }

        form
            .spacer()
            .button('Back', () => go(form, () => this.openMain(player)))
            .closeButton();
        await present(form);
    }

    /**
     * Create an area. Mistakes are shown on the form, so nothing typed is lost.
     * @param {import('@minecraft/server').Player} player
     */
    async openCreateArea(player) {
        const m = this.manager;
        const here = { x: Math.floor(player.location.x), z: Math.floor(player.location.z) };
        const dimIndex = Math.max(0, DIMENSIONS.indexOf(getDimensionKey(player.dimension.id)));

        const id = new ObservableString('', CLIENT_WRITABLE);
        const name = new ObservableString('', CLIENT_WRITABLE);
        const dimension = new ObservableNumber(dimIndex, CLIENT_WRITABLE);
        const usePosition = new ObservableBoolean(true, CLIENT_WRITABLE);
        const centerX = new ObservableString(String(here.x), CLIENT_WRITABLE);
        const centerZ = new ObservableString(String(here.z), CLIENT_WRITABLE);
        const size = new ObservableString(String(DEFAULTS.DEFAULT_AREA_SIZE_CHUNKS), CLIENT_WRITABLE);
        const typeCentre = new ObservableBoolean(false);
        const message = new ObservableString('');
        usePosition.subscribe(value => typeCentre.setData(!value));

        const form = new CustomForm(player, `${COLORS.HIGHLIGHT}Create Area`);
        form
            .textField('Id', id, { description: TOOLTIPS.AREA_ID })
            .textField('Name', name, { description: TOOLTIPS.AREA_NAME })
            .spacer()
            .dropdown('Dimension', dimension, DIMENSIONS.map((dim, index) => ({ label: DIMENSION_NAMES[dim], value: index })), {
                description: TOOLTIPS.AREA_DIMENSION,
            })
            .spacer()
            .toggle('Centre on me', usePosition, { description: `${TOOLTIPS.AREA_USE_POSITION} (${here.x}, ${here.z})` })
            .textField('Centre X', centerX, { visible: typeCentre })
            .textField('Centre Z', centerZ, { visible: typeCentre })
            .textField('Size (chunks)', size, { description: TOOLTIPS.AREA_SIZE })
            .spacer()
            .label(message)
            .button('Create', () => {
                const sizeText = String(size.getData() ?? '').trim();
                const xText = String(centerX.getData() ?? '').trim();
                const zText = String(centerZ.getData() ?? '').trim();
                const useHere = !!usePosition.getData();
                if (!WHOLE_NUMBER.test(sizeText)) {
                    message.setData(rich(`${COLORS.ERROR}Size must be a whole number of chunks.`));
                    return;
                }
                if (!useHere && (!COORDINATE.test(xText) || !COORDINATE.test(zText))) {
                    message.setData(rich(`${COLORS.ERROR}Centre X and Z must be whole numbers.`));
                    return;
                }
                const areaId = String(id.getData() ?? '').trim().toLowerCase();
                const result = m.createArea(areaId, name.getData(),
                    DIMENSIONS[Math.round(Number(dimension.getData()))],
                    useHere ? here.x : parseInt(xText),
                    useHere ? here.z : parseInt(zText),
                    parseInt(sizeText));
                if (!result.ok) {
                    message.setData(rich(result.message));
                    return;
                }
                go(form, () => {
                    player.sendMessage(result.message);
                    this.openRegion(player, areaId);
                });
            })
            .button('Back', () => go(form, () => this.openAreas(player)))
            .closeButton();
        await present(form);
    }

    /**
     * @param {import('@minecraft/server').Player} player
     * @param {string} areaId
     */
    async confirmDeleteArea(player, areaId) {
        const m = this.manager;
        const area = m.getArea(areaId);
        if (!area) return this.openAreas(player);
        const yes = await confirm(player, `Delete ${area.name}?`,
            `${COLORS.WHITE}Delete the area ${COLORS.INFO}${area.name} ${COLORS.DARK_GRAY}(${area.id})${COLORS.WHITE} and its border?\n\n`
            + `${COLORS.NEUTRAL}Players inside it will be held by the nearest remaining border. This cannot be undone.`,
            'Delete');
        if (yes) {
            player.sendMessage(m.deleteArea(area.id).message);
            this.openAreas(player);
        } else {
            this.openRegion(player, area.id);
        }
    }

    // ==========================================
    // BYPASS WHITELIST
    // ==========================================

    /**
     * @param {import('@minecraft/server').Player} player
     * @param {string} [notice] - Result of the last change, shown at the bottom
     */
    async openWhitelist(player, notice = '') {
        const m = this.manager;
        const names = [...m.whitelist].sort((a, b) => a.localeCompare(b));
        const candidates = world.getPlayers()
            .map(p => p.name)
            .filter(name => !m.isWhitelisted(name))
            .sort((a, b) => a.localeCompare(b));

        const addPick = new ObservableNumber(0, CLIENT_WRITABLE);
        const typedName = new ObservableString('', CLIENT_WRITABLE);
        const removePick = new ObservableNumber(0, CLIENT_WRITABLE);
        const message = new ObservableString(notice ? rich(notice) : '');

        const form = new CustomForm(player, `${COLORS.HIGHLIGHT}Bypass Whitelist`);
        const reopen = (result) => go(form, () => this.openWhitelist(player, result.message));

        const listed = names.length
            ? names.map(n => `${COLORS.NEUTRAL}- ${COLORS.INFO}${n}`).join('\n')
            : `${COLORS.NEUTRAL}(none)`;
        form
            .label(rich(`${COLORS.NEUTRAL}Applies only in The End and custom areas for whitelisted operators, creative, or spectator players. Overworld and Nether forbid all bypasses, and ordinary Survival players never bypass.\n\n${COLORS.HIGHLIGHT}Whitelisted ${COLORS.DARK_GRAY}(${names.length})\n${listed}`))
            .spacer()
            .header('Add')
            .spacer();

        if (candidates.length) {
            form
                .dropdown('Online player', addPick, candidates.map((name, index) => ({ label: name, value: index })), {
                    description: TOOLTIPS.WHITELIST_ADD,
                })
                .button('Add player', () => reopen(m.whitelistAdd(candidates[Math.round(Number(addPick.getData()))])))
                .spacer();
        }
        form
            .textField('Gamertag', typedName, { description: TOOLTIPS.WHITELIST_NAME })
            .button('Add by name', () => {
                const name = String(typedName.getData() ?? '').trim();
                if (!name) {
                    message.setData(rich(`${COLORS.ERROR}Type a gamertag first.`));
                    return;
                }
                reopen(m.whitelistAdd(name));
            });

        if (names.length) {
            form
                .spacer()
                .header('Remove')
                .spacer()
                .dropdown('Whitelisted player', removePick, names.map((name, index) => ({ label: name, value: index })))
                .button('Remove player', () => reopen(m.whitelistRemove(names[Math.round(Number(removePick.getData()))])));
        }

        form
            .spacer()
            .label(message)
            .button('Back', () => go(form, () => this.openMain(player)))
            .closeButton();
        await present(form);
    }
}

