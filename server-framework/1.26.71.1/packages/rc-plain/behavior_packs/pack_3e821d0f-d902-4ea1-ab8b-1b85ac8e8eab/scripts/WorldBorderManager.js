import { installHudNoticeClient, showSharedHudNotice, clearSharedHudNotice } from './hud-notice-client.js';
installHudNoticeClient('worldborder');
/**
 * Main WorldBorderManager class
 *
 * Borders are modelled as REGIONS. Each dimension has one "main" region
 * (the classic world border) and any number of named custom AREAS, e.g. a
 * PvP arena thousands of blocks away. A player is free while inside any
 * enabled region of their dimension; when they leave, the region they were
 * last inside deals with them.
 *
 * Region shape: { id, name, dimension, isMain, settings }
 *   settings = { enabled, sizeChunks, centerX, centerZ, action, damageBuffer,
 *                damagePerBlock, warning, warnDistance, preventInteraction,
 *                particlesEnabled, particleStyle, particleColor,
 *                particleOpacity, resize?, followOverworld? (Nether only) }
 *
 * Where a border actually is comes from geometry(), never from the settings
 * directly: during a timed resize its size is somewhere between the old and
 * new size, and a Nether border that follows the Overworld takes its centre
 * and size from there.
 *
 * The menus live in Menu.js; this class only holds state and rules.
 * @module WorldBorderManager
 */

import { world, system, Direction, EntityDamageCause, GameMode } from '@minecraft/server';
import {
    CHUNK_SIZE,
    chunkCount,
    NETHER_SCALE,
    DEFAULTS,
    COLORS,
    MESSAGES,
    DEFAULT_DIMENSION_CONFIG,
    SOUNDS,
    ACTIONS,
    DAMAGE,
    PARTICLE_STYLES,
    BORDER_COLORS,
    STORAGE_KEYS,
    DIMENSIONS,
    DIMENSION_NAMES,
    DIMENSION_COLORS,
    RESERVED_TARGETS,
    WALL,
} from './constants.js';
import {
    getDimensionKey,
    validateNumericInput,
    findSafeY,
    findGround,
    formatDuration,
    sanitizePlayerName,
} from './utils.js';
import { BorderEventEmitter, BorderEvents } from './events.js';
import { safeReturnPlayerToBorder } from './safe-teleport-loader.js';
import { drawWalls, isWallDue } from './WallRenderer.js';
import {
    applyServerBorderPolicy,
    isPlayerBypassPermitted,
    isPolicyLockedRegion,
    POLICY_LOCKED_MESSAGE,
    resolveRiding,
    findSafeBorderDestination,
    SERVER_BORDER_POLICY,
} from './server-policy.js';

const AREA_ID_PATTERN = /^[a-z0-9_]{1,24}$/;

/** Offsets from a clicked block to where a block placed on that face goes. */
const FACE_OFFSETS = {
    [Direction.Up]: { x: 0, y: 1, z: 0 },
    [Direction.Down]: { x: 0, y: -1, z: 0 },
    [Direction.North]: { x: 0, y: 0, z: -1 },
    [Direction.South]: { x: 0, y: 0, z: 1 },
    [Direction.East]: { x: 1, y: 0, z: 0 },
    [Direction.West]: { x: -1, y: 0, z: 0 },
};

/** Round to one decimal place, for sizes in chunks that may be mid-resize. */
const oneDecimal = (n) => Math.round(n * 10) / 10;

/**
 * Manages world border functionality across all dimensions.
 * Border sizes are configured in CHUNKS; geometry is worked out in blocks.
 */
export class WorldBorderManager {
    constructor() {
        /** Main border settings per dimension */
        this.config = JSON.parse(JSON.stringify(DEFAULT_DIMENSION_CONFIG));
        /** @type {Array<{id: string, name: string, dimension: string, settings: object}>} Custom areas */
        this.areas = [];
        /** @type {string[]} Player names allowed to pass through the border (display casing) */
        this.whitelist = [];
        /** @type {Set<string>} Lower-cased whitelist for fast lookups */
        this.whitelistLookup = new Set();
        /** @type {Map<string, string>} playerId -> id of the region the player is (or was last) inside */
        this.currentRegion = new Map();
        this.events = new BorderEventEmitter();
        this.dimensionChangeTracker = new Map();
        this.lastKnownDimension = new Map();
        /** @type {Map<string, number>} playerId -> knockbacks in a row that left them outside */
        this.knockbackStreak = new Map();
        /** @type {Set<string>} Players just (re)spawned: teleported rather than damaged or pushed if outside */
        this.justSpawned = new Set();
        this.lastValidInBoundsPosition = new Map();
        this.recentPortalReturns = new Map();
        /** Real time of the last resize step, so time the world is closed doesn't count */
        this.lastResizeStep = Date.now();
        this.lastResizeSave = 0;
        /** Passes of the wall loop, for the refresh cadence */
        this.wallPass = 0;
        this.init();
    }

    // ==========================================
    // HELPER: Convert chunks to blocks
    // ==========================================

    chunksToBlocks(chunks) {
        return chunks * CHUNK_SIZE;
    }

    // ==========================================
    // INITIALIZATION
    // ==========================================

    init() {
        system.runTimeout(() => {
            this.loadConfig();
            this.loadAreas();
            this.loadWhitelist();
            this.lastResizeStep = Date.now();
            this.startPlayerMonitoring();
            this.registerPlayerCleanup();
            this.registerInteractionPrevention();
            this.registerExplosionProtection();
            this.registerDimensionChangeTracking();
        }, DEFAULTS.INIT_DELAY);
    }

    registerDimensionChangeTracking() {
        try {
            world.afterEvents.playerDimensionChange.subscribe((event) => {
                const player = event.player;
                if (!player) return;
                this.dimensionChangeTracker.set(player.id, system.currentTick);
                system.run(() => {
                    try {
                        if (player.isValid) this.enforceImmediateBorderReturn(player, 'dimension_change');
                    } catch {}
                });
            });
        } catch (e) {
            console.warn('Failed to register dimension change tracking:', e);
        }
        // A player who respawns or joins outside the border is put back
        // inside rather than damaged, so a spawn point outside a Damage
        // border can't trap them in a death loop.
        world.afterEvents.playerSpawn.subscribe((event) => {
            const player = event.player;
            if (!player) return;
            this.justSpawned.add(player.id);
            system.run(() => {
                try {
                    if (player.isValid) this.enforceImmediateBorderReturn(player, event.initialSpawn ? 'login' : 'respawn');
                } catch {}
            });
        });
    }

    registerPlayerCleanup() {
        world.afterEvents.playerLeave.subscribe((event) => {
            this.dimensionChangeTracker.delete(event.playerId);
            this.lastKnownDimension.delete(event.playerId);
            this.currentRegion.delete(event.playerId);
            this.knockbackStreak.delete(event.playerId);
            this.justSpawned.delete(event.playerId);
            this.lastValidInBoundsPosition.delete(event.playerId);
            this.recentPortalReturns.delete(event.playerId);
            this.events.emit(BorderEvents.PLAYER_CLEANUP, { playerId: event.playerId });
        });
    }

    registerInteractionPrevention() {
        /**
         * Region whose interaction rules apply to this player, or null if
         * nothing restricts them right now. Authoritative main border always caps named areas.
         */
        const restrictingRegion = (player) => {
            const dimKey = getDimensionKey(player.dimension.id);
            const strictDim = (dimKey === 'overworld' || dimKey === 'nether');
            if (!strictDim && this.hasBypass(player)) return null;

            const main = this.getMainRegion(dimKey);
            if (main && main.settings && main.settings.enabled) {
                if (this.isLocationOutsideBorder(player.location, main.settings)) {
                    return main.settings.preventInteraction ? main : null;
                }
            }

            const resolved = this.resolvePlayerRegion(player);
            const region = resolved ? resolved.region : main;
            if (!region || !region.settings.enabled || !region.settings.preventInteraction) return null;
            return region;
        };

        const tell = (player, region) => system.run(() => {
            try { showHudNotice(player, MESSAGES.INTERACTION_PREVENTED(this.borderNames(region))); } catch {}
        });

        const isOutsideAny = (loc, region, isBlock = false) => {
            if (!loc) return false;
            const dimKey = region?.dimension || 'overworld';
            const main = this.getMainRegion(dimKey);
            const check = isBlock ? this.isBlockOutsideBorder.bind(this) : this.isLocationOutsideBorder.bind(this);
            if (check(loc, region.settings)) return true;
            if (main && main.settings && main.settings.enabled && check(loc, main.settings)) return true;
            return false;
        };

        // Prevent block breaking outside border
        world.beforeEvents.playerBreakBlock.subscribe((event) => {
            const region = restrictingRegion(event.player);
            if (!region) return;
            const playerOutside = isOutsideAny(event.player.location, region, false);
            const blockOutside = isOutsideAny(event.block.location, region, true);
            if (playerOutside || blockOutside) {
                event.cancel = true;
                tell(event.player, region);
                if (playerOutside) {
                    system.run(() => this.teleportPlayerBack(event.player, event.player.location, region.settings, region));
                }
            }
        });

        // Prevent using a block outside the border, and block interact faces guards
        world.beforeEvents.playerInteractWithBlock.subscribe((event) => {
            const region = restrictingRegion(event.player);
            if (!region) return;

            const playerOutside = isOutsideAny(event.player.location, region, false);
            let blocked = playerOutside || isOutsideAny(event.block.location, region, true);
            if (!blocked && event.itemStack) {
                const offset = FACE_OFFSETS[event.blockFace];
                if (offset) {
                    const { x, y, z } = event.block.location;
                    blocked = isOutsideAny({ x: x + offset.x, y: y + offset.y, z: z + offset.z }, region, true);
                }
            }
            if (blocked) {
                event.cancel = true;
                if (event.isFirstEvent) tell(event.player, region);
                if (playerOutside) {
                    system.run(() => this.teleportPlayerBack(event.player, event.player.location, region.settings, region));
                }
            }
        });

        // Prevent placing blocks outside border (Beta beforeEvent, avoids double mutations with LandClaim)
        try {
            world.beforeEvents.playerPlaceBlock?.subscribe((event) => {
                const player = event.player;
                if (!player) return;
                const region = restrictingRegion(player);
                if (!region) return;

                const playerOutside = isOutsideAny(player.location, region, false);
                const blockOutside = isOutsideAny(event.block.location, region, true);

                if (playerOutside || blockOutside) {
                    event.cancel = true;
                    tell(player, region);
                    if (playerOutside) {
                        system.run(() => this.teleportPlayerBack(player, player.location, region.settings, region));
                    }
                }
            });
        } catch {}

        // Prevent interacting with entities outside the border or while outside
        try {
            world.beforeEvents.playerInteractWithEntity?.subscribe((event) => {
                const player = event.player;
                const region = restrictingRegion(player);
                if (!region) return;

                const playerOutside = isOutsideAny(player.location, region, false);
                const targetOutside = event.target ? isOutsideAny(event.target.location, region, false) : false;

                if (playerOutside || targetOutside) {
                    event.cancel = true;
                    tell(player, region);
                    if (playerOutside) {
                        system.run(() => this.teleportPlayerBack(player, player.location, region.settings, region));
                    }
                }
            });
        } catch {}

        // Prevent hitting/damaging entities outside the border or while outside (actual Bedrock entityHurt beforeEvent)
        try {
            world.beforeEvents.entityHurt?.subscribe((event) => {
                const victim = event.hurtEntity;
                if (victim?.typeId === 'minecraft:player') {
                    const victimRegion = restrictingRegion(victim);
                    if (victimRegion && isOutsideAny(victim.location, victimRegion, false)) {
                        event.cancel = true;
                        system.run(() => this.teleportPlayerBack(victim, victim.location, victimRegion.settings, victimRegion));
                        return;
                    }
                }
                const player = event.damageSource?.damagingEntity;
                if (!player || player.typeId !== 'minecraft:player') return;
                const region = restrictingRegion(player);
                if (!region) return;

                const playerOutside = isOutsideAny(player.location, region, false);
                const targetOutside = event.hurtEntity ? isOutsideAny(event.hurtEntity.location, region, false) : false;

                if (playerOutside || targetOutside) {
                    event.cancel = true;
                    tell(player, region);
                    if (playerOutside) {
                        system.run(() => this.teleportPlayerBack(player, player.location, region.settings, region));
                    }
                }
            });
        } catch {}

        // Prevent item usage outside the border
        try {
            world.beforeEvents.itemUse?.subscribe((event) => {
                const player = event.source;
                if (!player || player.typeId !== 'minecraft:player') return;
                const region = restrictingRegion(player);
                if (!region) return;

                if (isOutsideAny(player.location, region, false)) {
                    event.cancel = true;
                    tell(player, region);
                    system.run(() => this.teleportPlayerBack(player, player.location, region.settings, region));
                }
            });
        } catch {}
    }

    /**
     * With Prevent Interaction on, an explosion inside a border doesn't
     * break blocks outside it, so TNT can't be used to reach past the border.
     */
    registerExplosionProtection() {
        world.beforeEvents.explosion.subscribe((event) => {
            const blocks = event.getImpactedBlocks();
            if (!blocks.length) return;

            const dimKey = getDimensionKey(event.dimension.id);
            let origin = blocks[0].location;
            try {
                if (event.source?.isValid) origin = event.source.location;
            } catch {}

            const guards = this.getRegions(dimKey).filter(r =>
                r.settings.enabled && r.settings.preventInteraction && this.distanceOutside(origin, r.settings) <= 0);
            if (!guards.length) return;

            const kept = blocks.filter(block => guards.some(r => !this.isBlockOutsideBorder(block.location, r.settings)));
            if (kept.length !== blocks.length) event.setImpactedBlocks(kept);
        });
    }

    /**
     * How player messages name a border: "the world border" for a
     * dimension's own border, or a custom area's name, highlighted.
     * @param {object} region
     * @returns {{name: string, edge: string}} name: what players are inside or
     *     outside of; edge: what they approach or reach
     */
    borderNames(region) {
        if (!region || region.isMain) return { name: 'the world border', edge: 'the world border' };
        const name = `${COLORS.INFO}${region.name}${COLORS.ERROR}`;
        return { name, edge: `the edge of ${name}` };
    }

    // ==========================================
    // GEOMETRY
    // ==========================================

    /**
     * Whether these settings are the Nether's and follow the Overworld.
     */
    followsOverworld(settings) {
        return settings === this.config.nether && !!settings.followOverworld;
    }

    /**
     * Where a border is right now. Size is from the centre to each side, in
     * blocks, and may be fractional while a timed resize runs.
     * @returns {{centerX: number, centerZ: number, size: number}}
     */
    geometry(settings) {
        if (this.followsOverworld(settings)) {
            const overworld = this.geometry(this.config.overworld);
            return {
                centerX: overworld.centerX / NETHER_SCALE,
                centerZ: overworld.centerZ / NETHER_SCALE,
                size: overworld.size / NETHER_SCALE,
            };
        }
        return { centerX: settings.centerX, centerZ: settings.centerZ, size: this.currentSize(settings) };
    }

    /**
     * A border's own size in blocks, partway through any timed resize.
     */
    currentSize(settings) {
        const resize = settings.resize;
        if (!resize) return this.chunksToBlocks(settings.sizeChunks);
        const progress = Math.min(1, Math.max(0, resize.elapsedMs / resize.durationMs));
        return resize.fromBlocks + (resize.toBlocks - resize.fromBlocks) * progress;
    }

    /**
     * -1 while a border is shrinking, 1 while growing, 0 when still.
     */
    resizeDirection(settings) {
        if (this.followsOverworld(settings)) return this.resizeDirection(this.config.overworld);
        const resize = settings.resize;
        return resize ? Math.sign(resize.toBlocks - resize.fromBlocks) : 0;
    }

    /**
     * Check if a location is outside a region's border
     * @param {Object} location - Location to check (with x, z properties)
     * @param {Object} settings - Region settings
     * @returns {boolean} - True if outside border
     */
    isLocationOutsideBorder(location, settings) {
        return this.distanceOutside(location, settings) > 0;
    }

    /**
     * Whether a block lies outside a border. Measured from the middle of the
     * block, so a block just past the positive (east/south) edge counts as
     * outside like one just past the negative edge.
     */
    isBlockOutsideBorder(blockLocation, settings) {
        return this.distanceOutside({ x: blockLocation.x + 0.5, z: blockLocation.z + 0.5 }, settings) > 0;
    }

    /**
     * How far (in blocks) a location is beyond a region's edge. Negative
     * values mean the location is inside, by that many blocks.
     */
    distanceOutside(location, settings) {
        const { centerX, centerZ, size } = this.geometry(settings);
        const x = Math.abs(location.x - centerX);
        const z = Math.abs(location.z - centerZ);
        return Math.max(x, z) - size;
    }

    // ==========================================
    // CONFIG MANAGEMENT
    // ==========================================

    loadConfig() {
        try {
            const savedConfig = world.getDynamicProperty(STORAGE_KEYS.CONFIG);
            if (savedConfig) {
                const parsedConfig = JSON.parse(String(savedConfig));
                for (const dim in this.config) {
                    if (parsedConfig[dim]) {
                        const savedCenterX = parsedConfig[dim].centerX;
                        const savedCenterZ = parsedConfig[dim].centerZ;
                        this.config[dim] = { ...this.config[dim], ...parsedConfig[dim] };
                        if (savedCenterX !== undefined) this.config[dim].centerX = savedCenterX;
                        if (savedCenterZ !== undefined) this.config[dim].centerZ = savedCenterZ;

                        // Migration: convert old 'size' (blocks) to 'sizeChunks'
                        if (parsedConfig[dim].size && !parsedConfig[dim].sizeChunks) {
                            this.config[dim].sizeChunks = Math.ceil(parsedConfig[dim].size / CHUNK_SIZE);
                            delete this.config[dim].size;
                        }
                        this.normalizeSettings(this.config[dim]);
                    }
                }
            }
        } catch (error) {
            console.warn('Failed to load world border config, using defaults');
        }
        applyServerBorderPolicy(this.config);
    }

    /**
     * Pull saved settings back into range after loading.
     */
    normalizeSettings(settings) {
        // Pre-4.0 numbered styles no longer exist -> revert to default
        if (!PARTICLE_STYLES.OPTIONS.includes(settings.particleStyle)) settings.particleStyle = 'default';
        if (!ACTIONS.OPTIONS.includes(settings.action)) settings.action = 'teleport';
        const r = settings.resize;
        if (r && !(r.durationMs > 0 && Number.isFinite(r.fromBlocks) && Number.isFinite(r.toBlocks) && Number.isFinite(r.elapsedMs))) {
            delete settings.resize;
        }
    }

    saveConfig() {
        try {
            world.setDynamicProperty(STORAGE_KEYS.CONFIG, JSON.stringify(this.config));
            this.events.emit(BorderEvents.CONFIG_CHANGED, { config: this.config });
        } catch (error) {
            console.warn('Failed to save world border config');
        }
    }

    // ==========================================
    // CUSTOM AREAS
    // ==========================================

    /**
     * Load areas, one dynamic property each. Worlds from 4.0.0 kept them all
     * in one property; those are moved over once and the old property removed.
     */
    loadAreas() {
        const parsed = [];
        try {
            for (const key of world.getDynamicPropertyIds()) {
                if (!key.startsWith(STORAGE_KEYS.AREA_PREFIX)) continue;
                try {
                    parsed.push(JSON.parse(String(world.getDynamicProperty(key))));
                } catch {
                    console.warn(`Skipping unreadable world border area ${key}`);
                }
            }

            const legacy = world.getDynamicProperty(STORAGE_KEYS.LEGACY_AREAS);
            if (legacy) {
                const old = JSON.parse(String(legacy));
                if (Array.isArray(old)) {
                    for (const area of old) {
                        if (!parsed.some(a => a?.id === area?.id)) parsed.push(area);
                    }
                }
            }
        } catch (error) {
            console.warn('Failed to load world border areas:', error);
        }

        this.areas = parsed.filter(a => a && typeof a.id === 'string' && DIMENSIONS.includes(a.dimension) && a.settings);
        // Fill in any settings added since the area was saved
        for (const area of this.areas) {
            area.settings = { ...DEFAULT_DIMENSION_CONFIG[area.dimension], ...area.settings };
            delete area.settings.followOverworld;
            this.normalizeSettings(area.settings);
        }

        if (world.getDynamicProperty(STORAGE_KEYS.LEGACY_AREAS) !== undefined) {
            this.areas.forEach(area => this.saveArea(area, false));
            world.setDynamicProperty(STORAGE_KEYS.LEGACY_AREAS, undefined);
        }
    }

    /**
     * Save one area.
     * @param {object} area
     * @param {boolean} [notify] - Emit AREAS_CHANGED
     */
    saveArea(area, notify = true) {
        try {
            world.setDynamicProperty(STORAGE_KEYS.AREA_PREFIX + area.id, JSON.stringify(area));
            if (notify) this.events.emit(BorderEvents.AREAS_CHANGED, { areas: this.areas });
        } catch (error) {
            console.warn(`Failed to save world border area ${area.id}`);
        }
    }

    getArea(id) {
        const key = String(id ?? '').toLowerCase();
        return this.areas.find(a => a.id === key) ?? null;
    }

    getAreasInDimension(dimKey) {
        return this.areas.filter(a => a.dimension === dimKey);
    }

    /**
     * Create a custom area. Settings are copied from the dimension's main
     * border so the area behaves like the world it lives in until edited.
     */
    createArea(id, name, dimension, centerX, centerZ, sizeChunks) {
        const key = String(id ?? '').trim().toLowerCase();
        if (!AREA_ID_PATTERN.test(key)) return this.fail(MESSAGES.AREA_INVALID_ID);
        if (RESERVED_TARGETS.includes(key)) return this.fail(MESSAGES.AREA_RESERVED_ID(key));
        if (this.getArea(key)) return this.fail(MESSAGES.AREA_EXISTS(key));

        const dim = String(dimension ?? '').toLowerCase();
        if (!DIMENSIONS.includes(dim)) return this.fail(MESSAGES.INVALID_DIMENSION);
        if (this.getAreasInDimension(dim).length >= DEFAULTS.MAX_AREAS_PER_DIMENSION) {
            return this.fail(MESSAGES.AREA_LIMIT(DIMENSION_NAMES[dim], DEFAULTS.MAX_AREAS_PER_DIMENSION));
        }

        const cx = typeof centerX === 'string' ? parseInt(centerX) : centerX;
        const cz = typeof centerZ === 'string' ? parseInt(centerZ) : centerZ;
        if (isNaN(cx) || isNaN(cz)) return this.fail(MESSAGES.INVALID_CENTER_COORDS);

        const sizeValidation = validateNumericInput(sizeChunks, DEFAULTS.MIN_BORDER_SIZE_CHUNKS, Infinity, 'Size');
        if (!sizeValidation.valid) return this.fail(`${COLORS.ERROR}${sizeValidation.error}`);

        const displayName = String(name ?? '').trim().substring(0, 32) || key;

        const settings = {
            ...JSON.parse(JSON.stringify(this.config[dim])),
            enabled: true,
            centerX: cx,
            centerZ: cz,
            sizeChunks: sizeValidation.value,
        };
        delete settings.followOverworld;
        delete settings.resize;

        const area = { id: key, name: displayName, dimension: dim, settings };
        this.areas.push(area);
        this.saveArea(area);
        return this.ok(MESSAGES.AREA_CREATED(displayName, DIMENSION_NAMES[dim]));
    }

    deleteArea(id) {
        const area = this.getArea(id);
        if (!area) return this.fail(MESSAGES.AREA_NOT_FOUND(String(id ?? '')));
        this.areas = this.areas.filter(a => a !== area);
        // Players who were tracked against this area get re-evaluated next tick
        for (const [playerId, regionId] of this.currentRegion) {
            if (regionId === area.id) this.currentRegion.delete(playerId);
        }
        try {
            world.setDynamicProperty(STORAGE_KEYS.AREA_PREFIX + area.id, undefined);
        } catch {}
        this.events.emit(BorderEvents.AREAS_CHANGED, { areas: this.areas });
        return this.ok(MESSAGES.AREA_DELETED(area.name));
    }

    renameArea(id, name) {
        const area = this.getArea(id);
        if (!area) return this.fail(MESSAGES.AREA_NOT_FOUND(String(id ?? '')));
        const displayName = String(name ?? '').trim().substring(0, 32);
        if (!displayName) return this.fail(MESSAGES.AREA_INVALID_NAME);
        area.name = displayName;
        this.saveArea(area);
        return this.ok(MESSAGES.AREA_RENAMED(area.id, displayName));
    }

    // ==========================================
    // REGIONS
    // ==========================================

    /**
     * The main region for a dimension (wraps this.config[dim]).
     */
    getMainRegion(dimKey) {
        applyServerBorderPolicy(this.config);
        if (!this.config[dimKey]) return null;
        return { id: dimKey, name: DIMENSION_NAMES[dimKey], dimension: dimKey, isMain: true, settings: this.config[dimKey] };
    }

    /**
     * Look up any region (main or area) by id.
     */
    getRegion(id) {
        const key = String(id ?? '').toLowerCase();
        if (DIMENSIONS.includes(key)) return this.getMainRegion(key);
        const area = this.getArea(key);
        return area ? { ...area, isMain: false } : null;
    }

    /**
     * All regions in a dimension, main border first.
     */
    getRegions(dimKey) {
        const main = this.getMainRegion(dimKey);
        if (!main) return [];
        return [main, ...this.getAreasInDimension(dimKey).map(a => ({ ...a, isMain: false }))];
    }

    /**
     * Every region in every dimension.
     */
    getAllRegions() {
        return DIMENSIONS.flatMap(dim => this.getRegions(dim));
    }

    /**
     * The region currently tracked for a player, if it is still valid for
     * the dimension they are in.
     */
    getPlayerRegion(player) {
        const id = this.currentRegion.get(player.id);
        if (!id) return null;
        const region = this.getRegion(id);
        if (!region || region.dimension !== getDimensionKey(player.dimension.id)) return null;
        return region;
    }

    /**
     * Work out which region governs a player right now and update tracking.
     *
     *  - Still inside their current region: keep it.
     *  - Otherwise inside one or more regions: pick the largest (so walking
     *    into an area that overlaps the main border does not trap you in it).
     *  - Inside none: fall back to the region they were last inside so they
     *    are pushed back where they came from. With no history, the main
     *    border applies if it is enabled; otherwise (arena-only setups) the
     *    player roams freely until they enter an area.
     *
     * @returns {{region: object, inside: boolean}|null} null when nothing restricts the player
     */
    resolvePlayerRegion(player) {
        const dimKey = getDimensionKey(player.dimension.id);
        const location = player.location;
        const main = this.getMainRegion(dimKey);

        // Authoritative MAIN border always caps named areas
        if (main && main.settings && main.settings.enabled) {
            if (this.distanceOutside(location, main.settings) > 0) {
                this.trackRegion(player, main);
                return { region: main, inside: false };
            }
        }

        const regions = this.getRegions(dimKey).filter(r => r.settings.enabled);
        if (!regions.length) return null;

        const previousId = this.currentRegion.get(player.id);
        const containing = regions.filter(r => this.distanceOutside(location, r.settings) <= 0);

        let region = containing.find(r => r.id === previousId);
        if (!region && containing.length) {
            region = containing.reduce((a, b) => (this.geometry(b.settings).size > this.geometry(a.settings).size ? b : a));
        }

        if (region) {
            this.trackRegion(player, region);
            return { region, inside: true };
        }

        // Outside everything: return them to where they came from
        let last = regions.find(r => r.id === previousId);
        if (!last) {
            last = regions.find(r => r.isMain);
            if (!last) return null;
            this.trackRegion(player, last);
        }
        return { region: last, inside: false };
    }

    trackRegion(player, region) {
        const previousId = this.currentRegion.get(player.id);
        if (previousId === region.id) return;
        this.currentRegion.set(player.id, region.id);
        this.events.emit(BorderEvents.PLAYER_REGION_CHANGED, { player, from: previousId ?? null, to: region.id });
    }

    // ==========================================
    // BYPASS WHITELIST
    // ==========================================

    loadWhitelist() {
        try {
            const saved = world.getDynamicProperty(STORAGE_KEYS.WHITELIST);
            const parsed = saved ? JSON.parse(String(saved)) : [];
            this.whitelist = Array.isArray(parsed) ? parsed.filter(n => typeof n === 'string') : [];
        } catch (error) {
            console.warn('Failed to load world border whitelist, starting empty');
            this.whitelist = [];
        }
        this.rebuildWhitelistLookup();
    }

    saveWhitelist() {
        try {
            world.setDynamicProperty(STORAGE_KEYS.WHITELIST, JSON.stringify(this.whitelist));
            this.events.emit(BorderEvents.WHITELIST_CHANGED, { whitelist: [...this.whitelist] });
        } catch (error) {
            console.warn('Failed to save world border whitelist');
        }
    }

    rebuildWhitelistLookup() {
        this.whitelistLookup = new Set(this.whitelist.map(n => n.toLowerCase()));
    }

    /**
     * Whether a player may pass through the border.
     * Authoritative survival policy: ordinary players cannot bypass via tags, UI, or settings.
     * Only whitelisted operators or creative/spectator players are permitted.
     * @param {import('@minecraft/server').Player} player
     * @returns {boolean}
     */
    hasBypass(player) {
        return ["minecraft:overworld", "minecraft:nether"].includes(player.dimension.id) ? false : isPlayerBypassPermitted(player, this.whitelistLookup);
    }

    isWhitelisted(name) {
        return this.whitelistLookup.has(name.trim().toLowerCase());
    }

    whitelistAdd(playerName) {
        const name = sanitizePlayerName(playerName ?? '');
        if (!name) return this.fail(MESSAGES.WHITELIST_INVALID_NAME);
        if (this.isWhitelisted(name)) return this.fail(MESSAGES.WHITELIST_ALREADY(name));

        // Prefer the online player's exact casing if they're connected
        const online = world.getPlayers().find(p => p.name.toLowerCase() === name.toLowerCase());
        const storedName = online ? online.name : name;

        this.whitelist.push(storedName);
        this.rebuildWhitelistLookup();
        this.saveWhitelist();
        if (online) {
            online.sendMessage(
                isPlayerBypassPermitted(online, this.whitelistLookup)
                    ? MESSAGES.BYPASS_GRANTED_SELF
                    : MESSAGES.WHITELIST_NO_SURVIVAL_BYPASS
            );
        }
        return this.ok(MESSAGES.WHITELIST_ADDED(storedName));
    }

    whitelistRemove(playerName) {
        const name = sanitizePlayerName(playerName ?? '');
        if (!name) return this.fail(MESSAGES.WHITELIST_INVALID_NAME);
        const index = this.whitelist.findIndex(n => n.toLowerCase() === name.toLowerCase());
        if (index === -1) return this.fail(MESSAGES.WHITELIST_NOT_FOUND(name));

        const [removed] = this.whitelist.splice(index, 1);
        this.rebuildWhitelistLookup();
        this.saveWhitelist();
        world.getPlayers().find(p => p.name === removed)?.sendMessage(MESSAGES.BYPASS_REVOKED_SELF);
        return this.ok(MESSAGES.WHITELIST_REMOVED(removed));
    }

    whitelistClear() {
        this.whitelist = [];
        this.rebuildWhitelistLookup();
        this.saveWhitelist();
        return this.ok(MESSAGES.WHITELIST_CLEARED);
    }

    // ==========================================
    // SETTINGS API
    // Used by both the menu UI and scriptevents. Every method returns
    // { ok: boolean, message: string } and never talks to a player directly.
    // A "target" is 'all', a dimension key, or an area id.
    // ==========================================

    ok(message) { return { ok: true, message }; }
    fail(message) { return { ok: false, message }; }

    /**
     * Resolve a target argument to the regions it refers to.
     * @returns {object[]|null} regions, or null if the target is unknown
     */
    resolveTargets(target) {
        const t = String(target ?? '').toLowerCase();
        if (t === 'all') return DIMENSIONS.map(d => this.getMainRegion(d));
        const region = this.getRegion(t);
        return region ? [region] : null;
    }

    /**
     * Targets whose size or centre can be changed: a Nether border that
     * follows the Overworld is left out of 'all', and is an error on its own.
     * @returns {{regions?: object[], error?: object}}
     */
    resolveGeometryTargets(target) {
        const regions = this.resolveTargets(target);
        if (!regions) return { error: this.fail(MESSAGES.INVALID_TARGET) };
        const free = regions.filter(r => !this.followsOverworld(r.settings));
        if (!free.length) return { error: this.fail(MESSAGES.NETHER_FOLLOWS) };
        return { regions: free };
    }

    /**
     * Human-readable label for a target, for feedback messages.
     */
    targetLabel(target) {
        const t = String(target ?? '').toLowerCase();
        if (t === 'all') return 'all dimensions';
        const region = this.getRegion(t);
        return region ? (region.isMain ? t : `area ${region.name}`) : t;
    }

    /**
     * Persist whichever stores the given regions belong to.
     */
    saveRegions(regions) {
        if (regions.some(r => r.isMain)) this.saveConfig();
        const areas = regions.filter(r => !r.isMain);
        for (const region of areas) {
            const area = this.getArea(region.id);
            if (area) this.saveArea(area, false);
        }
        if (areas.length) this.events.emit(BorderEvents.AREAS_CHANGED, { areas: this.areas });
    }

    /**
     * Apply a mutation to each region, then save.
     * @param {object[]} regions
     * @param {(settings: object, region: object) => void} mutate
     * @param {string} successMessage
     */
    applyToRegions(regions, mutate, successMessage) {
        const snapshots = regions.map(region => JSON.parse(JSON.stringify(region.settings)));
        for (const region of regions) mutate(region.settings, region);
        const fixedKeys = ['enabled', 'sizeChunks', 'action', 'preventInteraction', 'followOverworld'];
        const violatesPolicy = regions.some(region => {
            if (!isPolicyLockedRegion(region)) return false;
            const policy = SERVER_BORDER_POLICY[region.dimension];
            return fixedKeys.some(key => key in policy && region.settings[key] !== policy[key]) || region.settings.resize;
        });
        if (violatesPolicy) {
            regions.forEach((region, index) => {
                for (const key of Object.keys(region.settings)) delete region.settings[key];
                Object.assign(region.settings, snapshots[index]);
            });
            return this.fail(POLICY_LOCKED_MESSAGE);
        }
        this.saveRegions(regions);
        return this.ok(successMessage);
    }

    /**
     * Apply a mutation to each resolved region, then save.
     * @param {string} target
     * @param {(settings: object, region: object) => void} mutate
     * @param {string} successMessage
     */
    applyToTargets(target, mutate, successMessage) {
        const regions = this.resolveTargets(target);
        if (!regions) return this.fail(MESSAGES.INVALID_TARGET);
        return this.applyToRegions(regions, mutate, successMessage);
    }

    setEnabled(target, enabled) {
        const regions = this.resolveTargets(target);
        if (!regions) return this.fail(MESSAGES.INVALID_TARGET);
        const label = this.targetLabel(target);
        const changed = regions.filter(r => r.settings.enabled !== enabled);
        const result = this.applyToRegions(regions, (s) => { s.enabled = enabled; },
            enabled ? MESSAGES.BORDER_ENABLED(label) : MESSAGES.BORDER_DISABLED(label));
        for (const region of changed) {
            this.events.emit(enabled ? BorderEvents.BORDER_ENABLED : BorderEvents.BORDER_DISABLED, { target: region.id });
        }
        return result;
    }

    toggleBorder(target) {
        const regions = this.resolveTargets(target);
        if (!regions) return this.fail(MESSAGES.INVALID_TARGET);
        return this.setEnabled(target, !regions[0].settings.enabled);
    }

    /**
     * Set the size straight away. Stops any timed resize.
     */
    setSize(target, sizeChunks) {
        const { regions, error } = this.resolveGeometryTargets(target);
        if (error) return error;

        const validation = validateNumericInput(sizeChunks, DEFAULTS.MIN_BORDER_SIZE_CHUNKS, Infinity, 'Size');
        if (!validation.valid) return this.fail(`${COLORS.ERROR}${validation.error}`);
        const chunks = validation.value;

        return this.applyToRegions(regions, (s) => { s.sizeChunks = chunks; delete s.resize; },
            MESSAGES.SIZE_SET(chunks, this.targetLabel(target)));
    }

    /**
     * Grow (positive) or shrink (negative) the border by a number of chunks,
     * straight away or over `durationMs`. Never shrinks below the minimum size.
     * The change is from the size the border is heading for, so a daily
     * "shrink by 1" stacks with a resize already running.
     */
    adjustSize(target, deltaChunks, durationMs = 0) {
        const { regions, error } = this.resolveGeometryTargets(target);
        if (error) return error;

        const delta = typeof deltaChunks === 'string' ? parseInt(deltaChunks) : deltaChunks;
        if (isNaN(delta) || delta === 0) return this.fail(MESSAGES.INVALID_SIZE);

        const label = this.targetLabel(target);
        if (durationMs > 0) {
            const result = this.applyToRegions(
                regions,
                (s) => this.beginResize(s, Math.max(DEFAULTS.MIN_BORDER_SIZE_CHUNKS, s.sizeChunks + delta), durationMs),
                `${MESSAGES.SIZE_ADJUSTED(delta, label)} ${COLORS.NEUTRAL}(over ${formatDuration(durationMs)})`
            );
            if (result.ok) this.events.emit(BorderEvents.RESIZE_STARTED, { target: String(target).toLowerCase() });
            return result;
        }

        return this.applyToRegions(regions, (s) => {
            s.sizeChunks = Math.max(DEFAULTS.MIN_BORDER_SIZE_CHUNKS, s.sizeChunks + delta);
            delete s.resize;
        }, MESSAGES.SIZE_ADJUSTED(delta, label));
    }

    setCenter(target, x, z) {
        const { regions, error } = this.resolveGeometryTargets(target);
        if (error) return error;

        const cx = typeof x === 'string' ? parseInt(x) : x;
        const cz = typeof z === 'string' ? parseInt(z) : z;
        if (isNaN(cx) || isNaN(cz)) return this.fail(MESSAGES.INVALID_CENTER_COORDS);

        return this.applyToRegions(regions, (s) => { s.centerX = cx; s.centerZ = cz; },
            MESSAGES.CENTER_SET(cx, cz, this.targetLabel(target)));
    }

    setWarning(target, enabled) {
        const label = this.targetLabel(target);
        return this.applyToTargets(target, (s) => { s.warning = enabled; },
            enabled ? MESSAGES.WARNING_ENABLED(label) : MESSAGES.WARNING_DISABLED(label));
    }

    setWarnDistance(target, distance) {
        const validation = validateNumericInput(distance, 0, DEFAULTS.MAX_WARN_DISTANCE, 'Warning distance');
        if (!validation.valid) return this.fail(`${COLORS.ERROR}${validation.error}`);
        const dist = validation.value;
        return this.applyToTargets(target, (s) => { s.warnDistance = dist; },
            MESSAGES.WARN_DIST_SET(dist, this.targetLabel(target)));
    }

    setAction(target, action) {
        const a = String(action ?? '').toLowerCase();
        if (!ACTIONS.OPTIONS.includes(a)) return this.fail(MESSAGES.INVALID_ACTION);
        return this.applyToTargets(target, (s) => { s.action = a; },
            MESSAGES.ACTION_SET(a, this.targetLabel(target)));
    }

    /**
     * Damage action settings: the safe zone past the border, and damage per
     * block beyond it.
     */
    setDamage(target, buffer, perBlock) {
        const b = typeof buffer === 'string' ? parseFloat(buffer) : buffer;
        const rate = typeof perBlock === 'string' ? parseFloat(perBlock) : perBlock;
        if (!Number.isFinite(b) || b < 0 || b > DAMAGE.MAX_BUFFER || !Number.isFinite(rate) || rate <= 0) {
            return this.fail(MESSAGES.INVALID_DAMAGE);
        }
        return this.applyToTargets(target, (s) => { s.damageBuffer = b; s.damagePerBlock = rate; },
            MESSAGES.DAMAGE_SET(b, rate, this.targetLabel(target)));
    }

    setParticles(target, enabled) {
        return this.applyToTargets(target, (s) => { s.particlesEnabled = enabled; },
            MESSAGES.PARTICLES_SET(enabled, this.targetLabel(target)));
    }

    setAnimated(target, enabled) {
        return this.applyToTargets(target, (s) => { s.particleAnimated = enabled; },
            MESSAGES.ANIMATED_SET(enabled, this.targetLabel(target)));
    }

    setInteractionPrevention(target, enabled) {
        return this.applyToTargets(target, (s) => { s.preventInteraction = enabled; },
            MESSAGES.INTERACTION_SET(enabled, this.targetLabel(target)));
    }

    setStyle(target, style) {
        let key = String(style ?? '').toLowerCase().replace(/[\s-]/g, '_');
        // Also accept the display name, e.g. "glass_circle" for 'circle_glass'
        const byName = PARTICLE_STYLES.NAMES.findIndex(n => n.toLowerCase().replace(/\s/g, '_') === key);
        if (byName !== -1) key = PARTICLE_STYLES.OPTIONS[byName];
        if (!PARTICLE_STYLES.OPTIONS.includes(key)) return this.fail(MESSAGES.INVALID_STYLE(PARTICLE_STYLES.OPTIONS));
        const name = PARTICLE_STYLES.NAMES[PARTICLE_STYLES.OPTIONS.indexOf(key)];
        return this.applyToTargets(target, (s) => { s.particleStyle = key; },
            MESSAGES.STYLE_SET(name, this.targetLabel(target)));
    }

    setColor(target, color) {
        const key = String(color ?? '').toLowerCase();
        if (!BORDER_COLORS.OPTIONS.includes(key)) return this.fail(MESSAGES.INVALID_COLOR(BORDER_COLORS.OPTIONS));
        const index = BORDER_COLORS.OPTIONS.indexOf(key);
        return this.applyToTargets(target, (s) => { s.particleColor = key; },
            MESSAGES.COLOR_SET(`${BORDER_COLORS.CODES[index]}${BORDER_COLORS.NAMES[index]}`, this.targetLabel(target)));
    }

    setOpacity(target, percent) {
        const p = typeof percent === 'string' ? parseInt(percent) : percent;
        if (isNaN(p) || p < 0 || p > 100) return this.fail(MESSAGES.INVALID_OPACITY);
        return this.applyToTargets(target, (s) => { s.particleOpacity = p / 100; },
            MESSAGES.OPACITY_SET(p, this.targetLabel(target)));
    }

    /**
     * Make the Nether border follow the Overworld's, divided by 8. Switching
     * it off keeps the Nether border where it was (to the nearest chunk), so
     * nothing jumps.
     */
    setFollowOverworld(enabled) {
        const nether = this.config.nether;
        if (!enabled && nether.followOverworld) {
            const { centerX, centerZ, size } = this.geometry(nether);
            nether.centerX = Math.round(centerX);
            nether.centerZ = Math.round(centerZ);
            nether.sizeChunks = Math.max(DEFAULTS.MIN_BORDER_SIZE_CHUNKS, Math.round(size / CHUNK_SIZE));
        }
        nether.followOverworld = enabled;
        delete nether.resize;
        this.saveConfig();
        return this.ok(MESSAGES.FOLLOW_SET(enabled));
    }

    // ==========================================
    // TIMED RESIZES
    // A resize runs from the size the border is at now to a new size in
    // whole chunks. sizeChunks holds the new size from the start, and
    // `resize` holds the progress: { fromBlocks, toBlocks, durationMs,
    // elapsedMs }. Progress is counted in real time while the world is open,
    // and saved every few seconds so a restart carries on close to where it
    // stopped.
    // ==========================================

    /**
     * Start (or replace) a resize on one border's settings.
     */
    beginResize(settings, sizeChunks, durationMs) {
        settings.resize = {
            fromBlocks: this.currentSize(settings),
            toBlocks: this.chunksToBlocks(sizeChunks),
            durationMs,
            elapsedMs: 0,
        };
        settings.sizeChunks = sizeChunks;
    }

    /**
     * Resize a border to `sizeChunks` over `durationMs`.
     */
    startResize(target, sizeChunks, durationMs) {
        const { regions, error } = this.resolveGeometryTargets(target);
        if (error) return error;
        if (regions.some(isPolicyLockedRegion)) return this.fail(POLICY_LOCKED_MESSAGE);

        const validation = validateNumericInput(sizeChunks, DEFAULTS.MIN_BORDER_SIZE_CHUNKS, Infinity, 'Size');
        if (!validation.valid) return this.fail(`${COLORS.ERROR}${validation.error}`);
        const chunks = validation.value;
        if (!(durationMs > 0)) return this.fail(MESSAGES.INVALID_DURATION);

        const moving = regions.filter(r => Math.abs(this.currentSize(r.settings) - this.chunksToBlocks(chunks)) > 1e-6);
        if (!moving.length) return this.fail(MESSAGES.RESIZE_SAME_SIZE);

        const from = oneDecimal(this.currentSize(moving[0].settings) / CHUNK_SIZE);
        const result = this.applyToRegions(
            moving,
            (s) => this.beginResize(s, chunks, durationMs),
            MESSAGES.RESIZE_STARTED(from, chunks, formatDuration(durationMs), this.targetLabel(target))
        );
        if (result.ok) {
            this.events.emit(BorderEvents.RESIZE_STARTED, { target: String(target).toLowerCase(), sizeChunks: chunks, durationMs });
        }
        return result;
    }

    /**
     * Stop a resize where it is, rounded to the nearest whole chunk.
     */
    stopResize(target) {
        const { regions, error } = this.resolveGeometryTargets(target);
        if (error) return error;
        if (regions.some(isPolicyLockedRegion)) return this.fail(POLICY_LOCKED_MESSAGE);
        const resizing = regions.filter(r => r.settings.resize);
        if (!resizing.length) return this.fail(MESSAGES.RESIZE_NONE(this.targetLabel(target)));

        for (const region of resizing) {
            const s = region.settings;
            s.sizeChunks = Math.max(DEFAULTS.MIN_BORDER_SIZE_CHUNKS, Math.round(this.currentSize(s) / CHUNK_SIZE));
            delete s.resize;
        }
        this.saveRegions(resizing);
        this.events.emit(BorderEvents.RESIZE_FINISHED, { target: String(target).toLowerCase(), stopped: true });
        return this.ok(MESSAGES.RESIZE_STOPPED(resizing[0].settings.sizeChunks, this.targetLabel(target)));
    }

    /**
     * Jump a resize to its end.
     */
    finishResize(target) {
        const { regions, error } = this.resolveGeometryTargets(target);
        if (error) return error;
        if (regions.some(isPolicyLockedRegion)) return this.fail(POLICY_LOCKED_MESSAGE);
        const resizing = regions.filter(r => r.settings.resize);
        if (!resizing.length) return this.fail(MESSAGES.RESIZE_NONE(this.targetLabel(target)));

        for (const region of resizing) delete region.settings.resize;
        this.saveRegions(resizing);
        this.events.emit(BorderEvents.RESIZE_FINISHED, { target: String(target).toLowerCase(), stopped: false });
        return this.ok(MESSAGES.RESIZE_FINISHED(resizing[0].settings.sizeChunks, this.targetLabel(target)));
    }

    /**
     * Progress of a border's resize for display, or null when it isn't
     * resizing. For a Nether border following the Overworld, the Overworld's.
     * @returns {{fromChunks: number, toChunks: number, nowChunks: number, progress: number, remainingMs: number}|null}
     */
    resizeInfo(settings) {
        const source = this.followsOverworld(settings) ? this.config.overworld : settings;
        const resize = source.resize;
        if (!resize) return null;
        const scale = source === settings ? 1 : NETHER_SCALE;
        return {
            fromChunks: oneDecimal(resize.fromBlocks / CHUNK_SIZE / scale),
            toChunks: oneDecimal(resize.toBlocks / CHUNK_SIZE / scale),
            nowChunks: oneDecimal(this.currentSize(source) / CHUNK_SIZE / scale),
            progress: Math.min(1, resize.elapsedMs / resize.durationMs),
            remainingMs: Math.max(0, resize.durationMs - resize.elapsedMs),
        };
    }

    /**
     * Move every running resize on by the real time since the last step.
     */
    stepResizes() {
        const now = Date.now();
        // Capped, so a clock change or a long script hang can't skip a resize ahead
        const delta = Math.min(Math.max(0, now - this.lastResizeStep), 5000);
        this.lastResizeStep = now;

        const running = this.getAllRegions().filter(r => r.settings.resize);
        if (!running.length) return;

        const finished = [];
        for (const region of running) {
            const s = region.settings;
            s.resize.elapsedMs += delta;
            if (s.resize.elapsedMs >= s.resize.durationMs) {
                delete s.resize;
                finished.push(region);
            }
        }

        if (finished.length || now - this.lastResizeSave >= DEFAULTS.RESIZE_SAVE_INTERVAL_MS) {
            this.lastResizeSave = now;
            this.saveRegions(running);
        }
        for (const region of finished) {
            this.events.emit(BorderEvents.RESIZE_FINISHED, { target: region.id, stopped: false });
            console.log(`[WorldBorder] ${region.name} finished resizing at ${chunkCount(region.settings.sizeChunks)}`);
        }
    }

    // ==========================================
    // STATUS
    // ==========================================

    /**
     * One-line description of what a border does to players outside it.
     */
    actionText(settings) {
        if (settings.action === 'damage') {
            return `Damage ${COLORS.DARK_GRAY}(${settings.damagePerBlock} per block past a ${settings.damageBuffer}-block safe zone)`;
        }
        return settings.action === 'knockback' ? 'Push back' : 'Teleport back';
    }

    /**
     * One-line size, e.g. "64 chunks (1024 blocks)", or the resize under way.
     */
    sizeText(settings) {
        const info = this.resizeInfo(settings);
        if (info) {
            const verb = info.toChunks < info.fromChunks ? 'shrinking' : 'growing';
            return `${chunkCount(info.nowChunks)} ${COLORS.WARNING}${verb} to ${info.toChunks}, ${formatDuration(info.remainingMs)} left`;
        }
        const { size } = this.geometry(settings);
        const chunks = oneDecimal(size / CHUNK_SIZE);
        return `${chunkCount(chunks)} ${COLORS.DARK_GRAY}(${Math.round(size)} ${Math.round(size) === 1 ? 'block' : 'blocks'})`;
    }

    /**
     * Status lines for one region's settings (no heading).
     */
    settingsLines(settings) {
        const onOff = (v) => v ? `${COLORS.SUCCESS}On` : `${COLORS.ERROR}Off`;
        const { centerX, centerZ } = this.geometry(settings);
        const styleIndex = PARTICLE_STYLES.OPTIONS.indexOf(settings.particleStyle || 'default');
        const styleName = styleIndex !== -1 ? PARTICLE_STYLES.NAMES[styleIndex] : 'Default';
        const colorIndex = Math.max(0, BORDER_COLORS.OPTIONS.indexOf(settings.particleColor || 'blue'));
        const colorName = `${BORDER_COLORS.CODES[colorIndex]}${BORDER_COLORS.NAMES[colorIndex]}`;
        const opacity = Math.round((settings.particleOpacity ?? 1.0) * 100);

        const lines = [];
        if (this.followsOverworld(settings)) {
            lines.push(`${COLORS.NEUTRAL}Follows the Overworld ${COLORS.DARK_GRAY}(divided by ${NETHER_SCALE})`);
        }
        lines.push(
            `${COLORS.NEUTRAL}Size: ${COLORS.INFO}${this.sizeText(settings)}`,
            `${COLORS.NEUTRAL}Center: ${COLORS.INFO}${oneDecimal(centerX)}, ${oneDecimal(centerZ)}`,
            `${COLORS.NEUTRAL}Action: ${COLORS.INFO}${this.actionText(settings)}`,
            `${COLORS.NEUTRAL}Warnings: ${onOff(settings.warning)}${settings.warning ? ` ${COLORS.DARK_GRAY}(${settings.warnDistance} blocks)` : ''}`,
            `${COLORS.NEUTRAL}Prevent Interaction: ${onOff(settings.preventInteraction)}`,
            `${COLORS.NEUTRAL}Particles: ${onOff(settings.particlesEnabled ?? true)} ${COLORS.DARK_GRAY}| ${COLORS.NEUTRAL}Animated: ${onOff(settings.particleAnimated !== false)}`,
            `${COLORS.NEUTRAL}Style: ${COLORS.INFO}${styleName} ${COLORS.DARK_GRAY}| ${COLORS.NEUTRAL}Colour: ${colorName} ${COLORS.DARK_GRAY}| ${COLORS.NEUTRAL}Opacity: ${COLORS.INFO}${opacity}%%`,
        );
        return lines;
    }

    /**
     * Human-readable status text for every dimension, its areas, and the
     * whitelist. One block per region, one "Label: value" pair per line.
     * @returns {string[]}
     */
    getStatusLines() {
        const lines = [];
        const enabledText = (v) => v ? `${COLORS.SUCCESS}Enabled` : `${COLORS.ERROR}Disabled`;

        for (const dim of DIMENSIONS) {
            const settings = this.config[dim];
            lines.push(`${DIMENSION_COLORS[dim]}${DIMENSION_NAMES[dim]} ${COLORS.DARK_GRAY}- ${enabledText(settings.enabled)}`);
            lines.push(...this.settingsLines(settings));

            for (const area of this.getAreasInDimension(dim)) {
                lines.push('');
                lines.push(`${COLORS.HIGHLIGHT}Area: ${area.name} ${COLORS.DARK_GRAY}(${area.id}) - ${enabledText(area.settings.enabled)}`);
                lines.push(...this.settingsLines(area.settings));
            }
            lines.push('');
        }

        lines.push(`${COLORS.HIGHLIGHT}Bypass Whitelist ${COLORS.DARK_GRAY}(${this.whitelist.length})`);
        if (this.whitelist.length) {
            for (const name of this.whitelist) lines.push(`${COLORS.NEUTRAL}- ${COLORS.INFO}${name}`);
        } else {
            lines.push(`${COLORS.NEUTRAL}(none)`);
        }
        return lines;
    }

    // ==========================================
    // PLAYER MONITORING
    // ==========================================

    startPlayerMonitoring() {
        // Resizes and position enforcement
        system.runInterval(() => {
            this.stepResizes();

            for (const player of world.getPlayers()) {
                try {
                    // Track dimension changes BEFORE the enabled check,
                    // so we detect changes even when the source dimension's border is disabled
                    const currentDim = player.dimension.id;
                    const lastDim = this.lastKnownDimension.get(player.id);
                    if (lastDim !== undefined && lastDim !== currentDim) {
                        // Always update with current tick — a stale entry from a previous
                        // dimension change (e.g. overworld→nether) must not block a fresh
                        // grace period for the return trip (nether→overworld)
                        this.dimensionChangeTracker.set(player.id, system.currentTick);
                    }
                    this.lastKnownDimension.set(player.id, currentDim);

                    const resolved = this.resolvePlayerRegion(player);
                    if (!resolved) {
                        this.justSpawned.delete(player.id);
                        continue;
                    }
                    this.checkPlayerPosition(player, resolved);
                } catch (error) {
                    // Player left mid-loop; carry on with the rest
                }
            }
        }, DEFAULTS.WARNING_CHECK_INTERVAL);

        // Wall particle rendering - every enabled region in the player's
        // dimension, so nearby/overlapping areas are all visible. Still walls
        // refresh every second, moving ones twice a second; walls out of
        // visibility range are skipped inside drawWalls.
        system.runInterval(() => {
            const pass = this.wallPass++;
            for (const player of world.getPlayers()) {
                try {
                    const dimKey = getDimensionKey(player.dimension.id);
                    for (const region of this.getRegions(dimKey)) {
                        const s = region.settings;
                        if (!s.enabled || !s.particlesEnabled) continue;
                        const direction = this.resizeDirection(s);
                        if (!isWallDue(pass, direction !== 0)) continue;
                        drawWalls(player, this.geometry(s), s, direction);
                    }
                } catch (error) {
                    // Player left mid-loop
                }
            }
        }, WALL.LOOP_TICKS);
    }

    // ==========================================
    // POSITION CHECKING
    // ==========================================

    /**
     * Enforce a region's border for a player.
     * @param {import('@minecraft/server').Player} player
     * @param {{region: object, inside: boolean}} resolved - from resolvePlayerRegion
     */
    /**
     * Immediate border enforcement on dimension transitions or spawn/respawn.
     * Prevents any outside interaction exploit window by immediately returning player inside.
     */
    enforceImmediateBorderReturn(player, reason = 'immediate') {
        if (!player || !player.isValid) return;
        const dimKey = getDimensionKey(player.dimension.id);
        const strictDim = (dimKey === 'overworld' || dimKey === 'nether');
        if (!strictDim && this.hasBypass(player)) return;

        const resolved = this.resolvePlayerRegion(player);
        if (!resolved) return;

        const { region } = resolved;
        const borderConfig = region.settings;
        if (!borderConfig || !borderConfig.enabled) return;

        const location = player.location;
        const outside = this.distanceOutside(location, borderConfig);
        if (outside > 0) {
            this.teleportPlayerBack(player, location, borderConfig, region);
            this.events.emit(BorderEvents.PLAYER_CROSS_BORDER, {
                player,
                dimension: region.dimension,
                region: region.id,
                reason,
            });
        }
    }

    /**
     * Enforce a region's border for a player.
     * @param {import('@minecraft/server').Player} player
     * @param {{region: object, inside: boolean}} resolved - from resolvePlayerRegion
     */
    checkPlayerPosition(player, resolved) {
        const { region } = resolved;
        const borderConfig = region.settings;
        if (!borderConfig.enabled) return;

        const location = player.location;
        const outside = this.distanceOutside(location, borderConfig);
        const eventInfo = { player, dimension: region.dimension, region: region.id };
        const hasBypass = this.hasBypass(player);

        if (outside <= 0) {
            this.knockbackStreak.delete(player.id);
            this.justSpawned.delete(player.id);
            this.dimensionChangeTracker.delete(player.id);

            // Persist valid in-bounds position in this dimension
            const dimKey = region.dimension;
            let playerPositions = this.lastValidInBoundsPosition.get(player.id);
            if (!playerPositions) {
                playerPositions = {};
                this.lastValidInBoundsPosition.set(player.id, playerPositions);
            }
            playerPositions[dimKey] = { x: location.x, y: location.y, z: location.z };

            const size = this.geometry(borderConfig).size;
            // Never warn across more than the outer half of a small border
            const warnDistance = Math.min(borderConfig.warnDistance, size / 2);
            if (borderConfig.warning && -outside < warnDistance) {
                const distanceToBarrier = Math.floor(-outside);
                showHudNotice(player, MESSAGES.APPROACHING_BORDER(this.borderNames(region), distanceToBarrier));
                this.events.emit(BorderEvents.PLAYER_NEAR_BORDER, { ...eventInfo, distance: distanceToBarrier });
            }
            return;
        }

        if (hasBypass) {
            showHudNotice(player, MESSAGES.BEYOND_BORDER(this.borderNames(region), Math.floor(outside)), 'critical');
            return;
        }

        // Outside without bypass: portal grace is removed; strictly return inside
        this.dimensionChangeTracker.delete(player.id);
        this.justSpawned.delete(player.id);

        if (borderConfig.action === 'damage') {
            this.applyBorderDamage(player, outside, borderConfig, region);
        } else if (borderConfig.action === 'knockback') {
            const streak = (this.knockbackStreak.get(player.id) ?? 0) + 1;
            if (streak > DEFAULTS.KNOCKBACK_ATTEMPTS) {
                this.knockbackStreak.delete(player.id);
                this.teleportPlayerBack(player, location, borderConfig, region);
            } else {
                this.knockbackStreak.set(player.id, streak);
                this.applyKnockbackToPlayer(player, location, borderConfig, region);
            }
        } else {
            this.teleportPlayerBack(player, location, borderConfig, region);
        }
        this.events.emit(BorderEvents.PLAYER_CROSS_BORDER, eventInfo);
    }

    // ==========================================
    // BORDER ENFORCEMENT
    // ==========================================

    /**
     * Damage action, as in Java Edition: within the safe zone just past the
     * border nothing happens; beyond it, each check (twice a second) deals 1
     * point of damage, or the rate times the blocks beyond the safe zone if
     * that is more.
     */
    applyBorderDamage(player, outside, borderConfig, region) {
        const buffer = borderConfig.damageBuffer ?? DAMAGE.DEFAULT_BUFFER;
        const beyond = outside - buffer;
        if (beyond <= 0) {
            showHudNotice(player, MESSAGES.IN_SAFE_ZONE(this.borderNames(region), Math.floor(outside), buffer));
            return;
        }
        const rate = borderConfig.damagePerBlock ?? DAMAGE.DEFAULT_RATE;
        const amount = Math.max(1, Math.floor(beyond * rate));
        try {
            player.applyDamage(amount, { cause: EntityDamageCause.magic });
            showHudNotice(player, MESSAGES.TAKING_DAMAGE(this.borderNames(region)), 'critical');
            this.events.emit(BorderEvents.PLAYER_DAMAGED, { player, amount });
        } catch (error) {
            console.warn(`Failed to apply border damage to ${player.name}: ${error}`);
        }
    }

    /**
     * Push a player straight back across the wall they crossed (both walls
     * at a corner).
     */
    applyKnockbackToPlayer(player, currentLocation, borderConfig, region) {
        const { centerX, centerZ, size } = this.geometry(borderConfig);
        const relX = currentLocation.x - centerX;
        const relZ = currentLocation.z - centerZ;
        const directionX = relX > size ? -1 : relX < -size ? 1 : 0;
        const directionZ = relZ > size ? -1 : relZ < -size ? 1 : 0;

        const magnitude = Math.sqrt(directionX * directionX + directionZ * directionZ);
        if (magnitude === 0) {
            this.teleportPlayerBack(player, currentLocation, borderConfig, region);
            return;
        }

        const finalDirection = {
            x: directionX / magnitude * DEFAULTS.KNOCKBACK_HORIZONTAL_STRENGTH,
            z: directionZ / magnitude * DEFAULTS.KNOCKBACK_HORIZONTAL_STRENGTH
        };

        try {
            player.applyKnockback(finalDirection, DEFAULTS.KNOCKBACK_VERTICAL_STRENGTH);
            showHudNotice(player, MESSAGES.AT_BORDER(this.borderNames(region)));
            player.playSound(SOUNDS.KNOCKBACK, { volume: 0.5, pitch: 0.8 });
            this.events.emit(BorderEvents.PLAYER_KNOCKED_BACK, { player, direction: finalDirection });
        } catch (error) {
            console.warn(`Failed to apply knockback to ${player.name}: ${error}`);
        }
    }

    /**
     * Move a player safely inside the border with safe loaded terrain validation.
     * Prevents teleporting into solid blocks, lava, fire, portal frames, or void.
     * Dismounts any ridden vehicle before teleporting to prevent vehicle desync.
     * Fallback chain:
     * 1. Clamped position inside border (searches column and radially inward).
     * 2. Persisted safe in-bounds position in this dimension.
     * 3. Validated dimension spawn fallback.
     * 4. Fail-safe retry if terrain unavailable/unloaded rather than blind unsafe teleport.
     */
    teleportPlayerBack(player, currentLocation, borderConfig, region) {
        safeReturnPlayerToBorder(this, player, currentLocation, borderConfig, region);
    }

    /**
     * Fail-safe retry when destination terrain is not yet loaded.
     */
    scheduleTeleportRetry(player, borderConfig, region, remainingAttempts) {
        if (!player || !player.isValid) return;
        system.runTimeout(() => {
            try {
                if (!player.isValid) return;
                const outside = this.distanceOutside(player.location, borderConfig);
                if (outside > 0) {
                    this.teleportPlayerBack(player, player.location, borderConfig, region, remainingAttempts);
                }
            } catch {}
        }, 2);
    }

    /**
     * Teleport a player to a border's centre, on the ground. The chunks there
     * may not be loaded yet, so they get slow falling while the ground is
     * found.
     * @param {import('@minecraft/server').Player} player
     * @param {object} region
     */
    teleportToCenter(player, region) {
        safeReturnPlayerToBorder(this, player, player.location, region.settings, region);
    }
}

// Action-bar writes go through the shared arbitration client (STYLE.md § Action bar):
// a lower-priority message can't overwrite a higher one, and '' clears only our own.
function showHudNotice(player, text, priority = 'event', ticks = 80) {
    if (text === '') return clearSharedHudNotice(player);
    return showSharedHudNotice(player, text, { priority, ticks });
}

