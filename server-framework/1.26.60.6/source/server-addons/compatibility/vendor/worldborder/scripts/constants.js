/**
 * Constants and configuration defaults for BedrockWorldBorder
 * @module constants
 */

export const VERSION = '4.1.0';

/**
 * World constants
 */
export const CHUNK_SIZE = 16;

/** A count of chunks for people: "1 chunk", "2.5 chunks". */
export const chunkCount = (n) => `${n} ${n === 1 ? 'chunk' : 'chunks'}`;

/** The Nether is 8 times smaller than the Overworld, as with portals. */
export const NETHER_SCALE = 8;

/**
 * Default configuration values
 */
export const DEFAULTS = {
    // Border settings (in chunks)
    MIN_BORDER_SIZE_CHUNKS: 1,
    DEFAULT_BORDER_SIZE_CHUNKS: 64,

    // Warning settings (in blocks)
    MAX_WARN_DISTANCE: 50,
    DEFAULT_WARN_DISTANCE: 50,

    // Player monitoring
    WARNING_CHECK_INTERVAL: 10,
    INIT_DELAY: 20,

    // Border enforcement
    KNOCKBACK_HORIZONTAL_STRENGTH: 3.0,
    KNOCKBACK_VERTICAL_STRENGTH: 0.1,
    /** Knockbacks in a row that leave a player outside before they are teleported instead. */
    KNOCKBACK_ATTEMPTS: 3,
    DIMENSION_CHANGE_GRACE_TICKS: 0,  // Portal grace removed: immediate return inside without outside interaction exploit window
    /** How far up and down to look for somewhere to stand when teleporting a player back. */
    SAFE_SPOT_SEARCH: 48,

    // Custom areas
    MAX_AREAS_PER_DIMENSION: 20,
    DEFAULT_AREA_SIZE_CHUNKS: 8,

    // Timed resizes
    /** Milliseconds between saves of a running resize, so a restart loses at most this much. */
    RESIZE_SAVE_INTERVAL_MS: 5000,
};

/**
 * Wall particles.
 *
 * Particles can't be removed once spawned, so each wall is redrawn on a
 * timer and every particle lives for one refresh plus a crossfade: the old
 * set fades out while the new one fades in, so a late packet dims the wall
 * instead of blinking it off (ported from Chunk Visualizer 1.3.0). A wall
 * that is moving (a timed resize) refreshes twice as often with a shorter
 * fade, so it doesn't leave a trail behind it.
 */
export const WALL = {
    VISIBILITY_CHUNKS: 6,       // Show a wall when within 6 chunks (96 blocks) of it
    SEGMENT_CHUNKS: 8,          // Draw 8 chunks of wall either side of the player
    SPAWN_Y: 128,               // Centre of the 384-block-tall particle; 128 avoids culling in Vibrant Visuals
    TILE: 16,                   // Width of one wall particle, in blocks
    /** Loop interval; every refresh below must be a multiple of it. */
    LOOP_TICKS: 10,
    REFRESH_TICKS: 20,
    FADE_SECONDS: 0.5,
    MOVING_REFRESH_TICKS: 10,
    MOVING_FADE_SECONDS: 0.25,
    /** Ticks in one loop of the scrolling texture (16 steps at 16 a second). */
    SCROLL_LOOP_TICKS: 20,
    /** Texture rows scrolled a second by an animated wall; a still wall uses 0. */
    SCROLL_SPEED: 16,
};

/**
 * Color codes for messages
 */
export const COLORS = {
    SUCCESS: '§a',
    ERROR: '§c',
    WARNING: '§e',
    INFO: '§b',
    NEUTRAL: '§7',
    HIGHLIGHT: '§6',
    DARK_GRAY: '§8',
    WHITE: '§f',
};

/**
 * What happens to a player outside the border. The index is what the menu
 * dropdown uses, so add new actions at the end.
 */
export const ACTIONS = {
    OPTIONS: ['teleport', 'knockback', 'damage'],
    NAMES: ['Teleport back', 'Push back', 'Damage'],
    DESCRIPTIONS: [
        'Players who cross the border are moved back just inside it.',
        'Players who cross the border are pushed back towards the centre.',
        'As in Java Edition: players can go past the border, but take damage once they are further out than the safe zone. Suits a border that shrinks over time.',
    ],
};

/**
 * Damage action settings. Damage works as in Java Edition: twice a second, a
 * player beyond the safe zone takes 1 point of damage, or the rate times the
 * number of blocks beyond the safe zone if that is more.
 */
export const DAMAGE = {
    DEFAULT_BUFFER: 5,
    MAX_BUFFER: 20,
    DEFAULT_RATE: 0.2,
    /** Dropdown choices. The index is what the menu uses, so add new rates at the end. */
    RATES: [
        { value: 0.2, name: 'Normal (Java Edition)' },
        { value: 0.1, name: 'Low' },
        { value: 0.5, name: 'High' },
        { value: 1.0, name: 'Very high' },
    ],
};

/**
 * Wall colours while a timed resize is running, as in Java Edition.
 */
export const RESIZE_COLORS = {
    SHRINKING: { red: 1, green: 0.19, blue: 0.19 },
    GROWING: { red: 0.25, green: 1, blue: 0.5 },
};

/**
 * Localized messages
 */
export const MESSAGES = {
    // Validation errors
    INVALID_SIZE: `${COLORS.ERROR}Size must be a positive number of chunks.`,
    INVALID_CENTER_COORDS: `${COLORS.ERROR}Center coordinates must be valid numbers.`,
    INVALID_DIMENSION: `${COLORS.ERROR}Invalid dimension. Use: all, overworld, nether, or end.`,
    INVALID_TARGET: `${COLORS.ERROR}Unknown target. Use: all, overworld, nether, end, or an area id.`,

    // Player feedback. `border` names the border the message is about (see
    // WorldBorderManager.borderNames): the world border, or a custom area's name.
    AT_BORDER: (border) => `${COLORS.ERROR}You have reached ${border.edge}!`,
    APPROACHING_BORDER: (border, distance) =>
        `${COLORS.WARNING}Approaching ${border.edge}${COLORS.WARNING}: ${COLORS.ERROR}${distance} ${COLORS.WARNING}blocks remaining`,
    BEYOND_BORDER: (border, distance) =>
        `${COLORS.ERROR}Outside ${border.name}: ${COLORS.INFO}${distance} ${COLORS.ERROR}blocks`,
    IN_SAFE_ZONE: (border, distance, buffer) =>
        `${COLORS.ERROR}Outside ${border.name}! ${COLORS.WARNING}${distance} of ${buffer} blocks before you take damage`,
    TAKING_DAMAGE: (border) => `${COLORS.ERROR}Outside ${border.name}! Get back inside!`,
    INTERACTION_PREVENTED: (border) => `${COLORS.ERROR}You cannot interact with blocks outside ${border.name}!`,
    GRACE_COUNTDOWN: (border, seconds) =>
        `${COLORS.WARNING}Outside ${border.name}${COLORS.WARNING} - teleporting in ${COLORS.ERROR}${seconds}s`,

    // Settings feedback (used by the menu UI and scriptevents)
    SIZE_SET: (chunks, dim) => `${COLORS.SUCCESS}Set world border size to ${COLORS.INFO}${chunkCount(chunks)} ${COLORS.NEUTRAL}(${chunks * CHUNK_SIZE} blocks) ${COLORS.SUCCESS}for ${dim}.`,
    SIZE_ADJUSTED: (delta, dim) => `${COLORS.SUCCESS}${delta > 0 ? 'Grew' : 'Shrank'} world border by ${COLORS.INFO}${chunkCount(Math.abs(delta))} ${COLORS.SUCCESS}for ${dim}.`,
    BORDER_ENABLED: (dim) => `${COLORS.SUCCESS}World border ${COLORS.SUCCESS}enabled ${COLORS.SUCCESS}for ${dim}.`,
    BORDER_DISABLED: (dim) => `${COLORS.SUCCESS}World border ${COLORS.ERROR}disabled ${COLORS.SUCCESS}for ${dim}.`,
    WARNING_ENABLED: (dim) => `${COLORS.SUCCESS}World border warnings ${COLORS.SUCCESS}enabled ${COLORS.SUCCESS}for ${dim}.`,
    WARNING_DISABLED: (dim) => `${COLORS.SUCCESS}World border warnings ${COLORS.ERROR}disabled ${COLORS.SUCCESS}for ${dim}.`,
    WARN_DIST_SET: (distance, dim) => `${COLORS.SUCCESS}Set warning distance to ${COLORS.INFO}${distance} ${COLORS.SUCCESS}blocks for ${dim}.`,
    CENTER_SET: (x, z, dim) => `${COLORS.SUCCESS}Set center coordinates to ${COLORS.INFO}${x}, ${z} ${COLORS.SUCCESS}for ${dim}.`,
    ACTION_SET: (action, dim) => `${COLORS.SUCCESS}Set enforcement action to ${COLORS.INFO}${action} ${COLORS.SUCCESS}for ${dim}.`,
    DAMAGE_SET: (buffer, rate, dim) => `${COLORS.SUCCESS}Set damage to ${COLORS.INFO}${rate} per block ${COLORS.SUCCESS}beyond a ${COLORS.INFO}${buffer}-block ${COLORS.SUCCESS}safe zone for ${dim}.`,
    ANIMATED_SET: (enabled, dim) => `${COLORS.SUCCESS}Border wall ${enabled ? 'animation on' : 'animation off (still)'} for ${dim}.`,
    PARTICLES_SET: (enabled, dim) => `${COLORS.SUCCESS}Border particles ${enabled ? `${COLORS.SUCCESS}enabled` : `${COLORS.ERROR}disabled`} ${COLORS.SUCCESS}for ${dim}.`,
    INTERACTION_SET: (enabled, dim) => `${COLORS.SUCCESS}Interaction prevention ${enabled ? `${COLORS.SUCCESS}enabled` : `${COLORS.ERROR}disabled`} ${COLORS.SUCCESS}for ${dim}.`,
    STYLE_SET: (style, dim) => `${COLORS.SUCCESS}Set border style to ${COLORS.INFO}${style} ${COLORS.SUCCESS}for ${dim}.`,
    COLOR_SET: (color, dim) => `${COLORS.SUCCESS}Set border colour to ${COLORS.INFO}${color} ${COLORS.SUCCESS}for ${dim}.`,
    OPACITY_SET: (percent, dim) => `${COLORS.SUCCESS}Set border opacity to ${COLORS.INFO}${percent}%% ${COLORS.SUCCESS}for ${dim}.`,
    INVALID_ACTION: `${COLORS.ERROR}Invalid action. Use: teleport, knockback or damage.`,
    INVALID_DAMAGE: `${COLORS.ERROR}Safe zone must be 0-${DAMAGE.MAX_BUFFER} blocks and damage per block more than 0.`,
    INVALID_STYLE: (options) => `${COLORS.ERROR}Invalid style. Use: ${options.join(', ')}.`,
    INVALID_COLOR: (options) => `${COLORS.ERROR}Invalid colour. Use: ${options.join(', ')}.`,
    INVALID_OPACITY: `${COLORS.ERROR}Opacity must be between 0 and 100.`,

    // Nether following the Overworld
    FOLLOW_SET: (enabled) => enabled
        ? `${COLORS.SUCCESS}The Nether border now follows the Overworld's, divided by 8.`
        : `${COLORS.SUCCESS}The Nether border no longer follows the Overworld's.`,
    NETHER_FOLLOWS: `${COLORS.ERROR}The Nether border follows the Overworld's. Change the Overworld border, or turn off "Follow the Overworld".`,

    // Timed resizes
    RESIZE_STARTED: (from, to, time, dim) => `${COLORS.SUCCESS}${to < from ? 'Shrinking' : 'Growing'} the world border from ${COLORS.INFO}${from} ${COLORS.SUCCESS}to ${COLORS.INFO}${chunkCount(to)} ${COLORS.SUCCESS}over ${COLORS.INFO}${time} ${COLORS.SUCCESS}for ${dim}.`,
    RESIZE_STOPPED: (chunks, dim) => `${COLORS.SUCCESS}Stopped resizing ${dim} at ${COLORS.INFO}${chunkCount(chunks)}${COLORS.SUCCESS}.`,
    RESIZE_FINISHED: (chunks, dim) => `${COLORS.SUCCESS}Finished resizing ${dim}: now ${COLORS.INFO}${chunkCount(chunks)}${COLORS.SUCCESS}.`,
    RESIZE_NONE: (dim) => `${COLORS.WARNING}${dim} isn't resizing.`,
    RESIZE_SAME_SIZE: `${COLORS.ERROR}The border is already that size.`,
    INVALID_DURATION: `${COLORS.ERROR}Time must be more than 0, e.g. 90, 30s, 10m or 2h.`,

    // Custom areas
    AREA_CREATED: (name, dim) => `${COLORS.SUCCESS}Created area ${COLORS.INFO}${name} ${COLORS.SUCCESS}in ${dim}.`,
    AREA_DELETED: (name) => `${COLORS.SUCCESS}Deleted area ${COLORS.INFO}${name}${COLORS.SUCCESS}.`,
    AREA_RENAMED: (id, name) => `${COLORS.SUCCESS}Renamed area ${COLORS.INFO}${id} ${COLORS.SUCCESS}to ${COLORS.INFO}${name}${COLORS.SUCCESS}.`,
    AREA_INVALID_ID: `${COLORS.ERROR}Area id must be 1-24 characters: lowercase letters, numbers and underscores only.`,
    AREA_RESERVED_ID: (id) => `${COLORS.ERROR}'${id}' is reserved and cannot be used as an area id.`,
    AREA_EXISTS: (id) => `${COLORS.ERROR}An area with id '${id}' already exists.`,
    AREA_NOT_FOUND: (id) => `${COLORS.ERROR}No area with id '${id}'.`,
    AREA_LIMIT: (dim, max) => `${COLORS.ERROR}${dim} already has the maximum of ${max} areas.`,
    AREA_INVALID_NAME: `${COLORS.ERROR}Area name cannot be empty.`,

    // Bypass whitelist
    WHITELIST_ADDED: (name) => `${COLORS.SUCCESS}Added ${COLORS.INFO}${name} ${COLORS.SUCCESS}to the End/area bypass whitelist (Overworld and Nether forbid all bypasses; ordinary Survival players cannot bypass).`,
    WHITELIST_REMOVED: (name) => `${COLORS.SUCCESS}Removed ${COLORS.INFO}${name} ${COLORS.SUCCESS}from the End/area bypass whitelist.`,
    WHITELIST_ALREADY: (name) => `${COLORS.WARNING}${name} is already on the bypass whitelist.`,
    WHITELIST_NOT_FOUND: (name) => `${COLORS.ERROR}${name} is not on the bypass whitelist.`,
    WHITELIST_CLEARED: `${COLORS.SUCCESS}Cleared the End/area border bypass whitelist.`,
    WHITELIST_INVALID_NAME: `${COLORS.ERROR}Player name cannot be empty.`,
    BYPASS_GRANTED_SELF: `${COLORS.SUCCESS}You are on the End/area bypass whitelist (applies in The End or custom areas while operator, creative, or spectator; Overworld and Nether forbid all bypasses).`,
    WHITELIST_NO_SURVIVAL_BYPASS: `${COLORS.WARNING}You were added to the whitelist, but server policy forbids border bypass in Survival mode and throughout the Overworld and Nether.`,
    BYPASS_REVOKED_SELF: `${COLORS.ERROR}You were removed from the End/area border bypass whitelist.`,
};

/**
 * Settings every border starts with. Dimensions and areas each get their own
 * copy; the Nether also has `followOverworld`.
 */
const BASE_SETTINGS = {
    enabled: false,
    sizeChunks: DEFAULTS.DEFAULT_BORDER_SIZE_CHUNKS,
    warning: true,
    warnDistance: DEFAULTS.DEFAULT_WARN_DISTANCE,
    centerX: 0,
    centerZ: 0,
    action: 'teleport',
    damageBuffer: DAMAGE.DEFAULT_BUFFER,
    damagePerBlock: DAMAGE.DEFAULT_RATE,
    particlesEnabled: true,
    particleAnimated: true,
    preventInteraction: false,
    particleStyle: 'default',
    particleColor: 'blue',
    particleOpacity: 1.0,
};

/**
 * Default dimension configurations
 */
export const DEFAULT_DIMENSION_CONFIG = {
    overworld: { ...BASE_SETTINGS, centerX: -64, centerZ: -64, enabled: true, sizeChunks: 64, preventInteraction: true },
    nether: { ...BASE_SETTINGS, enabled: true, sizeChunks: 32, followOverworld: false, preventInteraction: true },
    end: { ...BASE_SETTINGS },
};

/**
 * Available particle styles
 */
export const PARTICLE_STYLES = {
    OPTIONS: ['default', 'square_lines', 'tribal', 'straight', 'square_cross', 'circle_glass', 'cross', 'hearts', 'hexagon', 'glyphs', 'square'],
    NAMES: ['Default', 'Square Lines', 'Tribal', 'Straight Lines', 'Square Cross', 'Glass Circle', 'Cross', 'Hearts', 'Hexagon', 'Glyphs', 'Square'],
};

/**
 * Available particle colors
 */
export const BORDER_COLORS = {
    OPTIONS: ['blue', 'red', 'green', 'yellow', 'purple', 'cyan', 'white', 'orange', 'pink', 'lime'],
    // Plain names: menu dropdowns show § codes literally
    NAMES: ['Blue', 'Red', 'Green', 'Yellow', 'Purple', 'Cyan', 'White', 'Orange', 'Pink', 'Lime'],
    // § code for each colour, for chat and menu labels
    CODES: ['§9', '§c', '§2', '§e', '§5', '§b', '§f', '§6', '§d', '§a'],
    VALUES: {
        blue:   { red: 0, green: 0.54, blue: 1 },
        red:    { red: 1, green: 0, blue: 0 },
        green:  { red: 0, green: 1, blue: 0 },
        yellow: { red: 1, green: 1, blue: 0 },
        purple: { red: 0.6, green: 0, blue: 1 },
        cyan:   { red: 0, green: 1, blue: 1 },
        white:  { red: 1, green: 1, blue: 1 },
        orange: { red: 1, green: 0.5, blue: 0 },
        pink:   { red: 1, green: 0.4, blue: 0.7 },
        lime:   { red: 0.5, green: 1, blue: 0 },
    }
};

/**
 * Descriptions shown under each control in the settings menus
 */
export const TOOLTIPS = {
    ENABLED: 'When off, nothing is enforced and no wall is shown.',
    FOLLOW: `Keep this border at the Overworld's centre and size divided by ${NETHER_SCALE}, as in Java Edition, so a portal inside the Overworld border leads inside this one. Timed resizes in the Overworld carry over.`,
    SIZE: `Distance from the centre to each side, in chunks (1 chunk = ${CHUNK_SIZE} blocks). 64 gives a ${128 * CHUNK_SIZE} x ${128 * CHUNK_SIZE} block world.`,
    CENTER_X: "X coordinate of the border's centre.",
    CENTER_Z: "Z coordinate of the border's centre.",
    DAMAGE_BUFFER: 'How far past the border players can go before they take damage.',
    PREVENT_INTERACTION: 'Stop players breaking, placing or using blocks outside the border, and stop explosions inside it from breaking blocks outside. Enforced for everyone in the Overworld and Nether; whitelisted operators/creative/spectator players bypass in The End and custom areas.',
    WARNING: 'Show the distance left above the hotbar as players get close to the border.',
    WARN_DISTANCE: 'How close to the border, in blocks, the warning starts.',
    PARTICLES: 'The animated wall along the border. Turn off for an invisible border.',
    ANIMATED: 'Scroll the pattern up the wall. Off gives a still wall.',
    STYLE: 'The pattern drawn on the wall. The preview below shows it in the chosen colour.',
    COLOR: 'Tint of the wall. While a timed resize runs, the wall is red as it shrinks and green as it grows.',
    OPACITY: 'How see-through the wall is. 100% is solid.',
    WHITELIST_ADD: 'Applies only in The End and custom areas for operators, creative, or spectator players. Overworld and Nether forbid all bypasses.',
    WHITELIST_NAME: 'For players who are not online. Type their gamertag exactly.',
    AREA_ID: 'Short unique id used by scriptevents, e.g. pvp_arena. Lowercase letters, numbers and underscores. Cannot be changed later.',
    AREA_NAME: 'Name shown in menus.',
    AREA_DIMENSION: 'The dimension this area is in.',
    AREA_USE_POSITION: 'Centre the area where you are standing.',
    AREA_SIZE: `Distance from the centre to each side, in chunks (1 chunk = ${CHUNK_SIZE} blocks).`,
    RESIZE_TARGET: 'The size to end at, in chunks.',
    RESIZE_TIME: 'How long the resize takes. Time the world is closed does not count.',
};

/**
 * Sound effects
 */
export const SOUNDS = {
    BORDER_HIT: 'random.orb',
    KNOCKBACK: 'item.shield.block',
};

/**
 * BedrockWorldBorder_RP's header uuid. DDUI images only load from a resource
 * pack the form names by its uuid.
 */
export const RESOURCE_PACK_UUID = 'a7f3c8e2-5d91-4b3a-9c6f-2e8d4a1b7f9c';

/** Style preview images in the resource pack, one per style and colour (tools/make_previews.py). */
export const stylePreviewPath = (style, color) => `textures/ui/worldborder/preview/${style}_${color}.png`;

/**
 * World dynamic property keys
 */
export const STORAGE_KEYS = {
    CONFIG: 'worldBorderConfig',
    WHITELIST: 'worldBorderWhitelist',
    /** 4.0.0 kept every area in one property; read once to migrate, then removed. */
    LEGACY_AREAS: 'worldBorderAreas',
    /** One property per area, so a world can't outgrow the 32,767-character limit. */
    AREA_PREFIX: 'worldBorderArea:',
};

/**
 * Dimension keys (excluding the 'all' pseudo-dimension)
 */
export const DIMENSIONS = ['overworld', 'nether', 'end'];

/**
 * Display names for dimensions
 */
export const DIMENSION_NAMES = { overworld: 'Overworld', nether: 'The Nether', end: 'The End' };

/** § colour for each dimension in menus and status text. */
export const DIMENSION_COLORS = { overworld: '§2', nether: '§4', end: '§5' };

/**
 * Identifiers that cannot be used as area ids
 */
export const RESERVED_TARGETS = ['all', ...DIMENSIONS];
