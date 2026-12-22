// Disposable only. Exercise the normal post-form confirmation as a survival member.
// Reopen the saved claim and verify bounds, owner ID and persistence after restart.
import { world, system } from "@minecraft/server";
import { DATA_KEY, MAX_PLAYER_CLAIM_SIZE, CLAIM_DEPTH } from "./config.js";
import {
    ALL_DATA, isStorageReady, isStorageFrozen, getStorageError,
    loadAllData, saveAllData, getBoundedClaimSize, getPlayerData, getClaimAt
} from "./database.js";
import { confirmBaseSelection } from "./protection-manager.js";

const QUAL_IN_ID = "qualification:claims";
const QUAL_OUT_ID = "qualification:claims_ack";
const META_KEY = "qualification:claims_fixture_meta";
const HEAD_KEY = `${DATA_KEY}_head`;
const LEGACY_BACKUP_KEY = `${DATA_KEY}_legacy_backup`;

const OWNER_NAME = "CTPlot";
const OUTSIDER_NAME = "CTGuest";

const OVERWORLD = "minecraft:overworld";
const FIXTURE_MIN = { x: 160, z: 160 };
const FIXTURE_MAX = { x: 223, z: 223 };

const USAGE = "scriptevent qualification:claims capture|restore";
const MAX_SCRIPT_EVENT_BYTES = 1900;

let installed = false;

const claimDim = c => c?.dimension || OVERWORLD;
const claimSize = c => ({ x: c.max.x - c.min.x + 1, z: c.max.z - c.min.z + 1 });
const isOversizeClaim = c => {
    const s = claimSize(c);
    return s.x > MAX_PLAYER_CLAIM_SIZE || s.z > MAX_PLAYER_CLAIM_SIZE;
};
const rectsOverlap = (aMin, aMax, bMin, bMax) =>
    aMax.x >= bMin.x && aMin.x <= bMax.x && aMax.z >= bMin.z && aMin.z <= bMax.z;

function isFixtureClaim(c, expectedBaseId = undefined) {
    if (!c || c.owner !== OWNER_NAME || claimDim(c) !== OVERWORLD) return false;
    if (c.min?.x !== FIXTURE_MIN.x || c.min?.z !== FIXTURE_MIN.z) return false;
    if (c.max?.x !== FIXTURE_MAX.x || c.max?.z !== FIXTURE_MAX.z) return false;
    return expectedBaseId === undefined || c.baseId === expectedBaseId;
}

function describeClaim(c) {
    const s = claimSize(c);
    return {
        id: c.id, baseId: c.baseId ?? null, owner: c.owner, ownerId: c.basePlayerId, dimension: claimDim(c),
        min: { x: c.min.x, z: c.min.z }, max: { x: c.max.x, z: c.max.z }, sizeX: s.x, sizeZ: s.z
    };
}

function parseAction(raw) {
    const t = String(raw ?? "").trim();
    if (t === "capture" || t === "restore") return t;
    if (t.startsWith("{")) {
        try {
            const a = JSON.parse(t);
            const v = a?.action ?? a?.mode ?? a?.command;
            if (v === "capture" || v === "restore") return v;
        } catch { return null; }
    }
    return null;
}

function readHeadAndChunks(errors) {
    const headRaw = world.getDynamicProperty(HEAD_KEY);
    if (typeof headRaw !== "string") {
        errors.push(`Missing or non-string ${HEAD_KEY}`);
        return null;
    }
    let head;
    try { head = JSON.parse(headRaw); } catch {
        errors.push(`Corrupt JSON in ${HEAD_KEY}`);
        return null;
    }
    if (!head || (head.generation !== 0 && head.generation !== 1) || !Number.isInteger(head.chunkCount) || head.chunkCount <= 0) {
        errors.push(`Invalid ${HEAD_KEY} metadata`);
        return null;
    }
    for (let i = 0; i < head.chunkCount; i++) {
        if (typeof world.getDynamicProperty(`${DATA_KEY}_g${head.generation}_${i}`) !== "string") {
            errors.push(`Missing generation chunk ${head.generation}:${i}`);
            return null;
        }
    }
    return {
        schema: head.schema, generation: head.generation, chunkCount: head.chunkCount,
        legacyBackupPresent: typeof world.getDynamicProperty(LEGACY_BACKUP_KEY) === "string"
    };
}

function checkBoundedClaimSizes(errors) {
    const s64 = getBoundedClaimSize({ x: 64, z: 64 });
    const s65 = getBoundedClaimSize({ x: 65, z: 65 });
    const s128x32 = getBoundedClaimSize({ x: 128, z: 32 });
    const s16x200 = getBoundedClaimSize({ x: 16, z: 200 });
    const plotLimits = ALL_DATA.players?.[OWNER_NAME]?.limits?.maxSize;
    const sPlot = plotLimits ? getBoundedClaimSize(plotLimits) : null;

    const ok = s64?.x === 64 && s64?.z === 64 &&
        s65?.x === MAX_PLAYER_CLAIM_SIZE && s65?.z === MAX_PLAYER_CLAIM_SIZE &&
        s128x32?.x === MAX_PLAYER_CLAIM_SIZE && s128x32?.z === 32 &&
        s16x200?.x === 16 && s16x200?.z === MAX_PLAYER_CLAIM_SIZE &&
        !!sPlot && sPlot.x <= MAX_PLAYER_CLAIM_SIZE && sPlot.z <= MAX_PLAYER_CLAIM_SIZE;
    if (!ok) errors.push("Production getBoundedClaimSize cap check failed");
    return { ok, samples: { s64, s65, s128x32, s16x200, sPlot } };
}

function checkClaimEdges(fixtureClaim, errors) {
    const low = fixtureClaim.baseY - CLAIM_DEPTH;
    if (low !== 44) errors.push("Inherited 35-block depth changed");
    const inside = [
        { x: 160, y: 64, z: 160 }, { x: 223, y: 64, z: 160 },
        { x: 160, y: 64, z: 223 }, { x: 223, y: 64, z: 223 },
        { x: 191, y: 64, z: 160 }, { x: 191, y: 64, z: 223 },
        { x: 160, y: 64, z: 191 }, { x: 223, y: 64, z: 191 },
        { x: 191, y: 64, z: 191 }, { x: 160, y: low, z: 160 }, { x: 223, y: low, z: 223 }
    ];
    const outside = [
        { x: 160, y: low-1, z: 160, dim: OVERWORLD }, { x: 223, y: low-1, z: 223, dim: OVERWORLD },
        { x: 159, y: 64, z: 160, dim: OVERWORLD }, { x: 224, y: 64, z: 160, dim: OVERWORLD },
        { x: 160, y: 64, z: 159, dim: OVERWORLD }, { x: 160, y: 64, z: 224, dim: OVERWORLD },
        { x: 159, y: 64, z: 159, dim: OVERWORLD }, { x: 224, y: 64, z: 224, dim: OVERWORLD },
        { x: 191, y: 64, z: 191, dim: "minecraft:nether" }
    ];
    let insidePassed = 0;
    for (const pt of inside) {
        if (isFixtureClaim(getClaimAt(pt, OVERWORLD), fixtureClaim.baseId)) insidePassed++;
        else errors.push(`getClaimAt missed fixture at (${pt.x},${pt.y},${pt.z})`);
    }
    let outsidePassed = 0;
    for (const pt of outside) {
        if (!isFixtureClaim(getClaimAt({ x: pt.x, y: pt.y, z: pt.z }, pt.dim), fixtureClaim.baseId)) outsidePassed++;
        else errors.push(`getClaimAt hit fixture outside (${pt.x},${pt.y},${pt.z},${pt.dim})`);
    }
    return {
        ok: insidePassed === inside.length && outsidePassed === outside.length,
        insidePassed, insideTotal: inside.length, outsidePassed, outsideTotal: outside.length
    };
}

function checkPlayers(errors) {
    const ownerData = ALL_DATA.players?.[OWNER_NAME];
    const outsiderData = ALL_DATA.players?.[OUTSIDER_NAME];
    const online = (world.getAllPlayers?.() ?? [])
        .filter(p => p?.name === OWNER_NAME || p?.name === OUTSIDER_NAME)
        .map(p => p.name);
    if (!ownerData || !outsiderData) errors.push("Missing CTPlot or CTGuest player record");
    return {
        owner: OWNER_NAME, outsider: OUTSIDER_NAME,
        ownerRecord: Boolean(ownerData), outsiderRecord: Boolean(outsiderData), online
    };
}

function checkRetainedClaims(expectedList, errors) {
    const currentOversize = ALL_DATA.claims.filter(isOversizeClaim).map(describeClaim);
    let retainedCount = 0;
    for (const exp of expectedList) {
        const match = ALL_DATA.claims.find(c =>
            claimDim(c) === exp.dimension && c.owner === exp.owner &&
            c.min?.x === exp.min.x && c.min?.z === exp.min.z &&
            c.max?.x === exp.max.x && c.max?.z === exp.max.z &&
            (exp.baseId === null || c.baseId === exp.baseId));
        if (match) retainedCount++;
        else errors.push(`Oversize legacy claim lost: ${exp.owner} (${exp.min.x},${exp.min.z})..(${exp.max.x},${exp.max.z})`);
    }
    return {
        capturedCount: expectedList.length, retainedCount,
        currentOversizeCount: currentOversize.length, retainedAll: retainedCount === expectedList.length
    };
}

function verifyPersistedState(phase, expectedBaseId, expectedOversize, errors) {
    const head = readHeadAndChunks(errors);
    if (!loadAllData() || !isStorageReady() || isStorageFrozen()) {
        errors.push(`loadAllData() failed during ${phase}: ${getStorageError() || "unknown"}`);
    }
    const players = checkPlayers(errors);
    const bounded = checkBoundedClaimSizes(errors);
    const claim = ALL_DATA.claims.find(c => isFixtureClaim(c, expectedBaseId));
    if (!claim) {
        errors.push(`Persisted CTPlot 64x64 claim missing during ${phase}`);
    } else {
        const size = claimSize(claim);
        if (size.x !== 64 || size.z !== 64) errors.push(`Unexpected claim size ${size.x}x${size.z}`);
        if ((claim.members ?? []).includes(OUTSIDER_NAME) || (claim.banned ?? []).includes(OUTSIDER_NAME)) {
            errors.push("Outsider CTGuest must not be in claim.members or claim.banned");
        }
    }
    const edges = claim ? checkClaimEdges(claim, errors) : { ok: false };
    const oversizeLegacy = checkRetainedClaims(expectedOversize, errors);
    return {
        storageReady: isStorageReady(), storageFrozen: isStorageFrozen(),
        head, bounded, claim: claim ? describeClaim(claim) : null,
        edges, oversizeLegacy, players, totalClaims: ALL_DATA.claims.length
    };
}

const buildResult = (phase, errors, evidence) => ({
    status: errors.length === 0 ? "PASS" : "FAIL",
    phase, fixtureMode: "production_confirmation_not_ui", errors, usage: USAGE, evidence
});

function runCapture() {
    const errors = [];
    if (!isStorageReady() || isStorageFrozen()) {
        errors.push(`Storage unavailable: ${getStorageError() || "not initialized"}`);
        return buildResult("capture", errors, { storageReady: isStorageReady(), storageFrozen: isStorageFrozen() });
    }
    if (world.getDynamicProperty(META_KEY) !== undefined) {
        errors.push("Refusing overwrite: qualification capture metadata already exists");
    }
    const overlapping = ALL_DATA.claims.filter(
        c => claimDim(c) === OVERWORLD && rectsOverlap(c.min, c.max, FIXTURE_MIN, FIXTURE_MAX)
    );
    if (overlapping.length > 0) {
        errors.push(`Refusing overwrite: ${overlapping.length} preexisting claim(s) overlap x=160..223 z=160..223`);
    }
    if (errors.length > 0) {
        return buildResult("capture", errors, {
            storageReady: isStorageReady(), storageFrozen: isStorageFrozen(),
            overlappingClaims: overlapping.slice(0, 3).map(describeClaim), totalClaims: ALL_DATA.claims.length
        });
    }

    const baselineOversize = ALL_DATA.claims.filter(isOversizeClaim).map(describeClaim);
    const baselineClaimCount = ALL_DATA.claims.length;

    getPlayerData(OWNER_NAME);
    getPlayerData(OUTSIDER_NAME);
    const actor = world.getAllPlayers().find(p => p.name === OWNER_NAME);
    if (!actor) throw Error("Missing survival owner");
    for (const max of [{x:224,z:223},{x:223,z:224}]) {
        const oversized = confirmBaseSelection(actor,FIXTURE_MIN,max,79,false,0);
        if (oversized || ALL_DATA.claims.length !== baselineClaimCount) throw Error("65-wide or 65-deep claim accepted");
    }
    const fixtureClaim = confirmBaseSelection(actor,FIXTURE_MIN,FIXTURE_MAX,79,false,0);
    if (!fixtureClaim || fixtureClaim.basePlayerId !== actor.id || ALL_DATA.claims.length !== baselineClaimCount+1)
        throw Error("Ordinary 64x64 confirmation failed");
    const baseId = fixtureClaim.baseId;
    if (!saveAllData(true)) throw Error("Claim storage flush failed");

    const evidence = verifyPersistedState("capture", baseId, baselineOversize, errors);
    evidence.bothOversizesRejected = true;
    if (errors.length === 0) {
        world.setDynamicProperty(META_KEY, JSON.stringify({
            ownerId: actor.id, seededId: fixtureClaim.id, seededBaseId: baseId,
            baselineClaimCount, oversizeLegacyClaims: baselineOversize
        }));
    }
    return buildResult("capture", errors, evidence);
}

function runRestore() {
    const errors = [];
    if (!isStorageReady() || isStorageFrozen()) {
        errors.push(`Storage unavailable on restore: ${getStorageError() || "not initialized"}`);
        return buildResult("restore", errors, { storageReady: isStorageReady(), storageFrozen: isStorageFrozen() });
    }
    const metaRaw = world.getDynamicProperty(META_KEY);
    if (typeof metaRaw !== "string") {
        errors.push("Missing capture metadata; run qualification:claims capture before restore");
        return buildResult("restore", errors, { storageReady: isStorageReady(), storageFrozen: isStorageFrozen() });
    }
    let meta;
    try { meta = JSON.parse(metaRaw); } catch {
        errors.push("Corrupt capture metadata JSON");
        return buildResult("restore", errors, { storageReady: isStorageReady(), storageFrozen: isStorageFrozen() });
    }
    const expectedOversize = Array.isArray(meta.oversizeLegacyClaims) ? meta.oversizeLegacyClaims : [];
    const evidence = verifyPersistedState("restore", meta.seededBaseId, expectedOversize, errors);
    if (!meta.ownerId || evidence.claim?.ownerId !== meta.ownerId) errors.push("Saved owner identity changed");
    return buildResult("restore", errors, evidence);
}

function emitAck(payload) {
    let encoded = JSON.stringify(payload);
    if (encoded.length > MAX_SCRIPT_EVENT_BYTES) {
        encoded = JSON.stringify({
            status: payload.status, phase: payload.phase, fixtureMode: payload.fixtureMode,
            errors: (payload.errors ?? []).slice(0, 4).map(e => String(e).slice(0, 100)),
            usage: payload.usage,
            evidence: {
                truncated: true,
                storageReady: Boolean(payload.evidence?.storageReady),
                storageFrozen: Boolean(payload.evidence?.storageFrozen),
                claimId: payload.evidence?.claim?.id ?? null,
                baseId: payload.evidence?.claim?.baseId ?? null,
                edgesOk: Boolean(payload.evidence?.edges?.ok),
                boundedOk: Boolean(payload.evidence?.bounded?.ok),
                retainedAll: Boolean(payload.evidence?.oversizeLegacy?.retainedAll)
            }
        });
        if (encoded.length > MAX_SCRIPT_EVENT_BYTES) {
            encoded = JSON.stringify({ status: payload.status, phase: payload.phase, errors: ["ack_truncated"] });
        }
    }
    system.sendScriptEvent(QUAL_OUT_ID, encoded);
}

export function installClaimFixtureQualification() {
    if (installed) return;
    installed = true;
    system.afterEvents?.scriptEventReceive?.subscribe?.(event => {
        if (event.id !== QUAL_IN_ID) return;
        if (event.sourceType !== "Server" || event.sourceEntity || event.sourceBlock) return;
        try {
            const action = parseAction(event.message);
            if (!action) {
                emitAck(buildResult("invalid", ['Invalid payload; expected "capture" or "restore"'], {}));
                return;
            }
            emitAck(action === "capture" ? runCapture() : runRestore());
        } catch (err) {
            emitAck(buildResult("exception", [String(err?.message || err)], {}));
        }
    });
}

installClaimFixtureQualification();
