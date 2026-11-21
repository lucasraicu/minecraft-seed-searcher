import { world } from "@minecraft/server";
import { DATA_KEY, DEFAULT_CLAIM_LIMIT, DEFAULT_MAX_CLAIM_SIZE_X, DEFAULT_MAX_CLAIM_SIZE_Z, CLAIM_DEPTH, DEFAULT_CLAIM_TOOL } from "./config.js";

const CHUNK_CHAR_LIMIT = 7500;
const SCHEMA_VERSION = 2;
const HEAD_KEY = `${DATA_KEY}_head`;
const LEGACY_BACKUP_KEY = `${DATA_KEY}_legacy_backup`;

let currentGeneration = 0;
let isStorageFrozen = false;
let isStorageInitialized = false;
let storageError = null;

export let ALL_DATA = {
    schema: SCHEMA_VERSION,
    players: {},
    claims: [],
    globalSettings: {
        defaultClaimLimit: DEFAULT_CLAIM_LIMIT,
        defaultMaxSize: { x: DEFAULT_MAX_CLAIM_SIZE_X, z: DEFAULT_MAX_CLAIM_SIZE_Z },
        claimTool: DEFAULT_CLAIM_TOOL
    }
};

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

function normalizeData(data) {
    if (!data || typeof data !== 'object') {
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

    const normalized = {
        schema: SCHEMA_VERSION,
        players: (data.players && typeof data.players === 'object' && !Array.isArray(data.players)) ? data.players : {},
        claims: Array.isArray(data.claims) ? data.claims : [],
        globalSettings: (data.globalSettings && typeof data.globalSettings === 'object') ? { ...data.globalSettings } : {}
    };

    if (typeof normalized.globalSettings.defaultClaimLimit !== 'number') {
        normalized.globalSettings.defaultClaimLimit = DEFAULT_CLAIM_LIMIT;
    }
    if (!normalized.globalSettings.defaultMaxSize ||
        typeof normalized.globalSettings.defaultMaxSize.x !== 'number' ||
        typeof normalized.globalSettings.defaultMaxSize.z !== 'number') {
        normalized.globalSettings.defaultMaxSize = {
            x: DEFAULT_MAX_CLAIM_SIZE_X,
            z: DEFAULT_MAX_CLAIM_SIZE_Z
        };
    }
    if (!normalized.globalSettings.claimTool) {
        normalized.globalSettings.claimTool = DEFAULT_CLAIM_TOOL;
    }

    normalized.claims = normalized.claims.map(claim => {
        if (!claim || typeof claim !== 'object') return claim;
        const name = (typeof claim.name === 'string' && claim.name.trim().length > 0)
            ? claim.name
            : 'Land';

        let welcome = claim.welcome;
        if (typeof welcome !== 'string' || welcome.trim().length === 0) {
            welcome = `Welcome to ${name}!`;
        }

        let dimension = claim.dimension;
        if (typeof dimension !== 'string' || dimension.trim().length === 0) {
            dimension = 'minecraft:overworld';
        }

        return {
            ...claim,
            dimension,
            welcome
        };
    });

    return normalized;
}

export function isStorageReady() {
    return isStorageInitialized && !isStorageFrozen;
}

export function isStorageFrozen() {
    return isStorageFrozen;
}

export function getStorageError() {
    return storageError;
}

export function loadAllData() {
    try {
        isStorageFrozen = false;
        storageError = null;

        const headRaw = world.getDynamicProperty(HEAD_KEY);
        if (typeof headRaw === 'string') {
            let head;
            try {
                head = JSON.parse(headRaw);
            } catch (e) {
                isStorageFrozen = true;
                storageError = 'Corrupt head pointer JSON';
                console.error('[Claims] Storage head corrupted; freezing storage:', e);
                return false;
            }

            if (!head || typeof head !== 'object' || typeof head.generation !== 'number' || typeof head.chunkCount !== 'number') {
                isStorageFrozen = true;
                storageError = 'Malformed head pointer structure';
                console.error('[Claims] Invalid head pointer structure; freezing storage.');
                return false;
            }

            const gen = head.generation;
            let fullString = '';
            for (let i = 0; i < head.chunkCount; i++) {
                const chunk = world.getDynamicProperty(`${DATA_KEY}_g${gen}_${i}`);
                if (typeof chunk !== 'string') {
                    isStorageFrozen = true;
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
                isStorageFrozen = true;
                storageError = 'Failed to parse generation JSON';
                console.error('[Claims] Corrupt generation payload:', e);
                return false;
            }

            ALL_DATA = normalizeData(parsed);
            currentGeneration = gen;
            isStorageInitialized = true;
            return true;
        }

        let legacyString = '';
        let chunkIndex = 0;
        while (true) {
            const chunk = world.getDynamicProperty(`${DATA_KEY}_${chunkIndex}`);
            if (typeof chunk !== 'string') break;
            legacyString += chunk;
            chunkIndex++;
        }

        if (legacyString === '') {
            const directLegacy = world.getDynamicProperty(DATA_KEY);
            if (typeof directLegacy === 'string') {
                legacyString = directLegacy;
            }
        }

        if (legacyString !== '') {
            console.warn('[Claims] Migrating legacy data to versioned snapshot storage...');
            let legacyParsed;
            try {
                legacyParsed = JSON.parse(legacyString);
            } catch (e) {
                isStorageFrozen = true;
                storageError = 'Corrupt legacy data JSON';
                console.error('[Claims] Legacy data is corrupt; refusing writes to protect data:', e);
                return false;
            }

            try {
                world.setDynamicProperty(LEGACY_BACKUP_KEY, legacyString);
            } catch (backupErr) {
                isStorageFrozen = true;
                storageError = `Legacy backup failed: ${backupErr?.message || backupErr}`;
                console.error('[Claims] Could not create legacy backup; aborting migration:', backupErr);
                return false;
            }

            ALL_DATA = normalizeData(legacyParsed);
            isStorageInitialized = true;

            const initialSave = saveAllData();
            if (!initialSave) {
                isStorageFrozen = true;
                storageError = 'Initial migration save failed';
                console.error('[Claims] Initial migration save failed; freezing storage.');
                return false;
            }
            return true;
        }

        ALL_DATA = normalizeData(null);
        currentGeneration = 0;
        isStorageInitialized = true;
        return true;

    } catch (e) {
        isStorageFrozen = true;
        storageError = `Unexpected load error: ${e?.message || e}`;
        console.error('[Claims] Unexpected error during loadAllData:', e);
        return false;
    }
}

export function saveAllData() {
    if (isStorageFrozen) {
        console.error(`[Claims] Storage is frozen (${storageError}); refusing to save.`);
        return false;
    }

    try {
        const nextGen = currentGeneration === 0 ? 1 : 0;
        const fullString = JSON.stringify(ALL_DATA);
        const chunks = splitIntoChunks(fullString, CHUNK_CHAR_LIMIT);

        for (let i = 0; i < chunks.length; i++) {
            world.setDynamicProperty(`${DATA_KEY}_g${nextGen}_${i}`, chunks[i]);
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

        currentGeneration = nextGen;
        isStorageInitialized = true;
        return true;
    } catch (e) {
        console.error('[Claims] FAILED to save data snapshot:', e);
        return false;
    }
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

    return ALL_DATA.claims.find(claim => {
        const claimDim = claim.dimension || 'minecraft:overworld';
        if (claimDim !== targetDim) return false;
        const inXZ = location.x >= claim.min.x && location.x <= claim.max.x &&
            location.z >= claim.min.z && location.z <= claim.max.z;
        if (!inXZ) return false;
        if (typeof claim.baseY === 'number') {
            return location.y >= (claim.baseY - CLAIM_DEPTH);
        }
        return true;
    });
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
