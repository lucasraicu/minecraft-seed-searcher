/**
 * Disposable qualification test fixture for BedrockAdvancements 2.0.
 * Imported alongside scripts/main.js during offline/BDS qualification runs only.
 * Verifies real production progress capture, persistence, and cold-restart restore
 * for the synthetic player "CTProgress" without mutating unrelated state.
 */
import { ScriptEventSource, system, world } from "@minecraft/server";
import { awardCriterion, blockedReason, canProgress, grant, isDone, onComplete } from "./core/progress.js";
import { allAdvancements, getAdvancement, isTabEnabled, isTabOpen } from "./core/registry.js";
import { hasRecord, peekRecord, recordOf, saveRecord } from "./core/store.js";

const TARGET_PLAYER_NAME = "CTProgress";
const REQUEST_EVENT_ID = "qualification:progress";
const ACK_EVENT_ID = "qualification:progress_ack";
const BACKUP_PROPERTY_KEY = "qualification:progress_backup";
const RECORD_PREFIX = "ba2:p:";
const CHUNK_PREFIX = "ba2:pc:";
const MAX_ACK_BYTES = 1800;

const PREFERRED_ADV_IDS = [
  "story:mine_stone",
  "minecraft:story/mine_stone",
  "story:root",
  "minecraft:story/root",
  "bedrock:taking_inventory",
  "achievements:taking_inventory",
];

let totalObservedCompletions = 0;
let activeCapture = null;
const unexpectedCompletions = [];

onComplete(({ player, record, advancement, source }) => {
  const name = player?.name ?? record?.name;
  const id = player?.id ?? record?.id;
  if (name !== TARGET_PLAYER_NAME && id !== activeCapture?.playerId) return;
  totalObservedCompletions++;
  if (activeCapture && id === activeCapture.playerId && advancement?.id === activeCapture.advId) {
    activeCapture.count++;
    activeCapture.sources.push(source);
  } else {
    unexpectedCompletions.push({ id: id ?? null, name: name ?? null, advId: advancement?.id ?? null, source });
  }
});

function findSyntheticPlayer() {
  const matches = world.getAllPlayers().filter((p) => p?.isValid && p.name === TARGET_PLAYER_NAME);
  if (matches.length === 0) throw new Error(`Synthetic player "${TARGET_PLAYER_NAME}" is not online`);
  if (matches.length > 1) throw new Error(`Expected 1 "${TARGET_PLAYER_NAME}" player, found ${matches.length}`);
  return matches[0];
}

function readPersistedRawRecord(playerId) {
  const head = world.getDynamicProperty(RECORD_PREFIX + playerId);
  if (head === undefined) return undefined;
  if (typeof head !== "string" || !head) throw new Error(`Invalid progress property for ${playerId}`);
  let text = head;
  if (head[0] === "#") {
    const count = Number(head.slice(1));
    if (!/^#[1-9]\d*$/.test(head) || !Number.isSafeInteger(count)) {
      throw new Error(`Invalid progress chunk header for ${playerId}: ${head}`);
    }
    text = "";
    for (let i = 0; i < count; i++) {
      const part = world.getDynamicProperty(`${CHUNK_PREFIX}${playerId}:${i}`);
      if (typeof part !== "string") throw new Error(`Missing chunk ${i} of ${count} for ${playerId}`);
      text += part;
    }
  }
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Malformed persisted record JSON for ${playerId}`);
  }
  return { text, parsed };
}

function selectBuiltInAdvancement(player, record) {
  const all = allAdvancements();
  if (!all.length) throw new Error("Advancement registry is empty");

  for (const id of PREFERRED_ADV_IDS) {
    const adv = getAdvancement(id);
    if (adv && isTabEnabled(adv.tab) && isTabOpen(adv.tab, record) && adv.criterionOrder?.length > 0) {
      return adv;
    }
  }

  const candidates = all.filter(
    (adv) =>
      adv &&
      !adv.id.startsWith("server_milestones:") &&
      isTabEnabled(adv.tab) &&
      isTabOpen(adv.tab, record) &&
      Array.isArray(adv.criterionOrder) &&
      adv.criterionOrder.length > 0
  );
  if (!candidates.length) throw new Error("No enabled open built-in advancement with criteria found");

  candidates.sort((a, b) => {
    const aCan = canProgress(player, a) ? 0 : 1;
    const bCan = canProgress(player, b) ? 0 : 1;
    if (aCan !== bCan) return aCan - bCan;
    const aSingleReq = a.required === 1 && a.requirements?.length === 1 && a.requirements[0]?.length >= 1 ? 0 : 1;
    const bSingleReq = b.required === 1 && b.requirements?.length === 1 && b.requirements[0]?.length >= 1 ? 0 : 1;
    if (aSingleReq !== bSingleReq) return aSingleReq - bSingleReq;
    const aSingleCrit = a.criterionOrder.length === 1 ? 0 : 1;
    const bSingleCrit = b.criterionOrder.length === 1 ? 0 : 1;
    if (aSingleCrit !== bSingleCrit) return aSingleCrit - bSingleCrit;
    return a.id.localeCompare(b.id);
  });

  return candidates[0];
}

function handleCapture() {
  const errors = [];
  const evidence = {};

  if (!allAdvancements().length) throw new Error("Advancement registry is empty");
  const player = findSyntheticPlayer();
  evidence.playerId = player.id;
  evidence.recordKey = RECORD_PREFIX + player.id;

  const record = recordOf(player);
  evidence.recordAvailable = record.available;
  if (!record.available) throw new Error("Production PlayerRecord is unavailable for CTProgress");

  const adv = selectBuiltInAdvancement(player, record);
  evidence.advId = adv.id;

  if (record.isDone(adv.id) || isDone(player, adv.id)) {
    throw new Error(`Target advancement ${adv.id} is already completed before capture`);
  }
  if (totalObservedCompletions !== 0 || unexpectedCompletions.length > 0) {
    throw new Error(`Unexpected completions already recorded before capture: ${totalObservedCompletions}`);
  }

  const singleReqCriterion =
    adv.required === 1 && adv.requirements?.length === 1 && adv.requirements[0]?.length >= 1
      ? adv.requirements[0][0]
      : null;
  const canUseCriterion = singleReqCriterion !== null && canProgress(player, adv);
  const method = canUseCriterion ? "awardCriterion" : "grant";
  evidence.method = method;
  evidence.criterion = canUseCriterion ? singleReqCriterion : null;
  if (!canUseCriterion) evidence.criterionBlockedReason = blockedReason(player, adv) ?? "multi-requirement";

  const captureState = { playerId: player.id, advId: adv.id, count: 0, sources: [] };
  let firstAwarded = false;
  let duplicateAccepted = false;

  activeCapture = captureState;
  try {
    firstAwarded = canUseCriterion
      ? awardCriterion(player, adv.id, singleReqCriterion)
      : grant(player, adv.id, "api");
    duplicateAccepted = canUseCriterion
      ? awardCriterion(player, adv.id, singleReqCriterion)
      : grant(player, adv.id, "api");
  } finally {
    activeCapture = null;
  }

  evidence.firstAwarded = firstAwarded;
  evidence.duplicateRejected = !duplicateAccepted;
  evidence.completionCount = captureState.count;
  evidence.completionSources = captureState.sources;

  if (!firstAwarded) errors.push(`Production ${method} returned false for ${adv.id}`);
  if (duplicateAccepted) errors.push(`Duplicate ${method} was not rejected for ${adv.id}`);
  if (captureState.count !== 1) errors.push(`Expected 1 completion on capture, observed ${captureState.count}`);
  if (unexpectedCompletions.length > 0) {
    errors.push(`Observed ${unexpectedCompletions.length} unexpected completion(s) during capture`);
  }

  const memoryDone = record.isDone(adv.id) && isDone(player, adv.id);
  const doneAt = record.doneAt(adv.id);
  evidence.isDone = memoryDone;
  evidence.doneAt = doneAt ?? null;
  if (!memoryDone || typeof doneAt !== "number") {
    errors.push(`Production record did not record completion timestamp for ${adv.id}`);
  }

  saveRecord(record);
  evidence.dirtyAfterSave = record.dirty;
  evidence.persistedHasRecord = hasRecord(player.id);

  if (record.dirty) errors.push("Record remained dirty after saveRecord");
  if (!evidence.persistedHasRecord) errors.push(`hasRecord(${player.id}) returned false after saveRecord`);

  const persisted = readPersistedRawRecord(player.id);
  const persistedDoneAt = persisted?.parsed?.d?.[adv.id];
  const persistedMatches =
    !!persisted &&
    persisted.parsed.n === TARGET_PLAYER_NAME &&
    typeof persistedDoneAt === "number" &&
    persistedDoneAt === doneAt;
  evidence.persistedMatches = persistedMatches;
  if (!persistedMatches) {
    errors.push("Persisted dynamic property record missing or mismatched after saveRecord");
  }

  if (errors.length === 0) {
    const backup = {
      version: 1,
      playerName: TARGET_PLAYER_NAME,
      originalPlayerId: player.id,
      originalRecordKey: RECORD_PREFIX + player.id,
      advId: adv.id,
      method,
      criterion: evidence.criterion,
      doneAt,
      criteriaForAdv: Array.isArray(persisted.parsed.c?.[adv.id]) ? persisted.parsed.c[adv.id] : [],
      rawRecord: persisted.text,
    };
    world.setDynamicProperty(BACKUP_PROPERTY_KEY, JSON.stringify(backup));
    const readBack = world.getDynamicProperty(BACKUP_PROPERTY_KEY);
    evidence.backupKey = BACKUP_PROPERTY_KEY;
    evidence.backupPersisted = typeof readBack === "string" && readBack.length > 0;
    if (!evidence.backupPersisted) errors.push("Failed to persist qualification backup property");
  }

  return {
    status: errors.length === 0 ? "PASS" : "FAIL",
    action: "capture",
    playerName: TARGET_PLAYER_NAME,
    evidence,
    errors,
  };
}

function handleRestore() {
  const errors = [];
  const evidence = { grantedOnDifferentIdentity: false };

  if (!allAdvancements().length) throw new Error("Advancement registry is empty");
  const player = findSyntheticPlayer();
  evidence.currentPlayerId = player.id;

  const rawBackup = world.getDynamicProperty(BACKUP_PROPERTY_KEY);
  if (typeof rawBackup !== "string" || !rawBackup) {
    throw new Error(`Missing persisted backup at "${BACKUP_PROPERTY_KEY}"`);
  }

  let backup;
  try {
    backup = JSON.parse(rawBackup);
  } catch (e) {
    throw new Error(`Invalid backup JSON: ${e?.message ?? e}`);
  }

  if (
    !backup ||
    backup.version !== 1 ||
    backup.playerName !== TARGET_PLAYER_NAME ||
    typeof backup.originalPlayerId !== "string" ||
    !backup.originalPlayerId ||
    backup.originalRecordKey !== RECORD_PREFIX + backup.originalPlayerId ||
    typeof backup.advId !== "string" ||
    !backup.advId ||
    typeof backup.doneAt !== "number" ||
    !Array.isArray(backup.criteriaForAdv) ||
    typeof backup.rawRecord !== "string"
  ) {
    throw new Error("Persisted backup failed schema validation");
  }

  const identityMatch = player.id === backup.originalPlayerId;
  evidence.originalPlayerId = backup.originalPlayerId;
  evidence.originalRecordKey = backup.originalRecordKey;
  evidence.identityMatch = identityMatch;
  evidence.identityMode = identityMatch ? "same_player_rejoin" : "changed_identity";
  evidence.advId = backup.advId;
  evidence.expectedDoneAt = backup.doneAt;
  evidence.completionsObserved = totalObservedCompletions;
  evidence.unexpectedCompletions = unexpectedCompletions.length;

  if (totalObservedCompletions !== 0 || unexpectedCompletions.length > 0) {
    errors.push(`Observed ${totalObservedCompletions} completion(s) prior to restore verification`);
  }

  const originalRecordExists = hasRecord(backup.originalPlayerId);
  evidence.originalRecordExists = originalRecordExists;
  if (!originalRecordExists) errors.push(`Original record missing for key ${backup.originalRecordKey}`);

  const origPersisted = originalRecordExists ? readPersistedRawRecord(backup.originalPlayerId) : undefined;
  const origRecord = peekRecord(backup.originalPlayerId);
  const origPersistedDoneAt = origPersisted?.parsed?.d?.[backup.advId];
  const origPersistedCriteria = origPersisted?.parsed?.c?.[backup.advId];
  const origCriteriaPreserved = backup.criteriaForAdv.every(
    (c) => Array.isArray(origPersistedCriteria) && origPersistedCriteria.includes(c)
  );
  const origRecordMatchesBackup =
    !!origPersisted &&
    origPersisted.parsed.n === TARGET_PLAYER_NAME &&
    origPersistedDoneAt === backup.doneAt &&
    origCriteriaPreserved;

  evidence.originalRecordAvailable = origRecord.available;
  evidence.originalRecordDone = origRecord.isDone(backup.advId);
  evidence.originalDoneAt = origRecord.doneAt(backup.advId) ?? null;
  evidence.originalRecordMatchesBackup = origRecordMatchesBackup;
  evidence.exactRawMatch = origPersisted?.text === backup.rawRecord;

  if (!origRecord.available) errors.push("Original saved PlayerRecord is unavailable");
  if (!origRecord.isDone(backup.advId) || origRecord.doneAt(backup.advId) !== backup.doneAt) {
    errors.push(`Original saved record does not reflect completed ${backup.advId} at ${backup.doneAt}`);
  }
  if (!origRecordMatchesBackup) {
    errors.push("Persisted original production record does not match captured backup");
  }

  if (identityMatch) {
    const liveRec = recordOf(player);
    const liveDone = liveRec.available && liveRec.isDone(backup.advId) && isDone(player, backup.advId);
    evidence.currentRecordExists = true;
    evidence.currentRecordDone = liveDone;
    if (!liveDone || liveRec.doneAt(backup.advId) !== backup.doneAt) {
      errors.push("Same-player rejoin record did not preserve captured completion");
    } else {
      const dupCrit = backup.criterion ? awardCriterion(player, backup.advId, backup.criterion) : false;
      const dupGrant = grant(player, backup.advId, "api");
      evidence.duplicateRejected = !dupCrit && !dupGrant;
      if (dupCrit || dupGrant) errors.push("Duplicate completion was not rejected on same-player rejoin");
      if (totalObservedCompletions !== 0 || unexpectedCompletions.length > 0) {
        errors.push(`Unexpected completion fired during rejoin check (${totalObservedCompletions})`);
      }
    }
  } else {
    // Changed identity: inspect read-only without calling recordOf/grant/awardCriterion.
    const currentExists = hasRecord(player.id);
    const currentDone = currentExists ? peekRecord(player.id).isDone(backup.advId) : false;
    evidence.currentRecordExists = currentExists;
    evidence.currentRecordDone = currentDone;
    evidence.duplicateRejected = null;
    if (totalObservedCompletions !== 0 || unexpectedCompletions.length > 0) {
      errors.push(`Unexpected completion fired on changed identity (${totalObservedCompletions})`);
    }
  }

  evidence.completionsObserved = totalObservedCompletions;
  evidence.unexpectedCompletions = unexpectedCompletions.length;

  return {
    status: errors.length === 0 ? "PASS" : "FAIL",
    action: "restore",
    playerName: TARGET_PLAYER_NAME,
    evidence,
    errors,
  };
}

function emitAck(payload) {
  let encoded = JSON.stringify(payload);
  if (encoded.length > MAX_ACK_BYTES) {
    const compact = {
      status: payload.status,
      action: payload.action ?? null,
      playerName: TARGET_PLAYER_NAME,
      evidence: {
        truncated: true,
        identityMode: payload.evidence?.identityMode,
        identityMatch: payload.evidence?.identityMatch,
        advId: payload.evidence?.advId,
        grantedOnDifferentIdentity: payload.evidence?.grantedOnDifferentIdentity,
      },
      errors: (payload.errors ?? []).slice(0, 4).map((e) => String(e).slice(0, 180)),
    };
    encoded = JSON.stringify(compact);
  }
  system.sendScriptEvent(ACK_EVENT_ID, encoded);
}

system.afterEvents.scriptEventReceive.subscribe(
  (event) => {
    if (event.id !== REQUEST_EVENT_ID || event.sourceType !== ScriptEventSource.Server) return;
    const action = (event.message ?? "").trim();
    try {
      if (action === "capture") {
        emitAck(handleCapture());
      } else if (action === "restore") {
        emitAck(handleRestore());
      } else {
        emitAck({
          status: "FAIL",
          action: action || null,
          playerName: TARGET_PLAYER_NAME,
          evidence: {},
          errors: [`Unsupported qualification:progress payload "${action}"; expected "capture" or "restore"`],
        });
      }
    } catch (err) {
      emitAck({
        status: "FAIL",
        action: action || null,
        playerName: TARGET_PLAYER_NAME,
        evidence: { completionsObserved: totalObservedCompletions },
        errors: [err?.message ? String(err.message) : String(err)],
      });
    }
  },
  { namespaces: ["qualification"] }
);
