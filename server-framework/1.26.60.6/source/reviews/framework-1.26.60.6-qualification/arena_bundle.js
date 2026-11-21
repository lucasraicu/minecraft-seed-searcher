// server-addons/economy/tools/bedrock/native_arena_two_versus_two_probe.js
import { world as world10, system as system9, GameMode, ItemStack as ItemStack5, EquipmentSlot as EquipmentSlot4, EntityDamageCause } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";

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
  let total = 0;
  for (const value of values) {
    checkedCoins(value, field);
    total += value;
    checkedCoins(total, field);
  }
  return total;
}
function validateMonetaryState(value) {
  if (!value || typeof value !== "object") throw new Error("Invalid monetary state");
  const record = value, result = emptyMonetaryState();
  for (const key3 of Object.keys(result)) result[key3] = checkedCoins(record[key3], key3);
  if (result.lotteryPotCoins > 100) throw new Error("Unallocated lottery prize fund exceeds 100 coins");
  checkedCoinSum(Object.values(result), "monetary total");
  return result;
}
var HOLD_KINDS = ["ROYAL_TREASURY", "ARENA_ESCROW", "BOUNTY_ESCROW", "MEGA_LOTTERY", "AUCTION_ESCROW", "PROTECTED_REFUND", "SALE_ESCROW", "SERVICE_STATE"];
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
    if (typeof r.payload !== "string" || jsonBytes(r.payload) > 2e4) throw new Error("Public hold payload exceeds limit");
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

// server-addons/economy/src/core/lottery_schedule.ts
var LOTTERY_MIN_SUPPORTED_YEAR = 2020;
var LOTTERY_MAX_SUPPORTED_YEAR = 2099;
var LOTTERY_MIN_SUPPORTED_EPOCH_MS = 15778584e5;
var LOTTERY_MAX_SUPPORTED_EPOCH_MS = 4102466399999;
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
function crownAuctionWindow(firstDate, day) {
  if (!Number.isInteger(day) || day < 1 || day > 24) throw new Error("Auction day outside 24-day calendar");
  const date = parseDateKey(shiftDateKey(firstDate, day - 1));
  return {
    startEpochMs: chicagoCivilToUtcEpoch(date.year, date.month, date.day, 0, 0).epochMs,
    endEpochMs: chicagoCivilToUtcEpoch(date.year, date.month, date.day, 21, 30).epochMs,
    settlementEpochMs: chicagoCivilToUtcEpoch(date.year, date.month, date.day, 22, 0).epochMs
  };
}
function crownDayAt(firstDate, now2) {
  const key3 = utcEpochToChicagoCivil(now2).dateKey;
  for (let day = 1; day <= 24; day++) if (shiftDateKey(firstDate, day - 1) === key3) return day;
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
      if (a.timingPolicyVersion !== 2 || a.extensionsCount !== 0 || a.endEpochMs !== a.scheduledEndEpochMs || a.endEpochMs !== chicagoCivilToUtcEpoch(date.year, date.month, date.day, 21, 30).epochMs || a.settlementEpochMs !== chicagoCivilToUtcEpoch(date.year, date.month, date.day, 22, 0).epochMs || a.status !== "OPEN" && a.settledAt < a.settlementEpochMs) throw new Error("Invalid hard-close auction timing");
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
  publicHolds = /* @__PURE__ */ new Map();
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
    let total = 0;
    for (const acc of this.accounts.values()) {
      total += totalWealth(acc);
    }
    return total;
  }
  checkInvariant() {
    const totalCoins = this.calculateTotalCoins();
    const expectedReserveCoins = this.reserveDiamonds * this.config.diamondToCoinRate;
    const monetary = validateMonetaryState(this.monetary);
    const obligations = checkedCoinSum(Object.values(monetary), "all monetary obligations");
    const actualPublicHeld = checkedCoinSum(Array.from(this.publicHolds.values(), (hold) => {
      const valid2 = validatePublicHold(hold);
      return valid2.status === "HELD" ? valid2.coins : 0;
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
    return sorted.map((acc, index2) => {
      if (index2 > 0 && totalWealth(acc) !== totalWealth(sorted[index2 - 1])) rank = index2 + 1;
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
    for (const key3 of uniqueSortedKeys) {
      if (this.lockedKeys.has(key3)) {
        throw new EconomyError(
          "LOCK_CONTENTION",
          `Concurrent lock contention on resource '${key3}'`,
          { resource: key3, requestedKeys: uniqueSortedKeys }
        );
      }
    }
    for (const key3 of uniqueSortedKeys) {
      this.lockedKeys.add(key3);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const key3 of uniqueSortedKeys) {
        this.lockedKeys.delete(key3);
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
  isLocked(key3) {
    return this.lockedKeys.has(key3);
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
  allocatePageKey(generation, payloadRaw, prefix = "econ_p", precomputedChecksum = null) {
    if (!Number.isSafeInteger(generation) || generation < 0) {
      throw new TypeError(`generation must be non-negative integer; got ${generation}`);
    }
    const seq = this.nextSequence();
    const hash8 = (precomputedChecksum || computeChecksum2(payloadRaw)).slice(0, 8);
    return `${prefix}_${generation}_${seq}_${hash8}`;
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
function parseKey(key3) {
  if (typeof key3 !== "string") return null;
  const match = /^(econ_[a-z0-9]+)_(\d+)_(\d+)_([0-9a-f]{8})$/.exec(key3);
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
      const key3 = allKeys[this.sweepCursor];
      this.sweepCursor++;
      inspected++;
      if (key3.startsWith("econ_p_") || key3.startsWith("econ_seg_") || key3.startsWith("econ_root_")) {
        if (!this.pinnedKeys.has(key3)) {
          if (this.generationBarrier !== null && this.generationBarrier !== void 0) {
            const parsed = parseKey(key3);
            if (parsed && parsed.generation >= this.generationBarrier) {
              continue;
            }
          }
          this.storagePort.deleteShard(key3);
          sliceSwept.push(key3);
          this.sweptKeys.push(key3);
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
  for (const key3 of Object.keys(obj)) {
    deepFreeze(obj[key3]);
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
      if (ent && typeof ent._bytes !== "number") {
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
function packEntriesIntoLeafPointers(category, generation, sortedEntries, keyAllocator, outPages, timing = null, storagePort = null) {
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
  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = 60;
  for (let i = 0; i < sortedEntries.length; i++) {
    const entry = sortedEntries[i];
    const entryEst = typeof entry._bytes === "number" ? entry._bytes + 1 : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);
    if (curEstimatedBytes + entryEst > COW_CONSTANTS.TARGET_PAGE_BYTES && curLeafEntries.length > 0) {
      const testLeaf = { type: "cow_leaf", category, depth: 1, entries: curLeafEntries };
      const packed = packNode(category, generation, testLeaf, keyAllocator, timing, storagePort);
      outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
      leafPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count
      });
      curLeafEntries = [entry];
      curEstimatedBytes = 60 + entryEst;
    } else {
      curLeafEntries.push(entry);
      curEstimatedBytes += entryEst;
    }
  }
  if (curLeafEntries.length > 0) {
    const testLeaf = { type: "cow_leaf", category, depth: 1, entries: curLeafEntries };
    const packed = packNode(category, generation, testLeaf, keyAllocator, timing, storagePort);
    outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
    leafPointers.push({
      keyRangeEnd: packed.keyRangeEnd,
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: packed.count
    });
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
    for (let i = 0; i < currentLevelPointers.length; i += COW_CONSTANTS.NODE_FANOUT) {
      const childrenSlice = currentLevelPointers.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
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
    if (ent && typeof ent._bytes !== "number") {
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
  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = 60;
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
      curEstimatedBytes = 60 + entryEst;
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
    for (let i = 0; i < currentLevelPointers.length; i += COW_CONSTANTS.NODE_FANOUT) {
      const childrenSlice = currentLevelPointers.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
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
    for (const [key3, val] of dirtyMutations.entries()) {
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
      return packEntriesIntoLeafPointers(category, generation, updatedEntries, keyAllocator, outPages, timing, storagePort);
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
      if (newChildren.length <= COW_CONSTANTS.NODE_FANOUT) {
        const indexNode = {
          type: "cow_index",
          category,
          depth: node.depth,
          children: newChildren
        };
        const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
        outPages.push({
          key: packed.pageKey,
          raw: packed.raw,
          byteLength: packed.byteLength,
          checksum: packed.checksum,
          node: packed.node
        });
        return [
          {
            keyRangeEnd: packed.keyRangeEnd,
            pageKey: packed.pageKey,
            checksum: packed.checksum,
            byteLength: packed.byteLength,
            count: packed.count
          }
        ];
      }
      const resultIndexPointers = [];
      for (let i = 0; i < newChildren.length; i += COW_CONSTANTS.NODE_FANOUT) {
        const slice = newChildren.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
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
      throw new Error(
        `STORAGE_ERROR: Tree depth exceeded ceiling (${curDepth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
      );
    }
    const nextPointers = [];
    for (let i = 0; i < curPointers.length; i += COW_CONSTANTS.NODE_FANOUT) {
      const slice = curPointers.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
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
  const key3 = typeof recordKey === "string" ? recordKey : "";
  const cache = getAllocatorRecordCache(keyAllocator);
  const entry = key3 ? cache.get(key3) : null;
  if (entry && entry.raw === raw) {
    CHECKSUM_PREFIX_COUNTERS.exactMatchCount++;
    CHECKSUM_PREFIX_COUNTERS.savedCodeUnits += len;
    cache.delete(key3);
    cache.set(key3, entry);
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
  if (key3 && len <= MAX_RECORD_CHARS) {
    cacheRecordEntry(keyAllocator, key3, {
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
  for (const key3 of Object.keys(obj)) {
    deepFreeze2(obj[key3]);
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
  for (const [prefix, desc] of Object.entries(categoryRoots)) {
    if (desc && typeof desc === "object") {
      snapshot[prefix] = {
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
      for (const prefix of Object.keys(opaque.categoryRoots)) {
        const curDesc = candidateMasterRoot.categoryRoots[prefix];
        const origDesc = opaque.categoryRoots[prefix];
        if (!curDesc && origDesc) {
          throw new Error(`STORAGE_ERROR: categoryRoots mismatch with preencoded root: missing ${prefix}`);
        }
        if (curDesc && origDesc) {
          if (curDesc.pageKey !== origDesc.pageKey || curDesc.checksum !== origDesc.checksum) {
            throw new Error(`STORAGE_ERROR: categoryRoots mismatch with preencoded root for ${prefix}`);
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
  for (const key3 of Object.keys(obj)) {
    const val = obj[key3];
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
function resolveAuthoritativeRecord(gateway, prefix, key3, candidate) {
  if (!candidate) return null;
  if (candidate.isSegmented) {
    const hydrated = gateway.getRecord(prefix, key3);
    if (!hydrated) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Failed to resolve segmented record ${prefix}:${key3}`);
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
  for (const key3 of holdKeys) {
    const raw = dirtyHolds?.has(key3) ? dirtyHolds.get(key3) : holdMap?.get(key3);
    const hold = resolveAuthoritativeRecord(gateway, "econ_hold", key3, raw);
    if (!hold) continue;
    if (!["HELD", "SETTLED"].includes(hold.status) || !Number.isSafeInteger(hold.coins) || hold.coins < 0 || hold.status === "SETTLED" && hold.coins !== 0) throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid public hold ${key3}`);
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
    for (const prefix of CATEGORY_PREFIXES) {
      this.cache.set(prefix, /* @__PURE__ */ new Map());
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
    for (const prefix of CATEGORY_PREFIXES) {
      const catDesc = masterRoot.categoryRoots ? masterRoot.categoryRoots[prefix] : null;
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
      this.cache.set(prefix, catMap);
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
    for (const prefix of CATEGORY_PREFIXES) {
      const records = initialCategories[prefix] || [];
      const treeEntries = [];
      for (const rec of records) {
        const recordKey = this._extractRecordKey(prefix, rec);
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
            value: 18 + utf8ByteLength(recordKey) + encodedBytes,
            writable: false,
            enumerable: false,
            configurable: true
          });
          treeEntries.push(entryObj);
        }
      }
      const catDesc = buildTreeFromEntries(prefix, generation, treeEntries, this.keyAllocator, candidatePages);
      categoryRoots[prefix] = catDesc;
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
    for (const prefix of CATEGORY_PREFIXES) {
      const records = initialCategories[prefix] || [];
      const treeEntries = [];
      const stagedSegmentPages = [];
      for (let rIdx = 0; rIdx < records.length; rIdx++) {
        const rec = records[rIdx];
        const recordKey = this._extractRecordKey(prefix, rec);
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
            value: 18 + utf8ByteLength(recordKey) + encodedBytes,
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
      const catMap = this.cache.get(prefix);
      catMap.clear();
      const catDesc = await buildTreeFromEntriesChunked(
        prefix,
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
      categoryRoots[prefix] = catDesc;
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
  _extractRecordKey(prefix, record) {
    if (!record || typeof record !== "object") {
      throw new TypeError(`Cannot extract key from invalid record in ${prefix}`);
    }
    let key3 = null;
    switch (prefix) {
      case "econ_acc":
        key3 = record.accountId;
        break;
      case "econ_stl":
        key3 = record.stallId;
        break;
      case "econ_lot":
        key3 = record.lotId;
        break;
      case "econ_rec":
        key3 = record.recoveryId;
        break;
      case "econ_op":
        key3 = record.opId;
        break;
      case "econ_job":
        key3 = record.jobId;
        break;
      case "econ_hold":
        key3 = record.holdId;
        break;
      case "econ_tpl":
        key3 = record.templateId;
        break;
      case "econ_sale":
        key3 = record.saleId || record.receiptId;
        break;
      case "econ_ret":
        key3 = record.manifestId;
        break;
      case "econ_lottery":
        key3 = record.ticketId || record.claimId || (record.roundId !== void 0 ? `round_${record.roundId}` : null) || record.entityKey || record.id || record.key;
        break;
      default:
        key3 = record.id || record.key;
        break;
    }
    if (!key3 || typeof key3 !== "string") {
      throw new TypeError(`Record in ${prefix} missing required unique identifier string key: ${JSON.stringify(record).slice(0, 80)}`);
    }
    return key3;
  }
  /**
   * Retrieves a record by category and key (returns deep-frozen cached object).
   * Falls back to verified lookup from storage tree on cache miss, preventing
   * a cold or partial cache from silently returning null for an existing account.
   * @param {string} prefix
   * @param {string} key
   * @returns {any | null}
   */
  getRecord(prefix, key3) {
    if (this.activeDraft) {
      if (this.activeDraft.dirtyRecords.has(prefix)) {
        const draftCat = this.activeDraft.dirtyRecords.get(prefix);
        if (draftCat.has(key3)) {
          return draftCat.get(key3);
        }
      }
      if (this.activeDraft.intentRecords.has(prefix)) {
        const intentCat = this.activeDraft.intentRecords.get(prefix);
        if (intentCat.has(key3)) {
          return intentCat.get(key3);
        }
      }
    }
    const catMap = this.cache.get(prefix);
    if (catMap && catMap.has(key3)) {
      let cached = catMap.get(key3);
      if (cached && cached.isSegmented) {
        cached = deepFreeze3(reassembleSegmentedRecord(cached, this.storagePort));
        catMap.set(key3, cached);
      }
      return cached;
    }
    const root = this.activeDraft?.intentRoot || this.activeMasterRoot;
    if (root && root.categoryRoots && root.categoryRoots[prefix]) {
      const catDesc = root.categoryRoots[prefix];
      const entry = lookupRecordInTree(this.storagePort, catDesc, key3);
      if (entry) {
        let record = entry.data;
        if (entry.isSegmented) {
          record = reassembleSegmentedRecord(entry, this.storagePort);
        }
        const frozen = deepFreeze3(record);
        if (catMap) {
          catMap.set(key3, frozen);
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
  stageIntentRecord(prefix, key3, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.intentRecords.has(prefix)) {
      this.activeDraft.intentRecords.set(prefix, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.intentRecords.get(prefix).set(key3, null);
      this.activeDraft.preEncoded?.delete(`intent:${prefix}:${key3}`);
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
    this.activeDraft.intentRecords.get(prefix).set(key3, cloned);
    this.activeDraft.preEncoded?.set(`intent:${prefix}:${key3}`, { raw, byteLength });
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
  stageRecord(prefix, key3, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.dirtyRecords.has(prefix)) {
      this.activeDraft.dirtyRecords.set(prefix, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.dirtyRecords.get(prefix).set(key3, null);
      this.activeDraft.preEncoded?.delete(`final:${prefix}:${key3}`);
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
    this.activeDraft.dirtyRecords.get(prefix).set(key3, cloned);
    this.activeDraft.preEncoded?.set(`final:${prefix}:${key3}`, { raw, byteLength });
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
    for (const [prefix, dirtyMap] of intentMapToApply.entries()) {
      if (dirtyMap.size === 0) continue;
      const currentCatDesc = intentCategoryRoots[prefix] || null;
      const formattedDirty = /* @__PURE__ */ new Map();
      for (const [key3, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key3, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`intent:${prefix}:${key3}`);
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
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key3);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key3,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key3, descriptor);
          } else {
            const entryObj = { key: key3, data: rec };
            Object.defineProperty(entryObj, "_bytes", {
              value: 18 + utf8ByteLength(key3) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key3, entryObj);
          }
        }
      }
      const updatedDesc = applyTreeMutations(
        prefix,
        generation,
        currentCatDesc,
        formattedDirty,
        this.storagePort,
        this.keyAllocator,
        candidatePages,
        { timing: treeTiming, now: now2 }
      );
      intentCategoryRoots[prefix] = updatedDesc;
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
    for (const [prefix, dirtyMap] of this.activeDraft.dirtyRecords.entries()) {
      if (dirtyMap.size === 0) continue;
      const currentCatDesc = finalCategoryRoots[prefix] || null;
      const formattedDirty = /* @__PURE__ */ new Map();
      for (const [key3, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key3, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`final:${prefix}:${key3}`);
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
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key3);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key3,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key3, descriptor);
          } else {
            const entryObj = { key: key3, data: rec };
            Object.defineProperty(entryObj, "_bytes", {
              value: 18 + utf8ByteLength(key3) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key3, entryObj);
          }
        }
      }
      const updatedDesc = applyTreeMutations(
        prefix,
        generation,
        currentCatDesc,
        formattedDirty,
        this.storagePort,
        this.keyAllocator,
        candidatePages,
        { timing: treeTiming, now: now2 }
      );
      finalCategoryRoots[prefix] = updatedDesc;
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
      for (const [prefix, dirtyMap] of this.activeDraft.dirtyRecords.entries()) {
        const catMap = this.cache.get(prefix);
        if (catMap) {
          for (const [key3, rec] of dirtyMap.entries()) {
            if (rec === null) {
              catMap.delete(key3);
            } else {
              catMap.set(key3, deepFreeze3(rec));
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
    for (const prefix of CATEGORY_PREFIXES) {
      const catDesc = this.activeMasterRoot.categoryRoots ? this.activeMasterRoot.categoryRoots[prefix] : null;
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
      this.cache.set(prefix, catMap);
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
var clone = (value) => JSON.parse(JSON.stringify(value));
var CowLedgerStorage = class {
  constructor(port, validate4) {
    this.port = port;
    this.validate = validate4;
  }
  gateway = null;
  usage = {};
  collector = null;
  collectGarbage() {
    if (!this.gateway || this.gateway.activeDraft) return { phase: "HELD", swept: 0 };
    this.collector ??= createSelectedGarbageCollector(this.port, this.gateway);
    const result = this.collector();
    if (result.aborted) throw new EconomyError("CORRUPTED_DATA", `COW garbage collection fenced: ${result.reason}`);
    for (const key3 of result.sweptKeys) delete this.usage[key3];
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
      for (const key3 of gateway.cache.get(category)?.keys() ?? []) {
        const record = gateway.getRecord(category, key3);
        records.push(this.validate(category, record));
      }
      return clone(records);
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
    const crownRecords = Array.from(gateway.cache.get("econ_auction")?.keys() ?? [], (key3) => validateCrownRecord(gateway.getRecord("econ_auction", key3)));
    this.usage = {};
    for (const key3 of this.port.listShardKeys("econ_")) {
      const raw = this.port.loadShard(key3);
      if (raw !== null) this.usage[key3] = this.bytes(raw);
    }
    return {
      schemaVersion: 3,
      generation: config.logicalGeneration,
      reserveDiamonds: gateway.getTotals().reserveDiamonds,
      monetary: validateMonetaryState(Object.fromEntries(Object.keys(emptyMonetaryState()).map((key3) => [key3, gateway.getTotals()[key3]]))),
      publicHolds: Array.from(gateway.cache.get("econ_hold")?.keys() ?? [], (key3) => clone(validatePublicHold(gateway.getRecord("econ_hold", key3)))),
      auctionCalendar: config.auctionCalendar ? validateAuctionCalendar(config.auctionCalendar) : null,
      auctions: crownRecords.filter((r) => r.recordType === "AUCTION"),
      auctionClaims: crownRecords.filter((r) => r.recordType === "AUCTION_CLAIM"),
      bankCommission: clone(config.bankCommission),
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
    CATEGORIES.forEach((category, index2) => {
      const identities = /* @__PURE__ */ new Set();
      for (const record of categories[category]) {
        this.validate(category, record);
        const key3 = record[ID_FIELDS[index2]];
        if (typeof key3 !== "string" || !key3 || identities.has(key3)) {
          throw new EconomyError("CORRUPTED_DATA", `Duplicate/invalid ${category} record identity`);
        }
        identities.add(key3);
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
      for (const key3 of this.port.listShardKeys("econ_")) {
        const raw = this.port.loadShard(key3);
        if (raw !== null) this.usage[key3] = this.bytes(raw);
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
    CATEGORIES.forEach((category, index2) => {
      const present = /* @__PURE__ */ new Set();
      for (const record of categories[category]) {
        const key3 = record[ID_FIELDS[index2]];
        present.add(key3);
        if (JSON.stringify(gateway.getRecord(category, key3)) !== JSON.stringify(record)) stage(category, key3, record);
      }
      for (const key3 of gateway.cache.get(category)?.keys() ?? []) {
        if (!present.has(key3)) stage(category, key3, null);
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
      for (const key3 of Object.keys(monetary)) {
        if (monetary[key3] !== gateway.getTotals()[key3]) {
          throw new EconomyError("STORAGE_ERROR", `Intent changed monetary obligation ${key3}`);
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
    for (const key3 of [...written, "econ_meta"]) {
      const raw = this.port.loadShard(key3);
      if (raw !== null) this.usage[key3] = this.bytes(raw);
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
  if (salesAcknowledgedSequence > salesCompletionSequence || unreadSaleCount !== salesCompletionSequence - salesAcknowledgedSequence || unreadSaleGrossCoins !== checkedCoinSum([unreadSaleTaxCoins, unreadSaleNetCoins], "unread total") || unreadSaleCount === 0 && unreadSaleGrossCoins !== 0) throw new Error("Invalid sale acknowledgement totals");
  const receipts = record.recentSales ?? [];
  if (!Array.isArray(receipts) || receipts.length > 20) throw new Error("Invalid recent sale receipt window");
  let last = 0;
  const ids = /* @__PURE__ */ new Set();
  const recentSales = receipts.map((raw) => {
    const r = raw;
    if (!r || typeof r.saleId !== "string" || !r.saleId || ids.has(r.saleId) || typeof r.buyerDisplayName !== "string" || typeof r.itemDisplayName !== "string" || r.buyerDisplayName.length > 96 || r.itemDisplayName.length > 160) throw new Error("Invalid sale receipt identity");
    for (const field of ["completionSequence", "bundleCount", "grossCoins", "taxCoins", "netCoins", "timestamp"]) checkedCoins(r[field], field);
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
    unreadSaleNetCoins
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
    unreadSaleNetCoins: checkedCoinSum([fields.unreadSaleNetCoins, receipt.netCoins], "unread net")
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
    for (const key3 of allKeys) {
      if (key3 === "econ_meta") continue;
      const raw = this.storagePort.loadShard(key3);
      if (raw !== null) {
        try {
          JSON.parse(raw);
        } catch (err) {
          throw new EconomyError(
            "CORRUPTED_DATA",
            `Shard '${key3}' contains malformed JSON: ${String(err)}`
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
    for (const [prefix, count] of categories) {
      if (!Number.isSafeInteger(count) || count < 0 || count > allKeys.length) {
        throw new EconomyError("CORRUPTED_DATA", `Invalid shard count for ${prefix}`);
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
      for (const [prefix, count] of categories) for (let i = 0; i < count; i++) expected.add(`${prefix}_g${meta.generation}_${i}`);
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
  loadCategoryShards(prefix, generation, shardCount, shardBytesUsage, validator, explicitDescriptors) {
    const items = [];
    let keys = [];
    if (explicitDescriptors && explicitDescriptors.length > 0) {
      keys = explicitDescriptors.filter((d) => d.key.startsWith(`${prefix}_g${generation}_`)).map((d) => d.key);
    }
    if (keys.length === 0) {
      for (let i = 0; i < shardCount; i++) {
        const genKey = `${prefix}_g${generation}_${i}`;
        const legacyKey = `${prefix}_${i}`;
        if (this.storagePort.loadShard(genKey) !== null) {
          keys.push(genKey);
        } else {
          keys.push(legacyKey);
        }
      }
    }
    for (const key3 of keys) {
      const raw = this.storagePort.loadShard(key3);
      if (raw === null) {
        throw new EconomyError(
          "CORRUPTED_DATA",
          `Missing expected shard '${key3}' (declared count: ${shardCount})`
        );
      }
      shardBytesUsage[key3] = utf8ByteLength2(raw);
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new EconomyError(
          "CORRUPTED_DATA",
          `Shard '${key3}' contains malformed JSON: ${String(err)}`
        );
      }
      if (!Array.isArray(parsed)) {
        throw new EconomyError("CORRUPTED_DATA", `Shard '${key3}' is not an array`);
      }
      for (const item2 of parsed) {
        items.push(validator(item2));
      }
    }
    return items;
  }
  saveCategoryShards(prefix, generation, items, shardBytesUsage, shardDescriptors) {
    const chunks = [];
    let currentChunk = [];
    for (const item2 of items) {
      if (utf8ByteLength2(JSON.stringify([item2])) > this.config.maxShardBytes) {
        throw new EconomyError("STORAGE_ERROR", `Single item in category '${prefix}' exceeds maxShardBytes`);
      }
      currentChunk.push(item2);
      const testJson = JSON.stringify(currentChunk);
      const bytes = utf8ByteLength2(testJson);
      if (bytes > this.config.maxShardBytes) {
        currentChunk.pop();
        if (currentChunk.length === 0) {
          throw new EconomyError(
            "STORAGE_ERROR",
            `Single item in category '${prefix}' exceeds maxShardBytes (${bytes} > ${this.config.maxShardBytes})`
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
      const key3 = `${prefix}_g${generation}_${i}`;
      const raw = JSON.stringify(chunks[i]);
      this.storagePort.saveShard(key3, raw);
      if (this.storagePort.loadShard(key3) !== raw) throw new EconomyError("STORAGE_ERROR", `Shard '${key3}' write read-back mismatch`);
      const byteLen = utf8ByteLength2(raw);
      const chk = computeChecksum3(raw);
      shardBytesUsage[key3] = byteLen;
      shardDescriptors.push({ key: key3, byteLength: byteLen, checksum: chk });
    }
    return chunks.length;
  }
  cleanupOldGenerations(maxRetainedOldGen) {
    if (maxRetainedOldGen < 1) return;
    const allKeys = this.storagePort.listShardKeys("econ_");
    const genRegex = /^econ_[a-z]+_g(\d+)_\d+$/;
    for (const key3 of allKeys) {
      const match = genRegex.exec(key3);
      if (match) {
        const gen = parseInt(match[1], 10);
        if (gen <= maxRetainedOldGen) {
          this.storagePort.deleteShard(key3);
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
    for (const [name2, value] of Object.entries({ pendingCoins, lifetimeSalesCoins, salesTrackedSince })) {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid ${name2}`);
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
    return {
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
    if (schemaVersion === 2 && (!validStatuses.includes(rec.status) || !rec.recoveryId || !rec.ownerAccountId || !Number.isSafeInteger(rec.count) || rec.count < 1 || rec.originStallId !== void 0 && (typeof rec.originStallId !== "string" || !rec.originStallId))) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 recovery ${rec.recoveryId}`);
    const status = validStatuses.includes(rec.status) ? rec.status : "PENDING";
    return {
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
function assertSafeInteger(value, name2) {
  if (typeof value !== "number") {
    throw new FeePolicyError(
      "INVALID_INTEGER",
      `Expected ${name2} to be a number, got ${typeof value} (${String(value)})`,
      { name: name2, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new FeePolicyError(
      "INVALID_INTEGER",
      `Expected ${name2} to be a finite number, got ${value}`,
      { name: name2, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new FeePolicyError(
      "UNSAFE_INTEGER",
      `Expected ${name2} to be a safe integer, got ${value}`,
      { name: name2, value }
    );
  }
  if (value < 0) {
    throw new FeePolicyError(
      "NEGATIVE_AMOUNT",
      `Expected ${name2} to be non-negative, got ${value}`,
      { name: name2, value }
    );
  }
}
function assertSafeDelta(value, name2) {
  if (typeof value !== "number") {
    throw new FeePolicyError(
      "INVALID_DELTA",
      `Expected delta ${name2} to be a number, got ${typeof value} (${String(value)})`,
      { name: name2, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value) || !Number.isSafeInteger(value)) {
    throw new FeePolicyError(
      "INVALID_DELTA",
      `Expected delta ${name2} to be a safe integer, got ${value}`,
      { name: name2, value }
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

// server-addons/economy/src/core/fee_router.ts
var TREASURY_HOLD_ID = "royal:free";
function routeCollectedFee(state, coins, commitTimestamp) {
  checkedCoins(coins, "collected fee");
  const date = utcEpochToChicagoCivil(commitTimestamp);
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
        this.reconcileStartupOperations();
        if (data.schemaVersion === 1 || migratedPublicPolicy || data.schemaVersion < 3 && this.config.storageBackend === "cow") this.commit();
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
      if (auction.status !== "OPEN" || auction.timingPolicyVersion === 2) continue;
      const civil = utcEpochToChicagoCivil(auction.startEpochMs);
      const window = crownAuctionWindow(civil.dateKey, 1);
      this.ledger.auctions.set(auction.id, {
        ...auction,
        timingPolicyVersion: 2,
        scheduledEndEpochMs: window.endEpochMs,
        endEpochMs: window.endEpochMs,
        settlementEpochMs: window.settlementEpochMs,
        extensionsCount: 0,
        revision: auction.revision + 1
      });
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
      this.commit();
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
  commit(allowIfFrozen = false, persistencePhase = "FINAL") {
    if (this.ledger.corrupted) {
      throw new EconomyError("READ_ONLY_MODE", "Cannot commit mutations to corrupted ledger");
    }
    if (this.frozen && !allowIfFrozen) {
      throw new EconomyError("READ_ONLY_MODE", `Cannot commit mutations to frozen gateway: ${this.freezeReason}`);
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
  }
  decommissionBank(adminId) {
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
    }
    return acc;
  }
  getAccount(accountId) {
    return this.ledger.accounts.get(accountId) ?? null;
  }
  updateDisplayName(accountId, newDisplayName) {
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
  }
  clearMilestonePending(accountId) {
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
  }
  // ==========================================
  // TELLER APIS (1:10 RATIO)
  // ==========================================
  /** Operator authorization is enforced by the runtime before invoking this API. */
  configureCrownCalendar(adminId, calendarId, firstChicagoDate, now2 = Date.now()) {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    if (!this.storageManager.isCowEnabled()) return fail("READ_ONLY_MODE", "Crown auctions require the development COW gateway");
    try {
      validateAuctionCalendar({ calendarId, firstChicagoDate, configuredBy: adminId, configuredAt: now2 });
    } catch (error) {
      return fail("INVALID_AMOUNT", String(error));
    }
    return this.locker.withLocks(["global:crown-auction"], () => {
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
  }
  openCrownAuction(now2 = Date.now()) {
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
    const window = crownAuctionWindow(calendar.firstChicagoDate, day);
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
        timingPolicyVersion: 2,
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
  }
  bidCrownAuction(accountId, auctionId, amount, requestSequence, expectedRevision, now2 = Date.now()) {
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
      if (!bidder.bankCardActivated) return fail("READ_ONLY_MODE", "Activate your Bank Card before bidding");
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
      if (previous && previousId !== accountId) {
        if (totalWealth(previous) + auction.currentBid <= this.config.maxBalanceCoins) {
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
      if (auction.timingPolicyVersion !== 2 && auction.endEpochMs - now2 <= 12e4 && auction.extensionsCount < 5) {
        auction.endEpochMs += 18e4;
        auction.extensionsCount++;
      }
      intent.status = "COMMITTED";
      try {
        this.commit();
        return ok({ ...auction });
      } catch (error) {
        return fail("STORAGE_ERROR", `Bid held for recovery: ${String(error)}`);
      }
    });
  }
  settleCrownAuction(auctionId, now2 = Date.now()) {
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
      intent.status = "COMMITTED";
      try {
        this.commit();
        return ok(void 0);
      } catch (error) {
        return fail("STORAGE_ERROR", `Auction settlement held: ${String(error)}`);
      }
    });
  }
  /** Exact observed items/capacity must be prepared before this durable claim boundary. */
  deliverCrownClaim(accountId, claimId, prepared, now2 = Date.now()) {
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
  }
  collectProtectedRefund(accountId, holdId) {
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
  }
  /** Free teller activation; it reserves no stall, column or job storage. */
  activateBankCard(accountId) {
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
  }
  /** Account IDs must be resolved by the authenticated caller; names are never IDs. */
  transferCoins(senderId, recipientId, amountCoins, requestId, expectedRevisions) {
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
  }
  deposit(accountId, diamondCount) {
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
  }
  /** Operator authorization belongs to the native caller. Real diamonds are consumed
   * once behind a durable intent; no personal balance is credited for the same backing. */
  depositRoyalDiamonds(actorAccountId, diamondCount, requestSequence) {
    const blocked = this.checkReady(actorAccountId);
    if (blocked) return blocked;
    if (!this.storageManager.isCowEnabled() || !Number.isSafeInteger(diamondCount) || diamondCount < 1 || !Number.isSafeInteger(diamondCount * 10) || !Number.isSafeInteger(requestSequence) || requestSequence < 1)
      return fail("INVALID_AMOUNT", "A positive whole diamond quantity and fresh request sequence are required");
    return this.locker.withLocks([`acc:${actorAccountId}`, "global:reserve", "global:royal-treasury"], () => {
      const actor = this.ledger.accounts.get(actorAccountId);
      if (!actor) return fail("ACCOUNT_NOT_FOUND", "Operator bank account missing");
      if (requestSequence <= (actor.lastRoyalDepositSequence ?? 0)) return fail("INVALID_AMOUNT", "Royal deposit request already consumed; inspect its audit receipt");
      const old = this.ledger.publicHolds.get(TREASURY_HOLD_ID), credit = diamondCount * 10;
      if (old && (old.kind !== "ROYAL_TREASURY" || old.status !== "HELD")) return fail("CORRUPTED_DATA", "Royal Treasury identity invalid");
      if (!Number.isSafeInteger((old?.coins ?? 0) + credit) || !Number.isSafeInteger((this.ledger.reserveDiamonds + diamondCount) * 10)) return fail("BALANCE_OVERFLOW", "Royal deposit exceeds numeric backing capacity");
      if (this.inventoryPort.countDiamonds(actorAccountId) < diamondCount) return fail("INSUFFICIENT_ITEMS", "Operator inventory lacks the required ordinary diamonds");
      let intent;
      actor.lastRoyalDepositSequence = requestSequence;
      try {
        intent = this.createAndPersistIntent("ROYAL_DEPOSIT", actorAccountId, { diamondCount, requestSequence }, [actorAccountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      let removed;
      try {
        const result = this.inventoryPort.removeDiamonds(actorAccountId, diamondCount);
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
        routeCollectedFee(this.ledger, fee.feeCoins, intent.timestamp);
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
  }
  // ==========================================
  // STALL APIS (CLAIM, RENAME, ABANDON, FORECLOSE)
  // ==========================================
  claimStall(accountId, stallId, displayName, location, options) {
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
        routeCollectedFee(this.ledger, 10, intent.timestamp);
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
  }
  upgradeStall(accountId, stallId, options) {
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
      routeCollectedFee(this.ledger, cost, intent.timestamp);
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
  }
  renameStall(accountId, stallId, newDisplayName) {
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
  }
  /**
   * Abandon safely assigns unsold active lots to owner recovery before releasing stall.
   * Serializes with buyLot by locking all active lot keys in deterministic order.
   */
  abandonStall(accountId, stallId) {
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
  }
  reconcileDrainedStorage() {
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
          quarantinedCount += lot.count;
        }
      }
      const ownerAccountId = stall.ownerAccountId;
      if (foreclosedCount > 0) {
        const capErr = this.checkRecoveryCapacity(ownerAccountId, foreclosedCount);
        if (capErr) return capErr;
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "FORECLOSE_STALL",
          adminId,
          { stallId, ownerAccountId, reason, foreclosedCount, quarantinedCount },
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
  }
  // ==========================================
  // SHOP LISTING APIS (LIST, REPRICE, DELIST, BUY)
  // ==========================================
  listLot(sellerAccountId, stallId, item2, priceCoins, count) {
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
      const support = this.inventoryPort.isSupportedItem(item2);
      if (!support.supported) {
        return fail("ITEM_TYPE_UNSUPPORTED", support.reason ?? "Item type is unsupported for economy listing");
      }
      const preview = this.inventoryPort.createPreview(item2);
      const lotId = this.generateLotId();
      const escrowSlotKey = `esc_${stallId}_${lotId}`;
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "LIST",
          sellerAccountId,
          { stallId, lotId, escrowSlotKey, priceCoins, count },
          [sellerAccountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist list intent: ${String(err)}`);
      }
      try {
        this.escrowPort.reserve(escrowSlotKey, stallId);
      } catch (error) {
        if (error instanceof EscrowCapacityError) {
          intent.status = "FAILED";
          intent.failureReason = error.message;
          try {
            this.commit();
          } catch (failure) {
            return fail("STORAGE_ERROR", `Failed to record full storage: ${String(failure)}`);
          }
          return fail("ESCROW_ERROR", error.message);
        }
        this.quarantineOperation(intent, `Storage reservation failed: ${String(error)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("ESCROW_ERROR", `Storage reservation failed; listing held: ${String(error)}`);
      }
      let removal;
      try {
        removal = this.inventoryPort.removeItem(sellerAccountId, (it) => it === item2, count);
      } catch (err) {
        this.freezeGateway(`removeItem threw unexpectedly during listLot: ${String(err)}`);
        this.quarantineOperation(intent, `Item removal threw unexpectedly: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", `Item removal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      if (!removal.success || !removal.item) {
        try {
          this.escrowPort.release(escrowSlotKey);
        } catch (error) {
          this.freezeGateway(`Reservation release failed: ${String(error)}`);
        }
        intent.status = "FAILED";
        intent.failureReason = removal.errorReason ?? "Failed to remove item from seller inventory";
        try {
          this.commit();
        } catch (_) {
        }
        return fail("INSUFFICIENT_ITEMS", removal.errorReason ?? "Failed to remove item from seller inventory");
      }
      try {
        this.escrowPort.deposit(escrowSlotKey, removal.item);
      } catch (err) {
        this.freezeGateway(`escrow deposit threw unexpectedly during listLot: ${String(err)}`);
        this.quarantineOperation(intent, `Escrow deposit threw unexpectedly: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      const lotRecord = {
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
  }
  repriceLot(sellerAccountId, lotId, newPriceCoins, expectedRevision) {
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
  }
  delistLot(sellerAccountId, lotId, expectedRevision) {
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;
    const preliminary = this.ledger.lots.get(lotId);
    if (!preliminary) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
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
  }
  claimNextSaleAnnouncement() {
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
      netCoins: fields.unreadSaleNetCoins
    });
    this.saleNoticeSnapshots.set(snapshot, { accountId, acknowledgedSequence: fields.salesAcknowledgedSequence });
    return snapshot;
  }
  acknowledgeSaleNotice(accountId, snapshot) {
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
    const tax = calculateSalesTax(gross, seller.marketTaxRemainder ?? 0, this.ledger.monetary.lotteryPotCoins);
    if (checkedCoinSum([seller.coins, seller.pendingCoins, tax.netSellerCoins], "seller headroom") > this.config.maxBalanceCoins) {
      throw new Error("Seller earnings exceed balance cap; sale entitlement remains held");
    }
    const next = {
      ...seller,
      pendingCoins: checkedCoinSum([seller.pendingCoins, tax.netSellerCoins], "seller pending"),
      lifetimeSalesCoins: checkedCoinSum([seller.lifetimeSalesCoins, gross], "lifetime gross"),
      marketTaxRemainder: tax.nextCarry,
      revision: checkedCoinSum([seller.revision, 1], "seller revision"),
      updatedAt: Date.now()
    };
    const receipt = appendCompletedSale(next, {
      saleId: operation.opId,
      buyerDisplayName: String(details.buyerDisplayName ?? operation.initiatorAccountId),
      itemDisplayName: String(details.itemDisplayName ?? "Market item"),
      bundleCount: Number(details.count),
      grossCoins: gross,
      taxCoins: tax.taxCoins,
      netCoins: tax.netSellerCoins,
      timestamp: Date.now()
    });
    Object.assign(seller, next);
    this.ledger.publicHolds.delete(hold.holdId);
    this.ledger.monetary.publicHeldCoins -= gross;
    routeCollectedFee(this.ledger, tax.taxCoins, operation.timestamp);
    details.saleCompleted = true;
    details.saleReceipt = receipt;
  }
  buyLot(buyerAccountId, lotId, options) {
    const buyerBlocked = this.checkReady(buyerAccountId);
    if (buyerBlocked) return buyerBlocked;
    const prelimLot = this.ledger.lots.get(lotId);
    if (!prelimLot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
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
  claimRecoveryItem(accountId, recoveryId) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    const preliminary = this.ledger.recoveries.get(recoveryId);
    if (!preliminary) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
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
  }
  reviewRecoveryIncident(adminId, recoveryId, action) {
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
      if (action === "APPROVE") {
        if (!rec.escrowSlotKey || !this.escrowPort.has(rec.escrowSlotKey)) {
          return fail(
            "QUARANTINE_ERROR",
            `Cannot approve recovery entry '${recoveryId}': absent proven untouched existing escrow item`
          );
        }
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("ADMIN_TAKE", adminId, { recoveryId, action });
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist review intent: ${String(err)}`);
      }
      rec.status = action === "APPROVE" ? "PENDING" : "WRITTEN_OFF";
      rec.reason = `${rec.reason} [REVIEWED: ${action} by ${adminId}]`;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit incident review: ${String(err)}`);
      }
      return ok(rec);
    });
  }
  // ==========================================
  // BACKED ADMIN GIVE / TAKE
  // ==========================================
  adminGiveCoins(adminId, targetAccountId, amount, reason) {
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
  }
  adminTakeCoins(adminId, targetAccountId, amount, reason) {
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
  sanitizeDisplayName(name2) {
    const trimmed = name2.trim().replace(/§[0-9a-fk-or]/gi, "");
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
  validateKey(key3) {
    if (typeof key3 !== "string" || key3.length === 0) {
      throw new Error("Storage key must be a non-empty string");
    }
    if (key3.includes("\0")) {
      throw new Error(`Storage key '${key3}' contains invalid characters`);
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
    const available2 = typeof world.getDynamicPropertyIds === "function";
    if (mode === "native-v1") {
      if (!available2) throw new Error("Native storage enumeration is required for this world");
      return true;
    }
    this.getIndex();
    return available2;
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
      const key3 = id.slice(_WorldStoragePort.PREFIX.length);
      this.validateKey(key3);
      return key3;
    });
  }
  loadShard(key3) {
    this.validateKey(key3);
    this.nativeIndexAvailable();
    const val = world.getDynamicProperty(_WorldStoragePort.PREFIX + key3);
    if (val === void 0) return null;
    if (typeof val !== "string") throw new Error(`Corrupted non-string shard '${key3}'`);
    return val;
  }
  saveShard(key3, data) {
    this.validateKey(key3);
    if (typeof data !== "string") {
      throw new Error(`Data for shard '${key3}' must be a string`);
    }
    const bytes = _WorldStoragePort.getUtf8Bytes(data);
    if (bytes > _WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard '${key3}' exceeds ${_WorldStoragePort.MAX_SHARD_BYTES} UTF-8 byte limit (${bytes} bytes)`);
    }
    if (this.nativeIndexAvailable()) {
      this.publishNativeIndexMode();
      world.setDynamicProperty(_WorldStoragePort.PREFIX + key3, data);
      return;
    }
    const index2 = this.getIndex();
    if (!index2.includes(key3)) {
      index2.push(key3);
      if (_WorldStoragePort.getUtf8Bytes(JSON.stringify(index2)) > _WorldStoragePort.MAX_SHARD_BYTES) {
        throw new Error("Shard index capacity exhausted before write");
      }
    }
    world.setDynamicProperty(_WorldStoragePort.PREFIX + key3, data);
    if (!this.getIndex().includes(key3)) {
      this.saveIndex(index2);
    }
  }
  deleteShard(key3) {
    this.validateKey(key3);
    if (this.nativeIndexAvailable()) {
      this.publishNativeIndexMode();
      world.setDynamicProperty(_WorldStoragePort.PREFIX + key3, void 0);
      return;
    }
    const index2 = this.getIndex();
    world.setDynamicProperty(_WorldStoragePort.PREFIX + key3, void 0);
    if (index2.includes(key3)) {
      const updated = index2.filter((k) => k !== key3);
      this.saveIndex(updated);
    }
  }
  listShardKeys(prefix) {
    const index2 = this.nativeIndexAvailable() ? this.nativeKeys() : this.getIndex();
    if (prefix === void 0 || prefix === null || prefix === "") {
      return [...index2];
    }
    if (typeof prefix !== "string") {
      throw new Error("Storage key prefix must be a string");
    }
    return index2.filter((k) => k.startsWith(prefix));
  }
};

// server-addons/economy/src/runtime/inventory.ts
import {
  world as world2,
  system,
  ItemStack
} from "@minecraft/server";
var MinecraftInventory = class {
  activeBindings = /* @__PURE__ */ new Map();
  getPlayer(holderId) {
    if (!holderId || typeof holderId !== "string") {
      throw new Error("Invalid holderId: account ID must be a non-empty string");
    }
    const matching = [];
    for (const p of world2.getAllPlayers()) {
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
    const worldPlayerId = world2.getDynamicProperty(`bedrock_econ:account_binding:${holderId}`);
    if (typeof worldPlayerId === "string" && worldPlayerId !== player.id) {
      throw new Error(`Conflicting world reverse binding for account ${holderId}`);
    }
    const worldAccountId = world2.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`);
    if (typeof worldAccountId === "string" && worldAccountId !== holderId) {
      throw new Error(`Conflicting world reverse binding for player ${player.id}`);
    }
    return player;
  }
  isOrdinaryDiamond(item2) {
    if (!item2 || item2.typeId !== "minecraft:diamond") return false;
    if (item2.nameTag !== void 0 && item2.nameTag !== "") return false;
    const lore = item2.getLore();
    if (lore && lore.length > 0) return false;
    const dpIds = item2.getDynamicPropertyIds();
    if (dpIds && dpIds.length > 0) return false;
    const enchantComp = item2.getComponent("enchantable");
    if (enchantComp && typeof enchantComp.getEnchantments === "function") {
      const enchants = enchantComp.getEnchantments();
      if (enchants && enchants.length > 0) return false;
    }
    const durabilityComp = item2.getComponent("durability");
    if (durabilityComp && typeof durabilityComp.damage === "number" && durabilityComp.damage > 0) return false;
    return true;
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
    this.activeBindings.set(holderId, {
      slot,
      tick: system.currentTick,
      handle
    });
    return handle;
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
    return {
      typeId: item2.typeId,
      nameTag: item2.nameTag,
      amount: item2.amount,
      damage: durability ? durability.damage : void 0,
      enchantmentsSummary: enchants,
      lore: item2.getLore()
    };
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
    const binding = this.activeBindings.get(holderId);
    if (binding && binding.tick === system.currentTick && itemMatcher(binding.handle)) {
      const actual = inv.container.getItem(binding.slot);
      if (actual && (actual.isStackableWith(binding.handle) || actual.maxAmount === 1 && actual.typeId === binding.handle.typeId) && actual.amount >= count) {
        return true;
      }
    }
    let total = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (item2 && itemMatcher(item2)) {
        total += item2.amount;
        if (total >= count) return true;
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
      const binding = this.activeBindings.get(holderId);
      if (!binding) {
        return { success: false, errorReason: "NO_ACTIVE_BINDING" };
      }
      if (binding.tick !== system.currentTick) {
        this.activeBindings.delete(holderId);
        return { success: false, errorReason: "SELECTION_EXPIRED" };
      }
      if (!matcherOrSlot(binding.handle)) {
        return { success: false, errorReason: "MATCHER_MISMATCH" };
      }
      targetSlot = binding.slot;
      expectedHandle = binding.handle;
    }
    this.activeBindings.delete(holderId);
    if (targetSlot < 0 || targetSlot >= inv.container.size) {
      return { success: false, errorReason: "ITEM_NOT_FOUND" };
    }
    const currentStack = inv.container.getItem(targetSlot);
    if (!currentStack) {
      return { success: false, errorReason: "SLOT_EMPTY" };
    }
    if (expectedHandle) {
      if (currentStack.typeId !== expectedHandle.typeId || !currentStack.isStackableWith(expectedHandle) && currentStack.maxAmount !== 1) {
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

// server-addons/economy/src/runtime/civic_zones.ts
import { world as world3, system as system2, ScriptEventSource } from "@minecraft/server";
var CIVIC_KEY = "bedrock_econ:civic_zones_v1";
function contains(zone, dimension, p) {
  return zone.dimension === dimension && p.x >= zone.min.x && p.x <= zone.max.x && p.y >= zone.min.y && p.y <= zone.max.y && p.z >= zone.min.z && p.z <= zone.max.z;
}
function validateCivicZones(value) {
  if (!Array.isArray(value) || value.length > 24) throw Error("Civic registry must contain at most 24 zones");
  const ids = /* @__PURE__ */ new Set();
  let towns = 0;
  for (const z of value) {
    if (!z || typeof z.id !== "string" || !/^civic:[a-z0-9_]+$/.test(z.id) || ids.has(z.id) || !["town", "arena", "gazebo", "nether_hub", "bounty", "map"].includes(z.kind) || typeof z.name !== "string" || z.name.length > 48 || !["minecraft:overworld", "minecraft:nether", "minecraft:the_end"].includes(z.dimension) || ![z.min, z.max].every((p) => p && [p.x, p.y, p.z].every(Number.isSafeInteger)) || ["x", "y", "z"].some((k) => z.min[k] > z.max[k]) || z.max.x - z.min.x > 4095 || z.max.z - z.min.z > 4095 || z.min.y < -64 || z.max.y > 319 || Math.max(Math.abs(z.min.x), Math.abs(z.max.x), Math.abs(z.min.z), Math.abs(z.max.z)) > 29999e3 || !Array.isArray(z.fixtures) || z.fixtures.length > 16) throw Error("Invalid civic zone");
    ids.add(z.id);
    if (z.kind === "town" && ++towns > 1) throw Error("Only one manually bounded central town is supported");
    for (const f of z.fixtures) if (![f.x, f.y, f.z].every(Number.isSafeInteger) || !contains(z, z.dimension, f) || !["lottery", "bounty", "map"].includes(f.service) || !/^minecraft:[a-z_]+$/.test(f.typeId)) throw Error("Invalid exact civic fixture");
  }
  return value;
}
function civicZones() {
  const raw = world3.getDynamicProperty(CIVIC_KEY);
  return raw === void 0 ? [] : validateCivicZones(JSON.parse(String(raw)));
}
var PENDING_KEY = CIVIC_KEY + "_pending";
function townAt(dimension, p) {
  return civicZones().find((z) => z.kind === "town" && contains(z, dimension, p));
}

// server-addons/economy/src/core/streak_powers.ts
var STREAK_TIER_WIND_TRAIL_MIN = 3;
var STREAK_TIER_RAMPAGE_MIN = 5;
var STREAK_TIER_THUNDERCLAP_MIN = 7;
var ASCENSION_STREAK_THRESHOLD = 10;
var ASCENSION_JACKPOT_TREASURY_COINS = 200;
var CIVIC_BOUNTY_RAMPAGE_COINS = 50;
var MAX_PLAYER_BOUNTY_ON_HEAD_COINS = 50;
var TIER_3_KILL_SPEED_LEVEL = 1;
var TIER_3_KILL_SPEED_DURATION_SECONDS = 5;
var TIER_5_PASSIVE_SPEED_LEVEL = 1;
var TIER_5_FLAME_STRIKES_DURATION_SECONDS = 2.5;
var TIER_5_KILL_ABSORPTION_HEARTS = 2;
var TIER_5_KILL_ABSORPTION_HP = 4;
var TIER_5_KILL_ABSORPTION_DURATION_SECONDS = 30;
var TIER_7_THUNDERCLAP_SLOWNESS_LEVEL = 1;
var TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS = 1.5;
var PHOENIX_HP_RESTORED = 8;
var PHOENIX_SPEED_LEVEL = 2;
var PHOENIX_SPEED_DURATION_SECONDS = 4;
var PHOENIX_KNOCKBACK_BLOCKS = 5;
var PHOENIX_SOUND_CUE = "TEMPLE_GONG";
var HUNTER_RADAR_INTERVAL_NORMAL_SECONDS = 30;
var HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS = 5;
var ASCENSION_ANNOUNCEMENT_TEMPLATE = "\xA76[ASCENSION] {player} has achieved a 10-Kill Gladiator Ascension!";
var RAMPAGE_ANNOUNCEMENT_TEMPLATE = "\xA7c[RAMPAGE] {player} is on a 5-Kill Rampage! A 50-Coin Civic Bounty has been issued!";
var KILLING_SPREE_ANNOUNCEMENT_TEMPLATE = "\xA7e[STREAK] {player} is on a 3-Kill Streak!";
var PHOENIX_ANNOUNCEMENT_TEMPLATE = "\xA76[PHOENIX] Phoenix Defiance activated! Fatal blow intercepted for {player}.";
var StreakPowersError = class extends Error {
  code;
  constructor(code, message) {
    super(`[StreakPowers:${code}] ${message}`);
    this.name = "StreakPowersError";
    this.code = code;
  }
};
function formatAscensionAnnouncement(playerName) {
  const safeName = playerName.trim() || "Unknown Fighter";
  return ASCENSION_ANNOUNCEMENT_TEMPLATE.replace("{player}", safeName);
}
function formatRampageAnnouncement(playerName) {
  const safeName = playerName.trim() || "Unknown Fighter";
  return RAMPAGE_ANNOUNCEMENT_TEMPLATE.replace("{player}", safeName);
}
function formatKillingSpreeAnnouncement(playerName) {
  const safeName = playerName.trim() || "Unknown Fighter";
  return KILLING_SPREE_ANNOUNCEMENT_TEMPLATE.replace("{player}", safeName);
}
function formatPhoenixAnnouncement(playerName) {
  const safeName = playerName.trim() || "Unknown Fighter";
  return PHOENIX_ANNOUNCEMENT_TEMPLATE.replace("{player}", safeName);
}
function createInitialStreakState(accountId, displayName = "") {
  if (!accountId || typeof accountId !== "string" || accountId.trim().length === 0) {
    throw new StreakPowersError("INVALID_ACCOUNT_ID", "accountId must be a non-empty string");
  }
  return Object.freeze({
    accountId: accountId.trim(),
    displayName: typeof displayName === "string" ? displayName.trim() : "",
    currentStreak: 0,
    killStreakBest: 0,
    slayerKillsTotal: 0,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: false,
    totalAscensions: 0
  });
}
function evaluateEffectivePowers(streak, inArena, phoenixConsumed = false) {
  const safeStreak = typeof streak === "number" && Number.isSafeInteger(streak) ? Math.max(0, streak) : 0;
  if (inArena) {
    return Object.freeze({
      streak: safeStreak,
      inArena: true,
      speedBuffLevel: 0,
      hasNightVision: false,
      flameStrikesEnabled: false,
      flameStrikesDurationSeconds: 0,
      thunderclapCritsEnabled: false,
      thunderclapSlownessLevel: 0,
      thunderclapSlownessDurationSeconds: 0,
      onKillSpeedLevel: 0,
      onKillSpeedDurationSeconds: 0,
      onKillHungerRefill: false,
      onKillSaturationRefill: false,
      onKillAbsorptionHearts: 0,
      onKillAbsorptionHp: 0,
      onKillAbsorptionDurationSeconds: 0,
      phoenixDefianceEligible: false,
      hunterRadarIntervalSeconds: HUNTER_RADAR_INTERVAL_NORMAL_SECONDS,
      whiteWindTrail: false,
      fieryAura: false,
      civicBountyQualified: false
    });
  }
  const tier3Plus = safeStreak >= STREAK_TIER_WIND_TRAIL_MIN;
  const tier5Plus = safeStreak >= STREAK_TIER_RAMPAGE_MIN;
  const tier7Plus = safeStreak >= STREAK_TIER_THUNDERCLAP_MIN;
  return Object.freeze({
    streak: safeStreak,
    inArena: false,
    // Active buffs while streak maintained
    speedBuffLevel: tier5Plus ? TIER_5_PASSIVE_SPEED_LEVEL : 0,
    hasNightVision: tier5Plus,
    // Passive combat powers
    flameStrikesEnabled: tier5Plus,
    flameStrikesDurationSeconds: tier5Plus ? TIER_5_FLAME_STRIKES_DURATION_SECONDS : 0,
    thunderclapCritsEnabled: tier7Plus,
    thunderclapSlownessLevel: tier7Plus ? TIER_7_THUNDERCLAP_SLOWNESS_LEVEL : 0,
    thunderclapSlownessDurationSeconds: tier7Plus ? TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS : 0,
    // On-kill powers
    // At streak 3-4, kill grants 5s Speed I. At streak 5+, permanent Speed I is already active.
    onKillSpeedLevel: tier3Plus && !tier5Plus ? TIER_3_KILL_SPEED_LEVEL : 0,
    onKillSpeedDurationSeconds: tier3Plus && !tier5Plus ? TIER_3_KILL_SPEED_DURATION_SECONDS : 0,
    onKillHungerRefill: tier3Plus,
    onKillSaturationRefill: tier3Plus,
    onKillAbsorptionHearts: tier5Plus ? TIER_5_KILL_ABSORPTION_HEARTS : 0,
    onKillAbsorptionHp: tier5Plus ? TIER_5_KILL_ABSORPTION_HP : 0,
    onKillAbsorptionDurationSeconds: tier5Plus ? TIER_5_KILL_ABSORPTION_DURATION_SECONDS : 0,
    // Lifeline: eligible if streak >= 7 and not yet consumed
    phoenixDefianceEligible: tier7Plus && !phoenixConsumed,
    // Hunter Radar Overdrive: accelerates from 30s to 5s at streak 7+
    hunterRadarIntervalSeconds: tier7Plus ? HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS : HUNTER_RADAR_INTERVAL_NORMAL_SECONDS,
    // Cosmetics & Civics
    whiteWindTrail: tier3Plus,
    fieryAura: tier5Plus,
    civicBountyQualified: tier5Plus
  });
}
function evaluateMeleeHit(streak, inArena, isJumpCrit) {
  if (inArena) {
    return Object.freeze({
      inArena: true,
      igniteEnemies: false,
      igniteDurationSeconds: 0,
      inflictSlowness: false,
      slownessLevel: 0,
      slownessDurationSeconds: 0
    });
  }
  const safeStreak = typeof streak === "number" && Number.isSafeInteger(streak) ? Math.max(0, streak) : 0;
  const flameStrikes = safeStreak >= STREAK_TIER_RAMPAGE_MIN;
  const thunderclap = safeStreak >= STREAK_TIER_THUNDERCLAP_MIN && Boolean(isJumpCrit);
  return Object.freeze({
    inArena: false,
    igniteEnemies: flameStrikes,
    igniteDurationSeconds: flameStrikes ? TIER_5_FLAME_STRIKES_DURATION_SECONDS : 0,
    inflictSlowness: thunderclap,
    slownessLevel: thunderclap ? TIER_7_THUNDERCLAP_SLOWNESS_LEVEL : 0,
    slownessDurationSeconds: thunderclap ? TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS : 0
  });
}
function canTriggerPhoenix(state, inArena) {
  if (inArena) return false;
  return state.currentStreak >= STREAK_TIER_THUNDERCLAP_MIN && state.phoenixAvailable && !state.phoenixConsumedThisStreak;
}
function processPhoenixLifeline(state, inArena) {
  if (inArena) {
    return Object.freeze({
      triggered: false,
      reason: "SUPPRESSED_IN_ARENA",
      updatedState: state
    });
  }
  if (state.currentStreak < STREAK_TIER_THUNDERCLAP_MIN) {
    return Object.freeze({
      triggered: false,
      reason: "INSUFFICIENT_STREAK",
      updatedState: state
    });
  }
  if (state.phoenixConsumedThisStreak || !state.phoenixAvailable) {
    return Object.freeze({
      triggered: false,
      reason: "ALREADY_CONSUMED_THIS_STREAK",
      updatedState: state
    });
  }
  const updatedState = Object.freeze({
    accountId: state.accountId,
    displayName: state.displayName,
    currentStreak: state.currentStreak,
    killStreakBest: state.killStreakBest,
    slayerKillsTotal: state.slayerKillsTotal,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: true,
    totalAscensions: state.totalAscensions,
    ...state.lastAscensionTimestamp !== void 0 ? { lastAscensionTimestamp: state.lastAscensionTimestamp } : {}
  });
  return Object.freeze({
    triggered: true,
    updatedState,
    effects: Object.freeze({
      damageIntercepted: true,
      hpRestored: PHOENIX_HP_RESTORED,
      speedLevel: PHOENIX_SPEED_LEVEL,
      speedDurationSeconds: PHOENIX_SPEED_DURATION_SECONDS,
      knockbackPushBlocks: PHOENIX_KNOCKBACK_BLOCKS,
      soundCue: PHOENIX_SOUND_CUE,
      announcement: formatPhoenixAnnouncement(state.displayName || state.accountId)
    })
  });
}
function processStreakReset(state, cause) {
  const previousStreak = state.currentStreak;
  const newBest = Math.max(state.killStreakBest, previousStreak);
  const newState = Object.freeze({
    accountId: state.accountId,
    displayName: state.displayName,
    currentStreak: 0,
    killStreakBest: newBest,
    slayerKillsTotal: state.slayerKillsTotal,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: false,
    totalAscensions: state.totalAscensions,
    ...state.lastAscensionTimestamp !== void 0 ? { lastAscensionTimestamp: state.lastAscensionTimestamp } : {}
  });
  const effectivePowers = evaluateEffectivePowers(0, false, false);
  return Object.freeze({
    resetOccurred: previousStreak > 0,
    cause,
    previousStreak,
    newState,
    effectivePowers
  });
}
function processWildernessBountyKill(state, context) {
  if (context.inArena) {
    return Object.freeze({
      success: false,
      ineligibleReason: "ARENA_MATCH_ISOLATED",
      previousState: state,
      newState: state,
      killRewards: null,
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: false,
      ascensionResult: null,
      effectivePowers: evaluateEffectivePowers(state.currentStreak, true, state.phoenixConsumedThisStreak)
    });
  }
  if (!context.isEligibleWildernessBounty) {
    return Object.freeze({
      success: false,
      ineligibleReason: "NOT_ELIGIBLE_WILDERNESS_BOUNTY",
      previousState: state,
      newState: state,
      killRewards: null,
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: false,
      ascensionResult: null,
      effectivePowers: evaluateEffectivePowers(state.currentStreak, false, state.phoenixConsumedThisStreak)
    });
  }
  if (context.killerAccountId === context.victimAccountId) {
    return Object.freeze({
      success: false,
      ineligibleReason: "SELF_KILL_DISALLOWED",
      previousState: state,
      newState: state,
      killRewards: null,
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: false,
      ascensionResult: null,
      effectivePowers: evaluateEffectivePowers(state.currentStreak, false, state.phoenixConsumedThisStreak)
    });
  }
  const previousStreak = state.currentStreak;
  const newStreak = previousStreak + 1;
  const newSlayerKills = state.slayerKillsTotal + 1;
  const newBestStreak = Math.max(state.killStreakBest, newStreak);
  const isKillingSpree = newStreak === STREAK_TIER_WIND_TRAIL_MIN;
  const isRampage = newStreak === STREAK_TIER_RAMPAGE_MIN;
  const isAscension = newStreak >= ASCENSION_STREAK_THRESHOLD;
  const killerName = context.killerDisplayName.trim() || state.displayName.trim() || state.accountId;
  const killingSpreeAnnouncement = isKillingSpree ? formatKillingSpreeAnnouncement(killerName) : null;
  const rampageAnnouncement = isRampage ? formatRampageAnnouncement(killerName) : null;
  const civicBountyStaked = isRampage;
  const civicBountyAmount = isRampage ? CIVIC_BOUNTY_RAMPAGE_COINS : 0;
  let phoenixAvailable = state.phoenixAvailable;
  let phoenixConsumedThisStreak = state.phoenixConsumedThisStreak;
  if (newStreak >= STREAK_TIER_THUNDERCLAP_MIN && !phoenixConsumedThisStreak) {
    phoenixAvailable = true;
  }
  let killRewards = null;
  if (!isAscension) {
    if (newStreak >= STREAK_TIER_RAMPAGE_MIN) {
      killRewards = Object.freeze({
        speedGranted: false,
        // passive speed is already persistent at streak 5+
        speedLevel: 0,
        speedDurationSeconds: 0,
        hungerRefilled: true,
        saturationRefilled: true,
        absorptionGranted: true,
        absorptionHearts: TIER_5_KILL_ABSORPTION_HEARTS,
        absorptionHp: TIER_5_KILL_ABSORPTION_HP,
        absorptionDurationSeconds: TIER_5_KILL_ABSORPTION_DURATION_SECONDS,
        absorptionRefreshOnly: true
        // refreshes duration, does not stack infinitely
      });
    } else if (newStreak >= STREAK_TIER_WIND_TRAIL_MIN) {
      killRewards = Object.freeze({
        speedGranted: true,
        speedLevel: TIER_3_KILL_SPEED_LEVEL,
        speedDurationSeconds: TIER_3_KILL_SPEED_DURATION_SECONDS,
        hungerRefilled: true,
        saturationRefilled: true,
        absorptionGranted: false,
        absorptionHearts: 0,
        absorptionHp: 0,
        absorptionDurationSeconds: 0,
        absorptionRefreshOnly: false
      });
    }
  }
  if (isAscension) {
    const rawCivicBounty = context.activeCivicBountyOnKiller;
    const civicBountySwept = typeof rawCivicBounty === "number" && Number.isSafeInteger(rawCivicBounty) ? Math.max(0, Math.min(rawCivicBounty, CIVIC_BOUNTY_RAMPAGE_COINS)) : 0;
    const rawPlayerBounty = context.activePlayerBountyOnKiller;
    const playerBountySwept = typeof rawPlayerBounty === "number" && Number.isSafeInteger(rawPlayerBounty) ? Math.max(0, Math.min(rawPlayerBounty, MAX_PLAYER_BOUNTY_ON_HEAD_COINS)) : 0;
    const treasuryJackpotCoins = ASCENSION_JACKPOT_TREASURY_COINS;
    const totalCoinsAwarded = treasuryJackpotCoins + civicBountySwept + playerBountySwept;
    const globalAnnouncement = formatAscensionAnnouncement(killerName);
    const hallOfFameEntry = Object.freeze({
      inductionId: `hof_${state.accountId}_${context.timestamp}`,
      accountId: state.accountId,
      displayName: killerName,
      timestamp: context.timestamp,
      streakRetired: ASCENSION_STREAK_THRESHOLD,
      treasuryRewardCoins: treasuryJackpotCoins,
      civicBountySweptCoins: civicBountySwept,
      playerBountySweptCoins: playerBountySwept,
      totalCoinsAwarded,
      slayerKillsTotal: newSlayerKills,
      ascensionNumber: state.totalAscensions + 1
    });
    const hasBountiesToClear = civicBountySwept > 0 || playerBountySwept > 0;
    const ascensionResult = Object.freeze({
      achieved: true,
      treasuryJackpotCoins,
      civicBountySweptCoins: civicBountySwept,
      playerBountySweptCoins: playerBountySwept,
      totalCoinsAwarded,
      globalAnnouncement,
      hallOfFameEntry,
      activeBountiesCleared: hasBountiesToClear
    });
    const retiredState = Object.freeze({
      accountId: state.accountId,
      displayName: killerName,
      currentStreak: 0,
      killStreakBest: Math.max(newBestStreak, ASCENSION_STREAK_THRESHOLD),
      slayerKillsTotal: newSlayerKills,
      phoenixAvailable: false,
      phoenixConsumedThisStreak: false,
      totalAscensions: state.totalAscensions + 1,
      lastAscensionTimestamp: context.timestamp
    });
    const effectivePowers2 = evaluateEffectivePowers(0, false, false);
    return Object.freeze({
      success: true,
      previousState: state,
      newState: retiredState,
      killRewards: null,
      // retired upon Ascension
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: true,
      ascensionResult,
      effectivePowers: effectivePowers2
    });
  }
  const advancedState = Object.freeze({
    accountId: state.accountId,
    displayName: killerName,
    currentStreak: newStreak,
    killStreakBest: newBestStreak,
    slayerKillsTotal: newSlayerKills,
    phoenixAvailable,
    phoenixConsumedThisStreak,
    totalAscensions: state.totalAscensions,
    ...state.lastAscensionTimestamp !== void 0 ? { lastAscensionTimestamp: state.lastAscensionTimestamp } : {}
  });
  const effectivePowers = evaluateEffectivePowers(newStreak, false, phoenixConsumedThisStreak);
  return Object.freeze({
    success: true,
    previousState: state,
    newState: advancedState,
    killRewards,
    isKillingSpree,
    killingSpreeAnnouncement,
    isRampage,
    rampageAnnouncement,
    civicBountyStaked,
    civicBountyAmount,
    isAscension: false,
    ascensionResult: null,
    effectivePowers
  });
}

// server-addons/economy/src/runtime/owned_combat_effects.ts
import { system as system3 } from "@minecraft/server";
var PROPERTY = "economy:combat_effect_leases";
var BOOT = `combat_${Date.now()}_${Math.random().toString(36).slice(2)}`;
var OwnedCombatEffects = class {
  constructor(player, boot, tick) {
    this.player = player;
    this.boot = boot;
    this.tick = tick;
  }
  read() {
    if (!this.player.isValid) throw Error("Combat effect owner is offline");
    const raw = this.player.getDynamicProperty(PROPERTY);
    if (raw === void 0) return [];
    if (typeof raw !== "string" || raw.length > 8e3) throw Error("Invalid combat effect ownership");
    const state = JSON.parse(raw);
    if (state.version !== 1 || !Array.isArray(state.leases) || state.leases.length > 8 || new Set(state.leases.map((v) => v.id)).size !== state.leases.length) throw Error("Invalid combat effect ownership");
    for (const lease of state.leases) {
      if (!["speed", "night_vision", "absorption", "slowness"].includes(lease.id) || !lease.boot || !["INTENT", "APPLIED"].includes(lease.status) || !Number.isSafeInteger(lease.expires) || !Number.isSafeInteger(lease.amplifier) || lease.amplifier < 0 || lease.amplifier > 255 || lease.baseline && (!Number.isSafeInteger(lease.baseline.expires) || !Number.isSafeInteger(lease.baseline.amplifier) || lease.baseline.amplifier < 0 || lease.baseline.amplifier > 255)) throw Error("Invalid combat effect lease");
    }
    return state.leases;
  }
  save(leases) {
    this.player.setDynamicProperty(PROPERTY, leases.length ? JSON.stringify({ version: 1, leases }) : void 0);
  }
  observation(id) {
    const value = this.player.getEffect(id);
    if (value && (!Number.isSafeInteger(value.amplifier) || !Number.isSafeInteger(value.duration) || value.duration < 0)) throw Error("Invalid native effect");
    return value;
  }
  owns(lease, current, now2) {
    return lease.boot === this.boot && lease.status === "APPLIED" && !!current && current.amplifier === lease.amplifier && Math.abs(current.duration - Math.max(0, lease.expires - now2)) <= 2;
  }
  apply(id, ticks, amplifier, refreshShield = false) {
    if (!["speed", "night_vision", "absorption", "slowness"].includes(id)) throw Error("Unsupported owned combat effect");
    if (!Number.isSafeInteger(ticks) || ticks <= 0 || ticks > 2e7 || !Number.isSafeInteger(amplifier) || amplifier < 0 || amplifier > 255) throw Error("Invalid requested combat effect");
    this.maintain();
    const now2 = this.tick(), leases = this.read(), old = leases.find((v) => v.id === id), current = this.observation(id);
    if (old && (old.boot !== this.boot || old.status !== "APPLIED")) throw Error("Combat effect ownership needs recovery");
    if (old && current?.amplifier === old.amplifier && !this.owns(old, current, now2)) {
      old.status = "INTENT";
      this.save(leases);
      throw Error("Combat effect duration changed; ownership needs recovery");
    }
    if (current && (current.amplifier > amplifier || current.amplifier === amplifier && current.duration >= ticks && !refreshShield)) return;
    const baseline = old && this.owns(old, current, now2) ? old.baseline : current ? { amplifier: current.amplifier, expires: now2 + current.duration } : void 0;
    const duration = Math.max(ticks, current?.amplifier === amplifier ? current.duration : 0);
    const lease = { id, boot: this.boot, status: "INTENT", amplifier, expires: now2 + duration, ...baseline ? { baseline } : {} };
    const next = leases.filter((v) => v.id !== id);
    next.push(lease);
    if (next.length > 8) throw Error("Combat effect lease capacity exceeded");
    this.save(next);
    if (refreshShield && id === "absorption" && current) {
      this.player.removeEffect(id);
      if (this.observation(id)) throw Error("Absorption reset not observed");
    }
    this.player.addEffect(id, duration, { amplifier, showParticles: true });
    const observed = this.observation(id);
    if (!observed || observed.amplifier !== amplifier || Math.abs(observed.duration - duration) > 2) throw Error("Combat effect write not observed");
    lease.status = "APPLIED";
    this.save(next);
  }
  suppress(id) {
    const leases = this.read(), lease = leases.find((v) => v.id === id);
    if (!lease) return;
    const current = this.observation(id), now2 = this.tick();
    if (lease.boot !== this.boot || lease.status !== "APPLIED") {
      if (current || lease.baseline) throw Error("Combat effect ownership needs recovery before arena admission");
      this.save(leases.filter((v) => v !== lease));
      return;
    }
    if (current && !this.owns(lease, current, now2)) {
      if (current.amplifier === lease.amplifier) {
        lease.status = "INTENT";
        this.save(leases);
        throw Error("Combat effect duration changed; ownership needs recovery");
      }
      this.save(leases.filter((v) => v !== lease));
      return;
    }
    lease.status = "INTENT";
    this.save(leases);
    if (current) this.player.removeEffect(id);
    if (lease.baseline && lease.baseline.expires > now2) {
      const duration = lease.baseline.expires - now2;
      this.player.addEffect(id, duration, { amplifier: lease.baseline.amplifier, showParticles: true });
      const restored = this.observation(id);
      if (!restored || restored.amplifier !== lease.baseline.amplifier || Math.abs(restored.duration - duration) > 2) throw Error("External effect restoration not observed");
    }
    this.save(leases.filter((v) => v !== lease));
  }
  /** A confirmed native respawn starts a new life. Never resurrect old baselines. */
  forgetAfterDeath() {
    this.save([]);
  }
  maintain() {
    const now2 = this.tick();
    for (const lease of this.read()) {
      if (lease.boot !== this.boot || lease.status !== "APPLIED") continue;
      if (lease.expires <= now2) this.suppress(lease.id);
    }
  }
};
var controllers = /* @__PURE__ */ new WeakMap();
function combatEffectsFor(player) {
  let controller = controllers.get(player);
  if (!controller) {
    controller = new OwnedCombatEffects(player, BOOT, () => system3.currentTick);
    controllers.set(player, controller);
  }
  return controller;
}

// server-addons/economy/src/runtime/streak_passives.ts
var StreakPassives = class {
  lastPosition = /* @__PURE__ */ new WeakMap();
  cosmetics(player, streak, enabled) {
    const previous = this.lastPosition.get(player), location = player.location, dimension = player.dimension;
    if (!enabled || !location || !dimension || ![location.x, location.y, location.z].every(Number.isFinite)) {
      this.lastPosition.delete(player);
      return;
    }
    this.lastPosition.set(player, { ...location, dimension: dimension.id });
    if (!player.isValid || typeof dimension.spawnParticle !== "function") return;
    const powers = evaluateEffectivePowers(streak, false);
    const moved = previous?.dimension === dimension.id && Math.hypot(location.x - previous.x, location.z - previous.z) > 0.1;
    const emit = (id) => {
      try {
        dimension.spawnParticle(id, { x: location.x, y: location.y + 0.1, z: location.z });
      } catch {
      }
    };
    if (powers.whiteWindTrail && moved) emit("economy:white_wind_trail");
    if (powers.fieryAura) emit("minecraft:basic_flame_particle");
  }
  active = /* @__PURE__ */ new WeakMap();
  update(player, streak, inArena, zoneKnown) {
    if (!Number.isSafeInteger(streak) || streak < 0) throw Error("Invalid passive streak");
    this.cosmetics(player, streak, !inArena && zoneKnown);
    const owned = combatEffectsFor(player);
    if (inArena || !zoneKnown) {
      for (const effect of ["speed", "night_vision", "absorption", "slowness"]) owned.suppress(effect);
      this.active.set(player, false);
      return;
    }
    const entitled = streak >= 5;
    if (!entitled) {
      if (this.active.get(player)) {
        owned.suppress("speed");
        owned.suppress("night_vision");
      }
      this.active.set(player, false);
      return;
    }
    for (const effect of ["speed", "night_vision"]) {
      const existing = player.getEffect(effect);
      if (existing && (existing.amplifier > 0 || existing.amplifier === 0 && existing.duration > 40)) continue;
      owned.apply(effect, 200, 0);
    }
    this.active.set(player, true);
  }
};

// server-addons/economy/src/core/combat_encounters.ts
function validateEncounter(value) {
  if (!value || !value.initiator || !value.defender || value.initiator === value.defender || !Number.isSafeInteger(value.initiatorLife) || value.initiatorLife < 1 || !Number.isSafeInteger(value.defenderLife) || value.defenderLife < 1 || !Number.isSafeInteger(value.startedAt) || value.startedAt < 0 || !Number.isSafeInteger(value.lastHitAt) || value.lastHitAt < value.startedAt) throw Error("Invalid combat encounter evidence");
  return value;
}
var pair = (a, b) => JSON.stringify([a, b].sort());
var CombatEncounters = class {
  live = /* @__PURE__ */ new Map();
  hit(attacker, target, attackerLife, targetLife, now2) {
    const incoming = validateEncounter({ initiator: attacker, defender: target, initiatorLife: attackerLife, defenderLife: targetLife, startedAt: now2, lastHitAt: now2 }), key3 = pair(attacker, target);
    for (const [id, entry] of this.live) if (now2 >= entry.lastHitAt + 1e4) this.live.delete(id);
    const old = this.live.get(key3), sameLife = old && (old.initiator === attacker ? old.initiatorLife === attackerLife && old.defenderLife === targetLife : old.initiatorLife === targetLife && old.defenderLife === attackerLife);
    if (old && sameLife && now2 < old.lastHitAt) throw Error("Combat encounter clock regressed");
    if (old && sameLife && now2 >= old.lastHitAt) {
      this.live.set(key3, { ...old, lastHitAt: now2 });
      return;
    }
    if (!old && this.live.size >= 4096) throw Error("Live encounter capacity reached");
    this.live.set(key3, incoming);
  }
  evidence(a, b, now2) {
    const record = this.live.get(pair(a, b));
    return record && now2 >= record.lastHitAt && now2 < record.lastHitAt + 1e4 ? { ...record } : void 0;
  }
};

// server-addons/economy/src/core/phoenix_recovery.ts
var key = (owner) => `combat:phoenix:${owner}`;
function valid(value, owner) {
  if (!value || value.owner !== owner || !Number.isSafeInteger(value.id) || value.id < 1 || !Number.isSafeInteger(value.lifeSequence) || value.lifeSequence < 1 || !Number.isSafeInteger(value.ascensions) || value.ascensions < 0 || !value.boot || !["ARMED", "CONSUMED", "HELD"].includes(value.status) || value.spentReason !== void 0 && !["USED", "UNCERTAIN_RESTART"].includes(value.spentReason)) throw Error("Invalid Phoenix recovery state");
  return value;
}
var PhoenixRecovery = class {
  constructor(gateway, boot) {
    this.gateway = gateway;
    this.boot = boot;
    if (!boot) throw Error("Phoenix session required");
  }
  current(owner) {
    const value = this.gateway.read(key(owner));
    return value ? valid(value, owner) : void 0;
  }
  arm(owner, now2) {
    const profile2 = this.gateway.read(`combat:profile:${owner}`), life = this.gateway.read(`combat:life:${owner}`);
    if (!profile2 || profile2.arenaMatch || profile2.streak.currentStreak < 7 || !profile2.streak.phoenixAvailable || profile2.streak.phoenixConsumedThisStreak || !life || life.dead) return;
    const existing = this.current(owner);
    if (existing?.lifeSequence === life.sequence && existing.ascensions === profile2.streak.totalAscensions && existing.status === "ARMED" && existing.boot === this.boot) return existing;
    const issuer = `phoenix_arm:${owner}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { life: life.sequence, boot: this.boot }, now: now2 }, (draft) => {
      draft.account(owner);
      const p = draft.data(`combat:profile:${owner}`), l = draft.data(`combat:life:${owner}`);
      if (!p || p.arenaMatch || p.streak.currentStreak < 7 || !p.streak.phoenixAvailable || p.streak.phoenixConsumedThisStreak || !l || l.dead || l.sequence !== life.sequence) throw Error("Phoenix eligibility changed");
      const previous = draft.data(key(owner));
      if (previous) valid(previous, owner);
      const lease = previous?.lifeSequence === life.sequence && previous.ascensions === p.streak.totalAscensions && (previous.status === "CONSUMED" || previous.status === "HELD" || previous.status === "ARMED" && previous.boot !== this.boot) ? { ...previous, status: "CONSUMED", spentReason: previous.spentReason ?? "UNCERTAIN_RESTART" } : { owner, id: (previous?.id ?? 0) + 1, lifeSequence: l.sequence, ascensions: p.streak.totalAscensions, boot: this.boot, status: "ARMED" };
      if (lease.status === "CONSUMED") {
        p.streak = { ...p.streak, phoenixAvailable: false, phoenixConsumedThisStreak: true };
        draft.state(`combat:profile:${owner}`, p);
      }
      draft.state(key(owner), lease);
      return lease;
    });
  }
  authorized(owner) {
    const lease = this.current(owner), life = this.gateway.read(`combat:life:${owner}`), p = this.gateway.read(`combat:profile:${owner}`);
    return !!lease && lease.status === "ARMED" && lease.boot === this.boot && life?.sequence === lease.lifeSequence && !life.dead && !!p && !p.arenaMatch && p.streak.totalAscensions === lease.ascensions && p.streak.currentStreak >= 7 && p.streak.phoenixAvailable && !p.streak.phoenixConsumedThisStreak;
  }
  consume(owner, id, now2) {
    const previous = this.current(owner);
    if (previous?.status === "CONSUMED" && previous.id === id) return;
    const issuer = `phoenix_use:${owner}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { id, boot: this.boot }, now: now2 }, (draft) => {
      draft.account(owner);
      const lease = valid(draft.data(key(owner)), owner), p = draft.data(`combat:profile:${owner}`), life = draft.data(`combat:life:${owner}`);
      if (lease.id !== id || lease.boot !== this.boot || lease.status !== "ARMED" || !p || p.arenaMatch || !life || life.dead || life.sequence !== lease.lifeSequence || p.streak.totalAscensions !== lease.ascensions || !p.streak.phoenixAvailable || p.streak.phoenixConsumedThisStreak) throw Error("Phoenix use is not authorized");
      p.streak = { ...p.streak, phoenixAvailable: false, phoenixConsumedThisStreak: true };
      lease.status = "CONSUMED";
      lease.spentReason = "USED";
      draft.state(`combat:profile:${owner}`, p);
      draft.state(key(owner), lease);
      return { consumed: true };
    });
  }
};

// server-addons/economy/src/core/combat_trophies.ts
var index = (owner) => `combat:trophies:${owner}`;
function validate(record, key3, owner) {
  if (!record || record.key !== key3 || record.poster !== owner || !record.target || !record.hunter || !Number.isSafeInteger(record.streak) || record.streak < 0 || !Number.isSafeInteger(record.timestamp) || !["PENDING", "INTENT", "DELIVERED", "HELD"].includes(record.status)) throw Error("Invalid trophy entitlement");
  if (record.receiptId !== void 0 && (!/^T-[1-9]\d{0,15}$/.test(record.receiptId) || !Number.isSafeInteger(Number(record.receiptId.slice(2))))) throw Error("Invalid trophy receipt");
  return record;
}
function queueTrophy(draft, record) {
  if (draft.hold(record.key)) throw Error("Trophy identity already used");
  const ids = draft.data(index(record.poster))?.ids ?? [];
  if (!Array.isArray(ids) || ids.length > 256 || new Set(ids).size !== ids.length) throw Error("Trophy entitlement capacity reached");
  const retained = [];
  for (const key3 of ids) {
    const previous = validate(draft.data(key3), key3, record.poster);
    if (ids.length >= 64 && previous.status === "DELIVERED") draft.removeEmpty(key3);
    else retained.push(key3);
  }
  if (retained.length >= 256) throw Error("Uncollected trophy capacity reached; operator review required");
  const counter = draft.data("combat:trophy_receipts"), serial = counter === void 0 ? 1 : counter.next;
  if (!Number.isSafeInteger(serial) || serial < 1 || !Number.isSafeInteger(serial + 1)) throw Error("Trophy receipt counter needs review");
  const entitlement = validate({ ...record, status: "PENDING", receiptId: `T-${serial}` }, record.key, record.poster);
  draft.state("combat:trophy_receipts", { next: serial + 1 });
  draft.state(record.key, entitlement);
  draft.state(index(record.poster), { ids: [...retained, record.key] });
}

// server-addons/economy/src/runtime/combat_trophies.ts
import { ItemStack as ItemStack2, EquipmentSlot } from "@minecraft/server";

// server-addons/economy/src/core/bounty_engine.ts
var VALID_PLAYER_CONTRIBUTION_AMOUNTS = Object.freeze([10, 20, 30, 40, 50]);
var CANCELLATION_LOCK_DURATION_MS = 4 * 60 * 60 * 1e3;
var BountyEngineError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(`[BountyEngine:${code}] ${message}`);
    this.name = "BountyEngineError";
    this.code = code;
    this.details = details ? deepFreeze4({ ...details }) : void 0;
    Object.freeze(this);
  }
};
function deepFreeze4(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key3 of Object.keys(obj)) {
    const val = obj[key3];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze4(val);
    }
  }
  return obj;
}
function isValidBountyAmount(amount) {
  return typeof amount === "number" && Number.isSafeInteger(amount) && VALID_PLAYER_CONTRIBUTION_AMOUNTS.includes(amount);
}
function calculatePostingFee(principal) {
  if (!isValidBountyAmount(principal)) {
    throw new BountyEngineError(
      "INVALID_BOUNTY_AMOUNT",
      `Bounty principal must be 10, 20, 30, 40, or 50 coins (received: ${principal})`
    );
  }
  return principal / 10;
}
function calculateBountySchedule(postedAtUtcMs) {
  if (!Number.isSafeInteger(postedAtUtcMs) || postedAtUtcMs <= 0) throw new BountyEngineError("INVALID_ARGUMENT", `postedAtUtcMs must be a positive safe integer timestamp: ${postedAtUtcMs}`);
  const civil = utcEpochToChicagoCivil(postedAtUtcMs);
  let firstDate = civil.dateKey;
  if (civil.hour > 21 || civil.hour === 21 && civil.minute >= 30) firstDate = shiftDateKey(firstDate, 1);
  const first = parseDateKey(firstDate), second = parseDateKey(shiftDateKey(firstDate, 1));
  return {
    firstCutoff: chicagoCivilToUtcEpoch(first.year, first.month, first.day, 21, 30).epochMs,
    resumeAt: chicagoCivilToUtcEpoch(second.year, second.month, second.day, 0, 0).epochMs,
    expires: chicagoCivilToUtcEpoch(second.year, second.month, second.day, 21, 30).epochMs
  };
}
function calculateBountyExpiry(postedAtUtcMs) {
  return calculateBountySchedule(postedAtUtcMs).expires;
}
function isBountyGracePeriod(now2) {
  const civil = utcEpochToChicagoCivil(now2);
  return civil.hour > 21 || civil.hour === 21 && civil.minute >= 30;
}

// server-addons/economy/src/gameplay/financial_gameplay.ts
import { world as world8, system as system7, PlayerPermissionLevel as PlayerPermissionLevel3, ItemStack as ItemStack4, ItemLockMode } from "@minecraft/server";
import { ActionFormData as ActionFormData4, ModalFormData as ModalFormData3 } from "@minecraft/server-ui";

// server-addons/economy/src/core/financial_gateway.ts
var clone2 = (value) => JSON.parse(JSON.stringify(value));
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
    this.lots = new Map([...ledger.lots].map(([key3, value]) => [key3, clone2(value)]));
    this.stalls = new Map([...ledger.stalls].map(([key3, value]) => [key3, clone2(value)]));
    this.accounts = new Map([...ledger.accounts].map(([key3, value]) => [key3, clone2(value)]));
    this.holds = new Map([...ledger.publicHolds].map(([key3, value]) => [key3, clone2(value)]));
    this.monetary = clone2(ledger.monetary);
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
    return hold?.payload ? clone2(JSON.parse(hold.payload).data) : void 0;
  }
  put(holdId, kind, coins, data, ownerAccountId) {
    identity(holdId);
    checkedCoins(coins, "hold");
    const old = this.holds.get(holdId);
    if (!old && this.holds.size >= 8192) throw new Error("Financial service record capacity reached; operator review required");
    if (old && (old.kind !== kind || old.ownerAccountId !== ownerAccountId)) throw new Error("Hold identity/ownership changed");
    const hold = validatePublicHold({
      holdId,
      kind,
      coins,
      status: "HELD",
      ownerAccountId,
      operationId: old?.operationId,
      revision: (old?.revision ?? 0) + 1,
      createdAt: old?.createdAt ?? this.now,
      ...data !== void 0 ? { payload: JSON.stringify({ version: 1, data }) } : old?.payload ? { payload: old.payload } : {}
    });
    this.monetary.publicHeldCoins = checkedCoinSum([this.monetary.publicHeldCoins - (old?.coins ?? 0), coins], "public hold total");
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
  routeFee(coins, when = this.now, _source = "other") {
    routeCollectedFee({ monetary: this.monetary, publicHolds: this.holds }, coins, when);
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
  get ready() {
    const d = this.engine.getDiagnostics();
    return this.engine.getConfig().storageBackend === "cow" && !this.engine.isFrozen() && this.engine.getFencedOpIds().length === 0 && d.healthy && d.invariantHolds && d.discrepancyCoins === 0;
  }
  read(holdId) {
    const hold = this.engine.getLedger().publicHolds.get(identity(holdId));
    if (!hold) return void 0;
    validatePublicHold(hold);
    return hold.payload ? clone2(JSON.parse(hold.payload).data) : void 0;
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
    identity(request.issuer);
    checkedCoins(request.sequence, "request sequence");
    checkedCoins(request.now, "commit date");
    if (!request.sequence) throw new Error("Request sequence must be positive");
    if (this.busy || !this.ready) throw new Error("Financial gateway unavailable or busy");
    const body = JSON.stringify(request.body);
    if (jsonBytes(body) > 512) throw new Error("Request identity exceeds bound");
    const cursor = this.cursor(request.issuer);
    if (request.sequence <= cursor.lastSequence) {
      const receipt = cursor.receipts.find((r) => r.sequence === request.sequence);
      if (!receipt) throw new Error("Old request already retired; do not replay");
      if (receipt.body !== body) throw new Error("Request identity reused with different arguments");
      return Object.freeze(clone2(receipt.result));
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
      const stored = clone2(result);
      draft.state(`service:cursor:${request.issuer}`, {
        lastSequence: request.sequence,
        receipts: [...cursor.receipts, { sequence: request.sequence, body, result: stored }].slice(-8)
      });
      if (ledger.generation !== generation || !this.ready) throw new Error("Financial generation changed during transition");
      for (const [key3, account] of draft.accounts) {
        const old = ledger.accounts.get(key3);
        if (JSON.stringify(account) !== JSON.stringify(old)) {
          account.revision = old.revision + 1;
          account.updatedAt = request.now;
        }
      }
      draft.validate(ledger.reserveDiamonds);
      ledger.accounts = new Map([...draft.accounts].map(([key3, value]) => [key3, clone2(value)]));
      ledger.publicHolds = new Map([...draft.holds].map(([key3, value]) => [key3, clone2(value)]));
      ledger.monetary = clone2(draft.monetary);
      ledger.lots = new Map([...draft.lots].map(([key3, value]) => [key3, clone2(value)]));
      ledger.stalls = new Map([...draft.stalls].map(([key3, value]) => [key3, clone2(value)]));
      this.engine.commit();
      return Object.freeze(clone2(stored));
    } finally {
      this.busy = false;
    }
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

// server-addons/economy/src/core/treasury_policy.ts
var STARTING_TREASURY_DIAMONDS = 1280;
var STARTING_TREASURY_COINS = STARTING_TREASURY_DIAMONDS * 10;
var TREASURY_LOW_FREE_COINS = 250;
var TREASURY_ALERT_INTERVAL_MS = 30 * 60 * 1e3;
function treasuryAlertDecision(freeCoins, now2, previous) {
  if (!Number.isSafeInteger(freeCoins) || freeCoins < 0 || !Number.isSafeInteger(now2) || now2 < 0) throw new Error("Invalid Treasury monitor snapshot");
  if (previous && (previous.version !== 1 || typeof previous.low !== "boolean" || !Number.isSafeInteger(previous.attemptedAt) || previous.attemptedAt < 0)) throw new Error("Invalid Treasury notification checkpoint");
  const low = freeCoins < TREASURY_LOW_FREE_COINS;
  const notify = low && (!previous?.low || now2 >= previous.attemptedAt + TREASURY_ALERT_INTERVAL_MS);
  return { notify, checkpoint: { version: 1, low, attemptedAt: notify ? now2 : previous?.attemptedAt ?? 0 } };
}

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
    this.details = details ? deepFreeze5({ ...details }) : void 0;
    Object.freeze(this);
  }
};
function deepFreeze5(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  Object.freeze(obj);
  for (const key3 of Object.keys(obj)) {
    const val = obj[key3];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze5(val);
    }
  }
  return obj;
}
function assertSafeInteger2(value, name2) {
  if (typeof value !== "number") {
    throw new RoyalTreasuryError(
      "INVALID_ARGUMENT",
      `Expected ${name2} to be a number, got ${typeof value} (${String(value)})`,
      { name: name2, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new RoyalTreasuryError(
      "INVALID_ARGUMENT",
      `Expected ${name2} to be a finite number, got ${value}`,
      { name: name2, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new RoyalTreasuryError(
      "UNSAFE_INTEGER",
      `Expected ${name2} to be a safe integer, got ${value}`,
      { name: name2, value }
    );
  }
  if (value < 0) {
    throw new RoyalTreasuryError(
      "NEGATIVE_AMOUNT",
      `Expected ${name2} to be non-negative, got ${value}`,
      { name: name2, value }
    );
  }
}
function assertSafeDelta2(value, name2) {
  if (typeof value !== "number") {
    throw new RoyalTreasuryError(
      "INVALID_ARGUMENT",
      `Expected delta ${name2} to be a number, got ${typeof value}`,
      { name: name2, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new RoyalTreasuryError(
      "INVALID_ARGUMENT",
      `Expected delta ${name2} to be finite, got ${value}`,
      { name: name2, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new RoyalTreasuryError(
      "UNSAFE_INTEGER",
      `Expected delta ${name2} to be a safe integer, got ${value}`,
      { name: name2, value }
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
  const nextState = deepFreeze5({
    freeTreasury: state.freeTreasury - MEGA_JACKPOT_RESERVATION_COINS,
    reservedAscension: state.reservedAscension,
    ascensionClaims: state.ascensionClaims,
    backingDiamonds: state.backingDiamonds,
    revision: state.revision + 1
  });
  const deltas = deepFreeze5({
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
  return deepFreeze5({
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
var SATURDAY_DAY_OF_WEEK = 6;
var MegaLotteryError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(`[MegaLottery:${code}] ${message}`);
    this.name = "MegaLotteryError";
    this.code = code;
    this.details = details ? deepFreeze5({ ...details }) : void 0;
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
  return deepFreeze5({
    roundId,
    startDateKey,
    drawDateKey,
    weekStartEpochMs,
    salesCloseEpochMs,
    drawTargetEpochMs,
    roundEndEpochMs
  });
}
function openMegaRound(schedule, treasuryState) {
  const treasuryReservation = reserveMegaJackpot(treasuryState);
  const nextRound = deepFreeze5({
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
  return deepFreeze5({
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
  const nextRound = deepFreeze5({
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
  const deltas = deepFreeze5({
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
  return deepFreeze5({
    nextRound,
    costCoins,
    buyerRemainingCoins: buyerAvailableCoins - costCoins,
    deltas
  });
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
    const randomVal = rng();
    const clampedRandom = Math.max(0, Math.min(0.999999999999, Number.isFinite(randomVal) ? randomVal : 0));
    const winningTicketIndex = Math.floor(clampedRandom * state.tickets.length);
    const winningTicket = state.tickets[winningTicketIndex];
    const winnerAccountId = winningTicket.accountId;
    const nextRound = deepFreeze5({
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
    const deltas = deepFreeze5({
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
    return deepFreeze5({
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
    const nextRound = deepFreeze5({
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
    const deltas = deepFreeze5({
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
    return deepFreeze5({
      nextRound,
      outcome: "CANCELLED",
      cancellationReason,
      refunds,
      deltas
    });
  }
}

// server-addons/economy/src/core/lottery_services.ts
var DAILY = "lottery:daily";
var MEGA = "lottery:mega";
function nextDailyDraw(now2, exclusive = false) {
  const civil = utcEpochToChicagoCivil(now2);
  let days = civilToDays(civil.year, civil.month, civil.day);
  for (let attempt = 0; attempt < 8; attempt++, days++) {
    const date = daysToCivil(days);
    if (dayOfWeek(date.year, date.month, date.day) === 6) continue;
    const draw = chicagoCivilToUtcEpoch(date.year, date.month, date.day, 22, 0).epochMs;
    if (exclusive ? draw > now2 : draw >= now2) return draw;
  }
  throw new Error("No eligible Daily date");
}
function queueRewardNotice(draft, notice) {
  const key3 = `notice:${notice.id}`;
  if (draft.hold(key3)) throw new Error("Duplicate reward notice");
  const count = [...draft.holds.values()].filter((h) => h.holdId.startsWith("notice:")).length;
  if (count >= 1024) throw new Error("Reward notice queue full");
  draft.state(key3, notice);
  if (notice.accountId && notice.kind !== "RAMPAGE") {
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
function randomIndex(total, rng) {
  checkedCoins(total, "ticket population");
  if (!total || total > 1e6) throw new Error("Ticket population outside supported bound");
  const limit = Math.floor(4294967296 / total) * total;
  for (let i = 0; i < 32; i++) {
    const n = rng();
    if (!Number.isFinite(n) || n < 0 || n >= 1) throw new Error("Invalid lottery entropy");
    const word = Math.floor(n * 4294967296);
    if (word < limit) return word % total;
  }
  throw new Error("Lottery entropy rejected repeatedly");
}
function treasury(draft) {
  return { freeTreasury: draft.hold(ROYAL_FREE_HOLD)?.coins ?? 0, reservedAscension: 0, ascensionClaims: 0, backingDiamonds: 0, revision: 0 };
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
    const state = this.gateway.read(MEGA);
    if (state && (!Array.isArray(state.tickets) || state.tickets.length > 768 || !state.schedule || state.roundId !== state.schedule.roundId || !Number.isSafeInteger(state.revision) || state.revision < 0)) throw new Error("Corrupt Mega round");
    return state;
  }
  dailyTicketsToday(accountId, now2) {
    const state = this.gateway.read(`lottery:limit:${accountId}`);
    return state?.date === utcEpochToChicagoCivil(now2).dateKey ? state.tickets : 0;
  }
  buyDaily(accountId, count, sequence, now2) {
    const civil = utcEpochToChicagoCivil(now2);
    if (dayOfWeek(civil.year, civil.month, civil.day) === 6) throw new Error("Daily Lottery is closed on Saturday");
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
      draft.routeFee(count * 5, now2, "ticket");
      if (existing) existing.tickets += count;
      else round.tickets.push({ accountId, tickets: count });
      draft.state(`lottery:limit:${accountId}`, { date: civil.dateKey, tickets: bought + count });
      draft.state(DAILY, round);
      return { tickets: bought + count, cost: count * 5, round: round.round };
    });
  }
  buyMega(accountId, count, sequence, now2) {
    return this.gateway.transact({ issuer: `mega:${accountId}`, sequence, body: { accountId, count }, now: now2 }, (draft) => {
      const state = draft.data(MEGA);
      if (!state) throw new Error("Mega jackpot not funded/open");
      if (state.tickets.length + count > 768) throw new Error("Mega ticket capacity reached");
      const purchase = purchaseMegaTickets(state, accountId, count, draft.account(accountId).coins, now2);
      draft.debit(accountId, purchase.costCoins);
      draft.put("mega:refunds", "MEGA_LOTTERY", (draft.hold("mega:refunds")?.coins ?? 0) + purchase.costCoins);
      draft.state(MEGA, purchase.nextRound);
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
        if (now2 >= round.nextDraw && round.tickets.length >= 2 && draft.monetary.lotteryPotCoins > 0) {
          const total = round.tickets.reduce((sum, e) => sum + e.tickets, 0);
          let index2 = randomIndex(total, this.rng);
          let winner = round.tickets[0].accountId;
          for (const entry of round.tickets) {
            if (index2 < entry.tickets) {
              winner = entry.accountId;
              break;
            }
            index2 -= entry.tickets;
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
        round.nextDraw = nextDailyDraw(now2, true);
        draft.state(DAILY, round);
        return { drawn, round: round.round };
      });
    }
    let mega = this.mega();
    if (mega && (mega.status === "OPEN" || mega.status === "CLOSED_WAITING_DRAW") && now2 >= mega.schedule.drawTargetEpochMs) {
      const issuer = "lottery_mega_clock";
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { kind: "decide", round: mega.roundId }, now: now2 }, (draft) => {
        const current = draft.data(MEGA);
        const evaluated = evaluateMegaDraw(current, now2, () => randomIndex(current.tickets.length, this.rng) / current.tickets.length);
        const next = { ...evaluated.nextRound };
        if (evaluated.outcome === "DRAWN") {
          const winner = evaluated.winnerAccountId;
          const payment = draft.pay("mega:prize", winner, 200, `claim:${current.roundId}:${winner}`);
          const refunds = draft.hold("mega:refunds")?.coins ?? 0;
          if (refunds) draft.move("mega:refunds", ROYAL_FREE_HOLD, "ROYAL_TREASURY", refunds);
          next.megaPrizeClaims = 0;
          next.megaRefundLiabilities = 0;
          queueRewardNotice(draft, { id: current.roundId, kind: "MEGA", accountId: winner, amount: 200, ...payment, timestamp: now2 });
        } else {
          draft.move("mega:prize", ROYAL_FREE_HOLD, "ROYAL_TREASURY", 200);
          const credited = /* @__PURE__ */ new Set();
          for (const refund of current.tickets.reduce((map, t) => map.set(t.accountId, (map.get(t.accountId) ?? 0) + 10), /* @__PURE__ */ new Map())) {
            const payment = draft.pay("mega:refunds", refund[0], refund[1], `claim:${current.roundId}:refund:${refund[0]}`);
            if (payment.pendingCoins === 0) credited.add(refund[0]);
          }
          next.megaRefundLiabilities = 0;
          next.refunds = next.refunds?.map((r) => ({ ...r, status: credited.has(r.accountId) ? "CREDITED" : "PENDING" }));
          queueRewardNotice(draft, { id: current.roundId, kind: "MEGA_CANCELLED", amount: 0, paidCoins: 0, pendingCoins: 0, timestamp: now2 });
        }
        draft.state(MEGA, next);
        return { round: current.roundId, outcome: evaluated.outcome };
      });
      mega = this.mega();
    }
    const schedule = computeMegaRoundSchedule(now2);
    if (now2 < schedule.salesCloseEpochMs && mega?.roundId !== schedule.roundId && (this.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins ?? 0) >= 200) {
      const issuer = "lottery_mega_clock";
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { kind: "open", round: schedule.roundId }, now: now2 }, (draft) => {
        const opened = openMegaRound(schedule, treasury(draft));
        draft.move(ROYAL_FREE_HOLD, "mega:prize", "MEGA_LOTTERY", 200);
        draft.put("mega:refunds", "MEGA_LOTTERY", 0);
        draft.state(MEGA, opened.nextRound);
        return { opened: schedule.roundId };
      });
    }
  }
  pendingNotices() {
    return [...this.gateway.engine.getLedger().publicHolds.values()].filter((h) => h.holdId.startsWith("notice:")).map((h) => this.gateway.read(h.holdId)).sort((a, b) => a.timestamp - b.timestamp).slice(0, 16);
  }
  takeNotice(noticeId, now2) {
    const issuer = "reward_notifications";
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { noticeId }, now: now2 }, (draft) => {
      const key3 = `notice:${noticeId}`, notice = draft.data(key3);
      if (!notice) throw new Error("Notice already attempted");
      draft.removeEmpty(key3);
      return notice;
    });
  }
  takeInbox(accountId, now2) {
    const key3 = `reward:inbox:${accountId}`;
    if (!this.gateway.read(key3)) return void 0;
    const issuer = `reward_inbox:${accountId}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { accountId }, now: now2 }, (draft) => {
      const inbox = draft.data(key3);
      const result = {
        notices: inbox.notices.slice(-1),
        olderCount: inbox.olderCount + Math.max(0, inbox.notices.length - 1),
        olderCoins: inbox.olderCoins + inbox.notices.slice(0, -1).reduce((sum, n) => sum + n.amount, 0)
      };
      draft.removeEmpty(key3);
      return result;
    });
  }
};

// server-addons/economy/src/core/combat_effects.ts
var indexKey = (owner) => `combat:effects:${owner}`;
function validate2(record) {
  if (!record || !record.key || !record.owner || !record.id || !Number.isSafeInteger(record.lifeSequence) || record.lifeSequence < 0 || !Number.isSafeInteger(record.createdAt) || record.createdAt < 0 || !["PENDING", "INTENT", "APPLIED", "HELD", "EXPIRED"].includes(record.status)) throw Error("Invalid combat effect record");
  if (record.kind === "COUNTER_HEAL") {
    if (record.healHp !== 6) throw Error("Invalid counterkill heal");
  } else if (record.kind === "KILL_REWARDS") {
    const rewards = record.rewards;
    if (!rewards) throw Error("Missing kill rewards");
    for (const key3 of ["speedLevel", "speedDurationSeconds", "absorptionHearts", "absorptionHp", "absorptionDurationSeconds"]) if (!Number.isFinite(rewards[key3]) || rewards[key3] < 0 || rewards[key3] > 1200) throw Error("Invalid effect parameter");
    for (const key3 of ["speedGranted", "hungerRefilled", "saturationRefilled", "absorptionGranted", "absorptionRefreshOnly"]) if (typeof rewards[key3] !== "boolean") throw Error("Invalid reward flag");
  } else if (record.kind !== "ADRENALINE") throw Error("Unknown combat effect");
  return record;
}
function queueCombatEffect(draft, owner, payload) {
  const key3 = `combat:queued_effect:${owner}:${payload.id}`, existing = draft.data(key3);
  if (existing) {
    validate2(existing);
    if (existing.owner !== owner || existing.id !== payload.id) throw Error("Combat effect identity conflict");
    return;
  }
  const index2 = indexKey(owner), ids = draft.data(index2)?.ids ?? [];
  if (!Array.isArray(ids) || ids.length > 128 || new Set(ids).size !== ids.length) throw Error("Invalid effect queue");
  const retained = [];
  for (const id of ids) {
    const previous = validate2(draft.data(id));
    if (ids.length >= 64 && ["APPLIED", "EXPIRED"].includes(previous.status)) draft.removeEmpty(id);
    else retained.push(id);
  }
  if (retained.length >= 128) throw Error("Unresolved combat effect capacity reached; preserve pending death for recovery");
  const life = draft.data(`combat:life:${owner}`);
  const record = validate2({ ...payload, key: key3, owner, lifeSequence: life?.sequence ?? 0, status: "PENDING" });
  draft.state(key3, record);
  draft.state(index2, { ids: [...retained, key3] });
}
var CombatEffects = class {
  constructor(gateway, port) {
    this.gateway = gateway;
    this.port = port;
  }
  records(owner) {
    const ids = this.gateway.read(indexKey(owner))?.ids ?? [];
    if (!Array.isArray(ids) || ids.length > 128 || new Set(ids).size !== ids.length) throw Error("Invalid effect queue");
    return ids.map((key3) => {
      const record = validate2(this.gateway.read(key3));
      if (record.key !== key3 || record.owner !== owner) throw Error("Effect ownership mismatch");
      return record;
    });
  }
  pump(owner, now2) {
    for (const record of this.records(owner).filter((record2) => record2.status === "PENDING").slice(0, 4)) {
      const life = this.gateway.read(`combat:life:${owner}`);
      if (!life) continue;
      const issuer = `combat_effect:${record.key}`, sequence = this.gateway.nextSequence(issuer);
      if (life.dead || life.sequence !== record.lifeSequence || record.kind === "ADRENALINE" && now2 >= record.createdAt + 5e3) {
        this.gateway.transact({ issuer, sequence, body: { expired: true }, now: now2 }, (draft) => {
          const current = validate2(draft.data(record.key));
          if (current.status !== "PENDING") throw Error("Effect changed");
          current.status = "EXPIRED";
          draft.state(current.key, current);
          return { expired: true };
        });
        continue;
      }
      const plan = this.port.prepare(record, now2);
      if (!plan) continue;
      if (!plan.manifest || plan.manifest.length > 4e3) throw Error("Effect plan is unverified or too large");
      this.gateway.transact({ issuer, sequence, body: { intent: true, lifeSequence: record.lifeSequence }, now: now2 }, (draft) => {
        const current = validate2(draft.data(record.key)), currentLife = draft.data(`combat:life:${owner}`);
        if (current.status !== "PENDING" || currentLife?.sequence !== record.lifeSequence || currentLife.dead) throw Error("Effect life or state changed");
        draft.account(owner);
        current.status = "INTENT";
        current.manifest = plan.manifest;
        draft.state(current.key, current);
        return { intent: true };
      });
      let outcome = "AMBIGUOUS";
      try {
        outcome = plan.execute();
      } catch {
      }
      this.gateway.transact({ issuer, sequence: sequence + 1, body: { outcome }, now: now2 }, (draft) => {
        const current = validate2(draft.data(record.key));
        if (current.status !== "INTENT" || current.manifest !== plan.manifest) throw Error("Effect intent changed");
        current.status = outcome === "APPLIED" ? "APPLIED" : outcome === "NO_EFFECT" ? "PENDING" : "HELD";
        draft.state(current.key, current);
        return { status: current.status };
      });
    }
  }
};

// server-addons/economy/src/runtime/combat_effects.ts
var NativeCombatEffects = class {
  constructor(resolve) {
    this.resolve = resolve;
  }
  prepare(record, now2) {
    if (!Number.isSafeInteger(now2) || now2 < record.createdAt) return;
    const player = this.resolve(record.owner);
    if (!player?.isValid) return;
    const attributes = [];
    const effects = [];
    const attribute = (id, heal) => {
      const component = player.getComponent(id);
      if (!component || typeof component.setCurrentValue !== "function" || !Number.isFinite(component.currentValue) || !Number.isFinite(component.effectiveMax) || component.effectiveMax <= 0) return false;
      if (id === "minecraft:health" && component.currentValue <= 0) return false;
      attributes.push({ id, before: component.currentValue, after: Math.min(component.effectiveMax, heal === void 0 ? component.effectiveMax : component.currentValue + heal) });
      return true;
    };
    const effect = (id, amplifier, seconds) => {
      const ticks = Math.ceil((record.createdAt + seconds * 1e3 - now2) / 50);
      if (ticks <= 0) return;
      const existing = player.getEffect(id);
      if (existing && (!Number.isSafeInteger(existing.amplifier) || !Number.isFinite(existing.duration))) throw Error("Invalid native effect observation");
      if (existing && (existing.amplifier > amplifier || id !== "absorption" && existing.amplifier === amplifier && existing.duration >= ticks)) return;
      if (existing && existing.amplifier < amplifier && record.kind !== "ADRENALINE") throw Error("Higher-level overlay requires qualified restoration");
      effects.push({ id, amplifier, ticks: existing?.amplifier === amplifier ? Math.max(ticks, existing.duration) : ticks });
    };
    if (record.kind === "COUNTER_HEAL") {
      if (!attribute("minecraft:health", record.healHp)) return;
    } else if (record.kind === "ADRENALINE") {
      const health2 = player.getComponent("minecraft:health");
      if (!health2 || !Number.isFinite(health2.currentValue) || health2.currentValue <= 0) return;
      effect("speed", 1, 5);
    } else {
      const rewards = record.rewards;
      if (rewards.hungerRefilled && !attribute("minecraft:player.hunger")) return;
      if (rewards.saturationRefilled && !attribute("minecraft:player.saturation")) return;
      if (rewards.speedGranted) effect("speed", Math.max(0, rewards.speedLevel - 1), rewards.speedDurationSeconds);
      if (rewards.absorptionGranted) effect("absorption", Math.max(0, rewards.absorptionHearts / 2 - 1), rewards.absorptionDurationSeconds);
    }
    return { manifest: JSON.stringify({ player: player.id, life: record.lifeSequence, attributes, effects }), execute: () => {
      if (this.resolve(record.owner) !== player || !player.isValid) return "NO_EFFECT";
      for (const write of attributes) {
        const current = player.getComponent(write.id);
        if (!current || current.currentValue !== write.before) return "NO_EFFECT";
      }
      for (const write of attributes) {
        const component = player.getComponent(write.id);
        component.setCurrentValue(write.after);
        if (component.currentValue !== write.after) throw Error("Native attribute write not observed");
      }
      for (const write of effects) {
        combatEffectsFor(player).apply(write.id, write.ticks, write.amplifier, write.id === "absorption");
        const observed = player.getEffect(write.id);
        if (!observed || observed.amplifier !== write.amplifier || observed.duration < write.ticks - 1) throw Error("Native effect write not observed");
      }
      return "APPLIED";
    } };
  }
};

// server-addons/economy/src/core/colosseum_engine.ts
var STARTING_GLORY_ELO = 1e3;
var GLORY_ELO_FLOOR = 500;
var GLORY_ELO_K_FACTOR = 32;
var MAX_MATCH_DURATION_MS = 3e5;
var GG_DURATION_MS = 6e3;
var VALID_MODES = Object.freeze(["1v1", "2v2"]);
var VALID_STAKE_TIERS = Object.freeze([5, 10, 25]);
var HOUSE_FEE_PERCENT = 10;
var ColosseumEngineError = class extends Error {
  code;
  constructor(code, message) {
    super(`[ColosseumEngine:${code}] ${message}`);
    this.name = "ColosseumEngineError";
    this.code = code;
  }
};
function deepFreeze6(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key3 of Object.keys(obj)) {
    const val = obj[key3];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze6(val);
    }
  }
  return obj;
}
function isValidMode(mode) {
  return typeof mode === "string" && VALID_MODES.includes(mode);
}
function isValidStakeTier(tier) {
  return typeof tier === "number" && VALID_STAKE_TIERS.includes(tier);
}
function assertValidRating(rating) {
  if (typeof rating !== "number" || !Number.isSafeInteger(rating) || rating < GLORY_ELO_FLOOR) {
    throw new ColosseumEngineError(
      "INVALID_RATING",
      `Rating must be an integer >= ${GLORY_ELO_FLOOR}, received: ${String(rating)}`
    );
  }
  return rating;
}
function getWagerEconomics(mode, stakeTier) {
  if (!isValidMode(mode)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported mode: ${String(mode)}`);
  }
  if (!isValidStakeTier(stakeTier)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported stake tier: ${String(stakeTier)}`);
  }
  const totalPlayers = mode === "1v1" ? 2 : 4;
  const totalPot = stakeTier * totalPlayers;
  const houseFee = Math.floor(totalPot * HOUSE_FEE_PERCENT / 100);
  const netPurse = totalPot - houseFee;
  let normalPerWinnerPayout;
  let soloClutchPayout;
  if (mode === "1v1") {
    normalPerWinnerPayout = netPurse;
    soloClutchPayout = netPurse;
  } else {
    normalPerWinnerPayout = Math.floor(netPurse / 2);
    soloClutchPayout = netPurse;
  }
  return deepFreeze6({
    mode,
    stakeTier,
    totalPlayers,
    totalPot,
    houseFee,
    netPurse,
    normalPerWinnerPayout,
    soloClutchPayout
  });
}
function calculateExpectedWinProbability(playerOrTeamRating, opponentOrTeamRating) {
  const diff = (opponentOrTeamRating - playerOrTeamRating) / 400;
  return 1 / (1 + Math.pow(10, diff));
}
function calculateDecisiveEloDelta(winnerRating, loserRating) {
  const ew = calculateExpectedWinProbability(winnerRating, loserRating);
  return Math.round(GLORY_ELO_K_FACTOR * (1 - ew));
}
function calculateTeamAverageRating(ratings) {
  if (ratings.length === 0) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "Cannot calculate team average of empty ratings array");
  }
  const sum = ratings.reduce((acc, r) => acc + r, 0);
  return sum / ratings.length;
}
function createMatch(params) {
  if (!params.matchId || typeof params.matchId !== "string" || params.matchId.trim() === "") {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "matchId must be a non-empty string");
  }
  if (!isValidMode(params.mode)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported match mode: ${String(params.mode)}`);
  }
  if (!isValidStakeTier(params.stakeTier)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported stake tier: ${String(params.stakeTier)}`);
  }
  if (!Array.isArray(params.participants)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "participants must be an array");
  }
  const expectedCount = params.mode === "1v1" ? 2 : 4;
  if (params.participants.length !== expectedCount) {
    throw new ColosseumEngineError(
      "INVALID_PARTICIPANT_COUNT",
      `Mode ${params.mode} requires exactly ${expectedCount} participants, received: ${params.participants.length}`
    );
  }
  const seenPlayerIds = /* @__PURE__ */ new Set();
  let teamACount = 0;
  let teamBCount = 0;
  const normalizedParticipants = [];
  for (const p of params.participants) {
    if (!p.playerId || typeof p.playerId !== "string" || p.playerId.trim() === "") {
      throw new ColosseumEngineError("INVALID_ARGUMENT", "Participant playerId must be a non-empty string");
    }
    const cleanId = p.playerId.trim();
    if (seenPlayerIds.has(cleanId)) {
      throw new ColosseumEngineError("DUPLICATE_PLAYER_ID", `Duplicate participant: ${cleanId}`);
    }
    seenPlayerIds.add(cleanId);
    if (p.team !== "team_a" && p.team !== "team_b") {
      throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid team: ${String(p.team)} for player ${cleanId}`);
    }
    if (p.team === "team_a") teamACount++;
    if (p.team === "team_b") teamBCount++;
    const initialRating = p.initialRating !== void 0 ? assertValidRating(p.initialRating) : STARTING_GLORY_ELO;
    normalizedParticipants.push({
      playerId: cleanId,
      team: p.team,
      initialRating,
      isEliminated: false,
      isDisconnected: false
    });
  }
  const expectedPerTeam = params.mode === "1v1" ? 1 : 2;
  if (teamACount !== expectedPerTeam || teamBCount !== expectedPerTeam) {
    throw new ColosseumEngineError(
      "INVALID_PARTICIPANT_COUNT",
      `Mode ${params.mode} requires exactly ${expectedPerTeam} participant(s) per team. Team A: ${teamACount}, Team B: ${teamBCount}`
    );
  }
  const createdAt = params.createdAt ?? Date.now();
  if (typeof createdAt !== "number" || !Number.isFinite(createdAt) || createdAt < 0) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid createdAt timestamp: ${String(createdAt)}`);
  }
  return deepFreeze6({
    matchId: params.matchId.trim(),
    mode: params.mode,
    stakeTier: params.stakeTier,
    state: "QUEUED",
    participants: normalizedParticipants,
    createdAt
  });
}
function startStaging(match, timestamp) {
  if (match.state !== "QUEUED") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot start staging from state '${match.state}'. Expected 'QUEUED'.`
    );
  }
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp < match.createdAt) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid staging timestamp: ${String(timestamp)}`);
  }
  return deepFreeze6({
    ...match,
    state: "STAGING",
    stagingStartedAt: timestamp
  });
}
function startCombat(match, timestamp) {
  if (match.state !== "STAGING") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot start combat from state '${match.state}'. Expected 'STAGING'.`
    );
  }
  const minTime = match.stagingStartedAt ?? match.createdAt;
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp < minTime) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid combat timestamp: ${String(timestamp)}`);
  }
  return deepFreeze6({
    ...match,
    state: "ACTIVE",
    combatStartedAt: timestamp
  });
}
function recordKnockout(match, playerId, timestamp) {
  if (match.state !== "ACTIVE") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot record knockout in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  const pIndex = match.participants.findIndex((p) => p.playerId === playerId);
  if (pIndex === -1) {
    throw new ColosseumEngineError("PLAYER_NOT_FOUND", `Player ${playerId} is not in match ${match.matchId}`);
  }
  const target = match.participants[pIndex];
  if (target.isDisconnected) {
    throw new ColosseumEngineError("PLAYER_ALREADY_DISCONNECTED", `Player ${playerId} is already disconnected`);
  }
  if (target.isEliminated) {
    throw new ColosseumEngineError("PLAYER_ALREADY_ELIMINATED", `Player ${playerId} is already eliminated`);
  }
  const updatedParticipants = match.participants.map((p, idx) => {
    if (idx === pIndex) {
      return {
        ...p,
        isEliminated: true,
        eliminatedAt: timestamp
      };
    }
    return p;
  });
  return evaluateCombatOutcome(match, updatedParticipants, timestamp);
}
function recordSimultaneousKnockout(match, playerIds, timestamp) {
  if (match.state !== "ACTIVE") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot record simultaneous knockout in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  if (!Array.isArray(playerIds) || playerIds.length === 0) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "playerIds must be a non-empty array");
  }
  const targetSet = new Set(playerIds);
  for (const pid of targetSet) {
    const p = match.participants.find((part) => part.playerId === pid);
    if (!p) {
      throw new ColosseumEngineError("PLAYER_NOT_FOUND", `Player ${pid} is not in match ${match.matchId}`);
    }
    if (p.isDisconnected) {
      throw new ColosseumEngineError("PLAYER_ALREADY_DISCONNECTED", `Player ${pid} is already disconnected`);
    }
    if (p.isEliminated) {
      throw new ColosseumEngineError("PLAYER_ALREADY_ELIMINATED", `Player ${pid} is already eliminated`);
    }
  }
  const updatedParticipants = match.participants.map((p) => {
    if (targetSet.has(p.playerId)) {
      return {
        ...p,
        isEliminated: true,
        eliminatedAt: timestamp
      };
    }
    return p;
  });
  return evaluateCombatOutcome(match, updatedParticipants, timestamp);
}
function recordDisconnect(match, playerId, timestamp) {
  if (match.state !== "ACTIVE") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot record disconnect in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  const pIndex = match.participants.findIndex((p) => p.playerId === playerId);
  if (pIndex === -1) {
    throw new ColosseumEngineError("PLAYER_NOT_FOUND", `Player ${playerId} is not in match ${match.matchId}`);
  }
  const target = match.participants[pIndex];
  if (target.isDisconnected) {
    throw new ColosseumEngineError("PLAYER_ALREADY_DISCONNECTED", `Player ${playerId} is already disconnected`);
  }
  const updatedParticipants = match.participants.map((p, idx) => {
    if (idx === pIndex) {
      return {
        ...p,
        isDisconnected: true,
        isEliminated: true,
        disconnectedAt: timestamp,
        eliminatedAt: p.eliminatedAt ?? timestamp
      };
    }
    return p;
  });
  return evaluateCombatOutcome(match, updatedParticipants, timestamp);
}
function evaluateCombatOutcome(match, updatedParticipants, timestamp) {
  const teamAActive = updatedParticipants.filter((p) => p.team === "team_a" && !p.isEliminated && !p.isDisconnected);
  const teamBActive = updatedParticipants.filter((p) => p.team === "team_b" && !p.isEliminated && !p.isDisconnected);
  if (teamAActive.length === 0 && teamBActive.length === 0) {
    return deepFreeze6({
      ...match,
      participants: updatedParticipants,
      state: "GG",
      outcome: "DRAW",
      ggStartedAt: timestamp
    });
  }
  if (teamAActive.length === 0 && teamBActive.length > 0) {
    return deepFreeze6({
      ...match,
      participants: updatedParticipants,
      state: "GG",
      outcome: "team_b",
      ggStartedAt: timestamp
    });
  }
  if (teamBActive.length === 0 && teamAActive.length > 0) {
    return deepFreeze6({
      ...match,
      participants: updatedParticipants,
      state: "GG",
      outcome: "team_a",
      ggStartedAt: timestamp
    });
  }
  return deepFreeze6({
    ...match,
    participants: updatedParticipants
  });
}
function checkTimeout(match, currentTimestamp) {
  if (match.state !== "ACTIVE") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot check timeout in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  if (typeof currentTimestamp !== "number" || !Number.isFinite(currentTimestamp)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid timestamp: ${String(currentTimestamp)}`);
  }
  const combatStart = match.combatStartedAt ?? match.stagingStartedAt ?? match.createdAt;
  const elapsed = currentTimestamp - combatStart;
  if (elapsed >= MAX_MATCH_DURATION_MS) {
    return deepFreeze6({
      ...match,
      state: "GG",
      outcome: "DRAW",
      ggStartedAt: currentTimestamp
    });
  }
  return match;
}
function settleMatch(match, timestamp, options) {
  if (match.state !== "GG") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot settle match in state '${match.state}'. Expected 'GG'.`
    );
  }
  if (!match.outcome) {
    throw new ColosseumEngineError("INVALID_STATE_TRANSITION", "Cannot settle match with undefined outcome");
  }
  const ggStart = match.ggStartedAt ?? match.combatStartedAt ?? match.createdAt;
  const ggElapsed = timestamp - ggStart;
  if (!options?.allowEarlySettlement && ggElapsed < GG_DURATION_MS) {
    throw new ColosseumEngineError(
      "GG_WINDOW_NOT_EXPIRED",
      `GG handshake window requires ${GG_DURATION_MS}ms, elapsed: ${ggElapsed}ms`
    );
  }
  const settlement = computeSettlement(match, timestamp);
  return deepFreeze6({
    ...match,
    state: "SETTLED",
    settledAt: timestamp,
    settlement
  });
}
function cancelMatch(match, reason, timestamp) {
  if (match.state !== "QUEUED" && match.state !== "STAGING") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot cancel match in state '${match.state}'. Allowed only in 'QUEUED' or 'STAGING'.`
    );
  }
  if (!reason || typeof reason !== "string" || reason.trim() === "") {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "Cancellation reason must be a non-empty string");
  }
  const settlement = computeCancellationSettlement(match, timestamp);
  return deepFreeze6({
    ...match,
    state: "CANCELLED",
    cancelledAt: timestamp,
    cancelReason: reason.trim(),
    outcome: "DRAW",
    settlement
  });
}
function computeSettlement(match, settledAt) {
  const economics = getWagerEconomics(match.mode, match.stakeTier);
  const outcome = match.outcome;
  if (outcome === "DRAW") {
    const playerSettlements2 = match.participants.map((p) => ({
      playerId: p.playerId,
      team: p.team,
      initialStake: match.stakeTier,
      payout: 0,
      refund: match.stakeTier,
      netCoinChange: 0,
      initialRating: p.initialRating,
      newRating: p.initialRating,
      ratingDelta: 0,
      isDisconnected: p.isDisconnected,
      isEliminated: p.isEliminated
    }));
    const totalRefunds2 = economics.totalPot;
    return deepFreeze6({
      matchId: match.matchId,
      mode: match.mode,
      stakeTier: match.stakeTier,
      outcome: "DRAW",
      totalPot: economics.totalPot,
      houseFee: 0,
      totalPayouts: 0,
      totalRefunds: totalRefunds2,
      playerSettlements: playerSettlements2,
      settledAt
    });
  }
  const winningTeam = outcome;
  const losingTeam = winningTeam === "team_a" ? "team_b" : "team_a";
  const winningParticipants = match.participants.filter((p) => p.team === winningTeam);
  const losingParticipants = match.participants.filter((p) => p.team === losingTeam);
  let eloDelta = 0;
  if (match.mode === "1v1") {
    const winner = winningParticipants[0];
    const loser = losingParticipants[0];
    eloDelta = calculateDecisiveEloDelta(winner.initialRating, loser.initialRating);
  } else {
    const winningTeamRating = calculateTeamAverageRating(winningParticipants.map((p) => p.initialRating));
    const losingTeamRating = calculateTeamAverageRating(losingParticipants.map((p) => p.initialRating));
    eloDelta = calculateDecisiveEloDelta(winningTeamRating, losingTeamRating);
  }
  const connectedWinners = winningParticipants.filter((p) => !p.isDisconnected);
  const isSoloClutch = match.mode === "2v2" && connectedWinners.length === 1;
  const playerSettlements = match.participants.map((p) => {
    const isWinner = p.team === winningTeam;
    let payout = 0;
    let ratingDelta = 0;
    let newRating = p.initialRating;
    if (isWinner) {
      if (p.isDisconnected) {
        payout = 0;
        ratingDelta = 0;
        newRating = p.initialRating;
      } else if (isSoloClutch) {
        payout = economics.soloClutchPayout;
        ratingDelta = eloDelta;
        newRating = p.initialRating + eloDelta;
      } else {
        payout = economics.normalPerWinnerPayout;
        ratingDelta = eloDelta;
        newRating = p.initialRating + eloDelta;
      }
    } else {
      payout = 0;
      newRating = Math.max(GLORY_ELO_FLOOR, p.initialRating - eloDelta);
      ratingDelta = newRating - p.initialRating;
    }
    const netCoinChange = payout - match.stakeTier;
    return {
      playerId: p.playerId,
      team: p.team,
      initialStake: match.stakeTier,
      payout,
      refund: 0,
      netCoinChange,
      initialRating: p.initialRating,
      newRating,
      ratingDelta,
      isDisconnected: p.isDisconnected,
      isEliminated: p.isEliminated
    };
  });
  const totalPayouts = playerSettlements.reduce((sum, ps) => sum + ps.payout, 0);
  const totalRefunds = 0;
  const houseFee = economics.houseFee;
  if (economics.totalPot !== houseFee + totalPayouts + totalRefunds) {
    throw new ColosseumEngineError(
      "CONSERVATION_VIOLATION",
      `Pot invariant broken: totalPot(${economics.totalPot}) !== houseFee(${houseFee}) + payouts(${totalPayouts}) + refunds(${totalRefunds})`
    );
  }
  return deepFreeze6({
    matchId: match.matchId,
    mode: match.mode,
    stakeTier: match.stakeTier,
    outcome,
    totalPot: economics.totalPot,
    houseFee,
    totalPayouts,
    totalRefunds,
    playerSettlements,
    settledAt
  });
}
function computeCancellationSettlement(match, settledAt) {
  const economics = getWagerEconomics(match.mode, match.stakeTier);
  const playerSettlements = match.participants.map((p) => ({
    playerId: p.playerId,
    team: p.team,
    initialStake: match.stakeTier,
    payout: 0,
    refund: match.stakeTier,
    netCoinChange: 0,
    initialRating: p.initialRating,
    newRating: p.initialRating,
    ratingDelta: 0,
    isDisconnected: p.isDisconnected,
    isEliminated: p.isEliminated
  }));
  return deepFreeze6({
    matchId: match.matchId,
    mode: match.mode,
    stakeTier: match.stakeTier,
    outcome: "DRAW",
    totalPot: economics.totalPot,
    houseFee: 0,
    totalPayouts: 0,
    totalRefunds: economics.totalPot,
    playerSettlements,
    settledAt
  });
}
function getParticipant(match, playerId) {
  return match.participants.find((p) => p.playerId === playerId);
}
function isMatchTimedOut(match, currentTimestamp) {
  if (match.state !== "ACTIVE") return false;
  const start = match.combatStartedAt ?? match.stagingStartedAt ?? match.createdAt;
  return currentTimestamp - start >= MAX_MATCH_DURATION_MS;
}

// server-addons/economy/src/core/hunt_issuance.ts
var huntIssuanceKey = (hunter, target, episode) => `combat:issuance:${hunter}:${target}:${episode}`;
var hunterIssuancesIndexKey = (hunter) => `combat:hunter_issuances:${hunter}`;
var targetIssuancesIndexKey = (target, episode) => `combat:target_issuances:${target}:${episode}`;
function validateHuntIssuance(record) {
  if (!record || typeof record.issuanceId !== "string" || !record.issuanceId || typeof record.hunter !== "string" || !record.hunter || typeof record.target !== "string" || !record.target || !Number.isSafeInteger(record.episode) || record.episode < 1 || typeof record.licenseId !== "string" || !record.licenseId || !["PAID", "FREE_RAMPAGE"].includes(record.kind) || !Number.isSafeInteger(record.cost) || record.cost < 0 || !["READY", "INTENT", "DELIVERED", "PENDING_INVENTORY_SPACE", "AMBIGUOUS_BLOCKED", "REVOKED"].includes(record.status) || !Number.isSafeInteger(record.createdAt) || record.createdAt < 0 || !Number.isSafeInteger(record.updatedAt) || record.updatedAt < 0 || !Number.isSafeInteger(record.attempts) || record.attempts < 0) {
    throw new Error("Corrupt hunt issuance record");
  }
  return record;
}
function createHuntIssuanceIntent(draft, params) {
  const { hunter, target, episode, licenseId, kind, cost, now: now2, status = "READY", failureReason } = params;
  if (!hunter || !target || episode < 1 || !licenseId) {
    throw new Error("Invalid hunt issuance parameters");
  }
  const key3 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key3);
  if (existing) {
    validateHuntIssuance(existing);
    if (existing.status === "AMBIGUOUS_BLOCKED") {
      throw new Error(`Issuance ${key3} is blocked in ambiguous state: ${existing.failureReason ?? "unresolved incident"}`);
    }
    if (existing.status === "DELIVERED") {
      return existing;
    }
    if (existing.status === "READY" || existing.status === "PENDING_INVENTORY_SPACE" || existing.status === "INTENT") {
      return existing;
    }
  }
  const issuanceId = `issue_${hunter}_${target}_ep${episode}_${now2}`;
  const record = validateHuntIssuance({
    issuanceId,
    hunter,
    target,
    episode,
    licenseId,
    kind,
    cost,
    status,
    createdAt: now2,
    updatedAt: now2,
    attempts: 0,
    ...failureReason ? { failureReason } : {}
  });
  draft.state(key3, record);
  const hunterRefs = draft.data(hunterIssuancesIndexKey(hunter)) ?? [];
  if (!hunterRefs.some((r) => r.target === target && r.episode === episode)) {
    draft.state(hunterIssuancesIndexKey(hunter), [...hunterRefs, { target, episode }]);
  }
  const targetHunters = draft.data(targetIssuancesIndexKey(target, episode)) ?? [];
  if (!targetHunters.includes(hunter)) {
    draft.state(targetIssuancesIndexKey(target, episode), [...targetHunters, hunter]);
  }
  return record;
}
function witnessHuntDelivery(draft, hunter, target, episode, witness, now2) {
  const key3 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key3);
  if (!existing) {
    throw new Error(`Cannot witness delivery for missing issuance ${key3}`);
  }
  validateHuntIssuance(existing);
  if (existing.status === "AMBIGUOUS_BLOCKED") {
    throw new Error(`Cannot witness delivery on ambiguous blocked issuance ${key3}`);
  }
  if (existing.status !== "INTENT" || witness.licenseId !== existing.licenseId || witness.hunter !== hunter || witness.target !== target || witness.episode !== episode || witness.typeId !== "economy:bounty_compass" || !Number.isSafeInteger(witness.deliveredAt) || witness.deliveredAt < existing.createdAt) throw new Error("Unproven or mismatched compass delivery");
  const updated = validateHuntIssuance({
    ...existing,
    status: "DELIVERED",
    witness,
    attempts: existing.attempts + 1,
    updatedAt: now2,
    failureReason: void 0
  });
  draft.state(key3, updated);
  return updated;
}
function recordHuntSpaceBlocked(draft, hunter, target, episode, now2, reason = "INVENTORY_FULL") {
  const key3 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key3);
  if (!existing) {
    throw new Error(`Cannot record space block on missing issuance ${key3}`);
  }
  validateHuntIssuance(existing);
  if (existing.status === "AMBIGUOUS_BLOCKED") {
    throw new Error(`Cannot downgrade ambiguous blocked issuance ${key3} to space blocked`);
  }
  if (existing.status === "DELIVERED") {
    return existing;
  }
  const updated = validateHuntIssuance({
    ...existing,
    status: "PENDING_INVENTORY_SPACE",
    failureReason: reason,
    attempts: existing.attempts + 1,
    updatedAt: now2
  });
  draft.state(key3, updated);
  return updated;
}
function recordHuntAmbiguousBlocked(draft, hunter, target, episode, reason, now2) {
  const key3 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key3);
  if (!existing) {
    const issuanceId = `issue_${hunter}_${target}_ep${episode}_ambig_${now2}`;
    const record = validateHuntIssuance({
      issuanceId,
      hunter,
      target,
      episode,
      licenseId: `hunt_${hunter}_${target}_ep${episode}_ambig`,
      kind: "PAID",
      cost: 2,
      status: "AMBIGUOUS_BLOCKED",
      createdAt: now2,
      updatedAt: now2,
      attempts: 1,
      failureReason: reason
    });
    draft.state(key3, record);
    return record;
  }
  validateHuntIssuance(existing);
  const updated = validateHuntIssuance({
    ...existing,
    status: "AMBIGUOUS_BLOCKED",
    failureReason: reason,
    attempts: existing.attempts + 1,
    updatedAt: now2
  });
  draft.state(key3, updated);
  return updated;
}
function revokeHuntIssuance(draft, hunter, target, episode, now2, reason = "REVOKED") {
  const key3 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key3);
  if (!existing) return void 0;
  validateHuntIssuance(existing);
  const updated = validateHuntIssuance({
    ...existing,
    status: "REVOKED",
    failureReason: reason,
    updatedAt: now2
  });
  draft.state(key3, updated);
  return updated;
}
function revokeHunterAllIssuances(draft, hunter, now2, reason = "HUNTER_DEATH") {
  const refs = draft.data(hunterIssuancesIndexKey(hunter)) ?? [];
  const results = [];
  for (const ref of refs) {
    const revoked = revokeHuntIssuance(draft, hunter, ref.target, ref.episode, now2, reason);
    if (revoked) results.push(revoked);
  }
  draft.removeEmpty(hunterIssuancesIndexKey(hunter));
  return results;
}
function revokeTargetAllIssuances(draft, target, episode, now2, reason = "TARGET_EPISODE_ENDED") {
  const hunters = draft.data(targetIssuancesIndexKey(target, episode)) ?? [];
  const results = [];
  for (const hunter of hunters) {
    const revoked = revokeHuntIssuance(draft, hunter, target, episode, now2, reason);
    if (revoked) results.push(revoked);
    const hunterRefs = (draft.data(hunterIssuancesIndexKey(hunter)) ?? []).filter(
      (r) => !(r.target === target && r.episode === episode)
    );
    if (hunterRefs.length > 0) {
      draft.state(hunterIssuancesIndexKey(hunter), hunterRefs);
    } else {
      draft.removeEmpty(hunterIssuancesIndexKey(hunter));
    }
  }
  draft.removeEmpty(targetIssuancesIndexKey(target, episode));
  return results;
}
function getHuntIssuance(reader, hunter, target, episode) {
  const key3 = huntIssuanceKey(hunter, target, episode);
  const data = "read" in reader && typeof reader.read === "function" ? reader.read(key3) : reader.data(key3);
  return data ? validateHuntIssuance(data) : void 0;
}
function getHunterIssuances(reader, hunter) {
  const indexKey2 = hunterIssuancesIndexKey(hunter);
  const refs = "read" in reader && typeof reader.read === "function" ? reader.read(indexKey2) : reader.data(indexKey2);
  if (!refs || !Array.isArray(refs)) return [];
  const results = [];
  for (const ref of refs) {
    const issuance = getHuntIssuance(reader, hunter, ref.target, ref.episode);
    if (issuance) results.push(issuance);
  }
  return results;
}
function canRetryDelivery(issuance) {
  if (!issuance) return false;
  if (issuance.status === "AMBIGUOUS_BLOCKED" || issuance.status === "DELIVERED" || issuance.status === "REVOKED") {
    return false;
  }
  return (issuance.status === "PENDING_INVENTORY_SPACE" || issuance.status === "READY") && issuance.attempts < 10;
}
function beginHuntNativeWrite(draft, hunter, target, episode, now2) {
  const key3 = huntIssuanceKey(hunter, target, episode), record = draft.data(key3);
  if (!record || !canRetryDelivery(validateHuntIssuance(record))) throw new Error("Compass write already attempted or blocked");
  const updated = { ...record, status: "INTENT", updatedAt: now2, attempts: record.attempts + 1 };
  draft.state(key3, updated);
  return updated;
}

// server-addons/economy/src/core/combat_services.ts
var profileId = (account) => `combat:profile:${account}`;
function sameArenaRoster(a, b) {
  return a.matchId === b.matchId && a.stakeTier === b.stakeTier && a.mode === b.mode && JSON.stringify(a.participants.map((p) => [p.playerId, p.team, p.initialRating])) === JSON.stringify(b.participants.map((p) => [p.playerId, p.team, p.initialRating]));
}
var bountyId = (account) => `combat:bounty:${account}`;
var streakReserveId = (account) => `royal:streak:${account}`;
var huntKey = (hunter, target) => `combat:hunt:${hunter}:${target}`;
var hunterLicensesKey = (hunter) => `combat:hunter_licenses:${hunter}`;
var targetHuntersKey = (target, episode) => `combat:target_hunters:${target}:${episode}`;
function revokeHunterLicenses(draft, hunter) {
  const targets = draft.data(hunterLicensesKey(hunter)) ?? [];
  for (const t of targets) draft.removeEmpty(huntKey(hunter, t));
  draft.removeEmpty(hunterLicensesKey(hunter));
  draft.removeEmpty(`combat:hunt:${hunter}`);
  revokeHunterAllIssuances(draft, hunter, draft.now);
}
function revokeTargetHunts(draft, target, episode) {
  const hunters = draft.data(targetHuntersKey(target, episode)) ?? [];
  for (const h of hunters) {
    draft.removeEmpty(huntKey(h, target));
    const licenses = (draft.data(hunterLicensesKey(h)) ?? []).filter((t) => t !== target);
    if (licenses.length > 0) draft.state(hunterLicensesKey(h), licenses);
    else draft.removeEmpty(hunterLicensesKey(h));
    const legacy = draft.data(`combat:hunt:${h}`);
    if (legacy?.target === target) draft.removeEmpty(`combat:hunt:${h}`);
  }
  draft.removeEmpty(targetHuntersKey(target, episode));
  revokeTargetAllIssuances(draft, target, episode, draft.now);
}
function releaseStreakReserve(draft, account) {
  const reserve = draft.hold(streakReserveId(account))?.coins ?? 0;
  if (reserve) draft.move(streakReserveId(account), ROYAL_FREE_HOLD, "ROYAL_TREASURY", reserve);
  revokeHunterLicenses(draft, account);
}
function blankBounty(target) {
  return { target, episode: 0, civic: 0, civicExpiry: 0, nextContribution: 1, contributions: [] };
}
function validateBounty(state, coins) {
  if (!state || typeof state.target !== "string" || !Number.isSafeInteger(state.episode) || state.episode < 0 || ![0, 50].includes(state.civic) || !Number.isSafeInteger(state.civicExpiry) || state.civicExpiry < 0 || !Number.isSafeInteger(state.nextContribution) || state.nextContribution < 1 || !Array.isArray(state.contributions) || state.contributions.length > 5 || new Set(state.contributions.map((c) => c.id)).size !== state.contributions.length || state.contributions.some((c) => !c.id || !c.poster || ![10, 20, 30, 40, 50].includes(c.amount) || c.fee !== c.amount / 10 || !Number.isSafeInteger(c.posted) || c.unlock !== c.posted + 144e5 || c.expires !== calculateBountyExpiry(c.posted)) || state.contributions.reduce((sum, c) => sum + c.amount, 0) > 50 || coins !== state.civic + state.contributions.reduce((sum, c) => sum + c.amount, 0)) throw new Error("Corrupt bounty collateral");
  return state;
}
function profile(draft, account) {
  const value = draft.data(profileId(account)) ?? { streak: createInitialStreakState(account, draft.account(account).displayName), elo: 1e3, arenaWins: 0, arenaLosses: 0, arenaDraws: 0 };
  if (!value.streak || value.streak.accountId !== account || !Number.isSafeInteger(value.elo) || value.elo < 500 || [value.arenaWins, value.arenaLosses, value.arenaDraws, value.streak.currentStreak, value.streak.killStreakBest, value.streak.slayerKillsTotal].some((n) => !Number.isSafeInteger(n) || n < 0)) throw new Error("Corrupt combat profile");
  return value;
}
function readBounty(draft, account) {
  return validateBounty(draft.data(bountyId(account)) ?? blankBounty(account), draft.hold(bountyId(account))?.coins ?? 0);
}
function saveBounty(draft, state) {
  const coins = state.civic + state.contributions.reduce((sum, c) => sum + c.amount, 0);
  draft.put(bountyId(state.target), "BOUNTY_ESCROW", coins, state, state.target);
}
function payNotice(draft, from, to, amount, event, kind, target) {
  const payment = draft.pay(from, to, amount, `claim:${event}:${to}`);
  if (amount) queueRewardNotice(draft, { id: event, kind, accountId: to, targetId: target, amount, ...payment, timestamp: draft.now });
  return payment;
}
var CombatServices = class {
  constructor(gateway) {
    this.gateway = gateway;
  }
  profile(account) {
    const data = this.gateway.read(profileId(account));
    return data ?? { streak: createInitialStreakState(account, this.gateway.engine.getAccount(account)?.displayName ?? account), elo: 1e3, arenaWins: 0, arenaLosses: 0, arenaDraws: 0 };
  }
  bounties() {
    return [...this.gateway.engine.getLedger().publicHolds.values()].filter((h) => h.kind === "BOUNTY_ESCROW" && h.holdId.startsWith("combat:bounty:") && h.coins > 0).map((h) => validateBounty(this.gateway.read(h.holdId), h.coins));
  }
  isWanted(accountId, now2) {
    if (this.gateway.read(`combat:pending_death:${accountId}`)) return false;
    const hold = this.gateway.engine.getLedger().publicHolds.get(bountyId(accountId));
    if (!hold || !hold.coins) return false;
    const bounty = validateBounty(this.gateway.read(hold.holdId), hold.coins);
    return bounty.civic > 0 && now2 < bounty.civicExpiry || bounty.contributions.some((c) => now2 < c.expires);
  }
  isAcceptedHunter(hunter, target, now2) {
    if (!this.isWanted(target, now2)) return false;
    const bounty = this.gateway.read(bountyId(target));
    if (!bounty) return false;
    const accepted = this.gateway.read(huntKey(hunter, target)) ?? this.gateway.read(`combat:hunt:${hunter}`);
    if (!accepted || accepted.target !== target) return false;
    return bounty.episode === accepted.episode;
  }
  acceptedHunts(hunter, now2) {
    const targets = this.gateway.read(hunterLicensesKey(hunter)) ?? [];
    const result = [];
    for (const target of targets) {
      const hunt = this.gateway.read(huntKey(hunter, target));
      if (hunt && this.isAcceptedHunter(hunter, target, now2)) result.push(hunt);
    }
    if (result.length === 0) {
      const legacy = this.gateway.read(`combat:hunt:${hunter}`);
      if (legacy && this.isAcceptedHunter(hunter, legacy.target, now2)) result.push(legacy);
    }
    return result;
  }
  acceptedHunt(hunter, now2) {
    const all = this.acceptedHunts(hunter, now2);
    return all.length > 0 ? all[all.length - 1] : void 0;
  }
  /** Called only for a confirmed, authorized native wilderness hit. Cooldown and
   * queued benefit publish together; relogging cannot obtain another activation. */
  recordHunterHit(target, hunter, damage, now2, wilderness) {
    if (!Number.isSafeInteger(now2) || now2 < 0 || !Number.isSafeInteger(now2 + 12e4)) throw Error("Invalid adrenaline time");
    if (!wilderness || !Number.isFinite(damage) || damage <= 0 || target === hunter || isBountyGracePeriod(now2) || this.isArenaAdmitted(target) || this.isArenaAdmitted(hunter) || !this.isAcceptedHunter(hunter, target, now2)) return false;
    const key3 = `combat:adrenaline:${target}`, cooldown = this.gateway.read(key3);
    if (cooldown && (!Number.isSafeInteger(cooldown.until) || cooldown.until < 0)) throw Error("Invalid adrenaline cooldown");
    if (cooldown && now2 < cooldown.until) return false;
    const life = this.gateway.read(`combat:life:${target}`);
    if (!life || life.dead) return false;
    const issuer = `adrenaline:${target}`, sequence = this.gateway.nextSequence(issuer);
    return this.gateway.transact({ issuer, sequence, body: { hunter, damage, lifeSequence: life.sequence }, now: now2 }, (draft) => {
      const currentLife = draft.data(`combat:life:${target}`), currentCooldown = draft.data(key3);
      if (currentLife?.sequence !== life.sequence || currentLife.dead || currentCooldown && now2 < currentCooldown.until || this.isArenaAdmitted(target) || this.isArenaAdmitted(hunter) || !this.isAcceptedHunter(hunter, target, now2)) throw Error("Adrenaline eligibility changed");
      draft.state(key3, { until: now2 + 12e4 });
      queueCombatEffect(draft, target, { id: `adrenaline_${sequence}`, kind: "ADRENALINE", createdAt: now2 });
      return { queued: true };
    }).queued;
  }
  acceptHunt(hunter, target, sequence, now2, isFreeRampage = false) {
    if (hunter === target || isBountyGracePeriod(now2)) throw new Error("Hunt acceptance pauses during grace");
    return this.gateway.transact({ issuer: `hunt:${hunter}`, sequence, body: { target, action: isFreeRampage ? "open_deputize" : "accept" }, now: now2 }, (draft) => {
      if (this.isArenaAdmitted(hunter)) throw new Error("Leave the arena before accepting a hunt");
      const state = readBounty(draft, target);
      if (!this.isWanted(target, now2)) throw new Error("Target has no active funded bounty");
      if (isFreeRampage) {
        const isRampageTarget = state.civic > 0 || profile(draft, target).streak.currentStreak >= 5;
        if (!isRampageTarget) throw new Error("Target is not in Rampage state");
      }
      const existing = draft.data(huntKey(hunter, target));
      const existingIssuance = getHuntIssuance(draft, hunter, target, state.episode);
      if (existing && existing.episode === state.episode) {
        return { accepted: true, target, licenseId: existing.licenseId ?? `hunt_${hunter}_${target}`, cost: 0, issuanceId: existingIssuance?.issuanceId };
      }
      const cost = isFreeRampage ? 0 : 2;
      if (!isFreeRampage) {
        draft.debit(hunter, 2);
        draft.routeFee(2, now2);
      }
      const currentProfile = profile(draft, hunter), required = currentProfile.streak.currentStreak < 5 ? 250 : 200;
      const already = draft.hold(streakReserveId(hunter))?.coins ?? 0;
      if (already < required) {
        const needed = required - already;
        const freeHold = draft.hold(ROYAL_FREE_HOLD)?.coins ?? 0;
        if (freeHold < needed) {
          throw new Error(`Insufficient royal treasury reserve to back hunt: required ${needed}, available ${freeHold}`);
        }
        draft.move(ROYAL_FREE_HOLD, streakReserveId(hunter), "ROYAL_TREASURY", needed, hunter);
      }
      const licenseId = isFreeRampage ? `hunt_${hunter}_${target}_ep${state.episode}_free` : `hunt_${hunter}_${target}_ep${state.episode}_${now2}`;
      const record = { licenseId, hunter, target, episode: state.episode, acceptedAt: now2, cost, trackerPaid: true };
      draft.state(huntKey(hunter, target), record);
      draft.state(`combat:hunt:${hunter}`, record);
      const currentLicenses = draft.data(hunterLicensesKey(hunter)) ?? [];
      if (!currentLicenses.includes(target)) draft.state(hunterLicensesKey(hunter), [...currentLicenses, target]);
      const targetHunters = draft.data(targetHuntersKey(target, state.episode)) ?? [];
      if (!targetHunters.includes(hunter)) draft.state(targetHuntersKey(target, state.episode), [...targetHunters, hunter]);
      const issuance = createHuntIssuanceIntent(draft, {
        hunter,
        target,
        episode: state.episode,
        licenseId,
        kind: isFreeRampage ? "FREE_RAMPAGE" : "PAID",
        cost,
        now: now2,
        status: "READY"
      });
      return { accepted: true, target, licenseId, cost, issuanceId: issuance.issuanceId };
    });
  }
  purchaseTracker(hunter, _sequence, now2) {
    const accepted = this.acceptedHunt(hunter, now2);
    if (!accepted || isBountyGracePeriod(now2)) throw new Error("Accept an active hunt outside grace first");
    return { target: accepted.target, cost: 0 };
  }
  postBounty(poster, target, amount, sequence, now2) {
    if (poster === target || ![10, 20, 30, 40, 50].includes(amount)) throw new Error("Choose another target and a bounty of 10/20/30/40/50");
    return this.gateway.transact({ issuer: `bounty:${poster}`, sequence, body: { target, amount }, now: now2 }, (draft) => {
      draft.account(target);
      const state = readBounty(draft, target);
      if (!state.civic && state.contributions.length === 0) state.episode++;
      if (state.contributions.some((c) => c.expires <= now2) || state.civic && state.civicExpiry <= now2) throw new Error("Bounty expiry is being settled; reopen board");
      if (state.contributions.reduce((sum, c) => sum + c.amount, 0) + amount > 50) throw new Error("Player bounty pool capped at 50 coins");
      const fee = calculatePostingFee(amount), cost = amount + fee;
      draft.debit(poster, cost);
      draft.routeFee(fee);
      const contribution = { id: `${target}_${state.nextContribution++}`, poster, amount, fee, posted: now2, unlock: now2 + 144e5, expires: calculateBountyExpiry(now2) };
      state.contributions.push(contribution);
      saveBounty(draft, state);
      return { contributionId: contribution.id, cost, expires: contribution.expires };
    });
  }
  cancelBounty(poster, target, contributionId, sequence, now2) {
    return this.gateway.transact({ issuer: `bounty:${poster}`, sequence, body: { target, contributionId, action: "cancel" }, now: now2 }, (draft) => {
      const state = readBounty(draft, target), contribution = state.contributions.find((c) => c.id === contributionId);
      if (!contribution || contribution.poster !== poster) throw new Error("Contribution not owned by this poster");
      if (now2 < contribution.unlock) throw new Error("Bounty cancellation locked for four hours");
      if (now2 >= contribution.expires) throw new Error("Contribution already expired");
      const payment = draft.pay(bountyId(target), poster, contribution.amount, `claim:cancel:${contributionId}`);
      state.contributions = state.contributions.filter((c) => c.id !== contributionId);
      saveBounty(draft, state);
      return payment;
    });
  }
  settleExpired(now2) {
    for (const pending of this.bounties()) {
      if (this.gateway.read(`combat:pending_death:${pending.target}`)) continue;
      if ((!pending.civic || pending.civicExpiry > now2) && pending.contributions.every((c) => c.expires > now2)) continue;
      const issuer = `expiry:${pending.target}`;
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target: pending.target, due: Math.min(...pending.contributions.map((c) => c.expires), pending.civic ? pending.civicExpiry : Infinity) }, now: now2 }, (draft) => {
        const state = readBounty(draft, pending.target);
        let payout = 0;
        if (state.civic && state.civicExpiry <= now2) {
          payout += state.civic;
          state.civic = 0;
          state.civicExpiry = 0;
        }
        for (const contribution of state.contributions.filter((c) => c.expires <= now2)) {
          const refund = contribution.survivalForfeited ? contribution.amount : contribution.amount / 2;
          payout += contribution.amount - refund;
          draft.pay(bountyId(state.target), contribution.poster, refund, `claim:survival:${contribution.id}:poster`);
        }
        if (payout) payNotice(draft, bountyId(state.target), state.target, payout, `survival_${state.target}_${issuer.split(":")[0]}_${draft.hold(bountyId(state.target)).revision}`, "BOUNTY");
        state.contributions = state.contributions.filter((c) => c.expires > now2);
        if (!state.civic && state.contributions.length === 0) revokeTargetHunts(draft, state.target, state.episode);
        saveBounty(draft, state);
        return { payout };
      });
    }
  }
  wildernessDeath(evidence) {
    if (!evidence.serverVerified || !evidence.wilderness || evidence.killer === evidence.victim) throw new Error("A verified wilderness death is required");
    const { victim, killer, now: now2, lifeSequence } = evidence;
    checkedCoins(lifeSequence, "victim life");
    if (evidence.encounter) validateEncounter(evidence.encounter);
    const recovery = this.gateway.read(`combat:disconnect:${victim}`);
    const recoveryAuthorization = recovery && recovery.lifeSequence === lifeSequence && ["EXECUTING", "DEATH_CONFIRMED", "HELD"].includes(recovery.phase) ? { accountId: victim, consequenceId: recovery.consequenceId, lifeSequence } : void 0;
    return this.gateway.transact({ issuer: `death:${victim}`, sequence: lifeSequence, body: { victim, killer }, now: now2, combatLogRecovery: recoveryAuthorization }, (draft) => {
      const target = readBounty(draft, victim), outlaw = profile(draft, victim);
      if (this.isArenaAdmitted(victim)) throw new Error("Arena results cannot claim wilderness bounties");
      if (!killer) {
        releaseStreakReserve(draft, victim);
        if (target.civic) draft.move(bountyId(victim), ROYAL_FREE_HOLD, "ROYAL_TREASURY", target.civic);
        target.civic = 0;
        target.civicExpiry = 0;
        target.contributions = target.contributions.map((c) => ({ ...c, survivalForfeited: true }));
        saveBounty(draft, target);
        outlaw.streak = processStreakReset(outlaw.streak, "WILDERNESS_PVE_DEATH").newState;
        draft.state(profileId(victim), outlaw);
        return { eligible: false, payout: 0, streak: 0, ascension: false };
      }
      if (isBountyGracePeriod(now2)) {
        releaseStreakReserve(draft, victim);
        outlaw.streak = processStreakReset(outlaw.streak, "WILDERNESS_PVP_DEATH").newState;
        draft.state(profileId(victim), outlaw);
        return { eligible: false, payout: 0, streak: 0, ascension: false };
      }
      const hunter = profile(draft, killer);
      if (this.isArenaAdmitted(killer)) throw new Error("Arena results cannot claim wilderness bounties");
      const defendingHunt = draft.data(huntKey(victim, killer)) ?? draft.data(`combat:hunt:${victim}`), defenderBounty = readBounty(draft, killer);
      const encounter = evidence.encounter, killerLife = draft.data(`combat:life:${killer}`);
      const defensiveEncounter = !!encounter && encounter.initiator === victim && encounter.defender === killer && encounter.initiatorLife === lifeSequence && encounter.defenderLife === killerLife?.sequence && now2 >= encounter.lastHitAt && now2 < encounter.lastHitAt + 1e4;
      const counterKill = defensiveEncounter && defendingHunt?.target === killer && defendingHunt.episode === defenderBounty.episode && (defenderBounty.civic > 0 && now2 < defenderBounty.civicExpiry || defenderBounty.contributions.some((c) => now2 < c.expires));
      if (counterKill) {
        releaseStreakReserve(draft, victim);
        const transferred = Math.min(5, draft.account(victim).coins);
        if (transferred) {
          draft.debit(victim, transferred);
          const hold = `counter:${victim}:${lifeSequence}`;
          draft.put(hold, "BOUNTY_ESCROW", transferred);
          payNotice(draft, hold, killer, transferred, `counter_${victim}_${lifeSequence}`, "BOUNTY", victim);
          draft.removeEmpty(hold);
        }
        draft.removeEmpty(huntKey(victim, killer));
        draft.removeEmpty(`combat:hunt:${victim}`);
        const vLicenses = (draft.data(hunterLicensesKey(victim)) ?? []).filter((t) => t !== killer);
        if (vLicenses.length) draft.state(hunterLicensesKey(victim), vLicenses);
        else draft.removeEmpty(hunterLicensesKey(victim));
        queueCombatEffect(draft, killer, { id: `counter_${victim}_${lifeSequence}`, kind: "COUNTER_HEAL", healHp: 6, createdAt: now2 });
        outlaw.streak = processStreakReset(outlaw.streak, "WILDERNESS_PVP_DEATH").newState;
        draft.state(profileId(victim), outlaw);
        return { eligible: false, payout: transferred, streak: hunter.streak.currentStreak, ascension: false };
      }
      const funds = target.civic + target.contributions.reduce((sum, c) => sum + c.amount, 0);
      if (target.civic && now2 >= target.civicExpiry || target.contributions.some((c) => now2 >= c.expires)) throw new Error("Expired bounty must settle before kill receipt");
      const event = `kill_${victim}_${lifeSequence}`;
      let result;
      if (funds) {
        const acceptance = draft.data(huntKey(killer, victim)) ?? draft.data(`combat:hunt:${killer}`);
        if (acceptance?.target !== victim || acceptance.episode !== target.episode) throw new Error("Hunter has not accepted this bounty episode");
        const own = readBounty(draft, killer);
        result = processWildernessBountyKill(hunter.streak, {
          killerAccountId: killer,
          killerDisplayName: draft.account(killer).displayName,
          victimAccountId: victim,
          victimDisplayName: draft.account(victim).displayName,
          isEligibleWildernessBounty: true,
          inArena: false,
          activeCivicBountyOnKiller: own.civic,
          activePlayerBountyOnKiller: own.contributions.reduce((sum, c) => sum + c.amount, 0),
          timestamp: now2
        });
        if (result.isRampage) {
          if (own.civic) throw new Error("Civic episode already funded");
          if (!own.civic && own.contributions.length === 0) own.episode++;
          draft.move(streakReserveId(killer), bountyId(killer), "BOUNTY_ESCROW", 50, killer);
          own.civic = 50;
          own.civicExpiry = calculateBountyExpiry(now2);
          saveBounty(draft, own);
          queueRewardNotice(draft, { id: `rampage_${killer}_${lifeSequence}_${victim}`, kind: "RAMPAGE", accountId: killer, amount: 50, paidCoins: 0, pendingCoins: 0, timestamp: now2 });
        }
        if (result.isAscension) {
          const ownFunds = own.civic + own.contributions.reduce((sum, c) => sum + c.amount, 0);
          const awardHold = `ascension:${killer}`;
          draft.move(streakReserveId(killer), awardHold, "ROYAL_TREASURY", 200);
          if (ownFunds) draft.move(bountyId(killer), awardHold, "ROYAL_TREASURY", ownFunds);
          payNotice(draft, awardHold, killer, 200 + ownFunds, `ascension_${killer}_${hunter.streak.totalAscensions + 1}`, "ASCENSION");
          own.civic = 0;
          own.civicExpiry = 0;
          own.contributions = [];
          saveBounty(draft, own);
          draft.state(`combat:hall:${killer}`, result.ascensionResult.hallOfFameEntry);
        }
        hunter.streak = result.newState;
        draft.state(profileId(killer), hunter);
        if (result.killRewards) queueCombatEffect(draft, killer, { id: event, kind: "KILL_REWARDS", rewards: result.killRewards, createdAt: now2 });
        payNotice(draft, bountyId(victim), killer, funds, event, "BOUNTY", victim);
        for (const poster of new Set(target.contributions.map((contribution) => contribution.poster))) queueTrophy(
          draft,
          { key: `trophy:${poster}:${victim}:${lifeSequence}`, poster, target: victim, hunter: killer, streak: outlaw.streak.currentStreak, timestamp: now2 }
        );
        target.civic = 0;
        target.civicExpiry = 0;
        target.contributions = [];
        saveBounty(draft, target);
        revokeTargetHunts(draft, victim, target.episode);
      }
      outlaw.streak = processStreakReset(outlaw.streak, "WILDERNESS_PVP_DEATH").newState;
      draft.state(profileId(victim), outlaw);
      releaseStreakReserve(draft, victim);
      return { eligible: funds > 0, payout: funds, streak: hunter.streak.currentStreak, ascension: result?.isAscension ?? false };
    });
  }
  joinArena(accountId, mode, stake, sequence, now2, eligible) {
    if (!["1v1", "2v2"].includes(mode) || ![5, 10, 25].includes(stake) || !eligible(accountId)) throw new Error("Arena admission unavailable");
    return this.gateway.transact({ issuer: `arena:${accountId}`, sequence, body: { mode, stake }, now: now2 }, (draft) => {
      const queue = draft.data("arena:queue") ?? { entries: [], nextMatch: 1 };
      if (queue.entries.length >= 64 || queue.entries.some((e) => e.accountId === accountId) || profile(draft, accountId).arenaMatch) throw new Error("Account already admitted or queue full");
      draft.debit(accountId, stake);
      draft.put(`arena:queue:${accountId}`, "ARENA_ESCROW", stake, void 0, accountId);
      queue.entries.push({ accountId, mode, stake, queuedAt: now2 });
      const candidates = queue.entries.filter((e) => e.mode === mode && e.stake === stake && eligible(e.accountId)).slice(0, mode === "1v1" ? 2 : 4);
      let matchId;
      if (candidates.length === (mode === "1v1" ? 2 : 4)) {
        matchId = `arena_${queue.nextMatch++}`;
        const match = createMatch({ matchId, mode, stakeTier: stake, createdAt: now2, participants: candidates.map((entry, index2) => ({
          playerId: entry.accountId,
          team: index2 < candidates.length / 2 ? "team_a" : "team_b",
          initialRating: profile(draft, entry.accountId).elo
        })) });
        draft.put(`arena:match:${matchId}`, "ARENA_ESCROW", 0, match);
        for (const entry of candidates) {
          draft.move(`arena:queue:${entry.accountId}`, `arena:match:${matchId}`, "ARENA_ESCROW", stake);
          draft.removeEmpty(`arena:queue:${entry.accountId}`);
          const p = profile(draft, entry.accountId);
          p.arenaMatch = matchId;
          draft.state(profileId(entry.accountId), p);
          const life = draft.data(`combat:life:${entry.accountId}`) ?? { sequence: 1, dead: false };
          if (life.dead || draft.data(`arena:respawn:${entry.accountId}`)) throw Error("Previous arena respawn must finish before admission");
          draft.state(`combat:life:${entry.accountId}`, life);
          draft.state(`arena:respawn:${entry.accountId}`, { matchId, phase: "RESERVED", lifeSequence: life.sequence });
        }
        draft.put(`arena:match:${matchId}`, "ARENA_ESCROW", stake * candidates.length, match);
        queue.entries = queue.entries.filter((e) => !candidates.includes(e));
      }
      draft.state("arena:queue", queue);
      return { queued: !matchId, ...matchId ? { matchId } : {} };
    });
  }
  matches() {
    return [...this.gateway.engine.getLedger().publicHolds.values()].filter((h) => h.holdId.startsWith("arena:match:") && h.coins > 0).map((h) => this.gateway.read(h.holdId));
  }
  cancelQueue(accountId, now2) {
    const queue = this.gateway.read("arena:queue");
    if (!queue?.entries.some((e) => e.accountId === accountId)) return;
    const issuer = `arena_queue_cancel:${accountId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { accountId }, now: now2 }, (draft) => {
      const state = draft.data("arena:queue"), entry = state.entries.find((e) => e.accountId === accountId);
      if (!entry) return { refunded: 0 };
      draft.pay(`arena:queue:${accountId}`, accountId, entry.stake, `claim:queue:${accountId}:${draft.hold(`arena:queue:${accountId}`).createdAt}`);
      draft.removeEmpty(`arena:queue:${accountId}`);
      state.entries = state.entries.filter((e) => e.accountId !== accountId);
      draft.state("arena:queue", state);
      return { refunded: entry.stake };
    });
  }
  isArenaAdmitted(accountId) {
    const marker = this.gateway.read(`arena:respawn:${accountId}`);
    if (!marker) return !!this.profile(accountId).arenaMatch;
    if (!["RESERVED", "ADMITTED", "DEAD"].includes(marker.phase) || typeof marker.matchId !== "string" || !marker.matchId || !Number.isSafeInteger(marker.lifeSequence) || marker.lifeSequence < 1) throw Error("Invalid arena admission record");
    return marker.phase !== "RESERVED";
  }
  isCurrentArenaReservation(accountId, matchId) {
    const marker = this.gateway.read(`arena:respawn:${accountId}`);
    const life = this.gateway.read(`combat:life:${accountId}`);
    return !!marker && marker.matchId === matchId && ["RESERVED", "ADMITTED"].includes(marker.phase) && !!life && life.dead === false && Number.isSafeInteger(marker.lifeSequence) && marker.lifeSequence > 0 && life.sequence === marker.lifeSequence;
  }
  activateArenaAdmission(matchId, now2) {
    const issuer = `arena_admission:${matchId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { matchId }, now: now2 }, (draft) => {
      const match = draft.data(`arena:match:${matchId}`);
      if (!match || draft.hold(`arena:match:${matchId}`)?.coins !== match.stakeTier * match.participants.length) throw Error("Arena collateral is unavailable");
      for (const participant of match.participants) {
        if (!this.isCurrentArenaReservation(participant.playerId, matchId)) throw Error("Arena reservation or player life changed before staging");
        const key3 = `arena:respawn:${participant.playerId}`, marker = draft.data(key3);
        draft.state(key3, { ...marker, phase: "ADMITTED" });
      }
      return { staged: true };
    });
  }
  recordArenaDeath(accountId, now2) {
    const marker = this.gateway.read(`arena:respawn:${accountId}`);
    if (!marker) return;
    const issuer = `death:${accountId}`;
    this.gateway.transact({ issuer, sequence: marker.lifeSequence, body: { victim: accountId, arenaMatch: marker.matchId }, now: now2 }, (draft) => {
      const saved = draft.data(`arena:respawn:${accountId}`);
      const life = draft.data(`combat:life:${accountId}`);
      if (!saved || saved.matchId !== marker.matchId || !life || life.sequence !== marker.lifeSequence) throw Error("Arena death identity changed");
      if (saved.phase === "DEAD") return { recorded: true };
      if (saved.phase !== "ADMITTED") throw Error("Invalid arena respawn phase");
      draft.state(`arena:respawn:${accountId}`, { ...saved, phase: "DEAD" });
      draft.state(`combat:life:${accountId}`, { ...life, dead: true });
      return { recorded: true };
    });
  }
  beginLife(accountId, respawn, now2) {
    const key3 = `combat:life:${accountId}`, existing = this.gateway.read(key3);
    if (existing && !respawn) return existing.sequence;
    const issuer = `life:${accountId}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { respawn }, now: now2 }, (draft) => {
      const previous = draft.data(key3);
      if (previous && !previous.dead) return { sequence: previous.sequence };
      const sequence = (previous?.sequence ?? 0) + 1;
      checkedCoins(sequence, "player incarnation");
      const arena = draft.data(`arena:respawn:${accountId}`);
      if (respawn && arena?.phase === "DEAD") draft.removeEmpty(`arena:respawn:${accountId}`);
      draft.state(key3, { sequence, dead: false });
      return { sequence };
    }).sequence;
  }
  pendingDeath(evidence) {
    const issuer = `death_capture:${evidence.victim}`, key3 = `combat:pending_death:${evidence.victim}`;
    const existing = this.gateway.read(key3);
    if (existing) {
      if (existing.lifeSequence === evidence.lifeSequence) return;
      throw new Error("Previous death consequence unresolved");
    }
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { life: evidence.lifeSequence }, now: evidence.now }, (draft) => {
      const life = draft.data(`combat:life:${evidence.victim}`);
      if (!life || life.dead || life.sequence !== evidence.lifeSequence) throw new Error("Death does not belong to an active incarnation");
      draft.state(key3, evidence);
      draft.state(`combat:life:${evidence.victim}`, { ...life, dead: true });
      return { recorded: true };
    });
  }
  resolvePendingDeaths() {
    const events = [...this.gateway.engine.getLedger().publicHolds.values()].filter((h) => h.holdId.startsWith("combat:pending_death:")).map((h) => this.gateway.read(h.holdId));
    for (const event of events) {
      this.wildernessDeath(event);
      const issuer = `death_ack:${event.victim}`;
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { life: event.lifeSequence }, now: Date.now() }, (draft) => {
        draft.removeEmpty(`combat:pending_death:${event.victim}`);
        return { acknowledged: true };
      });
    }
  }
  saveArenaOutcome(outcome, now2) {
    if (outcome.state !== "GG" || !["team_a", "team_b", "DRAW"].includes(outcome.outcome ?? "") || !Number.isSafeInteger(outcome.ggStartedAt) || outcome.ggStartedAt < outcome.createdAt) throw Error("Arena result is not final");
    const key3 = `arena:match:${outcome.matchId}`, existing = this.gateway.read(key3);
    if (!existing || !sameArenaRoster(existing, outcome)) throw Error("Arena result does not match its reserved roster");
    if (existing.state === "GG") {
      if (existing.outcome !== outcome.outcome || JSON.stringify(existing.participants) !== JSON.stringify(outcome.participants)) throw Error("A different arena result is already saved");
      return;
    }
    if (existing.state === "SETTLED") return;
    if (existing.state !== "QUEUED" && existing.state !== "STAGING" && existing.state !== "ACTIVE") throw Error("Arena result was already cancelled");
    this.gateway.transact({
      issuer: `arena_outcome:${outcome.matchId}`,
      sequence: 1,
      // The complete immutable result belongs in the authoritative match record,
      // not the bounded replay cursor (a four-player result exceeds 512 bytes).
      body: { matchId: outcome.matchId, outcome: outcome.outcome, ggStartedAt: outcome.ggStartedAt },
      now: now2
    }, (draft) => {
      const current = draft.data(key3);
      if (!current || !sameArenaRoster(current, outcome) || draft.hold(key3)?.coins !== outcome.stakeTier * outcome.participants.length) throw Error("Arena result collateral changed");
      draft.put(key3, "ARENA_ESCROW", draft.hold(key3).coins, outcome);
      return { saved: true };
    });
  }
  settleSavedArenaOutcomes(now2) {
    for (const match of this.matches()) if (match.state === "GG" && Number.isSafeInteger(match.ggStartedAt) && now2 >= match.ggStartedAt + 6e3) this.settleArena(match, now2);
  }
  settleArena(outcome, now2) {
    const issuer = `arena_result:${outcome.matchId}`;
    this.gateway.transact({ issuer, sequence: 1, body: { matchId: outcome.matchId, outcome: outcome.outcome ?? "CANCELLED" }, now: now2 }, (draft) => {
      const key3 = `arena:match:${outcome.matchId}`, original = draft.data(key3);
      if (!original || !sameArenaRoster(original, outcome)) throw new Error("Arena outcome does not match reserved entrants");
      if (original.state === "GG" && (outcome.state === "CANCELLED" || original.outcome !== outcome.outcome)) throw Error("A saved arena result cannot be replaced or refunded");
      const settled = outcome.state === "CANCELLED" ? cancelMatch(original, outcome.cancelReason ?? "Interrupted", now2) : outcome.state === "SETTLED" ? outcome : settleMatch(outcome, now2);
      const result = settled.settlement;
      if (!result) throw new Error("Arena outcome not final");
      if (draft.hold(key3)?.coins !== result.totalPot) throw new Error("Arena collateral mismatch");
      for (const player of result.playerSettlements) {
        draft.pay(key3, player.playerId, player.payout + player.refund, `claim:${outcome.matchId}:${player.playerId}`);
        draft.state(`arena:spawn_cleanup:${outcome.matchId}:${player.playerId}`, { matchId: outcome.matchId, accountId: player.playerId });
        const p = profile(draft, player.playerId);
        delete p.arenaMatch;
        const arena = draft.data(`arena:respawn:${player.playerId}`);
        if (arena?.phase === "ADMITTED" || arena?.phase === "RESERVED") draft.removeEmpty(`arena:respawn:${player.playerId}`);
        if (settled.state !== "CANCELLED") {
          p.elo = player.newRating;
          if (result.outcome === "DRAW") p.arenaDraws++;
          else if (player.payout > 0) p.arenaWins++;
          else p.arenaLosses++;
        }
        draft.state(profileId(player.playerId), p);
      }
      draft.reduce(key3, result.houseFee);
      draft.routeFee(result.houseFee);
      draft.put(key3, "ARENA_ESCROW", 0, settled);
      return { matchId: outcome.matchId, settled: true };
    });
  }
  pendingArenaSpawnCleanup() {
    return [...this.gateway.engine.getLedger().publicHolds.keys()].filter((key3) => key3.startsWith("arena:spawn_cleanup:")).map((key3) => {
      const entry = this.gateway.read(key3);
      if (!entry || typeof entry.matchId !== "string" || !entry.matchId || typeof entry.accountId !== "string" || !entry.accountId || key3 !== `arena:spawn_cleanup:${entry.matchId}:${entry.accountId}`) throw Error("Invalid arena spawn cleanup record");
      return entry;
    });
  }
  acknowledgeArenaSpawnCleanup(matchId, accountId, now2) {
    const key3 = `arena:spawn_cleanup:${matchId}:${accountId}`;
    if (!this.gateway.read(key3)) return;
    const issuer = `arena_spawn_ack:${accountId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { matchId }, now: now2 }, (draft) => {
      const entry = draft.data(key3);
      if (!entry || entry.matchId !== matchId || entry.accountId !== accountId) throw Error("Arena spawn cleanup identity changed");
      draft.removeEmpty(key3);
      return { acknowledged: true };
    });
  }
  beginIssuanceWrite(hunter, target, episode, now2) {
    const issuer = `hunt_native:${hunter}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target, episode }, now: now2 }, (draft) => {
      beginHuntNativeWrite(draft, hunter, target, episode, now2);
      return { started: true };
    });
  }
  recordIssuanceDelivery(hunter, target, episode, witness, now2) {
    const issuer = `hunt_deliv:${hunter}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target, episode, action: "witness_delivery" }, now: now2 }, (draft) => {
      return witnessHuntDelivery(draft, hunter, target, episode, witness, now2);
    });
  }
  recordIssuanceSpaceBlocked(hunter, target, episode, now2, reason = "INVENTORY_FULL") {
    const issuer = `hunt_space:${hunter}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target, episode, action: "space_blocked" }, now: now2 }, (draft) => {
      return recordHuntSpaceBlocked(draft, hunter, target, episode, now2, reason);
    });
  }
  recordIssuanceAmbiguousBlocked(hunter, target, episode, reason, now2) {
    const issuer = `hunt_ambig:${hunter}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target, episode, reason, action: "ambig_blocked" }, now: now2 }, (draft) => {
      return recordHuntAmbiguousBlocked(draft, hunter, target, episode, reason, now2);
    });
  }
  getIssuance(hunter, target, episode) {
    return getHuntIssuance(this.gateway, hunter, target, episode);
  }
  hunterIssuances(hunter) {
    return getHunterIssuances(this.gateway, hunter);
  }
};

// server-addons/economy/src/gameplay/combat_log_native.ts
import { world as world4, system as system4, PlayerPermissionLevel } from "@minecraft/server";

// server-addons/economy/src/core/combat_log_recovery.ts
var key2 = (owner) => `combat:disconnect:${owner}`;
var token = (value, label, max = 128) => {
  if (typeof value !== "string" || !value || value.length > max || /[\x00-\x1f\x7f]/.test(value)) throw Error(`Invalid combat-log ${label}`);
  return value;
};
var integer = (value, label, min = 0) => {
  if (!Number.isSafeInteger(value) || value < min) throw Error(`Invalid combat-log ${label}`);
};
function validateDeparture(value) {
  token(value.accountId, "account");
  token(value.opponentAccountId, "opponent");
  token(value.sessionId, "session");
  if (value.accountId === value.opponentAccountId) throw Error("Combat-log requires a distinct opponent");
  integer(value.lifeSequence, "life", 1);
  integer(value.departedAt, "departure");
  integer(value.lastAcceptedHitAt, "hit");
  if (value.departedAt < value.lastAcceptedHitAt || value.departedAt - value.lastAcceptedHitAt >= 1e4) throw Error("Combat-log tag expired or clock regressed");
  if (!value.location || !["minecraft:overworld", "minecraft:nether", "minecraft:the_end"].includes(value.location.dimension) || ![value.location.x, value.location.y, value.location.z].every(Number.isFinite) || Math.abs(value.location.x) > 3e7 || Math.abs(value.location.z) > 3e7 || value.location.y < -2048 || value.location.y > 2048) throw Error("Invalid combat-log location");
}
function validate3(value, owner) {
  if (!value || value.version !== 1 || value.accountId !== owner) throw Error("Invalid combat-log record identity");
  validateDeparture(value);
  token(value.consequenceId, "consequence", 240);
  if (value.consequenceId !== `clog_${owner}_${value.lifeSequence}_${value.departedAt}` || !["READY", "EXECUTING", "DEATH_CONFIRMED", "HELD", "COMPLETE"].includes(value.phase) || typeof value.financialAcknowledged !== "boolean" || typeof value.deathAcknowledged !== "boolean") throw Error("Invalid combat-log record state");
  if (value.bootId !== void 0) token(value.bootId, "boot");
  if (value.executionEntityId !== void 0) token(value.executionEntityId, "execution entity");
  if (value.executionSessionId !== void 0) token(value.executionSessionId, "execution session");
  if (!!value.executionEntityId !== !!value.executionSessionId) throw Error("Incomplete combat-log execution session");
  if (value.executingAt !== void 0) {
    integer(value.executingAt, "execution");
    if (value.executingAt < value.departedAt) throw Error("Combat-log execution predates departure");
  }
  if (value.graveId !== void 0) token(value.graveId, "grave");
  if (value.emptyCustody !== void 0 && value.emptyCustody !== true) throw Error("Invalid empty custody receipt");
  if (value.graveId && value.emptyCustody) throw Error("Conflicting combat-log custody receipts");
  if (["EXECUTING", "DEATH_CONFIRMED", "COMPLETE"].includes(value.phase) && (!value.bootId || value.executingAt === void 0)) throw Error("Combat-log execution identity missing");
  if (value.deathAcknowledged && !value.bootId) throw Error("Uncorrelated combat-log death");
  if (value.phase === "DEATH_CONFIRMED" && !value.deathAcknowledged) throw Error("Combat-log death proof missing");
  if (value.phase === "COMPLETE" && (!value.deathAcknowledged || !value.financialAcknowledged || !value.graveId && !value.emptyCustody)) throw Error("Incomplete combat-log consequence");
  if (value.phase === "HELD" && !value.heldReason) throw Error("Combat-log review reason missing");
  return value;
}
var CombatLogRecovery = class {
  constructor(gateway) {
    this.gateway = gateway;
  }
  read(owner) {
    const record = this.gateway.read(key2(owner));
    return record ? validate3(record, owner) : void 0;
  }
  blocksGameplay(owner) {
    const record = this.read(owner);
    return !!record && record.phase !== "COMPLETE";
  }
  confirmDeparture(departure, now2) {
    validateDeparture(departure);
    integer(now2, "confirmation");
    if (now2 < departure.departedAt) throw Error("Combat-log confirmation clock regressed");
    const existing = this.read(departure.accountId);
    if (existing && existing.phase !== "COMPLETE") {
      if (existing.lifeSequence === departure.lifeSequence && existing.departedAt === departure.departedAt && JSON.stringify(existing.location) === JSON.stringify(departure.location) && existing.sessionId === departure.sessionId && existing.opponentAccountId === departure.opponentAccountId && existing.lastAcceptedHitAt === departure.lastAcceptedHitAt) return existing;
      throw Error("Previous combat-log consequence unresolved");
    }
    if (existing && departure.lifeSequence <= existing.lifeSequence) throw Error("Combat-log life already consumed");
    const issuer = `disconnect_capture:${departure.accountId}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { life: departure.lifeSequence, departure: departure.departedAt }, now: now2 }, (draft) => {
      draft.account(departure.accountId);
      const life = draft.data(`combat:life:${departure.accountId}`);
      if (!life || life.dead || life.sequence !== departure.lifeSequence || draft.data(`arena:respawn:${departure.accountId}`)) throw Error("Combat-log departure life/arena state changed");
      const record = {
        ...departure,
        location: { ...departure.location },
        version: 1,
        consequenceId: `clog_${departure.accountId}_${departure.lifeSequence}_${departure.departedAt}`,
        phase: "READY",
        financialAcknowledged: false,
        deathAcknowledged: false
      };
      validate3(record, departure.accountId);
      draft.state(key2(departure.accountId), record);
      return record;
    });
  }
  beginExecution(owner, consequenceId, lifeSequence, bootId, now2, session) {
    token(bootId, "boot");
    integer(now2, "execution");
    if (session) {
      token(session.entityId, "execution entity");
      token(session.sessionId, "execution session");
    }
    return this.change(owner, consequenceId, "begin", now2, (record, draft) => {
      if (record.phase !== "READY") throw Error("Combat-log execution is not ready; never repeat an uncertain death");
      const life = draft.data(`combat:life:${owner}`);
      if (record.lifeSequence !== lifeSequence || life?.sequence !== lifeSequence || life.dead || draft.data(`arena:respawn:${owner}`)) throw Error("Combat-log reconnect life/arena state changed");
      record.phase = "EXECUTING";
      record.bootId = bootId;
      record.executingAt = now2;
      if (session) {
        record.executionEntityId = session.entityId;
        record.executionSessionId = session.sessionId;
      }
    });
  }
  acknowledgeDeath(owner, consequenceId, lifeSequence, now2) {
    return this.change(owner, consequenceId, "death", now2, (record) => {
      if (record.lifeSequence !== lifeSequence || !["EXECUTING", "DEATH_CONFIRMED", "HELD", "COMPLETE"].includes(record.phase) || !record.bootId) throw Error("Combat-log death does not match execution");
      record.deathAcknowledged = true;
      if (record.phase === "EXECUTING") record.phase = "DEATH_CONFIRMED";
    });
  }
  acknowledgeGrave(owner, consequenceId, receipt, now2) {
    if (!!receipt.graveId === !!receipt.emptyCustody) throw Error("Exactly one verified combat-log custody receipt required");
    if (receipt.graveId) token(receipt.graveId, "grave");
    return this.change(owner, consequenceId, "grave", now2, (record) => {
      if (!record.bootId || record.phase === "READY") throw Error("Combat-log grave has no execution");
      if (record.graveId && record.graveId !== receipt.graveId || record.emptyCustody && !receipt.emptyCustody) throw Error("Combat-log custody identity changed");
      record.graveId = receipt.graveId;
      record.emptyCustody = receipt.emptyCustody;
    });
  }
  acknowledgeFinancial(owner, consequenceId, lifeSequence, now2) {
    return this.change(owner, consequenceId, "finance", now2, (record) => {
      if (record.lifeSequence !== lifeSequence || !record.deathAcknowledged) throw Error("Combat-log payment must follow its verified death");
      record.financialAcknowledged = true;
    });
  }
  holdUncertainExecution(owner, currentBoot, now2) {
    token(currentBoot, "boot");
    const record = this.read(owner);
    if (!record || record.phase === "READY" || record.phase === "COMPLETE" || record.bootId === currentBoot) return record;
    return this.change(owner, record.consequenceId, "hold", now2, (value) => {
      value.phase = "HELD";
      value.heldReason = "Execution interrupted; inspect actual death, grave and financial receipts before resolving. Do not repeat native death.";
    });
  }
  holdForReview(owner, consequenceId, reason, now2) {
    token(reason, "review reason", 512);
    const record = this.read(owner);
    if (record?.consequenceId === consequenceId && (record.phase === "COMPLETE" || record.phase === "HELD" && record.heldReason === reason)) return record;
    return this.change(owner, consequenceId, "review", now2, (value) => {
      value.phase = "HELD";
      value.heldReason = reason;
    });
  }
  change(owner, id, action, now2, edit) {
    const record = this.read(owner);
    if (!record || record.consequenceId !== id) throw Error("Combat-log consequence identity changed");
    integer(now2, "update");
    if (now2 < record.departedAt) throw Error("Combat-log update clock regressed");
    const issuer = `disconnect_${action}:${owner}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { consequenceId: id }, now: now2 }, (draft) => {
      const current = validate3(draft.data(key2(owner)), owner);
      if (current.consequenceId !== id) throw Error("Combat-log consequence identity changed");
      edit(current, draft);
      if (current.deathAcknowledged && current.financialAcknowledged && (current.graveId || current.emptyCustody)) {
        current.phase = "COMPLETE";
        delete current.heldReason;
      }
      validate3(current, owner);
      draft.state(key2(owner), current);
      return current;
    });
  }
};

// server-addons/economy/src/runtime/combat_log_departures.ts
var CombatLogDepartures = class {
  constructor(maximumPlayers = 256) {
    this.maximumPlayers = maximumPlayers;
    if (!Number.isSafeInteger(maximumPlayers) || maximumPlayers < 2 || maximumPlayers > 1024) throw Error("Invalid departure capture capacity");
  }
  hits = /* @__PURE__ */ new Map();
  candidates = /* @__PURE__ */ new Map();
  scheduled = /* @__PURE__ */ new Map();
  stopping = false;
  acceptedHit(attacker, target, now2) {
    if (this.stopping) return;
    if (!attacker || !target || attacker === target || !Number.isSafeInteger(now2) || now2 < 0) throw Error("Invalid accepted combat hit");
    for (const [owner, hit] of this.hits) if (now2 >= hit.at + 1e4) this.hits.delete(owner);
    const additional = Number(!this.hits.has(attacker)) + Number(!this.hits.has(target));
    if (this.hits.size + additional > this.maximumPlayers) throw Error("Combat tag capture capacity reached");
    if ([attacker, target].some((owner) => (this.hits.get(owner)?.at ?? 0) > now2)) throw Error("Combat tag clock regressed");
    this.hits.set(attacker, { opponent: target, at: now2 });
    this.hits.set(target, { opponent: attacker, at: now2 });
  }
  beforeLeave(entityId, observation, now2) {
    if (this.stopping) return;
    if (!entityId || !observation.accountId || !observation.sessionId || !Number.isSafeInteger(now2) || now2 < 0 || !Number.isSafeInteger(observation.lifeSequence) || observation.lifeSequence < 1) throw Error("Invalid departure observation");
    this.candidates.delete(entityId);
    if (observation.inArena) return;
    const hit = this.hits.get(observation.accountId);
    if (!hit || now2 < hit.at || now2 >= hit.at + 1e4) return;
    if (this.candidates.size >= this.maximumPlayers) throw Error("Departure observation capacity reached");
    this.candidates.set(entityId, {
      accountId: observation.accountId,
      sessionId: observation.sessionId,
      lifeSequence: observation.lifeSequence,
      location: { ...observation.location },
      departedAt: now2,
      lastAcceptedHitAt: hit.at,
      opponentAccountId: hit.opponent
    });
  }
  afterLeave(entityId, schedule, confirm) {
    const departure = this.candidates.get(entityId);
    this.candidates.delete(entityId);
    if (!departure || this.stopping) return;
    this.scheduled.set(entityId, departure);
    schedule(() => {
      if (this.stopping || this.scheduled.get(entityId) !== departure) return;
      this.scheduled.delete(entityId);
      this.hits.delete(departure.accountId);
      confirm({ ...departure, location: { ...departure.location } });
    });
  }
  clearAfterDeath(accountId) {
    this.hits.delete(accountId);
    for (const [entityId, departure] of this.candidates) if (departure.accountId === accountId) this.candidates.delete(entityId);
    for (const [entityId, departure] of this.scheduled) if (departure.accountId === accountId) this.scheduled.delete(entityId);
  }
  shutdown() {
    this.stopping = true;
    this.hits.clear();
    this.candidates.clear();
    this.scheduled.clear();
  }
};

// server-addons/economy/src/gameplay/combat_log_coordinator.ts
var CombatLogCoordinator = class {
  constructor(recovery, port, bootId) {
    this.recovery = recovery;
    this.port = port;
    this.bootId = bootId;
  }
  departures = new CombatLogDepartures();
  stopping = false;
  acceptedHit(attackerAccount, targetAccount) {
    if (this.port.qualified && !this.stopping) this.departures.acceptedHit(attackerAccount, targetAccount, this.port.now());
  }
  beforeLeave(entityId) {
    if (!this.port.qualified || this.stopping) return;
    const observation = this.port.observe(entityId);
    if (!observation) return;
    this.departures.beforeLeave(entityId, observation, this.port.now());
  }
  afterLeave(entityId) {
    this.departures.afterLeave(entityId, (callback) => this.port.writable(callback), (departure) => {
      if (!this.stopping && this.port.qualified) this.recovery.confirmDeparture(departure, this.port.now());
    });
  }
  shutdown() {
    this.stopping = true;
    this.departures.shutdown();
  }
  confirmedOrdinaryDeath(accountId) {
    this.departures.clearAfterDeath(accountId);
  }
  reconnect(entityId) {
    if (this.stopping) return;
    const player = this.port.observe(entityId);
    if (!player) return;
    let record = this.recovery.holdUncertainExecution(player.accountId, this.bootId, this.port.now());
    if (!record || record.phase === "COMPLETE") return;
    if (!this.port.qualified || record.phase !== "READY" || player.inArena || player.lifeSequence !== record.lifeSequence) {
      this.port.notifyPending(entityId, "Your saved combat-log consequence needs verified recovery. Items remain protected; contact an operator if held.");
      return;
    }
    const originalSession = player.sessionId;
    this.port.writable(() => {
      if (this.stopping || !this.port.qualified) return;
      const current = this.port.observe(entityId);
      if (!current || current.accountId !== player.accountId || current.sessionId !== originalSession || current.lifeSequence !== record.lifeSequence || current.inArena) return;
      record = this.recovery.read(current.accountId);
      if (record?.phase !== "READY") return;
      this.recovery.beginExecution(current.accountId, record.consequenceId, current.lifeSequence, this.bootId, this.port.now(), { entityId, sessionId: current.sessionId });
      this.port.requestExecution({
        version: 1,
        consequenceId: record.consequenceId,
        accountId: current.accountId,
        entityId,
        sessionId: current.sessionId,
        lifeSequence: record.lifeSequence,
        location: { ...record.location }
      });
    });
  }
  acknowledge(request, receipt) {
    const record = this.recovery.read(request.accountId), { accountId, consequenceId } = request;
    if (!record || record.consequenceId !== consequenceId || record.lifeSequence !== request.lifeSequence || record.executionEntityId !== request.entityId || record.executionSessionId !== request.sessionId) throw Error("Combat-log receipt identity mismatch");
    if (receipt.heldReason) return this.recovery.holdForReview(accountId, consequenceId, receipt.heldReason, this.port.now());
    if (receipt.death) this.recovery.acknowledgeDeath(accountId, consequenceId, record.lifeSequence, this.port.now());
    if (receipt.graveId || receipt.emptyCustody) this.recovery.acknowledgeGrave(accountId, consequenceId, receipt, this.port.now());
    if (receipt.financial) this.recovery.acknowledgeFinancial(accountId, consequenceId, record.lifeSequence, this.port.now());
    return this.recovery.read(accountId);
  }
};

// server-addons/economy/src/gameplay/combat_log_native.ts
function combatLogRequest(record) {
  if (!record.executionEntityId || !record.executionSessionId) throw Error("Combat-log execution session missing");
  return {
    version: 1,
    accountId: record.accountId,
    consequenceId: record.consequenceId,
    entityId: record.executionEntityId,
    sessionId: record.executionSessionId,
    lifeSequence: record.lifeSequence,
    location: { ...record.location }
  };
}
function installCombatLogNative(state, qualification) {
  if (state.combatLog) return;
  const sessions2 = /* @__PURE__ */ new Map();
  let serial = 0, stopping = false;
  const boot = `clog_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const before = world4.beforeEvents, after = world4.afterEvents, shutdown = system4.beforeEvents?.shutdown;
  const supported = [before.playerLeave, after.playerLeave, after.playerSpawn, system4.afterEvents.scriptEventReceive, shutdown].every((signal) => typeof signal?.subscribe === "function" && typeof signal?.unsubscribe === "function");
  const register = (player) => {
    if (player?.isValid) sessions2.set(player.id, { player, token: `${boot}_${++serial}` });
  };
  for (const player of world4.getAllPlayers()) register(player);
  const recovery = new CombatLogRecovery(state.gateway);
  const qualified = () => supported && !stopping && qualification();
  const send = (action, request) => world4.getDimension("minecraft:overworld").runCommand("scriptevent economy:combat_log " + JSON.stringify({ action, request }));
  const notified = /* @__PURE__ */ new Set();
  const coordinator = new CombatLogCoordinator(recovery, {
    get qualified() {
      return qualified();
    },
    observe: (entityId) => {
      const binding = state.online.get(entityId), session = sessions2.get(entityId);
      if (!binding || !session || !binding.player.isValid || session.player !== binding.player) return;
      const life = state.gateway.read(`combat:life:${binding.account}`);
      if (!life) return;
      return {
        entityId,
        accountId: binding.account,
        sessionId: session.token,
        lifeSequence: life.sequence,
        location: { ...binding.player.location, dimension: binding.player.dimension.id },
        inArena: state.combat.isArenaAdmitted(binding.account) || state.classify?.(binding.player) === "ARENA"
      };
    },
    writable: (callback) => {
      system4.run(() => {
        try {
          callback();
        } catch (error) {
          state.lastError = String(error);
          console.warn("[Combat-log] Recovery held: " + String(error));
        }
      });
    },
    requestExecution: (request) => send("EXECUTE", request),
    notifyPending: (entityId, message) => state.online.get(entityId)?.player.sendMessage("\xA7e[Combat-log] " + message),
    now: Date.now
  }, boot);
  state.combatLog = { recovery, coordinator, qualified, ownsWilderness: qualified() };
  const subscribe = (signal, callback) => {
    signal.subscribe(callback);
    state.stop.push(() => signal.unsubscribe(callback));
  };
  if (!supported) return;
  subscribe(shutdown, () => {
    stopping = true;
    coordinator.shutdown();
  });
  subscribe(before.playerLeave, (event) => {
    try {
      coordinator.beforeLeave(event.player.id);
    } catch (error) {
      state.lastError = String(error);
    }
  });
  subscribe(after.playerLeave, (event) => {
    try {
      coordinator.afterLeave(event.playerId);
    } catch (error) {
      state.lastError = String(error);
    }
    sessions2.delete(event.playerId);
  });
  subscribe(after.playerSpawn, (event) => {
    register(event.player);
    system4.run(() => {
      try {
        coordinator.reconnect(event.player.id);
      } catch (error) {
        state.lastError = String(error);
      }
    });
  });
  subscribe(system4.afterEvents.scriptEventReceive, (event) => {
    if (event.id !== "economy:combat_log_ack" || event.sourceType !== "Server" || event.sourceEntity || event.sourceBlock || stopping) return;
    try {
      if (event.message.length > 4096) return;
      const packet = JSON.parse(event.message), request = packet.request;
      if (packet.version !== 1 || request?.version !== 1) return;
      const record = recovery.read(request.accountId);
      if (!record || record.consequenceId !== request.consequenceId) return;
      if (packet.phase === "HELD" || packet.phase === "REJECTED") {
        const reason = typeof packet.reason === "string" ? packet.reason.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 400) : "Native grave recovery requires operator review.";
        coordinator.acknowledge(request, { heldReason: reason || "Native grave recovery requires operator review." });
        if (!notified.has(request.consequenceId)) {
          notified.add(request.consequenceId);
          state.online.get(request.entityId)?.player.sendMessage("\xA7e[Combat-log] Recovery is held safely for operator review: " + reason);
          for (const player of world4.getAllPlayers()) if (player.playerPermissionLevel === PlayerPermissionLevel.Operator) player.sendMessage("\xA7e[Combat-log review] " + request.accountId + ": " + reason);
        }
        return;
      }
      if (packet.phase === "GRAVE_READY") {
        coordinator.acknowledge(request, { death: true, graveId: packet.graveId });
        const financial = state.gateway.read(`service:cursor:death:${request.accountId}`);
        if (financial?.lastSequence === request.lifeSequence && !state.gateway.read(`combat:pending_death:${request.accountId}`)) coordinator.acknowledge(request, { financial: true });
        if (recovery.read(request.accountId)?.phase === "COMPLETE") send("COMPLETE", request);
      }
    } catch (error) {
      state.lastError = String(error);
      console.warn("[Combat-log] Native acknowledgement held: " + String(error));
    }
  });
  const interval = system4.runInterval(() => {
    if (stopping || !state.gateway.ready) return;
    for (const binding of state.online.values()) try {
      const record = recovery.read(binding.account);
      if (!record || record.phase === "COMPLETE") continue;
      if (record.phase === "READY") coordinator.reconnect(binding.player.id);
      else if (record.executionEntityId) send("STATUS", combatLogRequest(record));
    } catch (error) {
      state.lastError = String(error);
    }
  }, 40);
  state.stop.push(() => {
    stopping = true;
    coordinator.shutdown();
    system4.clearRun(interval);
  });
  for (const player of world4.getAllPlayers()) system4.run(() => coordinator.reconnect(player.id));
}

// server-addons/economy/src/gameplay/treasury_alerts.ts
import { PlayerPermissionLevel as PlayerPermissionLevel2 } from "@minecraft/server";
var CHECKPOINT = "economy:treasury_low_alert";
function notifyTreasuryOperators(players, freeCoins, now2) {
  for (const player of players) {
    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel2.Operator) continue;
    try {
      const raw = player.getDynamicProperty(CHECKPOINT);
      const previous = raw === void 0 ? void 0 : JSON.parse(String(raw));
      const decision = treasuryAlertDecision(freeCoins, now2, previous);
      if (JSON.stringify(previous) !== JSON.stringify(decision.checkpoint)) {
        const encoded = JSON.stringify(decision.checkpoint);
        player.setDynamicProperty(CHECKPOINT, encoded);
        if (player.getDynamicProperty(CHECKPOINT) !== encoded) throw new Error("Alert checkpoint could not be verified");
      }
      if (decision.notify) player.sendMessage(`\xA7e[Treasury \u2014 operators only] Free reserve is ${freeCoins} coins, below ${TREASURY_LOW_FREE_COINS}. Reserved rewards are excluded. Replenish through Royal Treasury at the bank. Starting reserve target: ${STARTING_TREASURY_DIAMONDS} diamonds.`);
    } catch (error) {
      console.warn(`[Treasury alerts] ${String(error)}`);
    }
  }
}

// server-addons/economy/src/core/pvp_policy.ts
function isPlayerAttackAllowed(input) {
  if (!input.attacker || !input.target || input.attacker === input.target || !input.sameDimension || input.attackerProtected || input.targetProtected) return false;
  if (input.attackerInArena || input.targetInArena) return input.sameActiveArena && input.arenaOpponent;
  if (input.gracePeriod) return false;
  return input.targetWanted && input.acceptedHunt || input.retaliationExpires !== void 0 && input.retaliationExpires > input.now;
}
function validHunterAttribution(tag, now2, dimension) {
  return tag && tag.expires > now2 && tag.dimension === dimension ? tag.hunter : void 0;
}

// server-addons/economy/src/runtime/tracker_compass.ts
var DEFAULT_SPATIAL_RESOLUTION_METERS = 50;
var ADRENALINE_COOLDOWN_MS = 120 * 1e3;
var EXECUTIONER_SENSE_HP_THRESHOLD = 8;
var EXECUTIONER_SENSE_PARTICLE_ID = "minecraft:redstone_ore_dust_particle";
var CARDINAL_DIRECTIONS = Object.freeze([
  "North",
  "North-East",
  "East",
  "South-East",
  "South",
  "South-West",
  "West",
  "North-West"
]);
function deepFreeze7(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key3 of Object.keys(obj)) {
    const val = obj[key3];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze7(val);
    }
  }
  return obj;
}
function calculateCardinalDirection(from, to) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (dx === 0 && dz === 0) {
    return "North";
  }
  const degrees = Math.atan2(dz, dx) * 180 / Math.PI;
  const bearing = (degrees + 90 + 360) % 360;
  if (bearing >= 337.5 || bearing < 22.5) return "North";
  if (bearing < 67.5) return "North-East";
  if (bearing < 112.5) return "East";
  if (bearing < 157.5) return "South-East";
  if (bearing < 202.5) return "South";
  if (bearing < 247.5) return "South-West";
  if (bearing < 292.5) return "West";
  return "North-West";
}
function formatApproximateDistance(distance, resolution = 50) {
  if (!Number.isFinite(distance) || distance < 0) {
    return `~0m`;
  }
  const step = resolution === 10 ? 10 : 50;
  const rounded = Math.max(step, Math.round(distance / step) * step);
  return `~${rounded}m`;
}
function formatBiomeName(rawBiome) {
  if (!rawBiome || typeof rawBiome !== "string") {
    return "Unknown";
  }
  const stripped = rawBiome.startsWith("minecraft:") ? rawBiome.slice(10) : rawBiome;
  return stripped.split("_").filter((segment) => segment.length > 0).map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ");
}
function formatTrackerCompassHud(params) {
  const {
    isOnline,
    targetDimensionId,
    hunterDimensionId,
    targetLocation,
    hunterLocation,
    targetBiome,
    resolution = DEFAULT_SPATIAL_RESOLUTION_METERS
  } = params;
  if (!isOnline) {
    return "\u{1F9ED} Target: Signal Lost (Offline)";
  }
  if (!targetDimensionId || !hunterDimensionId || targetDimensionId.toLowerCase() !== hunterDimensionId.toLowerCase()) {
    return "\u{1F9ED} Target: Signal Lost (Different Dimension)";
  }
  if (!targetLocation || !hunterLocation || !Number.isFinite(targetLocation.x) || !Number.isFinite(targetLocation.z) || !Number.isFinite(hunterLocation.x) || !Number.isFinite(hunterLocation.z)) {
    return "\u{1F9ED} Target: Signal Lost (Unavailable)";
  }
  const dx = targetLocation.x - hunterLocation.x;
  const dz = targetLocation.z - hunterLocation.z;
  const distance2D = Math.sqrt(dx * dx + dz * dz);
  const approxDist = formatApproximateDistance(distance2D, resolution);
  const direction = calculateCardinalDirection(hunterLocation, targetLocation);
  const biome = formatBiomeName(targetBiome ?? "Unknown");
  return `\u{1F9ED} Target: ${approxDist} ${direction} (${biome})`;
}
function evaluateExecutionerSense(params) {
  const {
    targetCurrentHp,
    hasActiveLicenseOnTarget
  } = params;
  if (!hasActiveLicenseOnTarget) {
    return deepFreeze7({
      shouldEmitParticles: false,
      targetCurrentHp,
      hpThreshold: EXECUTIONER_SENSE_HP_THRESHOLD,
      particleId: EXECUTIONER_SENSE_PARTICLE_ID,
      reason: "VIEWER_NOT_LICENSED"
    });
  }
  if (!Number.isFinite(targetCurrentHp) || targetCurrentHp <= 0) {
    return deepFreeze7({ shouldEmitParticles: false, targetCurrentHp, hpThreshold: EXECUTIONER_SENSE_HP_THRESHOLD, particleId: EXECUTIONER_SENSE_PARTICLE_ID, reason: "HEALTH_UNVERIFIED" });
  }
  if (targetCurrentHp >= EXECUTIONER_SENSE_HP_THRESHOLD) {
    return deepFreeze7({
      shouldEmitParticles: false,
      targetCurrentHp,
      hpThreshold: EXECUTIONER_SENSE_HP_THRESHOLD,
      particleId: EXECUTIONER_SENSE_PARTICLE_ID,
      reason: "HEALTH_ABOVE_THRESHOLD"
    });
  }
  return deepFreeze7({
    shouldEmitParticles: true,
    targetCurrentHp,
    hpThreshold: EXECUTIONER_SENSE_HP_THRESHOLD,
    particleId: EXECUTIONER_SENSE_PARTICLE_ID
  });
}
function getHeldBountyCompassIdentity(player) {
  if (!player || player.isValid === false) return void 0;
  const identity2 = (item2) => {
    if (item2?.typeId !== "economy:bounty_compass") return;
    const target = item2.getDynamicProperty?.("economy:target"), hunter = item2.getDynamicProperty?.("economy:hunter");
    const licenseId = item2.getDynamicProperty?.("economy:license_id"), episode = item2.getDynamicProperty?.("economy:episode");
    if (typeof target !== "string" || !target || typeof hunter !== "string" || !hunter || typeof licenseId !== "string" || !licenseId || !Number.isSafeInteger(episode) || episode < 1) return;
    return { target, hunter, licenseId, episode };
  };
  try {
    const equippable = player.getComponent?.("minecraft:equippable");
    for (const slot of ["Mainhand", "Offhand"]) {
      const found = identity2(equippable?.getEquipment?.(slot));
      if (found) return found;
    }
    const inv = player.getComponent?.("minecraft:inventory") ?? player.getComponent?.("inventory");
    if (typeof player.selectedSlotIndex === "number") return identity2(inv?.container?.getItem?.(player.selectedSlotIndex));
  } catch {
  }
  return void 0;
}
function cleanupPlayerBountyCompasses(player, filter) {
  if (!player || player.isValid === false) return 0;
  let removed = 0;
  try {
    const inv = player.getComponent?.("minecraft:inventory") ?? player.getComponent?.("inventory");
    const equippable = player.getComponent?.("minecraft:equippable");
    const matchesFilter = (item2) => {
      if (!item2) return false;
      const isCustomCompass = item2.typeId === "economy:bounty_compass";
      const itemTarget = item2.getDynamicProperty?.("economy:target") ?? item2.getDynamicProperty?.("target");
      const itemHunter = item2.getDynamicProperty?.("economy:hunter") ?? item2.getDynamicProperty?.("hunter");
      const itemLicense = item2.getDynamicProperty?.("economy:license_id") ?? item2.getDynamicProperty?.("license_id");
      const itemEpisode = item2.getDynamicProperty?.("economy:episode") ?? item2.getDynamicProperty?.("episode");
      if (!isCustomCompass) return false;
      if (filter?.target !== void 0 && filter.target !== itemTarget) return false;
      if (filter?.hunter !== void 0 && filter.hunter !== itemHunter) return false;
      if (filter?.licenseId !== void 0 && filter.licenseId !== itemLicense) return false;
      if (filter?.episode !== void 0 && filter.episode !== itemEpisode) return false;
      return true;
    };
    if (inv?.container && typeof inv.container.getItem === "function" && typeof inv.container.setItem === "function") {
      const size = typeof inv.container.size === "number" ? inv.container.size : 36;
      for (let i = 0; i < size; i++) {
        const item2 = inv.container.getItem(i);
        if (matchesFilter(item2)) {
          inv.container.setItem(i, void 0);
          removed++;
        }
      }
    }
    if (equippable && typeof equippable.getEquipment === "function" && typeof equippable.setEquipment === "function") {
      const offHand = equippable.getEquipment("Offhand");
      if (matchesFilter(offHand)) {
        equippable.setEquipment("Offhand", void 0);
        removed++;
      }
      const mainHand = equippable.getEquipment("Mainhand");
      if (matchesFilter(mainHand)) {
        equippable.setEquipment("Mainhand", void 0);
        removed++;
      }
    }
  } catch {
  }
  return removed;
}
function hasPlayerBountyCompass(player, targetAccount, expectedHunter, expectedEpisode, expectedLicense) {
  if (!player || player.isValid === false || !targetAccount) return false;
  try {
    const ownerId = expectedHunter ?? player?.accountId ?? player?.account ?? player?.id ?? player?.name;
    const matchesCompass = (item2) => {
      if (item2?.typeId !== "economy:bounty_compass") return false;
      const itemTarget = item2.getDynamicProperty?.("economy:target") ?? item2.getDynamicProperty?.("target");
      if (itemTarget !== targetAccount) return false;
      const itemHunter = item2.getDynamicProperty?.("economy:hunter");
      if (itemHunter !== void 0) {
        if (!ownerId || itemHunter !== ownerId) {
          return false;
        }
      } else if (expectedHunter !== void 0) {
        return false;
      }
      const itemEpisode = item2.getDynamicProperty?.("economy:episode");
      if (expectedEpisode !== void 0) {
        if (itemEpisode === void 0 || itemEpisode !== expectedEpisode) {
          return false;
        }
      }
      if (expectedLicense !== void 0 && item2.getDynamicProperty?.("economy:license_id") !== expectedLicense) return false;
      return true;
    };
    const inv = player.getComponent?.("minecraft:inventory") ?? player.getComponent?.("inventory");
    if (inv?.container && typeof inv.container.getItem === "function") {
      const size = typeof inv.container.size === "number" ? inv.container.size : 36;
      for (let i = 0; i < size; i++) {
        const item2 = inv.container.getItem(i);
        if (matchesCompass(item2)) return true;
      }
    }
    const equippable = player.getComponent?.("minecraft:equippable");
    if (equippable && typeof equippable.getEquipment === "function") {
      if (matchesCompass(equippable.getEquipment("Offhand"))) return true;
      if (matchesCompass(equippable.getEquipment("Mainhand"))) return true;
    }
  } catch {
    return false;
  }
  return false;
}
function spawnExecutionerParticles(viewer, location) {
  if (!viewer || viewer.isValid !== true || typeof viewer.spawnParticle !== "function") return false;
  try {
    viewer.spawnParticle(EXECUTIONER_SENSE_PARTICLE_ID, location);
    return true;
  } catch {
    return false;
  }
}

// server-addons/economy/src/gameplay/wealth_hud.ts
import { ScriptEventSource as ScriptEventSource2, system as system6, world as world5 } from "@minecraft/server";

// server-addons/economy/src/runtime/hud_notice.ts
import { system as system5 } from "@minecraft/server";

// server-addons/economy/src/gameplay/wealth_hud.ts
var HUD_NOTICE_EVENT = "economy:hud_notice";

// server-addons/economy/src/runtime/crown_items.ts
import {
  ItemStack as ItemStack3,
  EnchantmentTypes,
  Potions
} from "@minecraft/server";

// server-addons/economy/src/gameplay/crown_finance_adapter.ts
import { world as world6 } from "@minecraft/server";

// server-addons/economy/src/gameplay/bank_access.ts
import { EquipmentSlot as EquipmentSlot2 } from "@minecraft/server";

// server-addons/economy/src/gameplay/crown_auction_ui.ts
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";

// server-addons/economy/src/gameplay/combat_ui.ts
import {
  ActionFormData as ActionFormData3,
  ModalFormData as ModalFormData2,
  MessageFormData as MessageFormData2
} from "@minecraft/server-ui";

// server-addons/economy/src/gameplay/slayer_standings.ts
import { world as world7 } from "@minecraft/server";
import { ActionFormData as ActionFormData2 } from "@minecraft/server-ui";
function sanitizePlayerDisplayName(rawName, maxLength = 24) {
  if (rawName === void 0 || rawName === null) return "Unknown";
  let s = String(rawName);
  s = s.replace(/§[0-9a-fk-or]/gi, "");
  s = s.replace(/[/@"'`\\;$<>]/g, "");
  s = s.replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  if (s.length === 0) return "Unknown";
  if (s.length > maxLength) {
    const code = s.charCodeAt(maxLength - 1);
    if (code >= 55296 && code <= 56319) {
      s = s.slice(0, maxLength - 1);
    } else {
      s = s.slice(0, maxLength);
    }
  }
  return s.length > 0 ? s : "Unknown";
}

// server-addons/economy/src/gameplay/financial_gameplay.ts
var checkBountyCombat;
function isBountyCombatAllowed(targetId, attackerId) {
  return checkBountyCombat?.(targetId, attackerId) ?? false;
}
var installed;
function financialServices() {
  return installed;
}
function available(state) {
  try {
    return state.platform.bank.isMaintenance() === false && state.platform.engine.getBankCommission()?.commissioned === true && state.gateway.ready;
  } catch {
    return false;
  }
}
function name(state, account) {
  return sanitizePlayerDisplayName(account ? state.platform.engine.getAccount(account)?.displayName ?? "Player" : "Player");
}
function broadcastReward(state, notice) {
  const pending = notice.pendingCoins > 0 ? ` Award recorded; ${notice.pendingCoins} coins protected pending account capacity.` : "";
  let message;
  if (notice.kind === "MEGA_CANCELLED") message = "\xA7e[MEGA] This week\u2019s draw was cancelled: fewer than three buyers. Ticket refunds are credited or protected.";
  else if (notice.kind === "RAMPAGE") {
    message = `\xA7c[RAMPAGE] ${name(state, notice.accountId)} reached five wilderness bounty kills. Civic bounty: 50 coins.`;
    if (notice.accountId) distributeRampageCompasses(state, notice.accountId);
  } else message = `\xA76[${notice.kind}] ${name(state, notice.accountId)} ${notice.kind === "BOUNTY" ? "earned" : "won"} ${notice.amount} coins${notice.targetId ? ` for defeating ${name(state, notice.targetId)}` : ""}.${pending}`;
  world8.sendMessage(message);
  const recipient = [...state.online.values()].find((p) => p.account === notice.accountId)?.player;
  if (recipient?.isValid) {
    recipient.sendMessage(`\xA7a[Bank receipt] ${notice.paidCoins} coins credited.${pending}`);
    if (notice.kind !== "RAMPAGE" && notice.kind !== "MEGA_CANCELLED") {
      try {
        recipient.playSound("random.levelup");
        recipient.spawnParticle("minecraft:totem_particle", recipient.location);
      } catch {
      }
    }
  }
}
function resolveAttackingPlayer(source) {
  if (!source) return void 0;
  if (source.damagingEntity?.typeId === "minecraft:player") {
    return source.damagingEntity;
  }
  const projectile = source.damagingProjectile;
  if (projectile) {
    try {
      const comp = projectile.getComponent("minecraft:projectile");
      if (comp?.owner?.typeId === "minecraft:player") {
        return comp.owner;
      }
    } catch {
    }
  }
  return void 0;
}
function createBountyCompass(targetName, targetAccount, hunterAccount, licenseId, episode = 1) {
  if (!targetAccount || !hunterAccount || !licenseId || !Number.isSafeInteger(episode) || episode < 1) {
    throw new Error("Invalid bounty compass parameters");
  }
  let item2;
  try {
    item2 = new ItemStack4("economy:bounty_compass", 1);
  } catch (err) {
    throw new Error(`Custom bounty compass item unsupported: ${String(err)}`);
  }
  try {
    item2.nameTag = `\xA76Bounty Compass: ${targetName}`;
    item2.lockMode = ItemLockMode.inventory;
    item2.keepOnDeath = true;
    item2.setDynamicProperty("economy:target", targetAccount);
    item2.setDynamicProperty("economy:hunter", hunterAccount);
    item2.setDynamicProperty("economy:license_id", licenseId);
    item2.setDynamicProperty("economy:episode", episode);
  } catch (err) {
    throw new Error(`Dynamic properties or item lock unsupported: ${String(err)}`);
  }
  if (item2.lockMode !== ItemLockMode.inventory) {
    throw new Error("Bounty compass lockMode is not inventory");
  }
  if (item2.keepOnDeath !== true) {
    throw new Error("Bounty compass keepOnDeath is not true");
  }
  if (item2.getDynamicProperty("economy:target") !== targetAccount || item2.getDynamicProperty("economy:hunter") !== hunterAccount || item2.getDynamicProperty("economy:license_id") !== licenseId || item2.getDynamicProperty("economy:episode") !== episode) {
    throw new Error("Bounty compass property verification failed");
  }
  return item2;
}
function deliverBountyCompass(state, player, hunterAccount, targetAccount, targetName, episode, licenseId, isFree) {
  if (!player.isValid) return { delivered: false };
  const saved = state.combat.getIssuance(hunterAccount, targetAccount, episode);
  if (!saved || saved.licenseId !== licenseId || !canRetryDelivery(saved)) return { delivered: false, ambiguous: saved?.status === "INTENT" || saved?.status === "AMBIGUOUS_BLOCKED" };
  const inv = player.getComponent("minecraft:inventory") ?? player.getComponent("inventory");
  if (!inv?.container) {
    state.combat.recordIssuanceSpaceBlocked(hunterAccount, targetAccount, episode, Date.now(), "CONTAINER_UNAVAILABLE");
    return { delivered: false, spaceBlocked: true };
  }
  let emptyCount = inv.container.emptySlotsCount;
  if (emptyCount === void 0 && typeof inv.container.getItem === "function") {
    emptyCount = 0;
    const size = typeof inv.container.size === "number" ? inv.container.size : 36;
    for (let i = 0; i < size; i++) {
      if (!inv.container.getItem(i)) emptyCount++;
    }
  }
  if (!Number.isSafeInteger(emptyCount) || emptyCount <= 0) {
    state.combat.recordIssuanceSpaceBlocked(hunterAccount, targetAccount, episode, Date.now(), "INVENTORY_FULL");
    player.sendMessage("\xA7e[Hunt] Your inventory is full. Your tracking compass will be delivered when space is available.");
    return { delivered: false, spaceBlocked: true };
  }
  let compass;
  try {
    compass = createBountyCompass(targetName, targetAccount, hunterAccount, licenseId, episode);
  } catch (err) {
    state.combat.recordIssuanceAmbiguousBlocked(hunterAccount, targetAccount, episode, "ITEM_CREATION_FAILED: " + String(err), Date.now());
    player.sendMessage("\xA7c[Hunt] Failed to create custom bounty compass: unsupported native capability.");
    return { delivered: false, ambiguous: true };
  }
  state.combat.beginIssuanceWrite(hunterAccount, targetAccount, episode, Date.now());
  let leftover;
  let addThrew = false;
  let addErr;
  try {
    leftover = inv.container.addItem(compass);
  } catch (err) {
    addThrew = true;
    addErr = err;
  }
  if (addThrew) {
    state.combat.recordIssuanceAmbiguousBlocked(hunterAccount, targetAccount, episode, "ADD_ITEM_THROW: " + String(addErr), Date.now());
    player.sendMessage("\xA7c[Hunt] Delivery could not be verified; automatic retry blocked.");
    return { delivered: false, ambiguous: true };
  }
  if (leftover && leftover.amount > 0) {
    state.combat.recordIssuanceAmbiguousBlocked(hunterAccount, targetAccount, episode, "ADD_ITEM_REMAINDER", Date.now());
    player.sendMessage("\xA7c[Hunt] Partial delivery detected; automatic retry blocked.");
    return { delivered: false, ambiguous: true };
  }
  if (!hasPlayerBountyCompass(player, targetAccount, hunterAccount, episode, licenseId)) {
    state.combat.recordIssuanceAmbiguousBlocked(hunterAccount, targetAccount, episode, "READBACK_FAILED", Date.now());
    player.sendMessage("\xA7c[Hunt] Inventory readback verification failed; automatic retry blocked.");
    return { delivered: false, ambiguous: true };
  }
  state.combat.recordIssuanceDelivery(
    hunterAccount,
    targetAccount,
    episode,
    {
      typeId: "economy:bounty_compass",
      licenseId,
      target: targetAccount,
      hunter: hunterAccount,
      episode,
      deliveredAt: Date.now()
    },
    Date.now()
  );
  player.sendMessage(
    isFree ? `\xA76[Manhunt] Active Rampage Compass issued tracking \xA7c${targetName}\xA76!` : `\xA7a[Hunt] Accepted ${targetName}. Compass added to inventory.`
  );
  return { delivered: true };
}
function distributeRampageCompasses(state, targetAccount) {
  const targetName = name(state, targetAccount);
  const bounty = state.combat.bounties().find((b) => b.target === targetAccount);
  const episode = bounty?.episode ?? 1;
  const now2 = Date.now();
  for (const { account: hunterAccount, player } of state.online.values()) {
    if (hunterAccount === targetAccount) continue;
    if (!player.isValid) continue;
    if (hasPlayerBountyCompass(player, targetAccount, hunterAccount, episode)) continue;
    const existingIssuance = state.combat.getIssuance(hunterAccount, targetAccount, episode);
    if (existingIssuance?.status === "AMBIGUOUS_BLOCKED" || existingIssuance?.status === "DELIVERED") continue;
    try {
      ensureAcceptedHunt(state, hunterAccount, targetAccount, now2);
    } catch (err) {
      console.warn(`[ECONOMY_COMBAT] Free Rampage entitlement failed for ${hunterAccount}: ${String(err)}`);
      continue;
    }
    const licenseId = `hunt_${hunterAccount}_${targetAccount}_ep${episode}_free`;
    deliverBountyCompass(state, player, hunterAccount, targetAccount, targetName, episode, licenseId, true);
  }
}
function ensureAcceptedHunt(state, hunterAccount, targetAccount, now2) {
  if (state.combat.isAcceptedHunter(hunterAccount, targetAccount, now2)) return;
  const bounty = state.combat.bounties().find((b) => b.target === targetAccount);
  if (!bounty || !state.combat.isWanted(targetAccount, now2)) return;
  const sequence = state.gateway.nextSequence(`hunt:${hunterAccount}`);
  state.combat.acceptHunt(hunterAccount, targetAccount, sequence, now2, true);
}
function installFinancialGameplay(platform) {
  if (installed) {
    if (installed.platform !== platform) throw new Error("Finance platform already installed");
    return;
  }
  const gateway = new FinancialGateway(platform.engine), state = {
    platform,
    gateway,
    lottery: new LotteryServices(gateway),
    combat: new CombatServices(gateway),
    phoenix: new PhoenixRecovery(gateway, `phoenix_${Date.now()}_${Math.random().toString(36).slice(2)}`),
    online: /* @__PURE__ */ new Map(),
    deathProducer: false,
    stop: []
  };
  installed = state;
  const combatEffects = new CombatEffects(gateway, new NativeCombatEffects((owner) => {
    if (!available(state)) return;
    const binding = [...state.online.values()].find((entry) => entry.account === owner);
    if (!binding?.player.isValid || platform.account(binding.player) !== owner || state.classify?.(binding.player) !== "WILDERNESS" || state.combat.isArenaAdmitted(owner)) return;
    return binding.player;
  }));
  const online = (player, respawn) => {
    if (!player?.isValid || !available(state)) return;
    const account = platform.account(player);
    state.online.set(player.id, { account, player });
    if (respawn) {
      if (!state.combat.isArenaAdmitted(account)) cleanupPlayerBountyCompasses(player);
      combatEffectsFor(player).forgetAfterDeath();
    }
    state.combat.beginLife(account, respawn, Date.now());
    if (platform.engine.isAccountFenced(account)) {
      player.sendMessage("\xA7e[Bank recovery] Your account has saved recovery to finish before services or rewards can be used. A held combat-log consequence requires operator review.");
      return;
    }
    state.gateway.retryClaims(account, Date.now());
    const inbox = state.lottery.takeInbox(account, Date.now());
    if (inbox) {
      if (inbox.olderCount) player.sendMessage(`\xA7e[Bank receipts] ${inbox.olderCount} earlier awards totaling ${inbox.olderCoins} coins were recorded.`);
      for (const notice of inbox.notices) player.sendMessage(`\xA7a[Saved ${notice.kind} receipt] ${notice.amount} coins awarded${notice.pendingCoins ? " with a protected pending claim" : ""}. Your current bank balance includes completed credits.`);
    }
    if (!respawn) {
      for (const b of state.combat.bounties()) {
        const isRampage = b.civic > 0 || state.combat.profile(b.target).streak.currentStreak >= 5;
        if (b.target !== account && isRampage && state.combat.isWanted(b.target, Date.now())) {
          if (!hasPlayerBountyCompass(player, b.target, account, b.episode)) {
            const existingIssuance = state.combat.getIssuance(account, b.target, b.episode);
            if (existingIssuance?.status === "AMBIGUOUS_BLOCKED" || existingIssuance?.status === "DELIVERED") continue;
            try {
              ensureAcceptedHunt(state, account, b.target, Date.now());
            } catch (err) {
              console.warn(`[ECONOMY_COMBAT] Free Rampage entitlement failed on login for ${account}: ${String(err)}`);
              continue;
            }
            const targetName = name(state, b.target);
            const licenseId = `hunt_${account}_${b.target}_ep${b.episode}_free`;
            deliverBountyCompass(state, player, account, b.target, targetName, b.episode, licenseId, true);
          }
        }
      }
    }
  };
  for (const player of world8.getAllPlayers()) online(player, false);
  if (available(state)) {
    for (const match of state.combat.matches()) if (match.state !== "GG") state.combat.settleArena(cancelMatch(match, "Server restart before committed result", Date.now()), Date.now());
    state.combat.settleSavedArenaOutcomes(Date.now());
  }
  const after = world8.afterEvents;
  const before = world8.beforeEvents;
  state.classify = (player) => {
    if (townAt(player.dimension.id, player.location)) return "PLAZA_SAFE";
    const bank = platform.engine.getBankCommission();
    const p = player.location;
    if (bank?.commissioned && player.dimension.id === bank.dimension && p.x >= bank.bounds.min.x && p.x <= bank.bounds.max.x && p.y >= bank.bounds.min.y && p.y <= bank.bounds.max.y && p.z >= bank.bounds.min.z && p.z <= bank.bounds.max.z) return "PLAZA_SAFE";
    return "WILDERNESS";
  };
  const subscribe = (signal, fn) => {
    if (typeof signal?.subscribe !== "function") return false;
    signal.subscribe(fn);
    state.stop.push(() => signal.unsubscribe(fn));
    return true;
  };
  subscribe(after.playerSpawn, (event) => {
    try {
      online(event.player, !event.initialSpawn);
    } catch (error) {
      state.lastError = String(error);
    }
  });
  subscribe(after.playerLeave, (event) => {
    const binding = state.online.get(event.playerId);
    state.online.delete(event.playerId);
    if (binding && available(state)) try {
      state.combat.cancelQueue(binding.account, Date.now());
    } catch (error) {
      state.lastError = String(error);
    }
  });
  const encounters = new CombatEncounters();
  const encounterFailures = /* @__PURE__ */ new Set();
  const tags = /* @__PURE__ */ new Map();
  const retaliation = /* @__PURE__ */ new Map();
  const policyAllowed = (attacker, target, now2) => {
    if (state.combatLog?.recovery.blocksGameplay(attacker.account) || state.combatLog?.recovery.blocksGameplay(target.account)) return false;
    const attackerZone = state.classify(attacker.player), targetZone = state.classify(target.player);
    const a = state.combat.isArenaAdmitted(attacker.account) ? state.combat.profile(attacker.account).arenaMatch : void 0, b = state.combat.isArenaAdmitted(target.account) ? state.combat.profile(target.account).arenaMatch : void 0;
    const match = a && a === b ? state.combat.matches().find((m) => m.matchId === a) : void 0;
    const ap = match?.participants.find((p) => p.playerId === attacker.account), bp = match?.participants.find((p) => p.playerId === target.account);
    const targetWanted = state.combat.isWanted(target.account, now2);
    const isAcceptedHunter = state.combat.isAcceptedHunter(attacker.account, target.account, now2);
    const isRetaliating = retaliation.get(`${attacker.account}/${target.account}`) !== void 0 && retaliation.get(`${attacker.account}/${target.account}`) > now2;
    const targetBounty = state.combat.bounties().find((b2) => b2.target === target.account);
    const isRampageTarget = targetWanted && (state.combat.profile(target.account).streak.currentStreak >= 5 || (targetBounty?.civic ?? 0) > 0);
    const openSeasonHunt = isRampageTarget && !a && !b;
    const acceptedHunt = isAcceptedHunter || openSeasonHunt;
    const targetProtected = targetZone === "PLAZA_SAFE" && !acceptedHunt;
    const attackerProtected = attackerZone === "PLAZA_SAFE" && !acceptedHunt && !isRetaliating;
    return isPlayerAttackAllowed({
      attacker: attacker.account,
      target: target.account,
      sameDimension: attacker.player.dimension.id === target.player.dimension.id,
      attackerProtected,
      targetProtected,
      targetWanted,
      acceptedHunt,
      gracePeriod: isBountyGracePeriod(now2),
      retaliationExpires: retaliation.get(`${attacker.account}/${target.account}`),
      now: now2,
      attackerInArena: attackerZone === "ARENA" || !!a,
      targetInArena: targetZone === "ARENA" || !!b,
      sameActiveArena: state.arena?.qualified === true && a !== void 0 && a === b && state.arena.canFight?.(attacker.player.id, target.player.id) === true,
      arenaOpponent: !!ap && !!bp && ap.team !== bp.team
    });
  };
  checkBountyCombat = (targetId, attackerId) => {
    if (!available(state) || !targetId || !attackerId) return false;
    const target = state.online.get(targetId), attacker = state.online.get(attackerId);
    if (!target || !attacker) return false;
    return policyAllowed(attacker, target, Date.now());
  };
  state.stop.push(() => {
    checkBountyCombat = void 0;
  });
  const preHurtSupported = subscribe(before.entityHurt, (event) => {
    if (event.hurtEntity?.typeId !== "minecraft:player") return;
    if (event.damageSource?.cause === "magic" && available(state) && state.classify?.(event.hurtEntity) === "ARENA" && state.arena?.qualified === true && state.arena.allowPotionDamage?.(event.hurtEntity.id) === true) return;
    const attackerPlayer = resolveAttackingPlayer(event.damageSource);
    if (!attackerPlayer) return;
    const target = state.online.get(event.hurtEntity.id), attacker = state.online.get(attackerPlayer.id);
    try {
      if (!available(state) || !target || !attacker || encounterFailures.has(target.account) || encounterFailures.has(attacker.account) || !policyAllowed(attacker, target, Date.now())) {
        event.cancel = true;
        if (attacker?.player.isValid) {
          try {
            attacker.player.playSound("item.shield.block", { pitch: 0.8, volume: 0.5 });
            attacker.player.onScreenDisplay?.setActionBar("\xA77[Protected] Combat not authorized with this player.");
          } catch {
          }
        }
      }
    } catch (error) {
      event.cancel = true;
      state.lastError = String(error);
    }
  });
  subscribe(after.entityHurt, (event) => {
    if (!available(state) || !state.classify || event.damage <= 0) return;
    const attackerPlayer = resolveAttackingPlayer(event.damageSource);
    const target = state.online.get(event.hurtEntity?.id), hunter = attackerPlayer ? state.online.get(attackerPlayer.id) : void 0;
    if (!target || !hunter || target.account === hunter.account || target.player.dimension.id !== hunter.player.dimension.id) return;
    const targetZone = state.classify(target.player), hunterZone = state.classify(hunter.player);
    if (targetZone === "ARENA" || hunterZone === "ARENA") return;
    const now2 = Date.now();
    if (!policyAllowed(hunter, target, now2)) return;
    const hunterLife = gateway.read(`combat:life:${hunter.account}`), targetLife = gateway.read(`combat:life:${target.account}`);
    if (!hunterLife || !targetLife || hunterLife.dead || targetLife.dead) return;
    try {
      if (targetZone === "WILDERNESS" && hunterZone === "WILDERNESS") state.combatLog?.coordinator.acceptedHit(hunter.account, target.account);
      encounters.hit(hunter.account, target.account, hunterLife.sequence, targetLife.sequence, now2);
    } catch (error) {
      encounterFailures.add(hunter.account);
      encounterFailures.add(target.account);
      state.lastError = String(error);
      console.warn(`[ECONOMY_COMBAT] Encounter evidence fenced: ${String(error)}`);
      return;
    }
    retaliation.set(`${target.account}/${hunter.account}`, now2 + 1e4);
    if (!isBountyGracePeriod(now2)) {
      tags.set(target.account, { hunter: hunter.account, hunterDimension: hunter.player.dimension.id, targetDimension: target.player.dimension.id, expires: now2 + 1e4 });
      ensureAcceptedHunt(state, hunter.account, target.account, now2);
      try {
        if (state.combat.recordHunterHit(target.account, hunter.account, event.damage, now2, targetZone === "WILDERNESS" && hunterZone === "WILDERNESS")) combatEffects.pump(target.account, now2);
      } catch (error) {
        state.lastError = String(error);
        console.warn(`[ECONOMY_COMBAT] Adrenaline held: ${String(error)}`);
      }
    }
  });
  const dieSupported = subscribe(after.entityDie, (event) => {
    if (!available(state) || !state.classify) return;
    const target = state.online.get(event.deadEntity?.id);
    if (!target) return;
    state.combatLog?.coordinator.confirmedOrdinaryDeath(target.account);
    const targetZone = state.classify(target.player);
    if (targetZone === "ARENA" || state.combat.isArenaAdmitted(target.account)) {
      try {
        state.combat.recordArenaDeath(target.account, Date.now());
        tags.delete(target.account);
      } catch (error) {
        state.lastError = String(error);
        console.warn(`[ECONOMY_COMBAT] Arena death recovery held: ${String(error)}`);
      }
      return;
    }
    cleanupPlayerBountyCompasses(target.player);
    try {
      const life = gateway.read(`combat:life:${target.account}`);
      if (!life || life.dead) return;
      const killerPlayer = resolveAttackingPlayer(event.damageSource);
      const killer = killerPlayer ? state.online.get(killerPlayer.id) : void 0, tag = tags.get(target.account), now2 = Date.now();
      const direct = killer && killer.player.dimension.id === target.player.dimension.id ? killer.account : void 0;
      const consequence = state.combatLog?.recovery.read(target.account);
      const forced = consequence?.phase === "EXECUTING" && consequence.executionEntityId === target.player.id && consequence.lifeSequence === life.sequence;
      const attributed = forced ? state.combat.isAcceptedHunter(consequence.opponentAccountId, target.account, now2) ? consequence.opponentAccountId : void 0 : direct ?? validHunterAttribution(tag ? { hunter: tag.hunter, expires: tag.expires, dimension: tag.targetDimension } : void 0, now2, target.player.dimension.id);
      if (attributed) ensureAcceptedHunt(state, attributed, target.account, now2);
      state.combat.pendingDeath({ victim: target.account, killer: attributed, lifeSequence: life.sequence, now: now2, wilderness: true, serverVerified: !encounterFailures.has(target.account) && (!attributed || !encounterFailures.has(attributed)), ...attributed ? { encounter: encounters.evidence(target.account, attributed, now2) } : {} });
      tags.delete(target.account);
      state.combat.resolvePendingDeaths();
      if (forced && state.combatLog) state.combatLog.coordinator.acknowledge(combatLogRequest(consequence), { death: true, financial: true });
      if (attributed || !state.combat.isWanted(target.account, now2)) {
        for (const b of state.online.values()) cleanupPlayerBountyCompasses(b.player, { target: target.account });
        for (const p of world8.getAllPlayers()) cleanupPlayerBountyCompasses(p, { target: target.account });
      }
    } catch (error) {
      state.lastError = String(error);
      console.warn(`[ECONOMY_COMBAT] Pending death resolution fenced: ${String(error)}`);
    }
  });
  state.deathProducer = preHurtSupported && dieSupported && typeof after.entityHurt?.subscribe === "function";
  const samples = /* @__PURE__ */ new Map();
  const heartbeatTimes = /* @__PURE__ */ new Map();
  const trackerTick = (now2) => {
    const active2 = [...state.online.values()];
    const byAccount = new Map(active2.map((binding) => [binding.account, binding.player]));
    for (const binding of active2) {
      const hunter = binding.player;
      if (!hunter.isValid) continue;
      const held = getHeldBountyCompassIdentity(hunter);
      if (!held || held.hunter !== binding.account) continue;
      const issuance = state.combat.getIssuance(binding.account, held.target, held.episode);
      if (issuance?.status !== "DELIVERED" || issuance.licenseId !== held.licenseId || !state.combat.isAcceptedHunter(binding.account, held.target, now2)) continue;
      const bounty = state.combat.bounties().find((entry) => entry.target === held.target);
      if (!bounty || bounty.episode !== held.episode) continue;
      const targetAccount = held.target;
      const paused = isBountyGracePeriod(now2), target = byAccount.get(targetAccount);
      if (!paused && target?.isValid) {
        const interval2 = state.combat.profile(targetAccount).streak.currentStreak >= 7 ? 5e3 : 3e4;
        const previous = samples.get(targetAccount);
        if (!previous || now2 - previous.time >= interval2) {
          let biome = "Unknown";
          try {
            biome = target.dimension.getBiome(target.location)?.id ?? "Unknown";
          } catch {
          }
          samples.set(targetAccount, { time: now2, location: { ...target.location }, dimension: target.dimension.id, biome });
        }
      }
      const sample = samples.get(targetAccount);
      const isLookingAtTarget = target && target.isValid && target.dimension.id === hunter.dimension.id && (target.location.x - hunter.location.x) ** 2 + (target.location.y - hunter.location.y) ** 2 + (target.location.z - hunter.location.z) ** 2 <= 64;
      const reticle = isLookingAtTarget ? `
\xA7c\u{1F3AF} LOCKED: ${name(state, targetAccount)} (Wanted Outlaw)` : "";
      const text = (paused ? "\u{1F9ED} Hunting paused until midnight Chicago" : formatTrackerCompassHud({
        isOnline: !!target?.isValid,
        targetDimensionId: sample?.dimension,
        hunterDimensionId: hunter.dimension.id,
        targetLocation: sample?.location,
        hunterLocation: hunter.location,
        targetBiome: sample?.biome
      }) + (sample ? ` [${Math.max(0, Math.floor((now2 - sample.time) / 1e3))}s old]` : "")) + reticle;
      try {
        system7.sendScriptEvent(HUD_NOTICE_EVENT, JSON.stringify({ player: hunter.id, ticks: 30 }));
        hunter.onScreenDisplay.setActionBar(text);
      } catch {
      }
      if (!paused && target?.isValid && target.dimension.id === hunter.dimension.id && isBountyCombatAllowed(target.id, hunter.id) && state.classify?.(hunter) !== "ARENA" && state.classify?.(target) !== "ARENA" && !state.combat.isArenaAdmitted(binding.account) && !state.combat.isArenaAdmitted(targetAccount)) {
        try {
          if (!target.getEffect("absorption")) {
            const health2 = target.getComponent("minecraft:health");
            const sense = evaluateExecutionerSense({ targetAccountId: targetAccount, viewerAccountId: binding.account, hasActiveLicenseOnTarget: true, targetCurrentHp: health2?.currentValue ?? NaN });
            if (sense.shouldEmitParticles) spawnExecutionerParticles(hunter, { x: target.location.x, y: target.location.y + 0.1, z: target.location.z });
          }
        } catch {
        }
      }
      if (!paused && target?.isValid && target.dimension.id === hunter.dimension.id && (target.location.x - hunter.location.x) ** 2 + (target.location.z - hunter.location.z) ** 2 <= 150 ** 2 && now2 - (heartbeatTimes.get(targetAccount) ?? 0) >= 5e3) {
        heartbeatTimes.set(targetAccount, now2);
        try {
          target.playSound("random.orb", { pitch: 0.5, volume: 0.35 });
          target.sendMessage("\xA7c[Hunt] An accepted bounty hunter is nearby.");
        } catch {
        }
      }
    }
    for (const key3 of samples.keys()) if (!active2.some((binding) => state.combat.isAcceptedHunter(binding.account, key3, now2))) samples.delete(key3);
    for (const key3 of heartbeatTimes.keys()) if (!byAccount.has(key3)) heartbeatTimes.delete(key3);
  };
  const phoenixRecoveryNotices = /* @__PURE__ */ new Set();
  const passives = new StreakPassives();
  const interval = system7.runInterval(() => {
    if (!available(state)) return;
    try {
      notifyTreasuryOperators(world8.getAllPlayers(), platform.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins ?? 0, Date.now());
    } catch (error) {
      console.warn(`[Treasury monitor] ${String(error)}`);
    }
    try {
      state.combat.settleSavedArenaOutcomes(Date.now());
      for (const player of world8.getAllPlayers().slice(0, 256)) if (!state.online.has(player.id)) online(player, false);
      state.lottery.tick(Date.now());
      state.combat.resolvePendingDeaths();
      state.combat.settleExpired(Date.now());
      for (const auction of platform.engine.getLedger().auctions.values()) if (auction.status === "OPEN" && Date.now() >= (auction.settlementEpochMs ?? auction.endEpochMs)) {
        const result = platform.engine.settleCrownAuction(auction.id);
        if (!result.ok) throw Error(result.error.message);
      }
      platform.engine.openCrownAuction();
      for (const notice of state.lottery.pendingNotices().slice(0, 4)) broadcastReward(state, state.lottery.takeNotice(notice.id, Date.now()));
      trackerTick(Date.now());
      for (const [key3, tag] of tags) if (tag.expires <= Date.now()) tags.delete(key3);
      for (const [key3, expiry] of retaliation) if (expiry <= Date.now()) retaliation.delete(key3);
      for (const binding of state.online.values()) {
        const p = binding.player;
        if (!p?.isValid) continue;
        const issuances = state.combat.hunterIssuances(binding.account);
        for (const iss of issuances) {
          if ((iss.status === "READY" || iss.status === "PENDING_INVENTORY_SPACE") && canRetryDelivery(iss)) {
            if (!state.combat.isWanted(iss.target, Date.now())) continue;
            const inv = p.getComponent("minecraft:inventory") ?? p.getComponent("inventory");
            let emptyCount = inv?.container?.emptySlotsCount;
            if (emptyCount === void 0 && typeof inv?.container?.getItem === "function") {
              emptyCount = 0;
              const size = typeof inv.container.size === "number" ? inv.container.size : 36;
              for (let i = 0; i < size; i++) if (!inv.container.getItem(i)) emptyCount++;
            }
            if (emptyCount !== void 0 && emptyCount > 0) {
              deliverBountyCompass(state, p, iss.hunter, iss.target, name(state, iss.target), iss.episode, iss.licenseId, iss.kind === "FREE_RAMPAGE");
            }
          }
        }
        const phoenixLease = state.phoenix.arm(binding.account, Date.now()) ?? state.phoenix.current(binding.account);
        if (phoenixLease?.spentReason === "UNCERTAIN_RESTART") {
          const notice = `${binding.account}:${phoenixLease.id}`;
          if (!phoenixRecoveryNotices.has(notice)) {
            p.sendMessage("\xA7e[Phoenix] A restart left your previous charge uncertain. It counts as spent for this streak; your streak itself is preserved.");
            phoenixRecoveryNotices.add(notice);
          }
        }
        combatEffectsFor(p).maintain();
        combatEffects.pump(binding.account, Date.now());
        const prof = state.combat.profile(binding.account);
        const zone = state.classify?.(p);
        passives.update(p, prof.streak.currentStreak, zone === "ARENA" || state.combat.isArenaAdmitted(binding.account), zone !== void 0);
        const wanted = state.combat.isWanted(binding.account, Date.now());
        const isCombatTagged = tags.has(binding.account) || Array.from(tags.values()).some((t) => t.hunter === binding.account);
        const arenaMatch = prof.arenaMatch;
        let expectedNameTag = p.name;
        if (wanted) {
          if (prof.streak.currentStreak >= 5) expectedNameTag = `\xA74\xA7l[RAMPAGE \u{1F525}] \xA7r\xA7c${p.name}`;
          else {
            const b = state.combat.bounties().find((entry) => entry.target === binding.account);
            const total = b ? b.civic + b.contributions.reduce((sum, c) => sum + c.amount, 0) : 50;
            expectedNameTag = `\xA7c[WANTED ${total}c] \xA7f${p.name}`;
          }
        } else if (arenaMatch) {
          expectedNameTag = `\xA7b[GLADIATOR] \xA7f${p.name}`;
        } else if (isCombatTagged) {
          expectedNameTag = `\xA7c\u2694 \xA7f${p.name} \xA7c\u2694`;
        }
        if (p.nameTag !== expectedNameTag) try {
          p.nameTag = expectedNameTag;
        } catch {
        }
      }
      state.lastError = void 0;
    } catch (error) {
      state.lastError = String(error);
      console.warn(`[ECONOMY_FINANCE] Service held: ${String(error)}`);
    }
  }, 20);
  state.stop.push(() => system7.clearRun(interval));
}
function setFinancialCombatPort(port, classify) {
  if (!installed) return;
  installed.arena = port;
  installed.classify = (player) => {
    const zone = classify(player);
    return zone === "ARENA" ? zone : townAt(player.dimension.id, player.location) ? "PLAZA_SAFE" : zone;
  };
}
function resetFinancialGameplayForTesting() {
  for (const stop of installed?.stop ?? []) try {
    stop();
  } catch {
  }
  installed = void 0;
}

// server-addons/economy/src/runtime/melee_evidence.ts
function qualifiedFallingCritical(state) {
  return state.onGround === false && state.falling === true && state.climbing === false && state.inWater === false && state.flying === false && state.gliding === false && typeof state.sprinting === "boolean" && state.blindness === false && state.riding === false && typeof state.velocityY === "number" && Number.isFinite(state.velocityY) && state.velocityY < 0;
}
var MeleeEvidence = class {
  samples = /* @__PURE__ */ new Map();
  capture(attacker, target, damage, tick, state) {
    if (!Number.isFinite(damage) || damage <= 0 || !Number.isSafeInteger(tick) || tick < 0) return;
    for (const [key4, rows2] of this.samples) {
      const current = rows2.filter((r) => tick >= r.tick && tick - r.tick <= 2);
      if (current.length) this.samples.set(key4, current);
      else this.samples.delete(key4);
    }
    const key3 = JSON.stringify([attacker, target]), rows = this.samples.get(key3) ?? [];
    if (rows.length >= 8 || !this.samples.has(key3) && this.samples.size >= 256) return;
    rows.push({ damage, tick, critical: qualifiedFallingCritical(state) });
    this.samples.set(key3, rows);
  }
  consume(attacker, target, damage, tick) {
    const key3 = JSON.stringify([attacker, target]), rows = this.samples.get(key3) ?? [], matches = rows.filter((row) => row.damage === damage && tick >= row.tick && tick - row.tick <= 2);
    if (!matches.length) return false;
    const selected = matches[0], ambiguous = matches.some((row) => row.critical !== selected.critical);
    this.samples.set(key3, rows.filter((row) => ambiguous ? !matches.includes(row) : row !== selected));
    return !ambiguous && selected.critical;
  }
};

// server-addons/economy/src/runtime/phoenix_interceptions.ts
var PhoenixInterceptions = class {
  constructor(service) {
    this.service = service;
  }
  pendingUses = /* @__PURE__ */ new Map();
  pending(entityId) {
    return this.pendingUses.has(entityId);
  }
  reserve(entityId, owner) {
    const service = this.service(), lease = service?.current(owner);
    if (!service || !lease || !service.authorized(owner) || this.pendingUses.has(entityId)) throw Error("Phoenix interception has no current durable arming lease");
    this.pendingUses.set(entityId, { owner, leaseId: lease.id });
  }
  flush(now2) {
    const service = this.service();
    for (const [id, use] of this.pendingUses) {
      if (!service) throw Error("Phoenix persistence unavailable");
      service.consume(use.owner, use.leaseId, now2);
      this.pendingUses.delete(id);
    }
  }
};

// server-addons/economy/src/gameplay/arena_checkpoint.ts
var ArenaCheckpoint = class {
  constructor(ports, dimension, block, entrance, timeoutTicks = 3600) {
    this.ports = ports;
    this.dimension = dimension;
    this.block = block;
    this.entrance = entrance;
    this.timeoutTicks = timeoutTicks;
    if (![block.x, block.y, block.z].every(Number.isSafeInteger) || ![entrance.x, entrance.y, entrance.z].every(Number.isFinite) || !Number.isSafeInteger(timeoutTicks) || timeoutTicks < 1) throw Error("Invalid arena checkpoint configuration");
    this.subscriptions = [];
    try {
      this.subscriptions.push(ports.subscribeTap((event) => this.tap(event)));
      this.subscriptions.push(ports.subscribeAck((payload, trusted) => this.ack(payload, trusted)));
    } catch (error) {
      for (const dispose of this.subscriptions) try {
        dispose();
      } catch {
      }
      throw error;
    }
  }
  pending = /* @__PURE__ */ new Map();
  subscriptions;
  disposed = false;
  activeMatch;
  finishing = /* @__PURE__ */ new Map();
  isHere(player) {
    return player.isValid && player.dimension.id === this.dimension && Math.hypot(player.location.x - this.block.x, player.location.y - this.block.y, player.location.z - this.block.z) <= 6;
  }
  tap(event) {
    if (event.block.dimension.id !== this.dimension || event.block.location.x !== this.block.x || event.block.location.y !== this.block.y || event.block.location.z !== this.block.z) return;
    event.cancel = true;
    const entry = this.pending.get(event.player.id);
    if (!entry) {
      this.ports.defer(() => {
        if (event.player.isValid) event.player.sendMessage("\xA7e[Colosseum] Join a match first, then use this checkpoint when prompted.");
      });
      return;
    }
    if (entry.sent) return;
    if (entry.player !== event.player || !entry.valid() || !this.isHere(entry.player)) {
      this.fail(entry, "Player session or arena readiness changed");
      return;
    }
    entry.sent = true;
    this.ports.defer(() => {
      if (this.pending.get(entry.player.id) !== entry) return;
      try {
        if (!entry.valid() || !this.isHere(entry.player)) throw Error("Return to the arena checkpoint");
        this.ports.send({
          version: 1,
          action: "ARM",
          playerId: entry.player.id,
          matchId: entry.matchId,
          requestId: entry.requestId,
          entrance: { ...this.entrance, dimension: this.dimension }
        });
      } catch (error) {
        this.fail(entry, String(error));
      }
    });
  }
  ack(payload, trusted) {
    if (!trusted || !payload || typeof payload !== "object") return;
    const value = payload;
    if (value.version !== 1 || typeof value.playerId !== "string") return;
    if (typeof value.requestId === "string") {
      const finish = this.finishing.get(value.requestId);
      if (finish && finish.matchId === value.matchId && finish.playerId === value.playerId && value.ready === true) {
        try {
          this.ports.finishAcknowledged?.(finish.matchId, finish.playerId);
        } catch {
          return;
        }
        if (finish.timer !== void 0) this.ports.clear(finish.timer);
        this.finishing.delete(value.requestId);
        if (this.activeMatch === finish.matchId && ![...this.finishing.values()].some((entry2) => entry2.matchId === finish.matchId)) this.activeMatch = void 0;
        return;
      }
    }
    const entry = this.pending.get(value.playerId);
    if (!entry || !entry.sent || value.matchId !== entry.matchId || value.requestId !== entry.requestId) return;
    if (value.ready !== true || !entry.valid() || !entry.player.isValid || entry.nearCheckpoint && !this.isHere(entry.player)) {
      this.fail(entry, "Entrance respawn could not be verified; match will not start");
      return;
    }
    this.pending.delete(entry.player.id);
    this.ports.clear(entry.timer);
    entry.resolve();
  }
  fail(entry, message) {
    if (this.pending.get(entry.player.id) !== entry) return;
    this.pending.delete(entry.player.id);
    this.ports.clear(entry.timer);
    entry.reject(Error(message));
  }
  async prepare(matchId, players, valid2) {
    if (this.disposed || this.activeMatch || this.pending.size || this.finishing.size || ![2, 4].includes(players.length) || new Set(players.map((p) => p.id)).size !== players.length)
      throw Error("Arena checkpoint is unavailable or another match is preparing");
    if (!valid2() || players.some((player) => !player.isValid)) throw Error("Player session or arena readiness changed");
    this.activeMatch = matchId;
    try {
      await Promise.all(players.map((player) => new Promise((resolve, reject) => {
        const entry = { player, matchId, requestId: this.ports.nonce(), timer: 0, sent: false, nearCheckpoint: true, valid: valid2, resolve, reject };
        this.pending.set(player.id, entry);
        entry.timer = this.ports.schedule(() => this.fail(entry, "Arena checkpoint timed out; reserved stakes will be refunded"), this.timeoutTicks);
        player.sendMessage(`\xA7e[Colosseum] Your group is ready. Use the entrance checkpoint within ${Math.ceil(this.timeoutTicks / 20)} seconds to accept and confirm your respawn point.`);
      })));
      if (!valid2() || players.some((player) => !this.isHere(player))) throw Error("Return to the arena checkpoint before staging");
    } catch (error) {
      for (const entry of [...this.pending.values()]) if (entry.matchId === matchId) this.fail(entry, "Match preparation cancelled");
      this.finish(matchId, players.map((player) => player.id));
      throw error;
    }
  }
  async activate(matchId, players, valid2) {
    if (this.disposed || this.activeMatch !== matchId || this.pending.size || !valid2()) throw Error("Arena checkpoint is not ready for staging");
    try {
      await Promise.all(players.map((player) => new Promise((resolve, reject) => {
        const entry = { player, matchId, requestId: this.ports.nonce(), timer: 0, sent: true, nearCheckpoint: false, valid: valid2, resolve, reject };
        this.pending.set(player.id, entry);
        entry.timer = this.ports.schedule(() => this.fail(entry, "Arena protection acknowledgement timed out"), 100);
        this.ports.defer(() => {
          if (this.pending.get(player.id) !== entry) return;
          try {
            if (!valid2()) throw Error("Arena readiness changed");
            this.ports.send({ version: 1, action: "ACTIVATE", playerId: player.id, matchId, requestId: entry.requestId });
          } catch (error) {
            this.fail(entry, String(error));
          }
        });
      })));
    } catch (error) {
      for (const entry of [...this.pending.values()]) if (entry.matchId === matchId) this.fail(entry, "Arena activation cancelled");
      throw error;
    }
  }
  async countdown(players, valid2) {
    for (let seconds = 30; seconds >= 1; seconds--) {
      if (this.disposed || !valid2() || players.some((player) => !player.isValid)) throw Error("Match preparation failed during countdown");
      for (const player of players) this.ports.showCountdown(player, seconds);
      await new Promise((resolve) => this.ports.schedule(resolve, 20));
    }
  }
  announceFight(players) {
    for (const player of players) this.ports.showCountdown(player, 0);
  }
  finish(matchId, playerIds) {
    let failure;
    for (const playerId of playerIds) try {
      if ([...this.finishing.values()].some((entry2) => entry2.matchId === matchId && entry2.playerId === playerId)) continue;
      const requestId = this.ports.nonce(), entry = { matchId, playerId, attempts: 0, timer: void 0 };
      this.finishing.set(requestId, entry);
      const send = () => {
        if (this.disposed || this.finishing.get(requestId) !== entry) return;
        entry.attempts++;
        try {
          this.ports.send({ version: 1, action: "FINISH", playerId, matchId, requestId });
        } finally {
          if (this.finishing.get(requestId) === entry && entry.attempts < 3) entry.timer = this.ports.schedule(() => {
            try {
              send();
            } catch {
            }
          }, 100);
        }
      };
      send();
    } catch (error) {
      failure = error;
    }
    if (failure) throw Error(`Arena spawn cleanup must be retried: ${String(failure)}`);
  }
  dispose() {
    this.disposed = true;
    for (const unsubscribe of this.subscriptions) unsubscribe();
    for (const entry of this.finishing.values()) if (entry.timer !== void 0) this.ports.clear(entry.timer);
    for (const entry of [...this.pending.values()]) this.fail(entry, "Arena service stopped");
  }
};

// server-addons/economy/src/gameplay/combat_integration.ts
import {
  world as world9,
  system as system8,
  EquipmentSlot as EquipmentSlot3
} from "@minecraft/server";

// server-addons/economy/src/runtime/combat_recovery_store.ts
var CURRENT_ENVELOPE_VERSION = 1;
var CURRENT_ROOT_VERSION = 1;
var DEFAULT_RECOVERY_NAMESPACE = "combat_recovery";
var DEFAULT_MAX_ENVELOPE_BYTES = 28e3;
var MAX_NAMESPACE_LENGTH = 32;
var MAX_ROOT_BYTES = 2048;
var DISALLOWED_FINANCIAL_KEYWORDS = Object.freeze([
  "bank",
  "treasury",
  "balance",
  "ledger",
  "coins",
  "money",
  "currency",
  "escrow",
  "payout",
  "wallet",
  "account",
  "deposit",
  "withdraw",
  "transfer",
  "financial",
  "monetary",
  "stake",
  "fee"
]);
var CombatRecoveryStoreError = class extends Error {
  constructor(code, message, cause) {
    super(`[CombatRecoveryStore:${code}] ${message}`);
    this.code = code;
    this.cause = cause;
    this.name = "CombatRecoveryStoreError";
  }
};
function computeRecoveryChecksum(str) {
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ code & 255, 16777619);
    h2 = Math.imul(h2 ^ code >> 8 & 255, 1540483477);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
function utf8ByteLength3(str) {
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
function deepFreeze8(val) {
  if (val === null || typeof val !== "object") {
    return val;
  }
  if (Object.isFrozen(val)) {
    return val;
  }
  Object.freeze(val);
  for (const key3 of Object.keys(val)) {
    const prop = val[key3];
    if (prop !== null && typeof prop === "object") {
      deepFreeze8(prop);
    }
  }
  return val;
}
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  if (Array.isArray(a)) {
    const arrB = b;
    if (a.length !== arrB.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], arrB[i])) return false;
    }
    return true;
  }
  const objA = a;
  const objB = b;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, k)) return false;
    if (!deepEqual(objA[k], objB[k])) return false;
  }
  return true;
}
function validateRecoveryNamespace(ns) {
  if (typeof ns !== "string" || ns.length === 0 || ns.length > MAX_NAMESPACE_LENGTH) {
    throw new CombatRecoveryStoreError(
      "INVALID_CONFIG",
      `Namespace must be a non-empty string of at most ${MAX_NAMESPACE_LENGTH} characters (got: '${ns}')`
    );
  }
  if (!/^[a-z0-9_:-]+$/i.test(ns)) {
    throw new CombatRecoveryStoreError(
      "INVALID_CONFIG",
      `Namespace '${ns}' contains invalid characters. Only alphanumeric, colon, underscore, and dash are permitted.`
    );
  }
  const lower = ns.toLowerCase();
  for (const forbidden of DISALLOWED_FINANCIAL_KEYWORDS) {
    if (lower.includes(forbidden)) {
      throw new CombatRecoveryStoreError(
        "FINANCIAL_KEY_DISALLOWED",
        `Namespace '${ns}' contains disallowed financial term '${forbidden}'. CombatRecoveryStore is strictly non-monetary.`
      );
    }
  }
}
var CombatRecoveryStore = class {
  namespace;
  maxEnvelopeBytes;
  storage;
  codec;
  isFencedFlag = false;
  fenceReason;
  cachedSeq = 0;
  cachedSlot = null;
  lastPublishedAt = null;
  lastValidatedRootRaw = null;
  lastValidatedRootChecksum = null;
  hasKnownPublication = false;
  operationInProgress = false;
  initialized = false;
  constructor(storage, codec, options) {
    if (!storage || typeof storage.loadShard !== "function" || typeof storage.saveShard !== "function") {
      throw new CombatRecoveryStoreError(
        "INVALID_CONFIG",
        "CombatRecoveryStore requires a valid StoragePort with loadShard and saveShard functions"
      );
    }
    this.storage = storage;
    if (!codec || typeof codec !== "object") {
      throw new CombatRecoveryStoreError(
        "INVALID_CONFIG",
        "CombatRecoveryStore requires a valid domain codec"
      );
    }
    if (typeof codec.schemaVersion !== "number" || !Number.isSafeInteger(codec.schemaVersion) || codec.schemaVersion <= 0) {
      throw new CombatRecoveryStoreError(
        "INVALID_CONFIG",
        `Codec schemaVersion must be a positive safe integer (got: ${codec.schemaVersion})`
      );
    }
    if (typeof codec.encode !== "function") {
      throw new CombatRecoveryStoreError("INVALID_CONFIG", "Codec encode must be a function");
    }
    if (typeof codec.decode !== "function") {
      throw new CombatRecoveryStoreError("INVALID_CONFIG", "Codec decode must be a function");
    }
    if (typeof codec.validate !== "function") {
      throw new CombatRecoveryStoreError("INVALID_CONFIG", "Codec validate must be a function");
    }
    if (codec.encode === codec.decode) {
      throw new CombatRecoveryStoreError(
        "INVALID_CONFIG",
        "Codec cannot be an identity function; explicit domain codec/validator is required"
      );
    }
    let acceptsNull;
    try {
      acceptsNull = codec.validate(null);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "INVALID_CONFIG",
        `Codec validate probe threw fatal error on null: ${err}`,
        err
      );
    }
    if (acceptsNull === true) {
      throw new CombatRecoveryStoreError(
        "INVALID_CONFIG",
        "Codec validate must not accept null or undefined; explicit domain validation required"
      );
    }
    let acceptsUndefined;
    try {
      acceptsUndefined = codec.validate(void 0);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "INVALID_CONFIG",
        `Codec validate probe threw fatal error on undefined: ${err}`,
        err
      );
    }
    if (acceptsUndefined === true) {
      throw new CombatRecoveryStoreError(
        "INVALID_CONFIG",
        "Codec validate must not accept null or undefined; explicit domain validation required"
      );
    }
    this.codec = codec;
    const ns = options?.namespace ?? DEFAULT_RECOVERY_NAMESPACE;
    validateRecoveryNamespace(ns);
    this.namespace = ns;
    const maxBytes = options?.maxEnvelopeBytes ?? DEFAULT_MAX_ENVELOPE_BYTES;
    if (typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > 3e4) {
      throw new CombatRecoveryStoreError(
        "INVALID_CONFIG",
        `maxEnvelopeBytes must be a safe integer between 1 and 30000 (got: ${maxBytes})`
      );
    }
    this.maxEnvelopeBytes = maxBytes;
  }
  // --------------------------------------------------------------------------
  // Key Namespacing Helpers
  // --------------------------------------------------------------------------
  getSlotKey(slot) {
    return `${this.namespace}:slot_${slot}`;
  }
  getRootKey() {
    return `${this.namespace}:root`;
  }
  // --------------------------------------------------------------------------
  // Fencing Helpers
  // --------------------------------------------------------------------------
  isFenced() {
    return this.isFencedFlag;
  }
  getFenceReason() {
    return this.fenceReason;
  }
  fence(reason) {
    this.isFencedFlag = true;
    this.fenceReason = reason;
  }
  // --------------------------------------------------------------------------
  // Inspection Methods
  // --------------------------------------------------------------------------
  getSequenceNumber() {
    return this.cachedSeq;
  }
  getActiveSlot() {
    return this.cachedSlot;
  }
  getMetadata() {
    return Object.freeze({
      namespace: this.namespace,
      sequenceNumber: this.cachedSeq,
      activeSlot: this.cachedSlot,
      lastPublishedAt: this.lastPublishedAt,
      isFenced: this.isFencedFlag
    });
  }
  // --------------------------------------------------------------------------
  // Root Record Parsing & Strict Schema/Checksum Validation
  // --------------------------------------------------------------------------
  parseAndValidateRoot(rawRoot) {
    const rootBytes = utf8ByteLength3(rawRoot);
    if (rootBytes > MAX_ROOT_BYTES) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Root shard size (${rootBytes} bytes) exceeds maximum allowed ${MAX_ROOT_BYTES} bytes`
      );
    }
    let parsed;
    try {
      parsed = JSON.parse(rawRoot);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Corrupted recovery root record (JSON parse failed): ${err}`,
        err
      );
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        "Root record is not a valid JSON object"
      );
    }
    const { rootVersion, activeSlot, sequenceNumber, slotChecksum, publishedAt, checksum } = parsed;
    if (rootVersion !== CURRENT_ROOT_VERSION) {
      throw new CombatRecoveryStoreError(
        "UNSUPPORTED_VERSION",
        `Unsupported rootVersion ${rootVersion} (expected ${CURRENT_ROOT_VERSION})`
      );
    }
    if (activeSlot !== "0" && activeSlot !== "1") {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Invalid activeSlot in root record: ${activeSlot}`
      );
    }
    if (typeof sequenceNumber !== "number" || !Number.isSafeInteger(sequenceNumber) || sequenceNumber < 1) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Invalid sequenceNumber in root record: ${sequenceNumber}`
      );
    }
    if (typeof slotChecksum !== "string" || !/^[0-9a-f]{16}$/.test(slotChecksum)) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Invalid or missing slotChecksum in root record: ${slotChecksum}`
      );
    }
    if (typeof publishedAt !== "number" || !Number.isSafeInteger(publishedAt) || publishedAt <= 0) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Invalid publishedAt timestamp in root record: ${publishedAt}`
      );
    }
    if (typeof checksum !== "string" || !/^[0-9a-f]{16}$/.test(checksum)) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Invalid or missing root checksum: ${checksum}`
      );
    }
    const bodyToCheck = JSON.stringify({
      rootVersion,
      activeSlot,
      sequenceNumber,
      slotChecksum,
      publishedAt
    });
    const expectedChecksum = computeRecoveryChecksum(bodyToCheck);
    if (checksum !== expectedChecksum) {
      throw new CombatRecoveryStoreError(
        "CHECKSUM_MISMATCH",
        `Root checksum mismatch: expected ${expectedChecksum}, got ${checksum}`
      );
    }
    return parsed;
  }
  // --------------------------------------------------------------------------
  // Recovery Loading
  // --------------------------------------------------------------------------
  load() {
    return this.exclusive(() => this.loadInternal());
  }
  exclusive(operation) {
    if (this.operationInProgress) {
      throw new CombatRecoveryStoreError("CONCURRENCY_CONFLICT", "Reentrant recovery operation rejected");
    }
    this.operationInProgress = true;
    try {
      return operation();
    } finally {
      this.operationInProgress = false;
    }
  }
  loadInternal() {
    if (this.isFencedFlag) {
      throw new CombatRecoveryStoreError(
        "STORE_FENCED",
        `CombatRecoveryStore is fenced: ${this.fenceReason}`
      );
    }
    let rawRoot;
    try {
      rawRoot = this.storage.loadShard(this.getRootKey());
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Failed to load recovery root shard: ${err}`,
        err
      );
    }
    if (rawRoot === null) {
      if (!this.hasKnownPublication && (this.storage.loadShard(this.getSlotKey("0")) !== null || this.storage.loadShard(this.getSlotKey("1")) !== null)) {
        this.fence("Recovery root missing while recovery slot evidence remains");
        throw new CombatRecoveryStoreError("CORRUPT_ROOT", this.fenceReason);
      }
      if (this.hasKnownPublication || this.cachedSeq > 0) {
        this.fence(
          `Storage root was deleted after previous validated published state (sequence ${this.cachedSeq}); reset disallowed to prevent resurrecting spent acknowledgments`
        );
        throw new CombatRecoveryStoreError(
          "CORRUPT_ROOT",
          `Storage root was deleted after previous validated published state at sequence ${this.cachedSeq}; failing closed`
        );
      }
      this.cachedSeq = 0;
      this.cachedSlot = null;
      this.lastPublishedAt = null;
      this.lastValidatedRootRaw = null;
      this.lastValidatedRootChecksum = null;
      this.initialized = true;
      return Object.freeze({
        state: null,
        sequenceNumber: 0,
        activeSlot: null,
        publishedAt: null,
        schemaVersion: null
      });
    }
    const rootRecord = this.parseAndValidateRoot(rawRoot);
    if (this.hasKnownPublication && (rootRecord.sequenceNumber < this.cachedSeq || rootRecord.sequenceNumber === this.cachedSeq && rawRoot !== this.lastValidatedRootRaw)) {
      this.fence("Published recovery root regressed or changed at the same sequence");
      throw new CombatRecoveryStoreError("CONCURRENCY_CONFLICT", this.fenceReason);
    }
    let rawSlot;
    try {
      rawSlot = this.storage.loadShard(this.getSlotKey(rootRecord.activeSlot));
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_SLOT",
        `Failed to load active slot ${rootRecord.activeSlot}: ${err}`,
        err
      );
    }
    if (rawSlot === null) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_SLOT",
        `Active slot ${rootRecord.activeSlot} pointed to by root does not exist in storage`
      );
    }
    const slotBytes = utf8ByteLength3(rawSlot);
    if (slotBytes > this.maxEnvelopeBytes) {
      throw new CombatRecoveryStoreError(
        "OVERSIZE_ENVELOPE",
        `Active slot ${rootRecord.activeSlot} byte length (${slotBytes}) exceeds maximum envelope limit (${this.maxEnvelopeBytes})`
      );
    }
    const actualSlotChecksum = computeRecoveryChecksum(rawSlot);
    if (actualSlotChecksum !== rootRecord.slotChecksum) {
      throw new CombatRecoveryStoreError(
        "CHECKSUM_MISMATCH",
        `Slot checksum mismatch for slot ${rootRecord.activeSlot}: expected ${rootRecord.slotChecksum}, got ${actualSlotChecksum}`
      );
    }
    let envelope;
    try {
      const parsed = JSON.parse(rawSlot);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Slot envelope is not an object");
      }
      if (parsed.envelopeVersion !== CURRENT_ENVELOPE_VERSION) {
        throw new CombatRecoveryStoreError(
          "UNSUPPORTED_VERSION",
          `Unsupported envelopeVersion ${parsed.envelopeVersion} (expected ${CURRENT_ENVELOPE_VERSION})`
        );
      }
      if (parsed.slot !== rootRecord.activeSlot) {
        throw new Error(`Envelope slot ${parsed.slot} does not match activeSlot ${rootRecord.activeSlot}`);
      }
      if (parsed.sequenceNumber !== rootRecord.sequenceNumber) {
        throw new Error(`Envelope sequenceNumber ${parsed.sequenceNumber} does not match root ${rootRecord.sequenceNumber}`);
      }
      if (typeof parsed.schemaVersion !== "number" || !Number.isSafeInteger(parsed.schemaVersion) || parsed.schemaVersion <= 0) {
        throw new Error(`Invalid schemaVersion in envelope: ${parsed.schemaVersion}`);
      }
      if (typeof parsed.timestamp !== "number" || !Number.isSafeInteger(parsed.timestamp) || parsed.timestamp <= 0) {
        throw new Error(`Invalid timestamp in envelope: ${parsed.timestamp}`);
      }
      if (typeof parsed.payloadBytes !== "number" || !Number.isSafeInteger(parsed.payloadBytes) || parsed.payloadBytes < 0) {
        throw new Error(`Invalid payloadBytes in envelope: ${parsed.payloadBytes}`);
      }
      if (typeof parsed.payload !== "string") {
        throw new Error("Envelope payload is not a string");
      }
      if (typeof parsed.checksum !== "string" || !/^[0-9a-f]{16}$/.test(parsed.checksum)) {
        throw new Error(`Invalid envelope checksum: ${parsed.checksum}`);
      }
      const actualPayloadChecksum = computeRecoveryChecksum(parsed.payload);
      if (actualPayloadChecksum !== parsed.checksum) {
        throw new CombatRecoveryStoreError(
          "CHECKSUM_MISMATCH",
          `Envelope payload checksum mismatch: expected ${parsed.checksum}, got ${actualPayloadChecksum}`
        );
      }
      const actualPayloadBytes = utf8ByteLength3(parsed.payload);
      if (actualPayloadBytes !== parsed.payloadBytes) {
        throw new CombatRecoveryStoreError(
          "CHECKSUM_MISMATCH",
          `Envelope payload byte length mismatch: recorded ${parsed.payloadBytes}, actual ${actualPayloadBytes}`
        );
      }
      envelope = parsed;
    } catch (err) {
      if (err instanceof CombatRecoveryStoreError) {
        throw err;
      }
      throw new CombatRecoveryStoreError(
        "CORRUPT_SLOT",
        `Corrupted slot ${rootRecord.activeSlot} envelope, failing closed: ${err}`,
        err
      );
    }
    if (envelope.schemaVersion !== this.codec.schemaVersion) {
      throw new CombatRecoveryStoreError(
        "UNSUPPORTED_VERSION",
        `Envelope schemaVersion ${envelope.schemaVersion} does not match codec schemaVersion ${this.codec.schemaVersion}`
      );
    }
    let decoded;
    try {
      decoded = this.codec.decode(envelope.payload, envelope.schemaVersion);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        `Domain codec decode failed on schema version ${envelope.schemaVersion}: ${err}`,
        err
      );
    }
    let isValid = false;
    try {
      isValid = this.codec.validate(decoded);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        `Domain codec validate threw fatal error: ${err}`,
        err
      );
    }
    if (!isValid) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        `Decoded payload failed domain validation for schema version ${envelope.schemaVersion}`
      );
    }
    this.cachedSeq = rootRecord.sequenceNumber;
    this.cachedSlot = rootRecord.activeSlot;
    this.lastPublishedAt = rootRecord.publishedAt;
    this.lastValidatedRootRaw = rawRoot;
    this.lastValidatedRootChecksum = rootRecord.checksum;
    this.hasKnownPublication = true;
    this.initialized = true;
    return Object.freeze({
      state: deepFreeze8(decoded),
      sequenceNumber: rootRecord.sequenceNumber,
      activeSlot: rootRecord.activeSlot,
      publishedAt: rootRecord.publishedAt,
      schemaVersion: envelope.schemaVersion
    });
  }
  // --------------------------------------------------------------------------
  // Recovery Saving (Two-Slot + Root Write/Readback Protocol)
  // --------------------------------------------------------------------------
  save(domainData, expectedSequence) {
    return this.exclusive(() => this.saveInternal(domainData, expectedSequence));
  }
  saveInternal(domainData, expectedSequence) {
    if (this.isFencedFlag) {
      throw new CombatRecoveryStoreError(
        "STORE_FENCED",
        `CombatRecoveryStore is fenced: ${this.fenceReason}`
      );
    }
    if (!this.initialized) {
      this.loadInternal();
    }
    if (expectedSequence !== void 0) {
      if (typeof expectedSequence !== "number" || !Number.isSafeInteger(expectedSequence) || expectedSequence < 0) {
        throw new CombatRecoveryStoreError(
          "CONCURRENCY_CONFLICT",
          `Invalid expectedSequence: must be a non-negative safe integer (got: ${expectedSequence})`
        );
      }
      if (expectedSequence !== this.cachedSeq) {
        throw new CombatRecoveryStoreError(
          "CONCURRENCY_CONFLICT",
          `Stale concurrency detected: expected sequence ${expectedSequence}, but store is at sequence ${this.cachedSeq}`
        );
      }
    }
    if (!Number.isSafeInteger(this.cachedSeq) || this.cachedSeq < 0) {
      throw new CombatRecoveryStoreError(
        "CONCURRENCY_CONFLICT",
        `Current store sequence is not a safe non-negative integer: ${this.cachedSeq}`
      );
    }
    const nextSeq = this.cachedSeq + 1;
    if (!Number.isSafeInteger(nextSeq)) {
      throw new CombatRecoveryStoreError(
        "CONCURRENCY_CONFLICT",
        `Next sequence number exceeds Number.MAX_SAFE_INTEGER: ${nextSeq}`
      );
    }
    let currentRawRoot;
    try {
      currentRawRoot = this.storage.loadShard(this.getRootKey());
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Failed to verify current storage root before save: ${err}`,
        err
      );
    }
    if (currentRawRoot === null) {
      if (this.hasKnownPublication || this.cachedSeq !== 0) {
        this.fence(
          `Storage root was deleted after previous validated publication (in-memory sequence was ${this.cachedSeq})`
        );
        throw new CombatRecoveryStoreError(
          "CORRUPT_ROOT",
          `Storage root was deleted after previous validated publication (in-memory sequence was ${this.cachedSeq})`
        );
      }
    } else {
      if (!this.hasKnownPublication && this.cachedSeq === 0) {
        throw new CombatRecoveryStoreError(
          "CONCURRENCY_CONFLICT",
          "Storage root exists on disk but store is uninitialized at sequence 0"
        );
      }
      const currentRootRecord = this.parseAndValidateRoot(currentRawRoot);
      if (currentRootRecord.sequenceNumber !== this.cachedSeq) {
        throw new CombatRecoveryStoreError(
          "CONCURRENCY_CONFLICT",
          `Concurrent modification detected in storage root: storage has sequence ${currentRootRecord.sequenceNumber}, but in-memory is ${this.cachedSeq}`
        );
      }
      if (currentRawRoot !== this.lastValidatedRootRaw || currentRootRecord.checksum !== this.lastValidatedRootChecksum || currentRootRecord.activeSlot !== this.cachedSlot) {
        throw new CombatRecoveryStoreError(
          "CONCURRENCY_CONFLICT",
          `Storage root identity/checksum mismatch at sequence ${this.cachedSeq}: storage root was altered externally`
        );
      }
    }
    let isValid = false;
    try {
      isValid = this.codec.validate(domainData);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        `Domain codec validate threw fatal error before save: ${err}`,
        err
      );
    }
    if (!isValid) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        "Domain data failed validation before save"
      );
    }
    let encodedPayload;
    try {
      encodedPayload = this.codec.encode(domainData);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        `Domain codec encode failed: ${err}`,
        err
      );
    }
    if (typeof encodedPayload !== "string") {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        "Domain codec encode must return a string"
      );
    }
    let decodedRoundtrip;
    try {
      decodedRoundtrip = this.codec.decode(encodedPayload, this.codec.schemaVersion);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        `Domain codec decode failed on roundtrip verification before write: ${err}`,
        err
      );
    }
    let isRoundtripValid = false;
    try {
      isRoundtripValid = this.codec.validate(decodedRoundtrip);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        `Domain codec validate threw fatal error during roundtrip verification before write: ${err}`,
        err
      );
    }
    if (!isRoundtripValid) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        "Decoded roundtrip domain data failed validation before write"
      );
    }
    if (!deepEqual(decodedRoundtrip, domainData)) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        "Domain codec decode produced state unequal to input domain data on roundtrip verification"
      );
    }
    let reEncoded;
    try {
      reEncoded = this.codec.encode(decodedRoundtrip);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        `Domain codec re-encode failed during canonical roundtrip verification: ${err}`,
        err
      );
    }
    if (reEncoded !== encodedPayload) {
      throw new CombatRecoveryStoreError(
        "VALIDATION_FAILED",
        "Domain codec roundtrip encoding is non-canonical: re-encoded payload does not match original encoded payload"
      );
    }
    const payloadBytes = utf8ByteLength3(encodedPayload);
    const payloadChecksum = computeRecoveryChecksum(encodedPayload);
    const nextSlot = this.cachedSlot === "0" ? "1" : "0";
    const now2 = Date.now();
    const envelope = {
      envelopeVersion: CURRENT_ENVELOPE_VERSION,
      schemaVersion: this.codec.schemaVersion,
      sequenceNumber: nextSeq,
      slot: nextSlot,
      timestamp: now2,
      checksum: payloadChecksum,
      payloadBytes,
      payload: encodedPayload
    };
    const serializedEnvelope = JSON.stringify(envelope);
    const totalEnvelopeBytes = utf8ByteLength3(serializedEnvelope);
    if (totalEnvelopeBytes > this.maxEnvelopeBytes) {
      throw new CombatRecoveryStoreError(
        "OVERSIZE_ENVELOPE",
        `Envelope size ${totalEnvelopeBytes} bytes exceeds maximum allowed ${this.maxEnvelopeBytes} bytes`
      );
    }
    if (this.storage.loadShard(this.getRootKey()) !== currentRawRoot) {
      throw new CombatRecoveryStoreError("CONCURRENCY_CONFLICT", "Root changed during codec validation");
    }
    try {
      this.storage.saveShard(this.getSlotKey(nextSlot), serializedEnvelope);
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "SLOT_WRITE_FAILED",
        `Failed to write unpublished slot ${nextSlot}: ${err}`,
        err
      );
    }
    let slotReadBack;
    try {
      slotReadBack = this.storage.loadShard(this.getSlotKey(nextSlot));
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "SLOT_WRITE_FAILED",
        `Failed to read back unpublished slot ${nextSlot} after write: ${err}`,
        err
      );
    }
    if (slotReadBack !== serializedEnvelope) {
      throw new CombatRecoveryStoreError(
        "SLOT_WRITE_FAILED",
        `Readback mismatch on unpublished slot ${nextSlot}; last known valid preserved`
      );
    }
    let prePublishRawRoot;
    try {
      prePublishRawRoot = this.storage.loadShard(this.getRootKey());
    } catch (err) {
      throw new CombatRecoveryStoreError(
        "CORRUPT_ROOT",
        `Failed to re-verify root shard before publication: ${err}`,
        err
      );
    }
    if (prePublishRawRoot !== currentRawRoot) {
      throw new CombatRecoveryStoreError(
        "CONCURRENCY_CONFLICT",
        "Storage root was modified externally during slot write/readback before root publication"
      );
    }
    const slotChecksum = computeRecoveryChecksum(serializedEnvelope);
    const rootBody = {
      rootVersion: CURRENT_ROOT_VERSION,
      activeSlot: nextSlot,
      sequenceNumber: nextSeq,
      slotChecksum,
      publishedAt: now2
    };
    const rootChecksum = computeRecoveryChecksum(JSON.stringify(rootBody));
    const serializedRoot = JSON.stringify({
      ...rootBody,
      checksum: rootChecksum
    });
    try {
      this.storage.saveShard(this.getRootKey(), serializedRoot);
    } catch (err) {
      this.fence(`Root publication write threw error: ${err}`);
      throw new CombatRecoveryStoreError(
        "ROOT_WRITE_FAILED",
        `Root publication write failed, store is FENCED to prevent rollback to spent acks: ${err}`,
        err
      );
    }
    let rootReadBack;
    try {
      rootReadBack = this.storage.loadShard(this.getRootKey());
    } catch (err) {
      this.fence(`Root readback threw exception after write: ${err}`);
      throw new CombatRecoveryStoreError(
        "ROOT_WRITE_FAILED",
        `Root readback failed after write, store is FENCED to prevent rollback to spent acks: ${err}`,
        err
      );
    }
    if (rootReadBack !== serializedRoot) {
      this.fence(
        `Root readback mismatch after write (expected ${rootChecksum}, got ${rootReadBack ? computeRecoveryChecksum(rootReadBack) : "null"})`
      );
      throw new CombatRecoveryStoreError(
        "ROOT_WRITE_FAILED",
        "Root readback verification mismatch, store is FENCED to prevent rollback to spent acks"
      );
    }
    this.cachedSeq = nextSeq;
    this.cachedSlot = nextSlot;
    this.lastPublishedAt = now2;
    this.lastValidatedRootRaw = serializedRoot;
    this.lastValidatedRootChecksum = rootChecksum;
    this.hasKnownPublication = true;
    return Object.freeze({
      namespace: this.namespace,
      sequenceNumber: nextSeq,
      activeSlot: nextSlot,
      lastPublishedAt: now2,
      isFenced: false
    });
  }
};

// server-addons/economy/src/runtime/combat_runtime.ts
var DEFAULT_COMBAT_ZONE_CONFIG = Object.freeze({
  dimension: "minecraft:overworld",
  plazaSafeBounds: Object.freeze({
    min: Object.freeze({ x: 50, y: 50, z: 150 }),
    max: Object.freeze({ x: 150, y: 120, z: 250 })
  }),
  arenaBounds: Object.freeze({
    min: Object.freeze({ x: 160, y: 50, z: 150 }),
    max: Object.freeze({ x: 220, y: 120, z: 250 })
  }),
  safePlazaSpawn: Object.freeze({ x: 100, y: 71, z: 200 }),
  arenaSpectatorSpawn: Object.freeze({ x: 100, y: 71, z: 200 }),
  combatTagDurationMs: 1e4,
  ggDurationMs: GG_DURATION_MS,
  // 6000 ms
  maxMatchDurationMs: MAX_MATCH_DURATION_MS
  // 300000 ms (5 min)
});
function isValidArmorSnapshot(snapshot, playerId) {
  if (!snapshot || typeof snapshot !== "object") return false;
  const s = snapshot;
  if (s.playerId !== playerId || !Number.isSafeInteger(s.timestamp) || s.timestamp < 0 || !Array.isArray(s.pieces) || s.pieces.length > 6) return false;
  const slots = /* @__PURE__ */ new Set();
  return s.pieces.every((piece) => {
    if (!piece || !Number.isSafeInteger(piece.slot) || piece.slot < 0 || piece.slot > 5 || slots.has(piece.slot) || typeof piece.typeId !== "string" || !piece.typeId || piece.typeId.length > 256 || !Number.isSafeInteger(piece.damage) || piece.damage < 0) return false;
    slots.add(piece.slot);
    return true;
  });
}
var CombatRuntimeError = class extends Error {
  constructor(code, message) {
    super(`[CombatRuntime:${code}] ${message}`);
    this.code = code;
    this.name = "CombatRuntimeError";
  }
};
function isInsideBoundingBox(pos, box) {
  return pos.x >= box.min.x && pos.x <= box.max.x && pos.y >= box.min.y && pos.y <= box.max.y && pos.z >= box.min.z && pos.z <= box.max.z;
}
function projectedHealthAfterHit(event, currentHealth) {
  if (!Number.isFinite(event.damage) || event.damage < 0 || !Number.isFinite(currentHealth)) throw new CombatRuntimeError("INVALID_HEALTH_OBSERVATION", "Invalid damage/health observation");
  if (event.healthPhase === "POST_DAMAGE") {
    if (event.absorptionUnresolved === true) throw new CombatRuntimeError("ABSORPTION_UNQUALIFIED", "Native absorption must be resolved before damage classification");
    if (!Number.isFinite(event.observedHealthAfterDamage)) throw new CombatRuntimeError("INVALID_HEALTH_OBSERVATION", "Native post-damage health is unavailable");
    return Math.max(0, event.observedHealthAfterDamage);
  }
  if (event.healthPhase !== void 0 && event.healthPhase !== "PRE_DAMAGE") throw new CombatRuntimeError("INVALID_HEALTH_OBSERVATION", "Unknown hurt callback health phase");
  return Math.max(0, currentHealth - event.damage);
}
function classifyCombatZone(location, dimension, config = DEFAULT_COMBAT_ZONE_CONFIG) {
  const bank = config.getCommissionedBank ? config.getCommissionedBank() : config.bankBounds ? { dimension: config.dimension, bounds: config.bankBounds } : void 0;
  if (bank && dimension === bank.dimension && isInsideBoundingBox(location, bank.bounds)) return "PLAZA_SAFE";
  if (dimension !== config.dimension) {
    return "WILDERNESS";
  }
  if (config.arenaPublicBounds && isInsideBoundingBox(location, config.arenaPublicBounds)) return "ARENA";
  if (isInsideBoundingBox(location, config.plazaSafeBounds)) {
    return "PLAZA_SAFE";
  }
  if (isInsideBoundingBox(location, config.arenaBounds) && (!config.arenaFloorSections || config.arenaFloorSections.some((section) => isInsideBoundingBox(location, section)))) {
    return "ARENA";
  }
  return "WILDERNESS";
}
function deepClone(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(deepClone);
  }
  const copy = {};
  for (const [k, v] of Object.entries(obj)) {
    copy[k] = deepClone(v);
  }
  return copy;
}
function deepFreeze9(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  Object.freeze(obj);
  for (const key3 of Object.keys(obj)) {
    const val = obj[key3];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze9(val);
    }
  }
  return obj;
}
var CombatRuntime = class {
  config;
  env;
  // Arena matches state
  matches = /* @__PURE__ */ new Map();
  pendingArenaDeaths = /* @__PURE__ */ new Map();
  unacknowledgedArenaResults = /* @__PURE__ */ new Map();
  playerToMatchId = /* @__PURE__ */ new Map();
  eliminatedFighters = /* @__PURE__ */ new Set();
  durabilitySnapshots = /* @__PURE__ */ new Map();
  unavailableArenaPositions = /* @__PURE__ */ new Map();
  pendingPlazaRestorations = /* @__PURE__ */ new Map();
  combatLogEvidences = /* @__PURE__ */ new Map();
  // Player health tracking (internal simulation/cache only - never invokes native env synchronously)
  playerHealthMap = /* @__PURE__ */ new Map();
  // Deferred mutations queue for restricted Script API execution contexts
  deferredMutations = [];
  // Recent knockouts tracking for shared tick resolution boundary (mutual KO / DRAW), keyed by matchId
  recentKnockoutsByMatch = /* @__PURE__ */ new Map();
  // Match transition to GG tick tracking
  matchGGTransitionTick = /* @__PURE__ */ new Map();
  // Wilderness combat tags
  combatTags = /* @__PURE__ */ new Map();
  // Wilderness player streak state store
  streakStates = /* @__PURE__ */ new Map();
  // Bidirectional identity mappings (native entity ID <-> authoritative account ID)
  entityToAccount = /* @__PURE__ */ new Map();
  accountToEntity = /* @__PURE__ */ new Map();
  constructor(config, env) {
    this.config = Object.freeze({
      dimension: config?.dimension ?? DEFAULT_COMBAT_ZONE_CONFIG.dimension,
      plazaSafeBounds: config?.plazaSafeBounds ?? DEFAULT_COMBAT_ZONE_CONFIG.plazaSafeBounds,
      arenaBounds: config?.arenaBounds ?? DEFAULT_COMBAT_ZONE_CONFIG.arenaBounds,
      arenaPublicBounds: config?.arenaPublicBounds,
      arenaFloorSections: config?.arenaFloorSections,
      arenaTeamSpawns: config?.arenaTeamSpawns,
      safePlazaSpawn: config?.safePlazaSpawn ?? DEFAULT_COMBAT_ZONE_CONFIG.safePlazaSpawn,
      arenaSpectatorSpawn: config?.arenaSpectatorSpawn ?? DEFAULT_COMBAT_ZONE_CONFIG.arenaSpectatorSpawn,
      combatTagDurationMs: config?.combatTagDurationMs ?? DEFAULT_COMBAT_ZONE_CONFIG.combatTagDurationMs,
      ggDurationMs: config?.ggDurationMs ?? DEFAULT_COMBAT_ZONE_CONFIG.ggDurationMs,
      maxMatchDurationMs: config?.maxMatchDurationMs ?? DEFAULT_COMBAT_ZONE_CONFIG.maxMatchDurationMs,
      allowEquipmentWear: config?.allowEquipmentWear,
      arenaNativeDeaths: config?.arenaNativeDeaths,
      isBountyCombatAllowed: config?.isBountyCombatAllowed,
      resolveAccountId: config?.resolveAccountId,
      resolveEntityId: config?.resolveEntityId,
      bankBounds: config?.bankBounds,
      getCommissionedBank: config?.getCommissionedBank
    });
    this.env = env;
  }
  getEnvironmentPort() {
    return this.env;
  }
  // --------------------------------------------------------------------------
  // Deferred Combat Mutations Queue
  // --------------------------------------------------------------------------
  enqueueDeferredMutation(mutation) {
    if (this.config.allowEquipmentWear && mutation.type === "RESTORE_ARMOR_DURABILITY") return;
    const targetEntity = mutation.targetId ? this.resolveEntityId(mutation.targetId) : void 0;
    const sessionToken = mutation.targetId ? this.env?.getSessionIdentity?.(mutation.targetId) ?? (targetEntity ? this.env?.getSessionIdentity?.(targetEntity) : void 0) : void 0;
    this.deferredMutations.push({
      ...mutation,
      sessionIdentity: sessionToken,
      armorSnapshot: mutation.type === "RESTORE_ARMOR_DURABILITY" && mutation.targetId ? deepClone(this.durabilitySnapshots.get(mutation.targetId)) : void 0
    });
  }
  drainDeferredMutations() {
    return this.deferredMutations.splice(0, this.deferredMutations.length);
  }
  getDeferredQueueLength() {
    return this.deferredMutations.length;
  }
  processDeferredMutations() {
    let processedCount = 0;
    while (this.deferredMutations.length > 0) {
      const m = this.deferredMutations[0];
      try {
        this.executeDeferredMutation(m);
        this.deferredMutations.shift();
        processedCount++;
      } catch (err) {
        throw err;
      }
    }
    return processedCount;
  }
  executeDeferredMutation(m) {
    const target = m.targetId ? this.resolveEntityId(m.targetId) ?? m.targetId : void 0;
    if (m.targetId && this.env?.getSessionIdentity) {
      const current = (target ? this.env.getSessionIdentity(target) : void 0) ?? this.env.getSessionIdentity(m.targetId);
      if (!current || current !== m.sessionIdentity) {
        throw new CombatRuntimeError("STALE_SESSION", `Deferred effect belongs to another incarnation of ${m.targetId}`);
      }
    }
    switch (m.type) {
      case "RESTORE_HEALTH_SATURATION":
        if (target) {
          if (this.env?.restoreHealthAndSaturation) {
            this.env.restoreHealthAndSaturation(target, m.hp, m.saturation);
          } else if (this.env?.setPlayerHealth && m.hp !== void 0) {
            this.env.setPlayerHealth(target, m.hp);
          }
        }
        break;
      case "RESTORE_ARMOR_DURABILITY":
        if (target) {
          if (!m.armorSnapshot || !this.env?.setArmorDurability) {
            throw new CombatRuntimeError("CUSTODY_RESTORATION_UNAVAILABLE", "Verified equipment preimage/writeback missing");
          }
          this.env.setArmorDurability(target, m.armorSnapshot);
        }
        break;
      case "TELEPORT":
        if (target && m.location) {
          this.env?.teleportPlayer(target, m.location, m.dimension);
        }
        break;
      case "APPLY_EFFECT":
        if (target && m.effectName) {
          this.env?.applyEffect(
            target,
            m.effectName,
            m.durationTicks ?? 20,
            m.amplifier ?? 0
          );
        }
        break;
      case "REMOVE_EFFECT":
        if (target && m.effectName) {
          this.env?.removeEffect(target, m.effectName);
        }
        break;
      case "PLAY_SOUND":
        if (target && m.soundName) {
          this.env?.playSound(target, m.soundName);
        }
        break;
      case "APPLY_KNOCKBACK":
        if (target && m.location) {
          this.env?.applyKnockback(
            target,
            m.location,
            m.knockbackStrength ?? 5
          );
        }
        break;
      case "BROADCAST_MESSAGE":
        if (m.message) {
          this.env?.broadcastMessage(m.message);
        }
        break;
      case "SEND_MESSAGE":
        if (target && m.message) {
          this.env?.sendMessage(target, m.message);
        }
        break;
    }
  }
  // --------------------------------------------------------------------------
  // Static & Instance Recovery Persistence
  // --------------------------------------------------------------------------
  static clearGlobalRecoveryState() {
  }
  exportRecoveryState() {
    return deepFreeze9(JSON.parse(JSON.stringify({
      version: 2,
      plazaRestorations: Array.from(this.pendingPlazaRestorations.values()).map((e) => deepClone(e)),
      combatLogEvidences: Array.from(this.combatLogEvidences.values()).map((e) => deepClone(e))
    })));
  }
  getPendingPlazaRestoration(playerId) {
    const existing = this.pendingPlazaRestorations.get(playerId);
    return existing ? deepClone(existing) : void 0;
  }
  acknowledgePlazaRestoration(playerId, restorationId, sessionIdentity) {
    const existing = this.pendingPlazaRestorations.get(playerId);
    if (!existing || existing.restorationId !== restorationId) {
      return false;
    }
    if (existing.sessionIdentity !== sessionIdentity) {
      return false;
    }
    this.pendingPlazaRestorations.delete(playerId);
    return true;
  }
  validateStreakResetResult(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset must be a non-null object");
    }
    const obj = raw;
    const allowedKeys = /* @__PURE__ */ new Set(["resetOccurred", "cause", "previousStreak", "newState", "effectivePowers"]);
    for (const k of Object.keys(obj)) {
      if (!allowedKeys.has(k)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported key in streakReset: ${k}`);
      }
    }
    if (typeof obj.resetOccurred !== "boolean") {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset.resetOccurred must be a boolean");
    }
    const validCauses = /* @__PURE__ */ new Set(["WILDERNESS_PVP_DEATH", "WILDERNESS_PVE_DEATH", "TAGGED_DISCONNECT_EXECUTION"]);
    if (typeof obj.cause !== "string" || !validCauses.has(obj.cause)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Invalid streakReset.cause: ${String(obj.cause)}`);
    }
    if (typeof obj.previousStreak !== "number" || !Number.isSafeInteger(obj.previousStreak) || obj.previousStreak < 0) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset.previousStreak must be a safe non-negative integer");
    }
    if (!obj.newState || typeof obj.newState !== "object" || Array.isArray(obj.newState)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset.newState must be an object");
    }
    const state = obj.newState;
    const allowedStateKeys = /* @__PURE__ */ new Set([
      "accountId",
      "displayName",
      "currentStreak",
      "killStreakBest",
      "slayerKillsTotal",
      "phoenixAvailable",
      "phoenixConsumedThisStreak",
      "totalAscensions",
      "lastAscensionTimestamp"
    ]);
    for (const k of Object.keys(state)) {
      if (!allowedStateKeys.has(k)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported key in streakReset.newState: ${k}`);
      }
    }
    if (typeof state.accountId !== "string" || state.accountId.trim() === "") {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "newState.accountId must be a non-empty string");
    }
    if (typeof state.displayName !== "string") {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "newState.displayName must be a string");
    }
    for (const numKey of ["currentStreak", "killStreakBest", "slayerKillsTotal", "totalAscensions"]) {
      const v = state[numKey];
      if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `newState.${numKey} must be a safe non-negative integer`);
      }
    }
    if (typeof state.phoenixAvailable !== "boolean" || typeof state.phoenixConsumedThisStreak !== "boolean") {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "newState phoenix flags must be booleans");
    }
    if (state.lastAscensionTimestamp !== void 0) {
      if (typeof state.lastAscensionTimestamp !== "number" || !Number.isSafeInteger(state.lastAscensionTimestamp) || state.lastAscensionTimestamp < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "newState.lastAscensionTimestamp must be a safe non-negative integer");
      }
    }
    if (!obj.effectivePowers || typeof obj.effectivePowers !== "object" || Array.isArray(obj.effectivePowers)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset.effectivePowers must be an object");
    }
    const powers = obj.effectivePowers;
    const allowedPowerKeys = /* @__PURE__ */ new Set([
      "streak",
      "inArena",
      "speedBuffLevel",
      "hasNightVision",
      "flameStrikesEnabled",
      "flameStrikesDurationSeconds",
      "thunderclapCritsEnabled",
      "thunderclapSlownessLevel",
      "thunderclapSlownessDurationSeconds",
      "onKillSpeedLevel",
      "onKillSpeedDurationSeconds",
      "onKillHungerRefill",
      "onKillSaturationRefill",
      "onKillAbsorptionHearts",
      "onKillAbsorptionHp",
      "onKillAbsorptionDurationSeconds",
      "phoenixDefianceEligible",
      "hunterRadarIntervalSeconds",
      "whiteWindTrail",
      "fieryAura",
      "civicBountyQualified"
    ]);
    for (const k of Object.keys(powers)) {
      if (!allowedPowerKeys.has(k)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported key in streakReset.effectivePowers: ${k}`);
      }
    }
    for (const intKey of ["streak", "speedBuffLevel", "thunderclapSlownessLevel", "onKillSpeedLevel", "onKillAbsorptionHearts", "onKillAbsorptionHp"]) {
      const v = powers[intKey];
      if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `effectivePowers.${intKey} must be a safe non-negative integer`);
      }
    }
    for (const numKey of ["flameStrikesDurationSeconds", "thunderclapSlownessDurationSeconds", "onKillSpeedDurationSeconds", "onKillAbsorptionDurationSeconds", "hunterRadarIntervalSeconds"]) {
      const v = powers[numKey];
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `effectivePowers.${numKey} must be a finite non-negative number`);
      }
    }
    for (const boolKey of ["inArena", "hasNightVision", "flameStrikesEnabled", "thunderclapCritsEnabled", "onKillHungerRefill", "onKillSaturationRefill", "phoenixDefianceEligible", "whiteWindTrail", "fieryAura", "civicBountyQualified"]) {
      if (typeof powers[boolKey] !== "boolean") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `effectivePowers.${boolKey} must be a boolean`);
      }
    }
    return deepFreeze9(deepClone(obj));
  }
  importRecoveryState(state) {
    if (!state || typeof state !== "object" || Array.isArray(state)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Recovery state must be a non-null object");
    }
    const snap = state;
    const allowedRootKeys = /* @__PURE__ */ new Set(["version", "plazaRestorations", "combatLogEvidences"]);
    for (const k of Object.keys(snap)) {
      if (!allowedRootKeys.has(k)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported root key in recovery state: ${k}`);
      }
    }
    if (snap.version !== 1 && snap.version !== 2) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported recovery state version: ${String(snap.version)}`);
    }
    if (!Array.isArray(snap.plazaRestorations)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "plazaRestorations must be a required array");
    }
    if (!Array.isArray(snap.combatLogEvidences)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "combatLogEvidences must be a required array");
    }
    if (snap.plazaRestorations.length > 256 || snap.combatLogEvidences.length > 256) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Recovery registry exceeds bounded record count");
    }
    const newPendingPlaza = /* @__PURE__ */ new Map();
    const seenPlazaIds = /* @__PURE__ */ new Set();
    const seenPlazaRestorationIds = /* @__PURE__ */ new Set();
    for (const item2 of snap.plazaRestorations) {
      let plazaRecord;
      if (typeof item2 === "string" && snap.version === 1) {
        const id = item2.trim();
        if (id === "") {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid plazaRestorations entry: empty string");
        }
        if (seenPlazaIds.has(id)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate plazaRestorations entry: ${id}`);
        }
        seenPlazaIds.add(id);
        const restorationId = `plz_${id}`;
        plazaRecord = deepFreeze9({
          restorationId,
          playerId: id,
          timestamp: 0,
          pending: true
        });
      } else if (item2 && typeof item2 === "object" && !Array.isArray(item2)) {
        const rec = item2;
        const allowedPlazaKeys = /* @__PURE__ */ new Set(["restorationId", "playerId", "timestamp", "sessionIdentity", "pending"]);
        for (const k of Object.keys(rec)) {
          if (!allowedPlazaKeys.has(k)) {
            throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported key in plazaRestoration: ${k}`);
          }
        }
        if (typeof rec.playerId !== "string" || rec.playerId.trim() === "" || rec.playerId.length > 256) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid playerId in plazaRestoration");
        }
        if (typeof rec.restorationId !== "string" || rec.restorationId.trim() === "" || rec.restorationId.length > 512) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid restorationId in plazaRestoration");
        }
        if (typeof rec.timestamp !== "number" || !Number.isSafeInteger(rec.timestamp) || rec.timestamp < 0) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid timestamp in plazaRestoration");
        }
        if (rec.pending !== true || rec.sessionIdentity !== void 0 && (typeof rec.sessionIdentity !== "string" || !rec.sessionIdentity || rec.sessionIdentity.length > 256)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid restoration pending/session identity");
        }
        const pid = rec.playerId.trim();
        const rid = rec.restorationId.trim();
        if (seenPlazaIds.has(pid)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate plazaRestorations playerId: ${pid}`);
        }
        if (seenPlazaRestorationIds.has(rid)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate plazaRestorations restorationId: ${rid}`);
        }
        seenPlazaIds.add(pid);
        seenPlazaRestorationIds.add(rid);
        plazaRecord = deepFreeze9({
          restorationId: rid,
          playerId: pid,
          timestamp: rec.timestamp,
          sessionIdentity: typeof rec.sessionIdentity === "string" ? rec.sessionIdentity : void 0,
          pending: true
        });
      } else {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid plazaRestorations item");
      }
      newPendingPlaza.set(plazaRecord.playerId, plazaRecord);
    }
    const newCombatLog = /* @__PURE__ */ new Map();
    const seenVictims = /* @__PURE__ */ new Set();
    const seenSettlements = /* @__PURE__ */ new Set();
    for (const ev of snap.combatLogEvidences) {
      if (!ev || typeof ev !== "object" || Array.isArray(ev)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid combatLogEvidences entry: not an object");
      }
      const record = ev;
      const allowedEvidenceKeys = /* @__PURE__ */ new Set([
        "settlementId",
        "victimAccountId",
        "victimDisplayName",
        "attackerAccountId",
        "attackerDisplayName",
        "timestamp",
        "streakReset",
        "pendingGrave",
        "pendingSettlement",
        "sessionIdentity"
      ]);
      for (const k of Object.keys(record)) {
        if (!allowedEvidenceKeys.has(k)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported or monetary key in combatLogEvidence: ${k}`);
        }
      }
      if (typeof record.victimAccountId !== "string" || record.victimAccountId.trim() === "") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "victimAccountId must be a non-empty string");
      }
      if (typeof record.settlementId !== "string" || record.settlementId.trim() === "") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "settlementId must be a non-empty string");
      }
      if (typeof record.timestamp !== "number" || !Number.isSafeInteger(record.timestamp) || record.timestamp < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid timestamp in combatLogEvidence");
      }
      if (typeof record.pendingGrave !== "boolean" || typeof record.pendingSettlement !== "boolean") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "pending flags must be booleans");
      }
      for (const key3 of ["victimAccountId", "settlementId", "victimDisplayName", "attackerAccountId", "attackerDisplayName", "sessionIdentity"]) {
        const value = record[key3];
        if (value !== void 0 && (typeof value !== "string" || !value.trim() || value.length > 512)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Invalid evidence string ${key3}`);
        }
      }
      const victimId = record.victimAccountId.trim();
      const settlementId = record.settlementId.trim();
      if (seenVictims.has(victimId)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate victimAccountId in recovery import: ${victimId}`);
      }
      if (seenSettlements.has(settlementId)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate settlementId in recovery import: ${settlementId}`);
      }
      seenVictims.add(victimId);
      seenSettlements.add(settlementId);
      const validatedStreakReset = this.validateStreakResetResult(record.streakReset);
      if (validatedStreakReset.newState.accountId !== victimId || validatedStreakReset.cause !== "TAGGED_DISCONNECT_EXECUTION") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Reset evidence does not belong to tagged-disconnect victim");
      }
      const validRecord = deepFreeze9({
        settlementId,
        victimAccountId: victimId,
        victimDisplayName: typeof record.victimDisplayName === "string" ? record.victimDisplayName : void 0,
        attackerAccountId: typeof record.attackerAccountId === "string" ? record.attackerAccountId : void 0,
        attackerDisplayName: typeof record.attackerDisplayName === "string" ? record.attackerDisplayName : void 0,
        timestamp: record.timestamp,
        streakReset: validatedStreakReset,
        pendingGrave: record.pendingGrave,
        pendingSettlement: record.pendingSettlement,
        sessionIdentity: typeof record.sessionIdentity === "string" ? record.sessionIdentity : void 0
      });
      newCombatLog.set(validRecord.victimAccountId, validRecord);
    }
    this.pendingPlazaRestorations.clear();
    for (const [k, v] of newPendingPlaza.entries()) {
      this.pendingPlazaRestorations.set(k, v);
    }
    this.combatLogEvidences.clear();
    for (const [k, v] of newCombatLog.entries()) {
      this.combatLogEvidences.set(k, v);
    }
  }
  acknowledgeCombatLogConsequence(victimId, settlementId, completed, sessionIdentity) {
    const accountId = this.resolveAccountId(victimId);
    const existing = this.combatLogEvidences.get(accountId);
    if (!existing || existing.settlementId !== settlementId) {
      return {
        acknowledged: false,
        remainingPendingGrave: false,
        remainingPendingSettlement: false
      };
    }
    if (existing.sessionIdentity && sessionIdentity && existing.sessionIdentity !== sessionIdentity) {
      return {
        acknowledged: false,
        remainingPendingGrave: existing.pendingGrave,
        remainingPendingSettlement: existing.pendingSettlement
      };
    }
    const updatedPendingGrave = completed.grave === true ? false : existing.pendingGrave;
    const updatedPendingSettlement = completed.settlement === true ? false : existing.pendingSettlement;
    if (!updatedPendingGrave && !updatedPendingSettlement) {
      this.combatLogEvidences.delete(accountId);
      return {
        acknowledged: true,
        remainingPendingGrave: false,
        remainingPendingSettlement: false
      };
    }
    const updated = deepFreeze9({
      ...existing,
      pendingGrave: updatedPendingGrave,
      pendingSettlement: updatedPendingSettlement
    });
    this.combatLogEvidences.set(accountId, updated);
    return {
      acknowledged: true,
      remainingPendingGrave: updatedPendingGrave,
      remainingPendingSettlement: updatedPendingSettlement
    };
  }
  // --------------------------------------------------------------------------
  // Zone Classification
  // --------------------------------------------------------------------------
  classifyZone(location, dimension = this.config.dimension) {
    return classifyCombatZone(location, dimension, this.config);
  }
  // --------------------------------------------------------------------------
  // Health & Durability Helpers
  // --------------------------------------------------------------------------
  setPlayerHealth(playerId, hp) {
    const clamped = Math.max(0, Math.min(20, hp));
    this.playerHealthMap.set(playerId, clamped);
  }
  setNativePlayerHealth(playerId, hp) {
    const clamped = Math.max(0, Math.min(20, hp));
    this.playerHealthMap.set(playerId, clamped);
    if (this.env?.setPlayerHealth) {
      this.env.setPlayerHealth(playerId, clamped);
    }
  }
  getPlayerHealth(playerId) {
    if (this.env?.getPlayerHealth) {
      const live = this.env.getPlayerHealth(playerId);
      if (live && typeof live.currentValue === "number") {
        return { currentValue: live.currentValue, effectiveMax: live.effectiveMax ?? 20 };
      }
    }
    const tracked = this.playerHealthMap.get(playerId);
    if (tracked !== void 0) {
      return { currentValue: tracked, effectiveMax: 20 };
    }
    return { currentValue: 20, effectiveMax: 20 };
  }
  snapshotArmorDurability(playerId, timestamp = Date.now()) {
    if (this.env?.getArmorDurability) {
      const snap = this.env.getArmorDurability(playerId);
      if (isValidArmorSnapshot(snap, playerId)) {
        this.durabilitySnapshots.set(playerId, deepFreeze9(deepClone(snap)));
        return true;
      }
    }
    return false;
  }
  validateArenaEquipment(playerId) {
    if (!this.env) {
      return { qualified: false, reason: "ARMOR_CUSTODY_PORT_UNAVAILABLE" };
    }
    if (this.config.allowEquipmentWear) {
      return this.env.isArenaCustodyQualified?.(playerId) === true && !!this.env.getPlayerHealth(playerId) ? { qualified: true } : { qualified: false, reason: "ARENA_KNOCKOUT_INVENTORY_PROTECTION_NOT_QUALIFIED" };
    }
    if (!this.env.getArmorDurability || !this.env.setArmorDurability) {
      return { qualified: false, reason: "ARMOR_CUSTODY_PORT_UNAVAILABLE" };
    }
    if (typeof this.env.isArenaCustodyQualified !== "function" || !this.env.isArenaCustodyQualified(playerId)) {
      return { qualified: false, reason: "ARENA_CUSTODY_NOT_QUALIFIED" };
    }
    const snap = this.env.getArmorDurability(playerId);
    if (!isValidArmorSnapshot(snap, playerId)) {
      return { qualified: false, reason: "ARMOR_SNAPSHOT_FAILED" };
    }
    return { qualified: true };
  }
  restoreArmorDurability(playerId) {
    if (this.config.allowEquipmentWear) return;
    const snap = this.durabilitySnapshots.get(playerId);
    if (!snap) return;
    if (this.env?.setArmorDurability) {
      this.env.setArmorDurability(playerId, snap);
    }
  }
  // --------------------------------------------------------------------------
  // Streak State Management
  // --------------------------------------------------------------------------
  getStreakState(playerId) {
    const accountId = this.resolveAccountId(playerId);
    let state = this.streakStates.get(accountId);
    if (!state) {
      state = createInitialStreakState(accountId);
      this.streakStates.set(accountId, state);
    }
    return state;
  }
  setStreakState(playerId, state) {
    this.streakStates.set(this.resolveAccountId(playerId), state);
  }
  // --------------------------------------------------------------------------
  // Identity Resolution & Registration
  // --------------------------------------------------------------------------
  bindPlayerIdentity(entityId, accountId) {
    if (!entityId || !accountId) return;
    this.entityToAccount.set(entityId, accountId);
    this.accountToEntity.set(accountId, entityId);
    const matchId = this.playerToMatchId.get(accountId) ?? this.playerToMatchId.get(entityId);
    if (matchId) {
      this.playerToMatchId.set(entityId, matchId);
      this.playerToMatchId.set(accountId, matchId);
    }
  }
  unbindPlayerIdentity(id) {
    const acc = this.entityToAccount.get(id);
    const ent = this.accountToEntity.get(id);
    if (acc) {
      this.entityToAccount.delete(id);
      this.accountToEntity.delete(acc);
      this.playerToMatchId.delete(id);
    }
    if (ent) {
      this.accountToEntity.delete(id);
      this.entityToAccount.delete(ent);
      this.playerToMatchId.delete(ent);
    }
  }
  resolveAccountId(id) {
    return this.entityToAccount.get(id) ?? (this.config.resolveAccountId ? this.config.resolveAccountId(id) ?? id : id);
  }
  resolveEntityId(id) {
    return this.accountToEntity.get(id) ?? (this.config.resolveEntityId ? this.config.resolveEntityId(id) ?? id : id);
  }
  // --------------------------------------------------------------------------
  // Match Registration & Lifecycle
  // --------------------------------------------------------------------------
  registerMatch(match) {
    this.matches.set(match.matchId, match);
    for (const p of match.participants) {
      this.playerToMatchId.set(p.playerId, match.matchId);
      const entityId = this.resolveEntityId(p.playerId);
      if (entityId && entityId !== p.playerId) {
        this.playerToMatchId.set(entityId, match.matchId);
      }
      const accountId = this.resolveAccountId(p.playerId);
      if (accountId && accountId !== p.playerId) {
        this.playerToMatchId.set(accountId, match.matchId);
      }
    }
  }
  getMatch(matchId) {
    return this.matches.get(matchId);
  }
  getPlayerActiveMatch(playerId) {
    let matchId = this.playerToMatchId.get(playerId);
    if (!matchId) {
      const acc = this.resolveAccountId(playerId);
      if (acc && acc !== playerId) {
        matchId = this.playerToMatchId.get(acc);
      }
    }
    if (!matchId) return void 0;
    return this.matches.get(matchId);
  }
  enforceArenaBoundaries() {
    if (!this.config.arenaNativeDeaths || !this.config.arenaTeamSpawns) return;
    for (const match of this.matches.values()) {
      if (match.state !== "STAGING" && match.state !== "ACTIVE") continue;
      for (const participant of match.participants) {
        if (participant.isDisconnected || participant.isEliminated || this.eliminatedFighters.has(participant.playerId)) {
          this.unavailableArenaPositions.delete(participant.playerId);
          continue;
        }
        const observed = this.env?.getPlayerPosition?.(participant.playerId);
        if (!observed) {
          const misses = (this.unavailableArenaPositions.get(participant.playerId) ?? 0) + 1;
          this.unavailableArenaPositions.set(participant.playerId, misses);
          if (misses > 2) throw new CombatRuntimeError("ARENA_FIGHTER_UNAVAILABLE", "Cannot verify a registered fighter location");
          continue;
        }
        this.unavailableArenaPositions.delete(participant.playerId);
        if (observed.dimension === this.config.dimension && isInsideBoundingBox(observed.location, this.config.arenaBounds) && (!this.config.arenaFloorSections || this.config.arenaFloorSections.some((section) => isInsideBoundingBox(observed.location, section)))) continue;
        const index2 = match.participants.filter((p) => p.team === participant.team).findIndex((p) => p.playerId === participant.playerId);
        const start = this.config.arenaTeamSpawns[participant.team][index2];
        if (!start || this.env?.isSafeArenaSpawn?.(start, this.config.dimension) !== true) throw new CombatRuntimeError("ARENA_RETURN_UNAVAILABLE", "Fighter return location is obstructed or unloaded");
        this.env.teleportPlayer(participant.playerId, start, this.config.dimension);
        const returned = this.env.getPlayerPosition?.(participant.playerId);
        if (!returned || returned.dimension !== this.config.dimension || Math.hypot(returned.location.x - start.x, returned.location.y - start.y, returned.location.z - start.z) > 0.25)
          throw new CombatRuntimeError("ARENA_RETURN_UNVERIFIED", "Fighter return could not be verified");
      }
    }
  }
  canArenaPlayersFight(attackerId, targetId) {
    const match = this.getPlayerActiveMatch(attackerId), targetMatch = this.getPlayerActiveMatch(targetId);
    if (!match || match.state !== "ACTIVE" || targetMatch?.matchId !== match.matchId) return false;
    const a = getParticipant(match, this.resolveAccountId(attackerId)) ?? getParticipant(match, attackerId);
    const b = getParticipant(match, this.resolveAccountId(targetId)) ?? getParticipant(match, targetId);
    if (!a || !b || a.team === b.team || a.isEliminated || b.isEliminated || a.isDisconnected || b.isDisconnected || this.eliminatedFighters.has(a.playerId) || this.eliminatedFighters.has(b.playerId)) return false;
    return [attackerId, targetId].every((id) => {
      const p = this.env?.getPlayerPosition?.(id);
      return !!p && this.classifyZone(p.location, p.dimension) === "ARENA";
    });
  }
  isLiveArenaFighter(playerId) {
    const match = this.getPlayerActiveMatch(playerId);
    if (!match || match.state !== "ACTIVE") return false;
    const participant = getParticipant(match, this.resolveAccountId(playerId)) ?? getParticipant(match, playerId);
    const p = this.env?.getPlayerPosition?.(playerId);
    return !!participant && !participant.isEliminated && !participant.isDisconnected && !this.eliminatedFighters.has(participant.playerId) && !!p && this.classifyZone(p.location, p.dimension) === "ARENA";
  }
  startStagingMatch(matchId, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    if (match.state !== "QUEUED") {
      throw new CombatRuntimeError("INVALID_MATCH_STATE", `Cannot stage match in state ${match.state}`);
    }
    const capturedSnapshots = /* @__PURE__ */ new Map();
    for (const p of match.participants) {
      const val = this.validateArenaEquipment(p.playerId);
      if (!val.qualified) {
        throw new CombatRuntimeError(
          "CUSTODY_ADMISSION_FAILED",
          `Participant ${p.playerId} failed arena custody validation: ${val.reason}`
        );
      }
      if (this.config.allowEquipmentWear) continue;
      if (!this.env?.getArmorDurability) {
        throw new CombatRuntimeError(
          "CUSTODY_ADMISSION_FAILED",
          `Participant ${p.playerId} missing getArmorDurability port`
        );
      }
      const snap = this.env.getArmorDurability(p.playerId);
      if (!snap || typeof snap.timestamp !== "number" || !Array.isArray(snap.pieces) || snap.playerId !== p.playerId) {
        throw new CombatRuntimeError(
          "CUSTODY_ADMISSION_FAILED",
          `Participant ${p.playerId} failed armor snapshot capture`
        );
      }
      capturedSnapshots.set(p.playerId, deepClone(snap));
    }
    const starts = this.config.arenaTeamSpawns;
    const placements = starts ? match.participants.map((p) => {
      const index2 = match.participants.filter((other) => other.team === p.team).findIndex((other) => other.playerId === p.playerId);
      const location = starts[p.team]?.[index2];
      if (!location || this.env?.isSafeArenaSpawn?.(location, this.config.dimension) !== true) throw new CombatRuntimeError("STAGING_LOCATION_UNAVAILABLE", "The reviewed fighter spawn is obstructed or unloaded");
      return { playerId: p.playerId, location };
    }) : [];
    if (starts && this.env?.isSafeArenaSpawn?.(this.config.safePlazaSpawn, this.config.dimension) !== true) throw new CombatRuntimeError("STAGING_LOCATION_UNAVAILABLE", "Entryway return location is obstructed or unloaded");
    for (const [pid, snap] of capturedSnapshots.entries()) {
      this.durabilitySnapshots.set(pid, snap);
    }
    const updated = startStaging(match, timestamp);
    this.matches.set(matchId, updated);
    for (const p of match.participants) {
      this.suppressAllPerks(p.playerId);
    }
    for (const placement of placements) {
      this.env.teleportPlayer(placement.playerId, placement.location, this.config.dimension);
      const actual = this.env.getPlayerPosition?.(placement.playerId);
      if (!actual || actual.dimension !== this.config.dimension || Math.hypot(actual.location.x - placement.location.x, actual.location.y - placement.location.y, actual.location.z - placement.location.z) > 0.25) throw new CombatRuntimeError("STAGING_TELEPORT_UNVERIFIED", "Fighter teleport could not be verified");
    }
    return updated;
  }
  cancelStagingMatch(matchId, reason, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    if (match.state !== "QUEUED" && match.state !== "STAGING") {
      throw new CombatRuntimeError("INVALID_MATCH_STATE", `Cannot cancel match in state ${match.state}`);
    }
    const updated = cancelMatch(match, reason, timestamp);
    this.matches.set(matchId, updated);
    if (this.config.arenaTeamSpawns) for (const p of match.participants) this.enqueueDeferredMutation({ type: "TELEPORT", targetId: p.playerId, location: this.config.safePlazaSpawn, dimension: this.config.dimension, timestamp });
    this.cleanupMatch(matchId, timestamp);
    return updated;
  }
  startCombatMatch(matchId, timestamp = Date.now()) {
    let match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    if (match.state === "QUEUED") {
      match = this.startStagingMatch(matchId, timestamp);
    }
    if (match.state === "STAGING") {
      for (const p of match.participants) {
        const val = this.validateArenaEquipment(p.playerId);
        if (!val.qualified) {
          throw new CombatRuntimeError(
            "CUSTODY_ADMISSION_FAILED",
            `Participant ${p.playerId} failed active arena custody qualification: ${val.reason}`
          );
        }
        const snap = this.durabilitySnapshots.get(p.playerId);
        if (!this.config.allowEquipmentWear && (!snap || typeof snap.timestamp !== "number" || !Array.isArray(snap.pieces) || snap.playerId !== p.playerId)) {
          throw new CombatRuntimeError(
            "CUSTODY_ADMISSION_FAILED",
            `Participant ${p.playerId} missing verified armor durability snapshot`
          );
        }
      }
    } else {
      throw new CombatRuntimeError(
        "INVALID_MATCH_STATE",
        `Cannot start combat for match in state ${match.state}`
      );
    }
    const updated = startCombat(match, timestamp);
    this.matches.set(matchId, updated);
    for (const p of match.participants) {
      if (p.isDisconnected) continue;
      this.setPlayerHealth(p.playerId, 20);
      this.enqueueDeferredMutation({
        type: "RESTORE_HEALTH_SATURATION",
        targetId: p.playerId,
        hp: 20,
        saturation: 20,
        timestamp
      });
      this.suppressAllPerks(p.playerId);
    }
    return updated;
  }
  cancelMatch(matchId, reason, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    const updated = cancelMatch(match, reason, timestamp);
    this.matches.set(matchId, updated);
    this.cleanupMatch(matchId, timestamp);
    return updated;
  }
  // --------------------------------------------------------------------------
  // Disconnect & Reconnect Handling
  // --------------------------------------------------------------------------
  handlePlayerDisconnect(playerId, timestamp = Date.now(), sessionIdentity, externalWildernessConsequence = false) {
    const match = this.getPlayerActiveMatch(playerId);
    const wasTagged = this.isCombatTagged(playerId, timestamp);
    if (match) {
      const accountId = this.resolveAccountId(playerId);
      const participantId = match.participants.some((p) => p.playerId === accountId) ? accountId : playerId;
      if (match.state === "ACTIVE") {
        const updated = recordDisconnect(match, participantId, timestamp);
        this.matches.set(match.matchId, updated);
        this.eliminatedFighters.add(participantId);
        this.eliminatedFighters.add(playerId);
        const restorationId = `plz_${playerId}_${timestamp}`;
        const plazaRecord = deepFreeze9({
          restorationId,
          playerId,
          timestamp,
          pending: true
        });
        if (!this.pendingPlazaRestorations.has(playerId)) this.pendingPlazaRestorations.set(playerId, { ...plazaRecord, sessionIdentity });
        if (updated.state === "GG") {
          this.handleGGTransition(updated, timestamp);
        }
        return {
          playerId,
          inArena: true,
          wasCombatTagged: wasTagged,
          match: updated
        };
      } else if (match.state === "QUEUED" || match.state === "STAGING") {
        const updated = cancelMatch(match, `Player ${playerId} disconnected before combat`, timestamp);
        this.matches.set(match.matchId, updated);
        this.cleanupMatch(match.matchId, timestamp);
        return {
          playerId,
          inArena: true,
          wasCombatTagged: wasTagged,
          match: updated
        };
      } else {
        const restorationId = `plz_${playerId}_${timestamp}`;
        const plazaRecord = deepFreeze9({
          restorationId,
          playerId,
          timestamp,
          pending: true
        });
        if (!this.pendingPlazaRestorations.has(playerId)) this.pendingPlazaRestorations.set(playerId, { ...plazaRecord, sessionIdentity });
        return {
          playerId,
          inArena: true,
          wasCombatTagged: wasTagged,
          match
        };
      }
    }
    if (wasTagged && externalWildernessConsequence) {
      const accountId = this.resolveAccountId(playerId);
      this.clearCombatTag(playerId);
      if (accountId !== playerId) this.clearCombatTag(accountId);
      return { playerId, inArena: false, wasCombatTagged: true };
    }
    if (wasTagged) {
      const accountId = this.resolveAccountId(playerId);
      const streakState = this.getStreakState(accountId);
      const streakReset = processStreakReset(streakState, "TAGGED_DISCONNECT_EXECUTION");
      this.setStreakState(accountId, streakReset.newState);
      const tag = this.getCombatTag(playerId, timestamp) ?? this.getCombatTag(accountId, timestamp);
      this.clearCombatTag(playerId);
      if (accountId !== playerId) this.clearCombatTag(accountId);
      const existingEvidence = this.combatLogEvidences.get(accountId) ?? this.combatLogEvidences.get(playerId);
      if (existingEvidence && (existingEvidence.pendingGrave || existingEvidence.pendingSettlement)) {
        this.enqueueDeferredMutation({
          type: "BROADCAST_MESSAGE",
          message: `\xA7c[COMBAT LOG] ${streakState.displayName || accountId} disconnected while combat tagged! Combat log penalty applied.`,
          timestamp
        });
        return {
          playerId,
          inArena: false,
          wasCombatTagged: true,
          streakReset,
          evidence: deepClone(existingEvidence)
        };
      }
      const settlementId = `clog_${accountId}_${timestamp}`;
      const evidence = deepFreeze9({
        settlementId,
        sessionIdentity,
        victimAccountId: accountId,
        victimDisplayName: streakState.displayName || accountId,
        attackerAccountId: tag?.opponentId ? this.resolveAccountId(tag.opponentId) : void 0,
        timestamp,
        streakReset,
        pendingGrave: true,
        pendingSettlement: true
      });
      this.combatLogEvidences.set(accountId, evidence);
      this.enqueueDeferredMutation({
        type: "BROADCAST_MESSAGE",
        message: `\xA7c[COMBAT LOG] ${streakState.displayName || accountId} disconnected while combat tagged! Combat log penalty applied.`,
        timestamp
      });
      return {
        playerId,
        inArena: false,
        wasCombatTagged: true,
        streakReset,
        evidence: deepClone(evidence)
      };
    }
    return {
      playerId,
      inArena: false,
      wasCombatTagged: false
    };
  }
  handlePlayerReconnect(playerId) {
    const plazaRecord = this.pendingPlazaRestorations.get(playerId);
    const isPlazaRecovery = Boolean(plazaRecord && plazaRecord.pending);
    const combatLogEvidence = this.combatLogEvidences.get(this.resolveAccountId(playerId));
    const isFullyExecuted = Boolean(
      combatLogEvidence && !combatLogEvidence.pendingGrave && !combatLogEvidence.pendingSettlement
    );
    return {
      playerId,
      restoredAtPlaza: false,
      healthRestored: false,
      restorationPending: isPlazaRecovery,
      restorationScheduled: false,
      restorationId: plazaRecord?.restorationId,
      combatLogExecuted: isFullyExecuted,
      evidence: combatLogEvidence ? deepClone(combatLogEvidence) : void 0
    };
  }
  // --------------------------------------------------------------------------
  // Pre-Hurt Event Handling (Zero-Loss & Phoenix Interception)
  // --------------------------------------------------------------------------
  resolveTick(event, timestamp) {
    if (event.resolutionTick !== void 0) {
      if (typeof event.resolutionTick !== "number" || !Number.isSafeInteger(event.resolutionTick) || event.resolutionTick < 0) {
        throw new CombatRuntimeError(
          "INVALID_RESOLUTION_TICK",
          `resolutionTick must be a safe non-negative integer, got: ${String(event.resolutionTick)}`
        );
      }
      return event.resolutionTick;
    }
    if (typeof timestamp !== "number" || !Number.isSafeInteger(timestamp) || timestamp < 0) {
      throw new CombatRuntimeError(
        "INVALID_RESOLUTION_TICK",
        `timestamp must be a safe non-negative integer, got: ${String(timestamp)}`
      );
    }
    return timestamp;
  }
  recordKnockoutHistory(playerId, team, matchId, tick) {
    let history = this.recentKnockoutsByMatch.get(matchId);
    if (!history) {
      history = [];
      this.recentKnockoutsByMatch.set(matchId, history);
    }
    const pruned = history.filter((k) => k.tick === tick);
    pruned.push({ playerId, team, matchId, tick });
    if (pruned.length > 32) {
      pruned.splice(0, pruned.length - 32);
    }
    this.recentKnockoutsByMatch.set(matchId, pruned);
  }
  handleEntityHurtBefore(event, timestamp = Date.now()) {
    const hurtId = event.hurtEntityId;
    const zone = this.classifyZone(event.hurtLocation, event.hurtDimension);
    const tick = this.resolveTick(event, timestamp);
    if (this.config.arenaNativeDeaths) {
      const match2 = this.getPlayerActiveMatch(hurtId), attackerId2 = event.damageSource.damagingEntityId;
      const attackerMatch = attackerId2 ? this.getPlayerActiveMatch(attackerId2) : void 0;
      const attackerPosition = attackerId2 ? this.env?.getPlayerPosition?.(attackerId2) : void 0;
      const attackerInside = attackerPosition && this.classifyZone(attackerPosition.location, attackerPosition.dimension) === "ARENA";
      const staged = (candidate) => !!candidate && ["STAGING", "ACTIVE", "GG"].includes(candidate.state);
      if (zone === "ARENA" || staged(match2) || attackerInside || staged(attackerMatch)) {
        const cancel = (action) => {
          event.cancel = true;
          return { action, cancelled: true, match: match2 };
        };
        if (zone !== "ARENA" || !match2 || match2.state !== "ACTIVE") return cancel("ARENA_OUTSIDER_CANCELLED");
        const target = getParticipant(match2, this.resolveAccountId(hurtId)) ?? getParticipant(match2, hurtId);
        if (!target || target.isEliminated || target.isDisconnected || this.eliminatedFighters.has(target.playerId)) return cancel("ARENA_ELIMINATED_CANCELLED");
        if (event.damageSource.cause === "magic") return { action: "ARENA_NATIVE_DAMAGE", cancelled: false, match: match2 };
        if ((event.damageSource.isProjectile || event.damageSource.cause === "projectile") && !attackerId2) return cancel("ARENA_OUTSIDER_CANCELLED");
        if (attackerId2) {
          if (!attackerInside || attackerMatch?.matchId !== match2.matchId) return cancel("ARENA_OUTSIDER_CANCELLED");
          const attacker = getParticipant(match2, this.resolveAccountId(attackerId2)) ?? getParticipant(match2, attackerId2);
          if (!attacker || attacker.isEliminated || attacker.isDisconnected || this.eliminatedFighters.has(attacker.playerId)) return cancel("ARENA_ELIMINATED_CANCELLED");
          if (attacker.team === target.team) return cancel("ARENA_FRIENDLY_FIRE_CANCELLED");
        }
        return { action: "ARENA_NATIVE_DAMAGE", cancelled: false, match: match2 };
      }
    }
    if (zone === "PLAZA_SAFE") {
      const attackerId2 = event.damageSource.damagingEntityId;
      if (this.config.isBountyCombatAllowed?.(hurtId, attackerId2)) {
        return {
          action: "WILDERNESS_STANDARD_HIT",
          cancelled: false
        };
      }
      event.cancel = true;
      return {
        action: "PLAZA_SAFE_CANCELLED",
        cancelled: true
      };
    }
    const match = this.getPlayerActiveMatch(hurtId);
    if (zone === "ARENA") {
      if (!match) {
        event.cancel = true;
        return { action: "ARENA_OUTSIDER_CANCELLED", cancelled: true };
      }
      const attackerId2 = event.damageSource.damagingEntityId;
      if (attackerId2) {
        const attackerMatch = this.getPlayerActiveMatch(attackerId2);
        if (!attackerMatch || attackerMatch.matchId !== match.matchId) {
          event.cancel = true;
          return { action: "ARENA_OUTSIDER_CANCELLED", cancelled: true };
        }
        const hurtAccount2 = this.resolveAccountId(hurtId);
        const hurtPart2 = getParticipant(match, hurtAccount2) ?? getParticipant(match, hurtId);
        const attackerAccount = attackerId2 ? this.resolveAccountId(attackerId2) : void 0;
        const attackerPart = attackerAccount ? getParticipant(match, attackerAccount) ?? getParticipant(match, attackerId2) : void 0;
        if (hurtPart2 && attackerPart && hurtPart2.team === attackerPart.team) {
          event.cancel = true;
          return { action: "ARENA_FRIENDLY_FIRE_CANCELLED", cancelled: true, match };
        }
        const matchHistory = this.recentKnockoutsByMatch.get(match.matchId) ?? [];
        const attackerParticipantId = attackerPart?.playerId ?? attackerId2;
        if (attackerPart?.isEliminated || attackerPart?.isDisconnected || this.eliminatedFighters.has(attackerId2) || this.eliminatedFighters.has(attackerParticipantId)) {
          const isAttackerRecentInSameTick = matchHistory.some(
            (k) => (k.playerId === attackerId2 || k.playerId === attackerParticipantId) && k.tick === tick
          );
          if (!isAttackerRecentInSameTick) {
            event.cancel = true;
            return { action: "ARENA_ELIMINATED_CANCELLED", cancelled: true, match };
          }
        }
      }
      const hurtAccount = this.resolveAccountId(hurtId);
      const hurtPart = getParticipant(match, hurtAccount) ?? getParticipant(match, hurtId);
      const hurtParticipantId = hurtPart?.playerId ?? hurtId;
      if (hurtPart?.isEliminated || hurtPart?.isDisconnected || this.eliminatedFighters.has(hurtId) || this.eliminatedFighters.has(hurtParticipantId)) {
        event.cancel = true;
        return { action: "ARENA_ELIMINATED_CANCELLED", cancelled: true, match };
      }
      if (match.state === "SETTLED") {
        event.cancel = true;
        return { action: "ARENA_GG_PHASE_CANCELLED", cancelled: true, match };
      }
      if (match.state === "GG") {
        const { currentValue: currentHp3 } = this.getPlayerHealth(hurtId);
        const isLethal3 = projectedHealthAfterHit(event, currentHp3) <= 0;
        if (!isLethal3) {
          event.cancel = true;
          return { action: "ARENA_GG_PHASE_CANCELLED", cancelled: true, match };
        }
        const matchHistory = this.recentKnockoutsByMatch.get(match.matchId) ?? [];
        const ggTick = this.matchGGTransitionTick.get(match.matchId);
        const isSameTickGG = ggTick !== void 0 && ggTick === tick;
        const isAttackerSimultaneous = Boolean(
          attackerId2 && matchHistory.some((k) => k.playerId === attackerId2 && k.tick === tick)
        );
        if (match.outcome === "DRAW" || !isSameTickGG || !isAttackerSimultaneous) {
          event.cancel = true;
          return { action: "ARENA_GG_PHASE_CANCELLED", cancelled: true, match };
        }
        event.cancel = true;
        this.recordKnockoutHistory(hurtId, hurtPart?.team ?? "unknown", match.matchId, tick);
        this.eliminatedFighters.add(hurtId);
        const updatedParticipants = match.participants.map((p) => {
          if (p.playerId === hurtId || p.playerId === hurtParticipantId) {
            return { ...p, isEliminated: true, eliminatedAt: timestamp };
          }
          return p;
        });
        const teamASurvivors = updatedParticipants.filter((p) => p.team === "team_a" && !p.isEliminated && !p.isDisconnected);
        const teamBSurvivors = updatedParticipants.filter((p) => p.team === "team_b" && !p.isEliminated && !p.isDisconnected);
        let updatedOutcome = match.outcome;
        if (teamASurvivors.length === 0 && teamBSurvivors.length === 0) {
          updatedOutcome = "DRAW";
        } else if (teamASurvivors.length === 0 && teamBSurvivors.length > 0) {
          updatedOutcome = "team_b";
        } else if (teamBSurvivors.length === 0 && teamASurvivors.length > 0) {
          updatedOutcome = "team_a";
        }
        const updatedMatch = Object.freeze({
          ...match,
          participants: updatedParticipants,
          outcome: updatedOutcome
        });
        this.matches.set(match.matchId, updatedMatch);
        this.setPlayerHealth(hurtId, 20);
        this.enqueueDeferredMutation({
          type: "RESTORE_HEALTH_SATURATION",
          targetId: hurtId,
          hp: 20,
          saturation: 20,
          timestamp
        });
        return {
          action: updatedOutcome === "DRAW" ? "ARENA_SIMULTANEOUS_KO" : "ARENA_ZERO_LOSS_KO",
          cancelled: true,
          match: updatedMatch,
          deferredMutations: [...this.deferredMutations]
        };
      }
      if (match.state !== "ACTIVE") {
        event.cancel = true;
        return { action: "ARENA_OUTSIDER_CANCELLED", cancelled: true, match };
      }
      const { currentValue: currentHp2 } = this.getPlayerHealth(hurtId);
      const isLethal2 = projectedHealthAfterHit(event, currentHp2) <= 0;
      if (isLethal2) {
        event.cancel = true;
        this.recordKnockoutHistory(hurtParticipantId, hurtPart?.team ?? "unknown", match.matchId, tick);
        this.eliminatedFighters.add(hurtId);
        this.eliminatedFighters.add(hurtParticipantId);
        if (hurtAccount) this.eliminatedFighters.add(hurtAccount);
        const tempMatch = recordKnockout(match, hurtParticipantId, timestamp);
        const teamASurvivors = tempMatch.participants.filter((p) => p.team === "team_a" && !p.isEliminated && !p.isDisconnected);
        const teamBSurvivors = tempMatch.participants.filter((p) => p.team === "team_b" && !p.isEliminated && !p.isDisconnected);
        let updatedMatch;
        if (teamASurvivors.length === 0 && teamBSurvivors.length === 0) {
          updatedMatch = Object.freeze({
            ...tempMatch,
            outcome: "DRAW"
          });
        } else {
          updatedMatch = tempMatch;
        }
        if (updatedMatch.state === "GG") {
          this.matchGGTransitionTick.set(match.matchId, tick);
        }
        this.matches.set(match.matchId, updatedMatch);
        this.setPlayerHealth(hurtId, 20);
        this.enqueueDeferredMutation({
          type: "RESTORE_HEALTH_SATURATION",
          targetId: hurtId,
          hp: 20,
          saturation: 20,
          timestamp
        });
        if (updatedMatch.state === "ACTIVE") {
          this.enqueueDeferredMutation({
            type: "TELEPORT",
            targetId: hurtId,
            location: this.config.arenaSpectatorSpawn,
            dimension: this.config.dimension,
            timestamp
          });
          this.enqueueDeferredMutation({
            type: "SEND_MESSAGE",
            targetId: hurtId,
            message: "\xA7e[COLOSSEUM] You have been knocked out! Spectating teammate...",
            timestamp
          });
        } else if (updatedMatch.state === "GG") {
          this.handleGGTransition(updatedMatch, timestamp);
        }
        return {
          action: updatedMatch.outcome === "DRAW" ? "ARENA_SIMULTANEOUS_KO" : "ARENA_ZERO_LOSS_KO",
          cancelled: true,
          match: updatedMatch,
          deferredMutations: [...this.deferredMutations]
        };
      } else {
        const newHp2 = Math.max(1, projectedHealthAfterHit(event, currentHp2));
        this.setPlayerHealth(hurtId, newHp2);
        this.enqueueDeferredMutation({
          type: "RESTORE_ARMOR_DURABILITY",
          targetId: hurtId,
          timestamp
        });
        return {
          action: "ARENA_NON_LETHAL",
          cancelled: false,
          match,
          deferredMutations: [...this.deferredMutations]
        };
      }
    }
    if (event.absorptionUnresolved === true) {
      const attackerId2 = event.damageSource.damagingEntityId;
      if (attackerId2 && attackerId2 !== hurtId) {
        this.applyCombatTag(hurtId, attackerId2, timestamp);
        this.applyCombatTag(attackerId2, hurtId, timestamp);
      }
      return { action: "WILDERNESS_STANDARD_HIT", cancelled: false };
    }
    const { currentValue: currentHp } = this.getPlayerHealth(hurtId);
    const isLethal = projectedHealthAfterHit(event, currentHp) <= 0;
    if (isLethal) {
      const streakState = this.getStreakState(hurtId);
      if (event.heldTotem === true) return { action: "WILDERNESS_STANDARD_HIT", cancelled: false, deferredMutations: [...this.deferredMutations] };
      if (event.phoenixAuthorized !== false && canTriggerPhoenix(streakState, false)) {
        const phoenixResult = processPhoenixLifeline(streakState, false);
        if (phoenixResult.triggered) {
          event.cancel = true;
          this.setStreakState(hurtId, phoenixResult.updatedState);
          const newHp2 = Math.min(this.getPlayerHealth(hurtId).effectiveMax, PHOENIX_HP_RESTORED);
          this.setPlayerHealth(hurtId, newHp2);
          this.enqueueDeferredMutation({
            type: "RESTORE_HEALTH_SATURATION",
            targetId: hurtId,
            hp: newHp2,
            timestamp
          });
          this.enqueueDeferredMutation({
            type: "APPLY_EFFECT",
            targetId: hurtId,
            effectName: "speed",
            durationTicks: Math.round(PHOENIX_SPEED_DURATION_SECONDS * 20),
            amplifier: PHOENIX_SPEED_LEVEL - 1,
            timestamp
          });
          this.enqueueDeferredMutation({
            type: "PLAY_SOUND",
            targetId: hurtId,
            soundName: PHOENIX_SOUND_CUE,
            timestamp
          });
          if (event.damageSource.damagingEntityId) {
            this.enqueueDeferredMutation({
              type: "APPLY_KNOCKBACK",
              targetId: event.damageSource.damagingEntityId,
              location: event.hurtLocation,
              knockbackStrength: PHOENIX_KNOCKBACK_BLOCKS,
              timestamp
            });
          }
          this.enqueueDeferredMutation({
            type: "BROADCAST_MESSAGE",
            message: formatPhoenixAnnouncement(streakState.displayName || hurtId),
            timestamp
          });
          return {
            action: "WILDERNESS_PHOENIX_INTERCEPTED",
            cancelled: true,
            phoenixResult,
            deferredMutations: [...this.deferredMutations]
          };
        }
      }
      const isPvp = Boolean(event.damageSource.damagingEntityId);
      const cause = isPvp ? "WILDERNESS_PVP_DEATH" : "WILDERNESS_PVE_DEATH";
      const streakReset = processStreakReset(streakState, cause);
      this.setStreakState(hurtId, streakReset.newState);
      this.clearCombatTag(hurtId);
      return {
        action: "WILDERNESS_LETHAL_HIT",
        cancelled: false,
        streakReset
      };
    }
    const newHp = Math.max(1, projectedHealthAfterHit(event, currentHp));
    this.setPlayerHealth(hurtId, newHp);
    const attackerId = event.damageSource.damagingEntityId;
    if (attackerId && attackerId !== hurtId) {
      this.applyCombatTag(hurtId, attackerId, timestamp);
      this.applyCombatTag(attackerId, hurtId, timestamp);
    }
    return {
      action: "WILDERNESS_STANDARD_HIT",
      cancelled: false
    };
  }
  // --------------------------------------------------------------------------
  // Melee Attack & Streak Powers Application
  // --------------------------------------------------------------------------
  handlePlayerMeleeAttack(event, timestamp = Date.now()) {
    const attackerZone = this.classifyZone(event.attackerLocation, event.dimension);
    const targetZone = this.classifyZone(event.targetLocation, event.dimension);
    if ((attackerZone === "PLAZA_SAFE" || targetZone === "PLAZA_SAFE") && !this.config.isBountyCombatAllowed?.(event.targetId, event.attackerId)) {
      return { allowed: false, inArena: false, hitEffects: evaluateMeleeHit(0, false, false), combatTagged: false };
    }
    if (attackerZone === "ARENA" || targetZone === "ARENA") {
      const match = this.getPlayerActiveMatch(event.attackerId);
      if (!match || match.state !== "ACTIVE") {
        return {
          allowed: false,
          inArena: true,
          hitEffects: evaluateMeleeHit(0, true, false),
          combatTagged: false
        };
      }
      const attackerAccount = this.resolveAccountId(event.attackerId);
      const targetAccount = this.resolveAccountId(event.targetId);
      const pAttacker = getParticipant(match, attackerAccount) ?? getParticipant(match, event.attackerId);
      const pTarget = getParticipant(match, targetAccount) ?? getParticipant(match, event.targetId);
      if (pAttacker && pTarget && pAttacker.team === pTarget.team) {
        return {
          allowed: false,
          inArena: true,
          hitEffects: evaluateMeleeHit(0, true, false),
          combatTagged: false
        };
      }
      const hitEffects2 = evaluateMeleeHit(this.getStreakState(event.attackerId).currentStreak, true, event.isJumpCrit);
      return {
        allowed: true,
        inArena: true,
        hitEffects: hitEffects2,
        combatTagged: false
      };
    }
    const attackerStreak = this.getStreakState(event.attackerId).currentStreak;
    const hitEffects = evaluateMeleeHit(attackerStreak, false, event.isJumpCrit);
    if (hitEffects.igniteEnemies && hitEffects.igniteDurationSeconds > 0) {
      this.env?.setOnFire(event.targetId, hitEffects.igniteDurationSeconds);
    }
    if (hitEffects.inflictSlowness && hitEffects.slownessDurationSeconds > 0) {
      const durationTicks = Math.round(hitEffects.slownessDurationSeconds * 20);
      this.env?.applyEffect(event.targetId, "slowness", durationTicks, hitEffects.slownessLevel - 1);
    }
    this.applyCombatTag(event.attackerId, event.targetId, timestamp);
    this.applyCombatTag(event.targetId, event.attackerId, timestamp);
    return {
      allowed: true,
      inArena: false,
      hitEffects,
      combatTagged: true
    };
  }
  // --------------------------------------------------------------------------
  // Simultaneous Knockout Handling
  // --------------------------------------------------------------------------
  handleConfirmedArenaDeath(playerId, tick, timestamp = Date.now()) {
    if (!this.config.arenaNativeDeaths) return false;
    const match = this.getPlayerActiveMatch(playerId);
    if (!match) return false;
    if (!Number.isSafeInteger(tick) || tick < 0) throw new CombatRuntimeError("INVALID_RESOLUTION_TICK", "Invalid native death tick");
    if (match.state !== "ACTIVE") return true;
    const participant = getParticipant(match, this.resolveAccountId(playerId)) ?? getParticipant(match, playerId);
    if (!participant || participant.isEliminated || participant.isDisconnected) return true;
    const key3 = `${match.matchId}:${tick}`;
    let pending = this.pendingArenaDeaths.get(key3);
    if (!pending) {
      pending = { matchId: match.matchId, tick, timestamp, players: /* @__PURE__ */ new Set() };
      this.pendingArenaDeaths.set(key3, pending);
    }
    pending.players.add(participant.playerId);
    this.eliminatedFighters.add(participant.playerId);
    this.eliminatedFighters.add(playerId);
    return true;
  }
  flushConfirmedArenaDeaths() {
    for (const [key3, pending] of [...this.pendingArenaDeaths].sort((a, b) => a[1].tick - b[1].tick)) {
      const match = this.matches.get(pending.matchId);
      if (match?.state === "ACTIVE") {
        const players = [...pending.players].filter((id) => {
          const p = getParticipant(match, id);
          return p && !p.isEliminated && !p.isDisconnected;
        });
        if (players.length) {
          const updated = recordSimultaneousKnockout(match, players, pending.timestamp);
          this.matches.set(match.matchId, updated);
          if (updated.state === "GG") this.handleGGTransition(updated, pending.timestamp);
        }
      }
      this.pendingArenaDeaths.delete(key3);
    }
  }
  pendingArenaResults() {
    return [...this.unacknowledgedArenaResults.values()];
  }
  acknowledgeArenaResult(matchId) {
    this.unacknowledgedArenaResults.delete(matchId);
  }
  handleSimultaneousKnockout(matchId, playerIds, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    const updated = recordSimultaneousKnockout(match, playerIds, timestamp);
    this.matches.set(matchId, updated);
    for (const pid of playerIds) {
      this.eliminatedFighters.add(pid);
      this.setPlayerHealth(pid, 20);
      this.enqueueDeferredMutation({
        type: "RESTORE_HEALTH_SATURATION",
        targetId: pid,
        hp: 20,
        saturation: 20,
        timestamp
      });
    }
    if (updated.state === "GG") {
      this.handleGGTransition(updated, timestamp);
    }
    return updated;
  }
  // --------------------------------------------------------------------------
  // Passive Buffs Management & Arena Suppression
  // --------------------------------------------------------------------------
  applyWildernessPassiveBuffs(playerId) {
    const streak = this.getStreakState(playerId).currentStreak;
    const powers = evaluateEffectivePowers(streak, false);
    if (powers.speedBuffLevel > 0) {
      this.env?.applyEffect(playerId, "speed", 600, powers.speedBuffLevel - 1);
    }
    if (powers.hasNightVision) {
      this.env?.applyEffect(playerId, "night_vision", 600, 0);
    }
  }
  suppressAllPerks(playerId) {
    this.env?.removeEffect(playerId, "speed");
    this.env?.removeEffect(playerId, "night_vision");
    this.env?.removeEffect(playerId, "slowness");
    this.env?.removeEffect(playerId, "absorption");
  }
  // --------------------------------------------------------------------------
  // Combat Tagging
  // --------------------------------------------------------------------------
  applyCombatTag(playerId, opponentId, timestamp = Date.now()) {
    const record = {
      playerId,
      opponentId,
      taggedAt: timestamp,
      expiresAt: timestamp + this.config.combatTagDurationMs
    };
    this.combatTags.set(playerId, record);
    return record;
  }
  isCombatTagged(playerId, timestamp = Date.now()) {
    let tag = this.combatTags.get(playerId);
    if (!tag) {
      const acc = this.resolveAccountId(playerId);
      if (acc && acc !== playerId) tag = this.combatTags.get(acc);
      if (!tag) {
        const ent = this.resolveEntityId(playerId);
        if (ent && ent !== playerId) tag = this.combatTags.get(ent);
      }
    }
    if (!tag) return false;
    return timestamp < tag.expiresAt;
  }
  getCombatTag(playerId, timestamp = Date.now()) {
    let tag = this.combatTags.get(playerId);
    if (!tag) {
      const acc = this.resolveAccountId(playerId);
      if (acc && acc !== playerId) tag = this.combatTags.get(acc);
      if (!tag) {
        const ent = this.resolveEntityId(playerId);
        if (ent && ent !== playerId) tag = this.combatTags.get(ent);
      }
    }
    if (!tag) return void 0;
    if (timestamp >= tag.expiresAt) {
      this.combatTags.delete(playerId);
      return void 0;
    }
    return tag;
  }
  clearCombatTag(playerId) {
    this.combatTags.delete(playerId);
  }
  // --------------------------------------------------------------------------
  // GG Transition & Settlement
  // --------------------------------------------------------------------------
  handleGGTransition(match, timestamp) {
    if (this.config.arenaNativeDeaths) this.unacknowledgedArenaResults.set(match.matchId, match);
    for (const p of match.participants) {
      if (p.isDisconnected) continue;
      if (this.config.arenaNativeDeaths) continue;
      this.setPlayerHealth(p.playerId, 20);
      this.enqueueDeferredMutation({
        type: "RESTORE_HEALTH_SATURATION",
        targetId: p.playerId,
        hp: 20,
        saturation: 20,
        timestamp
      });
      this.enqueueDeferredMutation({
        type: "RESTORE_ARMOR_DURABILITY",
        targetId: p.playerId,
        timestamp
      });
    }
    let announcement = `\xA76[COLOSSEUM] Match concluded! Outcome: ${match.outcome}. 6-second handshake celebration.`;
    if (match.outcome === "DRAW") {
      announcement = "\xA7e[COLOSSEUM] Match ended in a DRAW! Full refunds returned to all gladiators.";
    }
    this.enqueueDeferredMutation({
      type: "BROADCAST_MESSAGE",
      message: announcement,
      timestamp
    });
  }
  settleGGMatch(matchId, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    const settled = settleMatch(match, timestamp);
    this.matches.set(matchId, settled);
    for (const p of settled.participants) {
      if (!p.isDisconnected) {
        if (this.config.arenaNativeDeaths && p.isEliminated) continue;
        this.enqueueDeferredMutation({
          type: "TELEPORT",
          targetId: p.playerId,
          location: this.config.safePlazaSpawn,
          dimension: this.config.dimension,
          timestamp
        });
        this.setPlayerHealth(p.playerId, 20);
        this.enqueueDeferredMutation({
          type: "RESTORE_HEALTH_SATURATION",
          targetId: p.playerId,
          hp: 20,
          saturation: 20,
          timestamp
        });
        this.enqueueDeferredMutation({
          type: "RESTORE_ARMOR_DURABILITY",
          targetId: p.playerId,
          timestamp
        });
      }
    }
    this.cleanupMatch(matchId, timestamp);
    return settled;
  }
  cleanupMatch(matchId, _timestamp) {
    for (const participant of this.matches.get(matchId)?.participants ?? []) this.unavailableArenaPositions.delete(participant.playerId);
    const match = this.matches.get(matchId);
    if (!match) return;
    for (const p of match.participants) {
      this.playerToMatchId.delete(p.playerId);
      const entityId = this.resolveEntityId(p.playerId);
      if (entityId) this.playerToMatchId.delete(entityId);
      this.eliminatedFighters.delete(p.playerId);
      if (entityId) this.eliminatedFighters.delete(entityId);
      this.durabilitySnapshots.delete(p.playerId);
      if (entityId) this.durabilitySnapshots.delete(entityId);
    }
    this.matchGGTransitionTick.delete(matchId);
    this.recentKnockoutsByMatch.delete(matchId);
  }
  // --------------------------------------------------------------------------
  // Runtime Tick
  // --------------------------------------------------------------------------
  tick(timestamp = Date.now(), processEffects = true) {
    const timedOutMatches = [];
    const settledMatches = [];
    this.flushConfirmedArenaDeaths();
    const processedMutationsCount = processEffects ? this.processDeferredMutations() : 0;
    for (const [matchId, match] of this.matches.entries()) {
      if (match.state === "ACTIVE" && isMatchTimedOut(match, timestamp)) {
        const timedOut = checkTimeout(match, timestamp);
        this.matches.set(matchId, timedOut);
        timedOutMatches.push(timedOut);
        this.handleGGTransition(timedOut, timestamp);
      }
    }
    for (const [matchId, match] of this.matches.entries()) {
      if (match.state === "GG") {
        const ggStart = match.ggStartedAt ?? match.combatStartedAt ?? match.createdAt;
        if (timestamp - ggStart >= this.config.ggDurationMs) {
          const settled = this.settleGGMatch(matchId, timestamp);
          settledMatches.push(settled);
        }
      }
    }
    let expiredTagsCount = 0;
    for (const [playerId, tag] of this.combatTags.entries()) {
      if (timestamp >= tag.expiresAt) {
        this.combatTags.delete(playerId);
        expiredTagsCount++;
      }
    }
    return {
      timestamp,
      timedOutMatches,
      settledMatches,
      expiredTagsCount,
      processedMutationsCount
    };
  }
};

// server-addons/economy/src/runtime/combat_lifecycle.ts
function validateCombatRecoveryState(value) {
  try {
    if (!value || typeof value !== "object" || value.version !== 2) return false;
    const probe = new CombatRuntime();
    probe.importRecoveryState(value);
    return true;
  } catch {
    return false;
  }
}
var CombatLifecycle = class {
  constructor(runtime, storage) {
    this.runtime = runtime;
    this.store = new CombatRecoveryStore(storage, {
      schemaVersion: 2,
      encode: JSON.stringify,
      decode: (raw, version) => {
        if (version !== 2) throw new Error("Unsupported combat recovery codec");
        return JSON.parse(raw);
      },
      validate: validateCombatRecoveryState
    });
    try {
      const loaded = this.store.load();
      if (loaded.state) runtime.importRecoveryState(loaded.state);
      this.committed = JSON.stringify(loaded.state ? runtime.exportRecoveryState() : { version: 2, plazaRestorations: [], combatLogEvidences: [] });
    } catch (err) {
      this.fence(err);
    }
  }
  store;
  fault;
  committed = "";
  get failure() {
    return this.fault;
  }
  get healthy() {
    return this.fault === void 0 && !this.store.isFenced();
  }
  fence(error) {
    this.fault = String(error);
  }
  assertHealthy() {
    if (!this.healthy) throw new Error(`COMBAT_RECOVERY_FENCED: ${this.fault ?? this.store.getFenceReason()}`);
  }
  persist() {
    this.assertHealthy();
    const snapshot = this.runtime.exportRecoveryState();
    const encoded = JSON.stringify(snapshot);
    if (encoded === this.committed) return;
    try {
      this.store.save(snapshot, this.store.getSequenceNumber());
      this.committed = encoded;
    } catch (err) {
      this.fence(err);
      throw err;
    }
  }
  disconnect(playerId, timestamp, sessionIdentity, externalWildernessConsequence = false) {
    this.assertHealthy();
    this.runtime.handlePlayerDisconnect(playerId, timestamp, sessionIdentity, externalWildernessConsequence);
    this.persist();
  }
  reconnect(playerId, isCurrentSession, actions) {
    this.assertHealthy();
    if (!isCurrentSession()) return;
    this.runtime.handlePlayerReconnect(playerId);
    if (actions?.isQualified !== true) return;
    try {
      const restoration = this.runtime.getPendingPlazaRestoration(playerId);
      if (restoration && actions.restorePlaza && isCurrentSession()) {
        const receipt = actions.restorePlaza(restoration, isCurrentSession);
        if (receipt) {
          if (!isCurrentSession() || receipt.verified !== true || receipt.restorationId !== restoration.restorationId) {
            throw new Error("Unverified or stale plaza recovery receipt");
          }
          if (!this.runtime.acknowledgePlazaRestoration(playerId, restoration.restorationId, restoration.sessionIdentity)) {
            throw new Error("Plaza recovery identity changed");
          }
          this.persist();
        }
      }
      const accountId = this.runtime.resolveAccountId(playerId);
      const evidence = this.runtime.exportRecoveryState().combatLogEvidences.find((e) => e.victimAccountId === accountId);
      if (evidence && actions.completeCombatLog && isCurrentSession()) {
        const receipt = actions.completeCombatLog(evidence, isCurrentSession);
        if (receipt) {
          if (!isCurrentSession() || receipt.verified !== true || receipt.settlementId !== evidence.settlementId || receipt.grave !== true && receipt.settlement !== true) throw new Error("Unverified or stale combat-log receipt");
          const result = this.runtime.acknowledgeCombatLogConsequence(playerId, evidence.settlementId, receipt);
          if (!result.acknowledged) throw new Error("Combat-log identity changed");
          this.persist();
        }
      }
    } catch (err) {
      this.fence(err);
      throw err;
    }
  }
};

// server-addons/economy/src/gameplay/combat_integration.ts
var EQUIPMENT_SLOT_MAPPING = Object.freeze([
  { index: 0, slot: EquipmentSlot3.Head ?? "Head" },
  { index: 1, slot: EquipmentSlot3.Chest ?? "Chest" },
  { index: 2, slot: EquipmentSlot3.Legs ?? "Legs" },
  { index: 3, slot: EquipmentSlot3.Feet ?? "Feet" },
  { index: 4, slot: EquipmentSlot3.Offhand ?? "Offhand" },
  { index: 5, slot: EquipmentSlot3.Mainhand ?? "Mainhand" }
]);
var UNCOMMISSIONED_ZONE_CONFIG = Object.freeze({
  dimension: "uncommissioned:none",
  plazaSafeBounds: Object.freeze({
    min: Object.freeze({ x: 0, y: -999, z: 0 }),
    max: Object.freeze({ x: -1, y: -999, z: -1 })
  }),
  arenaBounds: Object.freeze({
    min: Object.freeze({ x: 0, y: -999, z: 0 }),
    max: Object.freeze({ x: -1, y: -999, z: -1 })
  }),
  safePlazaSpawn: Object.freeze({ x: 0, y: -999, z: 0 }),
  arenaSpectatorSpawn: Object.freeze({ x: 0, y: -999, z: 0 }),
  combatTagDurationMs: 1e4,
  ggDurationMs: 6e3,
  maxMatchDurationMs: 3e5
});
function validateCommissionedZone(config) {
  const point = (p) => p && [p.x, p.y, p.z].every(Number.isFinite);
  const box = (b) => b && point(b.min) && point(b.max) && ["x", "y", "z"].every((k) => b.min[k] < b.max[k]);
  const inside = (p, b) => point(p) && ["x", "y", "z"].every((k) => p[k] >= b.min[k] && p[k] <= b.max[k]);
  if (!config || typeof config.dimension !== "string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(config.dimension) || !box(config.plazaSafeBounds) || !box(config.arenaBounds) || !inside(config.safePlazaSpawn, config.plazaSafeBounds) || !inside(config.arenaSpectatorSpawn, config.plazaSafeBounds)) throw new Error("Invalid commissioned arena geometry");
  if (["x", "y", "z"].every((k) => {
    const axis = k;
    return config.plazaSafeBounds.min[axis] <= config.arenaBounds.max[axis] && config.arenaBounds.min[axis] <= config.plazaSafeBounds.max[axis];
  })) throw new Error("Arena and plaza overlap");
  if (config.arenaFloorSections !== void 0) {
    if (!Array.isArray(config.arenaFloorSections) || config.arenaFloorSections.length < 1 || config.arenaFloorSections.length > 64 || config.arenaFloorSections.some((section) => !box(section) || !inside(section.min, config.arenaBounds) || !inside(section.max, config.arenaBounds))) throw new Error("Invalid arena floor footprint");
  }
  if (config.arenaPublicBounds !== void 0 && (!box(config.arenaPublicBounds) || !inside(config.arenaBounds.min, config.arenaPublicBounds) || !inside(config.arenaBounds.max, config.arenaPublicBounds) || !inside(config.safePlazaSpawn, config.arenaPublicBounds))) throw Error("Arena public protection must contain the pit and entrance");
  if (config.arenaTeamSpawns !== void 0) {
    const starts = config.arenaTeamSpawns;
    if (!Array.isArray(starts.team_a) || !Array.isArray(starts.team_b) || starts.team_a.length !== 2 || starts.team_b.length !== 2) throw new Error("Both arena teams require two verified starting positions");
    const points = [...starts.team_a, ...starts.team_b];
    if (new Set(points.map((p) => JSON.stringify(p))).size !== 4 || points.some((p) => !inside(p, config.arenaBounds) || config.arenaFloorSections && !config.arenaFloorSections.some((section) => inside(p, section)))) throw new Error("Fighter starts must be distinct and inside the fighting floor");
  }
  if (config.arenaCheckpoint !== void 0 && (!point(config.arenaCheckpoint) || ![config.arenaCheckpoint.x, config.arenaCheckpoint.y, config.arenaCheckpoint.z].every(Number.isSafeInteger) || Math.hypot(config.arenaCheckpoint.x + 0.5 - config.safePlazaSpawn.x, config.arenaCheckpoint.y - config.safePlazaSpawn.y, config.arenaCheckpoint.z + 0.5 - config.safePlazaSpawn.z) > 6 || inside({ ...config.arenaCheckpoint, x: config.arenaCheckpoint.x + 0.5, y: config.arenaCheckpoint.y + 1, z: config.arenaCheckpoint.z + 0.5 }, config.arenaBounds))) throw Error("Checkpoint must be a whole block near the entrance, outside the fighting pit");
  return freezeZone(config);
}
function loadCommissionedZoneConfig() {
  if (typeof world9.getDynamicProperty !== "function") return void 0;
  const raw = world9.getDynamicProperty("bedrock_econ:combat_zone");
  if (raw === void 0) return void 0;
  if (typeof raw !== "string") {
    console.warn("[Arena commissioning] Invalid stored geometry type; arena remains disabled");
    return void 0;
  }
  try {
    return validateCommissionedZone(JSON.parse(raw));
  } catch (error) {
    console.warn(`[Arena commissioning] Stored geometry rejected: ${String(error)}`);
    return void 0;
  }
}
var combatRuntimeInstance;
var trackerManagerInstance;
var bountyEngineInstance;
var subscriptionsActive = false;
var activePlatform;
var activeDependencies;
var sourceDependencies;
var inPreHurtRestrictedPhase = false;
var lifecycle;
var installationFailure;
var installationGeneration = 0;
var sessionCounter = 0;
var sessions = /* @__PURE__ */ new Map();
var subscriptionCleanup = [];
function findBedrockPlayer(playerId, customResolver) {
  if (customResolver) {
    const custom = customResolver(playerId);
    if (custom) return custom;
  }
  try {
    for (const p of world9.getAllPlayers()) {
      if (p.id === playerId || activePlatform && activePlatform.account(p) === playerId) return p;
    }
  } catch {
  }
  return void 0;
}
function evaluateCombatReadiness(platform, dependencies) {
  try {
    return evaluateReadiness(platform, dependencies);
  } catch (err) {
    return {
      operational: false,
      bankCommissioned: false,
      bankHealthy: false,
      bankMaintenance: true,
      bankFrozen: true,
      zoneCommissioned: false,
      nativeCustodyQualified: false,
      financialQualified: false,
      blockers: [`READINESS_CHECK_FAILED: ${String(err)}`]
    };
  }
}
function evaluateReadiness(platform, dependencies) {
  const blockers = [];
  let bankCommissioned = false;
  if (platform) {
    const comm = platform.engine?.getBankCommission();
    bankCommissioned = comm?.commissioned === true;
  }
  if (!bankCommissioned) {
    blockers.push("BANK_NOT_COMMISSIONED");
  }
  let bankHealthy = false;
  let bankFrozen = false;
  if (platform) {
    const diag = platform.engine?.getDiagnostics();
    const discrepancy = diag?.discrepancyCoins;
    const invHolds = diag?.invariantHolds === true;
    const isHealthy = diag?.healthy === true;
    const quarantineCount = diag?.quarantineCount;
    const pendingQuarantine = diag?.pendingQuarantineCount;
    bankHealthy = isHealthy && invHolds && discrepancy === 0 && Number.isSafeInteger(quarantineCount) && Number.isSafeInteger(pendingQuarantine);
    bankFrozen = !invHolds || quarantineCount !== 0 || pendingQuarantine !== 0;
  }
  if (!bankHealthy) {
    blockers.push("BANK_UNHEALTHY_OR_INVARIANT_VIOLATION");
  }
  if (bankFrozen) {
    blockers.push("BANK_FROZEN_OR_QUARANTINED");
  }
  let bankMaintenance = true;
  if (platform) {
    bankMaintenance = platform.bank?.isMaintenance() !== false;
  }
  if (bankMaintenance) {
    blockers.push("BANK_IN_MAINTENANCE");
  }
  let zoneCommissioned = false;
  if (dependencies?.zoneConfig) {
    const z = dependencies.zoneConfig;
    const finite = (p) => !!p && [p.x, p.y, p.z].every(Number.isFinite);
    const bounds = (b) => !!b && finite(b.min) && finite(b.max) && b.min.x < b.max.x && b.min.y < b.max.y && b.min.z < b.max.z;
    const inside = (p, b) => finite(p) && p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
    const timing = (n, limit) => n === void 0 || Number.isSafeInteger(n) && n > 0 && n <= limit;
    const validBounds = bounds(z.plazaSafeBounds) && bounds(z.arenaBounds);
    const overlap = validBounds && ["x", "y", "z"].every((axis) => {
      const k = axis;
      return z.plazaSafeBounds.min[k] <= z.arenaBounds.max[k] && z.arenaBounds.min[k] <= z.plazaSafeBounds.max[k];
    });
    let detailedGeometryValid = false;
    try {
      validateCommissionedZone(z);
      detailedGeometryValid = true;
    } catch {
    }
    zoneCommissioned = detailedGeometryValid && validBounds && !overlap && typeof z.dimension === "string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(z.dimension) && inside(z.safePlazaSpawn, z.plazaSafeBounds) && inside(z.arenaSpectatorSpawn, z.plazaSafeBounds) && timing(z.combatTagDurationMs, 1e4) && timing(z.ggDurationMs, 6e3) && timing(z.maxMatchDurationMs, 3e5);
  }
  if (!zoneCommissioned) {
    blockers.push("ZONE_NOT_COMMISSIONED: default world coordinates disabled; validated zone bounds required");
  }
  let nativeCustodyQualified = false;
  if (dependencies?.nativeCustodyPort) {
    nativeCustodyQualified = dependencies.nativeCustodyPort.isQualified === true;
  }
  if (!nativeCustodyQualified) {
    blockers.push("NATIVE_CUSTODY_NOT_QUALIFIED: whole-equipment preservation (broken items, swaps, offhand/mainhand) pending BDS qualification");
  }
  let financialQualified = false;
  if (dependencies?.financialPort) {
    financialQualified = dependencies.financialPort.isQualified === true;
  }
  if (!financialQualified) {
    blockers.push("FINANCIAL_GATEWAY_NOT_QUALIFIED: authoritative financial root transactions and ledger qualification pending");
  }
  const before = world9.beforeEvents;
  const after = world9.afterEvents;
  if (![before?.entityHurt, after?.entityHurt, after?.entityDie, after?.playerLeave, after?.playerSpawn].every((signal) => typeof signal?.subscribe === "function" && typeof signal?.unsubscribe === "function") || typeof system8.run !== "function" || typeof system8.runInterval !== "function") blockers.push("COMBAT_EVENT_CAPABILITY_MISSING");
  if (installationFailure || lifecycle?.failure) blockers.push(`COMBAT_RECOVERY_OR_INSTALLATION_FENCED: ${installationFailure ?? lifecycle?.failure}`);
  const operational = blockers.length === 0;
  return {
    operational,
    bankCommissioned,
    bankHealthy,
    bankMaintenance,
    bankFrozen,
    zoneCommissioned,
    nativeCustodyQualified,
    financialQualified,
    blockers
  };
}
function isCombatSubsystemOperational() {
  const readiness = evaluateCombatReadiness(activePlatform, activeDependencies);
  return subscriptionsActive && lifecycle?.healthy === true && readiness.operational;
}
function createBedrockCombatEnvironmentPort(playerResolver) {
  const getPlayer = (playerId) => {
    return findBedrockPlayer(playerId, playerResolver);
  };
  return {
    isSafeArenaSpawn(location, dimension) {
      try {
        const dim = world9.getDimension(dimension), p = { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) };
        return dim.getBlock(p)?.isAir === true && dim.getBlock({ ...p, y: p.y + 1 })?.isAir === true && dim.getBlock({ ...p, y: p.y - 1 })?.isSolid === true;
      } catch {
        return false;
      }
    },
    getPlayerPosition(playerId) {
      const p = getPlayer(playerId);
      return p?.isValid ? { location: { ...p.location }, dimension: p.dimension.id } : void 0;
    },
    teleportPlayer(playerId, location, dimensionName) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] teleportPlayer rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (!p || !p.isValid) throw new Error(`Player ${playerId} unavailable for teleport`);
      if (p && p.isValid) {
        try {
          const dim = dimensionName ? world9.getDimension(dimensionName) : p.dimension;
          p.teleport(location, { dimension: dim });
        } catch (err) {
          console.warn(`[CombatRuntime:Port] Teleport failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },
    restoreHealthAndSaturation(playerId, health2 = 20, saturation = 20) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] restoreHealthAndSaturation rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        throw new Error(`[CombatRuntime:Port] restoreHealthAndSaturation failed: Player ${playerId} not found or invalid`);
      }
      const healthComp = p.getComponent("minecraft:health");
      if (!healthComp || typeof healthComp.setCurrentValue !== "function") {
        throw new Error(`[CombatRuntime:Port] Health component unavailable for player ${playerId}`);
      }
      const maxHp = typeof healthComp.effectiveMax === "number" ? healthComp.effectiveMax : 20;
      const clampedHp = Math.max(0, Math.min(maxHp, health2));
      const healthOk = healthComp.setCurrentValue(clampedHp);
      if (healthOk === false) {
        throw new Error(`[CombatRuntime:Port] Health setCurrentValue returned false for player ${playerId}`);
      }
      try {
        const hungerComp = p.getComponent("minecraft:player.hunger") ?? p.getComponent("minecraft:hunger");
        if (hungerComp && typeof hungerComp.setCurrentValue === "function") {
          const maxHunger = typeof hungerComp.effectiveMax === "number" ? hungerComp.effectiveMax : 20;
          const clampedHunger = Math.max(0, Math.min(maxHunger, saturation));
          hungerComp.setCurrentValue(clampedHunger);
        }
        const satComp = p.getComponent("minecraft:player.saturation") ?? p.getComponent("minecraft:saturation");
        if (satComp && typeof satComp.setCurrentValue === "function") {
          const maxSat = typeof satComp.effectiveMax === "number" ? satComp.effectiveMax : 20;
          const clampedSat = Math.max(0, Math.min(maxSat, saturation));
          satComp.setCurrentValue(clampedSat);
        }
      } catch (err) {
        console.warn(`[CombatRuntime:Port] Saturation/hunger setter warning for ${playerId}: ${String(err)}`);
      }
    },
    applyEffect(playerId, effect, durationTicks, amplifier) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] applyEffect rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          combatEffectsFor(p).apply(effect, durationTicks, amplifier);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] ApplyEffect failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },
    removeEffect(playerId, effect) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] removeEffect rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          combatEffectsFor(p).suppress(effect);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] RemoveEffect failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },
    setOnFire(playerId, durationSeconds) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] setOnFire rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          p.setOnFire(durationSeconds);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] SetOnFire failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },
    applyKnockback(targetId, sourceLocation, blocks) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] applyKnockback rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(targetId);
      if (p && p.isValid) {
        try {
          const dx = p.location.x - sourceLocation.x;
          const dz = p.location.z - sourceLocation.z;
          const mag = Math.sqrt(dx * dx + dz * dz) || 1;
          p.applyKnockback({ x: dx / mag * blocks, z: dz / mag * blocks }, 0.4);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] ApplyKnockback failed for ${targetId}: ${String(err)}`);
          throw err;
        }
      }
    },
    broadcastMessage(message) {
      try {
        world9.sendMessage(message);
      } catch (err) {
        console.warn(`[CombatRuntime:Port] BroadcastMessage failed: ${String(err)}`);
      }
    },
    sendMessage(playerId, message) {
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          p.sendMessage(message);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] SendMessage failed for ${playerId}: ${String(err)}`);
        }
      }
    },
    playSound(playerId, sound) {
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          p.playSound(sound);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] PlaySound failed for ${playerId}: ${String(err)}`);
        }
      }
    },
    getPlayerHealth(playerId) {
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        return void 0;
      }
      try {
        const comp = p.getComponent("minecraft:health");
        if (comp && typeof comp.currentValue === "number") {
          const effectiveMax = typeof comp.effectiveMax === "number" ? comp.effectiveMax : 20;
          return {
            currentValue: Math.max(0, Math.min(effectiveMax, comp.currentValue)),
            effectiveMax
          };
        }
      } catch {
        return void 0;
      }
      return void 0;
    },
    getArmorDurability(playerId) {
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        return void 0;
      }
      try {
        const equippable = p.getComponent("minecraft:equippable");
        if (!equippable) {
          return void 0;
        }
        const pieces = [];
        for (const mapping of EQUIPMENT_SLOT_MAPPING) {
          const item2 = equippable.getEquipment(mapping.slot);
          if (item2) {
            const dur = item2.getComponent("minecraft:durability");
            pieces.push({
              slot: mapping.index,
              typeId: item2.typeId,
              damage: dur?.damage ?? 0
            });
          }
        }
        return { playerId, timestamp: Date.now(), pieces };
      } catch {
        return void 0;
      }
    },
    setArmorDurability(playerId, snapshot) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] setArmorDurability rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      if (!isValidArmorSnapshot(snapshot, playerId)) throw new Error("Invalid equipment restoration preimage");
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        throw new Error(`[CombatRuntime:Port] setArmorDurability failed: Player ${playerId} not found or invalid`);
      }
      const equippable = p.getComponent("minecraft:equippable");
      if (!equippable) {
        throw new Error(`[CombatRuntime:Port] EntityEquippableComponent unavailable for player ${playerId}`);
      }
      const slotLookup = {};
      for (const mapping of EQUIPMENT_SLOT_MAPPING) {
        slotLookup[mapping.index] = mapping.slot;
      }
      for (const piece of snapshot.pieces) {
        const sdkSlot = slotLookup[piece.slot];
        if (!sdkSlot) {
          throw new Error(`[CombatRuntime:Port] Unsupported equipment slot index: ${piece.slot}`);
        }
        const currentItem = equippable.getEquipment(sdkSlot);
        if (!currentItem) {
          throw new Error(
            `[CombatRuntime:Port] Missing equipment in slot ${sdkSlot} (expected ${piece.typeId}) - broken item restoration unsupported`
          );
        }
        if (currentItem.typeId !== piece.typeId) {
          throw new Error(
            `[CombatRuntime:Port] Equipment identity mismatch in slot ${sdkSlot}: found ${currentItem.typeId}, expected ${piece.typeId}`
          );
        }
        const dur = currentItem.getComponent("minecraft:durability");
        if (dur) {
          dur.damage = piece.damage;
        }
        const setOk = equippable.setEquipment(sdkSlot, currentItem);
        if (setOk === false) {
          throw new Error(`[CombatRuntime:Port] setEquipment returned false for slot ${sdkSlot} on player ${playerId}`);
        }
        const readback = equippable.getEquipment(sdkSlot);
        if (!readback) {
          throw new Error(`[CombatRuntime:Port] Equipment readback failed: slot ${sdkSlot} is empty after writeback`);
        }
        if (readback.typeId !== piece.typeId) {
          throw new Error(
            `[CombatRuntime:Port] Equipment readback identity mismatch in slot ${sdkSlot}: expected ${piece.typeId}, got ${readback.typeId}`
          );
        }
        if (dur) {
          const readbackDur = readback.getComponent("minecraft:durability");
          if (!readbackDur || readbackDur.damage !== piece.damage) {
            throw new Error(
              `[CombatRuntime:Port] Equipment readback durability mismatch in slot ${sdkSlot}: expected damage ${piece.damage}, got ${readbackDur?.damage}`
            );
          }
        }
      }
    },
    isArenaCustodyQualified(_playerId) {
      return false;
    }
  };
}
function getCombatRuntime() {
  if (!combatRuntimeInstance) {
    const zoneConfig = activeDependencies?.zoneConfig;
    const bankState = activePlatform?.bank?.getState?.();
    const getCommissionedBank = () => {
      const bank = activePlatform?.engine.getBankCommission();
      return bank?.commissioned ? { dimension: bank.dimension, bounds: bank.bounds } : void 0;
    };
    const config = zoneConfig ? Object.freeze({
      dimension: zoneConfig.dimension ?? bankState?.dimension ?? "minecraft:overworld",
      plazaSafeBounds: zoneConfig.plazaSafeBounds,
      arenaBounds: zoneConfig.arenaBounds,
      arenaPublicBounds: zoneConfig.arenaPublicBounds,
      arenaFloorSections: zoneConfig.arenaFloorSections,
      arenaTeamSpawns: zoneConfig.arenaTeamSpawns,
      safePlazaSpawn: zoneConfig.safePlazaSpawn,
      arenaSpectatorSpawn: zoneConfig.arenaSpectatorSpawn,
      combatTagDurationMs: zoneConfig.combatTagDurationMs ?? 1e4,
      ggDurationMs: zoneConfig.ggDurationMs ?? 6e3,
      maxMatchDurationMs: zoneConfig.maxMatchDurationMs ?? 3e5,
      getCommissionedBank,
      allowEquipmentWear: true,
      arenaNativeDeaths: true,
      isBountyCombatAllowed: (targetId, attackerId) => isBountyCombatAllowed(targetId, attackerId),
      resolveAccountId: (entityId) => {
        const player = findBedrockPlayer(entityId, activeDependencies?.playerResolver);
        if (player && activePlatform) {
          try {
            return activePlatform.account(player);
          } catch {
          }
        }
        return entityId;
      },
      resolveEntityId: (accountId) => {
        const player = findBedrockPlayer(accountId, activeDependencies?.playerResolver);
        return player ? player.id : accountId;
      }
    }) : Object.freeze({
      ...UNCOMMISSIONED_ZONE_CONFIG,
      dimension: bankState?.dimension ?? UNCOMMISSIONED_ZONE_CONFIG.dimension,
      getCommissionedBank,
      allowEquipmentWear: true,
      arenaNativeDeaths: true,
      isBountyCombatAllowed: (targetId, attackerId) => isBountyCombatAllowed(targetId, attackerId),
      resolveAccountId: (entityId) => {
        const player = findBedrockPlayer(entityId, activeDependencies?.playerResolver);
        if (player && activePlatform) {
          try {
            return activePlatform.account(player);
          } catch {
          }
        }
        return entityId;
      },
      resolveEntityId: (accountId) => {
        const player = findBedrockPlayer(accountId, activeDependencies?.playerResolver);
        return player ? player.id : accountId;
      }
    });
    const envPort = activeDependencies?.combatEnvPort ?? createBedrockCombatEnvironmentPort(activeDependencies?.playerResolver);
    const bound = /* @__PURE__ */ Object.create(null);
    for (const method of [
      "teleportPlayer",
      "restoreHealthAndSaturation",
      "applyEffect",
      "removeEffect",
      "setOnFire",
      "applyKnockback",
      "broadcastMessage",
      "sendMessage",
      "playSound",
      "getPlayerHealth",
      "setPlayerHealth",
      "getArmorDurability",
      "setArmorDurability",
      "isArenaCustodyQualified",
      "getPlayerPosition",
      "isSafeArenaSpawn"
    ]) {
      const fn = envPort[method];
      if (typeof fn === "function") Object.defineProperty(bound, method, {
        value: (...args) => Reflect.apply(fn, envPort, args),
        enumerable: true
      });
    }
    bound.getSessionIdentity = (id) => sessions.get(id)?.token;
    combatRuntimeInstance = new CombatRuntime(config, bound);
  }
  return combatRuntimeInstance;
}
function createArenaCheckpoint(zone, resolver) {
  if (!zone?.arenaCheckpoint || !zone.dimension) return void 0;
  try {
    const block = world9.getDimension(zone.dimension).getBlock(zone.arenaCheckpoint);
    if (!block || !block.isSolid && block.typeId !== "minecraft:bed") throw Error("Entrance checkpoint is unloaded or missing");
    const interact = world9.beforeEvents.playerInteractWithBlock, events = system8.afterEvents.scriptEventReceive;
    let sequence = 0;
    const boot = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    const checkpoint = new ArenaCheckpoint({
      subscribeTap(callback) {
        const cleanup = [];
        const add = (signal, handler) => {
          cleanup.push(() => signal.unsubscribe(handler));
          signal.subscribe(handler);
        };
        try {
          add(interact, (event) => callback(event));
          add(world9.beforeEvents.playerBreakBlock, (event) => callback(event));
          add(world9.afterEvents.entityHitBlock, (event) => {
            if (event.damagingEntity?.typeId === "minecraft:player") callback({ player: event.damagingEntity, block: event.hitBlock, cancel: false });
          });
        } catch (error) {
          for (const dispose of cleanup) try {
            dispose();
          } catch {
          }
          throw error;
        }
        return () => {
          for (const dispose of cleanup) dispose();
        };
      },
      subscribeAck(callback) {
        const handler = (event) => {
          if (event.id !== "economy:arena_respawn_ack") return;
          try {
            callback(JSON.parse(event.message), event.sourceType === "Server" && !event.sourceEntity && !event.sourceBlock);
          } catch {
          }
        };
        events.subscribe(handler);
        return () => events.unsubscribe(handler);
      },
      send(packet) {
        world9.getDimension(zone.dimension).runCommand("scriptevent economy:arena_respawn " + JSON.stringify(packet));
      },
      schedule: (callback, ticks) => system8.runTimeout(callback, ticks),
      clear: (handle) => system8.clearRun(handle),
      defer: (callback) => {
        system8.run(callback);
      },
      nonce: () => `${boot}_${++sequence}`,
      finishAcknowledged(matchId, playerId) {
        const finance = financialServices();
        if (!finance) throw Error("Arena cleanup service unavailable");
        for (const record of finance.combat.pendingArenaSpawnCleanup().filter((record2) => record2.matchId === matchId)) {
          const bound = world9.getDynamicProperty(`bedrock_econ:account_binding:${record.accountId}`);
          const player = findBedrockPlayer(record.accountId, resolver);
          if (bound === playerId || player?.id === playerId) finance.combat.acknowledgeArenaSpawnCleanup(matchId, record.accountId, Date.now());
        }
      },
      showCountdown(player, seconds) {
        const native = findBedrockPlayer(player.id, resolver);
        if (!native || !native.isValid) throw Error("Arena fighter disconnected");
        native.onScreenDisplay.setTitle(seconds ? `Fight in ${seconds}` : "Fight!", {
          subtitle: seconds ? "Stay in the fighting pit. Combat is protected until the countdown ends." : "Only your registered opponents can fight you.",
          fadeInDuration: 0,
          stayDuration: 25,
          fadeOutDuration: 0
        });
      }
    }, zone.dimension, zone.arenaCheckpoint, zone.safePlazaSpawn);
    subscriptionCleanup.push(() => checkpoint.dispose());
    return checkpoint;
  } catch (error) {
    console.warn(`[Colosseum] Entrance checkpoint unavailable: ${String(error)}`);
    return void 0;
  }
}
function resetCombatSubsystemForTesting() {
  installationGeneration++;
  for (const dispose of subscriptionCleanup.splice(0)) {
    try {
      dispose();
    } catch {
    }
  }
  sessions.clear();
  lifecycle = void 0;
  installationFailure = void 0;
  combatRuntimeInstance = void 0;
  trackerManagerInstance = void 0;
  bountyEngineInstance = void 0;
  subscriptionsActive = false;
  activePlatform = void 0;
  activeDependencies = void 0;
  sourceDependencies = void 0;
  inPreHurtRestrictedPhase = false;
  try {
    setFinancialCombatPort(void 0, () => "WILDERNESS");
  } catch {
  }
}
function installCombatAndBountySubsystem(platform, dependencies) {
  if (subscriptionsActive) {
    if (platform && platform !== activePlatform || dependencies && dependencies !== sourceDependencies) {
      installationFailure = "Active combat installation cannot be reconfigured";
    }
    const readiness2 = evaluateCombatReadiness(activePlatform, activeDependencies);
    return { operational: isCombatSubsystemOperational(), readiness: readiness2, subscriptionsInstalled: true };
  }
  activePlatform = platform;
  sourceDependencies = dependencies;
  const zoneConfig = dependencies?.zoneConfig ?? loadCommissionedZoneConfig();
  activeDependencies = dependencies || zoneConfig ? {
    ...dependencies,
    zoneConfig: zoneConfig ? freezeZone(zoneConfig) : void 0
  } : void 0;
  combatRuntimeInstance = void 0;
  const runtime = getCombatRuntime();
  const checkpoint = activeDependencies?.arenaCheckpointService ?? createArenaCheckpoint(activeDependencies?.zoneConfig, activeDependencies?.playerResolver);
  const arenaPort = {
    canFight: (attacker, target) => runtime.canArenaPlayersFight(attacker, target),
    allowPotionDamage: (target) => runtime.isLiveArenaFighter(target),
    get qualified() {
      if (!isCombatSubsystemOperational()) return false;
      const report = evaluateCombatReadiness(activePlatform, activeDependencies);
      if (!report.operational || !report.zoneCommissioned || !report.nativeCustodyQualified || !report.financialQualified) {
        return false;
      }
      return true;
    },
    eligible(accountId) {
      if (!this.qualified || !checkpoint) return false;
      const player = findBedrockPlayer(accountId, activeDependencies?.playerResolver);
      if (!player || !player.isValid) return false;
      const platform2 = activePlatform;
      if (!platform2 || platform2.bank?.isMaintenance() !== false) return false;
      const rt = getCombatRuntime();
      const entityId = player.id;
      rt.bindPlayerIdentity(entityId, accountId);
      const preflight = rt.validateArenaEquipment(entityId);
      if (!preflight.qualified) return false;
      return true;
    },
    async admit(match) {
      const rt = getCombatRuntime();
      rt.registerMatch(match);
      const now2 = Date.now();
      try {
        if (!checkpoint) throw Error("Ask an operator to register the arena entrance checkpoint");
        const players = [];
        for (const p of match.participants) {
          const player = findBedrockPlayer(p.playerId, activeDependencies?.playerResolver);
          if (!player || !player.isValid) throw Error("Arena participant is unavailable");
          rt.bindPlayerIdentity(player.id, p.playerId);
          players.push(player);
        }
        const valid2 = () => isCombatSubsystemOperational() && players.every((player, index2) => player.isValid && findBedrockPlayer(player.id, activeDependencies?.playerResolver) === player && financialServices()?.combat.isCurrentArenaReservation(match.participants[index2].playerId, match.matchId) === true);
        await checkpoint.prepare(match.matchId, players, valid2);
        if (!valid2()) throw Error("Arena readiness changed before staging");
        rt.startStagingMatch(match.matchId, Date.now());
        financialServices().combat.activateArenaAdmission(match.matchId, Date.now());
        await checkpoint.activate(match.matchId, players, valid2);
        await checkpoint.countdown(players, () => valid2() && rt.getMatch(match.matchId)?.state === "STAGING");
        if (!valid2()) throw Error("Arena readiness changed before combat");
        rt.enforceArenaBoundaries();
        rt.startCombatMatch(match.matchId, Date.now());
        try {
          checkpoint.announceFight(players);
        } catch (error) {
          console.warn(`[Colosseum] Fight announcement unavailable: ${String(error)}`);
        }
      } catch (err) {
        const phase = rt.getMatch(match.matchId)?.state;
        if (phase === "QUEUED" || phase === "STAGING" || phase === "CANCELLED") {
          const failedAt = Date.now();
          const cancelled = phase === "CANCELLED" ? rt.getMatch(match.matchId) : rt.cancelStagingMatch(match.matchId, `Staging failed: ${String(err)}`, failedAt);
          const finance2 = financialServices();
          if (!finance2) throw new Error("Staging failed; financial cancellation remains held for recovery");
          finance2.combat.settleArena(cancelled, failedAt);
          checkpoint?.finish(match.matchId, match.participants.map((p) => findBedrockPlayer(p.playerId, activeDependencies?.playerResolver)?.id ?? String(world9.getDynamicProperty(`bedrock_econ:account_binding:${p.playerId}`) ?? p.playerId)));
        }
        throw err;
      }
    }
  };
  setFinancialCombatPort(
    arenaPort,
    (player) => runtime.classifyZone(player.location, player.dimension?.id ?? "minecraft:overworld")
  );
  lifecycle = new CombatLifecycle(runtime, activeDependencies?.recoveryStorage ?? new WorldStoragePort());
  let readiness = evaluateCombatReadiness(activePlatform, activeDependencies);
  if (!readiness.operational) return { operational: false, readiness, subscriptionsInstalled: false };
  const generation = ++installationGeneration;
  const current = () => generation === installationGeneration;
  const envPlayer = (id) => findBedrockPlayer(id, activeDependencies?.playerResolver);
  const registerSession = (player) => {
    const session = { player, token: `session_${Date.now()}_${++sessionCounter}` };
    sessions.set(player.id, session);
    if (activePlatform) {
      try {
        const accountId = activePlatform.account(player);
        if (accountId) runtime.bindPlayerIdentity(player.id, accountId);
      } catch {
      }
    }
    return session;
  };
  const fail2 = (err) => {
    installationFailure = String(err);
    console.warn(`[ECONOMY_COMBAT] Fenced: ${installationFailure}`);
  };
  const meleeEvidence = new MeleeEvidence();
  const pendingPhoenix = new PhoenixInterceptions(() => financialServices()?.phoenix);
  const scheduleFlush = () => {
    system8.run(() => {
      if (!current() || !isCombatSubsystemOperational()) return;
      try {
        pendingPhoenix.flush(Date.now());
        lifecycle.persist();
        runtime.processDeferredMutations();
      } catch (err) {
        fail2(err);
      }
    });
  };
  const subscribe = (signal, callback) => {
    const guarded = (event) => {
      if (current()) callback(event);
    };
    subscriptionCleanup.push(() => signal.unsubscribe(guarded));
    signal.subscribe(guarded);
  };
  try {
    for (const player of world9.getAllPlayers()) registerSession(player);
    const before = world9.beforeEvents;
    const after = world9.afterEvents;
    subscribe(before.entityHurt, (event) => {
      if (event.hurtEntity?.typeId !== "minecraft:player") return;
      const id = event.hurtEntity.id;
      if (!isCombatSubsystemOperational()) {
        if (runtime.getPlayerActiveMatch(id)) event.cancel = true;
        return;
      }
      try {
        if (!Number.isSafeInteger(system8.currentTick) || system8.currentTick < 0) throw new Error("Invalid native resolution tick");
        const health2 = runtime.getEnvironmentPort()?.getPlayerHealth(id);
        if (!health2) throw new Error("Native post-damage health observation unavailable");
        if (pendingPhoenix.pending(id)) {
          event.cancel = true;
          return;
        }
        const finance2 = financialServices(), account = activePlatform?.account(event.hurtEntity);
        if (finance2 && account) runtime.setStreakState(id, finance2.combat.profile(account).streak);
        const preHurt = {
          hurtEntityId: id,
          damage: event.damage,
          healthPhase: "POST_DAMAGE",
          observedHealthAfterDamage: health2.currentValue,
          absorptionUnresolved: !!event.hurtEntity.getEffect?.("absorption"),
          phoenixAuthorized: !!finance2 && !!account && finance2.phoenix.authorized(account),
          heldTotem: [EquipmentSlot3.Mainhand, EquipmentSlot3.Offhand].some((slot) => event.hurtEntity.getComponent("minecraft:equippable")?.getEquipment(slot)?.typeId === "minecraft:totem_of_undying"),
          damageSource: {
            cause: event.damageSource?.cause,
            damagingEntityId: resolveAttackingPlayer(event.damageSource)?.id ?? event.damageSource?.damagingEntity?.id,
            isProjectile: !!event.damageSource?.damagingProjectile || event.damageSource?.isProjectile
          },
          hurtLocation: event.hurtEntity.location,
          hurtDimension: event.hurtEntity.dimension?.id,
          cancel: false,
          resolutionTick: system8.currentTick
        };
        inPreHurtRestrictedPhase = true;
        let result;
        try {
          result = runtime.handleEntityHurtBefore(preHurt);
        } finally {
          inPreHurtRestrictedPhase = false;
        }
        if (result.cancelled) event.cancel = true;
        const source = event.damageSource, attacker = source?.damagingEntity;
        if (!event.cancel && result.action.startsWith("WILDERNESS_") && source?.cause === "entityAttack" && !source.damagingProjectile && attacker?.typeId === "minecraft:player") {
          meleeEvidence.capture(attacker.id, id, event.damage, system8.currentTick, { onGround: attacker.isOnGround, falling: attacker.isFalling, climbing: attacker.isClimbing, inWater: attacker.isInWater, flying: attacker.isFlying, gliding: attacker.isGliding, sprinting: attacker.isSprinting, blindness: !!attacker.getEffect("blindness"), riding: !!attacker.getComponent("minecraft:riding")?.entityRidingOn, velocityY: attacker.getVelocity().y });
        }
        if (result.action === "WILDERNESS_PHOENIX_INTERCEPTED") {
          if (!account) throw Error("Phoenix owner unavailable");
          pendingPhoenix.reserve(id, account);
        }
        scheduleFlush();
      } catch (err) {
        if (runtime.getPlayerActiveMatch(id)) event.cancel = true;
        fail2(err);
      }
    });
    subscribe(after.entityHurt, (event) => {
      const source = event.damageSource, attacker = source?.damagingEntity, target = event.hurtEntity;
      if (source?.cause !== "entityAttack" || source.damagingProjectile || event.damage <= 0 || attacker?.typeId !== "minecraft:player" || target?.typeId !== "minecraft:player" || !isCombatSubsystemOperational()) return;
      if (!attacker.isValid || !target.isValid || attacker.dimension.id !== target.dimension.id || !isBountyCombatAllowed(target.id, attacker.id)) return;
      try {
        const finance2 = financialServices(), account = activePlatform?.account(attacker);
        if (!finance2 || !account) return;
        runtime.setStreakState(attacker.id, finance2.combat.profile(account).streak);
        runtime.handlePlayerMeleeAttack({
          attackerId: attacker.id,
          targetId: target.id,
          attackerLocation: attacker.location,
          targetLocation: target.location,
          dimension: attacker.dimension.id,
          isJumpCrit: meleeEvidence.consume(attacker.id, target.id, event.damage, system8.currentTick)
        }, Date.now());
      } catch (error) {
        fail2(error);
      }
    });
    subscribe(after.playerLeave, (event) => {
      if (!event.playerId || !lifecycle?.healthy) return;
      const session = sessions.get(event.playerId);
      sessions.delete(event.playerId);
      try {
        lifecycle.disconnect(event.playerId, Date.now(), session?.token ?? `left_${event.playerId}_${Date.now()}`, financialServices()?.combatLog?.ownsWilderness === true);
      } catch (err) {
        fail2(err);
      }
    });
    subscribe(after.entityDie, (event) => {
      if (event.deadEntity?.typeId !== "minecraft:player" || !isCombatSubsystemOperational()) return;
      try {
        if (runtime.handleConfirmedArenaDeath(event.deadEntity.id, system8.currentTick, Date.now())) {
          system8.run(() => {
            if (current() && isCombatSubsystemOperational()) try {
              runtime.flushConfirmedArenaDeaths();
              const finance2 = financialServices();
              if (finance2) for (const outcome of runtime.pendingArenaResults()) finance2.combat.saveArenaOutcome(outcome, Date.now());
            } catch (error) {
              fail2(error);
            }
          });
        }
      } catch (error) {
        fail2(error);
      }
    });
    subscribe(after.playerSpawn, (event) => {
      if (!event.initialSpawn || !event.player?.id) return;
      const session = registerSession(event.player);
      system8.run(() => {
        if (!current() || !isCombatSubsystemOperational()) return;
        const guard = () => current() && isCombatSubsystemOperational() && sessions.get(event.player.id) === session && envPlayer(event.player.id) === session.player && session.player.isValid;
        try {
          lifecycle.reconnect(event.player.id, guard, activeDependencies?.recoveryActions);
        } catch (err) {
          fail2(err);
        }
      });
    });
    const boundaryGuard = system8.runInterval(() => {
      if (!current() || !subscriptionsActive) return;
      try {
        runtime.enforceArenaBoundaries();
      } catch (error) {
        fail2(error);
      }
    }, 1);
    subscriptionCleanup.push(() => system8.clearRun(boundaryGuard));
    const interval = system8.runInterval(() => {
      if (!current() || !isCombatSubsystemOperational()) return;
      try {
        const tickRes = runtime.tick(Date.now(), false);
        const finance2 = financialServices();
        if (finance2) for (const outcome of runtime.pendingArenaResults()) finance2.combat.saveArenaOutcome(outcome, tickRes.timestamp);
        const results = new Map(tickRes.settledMatches.map((match) => [match.matchId, match]));
        for (const pending of runtime.pendingArenaResults()) if (runtime.getMatch(pending.matchId)?.state === "SETTLED") results.set(pending.matchId, runtime.getMatch(pending.matchId));
        for (const settled of results.values()) {
          try {
            if (!finance2) throw Error("Arena financial settlement service unavailable");
            finance2.combat.settleArena(settled, tickRes.timestamp);
            runtime.acknowledgeArenaResult(settled.matchId);
            checkpoint?.finish(settled.matchId, settled.participants.map((p) => findBedrockPlayer(p.playerId, activeDependencies?.playerResolver)?.id ?? String(world9.getDynamicProperty(`bedrock_econ:account_binding:${p.playerId}`) ?? p.playerId)));
          } catch (err) {
            console.warn(`[ECONOMY_COMBAT] Settle arena bridge failed: ${String(err)}`);
          }
        }
        const cleanup = financialServices()?.combat.pendingArenaSpawnCleanup() ?? [];
        for (const record of cleanup) {
          const player = findBedrockPlayer(record.accountId, activeDependencies?.playerResolver);
          const entityId = player?.id ?? world9.getDynamicProperty(`bedrock_econ:account_binding:${record.accountId}`);
          if (typeof entityId === "string" && entityId) checkpoint?.finish(record.matchId, [entityId]);
        }
        scheduleFlush();
      } catch (err) {
        fail2(err);
      }
    }, 20);
    subscriptionCleanup.push(() => system8.clearRun(interval));
    subscriptionsActive = true;
  } catch (err) {
    fail2(err);
    installationGeneration++;
    for (const dispose of subscriptionCleanup.splice(0)) {
      try {
        dispose();
      } catch {
      }
    }
    subscriptionsActive = false;
  }
  readiness = evaluateCombatReadiness(activePlatform, activeDependencies);
  const finance = financialServices();
  if (finance) installCombatLogNative(finance, () => activeDependencies?.combatLogPort?.isQualified === true && isCombatSubsystemOperational());
  return { operational: isCombatSubsystemOperational(), readiness, subscriptionsInstalled: subscriptionsActive };
}
function freezeZone(zone) {
  const point = (p) => Object.freeze({ x: p?.x, y: p?.y, z: p?.z });
  const box = (b) => Object.freeze({ min: point(b?.min), max: point(b?.max) });
  return Object.freeze({
    ...zone,
    plazaSafeBounds: box(zone.plazaSafeBounds),
    arenaBounds: box(zone.arenaBounds),
    ...zone.arenaPublicBounds ? { arenaPublicBounds: box(zone.arenaPublicBounds) } : {},
    ...zone.arenaCheckpoint ? { arenaCheckpoint: point(zone.arenaCheckpoint) } : {},
    safePlazaSpawn: point(zone.safePlazaSpawn),
    arenaSpectatorSpawn: point(zone.arenaSpectatorSpawn),
    ...zone.arenaFloorSections ? { arenaFloorSections: Object.freeze(zone.arenaFloorSections.map(box)) } : {},
    ...zone.arenaTeamSpawns ? { arenaTeamSpawns: Object.freeze({ team_a: Object.freeze(zone.arenaTeamSpawns.team_a.map(point)), team_b: Object.freeze(zone.arenaTeamSpawns.team_b.map(point)) }) } : {}
  });
}

// server-addons/economy/tools/bedrock/native_arena_two_versus_two_probe.js
var teamCase = typeof __ARENA_TEAM_CASE__ === "undefined" ? "standard" : __ARENA_TEAM_CASE__;
var wait = (ticks) => new Promise((resolve) => system9.runTimeout(resolve, ticks));
var assert = (value, message) => {
  if (!value) throw Error(message);
};
var health = (player) => player.getComponent("minecraft:health").currentValue;
system9.run(async () => {
  const receipt = {
    probe: "native-installed-arena-2v2-v1",
    status: "FAIL",
    checks: {},
    errors: [],
    physicalCheckpointInputQualified: false,
    scriptedReadiness: true,
    countdownBypassed: true,
    qualificationFixture: true,
    teamCase,
    liveWorldModified: false
  };
  const players = [], ack = /* @__PURE__ */ new Map(), originalNow = Date.now, start = originalNow();
  Date.now = () => Date.parse("2026-10-26T17:00:00Z") + (originalNow() - start);
  const listener = (event) => {
    if (event.id === "economy:arena_respawn_ack" && event.sourceType === "Server" && !event.sourceEntity && !event.sourceBlock) try {
      const data = JSON.parse(event.message);
      ack.set(data.requestId, data);
    } catch {
    }
  };
  system9.afterEvents.scriptEventReceive.subscribe(listener);
  try {
    const dimension = world10.getDimension("minecraft:overworld");
    await world10.tickingAreaManager.createTickingArea("arena2v2", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 110, z: 143 } });
    await wait(3);
    for (let x = 116; x <= 139; x++) for (let z = 116; z <= 126; z++) dimension.getBlock({ x, y: 79, z }).setType("minecraft:stone");
    const ids = ["a", "a2", "b", "b2"];
    for (let i = 0; i < 4; i++) {
      const player = gameTest.spawnSimulatedPlayer({ dimension, x: 120 + i * 3, y: 80, z: 120 }, `TeamFighter${i}`, GameMode.Survival);
      players.push(player);
      player.setDynamicProperty("bedrock_econ:account_id", ids[i]);
      world10.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`, ids[i]);
      world10.setDynamicProperty(`bedrock_econ:account_binding:${ids[i]}`, player.id);
      player.setSpawnPoint({ dimension, x: 138, y: 80, z: 120 });
    }
    await wait(3);
    const engine = new EconomyEngine(new WorldStoragePort(), {}, new MinecraftInventory(), { storageBackend: "cow" });
    assert(engine.initialize().ok, "Native engine initialization failed");
    for (let i = 0; i < 4; i++) {
      engine.getOrCreateAccount(ids[i], ids[i]);
      engine.commit();
      players[i].getComponent("minecraft:inventory").container.setItem(0, new ItemStack5("minecraft:diamond", 10));
      assert(engine.deposit(ids[i], 10).ok, "Actual participant deposit failed");
    }
    engine.getBankCommission = () => ({ commissioned: true, dimension: dimension.id, bounds: { min: { x: -100, y: 0, z: -100 }, max: { x: -90, y: 100, z: -90 } } });
    const platform = { engine, bank: { isMaintenance: () => false, getState: () => ({ dimension: dimension.id }) }, account: (player) => player.getDynamicProperty("bedrock_econ:account_id") };
    installFinancialGameplay(platform);
    let nonce = 0;
    const send = async (action, matchId, entries) => {
      for (const player of entries) {
        const requestId = `team_${++nonce}`;
        dimension.runCommand("scriptevent economy:arena_respawn " + JSON.stringify({ version: 1, action, matchId, playerId: player.id, requestId, entrance: { dimension: dimension.id, x: 135.5, y: 80, z: 120.5 } }));
        await wait(3);
        assert(ack.get(requestId)?.ready === true, "Actual team respawn acknowledgement missing");
      }
    };
    const resolver = (id) => players.find((player, i) => player.id === id || ids[i] === id), native = createBedrockCombatEnvironmentPort(resolver);
    const report = installCombatAndBountySubsystem(platform, {
      financialPort: { isQualified: true },
      nativeCustodyPort: { isQualified: true },
      combatEnvPort: { ...native, isArenaCustodyQualified: () => true },
      playerResolver: resolver,
      zoneConfig: {
        dimension: dimension.id,
        arenaBounds: { min: { x: 118, y: 80, z: 118 }, max: { x: 131, y: 100, z: 126 } },
        arenaPublicBounds: { min: { x: 96, y: 64, z: 96 }, max: { x: 143, y: 110, z: 143 } },
        plazaSafeBounds: { min: { x: 133, y: 79, z: 118 }, max: { x: 139, y: 84, z: 124 } },
        safePlazaSpawn: { x: 135.5, y: 80, z: 120.5 },
        arenaSpectatorSpawn: { x: 135.5, y: 80, z: 120.5 },
        arenaTeamSpawns: { team_a: [{ x: 120.5, y: 80, z: 120.5 }, { x: 120.5, y: 80, z: 123.5 }], team_b: [{ x: 126.5, y: 80, z: 120.5 }, { x: 126.5, y: 80, z: 123.5 }] }
      },
      arenaCheckpointService: {
        prepare: (matchId, entries) => send("ARM", matchId, entries),
        activate: (matchId, entries) => send("ACTIVATE", matchId, entries),
        countdown: async () => {
        },
        announceFight: () => {
        },
        finish: (matchId, playerIds) => {
          for (const playerId of playerIds) dimension.runCommand("scriptevent economy:arena_respawn " + JSON.stringify({ version: 1, action: "FINISH", matchId, playerId, requestId: `finish_${++nonce}` }));
        }
      }
    });
    assert(report.operational, "Native team combat installation unavailable");
    const finance = financialServices(), now2 = Date.now();
    let queued;
    for (const id of ids) queued = finance.combat.joinArena(id, "2v2", 10, 1, now2, (owner) => finance.arena.eligible(owner));
    const match = finance.combat.matches().find((value) => value.matchId === queued.matchId);
    await finance.arena.admit(match);
    const runtime = getCombatRuntime(), [a, a2, b, b2] = players;
    const armor = new ItemStack5("minecraft:diamond_chestplate", 1);
    b.getComponent("minecraft:equippable").setEquipment(EquipmentSlot4.Chest, armor);
    await wait(12);
    b.applyDamage(4, { cause: EntityDamageCause.entityAttack, damagingEntity: a });
    await wait(4);
    const armorSnapshot = native.getArmorDurability("b");
    const wornPiece = armorSnapshot?.pieces.find((piece) => piece.typeId === "minecraft:diamond_chestplate");
    if (!wornPiece) throw Error("Production armor adapter did not return the equipped chestplate");
    const wear = wornPiece.damage;
    assert(wear > 0, "Personal arena armor was not permitted to wear normally");
    receipt.armorDamage = wear;
    receipt.checks.nativePersonalArmorWearsNormally = true;
    if (teamCase === "simultaneous") {
      const tick = system9.currentTick;
      for (const player of players) player.applyDamage(1e3, { cause: EntityDamageCause.magic });
      await wait(5);
      assert(runtime.getMatch(match.matchId).outcome === "DRAW", "Same-tick opposing final deaths were not a draw");
      assert(runtime.getMatch(match.matchId).participants.every((p) => p.isEliminated), "Simultaneous fixture did not eliminate every fighter");
      for (const player of players) assert(player.respawn() !== false, "Draw loser could not respawn");
      await wait(145);
      assert(ids.every((id) => engine.getAccount(id).coins === 100 && finance.combat.profile(id).arenaDraws === 1), "Draw did not fully refund every stake once");
      assert(players.every((player) => player.getSpawnPoint()?.x === 138), "Draw failed home-spawn restoration");
      assert(engine.getDiagnostics().invariantHolds, "Draw changed reserve accounting");
      receipt.checks.nativeSimultaneousFinalsFullRefunds = true;
      receipt.deathTick = tick;
      receipt.status = "PASS";
      return;
    }
    if (teamCase === "disconnect") {
      a.disconnect();
      await wait(5);
      assert(runtime.getMatch(match.matchId).state === "ACTIVE" && runtime.getMatch(match.matchId).participants.find((p) => p.playerId === "a").isDisconnected, "Disconnect did not leave the teammate fighting");
      b.applyDamage(1e3, { cause: EntityDamageCause.entityAttack, damagingEntity: a2 });
      b2.applyDamage(1e3, { cause: EntityDamageCause.entityAttack, damagingEntity: a2 });
      await wait(5);
      assert(runtime.getMatch(match.matchId).outcome === "team_a", "Solo teammate did not win");
      assert(b.respawn() !== false && b2.respawn() !== false, "Defeated players could not respawn");
      await wait(145);
      assert(engine.getAccount("a").coins === 90 && engine.getAccount("a2").coins === 126 && engine.getAccount("b").coins === 90 && engine.getAccount("b2").coins === 90, "Disconnect/solo-clutch purse incorrect");
      assert(finance.combat.profile("a2").arenaWins === 1 && finance.combat.profile("a").arenaWins === 0, "Disconnected teammate received a win");
      assert(engine.getDiagnostics().invariantHolds, "Disconnect changed reserve accounting");
      receipt.checks.nativeDisconnectContinuesAndSoloClutchPays = true;
      receipt.status = "PASS";
      return;
    }
    a.applyDamage(1e3, { cause: EntityDamageCause.entityAttack, damagingEntity: b });
    await wait(5);
    assert(runtime.getMatch(match.matchId).state === "ACTIVE" && runtime.getMatch(match.matchId).participants.filter((p) => p.isEliminated).length === 1, "First team death ended the entire match");
    receipt.checks.nativeTeamContinuesAfterFirstDeath = true;
    assert(a.respawn() !== false, "Eliminated teammate could not respawn");
    await wait(5);
    a.teleport({ x: 122.5, y: 80, z: 120.5 }, { dimension });
    let before = health(a);
    a.applyDamage(4, { cause: EntityDamageCause.entityAttack, damagingEntity: b });
    await wait(3);
    assert(health(a) === before, "Respawned eliminated teammate was attacked");
    before = health(b2);
    b2.applyDamage(4, { cause: EntityDamageCause.entityAttack, damagingEntity: a });
    await wait(3);
    assert(health(b2) === before, "Eliminated teammate rejoined combat");
    receipt.checks.nativeEliminatedRespawnCannotFight = true;
    a2.applyDamage(1e3, { cause: EntityDamageCause.entityAttack, damagingEntity: b2 });
    await wait(5);
    assert(runtime.getMatch(match.matchId).outcome === "team_b", "Whole-team defeat chose the wrong winning team");
    assert(a2.respawn() !== false, "Second defeated teammate could not respawn");
    await wait(145);
    assert(engine.getAccount("a").coins === 90 && engine.getAccount("a2").coins === 90 && engine.getAccount("b").coins === 108 && engine.getAccount("b2").coins === 108, "Native team purse split was incorrect");
    assert(finance.combat.profile("b").arenaWins === 1 && finance.combat.profile("b2").arenaWins === 1 && finance.combat.profile("a").arenaLosses === 1 && finance.combat.profile("a2").arenaLosses === 1, "Team result stats incorrect");
    receipt.checks.nativeWholeTeamDeathCorrectPayouts = true;
    const paid = engine.getAccount("b").coins;
    await wait(21);
    assert(engine.getAccount("b").coins === paid, "Team result paid twice");
    assert(ids.every((id) => finance.combat.profile(id).streak.currentStreak === 0) && engine.getDiagnostics().invariantHolds, "Team fight changed wilderness streaks or reserve accounting");
    assert(players.every((player) => player.getSpawnPoint()?.x === 138), "Team home-spawn restoration incomplete");
    receipt.checks.nativeNoWildernessChangesOrDoublePayment = true;
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    Date.now = originalNow;
    system9.afterEvents.scriptEventReceive.unsubscribe(listener);
    for (const player of players) try {
      player.disconnect();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
