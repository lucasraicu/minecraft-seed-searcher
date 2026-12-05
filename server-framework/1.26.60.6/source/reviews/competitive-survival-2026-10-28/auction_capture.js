// server-addons/economy/tools/bedrock/native_auction_failure_cases.js
import { ItemStack as ItemStack3 } from "@minecraft/server";

// server-addons/economy/src/core/financial_state.ts
function emptyMonetaryState() {
  return {
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 0,
    publicHeldCoins: 0
  };
}
function checkedCoins(value, field) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid nonnegative coin integer: ${field}`);
  return value;
}
function checkedCoinSum(values, field) {
  let total2 = 0;
  for (const value of values) {
    checkedCoins(value, field);
    total2 += value;
    checkedCoins(total2, field);
  }
  return total2;
}
function validateMonetaryState(value) {
  if (!value || typeof value !== "object") throw new Error("Invalid monetary state");
  const record = value, result = emptyMonetaryState();
  for (const key2 of Object.keys(result)) result[key2] = checkedCoins(record[key2], key2);
  if (result.lotteryPotCoins > 100) throw new Error("Unallocated lottery prize fund exceeds 100 coins");
  checkedCoinSum(Object.values(result), "monetary total");
  return result;
}
var HOLD_KINDS = ["ROYAL_TREASURY", "ARENA_ESCROW", "BOUNTY_ESCROW", "MEGA_LOTTERY", "AUCTION_ESCROW", "PROTECTED_REFUND", "SALE_ESCROW", "SERVICE_STATE"];
var MAX_HOLD_PAYLOAD_BYTES = 2e4;
function jsonBytes(text) {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    bytes += code <= 127 ? 1 : code <= 2047 ? 2 : code <= 65535 ? 3 : 4;
  }
  return bytes;
}
function validatePublicHold(value) {
  if (!value || typeof value !== "object") throw new Error("Invalid public hold");
  const r = value;
  if (typeof r.holdId !== "string" || !r.holdId || !HOLD_KINDS.includes(r.kind) || !["HELD", "SETTLED"].includes(r.status) || r.ownerAccountId !== void 0 && (typeof r.ownerAccountId !== "string" || !r.ownerAccountId)) throw new Error("Invalid public hold identity");
  checkedCoins(r.coins, "public hold coins");
  checkedCoins(r.revision, "public hold revision");
  checkedCoins(r.createdAt, "public hold timestamp");
  if (r.status === "SETTLED" && r.coins !== 0) throw new Error("Settled public hold still contains coins");
  if (r.operationId !== void 0 && (typeof r.operationId !== "string" || !r.operationId)) throw new Error("Invalid hold operation binding");
  if (r.kind === "SERVICE_STATE" && r.coins !== 0) throw new Error("Service metadata cannot hide currency");
  if (r.payload !== void 0) {
    if (typeof r.payload !== "string" || jsonBytes(r.payload) > MAX_HOLD_PAYLOAD_BYTES) throw new Error("Public hold payload exceeds limit");
    const p = JSON.parse(r.payload);
    if (!p || typeof p !== "object" || Array.isArray(p) || Object.keys(p).sort().join(",") !== "data,version" || p.version !== 1 || !p.data || typeof p.data !== "object") throw new Error("Invalid public hold payload");
  }
  return {
    holdId: r.holdId,
    kind: r.kind,
    ownerAccountId: r.ownerAccountId,
    operationId: r.operationId,
    coins: r.coins,
    status: r.status,
    revision: r.revision,
    createdAt: r.createdAt,
    ...r.payload !== void 0 ? { payload: r.payload } : {}
  };
}

// server-addons/economy/src/core/crown_notice_records.ts
function saveCrownNotice(holds, notice) {
  const key2 = `notice:${notice.id}`;
  if (holds.has(key2) || holds.size >= 8192 || holds.rewardNotices.size >= 1024) return;
  holds.set(key2, validatePublicHold({
    holdId: key2,
    kind: "SERVICE_STATE",
    status: "HELD",
    coins: 0,
    createdAt: notice.timestamp,
    revision: 1,
    payload: JSON.stringify({ version: 1, data: notice })
  }));
}
function saveCrownOutbidNotice(holds, auction, previousAccount, previousBid, refunded, now2) {
  saveCrownNotice(holds, {
    id: `crown_outbid:${auction.id}:${auction.revision}`,
    kind: "CROWN_OUTBID",
    timestamp: now2,
    accountId: previousAccount,
    amount: previousBid,
    paidCoins: refunded,
    pendingCoins: previousBid - refunded,
    crown: { auctionId: auction.id, day: auction.day, previousBidCoins: previousBid, newHighBidCoins: auction.currentBid, closesAtMs: auction.endEpochMs }
  });
}
function saveCrownSettlementNotice(holds, auction, now2) {
  saveCrownNotice(holds, {
    id: `crown_settled:${auction.id}`,
    kind: "CROWN_SETTLED",
    timestamp: now2,
    accountId: auction.highBidderAccountId ?? void 0,
    amount: auction.currentBid,
    paidCoins: 0,
    pendingCoins: 0,
    crown: { auctionId: auction.id, day: auction.day, previousBidCoins: 0, newHighBidCoins: auction.currentBid, closesAtMs: auction.endEpochMs }
  });
}

// server-addons/economy/src/core/lottery_schedule.ts
var LOTTERY_MIN_SUPPORTED_YEAR = 2020;
var LOTTERY_MAX_SUPPORTED_YEAR = 2099;
var LOTTERY_MIN_SUPPORTED_EPOCH_MS = 15778584e5;
var LOTTERY_MAX_SUPPORTED_EPOCH_MS = 4102466399999;
var LOTTERY_TARGET_DRAW_HOUR = 22;
var LOTTERY_TARGET_DRAW_MINUTE = 0;
var CST_OFFSET_MINUTES = -360;
var CDT_OFFSET_MINUTES = -300;
var CST_OFFSET_MS = CST_OFFSET_MINUTES * 6e4;
var CDT_OFFSET_MS = CDT_OFFSET_MINUTES * 6e4;
var LotteryScheduleError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "LotteryScheduleError";
  }
};
var LotteryScheduleHorizonError = class extends LotteryScheduleError {
  constructor(message) {
    super(message);
    this.name = "LotteryScheduleHorizonError";
  }
};
function isValidEpoch(epochMs) {
  return Number.isSafeInteger(epochMs) && epochMs >= LOTTERY_MIN_SUPPORTED_EPOCH_MS && epochMs <= LOTTERY_MAX_SUPPORTED_EPOCH_MS;
}
function assertValidEpoch(epochMs, context = "epochMs") {
  if (!Number.isSafeInteger(epochMs)) {
    throw new LotteryScheduleError(`${context} must be a safe integer: ${epochMs}`);
  }
  if (epochMs < LOTTERY_MIN_SUPPORTED_EPOCH_MS || epochMs > LOTTERY_MAX_SUPPORTED_EPOCH_MS) {
    throw new LotteryScheduleHorizonError(
      `${context} ${epochMs} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_EPOCH_MS}, ${LOTTERY_MAX_SUPPORTED_EPOCH_MS}] (years 2020-2099)`
    );
  }
}
var DATE_KEY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
function parseDateKey(dateKey) {
  if (typeof dateKey !== "string") {
    throw new LotteryScheduleError(`dateKey must be a string: ${String(dateKey)}`);
  }
  const match = DATE_KEY_REGEX.exec(dateKey);
  if (!match) {
    throw new LotteryScheduleError(`Invalid dateKey format (expected YYYY-MM-DD): "${dateKey}"`);
  }
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (year < LOTTERY_MIN_SUPPORTED_YEAR || year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Year ${year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  if (month < 1 || month > 12) {
    throw new LotteryScheduleError(`Invalid month ${month} in dateKey "${dateKey}"`);
  }
  const maxDays = getDaysInMonth(year, month);
  if (day < 1 || day > maxDays) {
    throw new LotteryScheduleError(`Invalid day ${day} for month ${month} (max ${maxDays}) in dateKey "${dateKey}"`);
  }
  return { year, month, day };
}
function formatDateKey(year, month, day) {
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function isLeapYear(year) {
  return year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
}
function getDaysInMonth(year, month) {
  switch (month) {
    case 1:
      return 31;
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 3:
      return 31;
    case 4:
      return 30;
    case 5:
      return 31;
    case 6:
      return 30;
    case 7:
      return 31;
    case 8:
      return 31;
    case 9:
      return 30;
    case 10:
      return 31;
    case 11:
      return 30;
    case 12:
      return 31;
    default:
      throw new LotteryScheduleError(`Invalid month: ${month}`);
  }
}
function civilToDays(year, month, day) {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 9;
  } else {
    m -= 3;
  }
  const era = Math.floor(y >= 0 ? y / 400 : (y - 399) / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * m + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
function daysToCivil(days) {
  const z = days + 719468;
  const era = Math.floor(z >= 0 ? z / 146097 : (z - 146096) / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return {
    year: m <= 2 ? y + 1 : y,
    month: m,
    day: d
  };
}
function dayOfWeek(year, month, day) {
  const days = civilToDays(year, month, day);
  return ((days + 4) % 7 + 7) % 7;
}
function getSecondSundayOfMarch(year) {
  const dow = dayOfWeek(year, 3, 1);
  const firstSunday = 1 + (7 - dow) % 7;
  return firstSunday + 7;
}
function getFirstSundayOfNovember(year) {
  const dow = dayOfWeek(year, 11, 1);
  return 1 + (7 - dow) % 7;
}
function getDstTransitionsForYear(year) {
  if (year < LOTTERY_MIN_SUPPORTED_YEAR || year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Year ${year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  const springDay = getSecondSundayOfMarch(year);
  const springStartUtcMs = civilToDays(year, 3, springDay) * 864e5 + 8 * 36e5;
  const fallDay = getFirstSundayOfNovember(year);
  const fallEndUtcMs = civilToDays(year, 11, fallDay) * 864e5 + 7 * 36e5;
  return { springStartUtcMs, fallEndUtcMs };
}
function isChicagoDst(epochMs) {
  assertValidEpoch(epochMs, "epochMs");
  const approxDays = Math.floor(epochMs / 864e5);
  const approxYear = daysToCivil(approxDays).year;
  const year = Math.max(LOTTERY_MIN_SUPPORTED_YEAR, Math.min(LOTTERY_MAX_SUPPORTED_YEAR, approxYear));
  const { springStartUtcMs, fallEndUtcMs } = getDstTransitionsForYear(year);
  return epochMs >= springStartUtcMs && epochMs < fallEndUtcMs;
}
function utcEpochToChicagoCivil(epochMs) {
  assertValidEpoch(epochMs, "epochMs");
  const isDst = isChicagoDst(epochMs);
  const offsetMinutes = isDst ? CDT_OFFSET_MINUTES : CST_OFFSET_MINUTES;
  const offsetMs = offsetMinutes * 6e4;
  const localEpochMs = epochMs + offsetMs;
  const localDays = Math.floor(localEpochMs / 864e5);
  let msOfDay = localEpochMs - localDays * 864e5;
  if (msOfDay < 0) msOfDay += 864e5;
  const hour = Math.floor(msOfDay / 36e5);
  const remHour = msOfDay % 36e5;
  const minute = Math.floor(remHour / 6e4);
  const remMin = remHour % 6e4;
  const second = Math.floor(remMin / 1e3);
  const millisecond = remMin % 1e3;
  const civil = daysToCivil(localDays);
  const dateKey = formatDateKey(civil.year, civil.month, civil.day);
  const pad2 = (n) => String(n).padStart(2, "0");
  const pad3 = (n) => String(n).padStart(3, "0");
  const timeString = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
  const tzOffsetSuffix = isDst ? "-05:00" : "-06:00";
  const isoString = `${dateKey}T${timeString}.${pad3(millisecond)}${tzOffsetSuffix}`;
  return {
    year: civil.year,
    month: civil.month,
    day: civil.day,
    hour,
    minute,
    second,
    millisecond,
    isDst,
    offsetMinutes,
    dateKey,
    timeString,
    isoString
  };
}
function chicagoCivilToUtcEpoch(year, month, day, hour, minute, second = 0, millisecond = 0, preferDst = true) {
  if (year < LOTTERY_MIN_SUPPORTED_YEAR || year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Year ${year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  if (month < 1 || month > 12) {
    throw new LotteryScheduleError(`Invalid month: ${month}`);
  }
  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new LotteryScheduleError(`Invalid day ${day} for month ${month}`);
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59 || millisecond < 0 || millisecond > 999) {
    throw new LotteryScheduleError(`Invalid time components: ${hour}:${minute}:${second}.${millisecond}`);
  }
  const baseLocalMs = civilToDays(year, month, day) * 864e5 + hour * 36e5 + minute * 6e4 + second * 1e3 + millisecond;
  const candidateCdtUtc = baseLocalMs - CDT_OFFSET_MS;
  const candidateCstUtc = baseLocalMs - CST_OFFSET_MS;
  const cdtValid = isValidEpoch(candidateCdtUtc) && isChicagoDst(candidateCdtUtc);
  const cstValid = isValidEpoch(candidateCstUtc) && !isChicagoDst(candidateCstUtc);
  if (cdtValid && !cstValid) {
    return { epochMs: candidateCdtUtc, isDst: true, offsetMinutes: CDT_OFFSET_MINUTES };
  }
  if (!cdtValid && cstValid) {
    return { epochMs: candidateCstUtc, isDst: false, offsetMinutes: CST_OFFSET_MINUTES };
  }
  if (cdtValid && cstValid) {
    return preferDst ? { epochMs: candidateCdtUtc, isDst: true, offsetMinutes: CDT_OFFSET_MINUTES } : { epochMs: candidateCstUtc, isDst: false, offsetMinutes: CST_OFFSET_MINUTES };
  }
  throw new LotteryScheduleError(
    `Civil time ${year}-${month}-${day} ${hour}:${minute}:${second} does not exist in America/Chicago due to DST spring forward.`
  );
}
function shiftDateKey(dateKey, dayDelta) {
  const { year, month, day } = parseDateKey(dateKey);
  const days = civilToDays(year, month, day) + dayDelta;
  const civil = daysToCivil(days);
  if (civil.year < LOTTERY_MIN_SUPPORTED_YEAR || civil.year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Shifted date ${civil.year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  return formatDateKey(civil.year, civil.month, civil.day);
}

// server-addons/economy/src/core/bounty_engine.ts
var VALID_PLAYER_CONTRIBUTION_AMOUNTS = Object.freeze([10, 20, 30, 40, 50]);
var CANCELLATION_LOCK_DURATION_MS = 4 * 60 * 60 * 1e3;

// server-addons/economy/src/core/competitive_policy.ts
var CURRENT_COMPETITIVE_TERMS = 3;
var LEGACY = Object.freeze({ version: 1, reserveCoins: 250, civicHunterCoins: 50, civicSurvivalCoins: 50, survivalTopUpCoins: 0, ascensionCoins: 200 });
var COMPETITIVE = Object.freeze({ version: 2, reserveCoins: 150, civicHunterCoins: 25, civicSurvivalCoins: 50, survivalTopUpCoins: 25, ascensionCoins: 100 });
var FUNDED_COMPETITIVE = Object.freeze({
  ...COMPETITIVE,
  version: CURRENT_COMPETITIVE_TERMS,
  ascensionCoins: 200,
  reserveCoins: 200 + COMPETITIVE.civicHunterCoins + COMPETITIVE.survivalTopUpCoins
});
var at = (key2, hour, minute) => {
  const d = parseDateKey(key2);
  return chicagoCivilToUtcEpoch(d.year, d.month, d.day, hour, minute).epochMs;
};
function competitionWeek(now2) {
  const civil = utcEpochToChicagoCivil(now2), day = new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).getUTCDay(), weekKey = shiftDateKey(civil.dateKey, -day);
  const startAt = at(weekKey, 0, 0), cutoffAt = at(shiftDateKey(weekKey, 6), 22, 0), nextStartAt = at(shiftDateKey(weekKey, 7), 0, 0);
  return { weekKey, startAt, cutoffAt, nextStartAt, open: now2 >= startAt && now2 < cutoffAt };
}

// server-addons/economy/src/core/treasury_policy.ts
var STAFF_RESERVE_CONFIG = "royal:staff_reserve_config";
var STARTING_TREASURY_DIAMONDS = 1280;
var STARTING_TREASURY_COINS = STARTING_TREASURY_DIAMONDS * 10;
var TREASURY_ALERT_INTERVAL_MS = 30 * 60 * 1e3;
var STAFF_REFILL_TRIGGER_COINS = 3e3;
var STAFF_REFILL_TARGET_COINS = 5e3;
var STAFF_REFILL_MAX_DIAMONDS = 500;
function staffRefillPlan(freeCoins, verifiedStock, continuing = false) {
  if (!Number.isSafeInteger(freeCoins) || freeCoins < 0 || !Number.isSafeInteger(verifiedStock) || verifiedStock < 0 || typeof continuing !== "boolean") throw Error("Invalid staff reserve snapshot");
  if (freeCoins >= STAFF_REFILL_TARGET_COINS || !continuing && freeCoins >= STAFF_REFILL_TRIGGER_COINS) return { diamonds: 0, neededDiamonds: 0, shortage: false, complete: true };
  const neededDiamonds = Math.min(STAFF_REFILL_MAX_DIAMONDS, Math.ceil((STAFF_REFILL_TARGET_COINS - freeCoins) / 10));
  return { diamonds: Math.min(neededDiamonds, verifiedStock), neededDiamonds, shortage: verifiedStock < neededDiamonds, complete: false };
}

// server-addons/economy/src/core/auction_bid_evidence.ts
var key = (auctionId, accountId) => `crown-bidder:${auctionId}:${accountId}`;
function read(record) {
  validatePublicHold(record);
  const value = JSON.parse(record.payload ?? "{}").data;
  if (record.kind !== "SERVICE_STATE" || record.coins !== 0 || !value || value.kind !== "CROWN_BIDDER" || typeof value.auctionId !== "string" || !value.auctionId || typeof value.accountId !== "string" || !value.accountId || record.holdId !== key(value.auctionId, value.accountId) || record.ownerAccountId !== value.accountId || !Number.isSafeInteger(value.acceptedCount) || value.acceptedCount < 1 || !Number.isSafeInteger(value.highest) || value.highest < 10 || !Array.isArray(value.recent) || !value.recent.length || value.recent.length > 16 || value.recent.length > value.acceptedCount || value.recent.some((bid, i) => ![bid.amount, bid.at, bid.revision].every(Number.isSafeInteger) || bid.amount < 10 || bid.at < 0 || bid.revision < 2 || i > 0 && (bid.amount <= value.recent[i - 1].amount || bid.revision <= value.recent[i - 1].revision)) || value.recent.at(-1).amount !== value.highest) throw Error("Accepted auction bidder evidence is corrupt");
  return value;
}
function prepareAcceptedCrownBid(records, auctionId, accountId, amount, revision, now2) {
  const id = key(auctionId, accountId), previous = records.get(id), old = previous ? read(previous) : void 0;
  if (!previous && records.size >= 8191) throw Error("Financial service capacity reached; auction history needs operator review before further bids");
  const data = { kind: "CROWN_BIDDER", auctionId, accountId, highest: amount, acceptedCount: (old?.acceptedCount ?? 0) + 1, recent: [...old?.recent ?? [], { amount, at: now2, revision }].slice(-16) };
  const proposed = validatePublicHold({ holdId: id, kind: "SERVICE_STATE", ownerAccountId: accountId, coins: 0, status: "HELD", revision: (previous?.revision ?? 0) + 1, createdAt: previous?.createdAt ?? now2, payload: JSON.stringify({ version: 1, data }) });
  read(proposed);
  return proposed;
}

// server-addons/economy/src/core/market_listing.ts
var MAX_PACK_COMPONENTS = 6;
var MAX_CHECKOUT_COPIES = 16;
var MAX_QUANTITY_OFFERS = 3;
var integer = (value, min, max, label) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw Error(`Invalid ${label}`);
};
var clone = (value) => JSON.parse(JSON.stringify(value));
function total(base, copies, offers) {
  let result = base * copies;
  for (const offer of offers) if (copies >= offer.minimumCopies) result = Math.min(result, Math.ceil(offer.totalCoins * copies / offer.minimumCopies));
  return result;
}
function validateQuantityOffers(base, offers) {
  integer(base, 1, 9999, "whole-listing price");
  if (!Array.isArray(offers) || offers.length > MAX_QUANTITY_OFFERS) throw Error("At most three quantity offers are allowed");
  const seen = /* @__PURE__ */ new Set();
  let previousQuantity = 1, previousTotal = base;
  for (const offer of offers) {
    if (!offer || typeof offer !== "object") throw Error("Invalid quantity offer");
    integer(offer.minimumCopies, 2, MAX_CHECKOUT_COPIES, "offer quantity");
    integer(offer.totalCoins, 1, 9999 * MAX_CHECKOUT_COPIES, "offer total");
    if (seen.has(offer.minimumCopies) || offer.minimumCopies <= previousQuantity || offer.totalCoins < previousTotal || offer.totalCoins * previousQuantity >= previousTotal * offer.minimumCopies || offer.totalCoins >= base * offer.minimumCopies) throw Error("Offers must have increasing quantities and totals below the base price");
    seen.add(offer.minimumCopies);
    previousQuantity = offer.minimumCopies;
    previousTotal = offer.totalCoins;
  }
  let previous = 0;
  for (let quantity = 1; quantity <= MAX_CHECKOUT_COPIES; quantity++) {
    const current = total(base, quantity, offers);
    if (current < previous) throw Error("A larger checkout cannot cost less than a smaller checkout");
    previous = current;
  }
}
function validateListingCatalog(catalog, base) {
  if (!catalog || catalog.version !== 1 || catalog.kind !== void 0 && !["PACK", "LOT"].includes(catalog.kind) || typeof catalog.name !== "string" || !catalog.name.trim() || Array.from(catalog.name).length > 48 || /[\x00-\x1f\x7f§]/.test(catalog.name)) throw Error("Choose a listing name of at most48plain characters");
  if (!Array.isArray(catalog.components) || catalog.components.length < 1 || catalog.components.length > MAX_PACK_COMPONENTS) throw Error("A listing requires one to six exact components");
  for (const component of catalog.components) {
    if (!component || typeof component.identity !== "string" || !component.identity || component.identity.length > 12e3 || !component.preview || typeof component.preview.typeId !== "string" || !component.preview.typeId) throw Error("Exact component identity is unavailable");
    integer(component.nativeMaxStack, 1, 255, "native maximum stack");
    integer(component.quantity, 1, component.nativeMaxStack, "component quantity");
    if (component.preview.amount !== component.quantity) throw Error("Component preview quantity changed");
  }
  if (!Array.isArray(catalog.stock) || catalog.stock.length > MAX_CHECKOUT_COPIES) throw Error("A listing holds at most16complete copies");
  const copyIds = /* @__PURE__ */ new Set(), addresses = /* @__PURE__ */ new Set();
  for (const copy of catalog.stock) {
    if (!copy || typeof copy.copyId !== "string" || !copy.copyId || copy.copyId.length > 128 || copyIds.has(copy.copyId) || !Array.isArray(copy.escrowSlotKeys) || copy.escrowSlotKeys.length !== catalog.components.length) throw Error("Every stock copy needs one distinct custody address per component");
    copyIds.add(copy.copyId);
    for (const key2 of copy.escrowSlotKeys) {
      if (typeof key2 !== "string" || !key2.startsWith("esc_") || key2.length > 256 || addresses.has(key2)) throw Error("Sale stock cannot share custody addresses or use display samples");
      addresses.add(key2);
    }
  }
  validateQuantityOffers(base, catalog.offers);
}
function normalizeListing(lot, catalog) {
  if (catalog) {
    validateListingCatalog(catalog, lot.priceCoins);
    return clone(catalog);
  }
  return { version: 1, name: lot.itemPreview.nameTag || lot.itemPreview.typeId, components: [{ quantity: lot.count, nativeMaxStack: lot.count, identity: "legacy-native-slot", preview: { ...clone(lot.itemPreview), amount: lot.count } }], stock: lot.status === "ACTIVE" ? [{ copyId: lot.lotId, escrowSlotKeys: [lot.escrowSlotKey] }] : [], offers: [] };
}
function quoteListing(lot, copies, catalog) {
  integer(copies, 1, MAX_CHECKOUT_COPIES, "checkout quantity");
  if (lot.status !== "ACTIVE") throw Error("This listing is no longer available");
  const listing = normalizeListing(lot, catalog);
  if (listing.stock.length < copies) throw Error("Not enough complete listing copies remain");
  const priceCoins = lot.priceCoins * copies;
  return {
    lotId: lot.lotId,
    revision: lot.revision,
    copies,
    priceCoins,
    baseCoins: priceCoins,
    savingCoins: 0,
    components: listing.components.map((c) => ({ quantity: c.quantity * copies, identity: c.identity, preview: { ...clone(c.preview), amount: c.quantity * copies } })),
    stock: clone(listing.stock.slice(0, copies))
  };
}

// server-addons/economy/src/core/market_recovery.ts
var clone2 = (value) => JSON.parse(JSON.stringify(value));
function validateRecoveryCargo(cargo) {
  if (!cargo || cargo.version !== 1) throw Error("Unsupported composite recovery");
  validateListingCatalog({ version: 1, name: cargo.name, components: cargo.components, stock: [], offers: [] }, 1);
  if (!Array.isArray(cargo.pieces) || cargo.pieces.length < 1 || cargo.pieces.length > 96) throw Error("Composite recovery requires one to 96 actual stock pieces");
  const keys = /* @__PURE__ */ new Set();
  for (const piece of cargo.pieces) {
    if (!piece || typeof piece.copyId !== "string" || !piece.copyId || piece.copyId.length > 128 || !Number.isSafeInteger(piece.component) || piece.component < 0 || piece.component >= cargo.components.length || typeof piece.escrowSlotKey !== "string" || !piece.escrowSlotKey.startsWith("esc_") || piece.escrowSlotKey.length > 256 || keys.has(piece.escrowSlotKey)) throw Error("Composite recovery custody identity changed");
    keys.add(piece.escrowSlotKey);
    if (piece.count !== cargo.components[piece.component].quantity || !Number.isSafeInteger(piece.delivered) || piece.delivered < 0 || piece.delivered > piece.count || !["PENDING", "INTENT", "CLAIMED", "BLOCKED"].includes(piece.phase) || piece.phase === "CLAIMED" !== (piece.delivered === piece.count)) throw Error("Composite recovery quantity evidence changed");
  }
}
function cargoFromListing(catalog) {
  const cargo = { version: 1, name: catalog.name, components: clone2(catalog.components), pieces: catalog.stock.flatMap((copy) => copy.escrowSlotKeys.map((escrowSlotKey, component) => ({ copyId: copy.copyId, component, escrowSlotKey, count: catalog.components[component].quantity, delivered: 0, phase: "PENDING" }))) };
  validateRecoveryCargo(cargo);
  return cargo;
}
function cargoRemaining(cargo) {
  validateRecoveryCargo(cargo);
  return cargo.pieces.reduce((sum, piece) => sum + piece.count - piece.delivered, 0);
}
function cargoClaimable(cargo) {
  validateRecoveryCargo(cargo);
  return cargo.pieces.some((piece) => piece.phase === "PENDING");
}

// server-addons/economy/src/core/auction_calendar.ts
var item = (id, amount = 1, enchantments) => ({ typeId: `minecraft:${id}`, amount, ...enchantments ? { enchantments } : {} });
var CROWN_LOTS = Object.freeze([
  { day: 1, name: "Diamond Pickaxe", delivery: "ITEMS", items: [item("diamond_pickaxe", 1, { efficiency: 4, unbreaking: 3 })] },
  { day: 2, name: "Master Angler\u2019s Rod", delivery: "ITEMS", items: [item("fishing_rod", 1, { luck_of_the_sea: 3, lure: 3, unbreaking: 3, mending: 1 })] },
  { day: 3, name: "The Equestrian Pack", delivery: "ITEMS", items: [item("diamond_horse_armor"), item("saddle")] },
  { day: 4, name: "Private Vault", delivery: "ITEMS", items: [item("ender_chest", 2)] },
  { day: 5, name: "Sniper Bow", delivery: "ITEMS", items: [item("bow", 1, { power: 4, flame: 1, infinity: 1, unbreaking: 3 })] },
  { day: 6, name: "Enchanting Bundle", delivery: "BUNDLE", items: [item("bookshelf", 15), item("enchanting_table"), item("lapis_lazuli", 48)] },
  { day: 7, name: "Netherite Ingot", delivery: "ITEMS", items: [item("netherite_ingot")] },
  { day: 8, name: "Gold Reserve", delivery: "ITEMS", items: [item("gold_block", 8)] },
  { day: 9, name: "Fortune III Book", delivery: "ITEMS", items: [item("enchanted_book", 1, { fortune: 3 })] },
  { day: 10, name: "Feather Falling Boots", delivery: "ITEMS", items: [item("diamond_boots", 1, { feather_falling: 4, unbreaking: 3 })] },
  { day: 11, name: "Alchemist\u2019s Bundle", delivery: "BUNDLE", items: [item("brewing_stand"), item("blaze_powder", 8), item("nether_wart", 8), item("fermented_spider_eye", 8), item("gunpowder", 8), item("glass_bottle", 16)] },
  { day: 12, name: "Ender Cache", delivery: "ITEMS", items: [item("ender_pearl", 16), item("ender_pearl", 16)] },
  { day: 13, name: "Totem of Undying", delivery: "ITEMS", items: [item("totem_of_undying")] },
  { day: 14, name: "Curing Pack", delivery: "ITEMS", items: [item("golden_apple", 2), { typeId: "minecraft:splash_potion", amount: 1, potion: "weakness" }, { typeId: "minecraft:splash_potion", amount: 1, potion: "weakness" }] },
  { day: 15, name: "Automation Bundle", delivery: "BUNDLE", items: [item("hopper", 8), item("observer", 8), item("sticky_piston", 8), item("repeater", 8), item("comparator", 8), item("redstone_block", 8)] },
  { day: 16, name: "Silk Touch Book", delivery: "ITEMS", items: [item("enchanted_book", 1, { silk_touch: 1 })] },
  { day: 17, name: "Tidal Striker", delivery: "ITEMS", items: [item("trident", 1, { impaling: 4, loyalty: 3, unbreaking: 3 })] },
  { day: 18, name: "Loyal Guardian Pack", delivery: "ITEMS", items: [item("wolf_armor"), item("armadillo_scute", 32)] },
  { day: 19, name: "Mending Book", delivery: "ITEMS", items: [item("enchanted_book", 1, { mending: 1 })] },
  { day: 20, name: "Nether Highway", delivery: "ITEMS", items: [item("blue_ice", 64)] },
  { day: 21, name: "Deep Diver\u2019s Helmet", delivery: "ITEMS", items: [item("diamond_helmet", 1, { respiration: 3, aqua_affinity: 1, unbreaking: 3 })] },
  { day: 22, name: "Experience Reserve", delivery: "ITEMS", items: [item("experience_bottle", 64)] },
  { day: 23, name: "Enchanted Golden Apple", delivery: "ITEMS", items: [item("enchanted_golden_apple")] },
  { day: 24, name: "Champion\u2019s Blade", delivery: "ITEMS", items: [item("diamond_sword", 1, { sharpness: 5, looting: 3, unbreaking: 3, mending: 1 })] }
]);
function crownAuctionWindow(firstDate, day, timingPolicyVersion = 2) {
  if (!Number.isInteger(day) || day < 1 || day > 24) throw new Error("Auction day outside 24-day calendar");
  if (timingPolicyVersion !== 2 && timingPolicyVersion !== 3) throw Error("Unknown Crown auction timing policy");
  const date = parseDateKey(shiftDateKey(firstDate, day - 1));
  return {
    startEpochMs: chicagoCivilToUtcEpoch(date.year, date.month, date.day, 0, 0).epochMs,
    endEpochMs: chicagoCivilToUtcEpoch(date.year, date.month, date.day, timingPolicyVersion === 3 ? 22 : 21, timingPolicyVersion === 3 ? 0 : 30).epochMs,
    settlementEpochMs: chicagoCivilToUtcEpoch(date.year, date.month, date.day, 22, 0).epochMs
  };
}
function crownDayAt(firstDate, now2) {
  const key2 = utcEpochToChicagoCivil(now2).dateKey;
  for (let day = 1; day <= 24; day++) if (shiftDateKey(firstDate, day - 1) === key2) return day;
  return null;
}
function crownMinimumBid(current) {
  if (!Number.isSafeInteger(current) || current < 0) throw new Error("Invalid current auction bid");
  const result = current === 0 ? 10 : current + Math.max(2, Math.ceil(current / 20));
  if (!Number.isSafeInteger(result)) throw new Error("Auction bid overflow");
  return result;
}
function validateAuctionCalendar(value) {
  if (!value || typeof value !== "object") throw new Error("Invalid auction calendar");
  const c = value;
  if (typeof c.calendarId !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(c.calendarId) || typeof c.configuredBy !== "string" || !c.configuredBy || !Number.isSafeInteger(c.configuredAt) || c.configuredAt < 0) throw new Error("Invalid auction calendar identity");
  parseDateKey(c.firstChicagoDate);
  crownAuctionWindow(c.firstChicagoDate, 24);
  return { ...c };
}
function validateCrownRecord(value) {
  if (!value || typeof value !== "object") throw new Error("Invalid crown record");
  const r = value;
  if (typeof r.id !== "string" || !r.id || !Number.isSafeInteger(r.day) || r.day < 1 || r.day > 24) throw new Error("Invalid crown record identity");
  if (r.recordType === "AUCTION") {
    const a = value;
    for (const n of [a.startEpochMs, a.scheduledEndEpochMs, a.endEpochMs, a.extensionsCount, a.revision, a.currentBid]) if (!Number.isSafeInteger(n) || n < 0) throw new Error("Invalid auction integer");
    if (a.startEpochMs >= a.scheduledEndEpochMs || a.endEpochMs < a.scheduledEndEpochMs || a.endEpochMs > a.scheduledEndEpochMs + 9e5 || a.extensionsCount > 5 || a.endEpochMs !== a.scheduledEndEpochMs + a.extensionsCount * 18e4 || !["OPEN", "SETTLED", "NO_BIDS"].includes(a.status) || typeof a.calendarId !== "string" || !a.calendarId || a.currentBid === 0 !== (a.highBidderAccountId === null) || a.highBidderAccountId !== null && (typeof a.highBidderAccountId !== "string" || !a.highBidderAccountId)) throw new Error("Invalid auction state");
    if (a.status !== "OPEN" && (!Number.isSafeInteger(a.settledAt) || a.settledAt < a.endEpochMs)) throw new Error("Invalid auction settlement time");
    if (a.timingPolicyVersion !== void 0) {
      const date = utcEpochToChicagoCivil(a.startEpochMs);
      if (![2, 3].includes(a.timingPolicyVersion) || a.extensionsCount !== 0 || a.endEpochMs !== a.scheduledEndEpochMs || a.endEpochMs !== chicagoCivilToUtcEpoch(date.year, date.month, date.day, a.timingPolicyVersion === 3 ? 22 : 21, a.timingPolicyVersion === 3 ? 0 : 30).epochMs || a.settlementEpochMs !== chicagoCivilToUtcEpoch(date.year, date.month, date.day, 22, 0).epochMs || a.status !== "OPEN" && a.settledAt < a.settlementEpochMs) throw new Error("Invalid hard-close auction timing");
    }
    return { ...a };
  }
  if (r.recordType === "AUCTION_CLAIM") {
    const c = value;
    if (typeof c.auctionId !== "string" || !c.auctionId || typeof c.winnerAccountId !== "string" || !c.winnerAccountId || !Number.isSafeInteger(c.winningBidAmount) || c.winningBidAmount < 10 || !Number.isSafeInteger(c.settledAt) || c.settledAt < 0 || !["PENDING", "DELIVERY_INTENT", "CLAIMED", "BLOCKED"].includes(c.status)) throw new Error("Invalid auction claim");
    if (c.status !== "PENDING" && (typeof c.operationId !== "string" || !c.operationId)) throw new Error("Auction claim missing operation evidence");
    if (c.catalogVersion !== void 0 && (c.catalogVersion !== 1 || typeof c.rewardSpec !== "string" || c.rewardSpec.length > 5e3)) throw new Error("Invalid claim catalog binding");
    if (c.status === "CLAIMED" && (!Number.isSafeInteger(c.claimedAt) || c.claimedAt < c.settledAt)) throw new Error("Invalid auction claim time");
    return { ...c };
  }
  throw new Error("Unknown Crown record type");
}

// server-addons/economy/src/core/public_holds.ts
var ARENA_PENDING_RESULT = "arena:pending_result:";
var PublicHolds = class extends Map {
  rewardNotices = /* @__PURE__ */ new Set();
  arenaPendingResults = /* @__PURE__ */ new Set();
  arenaStakeMatches = /* @__PURE__ */ new Set();
  arenaSpawnCleanups = /* @__PURE__ */ new Set();
  arenaPracticeReturns = /* @__PURE__ */ new Set();
  constructor(entries = []) {
    super();
    for (const [key2, hold] of entries) this.set(key2, hold);
  }
  set(key2, hold) {
    if (key2.startsWith("notice:")) this.rewardNotices.add(key2);
    if (key2.startsWith("arena:")) {
      if (key2.startsWith(ARENA_PENDING_RESULT)) this.arenaPendingResults.add(key2);
      else if (key2.startsWith("arena:spawn_cleanup:")) this.arenaSpawnCleanups.add(key2);
      else if (key2.startsWith("arena:practice_return:")) this.arenaPracticeReturns.add(key2);
      else if (key2.startsWith("arena:match:")) {
        if (hold.kind === "ARENA_ESCROW" && hold.status === "HELD" && hold.coins > 0) this.arenaStakeMatches.add(key2);
        else this.arenaStakeMatches.delete(key2);
      }
    }
    return super.set(key2, hold);
  }
  delete(key2) {
    if (key2.startsWith("notice:")) this.rewardNotices.delete(key2);
    if (key2.startsWith("arena:")) {
      this.arenaPendingResults.delete(key2);
      this.arenaStakeMatches.delete(key2);
      this.arenaSpawnCleanups.delete(key2);
      this.arenaPracticeReturns.delete(key2);
    }
    return super.delete(key2);
  }
  clear() {
    this.rewardNotices.clear();
    this.arenaPendingResults.clear();
    this.arenaStakeMatches.clear();
    this.arenaSpawnCleanups.clear();
    this.arenaPracticeReturns.clear();
    super.clear();
  }
};

// server-addons/economy/src/core/ledger.ts
function totalWealth(account) {
  return account.coins + account.pendingCoins;
}
function compareWealth(a, b) {
  return totalWealth(b) - totalWealth(a) || (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0);
}
var Ledger = class {
  constructor(config) {
    this.config = config;
  }
  accounts = /* @__PURE__ */ new Map();
  stalls = /* @__PURE__ */ new Map();
  lots = /* @__PURE__ */ new Map();
  recoveries = /* @__PURE__ */ new Map();
  operations = [];
  reserveDiamonds = 0;
  monetary = emptyMonetaryState();
  publicHolds = new PublicHolds();
  auctionCalendar = null;
  auctions = /* @__PURE__ */ new Map();
  auctionClaims = /* @__PURE__ */ new Map();
  generation = 0;
  bankCommission = null;
  corrupted = false;
  corruptionReason;
  loadFromParsed(data) {
    this.generation = data.generation;
    this.reserveDiamonds = data.reserveDiamonds;
    this.bankCommission = data.bankCommission;
    this.monetary = validateMonetaryState(data.monetary ?? emptyMonetaryState());
    this.publicHolds.clear();
    for (const record of data.publicHolds ?? []) {
      const hold = validatePublicHold(record);
      if (this.publicHolds.has(hold.holdId)) throw new Error("Duplicate public hold identity");
      this.publicHolds.set(hold.holdId, hold);
    }
    this.auctionCalendar = data.auctionCalendar ? validateAuctionCalendar(data.auctionCalendar) : null;
    this.auctions.clear();
    this.auctionClaims.clear();
    for (const raw of [...data.auctions ?? [], ...data.auctionClaims ?? []]) {
      const record = validateCrownRecord(raw);
      if (this.auctions.has(record.id) || this.auctionClaims.has(record.id)) throw new Error("Duplicate auction record");
      if (record.recordType === "AUCTION") this.auctions.set(record.id, record);
      else this.auctionClaims.set(record.id, record);
    }
    this.accounts.clear();
    for (const acc of data.accounts) {
      this.accounts.set(acc.accountId, acc);
    }
    this.stalls.clear();
    for (const stall of data.stalls) {
      this.stalls.set(stall.stallId, stall);
    }
    this.lots.clear();
    for (const lot of data.lots) {
      this.lots.set(lot.lotId, lot);
    }
    this.recoveries.clear();
    for (const rec of data.recoveries) {
      this.recoveries.set(rec.recoveryId, rec);
    }
    this.operations = [...data.operations];
    this.pruneOperations();
    this.corrupted = false;
    delete this.corruptionReason;
  }
  markCorrupted(reason) {
    this.corrupted = true;
    this.corruptionReason = reason;
  }
  calculateTotalCoins() {
    let total2 = 0;
    for (const acc of this.accounts.values()) {
      total2 += totalWealth(acc);
    }
    return total2;
  }
  checkInvariant() {
    const totalCoins = this.calculateTotalCoins();
    const expectedReserveCoins = this.reserveDiamonds * this.config.diamondToCoinRate;
    const monetary = validateMonetaryState(this.monetary);
    const obligations = checkedCoinSum(Object.values(monetary), "all monetary obligations");
    const actualPublicHeld = checkedCoinSum(Array.from(this.publicHolds.values(), (hold) => {
      const valid = validatePublicHold(hold);
      return valid.status === "HELD" ? valid.coins : 0;
    }), "public held coins");
    const totalLiabilities = checkedCoinSum([totalCoins, obligations], "currency invariant");
    for (const auction of this.auctions.values()) {
      const checked = validateCrownRecord(auction);
      if (checked.recordType !== "AUCTION") throw new Error("Wrong auction record type");
      const held = this.publicHolds.get(`bid:${auction.id}`);
      if (auction.status === "OPEN" && auction.currentBid > 0) {
        if (!held || held.kind !== "AUCTION_ESCROW" || held.ownerAccountId !== auction.highBidderAccountId || held.coins !== auction.currentBid || held.status !== "HELD") {
          throw new Error("Active auction bid does not match its funded hold");
        }
      } else if (held) throw new Error("Closed/unfunded auction still owns bid escrow");
    }
    for (const claim of this.auctionClaims.values()) {
      validateCrownRecord(claim);
      const auction = this.auctions.get(claim.auctionId);
      if (!auction || auction.status !== "SETTLED" || auction.highBidderAccountId !== claim.winnerAccountId || auction.currentBid !== claim.winningBidAmount || auction.day !== claim.day) throw new Error("Auction claim has no matching settlement");
    }
    const diff = totalLiabilities - expectedReserveCoins;
    return {
      holds: Number.isSafeInteger(totalCoins) && Number.isSafeInteger(expectedReserveCoins) && diff === 0 && actualPublicHeld === monetary.publicHeldCoins,
      totalCoins,
      expectedReserveCoins,
      diff
    };
  }
  getLeaderboard(limit = 100) {
    const sorted = Array.from(this.accounts.values()).sort(compareWealth).slice(0, limit);
    let rank = 1;
    return sorted.map((acc, index) => {
      if (index > 0 && totalWealth(acc) !== totalWealth(sorted[index - 1])) rank = index + 1;
      return {
        rank,
        accountId: acc.accountId,
        displayName: acc.displayName,
        coins: totalWealth(acc),
        availableCoins: acc.coins,
        pendingCoins: acc.pendingCoins,
        diamondEquivalent: Math.floor(totalWealth(acc) / this.config.diamondToCoinRate)
      };
    });
  }
  getChatTopAccounts() {
    return this.getLeaderboard(5);
  }
  getHologramTopAccounts() {
    return this.getLeaderboard(3);
  }
  getStallByOwner(ownerAccountId) {
    for (const stall of this.stalls.values()) {
      if (stall.ownerAccountId === ownerAccountId && stall.status !== "DRAINING") {
        return stall;
      }
    }
    return void 0;
  }
  appendOperation(op) {
    this.operations.push(op);
    this.pruneOperations();
  }
  pruneOperations() {
    const pinnedOperations = /* @__PURE__ */ new Set();
    for (const recovery of this.recoveries.values()) {
      if (recovery.status === "PENDING" || recovery.status === "BLOCKED") pinnedOperations.add(recovery.opId);
    }
    for (const hold of this.publicHolds.values()) if (hold.status === "HELD" && hold.operationId) pinnedOperations.add(hold.operationId);
    for (const op of this.operations) {
      if (op.type === "BUY" && op.details.saleCompleted === true && op.details.saleAnnouncementClaimed !== true) pinnedOperations.add(op.opId);
    }
    const resolved = [];
    for (const op of this.operations) {
      if (op.status !== "PENDING" && op.status !== "QUARANTINED") {
        resolved.push(op);
      }
    }
    if (resolved.length > this.config.maxAuditLogEntries) {
      const keptResolvedIds = new Set(
        resolved.slice(-this.config.maxAuditLogEntries).map((o) => o.opId)
      );
      this.operations = this.operations.filter(
        (op) => op.status === "PENDING" || op.status === "QUARANTINED" || pinnedOperations.has(op.opId) || keptResolvedIds.has(op.opId)
      );
    }
  }
  getDiagnostics(shardBytesUsage = {}) {
    const invariant = this.checkInvariant();
    let activeLots = 0;
    for (const lot of this.lots.values()) {
      if (lot.status === "ACTIVE") {
        activeLots++;
      }
    }
    let pendingQuarantine = 0;
    let blockedQuarantine = 0;
    for (const rec of this.recoveries.values()) {
      if (rec.status === "PENDING") {
        pendingQuarantine++;
      } else if (rec.status === "BLOCKED") {
        blockedQuarantine++;
      }
    }
    const warnings = [];
    if (this.corrupted) {
      warnings.push(`DATA_CORRUPTION: ${this.corruptionReason ?? "unknown"}`);
    }
    if (!invariant.holds) {
      warnings.push(
        `INVARIANT_DISCREPANCY: total coins (${invariant.totalCoins}) !== reserve coins (${invariant.expectedReserveCoins}), diff = ${invariant.diff}`
      );
    }
    if (pendingQuarantine > 0) {
      warnings.push(`QUARANTINE_PENDING: ${pendingQuarantine} items waiting in recovery queue`);
    }
    if (blockedQuarantine > 0) {
      warnings.push(`QUARANTINE_BLOCKED: ${blockedQuarantine} ambiguous incident(s) require admin review`);
    }
    return {
      healthy: !this.corrupted && invariant.holds,
      totalAccounts: this.accounts.size,
      totalCoins: invariant.totalCoins,
      reserveDiamonds: this.reserveDiamonds,
      invariantHolds: invariant.holds,
      discrepancyCoins: invariant.diff,
      activeStalls: this.stalls.size,
      activeLots,
      quarantineCount: this.recoveries.size,
      pendingQuarantineCount: pendingQuarantine,
      currentGeneration: this.generation,
      shardCount: Object.keys(shardBytesUsage).length,
      shardBytesUsage,
      warnings
    };
  }
};

// server-addons/economy/src/core/types.ts
var DEFAULT_ECONOMY_CONFIG = {
  maxBalanceCoins: 2e9,
  minPriceCoins: 1,
  maxPriceCoins: 9999,
  maxLotsPerStall: 20,
  maxStallsPerAccount: 1,
  diamondToCoinRate: 10,
  maxShardBytes: 3e4,
  maxAuditLogEntries: 100,
  maxDisplayNameLength: 32,
  maxRecoveriesPerAccount: 50,
  maxTotalRecoveries: 1e3
};
var EconomyError = class extends Error {
  constructor(code, message, context) {
    super(message);
    this.code = code;
    this.context = context;
    this.name = "EconomyError";
  }
};
function ok(value) {
  return { ok: true, value };
}
function fail(code, message, context) {
  return { ok: false, error: new EconomyError(code, message, context) };
}

// server-addons/economy/src/core/locks.ts
var ResourceLocker = class {
  lockedKeys = /* @__PURE__ */ new Set();
  /**
   * Deterministically acquires locks for the given resource keys in lexicographical order.
   * Throws EconomyError with LOCK_CONTENTION if any resource is already held.
   * Returns an idempotent release function.
   */
  acquire(keys) {
    const uniqueSortedKeys = Array.from(new Set(keys)).sort();
    for (const key2 of uniqueSortedKeys) {
      if (this.lockedKeys.has(key2)) {
        throw new EconomyError(
          "LOCK_CONTENTION",
          `Concurrent lock contention on resource '${key2}'`,
          { resource: key2, requestedKeys: uniqueSortedKeys }
        );
      }
    }
    for (const key2 of uniqueSortedKeys) {
      this.lockedKeys.add(key2);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const key2 of uniqueSortedKeys) {
        this.lockedKeys.delete(key2);
      }
    };
  }
  /**
   * Executes synchronous action within deterministic locks, releasing in finally block.
   */
  withLocks(keys, action) {
    const release = this.acquire(keys);
    try {
      return action();
    } finally {
      release();
    }
  }
  isLocked(key2) {
    return this.lockedKeys.has(key2);
  }
  activeLockCount() {
    return this.lockedKeys.size;
  }
  clearAllForTesting() {
    this.lockedKeys.clear();
  }
};

// server-addons/economy/src/core/ports.ts
var EscrowCapacityError = class extends Error {
  constructor(message = "All 162 slots assigned to this stall are occupied or reserved") {
    super(message);
    this.name = "EscrowCapacityError";
  }
};

// server-addons/economy/src/core/cow_runtime.mjs
var active = null;
var FOCUSED_OPTIMIZATIONS = { enabled: globalThis.__COW_FOCUSED_OPT__ === true };
var now = () => typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
function measured(label, action) {
  if (!active) return action();
  const start = now();
  try {
    return action();
  } finally {
    const entry = active[label] || (active[label] = { calls: 0, ms: 0 });
    entry.calls++;
    entry.ms += Math.max(0, now() - start);
  }
}
var NON_ASCII = /[^\x00-\x7f]/;
var PERSISTENCE_CEILINGS = Object.freeze({
  MAX_SHARD_BYTES: 29999,
  METADATA_BYTE_CEILING: 29999,
  MAX_ACCOUNTS: 256,
  MAX_RECEIPTS_PER_ACCOUNT: 20,
  MAX_RECEIPT_BYTES: 1024,
  MAX_UNRESOLVED_LIFECYCLES: 1e3,
  MAX_OPERATIONS: 1e3,
  MAX_RECOVERIES: 1e3,
  MAX_STALLS: 20,
  BUFFER_SLOTS_PER_STALL: 162,
  MAX_JOB_SLOTS_PER_STALL: 54,
  TOTAL_BUFFER_SLOTS_CEILING: 3240,
  TOTAL_JOB_SLOTS_CEILING: 1080,
  LOTTERY_TICKETS_PER_ROUND: 1280,
  LOTTERY_MAX_TICKETS_PER_ACCOUNT: 5,
  LOTTERY_PROTECTED_CLAIMS_CEILING: 128,
  LOTTERY_HISTORY_CEILING: 50,
  PER_ACCOUNT_BYTES_LIMIT: 29999
});
function computeChecksum(str) {
  const len = str.length;
  const imul = Math.imul;
  let h1 = 2166136261;
  let h2 = 2654435769;
  let i = 0;
  const unrolled = len & ~7;
  for (; i < unrolled; i += 8) {
    let c = str.charCodeAt(i);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 1);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 2);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 3);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 4);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 5);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 6);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 7);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
  }
  for (; i < len; i++) {
    const c = str.charCodeAt(i);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
function utf8ByteLength(str) {
  if (FOCUSED_OPTIMIZATIONS.enabled && !NON_ASCII.test(str)) return str.length;
  const len = str.length;
  let s = 0;
  for (let i = 0; i < len; i++) {
    const code = str.charCodeAt(i);
    if (code <= 127) {
      s += 1;
    } else if (code <= 2047) {
      s += 2;
    } else if (code >= 55296 && code <= 56319) {
      if (i + 1 < len) {
        const next = str.charCodeAt(i + 1);
        if (next >= 56320 && next <= 57343) {
          s += 4;
          i++;
          continue;
        }
      }
      s += 3;
    } else {
      s += 3;
    }
  }
  return s;
}
var CATEGORY_DEFINITIONS = Object.freeze([
  { prefix: "econ_acc", field: "accounts", countField: "accountShardCount" },
  { prefix: "econ_stl", field: "stalls", countField: "stallShardCount" },
  { prefix: "econ_lot", field: "lots", countField: "lotShardCount" },
  { prefix: "econ_rec", field: "recoveries", countField: "recoveryShardCount" },
  { prefix: "econ_op", field: "operations", countField: "opShardCount" },
  { prefix: "econ_job", field: "jobs", countField: "jobShardCount" },
  { prefix: "econ_tpl", field: "templates", countField: "restockTemplateShardCount" },
  { prefix: "econ_sale", field: "sales", countField: "saleShardCount" },
  { prefix: "econ_ret", field: "returns", countField: "returnManifestShardCount" },
  { prefix: "econ_lottery", field: "lottery", countField: "lotteryShardCount" }
]);
function computeChecksum2(text) {
  return measured("checksum", () => computeChecksum(text));
}
function getMonotonicNow() {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}
var COW_CONSTANTS = Object.freeze({
  SCHEMA_VERSION: 3,
  LAYOUT_DISCRIMINATOR: "cow_v1",
  TARGET_PAGE_BYTES: 4096,
  MAX_PAGE_CEILING_BYTES: 16384,
  STRICT_PROPERTY_LIMIT_BYTES: 29999,
  MAX_SEGMENT_BYTES: 4096,
  NODE_FANOUT: 16,
  MAX_TREE_DEPTH: 4,
  MAX_RECEIPTS_RING: 20,
  TARGET_TX_P50_MS: 15,
  TARGET_TX_P95_MS: 25,
  TARGET_TX_MAX_MS: 50,
  TARGET_NOTIFICATION_P95_MS: 10
});
var PUBLICATION_OUTCOMES = Object.freeze({
  COMMITTED: "COMMITTED",
  PROVEN_NOT_PUBLISHED: "PROVEN_NOT_PUBLISHED",
  AMBIGUOUS: "AMBIGUOUS"
});
var TRANSACTION_PHASES = Object.freeze({
  INTENT: "INTENT",
  FINAL: "FINAL"
});
var CATEGORY_PREFIXES = Object.freeze([
  "econ_acc",
  "econ_stl",
  "econ_lot",
  "econ_rec",
  "econ_op",
  "econ_job",
  "econ_tpl",
  "econ_sale",
  "econ_ret",
  "econ_lottery",
  "econ_cfg",
  "econ_hold",
  "econ_auction"
]);
var COW_OPTIMIZATIONS = {
  factorA: false,
  // Segment memoization (segmentation.mjs)
  factorB: false,
  // Share gateway-owned immutable subtrees (gateway.mjs)
  factorC: false,
  // Verified boot page cache promotion (tree.mjs)
  factorD: false,
  // Canonical encoded node/entry reuse (tree.mjs)
  factorE: false
  // Revision-bound verified financial aggregates (gateway.mjs)
};
function setOptimizationMask(mask) {
  let num = 0;
  if (typeof mask === "string") {
    if (mask.length === 5) {
      num = parseInt(mask, 2);
    } else {
      num = parseInt(mask, 10);
    }
  } else if (typeof mask === "number") {
    num = mask;
  }
  COW_OPTIMIZATIONS.factorA = Boolean(num >> 4 & 1);
  COW_OPTIMIZATIONS.factorB = Boolean(num >> 3 & 1);
  COW_OPTIMIZATIONS.factorC = Boolean(num >> 2 & 1);
  COW_OPTIMIZATIONS.factorD = Boolean(num >> 1 & 1);
  COW_OPTIMIZATIONS.factorE = Boolean(num & 1);
}
var initialMask = typeof process !== "undefined" && process.env && process.env.COW_FACTOR_MASK || typeof globalThis !== "undefined" && globalThis.__COW_FACTOR_MASK__ || "00000";
setOptimizationMask(initialMask);
var MonotonicKeyAllocator = class {
  /**
   * @param {number} [initialSeqHWM=0]
   */
  constructor(initialSeqHWM = 0) {
    if (!Number.isSafeInteger(initialSeqHWM) || initialSeqHWM < 0) {
      throw new TypeError(`initialSeqHWM must be a non-negative safe integer; got ${initialSeqHWM}`);
    }
    this._seqHWM = initialSeqHWM;
  }
  getSeqHWM() {
    return this._seqHWM;
  }
  advanceSeqHWM(seq) {
    if (Number.isSafeInteger(seq) && seq > this._seqHWM) {
      this._seqHWM = seq;
    }
  }
  /**
   * Allocates next unique monotonic sequence number.
   * @returns {number}
   */
  nextSequence() {
    this._seqHWM += 1;
    return this._seqHWM;
  }
  /**
   * Allocates an immutable page key: econ_p_<generation>_<seq>_<hash8>
   * @param {number} generation
   * @param {string} payloadRaw
   * @param {string} [prefix='econ_p']
   * @param {string} [precomputedChecksum=null]
   * @returns {string}
   */
  allocatePageKey(generation, payloadRaw, prefix2 = "econ_p", precomputedChecksum = null) {
    if (!Number.isSafeInteger(generation) || generation < 0) {
      throw new TypeError(`generation must be non-negative integer; got ${generation}`);
    }
    const seq = this.nextSequence();
    const hash8 = (precomputedChecksum || computeChecksum2(payloadRaw)).slice(0, 8);
    return `${prefix2}_${generation}_${seq}_${hash8}`;
  }
  /**
   * Allocates an immutable master root key: econ_root_<generation>_<seq>_<hash8>
   * @param {number} generation
   * @param {string} payloadRaw
   * @param {string} [precomputedChecksum=null]
   * @returns {string}
   */
  allocateRootKey(generation, payloadRaw, precomputedChecksum = null) {
    return this.allocatePageKey(generation, payloadRaw, "econ_root", precomputedChecksum);
  }
  /**
   * Allocates an immutable segment key: econ_seg_<generation>_<seq>_<hash8>
   * @param {number} generation
   * @param {string} payloadRaw
   * @param {string} [precomputedChecksum=null]
   * @returns {string}
   */
  allocateSegmentKey(generation, payloadRaw, precomputedChecksum = null) {
    return this.allocatePageKey(generation, payloadRaw, "econ_seg", precomputedChecksum);
  }
};
function parseKey(key2) {
  if (typeof key2 !== "string") return null;
  const match = /^(econ_[a-z0-9]+)_(\d+)_(\d+)_([0-9a-f]{8})$/.exec(key2);
  if (!match) return null;
  return {
    prefix: match[1],
    generation: parseInt(match[2], 10),
    sequence: parseInt(match[3], 10),
    hash8: match[4]
  };
}
function verifySegmentIntegrity(storagePort, segKey, expectedRecordKey = null) {
  const segRaw = storagePort.loadShard(segKey);
  if (segRaw === null) {
    throw new Error(`STORAGE_ERROR: Missing segment page '${segKey}'`);
  }
  const segBytes = utf8ByteLength(segRaw);
  if (segBytes > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
    throw new Error(`STORAGE_ERROR: Segment page '${segKey}' exceeds 16KiB ceiling: ${segBytes}`);
  }
  if (segBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(`STORAGE_ERROR: Segment page '${segKey}' exceeds property limit: ${segBytes}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(segRaw);
  } catch (e) {
    throw new Error(`STORAGE_ERROR: Corrupted JSON in segment page '${segKey}': ${e.message}`);
  }
  if (!parsed || parsed.type !== "segment") {
    throw new Error(`STORAGE_ERROR: Invalid segment header type in '${segKey}'`);
  }
  if (expectedRecordKey && parsed.recordKey !== expectedRecordKey) {
    throw new Error(`STORAGE_ERROR: Segment '${segKey}' recordKey mismatch: expected ${expectedRecordKey}, got ${parsed.recordKey}`);
  }
  const parsedKey = parseKey(segKey);
  if (parsedKey && parsedKey.hash8) {
    const calcHash8 = computeChecksum2(segRaw).slice(0, 8);
    if (calcHash8 !== parsedKey.hash8) {
      throw new Error(`STORAGE_ERROR: Segment '${segKey}' hash8 mismatch: declared ${parsedKey.hash8}, calculated ${calcHash8}`);
    }
  }
  return parsed;
}
var storeSubtreeCaches = /* @__PURE__ */ new WeakMap();
var fallbackSubtreeCache = /* @__PURE__ */ new Map();
var MAX_SUBTREE_CACHE_SIZE = 500;
function getStoreCache(storagePort) {
  if (!storagePort) return null;
  if (typeof storagePort === "object" || typeof storagePort === "function") {
    let cache = storeSubtreeCaches.get(storagePort);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      storeSubtreeCaches.set(storagePort, cache);
    }
    return cache;
  }
  return fallbackSubtreeCache;
}
function clearReachablePageCache(storagePort = null) {
  if (storagePort) {
    const cache = getStoreCache(storagePort);
    if (cache) cache.clear();
  } else {
    fallbackSubtreeCache.clear();
  }
}
function getCachedSubtree(storagePort, pageKey, checksum, depth) {
  const cache = getStoreCache(storagePort);
  if (!cache) return null;
  const cacheKey = `${pageKey}:${checksum || ""}:${depth ?? ""}`;
  return cache.get(cacheKey) || null;
}
function setCachedSubtree(storagePort, pageKey, checksum, depth, keys) {
  const cache = getStoreCache(storagePort);
  if (!cache) return;
  if (cache.size >= MAX_SUBTREE_CACHE_SIZE) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
  const cacheKey = `${pageKey}:${checksum || ""}:${depth ?? ""}`;
  cache.set(cacheKey, new Set(keys));
}
var GCSession = class _GCSession {
  /**
   * @param {{
   *   loadShard: (k: string) => string | null,
   *   deleteShard: (k: string) => void,
   *   listShardKeys?: (prefix: string) => string[]
   * }} storagePort
   * @param {object} [options]
   */
  constructor(storagePort, options = {}) {
    this.storagePort = storagePort;
    this.phase = "IDLE";
    this.markQueue = [];
    this.pinnedKeys = /* @__PURE__ */ new Set();
    this.pinnedKeys.add("econ_meta");
    this.scannedCandidateKeys = null;
    this.sweepCursor = 0;
    this.sweptKeys = [];
    this.currentRootKey = null;
    this.previousRootKey = null;
    this.auditRootKeys = /* @__PURE__ */ new Set();
    this.generationBarrier = null;
    this.aborted = false;
    this.abortReason = "";
    this.markSteps = 0;
    this.sweepSteps = 0;
    this.pendingCachedKeys = null;
    this.pendingSegmentVerifications = null;
    this.listShardKeysCostMs = 0;
  }
  /**
   * Starts a fresh GC cycle.
   */
  startCycle(currentMasterRoot, previousMasterRoot, options = {}) {
    this.phase = "MARK";
    this.aborted = false;
    this.abortReason = "";
    this.markQueue = [];
    this.pinnedKeys = /* @__PURE__ */ new Set();
    this.pinnedKeys.add("econ_meta");
    this.scannedCandidateKeys = null;
    this.sweepCursor = 0;
    this.sweptKeys = [];
    this.currentRootKey = null;
    this.previousRootKey = null;
    this.auditRootKeys.clear();
    this.generationBarrier = options.generationBarrier ?? null;
    this.markSteps = 0;
    this.sweepSteps = 0;
    this.pendingCachedKeys = null;
    this.pendingSegmentVerifications = null;
    this.listShardKeysCostMs = 0;
    this.registerRoots(currentMasterRoot, previousMasterRoot, options);
  }
  /**
   * Registers or updates roots, detecting interleaved root commits.
   * If a new root was published, pins it immediately and queues its category roots
   * so newly published refs are NEVER swept!
   */
  registerRoots(currentMasterRoot, previousMasterRoot, options = {}) {
    const inFlightKeys = options.inFlightKeys || [];
    const pinnedKeysExtra = options.pinnedKeys || [];
    const auditRoots = options.auditRoots || [];
    if (options.generationBarrier !== void 0 && options.generationBarrier !== null) {
      this.generationBarrier = options.generationBarrier;
    }
    for (const k of inFlightKeys) this.pinnedKeys.add(k);
    for (const k of pinnedKeysExtra) this.pinnedKeys.add(k);
    let newRootsEnqueued = false;
    if (currentMasterRoot) {
      const curKey = currentMasterRoot.pageKey || currentMasterRoot.currentRootKey;
      if (curKey && curKey !== this.currentRootKey) {
        this.currentRootKey = curKey;
        this.pinnedKeys.add(curKey);
        this._enqueueRoot(currentMasterRoot);
        newRootsEnqueued = true;
      } else if (!this.currentRootKey && curKey) {
        this.currentRootKey = curKey;
        this.pinnedKeys.add(curKey);
        this._enqueueRoot(currentMasterRoot);
        newRootsEnqueued = true;
      }
    }
    if (previousMasterRoot) {
      const prevKey = previousMasterRoot.pageKey || previousMasterRoot.currentRootKey;
      if (prevKey && prevKey !== this.previousRootKey) {
        this.previousRootKey = prevKey;
        this.pinnedKeys.add(prevKey);
        this._enqueueRoot(previousMasterRoot);
        newRootsEnqueued = true;
      } else if (!this.previousRootKey && prevKey) {
        this.previousRootKey = prevKey;
        this.pinnedKeys.add(prevKey);
        this._enqueueRoot(previousMasterRoot);
        newRootsEnqueued = true;
      }
    }
    for (const auditRoot of auditRoots) {
      const aKey = auditRoot.pageKey || auditRoot.currentRootKey;
      if (aKey && !this.auditRootKeys.has(aKey)) {
        this.auditRootKeys.add(aKey);
        this.pinnedKeys.add(aKey);
        this._enqueueRoot(auditRoot);
        newRootsEnqueued = true;
      }
    }
    if (newRootsEnqueued || this.markQueue.length > 0 || this.pendingCachedKeys && this.pendingCachedKeys.length > 0 || this.pendingSegmentVerifications) {
      if (this.phase === "SWEEP") {
        this.phase = "MARK";
      }
    }
  }
  _enqueueRoot(root) {
    if (!root || typeof root !== "object") return;
    if (root.pageKey) this.pinnedKeys.add(root.pageKey);
    if (root.currentRootKey) this.pinnedKeys.add(root.currentRootKey);
    const categoryRoots = root.categoryRoots || {};
    for (const catKey of Object.keys(categoryRoots)) {
      const catDesc = categoryRoots[catKey];
      if (catDesc && catDesc.pageKey) {
        this.pinnedKeys.add(catDesc.pageKey);
        this.markQueue.push({
          pageKey: catDesc.pageKey,
          checksum: catDesc.checksum,
          depth: catDesc.depth,
          byteLength: catDesc.byteLength
        });
      }
    }
  }
  /**
   * Executes a bounded slice of mark work.
   * @param {number} budget Max nodes to process
   * @returns {{ stepsDone: number, done: boolean, error?: Error }}
   */
  stepMark(budget = 50) {
    if (this.phase !== "MARK") {
      return { stepsDone: 0, done: this.phase !== "MARK" };
    }
    let steps = 0;
    try {
      if (this.pendingCachedKeys && this.pendingCachedKeys.length > 0) {
        while (this.pendingCachedKeys.length > 0 && steps < budget) {
          const k = this.pendingCachedKeys.shift();
          this.pinnedKeys.add(k);
          steps++;
          this.markSteps++;
        }
        if (this.pendingCachedKeys.length > 0) {
          return { stepsDone: steps, done: false };
        }
        this.pendingCachedKeys = null;
      }
      if (this.pendingSegmentVerifications) {
        const p = this.pendingSegmentVerifications;
        while (p.segIndex < p.segments.length && steps < budget) {
          const { segKey, recordKey } = p.segments[p.segIndex];
          this.pinnedKeys.add(segKey);
          p.leafKeys.push(segKey);
          verifySegmentIntegrity(this.storagePort, segKey, recordKey);
          p.segIndex++;
          steps++;
          this.markSteps++;
        }
        if (p.segIndex < p.segments.length) {
          return { stepsDone: steps, done: false };
        }
        setCachedSubtree(this.storagePort, p.leafKey, p.checksum, p.depth, p.leafKeys);
        this.pendingSegmentVerifications = null;
      }
      while (this.markQueue.length > 0 && steps < budget) {
        const item2 = this.markQueue.shift();
        if (!item2 || !item2.pageKey) continue;
        const cached = getCachedSubtree(this.storagePort, item2.pageKey, item2.checksum, item2.depth);
        if (cached) {
          const keys = Array.from(cached);
          const take = Math.min(keys.length, budget - steps);
          for (let i = 0; i < take; i++) {
            this.pinnedKeys.add(keys[i]);
            steps++;
            this.markSteps++;
          }
          if (take < keys.length) {
            this.pendingCachedKeys = keys.slice(take);
            return { stepsDone: steps, done: false };
          }
          continue;
        }
        this.pinnedKeys.add(item2.pageKey);
        steps++;
        this.markSteps++;
        const node = loadVerifiedPage(this.storagePort, item2.pageKey, item2.checksum, item2.depth);
        if (node.type === "cow_index") {
          if (!Array.isArray(node.children)) {
            throw new Error(`STORAGE_ERROR: Index page '${item2.pageKey}' missing children array`);
          }
          for (const child of node.children) {
            if (!child || !child.pageKey) {
              throw new Error(`STORAGE_ERROR: Corrupted child pointer in index page '${item2.pageKey}'`);
            }
            if (child.byteLength > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
              throw new Error(`STORAGE_ERROR: Child page '${child.pageKey}' exceeds 16KiB ceiling: ${child.byteLength}`);
            }
            this.pinnedKeys.add(child.pageKey);
            this.markQueue.push({
              pageKey: child.pageKey,
              checksum: child.checksum,
              depth: node.depth - 1,
              byteLength: child.byteLength
            });
          }
        } else if (node.type === "cow_leaf") {
          if (!Array.isArray(node.entries)) {
            throw new Error(`STORAGE_ERROR: Leaf page '${item2.pageKey}' missing entries array`);
          }
          const leafKeys = [item2.pageKey];
          const segmentsToVerify = [];
          for (const entry of node.entries) {
            if (entry && entry.isSegmented && Array.isArray(entry.segmentKeys)) {
              for (const segKey of entry.segmentKeys) {
                segmentsToVerify.push({ segKey, recordKey: entry.key });
              }
            }
          }
          if (segmentsToVerify.length === 0) {
            setCachedSubtree(this.storagePort, item2.pageKey, item2.checksum, item2.depth, leafKeys);
          } else {
            let segIdx = 0;
            while (segIdx < segmentsToVerify.length && steps < budget) {
              const { segKey, recordKey } = segmentsToVerify[segIdx];
              this.pinnedKeys.add(segKey);
              leafKeys.push(segKey);
              verifySegmentIntegrity(this.storagePort, segKey, recordKey);
              segIdx++;
              steps++;
              this.markSteps++;
            }
            if (segIdx < segmentsToVerify.length) {
              this.pendingSegmentVerifications = {
                leafKey: item2.pageKey,
                checksum: item2.checksum,
                depth: item2.depth,
                segments: segmentsToVerify,
                segIndex: segIdx,
                leafKeys
              };
              return { stepsDone: steps, done: false };
            }
            setCachedSubtree(this.storagePort, item2.pageKey, item2.checksum, item2.depth, leafKeys);
          }
        } else {
          throw new Error(`STORAGE_ERROR: Unknown node type '${node.type}' in page '${item2.pageKey}'`);
        }
      }
      if (this.markQueue.length === 0 && !this.pendingCachedKeys && !this.pendingSegmentVerifications) {
        this.phase = "SWEEP";
        return { stepsDone: steps, done: true };
      }
      return { stepsDone: steps, done: false };
    } catch (err) {
      this.aborted = true;
      this.abortReason = `Mark traversal verification failed: ${err.message}`;
      this.phase = "ABORTED";
      this.markQueue = [];
      this.pendingCachedKeys = null;
      this.pendingSegmentVerifications = null;
      clearReachablePageCache(this.storagePort);
      return { stepsDone: steps, done: true, error: err };
    }
  }
  /**
   * Executes a bounded slice of sweep work.
   * @param {number} maxDeletions Max keys to delete in this slice
   * @param {number} batchSize Max keys to inspect in this slice
   * @param {string[]} [keysToScan]
   * @returns {{ sweptKeys: string[], done: boolean, unpinnedRemaining: number, listKeysCostMs?: number }}
   */
  stepSweep(maxDeletions = 50, batchSize = 100, keysToScan = null) {
    if (this.phase !== "SWEEP") {
      return { sweptKeys: [], done: this.phase === "IDLE" || this.aborted, unpinnedRemaining: 0 };
    }
    if (this.markQueue.length > 0 || this.pendingCachedKeys && this.pendingCachedKeys.length > 0 || this.pendingSegmentVerifications) {
      this.phase = "MARK";
      return { sweptKeys: [], done: false, unpinnedRemaining: 0 };
    }
    if (this.scannedCandidateKeys === null) {
      const tListStart = getMonotonicNow();
      if (keysToScan) {
        this.scannedCandidateKeys = keysToScan;
      } else if (typeof this.storagePort.listShardKeys === "function") {
        this.scannedCandidateKeys = this.storagePort.listShardKeys("econ_") || [];
      } else {
        this.phase = "IDLE";
        return { sweptKeys: [], done: true, unpinnedRemaining: 0 };
      }
      this.listShardKeysCostMs = Math.max(0, getMonotonicNow() - tListStart);
      this.sweepCursor = 0;
    }
    const allKeys = this.scannedCandidateKeys;
    let inspected = 0;
    const sliceSwept = [];
    while (this.sweepCursor < allKeys.length && inspected < batchSize && sliceSwept.length < maxDeletions) {
      const key2 = allKeys[this.sweepCursor];
      this.sweepCursor++;
      inspected++;
      if (key2.startsWith("econ_p_") || key2.startsWith("econ_seg_") || key2.startsWith("econ_root_")) {
        if (!this.pinnedKeys.has(key2)) {
          if (this.generationBarrier !== null && this.generationBarrier !== void 0) {
            const parsed = parseKey(key2);
            if (parsed && parsed.generation >= this.generationBarrier) {
              continue;
            }
          }
          this.storagePort.deleteShard(key2);
          sliceSwept.push(key2);
          this.sweptKeys.push(key2);
        }
      }
    }
    this.sweepSteps += sliceSwept.length;
    const done = this.sweepCursor >= allKeys.length;
    if (done) {
      this.phase = "IDLE";
    }
    return {
      sweptKeys: sliceSwept,
      done,
      unpinnedRemaining: Math.max(0, allKeys.length - this.sweepCursor),
      listKeysCostMs: this.listShardKeysCostMs || 0
    };
  }
  /**
   * Serializes session state to plain JSON-serializable object for optional persistence.
   */
  serialize() {
    return {
      phase: this.phase,
      markQueue: this.markQueue,
      pinnedKeys: Array.from(this.pinnedKeys),
      currentRootKey: this.currentRootKey,
      previousRootKey: this.previousRootKey,
      auditRootKeys: Array.from(this.auditRootKeys),
      generationBarrier: this.generationBarrier,
      sweepCursor: this.sweepCursor,
      sweptKeys: this.sweptKeys,
      aborted: this.aborted,
      abortReason: this.abortReason,
      markSteps: this.markSteps,
      sweepSteps: this.sweepSteps,
      pendingCachedKeys: this.pendingCachedKeys ? [...this.pendingCachedKeys] : null,
      pendingSegmentVerifications: this.pendingSegmentVerifications ? JSON.parse(JSON.stringify(this.pendingSegmentVerifications)) : null,
      listShardKeysCostMs: this.listShardKeysCostMs || 0
    };
  }
  /**
   * Restores session state from serialized object.
   */
  static deserialize(data, storagePort) {
    const session = new _GCSession(storagePort);
    if (!data || typeof data !== "object") return session;
    session.phase = data.phase || "IDLE";
    session.markQueue = Array.isArray(data.markQueue) ? [...data.markQueue] : [];
    session.pinnedKeys = new Set(data.pinnedKeys || ["econ_meta"]);
    session.currentRootKey = data.currentRootKey || null;
    session.previousRootKey = data.previousRootKey || null;
    session.auditRootKeys = new Set(data.auditRootKeys || []);
    session.generationBarrier = data.generationBarrier ?? null;
    session.sweepCursor = data.sweepCursor || 0;
    session.sweptKeys = Array.isArray(data.sweptKeys) ? [...data.sweptKeys] : [];
    session.aborted = !!data.aborted;
    session.abortReason = data.abortReason || "";
    session.markSteps = data.markSteps || 0;
    session.sweepSteps = data.sweepSteps || 0;
    session.pendingCachedKeys = Array.isArray(data.pendingCachedKeys) ? [...data.pendingCachedKeys] : null;
    session.pendingSegmentVerifications = data.pendingSegmentVerifications ? JSON.parse(JSON.stringify(data.pendingSegmentVerifications)) : null;
    session.listShardKeysCostMs = data.listShardKeysCostMs || 0;
    return session;
  }
};
var activeSessions = /* @__PURE__ */ new WeakMap();
var fallbackSessionMap = /* @__PURE__ */ new Map();
function getOrCreateGCSession(storagePort, options = {}) {
  let session = null;
  if (storagePort && (typeof storagePort === "object" || typeof storagePort === "function")) {
    session = activeSessions.get(storagePort);
    if (!session) {
      session = new GCSession(storagePort, options);
      activeSessions.set(storagePort, session);
    }
  } else {
    session = fallbackSessionMap.get("default");
    if (!session) {
      session = new GCSession(storagePort, options);
      fallbackSessionMap.set("default", session);
    }
  }
  return session;
}
function runDualRootMarkSweepGC(storagePort, currentMasterRoot, previousMasterRoot, options = {}) {
  const session = options.session || getOrCreateGCSession(storagePort, options);
  if (session.phase === "IDLE" || options.freshCycle) {
    session.startCycle(currentMasterRoot, previousMasterRoot, options);
  } else {
    session.registerRoots(currentMasterRoot, previousMasterRoot, options);
  }
  if (session.aborted) {
    return {
      phase: session.phase,
      pinnedCount: session.pinnedKeys.size,
      sweptKeys: [],
      unpinnedRemaining: 0,
      nextCursor: 0,
      hasMore: false,
      aborted: true,
      reason: session.abortReason,
      session
    };
  }
  const markBudget = options.markBudget ?? (options.incremental ? options.batchSize ?? 50 : 500);
  const maxDeletions = options.maxDeletions ?? 500;
  const batchSize = options.batchSize ?? 100;
  let markFinishedThisSlice = false;
  if (session.phase === "MARK") {
    session.stepMark(markBudget);
    if (session.phase === "SWEEP") {
      markFinishedThisSlice = true;
    }
  }
  if (session.aborted) {
    return {
      phase: session.phase,
      pinnedCount: session.pinnedKeys.size,
      sweptKeys: [],
      unpinnedRemaining: 0,
      nextCursor: 0,
      hasMore: false,
      aborted: true,
      reason: session.abortReason,
      session
    };
  }
  let sweepRes = { sweptKeys: [], done: false, unpinnedRemaining: 0 };
  if (session.phase === "SWEEP" && (!options.incremental || !markFinishedThisSlice)) {
    sweepRes = session.stepSweep(maxDeletions, batchSize, options.keysToScan);
  }
  const hasMore = (session.phase === "MARK" || session.phase === "SWEEP") && !session.aborted;
  return {
    phase: session.phase,
    pinnedCount: session.pinnedKeys.size,
    sweptKeys: sweepRes.sweptKeys,
    unpinnedRemaining: sweepRes.unpinnedRemaining,
    nextCursor: session.sweepCursor,
    hasMore,
    aborted: false,
    session
  };
}
function deepFreeze(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key2 of Object.keys(obj)) {
    deepFreeze(obj[key2]);
  }
  return obj;
}
var storePageCaches = /* @__PURE__ */ new WeakMap();
var activeCaches = /* @__PURE__ */ new Set();
var fallbackPageCache = /* @__PURE__ */ new Map();
var MAX_PAGE_CACHE_SIZE = 500;
var COW_COUNTERS = {
  encodeCount: 0,
  hashCount: 0,
  pageWriteCount: 0
};
function getStorePageCache(storagePort) {
  if (!storagePort) return fallbackPageCache;
  if (typeof storagePort === "object" || typeof storagePort === "function") {
    let cache = storePageCaches.get(storagePort);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      storePageCaches.set(storagePort, cache);
      activeCaches.add(new WeakRef(cache));
    }
    return cache;
  }
  return fallbackPageCache;
}
function clearVerifiedPageCache(storagePort = null, pageKey = null) {
  if (typeof storagePort === "string") {
    pageKey = storagePort;
    storagePort = null;
  }
  if (storagePort) {
    const cache = getStorePageCache(storagePort);
    if (pageKey) {
      cache.delete(pageKey);
    } else {
      cache.clear();
      clearReachablePageCache(storagePort);
    }
  } else {
    for (const ref of activeCaches) {
      const c = ref.deref();
      if (c) {
        if (pageKey) c.delete(pageKey);
        else c.clear();
      } else {
        activeCaches.delete(ref);
      }
    }
    if (pageKey) {
      fallbackPageCache.delete(pageKey);
    } else {
      fallbackPageCache.clear();
      clearReachablePageCache();
    }
  }
}
function cacheVerifiedPage(storagePortOrKey, pageKeyOrNode, nodeOrChecksum, checksum = null) {
  let storagePort = null;
  let pageKey, node, chk;
  if (typeof storagePortOrKey === "string") {
    pageKey = storagePortOrKey;
    node = pageKeyOrNode;
    chk = nodeOrChecksum;
  } else {
    storagePort = storagePortOrKey;
    pageKey = pageKeyOrNode;
    node = nodeOrChecksum;
    chk = checksum;
  }
  if (pageKey && node) {
    const cache = getStorePageCache(storagePort);
    if (cache.size >= MAX_PAGE_CACHE_SIZE) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
    cache.set(pageKey, { node: deepFreeze(node), checksum: chk });
  }
}
function loadVerifiedPage(storagePort, pageKey, expectedChecksum, expectedDepth) {
  const storeCache = getStorePageCache(storagePort);
  if (storeCache.has(pageKey)) {
    const cached = storeCache.get(pageKey);
    if (expectedChecksum && cached.checksum && cached.checksum !== expectedChecksum) {
      throw new Error(`STORAGE_ERROR: Checksum mismatch on cached page '${pageKey}' (expected ${expectedChecksum}, got ${cached.checksum})`);
    }
    if (expectedDepth !== void 0 && cached.node && cached.node.depth !== expectedDepth) {
      throw new Error(`STORAGE_ERROR: Depth mismatch on cached page '${pageKey}' (expected ${expectedDepth}, got ${cached.node.depth})`);
    }
    return cached.node;
  }
  const raw = storagePort.loadShard(pageKey);
  if (raw === null) {
    throw new Error(`STORAGE_ERROR: Missing tree page '${pageKey}'`);
  }
  const actualBytes = utf8ByteLength(raw);
  if (actualBytes > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
    throw new Error(`STORAGE_ERROR: Page '${pageKey}' exceeds 16KiB ceiling (${actualBytes} > ${COW_CONSTANTS.MAX_PAGE_CEILING_BYTES})`);
  }
  if (actualBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(`STORAGE_ERROR: Page '${pageKey}' exceeds property limit (${actualBytes} > 29999)`);
  }
  const actualChecksum = computeChecksum2(raw);
  if (expectedChecksum && actualChecksum !== expectedChecksum) {
    throw new Error(
      `STORAGE_ERROR: Checksum mismatch on page '${pageKey}' (expected ${expectedChecksum}, got ${actualChecksum})`
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`STORAGE_ERROR: Corrupted JSON in page '${pageKey}': ${err}`);
  }
  if (expectedDepth !== void 0 && parsed.depth !== expectedDepth) {
    throw new Error(`STORAGE_ERROR: Depth mismatch on page '${pageKey}' (expected ${expectedDepth}, got ${parsed.depth})`);
  }
  if (parsed && parsed.type === "cow_leaf" && Array.isArray(parsed.entries)) {
    for (const ent of parsed.entries) {
      if (ent && typeof ent._bytes !== "number" && Object.isExtensible(ent)) {
        COW_COUNTERS.encodeCount++;
        Object.defineProperty(ent, "_bytes", {
          value: utf8ByteLength(JSON.stringify(ent)),
          writable: false,
          enumerable: false,
          configurable: true
        });
      }
    }
  }
  deepFreeze(parsed);
  if (storeCache.size >= MAX_PAGE_CACHE_SIZE) {
    const firstKey = storeCache.keys().next().value;
    storeCache.delete(firstKey);
  }
  storeCache.set(pageKey, { node: parsed, checksum: actualChecksum });
  return parsed;
}
function packNode(category, generation, node, keyAllocator, timing = null, storagePort = null) {
  const now2 = timing && timing.now ? timing.now : getMonotonicNow;
  function safeNow() {
    try {
      const v = now2();
      return typeof v === "number" ? v : 0;
    } catch (_) {
      return 0;
    }
  }
  const tStart = timing ? safeNow() : 0;
  let raw;
  let byteLength;
  if (COW_OPTIMIZATIONS.factorD && node.type === "cow_leaf" && Array.isArray(node.entries)) {
    const entryRaws = new Array(node.entries.length);
    for (let ei = 0; ei < node.entries.length; ei++) {
      const ent = node.entries[ei];
      if (ent._raw && typeof ent._raw === "string") {
        entryRaws[ei] = ent._raw;
      } else {
        COW_COUNTERS.encodeCount++;
        const s = JSON.stringify(ent);
        try {
          Object.defineProperty(ent, "_raw", { value: s, enumerable: false, writable: false, configurable: true });
        } catch (_) {
        }
        entryRaws[ei] = s;
      }
    }
    raw = '{"type":"cow_leaf","category":' + JSON.stringify(category) + ',"depth":1,"entries":[' + entryRaws.join(",") + "]}";
    byteLength = utf8ByteLength(raw);
  } else if (COW_OPTIMIZATIONS.factorD && node.type === "cow_index" && Array.isArray(node.children)) {
    const childRaws = new Array(node.children.length);
    for (let ci = 0; ci < node.children.length; ci++) {
      const ch = node.children[ci];
      if (ch._raw && typeof ch._raw === "string") {
        childRaws[ci] = ch._raw;
      } else {
        COW_COUNTERS.encodeCount++;
        const s = JSON.stringify(ch);
        try {
          Object.defineProperty(ch, "_raw", { value: s, enumerable: false, writable: false, configurable: true });
        } catch (_) {
        }
        childRaws[ci] = s;
      }
    }
    raw = '{"type":"cow_index","category":' + JSON.stringify(category) + ',"depth":' + node.depth + ',"children":[' + childRaws.join(",") + "]}";
    byteLength = utf8ByteLength(raw);
  } else {
    COW_COUNTERS.encodeCount++;
    raw = JSON.stringify(node);
    byteLength = utf8ByteLength(raw);
  }
  if (byteLength > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
    throw new Error(`STORAGE_ERROR: Packed node for ${category} exceeds 16KiB ceiling: ${byteLength} > ${COW_CONSTANTS.MAX_PAGE_CEILING_BYTES}`);
  }
  if (byteLength > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(`STORAGE_ERROR: Packed node for ${category} exceeds 30k limit: ${byteLength}`);
  }
  COW_COUNTERS.hashCount++;
  const checksum = computeChecksum2(raw);
  const pageKey = keyAllocator.allocatePageKey(generation, raw, "econ_p", checksum);
  let keyRangeEnd = "";
  let count = 0;
  if (node.type === "cow_leaf") {
    count = node.entries.length;
    keyRangeEnd = count > 0 ? node.entries[count - 1].key : "";
  } else {
    count = node.children.reduce((acc, c) => acc + c.count, 0);
    keyRangeEnd = node.children.length > 0 ? node.children[node.children.length - 1].keyRangeEnd : "";
  }
  if (timing) {
    timing.serializeHashMs = (timing.serializeHashMs || 0) + Math.max(0, safeNow() - tStart);
  }
  deepFreeze(node);
  return { pageKey, raw, byteLength, checksum, count, keyRangeEnd, node };
}
var TreeDepthShapeError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "TreeDepthShapeError";
  }
};
var JSON_ESCAPE_RE = /["\\\x00-\x1f\uD800-\uDFFF]/;
function jsonStringByteLength(str) {
  if (typeof str !== "string") return 0;
  return JSON_ESCAPE_RE.test(str) ? utf8ByteLength(JSON.stringify(str)) : utf8ByteLength(str) + 2;
}
function splitBalanced(items, maxPerGroup) {
  const n = items.length;
  if (n <= maxPerGroup) return [items];
  const groupCount = Math.ceil(n / maxPerGroup);
  const baseSize = Math.floor(n / groupCount);
  const extra = n % groupCount;
  const groups = [];
  let offset = 0;
  for (let g = 0; g < groupCount; g++) {
    const size = baseSize + (g < extra ? 1 : 0);
    groups.push(items.slice(offset, offset + size));
    offset += size;
  }
  return groups;
}
function estimateIndexPointerBytes(ptr) {
  const kLen = jsonStringByteLength(ptr.keyRangeEnd);
  const pLen = typeof ptr.pageKey === "string" ? ptr.pageKey.length : 0;
  const cLen = typeof ptr.checksum === "string" ? ptr.checksum.length : 0;
  return kLen + pLen + cLen + 80;
}
function splitIndexGroupByBytes(category, depth, group, outGroups) {
  if (group.length <= 1) {
    outGroups.push(group);
    return;
  }
  let est = 68 + jsonStringByteLength(category);
  for (let i = 0; i < group.length; i++) {
    est += estimateIndexPointerBytes(group[i]);
  }
  if (est > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES - 2048) {
    const actual = utf8ByteLength(JSON.stringify({ type: "cow_index", category, depth, children: group }));
    if (actual > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
      const mid = Math.ceil(group.length / 2);
      splitIndexGroupByBytes(category, depth, group.slice(0, mid), outGroups);
      splitIndexGroupByBytes(category, depth, group.slice(mid), outGroups);
      return;
    }
  }
  outGroups.push(group);
}
function groupIndexChildren(category, depth, pointers) {
  const fanoutGroups = splitBalanced(pointers, COW_CONSTANTS.NODE_FANOUT);
  const outGroups = [];
  for (const g of fanoutGroups) {
    splitIndexGroupByBytes(category, depth, g, outGroups);
  }
  return outGroups;
}
function packLeafEntriesChunk(category, generation, chunk, keyAllocator, outPages, timing, storagePort, leafPointers) {
  let est = 54 + jsonStringByteLength(category);
  for (let i = 0; i < chunk.length; i++) {
    const entry = chunk[i];
    est += typeof entry._bytes === "number" ? entry._bytes + 1 : utf8ByteLength(JSON.stringify(entry)) + 1;
  }
  if (chunk.length > 1 && est > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES - 1024) {
    const testLeaf = { type: "cow_leaf", category, depth: 1, entries: chunk };
    const actual = utf8ByteLength(JSON.stringify(testLeaf));
    if (actual > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
      const mid = Math.ceil(chunk.length / 2);
      packLeafEntriesChunk(category, generation, chunk.slice(0, mid), keyAllocator, outPages, timing, storagePort, leafPointers);
      packLeafEntriesChunk(category, generation, chunk.slice(mid), keyAllocator, outPages, timing, storagePort, leafPointers);
      return;
    }
  }
  const leafNode = { type: "cow_leaf", category, depth: 1, entries: chunk };
  const packed = packNode(category, generation, leafNode, keyAllocator, timing, storagePort);
  outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
  leafPointers.push({
    keyRangeEnd: packed.keyRangeEnd,
    pageKey: packed.pageKey,
    checksum: packed.checksum,
    byteLength: packed.byteLength,
    count: packed.count
  });
}
function packEntriesIntoLeafPointers(category, generation, sortedEntries, keyAllocator, outPages, timing = null, storagePort = null, options = {}) {
  if (sortedEntries.length === 0) {
    const emptyLeaf = { type: "cow_leaf", category, depth: 1, entries: [] };
    const packed = packNode(category, generation, emptyLeaf, keyAllocator, timing, storagePort);
    outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
    return [{
      keyRangeEnd: packed.keyRangeEnd,
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: 0
    }];
  }
  const leafEnvelopeOverhead = 54 + jsonStringByteLength(category);
  const balancedSplit = Boolean(options && options.balancedSplit);
  if (balancedSplit && sortedEntries.length > 1) {
    const n = sortedEntries.length;
    const prefix2 = new Array(n + 1);
    prefix2[0] = 0;
    for (let i = 0; i < n; i++) {
      const entry = sortedEntries[i];
      const est = typeof entry._bytes === "number" ? entry._bytes + 1 : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);
      prefix2[i + 1] = prefix2[i] + est;
    }
    if (leafEnvelopeOverhead + prefix2[n] <= COW_CONSTANTS.TARGET_PAGE_BYTES) {
      const leafPointers3 = [];
      packLeafEntriesChunk(category, generation, sortedEntries, keyAllocator, outPages, timing, storagePort, leafPointers3);
      return leafPointers3;
    }
    const limit = Math.max(1, COW_CONSTANTS.TARGET_PAGE_BYTES - leafEnvelopeOverhead);
    const rightmost = new Array(n);
    let r = 0;
    for (let i = 0; i < n; i++) {
      if (r < i) r = i;
      while (r + 1 < n && prefix2[r + 2] - prefix2[i] <= limit) {
        r++;
      }
      rightmost[i] = r;
    }
    const dp = new Array(n + 1);
    dp[n] = 0;
    for (let i = n - 1; i >= 0; i--) {
      dp[i] = 1 + dp[rightmost[i] + 1];
    }
    const leafPointers2 = [];
    let start = 0;
    let remLeaves = dp[0];
    while (start < n) {
      const maxEnd = rightmost[start] + 1;
      let bestCut = maxEnd;
      if (remLeaves > 1) {
        const remBytes = prefix2[n] - prefix2[start];
        const target = remBytes / remLeaves;
        let bestDiff = Infinity;
        for (let cut = start + 1; cut <= maxEnd; cut++) {
          if (dp[cut] <= remLeaves - 1) {
            const chunkBytes = prefix2[cut] - prefix2[start];
            const diff = Math.abs(chunkBytes - target);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestCut = cut;
            }
          }
        }
      } else {
        bestCut = n;
      }
      const chunk = sortedEntries.slice(start, bestCut);
      packLeafEntriesChunk(category, generation, chunk, keyAllocator, outPages, timing, storagePort, leafPointers2);
      start = bestCut;
      remLeaves--;
    }
    return leafPointers2;
  }
  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = leafEnvelopeOverhead;
  for (let i = 0; i < sortedEntries.length; i++) {
    const entry = sortedEntries[i];
    const entryEst = typeof entry._bytes === "number" ? entry._bytes + 1 : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);
    if (curEstimatedBytes + entryEst > COW_CONSTANTS.TARGET_PAGE_BYTES && curLeafEntries.length > 0) {
      packLeafEntriesChunk(category, generation, curLeafEntries, keyAllocator, outPages, timing, storagePort, leafPointers);
      curLeafEntries = [entry];
      curEstimatedBytes = leafEnvelopeOverhead + entryEst;
    } else {
      curLeafEntries.push(entry);
      curEstimatedBytes += entryEst;
    }
  }
  if (curLeafEntries.length > 0) {
    packLeafEntriesChunk(category, generation, curLeafEntries, keyAllocator, outPages, timing, storagePort, leafPointers);
  }
  return leafPointers;
}
function buildIndexLevels(category, generation, leafPointers, keyAllocator, outPages, timing = null, storagePort = null) {
  if (leafPointers.length === 1) {
    const rootPtr2 = leafPointers[0];
    return {
      pageKey: rootPtr2.pageKey,
      checksum: rootPtr2.checksum,
      byteLength: rootPtr2.byteLength,
      count: rootPtr2.count,
      depth: 1
    };
  }
  let currentLevelPointers = leafPointers;
  let currentDepth = 1;
  while (currentLevelPointers.length > 1) {
    currentDepth += 1;
    if (currentDepth > COW_CONSTANTS.MAX_TREE_DEPTH) {
      throw new Error(
        `STORAGE_ERROR: Tree depth exceeded ceiling (${currentDepth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
      );
    }
    const nextLevelPointers = [];
    const groups = groupIndexChildren(category, currentDepth, currentLevelPointers);
    for (const childrenSlice of groups) {
      const indexNode = {
        type: "cow_index",
        category,
        depth: currentDepth,
        children: childrenSlice
      };
      const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
      outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
      nextLevelPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count
      });
    }
    currentLevelPointers = nextLevelPointers;
  }
  const rootPtr = currentLevelPointers[0];
  return {
    pageKey: rootPtr.pageKey,
    checksum: rootPtr.checksum,
    byteLength: rootPtr.byteLength,
    count: rootPtr.count,
    depth: currentDepth
  };
}
function buildTreeFromEntries(category, generation, entries, keyAllocator, outPages, options = {}) {
  const timing = options?.timing || null;
  const storagePort = options?.storagePort || null;
  for (const ent of entries) {
    if (ent && typeof ent._bytes !== "number" && Object.isExtensible(ent)) {
      COW_COUNTERS.encodeCount++;
      Object.defineProperty(ent, "_bytes", {
        value: utf8ByteLength(JSON.stringify(ent)),
        writable: false,
        enumerable: false,
        configurable: true
      });
    }
  }
  const sorted = [...entries].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const leafPointers = packEntriesIntoLeafPointers(category, generation, sorted, keyAllocator, outPages, timing, storagePort);
  return buildIndexLevels(category, generation, leafPointers, keyAllocator, outPages, timing, storagePort);
}
async function buildTreeFromEntriesChunked(category, generation, entries, keyAllocator, storagePort, options = {}) {
  const sleepFn = options.sleepTicks || (async () => {
  });
  const progressFn = options.onProgress || (() => {
  });
  const batchSize = options.batchSize || 16;
  const hydrateCache = options.hydrateCache || null;
  const stagedSegmentPages = options.stagedSegmentPages || [];
  for (let sIdx = 0; sIdx < stagedSegmentPages.length; sIdx += batchSize) {
    const sBatch = stagedSegmentPages.slice(sIdx, sIdx + batchSize);
    for (const sp of sBatch) {
      storagePort.saveShard(sp.key, sp.raw);
      const rb = storagePort.loadShard(sp.key);
      if (rb !== sp.raw) {
        throw new Error(`Readback mismatch on segment page '${sp.key}' during chunked boot`);
      }
    }
    await sleepFn(1);
  }
  const sorted = [...entries].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  let nodesCreated = 0;
  let bytesEncoded = 0;
  if (sorted.length === 0) {
    const emptyLeaf = { type: "cow_leaf", category, depth: 1, entries: [] };
    const packed = packNode(category, generation, emptyLeaf, keyAllocator, null, storagePort);
    storagePort.saveShard(packed.pageKey, packed.raw);
    const rb = storagePort.loadShard(packed.pageKey);
    if (rb !== packed.raw) {
      throw new Error(`Readback mismatch on empty leaf '${packed.pageKey}'`);
    }
    progressFn({
      event: "boot_category_empty",
      category,
      nodesCreated: 1,
      bytesEncoded: packed.byteLength
    });
    return {
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: 0,
      depth: 1
    };
  }
  const leafEnvelopeOverhead = 54 + jsonStringByteLength(category);
  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = leafEnvelopeOverhead;
  const pendingLeavesToWrite = [];
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const entryEst = typeof entry._bytes === "number" ? entry._bytes + 1 : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);
    if (curEstimatedBytes + entryEst > COW_CONSTANTS.TARGET_PAGE_BYTES && curLeafEntries.length > 0) {
      const leafNode = { type: "cow_leaf", category, depth: 1, entries: curLeafEntries };
      const packed = packNode(category, generation, leafNode, keyAllocator, null, storagePort);
      pendingLeavesToWrite.push(packed);
      leafPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count
      });
      if (hydrateCache) {
        for (const ent of curLeafEntries) {
          const record = ent.isSegmented ? ent._fullRecord || ent.data || ent : ent.data;
          hydrateCache.set(ent.key, deepFreeze(record));
        }
      }
      curLeafEntries = [entry];
      curEstimatedBytes = leafEnvelopeOverhead + entryEst;
    } else {
      curLeafEntries.push(entry);
      curEstimatedBytes += entryEst;
    }
    if (pendingLeavesToWrite.length >= batchSize) {
      for (const p of pendingLeavesToWrite) {
        storagePort.saveShard(p.pageKey, p.raw);
        const rb = storagePort.loadShard(p.pageKey);
        if (rb !== p.raw) {
          throw new Error(`Readback mismatch on leaf page '${p.pageKey}' during chunked boot`);
        }
        if (COW_OPTIMIZATIONS.factorC) {
          cacheVerifiedPage(storagePort, p.pageKey, p.node, p.checksum);
        }
        nodesCreated++;
        bytesEncoded += p.byteLength;
      }
      pendingLeavesToWrite.length = 0;
      progressFn({
        event: "boot_leaf_step",
        category,
        nodesCreated,
        bytesEncoded,
        processedEntries: i + 1,
        totalEntries: sorted.length
      });
      await sleepFn(1);
    }
  }
  if (curLeafEntries.length > 0) {
    const leafNode = { type: "cow_leaf", category, depth: 1, entries: curLeafEntries };
    const packed = packNode(category, generation, leafNode, keyAllocator, null, storagePort);
    pendingLeavesToWrite.push(packed);
    leafPointers.push({
      keyRangeEnd: packed.keyRangeEnd,
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: packed.count
    });
    if (hydrateCache) {
      for (const ent of curLeafEntries) {
        const record = ent.isSegmented ? ent._fullRecord || ent.data || ent : ent.data;
        hydrateCache.set(ent.key, deepFreeze(record));
      }
    }
  }
  if (pendingLeavesToWrite.length > 0) {
    for (const p of pendingLeavesToWrite) {
      storagePort.saveShard(p.pageKey, p.raw);
      const rb = storagePort.loadShard(p.pageKey);
      if (rb !== p.raw) {
        throw new Error(`Readback mismatch on leaf page '${p.pageKey}' during chunked boot`);
      }
      if (COW_OPTIMIZATIONS.factorC) {
        cacheVerifiedPage(storagePort, p.pageKey, p.node, p.checksum);
      }
      nodesCreated++;
      bytesEncoded += p.byteLength;
    }
    pendingLeavesToWrite.length = 0;
    progressFn({
      event: "boot_leaf_step",
      category,
      nodesCreated,
      bytesEncoded,
      processedEntries: sorted.length,
      totalEntries: sorted.length
    });
    await sleepFn(1);
  }
  if (leafPointers.length === 1) {
    const rootPtr2 = leafPointers[0];
    progressFn({
      event: "boot_category_complete",
      category,
      rootKey: rootPtr2.pageKey,
      depth: 1,
      count: rootPtr2.count,
      nodesCreated,
      bytesEncoded
    });
    return {
      pageKey: rootPtr2.pageKey,
      checksum: rootPtr2.checksum,
      byteLength: rootPtr2.byteLength,
      count: rootPtr2.count,
      depth: 1
    };
  }
  let currentLevelPointers = leafPointers;
  let currentDepth = 1;
  while (currentLevelPointers.length > 1) {
    currentDepth += 1;
    if (currentDepth > COW_CONSTANTS.MAX_TREE_DEPTH) {
      throw new Error(
        `STORAGE_ERROR: Tree depth exceeded ceiling (${currentDepth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
      );
    }
    const nextLevelPointers = [];
    const pendingIndexToWrite = [];
    const groups = groupIndexChildren(category, currentDepth, currentLevelPointers);
    for (const childrenSlice of groups) {
      const indexNode = {
        type: "cow_index",
        category,
        depth: currentDepth,
        children: childrenSlice
      };
      const packed = packNode(category, generation, indexNode, keyAllocator, null, storagePort);
      pendingIndexToWrite.push(packed);
      nextLevelPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count
      });
      if (pendingIndexToWrite.length >= batchSize) {
        for (const p of pendingIndexToWrite) {
          storagePort.saveShard(p.pageKey, p.raw);
          const rb = storagePort.loadShard(p.pageKey);
          if (rb !== p.raw) {
            throw new Error(`Readback mismatch on index page '${p.pageKey}' during chunked boot`);
          }
          if (COW_OPTIMIZATIONS.factorC) {
            cacheVerifiedPage(storagePort, p.pageKey, p.node, p.checksum);
          }
          nodesCreated++;
          bytesEncoded += p.byteLength;
        }
        pendingIndexToWrite.length = 0;
        progressFn({
          event: "boot_index_step",
          category,
          depth: currentDepth,
          nodesCreated,
          bytesEncoded
        });
        await sleepFn(1);
      }
    }
    if (pendingIndexToWrite.length > 0) {
      for (const p of pendingIndexToWrite) {
        storagePort.saveShard(p.pageKey, p.raw);
        const rb = storagePort.loadShard(p.pageKey);
        if (rb !== p.raw) {
          throw new Error(`Readback mismatch on index page '${p.pageKey}' during chunked boot`);
        }
        if (COW_OPTIMIZATIONS.factorC) {
          cacheVerifiedPage(storagePort, p.pageKey, p.node, p.checksum);
        }
        nodesCreated++;
        bytesEncoded += p.byteLength;
      }
      pendingIndexToWrite.length = 0;
      progressFn({
        event: "boot_index_step",
        category,
        depth: currentDepth,
        nodesCreated,
        bytesEncoded
      });
      await sleepFn(1);
    }
    currentLevelPointers = nextLevelPointers;
  }
  const rootPtr = currentLevelPointers[0];
  progressFn({
    event: "boot_category_complete",
    category,
    rootKey: rootPtr.pageKey,
    depth: currentDepth,
    count: rootPtr.count,
    nodesCreated,
    bytesEncoded
  });
  return {
    pageKey: rootPtr.pageKey,
    checksum: rootPtr.checksum,
    byteLength: rootPtr.byteLength,
    count: rootPtr.count,
    depth: currentDepth
  };
}
function lookupRecordInTree(storagePort, rootDesc, recordKey) {
  if (!rootDesc || !rootDesc.pageKey) return null;
  let pageKey = rootDesc.pageKey;
  let expectedChecksum = rootDesc.checksum;
  let expectedDepth = rootDesc.depth;
  while (true) {
    const node = loadVerifiedPage(storagePort, pageKey, expectedChecksum, expectedDepth);
    if (node.type === "cow_leaf") {
      const found = node.entries.find((e) => e.key === recordKey);
      return found ? found : null;
    }
    if (node.type === "cow_index") {
      const child = node.children.find((c) => recordKey <= c.keyRangeEnd);
      if (!child) {
        const lastChild = node.children[node.children.length - 1];
        if (!lastChild) return null;
        pageKey = lastChild.pageKey;
        expectedChecksum = lastChild.checksum;
        expectedDepth = node.depth - 1;
      } else {
        pageKey = child.pageKey;
        expectedChecksum = child.checksum;
        expectedDepth = node.depth - 1;
      }
    } else {
      throw new Error(`STORAGE_ERROR: Unknown tree node type '${node.type}'`);
    }
  }
}
function scanAllEntriesInTree(storagePort, rootDesc) {
  if (!rootDesc || !rootDesc.pageKey) return [];
  const results = [];
  function traverse(pageKey, checksum, depth) {
    const node = loadVerifiedPage(storagePort, pageKey, checksum, depth);
    if (node.type === "cow_leaf") {
      for (const entry of node.entries) {
        results.push(entry);
      }
      return;
    }
    if (node.type === "cow_index") {
      for (const child of node.children) {
        traverse(child.pageKey, child.checksum, depth - 1);
      }
      return;
    }
    throw new Error(`STORAGE_ERROR: Unknown node type '${node.type}'`);
  }
  traverse(rootDesc.pageKey, rootDesc.checksum, rootDesc.depth);
  return results;
}
function applyTreeMutations(category, generation, rootDesc, dirtyMutations, storagePort, keyAllocator, outPages, options = {}) {
  const timing = options?.timing || null;
  const now2 = timing && timing.now ? timing.now : options?.now || getMonotonicNow;
  function safeNow() {
    try {
      const v = now2();
      return typeof v === "number" ? v : 0;
    } catch (_) {
      return 0;
    }
  }
  const tStart = timing ? safeNow() : 0;
  const sHashStart = timing ? timing.serializeHashMs || 0 : 0;
  function recordTreeTiming() {
    if (!timing) return;
    const tTotal = Math.max(0, safeNow() - tStart);
    const localSHash = Math.max(0, (timing.serializeHashMs || 0) - sHashStart);
    const localPathcopy = Math.max(0, tTotal - localSHash);
    timing.pathcopyMs = (timing.pathcopyMs || 0) + localPathcopy;
    timing.treeMs = (timing.treeMs || 0) + tTotal;
  }
  if (!dirtyMutations || dirtyMutations.size === 0) {
    return rootDesc;
  }
  if (!rootDesc || !rootDesc.pageKey) {
    const entries = [];
    for (const [key2, val] of dirtyMutations.entries()) {
      if (val !== null) {
        entries.push(val);
      }
    }
    const res = buildTreeFromEntries(category, generation, entries, keyAllocator, outPages, { timing, storagePort });
    recordTreeTiming();
    return res;
  }
  function updateSubtree(pageKey, checksum, depth, mutMap) {
    const node = loadVerifiedPage(storagePort, pageKey, checksum, depth);
    if (node.type === "cow_leaf") {
      const entryMap = /* @__PURE__ */ new Map();
      if (Array.isArray(node.entries)) {
        for (const e of node.entries) {
          entryMap.set(e.key, e);
        }
      }
      for (const [k, v] of mutMap.entries()) {
        if (v === null) {
          entryMap.delete(k);
        } else {
          entryMap.set(k, v);
        }
      }
      const updatedEntries = Array.from(entryMap.values()).sort(
        (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0
      );
      if (updatedEntries.length === 0) {
        return [];
      }
      return packEntriesIntoLeafPointers(category, generation, updatedEntries, keyAllocator, outPages, timing, storagePort, { balancedSplit: true });
    }
    if (node.type === "cow_index") {
      const childMutationsMap = /* @__PURE__ */ new Map();
      for (const [k, v] of mutMap.entries()) {
        let childIdx = node.children.findIndex((c) => k <= c.keyRangeEnd);
        if (childIdx === -1) {
          childIdx = node.children.length - 1;
        }
        if (!childMutationsMap.has(childIdx)) {
          childMutationsMap.set(childIdx, /* @__PURE__ */ new Map());
        }
        childMutationsMap.get(childIdx).set(k, v);
      }
      const newChildren = [];
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];
        const childMuts = childMutationsMap.get(i);
        if (!childMuts || childMuts.size === 0) {
          newChildren.push(child);
        } else {
          const updatedPointers = updateSubtree(child.pageKey, child.checksum, node.depth - 1, childMuts);
          for (const ptr of updatedPointers) {
            newChildren.push(ptr);
          }
        }
      }
      if (newChildren.length === 0) {
        return [];
      }
      const resultIndexPointers = [];
      const groups = groupIndexChildren(category, node.depth, newChildren);
      for (const slice of groups) {
        const indexNode = {
          type: "cow_index",
          category,
          depth: node.depth,
          children: slice
        };
        const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
        outPages.push({
          key: packed.pageKey,
          raw: packed.raw,
          byteLength: packed.byteLength,
          checksum: packed.checksum,
          node: packed.node
        });
        resultIndexPointers.push({
          keyRangeEnd: packed.keyRangeEnd,
          pageKey: packed.pageKey,
          checksum: packed.checksum,
          byteLength: packed.byteLength,
          count: packed.count
        });
      }
      return resultIndexPointers;
    }
    throw new Error(`STORAGE_ERROR: Unknown tree node type '${node.type}'`);
  }
  const outPagesStartLen = outPages.length;
  try {
    const topPointers = updateSubtree(rootDesc.pageKey, rootDesc.checksum, rootDesc.depth, dirtyMutations);
    if (topPointers.length === 0) {
      const emptyLeaf = { type: "cow_leaf", category, depth: 1, entries: [] };
      const packed = packNode(category, generation, emptyLeaf, keyAllocator, timing, storagePort);
      outPages.push({
        key: packed.pageKey,
        raw: packed.raw,
        byteLength: packed.byteLength,
        checksum: packed.checksum,
        node: packed.node
      });
      recordTreeTiming();
      return {
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: 0,
        depth: 1
      };
    }
    if (topPointers.length === 1) {
      if (rootDesc.depth > COW_CONSTANTS.MAX_TREE_DEPTH) {
        throw new TreeDepthShapeError(
          `Tree depth exceeded ceiling (${rootDesc.depth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
        );
      }
      const ptr = topPointers[0];
      recordTreeTiming();
      return {
        pageKey: ptr.pageKey,
        checksum: ptr.checksum,
        byteLength: ptr.byteLength,
        count: ptr.count,
        depth: rootDesc.depth
      };
    }
    let curPointers = topPointers;
    let curDepth = rootDesc.depth;
    while (curPointers.length > 1) {
      curDepth += 1;
      if (curDepth > COW_CONSTANTS.MAX_TREE_DEPTH) {
        throw new TreeDepthShapeError(
          `Tree depth exceeded ceiling (${curDepth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
        );
      }
      const nextPointers = [];
      const groups = groupIndexChildren(category, curDepth, curPointers);
      for (const slice of groups) {
        const indexNode = {
          type: "cow_index",
          category,
          depth: curDepth,
          children: slice
        };
        const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
        outPages.push({
          key: packed.pageKey,
          raw: packed.raw,
          byteLength: packed.byteLength,
          checksum: packed.checksum,
          node: packed.node
        });
        nextPointers.push({
          keyRangeEnd: packed.keyRangeEnd,
          pageKey: packed.pageKey,
          checksum: packed.checksum,
          byteLength: packed.byteLength,
          count: packed.count
        });
      }
      curPointers = nextPointers;
    }
    const finalRoot = curPointers[0];
    recordTreeTiming();
    return {
      pageKey: finalRoot.pageKey,
      checksum: finalRoot.checksum,
      byteLength: finalRoot.byteLength,
      count: finalRoot.count,
      depth: curDepth
    };
  } catch (err) {
    if (err instanceof TreeDepthShapeError) {
      outPages.length = outPagesStartLen;
      const verifiedEntries = scanAllEntriesInTree(storagePort, rootDesc);
      const mergedMap = /* @__PURE__ */ new Map();
      for (const entry of verifiedEntries) {
        mergedMap.set(entry.key, entry);
      }
      for (const [k, v] of dirtyMutations.entries()) {
        if (v === null) {
          mergedMap.delete(k);
        } else {
          mergedMap.set(k, v);
        }
      }
      const rebuilt = buildTreeFromEntries(
        category,
        generation,
        Array.from(mergedMap.values()),
        keyAllocator,
        outPages,
        { timing, storagePort }
      );
      recordTreeTiming();
      return rebuilt;
    }
    throw err;
  }
}
var INIT_H1 = 2166136261;
var INIT_H2 = 2654435769;
var CHECKPOINT_INTERVAL = 1024;
var MAX_CACHED_RECORDS = 32;
var MAX_RECORD_CHARS = 65536;
var allocatorChecksumCaches = /* @__PURE__ */ new WeakMap();
var fallbackRecordChecksumCache = /* @__PURE__ */ new Map();
var CHECKSUM_PREFIX_COUNTERS = {
  processedCodeUnits: 0,
  savedCodeUnits: 0,
  fullHashCount: 0,
  prefixReuseCount: 0,
  exactMatchCount: 0
};
function getAllocatorRecordCache(keyAllocator) {
  if (!keyAllocator) return fallbackRecordChecksumCache;
  if (typeof keyAllocator === "object" || typeof keyAllocator === "function") {
    let cache = allocatorChecksumCaches.get(keyAllocator);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      allocatorChecksumCaches.set(keyAllocator, cache);
    }
    return cache;
  }
  return fallbackRecordChecksumCache;
}
function cacheRecordEntry(keyAllocator, recordKey, entry) {
  const cache = getAllocatorRecordCache(keyAllocator);
  if (cache.has(recordKey)) {
    cache.delete(recordKey);
  }
  cache.set(recordKey, entry);
  if (cache.size > MAX_CACHED_RECORDS) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
}
var allocatorSegmentEncodings = /* @__PURE__ */ new WeakMap();
var fallbackSegmentEncodings = /* @__PURE__ */ new Map();
var MAX_CACHED_SEGMENT_RECORDS = 32;
function getAllocatorSegmentEncodings(keyAllocator) {
  if (!keyAllocator) return fallbackSegmentEncodings;
  if (typeof keyAllocator === "object" || typeof keyAllocator === "function") {
    let cache = allocatorSegmentEncodings.get(keyAllocator);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      allocatorSegmentEncodings.set(keyAllocator, cache);
    }
    return cache;
  }
  return fallbackSegmentEncodings;
}
function computeRecordChecksumWithCheckpoints(recordKey, raw, keyAllocator = null) {
  if (typeof raw !== "string") {
    throw new TypeError("raw payload must be a string");
  }
  const len = raw.length;
  const imul = Math.imul;
  const key2 = typeof recordKey === "string" ? recordKey : "";
  const cache = getAllocatorRecordCache(keyAllocator);
  const entry = key2 ? cache.get(key2) : null;
  if (entry && entry.raw === raw) {
    CHECKSUM_PREFIX_COUNTERS.exactMatchCount++;
    CHECKSUM_PREFIX_COUNTERS.savedCodeUnits += len;
    cache.delete(key2);
    cache.set(key2, entry);
    return entry.checksum;
  }
  let matchOffset = 0;
  let h1 = INIT_H1;
  let h2 = INIT_H2;
  const newCheckpoints = [];
  if (entry && entry.raw && Array.isArray(entry.checkpoints) && entry.checkpoints.length > 0) {
    let bestCp = null;
    let low = 0;
    let high = entry.checkpoints.length - 1;
    while (low <= high) {
      const mid = low + high >> 1;
      const cp = entry.checkpoints[mid];
      if (len >= cp.offset && entry.raw.length >= cp.offset) {
        if (raw.slice(0, cp.offset) === entry.raw.slice(0, cp.offset)) {
          bestCp = cp;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      } else {
        high = mid - 1;
      }
    }
    if (bestCp !== null) {
      matchOffset = bestCp.offset;
      h1 = bestCp.h1;
      h2 = bestCp.h2;
      CHECKSUM_PREFIX_COUNTERS.prefixReuseCount++;
      CHECKSUM_PREFIX_COUNTERS.savedCodeUnits += matchOffset;
      for (let i = 0; i < entry.checkpoints.length; i++) {
        const cp = entry.checkpoints[i];
        if (cp.offset <= matchOffset) {
          newCheckpoints.push(cp);
        } else {
          break;
        }
      }
    } else {
      CHECKSUM_PREFIX_COUNTERS.fullHashCount++;
    }
  } else {
    CHECKSUM_PREFIX_COUNTERS.fullHashCount++;
  }
  CHECKSUM_PREFIX_COUNTERS.processedCodeUnits += len - matchOffset;
  let currentOffset = matchOffset;
  while (currentOffset < len) {
    const nextBoundary = Math.min(
      len,
      (Math.floor(currentOffset / CHECKPOINT_INTERVAL) + 1) * CHECKPOINT_INTERVAL
    );
    const unrolled = currentOffset + (nextBoundary - currentOffset & ~7);
    for (; currentOffset < unrolled; currentOffset += 8) {
      let c = raw.charCodeAt(currentOffset);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 1);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 2);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 3);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 4);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 5);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 6);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 7);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    }
    for (; currentOffset < nextBoundary; currentOffset++) {
      const c = raw.charCodeAt(currentOffset);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    }
    if (currentOffset % CHECKPOINT_INTERVAL === 0) {
      newCheckpoints.push({
        offset: currentOffset,
        h1,
        h2
      });
    }
  }
  const checksum = (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
  if (key2 && len <= MAX_RECORD_CHARS) {
    cacheRecordEntry(keyAllocator, key2, {
      raw,
      checkpoints: newCheckpoints,
      checksum
    });
  }
  return checksum;
}
function splitRawRecordIntoChunks(raw, recordKey, cachedRecord = null) {
  const rawChunks = [];
  let idx = 0;
  while (idx < raw.length) {
    if (idx >= raw.length) break;
    const previousChunk = cachedRecord?.chunks?.[rawChunks.length];
    if (FOCUSED_OPTIMIZATIONS.enabled && previousChunk && cachedRecord.offsets?.[rawChunks.length] === idx && cachedRecord.raw.length - idx > 2400 && raw.length - idx > 2400 && cachedRecord.raw.slice(idx, idx + 2400) === raw.slice(idx, idx + 2400)) {
      rawChunks.push(previousChunk);
      idx += previousChunk.length;
      continue;
    }
    const maxCandidateLen = Math.min(2400, raw.length - idx);
    let cut = idx + maxCandidateLen;
    if (cut < raw.length) {
      const minSearch = Math.max(idx + 1, cut - 600);
      const searchWindow = raw.slice(minSearch, cut);
      const d1 = '},{"';
      const idxD1 = searchWindow.lastIndexOf(d1);
      if (idxD1 !== -1) {
        cut = minSearch + idxD1 + 2;
      } else {
        const d2 = ',"';
        const idxD2 = searchWindow.lastIndexOf(d2);
        if (idxD2 !== -1) {
          cut = minSearch + idxD2 + 1;
        } else {
          const idxComma = searchWindow.lastIndexOf(",");
          if (idxComma !== -1) {
            cut = minSearch + idxComma + 1;
          }
        }
      }
      const code = raw.charCodeAt(cut - 1);
      if (code >= 55296 && code <= 56319) {
        cut--;
      }
    }
    let chunkData = raw.slice(idx, cut);
    if (cut - idx > 1800) {
      COW_COUNTERS.encodeCount++;
      let testRaw = JSON.stringify({
        type: "segment",
        recordKey,
        segmentIndex: rawChunks.length,
        totalSegments: 9999,
        chunkBytes: utf8ByteLength(chunkData),
        data: chunkData
      });
      while (utf8ByteLength(testRaw) > COW_CONSTANTS.MAX_SEGMENT_BYTES && cut > idx + 50) {
        cut = Math.floor(idx + (cut - idx) * 0.85);
        const code = raw.charCodeAt(cut - 1);
        if (code >= 55296 && code <= 56319) {
          cut--;
        }
        chunkData = raw.slice(idx, cut);
        COW_COUNTERS.encodeCount++;
        testRaw = JSON.stringify({
          type: "segment",
          recordKey,
          segmentIndex: rawChunks.length,
          totalSegments: 9999,
          chunkBytes: utf8ByteLength(chunkData),
          data: chunkData
        });
      }
    }
    rawChunks.push(chunkData);
    idx = cut;
  }
  return rawChunks;
}
function segmentRecord(recordKey, record, generation, keyAllocator, existingDescriptor = null, storagePort = null, options = null) {
  let raw;
  let totalBytes;
  let totalChecksum;
  if (options && typeof options.encodedPayload === "string") {
    raw = options.encodedPayload;
    totalBytes = typeof options.byteLength === "number" ? options.byteLength : utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey, raw, keyAllocator);
  } else {
    COW_COUNTERS.encodeCount++;
    raw = JSON.stringify(record);
    totalBytes = utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey, raw, keyAllocator);
  }
  const segCache = COW_OPTIMIZATIONS.factorA ? getAllocatorSegmentEncodings(keyAllocator) : null;
  const cachedRecord = COW_OPTIMIZATIONS.factorA && segCache ? segCache.get(recordKey) : null;
  const rawChunks = splitRawRecordIntoChunks(raw, recordKey, cachedRecord);
  const totalSegments = rawChunks.length;
  const segmentPages = [];
  const segmentKeys = [];
  const newCachedSegments = [];
  for (let i = 0; i < rawChunks.length; i++) {
    const chunkData = rawChunks[i];
    let segRaw = null;
    let segBytes = null;
    let reusedKey = null;
    let segChecksum = null;
    if (COW_OPTIMIZATIONS.factorA && cachedRecord && cachedRecord.totalSegments === totalSegments && cachedRecord.segments[i] && cachedRecord.segments[i].chunkData === chunkData) {
      const cachedSeg = cachedRecord.segments[i];
      segRaw = cachedSeg.segRaw;
      segBytes = cachedSeg.segBytes;
      segChecksum = cachedSeg.checksum;
      if (existingDescriptor && existingDescriptor.isSegmented && Array.isArray(existingDescriptor.segmentKeys) && i < existingDescriptor.segmentKeys.length && storagePort) {
        const candidateKey = existingDescriptor.segmentKeys[i];
        if (candidateKey === cachedSeg.segKey || parseKey(candidateKey)) {
          const existingRaw = storagePort.loadShard(candidateKey);
          if (existingRaw === segRaw) {
            reusedKey = candidateKey;
          }
        }
      }
    } else {
      const segPayload = {
        type: "segment",
        recordKey,
        segmentIndex: i,
        totalSegments,
        chunkBytes: utf8ByteLength(chunkData),
        data: chunkData
      };
      COW_COUNTERS.encodeCount++;
      segRaw = JSON.stringify(segPayload);
      segBytes = utf8ByteLength(segRaw);
      if (segBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
        throw new Error(
          `SEGMENTATION_ERROR: Segment ${i} for record ${recordKey} exceeds ${COW_CONSTANTS.MAX_SEGMENT_BYTES} bytes (${segBytes})`
        );
      }
      if (existingDescriptor && existingDescriptor.isSegmented && Array.isArray(existingDescriptor.segmentKeys) && i < existingDescriptor.segmentKeys.length && storagePort) {
        const candidateKey = existingDescriptor.segmentKeys[i];
        const parsed = parseKey(candidateKey);
        if (parsed) {
          const existingRaw = storagePort.loadShard(candidateKey);
          if (existingRaw === segRaw) {
            reusedKey = candidateKey;
          }
        }
      }
    }
    if (reusedKey) {
      segmentKeys.push(reusedKey);
      if (COW_OPTIMIZATIONS.factorA) {
        newCachedSegments.push({
          chunkData,
          segRaw,
          segBytes,
          checksum: segChecksum || (cachedRecord?.segments[i]?.checksum ?? null),
          segKey: reusedKey
        });
      }
    } else {
      if (!FOCUSED_OPTIMIZATIONS.enabled || segChecksum === null) {
        COW_COUNTERS.hashCount++;
        segChecksum = computeChecksum2(segRaw);
      }
      const segKey = keyAllocator.allocateSegmentKey(generation, segRaw, segChecksum);
      segmentKeys.push(segKey);
      segmentPages.push({
        key: segKey,
        raw: segRaw,
        byteLength: segBytes,
        checksum: segChecksum
      });
      if (COW_OPTIMIZATIONS.factorA) {
        newCachedSegments.push({
          chunkData,
          segRaw,
          segBytes,
          checksum: segChecksum,
          segKey
        });
      }
    }
  }
  if (COW_OPTIMIZATIONS.factorA && segCache) {
    let chunkOffset = 0;
    const offsets = rawChunks.map((chunk) => {
      const offset = chunkOffset;
      chunkOffset += chunk.length;
      return offset;
    });
    if (segCache.has(recordKey)) segCache.delete(recordKey);
    segCache.set(recordKey, {
      raw,
      chunks: raw.length <= MAX_RECORD_CHARS ? rawChunks : null,
      offsets: raw.length <= MAX_RECORD_CHARS ? offsets : null,
      totalSegments,
      segments: newCachedSegments
    });
    if (segCache.size > MAX_CACHED_SEGMENT_RECORDS) {
      const oldest = segCache.keys().next().value;
      segCache.delete(oldest);
    }
  }
  const descriptor = {
    key: recordKey,
    isSegmented: true,
    segmentKeys,
    totalBytes,
    checksum: totalChecksum
  };
  COW_COUNTERS.encodeCount++;
  descriptor._bytes = utf8ByteLength(JSON.stringify(descriptor));
  return {
    descriptor,
    segmentPages
  };
}
function reassembleSegmentedRecord(descriptor, storagePort) {
  if (!descriptor || !descriptor.isSegmented || !Array.isArray(descriptor.segmentKeys)) {
    throw new TypeError("Invalid segmented record descriptor");
  }
  let fullString = "";
  for (let i = 0; i < descriptor.segmentKeys.length; i++) {
    const segKey = descriptor.segmentKeys[i];
    const segRaw = storagePort.loadShard(segKey);
    if (segRaw === null) {
      throw new Error(`SEGMENTATION_ERROR: Missing segment ${i} (key: '${segKey}') for record ${descriptor.key}`);
    }
    let parsed;
    try {
      parsed = JSON.parse(segRaw);
    } catch (e) {
      throw new Error(`SEGMENTATION_ERROR: Malformed segment ${i} (key: '${segKey}'): ${e}`);
    }
    if (parsed.type !== "segment" || parsed.segmentIndex !== i || parsed.recordKey !== descriptor.key) {
      throw new Error(`SEGMENTATION_ERROR: Corrupted segment header for key '${segKey}'`);
    }
    fullString += parsed.data;
  }
  const actualBytes = utf8ByteLength(fullString);
  if (actualBytes !== descriptor.totalBytes) {
    throw new Error(
      `SEGMENTATION_ERROR: Total byte length mismatch for ${descriptor.key} (expected ${descriptor.totalBytes}, got ${actualBytes})`
    );
  }
  const actualChecksum = computeChecksum2(fullString);
  if (actualChecksum !== descriptor.checksum) {
    throw new Error(
      `SEGMENTATION_ERROR: Checksum mismatch for ${descriptor.key} (expected ${descriptor.checksum}, got ${actualChecksum})`
    );
  }
  return JSON.parse(fullString);
}
var AmbiguousPublicationError = class extends Error {
  /**
   * @param {string} message
   * @param {string} candidateRootKey
   * @param {string | null} previousRootKey
   * @param {any} [dualEvidence]
   */
  constructor(message, candidateRootKey, previousRootKey, dualEvidence = null) {
    super(message);
    this.name = "AmbiguousPublicationError";
    this.outcome = PUBLICATION_OUTCOMES.AMBIGUOUS;
    this.candidateRootKey = candidateRootKey;
    this.previousRootKey = previousRootKey;
    this.dualEvidence = dualEvidence;
  }
};
var ExecutionFence = class {
  constructor() {
    this._isFenced = false;
    this._fenceReason = "";
    this._dualEvidence = null;
  }
  isFenced() {
    return this._isFenced;
  }
  getReason() {
    return this._fenceReason;
  }
  getDualEvidence() {
    return this._dualEvidence;
  }
  /**
   * Enters fail-closed execution fence.
   * @param {string} reason
   * @param {any} [dualEvidence]
   */
  fence(reason, dualEvidence = null) {
    this._isFenced = true;
    this._fenceReason = reason;
    this._dualEvidence = dualEvidence;
  }
  clearFence() {
    this._isFenced = false;
    this._fenceReason = "";
    this._dualEvidence = null;
  }
  assertNotFenced() {
    if (this._isFenced) {
      throw new Error(
        `EXECUTION_FENCED: Economic engine is fenced due to ambiguous publication state: ${this._fenceReason}`
      );
    }
  }
};
function safeTimestamp(clockFn) {
  try {
    const t = clockFn();
    return typeof t === "number" ? t : 0;
  } catch (_) {
    return 0;
  }
}
function deepFreeze2(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key2 of Object.keys(obj)) {
    deepFreeze2(obj[key2]);
  }
  return obj;
}
var ROOT_TOTAL_FIELDS = Object.freeze([
  "reserveDiamonds",
  "withdrawalBurnCoins",
  "marketTaxBurnCoins",
  "ticketBurnCoins",
  "otherFeeBurnCoins",
  "jobHeldCoins",
  "lotteryPotCoins",
  "lotteryReservedCoins",
  "lotteryClaimsCoins",
  "publicHeldCoins",
  "marketTaxSplitBit"
]);
function extractTotalsSnapshot(root) {
  const snapshot = {};
  for (const f of ROOT_TOTAL_FIELDS) {
    snapshot[f] = root[f] ?? 0;
  }
  return snapshot;
}
function extractCategoryDescriptors(categoryRoots) {
  if (!categoryRoots || typeof categoryRoots !== "object") return null;
  const snapshot = {};
  for (const [prefix2, desc] of Object.entries(categoryRoots)) {
    if (desc && typeof desc === "object") {
      snapshot[prefix2] = {
        pageKey: desc.pageKey,
        checksum: desc.checksum,
        depth: desc.depth,
        count: desc.count
      };
    }
  }
  return snapshot;
}
var opaqueEncodedRoots = /* @__PURE__ */ new WeakMap();
function createEncodedRoot(masterRoot, keyAllocator, generation = null) {
  if (!masterRoot || typeof masterRoot !== "object") {
    throw new TypeError("STORAGE_ERROR: Invalid masterRoot provided to createEncodedRoot");
  }
  if (!keyAllocator || typeof keyAllocator.allocateRootKey !== "function") {
    throw new TypeError("STORAGE_ERROR: Invalid keyAllocator provided to createEncodedRoot");
  }
  const gen = Number.isSafeInteger(generation) ? generation : masterRoot.generation;
  if (!Number.isSafeInteger(gen) || gen < 0) {
    throw new TypeError(`STORAGE_ERROR: Invalid generation provided to createEncodedRoot (${gen})`);
  }
  const candidate = Object.isFrozen(masterRoot) ? { ...masterRoot } : masterRoot;
  candidate.generation = gen;
  delete candidate.pageKey;
  COW_COUNTERS.encodeCount++;
  const rootRaw = JSON.stringify(candidate);
  const rootBytes = utf8ByteLength(rootRaw);
  COW_COUNTERS.hashCount++;
  const rootChecksum = computeChecksum2(rootRaw);
  const rootKey = keyAllocator.allocateRootKey(gen, rootRaw, rootChecksum);
  candidate.pageKey = rootKey;
  deepFreeze2(candidate);
  const descriptor = {
    rootRaw,
    byteLength: rootBytes,
    checksum: rootChecksum,
    rootKey,
    generation: gen,
    phase: candidate.phase || "FINAL",
    seqHWM: candidate.seqHWM,
    totals: Object.freeze(extractTotalsSnapshot(candidate)),
    categoryRoots: extractCategoryDescriptors(candidate.categoryRoots)
  };
  opaqueEncodedRoots.set(candidate, descriptor);
  if (masterRoot !== candidate && !Object.isFrozen(masterRoot)) {
    masterRoot.pageKey = rootKey;
    deepFreeze2(masterRoot);
    opaqueEncodedRoots.set(masterRoot, descriptor);
  }
  return {
    candidate,
    masterRoot: candidate,
    rootKey,
    rootRaw,
    rootBytes,
    bytes: rootBytes,
    rootChecksum,
    hash: rootChecksum,
    checksum: rootChecksum
  };
}
function publishCandidateRoot(storagePort, candidateMasterRoot, candidateRootKey, candidatePages, previousMeta, fence, options = {}) {
  fence.assertNotFenced();
  if (!candidateMasterRoot || typeof candidateMasterRoot !== "object") {
    throw new TypeError("STORAGE_ERROR: Invalid candidateMasterRoot");
  }
  if (!candidateRootKey || typeof candidateRootKey !== "string") {
    throw new TypeError("STORAGE_ERROR: Invalid candidateRootKey");
  }
  if (options && options.candidateRootKey && options.candidateRootKey !== candidateRootKey) {
    throw new Error(
      `STORAGE_ERROR: candidateRootKey option mismatch (expected '${candidateRootKey}', got '${options.candidateRootKey}')`
    );
  }
  if (!Object.isFrozen(candidateMasterRoot)) {
    candidateMasterRoot.pageKey = candidateRootKey;
  } else if (candidateMasterRoot.pageKey && candidateMasterRoot.pageKey !== candidateRootKey) {
    throw new Error(
      `STORAGE_ERROR: candidateRootKey mismatch with candidateMasterRoot.pageKey (expected '${candidateRootKey}', got '${candidateMasterRoot.pageKey}')`
    );
  }
  const now2 = options && options.now ? options.now : getMonotonicNow;
  const safeNow = options.detailedTiming === false ? () => 0 : () => safeTimestamp(now2);
  const writtenKeys = [];
  let candidateRootRaw;
  let candidateRootBytes;
  let candidateRootChecksum;
  const opaque = opaqueEncodedRoots.get(candidateMasterRoot);
  const hasOptionsRaw = options && typeof options.rootRaw === "string";
  if (opaque) {
    if (hasOptionsRaw && options.rootRaw !== opaque.rootRaw) {
      throw new Error(
        `STORAGE_ERROR: rootRaw option mismatch (expected '${opaque.rootRaw}', got '${options.rootRaw}')`
      );
    }
    if (opaque.rootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: candidateRootKey mismatch with preencoded rootKey (expected '${opaque.rootKey}', got '${candidateRootKey}')`
      );
    }
    if (opaque.generation !== candidateMasterRoot.generation) {
      throw new Error(
        `STORAGE_ERROR: generation mismatch with preencoded root (expected ${opaque.generation}, got ${candidateMasterRoot.generation})`
      );
    }
    if (opaque.phase !== (candidateMasterRoot.phase || "FINAL")) {
      throw new Error(
        `STORAGE_ERROR: phase mismatch with preencoded root (expected '${opaque.phase}', got '${candidateMasterRoot.phase}')`
      );
    }
    if (opaque.seqHWM !== void 0 && candidateMasterRoot.seqHWM !== void 0 && opaque.seqHWM !== candidateMasterRoot.seqHWM) {
      throw new Error(
        `STORAGE_ERROR: seqHWM mismatch with preencoded root (expected ${opaque.seqHWM}, got ${candidateMasterRoot.seqHWM})`
      );
    }
    if (opaque.totals) {
      for (const f of ROOT_TOTAL_FIELDS) {
        if ((candidateMasterRoot[f] ?? 0) !== (opaque.totals[f] ?? 0)) {
          throw new Error(
            `STORAGE_ERROR: rootRaw total mismatch for ${f} (${opaque.totals[f]} !== ${candidateMasterRoot[f]})`
          );
        }
      }
    }
    if (opaque.categoryRoots && candidateMasterRoot.categoryRoots) {
      for (const prefix2 of Object.keys(opaque.categoryRoots)) {
        const curDesc = candidateMasterRoot.categoryRoots[prefix2];
        const origDesc = opaque.categoryRoots[prefix2];
        if (!curDesc && origDesc) {
          throw new Error(`STORAGE_ERROR: categoryRoots mismatch with preencoded root: missing ${prefix2}`);
        }
        if (curDesc && origDesc) {
          if (curDesc.pageKey !== origDesc.pageKey || curDesc.checksum !== origDesc.checksum) {
            throw new Error(`STORAGE_ERROR: categoryRoots mismatch with preencoded root for ${prefix2}`);
          }
        }
      }
    }
    if (options && typeof options.rootBytes === "number" && options.rootBytes !== opaque.byteLength) {
      throw new Error(
        `STORAGE_ERROR: rootBytes option mismatch (${options.rootBytes} !== ${opaque.byteLength})`
      );
    }
    if (options && typeof options.rootChecksum === "string" && options.rootChecksum !== opaque.checksum) {
      throw new Error(
        `STORAGE_ERROR: rootChecksum option mismatch (${options.rootChecksum} !== ${opaque.checksum})`
      );
    }
    if (options && options.candidateRootKey && options.candidateRootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: candidateRootKey option mismatch (expected '${candidateRootKey}', got '${options.candidateRootKey}')`
      );
    }
    candidateRootRaw = opaque.rootRaw;
    candidateRootBytes = opaque.byteLength;
    candidateRootChecksum = opaque.checksum;
  } else if (hasOptionsRaw) {
    candidateRootRaw = options.rootRaw;
    const actualBytes = utf8ByteLength(candidateRootRaw);
    if (typeof options.rootBytes === "number" && options.rootBytes !== actualBytes) {
      throw new Error(
        `STORAGE_ERROR: rootBytes option mismatch (${options.rootBytes} !== ${actualBytes})`
      );
    }
    candidateRootBytes = actualBytes;
    COW_COUNTERS.hashCount++;
    const actualChecksum = computeChecksum2(candidateRootRaw);
    if (typeof options.rootChecksum === "string" && options.rootChecksum !== actualChecksum) {
      throw new Error(
        `STORAGE_ERROR: rootChecksum option mismatch (${options.rootChecksum} !== ${actualChecksum})`
      );
    }
    candidateRootChecksum = actualChecksum;
    if (options.candidateRootKey && options.candidateRootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: candidateRootKey option mismatch (expected '${candidateRootKey}', got '${options.candidateRootKey}')`
      );
    }
    let parsedRoot;
    try {
      parsedRoot = JSON.parse(candidateRootRaw);
    } catch (err) {
      throw new Error(`STORAGE_ERROR: Corrupted candidate rootRaw JSON: ${err}`);
    }
    if (parsedRoot.generation !== candidateMasterRoot.generation) {
      throw new Error(
        `STORAGE_ERROR: rootRaw generation mismatch (${parsedRoot.generation} !== ${candidateMasterRoot.generation})`
      );
    }
    if (parsedRoot.pageKey && parsedRoot.pageKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: rootRaw pageKey mismatch (expected '${candidateRootKey}', got '${parsedRoot.pageKey}')`
      );
    }
    if (parsedRoot.currentRootKey && parsedRoot.currentRootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: rootRaw currentRootKey mismatch (expected '${candidateRootKey}', got '${parsedRoot.currentRootKey}')`
      );
    }
    if (parsedRoot.phase && candidateMasterRoot.phase && parsedRoot.phase !== candidateMasterRoot.phase) {
      throw new Error(
        `STORAGE_ERROR: rootRaw phase mismatch (${parsedRoot.phase} !== ${candidateMasterRoot.phase})`
      );
    }
    if (parsedRoot.schemaVersion !== candidateMasterRoot.schemaVersion || parsedRoot.layout !== candidateMasterRoot.layout) {
      throw new Error("STORAGE_ERROR: rootRaw schema/layout mismatch");
    }
    for (const f of ROOT_TOTAL_FIELDS) {
      if (candidateMasterRoot[f] !== void 0 && parsedRoot[f] !== candidateMasterRoot[f]) {
        throw new Error(
          `STORAGE_ERROR: rootRaw total mismatch for ${f} (${parsedRoot[f]} !== ${candidateMasterRoot[f]})`
        );
      }
    }
  } else {
    COW_COUNTERS.encodeCount++;
    candidateRootRaw = JSON.stringify(candidateMasterRoot);
    candidateRootBytes = utf8ByteLength(candidateRootRaw);
    COW_COUNTERS.hashCount++;
    candidateRootChecksum = computeChecksum2(candidateRootRaw);
  }
  if (candidateRootBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(
      `STORAGE_ERROR: Master root exceeds property limit (${candidateRootBytes} > ${COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES})`
    );
  }
  const tPagesStart = safeNow();
  for (const page of candidatePages) {
    try {
      COW_COUNTERS.pageWriteCount++;
      storagePort.saveShard(page.key, page.raw);
    } catch (err) {
      return {
        outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
        meta: previousMeta,
        writtenKeys,
        error: err
      };
    }
    writtenKeys.push(page.key);
    const readback = storagePort.loadShard(page.key);
    if (readback !== page.raw) {
      return {
        outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
        meta: previousMeta,
        writtenKeys,
        error: new Error(`Readback mismatch on child page '${page.key}'`)
      };
    }
  }
  const pagePublishReadbackMs = Math.max(0, safeNow() - tPagesStart);
  const tRootStart = safeNow();
  try {
    COW_COUNTERS.pageWriteCount++;
    storagePort.saveShard(candidateRootKey, candidateRootRaw);
  } catch (err) {
    return {
      outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
      meta: previousMeta,
      writtenKeys,
      error: err
    };
  }
  writtenKeys.push(candidateRootKey);
  const readMaster = storagePort.loadShard(candidateRootKey);
  if (readMaster !== candidateRootRaw) {
    return {
      outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
      meta: previousMeta,
      writtenKeys,
      error: new Error(`Readback mismatch on master root '${candidateRootKey}'`)
    };
  }
  const rootPublishReadbackMs = Math.max(0, safeNow() - tRootStart);
  const tMetaStart = safeNow();
  const candidateMeta = {
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: candidateMasterRoot.generation,
    phase: candidateMasterRoot.phase || "FINAL",
    currentRootKey: candidateRootKey,
    previousRootKey: previousMeta ? previousMeta.currentRootKey : null,
    rootChecksum: candidateRootChecksum,
    rootByteLength: candidateRootBytes
  };
  COW_COUNTERS.encodeCount++;
  const candidateMetaRaw = JSON.stringify(candidateMeta);
  let metaWriteThrew = false;
  let metaWriteError = null;
  try {
    COW_COUNTERS.pageWriteCount++;
    storagePort.saveShard("econ_meta", candidateMetaRaw);
  } catch (err) {
    metaWriteThrew = true;
    metaWriteError = err;
  }
  let readMeta = null;
  try {
    readMeta = storagePort.loadShard("econ_meta");
  } catch (readErr) {
    fence.fence(
      `Failed to read back econ_meta after write: ${readErr}`,
      { previousMeta, candidateMeta, candidateMasterRoot }
    );
    throw new AmbiguousPublicationError(
      `AMBIGUOUS publication: readback of econ_meta failed: ${readErr}`,
      candidateRootKey,
      previousMeta ? previousMeta.currentRootKey : null,
      { previousMeta, candidateMeta }
    );
  }
  const metaPublishReadbackMs = Math.max(0, safeNow() - tMetaStart);
  if (readMeta === candidateMetaRaw) {
    writtenKeys.push("econ_meta");
    return {
      outcome: PUBLICATION_OUTCOMES.COMMITTED,
      meta: candidateMeta,
      writtenKeys,
      timing: {
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs: pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs
      }
    };
  }
  const previousMetaRaw = previousMeta ? JSON.stringify(previousMeta) : null;
  if (!metaWriteThrew && previousMetaRaw && readMeta === previousMetaRaw) {
    return {
      outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
      meta: previousMeta,
      writtenKeys,
      timing: {
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs: pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs
      }
    };
  }
  const fenceMsg = metaWriteThrew ? `Write threw (${metaWriteError}) and readback did not confirm COMMITTED` : `Readback mismatch on econ_meta (unexpected state: ${readMeta})`;
  fence.fence(fenceMsg, { previousMeta, candidateMeta, candidateMasterRoot });
  throw new AmbiguousPublicationError(
    `AMBIGUOUS publication: ${fenceMsg}`,
    candidateRootKey,
    previousMeta ? previousMeta.currentRootKey : null,
    { previousMeta, candidateMeta }
  );
}
function recoverPublicationState(storagePort) {
  const metaRaw = storagePort.loadShard("econ_meta");
  if (metaRaw === null) {
    return null;
  }
  let meta;
  try {
    meta = JSON.parse(metaRaw);
  } catch (e) {
    throw new Error(`RECOVERY_ERROR: Malformed econ_meta JSON: ${e}`);
  }
  if (meta.schemaVersion !== COW_CONSTANTS.SCHEMA_VERSION) {
    throw new Error(`RECOVERY_ERROR: Unsupported schemaVersion ${meta.schemaVersion}; expected 3`);
  }
  if (meta.layout !== COW_CONSTANTS.LAYOUT_DISCRIMINATOR) {
    throw new Error(`RECOVERY_ERROR: Unknown layout '${meta.layout}'; expected '${COW_CONSTANTS.LAYOUT_DISCRIMINATOR}'`);
  }
  const rootRaw = storagePort.loadShard(meta.currentRootKey);
  if (rootRaw === null) {
    throw new Error(`RECOVERY_ERROR: Missing currentRootKey '${meta.currentRootKey}'`);
  }
  const actualBytes = utf8ByteLength(rootRaw);
  if (meta.rootByteLength && actualBytes !== meta.rootByteLength) {
    throw new Error(`RECOVERY_ERROR: Root byte length mismatch (expected ${meta.rootByteLength}, got ${actualBytes})`);
  }
  const actualChecksum = computeChecksum2(rootRaw);
  if (actualChecksum !== meta.rootChecksum) {
    throw new Error(`RECOVERY_ERROR: Root checksum mismatch (expected ${meta.rootChecksum}, got ${actualChecksum})`);
  }
  let masterRoot;
  try {
    masterRoot = JSON.parse(rootRaw);
  } catch (e) {
    throw new Error(`RECOVERY_ERROR: Corrupted master root JSON: ${e}`);
  }
  if (masterRoot.pageKey && masterRoot.pageKey !== meta.currentRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded pageKey mismatch in master root (expected '${meta.currentRootKey}', got '${masterRoot.pageKey}')`
    );
  }
  if (masterRoot.currentRootKey && masterRoot.currentRootKey !== meta.currentRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded currentRootKey mismatch in master root (expected '${meta.currentRootKey}', got '${masterRoot.currentRootKey}')`
    );
  }
  masterRoot.pageKey = meta.currentRootKey;
  let previousMasterRoot = null;
  if (meta.previousRootKey) {
    const prevRaw = storagePort.loadShard(meta.previousRootKey);
    if (prevRaw === null) {
      throw new Error(`RECOVERY_ERROR: Missing previousRootKey '${meta.previousRootKey}'`);
    }
    const prevBytes = utf8ByteLength(prevRaw);
    if (prevBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
      throw new Error(`RECOVERY_ERROR: Previous root exceeds property limit (${prevBytes} > 29999)`);
    }
    try {
      previousMasterRoot = JSON.parse(prevRaw);
    } catch (e) {
      throw new Error(`RECOVERY_ERROR: Corrupted previous master root JSON: ${e}`);
    }
    if (previousMasterRoot.schemaVersion !== COW_CONSTANTS.SCHEMA_VERSION || previousMasterRoot.layout !== COW_CONSTANTS.LAYOUT_DISCRIMINATOR) {
      throw new Error("RECOVERY_ERROR: Invalid schemaVersion or layout in previous master root");
    }
    if (previousMasterRoot.pageKey && previousMasterRoot.pageKey !== meta.previousRootKey) {
      throw new Error(
        `RECOVERY_ERROR: Embedded pageKey mismatch in previous master root (expected '${meta.previousRootKey}', got '${previousMasterRoot.pageKey}')`
      );
    }
    if (previousMasterRoot.currentRootKey && previousMasterRoot.currentRootKey !== meta.previousRootKey) {
      throw new Error(
        `RECOVERY_ERROR: Embedded currentRootKey mismatch in previous master root (expected '${meta.previousRootKey}', got '${previousMasterRoot.currentRootKey}')`
      );
    }
    previousMasterRoot.pageKey = meta.previousRootKey;
  }
  return { meta, masterRoot, previousMasterRoot, phase: masterRoot.phase || meta.phase || "FINAL" };
}
function rollbackUnfinishedIntent(storagePort, recoveredIntent) {
  if (!recoveredIntent || recoveredIntent.state !== "INTENT_PENDING") {
    throw new Error("RECOVERY_ERROR: Can only roll back when in INTENT_PENDING state");
  }
  const prevRootKey = recoveredIntent.previousRootKey;
  if (!prevRootKey) {
    throw new Error("RECOVERY_ERROR: No previousRootKey found in intent metadata");
  }
  const prevRootRaw = storagePort.loadShard(prevRootKey);
  if (!prevRootRaw) {
    throw new Error(`RECOVERY_ERROR: Missing previous root '${prevRootKey}'`);
  }
  let prevRoot;
  try {
    prevRoot = JSON.parse(prevRootRaw);
  } catch (e) {
    throw new Error(`RECOVERY_ERROR: Corrupted previous master root JSON: ${e}`);
  }
  if (prevRoot.pageKey && prevRoot.pageKey !== prevRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded pageKey mismatch in previous master root (expected '${prevRootKey}', got '${prevRoot.pageKey}')`
    );
  }
  if (prevRoot.currentRootKey && prevRoot.currentRootKey !== prevRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded currentRootKey mismatch in previous master root (expected '${prevRootKey}', got '${prevRoot.currentRootKey}')`
    );
  }
  prevRoot.pageKey = prevRootKey;
  const rollbackMeta = {
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: prevRoot.generation,
    phase: prevRoot.phase || "FINAL",
    currentRootKey: prevRootKey,
    previousRootKey: null,
    rootChecksum: computeChecksum2(prevRootRaw),
    rootByteLength: utf8ByteLength(prevRootRaw)
  };
  storagePort.saveShard("econ_meta", JSON.stringify(rollbackMeta));
  return { meta: rollbackMeta, masterRoot: prevRoot };
}
var GATEWAY_IMMUTABLE_TAG = Symbol.for("COW_GATEWAY_IMMUTABLE");
function isGatewayOwnedImmutable(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (!Object.isFrozen(obj)) return false;
  return obj[GATEWAY_IMMUTABLE_TAG] === true;
}
function deepFreeze3(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  if (obj[GATEWAY_IMMUTABLE_TAG]) {
    return obj;
  }
  for (const key2 of Object.keys(obj)) {
    const val = obj[key2];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze3(val);
    }
  }
  try {
    Object.defineProperty(obj, GATEWAY_IMMUTABLE_TAG, {
      value: true,
      enumerable: false,
      writable: false,
      configurable: false
    });
  } catch (_) {
  }
  Object.freeze(obj);
  return obj;
}
function resolveAuthoritativeRecord(gateway, prefix2, key2, candidate) {
  if (!candidate) return null;
  if (candidate.isSegmented) {
    const hydrated = gateway.getRecord(prefix2, key2);
    if (!hydrated) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Failed to resolve segmented record ${prefix2}:${key2}`);
    }
    return hydrated;
  }
  return candidate;
}
function assertMonetaryConservation(gateway, label = "") {
  const baseRoot = gateway.getActiveMasterRoot();
  if (!baseRoot) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: No active master root [${label}]`);
  }
  const root = gateway.activeDraft?.totals ? { ...baseRoot, ...gateway.activeDraft.totals } : baseRoot;
  if (COW_OPTIMIZATIONS.factorE && !(root.publicHeldCoins ?? 0) && !gateway.cache.get("econ_hold")?.size && !gateway.activeDraft?.dirtyRecords?.get("econ_hold")?.size && gateway.activeDraft && gateway.verifiedAggregates && gateway.verifiedAggregates.revision === baseRoot.generation) {
    const accMap2 = gateway.cache.get("econ_acc");
    const draftAccMap2 = gateway.activeDraft?.dirtyRecords?.get("econ_acc");
    let deltaC = 0;
    if (draftAccMap2 && draftAccMap2.size > 0) {
      for (const [accId, newAcc] of draftAccMap2.entries()) {
        const oldAcc = accMap2?.get(accId);
        const oldVal = oldAcc ? (oldAcc.coins ?? 0) + (oldAcc.pendingCoins ?? 0) : 0;
        const newVal = newAcc ? (newAcc.coins ?? 0) + (newAcc.pendingCoins ?? 0) : 0;
        if (newAcc) {
          if (!Number.isSafeInteger(newAcc.coins) || newAcc.coins < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe coins in ${accId}: ${newAcc.coins} [${label}]`);
          }
          const pending = newAcc.pendingCoins ?? 0;
          if (!Number.isSafeInteger(pending) || pending < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${accId}: ${pending} [${label}]`);
          }
        }
        deltaC += newVal - oldVal;
      }
    }
    const jobMap2 = gateway.cache.get("econ_job");
    const draftJobMap2 = gateway.activeDraft?.dirtyRecords?.get("econ_job");
    let deltaJ = 0;
    if (draftJobMap2 && draftJobMap2.size > 0) {
      for (const [jobId, newJob] of draftJobMap2.entries()) {
        const oldJob = jobMap2?.get(jobId);
        let oldEsc = 0;
        if (oldJob && oldJob.status !== "CANCELLED" && oldJob.status !== "REFUNDED" && Array.isArray(oldJob.jobSlots)) {
          for (const s of oldJob.jobSlots) {
            if (s.status === "OPEN" || s.status === "FUNDED" || s.status === "ESCROWED") oldEsc += s.escrowCoins ?? 0;
          }
        }
        let newEsc = 0;
        if (newJob && newJob.status !== "CANCELLED" && newJob.status !== "REFUNDED" && Array.isArray(newJob.jobSlots)) {
          for (const s of newJob.jobSlots) {
            if (s.status === "OPEN" || s.status === "FUNDED" || s.status === "ESCROWED") newEsc += s.escrowCoins ?? 0;
          }
        }
        deltaJ += newEsc - oldEsc;
      }
    }
    const lotMap2 = gateway.cache.get("econ_lottery");
    const draftLotMap2 = gateway.activeDraft?.dirtyRecords?.get("econ_lottery");
    let deltaPot = 0;
    let deltaReserved = 0;
    let deltaClaims = 0;
    if (draftLotMap2 && draftLotMap2.size > 0) {
      for (const [lotId, newLot] of draftLotMap2.entries()) {
        const oldLot = lotMap2?.get(lotId);
        if (oldLot?.type === "ACTIVE_ROUND") {
          deltaPot -= oldLot.potCoins ?? 0;
          deltaReserved -= oldLot.reservedCoins ?? 0;
        } else if (oldLot?.type === "WINNER_CLAIM" && oldLot.status === "PROTECTED") {
          deltaClaims -= oldLot.prizeCoins ?? 0;
        }
        if (newLot?.type === "ACTIVE_ROUND") {
          deltaPot += newLot.potCoins ?? 0;
          deltaReserved += newLot.reservedCoins ?? 0;
        } else if (newLot?.type === "WINNER_CLAIM" && newLot.status === "PROTECTED") {
          deltaClaims += newLot.prizeCoins ?? 0;
        }
      }
    }
    const deltaL = deltaPot + deltaReserved + deltaClaims;
    const baseTotals = baseRoot;
    const baseB = (baseTotals.withdrawalBurnCoins ?? 0) + (baseTotals.marketTaxBurnCoins ?? 0) + (baseTotals.ticketBurnCoins ?? 0) + (baseTotals.otherFeeBurnCoins ?? 0);
    const rootB = (root.withdrawalBurnCoins ?? 0) + (root.marketTaxBurnCoins ?? 0) + (root.ticketBurnCoins ?? 0) + (root.otherFeeBurnCoins ?? 0);
    const deltaB = rootB - baseB;
    const deltaR = (root.reserveDiamonds ?? 0) - (baseTotals.reserveDiamonds ?? 0);
    const candC = gateway.verifiedAggregates.C + deltaC;
    const candJ = gateway.verifiedAggregates.J + deltaJ;
    const candL = gateway.verifiedAggregates.L + deltaL;
    const candB = gateway.verifiedAggregates.B + deltaB;
    const candR = gateway.verifiedAggregates.R + deltaR;
    if (!Number.isSafeInteger(candC) || candC < 0 || !Number.isSafeInteger(candJ) || candJ < 0 || !Number.isSafeInteger(candL) || candL < 0 || !Number.isSafeInteger(candB) || candB < 0 || !Number.isSafeInteger(candR) || candR < 0) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer in delta aggregates [${label}]`);
    }
    if (candJ !== (root.jobHeldCoins ?? 0)) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Job escrow mismatch [${label}]: actual funded job slots(${candJ}) !== root.jobHeldCoins(${root.jobHeldCoins ?? 0})`);
    }
    const rootPot = root.lotteryPotCoins ?? 0;
    const rootReserved = root.lotteryReservedCoins ?? 0;
    const rootClaims = root.lotteryClaimsCoins ?? 0;
    const expectedPot = (baseTotals.lotteryPotCoins ?? 0) + deltaPot;
    const expectedReserved = (baseTotals.lotteryReservedCoins ?? 0) + deltaReserved;
    const expectedClaims = (baseTotals.lotteryClaimsCoins ?? 0) + deltaClaims;
    if (rootPot !== expectedPot) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery pot mismatch [${label}]: record(${expectedPot}) !== root(${rootPot})`);
    }
    if (rootReserved !== expectedReserved) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery reserved mismatch [${label}]: record(${expectedReserved}) !== root(${rootReserved})`);
    }
    if (rootClaims !== expectedClaims) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery claims mismatch [${label}]: record(${expectedClaims}) !== root(${rootClaims})`);
    }
    const candTotal = candC + candJ + candL + candB;
    const candExpected = 10 * candR;
    if (candTotal !== candExpected) {
      throw new Error(`MONETARY_CONSERVATION_BROKEN [${label}]: C(${candC}) + J(${candJ}) + L(${candL}) + B(${candB}) = ${candTotal} !== 10 * R(${candR}) = ${candExpected}`);
    }
    return { C: candC, J: candJ, L: candL, B: candB, R: candR, totalLiabilities: candTotal };
  }
  let C = 0;
  const accMap = gateway.cache.get("econ_acc");
  const draftAccMap = gateway.activeDraft?.dirtyRecords?.get("econ_acc");
  if (!draftAccMap || draftAccMap.size === 0) {
    if (accMap) {
      for (const [accId, rawAcc] of accMap.entries()) {
        const acc = resolveAuthoritativeRecord(gateway, "econ_acc", accId, rawAcc);
        if (!acc) continue;
        if (!Number.isSafeInteger(acc.coins) || acc.coins < 0) {
          throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe coins in ${acc.accountId}: ${acc.coins} [${label}]`);
        }
        const pending = acc.pendingCoins ?? 0;
        if (!Number.isSafeInteger(pending) || pending < 0) {
          throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${acc.accountId}: ${pending} [${label}]`);
        }
        C += acc.coins + pending;
      }
    }
  } else {
    const allAccountIds = /* @__PURE__ */ new Set();
    if (accMap) for (const k of accMap.keys()) allAccountIds.add(k);
    for (const k of draftAccMap.keys()) allAccountIds.add(k);
    for (const accId of allAccountIds) {
      const rawAcc = draftAccMap.has(accId) ? draftAccMap.get(accId) : accMap?.get(accId);
      const acc = resolveAuthoritativeRecord(gateway, "econ_acc", accId, rawAcc);
      if (!acc) continue;
      if (!Number.isSafeInteger(acc.coins) || acc.coins < 0) {
        throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe coins in ${acc.accountId}: ${acc.coins} [${label}]`);
      }
      const pending = acc.pendingCoins ?? 0;
      if (!Number.isSafeInteger(pending) || pending < 0) {
        throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${acc.accountId}: ${pending} [${label}]`);
      }
      C += acc.coins + pending;
    }
  }
  if (!Number.isSafeInteger(C)) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer total circulation C: ${C} [${label}]`);
  }
  let actualJobEscrow = 0;
  const jobMap = gateway.cache.get("econ_job");
  const draftJobMap = gateway.activeDraft?.dirtyRecords?.get("econ_job");
  if (jobMap && jobMap.size > 0 || draftJobMap && draftJobMap.size > 0) {
    if (!draftJobMap || draftJobMap.size === 0) {
      if (jobMap) {
        for (const [jobId, rawJob] of jobMap.entries()) {
          const job = resolveAuthoritativeRecord(gateway, "econ_job", jobId, rawJob);
          if (!job) continue;
          if (job.status !== "CANCELLED" && job.status !== "REFUNDED") {
            if (Array.isArray(job.jobSlots)) {
              for (const slot of job.jobSlots) {
                if (slot.status === "OPEN" || slot.status === "FUNDED" || slot.status === "ESCROWED") {
                  const esc = slot.escrowCoins ?? 0;
                  if (!Number.isSafeInteger(esc) || esc < 0) {
                    throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid escrowCoins in job ${job.jobId}: ${esc} [${label}]`);
                  }
                  actualJobEscrow += esc;
                }
              }
            }
          }
        }
      }
    } else {
      const allJobIds = /* @__PURE__ */ new Set();
      if (jobMap) for (const k of jobMap.keys()) allJobIds.add(k);
      for (const k of draftJobMap.keys()) allJobIds.add(k);
      for (const jobId of allJobIds) {
        const rawJob = draftJobMap.has(jobId) ? draftJobMap.get(jobId) : jobMap?.get(jobId);
        const job = resolveAuthoritativeRecord(gateway, "econ_job", jobId, rawJob);
        if (!job) continue;
        if (job.status !== "CANCELLED" && job.status !== "REFUNDED") {
          if (Array.isArray(job.jobSlots)) {
            for (const slot of job.jobSlots) {
              if (slot.status === "OPEN" || slot.status === "FUNDED" || slot.status === "ESCROWED") {
                const esc = slot.escrowCoins ?? 0;
                if (!Number.isSafeInteger(esc) || esc < 0) {
                  throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid escrowCoins in job ${job.jobId}: ${esc} [${label}]`);
                }
                actualJobEscrow += esc;
              }
            }
          }
        }
      }
    }
    const rootJobHeld = root.jobHeldCoins ?? 0;
    if (!Number.isSafeInteger(rootJobHeld) || rootJobHeld < 0) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid root.jobHeldCoins: ${rootJobHeld} [${label}]`);
    }
    if (actualJobEscrow !== rootJobHeld) {
      throw new Error(
        `MONETARY_CONSERVATION_ERROR: Job escrow mismatch [${label}]: actual funded job slots(${actualJobEscrow}) !== root.jobHeldCoins(${rootJobHeld})`
      );
    }
  }
  const J = root.jobHeldCoins ?? 0;
  const lotMap = gateway.cache.get("econ_lottery");
  const draftLotMap = gateway.activeDraft?.dirtyRecords?.get("econ_lottery");
  if (lotMap && lotMap.size > 0 || draftLotMap && draftLotMap.size > 0) {
    let recPot = 0;
    let recReserved = 0;
    let recClaims = 0;
    if (!draftLotMap || draftLotMap.size === 0) {
      if (lotMap) {
        for (const [recId, rawRec] of lotMap.entries()) {
          const rec = resolveAuthoritativeRecord(gateway, "econ_lottery", recId, rawRec);
          if (!rec) continue;
          if (rec.type === "ACTIVE_ROUND") {
            if (!Number.isSafeInteger(rec.potCoins ?? 0) || (rec.potCoins ?? 0) < 0 || !Number.isSafeInteger(rec.reservedCoins ?? 0) || (rec.reservedCoins ?? 0) < 0) throw new Error("MONETARY_CONSERVATION_ERROR: Invalid lottery record component");
            recPot += rec.potCoins ?? 0;
            recReserved += rec.reservedCoins ?? 0;
          } else if (rec.type === "WINNER_CLAIM" && rec.status === "PROTECTED") {
            const prize = rec.prizeCoins ?? 0;
            if (!Number.isSafeInteger(prize) || prize < 0) {
              throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid prizeCoins in claim ${rec.claimId}: ${prize} [${label}]`);
            }
            recClaims += prize;
          }
        }
      }
    } else {
      const allLotKeys = /* @__PURE__ */ new Set();
      if (lotMap) for (const k of lotMap.keys()) allLotKeys.add(k);
      for (const k of draftLotMap.keys()) allLotKeys.add(k);
      for (const lotKey of allLotKeys) {
        const rawRec = draftLotMap.has(lotKey) ? draftLotMap.get(lotKey) : lotMap?.get(lotKey);
        const rec = resolveAuthoritativeRecord(gateway, "econ_lottery", lotKey, rawRec);
        if (!rec) continue;
        if (rec.type === "ACTIVE_ROUND") {
          if (!Number.isSafeInteger(rec.potCoins ?? 0) || (rec.potCoins ?? 0) < 0 || !Number.isSafeInteger(rec.reservedCoins ?? 0) || (rec.reservedCoins ?? 0) < 0) throw new Error("MONETARY_CONSERVATION_ERROR: Invalid lottery record component");
          recPot += rec.potCoins ?? 0;
          recReserved += rec.reservedCoins ?? 0;
        } else if (rec.type === "WINNER_CLAIM" && rec.status === "PROTECTED") {
          const prize = rec.prizeCoins ?? 0;
          if (!Number.isSafeInteger(prize) || prize < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid prizeCoins in claim ${rec.claimId}: ${prize} [${label}]`);
          }
          recClaims += prize;
        }
      }
    }
    const rootPot = root.lotteryPotCoins ?? 0;
    const rootReserved = root.lotteryReservedCoins ?? 0;
    const rootClaims = root.lotteryClaimsCoins ?? 0;
    if (recPot !== rootPot) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery pot mismatch [${label}]: record(${recPot}) !== root(${rootPot})`);
    }
    if (recReserved !== rootReserved) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery reserved mismatch [${label}]: record(${recReserved}) !== root(${rootReserved})`);
    }
    if (recClaims !== rootClaims) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery claims mismatch [${label}]: record(${recClaims}) !== root(${rootClaims})`);
    }
  }
  const pot = root.lotteryPotCoins ?? 0;
  const reserved = root.lotteryReservedCoins ?? 0;
  const claims = root.lotteryClaimsCoins ?? 0;
  if (!Number.isSafeInteger(pot) || !Number.isSafeInteger(reserved) || !Number.isSafeInteger(claims)) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer lottery fields in root [${label}]`);
  }
  const L = pot + reserved + claims;
  if (pot < 0 || reserved < 0 || claims < 0 || !Number.isSafeInteger(root.jobHeldCoins ?? 0) || (root.jobHeldCoins ?? 0) < 0) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or invalid escrow component [${label}]`);
  }
  const wBurn = root.withdrawalBurnCoins ?? 0;
  const mBurn = root.marketTaxBurnCoins ?? 0;
  const tBurn = root.ticketBurnCoins ?? 0;
  const oBurn = root.otherFeeBurnCoins ?? 0;
  if (!Number.isSafeInteger(wBurn) || wBurn < 0 || !Number.isSafeInteger(mBurn) || mBurn < 0 || !Number.isSafeInteger(tBurn) || tBurn < 0 || !Number.isSafeInteger(oBurn) || oBurn < 0) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer burn counters in root [${label}]`);
  }
  const B = wBurn + mBurn + tBurn + oBurn;
  const R = root.reserveDiamonds ?? 0;
  if (!Number.isSafeInteger(R) || R < 0) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer reserveDiamonds in root: ${R} [${label}]`);
  }
  const holdMap = gateway.cache.get("econ_hold");
  const dirtyHolds = gateway.activeDraft?.dirtyRecords?.get("econ_hold");
  const holdKeys = /* @__PURE__ */ new Set([...holdMap?.keys() ?? [], ...dirtyHolds?.keys() ?? []]);
  let H = 0;
  for (const key2 of holdKeys) {
    const raw = dirtyHolds?.has(key2) ? dirtyHolds.get(key2) : holdMap?.get(key2);
    const hold = resolveAuthoritativeRecord(gateway, "econ_hold", key2, raw);
    if (!hold) continue;
    if (!["HELD", "SETTLED"].includes(hold.status) || !Number.isSafeInteger(hold.coins) || hold.coins < 0 || hold.status === "SETTLED" && hold.coins !== 0) throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid public hold ${key2}`);
    if (hold.status === "HELD") H += hold.coins;
    if (!Number.isSafeInteger(H)) throw new Error("MONETARY_CONSERVATION_ERROR: Public hold total overflow");
  }
  if (H !== (root.publicHeldCoins ?? 0)) throw new Error("MONETARY_CONSERVATION_ERROR: Public holds mismatch");
  const totalLiabilities = C + J + L + H + B;
  const expectedTotal = 10 * R;
  if (![C, J, L, B, totalLiabilities, expectedTotal].every(Number.isSafeInteger)) throw new Error("MONETARY_CONSERVATION_ERROR: Total overflow");
  if (totalLiabilities !== expectedTotal) {
    throw new Error(
      `MONETARY_CONSERVATION_BROKEN [${label}]: C(${C}) + J(${J}) + L(${L}) + B(${B}) = ${totalLiabilities} !== 10 * R(${R}) = ${expectedTotal}`
    );
  }
  return { C, J, L, B, R, totalLiabilities };
}
var StorageGateway = class _StorageGateway {
  /**
   * @param {{
   *   loadShard: (k: string) => string | null,
   *   saveShard: (k: string, v: string) => void,
   *   deleteShard?: (k: string) => void,
   *   listShardKeys?: (prefix: string) => string[]
   * }} storagePort
   * @param {object} [options]
   */
  constructor(storagePort, options = {}) {
    this.storagePort = storagePort;
    this.fence = new ExecutionFence();
    this.keyAllocator = new MonotonicKeyAllocator(options.initialSeqHWM ?? 0);
    this.activeMeta = null;
    this.activeMasterRoot = null;
    this.previousMasterRoot = null;
    this.cache = /* @__PURE__ */ new Map();
    for (const prefix2 of CATEGORY_PREFIXES) {
      this.cache.set(prefix2, /* @__PURE__ */ new Map());
    }
    this.activeDraft = null;
    this.verifiedAggregates = null;
  }
  _recomputeAggregates() {
    return measured("aggregate_rebuild", () => {
      let C = 0;
      const accMap = this.cache.get("econ_acc");
      if (accMap) {
        for (const [accId, rawAcc] of accMap.entries()) {
          const acc = resolveAuthoritativeRecord(this, "econ_acc", accId, rawAcc);
          if (!acc) continue;
          C += (acc.coins ?? 0) + (acc.pendingCoins ?? 0);
        }
      }
      let J = 0;
      const jobMap = this.cache.get("econ_job");
      if (jobMap) {
        for (const [jobId, rawJob] of jobMap.entries()) {
          const job = resolveAuthoritativeRecord(this, "econ_job", jobId, rawJob);
          if (!job || job.status === "CANCELLED" || job.status === "REFUNDED") continue;
          if (Array.isArray(job.jobSlots)) {
            for (const s of job.jobSlots) {
              if (s.status === "OPEN" || s.status === "FUNDED" || s.status === "ESCROWED") {
                J += s.escrowCoins ?? 0;
              }
            }
          }
        }
      }
      let L = 0;
      const lotMap = this.cache.get("econ_lottery");
      if (lotMap) {
        for (const [recId, rawLot] of lotMap.entries()) {
          const rec = resolveAuthoritativeRecord(this, "econ_lottery", recId, rawLot);
          if (!rec) continue;
          if (rec.type === "ACTIVE_ROUND") {
            if (!Number.isSafeInteger(rec.potCoins ?? 0) || (rec.potCoins ?? 0) < 0 || !Number.isSafeInteger(rec.reservedCoins ?? 0) || (rec.reservedCoins ?? 0) < 0) throw new Error("MONETARY_CONSERVATION_ERROR: Invalid lottery record component");
            L += (rec.potCoins ?? 0) + (rec.reservedCoins ?? 0);
          } else if (rec.type === "WINNER_CLAIM" && rec.status === "PROTECTED") {
            L += rec.prizeCoins ?? 0;
          }
        }
      }
      const totals = this.getTotals();
      const B = (totals.withdrawalBurnCoins ?? 0) + (totals.marketTaxBurnCoins ?? 0) + (totals.ticketBurnCoins ?? 0) + (totals.otherFeeBurnCoins ?? 0);
      const R = totals.reserveDiamonds ?? 0;
      const revision = this.activeMasterRoot?.generation ?? 0;
      this.verifiedAggregates = { revision, C, J, L, B, R };
      return this.verifiedAggregates;
    });
  }
  getFence() {
    return this.fence;
  }
  getKeyAllocator() {
    return this.keyAllocator;
  }
  getActiveMasterRoot() {
    return this.activeMasterRoot;
  }
  getPreviousMasterRoot() {
    return this.previousMasterRoot;
  }
  getActiveMeta() {
    return this.activeMeta;
  }
  assertConservation(label = "") {
    return assertMonetaryConservation(this, label);
  }
  /**
   * Initializes gateway from an existing master root and meta pointer,
   * warming up in-memory cache with deep-frozen records.
   * @param {object} masterRoot
   * @param {object} meta
   * @param {object | null} [previousMasterRoot=null]
   */
  initFromRoot(masterRoot, meta, previousMasterRoot = null) {
    this.fence.assertNotFenced();
    if (!masterRoot || typeof masterRoot !== "object") {
      throw new TypeError("STORAGE_ERROR: Invalid masterRoot provided to initFromRoot");
    }
    if (!meta || typeof meta !== "object") {
      throw new TypeError("STORAGE_ERROR: Invalid meta provided to initFromRoot");
    }
    if (meta.currentRootKey) {
      if (masterRoot.pageKey && masterRoot.pageKey !== meta.currentRootKey) {
        throw new Error(
          `STORAGE_ERROR: Master root pageKey mismatch (expected '${meta.currentRootKey}', got '${masterRoot.pageKey}')`
        );
      }
      if (masterRoot.currentRootKey && masterRoot.currentRootKey !== meta.currentRootKey) {
        throw new Error(
          `STORAGE_ERROR: Master root currentRootKey mismatch (expected '${meta.currentRootKey}', got '${masterRoot.currentRootKey}')`
        );
      }
      if (!Object.isFrozen(masterRoot) && masterRoot.pageKey !== meta.currentRootKey) {
        masterRoot.pageKey = meta.currentRootKey;
      }
    }
    if (previousMasterRoot && meta.previousRootKey) {
      if (previousMasterRoot.pageKey && previousMasterRoot.pageKey !== meta.previousRootKey) {
        throw new Error(
          `STORAGE_ERROR: Previous master root pageKey mismatch (expected '${meta.previousRootKey}', got '${previousMasterRoot.pageKey}')`
        );
      }
      if (previousMasterRoot.currentRootKey && previousMasterRoot.currentRootKey !== meta.previousRootKey) {
        throw new Error(
          `STORAGE_ERROR: Previous master root currentRootKey mismatch (expected '${meta.previousRootKey}', got '${previousMasterRoot.currentRootKey}')`
        );
      }
      if (!Object.isFrozen(previousMasterRoot) && previousMasterRoot.pageKey !== meta.previousRootKey) {
        previousMasterRoot.pageKey = meta.previousRootKey;
      }
    }
    this.activeMasterRoot = deepFreeze3(masterRoot);
    this.activeMeta = deepFreeze3(meta);
    this.previousMasterRoot = previousMasterRoot ? deepFreeze3(previousMasterRoot) : null;
    this.keyAllocator.advanceSeqHWM(masterRoot.seqHWM || 0);
    if (previousMasterRoot && previousMasterRoot.seqHWM) {
      this.keyAllocator.advanceSeqHWM(previousMasterRoot.seqHWM);
    }
    for (const prefix2 of CATEGORY_PREFIXES) {
      const catDesc = masterRoot.categoryRoots ? masterRoot.categoryRoots[prefix2] : null;
      const catMap = /* @__PURE__ */ new Map();
      if (catDesc && catDesc.pageKey) {
        const rawEntries = scanAllEntriesInTree(this.storagePort, catDesc);
        for (const entry of rawEntries) {
          let record = entry.data;
          if (entry.isSegmented) {
            record = reassembleSegmentedRecord(entry, this.storagePort);
          }
          catMap.set(entry.key, deepFreeze3(record));
        }
      }
      this.cache.set(prefix2, catMap);
    }
    if (!FOCUSED_OPTIMIZATIONS.enabled || COW_OPTIMIZATIONS.factorE) this._recomputeAggregates();
    else this.verifiedAggregates = null;
  }
  /**
   * Recovers gateway state from storagePort using authoritative econ_meta pointer.
   * Warms up in-memory cache and rehydrates active and previous master roots.
   * @returns {{ meta: object, masterRoot: object, previousMasterRoot: object | null } | null}
   */
  recover() {
    this.fence.assertNotFenced();
    const recovered = recoverPublicationState(this.storagePort);
    if (!recovered) {
      return null;
    }
    this.initFromRoot(recovered.masterRoot, recovered.meta, recovered.previousMasterRoot);
    return recovered;
  }
  /**
   * Static helper to create and recover a StorageGateway in one step.
   * @param {object} storagePort
   * @param {object} [options={}]
   * @returns {StorageGateway | null}
   */
  static recover(storagePort, options = {}) {
    const gw = new _StorageGateway(storagePort, options);
    const rec = gw.recover();
    if (!rec) return null;
    return gw;
  }
  /**
   * Initializes a fresh database with the provided initial dataset.
   * @param {number} generation
   * @param {Record<string, any[]>} initialCategories
   * @param {object} totals
   * @returns {{ meta: object, masterRoot: object }}
   */
  initFresh(generation, initialCategories, totals) {
    this.fence.assertNotFenced();
    const candidatePages = [];
    const categoryRoots = {};
    for (const prefix2 of CATEGORY_PREFIXES) {
      const records = initialCategories[prefix2] || [];
      const treeEntries = [];
      for (const rec of records) {
        const recordKey = this._extractRecordKey(prefix2, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey,
            clonedRec,
            generation,
            this.keyAllocator,
            null,
            null,
            { encodedPayload, byteLength: encodedBytes }
          );
          for (const sp of segmentPages) candidatePages.push(sp);
          treeEntries.push(descriptor);
        } else {
          const entryObj = { key: recordKey, data: clonedRec };
          Object.defineProperty(entryObj, "_bytes", {
            value: 16 + jsonStringByteLength(recordKey) + encodedBytes,
            writable: false,
            enumerable: false,
            configurable: true
          });
          treeEntries.push(entryObj);
        }
      }
      const catDesc = buildTreeFromEntries(prefix2, generation, treeEntries, this.keyAllocator, candidatePages);
      categoryRoots[prefix2] = catDesc;
    }
    const seqHWM = this.keyAllocator.getSeqHWM();
    const masterRoot = {
      type: "master_root",
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      reserveDiamonds: totals.reserveDiamonds ?? 0,
      withdrawalBurnCoins: totals.withdrawalBurnCoins ?? 0,
      marketTaxBurnCoins: totals.marketTaxBurnCoins ?? 0,
      ticketBurnCoins: totals.ticketBurnCoins ?? 0,
      otherFeeBurnCoins: totals.otherFeeBurnCoins ?? 0,
      jobHeldCoins: totals.jobHeldCoins ?? 0,
      lotteryPotCoins: totals.lotteryPotCoins ?? 0,
      lotteryReservedCoins: totals.lotteryReservedCoins ?? 0,
      lotteryClaimsCoins: totals.lotteryClaimsCoins ?? 0,
      publicHeldCoins: totals.publicHeldCoins ?? 0,
      marketTaxSplitBit: totals.marketTaxSplitBit ?? 0,
      categoryRoots,
      timestamp: Date.now(),
      phase: "FINAL"
    };
    const encoded = createEncodedRoot(masterRoot, this.keyAllocator, generation);
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      encoded.rootKey,
      candidatePages,
      null,
      this.fence,
      { rootRaw: encoded.rootRaw, rootBytes: encoded.rootBytes, rootChecksum: encoded.rootChecksum }
    );
    if (pubResult.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
      throw new Error(`Failed to initialize fresh COW store: outcome ${pubResult.outcome}`);
    }
    this.initFromRoot(encoded.candidate, pubResult.meta);
    return { meta: this.activeMeta, masterRoot: this.activeMasterRoot };
  }
  /**
   * Incremental async boot builder that publishes pages in tick-metered batches,
   * yielding only outside transactions and fencing execution until verified and complete.
   * Eliminates Bedrock script watchdog timeouts for 256 accounts.
   *
   * @param {number} generation
   * @param {Record<string, any[]>} initialCategories
   * @param {object} totals
   * @param {object} [options]
   * @param {(ticks: number) => Promise<void>} [options.sleepTicks]
   * @param {(progress: object) => void} [options.onProgress]
   * @param {number} [options.publishBatchSize=16]
   * @returns {Promise<{ meta: object, masterRoot: object }>}
   */
  async initFreshChunked(generation, initialCategories, totals, options = {}) {
    this.fence.fence("BOOTSTRAP_IN_PROGRESS");
    const sleepFn = options.sleepTicks || (async () => {
    });
    const progressFn = options.onProgress || (() => {
    });
    const batchSize = options.publishBatchSize || 16;
    const categoryRoots = {};
    progressFn({ event: "boot_builder_start", generation });
    for (const prefix2 of CATEGORY_PREFIXES) {
      const records = initialCategories[prefix2] || [];
      const treeEntries = [];
      const stagedSegmentPages = [];
      for (let rIdx = 0; rIdx < records.length; rIdx++) {
        const rec = records[rIdx];
        const recordKey = this._extractRecordKey(prefix2, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey,
            clonedRec,
            generation,
            this.keyAllocator,
            null,
            null,
            { encodedPayload, byteLength: encodedBytes }
          );
          Object.defineProperty(descriptor, "_fullRecord", {
            value: clonedRec,
            writable: false,
            enumerable: false,
            configurable: true
          });
          for (const sp of segmentPages) stagedSegmentPages.push(sp);
          treeEntries.push(descriptor);
        } else {
          const entryObj = { key: recordKey, data: clonedRec };
          Object.defineProperty(entryObj, "_bytes", {
            value: 16 + jsonStringByteLength(recordKey) + encodedBytes,
            writable: false,
            enumerable: false,
            configurable: true
          });
          treeEntries.push(entryObj);
        }
        if (records.length > 50 && (rIdx + 1) % 50 === 0) {
          await sleepFn(1);
        }
      }
      const catMap = this.cache.get(prefix2);
      catMap.clear();
      const catDesc = await buildTreeFromEntriesChunked(
        prefix2,
        generation,
        treeEntries,
        this.keyAllocator,
        this.storagePort,
        {
          sleepTicks: sleepFn,
          onProgress: progressFn,
          batchSize,
          hydrateCache: catMap,
          stagedSegmentPages
        }
      );
      categoryRoots[prefix2] = catDesc;
      await sleepFn(1);
    }
    const seqHWM = this.keyAllocator.getSeqHWM();
    const masterRoot = {
      type: "master_root",
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      reserveDiamonds: totals.reserveDiamonds ?? 0,
      withdrawalBurnCoins: totals.withdrawalBurnCoins ?? 0,
      marketTaxBurnCoins: totals.marketTaxBurnCoins ?? 0,
      ticketBurnCoins: totals.ticketBurnCoins ?? 0,
      otherFeeBurnCoins: totals.otherFeeBurnCoins ?? 0,
      jobHeldCoins: totals.jobHeldCoins ?? 0,
      lotteryPotCoins: totals.lotteryPotCoins ?? 0,
      lotteryReservedCoins: totals.lotteryReservedCoins ?? 0,
      lotteryClaimsCoins: totals.lotteryClaimsCoins ?? 0,
      publicHeldCoins: totals.publicHeldCoins ?? 0,
      marketTaxSplitBit: totals.marketTaxSplitBit ?? 0,
      categoryRoots,
      timestamp: Date.now(),
      phase: "FINAL"
    };
    const encoded = createEncodedRoot(masterRoot, this.keyAllocator, generation);
    this.fence.clearFence();
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      encoded.rootKey,
      [],
      // candidatePages already written and verified
      null,
      this.fence,
      { rootRaw: encoded.rootRaw, rootBytes: encoded.rootBytes, rootChecksum: encoded.rootChecksum }
    );
    if (pubResult.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
      this.fence.fence(`BOOTSTRAP_FAILED: outcome ${pubResult.outcome}`);
      throw new Error(`Failed to initialize fresh chunked COW store: outcome ${pubResult.outcome}`);
    }
    this.activeMasterRoot = deepFreeze3(encoded.candidate);
    this.activeMeta = deepFreeze3(pubResult.meta);
    this.keyAllocator.advanceSeqHWM(encoded.candidate.seqHWM || 0);
    if (!FOCUSED_OPTIMIZATIONS.enabled || COW_OPTIMIZATIONS.factorE) this._recomputeAggregates();
    else this.verifiedAggregates = null;
    this.fence.clearFence();
    progressFn({ event: "boot_builder_complete", rootKey: encoded.rootKey, generation });
    return { meta: this.activeMeta, masterRoot: this.activeMasterRoot };
  }
  _extractRecordKey(prefix2, record) {
    if (!record || typeof record !== "object") {
      throw new TypeError(`Cannot extract key from invalid record in ${prefix2}`);
    }
    let key2 = null;
    switch (prefix2) {
      case "econ_acc":
        key2 = record.accountId;
        break;
      case "econ_stl":
        key2 = record.stallId;
        break;
      case "econ_lot":
        key2 = record.lotId;
        break;
      case "econ_rec":
        key2 = record.recoveryId;
        break;
      case "econ_op":
        key2 = record.opId;
        break;
      case "econ_job":
        key2 = record.jobId;
        break;
      case "econ_hold":
        key2 = record.holdId;
        break;
      case "econ_tpl":
        key2 = record.templateId;
        break;
      case "econ_sale":
        key2 = record.saleId || record.receiptId;
        break;
      case "econ_ret":
        key2 = record.manifestId;
        break;
      case "econ_lottery":
        key2 = record.ticketId || record.claimId || (record.roundId !== void 0 ? `round_${record.roundId}` : null) || record.entityKey || record.id || record.key;
        break;
      default:
        key2 = record.id || record.key;
        break;
    }
    if (!key2 || typeof key2 !== "string") {
      throw new TypeError(`Record in ${prefix2} missing required unique identifier string key: ${JSON.stringify(record).slice(0, 80)}`);
    }
    return key2;
  }
  /**
   * Retrieves a record by category and key (returns deep-frozen cached object).
   * Falls back to verified lookup from storage tree on cache miss, preventing
   * a cold or partial cache from silently returning null for an existing account.
   * @param {string} prefix
   * @param {string} key
   * @returns {any | null}
   */
  getRecord(prefix2, key2) {
    if (this.activeDraft) {
      if (this.activeDraft.dirtyRecords.has(prefix2)) {
        const draftCat = this.activeDraft.dirtyRecords.get(prefix2);
        if (draftCat.has(key2)) {
          return draftCat.get(key2);
        }
      }
      if (this.activeDraft.intentRecords.has(prefix2)) {
        const intentCat = this.activeDraft.intentRecords.get(prefix2);
        if (intentCat.has(key2)) {
          return intentCat.get(key2);
        }
      }
    }
    const catMap = this.cache.get(prefix2);
    if (catMap && catMap.has(key2)) {
      let cached = catMap.get(key2);
      if (cached && cached.isSegmented) {
        cached = deepFreeze3(reassembleSegmentedRecord(cached, this.storagePort));
        catMap.set(key2, cached);
      }
      return cached;
    }
    const root = this.activeDraft?.intentRoot || this.activeMasterRoot;
    if (root && root.categoryRoots && root.categoryRoots[prefix2]) {
      const catDesc = root.categoryRoots[prefix2];
      const entry = lookupRecordInTree(this.storagePort, catDesc, key2);
      if (entry) {
        let record = entry.data;
        if (entry.isSegmented) {
          record = reassembleSegmentedRecord(entry, this.storagePort);
        }
        const frozen = deepFreeze3(record);
        if (catMap) {
          catMap.set(key2, frozen);
        }
        return frozen;
      }
    }
    return null;
  }
  getAccount(accountId) {
    return this.getRecord("econ_acc", accountId);
  }
  getStall(stallId) {
    return this.getRecord("econ_stl", stallId);
  }
  getLot(lotId) {
    return this.getRecord("econ_lot", lotId);
  }
  getJob(jobId) {
    return this.getRecord("econ_job", jobId);
  }
  getSale(saleId) {
    return this.getRecord("econ_sale", saleId);
  }
  getTotals() {
    const root = this.activeDraft?.totals || this.activeMasterRoot;
    if (!root) {
      return {
        reserveDiamonds: 0,
        withdrawalBurnCoins: 0,
        marketTaxBurnCoins: 0,
        ticketBurnCoins: 0,
        otherFeeBurnCoins: 0,
        jobHeldCoins: 0,
        lotteryPotCoins: 0,
        lotteryReservedCoins: 0,
        lotteryClaimsCoins: 0,
        publicHeldCoins: 0,
        marketTaxSplitBit: 0
      };
    }
    return {
      reserveDiamonds: root.reserveDiamonds,
      withdrawalBurnCoins: root.withdrawalBurnCoins,
      marketTaxBurnCoins: root.marketTaxBurnCoins,
      ticketBurnCoins: root.ticketBurnCoins,
      otherFeeBurnCoins: root.otherFeeBurnCoins,
      jobHeldCoins: root.jobHeldCoins,
      lotteryPotCoins: root.lotteryPotCoins,
      lotteryReservedCoins: root.lotteryReservedCoins,
      lotteryClaimsCoins: root.lotteryClaimsCoins,
      publicHeldCoins: root.publicHeldCoins ?? 0,
      marketTaxSplitBit: root.marketTaxSplitBit
    };
  }
  /**
   * Begins an isolated per-transaction dirty draft with distinct monotonic generations
   * for INTENT and FINAL commits.
   * @param {number} genIntent
   * @param {number} [genFinal]
   */
  beginTransactionDraft(genIntent, genFinal) {
    this.fence.assertNotFenced();
    if (this.activeDraft) {
      throw new Error("STORAGE_ERROR: Cannot begin transaction draft; transaction already active");
    }
    const intentGen = Number.isSafeInteger(genIntent) ? genIntent : 1;
    const finalGen = Number.isSafeInteger(genFinal) ? genFinal : intentGen + 1;
    if (finalGen <= intentGen) {
      throw new Error(`STORAGE_ERROR: genFinal (${finalGen}) must be strictly greater than genIntent (${intentGen})`);
    }
    this.activeDraft = {
      genIntent: intentGen,
      genFinal: finalGen,
      dirtyRecords: /* @__PURE__ */ new Map(),
      // Staged for FINAL
      intentRecords: /* @__PURE__ */ new Map(),
      // Staged for INTENT (e.g. econ_op intent journal)
      preEncoded: /* @__PURE__ */ new Map(),
      // Cached { raw, byteLength } for staged records
      totals: { ...this.getTotals() },
      // Final totals
      intentTotals: { ...this.getTotals() },
      // Intent totals (unchanged balances)
      intentCommitted: false,
      intentRoot: null,
      intentRootKey: null,
      intentPages: []
    };
  }
  /**
   * Stages a mutation specifically for the INTENT commit (e.g. econ_op intent journal).
   * External input is cloned and deep-frozen to guarantee alias immutability.
   * @param {string} prefix
   * @param {string} key
   * @param {any | null} record
   */
  stageIntentRecord(prefix2, key2, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.intentRecords.has(prefix2)) {
      this.activeDraft.intentRecords.set(prefix2, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.intentRecords.get(prefix2).set(key2, null);
      this.activeDraft.preEncoded?.delete(`intent:${prefix2}:${key2}`);
      return;
    }
    COW_COUNTERS.encodeCount++;
    const raw = JSON.stringify(record);
    const byteLength = utf8ByteLength(raw);
    let cloned;
    if (COW_OPTIMIZATIONS.factorB && isGatewayOwnedImmutable(record)) {
      cloned = record;
    } else {
      cloned = deepFreeze3(JSON.parse(raw));
    }
    this.activeDraft.intentRecords.get(prefix2).set(key2, cloned);
    this.activeDraft.preEncoded?.set(`intent:${prefix2}:${key2}`, { raw, byteLength });
  }
  /**
   * Updates monetary totals for the INTENT commit (e.g. pending liabilities).
   * @param {Partial<object>} totalsDelta
   */
  stageIntentTotals(totalsDelta) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    Object.assign(this.activeDraft.intentTotals, totalsDelta);
  }
  /**
   * Stages a mutation in the active draft context for FINAL commit.
   * External input is cloned and deep-frozen to guarantee alias immutability.
   * @param {string} prefix
   * @param {string} key
   * @param {any | null} record
   */
  stageRecord(prefix2, key2, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.dirtyRecords.has(prefix2)) {
      this.activeDraft.dirtyRecords.set(prefix2, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.dirtyRecords.get(prefix2).set(key2, null);
      this.activeDraft.preEncoded?.delete(`final:${prefix2}:${key2}`);
      return;
    }
    COW_COUNTERS.encodeCount++;
    const raw = JSON.stringify(record);
    const byteLength = utf8ByteLength(raw);
    let cloned;
    if (COW_OPTIMIZATIONS.factorB && isGatewayOwnedImmutable(record)) {
      cloned = record;
    } else {
      cloned = deepFreeze3(JSON.parse(raw));
    }
    this.activeDraft.dirtyRecords.get(prefix2).set(key2, cloned);
    this.activeDraft.preEncoded?.set(`final:${prefix2}:${key2}`, { raw, byteLength });
  }
  /**
   * Updates monetary / balance conservation totals in draft for FINAL commit.
   * @param {Partial<object>} totalsDelta
   */
  stageTotals(totalsDelta) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    Object.assign(this.activeDraft.totals, totalsDelta);
  }
  /**
   * Synchronous Commit 1 (INTENT Generation Commit):
   * Copies changed paths for dirty intent records (e.g. op journal), builds candidate intent master root,
   * writes child pages, and publishes stable pointer econ_meta LAST with verified 3-way readback.
   * Balances remain unchanged (no half-applied financial effects).
   * @param {object} [options]
   * @returns {{ outcome: string, writtenKeys: string[], intentRootKey: string, meta?: object, timing?: object }}
   */
  commitIntent(options = {}) {
    this.fence.assertNotFenced();
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft to commit intent");
    }
    if (this.activeDraft.intentCommitted) {
      throw new Error("STORAGE_ERROR: Intent already committed for current draft");
    }
    const detailedTiming = options && options.detailedTiming === false ? false : true;
    const now2 = options && options.now ? options.now : getMonotonicNow;
    function safeNow() {
      try {
        const v = now2();
        return typeof v === "number" ? v : 0;
      } catch (_) {
        return 0;
      }
    }
    const tCommitStart = safeNow();
    let totalSegMs = 0;
    const generation = this.activeDraft.genIntent;
    const candidatePages = [];
    const baseCategoryRoots = this.activeMasterRoot?.categoryRoots || {};
    const intentCategoryRoots = { ...baseCategoryRoots };
    const intentMapToApply = new Map(this.activeDraft.intentRecords);
    if (intentMapToApply.size === 0 && this.activeDraft.dirtyRecords.has("econ_op")) {
      intentMapToApply.set("econ_op", this.activeDraft.dirtyRecords.get("econ_op"));
    }
    const treeTiming = detailedTiming ? { pathcopyMs: 0, serializeHashMs: 0, treeMs: 0, now: now2 } : null;
    const tTreeStart = detailedTiming ? safeNow() : 0;
    for (const [prefix2, dirtyMap] of intentMapToApply.entries()) {
      if (dirtyMap.size === 0) continue;
      const currentCatDesc = intentCategoryRoots[prefix2] || null;
      const formattedDirty = /* @__PURE__ */ new Map();
      for (const [key2, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key2, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`intent:${prefix2}:${key2}`);
          let encodedPayload;
          let encodedBytes;
          if (cached && typeof cached.raw === "string") {
            encodedPayload = cached.raw;
            encodedBytes = cached.byteLength;
          } else {
            COW_COUNTERS.encodeCount++;
            encodedPayload = JSON.stringify(rec);
            encodedBytes = utf8ByteLength(encodedPayload);
          }
          if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
            let existingDescriptor = null;
            if (currentCatDesc) {
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key2);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key2,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key2, descriptor);
          } else {
            const entryObj = { key: key2, data: rec };
            Object.defineProperty(entryObj, "_bytes", {
              value: 16 + jsonStringByteLength(key2) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key2, entryObj);
          }
        }
      }
      const updatedDesc = applyTreeMutations(
        prefix2,
        generation,
        currentCatDesc,
        formattedDirty,
        this.storagePort,
        this.keyAllocator,
        candidatePages,
        { timing: treeTiming, now: now2 }
      );
      intentCategoryRoots[prefix2] = updatedDesc;
    }
    const treeMs = detailedTiming ? Math.max(0, safeNow() - tTreeStart) : 0;
    const seqHWM = this.keyAllocator.getSeqHWM();
    const intentMasterRoot = {
      type: "master_root",
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      ...this.activeDraft.intentTotals,
      categoryRoots: intentCategoryRoots,
      timestamp: Date.now(),
      phase: "INTENT"
    };
    const tRootSerStart = detailedTiming ? safeNow() : 0;
    const encoded = createEncodedRoot(intentMasterRoot, this.keyAllocator, generation);
    const intentRootKey = encoded.rootKey;
    const intentRaw = encoded.rootRaw;
    const intentBytes = encoded.rootBytes;
    const intentChecksum = encoded.rootChecksum;
    const rootSerializeHashMs = detailedTiming ? Math.max(0, safeNow() - tRootSerStart) : 0;
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      intentRootKey,
      candidatePages,
      this.activeMeta,
      this.fence,
      { ...options, rootRaw: intentRaw, rootBytes: intentBytes, rootChecksum: intentChecksum }
    );
    const pagePublishReadbackMs = pubResult.timing?.pagePublishReadbackMs ?? 0;
    const rootPublishReadbackMs = pubResult.timing?.rootPublishReadbackMs ?? 0;
    const metaPublishReadbackMs = pubResult.timing?.metaPublishReadbackMs ?? 0;
    const totalPublishMs = pubResult.timing?.totalPublishMs ?? pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs;
    let cachePromotionMs = 0;
    if (pubResult.outcome === PUBLICATION_OUTCOMES.COMMITTED) {
      const tCacheStart = safeNow();
      for (const page of candidatePages) {
        const nodeToCache = page.node || null;
        if (nodeToCache && (nodeToCache.type === "cow_leaf" || nodeToCache.type === "cow_index")) {
          cacheVerifiedPage(this.storagePort, page.key, nodeToCache, page.checksum);
        } else {
          try {
            const parsed = JSON.parse(page.raw);
            if (parsed && (parsed.type === "cow_leaf" || parsed.type === "cow_index")) {
              cacheVerifiedPage(this.storagePort, page.key, parsed, page.checksum);
            }
          } catch (_) {
          }
        }
      }
      this.previousMasterRoot = this.activeMasterRoot;
      this.activeMasterRoot = deepFreeze3(intentMasterRoot);
      this.activeMeta = deepFreeze3(pubResult.meta);
      this.activeDraft.intentCommitted = true;
      this.activeDraft.intentRoot = intentMasterRoot;
      this.activeDraft.intentRootKey = intentRootKey;
      this.activeDraft.intentPages = candidatePages;
      cachePromotionMs = Math.max(0, safeNow() - tCacheStart);
      const totalCommitMs2 = Math.max(0, safeNow() - tCommitStart);
      const segmentationMs2 = totalSegMs;
      const accountedMs2 = treeMs + segmentationMs2 + rootSerializeHashMs + totalPublishMs + cachePromotionMs;
      const residualMs2 = Math.max(0, totalCommitMs2 - accountedMs2);
      const timing2 = {
        totalCommitMs: totalCommitMs2,
        treeMs,
        pathcopyMs: treeTiming?.pathcopyMs ?? 0,
        serializeHashMs: treeTiming?.serializeHashMs ?? 0,
        segmentationMs: segmentationMs2,
        rootSerializeHashMs,
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs,
        cachePromotionMs,
        residualMs: residualMs2
      };
      return {
        outcome: PUBLICATION_OUTCOMES.COMMITTED,
        writtenKeys: pubResult.writtenKeys,
        intentRootKey,
        meta: this.activeMeta,
        timing: timing2
      };
    }
    const totalCommitMs = Math.max(0, safeNow() - tCommitStart);
    const segmentationMs = totalSegMs;
    const accountedMs = treeMs + segmentationMs + rootSerializeHashMs + totalPublishMs;
    const residualMs = Math.max(0, totalCommitMs - accountedMs);
    const timing = {
      totalCommitMs,
      treeMs,
      pathcopyMs: treeTiming?.pathcopyMs ?? 0,
      serializeHashMs: treeTiming?.serializeHashMs ?? 0,
      segmentationMs,
      rootSerializeHashMs,
      pagePublishReadbackMs,
      rootPublishReadbackMs,
      metaPublishReadbackMs,
      totalPublishMs,
      cachePromotionMs: 0,
      residualMs
    };
    const outcome = pubResult.outcome;
    return {
      outcome,
      writtenKeys: pubResult.writtenKeys,
      intentRootKey,
      meta: this.activeMeta,
      timing
    };
  }
  /**
   * Synchronous Commit 2 (FINAL Generation Commit):
   * Copies changed final paths, builds candidate final master root, publishes child pages,
   * and updates stable pointer econ_meta LAST with verified 3-way readback.
   * @param {object} [options]
   * @returns {{ outcome: string, writtenKeys: string[], finalRootKey: string, meta: object, timing?: object }}
   */
  commitFinal(options = {}) {
    this.fence.assertNotFenced();
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft to commit final");
    }
    if (!this.activeDraft.intentCommitted) {
      throw new Error("STORAGE_ERROR: Cannot commit final before intent is committed");
    }
    const detailedTiming = options && options.detailedTiming === false ? false : true;
    const now2 = options && options.now ? options.now : getMonotonicNow;
    function safeNow() {
      try {
        const v = now2();
        return typeof v === "number" ? v : 0;
      } catch (_) {
        return 0;
      }
    }
    const tCommitStart = safeNow();
    let totalSegMs = 0;
    const treeTiming = detailedTiming ? { pathcopyMs: 0, serializeHashMs: 0, treeMs: 0, now: now2 } : null;
    const tTreeStart = detailedTiming ? safeNow() : 0;
    const generation = this.activeDraft.genFinal;
    const candidatePages = [];
    const baseCategoryRoots = this.activeDraft.intentRoot?.categoryRoots || this.activeMasterRoot?.categoryRoots || {};
    const finalCategoryRoots = { ...baseCategoryRoots };
    for (const [prefix2, dirtyMap] of this.activeDraft.dirtyRecords.entries()) {
      if (dirtyMap.size === 0) continue;
      const currentCatDesc = finalCategoryRoots[prefix2] || null;
      const formattedDirty = /* @__PURE__ */ new Map();
      for (const [key2, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key2, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`final:${prefix2}:${key2}`);
          let encodedPayload;
          let encodedBytes;
          if (cached && typeof cached.raw === "string") {
            encodedPayload = cached.raw;
            encodedBytes = cached.byteLength;
          } else {
            COW_COUNTERS.encodeCount++;
            encodedPayload = JSON.stringify(rec);
            encodedBytes = utf8ByteLength(encodedPayload);
          }
          if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
            let existingDescriptor = null;
            if (currentCatDesc) {
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key2);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key2,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key2, descriptor);
          } else {
            const entryObj = { key: key2, data: rec };
            Object.defineProperty(entryObj, "_bytes", {
              value: 16 + jsonStringByteLength(key2) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key2, entryObj);
          }
        }
      }
      const updatedDesc = applyTreeMutations(
        prefix2,
        generation,
        currentCatDesc,
        formattedDirty,
        this.storagePort,
        this.keyAllocator,
        candidatePages,
        { timing: treeTiming, now: now2 }
      );
      finalCategoryRoots[prefix2] = updatedDesc;
    }
    const treeMs = detailedTiming ? Math.max(0, safeNow() - tTreeStart) : 0;
    const seqHWM = this.keyAllocator.getSeqHWM();
    const finalMasterRoot = {
      type: "master_root",
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      ...this.activeDraft.totals,
      categoryRoots: finalCategoryRoots,
      timestamp: Date.now(),
      phase: "FINAL"
    };
    const tRootSerStart = detailedTiming ? safeNow() : 0;
    const encoded = createEncodedRoot(finalMasterRoot, this.keyAllocator, generation);
    const finalRootKey = encoded.rootKey;
    const finalRaw = encoded.rootRaw;
    const finalBytes = encoded.rootBytes;
    const finalChecksum = encoded.rootChecksum;
    const rootSerializeHashMs = detailedTiming ? Math.max(0, safeNow() - tRootSerStart) : 0;
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      finalRootKey,
      candidatePages,
      this.activeMeta,
      this.fence,
      { ...options, rootRaw: finalRaw, rootBytes: finalBytes, rootChecksum: finalChecksum }
    );
    const pagePublishReadbackMs = pubResult.timing?.pagePublishReadbackMs ?? 0;
    const rootPublishReadbackMs = pubResult.timing?.rootPublishReadbackMs ?? 0;
    const metaPublishReadbackMs = pubResult.timing?.metaPublishReadbackMs ?? 0;
    const totalPublishMs = pubResult.timing?.totalPublishMs ?? pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs;
    let cachePromotionMs = 0;
    if (pubResult.outcome === PUBLICATION_OUTCOMES.COMMITTED) {
      const tCacheStart = safeNow();
      for (const page of candidatePages) {
        const nodeToCache = page.node || null;
        if (nodeToCache && (nodeToCache.type === "cow_leaf" || nodeToCache.type === "cow_index")) {
          cacheVerifiedPage(this.storagePort, page.key, nodeToCache, page.checksum);
        } else {
          try {
            const parsed = JSON.parse(page.raw);
            if (parsed && (parsed.type === "cow_leaf" || parsed.type === "cow_index")) {
              cacheVerifiedPage(this.storagePort, page.key, parsed, page.checksum);
            }
          } catch (_) {
          }
        }
      }
      for (const [prefix2, dirtyMap] of this.activeDraft.dirtyRecords.entries()) {
        const catMap = this.cache.get(prefix2);
        if (catMap) {
          for (const [key2, rec] of dirtyMap.entries()) {
            if (rec === null) {
              catMap.delete(key2);
            } else {
              catMap.set(key2, deepFreeze3(rec));
            }
          }
        }
      }
      this.previousMasterRoot = this.activeMasterRoot;
      this.activeMasterRoot = deepFreeze3(finalMasterRoot);
      this.activeMeta = deepFreeze3(pubResult.meta);
      this.activeDraft = null;
      if (FOCUSED_OPTIMIZATIONS.enabled && !COW_OPTIMIZATIONS.factorE) {
        this.verifiedAggregates = null;
      } else if (this.verifiedAggregates) {
        this._recomputeAggregates();
      }
      cachePromotionMs = Math.max(0, safeNow() - tCacheStart);
      const totalCommitMs2 = Math.max(0, safeNow() - tCommitStart);
      const segmentationMs2 = totalSegMs;
      const accountedMs2 = treeMs + segmentationMs2 + rootSerializeHashMs + totalPublishMs + cachePromotionMs;
      const residualMs2 = Math.max(0, totalCommitMs2 - accountedMs2);
      const timing2 = {
        totalCommitMs: totalCommitMs2,
        treeMs,
        pathcopyMs: treeTiming?.pathcopyMs ?? 0,
        serializeHashMs: treeTiming?.serializeHashMs ?? 0,
        segmentationMs: segmentationMs2,
        rootSerializeHashMs,
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs,
        cachePromotionMs,
        residualMs: residualMs2
      };
      return {
        outcome: PUBLICATION_OUTCOMES.COMMITTED,
        writtenKeys: pubResult.writtenKeys,
        finalRootKey,
        meta: this.activeMeta,
        timing: timing2
      };
    }
    const totalCommitMs = Math.max(0, safeNow() - tCommitStart);
    const segmentationMs = totalSegMs;
    const accountedMs = treeMs + segmentationMs + rootSerializeHashMs + totalPublishMs;
    const residualMs = Math.max(0, totalCommitMs - accountedMs);
    const timing = {
      totalCommitMs,
      treeMs,
      pathcopyMs: treeTiming?.pathcopyMs ?? 0,
      serializeHashMs: treeTiming?.serializeHashMs ?? 0,
      segmentationMs,
      rootSerializeHashMs,
      pagePublishReadbackMs,
      rootPublishReadbackMs,
      metaPublishReadbackMs,
      totalPublishMs,
      cachePromotionMs: 0,
      residualMs
    };
    const outcome = pubResult.outcome;
    this.activeDraft = null;
    return {
      outcome,
      writtenKeys: pubResult.writtenKeys,
      finalRootKey,
      meta: this.activeMeta,
      timing
    };
  }
  /**
   * Discards the active in-memory transaction draft without modifying persistent storage.
   * If intent was committed to storage, the published INTENT root, meta, and journal evidence
   * are preserved in storage and in activeMasterRoot/activeMeta.
   */
  rollbackDraft() {
    this.activeDraft = null;
  }
  /**
   * Explicit operator / qualification recovery API to roll back an unfinished INTENT to previous root.
   * Must ONLY be invoked from clearly proven safe operator / qualification recovery flows,
   * NOT from generic error catches.
   * @param {{ state: string, previousRootKey: string }} [recoveredIntent]
   * @returns {{ meta: object, masterRoot: object }}
   */
  rollbackUnfinishedIntent(recoveredIntent = null) {
    const intent = recoveredIntent || (this.activeMeta?.phase === "INTENT" ? {
      state: "INTENT_PENDING",
      previousRootKey: this.previousMasterRoot?.pageKey || this.activeMeta.previousRootKey
    } : null);
    if (!intent || intent.state !== "INTENT_PENDING") {
      throw new Error("RECOVERY_ERROR: Can only roll back when in INTENT_PENDING state");
    }
    const rb = rollbackUnfinishedIntent(this.storagePort, intent);
    this.activeMasterRoot = this.previousMasterRoot || deepFreeze3(rb.masterRoot);
    this.activeMeta = deepFreeze3(rb.meta);
    this.previousMasterRoot = null;
    this.activeDraft = null;
    for (const prefix2 of CATEGORY_PREFIXES) {
      const catDesc = this.activeMasterRoot.categoryRoots ? this.activeMasterRoot.categoryRoots[prefix2] : null;
      const catMap = /* @__PURE__ */ new Map();
      if (catDesc && catDesc.pageKey) {
        const rawEntries = scanAllEntriesInTree(this.storagePort, catDesc);
        for (const entry of rawEntries) {
          let record = entry.data;
          if (entry.isSegmented) {
            record = reassembleSegmentedRecord(entry, this.storagePort);
          }
          catMap.set(entry.key, deepFreeze3(record));
        }
      }
      this.cache.set(prefix2, catMap);
    }
    return rb;
  }
};
function createSelectedGateway(storagePort) {
  setOptimizationMask("10100");
  FOCUSED_OPTIMIZATIONS.enabled = true;
  clearVerifiedPageCache(storagePort);
  return new StorageGateway(storagePort);
}
function createSelectedGarbageCollector(storagePort, gateway) {
  const session = new GCSession(storagePort);
  return () => {
    if (gateway.activeDraft || gateway.getFence().isFenced()) return { phase: "HELD", sweptKeys: [], aborted: false };
    const root = gateway.getActiveMasterRoot();
    if (!root) return { phase: "HELD", sweptKeys: [], aborted: false };
    const result = runDualRootMarkSweepGC(storagePort, root, gateway.previousMasterRoot, {
      session,
      incremental: true,
      markBudget: 20,
      maxDeletions: 20,
      batchSize: 50,
      generationBarrier: root.generation
    });
    return { phase: result.phase, sweptKeys: result.sweptKeys, aborted: result.aborted, reason: result.reason };
  };
}

// server-addons/economy/src/core/cow_storage.ts
var CATEGORIES = ["econ_acc", "econ_stl", "econ_lot", "econ_rec", "econ_op"];
var ID_FIELDS = ["accountId", "stallId", "lotId", "recoveryId", "opId"];
var clone3 = (value) => JSON.parse(JSON.stringify(value));
var CowLedgerStorage = class {
  constructor(port, validate) {
    this.port = port;
    this.validate = validate;
  }
  gateway = null;
  usage = {};
  collector = null;
  collectGarbage() {
    if (!this.gateway || this.gateway.activeDraft) return { phase: "HELD", swept: 0 };
    this.collector ??= createSelectedGarbageCollector(this.port, this.gateway);
    const result = this.collector();
    if (result.aborted) throw new EconomyError("CORRUPTED_DATA", `COW garbage collection fenced: ${result.reason}`);
    for (const key2 of result.sweptKeys) delete this.usage[key2];
    return { phase: result.phase, swept: result.sweptKeys.length };
  }
  loadAll() {
    const gateway = createSelectedGateway(this.port);
    const recovered = gateway.recover();
    if (!recovered) return null;
    gateway.assertConservation("development storage startup");
    const config = gateway.getRecord("econ_cfg", "ledger_state");
    if (!config || config.id !== "ledger_state" || !Number.isSafeInteger(config.logicalGeneration) || config.logicalGeneration < 0 || !("bankCommission" in config)) {
      throw new EconomyError("CORRUPTED_DATA", "COW ledger state configuration missing or invalid");
    }
    const categories = CATEGORIES.map((category) => {
      const records = [];
      for (const key2 of gateway.cache.get(category)?.keys() ?? []) {
        const record = gateway.getRecord(category, key2);
        records.push(this.validate(category, record));
      }
      return clone3(records);
    });
    this.gateway = gateway;
    const loadedStallColumns = /* @__PURE__ */ new Set();
    for (const stall of categories[1]) {
      if (stall.columnId) {
        if (loadedStallColumns.has(stall.columnId)) {
          throw new EconomyError("CORRUPTED_DATA", "Duplicate stall column identity");
        }
        loadedStallColumns.add(stall.columnId);
      }
    }
    const crownRecords = Array.from(gateway.cache.get("econ_auction")?.keys() ?? [], (key2) => validateCrownRecord(gateway.getRecord("econ_auction", key2)));
    this.usage = {};
    for (const key2 of this.port.listShardKeys("econ_")) {
      const raw = this.port.loadShard(key2);
      if (raw !== null) this.usage[key2] = this.bytes(raw);
    }
    return {
      schemaVersion: 3,
      generation: config.logicalGeneration,
      reserveDiamonds: gateway.getTotals().reserveDiamonds,
      monetary: validateMonetaryState(Object.fromEntries(Object.keys(emptyMonetaryState()).map((key2) => [key2, gateway.getTotals()[key2]]))),
      publicHolds: Array.from(gateway.cache.get("econ_hold")?.keys() ?? [], (key2) => clone3(validatePublicHold(gateway.getRecord("econ_hold", key2)))),
      auctionCalendar: config.auctionCalendar ? validateAuctionCalendar(config.auctionCalendar) : null,
      auctions: crownRecords.filter((r) => r.recordType === "AUCTION"),
      auctionClaims: crownRecords.filter((r) => r.recordType === "AUCTION_CLAIM"),
      bankCommission: clone3(config.bankCommission),
      accounts: categories[0],
      stalls: categories[1],
      lots: categories[2],
      recoveries: categories[3],
      operations: categories[4],
      shardBytesUsage: { ...this.usage }
    };
  }
  bytes(value) {
    let bytes = 0;
    for (const char of value) {
      const code = char.codePointAt(0);
      bytes += code <= 127 ? 1 : code <= 2047 ? 2 : code <= 65535 ? 3 : 4;
    }
    return bytes;
  }
  categories(data) {
    return {
      econ_acc: data.accounts,
      econ_stl: data.stalls,
      econ_lot: data.lots,
      econ_rec: data.recoveries,
      econ_op: data.operations
    };
  }
  validateSnapshot(data) {
    if (!Number.isSafeInteger(data.generation) || data.generation < 0 || !Number.isSafeInteger(data.reserveDiamonds) || data.reserveDiamonds < 0) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid COW snapshot generation/reserve");
    }
    let liabilities = 0;
    for (const account of data.accounts) {
      liabilities += account.coins + account.pendingCoins;
      if (!Number.isSafeInteger(liabilities)) throw new EconomyError("CORRUPTED_DATA", "Coin total overflow");
    }
    const monetary = validateMonetaryState(data.monetary ?? emptyMonetaryState());
    const holds = (data.publicHolds ?? []).map(validatePublicHold);
    if (data.auctionCalendar) validateAuctionCalendar(data.auctionCalendar);
    for (const record of [...data.auctions ?? [], ...data.auctionClaims ?? []]) validateCrownRecord(record);
    if (new Set(holds.map((hold) => hold.holdId)).size !== holds.length) throw new EconomyError("CORRUPTED_DATA", "Duplicate public hold");
    if (checkedCoinSum(holds.map((hold) => hold.status === "HELD" ? hold.coins : 0), "public hold sum") !== monetary.publicHeldCoins) {
      throw new EconomyError("CORRUPTED_DATA", "Public hold/root mismatch");
    }
    liabilities = checkedCoinSum([liabilities, ...Object.values(monetary)], "snapshot liabilities");
    if (!Number.isSafeInteger(10 * data.reserveDiamonds) || liabilities !== 10 * data.reserveDiamonds) {
      throw new EconomyError("CORRUPTED_DATA", "Legacy account reserve invariant failed before COW publication");
    }
    const categories = this.categories(data);
    const stallColumnIds = /* @__PURE__ */ new Set();
    for (const stall of data.stalls) {
      if (stall.columnId) {
        if (stallColumnIds.has(stall.columnId)) {
          throw new EconomyError("CORRUPTED_DATA", "Duplicate stall column identity");
        }
        stallColumnIds.add(stall.columnId);
      }
    }
    CATEGORIES.forEach((category, index) => {
      const identities = /* @__PURE__ */ new Set();
      for (const record of categories[category]) {
        this.validate(category, record);
        const key2 = record[ID_FIELDS[index]];
        if (typeof key2 !== "string" || !key2 || identities.has(key2)) {
          throw new EconomyError("CORRUPTED_DATA", `Duplicate/invalid ${category} record identity`);
        }
        identities.add(key2);
      }
    });
  }
  saveAll(data, phase) {
    this.validateSnapshot(data);
    const categories = this.categories(data);
    const monetary = validateMonetaryState(data.monetary ?? emptyMonetaryState());
    const state = { id: "ledger_state", logicalGeneration: data.generation, bankCommission: data.bankCommission, auctionCalendar: data.auctionCalendar ?? null };
    const crownRecords = [...data.auctions ?? [], ...data.auctionClaims ?? []];
    if (new Set(crownRecords.map((r) => r.id)).size !== crownRecords.length) throw new EconomyError("CORRUPTED_DATA", "Duplicate crown record identity");
    if (!this.gateway) {
      if (phase === "INTENT") throw new EconomyError("STORAGE_ERROR", "COW must bootstrap before first operation intent");
      const oldMeta = this.port.loadShard("econ_meta");
      if (oldMeta !== null) {
        const backup = this.port.loadShard("econ_migration_legacy_meta");
        if (backup !== null && backup !== oldMeta) throw new EconomyError("STORAGE_ERROR", "Conflicting legacy migration backup");
        this.port.saveShard("econ_migration_legacy_meta", oldMeta);
        if (this.port.loadShard("econ_migration_legacy_meta") !== oldMeta) throw new EconomyError("STORAGE_ERROR", "Legacy metadata backup readback failed");
      }
      const gateway2 = createSelectedGateway(this.port);
      gateway2.initFresh(1, { ...categories, econ_cfg: [state], econ_hold: data.publicHolds ?? [], econ_auction: crownRecords }, { reserveDiamonds: data.reserveDiamonds, ...monetary });
      gateway2.assertConservation("development bootstrap");
      this.gateway = gateway2;
      for (const key2 of this.port.listShardKeys("econ_")) {
        const raw = this.port.loadShard(key2);
        if (raw !== null) this.usage[key2] = this.bytes(raw);
      }
      return { ...this.usage };
    }
    const gateway = this.gateway;
    if (phase === "INTENT" && gateway.activeDraft) throw new EconomyError("STORAGE_ERROR", "Second intent while COW draft active");
    if (!gateway.activeDraft) {
      const gen = gateway.getActiveMasterRoot().generation;
      gateway.beginTransactionDraft(gen + 1, gen + 2);
    }
    const stage = phase === "INTENT" ? gateway.stageIntentRecord.bind(gateway) : gateway.stageRecord.bind(gateway);
    CATEGORIES.forEach((category, index) => {
      const present = /* @__PURE__ */ new Set();
      for (const record of categories[category]) {
        const key2 = record[ID_FIELDS[index]];
        present.add(key2);
        if (JSON.stringify(gateway.getRecord(category, key2)) !== JSON.stringify(record)) stage(category, key2, record);
      }
      for (const key2 of gateway.cache.get(category)?.keys() ?? []) {
        if (!present.has(key2)) stage(category, key2, null);
      }
    });
    stage("econ_cfg", "ledger_state", state);
    const holdIds = /* @__PURE__ */ new Set();
    for (const hold of data.publicHolds ?? []) {
      holdIds.add(hold.holdId);
      if (JSON.stringify(gateway.getRecord("econ_hold", hold.holdId)) !== JSON.stringify(hold)) stage("econ_hold", hold.holdId, hold);
    }
    for (const id of gateway.cache.get("econ_hold")?.keys() ?? []) if (!holdIds.has(id)) stage("econ_hold", id, null);
    const crownIds = /* @__PURE__ */ new Set();
    for (const record of crownRecords) {
      crownIds.add(record.id);
      if (JSON.stringify(gateway.getRecord("econ_auction", record.id)) !== JSON.stringify(record)) stage("econ_auction", record.id, record);
    }
    for (const id of gateway.cache.get("econ_auction")?.keys() ?? []) if (!crownIds.has(id)) stage("econ_auction", id, null);
    const written = [];
    if (phase === "INTENT") {
      if (data.reserveDiamonds !== gateway.getTotals().reserveDiamonds) throw new EconomyError("STORAGE_ERROR", "Intent changed diamond reserve");
      for (const key2 of Object.keys(monetary)) {
        if (monetary[key2] !== gateway.getTotals()[key2]) {
          throw new EconomyError("STORAGE_ERROR", `Intent changed monetary obligation ${key2}`);
        }
      }
      const savedHolds = gateway.cache.get("econ_hold") ?? /* @__PURE__ */ new Map();
      if (savedHolds.size !== holdIds.size || (data.publicHolds ?? []).some((hold) => JSON.stringify(gateway.getRecord("econ_hold", hold.holdId)) !== JSON.stringify(hold))) {
        throw new EconomyError("STORAGE_ERROR", "Intent changed public liabilities before final settlement");
      }
      for (const account of data.accounts) {
        const old = gateway.getRecord("econ_acc", account.accountId);
        if (!old || account.coins !== old.coins || account.pendingCoins !== old.pendingCoins) {
          throw new EconomyError("STORAGE_ERROR", "Intent changed account balances");
        }
      }
      const intent = gateway.commitIntent({ detailedTiming: false });
      if (intent.outcome !== "COMMITTED") throw new EconomyError("STORAGE_ERROR", "COW intent not proven committed");
      written.push(...intent.writtenKeys);
      gateway.assertConservation("development post-intent");
    } else {
      if (!gateway.activeDraft.intentCommitted) {
        const intent = gateway.commitIntent({ detailedTiming: false });
        if (intent.outcome !== "COMMITTED") throw new EconomyError("STORAGE_ERROR", "COW standalone intent not proven committed");
        written.push(...intent.writtenKeys);
      }
      gateway.stageTotals({ reserveDiamonds: data.reserveDiamonds, ...monetary });
      gateway.assertConservation("development pre-final");
      const final = gateway.commitFinal({ detailedTiming: false });
      if (final.outcome !== "COMMITTED") throw new EconomyError("STORAGE_ERROR", "COW final not proven committed");
      written.push(...final.writtenKeys);
      gateway.assertConservation("development post-final");
    }
    for (const key2 of [...written, "econ_meta"]) {
      const raw = this.port.loadShard(key2);
      if (raw !== null) this.usage[key2] = this.bytes(raw);
    }
    return { ...this.usage };
  }
};

// server-addons/economy/src/core/sale_receipts.ts
function validatedSalesFields(record) {
  const marketTaxRemainder = checkedCoins(record.marketTaxRemainder ?? 0, "marketTaxRemainder");
  if (marketTaxRemainder > 19) throw new Error("Market tax carry exceeds 19");
  const salesCompletionSequence = checkedCoins(record.salesCompletionSequence ?? 0, "salesCompletionSequence");
  const salesAcknowledgedSequence = checkedCoins(record.salesAcknowledgedSequence ?? 0, "salesAcknowledgedSequence");
  const unreadSaleCount = checkedCoins(record.unreadSaleCount ?? 0, "unreadSaleCount");
  const unreadSaleGrossCoins = checkedCoins(record.unreadSaleGrossCoins ?? 0, "unreadSaleGrossCoins");
  const unreadSaleTaxCoins = checkedCoins(record.unreadSaleTaxCoins ?? 0, "unreadSaleTaxCoins");
  const unreadSaleNetCoins = checkedCoins(record.unreadSaleNetCoins ?? 0, "unreadSaleNetCoins");
  const unreadSaleRebateCoins = checkedCoins(record.unreadSaleRebateCoins ?? 0, "unreadSaleRebateCoins");
  if (salesAcknowledgedSequence > salesCompletionSequence || unreadSaleCount !== salesCompletionSequence - salesAcknowledgedSequence || unreadSaleGrossCoins !== checkedCoinSum([unreadSaleTaxCoins, unreadSaleNetCoins], "unread total") || unreadSaleCount === 0 && (unreadSaleGrossCoins !== 0 || unreadSaleRebateCoins !== 0) || unreadSaleRebateCoins > unreadSaleTaxCoins) throw new Error("Invalid sale acknowledgement totals");
  const receipts = record.recentSales ?? [];
  if (!Array.isArray(receipts) || receipts.length > 20) throw new Error("Invalid recent sale receipt window");
  let last = 0;
  const ids = /* @__PURE__ */ new Set();
  const recentSales = receipts.map((raw) => {
    const r = raw;
    if (!r || typeof r.saleId !== "string" || !r.saleId || ids.has(r.saleId) || typeof r.buyerDisplayName !== "string" || typeof r.itemDisplayName !== "string" || r.buyerDisplayName.length > 96 || r.itemDisplayName.length > 160) throw new Error("Invalid sale receipt identity");
    for (const field of ["completionSequence", "bundleCount", "grossCoins", "taxCoins", "netCoins", "timestamp"]) checkedCoins(r[field], field);
    if (r.charterRebateCoins !== void 0 && (checkedCoins(r.charterRebateCoins, "Charter rebate") > r.taxCoins || r.charterRebateCoins > 20)) throw Error("Invalid sale Charter rebate");
    if (r.bundleCount < 1 || r.completionSequence <= last || r.completionSequence > salesCompletionSequence || r.grossCoins !== checkedCoinSum([r.taxCoins, r.netCoins], "receipt total")) throw new Error("Invalid sale receipt amounts/order");
    last = r.completionSequence;
    ids.add(r.saleId);
    return { ...r };
  });
  return {
    marketTaxRemainder,
    recentSales,
    salesCompletionSequence,
    salesAcknowledgedSequence,
    unreadSaleCount,
    unreadSaleGrossCoins,
    unreadSaleTaxCoins,
    unreadSaleNetCoins,
    unreadSaleRebateCoins
  };
}
function appendCompletedSale(account, receipt) {
  const fields = validatedSalesFields(account);
  const sequence = checkedCoinSum([fields.salesCompletionSequence, 1], "sale sequence");
  const completed = { ...receipt, completionSequence: sequence };
  Object.assign(account, fields, {
    salesCompletionSequence: sequence,
    recentSales: [...fields.recentSales, completed].slice(-20),
    unreadSaleCount: checkedCoinSum([fields.unreadSaleCount, 1], "unread sales"),
    unreadSaleGrossCoins: checkedCoinSum([fields.unreadSaleGrossCoins, receipt.grossCoins], "unread gross"),
    unreadSaleTaxCoins: checkedCoinSum([fields.unreadSaleTaxCoins, receipt.taxCoins], "unread tax"),
    unreadSaleNetCoins: checkedCoinSum([fields.unreadSaleNetCoins, receipt.netCoins], "unread net"),
    unreadSaleRebateCoins: checkedCoinSum([fields.unreadSaleRebateCoins, receipt.charterRebateCoins ?? 0], "unread Charter rebate")
  });
  validatedSalesFields(account);
  return completed;
}

// server-addons/economy/src/core/storage.ts
var CURRENT_SCHEMA_VERSION = 2;
function computeChecksum3(str) {
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ code & 255, 16777619);
    h2 = Math.imul(h2 ^ code >> 8 & 255, 1540483477);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
function utf8ByteLength2(str) {
  let s = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 127) s += 1;
    else if (code <= 2047) s += 2;
    else if (code >= 55296 && code <= 56319) {
      s += 4;
      i++;
    } else s += 3;
  }
  return s;
}
var LegacyStorageManager = class {
  constructor(storagePort, config) {
    this.storagePort = storagePort;
    this.config = config;
  }
  validateCowRecord(category, record) {
    switch (category) {
      case "econ_acc":
        return this.validateAccountRecord(record, 2);
      case "econ_stl":
        return this.validateStallRecord(record, 2);
      case "econ_lot":
        return this.validateLotRecord(record, 2);
      case "econ_rec":
        return this.validateQuarantineRecord(record, 2);
      case "econ_op":
        return this.validateOperationRecord(record, 2);
    }
  }
  loadAll() {
    const allKeys = this.storagePort.listShardKeys("econ_");
    for (const key2 of allKeys) {
      if (key2 === "econ_meta") continue;
      const raw = this.storagePort.loadShard(key2);
      if (raw !== null) {
        try {
          JSON.parse(raw);
        } catch (err) {
          throw new EconomyError(
            "CORRUPTED_DATA",
            `Shard '${key2}' contains malformed JSON: ${String(err)}`
          );
        }
      }
    }
    const metaRaw = this.storagePort.loadShard("econ_meta");
    if (metaRaw === null) {
      return null;
    }
    let meta;
    try {
      meta = JSON.parse(metaRaw);
    } catch (err) {
      throw new EconomyError(
        "CORRUPTED_DATA",
        `Meta shard 'econ_meta' is malformed JSON: ${String(err)}`
      );
    }
    if (typeof meta !== "object" || meta === null) {
      throw new EconomyError("CORRUPTED_DATA", "Meta shard 'econ_meta' is not an object");
    }
    if (meta.schemaVersion !== 1 && meta.schemaVersion !== CURRENT_SCHEMA_VERSION) {
      throw new EconomyError(
        "CORRUPTED_DATA",
        `Unsupported schema version ${meta.schemaVersion}; expected ${CURRENT_SCHEMA_VERSION}`
      );
    }
    if (!Number.isSafeInteger(meta.generation) || meta.generation < 0) {
      throw new EconomyError("CORRUPTED_DATA", `Invalid generation in meta: ${meta.generation}`);
    }
    if (!Number.isSafeInteger(meta.reserveDiamonds) || meta.reserveDiamonds < 0) {
      throw new EconomyError(
        "CORRUPTED_DATA",
        `Invalid reserveDiamonds in meta: ${meta.reserveDiamonds}`
      );
    }
    const shardBytesUsage = {
      econ_meta: utf8ByteLength2(metaRaw)
    };
    const categories = [
      ["econ_acc", meta.accountShardCount],
      ["econ_stl", meta.stallShardCount],
      ["econ_lot", meta.lotShardCount],
      ["econ_rec", meta.recoveryShardCount],
      ["econ_op", meta.opShardCount]
    ];
    for (const [prefix2, count] of categories) {
      if (!Number.isSafeInteger(count) || count < 0 || count > allKeys.length) {
        throw new EconomyError("CORRUPTED_DATA", `Invalid shard count for ${prefix2}`);
      }
    }
    if (meta.shards !== void 0 && !Array.isArray(meta.shards)) throw new EconomyError("CORRUPTED_DATA", "Invalid shard descriptors");
    if (meta.schemaVersion === 2 && (!Array.isArray(meta.shards) || !meta.metaChecksum)) {
      throw new EconomyError("CORRUPTED_DATA", "Version 2 requires checksummed shard descriptors");
    }
    if (meta.metaChecksum !== void 0 && (!Array.isArray(meta.shards) || meta.metaChecksum !== computeChecksum3(JSON.stringify(meta.shards)))) {
      throw new EconomyError("CORRUPTED_DATA", "Shard descriptor checksum mismatch");
    }
    if (Array.isArray(meta.shards)) {
      const expected = /* @__PURE__ */ new Set();
      for (const [prefix2, count] of categories) for (let i = 0; i < count; i++) expected.add(`${prefix2}_g${meta.generation}_${i}`);
      if (meta.shards.length !== expected.size) throw new EconomyError("CORRUPTED_DATA", "Shard descriptor count mismatch");
      for (const desc of meta.shards) {
        if (!desc || !expected.delete(desc.key) || !Number.isSafeInteger(desc.byteLength) || desc.byteLength < 0 || typeof desc.checksum !== "string") {
          throw new EconomyError("CORRUPTED_DATA", "Invalid or duplicate shard descriptor");
        }
        const raw = this.storagePort.loadShard(desc.key);
        if (raw === null) throw new EconomyError("CORRUPTED_DATA", `Missing expected referenced shard '${desc.key}' for generation ${meta.generation}`);
        if (utf8ByteLength2(raw) !== desc.byteLength || computeChecksum3(raw) !== desc.checksum) {
          throw new EconomyError("CORRUPTED_DATA", `Checksum or byte length mismatch on shard '${desc.key}'`);
        }
      }
    }
    const accounts = this.loadCategoryShards(
      "econ_acc",
      meta.generation,
      meta.accountShardCount,
      shardBytesUsage,
      (item2) => this.validateAccountRecord(item2, meta.schemaVersion),
      meta.shards
    );
    const stalls = this.loadCategoryShards(
      "econ_stl",
      meta.generation,
      meta.stallShardCount,
      shardBytesUsage,
      (item2) => this.validateStallRecord(item2, meta.schemaVersion),
      meta.shards
    );
    const lots = this.loadCategoryShards(
      "econ_lot",
      meta.generation,
      meta.lotShardCount,
      shardBytesUsage,
      (item2) => this.validateLotRecord(item2, meta.schemaVersion),
      meta.shards
    );
    const recoveries = this.loadCategoryShards(
      "econ_rec",
      meta.generation,
      meta.recoveryShardCount,
      shardBytesUsage,
      (item2) => this.validateQuarantineRecord(item2, meta.schemaVersion),
      meta.shards
    );
    const operations = this.loadCategoryShards(
      "econ_op",
      meta.generation,
      meta.opShardCount,
      shardBytesUsage,
      (item2) => this.validateOperationRecord(item2, meta.schemaVersion),
      meta.shards
    );
    for (const ids of [
      accounts.map((r) => r.accountId),
      stalls.map((r) => r.stallId),
      lots.map((r) => r.lotId),
      recoveries.map((r) => r.recoveryId),
      operations.map((r) => r.opId)
    ]) {
      if (new Set(ids).size !== ids.length) throw new EconomyError("CORRUPTED_DATA", "Duplicate persisted record identity");
    }
    const definedColumns = stalls.map((r) => r.columnId).filter((c) => typeof c === "string" && c.length > 0);
    if (new Set(definedColumns).size !== definedColumns.length) {
      throw new EconomyError("CORRUPTED_DATA", "Duplicate persisted stall column identity");
    }
    return {
      schemaVersion: meta.schemaVersion,
      generation: meta.generation,
      reserveDiamonds: meta.reserveDiamonds,
      bankCommission: meta.bankCommission,
      accounts,
      stalls,
      lots,
      recoveries,
      operations,
      shardBytesUsage
    };
  }
  saveAll(data) {
    const shardBytesUsage = {};
    const shardDescriptors = [];
    const generation = data.generation;
    const saveStallColumns = data.stalls.map((r) => r.columnId).filter((c) => typeof c === "string" && c.length > 0);
    if (new Set(saveStallColumns).size !== saveStallColumns.length) {
      throw new EconomyError("CORRUPTED_DATA", "Duplicate stall column identity");
    }
    const accountShardCount = this.saveCategoryShards(
      "econ_acc",
      generation,
      data.accounts,
      shardBytesUsage,
      shardDescriptors
    );
    const stallShardCount = this.saveCategoryShards(
      "econ_stl",
      generation,
      data.stalls,
      shardBytesUsage,
      shardDescriptors
    );
    const lotShardCount = this.saveCategoryShards(
      "econ_lot",
      generation,
      data.lots,
      shardBytesUsage,
      shardDescriptors
    );
    const recoveryShardCount = this.saveCategoryShards(
      "econ_rec",
      generation,
      data.recoveries,
      shardBytesUsage,
      shardDescriptors
    );
    const opShardCount = this.saveCategoryShards(
      "econ_op",
      generation,
      data.operations,
      shardBytesUsage,
      shardDescriptors
    );
    const meta = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      generation,
      reserveDiamonds: data.reserveDiamonds,
      bankCommission: data.bankCommission,
      accountShardCount,
      stallShardCount,
      lotShardCount,
      recoveryShardCount,
      opShardCount,
      shards: shardDescriptors,
      metaChecksum: computeChecksum3(JSON.stringify(shardDescriptors))
    };
    const metaRaw = JSON.stringify(meta);
    this.storagePort.saveShard("econ_meta", metaRaw);
    if (this.storagePort.loadShard("econ_meta") !== metaRaw) throw new EconomyError("STORAGE_ERROR", "Meta write read-back mismatch");
    shardBytesUsage["econ_meta"] = utf8ByteLength2(metaRaw);
    this.cleanupOldGenerations(generation - 2);
    return shardBytesUsage;
  }
  loadCategoryShards(prefix2, generation, shardCount, shardBytesUsage, validator, explicitDescriptors) {
    const items = [];
    let keys = [];
    if (explicitDescriptors && explicitDescriptors.length > 0) {
      keys = explicitDescriptors.filter((d) => d.key.startsWith(`${prefix2}_g${generation}_`)).map((d) => d.key);
    }
    if (keys.length === 0) {
      for (let i = 0; i < shardCount; i++) {
        const genKey = `${prefix2}_g${generation}_${i}`;
        const legacyKey = `${prefix2}_${i}`;
        if (this.storagePort.loadShard(genKey) !== null) {
          keys.push(genKey);
        } else {
          keys.push(legacyKey);
        }
      }
    }
    for (const key2 of keys) {
      const raw = this.storagePort.loadShard(key2);
      if (raw === null) {
        throw new EconomyError(
          "CORRUPTED_DATA",
          `Missing expected shard '${key2}' (declared count: ${shardCount})`
        );
      }
      shardBytesUsage[key2] = utf8ByteLength2(raw);
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new EconomyError(
          "CORRUPTED_DATA",
          `Shard '${key2}' contains malformed JSON: ${String(err)}`
        );
      }
      if (!Array.isArray(parsed)) {
        throw new EconomyError("CORRUPTED_DATA", `Shard '${key2}' is not an array`);
      }
      for (const item2 of parsed) {
        items.push(validator(item2));
      }
    }
    return items;
  }
  saveCategoryShards(prefix2, generation, items, shardBytesUsage, shardDescriptors) {
    const chunks = [];
    let currentChunk = [];
    for (const item2 of items) {
      if (utf8ByteLength2(JSON.stringify([item2])) > this.config.maxShardBytes) {
        throw new EconomyError("STORAGE_ERROR", `Single item in category '${prefix2}' exceeds maxShardBytes`);
      }
      currentChunk.push(item2);
      const testJson = JSON.stringify(currentChunk);
      const bytes = utf8ByteLength2(testJson);
      if (bytes > this.config.maxShardBytes) {
        currentChunk.pop();
        if (currentChunk.length === 0) {
          throw new EconomyError(
            "STORAGE_ERROR",
            `Single item in category '${prefix2}' exceeds maxShardBytes (${bytes} > ${this.config.maxShardBytes})`
          );
        }
        chunks.push(currentChunk);
        currentChunk = [item2];
      }
    }
    if (currentChunk.length > 0 || chunks.length === 0) {
      chunks.push(currentChunk);
    }
    for (let i = 0; i < chunks.length; i++) {
      const key2 = `${prefix2}_g${generation}_${i}`;
      const raw = JSON.stringify(chunks[i]);
      this.storagePort.saveShard(key2, raw);
      if (this.storagePort.loadShard(key2) !== raw) throw new EconomyError("STORAGE_ERROR", `Shard '${key2}' write read-back mismatch`);
      const byteLen = utf8ByteLength2(raw);
      const chk = computeChecksum3(raw);
      shardBytesUsage[key2] = byteLen;
      shardDescriptors.push({ key: key2, byteLength: byteLen, checksum: chk });
    }
    return chunks.length;
  }
  cleanupOldGenerations(maxRetainedOldGen) {
    if (maxRetainedOldGen < 1) return;
    const allKeys = this.storagePort.listShardKeys("econ_");
    const genRegex = /^econ_[a-z]+_g(\d+)_\d+$/;
    for (const key2 of allKeys) {
      const match = genRegex.exec(key2);
      if (match) {
        const gen = parseInt(match[1], 10);
        if (gen <= maxRetainedOldGen) {
          this.storagePort.deleteShard(key2);
        }
      }
    }
  }
  validateAccountRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid account record: not an object");
    }
    const rec = val;
    if (typeof rec.accountId !== "string" || rec.accountId.length === 0) {
      throw new EconomyError("CORRUPTED_DATA", "Account record missing accountId");
    }
    if (typeof rec.coins !== "number" || !Number.isSafeInteger(rec.coins) || rec.coins < 0 || rec.coins > 2e9) {
      throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid coins: ${rec.coins}`);
    }
    if (typeof rec.revision !== "number" || !Number.isSafeInteger(rec.revision) || rec.revision < 0) {
      throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid revision`);
    }
    const pendingCoins = schemaVersion === 1 ? 0 : rec.pendingCoins;
    const lifetimeSalesCoins = schemaVersion === 1 ? 0 : rec.lifetimeSalesCoins;
    const salesTrackedSince = schemaVersion === 1 ? Date.now() : rec.salesTrackedSince;
    for (const [name, value] of Object.entries({ pendingCoins, lifetimeSalesCoins, salesTrackedSince })) {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid ${name}`);
    }
    if (rec.coins + pendingCoins > this.config.maxBalanceCoins) throw new EconomyError("CORRUPTED_DATA", "Combined account balance exceeds cap");
    if (rec.lastTransferSequence !== void 0 && (!Number.isSafeInteger(rec.lastTransferSequence) || rec.lastTransferSequence < 0)) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid persisted transfer sequence");
    }
    if (rec.lastRoyalDepositSequence !== void 0 && (!Number.isSafeInteger(rec.lastRoyalDepositSequence) || rec.lastRoyalDepositSequence < 0)) throw new EconomyError("CORRUPTED_DATA", "Invalid Royal deposit sequence");
    if (rec.lastAuctionBidSequence !== void 0 && (!Number.isSafeInteger(rec.lastAuctionBidSequence) || rec.lastAuctionBidSequence < 0)) throw new EconomyError("CORRUPTED_DATA", "Invalid auction bid sequence");
    if (rec.lastUpgradeSequence !== void 0 && (!Number.isSafeInteger(rec.lastUpgradeSequence) || rec.lastUpgradeSequence < 0)) throw new EconomyError("CORRUPTED_DATA", "Invalid persisted upgrade sequence");
    if (rec.centralBankerMilestoneEligible !== void 0 && typeof rec.centralBankerMilestoneEligible !== "boolean") throw new EconomyError("CORRUPTED_DATA", "Invalid Central Banker eligibility");
    return {
      ...rec.centralBankerMilestoneEligible !== void 0 ? { centralBankerMilestoneEligible: rec.centralBankerMilestoneEligible } : {},
      accountId: rec.accountId,
      lastRoyalDepositSequence: rec.lastRoyalDepositSequence,
      pendingCoins,
      lifetimeSalesCoins,
      ...rec.hasSoldRestockedStock === true ? { hasSoldRestockedStock: true } : {},
      salesTrackedSince,
      displayName: typeof rec.displayName === "string" ? rec.displayName : rec.accountId,
      coins: rec.coins,
      revision: rec.revision,
      lastTransferSequence: rec.lastTransferSequence ?? 0,
      lastAuctionBidSequence: rec.lastAuctionBidSequence ?? 0,
      lastUpgradeSequence: rec.lastUpgradeSequence ?? 0,
      bankCardActivated: rec.bankCardActivated === true,
      ...validatedSalesFields(rec),
      firstListingMilestonePending: Boolean(rec.firstListingMilestonePending),
      hasListedBefore: Boolean(rec.hasListedBefore),
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now()
    };
  }
  validateStallRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid stall record");
    }
    const rec = val;
    if (typeof rec.stallId !== "string" || typeof rec.ownerAccountId !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Stall record missing stallId or ownerAccountId");
    }
    if (!Array.isArray(rec.lotIds)) {
      throw new EconomyError("CORRUPTED_DATA", `Stall ${rec.stallId} lotIds must be an array`);
    }
    if (rec.tier !== void 0 && (typeof rec.tier !== "number" || !Number.isSafeInteger(rec.tier) || rec.tier !== 5 && rec.tier !== 10 && rec.tier !== 20)) {
      throw new EconomyError("CORRUPTED_DATA", `Stall ${rec.stallId} has invalid tier: ${rec.tier}`);
    }
    if (rec.columnId !== void 0 && (typeof rec.columnId !== "string" || rec.columnId.length === 0 || rec.columnId.length > 64)) {
      throw new EconomyError("CORRUPTED_DATA", `Stall ${rec.stallId} has invalid columnId: ${rec.columnId}`);
    }
    if (schemaVersion === 2 && (!["ACTIVE", "DRAINING"].includes(rec.status) || !Number.isSafeInteger(rec.revision) || rec.revision < 0 || rec.stallId.length === 0 || rec.ownerAccountId.length === 0 || rec.lotIds.some((id) => typeof id !== "string" || id.length === 0) || new Set(rec.lotIds).size !== rec.lotIds.length)) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 stall ${rec.stallId}`);
    const tier = rec.tier !== void 0 ? rec.tier : 5;
    return {
      status: rec.status === "DRAINING" ? "DRAINING" : "ACTIVE",
      stallId: rec.stallId,
      ownerAccountId: rec.ownerAccountId,
      displayName: typeof rec.displayName === "string" ? rec.displayName : rec.stallId,
      location: rec.location ?? { dimension: "overworld", x: 0, y: 0, z: 0 },
      revision: typeof rec.revision === "number" ? rec.revision : 1,
      tier,
      ...rec.columnId !== void 0 ? { columnId: rec.columnId } : {},
      lotIds: rec.lotIds,
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now()
    };
  }
  validateLotRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid lot record");
    }
    const rec = val;
    if (typeof rec.lotId !== "string" || typeof rec.stallId !== "string" || typeof rec.sellerAccountId !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Lot record missing IDs");
    }
    if (typeof rec.priceCoins !== "number" || !Number.isSafeInteger(rec.priceCoins) || rec.priceCoins < 1 || rec.priceCoins > 9999) {
      throw new EconomyError("CORRUPTED_DATA", `Lot ${rec.lotId} has invalid price: ${rec.priceCoins}`);
    }
    if (typeof rec.count !== "number" || !Number.isSafeInteger(rec.count) || rec.count < 1) {
      throw new EconomyError("CORRUPTED_DATA", `Lot ${rec.lotId} has invalid count: ${rec.count}`);
    }
    if (schemaVersion === 2 && (!["ACTIVE", "SOLD", "DELISTED", "FORECLOSED"].includes(rec.status) || !Number.isSafeInteger(rec.revision) || rec.revision < 0 || !rec.lotId || !rec.stallId || !rec.sellerAccountId || typeof rec.escrowSlotKey !== "string" || !rec.escrowSlotKey)) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 lot ${rec.lotId}`);
    if (rec.catalog !== void 0) {
      try {
        validateListingCatalog(rec.catalog, rec.priceCoins);
        if (rec.catalog.components.reduce((sum, c) => sum + c.quantity, 0) !== rec.count || rec.status === "ACTIVE" && (!rec.catalog.stock.length || rec.escrowSlotKey !== rec.catalog.stock[0].escrowSlotKeys[0])) throw Error("Catalog quantities or primary custody address changed");
      } catch (error) {
        throw new EconomyError("CORRUPTED_DATA", `Invalid catalog for lot ${rec.lotId}: ${String(error)}`);
      }
    }
    if (rec.deliveredRestockSales !== void 0 && (!Number.isSafeInteger(rec.deliveredRestockSales) || rec.deliveredRestockSales < 0))
      throw new EconomyError("CORRUPTED_DATA", "Invalid delivered restock sale count");
    return {
      ...rec.deliveredRestockSales !== void 0 ? { deliveredRestockSales: rec.deliveredRestockSales } : {},
      ...rec.catalog !== void 0 ? { catalog: JSON.parse(JSON.stringify(rec.catalog)) } : {},
      lotId: rec.lotId,
      stallId: rec.stallId,
      sellerAccountId: rec.sellerAccountId,
      priceCoins: rec.priceCoins,
      count: rec.count,
      escrowSlotKey: typeof rec.escrowSlotKey === "string" ? rec.escrowSlotKey : `esc_${rec.lotId}`,
      itemPreview: rec.itemPreview ?? { typeId: "unknown", amount: rec.count },
      revision: typeof rec.revision === "number" ? rec.revision : 1,
      status: rec.status ?? "ACTIVE",
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now()
    };
  }
  validateQuarantineRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid quarantine record");
    }
    const rec = val;
    if (typeof rec.recoveryId !== "string" || typeof rec.ownerAccountId !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Quarantine record missing recoveryId or ownerAccountId");
    }
    const validStatuses = ["PENDING", "CLAIMED", "WRITTEN_OFF", "BLOCKED"];
    if (schemaVersion === 2 && (!validStatuses.includes(rec.status) || !rec.recoveryId || !rec.ownerAccountId || !Number.isSafeInteger(rec.count) || rec.count < (rec.cargo && rec.status === "CLAIMED" ? 0 : 1) || rec.originStallId !== void 0 && (typeof rec.originStallId !== "string" || !rec.originStallId))) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 recovery ${rec.recoveryId}`);
    if (rec.cargo !== void 0) {
      try {
        validateRecoveryCargo(rec.cargo);
        const remaining = cargoRemaining(rec.cargo);
        if (rec.count !== remaining || rec.status === "CLAIMED" !== (remaining === 0)) throw Error("Composite recovery total changed");
      } catch (error) {
        throw new EconomyError("CORRUPTED_DATA", String(error));
      }
    }
    const status = validStatuses.includes(rec.status) ? rec.status : "PENDING";
    return {
      ...rec.cargo ? { cargo: JSON.parse(JSON.stringify(rec.cargo)) } : {},
      recoveryId: rec.recoveryId,
      originStallId: rec.originStallId,
      ownerAccountId: rec.ownerAccountId,
      opId: typeof rec.opId === "string" ? rec.opId : "",
      escrowSlotKey: typeof rec.escrowSlotKey === "string" ? rec.escrowSlotKey : "",
      itemPreview: rec.itemPreview ?? { typeId: "unknown", amount: 1 },
      count: typeof rec.count === "number" ? rec.count : 1,
      reason: typeof rec.reason === "string" ? rec.reason : "unknown",
      status,
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      claimedAt: rec.claimedAt
    };
  }
  validateOperationRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid operation record");
    }
    const rec = val;
    if (typeof rec.opId !== "string" || typeof rec.type !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Operation record missing opId or type");
    }
    const validStatuses = ["COMMITTED", "FAILED", "QUARANTINED", "PENDING"];
    const validTypes = [
      "ROYAL_DEPOSIT",
      "AUCTION_CONFIGURE",
      "AUCTION_OPEN",
      "AUCTION_BID",
      "AUCTION_SETTLE",
      "AUCTION_CLAIM",
      "ACTIVATE_CARD",
      "TRANSFER",
      "COLLECT_EARNINGS",
      "DEPOSIT",
      "WITHDRAW",
      "CLAIM_STALL",
      "UPGRADE_STALL",
      "RENAME_STALL",
      "ABANDON_STALL",
      "FORECLOSE_STALL",
      "LIST",
      "REPRICE",
      "DELIST",
      "BUY",
      "RECOVERY_CLAIM",
      "ADMIN_GIVE",
      "ADMIN_TAKE",
      "COMMISSION_BANK",
      "DECOMMISSION_BANK"
    ];
    if (schemaVersion === 2 && (!validStatuses.includes(rec.status) || !validTypes.includes(rec.type) || !rec.opId || !Number.isSafeInteger(rec.generation) || rec.generation < 0 || !Array.isArray(rec.affectedAccounts) || rec.affectedAccounts.some((id) => typeof id !== "string" || !id))) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 operation ${rec.opId}`);
    const status = validStatuses.includes(rec.status) ? rec.status : "COMMITTED";
    if (rec.type === "TRANSFER") {
      const details = rec.details;
      if (!details || typeof details.requestId !== "string" || !/^[1-9][0-9]{0,14}$/.test(details.requestId) || typeof details.recipientId !== "string" || !details.recipientId || details.recipientId === rec.initiatorAccountId || !Number.isSafeInteger(details.amountCoins) || details.amountCoins < 1 || !Array.isArray(rec.affectedAccounts) || !rec.affectedAccounts.includes(rec.initiatorAccountId) || !rec.affectedAccounts.includes(details.recipientId)) {
        throw new EconomyError("CORRUPTED_DATA", `Invalid transfer journal ${rec.opId}`);
      }
      if (details.receipt !== void 0) {
        const receipt = details.receipt;
        if (!receipt || typeof receipt !== "object" || receipt.opId !== rec.opId || receipt.requestId !== details.requestId || receipt.senderAccountId !== rec.initiatorAccountId || receipt.recipientAccountId !== details.recipientId || receipt.amountCoins !== details.amountCoins || receipt.timestamp !== rec.timestamp || !Number.isSafeInteger(receipt.senderAvailableCoins) || receipt.senderAvailableCoins < 0 || !Number.isSafeInteger(receipt.recipientAvailableCoins) || receipt.recipientAvailableCoins < 0) {
          throw new EconomyError("CORRUPTED_DATA", `Invalid transfer receipt ${rec.opId}`);
        }
      }
    }
    if (rec.type === "UPGRADE_STALL") {
      const details = rec.details;
      if (details && details.receipt !== void 0) {
        const receipt = details.receipt;
        if (!receipt || typeof receipt !== "object" || receipt.opId !== rec.opId || receipt.accountId !== rec.initiatorAccountId || !Number.isSafeInteger(receipt.previousTier) || !Number.isSafeInteger(receipt.newTier) || !Number.isSafeInteger(receipt.cost)) {
          throw new EconomyError("CORRUPTED_DATA", `Invalid upgrade receipt ${rec.opId}`);
        }
      }
    }
    return {
      opId: rec.opId,
      type: rec.type,
      status,
      initiatorAccountId: typeof rec.initiatorAccountId === "string" ? rec.initiatorAccountId : "system",
      timestamp: typeof rec.timestamp === "number" ? rec.timestamp : Date.now(),
      details: typeof rec.details === "object" && rec.details !== null ? rec.details : {},
      affectedAccounts: Array.isArray(rec.affectedAccounts) ? rec.affectedAccounts : [],
      beforeRevisions: typeof rec.beforeRevisions === "object" && rec.beforeRevisions !== null ? rec.beforeRevisions : {},
      afterRevisions: typeof rec.afterRevisions === "object" && rec.afterRevisions !== null ? rec.afterRevisions : {},
      generation: typeof rec.generation === "number" ? rec.generation : 0,
      failureReason: rec.failureReason
    };
  }
};
var StorageManager = class {
  constructor(port, config) {
    this.port = port;
    this.legacy = new LegacyStorageManager(port, config);
    this.cow = new CowLedgerStorage(port, (category, record) => this.legacy.validateCowRecord(category, record));
    this.useCow = config.storageBackend === "cow";
  }
  legacy;
  cow;
  useCow;
  loadAll() {
    const raw = this.port.loadShard("econ_meta");
    if (raw !== null) {
      const meta = JSON.parse(raw);
      if (meta && typeof meta === "object" && "schemaVersion" in meta && meta.schemaVersion === 3) {
        this.useCow = true;
        return this.cow.loadAll();
      }
    }
    return this.legacy.loadAll();
  }
  saveAll(data, phase = "FINAL") {
    if (!this.useCow && (Object.values(data.monetary ?? {}).some((value) => value !== 0) || data.publicHolds?.length)) {
      throw new EconomyError("STORAGE_ERROR", "Extended financial liabilities require the COW backend");
    }
    if (!this.useCow && (data.auctionCalendar || data.auctions?.length || data.auctionClaims?.length)) {
      throw new EconomyError("STORAGE_ERROR", "Auction records require the COW backend");
    }
    return this.useCow ? this.cow.saveAll(data, phase) : this.legacy.saveAll(data);
  }
  collectGarbage() {
    return this.useCow ? this.cow.collectGarbage() : { phase: "LEGACY", swept: 0 };
  }
  isCowEnabled() {
    return this.useCow;
  }
};

// server-addons/economy/src/core/fee_policy.ts
var DIAMOND_TO_COIN_RATE = 10;
var WITHDRAWAL_BASE_COINS_PER_DIAMOND = 10;
var WITHDRAWAL_FEE_COINS_PER_DIAMOND = 1;
var WITHDRAWAL_TOTAL_COINS_PER_DIAMOND = 11;
var SALES_TAX_DIVISOR = 20;
var MAX_SALES_TAX_CARRY = 19;
var LOTTERY_MAX_UNALLOCATED_POT = 100;
var VALID_STALL_TIERS = Object.freeze([0, 5, 10, 20]);
var VALID_REQUEST_CAPACITIES = Object.freeze([1, 5]);
var FeePolicyError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(`[FeePolicy:${code}] ${message}`);
    this.name = "FeePolicyError";
    this.code = code;
    this.details = details ? Object.freeze({ ...details }) : void 0;
    Object.freeze(this);
  }
};
function assertSafeInteger(value, name) {
  if (typeof value !== "number") {
    throw new FeePolicyError(
      "INVALID_INTEGER",
      `Expected ${name} to be a number, got ${typeof value} (${String(value)})`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new FeePolicyError(
      "INVALID_INTEGER",
      `Expected ${name} to be a finite number, got ${value}`,
      { name, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new FeePolicyError(
      "UNSAFE_INTEGER",
      `Expected ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
  if (value < 0) {
    throw new FeePolicyError(
      "NEGATIVE_AMOUNT",
      `Expected ${name} to be non-negative, got ${value}`,
      { name, value }
    );
  }
}
function assertSafeDelta(value, name) {
  if (typeof value !== "number") {
    throw new FeePolicyError(
      "INVALID_DELTA",
      `Expected delta ${name} to be a number, got ${typeof value} (${String(value)})`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value) || !Number.isSafeInteger(value)) {
    throw new FeePolicyError(
      "INVALID_DELTA",
      `Expected delta ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
}
function assertMonetaryConservation2(deltas) {
  assertSafeDelta(deltas.deltaC, "deltaC");
  assertSafeDelta(deltas.deltaJ, "deltaJ");
  assertSafeDelta(deltas.deltaL, "deltaL");
  assertSafeDelta(deltas.deltaB, "deltaB");
  assertSafeDelta(deltas.deltaR, "deltaR");
  const coinsChange = deltas.deltaC + deltas.deltaJ + deltas.deltaL + deltas.deltaB;
  const reserveEquivalentChange = DIAMOND_TO_COIN_RATE * deltas.deltaR;
  if (coinsChange !== reserveEquivalentChange) {
    throw new FeePolicyError(
      "CONSERVATION_VIOLATION",
      `Monetary conservation violated: delta(C+J+L+B)=${coinsChange} != 10*delta(R)=${reserveEquivalentChange}`,
      { deltas, coinsChange, reserveEquivalentChange }
    );
  }
}
function routeNonTicketFee(fee, currentUnallocatedPot, feeSource) {
  assertSafeInteger(fee, "fee");
  assertSafeInteger(currentUnallocatedPot, "currentUnallocatedPot");
  if (currentUnallocatedPot > LOTTERY_MAX_UNALLOCATED_POT) {
    throw new FeePolicyError(
      "INVALID_POT",
      `Current unallocated pot must be between 0 and ${LOTTERY_MAX_UNALLOCATED_POT}, got ${currentUnallocatedPot}`,
      { currentUnallocatedPot }
    );
  }
  const validSources = [
    "marketTax",
    "withdrawal",
    "stallOpening",
    "stallUpgrade",
    "requestUpgrade"
  ];
  if (!validSources.includes(feeSource)) {
    throw new FeePolicyError(
      "INVALID_FEE_SOURCE",
      `Invalid non-ticket fee source: ${String(feeSource)}`,
      { feeSource }
    );
  }
  const potHeadroom = Math.max(0, LOTTERY_MAX_UNALLOCATED_POT - currentUnallocatedPot);
  const fundedCoins = Math.min(fee, potHeadroom);
  const burnedCoins = fee - fundedCoins;
  const nextUnallocatedPot = currentUnallocatedPot + fundedCoins;
  const deltas = Object.freeze({
    deltaC: fee === 0 ? 0 : -fee,
    deltaJ: 0,
    deltaL: fundedCoins,
    deltaB: burnedCoins,
    deltaR: 0
  });
  assertMonetaryConservation2(deltas);
  return Object.freeze({
    grossFee: fee,
    fundedCoins,
    burnedCoins,
    nextUnallocatedPot,
    feeSource,
    deltas
  });
}
function calculateWithdrawal(diamondCount, currentUnallocatedPot, availableCoins) {
  assertSafeInteger(diamondCount, "diamondCount");
  assertSafeInteger(currentUnallocatedPot, "currentUnallocatedPot");
  const maxDiamonds = Math.floor(Number.MAX_SAFE_INTEGER / WITHDRAWAL_TOTAL_COINS_PER_DIAMOND);
  if (diamondCount > maxDiamonds) {
    throw new FeePolicyError(
      "UNSAFE_INTEGER",
      `Withdrawal diamond count ${diamondCount} would overflow safe integer debit`,
      { diamondCount, maxDiamonds }
    );
  }
  const baseCoinsDebited = diamondCount * WITHDRAWAL_BASE_COINS_PER_DIAMOND;
  const feeCoins = diamondCount * WITHDRAWAL_FEE_COINS_PER_DIAMOND;
  const totalCoinsDebited = diamondCount * WITHDRAWAL_TOTAL_COINS_PER_DIAMOND;
  if (availableCoins !== void 0) {
    assertSafeInteger(availableCoins, "availableCoins");
    if (availableCoins < totalCoinsDebited) {
      throw new FeePolicyError(
        "INSUFFICIENT_FUNDS",
        `Insufficient available coins: required ${totalCoinsDebited} (${baseCoinsDebited} base + ${feeCoins} fee), available ${availableCoins}`,
        { required: totalCoinsDebited, available: availableCoins, diamondCount }
      );
    }
  }
  const routing = routeNonTicketFee(feeCoins, currentUnallocatedPot, "withdrawal");
  const deltas = Object.freeze({
    deltaC: totalCoinsDebited === 0 ? 0 : -totalCoinsDebited,
    deltaJ: 0,
    deltaL: routing.fundedCoins,
    deltaB: routing.burnedCoins,
    deltaR: diamondCount === 0 ? 0 : -diamondCount
  });
  assertMonetaryConservation2(deltas);
  return Object.freeze({
    diamondCount,
    baseCoinsDebited,
    feeCoins,
    totalCoinsDebited,
    fundedCoins: routing.fundedCoins,
    burnedCoins: routing.burnedCoins,
    nextUnallocatedPot: routing.nextUnallocatedPot,
    deltas
  });
}
function calculateSalesTax(grossPrice, sellerCarry, currentUnallocatedPot) {
  assertSafeInteger(grossPrice, "grossPrice");
  assertSafeInteger(sellerCarry, "sellerCarry");
  if (sellerCarry > MAX_SALES_TAX_CARRY) {
    throw new FeePolicyError(
      "INVALID_CARRY",
      `Seller carry must be an integer between 0 and ${MAX_SALES_TAX_CARRY}, got ${sellerCarry}`,
      { sellerCarry }
    );
  }
  assertSafeInteger(currentUnallocatedPot, "currentUnallocatedPot");
  if (currentUnallocatedPot > LOTTERY_MAX_UNALLOCATED_POT) {
    throw new FeePolicyError(
      "INVALID_POT",
      `Current unallocated pot must be between 0 and ${LOTTERY_MAX_UNALLOCATED_POT}, got ${currentUnallocatedPot}`,
      { currentUnallocatedPot }
    );
  }
  const q = Math.floor(grossPrice / SALES_TAX_DIVISOR);
  const r = grossPrice % SALES_TAX_DIVISOR;
  const sumRem = r + sellerCarry;
  const qRem = Math.floor(sumRem / SALES_TAX_DIVISOR);
  const nextCarry = sumRem % SALES_TAX_DIVISOR;
  const taxCoins = q + qRem;
  const netSellerCoins = grossPrice - taxCoins;
  const routing = routeNonTicketFee(taxCoins, currentUnallocatedPot, "marketTax");
  const deltas = Object.freeze({
    deltaC: taxCoins === 0 ? 0 : -taxCoins,
    deltaJ: 0,
    deltaL: routing.fundedCoins,
    deltaB: routing.burnedCoins,
    deltaR: 0
  });
  assertMonetaryConservation2(deltas);
  return Object.freeze({
    grossPrice,
    initialCarry: sellerCarry,
    taxCoins,
    nextCarry,
    netSellerCoins,
    fundedCoins: routing.fundedCoins,
    burnedCoins: routing.burnedCoins,
    nextUnallocatedPot: routing.nextUnallocatedPot,
    deltas
  });
}

// server-addons/economy/src/core/weekly_fees.ts
var FEE_SOURCES = ["marketTax", "withdrawal", "stallOpening", "stallUpgrade", "requestUpgrade", "bountyPosting", "arenaHouse", "huntLicence", "ticket", "crownPeek", "templatePurchase"];
var PREFIX = "weekly:fees:";
function feeWeek(now2) {
  const date = utcEpochToChicagoCivil(now2), weekday = dayOfWeek(date.year, date.month, date.day);
  return shiftDateKey(date.dateKey, weekday === 6 && date.hour >= 22 ? 1 : -weekday);
}
function readWeeklyFees(holds, week) {
  const hold = holds.get(PREFIX + week);
  if (!hold) return {};
  validatePublicHold(hold);
  if (hold.kind !== "SERVICE_STATE" || hold.coins !== 0 || !hold.payload) throw Error("Invalid weekly fee record");
  const data = JSON.parse(hold.payload).data;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("Invalid weekly fee totals");
  for (const [key2, value] of Object.entries(data)) {
    if (!FEE_SOURCES.includes(key2)) throw Error("Unknown recorded fee source");
    checkedCoins(value, "weekly fee total");
  }
  return data;
}
function recordWeeklyFee(holds, coins, now2, source) {
  if (!FEE_SOURCES.includes(source)) throw Error("Unknown collected fee source");
  checkedCoins(coins, "collected amount");
  if (!coins) return;
  const week = feeWeek(now2), key2 = PREFIX + week, previous = holds.get(key2), data = readWeeklyFees(holds, week);
  data[source] = checkedCoinSum([data[source] ?? 0, coins], "weekly fee total");
  if (!previous) {
    const oldest = shiftDateKey(week, -7 * 7);
    for (const id of holds.keys()) if (id.startsWith(PREFIX) && id.slice(PREFIX.length) < oldest) {
      readWeeklyFees(holds, id.slice(PREFIX.length));
      holds.delete(id);
    }
    if (holds.size >= 8192) throw Error("Weekly fee record capacity reached");
  }
  holds.set(key2, validatePublicHold({
    holdId: key2,
    kind: "SERVICE_STATE",
    status: "HELD",
    coins: 0,
    createdAt: previous?.createdAt ?? now2,
    revision: (previous?.revision ?? 0) + 1,
    payload: JSON.stringify({ version: 1, data })
  }));
}

// server-addons/economy/src/core/fee_router.ts
var TREASURY_HOLD_ID = "royal:free";
function routeCollectedFee(state, coins, commitTimestamp, source) {
  checkedCoins(coins, "collected fee");
  const date = utcEpochToChicagoCivil(commitTimestamp);
  recordWeeklyFee(state.publicHolds, coins, commitTimestamp, source);
  const daily = dayOfWeek(date.year, date.month, date.day) === 6 ? 0 : Math.min(coins, 100 - state.monetary.lotteryPotCoins);
  state.monetary.lotteryPotCoins += daily;
  const treasury2 = coins - daily;
  if (!treasury2) return;
  const previous = state.publicHolds.get(TREASURY_HOLD_ID);
  if (previous && (previous.kind !== "ROYAL_TREASURY" || previous.status !== "HELD")) throw new Error("Invalid Treasury root hold");
  const hold = validatePublicHold({
    ...previous,
    holdId: TREASURY_HOLD_ID,
    kind: "ROYAL_TREASURY",
    status: "HELD",
    coins: checkedCoinSum([previous?.coins ?? 0, treasury2], "Treasury replenishment"),
    revision: checkedCoinSum([previous?.revision ?? 0, 1], "Treasury revision"),
    createdAt: previous?.createdAt ?? commitTimestamp
  });
  state.publicHolds.set(TREASURY_HOLD_ID, hold);
  state.monetary.publicHeldCoins = checkedCoinSum([state.monetary.publicHeldCoins, treasury2], "public held coins");
}

// server-addons/economy/src/core/financial_gateway.ts
var clone4 = (value) => JSON.parse(JSON.stringify(value));
function identity(value) {
  if (typeof value !== "string" || !value || value.length > 240 || !/^[-a-zA-Z0-9_:./]+$/.test(value)) throw new Error("Invalid financial identity");
  return value;
}
var ROYAL_FREE_HOLD = "royal:free";
var FinancialDraft = class {
  constructor(engine, now2, recoveryAccount) {
    this.engine = engine;
    this.now = now2;
    this.recoveryAccount = recoveryAccount;
    const ledger = engine.getLedger();
    this.lots = new Map([...ledger.lots].map(([key2, value]) => [key2, clone4(value)]));
    this.stalls = new Map([...ledger.stalls].map(([key2, value]) => [key2, clone4(value)]));
    this.accounts = new Map([...ledger.accounts].map(([key2, value]) => [key2, clone4(value)]));
    this.holds = new PublicHolds([...ledger.publicHolds].map(([key2, value]) => [key2, clone4(value)]));
    this.monetary = clone4(ledger.monetary);
  }
  stalls;
  lots;
  accounts;
  holds;
  monetary;
  account(accountId) {
    identity(accountId);
    if (this.engine.isAccountFenced(accountId) && accountId !== this.recoveryAccount) throw new Error("Account is fenced");
    const account = this.accounts.get(accountId);
    if (!account) throw new Error("Account not registered");
    return account;
  }
  debit(accountId, coins, expectedRevision) {
    checkedCoins(coins, "debit");
    const account = this.account(accountId);
    if (expectedRevision !== void 0 && account.revision !== expectedRevision) throw new Error("Stale account revision");
    if (account.coins < coins) throw new Error("Insufficient available coins");
    account.coins -= coins;
  }
  hold(holdId) {
    return this.holds.get(identity(holdId));
  }
  data(holdId) {
    const hold = this.hold(holdId);
    return hold?.payload ? clone4(JSON.parse(hold.payload).data) : void 0;
  }
  put(holdId, kind, coins, data, ownerAccountId, status = "HELD") {
    identity(holdId);
    checkedCoins(coins, "hold");
    const old = this.holds.get(holdId);
    if (!old && this.holds.size >= 8192) throw new Error("Financial service record capacity reached; operator review required");
    if (old && (old.kind !== kind || old.ownerAccountId !== ownerAccountId)) throw new Error("Hold identity/ownership changed");
    if (old?.status === "SETTLED") throw new Error("Settled hold cannot be reopened");
    if (status === "SETTLED" && coins !== 0) throw new Error("Settled hold cannot hold coins");
    const hold = validatePublicHold({
      holdId,
      kind,
      coins,
      status,
      ownerAccountId,
      operationId: old?.operationId,
      revision: (old?.revision ?? 0) + 1,
      createdAt: old?.createdAt ?? this.now,
      ...data !== void 0 ? { payload: JSON.stringify({ version: 1, data }) } : old?.payload ? { payload: old.payload } : {}
    });
    this.monetary.publicHeldCoins = checkedCoinSum([this.monetary.publicHeldCoins - (old?.status === "HELD" ? old.coins : 0), status === "HELD" ? coins : 0], "public hold total");
    this.holds.set(holdId, hold);
    return hold;
  }
  state(holdId, data) {
    this.put(holdId, "SERVICE_STATE", 0, data);
  }
  removeEmpty(holdId) {
    const hold = this.hold(holdId);
    if (hold?.coins) throw new Error("Cannot delete funded liability");
    this.holds.delete(holdId);
  }
  reduce(holdId, coins) {
    checkedCoins(coins, "hold debit");
    const hold = this.hold(holdId);
    if (!hold || hold.status !== "HELD" || hold.coins < coins) throw new Error("Insufficient protected funding");
    hold.coins -= coins;
    hold.revision++;
    this.monetary.publicHeldCoins -= coins;
  }
  move(from, to, kind, coins, ownerAccountId) {
    if (from === to) throw new Error("Hold transfer must have distinct identities");
    this.reduce(from, coins);
    this.put(to, kind, (this.hold(to)?.coins ?? 0) + coins, void 0, ownerAccountId);
  }
  pay(from, accountId, coins, claimId) {
    checkedCoins(coins, "award");
    if (!coins) return { paidCoins: 0, pendingCoins: 0 };
    this.reduce(from, coins);
    const account = this.accounts.get(identity(accountId));
    if (account && !this.engine.isAccountFenced(accountId) && checkedCoinSum([account.coins, account.pendingCoins, coins], "recipient balance") <= this.engine.getConfig().maxBalanceCoins) {
      account.coins += coins;
      return { paidCoins: coins, pendingCoins: 0 };
    }
    if (this.hold(claimId)) throw new Error("Duplicate protected claim identity");
    this.put(claimId, "PROTECTED_REFUND", coins, { kind: "ACCOUNT_PAYMENT", accountId }, accountId);
    return { paidCoins: 0, pendingCoins: coins, claimId };
  }
  routeFee(coins, source, when = this.now) {
    routeCollectedFee({ monetary: this.monetary, publicHolds: this.holds }, coins, when, source);
  }
  validate(reserveDiamonds) {
    validateMonetaryState(this.monetary);
    let circulating = 0;
    for (const account of this.accounts.values()) {
      const wealth = checkedCoinSum([account.coins, account.pendingCoins], "account wealth");
      if (wealth > this.engine.getConfig().maxBalanceCoins) throw new Error("Account cap exceeded");
      circulating = checkedCoinSum([circulating, wealth], "circulating");
    }
    const held = checkedCoinSum([...this.holds.values()].map((h) => {
      validatePublicHold(h);
      return h.status === "HELD" ? h.coins : 0;
    }), "holds");
    if (held !== this.monetary.publicHeldCoins) throw new Error("Protected hold mismatch");
    if (checkedCoinSum([circulating, ...Object.values(this.monetary)], "global conservation") !== 10 * reserveDiamonds) throw new Error("Unbacked financial transition");
  }
};
var FinancialGateway = class {
  constructor(engine) {
    this.engine = engine;
  }
  busy = false;
  capturingEntryReady = false;
  capturedEntryReady;
  consumeCapturedEntryReady() {
    const captured = this.capturedEntryReady;
    this.capturedEntryReady = void 0;
    return captured;
  }
  get ready() {
    const d = this.engine.getDiagnostics();
    const result = this.engine.getConfig().storageBackend === "cow" && !this.engine.isFrozen() && this.engine.getFencedOpIds().length === 0 && d.healthy && d.invariantHolds && d.discrepancyCoins === 0;
    if (this.capturingEntryReady) {
      const ledger = this.engine.getLedger();
      this.capturedEntryReady = {
        result,
        generation: ledger.generation,
        frozen: this.engine.isFrozen(),
        fencedCount: this.engine.getFencedOpIds().length,
        corrupted: ledger.corrupted
      };
    }
    return result;
  }
  read(holdId) {
    const hold = this.engine.getLedger().publicHolds.get(identity(holdId));
    if (!hold) return void 0;
    validatePublicHold(hold);
    return hold.payload ? clone4(JSON.parse(hold.payload).data) : void 0;
  }
  nextSequence(issuer) {
    return checkedCoinSum([this.cursor(issuer).lastSequence, 1], "request sequence");
  }
  cursor(issuer) {
    const cursor = this.read(`service:cursor:${identity(issuer)}`) ?? { lastSequence: 0, receipts: [] };
    checkedCoins(cursor.lastSequence, "last request");
    if (!Array.isArray(cursor.receipts) || cursor.receipts.length > 8 || cursor.receipts.some((r) => !Number.isSafeInteger(r.sequence) || r.sequence < 1 || r.sequence > cursor.lastSequence || typeof r.body !== "string") || new Set(cursor.receipts.map((r) => r.sequence)).size !== cursor.receipts.length) throw new Error("Corrupt financial replay cursor");
    return cursor;
  }
  transact(request, transition) {
    if (request.nativeDeathCapture) {
      const capture = request.nativeDeathCapture;
      if (request.issuer !== `death_capture:${capture.victim}` || request.body.life !== capture.lifeSequence || !Number.isSafeInteger(capture.lifeSequence) || capture.lifeSequence < 1) throw Error("Native capture admission requires its exact death/life issuer");
      return this.engine.withNativeDeathCaptureTime(request.now, () => this.performTransaction(request, transition));
    }
    if (request.departureSafety) {
      const auth = request.departureSafety;
      if (request.issuer !== `disconnect_safety:${auth.accountId}` || request.body.consequenceId !== auth.consequenceId) {
        throw Error("Departure safety acknowledgement does not match its issuer");
      }
      const record = this.read(`combat:disconnect:${auth.accountId}`);
      if (record?.version === 1 && record.accountId === auth.accountId && record.consequenceId === auth.consequenceId && record.phase === "READY" && record.safety?.status === "PENDING" && record.safety.requestId === auth.requestId && Number.isSafeInteger(record.departedAt) && request.now >= record.departedAt && request.now <= record.departedAt + 5e3) {
        return this.engine.withDepartureSafetyScope(
          { accountId: auth.accountId, departedAt: record.departedAt, requestNow: request.now },
          () => this.performTransaction(request, transition)
        );
      }
    }
    return this.performTransaction(request, transition);
  }
  performTransaction(request, transition) {
    identity(request.issuer);
    checkedCoins(request.sequence, "request sequence");
    checkedCoins(request.now, "commit date");
    if (!request.sequence) throw new Error("Request sequence must be positive");
    if (this.busy) throw new Error("Financial gateway unavailable or busy");
    return this.engine.withFinancialScope(() => {
      this.capturedEntryReady = void 0;
      this.capturingEntryReady = true;
      let reusable;
      try {
        reusable = this.engine.enterFinancial();
      } finally {
        this.capturingEntryReady = false;
      }
      const captured = this.consumeCapturedEntryReady();
      const currentLedger = this.engine.getLedger();
      const entryReady = reusable && captured && captured.generation === currentLedger.generation && captured.frozen === this.engine.isFrozen() && captured.fencedCount === this.engine.getFencedOpIds().length && captured.corrupted === currentLedger.corrupted && !this.busy ? captured.result : this.ready;
      if (!entryReady) throw new Error("Financial gateway unavailable or busy");
      const body = JSON.stringify(request.body);
      if (jsonBytes(body) > 512) throw new Error("Request identity exceeds bound");
      const cursor = this.cursor(request.issuer);
      if (request.sequence <= cursor.lastSequence) {
        const receipt = cursor.receipts.find((r) => r.sequence === request.sequence);
        if (!receipt) throw new Error("Old request already retired; do not replay");
        if (receipt.body !== body) throw new Error("Request identity reused with different arguments");
        return Object.freeze(clone4(receipt.result));
      }
      if (request.sequence !== cursor.lastSequence + 1) throw new Error("Request sequence gap");
      let recoveryAccount;
      if (request.combatLogRecovery) {
        const authorization = request.combatLogRecovery, record = this.read(`combat:disconnect:${authorization.accountId}`);
        const death = this.read(`combat:pending_death:${authorization.accountId}`);
        if (request.issuer !== `death:${authorization.accountId}` || request.sequence !== authorization.lifeSequence || record?.version !== 1 || record.accountId !== authorization.accountId || record.consequenceId !== authorization.consequenceId || record.lifeSequence !== authorization.lifeSequence || !record.executionEntityId || !["EXECUTING", "DEATH_CONFIRMED", "HELD"].includes(record.phase) || death?.victim !== authorization.accountId || death.lifeSequence !== authorization.lifeSequence || death.serverVerified !== true || death.wilderness !== true) throw Error("Combat-log recovery transaction is not authorized by a verified pending death");
        recoveryAccount = authorization.accountId;
      }
      this.busy = true;
      try {
        const ledger = this.engine.getLedger(), generation = ledger.generation;
        const draft = new FinancialDraft(this.engine, request.now, recoveryAccount);
        const result = transition(draft);
        if (result && typeof result === "object" && "then" in result) throw new Error("Financial transitions must be synchronous");
        const encoded = JSON.stringify(result);
        if (encoded === void 0 || jsonBytes(encoded) > 1600) throw new Error("Receipt must be bounded JSON");
        const stored = clone4(result);
        if (request.nativeDeathCapture) {
          if ([...draft.accounts].some(([id, account]) => JSON.stringify(account) !== JSON.stringify(ledger.accounts.get(id))) || draft.accounts.size !== ledger.accounts.size || JSON.stringify([...draft.stalls]) !== JSON.stringify([...ledger.stalls]) || JSON.stringify([...draft.lots]) !== JSON.stringify([...ledger.lots]) || Object.keys(draft.monetary).some((key2) => key2 !== "publicHeldCoins" && draft.monetary[key2] !== ledger.monetary[key2])) throw Error("Native death capture cannot pay wallets, change goods or change request ownership before cutoff");
        }
        draft.state(`service:cursor:${request.issuer}`, {
          lastSequence: request.sequence,
          receipts: [...cursor.receipts, { sequence: request.sequence, body, result: stored }].slice(-8)
        });
        if (ledger.generation !== generation || !this.ready) throw new Error("Financial generation changed during transition");
        for (const [key2, account] of draft.accounts) {
          const old = ledger.accounts.get(key2);
          if (JSON.stringify(account) !== JSON.stringify(old)) {
            account.revision = old.revision + 1;
            account.updatedAt = request.now;
          }
        }
        draft.validate(ledger.reserveDiamonds);
        ledger.accounts = new Map([...draft.accounts].map(([key2, value]) => [key2, clone4(value)]));
        ledger.publicHolds = new PublicHolds([...draft.holds].map(([key2, value]) => [key2, clone4(value)]));
        ledger.monetary = clone4(draft.monetary);
        ledger.lots = new Map([...draft.lots].map(([key2, value]) => [key2, clone4(value)]));
        ledger.stalls = new Map([...draft.stalls].map(([key2, value]) => [key2, clone4(value)]));
        this.engine.commit();
        return Object.freeze(clone4(stored));
      } finally {
        this.busy = false;
      }
    });
  }
  retryClaims(accountId, now2) {
    if (![...this.engine.getLedger().publicHolds.values()].some((h) => h.kind === "PROTECTED_REFUND" && h.ownerAccountId === accountId && h.coins))
      return { paidCoins: 0, pendingCoins: 0 };
    const issuer = `claim:${identity(accountId)}`;
    return this.transact({ issuer, sequence: this.nextSequence(issuer), body: { accountId }, now: now2 }, (draft) => {
      let paid = 0;
      const account = draft.account(accountId);
      for (const hold of draft.holds.values()) {
        if (hold.kind !== "PROTECTED_REFUND" || hold.ownerAccountId !== accountId || !hold.coins) continue;
        const room = this.engine.getConfig().maxBalanceCoins - account.coins - account.pendingCoins;
        const amount = Math.min(room, hold.coins);
        if (!amount) break;
        draft.reduce(hold.holdId, amount);
        account.coins += amount;
        paid += amount;
      }
      return { paidCoins: paid, pendingCoins: [...draft.holds.values()].filter((h) => h.kind === "PROTECTED_REFUND" && h.ownerAccountId === accountId).reduce((sum, h) => sum + h.coins, 0) };
    });
  }
};

// server-addons/economy/src/core/teams.ts
var DAY = 864e5;
var RESPONSE_WINDOW = 7 * DAY;
var OWNER_ABSENCE = 14 * DAY;

// server-addons/economy/src/core/weekly_cache.ts
var HUNTING_CACHE_ITEMS = Object.freeze([
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:arrow", amount: 64 })),
  ...Array.from({ length: 2 }, () => ({ typeId: "minecraft:cooked_beef", amount: 64 })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:shield", amount: 1 })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:potion", amount: 1, potion: "Swiftness" })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:potion", amount: 1, potion: "FireResistance" })),
  { typeId: "minecraft:web", amount: 16 }
].map((item2) => Object.freeze(item2)));
var HUNTING_CACHE_CATALOG = JSON.stringify({ version: 1, source: "SERVER_WEEKLY_PRIZE", items: HUNTING_CACHE_ITEMS, potionDurationTicks: 3600 });

// server-addons/economy/src/core/weekly_competition.ts
var LEGACY_KILL_CREDIT_WINDOW_MS = 60 * 6e4;
var KILL_CREDIT_WINDOW_MS = 30 * 6e4;
var charterKey = (week, teamId) => `competition:charter:${week}:${teamId}`;
var beneficiaryKey = (account) => `competition:charter_for:${account}`;
var SHA256_K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
function holdData(hold) {
  if (!hold) return;
  validatePublicHold(hold);
  return hold.payload ? JSON.parse(hold.payload).data : void 0;
}
function validateCharter(value, coins) {
  const week = weekFromKey(value?.weekKey);
  if (!value || value.version !== 1 || !value.teamId || !["ACTIVE", "EXPIRED"].includes(value.status) || !Number.isSafeInteger(value.activatedAt) || value.activatedAt < week.cutoffAt || value.expiresAt !== competitionWeek(week.nextStartAt).cutoffAt || value.activatedAt >= value.expiresAt || !Number.isSafeInteger(value.spentCoins) || value.spentCoins < 0 || value.spentCoins > 20 || coins !== (value.status === "ACTIVE" ? 20 - value.spentCoins : 0) || !Array.isArray(value.beneficiaries) || value.beneficiaries.length < 1 || value.beneficiaries.length > 4 || new Set(value.beneficiaries).size !== value.beneficiaries.length || value.beneficiaries.some((id) => typeof id !== "string" || !id) || !Array.isArray(value.halfCarry) || value.halfCarry.length > 4 || new Set(value.halfCarry.map((c) => c.accountId)).size !== value.halfCarry.length || value.halfCarry.some((c) => !value.beneficiaries.includes(c.accountId) || ![0, 1].includes(c.half))) throw Error("Invalid reserved Merchant Charter");
  return value;
}
function sellerTaxExempt(ledger, account, now2) {
  const right = holdData(ledger.publicHolds.get("competition:tax_free:" + account));
  if (!right) return false;
  const week = weekFromKey(right.week);
  if (right.start !== week.cutoffAt || right.end !== competitionWeek(week.nextStartAt).cutoffAt) throw Error("Invalid Wealth Crown tax exemption");
  return now2 >= right.start && now2 < right.end;
}
function planCharterRebate(ledger, seller, taxCoins, now2) {
  checkedCoins(taxCoins, "actual sale tax");
  checkedCoins(now2, "Charter sale time");
  const pointer = holdData(ledger.publicHolds.get(beneficiaryKey(seller)));
  if (!pointer) return { coins: 0 };
  if (typeof pointer.charterId !== "string") throw Error("Invalid Charter beneficiary pointer");
  const hold = ledger.publicHolds.get(pointer.charterId), raw = holdData(hold);
  if (!hold || hold.kind !== "ROYAL_TREASURY" || !raw) throw Error("Charter backing is unavailable");
  const charter = validateCharter(raw, hold.coins);
  if (pointer.charterId !== charterKey(charter.weekKey, charter.teamId) || !charter.beneficiaries.includes(seller)) throw Error("Charter beneficiary identity changed");
  if (charter.status !== "ACTIVE" || now2 < charter.activatedAt || now2 >= charter.expiresAt || !hold.coins || !taxCoins) return { coins: 0 };
  const entry = charter.halfCarry.find((c) => c.accountId === seller), half = entry?.half ?? 0, total2 = checkedCoinSum([taxCoins, half], "Charter half-tax carry");
  const coins = Math.min(hold.coins, Math.floor(total2 / 2));
  if (entry) entry.half = total2 % 2;
  else charter.halfCarry.push({ accountId: seller, half: total2 % 2 });
  charter.spentCoins += coins;
  return { coins, holdId: hold.holdId, revision: hold.revision, next: charter };
}
function applyCharterRebate(ledger, plan) {
  if (!plan.holdId) return;
  const hold = ledger.publicHolds.get(plan.holdId);
  if (!hold || hold.kind !== "ROYAL_TREASURY" || hold.revision !== plan.revision || !plan.next || hold.coins < plan.coins) throw Error("Charter budget changed before completed sale");
  validateCharter(plan.next, hold.coins - plan.coins);
  hold.coins -= plan.coins;
  hold.revision++;
  hold.payload = JSON.stringify({ version: 1, data: plan.next });
  ledger.monetary.publicHeldCoins -= plan.coins;
  validatePublicHold(hold);
}
function weekFromKey(weekKey) {
  const date = parseDateKey(weekKey), week = competitionWeek(chicagoCivilToUtcEpoch(date.year, date.month, date.day, 0, 0).epochMs);
  if (week.weekKey !== weekKey) throw Error("Competition week must start on Sunday");
  return week;
}

// server-addons/economy/src/core/engine.ts
var EconomyEngine = class {
  constructor(storagePort, escrowPort, inventoryPort, customConfig, columnAllocator) {
    this.storagePort = storagePort;
    this.escrowPort = escrowPort;
    this.inventoryPort = inventoryPort;
    this.columnAllocator = columnAllocator;
    this.config = { ...DEFAULT_ECONOMY_CONFIG, ...customConfig };
    this.storageManager = new StorageManager(this.storagePort, this.config);
    this.ledger = new Ledger(this.config);
  }
  stallCustodyGuard;
  installStallCustodyGuard(guard) {
    if (this.stallCustodyGuard && this.stallCustodyGuard !== guard) throw Error("Stall custody guard already installed");
    this.stallCustodyGuard = guard;
  }
  isStallCustodyReady(stallId, creating = false) {
    try {
      return !this.stallCustodyGuard || this.stallCustodyGuard(stallId, creating);
    } catch {
      return false;
    }
  }
  stallCustodyBlocked(stallId, creating = false) {
    return this.isStallCustodyReady(stallId, creating) ? null : fail("READ_ONLY_MODE", "Listing shelf originals must finish recall before this stall can change");
  }
  catalogQualified;
  installCatalogQualification(check) {
    if (this.catalogQualified && this.catalogQualified !== check) throw Error("Catalog qualification already has an owner");
    this.catalogQualified = check;
    return () => {
      if (this.catalogQualified === check) this.catalogQualified = void 0;
    };
  }
  financialCoordinator;
  financialClock = Date.now;
  enteringFinance = false;
  nativeDeathCaptureAt;
  activeFinancialAt;
  departureSafetyScope;
  preserveWitnessObservedAt = false;
  initializingStartupCommit = false;
  /** Only the gateway's zero-wallet native death capture uses this synchronous
   * scope. Observation before22:00 stays ordered before that cutoff even if the
   * clock crosses while the callback commits; later payouts use the real clock. */
  withNativeDeathCaptureTime(observedAt, transition) {
    if (!this.financialCoordinator) return transition();
    if (this.nativeDeathCaptureAt !== void 0 || !Number.isSafeInteger(observedAt) || observedAt < 0 || observedAt > this.financialClock()) throw Error("Invalid native death capture time");
    this.nativeDeathCaptureAt = observedAt;
    try {
      return transition();
    } finally {
      this.nativeDeathCaptureAt = void 0;
    }
  }
  getDepartureSafetyScope() {
    return this.departureSafetyScope;
  }
  withDepartureSafetyScope(scope, transition) {
    if (this.departureSafetyScope !== void 0) throw Error("Nested departure safety scope is not allowed");
    this.departureSafetyScope = scope;
    try {
      return transition();
    } finally {
      this.departureSafetyScope = void 0;
    }
  }
  shouldPreserveWitnessObservedAt() {
    return this.preserveWitnessObservedAt;
  }
  /** Pins one entry timestamp across a synchronous transaction so crossing
   * 22:00 mid-call cannot stamp a post-cutoff witness onto an admitted pre-cutoff write. */
  withFinancialScope(transition) {
    if (this.activeFinancialAt !== void 0) return transition();
    const at2 = this.nativeDeathCaptureAt ?? this.financialClock();
    this.activeFinancialAt = at2;
    try {
      return transition();
    } finally {
      this.activeFinancialAt = void 0;
    }
  }
  /** One shared evening owner. The guard runs before any draft or native
   * operation acquires mutable account/lot references. */
  installFinancialCoordinator(owner, clock = Date.now) {
    if (this.financialCoordinator && this.financialCoordinator !== owner) throw Error("A financial coordinator is already installed");
    this.financialCoordinator = owner;
    this.financialClock = clock;
    return () => {
      if (this.financialCoordinator === owner) {
        this.financialCoordinator = void 0;
        this.financialClock = Date.now;
      }
    };
  }
  enterFinancial() {
    if (!this.financialCoordinator || this.enteringFinance) return false;
    this.enteringFinance = true;
    try {
      return this.financialCoordinator.beforeEntry(this.nativeDeathCaptureAt ?? this.activeFinancialAt ?? this.financialClock()) === true;
    } finally {
      this.enteringFinance = false;
    }
  }
  config;
  locker = new ResourceLocker();
  storageManager;
  ledger;
  shardBytesUsage = {};
  opSeq = 0;
  lotSeq = 0;
  recSeq = 0;
  frozen = false;
  freezeReason;
  fencedOpIds = /* @__PURE__ */ new Set();
  fencedAccounts = /* @__PURE__ */ new Set();
  globalFenced = false;
  saleNoticeSnapshots = /* @__PURE__ */ new WeakMap();
  getConfig() {
    return this.storageManager.isCowEnabled() ? { ...this.config, storageBackend: "cow" } : this.config;
  }
  financialNow() {
    return this.nativeDeathCaptureAt ?? this.activeFinancialAt ?? this.financialClock();
  }
  getLedger() {
    return this.ledger;
  }
  /** Bounded maintenance outside business commits; unresolved custody stops sweeping. */
  collectStorageGarbage() {
    if (this.frozen || this.ledger.corrupted || this.ledger.operations.some((op) => op.status === "PENDING" || op.status === "QUARANTINED")) {
      return { phase: "HELD", swept: 0 };
    }
    try {
      return this.storageManager.collectGarbage();
    } catch (error) {
      this.freezeGateway(`Storage maintenance failed: ${String(error)}`);
      return { phase: "HELD", swept: 0 };
    }
  }
  isFrozen() {
    return this.frozen;
  }
  getFrozenReason() {
    return this.freezeReason;
  }
  isAccountFenced(accountId) {
    return this.globalFenced || this.fencedAccounts.has(accountId) || this.hasPendingCombatLog(accountId);
  }
  hasPendingCombatLog(accountId) {
    const hold = this.ledger.publicHolds.get(`combat:disconnect:${accountId}`);
    if (!hold) return false;
    try {
      const record = JSON.parse(hold.payload ?? "").data;
      if (record?.version === 1 && record.accountId === accountId && record.phase === "EXEMPT" && record.safety?.status === "SAFE" && typeof record.safety.requestId === "string" && record.safety.requestId.length > 0 && typeof record.safety.claimId === "string" && record.safety.claimId.length > 0 && Number.isSafeInteger(record.departedAt) && Number.isSafeInteger(record.safety.checkedAt) && record.safety.checkedAt >= record.departedAt && record.safety.checkedAt <= record.departedAt + 5e3 && record.bootId === void 0 && record.executingAt === void 0 && record.deathAcknowledged === false && record.financialAcknowledged === false && record.graveId === void 0 && record.emptyCustody === void 0) return false;
      return !(record?.version === 1 && record.accountId === accountId && record.phase === "COMPLETE" && record.deathAcknowledged === true && record.financialAcknowledged === true && (typeof record.graveId === "string" && record.graveId.length > 0 || record.emptyCustody === true));
    } catch {
      return true;
    }
  }
  getFencedOpIds() {
    return Array.from(this.fencedOpIds);
  }
  getFencedAccounts() {
    return Array.from(this.fencedAccounts);
  }
  freezeGateway(reason) {
    this.frozen = true;
    this.freezeReason = reason;
  }
  checkReady(accountIds) {
    if (this.ledger.corrupted) {
      return fail("READ_ONLY_MODE", `Ledger in read-only mode: ${this.ledger.corruptionReason ?? "data corruption"}`);
    }
    if (this.frozen) {
      return fail("READ_ONLY_MODE", `Mutation gateway is frozen: ${this.freezeReason ?? "storage write failure"}`);
    }
    if (this.globalFenced) {
      return fail("READ_ONLY_MODE", "Mutation gateway is fenced by in-flight interrupted global operation(s)");
    }
    if (accountIds === void 0) {
      if (this.fencedOpIds.size > 0) {
        return fail("READ_ONLY_MODE", "Mutation gateway is fenced by in-flight interrupted operation(s)");
      }
    } else {
      const ids = Array.isArray(accountIds) ? accountIds : [accountIds];
      for (const id of ids) {
        if (this.fencedAccounts.has(id) || this.hasPendingCombatLog(id)) {
          return fail("READ_ONLY_MODE", `Account '${id}' is fenced by in-flight interrupted operation until explicit reconciliation`);
        }
      }
    }
    try {
      this.enterFinancial();
    } catch (error) {
      return fail("READ_ONLY_MODE", `Evening settlement must finish before this transaction: ${String(error)}`);
    }
    return null;
  }
  checkRecoveryCapacity(ownerAccountId, additionalCount = 1) {
    let totalPending = 0;
    let accountPending = 0;
    for (const rec of this.ledger.recoveries.values()) {
      if (rec.status === "PENDING" || rec.status === "BLOCKED") {
        totalPending++;
        if (rec.ownerAccountId === ownerAccountId) {
          accountPending++;
        }
      }
    }
    if (totalPending + additionalCount > this.config.maxTotalRecoveries) {
      return fail("QUARANTINE_ERROR", `Total recoveries would exceed system limit of ${this.config.maxTotalRecoveries}`);
    }
    if (accountPending + additionalCount > this.config.maxRecoveriesPerAccount) {
      return fail(
        "QUARANTINE_ERROR",
        `Account '${ownerAccountId}' would exceed recovery capacity of ${this.config.maxRecoveriesPerAccount}`
      );
    }
    return null;
  }
  validateDelivery(result, requestedCount) {
    const invalid = (reason) => ({ valid: false, deliveredCount: 0, remainderCount: requestedCount, reason });
    if (!result || result.ambiguous) return invalid("Delivery result missing or marked ambiguous");
    if (!Number.isSafeInteger(result.overflowCount) || result.overflowCount < 0) return invalid("Invalid overflow count");
    const remainder = result.remainderCount ?? result.overflowCount;
    if (!Number.isSafeInteger(remainder) || remainder < 0 || remainder !== result.overflowCount) {
      return invalid("Overflow and remainder counts disagree");
    }
    if (result.success === true) {
      if (remainder !== 0 || result.remainderItem !== void 0 || result.deliveredCount !== void 0 && result.deliveredCount !== requestedCount) {
        return invalid("Successful delivery has contradictory count or remainder evidence");
      }
      return { valid: true, deliveredCount: requestedCount, remainderCount: 0 };
    }
    const delivered = result.deliveredCount;
    if (result.success !== false || !Number.isSafeInteger(delivered) || delivered < 0 || remainder < 1 || delivered + remainder !== requestedCount) {
      return invalid("Partial delivery counts do not prove the requested amount");
    }
    const unprovenRemainder = (reason) => ({ valid: false, deliveredCount: delivered, remainderCount: remainder, reason });
    if (result.remainderItem === void 0 || result.remainderItem === null) return unprovenRemainder("Reported remainder item was absent");
    try {
      if (this.inventoryPort.createPreview(result.remainderItem).amount !== remainder) return unprovenRemainder("Remainder preview amount disagrees");
      const rawAmount = result.remainderItem.amount;
      if (typeof rawAmount === "number" && rawAmount !== remainder) return unprovenRemainder("Remainder item amount disagrees");
    } catch (error) {
      return unprovenRemainder(`Remainder inspection failed: ${String(error)}`);
    }
    return { valid: true, deliveredCount: delivered, remainderCount: remainder, remainderItem: result.remainderItem };
  }
  /**
   * Initializes the engine by synchronously loading and parsing state.
   * If corruption is detected, enters read-only mode and records actionable diagnostics.
   * Interrupted in-flight operations are detected, quarantined, and fenced against unsafe retry.
   */
  initialize() {
    try {
      const data = this.storageManager.loadAll();
      if (data === null) {
        this.ledger.generation = 1;
        this.ledger.reserveDiamonds = 0;
        this.commit();
      } else {
        this.ledger.loadFromParsed(data);
        const migratedPublicPolicy = this.reconcilePublicPolicy();
        this.shardBytesUsage = data.shardBytesUsage;
        if (!this.ledger.checkInvariant().holds) throw new Error("Reserve invariant failed; startup and migration refused");
        this.initializingStartupCommit = true;
        try {
          this.reconcileStartupOperations();
          if (data.schemaVersion === 1 || migratedPublicPolicy || data.schemaVersion < 3 && this.config.storageBackend === "cow") this.commit();
        } finally {
          this.initializingStartupCommit = false;
        }
      }
      return ok(this.getDiagnostics());
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.ledger.markCorrupted(reason);
      return fail("CORRUPTED_DATA", `Failed to initialize economy ledger: ${reason}`, {
        error: reason
      });
    }
  }
  reconcilePublicPolicy() {
    let changed = false;
    const old = this.ledger.publicHolds.get("royal_treasury");
    if (old) {
      const canonical = this.ledger.publicHolds.get(TREASURY_HOLD_ID);
      if (old.kind !== "ROYAL_TREASURY" || old.status !== "HELD" || old.ownerAccountId || canonical && (canonical.kind !== "ROYAL_TREASURY" || canonical.status !== "HELD" || canonical.ownerAccountId))
        throw new Error("Conflicting Royal Treasury migration identity");
      this.ledger.publicHolds.set(TREASURY_HOLD_ID, {
        ...canonical,
        holdId: TREASURY_HOLD_ID,
        kind: "ROYAL_TREASURY",
        status: "HELD",
        coins: checkedCoinSum([canonical?.coins ?? 0, old.coins], "Treasury migration"),
        revision: Math.max(canonical?.revision ?? 0, old.revision) + 1,
        createdAt: Math.min(canonical?.createdAt ?? old.createdAt, old.createdAt)
      });
      this.ledger.publicHolds.delete("royal_treasury");
      changed = true;
    }
    for (const auction of this.ledger.auctions.values()) {
      if (auction.status !== "OPEN" || auction.timingPolicyVersion !== void 0) continue;
      const civil = utcEpochToChicagoCivil(auction.startEpochMs);
      const window = crownAuctionWindow(civil.dateKey, 1);
      if (auction.scheduledEndEpochMs !== window.endEpochMs || auction.endEpochMs !== window.endEpochMs || auction.settlementEpochMs !== window.settlementEpochMs || auction.extensionsCount !== 0) continue;
      this.ledger.auctions.set(auction.id, { ...auction, timingPolicyVersion: 2, revision: auction.revision + 1 });
      changed = true;
    }
    return changed;
  }
  reconcileStartupOperations() {
    this.fencedOpIds.clear();
    this.fencedAccounts.clear();
    this.globalFenced = false;
    let pendingCount = 0;
    for (const op of this.ledger.operations) {
      if (op.status === "PENDING") {
        op.status = "QUARANTINED";
        op.failureReason = `INTERRUPTED_AT_STARTUP: In-flight operation fenced at generation ${op.generation}`;
        this.fencedOpIds.add(op.opId);
        if (op.type === "AUCTION_CLAIM" && typeof op.details.claimId === "string") {
          const claim = this.ledger.auctionClaims.get(op.details.claimId);
          if (claim && claim.status !== "CLAIMED") {
            claim.status = "BLOCKED";
            claim.operationId = op.opId;
          }
        }
        pendingCount++;
      } else if (op.status === "QUARANTINED") {
        this.fencedOpIds.add(op.opId);
      }
    }
    this.recomputeFences();
    if (pendingCount > 0) {
      this.commit();
    }
  }
  recomputeFences() {
    this.fencedAccounts.clear();
    this.globalFenced = false;
    for (const opId of this.fencedOpIds) {
      const op = this.ledger.operations.find((o) => o.opId === opId);
      if (!op) continue;
      if (!op.affectedAccounts || op.affectedAccounts.length === 0 || op.type === "COMMISSION_BANK" || op.type === "DECOMMISSION_BANK") {
        this.globalFenced = true;
      }
      if (op.affectedAccounts && op.affectedAccounts.length > 0) {
        for (const accId of op.affectedAccounts) {
          this.fencedAccounts.add(accId);
        }
      }
      if (op.initiatorAccountId && op.initiatorAccountId !== "system") {
        this.fencedAccounts.add(op.initiatorAccountId);
      }
    }
  }
  reconcileFencedOperation(adminId, opId, action, reason) {
    if (this.ledger.corrupted) {
      return fail("READ_ONLY_MODE", `Ledger in read-only mode: ${this.ledger.corruptionReason}`);
    }
    if (this.frozen) {
      return fail("READ_ONLY_MODE", `Mutation gateway is frozen: ${this.freezeReason}`);
    }
    const op = this.ledger.operations.find((o) => o.opId === opId);
    if (!op || !this.fencedOpIds.has(opId)) {
      return fail("QUARANTINE_ERROR", `Operation '${opId}' is not currently fenced`);
    }
    op.status = action === "RESOLVE" ? "COMMITTED" : "FAILED";
    if (op.type === "TRANSFER") {
      const sender = this.ledger.accounts.get(op.initiatorAccountId);
      const sequence = Number(op.details.requestId);
      if (sender && Number.isSafeInteger(sequence) && sequence > 0) {
        sender.lastTransferSequence = Math.max(sender.lastTransferSequence ?? 0, sequence);
      }
    }
    const auditEvidence = reason && reason.trim().length > 0 ? `: ${reason.trim()}` : "";
    op.failureReason = `${op.failureReason ?? ""} [RECONCILED: ${action} by ${adminId}${auditEvidence}]`;
    this.fencedOpIds.delete(opId);
    this.recomputeFences();
    this.ledger.pruneOperations();
    try {
      this.preserveWitnessObservedAt = true;
      try {
        this.commit();
      } finally {
        this.preserveWitnessObservedAt = false;
      }
    } catch (err) {
      return fail("STORAGE_ERROR", `Failed to commit operation reconciliation: ${String(err)}`);
    }
    return ok(op);
  }
  quarantineOperation(op, reason) {
    op.status = "QUARANTINED";
    op.failureReason = reason;
    this.fencedOpIds.add(op.opId);
    this.recomputeFences();
  }
  advanceStartupWitnessIfMatched() {
    if (!this.ledger.publicHolds.has("competition:launch")) return;
    const hold = this.ledger.publicHolds.get("evening:activity");
    if (!hold || hold.kind !== "SERVICE_STATE" || hold.coins !== 0 || hold.status !== "HELD" || hold.ownerAccountId || !hold.payload) return;
    let parsed;
    try {
      parsed = JSON.parse(hold.payload);
    } catch {
      return;
    }
    const data = parsed?.data;
    if (parsed?.version !== 1 || !data || data.version !== 1 || data.generation !== this.ledger.generation || !Number.isSafeInteger(data.observedAt) || data.observedAt < 0) return;
    this.ledger.publicHolds.set("evening:activity", {
      ...hold,
      revision: hold.revision + 1,
      payload: JSON.stringify({ version: 1, data: { version: 1, generation: this.ledger.generation + 1, observedAt: data.observedAt } })
    });
  }
  commit(allowIfFrozen = false, persistencePhase = "FINAL") {
    if (this.ledger.corrupted) {
      throw new EconomyError("READ_ONLY_MODE", "Cannot commit mutations to corrupted ledger");
    }
    if (this.frozen && !allowIfFrozen) {
      throw new EconomyError("READ_ONLY_MODE", `Cannot commit mutations to frozen gateway: ${this.freezeReason}`);
    }
    if (this.financialCoordinator) {
      try {
        this.financialCoordinator.beforeCommit(this.ledger, this.nativeDeathCaptureAt ?? this.activeFinancialAt ?? this.financialClock());
      } catch (error) {
        this.freezeGateway(`Evening commit checkpoint failed: ${String(error)}`);
        throw error;
      }
    } else if (this.initializingStartupCommit) {
      this.advanceStartupWitnessIfMatched();
    }
    for (const account of this.ledger.accounts.values()) if (!account.centralBankerMilestoneEligible && account.coins + account.pendingCoins >= 500) {
      account.centralBankerMilestoneEligible = true;
      account.revision++;
      account.updatedAt = Date.now();
    }
    for (const operation of this.ledger.operations) {
      if (operation.status === "QUARANTINED") this.fencedOpIds.add(operation.opId);
    }
    this.recomputeFences();
    this.ledger.pruneOperations();
    this.ledger.generation++;
    try {
      this.shardBytesUsage = this.storageManager.saveAll({
        generation: this.ledger.generation,
        reserveDiamonds: this.ledger.reserveDiamonds,
        bankCommission: this.ledger.bankCommission,
        accounts: Array.from(this.ledger.accounts.values()),
        stalls: Array.from(this.ledger.stalls.values()),
        lots: Array.from(this.ledger.lots.values()),
        recoveries: Array.from(this.ledger.recoveries.values()),
        operations: this.ledger.operations,
        monetary: this.ledger.monetary,
        publicHolds: Array.from(this.ledger.publicHolds.values()),
        auctionCalendar: this.ledger.auctionCalendar,
        auctions: Array.from(this.ledger.auctions.values()),
        auctionClaims: Array.from(this.ledger.auctionClaims.values())
      }, persistencePhase);
    } catch (err) {
      this.freezeGateway(`Storage write failed at generation ${this.ledger.generation}: ${String(err)}`);
      throw err;
    }
  }
  /**
   * Persists a unique operation intent BEFORE any external inventory or escrow side effects.
   * If persistence fails, the gateway is frozen immediately, preventing contradictory success.
   */
  createAndPersistIntent(type, initiatorAccountId, details, affectedAccounts = []) {
    let pendingCount = 0;
    let unresolvedCount = 0;
    for (const op2 of this.ledger.operations) {
      if (op2.status === "PENDING") {
        pendingCount++;
        unresolvedCount++;
      } else if (op2.status === "QUARANTINED") {
        unresolvedCount++;
      }
    }
    if (pendingCount > 0) {
      throw new EconomyError(
        "READ_ONLY_MODE",
        `Cannot persist new intent: ${pendingCount} pending operation(s) in flight`
      );
    }
    if (unresolvedCount >= this.config.maxTotalRecoveries) {
      throw new EconomyError(
        "QUARANTINE_ERROR",
        `Cannot persist new intent: unresolved operations limit of ${this.config.maxTotalRecoveries} exceeded`
      );
    }
    const beforeRevisions = {};
    const afterRevisions = {};
    for (const accId of affectedAccounts) {
      const acc = this.ledger.accounts.get(accId);
      if (acc) {
        beforeRevisions[accId] = acc.revision;
        afterRevisions[accId] = acc.revision + 1;
      }
    }
    const op = {
      opId: this.generateOpId(type),
      type,
      status: "PENDING",
      initiatorAccountId,
      timestamp: Date.now(),
      details,
      affectedAccounts,
      beforeRevisions,
      afterRevisions,
      generation: this.ledger.generation
    };
    this.ledger.appendOperation(op);
    this.commit(false, "INTENT");
    return op;
  }
  // ==========================================
  // BANK COMMISSIONING & STATUS
  // ==========================================
  commissionBank(adminId, origin, bounds, structureHash, dimension) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady();
      if (blocked) return blocked;
      return this.locker.withLocks(["global:bank"], () => {
        let intent;
        try {
          intent = this.createAndPersistIntent("COMMISSION_BANK", adminId, {
            origin,
            bounds,
            structureHash,
            dimension
          });
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist commission intent: ${String(err)}`);
        }
        const record = {
          commissioned: true,
          origin,
          bounds,
          structureHash,
          dimension,
          commissionedAt: Date.now(),
          commissionedBy: adminId
        };
        this.ledger.bankCommission = record;
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit bank commission: ${String(err)}`);
        }
        return ok(record);
      });
    });
  }
  decommissionBank(adminId) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady();
      if (blocked) return blocked;
      return this.locker.withLocks(["global:bank"], () => {
        let intent;
        try {
          intent = this.createAndPersistIntent("DECOMMISSION_BANK", adminId, {});
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist decommission intent: ${String(err)}`);
        }
        this.ledger.bankCommission = null;
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit bank decommission: ${String(err)}`);
        }
        return ok(void 0);
      });
    });
  }
  getBankCommission() {
    return this.ledger.bankCommission;
  }
  // ==========================================
  // ACCOUNT APIS
  // ==========================================
  getOrCreateAccount(accountId, displayName) {
    let acc = this.ledger.accounts.get(accountId);
    if (!acc) {
      return this.withFinancialScope(() => {
        this.enterFinancial();
        if (this.ledger.corrupted || this.frozen || this.globalFenced || this.fencedAccounts.has(accountId)) {
          throw new EconomyError("READ_ONLY_MODE", "Cannot create account in read-only / frozen / fenced mode");
        }
        const sanitizedName = this.sanitizeDisplayName(displayName || accountId);
        acc = {
          accountId,
          displayName: sanitizedName,
          coins: 0,
          pendingCoins: 0,
          lifetimeSalesCoins: 0,
          salesTrackedSince: Date.now(),
          revision: 1,
          firstListingMilestonePending: false,
          hasListedBefore: false,
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        this.ledger.accounts.set(accountId, acc);
        this.commit();
        return acc;
      });
    }
    return acc;
  }
  getAccount(accountId) {
    return this.ledger.accounts.get(accountId) ?? null;
  }
  updateDisplayName(accountId, newDisplayName) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`acc:${accountId}`], () => {
        const acc = this.ledger.accounts.get(accountId);
        if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
        const sanitized = this.sanitizeDisplayName(newDisplayName);
        acc.displayName = sanitized;
        acc.revision++;
        acc.updatedAt = Date.now();
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit display name update: ${String(err)}`);
        }
        return ok(acc);
      });
    });
  }
  getBalance(accountId) {
    const acc = this.ledger.accounts.get(accountId);
    if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
    return ok({
      coins: acc.coins,
      pendingCoins: acc.pendingCoins,
      totalWealth: totalWealth(acc),
      lifetimeSalesCoins: acc.lifetimeSalesCoins,
      salesTrackedSince: acc.salesTrackedSince,
      diamondEquivalent: Math.floor(acc.coins / this.config.diamondToCoinRate),
      firstListingMilestonePending: acc.firstListingMilestonePending,
      revision: acc.revision
    });
  }
  /** Ledger-only transfer; runtime must enforce physical teller proximity. */
  collectEarnings(accountId, expectedRevision) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`acc:${accountId}`], () => {
        const account = this.ledger.accounts.get(accountId);
        if (!account) return fail("ACCOUNT_NOT_FOUND", "Account not found");
        if (expectedRevision !== void 0 && expectedRevision !== account.revision) return fail("STALE_REVISION", "Balance changed; review earnings again");
        if (account.pendingCoins === 0) return ok({ collectedCoins: 0, availableCoins: account.coins });
        const amount = account.pendingCoins;
        try {
          const intent = this.createAndPersistIntent("COLLECT_EARNINGS", accountId, { amount }, [accountId]);
          account.coins += amount;
          account.pendingCoins = 0;
          account.revision++;
          account.updatedAt = Date.now();
          intent.status = "COMMITTED";
          this.commit();
          return ok({ collectedCoins: amount, availableCoins: account.coins, opId: intent.opId });
        } catch (error) {
          return fail("STORAGE_ERROR", `Earnings collection held: ${String(error)}`);
        }
      });
    });
  }
  clearMilestonePending(accountId) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`acc:${accountId}`], () => {
        const acc = this.ledger.accounts.get(accountId);
        if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
        if (acc.firstListingMilestonePending) {
          acc.firstListingMilestonePending = false;
          acc.revision++;
          acc.updatedAt = Date.now();
          try {
            this.commit();
          } catch (err) {
            return fail("STORAGE_ERROR", `Failed to commit milestone clear: ${String(err)}`);
          }
        }
        return ok(void 0);
      });
    });
  }
  // ==========================================
  // TELLER APIS (1:10 RATIO)
  // ==========================================
  /** Operator authorization is enforced by the runtime before invoking this API. */
  configureCrownCalendar(adminId, calendarId, firstChicagoDate, now2 = Date.now()) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady();
      if (blocked) return blocked;
      if (!this.storageManager.isCowEnabled()) return fail("READ_ONLY_MODE", "Crown auctions require the development COW gateway");
      try {
        validateAuctionCalendar({ calendarId, firstChicagoDate, configuredBy: adminId, configuredAt: now2 });
      } catch (error) {
        return fail("INVALID_AMOUNT", String(error));
      }
      return this.locker.withLocks(["global:crown-auction"], () => {
        const previous = this.ledger.auctionCalendar;
        if (previous && now2 >= crownAuctionWindow(previous.firstChicagoDate, 1).startEpochMs)
          return fail("READ_ONLY_MODE", "The Crown Auction calendar is locked after day one starts");
        if (this.ledger.auctionCalendar?.calendarId === calendarId) return fail("INVALID_AMOUNT", "Calendar ID is already configured");
        if (Array.from(this.ledger.auctions.values()).some((a) => a.status === "OPEN")) return fail("READ_ONLY_MODE", "Settle existing auctions before changing the calendar");
        if (Array.from(this.ledger.auctions.values()).some((a) => a.calendarId === calendarId)) return fail("INVALID_AMOUNT", "Do not reuse an old calendar ID");
        let intent;
        try {
          intent = this.createAndPersistIntent("AUCTION_CONFIGURE", adminId, { calendarId, firstChicagoDate });
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        this.ledger.auctionCalendar = { calendarId, firstChicagoDate, configuredBy: adminId, configuredAt: now2 };
        intent.status = "COMMITTED";
        try {
          this.commit();
          return ok(void 0);
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
      });
    });
  }
  openCrownAuction(now2 = Date.now()) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady();
      if (blocked) return blocked;
      const calendar = this.ledger.auctionCalendar;
      if (!calendar) return ok(null);
      let day;
      try {
        day = crownDayAt(calendar.firstChicagoDate, now2);
      } catch (error) {
        return fail("INVALID_AMOUNT", String(error));
      }
      if (day === null) return ok(null);
      const timingPolicyVersion = 3;
      const window = crownAuctionWindow(calendar.firstChicagoDate, day, timingPolicyVersion);
      if (now2 < window.startEpochMs || now2 >= window.endEpochMs) return ok(null);
      const id = `crown:${calendar.calendarId}:${day}`;
      return this.locker.withLocks(["global:crown-auction"], () => {
        const existing = this.ledger.auctions.get(id);
        if (existing) return ok({ ...existing });
        if (Array.from(this.ledger.auctions.values()).some((a) => a.status === "OPEN")) return fail("READ_ONLY_MODE", "Prior auction settlement is pending");
        let intent;
        try {
          intent = this.createAndPersistIntent("AUCTION_OPEN", "system", { auctionId: id, day });
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        const auction = {
          id,
          recordType: "AUCTION",
          calendarId: calendar.calendarId,
          day,
          startEpochMs: window.startEpochMs,
          scheduledEndEpochMs: window.endEpochMs,
          endEpochMs: window.endEpochMs,
          timingPolicyVersion,
          settlementEpochMs: window.settlementEpochMs,
          extensionsCount: 0,
          revision: 1,
          currentBid: 0,
          highBidderAccountId: null,
          status: "OPEN"
        };
        this.ledger.auctions.set(id, auction);
        intent.status = "COMMITTED";
        try {
          this.commit();
          return ok({ ...auction });
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
      });
    });
  }
  bidCrownAuction(accountId, auctionId, amount, requestSequence, expectedRevision, now2 = Date.now()) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      if (!Number.isSafeInteger(amount) || amount < 10 || !Number.isSafeInteger(requestSequence) || requestSequence < 1 || !Number.isSafeInteger(now2)) return fail("INVALID_AMOUNT", "Invalid auction bid");
      const preliminary = this.ledger.auctions.get(auctionId);
      if (!preliminary) return fail("INVALID_AMOUNT", "Auction is not open");
      const affected = [accountId, ...preliminary.highBidderAccountId ? [preliminary.highBidderAccountId] : []];
      const fenced = this.checkReady(affected);
      if (fenced) return fenced;
      return this.locker.withLocks(["global:crown-auction", ...affected.map((id) => `acc:${id}`)], () => {
        const auction = this.ledger.auctions.get(auctionId), bidder = this.ledger.accounts.get(accountId);
        if (!bidder) return fail("ACCOUNT_NOT_FOUND", "Visit a teller before bidding");
        if (!bidder.bankCardActivated) return fail("READ_ONLY_MODE", "Activate your Server Card before bidding");
        if (auction.status !== "OPEN" || now2 < auction.startEpochMs || now2 >= auction.endEpochMs) return fail("INVALID_AMOUNT", "Auction is closed");
        if (auction.revision !== expectedRevision) return fail("STALE_REVISION", "Auction changed; review the current high bid");
        if (requestSequence <= (bidder.lastAuctionBidSequence ?? 0)) return fail("STALE_REVISION", "Bid request was already consumed");
        if (amount < crownMinimumBid(auction.currentBid)) return fail("INVALID_AMOUNT", `Minimum bid is ${crownMinimumBid(auction.currentBid)} coins`);
        const previousId = auction.highBidderAccountId, previous = previousId ? this.ledger.accounts.get(previousId) : null;
        const increase = amount - (previousId === accountId ? auction.currentBid : 0);
        if (increase > bidder.coins) return fail("INSUFFICIENT_FUNDS", "Available coins do not cover this bid");
        if (amount > this.config.maxBalanceCoins) return fail("BALANCE_OVERFLOW", "Bid exceeds account cap");
        const oldHold = this.ledger.publicHolds.get(`bid:${auctionId}`);
        if (auction.currentBid > 0 && (!previous || !oldHold || oldHold.coins !== auction.currentBid || oldHold.ownerAccountId !== previousId)) return fail("CORRUPTED_DATA", "Prior bid escrow missing");
        let evidence;
        try {
          evidence = prepareAcceptedCrownBid(this.ledger.publicHolds, auctionId, accountId, amount, auction.revision + 1, now2);
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        let intent;
        try {
          intent = this.createAndPersistIntent("AUCTION_BID", accountId, { auctionId, amount, requestSequence, previousId, previousBid: auction.currentBid }, affected);
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        bidder.coins -= increase;
        bidder.lastAuctionBidSequence = requestSequence;
        bidder.revision++;
        bidder.updatedAt = now2;
        const previousBid = auction.currentBid;
        let refunded = 0;
        if (previous && previousId !== accountId) {
          if (totalWealth(previous) + auction.currentBid <= this.config.maxBalanceCoins) {
            refunded = previousBid;
            previous.coins += auction.currentBid;
            previous.revision++;
            previous.updatedAt = now2;
          } else this.ledger.publicHolds.set(`refund:${intent.opId}`, {
            holdId: `refund:${intent.opId}`,
            kind: "PROTECTED_REFUND",
            ownerAccountId: previousId,
            operationId: intent.opId,
            coins: auction.currentBid,
            status: "HELD",
            revision: 1,
            createdAt: now2
          });
        }
        this.ledger.publicHolds.set(`bid:${auctionId}`, {
          holdId: `bid:${auctionId}`,
          kind: "AUCTION_ESCROW",
          ownerAccountId: accountId,
          operationId: intent.opId,
          coins: amount,
          status: "HELD",
          revision: (oldHold?.revision ?? 0) + 1,
          createdAt: oldHold?.createdAt ?? now2
        });
        this.ledger.monetary.publicHeldCoins = checkedCoinSum(Array.from(this.ledger.publicHolds.values(), (h) => h.status === "HELD" ? h.coins : 0), "public holds");
        auction.currentBid = amount;
        auction.highBidderAccountId = accountId;
        auction.revision++;
        this.ledger.publicHolds.set(evidence.holdId, evidence);
        if (auction.timingPolicyVersion === void 0 && auction.endEpochMs - now2 <= 12e4 && auction.extensionsCount < 5) {
          auction.endEpochMs += 18e4;
          auction.extensionsCount++;
        }
        if (previousId && previousId !== accountId) saveCrownOutbidNotice(this.ledger.publicHolds, auction, previousId, previousBid, refunded, now2);
        intent.status = "COMMITTED";
        try {
          this.commit();
          return ok({ ...auction });
        } catch (error) {
          return fail("STORAGE_ERROR", `Bid held for recovery: ${String(error)}`);
        }
      });
    });
  }
  settleCrownAuction(auctionId, now2 = Date.now()) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady();
      if (blocked) return blocked;
      return this.locker.withLocks(["global:crown-auction", "global:royal-treasury"], () => {
        const auction = this.ledger.auctions.get(auctionId);
        if (!auction) return fail("INVALID_AMOUNT", "Auction missing");
        if (auction.status !== "OPEN") return ok(void 0);
        if (!Number.isSafeInteger(now2) || now2 < (auction.settlementEpochMs ?? auction.endEpochMs)) return fail("INVALID_AMOUNT", "Auction rewards settle at the saved settlement time");
        const bid = this.ledger.publicHolds.get(`bid:${auctionId}`);
        if (auction.currentBid > 0 && (!bid || bid.coins !== auction.currentBid || bid.ownerAccountId !== auction.highBidderAccountId)) return fail("CORRUPTED_DATA", "Funded winning bid missing");
        const treasury2 = this.ledger.publicHolds.get(TREASURY_HOLD_ID);
        const nextTreasury = checkedCoinSum([treasury2?.coins ?? 0, auction.currentBid], "Royal Treasury");
        let intent;
        try {
          intent = this.createAndPersistIntent("AUCTION_SETTLE", "system", { auctionId, winningBid: auction.currentBid, winner: auction.highBidderAccountId }, auction.highBidderAccountId ? [auction.highBidderAccountId] : []);
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        auction.status = auction.currentBid === 0 ? "NO_BIDS" : "SETTLED";
        auction.settledAt = now2;
        auction.revision++;
        if (auction.currentBid > 0) {
          this.ledger.publicHolds.delete(`bid:${auctionId}`);
          this.ledger.publicHolds.set(TREASURY_HOLD_ID, { holdId: TREASURY_HOLD_ID, kind: "ROYAL_TREASURY", coins: nextTreasury, status: "HELD", revision: (treasury2?.revision ?? 0) + 1, createdAt: treasury2?.createdAt ?? now2 });
          const id = `claim:${auctionId}`;
          if (this.ledger.auctionClaims.has(id)) {
            this.freezeGateway("Duplicate auction winner claim");
            return fail("CORRUPTED_DATA", "Winner claim already exists");
          }
          this.ledger.auctionClaims.set(id, {
            id,
            recordType: "AUCTION_CLAIM",
            auctionId,
            winnerAccountId: auction.highBidderAccountId,
            day: auction.day,
            winningBidAmount: auction.currentBid,
            settledAt: now2,
            status: "PENDING",
            catalogVersion: 1,
            rewardSpec: JSON.stringify(CROWN_LOTS[auction.day - 1])
          });
        }
        saveCrownSettlementNotice(this.ledger.publicHolds, auction, now2);
        intent.status = "COMMITTED";
        try {
          this.commit();
          return ok(void 0);
        } catch (error) {
          return fail("STORAGE_ERROR", `Auction settlement held: ${String(error)}`);
        }
      });
    });
  }
  /** Exact observed items/capacity must be prepared before this durable claim boundary. */
  deliverCrownClaim(accountId, claimId, prepared, now2 = Date.now()) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`acc:${accountId}`, `crown-claim:${claimId}`], () => {
        const claim = this.ledger.auctionClaims.get(claimId);
        if (!claim || claim.winnerAccountId !== accountId) return fail("INVALID_AMOUNT", "Auction claim not owned by this account");
        if (claim.status === "CLAIMED") return ok({ claimId, operationId: claim.operationId, status: "CLAIMED", day: claim.day });
        if (claim.status !== "PENDING") return fail("QUARANTINE_ERROR", "Auction delivery needs investigation; do not retry");
        if (claim.catalogVersion !== 1 || claim.rewardSpec !== JSON.stringify(CROWN_LOTS[claim.day - 1])) return fail("QUARANTINE_ERROR", "Saved auction reward definition requires review before delivery");
        if (!prepared.nativeQualified || !prepared.hasCapacity || prepared.day !== claim.day || typeof prepared.manifest !== "string" || !prepared.manifest || prepared.manifest.length > 3e3 || !Number.isSafeInteger(now2) || now2 < claim.settledAt)
          return fail("INVALID_AMOUNT", "Qualified exact reward and full inventory capacity are required before claiming");
        let intent;
        try {
          intent = this.createAndPersistIntent("AUCTION_CLAIM", accountId, { claimId, day: claim.day, manifest: prepared.manifest }, [accountId]);
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        claim.status = "DELIVERY_INTENT";
        claim.operationId = intent.opId;
        let result = "AMBIGUOUS";
        try {
          result = prepared.deliver(intent.opId);
        } catch {
        }
        if (result === "DELIVERED") {
          claim.status = "CLAIMED";
          claim.claimedAt = now2;
          intent.status = "COMMITTED";
        } else if (result === "NOT_DELIVERED") {
          claim.status = "PENDING";
          delete claim.operationId;
          intent.status = "FAILED";
          intent.failureReason = "Native adapter proved zero delivery";
        } else {
          claim.status = "BLOCKED";
          this.quarantineOperation(intent, "Auction item delivery ambiguous; native custody proof required");
        }
        try {
          this.commit();
        } catch (error) {
          return fail("STORAGE_ERROR", `Auction delivery fenced after publication failure: ${String(error)}`);
        }
        if (result !== "DELIVERED") return fail("QUARANTINE_ERROR", result === "NOT_DELIVERED" ? "Nothing delivered; capacity changed" : "Delivery ambiguous; claim blocked for investigation");
        return ok({ claimId, operationId: intent.opId, status: "CLAIMED", day: claim.day });
      });
    });
  }
  collectProtectedRefund(accountId, holdId) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`acc:${accountId}`, `hold:${holdId}`], () => {
        const hold = this.ledger.publicHolds.get(holdId), account = this.ledger.accounts.get(accountId);
        if (!hold || hold.kind !== "PROTECTED_REFUND" || hold.ownerAccountId !== accountId || hold.status !== "HELD" || !account) return fail("INVALID_AMOUNT", "Protected refund not available");
        const amount = hold.coins;
        if (totalWealth(account) + amount > this.config.maxBalanceCoins) return fail("BALANCE_OVERFLOW", "Free balance headroom before collecting this protected refund");
        let intent;
        try {
          intent = this.createAndPersistIntent("AUCTION_BID", accountId, { collectRefund: holdId, amount }, [accountId]);
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        account.coins += amount;
        account.revision++;
        this.ledger.publicHolds.delete(holdId);
        this.ledger.monetary.publicHeldCoins -= amount;
        intent.status = "COMMITTED";
        try {
          this.commit();
          return ok(amount);
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
      });
    });
  }
  /** Free teller activation; it reserves no stall, column or job storage. */
  activateBankCard(accountId) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`acc:${accountId}`], () => {
        const account = this.ledger.accounts.get(accountId);
        if (!account) return fail("ACCOUNT_NOT_FOUND", "Visit a teller to register your account");
        if (account.bankCardActivated) return ok(void 0);
        let intent;
        try {
          intent = this.createAndPersistIntent("ACTIVATE_CARD", accountId, {}, [accountId]);
        } catch (error) {
          return fail("STORAGE_ERROR", `Card activation intent not saved: ${String(error)}`);
        }
        account.bankCardActivated = true;
        account.revision++;
        account.updatedAt = Date.now();
        intent.status = "COMMITTED";
        intent.afterRevisions[accountId] = account.revision;
        try {
          this.commit();
        } catch (error) {
          return fail("STORAGE_ERROR", `Card activation held for recovery: ${String(error)}`);
        }
        return ok(void 0);
      });
    });
  }
  /** Account IDs must be resolved by the authenticated caller; names are never IDs. */
  transferCoins(senderId, recipientId, amountCoins, requestId, expectedRevisions) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady([senderId, recipientId]);
      if (blocked) return blocked;
      if (!senderId || !recipientId || senderId === recipientId || !Number.isSafeInteger(amountCoins) || amountCoins < 1 || typeof requestId !== "string" || !/^[1-9][0-9]{0,14}$/.test(requestId) || !Number.isSafeInteger(Number(requestId))) {
        return fail("INVALID_AMOUNT", "Choose distinct registered accounts, a positive integer amount and a valid request ID");
      }
      return this.locker.withLocks([`acc:${senderId}`, `acc:${recipientId}`], () => {
        const previous = this.ledger.operations.find((op) => op.type === "TRANSFER" && op.initiatorAccountId === senderId && op.details.requestId === requestId);
        if (previous) {
          if (previous.details.recipientId !== recipientId || previous.details.amountCoins !== amountCoins) {
            return fail("INVALID_AMOUNT", "Transfer request ID already belongs to different payment details");
          }
          if (previous.status === "COMMITTED" && previous.details.receipt) return ok(previous.details.receipt);
          return fail("READ_ONLY_MODE", "The original transfer is held for recovery; do not submit a replacement");
        }
        const sender = this.ledger.accounts.get(senderId), recipient = this.ledger.accounts.get(recipientId);
        if (!sender || !recipient) return fail("ACCOUNT_NOT_FOUND", "Both transfer accounts must already be registered");
        if (Number(requestId) <= (sender.lastTransferSequence ?? 0)) return fail("INVALID_AMOUNT", "Transfer request was already consumed");
        if (expectedRevisions && (sender.revision !== expectedRevisions.sender || recipient.revision !== expectedRevisions.recipient)) {
          return fail("INVALID_AMOUNT", "Balances changed; review a fresh transfer confirmation");
        }
        if (sender.coins < amountCoins) return fail("INSUFFICIENT_FUNDS", "Available coins do not cover this transfer");
        const recipientWealth = totalWealth(recipient) + amountCoins;
        if (!Number.isSafeInteger(recipientWealth) || recipientWealth > this.config.maxBalanceCoins) {
          return fail("BALANCE_OVERFLOW", "Recipient balance cap would be exceeded, including pending earnings");
        }
        let intent;
        try {
          intent = this.createAndPersistIntent("TRANSFER", senderId, {
            requestId,
            recipientId,
            amountCoins,
            senderBefore: sender.coins,
            recipientBefore: recipient.coins,
            senderRevision: sender.revision,
            recipientRevision: recipient.revision
          }, [senderId, recipientId]);
        } catch (error) {
          return fail("STORAGE_ERROR", `Transfer intent not committed: ${String(error)}`);
        }
        sender.coins -= amountCoins;
        recipient.coins += amountCoins;
        sender.lastTransferSequence = Number(requestId);
        sender.revision++;
        recipient.revision++;
        sender.updatedAt = recipient.updatedAt = Date.now();
        const receipt = {
          opId: intent.opId,
          requestId,
          senderAccountId: senderId,
          recipientAccountId: recipientId,
          amountCoins,
          senderAvailableCoins: sender.coins,
          recipientAvailableCoins: recipient.coins,
          timestamp: intent.timestamp
        };
        intent.details.receipt = receipt;
        intent.afterRevisions[senderId] = sender.revision;
        intent.afterRevisions[recipientId] = recipient.revision;
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (error) {
          return fail("STORAGE_ERROR", `Transfer held after persistence failure: ${String(error)}`);
        }
        return ok(receipt);
      });
    });
  }
  deposit(accountId, diamondCount) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      if (!Number.isSafeInteger(diamondCount) || diamondCount < 1) {
        return fail("INVALID_AMOUNT", "Deposit diamond count must be an integer >= 1");
      }
      return this.locker.withLocks([`acc:${accountId}`, "global:reserve"], () => {
        const acc = this.getOrCreateAccount(accountId, accountId);
        const coinsToCredit = diamondCount * this.config.diamondToCoinRate;
        if (totalWealth(acc) + coinsToCredit > this.config.maxBalanceCoins) {
          return fail("BALANCE_OVERFLOW", `Deposit exceeds maximum balance cap of ${this.config.maxBalanceCoins}`);
        }
        const availableDiamonds = this.inventoryPort.countDiamonds(accountId);
        if (availableDiamonds < diamondCount) {
          return fail("INSUFFICIENT_ITEMS", `Holder only has ${availableDiamonds} diamonds; requires ${diamondCount}`);
        }
        let intent;
        try {
          intent = this.createAndPersistIntent(
            "DEPOSIT",
            accountId,
            { diamondCount, coinsToCredit },
            [accountId]
          );
        } catch (err) {
          if (err instanceof EconomyError) {
            return fail(err.code, err.message, err.context);
          }
          return fail("STORAGE_ERROR", `Failed to persist deposit intent: ${String(err)}`);
        }
        let removal;
        try {
          removal = this.inventoryPort.removeDiamonds(accountId, diamondCount);
        } catch (err) {
          this.freezeGateway(`Diamond removal threw unexpectedly: ${String(err)}`);
          this.quarantineOperation(intent, `Diamond removal threw unexpectedly: ${String(err)}`);
          try {
            this.commit();
          } catch (_) {
          }
          return fail("READ_ONLY_MODE", `Diamond removal threw unexpectedly; gateway frozen: ${String(err)}`);
        }
        if (!removal.success || removal.removedCount !== diamondCount) {
          intent.status = "FAILED";
          intent.failureReason = "Failed to remove diamonds from player inventory";
          try {
            this.commit();
          } catch (_) {
          }
          return fail("INSUFFICIENT_ITEMS", "Failed to remove diamonds from player inventory");
        }
        acc.coins += coinsToCredit;
        acc.revision++;
        acc.updatedAt = Date.now();
        this.ledger.reserveDiamonds += diamondCount;
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during deposit commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          accountId,
          diamondCount,
          coinsCredited: coinsToCredit,
          newBalanceCoins: acc.coins,
          reserveDiamonds: this.ledger.reserveDiamonds,
          timestamp: intent.timestamp
        });
      });
    });
  }
  /** Operator authorization belongs to the native caller. Real diamonds are consumed
   * once behind a durable intent; no personal balance is credited for the same backing. */
  depositRoyalDiamonds(actorAccountId, diamondCount, requestSequence, source) {
    if (!Number.isSafeInteger(requestSequence) || requestSequence < 1) return fail("INVALID_AMOUNT", "A fresh deposit request sequence is required");
    return this.recordRoyalDeposit(actorAccountId, diamondCount, requestSequence, source);
  }
  /** The registered chest has its own custody. The operator is recorded as the
   * registration author; their personal inventory and replay cursor are unused. */
  refillFromStaffChest(configuredBy, diamondCount, source) {
    return this.recordRoyalDeposit(configuredBy, diamondCount, void 0, source);
  }
  checkStaffRefill(configuredBy, diamondCount, sourceId) {
    const hold = this.ledger.publicHolds.get(STAFF_RESERVE_CONFIG);
    if (!hold?.payload || hold.kind !== "SERVICE_STATE" || hold.status !== "HELD" || hold.coins !== 0)
      return fail("INVALID_AMOUNT", "Active staff chest registration is missing");
    try {
      const envelope = JSON.parse(hold.payload), registration = envelope?.data;
      if (envelope?.version !== 1 || registration?.version !== 1 || registration.configuredBy !== configuredBy || registration.sourceId !== sourceId)
        return fail("STALE_REVISION", "Staff chest registration changed");
      const free = this.ledger.publicHolds.get(TREASURY_HOLD_ID)?.coins ?? 0;
      if (staffRefillPlan(free, diamondCount, true).diamonds !== diamondCount)
        return fail("STALE_REVISION", "Treasury refill target changed");
    } catch (error) {
      return fail("CORRUPTED_DATA", String(error));
    }
    return null;
  }
  recordRoyalDeposit(actorAccountId, diamondCount, requestSequence, source) {
    return this.withFinancialScope(() => {
      const automatic = requestSequence === void 0;
      const blocked = this.checkReady(automatic ? void 0 : actorAccountId);
      if (blocked) return blocked;
      if (!this.storageManager.isCowEnabled() || !Number.isSafeInteger(diamondCount) || diamondCount < 1 || !Number.isSafeInteger(diamondCount * 10) || automatic && !source)
        return fail("INVALID_AMOUNT", "A positive whole diamond quantity and fresh request sequence are required");
      if (source && (typeof source.sourceId !== "string" || !/^[-a-zA-Z0-9_:./]{1,200}$/.test(source.sourceId) || diamondCount > STAFF_REFILL_MAX_DIAMONDS))
        return fail("INVALID_AMOUNT", `Registered staff source requires a valid identity and at most ${STAFF_REFILL_MAX_DIAMONDS} diamonds per operation`);
      return this.locker.withLocks([`acc:${actorAccountId}`, "global:reserve", "global:royal-treasury", ...source ? [`royal-source:${source.sourceId}`] : []], () => {
        if (automatic && source) {
          const invalid = this.checkStaffRefill(actorAccountId, diamondCount, source.sourceId);
          if (invalid) return invalid;
        }
        const actor = this.ledger.accounts.get(actorAccountId);
        if (!actor) return fail("ACCOUNT_NOT_FOUND", "Operator bank account missing");
        if (requestSequence !== void 0 && requestSequence <= (actor.lastRoyalDepositSequence ?? 0)) return fail("INVALID_AMOUNT", "Royal deposit request already consumed; inspect its audit receipt");
        const old = this.ledger.publicHolds.get(TREASURY_HOLD_ID), credit = diamondCount * 10;
        if (old && (old.kind !== "ROYAL_TREASURY" || old.status !== "HELD")) return fail("CORRUPTED_DATA", "Royal Treasury identity invalid");
        if (!Number.isSafeInteger((old?.coins ?? 0) + credit) || !Number.isSafeInteger((this.ledger.reserveDiamonds + diamondCount) * 10)) return fail("BALANCE_OVERFLOW", "Royal deposit exceeds numeric backing capacity");
        let sourceSnapshot;
        try {
          if (source) {
            sourceSnapshot = source.inspect();
            if (!sourceSnapshot || !Number.isSafeInteger(sourceSnapshot.diamonds) || sourceSnapshot.diamonds < 0 || typeof sourceSnapshot.manifest !== "string" || !sourceSnapshot.manifest || sourceSnapshot.manifest.length > 4096) throw Error("Registered source inspection is invalid");
          }
          if ((sourceSnapshot?.diamonds ?? this.inventoryPort.countDiamonds(actorAccountId)) < diamondCount) return fail("INSUFFICIENT_ITEMS", "Diamond source lacks the required ordinary diamonds");
        } catch (error) {
          return fail("STORAGE_ERROR", `Diamond source could not be inspected: ${String(error)}`);
        }
        let intent;
        if (requestSequence !== void 0) actor.lastRoyalDepositSequence = requestSequence;
        try {
          intent = this.createAndPersistIntent(
            "ROYAL_DEPOSIT",
            automatic ? "staff_reserve_monitor" : actorAccountId,
            { diamondCount, ...automatic ? { configuredBy: actorAccountId } : { requestSequence }, ...source ? { sourceId: source.sourceId, sourceManifest: sourceSnapshot.manifest } : {} },
            automatic ? [] : [actorAccountId]
          );
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        let removed;
        try {
          const result = source ? source.removeDiamonds(diamondCount, sourceSnapshot.manifest) : this.inventoryPort.removeDiamonds(actorAccountId, diamondCount);
          removed = result.removedCount;
          if (!Number.isSafeInteger(removed) || removed < 0 || removed > diamondCount || result.success && removed !== diamondCount) throw new Error("Native removal count is contradictory");
        } catch (error) {
          this.quarantineOperation(intent, `Royal diamond custody ambiguous: ${String(error)}`);
          try {
            this.commit();
          } catch {
          }
          return fail("QUARANTINE_ERROR", "Diamond transfer uncertain; do not retry or mint Treasury funds");
        }
        if (removed === 0) {
          intent.status = "FAILED";
          intent.failureReason = "Native adapter proved zero diamonds removed";
        } else {
          this.ledger.reserveDiamonds += removed;
          this.ledger.publicHolds.set(TREASURY_HOLD_ID, {
            holdId: TREASURY_HOLD_ID,
            kind: "ROYAL_TREASURY",
            status: "HELD",
            coins: (old?.coins ?? 0) + removed * 10,
            revision: (old?.revision ?? 0) + 1,
            createdAt: old?.createdAt ?? intent.timestamp
          });
          this.ledger.monetary.publicHeldCoins += removed * 10;
          intent.status = "COMMITTED";
          intent.details.depositedDiamonds = removed;
          intent.details.treasuryCredit = removed * 10;
        }
        try {
          this.commit();
        } catch (error) {
          return fail("STORAGE_ERROR", `Royal deposit publication uncertain; inspect audit: ${String(error)}`);
        }
        if (!removed) return fail("INSUFFICIENT_ITEMS", "No diamonds transferred");
        return ok({ opId: intent.opId, requestedDiamonds: diamondCount, depositedDiamonds: removed, treasuryCoins: (old?.coins ?? 0) + removed * 10, timestamp: intent.timestamp });
      });
    });
  }
  /** Explicit diamond unit API. The development COW policy charges 11 coins per diamond. */
  withdrawDiamonds(accountId, diamondCount) {
    const unitPrice = this.storageManager.isCowEnabled() ? 11 : this.config.diamondToCoinRate;
    if (!Number.isSafeInteger(diamondCount) || diamondCount < 1 || !Number.isSafeInteger(diamondCount * unitPrice)) {
      return fail("INVALID_AMOUNT", "Withdrawal quantity must be a positive safe integer number of diamonds");
    }
    return this.withdraw(accountId, diamondCount * unitPrice);
  }
  /** Compatibility API uses a coin budget; callers selecting diamonds use withdrawDiamonds. */
  withdraw(accountId, coinAmount) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      const unitPrice = this.storageManager.isCowEnabled() ? 11 : this.config.diamondToCoinRate;
      if (!Number.isSafeInteger(coinAmount) || coinAmount < unitPrice) {
        return fail(
          "INVALID_AMOUNT",
          `Withdrawal coin budget must be >= ${unitPrice} coins for one diamond`
        );
      }
      return this.locker.withLocks([`acc:${accountId}`, "global:reserve"], () => {
        const acc = this.ledger.accounts.get(accountId);
        if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
        const diamondsToDispense = Math.floor(coinAmount / unitPrice);
        const coinsToDebit = diamondsToDispense * unitPrice;
        const remainderCoins = coinAmount % unitPrice;
        if (acc.coins < coinsToDebit) {
          return fail("INSUFFICIENT_FUNDS", `Account has ${acc.coins} coins; requires ${coinsToDebit}`);
        }
        const fee = this.storageManager.isCowEnabled() ? calculateWithdrawal(diamondsToDispense, this.ledger.monetary.lotteryPotCoins, acc.coins) : null;
        if (this.ledger.reserveDiamonds < diamondsToDispense) {
          return fail("INSUFFICIENT_RESERVE", "Bank reserve has insufficient diamonds for withdrawal");
        }
        const capacity = this.inventoryPort.getDiamondCapacity(accountId);
        if (capacity < diamondsToDispense) {
          return fail(
            "INSUFFICIENT_ITEM_SPACE",
            `Inventory capacity (${capacity}) is insufficient for ${diamondsToDispense} diamonds`
          );
        }
        const capErr = this.checkRecoveryCapacity(accountId, 1);
        if (capErr) return capErr;
        let intent;
        try {
          intent = this.createAndPersistIntent(
            "WITHDRAW",
            accountId,
            { coinAmount, coinsToDebit, diamondsToDispense, remainderCoins },
            [accountId]
          );
        } catch (err) {
          if (err instanceof EconomyError) {
            return fail(err.code, err.message, err.context);
          }
          return fail("STORAGE_ERROR", `Failed to persist withdraw intent: ${String(err)}`);
        }
        acc.coins -= coinsToDebit;
        acc.revision++;
        acc.updatedAt = Date.now();
        this.ledger.reserveDiamonds -= diamondsToDispense;
        if (fee) {
          routeCollectedFee(this.ledger, fee.feeCoins, intent.timestamp, "withdrawal");
        }
        let dispenseSuccess = false;
        let dispenseError = void 0;
        try {
          const addResult = this.inventoryPort.addDiamonds(accountId, diamondsToDispense);
          dispenseSuccess = Boolean(addResult.success && addResult.addedCount === diamondsToDispense);
        } catch (err) {
          dispenseError = err;
          dispenseSuccess = false;
        }
        if (!dispenseSuccess) {
          const recoveryId = this.generateRecoveryId();
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            ownerAccountId: accountId,
            opId: intent.opId,
            escrowSlotKey: "",
            // no physical recovery item in escrow
            itemPreview: {
              typeId: "minecraft:diamond",
              amount: diamondsToDispense
            },
            count: diamondsToDispense,
            reason: `WITHDRAW_DISPENSE_AMBIGUITY: ${dispenseError ? String(dispenseError) : "External dispense failure"}`,
            status: "BLOCKED",
            createdAt: Date.now()
          });
          intent.status = "QUARANTINED";
          intent.failureReason = "Diamond dispense encountered external failure; placed into blocked quarantine";
          try {
            this.commit();
          } catch (err) {
            return fail("STORAGE_ERROR", `Storage failure during quarantine commit: ${String(err)}`);
          }
          return fail(
            "QUARANTINE_ERROR",
            `Diamond dispensing failed ambiguously. Dispense liability quarantined under recoveryId '${recoveryId}'.`,
            { recoveryId }
          );
        }
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during withdraw commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          accountId,
          coinsDebited: coinsToDebit,
          feeCoins: fee?.feeCoins ?? 0,
          diamondCountDispensed: diamondsToDispense,
          remainderCoins,
          newBalanceCoins: acc.coins,
          reserveDiamonds: this.ledger.reserveDiamonds,
          timestamp: intent.timestamp
        });
      });
    });
  }
  // ==========================================
  // STALL APIS (CLAIM, RENAME, ABANDON, FORECLOSE)
  // ==========================================
  claimStall(accountId, stallId, displayName, location, options) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
        const account = this.getOrCreateAccount(accountId, accountId);
        if (this.ledger.stalls.has(stallId)) {
          return fail("STALL_ALREADY_EXISTS", `Stall '${stallId}' is already claimed`);
        }
        try {
          if (!this.escrowPort.isStallEmpty(stallId)) return fail("ESCROW_ERROR", "Stall storage is not clear; turnover refused");
        } catch (error) {
          return fail("ESCROW_ERROR", `Storage unavailable: ${String(error)}`);
        }
        const existingStall = this.ledger.getStallByOwner(accountId);
        if (existingStall) {
          return fail(
            "STALL_LIMIT_EXCEEDED",
            `Account '${accountId}' already owns stall '${existingStall.stallId}' (max 1 stall/account)`
          );
        }
        const isFeeRequired = !options?.skipFee && (options?.requireFee === true || account.bankCardActivated === true);
        if (isFeeRequired) {
          if (account.coins < 10) {
            return fail("INSUFFICIENT_FUNDS", `Insufficient available coins for stall opening: required 10, available ${account.coins}`);
          }
        }
        let intent;
        try {
          intent = this.createAndPersistIntent("CLAIM_STALL", accountId, { stallId, location, feePaid: isFeeRequired ? 10 : 0 }, [accountId]);
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist claim stall intent: ${String(err)}`);
        }
        if (isFeeRequired) {
          account.coins -= 10;
          account.revision++;
          account.updatedAt = Date.now();
          routeCollectedFee(this.ledger, 10, intent.timestamp, "stallOpening");
        }
        const stallTier = options?.tier ?? 5;
        let columnId = options?.columnId;
        if (!columnId && this.columnAllocator) {
          const allocated = this.columnAllocator.allocateColumn(stallId, accountId);
          if (allocated) columnId = allocated;
        }
        if (!columnId) {
          columnId = `col_${stallId}`;
        }
        const stall = {
          status: "ACTIVE",
          stallId,
          ownerAccountId: accountId,
          displayName: this.sanitizeDisplayName(displayName || stallId),
          location,
          revision: 1,
          tier: stallTier,
          columnId,
          lotIds: [],
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        this.ledger.stalls.set(stallId, stall);
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit stall claim: ${String(err)}`);
        }
        return ok(stall);
      });
    });
  }
  upgradeStall(accountId, stallId, options) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
        const stall = this.ledger.stalls.get(stallId);
        if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' does not exist`);
        if (stall.ownerAccountId !== accountId) return fail("STALL_NOT_OWNED", "Only the stall owner can upgrade listing capacity");
        const rawNonce = options?.requestId ?? options?.requestNonce;
        const nonceStr = rawNonce !== void 0 ? String(rawNonce) : void 0;
        if (nonceStr !== void 0) {
          if (!/^[1-9][0-9]{0,14}$/.test(nonceStr) || !Number.isSafeInteger(Number(nonceStr))) {
            return fail("INVALID_AMOUNT", "Upgrade request ID must be a positive integer sequence");
          }
          const previous = this.ledger.operations.find(
            (op) => op.type === "UPGRADE_STALL" && op.initiatorAccountId === accountId && op.details.requestId === nonceStr
          );
          if (previous) {
            if (previous.details.stallId !== stallId) {
              return fail("INVALID_AMOUNT", "Upgrade request ID already belongs to different upgrade details");
            }
            if (previous.status === "COMMITTED" && previous.details.receipt) {
              return ok(previous.details.receipt);
            }
            return fail("READ_ONLY_MODE", "The original upgrade is held for recovery; do not submit a replacement");
          }
          const account2 = this.ledger.accounts.get(accountId);
          if (account2 && Number(nonceStr) <= (account2.lastUpgradeSequence ?? 0)) {
            return fail("STALE_REVISION", "Upgrade request was already consumed");
          }
        }
        if (options?.expectedRevision !== void 0 && stall.revision !== options.expectedRevision) {
          return fail("STALE_REVISION", `Stall revision changed; expected ${options.expectedRevision}, current ${stall.revision}`);
        }
        const currentTier = stall.tier ?? 5;
        if (currentTier >= 20) return fail("LOT_LIMIT_EXCEEDED", "Stall is already at the maximum capacity tier (20 lots)");
        const targetTier = currentTier === 5 ? 10 : 20;
        const cost = targetTier === 10 ? 10 : 20;
        if (options?.expectedTier !== void 0 && options.expectedTier !== targetTier) {
          return fail("STALE_REVISION", `Quoted upgrade tier changed; quoted ${options.expectedTier}, current target ${targetTier}`);
        }
        if (options?.expectedCost !== void 0 && options.expectedCost !== cost) {
          return fail("STALE_PRICE", `Quoted upgrade cost changed; quoted ${options.expectedCost}, current cost ${cost}`);
        }
        const account = this.ledger.accounts.get(accountId);
        if (!account || account.coins < cost) {
          return fail("INSUFFICIENT_FUNDS", `Insufficient coins to upgrade stall listing capacity: required ${cost}, available ${account?.coins ?? 0}`);
        }
        let intent;
        try {
          intent = this.createAndPersistIntent("UPGRADE_STALL", accountId, {
            stallId,
            fromTier: currentTier,
            toTier: targetTier,
            cost,
            requestId: nonceStr
          }, [accountId]);
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist upgrade stall intent: ${String(err)}`);
        }
        account.coins -= cost;
        if (nonceStr !== void 0) {
          account.lastUpgradeSequence = Math.max(account.lastUpgradeSequence ?? 0, Number(nonceStr));
        }
        account.revision++;
        account.updatedAt = Date.now();
        stall.tier = targetTier;
        stall.revision++;
        stall.updatedAt = Date.now();
        routeCollectedFee(this.ledger, cost, intent.timestamp, "stallUpgrade");
        const receipt = {
          opId: intent.opId,
          stallId,
          accountId,
          previousTier: currentTier,
          newTier: targetTier,
          cost,
          requestId: nonceStr,
          timestamp: intent.timestamp
        };
        intent.details.receipt = receipt;
        intent.afterRevisions[accountId] = account.revision;
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit stall upgrade: ${String(err)}`);
        }
        return ok(receipt);
      });
    });
  }
  renameStall(accountId, stallId, newDisplayName) {
    return this.withFinancialScope(() => {
      const custodyStall = stallId;
      if (custodyStall) {
        const custody = this.stallCustodyBlocked(custodyStall);
        if (custody) return custody;
      }
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
        const stall = this.ledger.stalls.get(stallId);
        if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
        if (stall.ownerAccountId !== accountId) {
          return fail("STALL_NOT_OWNED", `Account '${accountId}' does not own stall '${stallId}'`);
        }
        let intent;
        try {
          intent = this.createAndPersistIntent(
            "RENAME_STALL",
            accountId,
            { stallId, newDisplayName },
            [accountId]
          );
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist rename stall intent: ${String(err)}`);
        }
        stall.displayName = this.sanitizeDisplayName(newDisplayName);
        stall.revision++;
        stall.updatedAt = Date.now();
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit rename stall: ${String(err)}`);
        }
        return ok(stall);
      });
    });
  }
  /**
   * Abandon safely assigns unsold active lots to owner recovery before releasing stall.
   * Serializes with buyLot by locking all active lot keys in deterministic order.
   */
  abandonStall(accountId, stallId) {
    return this.withFinancialScope(() => {
      const custodyStall = stallId;
      if (custodyStall) {
        const custody = this.stallCustodyBlocked(custodyStall);
        if (custody) return custody;
      }
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      const prelimStall = this.ledger.stalls.get(stallId);
      if (!prelimStall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      if (prelimStall.ownerAccountId !== accountId) {
        return fail("STALL_NOT_OWNED", `Account '${accountId}' does not own stall '${stallId}'`);
      }
      const lotLockKeys = prelimStall.lotIds.map((id) => `lot:${id}`);
      const lockKeys = [`acc:${accountId}`, `stl:${stallId}`, ...lotLockKeys];
      return this.locker.withLocks(lockKeys, () => {
        const stall = this.ledger.stalls.get(stallId);
        if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
        if (stall.ownerAccountId !== accountId) {
          return fail("STALL_NOT_OWNED", `Account '${accountId}' does not own stall '${stallId}'`);
        }
        let activeLotsCount = 0;
        for (const lotId of stall.lotIds) {
          const lot = this.ledger.lots.get(lotId);
          if (lot && lot.status === "ACTIVE") activeLotsCount++;
        }
        if (activeLotsCount > 0) {
          const capErr = this.checkRecoveryCapacity(accountId, activeLotsCount);
          if (capErr) return capErr;
        }
        const compositeRecoveries = /* @__PURE__ */ new Map();
        try {
          for (const id of stall.lotIds) {
            const lot = this.ledger.lots.get(id);
            if (lot?.status === "ACTIVE" && lot.catalog) compositeRecoveries.set(id, this.prepareCatalogRecovery(lot, accountId, "pending-operation", "STALL_ABANDONED"));
          }
        } catch (error) {
          return fail("QUARANTINE_ERROR", String(error));
        }
        let intent;
        try {
          intent = this.createAndPersistIntent(
            "ABANDON_STALL",
            accountId,
            { stallId, activeLotsCount },
            [accountId]
          );
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist abandon stall intent: ${String(err)}`);
        }
        for (const lotId of stall.lotIds) {
          const lot = this.ledger.lots.get(lotId);
          if (lot && lot.status === "ACTIVE") {
            lot.status = "DELISTED";
            lot.revision++;
            lot.updatedAt = Date.now();
            const composite = compositeRecoveries.get(lotId);
            if (composite) {
              this.ledger.recoveries.set(composite.recoveryId, { ...composite, opId: intent.opId });
              continue;
            }
            const recoveryId = this.generateRecoveryId();
            const recSlotKey = lot.escrowSlotKey;
            let present = false;
            try {
              present = this.escrowPort.has(recSlotKey);
            } catch (error) {
              this.quarantineOperation(intent, `Abandon stock unavailable: ${String(error)}`);
            }
            this.ledger.recoveries.set(recoveryId, {
              recoveryId,
              originStallId: lot.stallId,
              ownerAccountId: accountId,
              opId: intent.opId,
              escrowSlotKey: recSlotKey,
              itemPreview: lot.itemPreview,
              count: lot.count,
              reason: "STALL_ABANDONED",
              status: present ? "PENDING" : "BLOCKED",
              createdAt: Date.now()
            });
          }
        }
        stall.status = "DRAINING";
        stall.lotIds = [];
        stall.revision++;
        this.releaseDrainedStalls();
        if (intent.status !== "QUARANTINED") intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit stall abandonment: ${String(err)}`);
        }
        return ok(void 0);
      });
    });
  }
  reconcileDrainedStorage() {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady();
      if (blocked) return blocked;
      const before = this.ledger.stalls.size;
      this.releaseDrainedStalls();
      if (this.ledger.stalls.size !== before) {
        try {
          this.commit();
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
      }
      return ok(void 0);
    });
  }
  releaseDrainedStalls() {
    for (const [id, stall] of this.ledger.stalls) {
      if (stall.status !== "DRAINING") continue;
      const held = Array.from(this.ledger.recoveries.values()).some((r) => r.originStallId === id && (r.status === "PENDING" || r.status === "BLOCKED"));
      if (held || this.isAccountFenced(stall.ownerAccountId)) continue;
      try {
        if (this.escrowPort.isStallEmpty(id)) {
          if (this.columnAllocator && stall.columnId) {
            this.columnAllocator.releaseColumn(stall.columnId, id);
          }
          const bindings = this.ledger.publicHolds.get("bank:column_bindings");
          if (bindings?.payload) {
            const payload = JSON.parse(bindings.payload);
            if (!Array.isArray(payload?.data?.rows)) throw new Error("Invalid storage bindings");
            const row = payload.data.rows.find((r) => r.accountId === stall.ownerAccountId && r.columnId === stall.columnId && r.stallId === id);
            if (!row) throw new Error("Missing paid storage binding");
            row.marketTier = Math.max(row.marketTier, stall.tier ?? 5);
            row.revision++;
            bindings.payload = JSON.stringify(payload);
            bindings.revision++;
          }
          this.ledger.stalls.delete(id);
        }
      } catch (_) {
      }
    }
  }
  forecloseStall(adminId, stallId, reason) {
    return this.withFinancialScope(() => {
      const custodyStall = stallId;
      if (custodyStall) {
        const custody = this.stallCustodyBlocked(custodyStall);
        if (custody) return custody;
      }
      const prelimStall = this.ledger.stalls.get(stallId);
      if (!prelimStall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      const blocked = this.checkReady(prelimStall.ownerAccountId);
      if (blocked) return blocked;
      const lotLockKeys = prelimStall.lotIds.map((id) => `lot:${id}`);
      const lockKeys = [`stl:${stallId}`, ...lotLockKeys];
      return this.locker.withLocks(lockKeys, () => {
        const stall = this.ledger.stalls.get(stallId);
        if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
        let foreclosedCount = 0;
        let quarantinedCount = 0;
        for (const lotId of stall.lotIds) {
          const lot = this.ledger.lots.get(lotId);
          if (lot && lot.status === "ACTIVE") {
            foreclosedCount++;
            quarantinedCount += lot.catalog ? cargoRemaining(cargoFromListing(lot.catalog)) : lot.count;
          }
        }
        const ownerAccountId = stall.ownerAccountId;
        if (foreclosedCount > 0) {
          const capErr = this.checkRecoveryCapacity(ownerAccountId, foreclosedCount);
          if (capErr) return capErr;
        }
        const compositeRecoveries = /* @__PURE__ */ new Map();
        try {
          for (const id of stall.lotIds) {
            const lot = this.ledger.lots.get(id);
            if (lot?.status === "ACTIVE" && lot.catalog) compositeRecoveries.set(id, this.prepareCatalogRecovery(lot, ownerAccountId, "pending-operation", `STALL_FORECLOSED: ${reason}`));
          }
        } catch (error) {
          return fail("QUARANTINE_ERROR", String(error));
        }
        let intent;
        try {
          intent = this.createAndPersistIntent(
            "FORECLOSE_STALL",
            adminId,
            { stallId, ownerAccountId, shopName: stall.displayName, ownerName: this.ledger.accounts.get(ownerAccountId)?.displayName ?? ownerAccountId, reason, foreclosedCount, quarantinedCount },
            [ownerAccountId]
          );
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist foreclose stall intent: ${String(err)}`);
        }
        for (const lotId of stall.lotIds) {
          const lot = this.ledger.lots.get(lotId);
          if (lot && lot.status === "ACTIVE") {
            lot.status = "FORECLOSED";
            lot.revision++;
            lot.updatedAt = Date.now();
            const composite = compositeRecoveries.get(lotId);
            if (composite) {
              this.ledger.recoveries.set(composite.recoveryId, { ...composite, opId: intent.opId });
              continue;
            }
            const recoveryId = this.generateRecoveryId();
            this.ledger.recoveries.set(recoveryId, {
              recoveryId,
              originStallId: lot.stallId,
              ownerAccountId: lot.sellerAccountId,
              opId: intent.opId,
              escrowSlotKey: lot.escrowSlotKey,
              itemPreview: lot.itemPreview,
              count: lot.count,
              reason: `STALL_FORECLOSED: ${reason}`,
              status: "PENDING",
              createdAt: Date.now()
            });
          }
        }
        stall.status = "DRAINING";
        stall.lotIds = [];
        stall.revision++;
        this.releaseDrainedStalls();
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit foreclose stall: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          stallId,
          ownerAccountId,
          lotsForeclosed: foreclosedCount,
          quarantinedItemCount: quarantinedCount,
          timestamp: intent.timestamp
        });
      });
    });
  }
  // ==========================================
  // SHOP LISTING APIS (LIST, REPRICE, DELIST, BUY)
  // ==========================================
  listLot(sellerAccountId, stallId, item2, priceCoins, count, pack) {
    return this.withFinancialScope(() => {
      const custodyStall = stallId;
      if (custodyStall) {
        const custody = this.stallCustodyBlocked(custodyStall, true);
        if (custody) return custody;
      }
      const blocked = this.checkReady(sellerAccountId);
      if (blocked) return blocked;
      if (!Number.isSafeInteger(priceCoins) || priceCoins < this.config.minPriceCoins || priceCoins > this.config.maxPriceCoins) {
        return fail(
          "INVALID_PRICE",
          `Listing price must be between ${this.config.minPriceCoins} and ${this.config.maxPriceCoins} coins`
        );
      }
      if (!Number.isSafeInteger(count) || count < 1) {
        return fail("INVALID_AMOUNT", "Listing count must be an integer >= 1");
      }
      const stock = pack?.kind === "LOT";
      if (stock && (!Number.isSafeInteger(pack.stockCopies) || pack.stockCopies < 1 || pack.stockCopies > 16 || pack.components.length !== 1)) return fail("INVALID_AMOUNT", "Stock must be one to sixteen complete purchases of one exact item");
      const selections = stock ? Array.from({ length: pack.stockCopies }, () => ({ item: item2, count })) : pack?.components ?? [{ item: item2, count }];
      if (pack && (this.catalogQualified?.() !== true || !Array.isArray(selections) || selections.length < 1 || selections.length > (stock ? 16 : 6))) return fail("READ_ONLY_MODE", "Pack custody is awaiting qualification");
      if (pack && (!stock && new Set(selections.map((c) => c.item)).size !== selections.length || selections.some((c) => !Number.isSafeInteger(c.count) || c.count < 1))) return fail("INVALID_AMOUNT", "Choose distinct actual component stacks and positive quantities");
      return this.locker.withLocks([`acc:${sellerAccountId}`, `stl:${stallId}`], () => {
        const seller = this.getOrCreateAccount(sellerAccountId, sellerAccountId);
        const stall = this.ledger.stalls.get(stallId);
        if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
        if (stall.ownerAccountId !== sellerAccountId) {
          return fail("STALL_NOT_OWNED", `Account '${sellerAccountId}' does not own stall '${stallId}'`);
        }
        if (stall.status === "DRAINING") return fail("STALL_NOT_OWNED", "Stall is closing; collect remaining goods at the teller");
        let activeLots = 0;
        for (const lotId2 of stall.lotIds) {
          const lot = this.ledger.lots.get(lotId2);
          if (lot && lot.status === "ACTIVE") activeLots++;
        }
        const stallListingLimit = Math.min(stall.tier ?? 5, this.config.maxLotsPerStall);
        if (activeLots >= stallListingLimit) {
          return fail("LOT_LIMIT_EXCEEDED", `Stall reached maximum capacity of ${stallListingLimit} lots`);
        }
        if (pack && !stock && (stall.tier ?? 5) !== 20) return fail("LOT_LIMIT_EXCEEDED", "Pack listings require twenty listing slots");
        for (const selection of selections) {
          const support = this.inventoryPort.isSupportedItem(selection.item);
          if (!support.supported) return fail("ITEM_TYPE_UNSUPPORTED", support.reason ?? "Item type is unsupported for economy listing");
        }
        const preview = { ...this.inventoryPort.createPreview(item2), ...stock ? { amount: count } : {} }, lotId = this.generateLotId(), escrowSlotKey = `esc_${stallId}_${lotId}`;
        const keys = selections.map((_, index) => index ? `${escrowSlotKey}_c${index + 1}` : escrowSlotKey);
        let catalog;
        if (pack) {
          if (!this.inventoryPort.describeExactItem) return fail("ITEM_TYPE_UNSUPPORTED", "Exact native component identity is unavailable");
          try {
            if (stock && !this.inventoryPort.hasItem(sellerAccountId, (it) => it === item2, count * selections.length)) throw Error("Total selected stock changed");
            catalog = { version: 1, kind: stock ? "LOT" : "PACK", name: pack.name, components: (stock ? selections.slice(0, 1) : selections).map((selection) => {
              const native = this.inventoryPort.describeExactItem(selection.item);
              if (selection.count > native.count || !this.inventoryPort.hasItem(sellerAccountId, (it) => it === selection.item, selection.count)) throw Error("Selected component stock changed");
              return { quantity: selection.count, nativeMaxStack: native.nativeMaxStack, identity: native.identity, preview: { ...this.inventoryPort.createPreview(selection.item), amount: selection.count } };
            }), stock: stock ? keys.map((key2, index) => ({ copyId: `${lotId}_stock${index + 1}`, escrowSlotKeys: [key2] })) : [{ copyId: lotId, escrowSlotKeys: keys }], offers: [] };
            validateListingCatalog(catalog, priceCoins);
            catalog = JSON.parse(JSON.stringify(catalog));
            if (utf8ByteLength2(JSON.stringify(catalog)) > 22e3) throw Error("Exact pack metadata exceeds the bounded listing record");
            const capacity = this.checkRecoveryCapacity(sellerAccountId, selections.length);
            if (capacity) return capacity;
          } catch (error) {
            return fail("INVALID_AMOUNT", String(error));
          }
          if (!stock) count = selections.reduce((sum, selection) => sum + selection.count, 0);
        }
        let intent;
        try {
          intent = this.createAndPersistIntent(
            "LIST",
            sellerAccountId,
            { stallId, lotId, escrowSlotKey, priceCoins, count, ...catalog ? { ...stock ? { stockComponent: { quantity: catalog.components[0].quantity, identity: catalog.components[0].identity, keys }, initialStockCopies: selections.length, sourceSelection: this.inventoryPort.selectionEvidence?.(item2) } : { packComponents: catalog.components.map((component, index) => ({ key: keys[index], quantity: component.quantity, identity: component.identity })) }, componentIndex: 0 } : {} },
            [sellerAccountId]
          );
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist list intent: ${String(err)}`);
        }
        const reserved = [], stored = [];
        try {
          for (const key2 of keys) {
            this.escrowPort.reserve(key2, stallId);
            reserved.push(key2);
          }
        } catch (error) {
          if (error instanceof EscrowCapacityError) {
            try {
              for (const key2 of reserved) this.escrowPort.release(key2);
            } catch (releaseError) {
              this.freezeGateway(`Reservation cleanup failed: ${String(releaseError)}`);
              this.quarantineOperation(intent, String(releaseError));
              try {
                this.commit();
              } catch {
              }
              return fail("READ_ONLY_MODE", "Pack storage reservation is held");
            }
            intent.status = "FAILED";
            intent.failureReason = error.message;
            try {
              this.commit();
            } catch (failure) {
              return fail("STORAGE_ERROR", String(failure));
            }
            return fail("ESCROW_ERROR", error.message);
          }
          this.quarantineOperation(intent, `Storage reservation failed: ${String(error)}`);
          try {
            this.commit();
          } catch {
          }
          return fail("ESCROW_ERROR", `Storage reservation failed; listing held: ${String(error)}`);
        }
        const recoverStored = () => {
          for (const index of stored) {
            const recoveryId = this.generateRecoveryId();
            this.ledger.recoveries.set(recoveryId, { recoveryId, originStallId: stallId, ownerAccountId: sellerAccountId, opId: intent.opId, escrowSlotKey: keys[index], itemPreview: catalog.components[stock ? 0 : index].preview, count: selections[index].count, reason: "PACK_LISTING_INCOMPLETE_REAL_STOCK", status: "PENDING", createdAt: Date.now() });
          }
        };
        for (const [index, selection] of selections.entries()) {
          if (pack) {
            intent.details.componentIndex = index;
            try {
              this.commit();
            } catch (error) {
              return fail("STORAGE_ERROR", `Component intent could not be persisted: ${String(error)}`);
            }
          }
          let removal;
          try {
            removal = this.inventoryPort.removeItem(sellerAccountId, (it) => it === selection.item, selection.count);
          } catch (error) {
            if (pack) recoverStored();
            this.freezeGateway(`removeItem threw unexpectedly during listLot: ${String(error)}`);
            this.quarantineOperation(intent, `Item removal threw unexpectedly: ${String(error)}`);
            try {
              this.commit();
            } catch {
            }
            return fail("READ_ONLY_MODE", "Item removal is held for investigation");
          }
          if (!removal.success || !removal.item) {
            if (pack) recoverStored();
            try {
              for (const key2 of reserved.slice(index)) this.escrowPort.release(key2);
            } catch (error) {
              this.freezeGateway(`Reservation release failed: ${String(error)}`);
            }
            intent.status = "FAILED";
            intent.failureReason = removal.errorReason ?? "Failed to remove item from seller inventory";
            try {
              this.commit();
            } catch {
            }
            return fail("INSUFFICIENT_ITEMS", removal.errorReason ?? "Listing incomplete; original stored components are available in recovery");
          }
          try {
            this.escrowPort.deposit(keys[index], removal.item);
            if (catalog) {
              const actual = this.inventoryPort.describeExactItem(removal.item);
              if (actual.identity !== catalog.components[stock ? 0 : index].identity || actual.count !== selection.count) throw Error("Removed component identity or quantity differs from the confirmed pack");
            }
            stored.push(index);
          } catch (error) {
            if (pack) recoverStored();
            this.freezeGateway(`escrow deposit threw unexpectedly during listLot: ${String(error)}`);
            this.quarantineOperation(intent, `Escrow deposit threw unexpectedly: ${String(error)}`);
            try {
              this.commit();
            } catch {
            }
            return fail("READ_ONLY_MODE", "Escrow deposit is held for investigation");
          }
        }
        const lotRecord = {
          ...catalog ? { catalog } : {},
          lotId,
          stallId,
          sellerAccountId,
          priceCoins,
          count,
          escrowSlotKey,
          itemPreview: preview,
          revision: 1,
          status: "ACTIVE",
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        this.ledger.lots.set(lotId, lotRecord);
        stall.lotIds.push(lotId);
        stall.updatedAt = Date.now();
        let milestonePending = false;
        if (!seller.hasListedBefore) {
          seller.hasListedBefore = true;
          seller.firstListingMilestonePending = true;
          milestonePending = true;
          seller.revision++;
          seller.updatedAt = Date.now();
        }
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit list lot: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          stallId,
          lotId,
          sellerAccountId,
          priceCoins,
          count,
          escrowSlotKey,
          itemPreview: preview,
          firstListingMilestonePending: milestonePending,
          timestamp: intent.timestamp
        });
      });
    });
  }
  /** One logical capacity slot, at most16 independently owned complete purchases. */
  listStock(sellerAccountId, stallId, item2, unitsPerPurchase, priceCoins, totalUnits, name) {
    if (!Number.isSafeInteger(unitsPerPurchase) || unitsPerPurchase < 1 || !Number.isSafeInteger(totalUnits) || totalUnits < unitsPerPurchase || totalUnits % unitsPerPurchase !== 0) return fail("INVALID_AMOUNT", "Stock must be a whole multiple of the units per purchase; remainders stay in inventory");
    return this.listLot(sellerAccountId, stallId, item2, priceCoins, unitsPerPurchase, { name, components: [{ item: item2, count: unitsPerPurchase }], kind: "LOT", stockCopies: totalUnits / unitsPerPurchase });
  }
  listPack(sellerAccountId, stallId, name, components, priceCoins) {
    if (!components.length) return fail("INVALID_AMOUNT", "Choose one to six real pack components");
    return this.listLot(sellerAccountId, stallId, components[0].item, priceCoins, components[0].count, { name, components });
  }
  quoteLot(lotId, copies = 1) {
    const lot = this.ledger.lots.get(lotId);
    if (!lot) return fail("LOT_NOT_FOUND", "Listing not found");
    try {
      return ok(quoteListing(lot, copies, lot.catalog));
    } catch (error) {
      return fail("LOT_NOT_ACTIVE", String(error));
    }
  }
  repriceLot(sellerAccountId, lotId, newPriceCoins, expectedRevision) {
    return this.withFinancialScope(() => {
      const custodyStall = this.ledger.lots.get(lotId)?.stallId;
      if (custodyStall) {
        const custody = this.stallCustodyBlocked(custodyStall);
        if (custody) return custody;
      }
      const blocked = this.checkReady(sellerAccountId);
      if (blocked) return blocked;
      if (!Number.isSafeInteger(newPriceCoins) || newPriceCoins < this.config.minPriceCoins || newPriceCoins > this.config.maxPriceCoins) {
        return fail(
          "INVALID_PRICE",
          `New price must be between ${this.config.minPriceCoins} and ${this.config.maxPriceCoins} coins`
        );
      }
      return this.locker.withLocks([`acc:${sellerAccountId}`, `lot:${lotId}`], () => {
        const lot = this.ledger.lots.get(lotId);
        if (!lot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
        if (lot.sellerAccountId !== sellerAccountId) {
          return fail("LOT_NOT_OWNED", `Account '${sellerAccountId}' does not own lot '${lotId}'`);
        }
        if (lot.status !== "ACTIVE") {
          return fail("LOT_NOT_ACTIVE", `Lot '${lotId}' is not active`);
        }
        if (expectedRevision !== void 0 && lot.revision !== expectedRevision) {
          return fail("STALE_REVISION", `Stale revision: expected ${expectedRevision}, actual is ${lot.revision}`);
        }
        let intent;
        try {
          intent = this.createAndPersistIntent("REPRICE", sellerAccountId, { lotId, newPriceCoins }, [sellerAccountId]);
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist reprice intent: ${String(err)}`);
        }
        if (lot.catalog) lot.catalog.offers = [];
        lot.priceCoins = newPriceCoins;
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit reprice: ${String(err)}`);
        }
        return ok(lot);
      });
    });
  }
  delistLot(sellerAccountId, lotId, expectedRevision) {
    return this.withFinancialScope(() => {
      const custodyStall = this.ledger.lots.get(lotId)?.stallId;
      if (custodyStall) {
        const custody = this.stallCustodyBlocked(custodyStall);
        if (custody) return custody;
      }
      const blocked = this.checkReady(sellerAccountId);
      if (blocked) return blocked;
      const preliminary = this.ledger.lots.get(lotId);
      if (!preliminary) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
      if (preliminary.catalog) return this.locker.withLocks([`acc:${sellerAccountId}`, `stl:${preliminary.stallId}`, `lot:${lotId}`, ...preliminary.catalog.stock.flatMap((copy) => copy.escrowSlotKeys.map((key2) => `esc:${key2}`))], () => {
        const lot = this.ledger.lots.get(lotId);
        if (!lot || lot.sellerAccountId !== sellerAccountId) return fail("LOT_NOT_OWNED", "Choose one of your listings");
        if (lot.status !== "ACTIVE" || expectedRevision !== void 0 && lot.revision !== expectedRevision) return fail("STALE_REVISION", "Listing changed");
        const capacity = this.checkRecoveryCapacity(sellerAccountId, 1);
        if (capacity) return capacity;
        let intent;
        try {
          intent = this.createAndPersistIntent("DELIST", sellerAccountId, { lotId, composite: true }, [sellerAccountId]);
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        let recovery;
        try {
          recovery = this.prepareCatalogRecovery(lot, sellerAccountId, intent.opId, "COMPOSITE_DELISTED");
          this.ledger.recoveries.set(recovery.recoveryId, recovery);
        } catch (error) {
          intent.status = "FAILED";
          intent.failureReason = String(error);
          try {
            this.commit();
          } catch {
          }
          return fail("QUARANTINE_ERROR", String(error));
        }
        lot.status = "DELISTED";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (error) {
          return fail("STORAGE_ERROR", String(error));
        }
        return ok({ opId: intent.opId, stallId: lot.stallId, lotId, sellerAccountId, returnedCount: 0, recoveryId: recovery.recoveryId, queuedCount: recovery.count, timestamp: intent.timestamp });
      });
      return this.locker.withLocks([`acc:${sellerAccountId}`, `lot:${lotId}`, `stl:${preliminary.stallId}`, `esc:${preliminary.escrowSlotKey}`], () => {
        const lot = this.ledger.lots.get(lotId);
        if (!lot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
        if (lot.sellerAccountId !== sellerAccountId) {
          return fail("LOT_NOT_OWNED", `Account '${sellerAccountId}' does not own lot '${lotId}'`);
        }
        if (lot.status !== "ACTIVE") {
          return fail("LOT_NOT_ACTIVE", `Lot '${lotId}' is not active`);
        }
        if (expectedRevision !== void 0 && lot.revision !== expectedRevision) {
          return fail("STALE_REVISION", `Stale revision: expected ${expectedRevision}, actual ${lot.revision}`);
        }
        const escrowItem = this.escrowPort.peek(lot.escrowSlotKey);
        if (!escrowItem) {
          return fail("ESCROW_ERROR", `Missing escrow item at slot '${lot.escrowSlotKey}'`);
        }
        const capacity = this.inventoryPort.getAvailableCapacity(sellerAccountId, escrowItem, lot.count);
        if (capacity < lot.count) {
          return fail("INSUFFICIENT_ITEM_SPACE", "Seller inventory has insufficient space to receive delisted item");
        }
        const capErr = this.checkRecoveryCapacity(sellerAccountId, 1);
        if (capErr) return capErr;
        let intent;
        try {
          intent = this.createAndPersistIntent("DELIST", sellerAccountId, { lotId, count: lot.count }, [sellerAccountId]);
        } catch (err) {
          if (err instanceof EconomyError) {
            return fail(err.code, err.message, err.context);
          }
          return fail("STORAGE_ERROR", `Failed to persist delist intent: ${String(err)}`);
        }
        let item2;
        try {
          item2 = this.escrowPort.withdraw(lot.escrowSlotKey);
        } catch (err) {
          this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
          try {
            this.commit(true);
          } catch (_) {
          }
          this.freezeGateway(`Escrow withdraw threw during delist: ${String(err)}`);
          return fail("READ_ONLY_MODE", `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
        }
        let addRes;
        let addException = void 0;
        try {
          addRes = this.inventoryPort.addItem(sellerAccountId, item2);
        } catch (err) {
          addException = err;
        }
        if (addException !== void 0) {
          const recoveryId = this.generateRecoveryId();
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: "",
            // no physical recovery item in escrow
            itemPreview: lot.itemPreview,
            count: lot.count,
            reason: `DELIST_DELIVERY_AMBIGUITY: ${String(addException)}`,
            status: "BLOCKED",
            createdAt: Date.now()
          });
          lot.status = "DELISTED";
          lot.revision++;
          lot.updatedAt = Date.now();
          intent.status = "QUARANTINED";
          intent.failureReason = "Delist delivery ambiguous; incident blocked pending investigation";
          try {
            this.commit();
          } catch (err) {
            return fail("STORAGE_ERROR", `Storage failure during delist quarantine commit: ${String(err)}`);
          }
          return fail(
            "QUARANTINE_ERROR",
            `Delist delivery failed ambiguously; incident quarantined under recoveryId '${recoveryId}'`,
            { recoveryId }
          );
        }
        const remainderVal = this.validateDelivery(addRes, lot.count);
        if (!remainderVal.valid || remainderVal.remainderCount > 0) {
          const recoveryId = this.generateRecoveryId();
          const recSlotKey = lot.escrowSlotKey;
          if (remainderVal.valid && remainderVal.remainderItem !== void 0 && remainderVal.remainderCount > 0) {
            try {
              this.escrowPort.deposit(recSlotKey, remainderVal.remainderItem);
            } catch (err) {
              this.freezeGateway(`Escrow deposit threw during delist remainder: ${String(err)}`);
              this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
              try {
                this.commit();
              } catch (_) {
              }
              return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
            }
            this.ledger.recoveries.set(recoveryId, {
              recoveryId,
              originStallId: lot.stallId,
              ownerAccountId: sellerAccountId,
              opId: intent.opId,
              escrowSlotKey: recSlotKey,
              itemPreview: lot.itemPreview,
              count: remainderVal.remainderCount,
              reason: "DELIST_PARTIAL_DELIVERY_REMAINDER",
              status: "PENDING",
              createdAt: Date.now()
            });
          } else {
            this.ledger.recoveries.set(recoveryId, {
              recoveryId,
              originStallId: lot.stallId,
              ownerAccountId: sellerAccountId,
              opId: intent.opId,
              escrowSlotKey: "",
              itemPreview: lot.itemPreview,
              count: remainderVal.remainderCount,
              reason: `DELIST_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? "Contradictory or absent remainder"}`,
              status: "BLOCKED",
              createdAt: Date.now()
            });
          }
          lot.status = "DELISTED";
          lot.revision++;
          lot.updatedAt = Date.now();
          intent.status = remainderVal.valid ? "COMMITTED" : "QUARANTINED";
          try {
            this.commit();
          } catch (err) {
            return fail("STORAGE_ERROR", `Storage failure during delist partial commit: ${String(err)}`);
          }
          return fail(
            "QUARANTINE_ERROR",
            `Delist partially delivered (${remainderVal.deliveredCount} delivered, ${remainderVal.remainderCount} in recovery)`,
            { recoveryId, deliveredCount: remainderVal.deliveredCount, remainderCount: remainderVal.remainderCount }
          );
        }
        try {
          this.escrowPort.release(lot.escrowSlotKey);
        } catch (error) {
          this.quarantineOperation(intent, `Release failed: ${String(error)}`);
          this.freezeGateway("Escrow release failed");
          try {
            this.commit(true);
          } catch (_) {
          }
          return fail("READ_ONLY_MODE", "Delivery recorded for investigation; storage release failed");
        }
        lot.status = "DELISTED";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during delist commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          stallId: lot.stallId,
          lotId,
          sellerAccountId,
          returnedCount: lot.count,
          timestamp: intent.timestamp
        });
      });
    });
  }
  claimNextSaleAnnouncement() {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady();
      if (blocked) return blocked;
      return this.locker.withLocks(["global:sale-announcements"], () => {
        const op = this.ledger.operations.find((record) => record.type === "BUY" && record.details.saleCompleted === true && record.details.saleAnnouncementClaimed !== true);
        if (!op) return ok(null);
        const receipt = op.details.saleReceipt;
        if (!receipt || receipt.saleId !== op.opId) return fail("CORRUPTED_DATA", "Completed sale receipt missing; announcement held");
        const announcement = {
          opId: op.opId,
          buyerDisplayName: receipt.buyerDisplayName,
          sellerDisplayName: String(op.details.sellerDisplayName ?? "Seller"),
          itemDisplayName: receipt.itemDisplayName,
          count: receipt.bundleCount,
          priceCoins: receipt.grossCoins
        };
        op.details.saleAnnouncementClaimed = true;
        try {
          this.commit();
        } catch (error) {
          return fail("STORAGE_ERROR", `Announcement claim not proven saved: ${String(error)}`);
        }
        return ok(announcement);
      });
    });
  }
  captureSaleNotice(accountId) {
    const account = this.ledger.accounts.get(accountId);
    if (!account) return null;
    const fields = validatedSalesFields(account);
    if (!fields.unreadSaleCount) return null;
    const snapshot = Object.freeze({
      throughSequence: fields.salesCompletionSequence,
      count: fields.unreadSaleCount,
      grossCoins: fields.unreadSaleGrossCoins,
      taxCoins: fields.unreadSaleTaxCoins,
      netCoins: fields.unreadSaleNetCoins,
      ...fields.unreadSaleRebateCoins ? { charterRebateCoins: fields.unreadSaleRebateCoins } : {}
    });
    this.saleNoticeSnapshots.set(snapshot, { accountId, acknowledgedSequence: fields.salesAcknowledgedSequence });
    return snapshot;
  }
  acknowledgeSaleNotice(accountId, snapshot) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      const evidence = this.saleNoticeSnapshots.get(snapshot);
      if (!evidence || evidence.accountId !== accountId) return fail("STALE_REVISION", "Sale notice snapshot is not an authenticated captured range");
      return this.locker.withLocks([`acc:${accountId}`], () => {
        const account = this.ledger.accounts.get(accountId);
        if (!account) return fail("ACCOUNT_NOT_FOUND", "Sale notice account missing");
        const fields = validatedSalesFields(account);
        if (fields.salesAcknowledgedSequence !== evidence.acknowledgedSequence || snapshot.throughSequence > fields.salesCompletionSequence) {
          return fail("STALE_REVISION", "This sale notice was already superseded");
        }
        account.salesAcknowledgedSequence = snapshot.throughSequence;
        account.unreadSaleCount = fields.unreadSaleCount - snapshot.count;
        account.unreadSaleGrossCoins = fields.unreadSaleGrossCoins - snapshot.grossCoins;
        account.unreadSaleTaxCoins = fields.unreadSaleTaxCoins - snapshot.taxCoins;
        account.unreadSaleNetCoins = fields.unreadSaleNetCoins - snapshot.netCoins;
        account.unreadSaleRebateCoins = fields.unreadSaleRebateCoins - (snapshot.charterRebateCoins ?? 0);
        account.revision++;
        account.updatedAt = Date.now();
        try {
          validatedSalesFields(account);
          this.commit();
        } catch (error) {
          return fail("STORAGE_ERROR", `Sale notice acknowledgement held: ${String(error)}`);
        }
        this.saleNoticeSnapshots.delete(snapshot);
        return ok(void 0);
      });
    });
  }
  completeDeliveredSale(operation) {
    if (operation.type !== "BUY") throw new Error("Not a market purchase");
    if (operation.details.saleCompleted === true) return;
    const details = operation.details;
    const hold = this.ledger.publicHolds.get(`sale:${operation.opId}`);
    const sellerId = details.sellerAccountId;
    const gross = details.priceCoins;
    if (typeof sellerId !== "string" || typeof gross !== "number" || !Number.isSafeInteger(gross) || gross < 1 || !hold || hold.kind !== "SALE_ESCROW" || hold.operationId !== operation.opId || hold.status !== "HELD" || hold.ownerAccountId !== operation.initiatorAccountId || hold.coins !== gross || this.ledger.monetary.publicHeldCoins < gross) {
      throw new Error("Sale escrow evidence does not match the delivered purchase");
    }
    const seller = this.ledger.accounts.get(sellerId);
    if (!seller) throw new Error("Sale seller missing");
    const completedAt = this.financialNow(), carry = seller.marketTaxRemainder ?? 0;
    const tax = sellerTaxExempt(this.ledger, sellerId, completedAt) ? { taxCoins: 0, nextCarry: carry, netSellerCoins: gross } : calculateSalesTax(gross, carry, this.ledger.monetary.lotteryPotCoins);
    const rebate = planCharterRebate(this.ledger, sellerId, tax.taxCoins, completedAt);
    if (checkedCoinSum([seller.coins, seller.pendingCoins, tax.netSellerCoins, rebate.coins], "seller headroom") > this.config.maxBalanceCoins) {
      throw new Error("Seller earnings exceed balance cap; sale entitlement remains held");
    }
    const next = {
      ...seller,
      pendingCoins: checkedCoinSum([seller.pendingCoins, tax.netSellerCoins, rebate.coins], "seller pending"),
      lifetimeSalesCoins: checkedCoinSum([seller.lifetimeSalesCoins, gross], "lifetime gross"),
      marketTaxRemainder: tax.nextCarry,
      revision: checkedCoinSum([seller.revision, 1], "seller revision"),
      updatedAt: Date.now()
    };
    const receipt = appendCompletedSale(next, {
      saleId: operation.opId,
      buyerDisplayName: String(details.buyerDisplayName ?? operation.initiatorAccountId),
      itemDisplayName: String(details.itemDisplayName ?? "Market item"),
      bundleCount: Number(details.displayCount ?? details.count),
      grossCoins: gross,
      taxCoins: tax.taxCoins,
      netCoins: tax.netSellerCoins,
      timestamp: completedAt,
      ...rebate.coins ? { charterRebateCoins: rebate.coins } : {}
    });
    const lot = typeof details.lotId === "string" ? this.ledger.lots.get(details.lotId) : void 0;
    if (lot) {
      const restocked = typeof details.restockedCopies === "number" && details.restockedCopies > 0;
      lot.deliveredRestockSales = checkedCoinSum([lot.deliveredRestockSales ?? 0, restocked ? 1 : 0], "delivered restock sales");
      if (restocked || !lot.catalog && lot.lotId.startsWith("restock_")) next.hasSoldRestockedStock = true;
      details.lotSaleRecorded = true;
    }
    Object.assign(seller, next);
    this.ledger.publicHolds.delete(hold.holdId);
    this.ledger.monetary.publicHeldCoins -= gross;
    routeCollectedFee(this.ledger, tax.taxCoins, completedAt, "marketTax");
    applyCharterRebate(this.ledger, rebate);
    details.saleCompleted = true;
    details.saleReceipt = receipt;
    if (rebate.coins) details.charterRebateCoins = rebate.coins;
  }
  catalogForLegacy(lot) {
    const item2 = this.escrowPort.peek(lot.escrowSlotKey), actual = item2 && this.inventoryPort.describeExactItem?.(item2);
    if (!item2 || !actual || actual.count !== lot.count || this.escrowPort.owns?.(lot.escrowSlotKey, lot.stallId) !== true) throw Error("The original native listing slot is missing, changed or unowned");
    const name = Array.from((lot.itemPreview.nameTag || lot.itemPreview.typeId).replace(/§./g, "").replace(/[\x00-\x1f\x7f]/g, " ").trim()).slice(0, 48).join("") || "Market item";
    const catalog = { version: 1, kind: "LOT", name, components: [{ quantity: lot.count, nativeMaxStack: actual.nativeMaxStack, identity: actual.identity, preview: { ...lot.itemPreview, amount: lot.count } }], stock: [{ copyId: lot.lotId, escrowSlotKeys: [lot.escrowSlotKey] }], offers: [] };
    validateListingCatalog(catalog, lot.priceCoins);
    return JSON.parse(JSON.stringify(catalog));
  }
  /** Funding, stock ownership and one existing recovery record publish in the
   * same final financial root BEFORE any native delivery starts. */
  beginCatalogCheckout(buyerAccountId, lotId, options) {
    if (!this.storageManager.isCowEnabled()) return fail("READ_ONLY_MODE", "Qualified checkout requires the existing financial root");
    const prelim = this.ledger.lots.get(lotId);
    if (!prelim) return fail("LOT_NOT_FOUND", "Listing not found");
    const blocked = this.checkReady([buyerAccountId, prelim.sellerAccountId]);
    if (blocked) return blocked;
    const keys = prelim.catalog?.stock.flatMap((copy) => copy.escrowSlotKeys) ?? [prelim.escrowSlotKey];
    return this.locker.withLocks([`acc:${buyerAccountId}`, `acc:${prelim.sellerAccountId}`, `stl:${prelim.stallId}`, `lot:${lotId}`, ...keys.map((key2) => `esc:${key2}`)], () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot || lot.status !== "ACTIVE") return fail("LOT_NOT_ACTIVE", "Listing is no longer active");
      if (buyerAccountId === lot.sellerAccountId) return fail("CANNOT_BUY_OWN_LOT", "Sellers cannot buy their own listing");
      if (options?.expectedRevision !== void 0 && lot.revision !== options.expectedRevision) return fail("STALE_REVISION", "Listing changed; review its current contents");
      if (options?.expectedPrice !== void 0 && lot.priceCoins !== options.expectedPrice) return fail("STALE_PRICE", "Base price changed");
      const stall = this.ledger.stalls.get(lot.stallId);
      if (!stall || stall.status !== "ACTIVE" || stall.ownerAccountId !== lot.sellerAccountId) return fail("STALL_NOT_OWNED", "This shop is no longer trading");
      let catalog, quote, recovery;
      try {
        catalog = lot.catalog ? JSON.parse(JSON.stringify(lot.catalog)) : this.catalogForLegacy(lot);
        quote = quoteListing(lot, options?.copies ?? 1, catalog);
        if (options?.expectedTotal !== void 0 && quote.priceCoins !== options.expectedTotal) return fail("STALE_PRICE", "Listing total changed; confirm the base price");
        if ((catalog.kind === "PACK" || catalog.components.length > 1) && (stall.tier ?? 5) !== 20) return fail("LOT_LIMIT_EXCEEDED", "This listing no longer has its required entitlement");
        catalog.offers = [];
        const selected = { ...catalog, stock: quote.stock };
        recovery = this.prepareCatalogRecovery({ ...lot, catalog: selected }, buyerAccountId, "pending-operation", "PURCHASE_COMPONENTS");
        if (recovery.cargo.pieces.some((piece) => piece.phase !== "PENDING")) return fail("ESCROW_ERROR", "A complete exact component set is unavailable");
        const items = recovery.cargo.pieces.map((piece) => {
          if (this.escrowPort.owns?.(piece.escrowSlotKey, lot.stallId) !== true) throw Error("Stock belongs to another storage domain");
          const item2 = this.escrowPort.peek(piece.escrowSlotKey);
          if (!item2) throw Error("Stock is unavailable");
          return item2;
        });
        if (this.inventoryPort.canReceiveItems?.(buyerAccountId, items) !== true) return fail("INSUFFICIENT_ITEM_SPACE", "Make room for the whole purchase before paying");
      } catch (error) {
        return fail("ESCROW_ERROR", String(error));
      }
      const capacity = this.checkRecoveryCapacity(buyerAccountId, 1);
      if (capacity) return capacity;
      const buyer = this.getOrCreateAccount(buyerAccountId, buyerAccountId), seller = this.getOrCreateAccount(lot.sellerAccountId, lot.sellerAccountId);
      if (buyer.coins < quote.priceCoins) return fail("INSUFFICIENT_FUNDS", `Purchase needs ${quote.priceCoins} coins; available balance is ${buyer.coins}`);
      if (totalWealth(seller) + quote.priceCoins > this.config.maxBalanceCoins || !Number.isSafeInteger(seller.lifetimeSalesCoins + quote.priceCoins)) return fail("BALANCE_OVERFLOW", "Seller earnings would exceed their balance limit");
      let intent;
      const count = quote.components.reduce((sum, component) => sum + component.quantity, 0);
      try {
        intent = this.createAndPersistIntent("BUY", buyerAccountId, { stallId: lot.stallId, lotId, sellerAccountId: lot.sellerAccountId, priceCoins: quote.priceCoins, count, copies: quote.copies, restockedCopies: quote.stock.filter((copy) => copy.copyId.startsWith("restock_")).length, displayCount: catalog.kind === "PACK" || catalog.components.length > 1 ? quote.copies : count, recoveryId: recovery.recoveryId, buyerDisplayName: buyer.displayName, sellerDisplayName: seller.displayName, itemDisplayName: catalog.name }, [buyerAccountId, lot.sellerAccountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      buyer.coins -= quote.priceCoins;
      buyer.revision++;
      buyer.updatedAt = Date.now();
      this.ledger.publicHolds.set(`sale:${intent.opId}`, { holdId: `sale:${intent.opId}`, kind: "SALE_ESCROW", operationId: intent.opId, ownerAccountId: buyerAccountId, coins: quote.priceCoins, status: "HELD", revision: 1, createdAt: intent.timestamp });
      this.ledger.monetary.publicHeldCoins += quote.priceCoins;
      this.ledger.recoveries.set(recovery.recoveryId, { ...recovery, opId: intent.opId });
      catalog.stock = catalog.stock.slice(quote.copies);
      this.ledger.lots.set(lotId, { ...lot, catalog, escrowSlotKey: catalog.stock[0]?.escrowSlotKeys[0] ?? lot.escrowSlotKey, status: catalog.stock.length ? "ACTIVE" : "SOLD", revision: lot.revision + 1, updatedAt: Date.now() });
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      return ok({ opId: intent.opId, stallId: lot.stallId, lotId, buyerAccountId, sellerAccountId: lot.sellerAccountId, priceCoins: quote.priceCoins, count, copies: quote.copies, quarantined: false, deliveryPending: true, recoveryId: recovery.recoveryId, timestamp: intent.timestamp });
    });
  }
  isSaleCompleted(opId) {
    return this.ledger.operations.some((op) => op.opId === opId && op.type === "BUY" && op.details.saleCompleted === true);
  }
  buyLot(buyerAccountId, lotId, options) {
    return this.withFinancialScope(() => {
      const custodyStall = this.ledger.lots.get(lotId)?.stallId;
      if (custodyStall) {
        const custody = this.stallCustodyBlocked(custodyStall);
        if (custody) return custody;
      }
      const buyerBlocked = this.checkReady(buyerAccountId);
      if (buyerBlocked) return buyerBlocked;
      const prelimLot = this.ledger.lots.get(lotId);
      if (!prelimLot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
      if (this.catalogQualified?.() === true) return this.beginCatalogCheckout(buyerAccountId, lotId, options);
      if (prelimLot.catalog || options?.copies !== void 0 && options.copies !== 1) return fail("READ_ONLY_MODE", "Composite checkout is awaiting qualification");
      const sellerBlocked = this.checkReady(prelimLot.sellerAccountId);
      if (sellerBlocked) return sellerBlocked;
      const lockKeys = [
        `acc:${buyerAccountId}`,
        `acc:${prelimLot.sellerAccountId}`,
        `lot:${lotId}`,
        `stl:${prelimLot.stallId}`,
        `esc:${prelimLot.escrowSlotKey}`
      ];
      return this.locker.withLocks(lockKeys, () => {
        const lot = this.ledger.lots.get(lotId);
        if (!lot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
        if (lot.status !== "ACTIVE") {
          return fail("LOT_NOT_ACTIVE", `Lot '${lotId}' is no longer active (status: ${lot.status})`);
        }
        if (options?.expectedRevision !== void 0 && lot.revision !== options.expectedRevision) {
          return fail("STALE_REVISION", `Stale lot revision: expected ${options.expectedRevision}, actual ${lot.revision}`);
        }
        if (options?.expectedPrice !== void 0 && lot.priceCoins !== options.expectedPrice) {
          return fail("STALE_PRICE", `Stale lot price: expected ${options.expectedPrice}, actual ${lot.priceCoins}`);
        }
        if (buyerAccountId === lot.sellerAccountId) {
          return fail("CANNOT_BUY_OWN_LOT", "Sellers cannot purchase their own lots");
        }
        const buyer = this.getOrCreateAccount(buyerAccountId, buyerAccountId);
        if (buyer.coins < lot.priceCoins) {
          return fail("INSUFFICIENT_FUNDS", `Buyer has ${buyer.coins} coins; lot requires ${lot.priceCoins} coins`);
        }
        const seller = this.getOrCreateAccount(lot.sellerAccountId, lot.sellerAccountId);
        if (totalWealth(seller) + lot.priceCoins > this.config.maxBalanceCoins) {
          return fail("BALANCE_OVERFLOW", "Seller account would exceed maximum balance cap");
        }
        if (!Number.isSafeInteger(seller.lifetimeSalesCoins + lot.priceCoins)) {
          return fail("BALANCE_OVERFLOW", "Lifetime sales counter exceeds exact integer capacity");
        }
        const escrowItem = this.escrowPort.peek(lot.escrowSlotKey);
        if (!escrowItem) {
          return fail("ESCROW_ERROR", `Missing escrow item for lot '${lotId}'`);
        }
        const capacity = this.inventoryPort.getAvailableCapacity(buyerAccountId, escrowItem, lot.count);
        if (capacity < lot.count) {
          return fail(
            "INSUFFICIENT_ITEM_SPACE",
            `Buyer inventory only has capacity for ${capacity} items; requires ${lot.count}`
          );
        }
        const capErr = this.checkRecoveryCapacity(buyerAccountId, 1);
        if (capErr) return capErr;
        let intent;
        try {
          intent = this.createAndPersistIntent(
            "BUY",
            buyerAccountId,
            {
              stallId: lot.stallId,
              lotId,
              sellerAccountId: lot.sellerAccountId,
              priceCoins: lot.priceCoins,
              count: lot.count,
              buyerDisplayName: buyer.displayName,
              sellerDisplayName: seller.displayName,
              itemDisplayName: (lot.itemPreview.nameTag || lot.itemPreview.typeId).slice(0, 160)
            },
            [buyerAccountId, lot.sellerAccountId]
          );
        } catch (err) {
          if (err instanceof EconomyError) {
            return fail(err.code, err.message, err.context);
          }
          return fail("STORAGE_ERROR", `Failed to persist buy intent: ${String(err)}`);
        }
        buyer.coins -= lot.priceCoins;
        buyer.revision++;
        buyer.updatedAt = Date.now();
        if (this.storageManager.isCowEnabled()) {
          this.ledger.publicHolds.set(`sale:${intent.opId}`, {
            holdId: `sale:${intent.opId}`,
            kind: "SALE_ESCROW",
            operationId: intent.opId,
            ownerAccountId: buyerAccountId,
            coins: lot.priceCoins,
            status: "HELD",
            revision: 1,
            createdAt: intent.timestamp
          });
          this.ledger.monetary.publicHeldCoins += lot.priceCoins;
        } else {
          seller.pendingCoins += lot.priceCoins;
          seller.lifetimeSalesCoins += lot.priceCoins;
          seller.revision++;
          seller.updatedAt = Date.now();
        }
        let item2;
        try {
          item2 = this.escrowPort.withdraw(lot.escrowSlotKey);
        } catch (err) {
          this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
          try {
            this.commit(true);
          } catch (_) {
          }
          this.freezeGateway(`Escrow withdraw threw during buy: ${String(err)}`);
          return fail("READ_ONLY_MODE", `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
        }
        let addRes;
        let addException = void 0;
        try {
          addRes = this.inventoryPort.addItem(buyerAccountId, item2);
        } catch (err) {
          addException = err;
        }
        let recoveryId;
        if (addException !== void 0) {
          recoveryId = this.generateRecoveryId();
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: buyerAccountId,
            opId: intent.opId,
            escrowSlotKey: "",
            // no physical recovery item in escrow
            itemPreview: lot.itemPreview,
            count: lot.count,
            reason: `BUY_DELIVERY_AMBIGUITY: ${String(addException)}`,
            status: "BLOCKED",
            createdAt: Date.now()
          });
          lot.status = "SOLD";
          lot.revision++;
          lot.updatedAt = Date.now();
          intent.status = "QUARANTINED";
          intent.failureReason = "Buyer item delivery ambiguous; incident blocked pending investigation";
          try {
            this.commit();
          } catch (err) {
            return fail("STORAGE_ERROR", `Storage failure during buy quarantine commit: ${String(err)}`);
          }
          return ok({
            opId: intent.opId,
            stallId: lot.stallId,
            lotId,
            buyerAccountId,
            sellerAccountId: lot.sellerAccountId,
            priceCoins: lot.priceCoins,
            count: lot.count,
            quarantined: true,
            recoveryId,
            timestamp: intent.timestamp
          });
        }
        const remainderVal = this.validateDelivery(addRes, lot.count);
        if (!remainderVal.valid || remainderVal.remainderCount > 0) {
          recoveryId = this.generateRecoveryId();
          const recSlotKey = lot.escrowSlotKey;
          if (remainderVal.valid && remainderVal.remainderItem !== void 0 && remainderVal.remainderCount > 0) {
            try {
              this.escrowPort.deposit(recSlotKey, remainderVal.remainderItem);
            } catch (err) {
              this.freezeGateway(`Escrow deposit threw during buy remainder: ${String(err)}`);
              this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
              try {
                this.commit();
              } catch (_) {
              }
              return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
            }
            this.ledger.recoveries.set(recoveryId, {
              recoveryId,
              originStallId: lot.stallId,
              ownerAccountId: buyerAccountId,
              opId: intent.opId,
              escrowSlotKey: recSlotKey,
              itemPreview: lot.itemPreview,
              count: remainderVal.remainderCount,
              reason: "BUY_PARTIAL_DELIVERY_REMAINDER",
              status: "PENDING",
              createdAt: Date.now()
            });
          } else {
            this.ledger.recoveries.set(recoveryId, {
              recoveryId,
              originStallId: lot.stallId,
              ownerAccountId: buyerAccountId,
              opId: intent.opId,
              escrowSlotKey: "",
              itemPreview: lot.itemPreview,
              count: remainderVal.remainderCount,
              reason: `BUY_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? "Contradictory or absent remainder"}`,
              status: "BLOCKED",
              createdAt: Date.now()
            });
          }
          lot.status = "SOLD";
          lot.revision++;
          lot.updatedAt = Date.now();
          intent.status = remainderVal.valid ? "COMMITTED" : "QUARANTINED";
          try {
            this.commit();
          } catch (err) {
            return fail("STORAGE_ERROR", `Storage failure during buy partial commit: ${String(err)}`);
          }
          return ok({
            opId: intent.opId,
            stallId: lot.stallId,
            lotId,
            buyerAccountId,
            sellerAccountId: lot.sellerAccountId,
            priceCoins: lot.priceCoins,
            count: lot.count,
            quarantined: true,
            recoveryId,
            timestamp: intent.timestamp
          });
        }
        try {
          this.escrowPort.release(lot.escrowSlotKey);
        } catch (error) {
          this.quarantineOperation(intent, `Release failed: ${String(error)}`);
          this.freezeGateway("Escrow release failed");
          try {
            this.commit(true);
          } catch (_) {
          }
          return fail("READ_ONLY_MODE", "Delivery recorded for investigation; storage release failed");
        }
        lot.status = "SOLD";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = "COMMITTED";
        if (this.storageManager.isCowEnabled()) {
          try {
            this.completeDeliveredSale(intent);
          } catch (error) {
            this.freezeGateway(`Sale settlement failed: ${String(error)}`);
            return fail("STORAGE_ERROR", "Delivered sale held for settlement review");
          }
        }
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during buy commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          stallId: lot.stallId,
          lotId,
          buyerAccountId,
          sellerAccountId: lot.sellerAccountId,
          priceCoins: lot.priceCoins,
          count: lot.count,
          quarantined: false,
          timestamp: intent.timestamp
        });
      });
    });
  }
  /** Existing recovery queue, one record per listing/purchase. Every physical
   * component keeps its own source address and state within that record. */
  prepareCatalogRecovery(lot, owner, opId, reason) {
    if (!lot.catalog) throw Error("Composite custody is missing");
    const cargo = cargoFromListing(lot.catalog);
    for (const piece of cargo.pieces) {
      try {
        const item2 = this.escrowPort.peek(piece.escrowSlotKey), actual = item2 && this.inventoryPort.describeExactItem?.(item2);
        if (!actual || actual.identity !== cargo.components[piece.component].identity || actual.count !== piece.count) piece.phase = "BLOCKED";
      } catch {
        piece.phase = "BLOCKED";
      }
    }
    const recoveryId = this.generateRecoveryId(), record = { recoveryId, originStallId: lot.stallId, ownerAccountId: owner, opId, escrowSlotKey: "", itemPreview: lot.itemPreview, count: cargoRemaining(cargo), reason, status: cargoClaimable(cargo) ? "PENDING" : "BLOCKED", createdAt: Date.now(), cargo };
    if (utf8ByteLength2(JSON.stringify(record)) > 27e3) throw Error("Composite recovery exceeds its bounded existing record");
    return record;
  }
  // ==========================================
  // RECOVERY & OWNER CLAIMS
  // ==========================================
  getRecoveryEntries(accountId) {
    const list = [];
    for (const rec of this.ledger.recoveries.values()) {
      if (rec.ownerAccountId === accountId) {
        list.push(rec);
      }
    }
    return list;
  }
  /** One native component per call permits the UI runner to yield between
   * durable steps. Confirmed components are never transferred a second time. */
  claimCargoRecovery(accountId, recoveryId) {
    const initial = this.ledger.recoveries.get(recoveryId);
    const sale = this.ledger.operations.find((op) => op.opId === initial.opId && op.type === "BUY");
    const keys = [`acc:${accountId}`, `rec:${recoveryId}`, ...initial.cargo.pieces.map((piece) => `esc:${piece.escrowSlotKey}`)];
    if (initial.originStallId) keys.push(`stl:${initial.originStallId}`);
    if (sale && typeof sale.details.sellerAccountId === "string") keys.push(`acc:${sale.details.sellerAccountId}`);
    return this.locker.withLocks(keys, () => {
      const rec = this.ledger.recoveries.get(recoveryId), cargo = rec?.cargo;
      if (!rec || !cargo || rec.ownerAccountId !== accountId) return fail("RECOVERY_NOT_FOUND", "Recovery belongs to another account");
      if (rec.status === "CLAIMED" || rec.status === "WRITTEN_OFF") return fail("RECOVERY_ALREADY_CLAIMED", "Recovery is already closed");
      const pending = cargo.pieces.filter((piece2) => piece2.phase === "PENDING"), piece = pending[0];
      if (!piece) return fail("QUARANTINE_ERROR", "Remaining components require native investigation");
      try {
        const items = pending.map((entry) => {
          const item2 = this.escrowPort.peek(entry.escrowSlotKey), actual = item2 && this.inventoryPort.describeExactItem?.(item2);
          if (!item2 || !actual || actual.identity !== cargo.components[entry.component].identity || actual.count !== entry.count - entry.delivered) throw Error("A recovery component changed or is unavailable");
          return item2;
        });
        if (this.inventoryPort.canReceiveItems?.(accountId, items) !== true) return fail("INSUFFICIENT_ITEM_SPACE", "Make room for all remaining complete components before collecting");
      } catch (error) {
        return fail("ESCROW_ERROR", String(error));
      }
      const requested = piece.count - piece.delivered;
      let intent, nativePlan;
      try {
        nativePlan = this.escrowPort.prepareNativeDelivery?.(piece.escrowSlotKey, accountId);
        if (nativePlan && (!nativePlan.manifest || utf8ByteLength2(nativePlan.manifest) > 12e3)) throw Error("Native delivery evidence is unavailable or too large");
      } catch (error) {
        return fail("ESCROW_ERROR", String(error));
      }
      try {
        intent = this.createAndPersistIntent("RECOVERY_CLAIM", accountId, { recoveryId, component: cargo.pieces.indexOf(piece), count: requested, ...nativePlan ? { nativeDeliveryManifest: nativePlan.manifest } : {} }, sale ? [accountId, String(sale.details.sellerAccountId)] : [accountId]);
        piece.phase = "INTENT";
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      const refresh = () => {
        rec.count = cargoRemaining(cargo);
        rec.status = rec.count === 0 ? "CLAIMED" : cargoClaimable(cargo) ? "PENDING" : "BLOCKED";
        if (rec.status === "CLAIMED") rec.claimedAt = Date.now();
      };
      let observed;
      if (nativePlan) {
        try {
          const result = nativePlan.execute(), valid = result.status !== "AMBIGUOUS" && Number.isSafeInteger(result.deliveredCount) && result.deliveredCount >= 0 && Number.isSafeInteger(result.remainderCount) && result.remainderCount >= 0 && result.deliveredCount + result.remainderCount === requested && (result.status === "DELIVERED" ? result.remainderCount === 0 : result.status === "NO_EFFECT" ? result.deliveredCount === 0 : result.status === "PARTIAL" && result.deliveredCount > 0 && result.remainderCount > 0);
          observed = { valid, deliveredCount: result.deliveredCount, remainderCount: result.remainderCount };
          if (!valid) throw Error("Native source and recipient observations are uncertain");
        } catch (error) {
          piece.phase = "BLOCKED";
          refresh();
          this.quarantineOperation(intent, `Native container transfer uncertain: ${String(error)}`);
          try {
            this.commit();
          } catch {
          }
          return fail("QUARANTINE_ERROR", "Native component transfer is held for investigation; its original physical custody will not be replayed");
        }
      } else {
        let item2;
        try {
          item2 = this.escrowPort.withdraw(piece.escrowSlotKey);
        } catch (error) {
          piece.phase = "BLOCKED";
          refresh();
          this.quarantineOperation(intent, `Composite withdrawal uncertain: ${String(error)}`);
          this.freezeGateway("Composite native custody needs investigation");
          try {
            this.commit(true);
          } catch {
          }
          return fail("READ_ONLY_MODE", "Component withdrawal is held for review");
        }
        let delivery, exception;
        try {
          delivery = this.inventoryPort.addItem(accountId, item2);
        } catch (error) {
          exception = error;
        }
        observed = this.validateDelivery(delivery, requested);
        if (exception !== void 0 || !observed.valid) {
          piece.phase = "BLOCKED";
          refresh();
          this.quarantineOperation(intent, `Composite delivery ambiguous: ${String(exception ?? observed.reason)}`);
          try {
            this.commit();
          } catch {
          }
          return fail("QUARANTINE_ERROR", "This component is held; confirmed earlier components will not be issued again");
        }
        if (observed.remainderCount) {
          try {
            const actual = this.inventoryPort.describeExactItem?.(observed.remainderItem);
            if (!actual || actual.identity !== cargo.components[piece.component].identity || actual.count !== observed.remainderCount) throw Error("Remainder identity differs from original stock");
            this.escrowPort.deposit(piece.escrowSlotKey, observed.remainderItem);
          } catch (error) {
            piece.phase = "BLOCKED";
            refresh();
            this.quarantineOperation(intent, `Composite remainder uncertain: ${String(error)}`);
            this.freezeGateway("Composite remainder requires investigation");
            try {
              this.commit(true);
            } catch {
            }
            return fail("READ_ONLY_MODE", "Actual remainder is held for review");
          }
        }
      }
      piece.delivered += observed.deliveredCount;
      piece.phase = observed.remainderCount ? "PENDING" : "CLAIMED";
      refresh();
      if (!observed.remainderCount) {
        try {
          this.escrowPort.release(piece.escrowSlotKey);
        } catch (error) {
          this.quarantineOperation(intent, `Composite empty reservation release failed: ${String(error)}`);
          this.freezeGateway("Composite storage cleanup requires investigation");
          try {
            this.commit(true);
          } catch {
          }
          return fail("READ_ONLY_MODE", "Delivery is recorded; storage cleanup is held");
        }
      }
      if (cargoRemaining(cargo) === 0 && this.storageManager.isCowEnabled() && sale && !Array.from(this.ledger.recoveries.values()).some((other) => other.opId === sale.opId && other.status !== "CLAIMED")) {
        try {
          this.completeDeliveredSale(sale);
        } catch (error) {
          this.quarantineOperation(intent, String(error));
          try {
            this.commit();
          } catch {
          }
          return fail("STORAGE_ERROR", "Delivered purchase awaits sale settlement");
        }
      }
      intent.status = "COMMITTED";
      this.releaseDrainedStalls();
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      return ok({ opId: intent.opId, recoveryId, accountId, count: observed.deliveredCount, timestamp: intent.timestamp, moreRemaining: cargoClaimable(cargo), blockedRemainder: cargo.pieces.some((entry) => entry.phase === "BLOCKED" || entry.phase === "INTENT") });
    });
  }
  claimRecoveryItem(accountId, recoveryId) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(accountId);
      if (blocked) return blocked;
      const preliminary = this.ledger.recoveries.get(recoveryId);
      if (!preliminary) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
      if (preliminary.cargo) return this.claimCargoRecovery(accountId, recoveryId);
      const lockKeys = [`acc:${accountId}`, `rec:${recoveryId}`, `esc:${preliminary.escrowSlotKey}`];
      if (preliminary.originStallId) lockKeys.push(`stl:${preliminary.originStallId}`);
      const saleOperation = this.ledger.operations.find((op) => op.opId === preliminary.opId && op.type === "BUY");
      if (saleOperation && typeof saleOperation.details.sellerAccountId === "string") lockKeys.push(`acc:${saleOperation.details.sellerAccountId}`);
      return this.locker.withLocks(lockKeys, () => {
        const rec = this.ledger.recoveries.get(recoveryId);
        if (!rec) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
        if (rec.ownerAccountId !== accountId) {
          return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' belongs to another account`);
        }
        if (rec.status === "BLOCKED") {
          return fail(
            "QUARANTINE_ERROR",
            `Recovery entry '${recoveryId}' is blocked for investigation and cannot be claimed automatically`
          );
        }
        if (rec.status !== "PENDING") {
          return fail("RECOVERY_ALREADY_CLAIMED", `Recovery entry '${recoveryId}' is already ${rec.status}`);
        }
        if (!rec.escrowSlotKey || !this.escrowPort.has(rec.escrowSlotKey)) {
          return fail("ESCROW_ERROR", `No untouched physical escrow item exists for recovery slot '${rec.escrowSlotKey}'`);
        }
        const escrowItem = this.escrowPort.peek(rec.escrowSlotKey);
        if (!escrowItem) {
          return fail("ESCROW_ERROR", `Missing item in escrow slot '${rec.escrowSlotKey}'`);
        }
        const capacity = this.inventoryPort.getAvailableCapacity(accountId, escrowItem, rec.count);
        if (capacity < rec.count) {
          return fail(
            "INSUFFICIENT_ITEM_SPACE",
            `Inventory capacity (${capacity}) is insufficient for ${rec.count} items`
          );
        }
        let intent;
        try {
          intent = this.createAndPersistIntent("RECOVERY_CLAIM", accountId, { recoveryId, count: rec.count }, [accountId]);
        } catch (err) {
          if (err instanceof EconomyError) {
            return fail(err.code, err.message, err.context);
          }
          return fail("STORAGE_ERROR", `Failed to persist recovery claim intent: ${String(err)}`);
        }
        let item2;
        try {
          item2 = this.escrowPort.withdraw(rec.escrowSlotKey);
        } catch (err) {
          this.freezeGateway(`Escrow withdraw threw during claim: ${String(err)}`);
          this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
          try {
            this.commit();
          } catch (_) {
          }
          return fail("READ_ONLY_MODE", `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
        }
        let addRes;
        let addException = void 0;
        try {
          addRes = this.inventoryPort.addItem(accountId, item2);
        } catch (err) {
          addException = err;
        }
        if (addException !== void 0) {
          rec.status = "BLOCKED";
          rec.escrowSlotKey = "";
          rec.reason = `CLAIM_DELIVERY_AMBIGUITY: ${String(addException)}`;
          intent.status = "QUARANTINED";
          intent.failureReason = "Recovery claim delivery ambiguous; entry blocked";
          try {
            this.commit();
          } catch (_) {
          }
          return fail("QUARANTINE_ERROR", "Delivery failed ambiguously during recovery claim; incident blocked");
        }
        const remainderVal = this.validateDelivery(addRes, rec.count);
        if (!remainderVal.valid || remainderVal.remainderCount > 0) {
          if (remainderVal.valid && remainderVal.remainderItem !== void 0 && remainderVal.remainderCount > 0) {
            try {
              this.escrowPort.deposit(rec.escrowSlotKey, remainderVal.remainderItem);
            } catch (err) {
              this.freezeGateway(`Escrow deposit threw during claim remainder: ${String(err)}`);
              this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
              try {
                this.commit();
              } catch (_) {
              }
              return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
            }
            rec.count = remainderVal.remainderCount;
            rec.status = "PENDING";
          } else {
            rec.count = remainderVal.remainderCount;
            rec.status = "BLOCKED";
            rec.escrowSlotKey = "";
            rec.reason = `CLAIM_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? "Contradictory or absent remainder"}`;
          }
          intent.status = remainderVal.valid ? "COMMITTED" : "QUARANTINED";
          try {
            this.commit();
          } catch (err) {
            return fail("STORAGE_ERROR", `Storage failure during partial claim commit: ${String(err)}`);
          }
          if (!remainderVal.valid) return fail("QUARANTINE_ERROR", "Recovery delivery evidence is contradictory or incomplete; incident blocked", { recoveryId });
          return ok({
            opId: intent.opId,
            recoveryId,
            accountId,
            count: remainderVal.deliveredCount,
            timestamp: intent.timestamp
          });
        }
        try {
          this.escrowPort.release(rec.escrowSlotKey);
        } catch (error) {
          this.quarantineOperation(intent, `Recovery release failed: ${String(error)}`);
          this.freezeGateway("Recovery release failed");
          try {
            this.commit(true);
          } catch (_) {
          }
          return fail("READ_ONLY_MODE", "Recovery requires investigation");
        }
        rec.status = "CLAIMED";
        if (this.storageManager.isCowEnabled() && saleOperation && !Array.from(this.ledger.recoveries.values()).some((other) => other.opId === saleOperation.opId && other.status !== "CLAIMED")) {
          try {
            this.completeDeliveredSale(saleOperation);
          } catch (error) {
            this.freezeGateway(`Recovered sale settlement failed: ${String(error)}`);
            return fail("STORAGE_ERROR", "Delivered recovery held for sale settlement review");
          }
        }
        rec.claimedAt = Date.now();
        this.releaseDrainedStalls();
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during claim commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          recoveryId,
          accountId,
          count: rec.count,
          timestamp: intent.timestamp
        });
      });
    });
  }
  reviewRecoveryIncident(adminId, recoveryId, action, reason, expectedSnapshot) {
    return this.withFinancialScope(() => {
      const recCheck = this.ledger.recoveries.get(recoveryId);
      if (!recCheck) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
      const blocked = this.checkReady(recCheck.ownerAccountId);
      if (blocked) return blocked;
      return this.locker.withLocks([`rec:${recoveryId}`], () => {
        const rec = this.ledger.recoveries.get(recoveryId);
        if (!rec) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
        if (rec.status !== "BLOCKED") {
          return fail("QUARANTINE_ERROR", `Recovery entry '${recoveryId}' is not blocked (status: ${rec.status})`);
        }
        if (expectedSnapshot !== void 0 && JSON.stringify(rec) !== expectedSnapshot) return fail("STALE_REVISION", "Recovery evidence changed during review");
        if (rec.cargo && (!reason || reason.trim().length < 16 || reason.trim().length > 512)) return fail("QUARANTINE_ERROR", "Document the original component investigation in 16 to 512 characters");
        if (action === "APPROVE" && rec.cargo) {
          try {
            for (const piece of rec.cargo.pieces) {
              if (piece.phase === "CLAIMED") continue;
              const item2 = this.escrowPort.peek(piece.escrowSlotKey), actual = item2 && this.inventoryPort.describeExactItem?.(item2);
              if (!actual || actual.identity !== rec.cargo.components[piece.component].identity || actual.count !== piece.count - piece.delivered || !rec.originStallId || this.escrowPort.owns?.(piece.escrowSlotKey, rec.originStallId) !== true) throw Error("Every remaining component must exist untouched in its original owned native slot");
            }
          } catch (error) {
            return fail("QUARANTINE_ERROR", `Cannot approve composite recovery: ${String(error)}`);
          }
        } else if (action === "APPROVE") {
          if (!rec.escrowSlotKey || !this.escrowPort.has(rec.escrowSlotKey)) {
            return fail(
              "QUARANTINE_ERROR",
              `Cannot approve recovery entry '${recoveryId}': absent proven untouched existing escrow item`
            );
          }
        }
        let intent;
        try {
          intent = this.createAndPersistIntent("ADMIN_TAKE", adminId, { recoveryId, action, ...reason ? { reason: reason.trim() } : {}, ...rec.cargo ? { componentKeys: rec.cargo.pieces.filter((piece) => piece.phase !== "CLAIMED").map((piece) => piece.escrowSlotKey) } : {} });
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist review intent: ${String(err)}`);
        }
        if (action === "APPROVE" && rec.cargo) {
          for (const piece of rec.cargo.pieces) if (piece.phase !== "CLAIMED") piece.phase = "PENDING";
        }
        rec.status = action === "APPROVE" ? "PENDING" : "WRITTEN_OFF";
        rec.reason = `${rec.reason} [REVIEWED: ${action} by ${adminId}${reason ? `: ${reason.trim()}` : ""}]`;
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit incident review: ${String(err)}`);
        }
        return ok(rec);
      });
    });
  }
  // ==========================================
  // BACKED ADMIN GIVE / TAKE
  // ==========================================
  adminGiveCoins(adminId, targetAccountId, amount, reason) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(targetAccountId);
      if (blocked) return blocked;
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
        return fail(
          "INVALID_AMOUNT",
          `Admin give amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
        );
      }
      return this.locker.withLocks([`acc:${targetAccountId}`, "global:reserve"], () => {
        const target = this.getOrCreateAccount(targetAccountId, targetAccountId);
        if (totalWealth(target) + amount > this.config.maxBalanceCoins) {
          return fail("BALANCE_OVERFLOW", `Target account would exceed balance cap of ${this.config.maxBalanceCoins}`);
        }
        const reserveIncrease = amount / this.config.diamondToCoinRate;
        let intent;
        try {
          intent = this.createAndPersistIntent(
            "ADMIN_GIVE",
            adminId,
            { targetAccountId, amount, reason, reserveIncrease },
            [targetAccountId]
          );
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist admin give intent: ${String(err)}`);
        }
        target.coins += amount;
        target.revision++;
        target.updatedAt = Date.now();
        this.ledger.reserveDiamonds += reserveIncrease;
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during admin give commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          targetAccountId,
          amountCoins: amount,
          reserveChangeDiamonds: reserveIncrease,
          newBalanceCoins: target.coins,
          newReserveDiamonds: this.ledger.reserveDiamonds,
          timestamp: intent.timestamp
        });
      });
    });
  }
  adminTakeCoins(adminId, targetAccountId, amount, reason) {
    return this.withFinancialScope(() => {
      const blocked = this.checkReady(targetAccountId);
      if (blocked) return blocked;
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
        return fail(
          "INVALID_AMOUNT",
          `Admin take amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
        );
      }
      return this.locker.withLocks([`acc:${targetAccountId}`, "global:reserve"], () => {
        const target = this.ledger.accounts.get(targetAccountId);
        if (!target) return fail("ACCOUNT_NOT_FOUND", `Account '${targetAccountId}' not found`);
        if (totalWealth(target) < amount) {
          return fail("INSUFFICIENT_FUNDS", `Target account has ${target.coins} coins; requires ${amount}`);
        }
        const reserveDecrease = amount / this.config.diamondToCoinRate;
        if (this.ledger.reserveDiamonds < reserveDecrease) {
          return fail("INSUFFICIENT_RESERVE", "Bank reserve has insufficient diamonds for backed deduction");
        }
        let intent;
        try {
          intent = this.createAndPersistIntent(
            "ADMIN_TAKE",
            adminId,
            { targetAccountId, amount, reason, reserveDecrease },
            [targetAccountId]
          );
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to persist admin take intent: ${String(err)}`);
        }
        const fromAvailable = Math.min(target.coins, amount);
        target.coins -= fromAvailable;
        target.pendingCoins -= amount - fromAvailable;
        target.revision++;
        target.updatedAt = Date.now();
        this.ledger.reserveDiamonds -= reserveDecrease;
        intent.status = "COMMITTED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during admin take commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          targetAccountId,
          amountCoins: amount,
          reserveChangeDiamonds: -reserveDecrease,
          newBalanceCoins: target.coins,
          newReserveDiamonds: this.ledger.reserveDiamonds,
          timestamp: intent.timestamp
        });
      });
    });
  }
  // ==========================================
  // RANKINGS & BROADCAST DATA
  // ==========================================
  getLeaderboard(limit = 100) {
    return this.ledger.getLeaderboard(limit);
  }
  getChatTopAccounts() {
    return this.ledger.getChatTopAccounts();
  }
  getHologramTopAccounts() {
    return this.ledger.getHologramTopAccounts();
  }
  // ==========================================
  // DIAGNOSTICS & AUDITING
  // ==========================================
  getDiagnostics() {
    const diag = this.ledger.getDiagnostics(this.shardBytesUsage);
    const extraWarnings = [...diag.warnings];
    if (this.frozen) {
      extraWarnings.push(`GATEWAY_FROZEN: ${this.freezeReason ?? "storage write failure"}`);
    }
    if (this.fencedOpIds.size > 0) {
      extraWarnings.push(`INTERRUPTED_OPERATIONS_FENCED: ${this.fencedOpIds.size} interrupted operation(s) fenced on startup`);
    }
    if (this.fencedAccounts.size > 0) {
      extraWarnings.push(`FENCED_ACCOUNTS: ${this.fencedAccounts.size} account(s) fenced pending explicit reconciliation`);
    }
    return {
      ...diag,
      healthy: !this.ledger.corrupted && !this.frozen && this.fencedOpIds.size === 0 && diag.invariantHolds,
      warnings: extraWarnings
    };
  }
  getAuditLog(limit = 50) {
    return this.ledger.operations.slice(-limit);
  }
  // ==========================================
  // INTERNAL HELPERS
  // ==========================================
  sanitizeDisplayName(name) {
    const trimmed = name.trim().replace(/§[0-9a-fk-or]/gi, "");
    const clean = trimmed.length > 0 ? trimmed : "Unknown";
    return clean.slice(0, this.config.maxDisplayNameLength);
  }
  generateOpId(type) {
    return `op_${type.toLowerCase()}_${Date.now()}_${++this.opSeq}`;
  }
  generateLotId() {
    return `lot_${Date.now()}_${++this.lotSeq}`;
  }
  generateRecoveryId() {
    return `rec_${Date.now()}_${++this.recSeq}`;
  }
};

// server-addons/economy/src/runtime/storage.ts
import { world } from "@minecraft/server";
var WorldStoragePort = class _WorldStoragePort {
  static PREFIX = "bedrock_econ:shard:";
  static INDEX_KEY = "bedrock_econ:shard_index";
  static INDEX_MODE_KEY = "bedrock_econ:storage_index_mode";
  static MAX_SHARD_BYTES = 3e4;
  static getUtf8Bytes(str) {
    let bytes = 0;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code <= 127) {
        bytes += 1;
      } else if (code <= 2047) {
        bytes += 2;
      } else if (code >= 55296 && code <= 56319) {
        const next = str.charCodeAt(i + 1);
        if (next >= 56320 && next <= 57343) {
          bytes += 4;
          i++;
        } else bytes += 3;
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }
  validateKey(key2) {
    if (typeof key2 !== "string" || key2.length === 0) {
      throw new Error("Storage key must be a non-empty string");
    }
    if (key2.includes("\0")) {
      throw new Error(`Storage key '${key2}' contains invalid characters`);
    }
  }
  getIndex() {
    const raw = world.getDynamicProperty(_WorldStoragePort.INDEX_KEY);
    if (raw === void 0 || raw === null) return [];
    if (typeof raw !== "string") {
      throw new Error(`Corrupted index property for ${_WorldStoragePort.INDEX_KEY}`);
    }
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error("Index JSON root is not an array");
      }
      if (parsed.some((k) => typeof k !== "string" || !k || k.includes("\0")) || new Set(parsed).size !== parsed.length) {
        throw new Error("Invalid or duplicate shard index keys");
      }
      return parsed;
    } catch (err) {
      throw new Error(`Corrupted shard index in world storage, failing closed: ${err}`);
    }
  }
  saveIndex(keys) {
    const serialized = JSON.stringify(keys);
    const bytes = _WorldStoragePort.getUtf8Bytes(serialized);
    if (bytes > _WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard index exceeds ${_WorldStoragePort.MAX_SHARD_BYTES} byte limit (${bytes} bytes)`);
    }
    world.setDynamicProperty(_WorldStoragePort.INDEX_KEY, serialized);
  }
  /** Bedrock already persists and enumerates property names. A single JSON
   * duplicate of all COW keys hits30KB long before the ledger itself is full.
   * Legacy indexes are validated before adopting native enumeration, not erased. */
  nativeIndexAvailable() {
    const mode = world.getDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY);
    if (mode !== void 0 && mode !== "native-v1") throw new Error("Unsupported storage index mode");
    const available = typeof world.getDynamicPropertyIds === "function";
    if (mode === "native-v1") {
      if (!available) throw new Error("Native storage enumeration is required for this world");
      return true;
    }
    this.getIndex();
    return available;
  }
  publishNativeIndexMode() {
    if (world.getDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY) === "native-v1") return;
    world.setDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY, "native-v1");
    if (world.getDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY) !== "native-v1") throw new Error("Storage index mode publication unverified");
  }
  nativeKeys() {
    const ids = world.getDynamicPropertyIds();
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !id || id.includes("\0")) || new Set(ids).size !== ids.length) throw new Error("Invalid native storage property enumeration");
    return ids.filter((id) => id.startsWith(_WorldStoragePort.PREFIX)).map((id) => {
      const key2 = id.slice(_WorldStoragePort.PREFIX.length);
      this.validateKey(key2);
      return key2;
    });
  }
  loadShard(key2) {
    this.validateKey(key2);
    this.nativeIndexAvailable();
    const val = world.getDynamicProperty(_WorldStoragePort.PREFIX + key2);
    if (val === void 0) return null;
    if (typeof val !== "string") throw new Error(`Corrupted non-string shard '${key2}'`);
    return val;
  }
  saveShard(key2, data) {
    this.validateKey(key2);
    if (typeof data !== "string") {
      throw new Error(`Data for shard '${key2}' must be a string`);
    }
    const bytes = _WorldStoragePort.getUtf8Bytes(data);
    if (bytes > _WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard '${key2}' exceeds ${_WorldStoragePort.MAX_SHARD_BYTES} UTF-8 byte limit (${bytes} bytes)`);
    }
    if (this.nativeIndexAvailable()) {
      this.publishNativeIndexMode();
      world.setDynamicProperty(_WorldStoragePort.PREFIX + key2, data);
      return;
    }
    const index = this.getIndex();
    if (!index.includes(key2)) {
      index.push(key2);
      if (_WorldStoragePort.getUtf8Bytes(JSON.stringify(index)) > _WorldStoragePort.MAX_SHARD_BYTES) {
        throw new Error("Shard index capacity exhausted before write");
      }
    }
    world.setDynamicProperty(_WorldStoragePort.PREFIX + key2, data);
    if (!this.getIndex().includes(key2)) {
      this.saveIndex(index);
    }
  }
  deleteShard(key2) {
    this.validateKey(key2);
    if (this.nativeIndexAvailable()) {
      this.publishNativeIndexMode();
      world.setDynamicProperty(_WorldStoragePort.PREFIX + key2, void 0);
      return;
    }
    const index = this.getIndex();
    world.setDynamicProperty(_WorldStoragePort.PREFIX + key2, void 0);
    if (index.includes(key2)) {
      const updated = index.filter((k) => k !== key2);
      this.saveIndex(updated);
    }
  }
  listShardKeys(prefix2) {
    const index = this.nativeIndexAvailable() ? this.nativeKeys() : this.getIndex();
    if (prefix2 === void 0 || prefix2 === null || prefix2 === "") {
      return [...index];
    }
    if (typeof prefix2 !== "string") {
      throw new Error("Storage key prefix must be a string");
    }
    return index.filter((k) => k.startsWith(prefix2));
  }
};

// server-addons/economy/src/runtime/map_surveyor_identity.ts
import { system, world as world2 } from "@minecraft/server";
var SURVEYOR_NAME = "TownMapSurveyor";
function marker(player) {
  return "economy:map_surveyor:" + player.id;
}
function isMapSurveyor(player) {
  return player.name === SURVEYOR_NAME && player.hasTag(marker(player));
}
function gameplayPlayers() {
  return world2.getAllPlayers().filter((player) => !isMapSurveyor(player));
}

// server-addons/economy/src/runtime/item_fingerprint.ts
function metadata(item2, includeAmount) {
  const durability = item2.getComponent("durability");
  const enchantable = item2.getComponent("enchantable");
  return JSON.stringify({
    type: item2.typeId,
    ...includeAmount ? { amount: item2.amount } : {},
    name: item2.nameTag,
    lore: item2.getLore(),
    damage: durability?.damage,
    enchants: enchantable?.getEnchantments().map((e) => [e.type.id, e.level]).sort(),
    dynamic: item2.getDynamicPropertyIds().sort().map((k) => [k, item2.getDynamicProperty(k)]),
    canDestroy: item2.getCanDestroy().sort(),
    canPlace: item2.getCanPlaceOn().sort(),
    tags: item2.getTags().sort(),
    lock: item2.lockMode,
    keep: item2.keepOnDeath
  });
}
function itemIdentity(item2) {
  return metadata(item2, false);
}

// server-addons/economy/src/runtime/display_sample_identity.ts
function displaySampleIdentity(item2) {
  const potion = item2.getComponent("minecraft:potion");
  return JSON.stringify({ item: itemIdentity(item2), amount: item2.amount, ...potion ? { potion: { effect: potion.potionEffectType.id, delivery: potion.potionDeliveryType.id, duration: potion.potionEffectType.durationTicks } } : {} });
}

// server-addons/economy/src/core/inventory_capacity.ts
function canFitCheckout(slots, deliveries, port) {
  if (slots.length < 1 || slots.length > 256 || deliveries.length < 1 || deliveries.length > 96) return false;
  try {
    const valid = (count, max) => Number.isSafeInteger(max) && max >= 1 && max <= 255 && Number.isSafeInteger(count) && count >= 1 && count <= max;
    const virtual = slots.map((item2) => {
      if (item2 === void 0) return void 0;
      const count = port.amount(item2), max = port.maximum(item2);
      if (!valid(count, max)) throw Error("Invalid inventory stack");
      return { item: item2, count, max };
    });
    for (const item2 of deliveries) {
      const max = port.maximum(item2);
      let remaining = port.amount(item2);
      if (!valid(remaining, max)) return false;
      for (const slot of virtual) {
        if (!slot || slot.max !== max || slot.count >= max || !port.stackable(slot.item, item2)) continue;
        const moved = Math.min(remaining, max - slot.count);
        slot.count += moved;
        remaining -= moved;
        if (!remaining) break;
      }
      if (remaining) {
        const empty = virtual.findIndex((slot) => slot === void 0);
        if (empty < 0) return false;
        virtual[empty] = { item: item2, count: remaining, max };
      }
    }
    return true;
  } catch {
    return false;
  }
}

// server-addons/economy/src/runtime/inventory.ts
import {
  world as world3,
  system as system2,
  ItemStack
} from "@minecraft/server";
function isOrdinaryDiamond(item2) {
  if (!item2 || item2.typeId !== "minecraft:diamond" || item2.nameTag !== void 0 && item2.nameTag !== "") return false;
  if (item2.getLore()?.length || item2.getDynamicPropertyIds()?.length) return false;
  const enchant = item2.getComponent("enchantable");
  if (enchant && typeof enchant.getEnchantments === "function" && enchant.getEnchantments()?.length) return false;
  const durability = item2.getComponent("durability");
  return !durability || typeof durability.damage !== "number" || durability.damage <= 0;
}
var MinecraftInventory = class {
  activeBindings = /* @__PURE__ */ new Map();
  getPlayer(holderId) {
    if (!holderId || typeof holderId !== "string") {
      throw new Error("Invalid holderId: account ID must be a non-empty string");
    }
    const matching = [];
    for (const p of gameplayPlayers()) {
      if (p.getDynamicProperty("bedrock_econ:account_id") === holderId) {
        matching.push(p);
      }
    }
    if (matching.length === 0) {
      throw new Error(`Player with account ID ${holderId} not found`);
    }
    if (matching.length > 1) {
      throw new Error(`Duplicate players found for account ID ${holderId}`);
    }
    const player = matching[0];
    const worldPlayerId = world3.getDynamicProperty(`bedrock_econ:account_binding:${holderId}`);
    if (typeof worldPlayerId === "string" && worldPlayerId !== player.id) {
      throw new Error(`Conflicting world reverse binding for account ${holderId}`);
    }
    const worldAccountId = world3.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`);
    if (typeof worldAccountId === "string" && worldAccountId !== holderId) {
      throw new Error(`Conflicting world reverse binding for player ${player.id}`);
    }
    return player;
  }
  isOrdinaryDiamond(item2) {
    return isOrdinaryDiamond(item2);
  }
  selectStack(holderId, slot) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) throw new Error("Player inventory container unavailable");
    if (slot < 0 || slot >= inv.container.size) {
      throw new Error(`Invalid slot index ${slot}`);
    }
    const item2 = inv.container.getItem(slot);
    if (!item2) throw new Error(`No item at slot ${slot}`);
    const handle = item2.clone();
    this.activeBindings.set(holderId, [{
      slot,
      tick: system2.currentTick,
      handle
    }]);
    return handle;
  }
  selectStacks(holderId, slots) {
    this.activeBindings.delete(holderId);
    if (!Array.isArray(slots) || slots.length < 1 || slots.length > 6 || new Set(slots).size !== slots.length) throw Error("Choose one to six distinct inventory slots");
    const container = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
    if (!container) throw Error("Player inventory container unavailable");
    const bindings = slots.map((slot) => {
      if (!Number.isSafeInteger(slot) || slot < 0 || slot >= container.size) throw Error("Invalid component slot");
      const item2 = container.getItem(slot);
      if (!item2) throw Error("A component slot is empty");
      return { slot, tick: system2.currentTick, handle: item2.clone() };
    });
    this.activeBindings.set(holderId, bindings);
    return bindings.map((b) => b.handle);
  }
  /** Bind an exact stackable variant across inventory slots for one synchronous
   * listing transaction. Each removal revalidates every remaining native slot. */
  selectStockGroup(holderId, slots) {
    this.activeBindings.delete(holderId);
    if (!Array.isArray(slots) || !slots.length || slots.length > 36 || new Set(slots).size !== slots.length) throw Error("Choose distinct inventory stock slots");
    const container = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
    if (!container) throw Error("Inventory is unavailable");
    const group = slots.map((slot) => {
      if (!Number.isSafeInteger(slot) || slot < 0 || slot >= container.size) throw Error("Invalid stock slot");
      const item2 = container.getItem(slot);
      if (!item2 || !this.isSupportedItem(item2).supported) throw Error("Selected stock changed");
      return { slot, expected: item2.clone() };
    });
    const first = group[0].expected, unit = first.clone();
    unit.amount = 1;
    const identity2 = displaySampleIdentity(unit);
    for (const entry of group) {
      const other = entry.expected.clone();
      other.amount = 1;
      if (displaySampleIdentity(other) !== identity2 || group.length > 1 && !first.isStackableWith(entry.expected)) throw Error("Group only truly equivalent native stackable items");
    }
    const handle = first.clone();
    handle.amount = 1;
    this.activeBindings.set(holderId, [{ slot: slots[0], tick: system2.currentTick, handle, group }]);
    return handle;
  }
  stockBinding(item2) {
    for (const bindings of this.activeBindings.values()) {
      const binding = bindings.find((binding2) => binding2.handle === item2 && binding2.group);
      if (binding) return binding;
    }
    return;
  }
  selectionEvidence(item2) {
    const binding = this.stockBinding(item2);
    if (!binding?.group) return;
    return { identity: this.describeExactItem(item2).identity, slots: binding.group.map((entry) => ({ slot: entry.slot, count: entry.expected.amount })) };
  }
  verifyStockGroup(holderId, binding) {
    if (binding.tick !== system2.currentTick) throw Error("Stock selection expired");
    const container = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
    if (!container) throw Error("Inventory unavailable");
    for (const entry of binding.group ?? []) {
      const current = container.getItem(entry.slot);
      if (!current || displaySampleIdentity(current) !== displaySampleIdentity(entry.expected)) throw Error("Exact inventory stock changed");
    }
  }
  removeStockGroup(holderId, binding, count) {
    this.verifyStockGroup(holderId, binding);
    const group = binding.group, total2 = group.reduce((sum, entry) => sum + entry.expected.amount, 0);
    if (!Number.isSafeInteger(count) || count < 1 || count > binding.handle.maxAmount || count > total2) return { success: false, errorReason: "INVALID_STOCK_QUANTITY" };
    const container = this.getPlayer(holderId).getComponent("minecraft:inventory").container, result = binding.handle.clone();
    result.amount = count;
    let remaining = count;
    for (const entry of group) {
      if (!remaining) break;
      const take = Math.min(entry.expected.amount, remaining), left = entry.expected.amount - take;
      if (left) {
        const next = entry.expected.clone();
        next.amount = left;
        container.setItem(entry.slot, next);
        const actual = container.getItem(entry.slot);
        if (!actual || displaySampleIdentity(actual) !== displaySampleIdentity(next)) throw Error("Stock source write is uncertain");
        entry.expected = next;
      } else {
        container.setItem(entry.slot, void 0);
        if (container.getItem(entry.slot) !== void 0) throw Error("Stock source removal is uncertain");
        entry.expected = entry.expected.clone();
        entry.expected.amount = 1;
      }
      remaining -= take;
      if (!left) entry.slot = -1;
    }
    binding.group = group.filter((entry) => entry.slot >= 0);
    if (!binding.group.length) this.activeBindings.delete(holderId);
    return { success: true, item: result };
  }
  describeExactItem(item2) {
    const unit = item2.clone();
    unit.amount = 1;
    const binding = this.stockBinding(item2);
    return { identity: displaySampleIdentity(unit), count: binding?.group?.reduce((sum, entry) => sum + entry.expected.amount, 0) ?? item2.amount, nativeMaxStack: item2.maxAmount };
  }
  isSupportedItem(item2) {
    if (!item2 || item2.typeId === "minecraft:air") {
      return { supported: false, reason: "Air or empty item is not supported" };
    }
    if (item2.typeId.includes("shulker_box") || item2.typeId.includes("bundle")) {
      return { supported: false, reason: "Nested containers (all shulker boxes and bundles, including empty ones) are not qualified for listing" };
    }
    return { supported: true };
  }
  createPreview(item2) {
    const durability = item2.getComponent("durability");
    const enchantable = item2.getComponent("enchantable");
    let enchants;
    if (enchantable && typeof enchantable.getEnchantments === "function") {
      enchants = enchantable.getEnchantments().map((e) => {
        const typeId = e?.type?.id ?? "unknown";
        return `${typeId}:${e.level}`;
      });
    }
    const potion = item2.getComponent("minecraft:potion");
    return {
      ...potion ? { potion: { effectId: potion.potionEffectType.id, deliveryId: potion.potionDeliveryType.id, durationTicks: potion.potionEffectType.durationTicks } } : {},
      typeId: item2.typeId,
      nameTag: item2.nameTag,
      amount: item2.amount,
      damage: durability ? durability.damage : void 0,
      enchantmentsSummary: enchants,
      lore: item2.getLore()
    };
  }
  deliveryTarget(holderId) {
    const player = this.getPlayer(holderId), container = player.getComponent("minecraft:inventory")?.container;
    if (!player.isValid || !container) throw Error("Authenticated recipient inventory is unavailable");
    return { container, playerId: player.id };
  }
  canReceiveItems(holderId, items) {
    try {
      const container = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
      if (!container) return false;
      return canFitCheckout(Array.from({ length: container.size }, (_, slot) => container.getItem(slot)), items, { amount: (item2) => item2.amount, maximum: (item2) => item2.maxAmount, stackable: (left, right) => left.isStackableWith(right) });
    } catch {
      return false;
    }
  }
  getAvailableCapacity(holderId, itemTemplate, requestedCount) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return 0;
    const maxStack = itemTemplate.maxAmount || 64;
    let space = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (!item2) {
        space += maxStack;
      } else if (item2.isStackableWith(itemTemplate)) {
        space += Math.max(0, maxStack - item2.amount);
      }
      if (space >= requestedCount) return requestedCount;
    }
    return space;
  }
  getDiamondCapacity(holderId) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return 0;
    let space = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (!item2) {
        space += 64;
      } else if (this.isOrdinaryDiamond(item2)) {
        space += Math.max(0, 64 - item2.amount);
      }
    }
    return space;
  }
  countDiamonds(holderId) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return 0;
    let count = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (item2 && this.isOrdinaryDiamond(item2)) {
        count += item2.amount;
      }
    }
    return count;
  }
  removeDiamonds(holderId, count) {
    if (count <= 0) return { success: true, removedCount: 0 };
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return { success: false, removedCount: 0 };
    if (this.countDiamonds(holderId) < count) {
      return { success: false, removedCount: 0 };
    }
    let remaining = count;
    for (let i = 0; i < inv.container.size && remaining > 0; i++) {
      const item2 = inv.container.getItem(i);
      if (item2 && this.isOrdinaryDiamond(item2)) {
        if (item2.amount <= remaining) {
          remaining -= item2.amount;
          inv.container.setItem(i, void 0);
        } else {
          item2.amount -= remaining;
          inv.container.setItem(i, item2);
          remaining = 0;
        }
      }
    }
    return { success: remaining === 0, removedCount: count - remaining };
  }
  addDiamonds(holderId, count) {
    if (count <= 0) return { success: true, addedCount: 0 };
    if (this.getDiamondCapacity(holderId) < count) {
      return { success: false, addedCount: 0 };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return { success: false, addedCount: 0 };
    let remaining = count;
    while (remaining > 0) {
      const chunk = Math.min(remaining, 64);
      const stack = new ItemStack("minecraft:diamond", chunk);
      const rem = inv.container.addItem(stack);
      if (rem && rem.amount > 0) {
        remaining -= chunk - rem.amount;
        break;
      }
      remaining -= chunk;
    }
    return { success: remaining === 0, addedCount: count - remaining };
  }
  hasItem(holderId, itemMatcher, count) {
    if (count <= 0) return true;
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return false;
    const bindings = this.activeBindings.get(holderId) ?? [];
    for (const binding of bindings) if (binding.tick === system2.currentTick && itemMatcher(binding.handle)) {
      if (binding.group) {
        try {
          this.verifyStockGroup(holderId, binding);
          return binding.group.reduce((sum, entry) => sum + entry.expected.amount, 0) >= count;
        } catch {
          return false;
        }
      }
      const actual = inv.container.getItem(binding.slot);
      if (actual && displaySampleIdentity(actual) === displaySampleIdentity(binding.handle) && actual.amount >= count) return true;
    }
    let total2 = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (item2 && itemMatcher(item2)) {
        total2 += item2.amount;
        if (total2 >= count) return true;
      }
    }
    return false;
  }
  removeItem(holderId, matcherOrSlot, count) {
    if (count <= 0) {
      return { success: false, errorReason: "INVALID_COUNT" };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) {
      return { success: false, errorReason: "INVENTORY_UNAVAILABLE" };
    }
    let targetSlot = -1;
    let expectedHandle;
    if (typeof matcherOrSlot === "number") {
      targetSlot = matcherOrSlot;
    } else {
      const bindings = this.activeBindings.get(holderId);
      if (!bindings?.length) return { success: false, errorReason: "NO_ACTIVE_BINDING" };
      if (bindings.some((binding2) => binding2.tick !== system2.currentTick)) {
        this.activeBindings.delete(holderId);
        return { success: false, errorReason: "SELECTION_EXPIRED" };
      }
      const matches = bindings.filter((binding2) => matcherOrSlot(binding2.handle));
      if (matches.length !== 1) return { success: false, errorReason: matches.length ? "MATCHER_AMBIGUOUS" : "MATCHER_MISMATCH" };
      const binding = matches[0];
      if (binding.group) return this.removeStockGroup(holderId, binding, count);
      targetSlot = binding.slot;
      expectedHandle = binding.handle;
      const rest = bindings.filter((b) => b !== binding);
      if (rest.length) this.activeBindings.set(holderId, rest);
      else this.activeBindings.delete(holderId);
    }
    if (typeof matcherOrSlot === "number") this.activeBindings.delete(holderId);
    if (targetSlot < 0 || targetSlot >= inv.container.size) {
      return { success: false, errorReason: "ITEM_NOT_FOUND" };
    }
    const currentStack = inv.container.getItem(targetSlot);
    if (!currentStack) {
      return { success: false, errorReason: "SLOT_EMPTY" };
    }
    if (expectedHandle) {
      if (displaySampleIdentity(currentStack) !== displaySampleIdentity(expectedHandle)) {
        return { success: false, errorReason: "SLOT_MUTATED" };
      }
    }
    if (currentStack.amount < count) {
      return { success: false, errorReason: "INSUFFICIENT_ITEMS" };
    }
    const removedPayload = currentStack.clone();
    removedPayload.amount = count;
    if (currentStack.amount === count) {
      inv.container.setItem(targetSlot, void 0);
    } else {
      currentStack.amount -= count;
      inv.container.setItem(targetSlot, currentStack);
    }
    return { success: true, item: removedPayload };
  }
  addItem(holderId, item2) {
    if (!item2 || item2.amount <= 0) {
      return { success: true, overflowCount: 0, deliveredCount: 0, remainderCount: 0, ambiguous: false };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) {
      return {
        success: false,
        overflowCount: item2.amount,
        deliveredCount: 0,
        remainderCount: item2.amount,
        remainderItem: item2.clone(),
        ambiguous: false
      };
    }
    const original = item2.amount;
    const capacity = this.getAvailableCapacity(holderId, item2, original);
    if (capacity === 0) {
      return {
        success: false,
        overflowCount: original,
        deliveredCount: 0,
        remainderCount: original,
        remainderItem: item2.clone(),
        ambiguous: false
      };
    }
    try {
      const toAdd = item2.clone();
      const remainder = inv.container.addItem(toAdd);
      if (!remainder || remainder.amount === 0) {
        return {
          success: true,
          overflowCount: 0,
          deliveredCount: original,
          remainderCount: 0,
          ambiguous: false
        };
      }
      const remCount = remainder.amount;
      const delivered = original - remCount;
      return {
        success: false,
        overflowCount: remCount,
        deliveredCount: delivered,
        remainderCount: remCount,
        remainderItem: remainder.clone(),
        ambiguous: false
      };
    } catch (err) {
      return {
        success: false,
        overflowCount: original,
        deliveredCount: 0,
        remainderCount: original,
        remainderItem: item2.clone(),
        errorReason: err instanceof Error ? err.message : String(err),
        ambiguous: true
      };
    }
  }
};

// server-addons/economy/src/runtime/crown_items.ts
import {
  ItemStack as ItemStack2,
  EnchantmentTypes,
  Potions
} from "@minecraft/server";

// server-addons/economy/src/core/crown_rewards.ts
function sameEnchantments(a, b) {
  const keys = Object.keys(a).sort();
  return keys.length === Object.keys(b).length && keys.every((key2) => a[key2] === b[key2]);
}
function verifyItem(observed, expected) {
  if (observed.typeId !== expected.typeId || observed.amount !== expected.amount || observed.damage !== 0 || observed.unexpectedMetadata || observed.potion !== expected.potion || !sameEnchantments(observed.enchantments, expected.enchantments ?? {}) || observed.contents !== void 0 && observed.contents.length !== 0) {
    throw new Error(`Crown reward does not match the approved item: ${expected.typeId}`);
  }
}
function prepareCrownReward(day, factory) {
  if (!Number.isInteger(day) || day < 1 || day > CROWN_LOTS.length) throw new Error("Invalid Crown lot day");
  const lot = CROWN_LOTS[day - 1];
  const items = lot.items.map((spec) => {
    const result = factory.create(spec);
    verifyItem(factory.inspect(result), spec);
    return result;
  });
  if (lot.delivery === "ITEMS") return items;
  const bundle = factory.packBundle(items);
  const observed = factory.inspect(bundle);
  if (observed.typeId !== "minecraft:bundle" || observed.amount !== 1 || observed.damage !== 0 || observed.unexpectedMetadata || observed.potion !== void 0 || Object.keys(observed.enchantments).length !== 0 || !observed.contents || observed.contents.length !== lot.items.length) throw new Error("Crown bundle could not be verified");
  const remaining = [...observed.contents];
  for (const expected of lot.items) {
    const index = remaining.findIndex((candidate) => {
      try {
        verifyItem(candidate, expected);
        return true;
      } catch {
        return false;
      }
    });
    if (index < 0) throw new Error("Crown bundle contents do not match the approved lot");
    remaining.splice(index, 1);
  }
  return [bundle];
}

// server-addons/economy/src/runtime/crown_items.ts
var unprefixed = (id) => id.replace(/^minecraft:/, "");
function resolveWeaknessSplashPotion() {
  try {
    const effect = Potions.getEffectType?.("minecraft:weakness") ?? Potions.getEffectType?.("weakness");
    if (effect) {
      try {
        return Potions.resolve(effect, "ThrownSplash");
      } catch {
        return Potions.resolve(effect, "splash");
      }
    }
  } catch {
  }
  try {
    return Potions.resolve("minecraft:weakness", "ThrownSplash");
  } catch {
    return Potions.resolve("weakness", "splash");
  }
}
var MinecraftCrownItemFactory = class {
  create(spec) {
    const stack = spec.potion ? resolveWeaknessSplashPotion() : new ItemStack2(spec.typeId, spec.amount);
    stack.amount = spec.amount;
    if (spec.enchantments) {
      const component = stack.getComponent("minecraft:enchantable");
      if (!component) throw new Error(`Enchantments unavailable for ${spec.typeId}`);
      for (const [id, level] of Object.entries(spec.enchantments)) {
        const type = EnchantmentTypes.get(id);
        if (!type) throw new Error(`Enchantment unavailable: ${id}`);
        component.addEnchantment({ type, level });
      }
    }
    return stack;
  }
  packBundle(items) {
    const bundle = new ItemStack2("minecraft:bundle", 1);
    const inventory2 = bundle.getComponent("minecraft:inventory");
    if (!inventory2?.container) throw new Error("This server cannot prepare a verified physical bundle. Your reward stays unclaimed.");
    for (const item2 of items) {
      if (inventory2.container.addItem(item2.clone())) throw new Error("Crown bundle rejected part of its contents");
    }
    return bundle.clone();
  }
  inspect(stack) {
    return this.observe(stack, 0);
  }
  observe(stack, depth) {
    if (depth > 1) throw new Error("Nested Crown containers are not supported");
    const durability = stack.getComponent("minecraft:durability");
    const enchantable = stack.getComponent("minecraft:enchantable");
    const potion = stack.getComponent("minecraft:potion");
    const inventory2 = stack.getComponent("minecraft:inventory");
    if (/^minecraft:(diamond_pickaxe|fishing_rod|bow|diamond_boots|trident|wolf_armor|diamond_helmet|diamond_sword)$/.test(stack.typeId) && !durability) {
      throw new Error("Crown equipment durability could not be verified");
    }
    const enchantments = {};
    for (const enchantment of enchantable?.getEnchantments() ?? []) {
      const id = unprefixed(enchantment.type.id);
      if (id in enchantments) throw new Error("Duplicate observed enchantment");
      enchantments[id] = enchantment.level;
    }
    let unexpectedMetadata = !!stack.nameTag || stack.getLore().length !== 0 || stack.getDynamicPropertyIds().length !== 0;
    let verifiedPotion;
    if (potion) {
      const standard = Potions.getEffectType?.("minecraft:weakness") ?? Potions.getEffectType?.("weakness");
      const effId = unprefixed(potion.potionEffectType.id);
      const standardId = standard ? unprefixed(standard.id) : "weakness";
      const delivId = unprefixed(potion.potionDeliveryType.id).toLowerCase();
      if (effId === standardId && ["splash", "thrownsplash"].includes(delivId)) {
        if (standard && Number.isSafeInteger(standard.durationTicks) && standard.durationTicks > 0 && potion.potionEffectType.durationTicks === standard.durationTicks) {
          verifiedPotion = "weakness";
        } else {
          unexpectedMetadata = true;
        }
      } else {
        unexpectedMetadata = true;
      }
    }
    const contents = inventory2 ? [] : void 0;
    if (inventory2) {
      if (stack.typeId !== "minecraft:bundle") throw new Error("Unexpected Crown item container");
      if (!Number.isInteger(inventory2.container.size) || inventory2.container.size < 0 || inventory2.container.size > 64) {
        throw new Error("Unrecognized Crown bundle capacity");
      }
      for (let slot = 0; slot < inventory2.container.size; slot++) {
        const item2 = inventory2.container.getItem(slot);
        if (item2) contents.push(this.observe(item2, depth + 1));
      }
    }
    return {
      typeId: stack.typeId,
      amount: stack.amount,
      damage: durability?.damage ?? 0,
      enchantments,
      potion: verifiedPotion,
      unexpectedMetadata,
      contents
    };
  }
};
function prepareMinecraftCrownReward(day) {
  return prepareCrownReward(day, new MinecraftCrownItemFactory());
}

// server-addons/economy/src/runtime/crown_delivery.ts
function prepareNativeCrownDelivery(player, day, allowed, nativeQualified) {
  const factory = new MinecraftCrownItemFactory(), items = prepareMinecraftCrownReward(day), observed = items.map((item2) => factory.inspect(item2));
  const container = player.getComponent("minecraft:inventory")?.container;
  if (!container) throw Error("Player inventory unavailable");
  const slots = [];
  for (let slot = 0; slot < container.size; slot++) if (!container.getItem(slot)) slots.push(slot);
  const matches = (actual, index) => !!actual && JSON.stringify(factory.inspect(actual)) === JSON.stringify(observed[index]);
  return { day, manifest: JSON.stringify(observed), nativeQualified, hasCapacity: slots.length >= items.length, deliver: () => {
    if (!allowed() || slots.length < items.length || slots.slice(0, items.length).some((slot) => container.getItem(slot))) return "NOT_DELIVERED";
    try {
      for (let index = 0; index < items.length; index++) {
        if (!allowed() || container.getItem(slots[index])) return index === 0 ? "NOT_DELIVERED" : "AMBIGUOUS";
        container.setItem(slots[index], items[index].clone());
        if (!matches(container.getItem(slots[index]), index)) return "AMBIGUOUS";
      }
      return "DELIVERED";
    } catch {
      return "AMBIGUOUS";
    }
  } };
}

// server-addons/economy/tools/bedrock/native_auction_failure_cases.js
var prefix = "qualification_auction_faults:";
function auctionFaultStore() {
  const port = new WorldStoragePort();
  return { loadShard: (key2) => port.loadShard(prefix + key2), saveShard: (key2, value) => port.saveShard(prefix + key2, value), deleteShard: (key2) => port.deleteShard(prefix + key2), listShardKeys: (filter) => port.listShardKeys(prefix + (filter ?? "")).map((key2) => key2.slice(prefix.length)) };
}
function runNativeAuctionFailureCases(a, b) {
  const assert2 = (value, message) => {
    if (!value) throw Error(message);
  };
  const base = auctionFaultStore(), inventory2 = new MinecraftInventory();
  let fail2 = false;
  const store = { ...base, saveShard: (key2, value) => {
    if (fail2) throw Error("INJECTED_POST_DELIVERY_SAVE_FAILURE");
    base.saveShard(key2, value);
  } };
  const engine = new EconomyEngine(store, {}, inventory2, { storageBackend: "cow" });
  assert2(engine.initialize().ok, "Native fault namespace initialization failed");
  const ac = a.getComponent("minecraft:inventory").container, bc = b.getComponent("minecraft:inventory").container;
  for (const [player, owner] of [[a, "native_a"], [b, "native_b"]]) {
    const container = player.getComponent("minecraft:inventory").container;
    for (let slot = 0; slot < container.size; slot++) container.setItem(slot, void 0);
    container.setItem(0, new ItemStack3("minecraft:diamond", 64));
    assert2(engine.deposit(owner, 64).ok && engine.activateBankCard(owner).ok, "Actual fault fixture diamond funding failed");
  }
  const date = "2026-10-26", first = crownAuctionWindow(date, 14), last = crownAuctionWindow(date, 24);
  assert2(engine.configureCrownCalendar("operator", "native_fault_requalification", date, first.startEpochMs).ok, "Native fault calendar failed");
  const claims = [];
  for (const [owner, window] of [["native_b", first], ["native_a", last]]) {
    const opened = engine.openCrownAuction(window.startEpochMs);
    assert2(opened.ok && opened.value, "Native fault lot failed to open");
    assert2(engine.bidCrownAuction(owner, opened.value.id, 10, 1, opened.value.revision, window.startEpochMs + 1).ok, "Native fault bid failed");
    assert2(engine.settleCrownAuction(opened.value.id, window.settlementEpochMs).ok, "Native fault settlement failed");
    claims.push(engine.getLedger().auctionClaims.get(`claim:${opened.value.id}`));
  }
  let allowed = 0;
  const partial = prepareNativeCrownDelivery(b, 14, () => ++allowed <= 2, true);
  assert2(!engine.deliverCrownClaim("native_b", claims[0].id, partial, first.settlementEpochMs).ok && engine.getLedger().auctionClaims.get(claims[0].id).status === "BLOCKED", "Partial actual bundle delivery was not held");
  const exact = prepareNativeCrownDelivery(a, 24, () => true, true), deliver = exact.deliver;
  const interrupted = { ...exact, deliver: (id) => {
    const result = deliver(id);
    assert2(result === "DELIVERED", "Failure must follow actual physical delivery");
    fail2 = true;
    return result;
  } };
  assert2(!engine.deliverCrownClaim("native_a", claims[1].id, interrupted, last.settlementEpochMs).ok && engine.isFrozen(), "Post-delivery persistence failure was not fenced");
  const cold = new EconomyEngine(base, {}, inventory2, { storageBackend: "cow" });
  assert2(cold.initialize().ok, "Fault namespace cold root failed");
  let writes = 0;
  for (const claim of claims) assert2(!cold.deliverCrownClaim(claim.winnerAccountId, claim.id, { day: claim.day, manifest: "no replay", hasCapacity: true, nativeQualified: true, deliver: () => {
    writes++;
    return "DELIVERED";
  } }, claim.settledAt + 1).ok, "Uncertain actual claim replay was accepted");
  assert2(writes === 0 && cold.getDiagnostics().invariantHolds, "Native fault recovery wrote duplicate rewards or broke backing");
  let swords = 0;
  for (let slot = 0; slot < ac.size; slot++) if (ac.getItem(slot)?.typeId === "minecraft:diamond_sword") swords += ac.getItem(slot).amount;
  assert2(swords === 1, "Native post-write failure did not leave exactly one original sword");
  return { claims: claims.map((claim) => ({ id: claim.id, day: claim.day, winnerAccountId: claim.winnerAccountId, settledAt: claim.settledAt })), nativeWritesOnReplay: writes, actualSwordCount: swords };
}

// server-addons/economy/tools/bedrock/native_isolated_auction_probe.js
import { world as world4, system as system3, GameMode, EntityDamageCause, ItemStack as ItemStack4, EquipmentSlot } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";

// server-addons/economy/src/core/royal_treasury.ts
var DIAMOND_TO_COIN_MINT_RATE = 10;
var MEGA_JACKPOT_RESERVATION_COINS = 200;
var VALID_COMMERCIAL_FEE_SOURCES = Object.freeze([
  "marketTax",
  "withdrawal",
  "stallOpening",
  "stallUpgrade",
  "requestUpgrade",
  "arenaFee",
  "bountyFee",
  "trackerLicense"
]);
var RoyalTreasuryError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(`[RoyalTreasury:${code}] ${message}`);
    this.name = "RoyalTreasuryError";
    this.code = code;
    this.details = details ? deepFreeze4({ ...details }) : void 0;
    Object.freeze(this);
  }
};
function deepFreeze4(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  Object.freeze(obj);
  for (const key2 of Object.keys(obj)) {
    const val = obj[key2];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze4(val);
    }
  }
  return obj;
}
function assertSafeInteger2(value, name) {
  if (typeof value !== "number") {
    throw new RoyalTreasuryError(
      "INVALID_ARGUMENT",
      `Expected ${name} to be a number, got ${typeof value} (${String(value)})`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new RoyalTreasuryError(
      "INVALID_ARGUMENT",
      `Expected ${name} to be a finite number, got ${value}`,
      { name, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new RoyalTreasuryError(
      "UNSAFE_INTEGER",
      `Expected ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
  if (value < 0) {
    throw new RoyalTreasuryError(
      "NEGATIVE_AMOUNT",
      `Expected ${name} to be non-negative, got ${value}`,
      { name, value }
    );
  }
}
function assertSafeDelta2(value, name) {
  if (typeof value !== "number") {
    throw new RoyalTreasuryError(
      "INVALID_ARGUMENT",
      `Expected delta ${name} to be a number, got ${typeof value}`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new RoyalTreasuryError(
      "INVALID_ARGUMENT",
      `Expected delta ${name} to be finite, got ${value}`,
      { name, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new RoyalTreasuryError(
      "UNSAFE_INTEGER",
      `Expected delta ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
}
function verifyMonetaryDeltaConservation(deltas) {
  assertSafeDelta2(deltas.deltaC, "deltaC");
  assertSafeDelta2(deltas.deltaJ_jobs, "deltaJ_jobs");
  assertSafeDelta2(deltas.deltaJ_arena, "deltaJ_arena");
  assertSafeDelta2(deltas.deltaJ_bounty, "deltaJ_bounty");
  assertSafeDelta2(deltas.deltaL_daily, "deltaL_daily");
  assertSafeDelta2(deltas.deltaL_mega, "deltaL_mega");
  assertSafeDelta2(deltas.deltaT_royal, "deltaT_royal");
  assertSafeDelta2(deltas.deltaB, "deltaB");
  assertSafeDelta2(deltas.deltaR, "deltaR");
  const sumCoins = deltas.deltaC + deltas.deltaJ_jobs + deltas.deltaJ_arena + deltas.deltaJ_bounty + deltas.deltaL_daily + deltas.deltaL_mega + deltas.deltaT_royal + deltas.deltaB;
  const sumDiamondsMint = deltas.deltaR * DIAMOND_TO_COIN_MINT_RATE;
  return sumCoins === sumDiamondsMint;
}
function assertMonetaryDeltaConservation(deltas, context = "DeltaConservation") {
  if (!verifyMonetaryDeltaConservation(deltas)) {
    const sumCoins = deltas.deltaC + deltas.deltaJ_jobs + deltas.deltaJ_arena + deltas.deltaJ_bounty + deltas.deltaL_daily + deltas.deltaL_mega + deltas.deltaT_royal + deltas.deltaB;
    const sumDiamondsMint = deltas.deltaR * DIAMOND_TO_COIN_MINT_RATE;
    throw new RoyalTreasuryError(
      "CONSERVATION_VIOLATION",
      `Monetary delta conservation violated in ${context}: deltaCoins (${sumCoins}) !== 10 * deltaR (${sumDiamondsMint})`,
      { deltas, sumCoins, sumDiamondsMint }
    );
  }
}
function reserveMegaJackpot(state) {
  assertSafeInteger2(state.freeTreasury, "state.freeTreasury");
  if (state.freeTreasury < MEGA_JACKPOT_RESERVATION_COINS) {
    throw new RoyalTreasuryError(
      "INSUFFICIENT_TREASURY_FUNDS",
      `Insufficient free treasury funds to reserve Saturday Mega Jackpot (${MEGA_JACKPOT_RESERVATION_COINS} coins required, available: ${state.freeTreasury})`,
      { required: MEGA_JACKPOT_RESERVATION_COINS, available: state.freeTreasury }
    );
  }
  const nextState = deepFreeze4({
    freeTreasury: state.freeTreasury - MEGA_JACKPOT_RESERVATION_COINS,
    reservedAscension: state.reservedAscension,
    ascensionClaims: state.ascensionClaims,
    backingDiamonds: state.backingDiamonds,
    revision: state.revision + 1
  });
  const deltas = deepFreeze4({
    deltaC: 0,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: MEGA_JACKPOT_RESERVATION_COINS,
    deltaT_royal: -MEGA_JACKPOT_RESERVATION_COINS,
    deltaB: 0,
    deltaR: 0
  });
  assertMonetaryDeltaConservation(deltas, "reserveMegaJackpot");
  return deepFreeze4({
    nextState,
    reservedAmount: MEGA_JACKPOT_RESERVATION_COINS,
    deltas
  });
}

// server-addons/economy/src/core/mega_lottery.ts
var MEGA_PRIZE_COINS = 200;
var MEGA_TICKET_PRICE_COINS = 10;
var MEGA_MAX_TICKETS_PER_ACCOUNT = 3;
var MEGA_QUORUM_ACCOUNTS = 3;
var MEGA_DRAW_TARGET_HOUR = 22;
var MEGA_DRAW_TARGET_MINUTE = 0;
var MEGA_DRAW_TARGET_SECOND = 0;
var MEGA_FUNDING_DEADLINE_HOUR = 12;
var MEGA_FUNDING_DEADLINE_MINUTE = 0;
var SATURDAY_DAY_OF_WEEK = 6;
var MegaLotteryError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(`[MegaLottery:${code}] ${message}`);
    this.name = "MegaLotteryError";
    this.code = code;
    this.details = details ? deepFreeze4({ ...details }) : void 0;
    Object.freeze(this);
  }
};
function computeMegaRoundSchedule(epochMs) {
  assertValidEpoch(epochMs, "epochMs");
  const civil = utcEpochToChicagoCivil(epochMs);
  const dow = dayOfWeek(civil.year, civil.month, civil.day);
  const currentCivilDays = civilToDays(civil.year, civil.month, civil.day);
  const sundayDays = currentCivilDays - dow;
  const saturdayDays = sundayDays + SATURDAY_DAY_OF_WEEK;
  const sundayCivil = daysToCivil(sundayDays);
  const saturdayCivil = daysToCivil(saturdayDays);
  const startDateKey = formatDateKey(sundayCivil.year, sundayCivil.month, sundayCivil.day);
  const drawDateKey = formatDateKey(saturdayCivil.year, saturdayCivil.month, saturdayCivil.day);
  const roundId = `mega-${drawDateKey}`;
  const weekStartEpochMs = chicagoCivilToUtcEpoch(
    sundayCivil.year,
    sundayCivil.month,
    sundayCivil.day,
    0,
    0,
    0,
    0
  ).epochMs;
  const fundingCloseEpochMs = chicagoCivilToUtcEpoch(
    saturdayCivil.year,
    saturdayCivil.month,
    saturdayCivil.day,
    MEGA_FUNDING_DEADLINE_HOUR,
    MEGA_FUNDING_DEADLINE_MINUTE,
    0,
    0
  ).epochMs;
  const salesCloseEpochMs = chicagoCivilToUtcEpoch(
    saturdayCivil.year,
    saturdayCivil.month,
    saturdayCivil.day,
    MEGA_DRAW_TARGET_HOUR,
    MEGA_DRAW_TARGET_MINUTE,
    MEGA_DRAW_TARGET_SECOND,
    0
  ).epochMs;
  const drawTargetEpochMs = salesCloseEpochMs;
  const roundEndEpochMs = chicagoCivilToUtcEpoch(
    saturdayCivil.year,
    saturdayCivil.month,
    saturdayCivil.day,
    23,
    59,
    59,
    999
  ).epochMs;
  return deepFreeze4({
    roundId,
    startDateKey,
    drawDateKey,
    weekStartEpochMs,
    fundingCloseEpochMs,
    salesCloseEpochMs,
    drawTargetEpochMs,
    roundEndEpochMs
  });
}
function megaFundingCloseEpochMs(schedule) {
  if (schedule.fundingCloseEpochMs !== void 0) return schedule.fundingCloseEpochMs;
  const civil = parseDateKey(schedule.drawDateKey);
  return chicagoCivilToUtcEpoch(
    civil.year,
    civil.month,
    civil.day,
    MEGA_FUNDING_DEADLINE_HOUR,
    MEGA_FUNDING_DEADLINE_MINUTE,
    0,
    0
  ).epochMs;
}
function openMegaRound(schedule, treasuryState) {
  const treasuryReservation = reserveMegaJackpot(treasuryState);
  const nextRound = deepFreeze4({
    roundId: schedule.roundId,
    status: "OPEN",
    schedule,
    megaReservedPrize: MEGA_PRIZE_COINS,
    megaPrizeClaims: 0,
    megaRefundLiabilities: 0,
    tickets: [],
    accountTicketCounts: {},
    distinctBuyerCount: 0,
    revision: 1
  });
  return deepFreeze4({
    nextRound,
    nextTreasury: treasuryReservation.nextState,
    deltas: treasuryReservation.deltas
  });
}
function purchaseMegaTickets(state, accountId, ticketCount, buyerAvailableCoins, nowEpochMs) {
  assertValidEpoch(nowEpochMs, "nowEpochMs");
  assertSafeInteger2(ticketCount, "ticketCount");
  assertSafeInteger2(buyerAvailableCoins, "buyerAvailableCoins");
  if (typeof accountId !== "string" || accountId.trim() === "") {
    throw new MegaLotteryError("INVALID_ARGUMENT", "accountId must be a non-empty string");
  }
  if (state.status !== "OPEN") {
    throw new MegaLotteryError(
      "INVALID_STATE",
      `Cannot purchase tickets: round ${state.roundId} is in status ${state.status} (expected OPEN)`
    );
  }
  if (nowEpochMs < state.schedule.weekStartEpochMs || nowEpochMs >= state.schedule.salesCloseEpochMs) {
    throw new MegaLotteryError(
      "SALES_CLOSED",
      `Cannot purchase tickets: current time ${nowEpochMs} is outside the sales window [${state.schedule.weekStartEpochMs}, ${state.schedule.salesCloseEpochMs})`
    );
  }
  if (ticketCount < 1 || ticketCount > MEGA_MAX_TICKETS_PER_ACCOUNT) {
    throw new MegaLotteryError(
      "TICKET_COUNT_OUT_OF_RANGE",
      `ticketCount must be between 1 and ${MEGA_MAX_TICKETS_PER_ACCOUNT}, got ${ticketCount}`
    );
  }
  const existingCount = state.accountTicketCounts[accountId] || 0;
  if (existingCount + ticketCount > MEGA_MAX_TICKETS_PER_ACCOUNT) {
    throw new MegaLotteryError(
      "TICKET_LIMIT_EXCEEDED",
      `Purchase exceeds per-account limit of ${MEGA_MAX_TICKETS_PER_ACCOUNT} tickets (current: ${existingCount}, requested: ${ticketCount})`
    );
  }
  const costCoins = ticketCount * MEGA_TICKET_PRICE_COINS;
  if (buyerAvailableCoins < costCoins) {
    throw new MegaLotteryError(
      "INSUFFICIENT_FUNDS",
      `Insufficient coins for Mega ticket purchase (cost: ${costCoins}, available: ${buyerAvailableCoins})`
    );
  }
  const newTickets = [];
  for (let i = 0; i < ticketCount; i++) {
    const purchaseIndex = state.tickets.length + i;
    const ticketId = `${state.roundId}-${accountId}-${purchaseIndex + 1}`;
    newTickets.push({
      ticketId,
      accountId,
      roundId: state.roundId,
      purchasedAtMs: nowEpochMs,
      purchaseIndex
    });
  }
  const nextTickets = [...state.tickets, ...newTickets];
  const nextAccountCounts = {
    ...state.accountTicketCounts,
    [accountId]: existingCount + ticketCount
  };
  const nextDistinctBuyers = existingCount === 0 ? state.distinctBuyerCount + 1 : state.distinctBuyerCount;
  const nextRefundLiabilities = state.megaRefundLiabilities + costCoins;
  const nextRound = deepFreeze4({
    roundId: state.roundId,
    status: "OPEN",
    schedule: state.schedule,
    megaReservedPrize: state.megaReservedPrize,
    megaPrizeClaims: state.megaPrizeClaims,
    megaRefundLiabilities: nextRefundLiabilities,
    tickets: nextTickets,
    accountTicketCounts: nextAccountCounts,
    distinctBuyerCount: nextDistinctBuyers,
    revision: state.revision + 1
  });
  const deltas = deepFreeze4({
    deltaC: -costCoins,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: costCoins,
    deltaT_royal: 0,
    deltaB: 0,
    deltaR: 0
  });
  assertMonetaryDeltaConservation(deltas, "purchaseMegaTickets");
  return deepFreeze4({
    nextRound,
    costCoins,
    buyerRemainingCoins: buyerAvailableCoins - costCoins,
    deltas
  });
}
function selectMegaTicketIndex(population, rng) {
  if (typeof rng === "function") {
    const fraction = rng();
    const bounded = Math.max(0, Math.min(0.999999999999, Number.isFinite(fraction) ? fraction : 0));
    return Math.floor(bounded * population);
  }
  const index = rng.pickIndex(population);
  if (!Number.isSafeInteger(index) || index < 0 || index >= population)
    throw new MegaLotteryError("INVALID_STATE", "Ticket index outside the current draw");
  return index;
}
function evaluateMegaDraw(state, nowEpochMs, rng = Math.random) {
  assertValidEpoch(nowEpochMs, "nowEpochMs");
  if (state.status !== "OPEN" && state.status !== "CLOSED_WAITING_DRAW") {
    throw new MegaLotteryError(
      "INVALID_STATE",
      `Cannot evaluate draw: round ${state.roundId} is in status ${state.status} (expected OPEN or CLOSED_WAITING_DRAW)`
    );
  }
  if (nowEpochMs < state.schedule.drawTargetEpochMs) {
    throw new MegaLotteryError(
      "DRAW_PREMATURE",
      `Cannot draw prematurely: current time ${nowEpochMs} is before drawTargetEpochMs ${state.schedule.drawTargetEpochMs}`
    );
  }
  const hasQuorum = state.distinctBuyerCount >= MEGA_QUORUM_ACCOUNTS;
  if (hasQuorum) {
    if (state.tickets.length === 0) {
      throw new MegaLotteryError("INVALID_STATE", "Quorum met but zero tickets in pool");
    }
    const winningTicketIndex = selectMegaTicketIndex(state.tickets.length, rng);
    const winningTicket = state.tickets[winningTicketIndex];
    const winnerAccountId = winningTicket.accountId;
    const nextRound = deepFreeze4({
      roundId: state.roundId,
      status: "DRAWN",
      schedule: state.schedule,
      megaReservedPrize: 0,
      megaPrizeClaims: MEGA_PRIZE_COINS,
      megaRefundLiabilities: 0,
      tickets: state.tickets,
      accountTicketCounts: state.accountTicketCounts,
      distinctBuyerCount: state.distinctBuyerCount,
      winnerAccountId,
      winningTicketId: winningTicket.ticketId,
      winningTicketIndex,
      drawnAtMs: nowEpochMs,
      revision: state.revision + 1
    });
    const deltas = deepFreeze4({
      deltaC: 0,
      deltaJ_jobs: 0,
      deltaJ_arena: 0,
      deltaJ_bounty: 0,
      deltaL_daily: 0,
      deltaL_mega: -state.megaRefundLiabilities,
      deltaT_royal: state.megaRefundLiabilities,
      deltaB: 0,
      deltaR: 0
    });
    assertMonetaryDeltaConservation(deltas, "evaluateMegaDraw:QuorumMet");
    return deepFreeze4({
      nextRound,
      outcome: "DRAWN",
      winnerAccountId,
      winningTicketId: winningTicket.ticketId,
      winningTicketIndex,
      deltas
    });
  } else {
    const cancellationReason = `QUORUM_FAILED: Distinct buyer count (${state.distinctBuyerCount}) did not meet minimum quorum of ${MEGA_QUORUM_ACCOUNTS}`;
    const refunds = [];
    for (const [accountId, ticketCount] of Object.entries(state.accountTicketCounts)) {
      if (ticketCount > 0) {
        refunds.push({
          accountId,
          ticketCount,
          refundCoins: ticketCount * MEGA_TICKET_PRICE_COINS,
          status: "PENDING"
        });
      }
    }
    const nextRound = deepFreeze4({
      roundId: state.roundId,
      status: "CANCELLED",
      schedule: state.schedule,
      megaReservedPrize: 0,
      megaPrizeClaims: 0,
      megaRefundLiabilities: state.megaRefundLiabilities,
      // Retain as counted liability until settled!
      tickets: state.tickets,
      accountTicketCounts: state.accountTicketCounts,
      distinctBuyerCount: state.distinctBuyerCount,
      cancellationReason,
      cancelledAtMs: nowEpochMs,
      refunds,
      revision: state.revision + 1
    });
    const deltas = deepFreeze4({
      deltaC: 0,
      deltaJ_jobs: 0,
      deltaJ_arena: 0,
      deltaJ_bounty: 0,
      deltaL_daily: 0,
      deltaL_mega: -MEGA_PRIZE_COINS,
      deltaT_royal: MEGA_PRIZE_COINS,
      deltaB: 0,
      deltaR: 0
    });
    assertMonetaryDeltaConservation(deltas, "evaluateMegaDraw:QuorumFailed");
    return deepFreeze4({
      nextRound,
      outcome: "CANCELLED",
      cancellationReason,
      refunds,
      deltas
    });
  }
}

// server-addons/economy/src/core/lottery_services.ts
var DAILY_QUORUM_ACCOUNTS = 2;
var DAILY_OFF_DAY_OF_WEEK = 6;
var DAILY_DRAW_HOUR = LOTTERY_TARGET_DRAW_HOUR;
var DAILY_DRAW_MINUTE = LOTTERY_TARGET_DRAW_MINUTE;
var DAILY = "lottery:daily";
var MEGA = "lottery:mega";
var MEGA_TICKET_CHUNK_PREFIX = "lottery:mega:tickets:";
var MAX_MEGA_TICKET_CHUNK_BYTES = 3600;
var MEGA_STATUSES = ["UNOPENED", "OPEN", "CLOSED_WAITING_DRAW", "DRAWN", "CANCELLED"];
function nextDailyDraw(now2, exclusive = false) {
  const civil = utcEpochToChicagoCivil(now2);
  let days = civilToDays(civil.year, civil.month, civil.day);
  for (let attempt = 0; attempt < 8; attempt++, days++) {
    const date = daysToCivil(days);
    if (dayOfWeek(date.year, date.month, date.day) === DAILY_OFF_DAY_OF_WEEK) continue;
    const draw = chicagoCivilToUtcEpoch(date.year, date.month, date.day, DAILY_DRAW_HOUR, DAILY_DRAW_MINUTE).epochMs;
    if (exclusive ? draw > now2 : draw >= now2) return draw;
  }
  throw new Error("No eligible Daily date");
}
function queueRewardNotice(draft, notice) {
  const key2 = `notice:${notice.id}`;
  if (draft.hold(key2)) throw new Error("Duplicate reward notice");
  const count = draft.holds.rewardNotices.size;
  if (count >= 1024) throw new Error("Reward notice queue full");
  draft.state(key2, notice);
  if (notice.accountId && notice.kind !== "RAMPAGE" && notice.kind !== "STREAK_UNLOCK" && notice.kind !== "CROWN_SETTLED" && notice.kind !== "CROWN_OUTBID") {
    const inboxKey = `reward:inbox:${notice.accountId}`;
    const inbox = draft.data(inboxKey) ?? { notices: [], olderCount: 0, olderCoins: 0 };
    if (!Array.isArray(inbox.notices) || inbox.notices.length > 20) throw new Error("Invalid reward inbox");
    inbox.notices.push(notice);
    while (inbox.notices.length > 20) {
      const old = inbox.notices.shift();
      inbox.olderCount++;
      inbox.olderCoins += old.amount;
    }
    draft.state(inboxKey, inbox);
  }
}
function validateDaily(value) {
  if (!value || !Number.isSafeInteger(value.round) || value.round < 1 || !Number.isSafeInteger(value.nextDraw) || value.nextDraw < 1 || !Array.isArray(value.tickets) || value.tickets.length > 256 || new Set(value.tickets.map((e) => e.accountId)).size !== value.tickets.length || value.tickets.some((e) => typeof e.accountId !== "string" || !e.accountId || !Number.isSafeInteger(e.tickets) || e.tickets < 1)) throw new Error("Corrupt Daily round");
  return value;
}
function randomIndex(total2, rng) {
  checkedCoins(total2, "ticket population");
  if (!total2 || total2 > 1e6) throw new Error("Ticket population outside supported bound");
  const limit = Math.floor(4294967296 / total2) * total2;
  for (let i = 0; i < 32; i++) {
    const n = rng();
    if (!Number.isFinite(n) || n < 0 || n >= 1) throw new Error("Invalid lottery entropy");
    const word = Math.floor(n * 4294967296);
    if (word < limit) return word % total2;
  }
  throw new Error("Lottery entropy rejected repeatedly");
}
function treasury(draft) {
  return { freeTreasury: draft.hold(ROYAL_FREE_HOLD)?.coins ?? 0, reservedAscension: 0, ascensionClaims: 0, backingDiamonds: 0, revision: 0 };
}
function validateMegaRoundBase(state) {
  if (!state || typeof state.roundId !== "string" || !state.roundId || !MEGA_STATUSES.includes(state.status) || !state.schedule || state.roundId !== state.schedule.roundId || !Number.isSafeInteger(state.revision) || state.revision < 0) throw new Error("Corrupt Mega round");
}
function readMegaRound(readHold) {
  const raw = readHold(MEGA);
  if (!raw) return void 0;
  const version = raw.storageVersion;
  if (version === void 0) {
    const legacy = raw;
    if (!Array.isArray(legacy.tickets) || legacy.tickets.length > 768 || !legacy.accountTicketCounts || typeof legacy.accountTicketCounts !== "object" || Array.isArray(legacy.accountTicketCounts)) throw new Error("Corrupt Mega round");
    validateMegaRoundBase(legacy);
    return legacy;
  }
  if (version !== 2) throw new Error("Corrupt Mega round");
  const header = raw;
  validateMegaRoundBase(header);
  if (!Number.isSafeInteger(header.megaReservedPrize) || header.megaReservedPrize < 0 || !Number.isSafeInteger(header.megaPrizeClaims) || header.megaPrizeClaims < 0 || !Number.isSafeInteger(header.megaRefundLiabilities) || header.megaRefundLiabilities < 0 || !Number.isSafeInteger(header.ticketCount) || header.ticketCount < 0 || header.ticketCount > 768 || !Number.isSafeInteger(header.ticketChunkCount) || header.ticketChunkCount < 0 || header.ticketChunkCount > 768 || !Number.isSafeInteger(header.distinctBuyerCount) || header.distinctBuyerCount < 0 || header.distinctBuyerCount > header.ticketCount || header.refunds !== void 0 && !Array.isArray(header.refunds)) throw new Error("Corrupt Mega round");
  const tickets = [];
  const buyerCounts = /* @__PURE__ */ new Map();
  const ticketIds = /* @__PURE__ */ new Set();
  for (let i = 0; i < header.ticketChunkCount; i++) {
    const chunk = readHold(`${MEGA_TICKET_CHUNK_PREFIX}${i}`);
    if (!chunk || chunk.roundId !== header.roundId || chunk.chunkIndex !== i || !Array.isArray(chunk.tickets) || chunk.tickets.length === 0) {
      throw new Error("Corrupt Mega ticket chunk");
    }
    for (const ticket of chunk.tickets) {
      if (!ticket || typeof ticket.ticketId !== "string" || !ticket.ticketId || typeof ticket.accountId !== "string" || !ticket.accountId || ticket.roundId !== header.roundId || ticket.purchaseIndex !== tickets.length || !Number.isSafeInteger(ticket.purchasedAtMs) || ticketIds.has(ticket.ticketId)) {
        throw new Error("Corrupt Mega ticket record");
      }
      tickets.push(ticket);
      ticketIds.add(ticket.ticketId);
      buyerCounts.set(ticket.accountId, (buyerCounts.get(ticket.accountId) ?? 0) + 1);
    }
  }
  if (tickets.length !== header.ticketCount || buyerCounts.size !== header.distinctBuyerCount) {
    throw new Error("Corrupt Mega round");
  }
  return {
    roundId: header.roundId,
    status: header.status,
    schedule: header.schedule,
    megaReservedPrize: header.megaReservedPrize,
    megaPrizeClaims: header.megaPrizeClaims,
    megaRefundLiabilities: header.megaRefundLiabilities,
    tickets,
    accountTicketCounts: Object.fromEntries(buyerCounts),
    distinctBuyerCount: header.distinctBuyerCount,
    ...header.winnerAccountId !== void 0 ? { winnerAccountId: header.winnerAccountId } : {},
    ...header.winningTicketId !== void 0 ? { winningTicketId: header.winningTicketId } : {},
    ...header.winningTicketIndex !== void 0 ? { winningTicketIndex: header.winningTicketIndex } : {},
    ...header.drawnAtMs !== void 0 ? { drawnAtMs: header.drawnAtMs } : {},
    ...header.cancellationReason !== void 0 ? { cancellationReason: header.cancellationReason } : {},
    ...header.cancelledAtMs !== void 0 ? { cancelledAtMs: header.cancelledAtMs } : {},
    ...header.refunds !== void 0 ? { refunds: header.refunds } : {},
    revision: header.revision
  };
}
function packMegaTicketChunks(roundId, tickets) {
  const chunks = [];
  let current = [];
  let currentBytes = 0;
  let wrapperBytes = jsonBytes(JSON.stringify({ version: 1, data: { roundId, chunkIndex: 0, tickets: [] } }));
  for (const ticket of tickets) {
    const ticketBytes = jsonBytes(JSON.stringify(ticket));
    const nextBytes = wrapperBytes + currentBytes + (current.length > 0 ? 1 : 0) + ticketBytes;
    if (current.length > 0 && nextBytes > MAX_MEGA_TICKET_CHUNK_BYTES) {
      chunks.push({ roundId, chunkIndex: chunks.length, tickets: current });
      current = [ticket];
      wrapperBytes = jsonBytes(JSON.stringify({ version: 1, data: { roundId, chunkIndex: chunks.length, tickets: [] } }));
      currentBytes = ticketBytes;
    } else {
      currentBytes += (current.length > 0 ? 1 : 0) + ticketBytes;
      current.push(ticket);
    }
  }
  if (current.length > 0) chunks.push({ roundId, chunkIndex: chunks.length, tickets: current });
  return chunks;
}
function writeMegaRound(draft, state) {
  const chunks = packMegaTicketChunks(state.roundId, state.tickets);
  for (let i = 0; i < chunks.length; i++) {
    const key2 = `${MEGA_TICKET_CHUNK_PREFIX}${i}`;
    const chunkData = chunks[i];
    const existing = draft.hold(key2);
    const nextPayload = JSON.stringify({ version: 1, data: chunkData });
    if (!existing || existing.kind !== "SERVICE_STATE" || existing.coins !== 0 || existing.payload !== nextPayload) {
      draft.state(key2, chunkData);
    }
  }
  for (const holdId of [...draft.holds.keys()]) {
    if (!holdId.startsWith(MEGA_TICKET_CHUNK_PREFIX)) continue;
    const indexText = holdId.slice(MEGA_TICKET_CHUNK_PREFIX.length);
    const index = Number(indexText);
    if (!Number.isSafeInteger(index) || index < 0 || String(index) !== indexText || index >= chunks.length) {
      draft.removeEmpty(holdId);
    }
  }
  const header = {
    storageVersion: 2,
    roundId: state.roundId,
    status: state.status,
    schedule: state.schedule,
    megaReservedPrize: state.megaReservedPrize,
    megaPrizeClaims: state.megaPrizeClaims,
    megaRefundLiabilities: state.megaRefundLiabilities,
    distinctBuyerCount: state.distinctBuyerCount,
    ticketCount: state.tickets.length,
    ticketChunkCount: chunks.length,
    ...state.winnerAccountId !== void 0 ? { winnerAccountId: state.winnerAccountId } : {},
    ...state.winningTicketId !== void 0 ? { winningTicketId: state.winningTicketId } : {},
    ...state.winningTicketIndex !== void 0 ? { winningTicketIndex: state.winningTicketIndex } : {},
    ...state.drawnAtMs !== void 0 ? { drawnAtMs: state.drawnAtMs } : {},
    ...state.cancellationReason !== void 0 ? { cancellationReason: state.cancellationReason } : {},
    ...state.cancelledAtMs !== void 0 ? { cancelledAtMs: state.cancelledAtMs } : {},
    ...state.refunds !== void 0 ? { refunds: state.refunds } : {},
    revision: state.revision
  };
  draft.state(MEGA, header);
}
var LotteryServices = class {
  constructor(gateway, rng = Math.random) {
    this.gateway = gateway;
    this.rng = rng;
  }
  daily(now2) {
    return validateDaily(this.gateway.read(DAILY) ?? { round: 1, nextDraw: nextDailyDraw(now2), tickets: [] });
  }
  mega() {
    return readMegaRound((id) => this.gateway.read(id));
  }
  megaClock() {
    const saved = this.gateway.read(MEGA);
    if (saved) validateMegaRoundBase(saved);
    return saved;
  }
  dailyTicketsToday(accountId, now2) {
    const state = this.gateway.read(`lottery:limit:${accountId}`);
    return state?.date === utcEpochToChicagoCivil(now2).dateKey ? state.tickets : 0;
  }
  buyDaily(accountId, count, sequence, now2) {
    const civil = utcEpochToChicagoCivil(now2);
    if (dayOfWeek(civil.year, civil.month, civil.day) === DAILY_OFF_DAY_OF_WEEK) throw new Error("Daily Lottery is closed on Saturday");
    if (civil.hour >= DAILY_DRAW_HOUR) throw new Error("Daily Lottery sales closed at 22:00 Chicago; opens at midnight");
    if (!Number.isSafeInteger(count) || count < 1 || count > 5) throw new Error("Choose 1 to 5 Daily tickets");
    return this.gateway.transact({ issuer: `daily:${accountId}`, sequence, body: { accountId, count }, now: now2 }, (draft) => {
      const round = validateDaily(draft.data(DAILY) ?? this.daily(now2));
      if (now2 >= round.nextDraw) throw new Error("Daily draw is being processed; reopen the menu");
      const limit = draft.data(`lottery:limit:${accountId}`);
      if (limit && (!Number.isSafeInteger(limit.tickets) || limit.tickets < 0 || limit.tickets > 5 || limit.date > civil.dateKey)) throw new Error("Daily quota clock/counter invalid");
      const bought = limit?.date === civil.dateKey ? limit.tickets : 0;
      if (bought + count > 5) throw new Error("Maximum 5 Daily tickets per Chicago day");
      const existing = round.tickets.find((e) => e.accountId === accountId);
      if (!existing && round.tickets.length >= 256) throw new Error("Daily buyer capacity reached");
      if (round.tickets.reduce((sum, e) => sum + e.tickets, 0) + count > 1e6) throw new Error("Daily ticket capacity reached");
      draft.debit(accountId, count * 5);
      draft.routeFee(count * 5, "ticket", now2);
      if (existing) existing.tickets += count;
      else round.tickets.push({ accountId, tickets: count });
      draft.state(`lottery:limit:${accountId}`, { date: civil.dateKey, tickets: bought + count });
      draft.state(DAILY, round);
      return { tickets: bought + count, cost: count * 5, round: round.round };
    });
  }
  buyMega(accountId, count, sequence, now2) {
    return this.gateway.transact({ issuer: `mega:${accountId}`, sequence, body: { accountId, count }, now: now2 }, (draft) => {
      const state = readMegaRound((id) => draft.data(id));
      if (!state) throw new Error("Mega jackpot not funded/open");
      if (state.tickets.length + count > 768) throw new Error("Mega ticket capacity reached");
      const purchase = purchaseMegaTickets(state, accountId, count, draft.account(accountId).coins, now2);
      draft.debit(accountId, purchase.costCoins);
      draft.put("mega:refunds", "MEGA_LOTTERY", (draft.hold("mega:refunds")?.coins ?? 0) + purchase.costCoins);
      writeMegaRound(draft, purchase.nextRound);
      return { tickets: purchase.nextRound.accountTicketCounts[accountId], cost: purchase.costCoins };
    });
  }
  tick(now2) {
    if (!this.gateway.ready) return;
    const daily = this.gateway.read(DAILY);
    if (!daily || now2 >= validateDaily(daily).nextDraw) {
      const issuer = "lottery_daily_clock";
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { kind: "daily", due: daily?.nextDraw ?? 0 }, now: now2 }, (draft) => {
        const round = validateDaily(draft.data(DAILY) ?? { round: 1, nextDraw: nextDailyDraw(now2), tickets: [] });
        let drawn = false;
        if (now2 >= round.nextDraw && round.tickets.length >= DAILY_QUORUM_ACCOUNTS && draft.monetary.lotteryPotCoins > 0) {
          const total2 = round.tickets.reduce((sum, e) => sum + e.tickets, 0);
          let index = randomIndex(total2, this.rng);
          let winner = round.tickets[0].accountId;
          for (const entry of round.tickets) {
            if (index < entry.tickets) {
              winner = entry.accountId;
              break;
            }
            index -= entry.tickets;
          }
          const prize = draft.monetary.lotteryPotCoins;
          draft.monetary.lotteryPotCoins = 0;
          const prizeHold = `daily:award:${round.round}`;
          draft.put(prizeHold, "MEGA_LOTTERY", prize);
          const payment = draft.pay(prizeHold, winner, prize, `claim:daily:${round.round}:${winner}`);
          draft.removeEmpty(prizeHold);
          queueRewardNotice(draft, { id: `daily_${round.round}`, kind: "DAILY", accountId: winner, amount: prize, ...payment, timestamp: now2 });
          round.lastDraw = { winner, prize, timestamp: now2 };
          round.round++;
          round.tickets = [];
          drawn = true;
        }
        const closedAt = round.nextDraw;
        round.nextDraw = nextDailyDraw(now2, true);
        const pot = draft.monetary.lotteryPotCoins;
        if (daily && now2 >= closedAt && !drawn && (pot > 0 || now2 - closedAt < 15 * 6e4)) {
          queueRewardNotice(draft, {
            id: `daily_rollover_${closedAt}`,
            kind: "DAILY_ROLLOVER",
            amount: pot,
            paidCoins: 0,
            pendingCoins: 0,
            timestamp: now2,
            rollover: { round: round.round, reason: pot ? "NO_QUORUM" : "EMPTY_POT", nextDrawAtMs: round.nextDraw }
          });
        }
        draft.state(DAILY, round);
        return { drawn, round: round.round };
      });
    }
    let mega = this.megaClock();
    if (mega && (mega.status === "OPEN" || mega.status === "CLOSED_WAITING_DRAW") && now2 >= mega.schedule.drawTargetEpochMs) {
      const issuer = "lottery_mega_clock";
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { kind: "decide", round: mega.roundId }, now: now2 }, (draft) => {
        const current = readMegaRound((id) => draft.data(id));
        const evaluated = evaluateMegaDraw(current, now2, { pickIndex: (population) => randomIndex(population, this.rng) });
        const next = { ...evaluated.nextRound };
        if (evaluated.outcome === "DRAWN") {
          const winner = evaluated.winnerAccountId;
          const payment = draft.pay("mega:prize", winner, 200, `claim:${current.roundId}:${winner}`);
          const refunds = draft.hold("mega:refunds")?.coins ?? 0;
          if (refunds) {
            draft.move("mega:refunds", ROYAL_FREE_HOLD, "ROYAL_TREASURY", refunds);
            recordWeeklyFee(draft.holds, refunds, now2, "ticket");
          }
          next.megaPrizeClaims = 0;
          next.megaRefundLiabilities = 0;
          queueRewardNotice(draft, { id: current.roundId, kind: "MEGA", accountId: winner, amount: 200, ...payment, timestamp: now2 });
        } else {
          draft.move("mega:prize", ROYAL_FREE_HOLD, "ROYAL_TREASURY", 200);
          const credited = /* @__PURE__ */ new Set();
          const megaRefunds = [];
          for (const refund of current.tickets.reduce((map, t) => map.set(t.accountId, (map.get(t.accountId) ?? 0) + 10), /* @__PURE__ */ new Map())) {
            const payment = draft.pay("mega:refunds", refund[0], refund[1], `claim:${current.roundId}:refund:${refund[0]}`);
            if (payment.pendingCoins === 0) credited.add(refund[0]);
            megaRefunds.push({ accountId: refund[0], refundCoins: refund[1], paidCoins: payment.paidCoins, pendingCoins: payment.pendingCoins });
          }
          next.megaRefundLiabilities = 0;
          next.refunds = next.refunds?.map((r) => ({ ...r, status: credited.has(r.accountId) ? "CREDITED" : "PENDING" }));
          queueRewardNotice(draft, { id: current.roundId, kind: "MEGA_CANCELLED", amount: 0, paidCoins: 0, pendingCoins: 0, timestamp: now2, megaRefunds });
        }
        writeMegaRound(draft, next);
        return { round: current.roundId, outcome: evaluated.outcome };
      });
      mega = this.megaClock();
    }
    const schedule = computeMegaRoundSchedule(now2), fundingDeadline = megaFundingCloseEpochMs(schedule);
    if (now2 >= schedule.weekStartEpochMs && now2 < fundingDeadline && mega?.roundId !== schedule.roundId && (this.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins ?? 0) >= 200) {
      const issuer = "lottery_mega_clock";
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { kind: "open", round: schedule.roundId }, now: now2 }, (draft) => {
        readMegaRound((id) => draft.data(id));
        const opened = openMegaRound(schedule, treasury(draft));
        draft.move(ROYAL_FREE_HOLD, "mega:prize", "MEGA_LOTTERY", 200);
        draft.put("mega:refunds", "MEGA_LOTTERY", 0);
        writeMegaRound(draft, opened.nextRound);
        return { opened: schedule.roundId };
      });
    }
  }
  pendingNotices() {
    return [...this.gateway.engine.getLedger().publicHolds.rewardNotices].map((key2) => this.gateway.read(key2)).sort((a, b) => a.timestamp - b.timestamp).slice(0, 16);
  }
  takeNotice(noticeId, now2) {
    const issuer = "reward_notifications";
    const key2 = `notice:${noticeId}`;
    const notice = this.gateway.read(key2);
    if (!notice) throw new Error("Notice already attempted");
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { noticeId }, now: now2 }, (draft) => {
      const current = draft.data(key2);
      if (!current || JSON.stringify(current) !== JSON.stringify(notice)) throw new Error("Notice changed before acknowledgement");
      draft.removeEmpty(key2);
      return { acknowledged: true };
    });
    return notice;
  }
  takeInbox(accountId, now2) {
    const key2 = `reward:inbox:${accountId}`;
    if (!this.gateway.read(key2)) return void 0;
    const issuer = `reward_inbox:${accountId}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { accountId }, now: now2 }, (draft) => {
      const inbox = draft.data(key2);
      const result = {
        notices: inbox.notices.slice(-1),
        olderCount: inbox.olderCount + Math.max(0, inbox.notices.length - 1),
        olderCoins: inbox.olderCoins + inbox.notices.slice(0, -1).reduce((sum, n) => sum + n.amount, 0)
      };
      draft.removeEmpty(key2);
      return result;
    });
  }
};

// server-addons/economy/tools/bedrock/native_isolated_auction_probe.js
var wait = (ticks) => new Promise((resolve) => system3.runTimeout(resolve, ticks));
var emitted = false;
function emit(receipt) {
  if (emitted) return;
  emitted = true;
  console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
}
function assert(value, message) {
  if (!value) throw Error(message);
}
function inventory(player) {
  const c = player.getComponent("minecraft:inventory")?.container;
  if (!c) throw Error("Native player inventory unavailable");
  const rows = [];
  for (let slot = 0; slot < c.size; slot++) {
    const item2 = c.getItem(slot);
    if (item2) rows.push({
      slot,
      typeId: item2.typeId,
      amount: item2.amount,
      name: item2.nameTag ?? "",
      lore: item2.getLore(),
      dp: item2.getDynamicPropertyIds().map((key2) => [key2, item2.getDynamicProperty(key2)])
    });
  }
  return rows;
}
system3.run(async () => {
  const receipt = {
    probe: "native-current-auction-v1",
    checks: {},
    rewards: [],
    errors: [],
    liveWorldModified: false,
    clientRenderingQualified: false,
    graveLogoutCustodyQualified: false,
    silentStalkerQualified: false
  };
  let a, b;
  const subscriptions = [];
  try {
    const factory = new MinecraftCrownItemFactory();
    for (const lot of CROWN_LOTS) try {
      const items = prepareMinecraftCrownReward(lot.day);
      receipt.rewards.push({ day: lot.day, prepared: true, observed: items.map((i) => factory.inspect(i)) });
    } catch (error) {
      receipt.rewards.push({ day: lot.day, prepared: false, error: String(error) });
    }
    receipt.checks.nativeRewardPreparationAttempted = receipt.rewards.length === 24;
    if (typeof gameTest.spawnSimulatedPlayer !== "function") {
      receipt.errors.push("Pinned BDS has no global GameTest.spawnSimulatedPlayer; real player combat/inventory checks remain unqualified.");
      receipt.status = "UNQUALIFIED_PLAYER_CAPABILITY";
      emit(receipt);
      return;
    }
    const dimension = world4.getDimension("minecraft:overworld");
    await world4.tickingAreaManager.createTickingArea("finance_capabilities", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 100, z: 143 } });
    await wait(10);
    for (let x = 108; x <= 116; x++) for (let z = 108; z <= 116; z++) dimension.getBlock({ x, y: 79, z })?.setType("minecraft:stone");
    a = gameTest.spawnSimulatedPlayer({ dimension, x: 110, y: 80, z: 110 }, "FinanceProbeA", GameMode.Survival);
    b = gameTest.spawnSimulatedPlayer({ dimension, x: 112, y: 80, z: 110 }, "FinanceProbeB", GameMode.Survival);
    await wait(10);
    assert(a && b, "Simulated native players unavailable");
    for (const [player, account] of [[a, "native_a"], [b, "native_b"]]) {
      player.setDynamicProperty("bedrock_econ:account_id", account);
      world4.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`, account);
      world4.setDynamicProperty(`bedrock_econ:account_binding:${account}`, player.id);
      player.getComponent("minecraft:inventory").container.setItem(0, new ItemStack4("minecraft:diamond", 2));
    }
    const engine = new EconomyEngine(new WorldStoragePort(), {}, new MinecraftInventory(), { storageBackend: "cow" });
    assert(engine.initialize().ok, "Native financial initialization failed");
    assert(engine.deposit("native_a", 2).ok && engine.deposit("native_b", 2).ok, "Real player diamond deposit failed");
    for (let slot = 0; slot < 20; slot++) a.getComponent("minecraft:inventory").container.setItem(slot, new ItemStack4("minecraft:diamond", 64));
    assert(engine.depositRoyalDiamonds("native_a", 1280, 1).ok, "Real1280diamond Treasury replenishment failed");
    assert(engine.getLedger().publicHolds.get("royal:free")?.coins === 12800, "Starting Treasury must be12800backedcoins");
    const gateway = new FinancialGateway(engine), lottery = new LotteryServices(gateway, () => 0.5);
    const date = Date.parse("2026-10-26T17:00:00Z");
    lottery.tick(date);
    lottery.buyDaily("native_a", 1, 1, date);
    lottery.buyDaily("native_b", 1, 1, date);
    lottery.tick(Date.parse("2026-10-27T03:00:00Z"));
    assert(engine.getDiagnostics().invariantHolds, "Native financial conservation failed");
    const cold = new EconomyEngine(new WorldStoragePort(), {}, new MinecraftInventory(), { storageBackend: "cow" });
    assert(cold.initialize().ok && cold.getDiagnostics().invariantHolds, "Cold native property readback failed");
    assert(new LotteryServices(new FinancialGateway(cold)).daily(date).lastDraw?.prize === 10, "Native lottery winner not persisted");
    receipt.checks.realDiamondDepositAndTreasury = true;
    receipt.checks.nativeCOWLotteryAtomicReadback = true;
    const nativeInventory = a.getComponent("minecraft:inventory").container;
    for (let slot = 0; slot < nativeInventory.size; slot++) nativeInventory.setItem(slot, void 0);
    nativeInventory.setItem(0, new ItemStack4("minecraft:diamond", 64));
    assert(engine.deposit("native_a", 64).ok, "Claim campaign real diamond funding failed");
    assert(engine.activateBankCard("native_a").ok, "Claim campaign activation failed");
    const firstDate = "2026-10-26", firstWindow = crownAuctionWindow(firstDate, 1);
    assert(engine.configureCrownCalendar("native_operator", "native_claims", firstDate, firstWindow.startEpochMs).ok, "Native auction calendar failed");
    const custodyPositions = [{ x: 108, y: 80, z: 108 }, { x: 110, y: 80, z: 108 }];
    await wait(2);
    for (const point of custodyPositions) {
      const block = dimension.getBlock(point);
      assert(block, "Native reward chest chunk is not loaded");
      block.setType("minecraft:chest");
    }
    await wait(2);
    const custodyContainers = custodyPositions.map((point) => dimension.getBlock(point).getComponent("minecraft:inventory").container);
    const custody = [];
    let custodyIndex = 0;
    receipt.claims = [];
    for (let day = 1; day <= 24; day++) {
      const window = crownAuctionWindow(firstDate, day), opened = engine.openCrownAuction(window.startEpochMs);
      assert(opened.ok && opened.value, "Native day" + day + " auction open failed");
      const auction = opened.value;
      assert(engine.bidCrownAuction("native_a", auction.id, 10, day, auction.revision, window.startEpochMs + 1).ok, "Native bid failed");
      assert(engine.settleCrownAuction(auction.id, window.settlementEpochMs).ok, "Native settlement failed");
      const claim = engine.getLedger().auctionClaims.get("claim:" + auction.id);
      assert(claim, "Native claim missing");
      for (let slot = 0; slot < nativeInventory.size; slot++) nativeInventory.setItem(slot, void 0);
      if (day === 1) {
        for (let slot = 0; slot < nativeInventory.size; slot++) nativeInventory.setItem(slot, new ItemStack4("minecraft:stone", 64));
        const full = prepareNativeCrownDelivery(a, day, () => true, true);
        assert(full.hasCapacity === false && !engine.deliverCrownClaim("native_a", claim.id, full, window.settlementEpochMs).ok, "Full inventory was accepted");
        assert(engine.getLedger().auctionClaims.get(claim.id).status === "PENDING", "Full inventory changed claim");
        for (let slot = 0; slot < nativeInventory.size; slot++) nativeInventory.setItem(slot, void 0);
        receipt.checks.nativeFullInventoryClaimUnchanged = true;
      }
      const prepared = prepareNativeCrownDelivery(a, day, () => a.isValid, true);
      const delivered = engine.deliverCrownClaim("native_a", claim.id, prepared, window.settlementEpochMs);
      assert(delivered.ok, "Native delivery failed for day" + day + ": " + (delivered.ok ? "" : delivered.error.message) + "; diagnostics=" + JSON.stringify(engine.getDiagnostics()));
      const observations = JSON.parse(prepared.manifest);
      let itemIndex = 0;
      for (let slot = 0; slot < nativeInventory.size; slot++) if (nativeInventory.getItem(slot)) {
        const containerIndex = Math.floor(custodyIndex / 27), targetSlot = custodyIndex % 27;
        nativeInventory.moveItem(slot, targetSlot, custodyContainers[containerIndex]);
        const observed = factory.inspect(custodyContainers[containerIndex].getItem(targetSlot));
        assert(JSON.stringify(observed) === JSON.stringify(observations[itemIndex]), "Physical reward transfer changed native payload");
        custody.push({ day, position: custodyPositions[containerIndex], slot: targetSlot, observed });
        custodyIndex++;
        itemIndex++;
      }
      receipt.claims.push({ day, claimId: claim.id, delivered: true, manifest: prepared.manifest });
      await wait(2);
    }
    const fresh = new EconomyEngine(new WorldStoragePort(), {}, new MinecraftInventory(), { storageBackend: "cow" });
    const loaded = fresh.initialize();
    assert(loaded.ok, "Cold claim root failed: " + JSON.stringify(loaded));
    const lastInventory = JSON.stringify(inventory(a));
    for (const saved of receipt.claims) {
      let replayWrites = 0;
      const replay = fresh.deliverCrownClaim("native_a", saved.claimId, { day: saved.day, manifest: saved.manifest, hasCapacity: true, nativeQualified: true, deliver: () => {
        replayWrites++;
        return "DELIVERED";
      } }, crownAuctionWindow(firstDate, saved.day).settlementEpochMs + 1);
      assert(replay.ok && replayWrites === 0 && JSON.stringify(inventory(a)) === lastInventory, "Cold claim replay failed: " + JSON.stringify(replay));
      saved.coldRootReplayBlocked = true;
    }
    receipt.checks.nativeAll24ClaimsDeliveredAndColdRootReplayBlocked = receipt.claims.length === 24;
    world4.setDynamicProperty("economy:qualification_reward_custody", JSON.stringify(custody));
    receipt.checks.nativeRewardCustodyManifestSaved = true;
    receipt.failureCases = runNativeAuctionFailureCases(a, b);
    receipt.checks.nativePartialAndInterruptedClaimNoReplay = true;
    world4.setDynamicProperty("qualification:auction_fault_claims", JSON.stringify(receipt.failureCases.claims));
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
    receipt.status = "FAIL";
  } finally {
    try {
      a?.disconnect();
      b?.disconnect();
    } catch {
    }
    emit(receipt);
  }
});
