import { world } from "@minecraft/server";
import { DATA_KEY, DEFAULT_CLAIM_LIMIT, DEFAULT_MAX_CLAIM_SIZE_X, DEFAULT_MAX_CLAIM_SIZE_Z, MAX_PLAYER_CLAIM_SIZE, CLAIM_DEPTH, DEFAULT_CLAIM_TOOL } from "./config.js";

const CHUNK_CHAR_LIMIT = 7500;
const SCHEMA_VERSION = 2;
const HEAD_KEY = `${DATA_KEY}_head`;
const LEGACY_BACKUP_KEY = `${DATA_KEY}_legacy_backup`;

let currentGeneration = 0;
let _isStorageFrozen = false;
let isStorageInitialized = false;
let storageError = null;

function createDefaultData() {
    return {
        schema: SCHEMA_VERSION,
        players: {},
        claims: [],
        globalSettings: {
            defaultClaimLimit: DEFAULT_CLAIM_LIMIT,
            defaultMaxSize: { x: DEFAULT_MAX_CLAIM_SIZE_X, z: DEFAULT_MAX_CLAIM_SIZE_Z },
            claimTool: DEFAULT_CLAIM_TOOL
        }
    };
}

export let ALL_DATA = createDefaultData();

function splitIntoChunks(str, maxChars = CHUNK_CHAR_LIMIT) {
    const chunks = [];
    let i = 0;
    while (i < str.length) {
        let end = i + maxChars;
        if (end < str.length) {
            const code = str.charCodeAt(end - 1);
            if (code >= 0xD800 && code <= 0xDBFF) {
                end--;
            }
        } else {
            end = str.length;
        }
        chunks.push(str.substring(i, end));
        i = end;
    }
    return chunks;
}

function isValidClaimRecord(claim) {
    if (!claim || typeof claim !== 'object' || Array.isArray(claim)) return false;
    if (typeof claim.id !== 'string' && typeof claim.id !== 'number') return false;
    if (typeof claim.id === 'string' && claim.id.trim().length === 0) return false;
    if (typeof claim.id === 'number' && !Number.isFinite(claim.id)) return false;
    if (!claim.min || typeof claim.min.x !== 'number' || typeof claim.min.z !== 'number') return false;
    if (!claim.max || typeof claim.max.x !== 'number' || typeof claim.max.z !== 'number') return false;
    if (![claim.min.x, claim.min.z, claim.max.x, claim.max.z].every(Number.isFinite)) return false;
    if (claim.min.x > claim.max.x || claim.min.z > claim.max.z) return false;
    return true;
}

function normalizeData(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Malformed data payload: expected non-array object');
    }
    if (data.schema !== undefined && (!Number.isInteger(data.schema) || data.schema < 1 || data.schema > SCHEMA_VERSION)) {
        throw new Error(`Unsupported future schema version: ${data.schema}`);
    }
    if (data.claims === undefined || !Array.isArray(data.claims)) {
        throw new Error('Malformed data payload: missing or invalid claims array');
    }
    if (data.players !== undefined && (typeof data.players !== 'object' || Array.isArray(data.players) || data.players === null)) {
        throw new Error('Malformed data payload: invalid players structure');
    }

    const normalizedClaims = data.claims.map((claim, idx) => {
        if (!isValidClaimRecord(claim)) {
            throw new Error(`Invalid claim record at index ${idx}`);
        }
        const name = (typeof claim.name === 'string' && claim.name.trim().length > 0)
            ? claim.name
            : 'Land';

        let welcomeMessage = typeof claim.welcomeMessage === 'string'
            ? claim.welcomeMessage
            : (typeof claim.welcome === 'string' ? claim.welcome : undefined);

        if (typeof welcomeMessage !== 'string' || welcomeMessage.trim().length === 0) {
            welcomeMessage = `Welcome to ${name}!`;
        }

        let dimension = claim.dimension;
        if (typeof dimension !== 'string' || dimension.trim().length === 0) {
            dimension = 'minecraft:overworld';
        }

        const normalizedClaim = {
            ...claim,
            name,
            dimension,
            welcomeMessage
        };
        delete normalizedClaim.welcome;
        return normalizedClaim;
    });

    const globalSettings = (data.globalSettings && typeof data.globalSettings === 'object' && !Array.isArray(data.globalSettings))
        ? { ...data.globalSettings }
        : {};

    if (typeof globalSettings.defaultClaimLimit !== 'number') {
        globalSettings.defaultClaimLimit = DEFAULT_CLAIM_LIMIT;
    }
    if (!globalSettings.defaultMaxSize ||
        typeof globalSettings.defaultMaxSize.x !== 'number' ||
        typeof globalSettings.defaultMaxSize.z !== 'number') {
        globalSettings.defaultMaxSize = {
            x: DEFAULT_MAX_CLAIM_SIZE_X,
            z: DEFAULT_MAX_CLAIM_SIZE_Z
        };
    }
    if (typeof globalSettings.claimTool !== 'string' || globalSettings.claimTool.length === 0) {
        globalSettings.claimTool = DEFAULT_CLAIM_TOOL;
    }

    return {
        schema: SCHEMA_VERSION,
        players: (data.players && typeof data.players === 'object' && !Array.isArray(data.players)) ? { ...data.players } : {},
        claims: normalizedClaims,
        globalSettings
    };
}

/**
 * Caller contract: UI handlers, event listeners, and land protection routines
 * MUST verify isStorageReady() before reading, adding, or modifying claims.
 * If false, callers must fail closed to prevent data corruption or writes
 * during uncommitted or frozen states.
 */
export function isStorageReady() {
    return isStorageInitialized && !_isStorageFrozen;
}

export function isStorageFrozen() {
    return _isStorageFrozen;
}

export function getStorageError() {
    return storageError;
}

function verifyOrWriteLegacyBackup(legacyString) {
    const existingBackupRaw = world.getDynamicProperty(LEGACY_BACKUP_KEY);
    if (typeof existingBackupRaw === 'string') {
        let meta;
        try {
            meta = JSON.parse(existingBackupRaw);
        } catch (_) {
            throw new Error('Existing legacy backup metadata JSON corrupt');
        }
        if (!meta || typeof meta !== 'object' || typeof meta.chunkCount !== 'number' || !Number.isInteger(meta.chunkCount) || meta.chunkCount <= 0 || meta.chunkCount > 10000 || meta.schema !== SCHEMA_VERSION) {
            throw new Error('Existing legacy backup metadata invalid');
        }
        let backup = "";
        for (let i = 0; i < meta.chunkCount; i++) {
            if (typeof world.getDynamicProperty(`${LEGACY_BACKUP_KEY}_${i}`) !== 'string') {
                throw new Error(`Existing legacy backup missing chunk ${i}`);
            }
            backup += world.getDynamicProperty(`${LEGACY_BACKUP_KEY}_${i}`);
        }
        if (backup !== legacyString || meta.totalLength !== legacyString.length) throw new Error("Legacy backup does not match original data");
        return;
    }
    if (existingBackupRaw !== undefined) {
        throw new Error('Existing legacy backup metadata is non-string');
    }

    const backupChunks = splitIntoChunks(legacyString, CHUNK_CHAR_LIMIT);
    for (let i = 0; i < backupChunks.length; i++) {
        world.setDynamicProperty(`${LEGACY_BACKUP_KEY}_${i}`, backupChunks[i]);
    }
    const backupMetadata = JSON.stringify({
        schema: SCHEMA_VERSION,
        chunkCount: backupChunks.length,
        totalLength: legacyString.length,
        timestamp: Date.now()
    });
    world.setDynamicProperty(LEGACY_BACKUP_KEY, backupMetadata);
}

export function loadAllData() {
    lastSavedSnapshot = undefined; // the first save after a load always writes
    try {
        _isStorageFrozen = false;
        storageError = null;

        const headRaw = world.getDynamicProperty(HEAD_KEY);
        if (headRaw !== undefined) {
            if (typeof headRaw !== 'string') {
                _isStorageFrozen = true;
                storageError = 'Malformed head dynamic property: expected string';
                console.error('[Claims] Head pointer is non-string defined; freezing storage.');
                return false;
            }

            let head;
            try {
                head = JSON.parse(headRaw);
            } catch (e) {
                _isStorageFrozen = true;
                storageError = 'Corrupt head pointer JSON';
                console.error('[Claims] Storage head corrupted; freezing storage:', e);
                return false;
            }

            if (!head || typeof head !== 'object' || Array.isArray(head)) {
                _isStorageFrozen = true;
                storageError = 'Malformed head pointer structure';
                console.error('[Claims] Invalid head pointer structure; freezing storage.');
                return false;
            }

            if (head.schema !== SCHEMA_VERSION) {
                _isStorageFrozen = true;
                storageError = `Unsupported head schema version: ${head.schema}`;
                console.error(`[Claims] Unsupported head schema version: ${head.schema}; freezing storage.`);
                return false;
            }

            if (head.generation !== 0 && head.generation !== 1) {
                _isStorageFrozen = true;
                storageError = `Invalid head generation: ${head.generation}`;
                console.error(`[Claims] Invalid head generation ${head.generation}; freezing storage.`);
                return false;
            }

            if (typeof head.chunkCount !== 'number' || !Number.isInteger(head.chunkCount) || head.chunkCount <= 0 || head.chunkCount > 10000) {
                _isStorageFrozen = true;
                storageError = `Invalid head chunkCount: ${head.chunkCount}`;
                console.error(`[Claims] Invalid head chunkCount: ${head.chunkCount}; freezing storage.`);
                return false;
            }

            const gen = head.generation;
            let fullString = '';
            for (let i = 0; i < head.chunkCount; i++) {
                const chunk = world.getDynamicProperty(`${DATA_KEY}_g${gen}_${i}`);
                if (typeof chunk !== 'string') {
                    _isStorageFrozen = true;
                    storageError = `Missing chunk ${i} in generation ${gen}`;
                    console.error(`[Claims] ${storageError}; freezing storage.`);
                    return false;
                }
                fullString += chunk;
            }

            let parsed;
            try {
                parsed = JSON.parse(fullString);
            } catch (e) {
                _isStorageFrozen = true;
                storageError = 'Failed to parse generation JSON';
                console.error('[Claims] Corrupt generation payload:', e);
                return false;
            }

            try {
                ALL_DATA = normalizeData(parsed);
            } catch (normErr) {
                _isStorageFrozen = true;
                storageError = `Invalid persisted generation data: ${normErr?.message || normErr}`;
                console.error('[Claims] Persisted data failed validation; freezing storage:', normErr);
                return false;
            }

            currentGeneration = gen;
            isStorageInitialized = true;
            return true;
        }

        let legacyString = '';
        let legacyPresent = false;
        let chunkIndex = 0;
        while (true) {
            const chunk = world.getDynamicProperty(`${DATA_KEY}_${chunkIndex}`);
            if (chunk === undefined) break;
            if (typeof chunk !== 'string') throw new Error('Malformed legacy chunk');
            legacyPresent = true;
            legacyString += chunk;
            chunkIndex++;
        }

        for (const key of world.getDynamicPropertyIds?.() ?? []) {
            const suffix = key.startsWith(`${DATA_KEY}_`) ? key.slice(DATA_KEY.length + 1) : '';
            if (/^\d+$/.test(suffix) && Number(suffix) >= chunkIndex) throw new Error('Legacy chunk sequence has a gap');
        }
        if (!legacyPresent) {
            const directLegacy = world.getDynamicProperty(DATA_KEY);
            if (typeof directLegacy === 'string') {
                legacyPresent = true;
                legacyString = directLegacy;
            } else if (directLegacy !== undefined) {
                _isStorageFrozen = true;
                storageError = 'Malformed direct legacy property: expected string';
                console.error('[Claims] Direct legacy property non-string defined; freezing storage.');
                return false;
            }
        }

        if (legacyPresent) {
            console.warn('[Claims] Migrating legacy data to versioned snapshot storage...');
            let legacyParsed;
            try {
                legacyParsed = JSON.parse(legacyString);
            } catch (e) {
                _isStorageFrozen = true;
                storageError = 'Corrupt legacy data JSON';
                console.error('[Claims] Legacy data is corrupt; refusing writes to protect data:', e);
                return false;
            }

            let normalizedLegacy;
            try {
                normalizedLegacy = normalizeData(legacyParsed);
            } catch (normErr) {
                _isStorageFrozen = true;
                storageError = `Invalid legacy data structure: ${normErr?.message || normErr}`;
                console.error('[Claims] Legacy data failed validation; freezing storage:', normErr);
                return false;
            }

            try {
                verifyOrWriteLegacyBackup(legacyString);
            } catch (backupErr) {
                _isStorageFrozen = true;
                storageError = `Legacy backup failed: ${backupErr?.message || backupErr}`;
                console.error('[Claims] Legacy backup failed; retaining in-memory claims and freezing writes:', backupErr);
                ALL_DATA = normalizedLegacy;
                isStorageInitialized = true;
                return false;
            }

            ALL_DATA = normalizedLegacy;
            currentGeneration = 0;
            isStorageInitialized = true;

            const initialSave = saveAllData();
            if (!initialSave) {
                _isStorageFrozen = true;
                storageError = 'Initial migration save failed';
                console.error('[Claims] Initial migration save failed; freezing storage.');
                return false;
            }
            return true;
        }

        ALL_DATA = createDefaultData();
        currentGeneration = 0;
        isStorageInitialized = true;
        return true;

    } catch (e) {
        _isStorageFrozen = true;
        storageError = `Unexpected load error: ${e?.message || e}`;
        console.error('[Claims] Unexpected error during loadAllData:', e);
        return false;
    }
}

let claimWriteObserver;
export function observeClaimWrites(observer){claimWriteObserver=observer;}
/** Canonical snapshot text of the last successful save in this session; unset after load or a failure. */
let lastSavedSnapshot;

/**
 * Periodic and departure saves. When the canonical snapshot equals the last one this session wrote,
 * storage already holds exactly this data, so the generation flip, the identical chunk writes and the
 * write observer (claim revision and directory refresh) are skipped. Any difference, including a
 * first-time player record added by direct mutation, saves exactly as before. Uninitialized or frozen
 * storage and an unserializable snapshot take the original saveAllData path and its refusal/logging.
 */
export function saveAllDataIfChanged() {
    if (!isStorageInitialized || _isStorageFrozen || lastSavedSnapshot === undefined) return saveAllData();
    let snapshot;
    try {
        snapshot = JSON.stringify(normalizeData(ALL_DATA));
    } catch {
        return saveAllData();
    }
    return snapshot === lastSavedSnapshot ? true : saveAllData();
}

export function saveAllData(verify = false) {
    if (!isStorageInitialized) {
        console.error('[Claims] Storage must be loaded successfully before saving.');
        return false;
    }

    if (_isStorageFrozen) {
        console.error(`[Claims] Storage is frozen (${storageError}); refusing to save.`);
        return false;
    }

    try {
        const nextGen = currentGeneration === 0 ? 1 : 0;
        const fullString = JSON.stringify(normalizeData(ALL_DATA));
        const chunks = splitIntoChunks(fullString, CHUNK_CHAR_LIMIT);

        for (let i = 0; i < chunks.length; i++) {
            const key = `${DATA_KEY}_g${nextGen}_${i}`;
            world.setDynamicProperty(key, chunks[i]);
            if (verify && world.getDynamicProperty(key) !== chunks[i]) throw Error('Claim snapshot did not read back');
        }

        let cleanupIndex = chunks.length;
        while (true) {
            const key = `${DATA_KEY}_g${nextGen}_${cleanupIndex}`;
            if (world.getDynamicProperty(key) === undefined) break;
            world.setDynamicProperty(key, undefined);
            cleanupIndex++;
        }

        const headPayload = JSON.stringify({
            schema: SCHEMA_VERSION,
            generation: nextGen,
            chunkCount: chunks.length
        });
        world.setDynamicProperty(HEAD_KEY, headPayload);
        if (verify && world.getDynamicProperty(HEAD_KEY) !== headPayload) throw Error('Claim snapshot head did not read back');

        currentGeneration = nextGen;
        lastSavedSnapshot = fullString;
        claimWriteObserver?.();
        return true;
    } catch (e) {
        lastSavedSnapshot = undefined;
        _isStorageFrozen = true;
        claimWriteObserver?.();
        storageError = `Save failed: ${e?.message || e}`;
        console.error('[Claims] FAILED to save data snapshot; freezing storage to protect data:', e);
        return false;
    }
}

export function getBoundedClaimSize(size) {
    return { x: Math.min(MAX_PLAYER_CLAIM_SIZE, size.x), z: Math.min(MAX_PLAYER_CLAIM_SIZE, size.z) };
}

export function getPlayerData(playerName) {
    if (!ALL_DATA.players) ALL_DATA.players = {};
    if (!ALL_DATA.players[playerName]) {
        ALL_DATA.players[playerName] = {
            limits: {
                claims: ALL_DATA.globalSettings.defaultClaimLimit,
                maxSize: { x: ALL_DATA.globalSettings.defaultMaxSize.x, z: ALL_DATA.globalSettings.defaultMaxSize.z }
            }
        };
    }
    if (!ALL_DATA.players[playerName].limits) {
        ALL_DATA.players[playerName].limits = {
            claims: ALL_DATA.globalSettings.defaultClaimLimit,
            maxSize: { x: ALL_DATA.globalSettings.defaultMaxSize.x, z: ALL_DATA.globalSettings.defaultMaxSize.z }
        };
    }
    return ALL_DATA.players[playerName];
}

export function getClaimAt(location, dimensionId) {
    if (!location || !dimensionId) return undefined;
    const targetDim = typeof dimensionId === 'string' ? dimensionId : dimensionId?.id;
    if (typeof targetDim !== 'string' || targetDim.length === 0) return undefined;
    if (!Array.isArray(ALL_DATA.claims)) return undefined;

    const blockX = Math.floor(location.x);
    const blockZ = Math.floor(location.z);
    if (!Number.isFinite(blockX) || !Number.isFinite(blockZ)) return undefined;

    // One pass instead of filter + sort: the smallest containing claim, and on equal areas the first
    // in claim order (what the stable sort returned first).
    let best, bestArea = Infinity;
    for (const claim of ALL_DATA.claims) {
        const claimDim = claim.dimension || 'minecraft:overworld';
        if (claimDim !== targetDim) continue;
        const inXZ = blockX >= claim.min.x && blockX <= claim.max.x &&
            blockZ >= claim.min.z && blockZ <= claim.max.z;
        if (!inXZ) continue;
        if (typeof claim.baseY === 'number' && !(location.y >= (claim.baseY - CLAIM_DEPTH))) continue;
        const area = (claim.max.x - claim.min.x + 1) * (claim.max.z - claim.min.z + 1);
        if (best === undefined || area < bestArea) { best = claim; bestArea = area; }
    }
    return best;
}

/*
╔═════════════════════════════════════════════════════════════════════════════╗
║                                                                             ║
║      Created by Nasa x Remix - Nasaremix studios                            ║
║                                                                             ║
║      CurseForge: https://curseforge.com/members/nasaremix/projects          ║
║      MCPEDL:     https://mcpedl.com/user/nasa-x-remix/                      ║
║      ModBay:     https://modbay.org/user/nasaxremix/                        ║
║      Discord:    https://discord.gg/6rjTGkRBzP                              ║
║      YouTube:    https://youtube.com/@Nasaremixstudios                      ║
║                                                                             ║
╚═════════════════════════════════════════════════════════════════════════════╝
*/
/*
 _______                                                 .__                   __            .___.__              
 \      \ _____    ___________    _______   ____   _____ |__|__  ___   _______/  |_ __ __  __| _/|__| ____  ______
 /   |   \\__  \  /  ___/\__  \   \_  __ \_/ __ \ /     \|  \  \/  /  /  ___/\   __\  |  \/ __ | |  |/  _ \/  ___/
/    |    \/ __ \_\___ \  / __ \_  |  | \/\  ___/|  Y Y  \  |>    <   \___ \  |  | |  |  / /_/ | |  (  <_> )___ \ 
\____|__  (____  /____  >(____  /  |__|    \___  >__|_|  /__/__/\_ \ /____  > |__| |____/\____ | |__|\____/____  >
        \/     \/     \/      \/               \/      \/         \/      \/                  \/               \/ 
*/
