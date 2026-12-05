// source/reviews/competitive-survival-2026-10-28/placeable_cache_service.ts
import { world as world4, system as system5, Direction } from "@minecraft/server";

// source/server-addons/economy/src/runtime/hud_notice.ts
import { system } from "@minecraft/server";
var HUD_PRIORITY_RANK = { direction: 1, event: 2, critical: 3 };
var ECONOMY_HUD_SOURCE = "economy";
var MAX_NOTICE_TICKS = 100;
var leases = /* @__PURE__ */ new Map();
function current(id2) {
  const lease = leases.get(id2);
  if (!lease) return void 0;
  if (lease.until <= system.currentTick) {
    leases.delete(id2);
    return void 0;
  }
  return lease;
}
function canTakeHud(id2, priority) {
  const lease = current(id2);
  return !lease || HUD_PRIORITY_RANK[priority] >= HUD_PRIORITY_RANK[lease.priority];
}
function announce(message) {
  try {
    if (typeof system.sendScriptEvent === "function") system.sendScriptEvent("economy:hud_notice", JSON.stringify(message));
  } catch {
  }
}
function showScreenNotice(player, text, ticks = 80, opts = {}) {
  if (!player.isValid) return false;
  const priority = opts.priority ?? "event";
  if (!canTakeHud(player.id, priority)) return false;
  const token = {}, until = system.currentTick + ticks;
  leases.set(player.id, { until, priority, source: ECONOMY_HUD_SOURCE, token });
  announce({ player: player.id, ticks: Math.min(ticks, MAX_NOTICE_TICKS), priority, source: ECONOMY_HUD_SOURCE });
  const refresh = () => {
    const lease = leases.get(player.id);
    if (lease?.token !== token) return;
    if (!player.isValid || system.currentTick >= until) {
      leases.delete(player.id);
      return;
    }
    try {
      player.onScreenDisplay.setActionBar(text);
    } catch {
      leases.delete(player.id);
      return;
    }
    system.runTimeout(refresh, 20);
  };
  refresh();
  return true;
}
function writeHudOnce(player, text, opts = {}) {
  if (!player || player.isValid === false || !player.onScreenDisplay) return false;
  const priority = opts.priority ?? "event", ticks = Math.max(1, Math.min(opts.ticks ?? 40, MAX_NOTICE_TICKS));
  if (typeof player.id === "string") {
    if (!canTakeHud(player.id, priority)) return false;
    leases.set(player.id, { until: system.currentTick + ticks, priority, source: ECONOMY_HUD_SOURCE });
    announce({ player: player.id, ticks, priority, source: ECONOMY_HUD_SOURCE });
  }
  try {
    player.onScreenDisplay.setActionBar(text);
    return true;
  } catch {
    return false;
  }
}

// source/server-addons/economy/src/runtime/team_base_bridge.ts
import { system as system2, world } from "@minecraft/server";

// source/server-addons/economy/src/core/team_bases.ts
function teamNumber(id2) {
  if (!/^team_[1-9]\d*$/.test(id2)) throw Error("Invalid team identity for land ownership");
  const value = Number(id2.slice(5));
  if (!Number.isSafeInteger(value) || value > 134217726) throw Error("Team identity exceeds the land registry");
  return value;
}
function baseTitle(draft, plot) {
  return plot.team || draft.data(`base:title:${plot.serial}`)?.team || 0;
}
function ownedSoloPlots(plots, native, name, priorGrace) {
  return plots.filter((plot) => {
    if (native && plot.owner === "id:" + native) return true;
    if (plot.owner !== "name:" + name) return false;
    if (priorGrace(plot)) return true;
    throw Error("Land Claim still needs to verify your name-owned house. Reopen Teams after it links your player ID, or ask an operator to review the owner.");
  });
}
var graceKey = (serial) => "base:grace:" + serial;
function beginBaseGrace(port2, draft, team, account2, approved, now2) {
  port2.assertChestClosed(account2);
  const plots = ownedSoloPlots(port2.plots().filter((plot) => !baseTitle(draft, plot)), port2.nativeOwner(account2), draft.account(account2).displayName, (plot) => {
    const grace = draft.data(graceKey(plot.serial));
    return grace?.account === account2 && grace.owner === plot.owner;
  });
  if (JSON.stringify(plots.map((plot) => plot.serial)) !== JSON.stringify(approved)) throw Error("Your protected land changed. Review the team invitation or submit a new application.");
  for (const plot of plots) {
    const key2 = graceKey(plot.serial), previous = draft.data(key2);
    const until = previous?.owner === plot.owner ? previous.until : now2 + 864e5;
    draft.state(key2, { serial: plot.serial, account: account2, owner: plot.owner, teamId: team.id, until });
  }
}

// source/server-addons/economy/src/core/lottery_schedule.ts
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
function assertValidEpoch(epochMs, context2 = "epochMs") {
  if (!Number.isSafeInteger(epochMs)) {
    throw new LotteryScheduleError(`${context2} must be a safe integer: ${epochMs}`);
  }
  if (epochMs < LOTTERY_MIN_SUPPORTED_EPOCH_MS || epochMs > LOTTERY_MAX_SUPPORTED_EPOCH_MS) {
    throw new LotteryScheduleHorizonError(
      `${context2} ${epochMs} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_EPOCH_MS}, ${LOTTERY_MAX_SUPPORTED_EPOCH_MS}] (years 2020-2099)`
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

// source/server-addons/economy/src/core/bounty_engine.ts
var VALID_PLAYER_CONTRIBUTION_AMOUNTS = Object.freeze([10, 20, 30, 40, 50]);
var CANCELLATION_LOCK_DURATION_MS = 4 * 60 * 60 * 1e3;

// source/server-addons/economy/src/core/competitive_policy.ts
var LEGACY = Object.freeze({ version: 1, reserveCoins: 250, civicHunterCoins: 50, civicSurvivalCoins: 50, ascensionCoins: 200 });
var COMPETITIVE = Object.freeze({ version: 2, reserveCoins: 150, civicHunterCoins: 25, civicSurvivalCoins: 50, ascensionCoins: 100 });
var at = (key2, hour, minute) => {
  const d = parseDateKey(key2);
  return chicagoCivilToUtcEpoch(d.year, d.month, d.day, hour, minute).epochMs;
};
function eveningWindow(now2) {
  const civil = utcEpochToChicagoCivil(now2), warningAt = at(civil.dateKey, 21, 45), invitationAt = at(civil.dateKey, 21, 55), cutoffAt = at(civil.dateKey, 22, 0);
  const saturday = new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).getUTCDay() === 6;
  return {
    dateKey: civil.dateKey,
    warningAt,
    invitationAt,
    cutoffAt,
    resumesAt: at(shiftDateKey(civil.dateKey, 1), 0, 0),
    huntPaused: now2 >= warningAt,
    wildernessPeace: now2 >= cutoffAt,
    rosterLocked: saturday && now2 >= warningAt,
    saturday
  };
}
function competitionWeek(now2) {
  const civil = utcEpochToChicagoCivil(now2), day = new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).getUTCDay(), weekKey = shiftDateKey(civil.dateKey, -day);
  const startAt = at(weekKey, 0, 0), cutoffAt = at(shiftDateKey(weekKey, 6), 22, 0), nextStartAt = at(shiftDateKey(weekKey, 7), 0, 0);
  return { weekKey, startAt, cutoffAt, nextStartAt, open: now2 >= startAt && now2 < cutoffAt };
}

// source/server-addons/economy/src/core/teams.ts
var DAY = 864e5;
var RESPONSE_WINDOW = 7 * DAY;
var OWNER_ABSENCE = 14 * DAY;
var activityKey = (teamId) => "team:owner_activity:" + teamId;
function successor(team, activity, now2) {
  const leader = team.members.find((m) => m.role === "OWNER");
  if (!leader || activity?.owner !== leader.accountId) return;
  timestamp(activity.at);
  if (now2 - activity.at < OWNER_ABSENCE) return;
  const officers = team.members.filter((m) => m.role === "OFFICER");
  return (officers.length ? officers : team.members.filter((m) => m.role === "MEMBER")).sort((a, b) => a.joinedAt - b.joinedAt || (a.accountId < b.accountId ? -1 : 1))[0]?.accountId;
}
function validateExpiry(keys, expires) {
  if (expires === void 0) return;
  if (!expires || typeof expires !== "object" || Array.isArray(expires)) throw Error("Invalid team response deadlines");
  for (const [key2, deadline] of Object.entries(expires)) {
    if (!keys.includes(key2) || !Number.isSafeInteger(deadline) || deadline < 0) throw Error("Invalid team response deadline");
  }
}
function pending(keys, expires, now2) {
  return keys.filter((key2) => Object.prototype.hasOwnProperty.call(expires ?? {}, key2) && now2 < expires[key2]);
}
function removeApplication(team, account2) {
  team.applications = team.applications.filter((id2) => id2 !== account2);
  if (team.applicationBases) delete team.applicationBases[account2];
  if (team.applicationExpiry) delete team.applicationExpiry[account2];
}
function clearInvitations(member) {
  member.invitations = [];
  delete member.invitationExpiry;
}
var recordKey = (id2) => `team:record:${id2}`;
var memberKey = (id2) => `team:member:${id2}`;
var copy = (value) => JSON.parse(JSON.stringify(value));
function id(value) {
  if (!/^[-a-zA-Z0-9_:./]{1,160}$/.test(value)) throw Error("Invalid team/account identity");
}
function timestamp(value) {
  if (!Number.isSafeInteger(value) || value < 0 || !Number.isSafeInteger(value + DAY)) throw Error("Invalid team time");
}
function display(value, max) {
  const clean = value.trim();
  if (!clean || clean.length > max || /[\u0000-\u001f\u007f§\r\n]/.test(clean)) throw Error("Invalid team name or tag");
  return clean;
}
function validateTeam(value) {
  if (!value || value.version !== 1) throw Error("Invalid team version");
  id(value.id);
  timestamp(value.createdAt);
  if (display(value.name, 32) !== value.name || display(value.tag, 6) !== value.tag || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Array.isArray(value.members) || value.members.length > 4 || !Array.isArray(value.applications) || value.applications.length > 64 || new Set(value.applications).size !== value.applications.length || new Set(value.members.map((m) => m.accountId)).size !== value.members.length) throw Error("Invalid team roster");
  for (const member of value.members) {
    id(member.accountId);
    timestamp(member.joinedAt);
    if (!["OWNER", "OFFICER", "MEMBER"].includes(member.role) || member.joinedAt < value.createdAt) throw Error("Invalid team role");
  }
  value.applications.forEach(id);
  validateExpiry(value.applications, value.applicationExpiry);
  if (value.applicationBases !== void 0) {
    if (!value.applicationBases || typeof value.applicationBases !== "object" || Array.isArray(value.applicationBases)) throw Error("Invalid protected-base consent");
    for (const [applicant, serials] of Object.entries(value.applicationBases)) {
      if (!value.applications.includes(applicant) || !Array.isArray(serials) || serials.some((serial) => !Number.isSafeInteger(serial) || serial < 1) || new Set(serials).size !== serials.length) throw Error("Invalid protected-base consent");
    }
  }
  if (value.disbandedAt !== void 0) {
    timestamp(value.disbandedAt);
    if (value.disbandedAt < value.createdAt || value.members.length || value.applications.length) throw Error("Invalid disbanded team");
  } else if (!value.members.length || value.members.filter((m) => m.role === "OWNER").length !== 1) throw Error("Team needs one owner");
  return value;
}
function membership(value, accountId) {
  id(accountId);
  const state = value ?? { version: 1, accountId, invitations: [], formerAllies: [], notices: [] };
  if (state.version !== 1 || state.accountId !== accountId || !Array.isArray(state.invitations) || state.invitations.length > 32 || new Set(state.invitations).size !== state.invitations.length || !Array.isArray(state.formerAllies) || !Array.isArray(state.notices) || new Set(state.formerAllies.map((a) => a.accountId)).size !== state.formerAllies.length || new Set(state.notices.map((n) => n.id)).size !== state.notices.length) throw Error("Invalid membership record");
  state.invitations.forEach(id);
  validateExpiry(state.invitations, state.invitationExpiry);
  if (state.teamId !== void 0) {
    id(state.teamId);
    timestamp(state.joinedAt);
  } else if (state.joinedAt !== void 0) throw Error("Membership has no team");
  if (state.lastLeftAt !== void 0) timestamp(state.lastLeftAt);
  for (const former of state.formerAllies) {
    id(former.accountId);
    timestamp(former.until);
    if (former.accountId === accountId) throw Error("Invalid former teammate");
  }
  for (const notice of state.notices) {
    id(notice.id);
    timestamp(notice.createdAt);
    if (typeof notice.message !== "string" || notice.message.length > 180) throw Error("Invalid team notice");
  }
  return state;
}
function draftMembership(draft, account2) {
  draft.account(account2);
  return membership(draft.data(memberKey(account2)), account2);
}
function draftTeam(draft, teamId) {
  id(teamId);
  const value = draft.data(recordKey(teamId));
  if (!value) throw Error("Team does not exist");
  return validateTeam(value);
}
function saveTeam(draft, team) {
  team.revision++;
  draft.state(recordKey(team.id), validateTeam(team));
}
function teamRosterLocked(now2) {
  timestamp(now2);
  return eveningWindow(now2).rosterLocked;
}
var TeamService = class {
  constructor(gateway, canChange, bases) {
    this.gateway = gateway;
    this.canChange = canChange;
    this.bases = bases;
  }
  team(teamId) {
    id(teamId);
    const value = this.gateway.read(recordKey(teamId));
    return value ? copy(validateTeam(value)) : void 0;
  }
  member(accountId) {
    const state = membership(this.gateway.read(memberKey(accountId)), accountId);
    if (state.teamId) {
      const team = this.team(state.teamId);
      if (!team || !team.members.some((m) => m.accountId === accountId)) throw Error("Roster/membership mismatch");
    }
    return copy(state);
  }
  list() {
    return [...this.gateway.engine.getLedger().publicHolds.keys()].filter((k) => k.startsWith("team:record:")).map((k) => this.team(k.slice("team:record:".length))).filter((t) => t.disbandedAt === void 0);
  }
  invitations(account2, now2) {
    const member = this.member(account2);
    return pending(member.invitations, member.invitationExpiry, now2).filter((id2) => {
      const team = this.team(id2);
      return team && team.disbandedAt === void 0;
    });
  }
  applicants(team, now2) {
    return pending(team.applications, team.applicationExpiry, now2);
  }
  cancelOtherApplications(draft, account2, except) {
    for (const key2 of draft.holds.keys()) {
      if (!key2.startsWith("team:record:")) continue;
      const team = draftTeam(draft, key2.slice("team:record:".length));
      if (team.id !== except && team.applications.includes(account2)) {
        removeApplication(team, account2);
        saveTeam(draft, team);
      }
    }
  }
  declineInvitation(actor, teamId, expectedExpiry, sequence, now2) {
    this.transact(actor, sequence, now2, { action: "declineInvitation", teamId, expectedExpiry }, (draft) => {
      const m = draftMembership(draft, actor);
      if (!pending(m.invitations, m.invitationExpiry, now2).includes(teamId) || m.invitationExpiry?.[teamId] !== expectedExpiry) throw Error("Team invitation changed. Reopen Invitations.");
      m.invitations = m.invitations.filter((id2) => id2 !== teamId);
      delete m.invitationExpiry[teamId];
      draft.state(memberKey(actor), m);
      return { declined: true };
    });
  }
  withdrawApplication(actor, teamId, sequence, now2) {
    this.transact(actor, sequence, now2, { action: "withdrawApplication", teamId }, (draft) => {
      const team = draftTeam(draft, teamId);
      if (!team.applications.includes(actor)) throw Error("Application is no longer pending");
      removeApplication(team, actor);
      saveTeam(draft, team);
      return { withdrawn: true };
    });
  }
  baseCount(teamId) {
    if (!this.bases) return void 0;
    const number = teamNumber(teamId);
    return this.bases.plots().filter((plot) => (plot.team || this.gateway.read(`base:title:${plot.serial}`)?.team) === number).length;
  }
  soloBaseIds(account2) {
    if (!this.bases) return [];
    const name = this.gateway.engine.getAccount(account2)?.displayName, native = this.bases.nativeOwner(account2);
    const plots = this.bases.plots().filter((plot) => !plot.team && !this.gateway.read("base:title:" + plot.serial));
    return ownedSoloPlots(plots, native, name ?? "", (plot) => {
      const grace = this.gateway.read(graceKey(plot.serial));
      return grace?.account === account2 && grace.owner === plot.owner;
    }).map((plot) => plot.serial);
  }
  baseDetails(ids) {
    return this.bases?.plots().filter((plot) => ids.includes(plot.serial)) ?? [];
  }
  reclaimableBases(actor, now2) {
    const team = this.member(actor).teamId;
    if (!this.bases || !team) return [];
    const manager = this.team(team)?.members.some((m) => m.accountId === actor && m.role !== "MEMBER");
    return this.bases.plots().filter((plot) => {
      const grace = this.gateway.read(graceKey(plot.serial));
      return grace && grace.teamId === team && now2 < grace.until && grace.owner === plot.owner && !plot.team && !this.gateway.read("base:title:" + plot.serial) && (manager || grace.account === actor);
    });
  }
  reclaimBase(actor, serial, sequence, now2) {
    if (!this.bases) throw Error("Land Claim is loading.");
    const port2 = this.bases;
    this.transact(actor, sequence, now2, { action: "reclaimBase", serial }, (draft) => {
      const team = this.actorTeam(draft, actor), grace = draft.data(graceKey(serial));
      const plots = port2.plots(), plot = plots.find((p) => p.serial === serial);
      if (!plot || !grace || grace.owner !== plot.owner || grace.teamId !== team.id || now2 >= grace.until || baseTitle(draft, plot)) throw Error("This base is no longer available for reclaim.");
      if (actor !== grace.account) this.officer(team, actor);
      if (!team.members.some((m) => m.accountId === grace.account)) throw Error("The original owner has left this team.");
      if (plots.filter((p) => baseTitle(draft, p) === teamNumber(team.id)).length >= 2) throw Error("Both team base slots are occupied.");
      port2.assertChestClosed(grace.account);
      draft.state("base:title:" + serial, { team: teamNumber(team.id), privateOnReclaim: true });
      draft.removeEmpty(graceKey(serial));
      return { reclaimed: true };
    });
  }
  sameTeam(a, b) {
    const first = this.member(a).teamId;
    return !!first && first === this.member(b).teamId;
  }
  formerTeammates(a, b, now2) {
    timestamp(now2);
    return this.member(a).formerAllies.some((x) => x.accountId === b && now2 < x.until) || this.member(b).formerAllies.some((x) => x.accountId === a && now2 < x.until);
  }
  departurePreview(accountId) {
    const state = this.member(accountId), team = state.teamId ? this.team(state.teamId) : void 0;
    if (!team) throw Error("You are not in a team");
    return { teamId: team.id, revision: team.revision, warning: "Leaving ends your access to the team bases and starts a 24-hour team-switch cooldown. You and your former teammates cannot earn kill credit from each other for 24 hours. Earned team points stay with the team." };
  }
  changeAllowed(accounts, now2) {
    if (teamRosterLocked(now2)) throw Error("Team roster is locked Saturday 21:45\u2013midnight Chicago");
    for (const account2 of accounts) if (!this.canChange(account2)) throw Error("Finish combat, arena participation or conflicting hunts before changing teams");
  }
  transact(actor, sequence, now2, body, transition) {
    id(actor);
    timestamp(now2);
    const changesLand = ["create", "join", "remove", "role", "leadership", "reclaimBase"].includes(String(body.action)) || body.action === "application" && body.accept === true;
    if (changesLand) this.bases?.invalidate();
    try {
      return this.gateway.transact({ issuer: `teams:${actor}`, sequence, now: now2, body }, (draft) => {
        draft.account(actor);
        return transition(draft);
      });
    } finally {
      if (changesLand) this.bases?.publish();
    }
  }
  create(actor, name, tag, sequence, now2, baseIds = []) {
    name = display(name, 32);
    tag = display(tag, 6);
    return this.transact(actor, sequence, now2, { action: "create", name, tag, baseIds }, (draft) => {
      this.changeAllowed([actor], now2);
      const m = draftMembership(draft, actor);
      this.joinAllowed(m, now2);
      const directory = draft.data("team:directory") ?? { nextId: 1 };
      if (!Number.isSafeInteger(directory.nextId) || directory.nextId < 1 || !Number.isSafeInteger(directory.nextId + 1)) throw Error("Invalid team directory");
      if (this.list().some((t) => t.name.toLowerCase() === name.toLowerCase() || t.tag.toLowerCase() === tag.toLowerCase())) throw Error("Team name or tag already used");
      const teamId = `team_${directory.nextId++}`;
      if (draft.hold(recordKey(teamId))) throw Error("Team identity already exists");
      const team = { version: 1, id: teamId, name, tag, revision: 1, createdAt: now2, members: [{ accountId: actor, role: "OWNER", joinedAt: now2 }], applications: [] };
      if (this.bases) beginBaseGrace(this.bases, draft, team, actor, baseIds, now2);
      draft.state(activityKey(teamId), { owner: actor, at: now2 });
      draft.state(recordKey(teamId), validateTeam(team));
      draft.state("team:directory", directory);
      this.cancelOtherApplications(draft, actor, teamId);
      m.teamId = teamId;
      m.joinedAt = now2;
      clearInvitations(m);
      draft.state(memberKey(actor), m);
      return { teamId };
    });
  }
  invite(actor, target2, sequence, now2) {
    id(target2);
    return this.transact(actor, sequence, now2, { action: "invite", target: target2 }, (draft) => {
      const team = this.actorTeam(draft, actor);
      this.officer(team, actor);
      if (team.members.length >= 4) throw Error("Team already has four members");
      const m = draftMembership(draft, target2);
      this.joinAllowed(m, now2);
      this.offerInvitation(draft, m, team.id, now2);
      return { invited: true };
    });
  }
  offerInvitation(draft, member, teamId, now2) {
    member.invitations = pending(member.invitations, member.invitationExpiry, now2);
    member.invitationExpiry = Object.fromEntries(member.invitations.map((id2) => [id2, member.invitationExpiry[id2]]));
    if (!member.invitations.includes(teamId)) {
      if (member.invitations.length >= 32) throw Error("Recipient has too many pending invitations");
      member.invitations.push(teamId);
    }
    member.invitationExpiry[teamId] = now2 + RESPONSE_WINDOW;
    draft.state(memberKey(member.accountId), member);
  }
  apply(actor, teamId, sequence, now2, baseIds = []) {
    id(teamId);
    return this.transact(actor, sequence, now2, { action: "apply", teamId, baseIds }, (draft) => {
      this.joinAllowed(draftMembership(draft, actor), now2);
      const team = draftTeam(draft, teamId);
      if (team.disbandedAt !== void 0 || team.members.length >= 4) throw Error("Team is closed or full");
      for (const applicant of [...team.applications]) if (!team.applicationExpiry?.[applicant] || now2 >= team.applicationExpiry[applicant]) removeApplication(team, applicant);
      team.applicationExpiry = { ...team.applicationExpiry, [actor]: now2 + RESPONSE_WINDOW };
      if (!team.applications.includes(actor)) {
        if (team.applications.length >= 64) throw Error("Team applications are full");
        team.applications.push(actor);
      }
      if (this.bases) {
        if (JSON.stringify(baseIds) !== JSON.stringify(this.soloBaseIds(actor))) throw Error("Your protected land changed. Review the application again.");
        team.applicationBases = { ...team.applicationBases, [actor]: baseIds };
      }
      saveTeam(draft, team);
      return { applied: true };
    });
  }
  join(actor, teamId, sequence, now2, baseIds = []) {
    id(teamId);
    return this.transact(actor, sequence, now2, { action: "join", teamId, baseIds }, (draft) => {
      const m = draftMembership(draft, actor);
      if (!m.invitations.includes(teamId)) throw Error("Team invitation required");
      if (!pending(m.invitations, m.invitationExpiry, now2).includes(teamId)) throw Error("Team invitation expired. Ask for a new invitation.");
      this.addMember(draft, draftTeam(draft, teamId), m, now2, baseIds);
      return { joined: true };
    });
  }
  decideApplication(actor, target2, accept, sequence, now2) {
    id(target2);
    return this.transact(actor, sequence, now2, { action: "application", target: target2, accept }, (draft) => {
      const team = this.actorTeam(draft, actor);
      this.officer(team, actor);
      if (!team.applications.includes(target2)) throw Error("Application is no longer pending");
      if (accept && !this.applicants(team, now2).includes(target2)) throw Error("Application expired. Ask the player to apply again.");
      if (accept && this.bases && JSON.stringify(team.applicationBases?.[target2] ?? []) !== JSON.stringify(this.soloBaseIds(target2))) {
        const member = draftMembership(draft, target2);
        this.joinAllowed(member, now2);
        this.offerInvitation(draft, member, team.id, now2);
        removeApplication(team, target2);
        saveTeam(draft, team);
        return { accepted: false, needsConsent: true };
      }
      if (accept) this.addMember(draft, team, draftMembership(draft, target2), now2, team.applicationBases?.[target2] ?? []);
      else {
        removeApplication(team, target2);
        saveTeam(draft, team);
      }
      return { accepted: accept };
    });
  }
  joinAllowed(m, now2) {
    if (m.teamId) throw Error("Already in a team");
    if (m.lastLeftAt !== void 0 && now2 < m.lastLeftAt + DAY) throw Error("Wait 24 hours after leaving before joining another team");
  }
  addMember(draft, team, m, now2, baseIds) {
    this.changeAllowed([m.accountId, ...team.members.map((x) => x.accountId)], now2);
    this.joinAllowed(m, now2);
    if (team.disbandedAt !== void 0 || team.members.length >= 4) throw Error("Team is closed or full");
    if (this.bases) beginBaseGrace(this.bases, draft, team, m.accountId, baseIds, now2);
    this.cancelOtherApplications(draft, m.accountId, team.id);
    removeApplication(team, m.accountId);
    team.members.push({ accountId: m.accountId, role: "MEMBER", joinedAt: now2 });
    saveTeam(draft, team);
    m.teamId = team.id;
    m.joinedAt = now2;
    clearInvitations(m);
    draft.state(memberKey(m.accountId), m);
  }
  actorTeam(draft, actor) {
    const m = draftMembership(draft, actor);
    if (!m.teamId) throw Error("You are not in a team");
    const team = draftTeam(draft, m.teamId);
    if (!team.members.some((x) => x.accountId === actor)) throw Error("Roster/membership mismatch");
    return team;
  }
  officer(team, actor) {
    const role = team.members.find((m) => m.accountId === actor)?.role;
    if (!role || role === "MEMBER") throw Error("Team officer permission required");
    return role;
  }
  observeOwnerActivity(account2, now2) {
    timestamp(now2);
    const teamId = this.member(account2).teamId, team = teamId && this.team(teamId);
    if (!team) return;
    const owner = team.members.find((m) => m.role === "OWNER").accountId, previous = this.gateway.read(activityKey(team.id));
    if (previous?.owner === owner && (account2 !== owner || previous.at >= now2)) return;
    const issuer = "team_observe:" + team.id;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { owner, account: account2 }, now: now2 }, (draft) => {
      if (draftTeam(draft, team.id).members.find((m) => m.role === "OWNER")?.accountId !== owner) throw Error("Team owner changed");
      draft.state(activityKey(team.id), { owner, at: now2 });
      return { observed: true };
    });
  }
  leadershipCandidate(team, now2) {
    return successor(team, this.gateway.read(activityKey(team.id)), now2);
  }
  transferLeadership(actor, teamId, target2, revision, sequence, now2, options) {
    options.authorizeOperator?.();
    this.transact(actor, sequence, now2, { action: "leadership", teamId, target: target2, revision, operator: !!options.authorizeOperator }, (draft) => {
      options.authorizeOperator?.();
      const team = draftTeam(draft, teamId), prior = team.members.find((m) => m.role === "OWNER"), next = team.members.find((m) => m.accountId === target2);
      if (!prior || !next || prior === next || team.revision !== revision) throw Error("Roster changed. Review the current team.");
      if (!options.authorizeOperator && (actor !== target2 || options.ownerOnline(prior.accountId) || successor(team, draft.data(activityKey(teamId)), now2) !== target2))
        throw Error("Leadership is unavailable. The owner must be away for 14 days and the senior eligible teammate must claim.");
      this.changeAllowed(team.members.map((m) => m.accountId), now2);
      prior.role = "OFFICER";
      next.role = "OWNER";
      saveTeam(draft, team);
      draft.state(activityKey(teamId), { owner: target2, at: now2 });
      for (const teammate of team.members) {
        const m = draftMembership(draft, teammate.accountId);
        if (m.teamId !== teamId) throw Error("Roster changed before transfer");
        m.notices.push({ id: teamId + ":owner:" + team.revision, message: draft.account(target2).displayName.slice(0, 64) + " is the new team owner. " + draft.account(prior.accountId).displayName.slice(0, 64) + " is now an officer.", createdAt: now2 });
        draft.state(memberKey(teammate.accountId), m);
      }
      return { transferred: true };
    });
  }
  setRole(actor, target2, role, expectedRevision, sequence, now2) {
    id(target2);
    if (!["OFFICER", "MEMBER", "OWNER"].includes(role)) throw Error("Invalid role");
    return this.transact(actor, sequence, now2, { action: "role", target: target2, role, expectedRevision }, (draft) => {
      const team = this.actorTeam(draft, actor);
      if (this.officer(team, actor) !== "OWNER") throw Error("Team owner permission required");
      this.changeAllowed(team.members.map((m) => m.accountId), now2);
      if (team.revision !== expectedRevision) throw Error("Team roster changed; reopen management");
      const member = team.members.find((m) => m.accountId === target2);
      if (!member || target2 === actor) throw Error("Choose another current member");
      if (role === "OWNER") {
        team.members.find((m) => m.accountId === actor).role = "OFFICER";
        draft.state(activityKey(team.id), { owner: target2, at: now2 });
      }
      member.role = role;
      saveTeam(draft, team);
      return { changed: true };
    });
  }
  leave(actor, expectedRevision, confirmed, sequence, now2) {
    return this.remove(actor, actor, expectedRevision, confirmed, sequence, now2);
  }
  kick(actor, target2, expectedRevision, sequence, now2) {
    id(target2);
    if (actor === target2) throw Error("Use confirmed Leave Team");
    return this.remove(actor, target2, expectedRevision, true, sequence, now2);
  }
  remove(actor, target2, expectedRevision, confirmed, sequence, now2) {
    return this.transact(actor, sequence, now2, { action: "remove", target: target2, expectedRevision, confirmed }, (draft) => {
      const team = this.actorTeam(draft, actor), member = team.members.find((m) => m.accountId === target2);
      if (!confirmed) throw Error("Confirm the team-departure warning first");
      if (!member || team.revision !== expectedRevision) throw Error("Team roster changed; review departure again");
      this.changeAllowed(team.members.map((m) => m.accountId), now2);
      if (actor !== target2) {
        const role = this.officer(team, actor);
        if (member.role === "OWNER" || role === "OFFICER" && member.role !== "MEMBER") throw Error("Cannot remove that team role");
      }
      if (member.role === "OWNER" && team.members.length > 1) throw Error("Transfer leadership before leaving");
      this.bases?.assertChestClosed(target2);
      if (team.members.length === 1 && this.bases?.plots().some((p) => baseTitle(draft, p) === teamNumber(team.id))) throw Error("Release the team bases in My Claims before disbanding. They remain protected until you confirm.");
      for (const current2 of team.members) {
        const m = draftMembership(draft, current2.accountId);
        if (m.teamId !== team.id) throw Error("Roster/membership mismatch");
        m.formerAllies = m.formerAllies.filter((a) => now2 < a.until);
        const excluded = current2.accountId === target2 ? team.members.filter((x) => x.accountId !== target2).map((x) => x.accountId) : [target2];
        for (const accountId of excluded) {
          const previous = m.formerAllies.find((a) => a.accountId === accountId);
          if (previous) previous.until = Math.max(previous.until, now2 + DAY);
          else m.formerAllies.push({ accountId, until: now2 + DAY });
        }
        m.notices.push({ id: `${team.id}:${team.revision}:${target2}`, message: `${draft.account(target2).displayName.slice(0, 64)} left ${team.name}. No mutual kill credit for 24 hours.`, createdAt: now2 });
        if (current2.accountId === target2) {
          delete m.teamId;
          delete m.joinedAt;
          m.lastLeftAt = now2;
          clearInvitations(m);
        }
        draft.state(memberKey(current2.accountId), m);
      }
      team.members = team.members.filter((m) => m.accountId !== target2);
      if (!team.members.length) {
        team.disbandedAt = now2;
        team.applications = [];
        delete team.applicationBases;
        delete team.applicationExpiry;
      }
      saveTeam(draft, team);
      return { left: true };
    });
  }
  acknowledgeNotices(actor, noticeIds, sequence, now2) {
    if (noticeIds.length > 16) throw Error("Acknowledge at most sixteen notices at once");
    noticeIds.forEach(id);
    return this.transact(actor, sequence, now2, { action: "notices", noticeIds }, (draft) => {
      const m = draftMembership(draft, actor);
      m.notices = m.notices.filter((n) => !noticeIds.includes(n.id));
      draft.state(memberKey(actor), m);
      return { remaining: m.notices.length };
    });
  }
};

// source/server-addons/economy/src/runtime/team_base_bridge.ts
var LAND = "lc_base_plots";
var ACCESS = "ec_base_access";
function teamBaseBridge(platform, gateway) {
  let lastOnline = "", lastEpoch = 0, nextDeadline = Infinity, board;
  const notified = /* @__PURE__ */ new Set();
  let activeGrace = [];
  const reader = new TeamService(gateway, () => false);
  function scoreOf(objective, key2) {
    if (!objective) return;
    try {
      return objective.getScore(key2);
    } catch (error) {
      if (!String(error).includes("Failed to resolve identity")) throw error;
    }
  }
  const directory = () => {
    const plots = world.scoreboard.getObjective(LAND);
    if (!plots || !(Number(scoreOf(plots, "!epoch")) > 0)) throw Error("Land Claim is loading. Reopen Teams in a moment.");
    return plots;
  };
  function readPlots() {
    const rows = [], details = /* @__PURE__ */ new Map();
    for (const entry of directory().getScores()) {
      const key2 = entry.participant.displayName;
      if (key2 === "!epoch") continue;
      if (key2.startsWith("meta|")) {
        const match2 = /^meta\|(\d+)\|([\s\S]*)$/.exec(key2);
        if (!match2) throw Error("Invalid base description");
        details.set(Number(match2[1]), { name: match2[2], published: entry.score === 1 });
        continue;
      }
      const match = /^(\d+)\|(.*)$/.exec(key2);
      if (!match || !Number.isSafeInteger(Number(match[1])) || entry.score < 0) throw Error("Invalid land ownership directory");
      rows.push({ serial: Number(match[1]), owner: match[2], team: entry.score });
    }
    return rows.map((plot) => ({ ...plot, ...details.get(plot.serial) })).sort((a, b) => a.serial - b.serial);
  }
  function invalidate() {
    board = world.scoreboard.getObjective(ACCESS) ?? world.scoreboard.addObjective(ACCESS, "Team base access");
    board.setScore("!ready", 0);
    lastEpoch = 0;
  }
  function publish() {
    invalidate();
    if (!gateway.ready) return;
    const epoch = scoreOf(directory(), "!epoch"), desired = /* @__PURE__ */ new Map();
    for (const team of reader.list()) {
      const number = teamNumber(team.id);
      desired.set("n|" + number + "|" + team.name, number);
      for (const m of team.members) {
        const role = m.role === "OWNER" ? 3 : m.role === "OFFICER" ? 2 : 1;
        const value = number * 16 + (team.members.length - 1) * 3 + role;
        desired.set("a|" + m.accountId, value);
        const display2 = platform.engine.getAccount(m.accountId)?.displayName;
        if (display2) desired.set("u|" + display2, value);
        const nativeId = world.getDynamicProperty("bedrock_econ:account_binding:" + m.accountId);
        if (typeof nativeId === "string") desired.set("p|" + nativeId, value);
      }
    }
    const names = /* @__PURE__ */ new Map();
    for (const account2 of platform.engine.getLedger().accounts.values()) {
      const name = account2.displayName?.toLowerCase();
      if (name) names.set(name, (names.get(name) ?? 0) + 1);
    }
    for (const player of world.getAllPlayers()) {
      const account2 = world.getDynamicProperty("bedrock_econ:player_binding:" + player.id);
      const reverse = typeof account2 === "string" && world.getDynamicProperty("bedrock_econ:account_binding:" + account2);
      desired.set("p|" + player.id, reverse === player.id ? desired.get("a|" + account2) ?? 0 : 0);
      if (typeof account2 === "string" && reverse === player.id && platform.engine.getAccount(account2)?.displayName === player.name && names.get(player.name.toLowerCase()) === 1)
        desired.set("legacy|" + player.name + "|" + player.id, 1);
    }
    const now2 = Date.now(), graces = [];
    nextDeadline = Infinity;
    for (const key2 of gateway.engine.getLedger().publicHolds.keys()) {
      if (key2.startsWith("base:grace:")) {
        const grace = gateway.read(key2);
        if (!grace || !Number.isSafeInteger(grace.until) || grace.until < 0 || key2 !== "base:grace:" + grace.serial) throw Error("Invalid saved base grace");
        if (now2 >= grace.until) desired.set("expire|" + grace.serial + "|" + grace.owner, 1);
        else {
          graces.push(grace);
          nextDeadline = Math.min(nextDeadline, grace.until);
          desired.set("grace|" + grace.serial, 1);
        }
        continue;
      }
      if (!key2.startsWith("base:title:")) continue;
      const title = gateway.read(key2);
      if (!title || !Number.isSafeInteger(title.team) || title.team < 1) throw Error("Invalid saved base title");
      if (title.privateOnReclaim) desired.set("reclaim|" + key2.slice("base:title:".length), title.team);
      desired.set("b|" + key2.slice("base:title:".length), title.team);
    }
    for (const row of board.getScores()) {
      const name = row.participant.displayName;
      if (name === "!ready") continue;
      if (!desired.has(name)) board.removeParticipant(row.participant);
      else if (desired.get(name) === row.score) desired.delete(name);
    }
    for (const [key2, value] of desired) board.setScore(key2, value);
    board.setScore("!ready", epoch);
    activeGrace = graces;
    lastEpoch = epoch;
    lastOnline = world.getAllPlayers().map((p) => p.id).sort().join(",");
  }
  return {
    plots: readPlots,
    nativeOwner: (account2) => world.getDynamicProperty("bedrock_econ:account_binding:" + account2),
    assertChestClosed(account2) {
      const native = world.getDynamicProperty("bedrock_econ:account_binding:" + account2);
      if (typeof native === "string" && scoreOf(world.scoreboard.getObjective("lc_open_base"), "p|" + native)) throw Error("Close the open base container before changing its access. The roster is unchanged.");
    },
    invalidate,
    publish,
    start() {
      const refresh = () => {
        try {
          const epoch = scoreOf(world.scoreboard?.getObjective(LAND), "!epoch");
          if (!epoch || !gateway.ready) {
            if (lastEpoch) invalidate();
            return;
          }
          const online = world.getAllPlayers();
          if (Date.now() >= nextDeadline || lastEpoch !== epoch || lastOnline !== online.map((p) => p.id).sort().join(",")) publish();
          if (activeGrace.length || notified.size) {
            const active2 = /* @__PURE__ */ new Set(), now2 = Date.now();
            for (const grace of activeGrace) {
              const native = world.getDynamicProperty("bedrock_econ:account_binding:" + grace.account), player = online.find((p) => p.id === native);
              if (!player || !player.isValid || now2 >= grace.until) continue;
              const minutes = Math.ceil((grace.until - now2) / 6e4), key2 = grace.serial + "|" + player.id + "|" + grace.until + "|" + (minutes <= 60 ? "hour" : "day");
              active2.add(key2);
              if (!notified.has(key2)) {
                const message = `Your solo base will be unclaimed in ${minutes > 60 ? Math.ceil(minutes / 60) + " hours" : minutes + " minutes"}. Move your valuables or reclaim it in Teams.`;
                player.sendMessage(message);
                showScreenNotice(player, message);
                notified.add(key2);
              }
            }
            for (const key2 of notified) if (!active2.has(key2)) notified.delete(key2);
          }
        } catch {
          if (lastEpoch) invalidate();
        }
      };
      const timer = system2.runInterval(refresh, 10);
      return () => {
        system2.clearRun(timer);
        if (board) invalidate();
      };
    }
  };
}

// source/server-addons/economy/src/core/weekly_cache.ts
var HUNTING_CACHE_ITEMS = Object.freeze([
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:arrow", amount: 64 })),
  ...Array.from({ length: 2 }, () => ({ typeId: "minecraft:cooked_beef", amount: 64 })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:shield", amount: 1 })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:potion", amount: 1, potion: "Swiftness" })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:potion", amount: 1, potion: "FireResistance" })),
  { typeId: "minecraft:web", amount: 16 }
].map((item2) => Object.freeze(item2)));
var HUNTING_CACHE_CATALOG = JSON.stringify({ version: 1, source: "SERVER_WEEKLY_PRIZE", items: HUNTING_CACHE_ITEMS, potionDurationTicks: 3600 });
function cacheChestContents(size) {
  if (!Number.isInteger(size) || size < 1 || size > 4) throw Error("Invalid winning team size");
  const contents = [];
  for (const [id2, perPlayer, stack] of [["arrow", 32, 64], ["cooked_beef", 32, 64], ["web", 8, 64], ["golden_apple", 2, 64], ["shield", 1, 1]]) {
    for (let count3 = perPlayer * size; count3 > 0; count3 -= stack) contents.push({ typeId: "minecraft:" + id2, amount: Math.min(stack, count3) });
  }
  for (const potion of ["Swiftness", "FireResistance"]) for (let i = 0; i < size; i++) contents.push({ typeId: "minecraft:potion", amount: 1, potion });
  return contents;
}
var chestCatalog = (size) => JSON.stringify({ version: 2, items: cacheChestContents(size), potionDurationTicks: 3600 });
var PAGE = 16;
var index = (owner) => `competition:cache_inbox:${owner}`;
var pageKey = (owner, page) => `${index(owner)}:${page}`;
var cacheId = (week, team) => `competition:cache:${week}:${team}`;
var account = (id2) => {
  if (typeof id2 !== "string" || !/^[-a-zA-Z0-9_:./]{1,160}$/.test(id2)) throw Error("Invalid cache account/team identity");
};
var time = (now2) => {
  if (!Number.isSafeInteger(now2) || now2 < 0) throw Error("Invalid cache timestamp");
};
function validate(record, id2) {
  if (!record) throw Error("Hunting cache entitlement is unavailable");
  parseDateKey(record.weekKey);
  account(record.teamId);
  account(record.leader);
  account(record.recipient);
  time(record.createdAt);
  if (record.version !== 1 || record.id !== id2 || id2 !== cacheId(record.weekKey, record.teamId) || record.format !== void 0 && record.format !== "TEAM_CHEST" || record.catalog !== (record.format === "TEAM_CHEST" ? chestCatalog(record.members.length) : HUNTING_CACHE_CATALOG) || typeof record.teamName !== "string" || !record.teamName || record.teamName.length > 32 || !Number.isSafeInteger(record.revision) || record.revision < 1 || !Array.isArray(record.members) || record.members.length < 1 || record.members.length > 4 || new Set(record.members).size !== record.members.length || !record.members.includes(record.leader) || !record.format && !record.members.includes(record.recipient) || !Array.isArray(record.indexedRecipients) || record.indexedRecipients.length > 4 || new Set(record.indexedRecipients).size !== record.indexedRecipients.length || !record.format && !record.indexedRecipients.includes(record.recipient) || record.indexedRecipients.some((id3) => !record.members.includes(id3)) || !(record.format ? ["PENDING", "INTENT", "HELD", "COLLECTED", "PLACING", "DELIVERED"] : ["PENDING", "INTENT", "HELD", "DELIVERED"]).includes(record.status)) throw Error("Invalid hunting cache entitlement");
  record.members.forEach(account);
  if (record.placement) {
    const t = record.placement.target;
    account(record.placement.owner);
    if (record.format !== "TEAM_CHEST" || !["PLACING", "DELIVERED"].includes(record.status) || !t || !["minecraft:overworld", "minecraft:nether", "minecraft:the_end"].includes(t.dimension) || ![t.x, t.y, t.z].every(Number.isSafeInteger) || Math.abs(t.x) > 3e7 || Math.abs(t.z) > 3e7 || Math.abs(t.y) > 2048) throw Error("Invalid saved cache chest position");
  } else if (record.status === "PLACING" || record.format && record.status === "DELIVERED") throw Error("Missing cache chest placement");
  if (record.deliveryManifest !== void 0 && (typeof record.deliveryManifest !== "string" || !record.deliveryManifest || record.deliveryManifest.length > 14e3)) throw Error("Invalid cache delivery manifest");
  if (record.status !== "PENDING" && !record.deliveryManifest) throw Error("Cache delivery intent is missing");
  if (record.status === "DELIVERED") {
    time(record.deliveredAt);
    if (record.deliveredAt < record.createdAt) throw Error("Invalid cache completion time");
  } else if (record.deliveredAt !== void 0) throw Error("Unfinished cache has a completion time");
  if (record.assignment) {
    account(record.assignment.operator);
    time(record.assignment.at);
    if (typeof record.assignment.reason !== "string" || !record.assignment.reason || record.assignment.reason.length > 200) throw Error("Invalid operator cache reassignment evidence");
  }
  return record;
}
function count(value) {
  const total2 = value?.count ?? 0;
  if (!Number.isSafeInteger(total2) || total2 < 0) throw Error("Invalid cache inbox directory");
  return total2;
}
function appendRecipient(draft, owner, id2) {
  account(owner);
  const total2 = count(draft.data(index(owner))), page = Math.floor(total2 / PAGE), key2 = pageKey(owner, page);
  const ids = draft.data(key2)?.ids ?? [];
  if (!Array.isArray(ids) || ids.length !== total2 % PAGE || ids.some((id3) => typeof id3 !== "string") || new Set(ids).size !== ids.length || ids.includes(id2)) throw Error("Invalid cache inbox page");
  if (!Number.isSafeInteger(total2 + 1)) throw Error("Cache inbox overflow");
  draft.state(key2, { ids: [...ids, id2] });
  draft.state(index(owner), { count: total2 + 1 });
}
function queueHuntingCache(draft, input) {
  const id2 = cacheId(input.weekKey, input.teamId);
  if (draft.hold(id2)) throw Error("Weekly team cache already exists");
  const record = validate({ ...input, version: 1, id: id2, recipient: input.leader, indexedRecipients: [input.leader], revision: 1, catalog: input.format ? chestCatalog(input.members.length) : HUNTING_CACHE_CATALOG, status: "PENDING" }, id2);
  draft.state(id2, record);
  appendRecipient(draft, record.recipient, id2);
  if (record.format) appendRecipient(draft, "cacheTeam/" + record.teamId, id2);
}
var WeeklyHuntingCaches = class {
  constructor(gateway) {
    this.gateway = gateway;
  }
  record(id2) {
    return validate(this.gateway.read(id2), id2);
  }
  /** Explicit menu paging only. No per-tick load of historical cache records. */
  page(owner, page = 0) {
    account(owner);
    if (!Number.isSafeInteger(page) || page < 0) throw Error("Invalid cache page");
    const total2 = count(this.gateway.read(index(owner))), pages = Math.ceil(total2 / PAGE);
    if (page >= pages) return { page, pages, records: [] };
    const ids = this.gateway.read(pageKey(owner, page))?.ids;
    if (!Array.isArray(ids) || ids.length !== Math.min(PAGE, total2 - page * PAGE) || new Set(ids).size !== ids.length) throw Error("Cache inbox page missing or corrupt");
    return { page, pages, records: ids.map((id2) => this.record(id2)).filter((r) => (r.recipient === owner || r.leader === owner) && r.status !== "DELIVERED") };
  }
  canCollect(record, actor) {
    if (!record.format) return actor === record.recipient;
    if (record.status !== "PENDING") return actor === record.recipient;
    if (record.assignment) return actor === record.recipient;
    return !!new TeamService(this.gateway, () => false).team(record.teamId)?.members.some((m) => m.accountId === actor && m.role !== "MEMBER");
  }
  /** Team and personal indexes also cover newly promoted officers and old saved awards. */
  availablePage(owner, page = 0) {
    const team = new TeamService(this.gateway, () => false).member(owner).teamId;
    const personalPages = Math.ceil(count(this.gateway.read(index(owner))) / PAGE);
    const teamIndex = team ? "cacheTeam/" + team : void 0;
    const teamCount = teamIndex ? count(this.gateway.read(index(teamIndex))) : 0;
    const teamPages = Math.ceil(teamCount / PAGE), pages = personalPages + teamPages;
    if (!Number.isSafeInteger(page) || page < 0) throw Error("Invalid cache page");
    if (page >= pages) return { page, pages, records: [] };
    if (teamIndex && page < teamPages) {
      const ids = this.gateway.read(pageKey(teamIndex, page))?.ids;
      if (!Array.isArray(ids) || ids.length !== Math.min(PAGE, teamCount - page * PAGE) || new Set(ids).size !== ids.length) throw Error("Team cache index unavailable");
      return { page, pages, records: ids.map((id2) => this.record(id2)).filter((r) => r.teamId === team && r.format && ["PENDING", "INTENT", "HELD"].includes(r.status) && this.canCollect(r, owner)) };
    }
    const personal = this.page(owner, page - teamPages);
    return { page, pages, records: personal.records.filter((r) => !r.format || r.teamId !== team && this.canCollect(r, owner)) };
  }
  assign(actor, id2, recipient, expectedRevision, now2, operator) {
    time(now2);
    account(actor);
    account(recipient);
    if (operator) operator.assertAuthorized();
    const current2 = this.record(id2);
    if (current2.status !== "PENDING" || current2.revision !== expectedRevision || !current2.members.includes(recipient) || !operator && actor !== current2.leader) throw Error("Only the snapshot leader may designate a snapshot member before delivery");
    if (operator && (typeof operator.reason !== "string" || !operator.reason.trim() || operator.reason.trim().length > 200)) throw Error("Record a short operator reassignment reason");
    const issuer = `cache_assignment:${actor}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { id: id2, recipient, expectedRevision }, now: now2 }, (draft) => {
      if (operator) operator.assertAuthorized();
      draft.account(actor);
      const record = validate(draft.data(id2), id2);
      if (record.status !== "PENDING" || record.revision !== expectedRevision || !operator && actor !== record.leader || !record.members.includes(recipient)) throw Error("Cache assignment changed; reopen the menu");
      if (record.recipient !== recipient) {
        record.recipient = recipient;
        if (!record.indexedRecipients.includes(recipient)) {
          appendRecipient(draft, recipient, id2);
          record.indexedRecipients.push(recipient);
        }
      }
      if (operator) record.assignment = { operator: actor, reason: operator.reason.trim(), at: now2 };
      record.revision++;
      draft.state(id2, record);
      return { assigned: true };
    });
  }
  claim(owner, id2, plan, now2) {
    time(now2);
    const current2 = this.record(id2);
    if (!this.canCollect(current2, owner)) throw Error("This cache requires its assigned collector or a winning team officer");
    if (current2.status !== "PENDING") return current2.status;
    if (!plan.nativeQualified) throw Error("Native hunting-cache delivery is not qualified");
    if (plan.awardId !== id2 || plan.recipient !== owner || plan.revision !== current2.revision || plan.catalog !== current2.catalog || typeof plan.manifest !== "string" || !plan.manifest || plan.manifest.length > 14e3) throw Error("Cache preparation does not match the saved entitlement");
    if (!plan.hasCapacity) return "PENDING";
    const issuer = `cache_claim:${id2}`, sequence = this.gateway.nextSequence(issuer);
    this.gateway.transact({ issuer, sequence, body: { intent: true, revision: current2.revision }, now: now2 }, (draft) => {
      draft.account(owner);
      const record = validate(draft.data(id2), id2);
      if (record.status !== "PENDING" || record.revision !== current2.revision) throw Error("Cache changed before delivery");
      if (record.format && !record.assignment) {
        if (!draftTeam(draft, record.teamId).members.some((m) => m.accountId === owner && m.role !== "MEMBER")) throw Error("Winning team officer required");
      } else if (record.recipient !== owner) throw Error("Cache collector changed");
      record.recipient = owner;
      record.status = "INTENT";
      record.deliveryManifest = plan.manifest;
      record.revision++;
      draft.state(id2, record);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = plan.deliver();
    } catch {
    }
    return this.gateway.transact({ issuer, sequence: sequence + 1, body: { outcome }, now: now2 }, (draft) => {
      const record = validate(draft.data(id2), id2);
      if (record.status !== "INTENT" || record.deliveryManifest !== plan.manifest || record.recipient !== owner) throw Error("Cache delivery intent changed");
      record.status = outcome === "DELIVERED" ? record.format ? "COLLECTED" : "DELIVERED" : outcome === "NOT_DELIVERED" ? "PENDING" : "HELD";
      if (record.status === "DELIVERED") record.deliveredAt = now2;
      if (record.status === "PENDING") delete record.deliveryManifest;
      record.revision++;
      draft.state(id2, record);
      return { status: record.status };
    }).status;
  }
  place(actor, id2, target2, now2, port2) {
    const record = this.record(id2);
    if (!record.format || !["COLLECTED", "PLACING"].includes(record.status)) throw Error("This Hunting Cache has already been used or is unavailable");
    const issuer = "cache_place:" + id2, same3 = (a, b) => a.dimension === b.dimension && a.x === b.x && a.y === b.y && a.z === b.z;
    const checkMember = (draft) => {
      if (!draftTeam(draft, record.teamId).members.some((m) => m.accountId === actor)) throw Error("Only a member of the winning team can use this item");
    };
    const step = (action, run) => {
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { actor, target: target2, action }, now: now2 }, (draft) => {
        checkMember(draft);
        const saved = validate(draft.data(id2), id2);
        run(saved);
        saved.revision++;
        draft.state(id2, validate(saved, id2));
        return { saved: true };
      });
    };
    port2.guard();
    if (record.status === "COLLECTED") {
      step("begin", (saved) => {
        if (saved.status !== "COLLECTED") throw Error("Another cache placement started");
        saved.status = "PLACING";
        saved.placement = { owner: actor, target: { ...target2 } };
      });
      port2.fill();
    } else if (!record.placement || !same3(record.placement.target, target2) || record.placement.owner !== actor) throw Error("This cache has a saved placement at another position");
    if (!port2.verify()) throw Error("Chest contents need review at the original position. The cache item is retained.");
    if (!record.placement?.verified) step("verify", (saved) => {
      if (saved.status !== "PLACING" || !saved.placement || !same3(saved.placement.target, target2)) throw Error("Cache position changed");
      saved.placement.verified = true;
    });
    step("finish", (saved) => {
      if (saved.status !== "PLACING" || !saved.placement?.verified) throw Error("Cache verification missing");
      saved.status = "DELIVERED";
      saved.deliveredAt = now2;
    });
    port2.consume();
  }
  /** Native read-only observation of every saved destination; no observation
   * may create, repair, replace or redeliver any missing part of the prize. */
  acknowledgeObserved(owner, id2, manifest, now2) {
    time(now2);
    const current2 = this.record(id2);
    if (current2.recipient !== owner || current2.deliveryManifest !== manifest) throw Error("Cache observation does not match its saved delivery");
    if (current2.status === "DELIVERED" || current2.status === "COLLECTED") return;
    if (!["INTENT", "HELD"].includes(current2.status)) throw Error("Cache observation does not match its saved delivery");
    const issuer = `cache_observed:${id2}`;
    this.gateway.transact({ issuer, sequence: 1, body: { owner }, now: now2 }, (draft) => {
      draft.account(owner);
      const record = validate(draft.data(id2), id2);
      if (record.recipient !== owner || !["INTENT", "HELD"].includes(record.status) || record.deliveryManifest !== manifest) throw Error("Cache observation changed");
      record.status = record.format ? "COLLECTED" : "DELIVERED";
      if (!record.format) record.deliveredAt = now2;
      record.revision++;
      draft.state(id2, record);
      return { acknowledged: true };
    });
  }
};

// source/server-addons/economy/src/runtime/weekly_cache.ts
import { ItemStack, Potions } from "@minecraft/server";

// source/server-addons/economy/src/core/market_listing.ts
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
    const current2 = total(base, quantity, offers);
    if (current2 < previous) throw Error("A larger checkout cannot cost less than a smaller checkout");
    previous = current2;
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
  for (const copy2 of catalog.stock) {
    if (!copy2 || typeof copy2.copyId !== "string" || !copy2.copyId || copy2.copyId.length > 128 || copyIds.has(copy2.copyId) || !Array.isArray(copy2.escrowSlotKeys) || copy2.escrowSlotKeys.length !== catalog.components.length) throw Error("Every stock copy needs one distinct custody address per component");
    copyIds.add(copy2.copyId);
    for (const key2 of copy2.escrowSlotKeys) {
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

// source/server-addons/economy/src/core/market_recovery.ts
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
  const cargo = { version: 1, name: catalog.name, components: clone2(catalog.components), pieces: catalog.stock.flatMap((copy2) => copy2.escrowSlotKeys.map((escrowSlotKey, component) => ({ copyId: copy2.copyId, component, escrowSlotKey, count: catalog.components[component].quantity, delivered: 0, phase: "PENDING" }))) };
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

// source/server-addons/economy/src/core/types.ts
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
  constructor(code, message, context2) {
    super(message);
    this.code = code;
    this.context = context2;
    this.name = "EconomyError";
  }
};
function ok(value) {
  return { ok: true, value };
}
function fail(code, message, context2) {
  return { ok: false, error: new EconomyError(code, message, context2) };
}

// source/server-addons/economy/src/core/cow_runtime.mjs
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
function getCachedSubtree(storagePort, pageKey2, checksum, depth) {
  const cache = getStoreCache(storagePort);
  if (!cache) return null;
  const cacheKey = `${pageKey2}:${checksum || ""}:${depth ?? ""}`;
  return cache.get(cacheKey) || null;
}
function setCachedSubtree(storagePort, pageKey2, checksum, depth, keys) {
  const cache = getStoreCache(storagePort);
  if (!cache) return;
  if (cache.size >= MAX_SUBTREE_CACHE_SIZE) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
  const cacheKey = `${pageKey2}:${checksum || ""}:${depth ?? ""}`;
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
          const { segKey, recordKey: recordKey2 } = p.segments[p.segIndex];
          this.pinnedKeys.add(segKey);
          p.leafKeys.push(segKey);
          verifySegmentIntegrity(this.storagePort, segKey, recordKey2);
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
              const { segKey, recordKey: recordKey2 } = segmentsToVerify[segIdx];
              this.pinnedKeys.add(segKey);
              leafKeys.push(segKey);
              verifySegmentIntegrity(this.storagePort, segKey, recordKey2);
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
function clearVerifiedPageCache(storagePort = null, pageKey2 = null) {
  if (typeof storagePort === "string") {
    pageKey2 = storagePort;
    storagePort = null;
  }
  if (storagePort) {
    const cache = getStorePageCache(storagePort);
    if (pageKey2) {
      cache.delete(pageKey2);
    } else {
      cache.clear();
      clearReachablePageCache(storagePort);
    }
  } else {
    for (const ref of activeCaches) {
      const c = ref.deref();
      if (c) {
        if (pageKey2) c.delete(pageKey2);
        else c.clear();
      } else {
        activeCaches.delete(ref);
      }
    }
    if (pageKey2) {
      fallbackPageCache.delete(pageKey2);
    } else {
      fallbackPageCache.clear();
      clearReachablePageCache();
    }
  }
}
function cacheVerifiedPage(storagePortOrKey, pageKeyOrNode, nodeOrChecksum, checksum = null) {
  let storagePort = null;
  let pageKey2, node, chk;
  if (typeof storagePortOrKey === "string") {
    pageKey2 = storagePortOrKey;
    node = pageKeyOrNode;
    chk = nodeOrChecksum;
  } else {
    storagePort = storagePortOrKey;
    pageKey2 = pageKeyOrNode;
    node = nodeOrChecksum;
    chk = checksum;
  }
  if (pageKey2 && node) {
    const cache = getStorePageCache(storagePort);
    if (cache.size >= MAX_PAGE_CACHE_SIZE) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
    cache.set(pageKey2, { node: deepFreeze(node), checksum: chk });
  }
}
function loadVerifiedPage(storagePort, pageKey2, expectedChecksum, expectedDepth) {
  const storeCache = getStorePageCache(storagePort);
  if (storeCache.has(pageKey2)) {
    const cached = storeCache.get(pageKey2);
    if (expectedChecksum && cached.checksum && cached.checksum !== expectedChecksum) {
      throw new Error(`STORAGE_ERROR: Checksum mismatch on cached page '${pageKey2}' (expected ${expectedChecksum}, got ${cached.checksum})`);
    }
    if (expectedDepth !== void 0 && cached.node && cached.node.depth !== expectedDepth) {
      throw new Error(`STORAGE_ERROR: Depth mismatch on cached page '${pageKey2}' (expected ${expectedDepth}, got ${cached.node.depth})`);
    }
    return cached.node;
  }
  const raw = storagePort.loadShard(pageKey2);
  if (raw === null) {
    throw new Error(`STORAGE_ERROR: Missing tree page '${pageKey2}'`);
  }
  const actualBytes = utf8ByteLength(raw);
  if (actualBytes > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
    throw new Error(`STORAGE_ERROR: Page '${pageKey2}' exceeds 16KiB ceiling (${actualBytes} > ${COW_CONSTANTS.MAX_PAGE_CEILING_BYTES})`);
  }
  if (actualBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(`STORAGE_ERROR: Page '${pageKey2}' exceeds property limit (${actualBytes} > 29999)`);
  }
  const actualChecksum = computeChecksum2(raw);
  if (expectedChecksum && actualChecksum !== expectedChecksum) {
    throw new Error(
      `STORAGE_ERROR: Checksum mismatch on page '${pageKey2}' (expected ${expectedChecksum}, got ${actualChecksum})`
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`STORAGE_ERROR: Corrupted JSON in page '${pageKey2}': ${err}`);
  }
  if (expectedDepth !== void 0 && parsed.depth !== expectedDepth) {
    throw new Error(`STORAGE_ERROR: Depth mismatch on page '${pageKey2}' (expected ${expectedDepth}, got ${parsed.depth})`);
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
  storeCache.set(pageKey2, { node: parsed, checksum: actualChecksum });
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
  const pageKey2 = keyAllocator.allocatePageKey(generation, raw, "econ_p", checksum);
  let keyRangeEnd = "";
  let count3 = 0;
  if (node.type === "cow_leaf") {
    count3 = node.entries.length;
    keyRangeEnd = count3 > 0 ? node.entries[count3 - 1].key : "";
  } else {
    count3 = node.children.reduce((acc, c) => acc + c.count, 0);
    keyRangeEnd = node.children.length > 0 ? node.children[node.children.length - 1].keyRangeEnd : "";
  }
  if (timing) {
    timing.serializeHashMs = (timing.serializeHashMs || 0) + Math.max(0, safeNow() - tStart);
  }
  deepFreeze(node);
  return { pageKey: pageKey2, raw, byteLength, checksum, count: count3, keyRangeEnd, node };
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
function lookupRecordInTree(storagePort, rootDesc, recordKey2) {
  if (!rootDesc || !rootDesc.pageKey) return null;
  let pageKey2 = rootDesc.pageKey;
  let expectedChecksum = rootDesc.checksum;
  let expectedDepth = rootDesc.depth;
  while (true) {
    const node = loadVerifiedPage(storagePort, pageKey2, expectedChecksum, expectedDepth);
    if (node.type === "cow_leaf") {
      const found = node.entries.find((e) => e.key === recordKey2);
      return found ? found : null;
    }
    if (node.type === "cow_index") {
      const child = node.children.find((c) => recordKey2 <= c.keyRangeEnd);
      if (!child) {
        const lastChild = node.children[node.children.length - 1];
        if (!lastChild) return null;
        pageKey2 = lastChild.pageKey;
        expectedChecksum = lastChild.checksum;
        expectedDepth = node.depth - 1;
      } else {
        pageKey2 = child.pageKey;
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
  function traverse(pageKey2, checksum, depth) {
    const node = loadVerifiedPage(storagePort, pageKey2, checksum, depth);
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
  function updateSubtree(pageKey2, checksum, depth, mutMap) {
    const node = loadVerifiedPage(storagePort, pageKey2, checksum, depth);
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
function cacheRecordEntry(keyAllocator, recordKey2, entry) {
  const cache = getAllocatorRecordCache(keyAllocator);
  if (cache.has(recordKey2)) {
    cache.delete(recordKey2);
  }
  cache.set(recordKey2, entry);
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
function computeRecordChecksumWithCheckpoints(recordKey2, raw, keyAllocator = null) {
  if (typeof raw !== "string") {
    throw new TypeError("raw payload must be a string");
  }
  const len = raw.length;
  const imul = Math.imul;
  const key2 = typeof recordKey2 === "string" ? recordKey2 : "";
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
function splitRawRecordIntoChunks(raw, recordKey2, cachedRecord = null) {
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
        recordKey: recordKey2,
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
          recordKey: recordKey2,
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
function segmentRecord(recordKey2, record, generation, keyAllocator, existingDescriptor = null, storagePort = null, options = null) {
  let raw;
  let totalBytes;
  let totalChecksum;
  if (options && typeof options.encodedPayload === "string") {
    raw = options.encodedPayload;
    totalBytes = typeof options.byteLength === "number" ? options.byteLength : utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey2, raw, keyAllocator);
  } else {
    COW_COUNTERS.encodeCount++;
    raw = JSON.stringify(record);
    totalBytes = utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey2, raw, keyAllocator);
  }
  const segCache = COW_OPTIMIZATIONS.factorA ? getAllocatorSegmentEncodings(keyAllocator) : null;
  const cachedRecord = COW_OPTIMIZATIONS.factorA && segCache ? segCache.get(recordKey2) : null;
  const rawChunks = splitRawRecordIntoChunks(raw, recordKey2, cachedRecord);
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
        recordKey: recordKey2,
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
          `SEGMENTATION_ERROR: Segment ${i} for record ${recordKey2} exceeds ${COW_CONSTANTS.MAX_SEGMENT_BYTES} bytes (${segBytes})`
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
    if (segCache.has(recordKey2)) segCache.delete(recordKey2);
    segCache.set(recordKey2, {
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
    key: recordKey2,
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
function resolveAuthoritativeRecord(gateway, prefix, key2, candidate) {
  if (!candidate) return null;
  if (candidate.isSegmented) {
    const hydrated = gateway.getRecord(prefix, key2);
    if (!hydrated) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Failed to resolve segmented record ${prefix}:${key2}`);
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
          const pending2 = newAcc.pendingCoins ?? 0;
          if (!Number.isSafeInteger(pending2) || pending2 < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${accId}: ${pending2} [${label}]`);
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
        const pending2 = acc.pendingCoins ?? 0;
        if (!Number.isSafeInteger(pending2) || pending2 < 0) {
          throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${acc.accountId}: ${pending2} [${label}]`);
        }
        C += acc.coins + pending2;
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
      const pending2 = acc.pendingCoins ?? 0;
      if (!Number.isSafeInteger(pending2) || pending2 < 0) {
        throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${acc.accountId}: ${pending2} [${label}]`);
      }
      C += acc.coins + pending2;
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
        const recordKey2 = this._extractRecordKey(prefix, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey2,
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
          const entryObj = { key: recordKey2, data: clonedRec };
          Object.defineProperty(entryObj, "_bytes", {
            value: 18 + utf8ByteLength(recordKey2) + encodedBytes,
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
        const recordKey2 = this._extractRecordKey(prefix, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey2,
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
          const entryObj = { key: recordKey2, data: clonedRec };
          Object.defineProperty(entryObj, "_bytes", {
            value: 18 + utf8ByteLength(recordKey2) + encodedBytes,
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
    let key2 = null;
    switch (prefix) {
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
      throw new TypeError(`Record in ${prefix} missing required unique identifier string key: ${JSON.stringify(record).slice(0, 80)}`);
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
  getRecord(prefix, key2) {
    if (this.activeDraft) {
      if (this.activeDraft.dirtyRecords.has(prefix)) {
        const draftCat = this.activeDraft.dirtyRecords.get(prefix);
        if (draftCat.has(key2)) {
          return draftCat.get(key2);
        }
      }
      if (this.activeDraft.intentRecords.has(prefix)) {
        const intentCat = this.activeDraft.intentRecords.get(prefix);
        if (intentCat.has(key2)) {
          return intentCat.get(key2);
        }
      }
    }
    const catMap = this.cache.get(prefix);
    if (catMap && catMap.has(key2)) {
      let cached = catMap.get(key2);
      if (cached && cached.isSegmented) {
        cached = deepFreeze3(reassembleSegmentedRecord(cached, this.storagePort));
        catMap.set(key2, cached);
      }
      return cached;
    }
    const root = this.activeDraft?.intentRoot || this.activeMasterRoot;
    if (root && root.categoryRoots && root.categoryRoots[prefix]) {
      const catDesc = root.categoryRoots[prefix];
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
  stageIntentRecord(prefix, key2, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.intentRecords.has(prefix)) {
      this.activeDraft.intentRecords.set(prefix, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.intentRecords.get(prefix).set(key2, null);
      this.activeDraft.preEncoded?.delete(`intent:${prefix}:${key2}`);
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
    this.activeDraft.intentRecords.get(prefix).set(key2, cloned);
    this.activeDraft.preEncoded?.set(`intent:${prefix}:${key2}`, { raw, byteLength });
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
  stageRecord(prefix, key2, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.dirtyRecords.has(prefix)) {
      this.activeDraft.dirtyRecords.set(prefix, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.dirtyRecords.get(prefix).set(key2, null);
      this.activeDraft.preEncoded?.delete(`final:${prefix}:${key2}`);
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
    this.activeDraft.dirtyRecords.get(prefix).set(key2, cloned);
    this.activeDraft.preEncoded?.set(`final:${prefix}:${key2}`, { raw, byteLength });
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
      for (const [key2, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key2, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`intent:${prefix}:${key2}`);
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
              value: 18 + utf8ByteLength(key2) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key2, entryObj);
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
      for (const [key2, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key2, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`final:${prefix}:${key2}`);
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
              value: 18 + utf8ByteLength(key2) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key2, entryObj);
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

// source/server-addons/economy/src/core/financial_state.ts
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

// source/server-addons/economy/src/core/auction_calendar.ts
var item = (id2, amount = 1, enchantments) => ({ typeId: `minecraft:${id2}`, amount, ...enchantments ? { enchantments } : {} });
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
function crownMinimumBid(current2) {
  if (!Number.isSafeInteger(current2) || current2 < 0) throw new Error("Invalid current auction bid");
  const result = current2 === 0 ? 10 : current2 + Math.max(2, Math.ceil(current2 / 20));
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

// source/server-addons/economy/src/core/cow_storage.ts
var CATEGORIES = ["econ_acc", "econ_stl", "econ_lot", "econ_rec", "econ_op"];
var ID_FIELDS = ["accountId", "stallId", "lotId", "recoveryId", "opId"];
var clone3 = (value) => JSON.parse(JSON.stringify(value));
var CowLedgerStorage = class {
  constructor(port2, validate2) {
    this.port = port2;
    this.validate = validate2;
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
    for (const account2 of data.accounts) {
      liabilities += account2.coins + account2.pendingCoins;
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
        const key2 = record[ID_FIELDS[index2]];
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
    CATEGORIES.forEach((category, index2) => {
      const present = /* @__PURE__ */ new Set();
      for (const record of categories[category]) {
        const key2 = record[ID_FIELDS[index2]];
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
    for (const id2 of gateway.cache.get("econ_hold")?.keys() ?? []) if (!holdIds.has(id2)) stage("econ_hold", id2, null);
    const crownIds = /* @__PURE__ */ new Set();
    for (const record of crownRecords) {
      crownIds.add(record.id);
      if (JSON.stringify(gateway.getRecord("econ_auction", record.id)) !== JSON.stringify(record)) stage("econ_auction", record.id, record);
    }
    for (const id2 of gateway.cache.get("econ_auction")?.keys() ?? []) if (!crownIds.has(id2)) stage("econ_auction", id2, null);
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
      for (const account2 of data.accounts) {
        const old = gateway.getRecord("econ_acc", account2.accountId);
        if (!old || account2.coins !== old.coins || account2.pendingCoins !== old.pendingCoins) {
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

// source/server-addons/economy/src/core/sale_receipts.ts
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
function appendCompletedSale(account2, receipt) {
  const fields = validatedSalesFields(account2);
  const sequence = checkedCoinSum([fields.salesCompletionSequence, 1], "sale sequence");
  const completed = { ...receipt, completionSequence: sequence };
  Object.assign(account2, fields, {
    salesCompletionSequence: sequence,
    recentSales: [...fields.recentSales, completed].slice(-20),
    unreadSaleCount: checkedCoinSum([fields.unreadSaleCount, 1], "unread sales"),
    unreadSaleGrossCoins: checkedCoinSum([fields.unreadSaleGrossCoins, receipt.grossCoins], "unread gross"),
    unreadSaleTaxCoins: checkedCoinSum([fields.unreadSaleTaxCoins, receipt.taxCoins], "unread tax"),
    unreadSaleNetCoins: checkedCoinSum([fields.unreadSaleNetCoins, receipt.netCoins], "unread net"),
    unreadSaleRebateCoins: checkedCoinSum([fields.unreadSaleRebateCoins, receipt.charterRebateCoins ?? 0], "unread Charter rebate")
  });
  validatedSalesFields(account2);
  return completed;
}

// source/server-addons/economy/src/core/storage.ts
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
    for (const [prefix, count3] of categories) {
      if (!Number.isSafeInteger(count3) || count3 < 0 || count3 > allKeys.length) {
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
      for (const [prefix, count3] of categories) for (let i = 0; i < count3; i++) expected.add(`${prefix}_g${meta.generation}_${i}`);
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
    const items2 = [];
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
        items2.push(validator(item2));
      }
    }
    return items2;
  }
  saveCategoryShards(prefix, generation, items2, shardBytesUsage, shardDescriptors) {
    const chunks = [];
    let currentChunk = [];
    for (const item2 of items2) {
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
      const key2 = `${prefix}_g${generation}_${i}`;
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
    if (schemaVersion === 2 && (!["ACTIVE", "DRAINING"].includes(rec.status) || !Number.isSafeInteger(rec.revision) || rec.revision < 0 || rec.stallId.length === 0 || rec.ownerAccountId.length === 0 || rec.lotIds.some((id2) => typeof id2 !== "string" || id2.length === 0) || new Set(rec.lotIds).size !== rec.lotIds.length)) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 stall ${rec.stallId}`);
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
    if (schemaVersion === 2 && (!validStatuses.includes(rec.status) || !validTypes.includes(rec.type) || !rec.opId || !Number.isSafeInteger(rec.generation) || rec.generation < 0 || !Array.isArray(rec.affectedAccounts) || rec.affectedAccounts.some((id2) => typeof id2 !== "string" || !id2))) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 operation ${rec.opId}`);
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
  constructor(port2, config) {
    this.port = port2;
    this.legacy = new LegacyStorageManager(port2, config);
    this.cow = new CowLedgerStorage(port2, (category, record) => this.legacy.validateCowRecord(category, record));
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

// source/server-addons/economy/src/runtime/item_fingerprint.ts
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
function itemFingerprint(item2) {
  return computeChecksum3(metadata(item2, true));
}

// source/server-addons/economy/src/runtime/weekly_cache.ts
var cacheItemIdentity = (item2) => {
  const potion = item2.getComponent("minecraft:potion");
  return JSON.stringify({ identity: itemIdentity(item2), amount: item2.amount, ...potion ? { potion: { effect: potion.potionEffectType.id, delivery: potion.potionDeliveryType.id, duration: potion.potionEffectType.durationTicks } } : {} });
};
function prepareHuntingCacheItems(specs = HUNTING_CACHE_ITEMS) {
  return specs.map((spec) => {
    const effectId = spec.potion === "Swiftness" ? "minecraft:swiftness" : spec.potion === "FireResistance" ? "minecraft:fire_resistance" : void 0;
    const effect = effectId ? Potions.getEffectType(effectId) : void 0;
    if (spec.potion && !effect) throw Error("Ordinary three-minute cache potion could not be verified");
    const item2 = effect ? Potions.resolve(effect, "Consume") : new ItemStack(spec.typeId, spec.amount);
    if (spec.potion) {
      const component = item2.getComponent("minecraft:potion");
      if (!effect || !component || effect.durationTicks !== 3600 || component.potionEffectType.id !== effect.id || component.potionEffectType.durationTicks !== 3600 || component.potionDeliveryType.id.replace(/^minecraft:/, "").toLowerCase() !== "consume") throw Error("Ordinary three-minute cache potion could not be verified");
    }
    if (item2.typeId !== spec.typeId || item2.amount !== spec.amount || item2.maxAmount < spec.amount || item2.nameTag || item2.getLore().length || item2.getDynamicPropertyIds().length || item2.getCanDestroy().length || item2.getCanPlaceOn().length) throw Error("Cache prize metadata differs from its plain catalog");
    const durability = item2.getComponent("minecraft:durability");
    const enchant = item2.getComponent("minecraft:enchantable");
    if (spec.typeId === "minecraft:shield" && (!durability || durability.damage !== 0) || enchant?.getEnchantments().length) throw Error("Cache shield must be plain and undamaged");
    const clone5 = item2.clone();
    if (cacheItemIdentity(clone5) !== cacheItemIdentity(item2)) throw Error("Cache prize metadata did not survive cloning");
    return clone5;
  });
}
function inventory(player) {
  const container2 = player.getComponent("minecraft:inventory")?.container;
  if (!container2 || container2.size !== 36) throw Error("A standard 36-slot player inventory is required for a cache");
  return container2;
}
function collectionItems(record) {
  if (!record.format) return prepareHuntingCacheItems();
  const token = new ItemStack("economy:hunting_cache", 1);
  token.setDynamicProperty("economy:cache_id", record.id);
  token.setLore([record.teamName + " \xB7 " + record.weekKey, "Use inside your team base"]);
  if (token.maxAmount !== 1 || token.getDynamicProperty("economy:cache_id") !== record.id) throw Error("Cache item identity unavailable");
  return [token];
}
function prepareNativeHuntingCache(player, record, allowed, nativeQualified, collector = record.recipient) {
  const items2 = collectionItems(record), container2 = inventory(player), empty = [];
  for (let slot = 0; slot < container2.size; slot++) if (!container2.getItem(slot)) empty.push(slot);
  const slots = empty.slice(0, items2.length), manifest = {
    version: 1,
    awardId: record.id,
    recipient: collector,
    source: "SERVER_WEEKLY_PRIZE",
    slots: slots.map((slot, i) => ({ slot, item: cacheItemIdentity(items2[i]) }))
  };
  return {
    awardId: record.id,
    recipient: collector,
    revision: record.revision,
    catalog: record.catalog,
    manifest: JSON.stringify(manifest),
    hasCapacity: slots.length === items2.length,
    nativeQualified,
    deliver: () => {
      if (!player.isValid || !allowed() || slots.length !== items2.length || slots.some((slot) => container2.getItem(slot))) return "NOT_DELIVERED";
      try {
        for (let i = 0; i < items2.length; i++) {
          if (!player.isValid || !allowed() || inventory(player).getItem(slots[i])) return i === 0 ? "NOT_DELIVERED" : "AMBIGUOUS";
          container2.setItem(slots[i], items2[i].clone());
          const actual = container2.getItem(slots[i]);
          if (!actual || cacheItemIdentity(actual) !== manifest.slots[i].item) return "AMBIGUOUS";
        }
        return "DELIVERED";
      } catch {
        return "AMBIGUOUS";
      }
    }
  };
}
function observeNativeHuntingCache(player, record, allowed) {
  if (!player.isValid || !allowed() || !record.deliveryManifest || !["INTENT", "HELD"].includes(record.status)) return;
  try {
    const manifest = JSON.parse(record.deliveryManifest), items2 = collectionItems(record), container2 = inventory(player);
    if (manifest.version !== 1 || manifest.awardId !== record.id || manifest.recipient !== record.recipient || manifest.source !== "SERVER_WEEKLY_PRIZE" || !Array.isArray(manifest.slots) || manifest.slots.length !== items2.length || new Set(manifest.slots.map((s) => s.slot)).size !== items2.length) return;
    for (let i = 0; i < items2.length; i++) {
      const entry = manifest.slots[i];
      if (!Number.isSafeInteger(entry.slot) || entry.slot < 0 || entry.slot >= 36 || entry.item !== cacheItemIdentity(items2[i])) return;
      const actual = container2.getItem(entry.slot);
      if (!actual || cacheItemIdentity(actual) !== entry.item) return;
    }
    return player.isValid && allowed() ? record.deliveryManifest : void 0;
  } catch {
    return;
  }
}

// source/server-addons/economy/src/gameplay/place_hunting_cache.ts
import { system as system3, world as world2 } from "@minecraft/server";
var deltas = { Up: [0, 1, 0], Down: [0, -1, 0], North: [0, 0, -1], South: [0, 0, 1], West: [-1, 0, 0], East: [1, 0, 0] };
var CARDINAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
var same = (a, b) => a.dimension === b.dimension && a.x === b.x && a.y === b.y && a.z === b.z;
function idOf(item2) {
  const id2 = item2?.typeId === "economy:hunting_cache" && item2.amount === 1 && item2.getDynamicProperty("economy:cache_id");
  return typeof id2 === "string" ? id2 : void 0;
}
function installCacheItemUse(state) {
  const cache = new WeeklyHuntingCaches(state.gateway);
  const pending2 = /* @__PURE__ */ new Map();
  let next = 0;
  const ready = () => !state.platform.bank.isMaintenance() && state.gateway.ready && state.platform.isNativeHuntingCacheQualified?.() === true;
  const interact = world2.beforeEvents.playerInteractWithBlock.subscribe((event) => {
    if (event.itemStack?.typeId !== "economy:hunting_cache") return;
    event.cancel = true;
    if (!event.isFirstEvent) return;
    const p = event.player, slot = p.selectedSlotIndex, award = idOf(event.itemStack), clicked = event.block.location, dim = p.dimension.id, delta = deltas[event.blockFace];
    system3.run(() => {
      if (!p.isValid) return;
      try {
        if (!award || !delta || !ready()) throw Error("Hunting Cache placement is unavailable.");
        const account2 = state.platform.account(p), record = cache.record(award);
        if (!record.format || !["COLLECTED", "PLACING"].includes(record.status)) throw Error("This Hunting Cache is unavailable or already used.");
        if (state.teams.member(account2).teamId !== record.teamId) throw Error("Use this inside your team base.");
        const target2 = { dimension: dim, x: clicked.x + delta[0], y: clicked.y + delta[1], z: clicked.z + delta[2] };
        if (record.placement && same(record.placement.target, { dimension: dim, ...clicked })) Object.assign(target2, clicked);
        const id2 = "cache_" + system3.currentTick + "_" + ++next;
        const row = { id: id2, player: p, account: account2, slot, award, target: target2, expires: Date.now() + 3e3 };
        pending2.set(p.id, row);
        system3.runTimeout(() => {
          if (pending2.get(p.id) === row) {
            pending2.delete(p.id);
            if (p.isValid) p.sendMessage("Use this inside your team base.");
          }
        }, 60);
        system3.sendScriptEvent("economy:cache_base_check", JSON.stringify({ version: 1, id: id2, team: teamNumber(record.teamId), target: target2, player: p.id }));
      } catch (error) {
        p.sendMessage(String(error));
      }
    });
  });
  const ack = system3.afterEvents.scriptEventReceive.subscribe((event) => {
    if (event.id !== "economy:cache_base_ack" || event.sourceType !== "Server" || event.sourceEntity || event.sourceBlock || event.message.length > 1500) return;
    let player;
    try {
      const proof = JSON.parse(event.message), row = [...pending2.values()].find((q) => q.id === proof.id);
      if (!row) return;
      player = row.player;
      pending2.delete(player.id);
      const p = player, t = row.target, dim = world2.getDimension(t.dimension), record = cache.record(row.award);
      const container2 = () => p.getComponent("minecraft:inventory")?.container;
      const block = () => {
        const result = dim.getBlock(t);
        if (!result) throw Error("Load the cache position first.");
        return result;
      };
      const expected = prepareHuntingCacheItems(cacheChestContents(record.members.length));
      const guard = () => {
        const auth = world2.scoreboard.getObjective("lc_cache_auth"), feet = p.location;
        if (!p.isValid || !ready() || proof.allowed !== true || Date.now() > row.expires || !auth || !Number.isSafeInteger(proof.boot) || proof.boot <= 0 || !Number.isSafeInteger(proof.revision) || proof.revision <= 0 || auth.getScore("boot") !== proof.boot || auth.getScore("revision") !== proof.revision || p.dimension.id !== t.dimension || !proof.feet || Math.floor(feet.x) !== proof.feet.x || Math.floor(feet.y) !== proof.feet.y || Math.floor(feet.z) !== proof.feet.z || state.platform.account(p) !== row.account || state.teams.member(row.account).teamId !== record.teamId || p.selectedSlotIndex !== row.slot || idOf(container2()?.getItem(row.slot)) !== record.id) throw Error("Use this inside your team base.");
        if (record.status === "COLLECTED") {
          if (!block().isAir || !dim.getBlock({ ...t, y: t.y - 1 })?.isSolid || !dim.getBlock({ ...t, y: t.y + 1 })?.isAir) throw Error("Choose an empty, supported chest position with room to open it.");
          for (const [dx, dz] of CARDINAL) {
            const side = dim.getBlock({ ...t, x: t.x + dx, z: t.z + dz });
            if (!side || side.typeId === "minecraft:chest") throw Error("Leave a block of space between this cache and another chest.");
          }
          if (dim.getEntities({ location: t, volume: { x: 0.999, y: 0.999, z: 0.999 } }).length) throw Error("Step clear of the chest position.");
        }
      };
      const chest = () => {
        const b = block(), c = b.getComponent("minecraft:inventory")?.container;
        if (b.typeId !== "minecraft:chest" || c?.size !== 27) throw Error("Expected a single cache chest");
        return c;
      };
      cache.place(row.account, record.id, t, Date.now(), {
        guard,
        fill: () => {
          block().setType("minecraft:chest");
          const c = chest();
          if (c.emptySlotsCount !== 27) throw Error("New cache chest is not empty");
          expected.forEach((item2, slot) => c.setItem(slot, item2));
        },
        verify: () => {
          const c = chest();
          for (let i = 0; i < c.size; i++) {
            const actual = c.getItem(i), wanted = expected[i];
            if (wanted ? !actual || cacheItemIdentity(actual) !== cacheItemIdentity(wanted) : !!actual) return false;
          }
          return true;
        },
        consume: () => {
          const c = container2();
          if (c && idOf(c.getItem(row.slot)) === record.id) c.setItem(row.slot, void 0);
        }
      });
      p.sendMessage("Your Hunting Cache is ready. Open the chest to collect the prize.");
    } catch (error) {
      if (player?.isValid) player.sendMessage(String(error));
    }
  });
  return () => {
    world2.beforeEvents.playerInteractWithBlock.unsubscribe(interact);
    system3.afterEvents.scriptEventReceive.unsubscribe(ack);
    pending2.clear();
  };
}

// source/reviews/competitive-survival-2026-10-28/native_support.ts
import { system as system4 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/storage.ts
import { world as world3 } from "@minecraft/server";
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
    const raw = world3.getDynamicProperty(_WorldStoragePort.INDEX_KEY);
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
    world3.setDynamicProperty(_WorldStoragePort.INDEX_KEY, serialized);
  }
  /** Bedrock already persists and enumerates property names. A single JSON
   * duplicate of all COW keys hits30KB long before the ledger itself is full.
   * Legacy indexes are validated before adopting native enumeration, not erased. */
  nativeIndexAvailable() {
    const mode = world3.getDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY);
    if (mode !== void 0 && mode !== "native-v1") throw new Error("Unsupported storage index mode");
    const available = typeof world3.getDynamicPropertyIds === "function";
    if (mode === "native-v1") {
      if (!available) throw new Error("Native storage enumeration is required for this world");
      return true;
    }
    this.getIndex();
    return available;
  }
  publishNativeIndexMode() {
    if (world3.getDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY) === "native-v1") return;
    world3.setDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY, "native-v1");
    if (world3.getDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY) !== "native-v1") throw new Error("Storage index mode publication unverified");
  }
  nativeKeys() {
    const ids = world3.getDynamicPropertyIds();
    if (!Array.isArray(ids) || ids.some((id2) => typeof id2 !== "string" || !id2 || id2.includes("\0")) || new Set(ids).size !== ids.length) throw new Error("Invalid native storage property enumeration");
    return ids.filter((id2) => id2.startsWith(_WorldStoragePort.PREFIX)).map((id2) => {
      const key2 = id2.slice(_WorldStoragePort.PREFIX.length);
      this.validateKey(key2);
      return key2;
    });
  }
  loadShard(key2) {
    this.validateKey(key2);
    this.nativeIndexAvailable();
    const val = world3.getDynamicProperty(_WorldStoragePort.PREFIX + key2);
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
      world3.setDynamicProperty(_WorldStoragePort.PREFIX + key2, data);
      return;
    }
    const index2 = this.getIndex();
    if (!index2.includes(key2)) {
      index2.push(key2);
      if (_WorldStoragePort.getUtf8Bytes(JSON.stringify(index2)) > _WorldStoragePort.MAX_SHARD_BYTES) {
        throw new Error("Shard index capacity exhausted before write");
      }
    }
    world3.setDynamicProperty(_WorldStoragePort.PREFIX + key2, data);
    if (!this.getIndex().includes(key2)) {
      this.saveIndex(index2);
    }
  }
  deleteShard(key2) {
    this.validateKey(key2);
    if (this.nativeIndexAvailable()) {
      this.publishNativeIndexMode();
      world3.setDynamicProperty(_WorldStoragePort.PREFIX + key2, void 0);
      return;
    }
    const index2 = this.getIndex();
    world3.setDynamicProperty(_WorldStoragePort.PREFIX + key2, void 0);
    if (index2.includes(key2)) {
      const updated = index2.filter((k) => k !== key2);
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

// source/reviews/competitive-survival-2026-10-28/native_support.ts
var wait = (ticks) => new Promise((resolve) => system4.runTimeout(resolve, ticks));
function assert(value, message) {
  if (!value) throw Error(message);
}
var QualificationStorage = class {
  native = new WorldStoragePort();
  prefix;
  constructor(scope) {
    assert(/^[-a-z0-9_]{1,48}$/.test(scope), "Invalid qualification storage scope");
    this.prefix = `qualification_${scope}:`;
  }
  loadShard(key2) {
    return this.native.loadShard(this.prefix + key2);
  }
  saveShard(key2, data) {
    this.native.saveShard(this.prefix + key2, data);
  }
  deleteShard(key2) {
    this.native.deleteShard(this.prefix + key2);
  }
  listShardKeys(prefix = "") {
    return this.native.listShardKeys(this.prefix + prefix).map((key2) => key2.slice(this.prefix.length));
  }
};

// source/reviews/competitive-survival-2026-10-28/placeable_cache_service.ts
var KEY = "qualification:team_cache_chest";
var target = { dimension: "minecraft:overworld", x: 166, y: 82, z: 120 };
var outside = { ...target, x: 172 };
var items = (p) => p.getComponent("minecraft:inventory").container;
var floor = (t) => ({ x: t.x, y: t.y - 1, z: t.z });
async function observe(check, message) {
  for (let i = 0; i < 70; i++) {
    if (check()) return;
    await wait(1);
  }
  throw Error(message);
}
function observeChest(point, size) {
  const block = world4.getDimension(point.dimension).getBlock(point), chest = block?.getComponent("minecraft:inventory")?.container;
  assert(block?.typeId === "minecraft:chest" && chest?.size === 27, "Expected a native single cache chest");
  const wanted = prepareHuntingCacheItems(cacheChestContents(size)), observed = [];
  for (let slot = 0; slot < 27; slot++) {
    const actual = chest.getItem(slot);
    if (slot >= wanted.length) {
      assert(!actual, "Unexpected extra item in cache chest");
      continue;
    }
    assert(actual && cacheItemIdentity(actual) === cacheItemIdentity(wanted[slot]), "Cache chest contents differ in slot " + slot);
    observed.push(cacheItemIdentity(actual));
  }
  return observed;
}
async function qualifyPlaceableCache(platform, leader, receipt) {
  let member;
  for (let i = 0; i < 400 && !member; i++) {
    member = world4.getAllPlayers().find((p) => p.name === "CacheTestClient");
    if (!member) await wait(1);
  }
  assert(member, "Loopback Bedrock client did not join");
  const client = member;
  const gateway = platform.services.gateway, bridge = teamBaseBridge(platform, gateway), teams = new TeamService(gateway, () => true, bridge), cache = new WeeklyHuntingCaches(gateway);
  const owner = platform.account(leader), other = platform.account(member), time3 = Date.UTC(2026, 10, 9, 18), seq = (actor) => gateway.nextSequence("teams:" + actor);
  const team = teams.create(owner, "Native Cache Team", "CACHE", seq(owner), time3, []).teamId;
  const week = "2026-11-08", award = "competition:cache:" + week + ":" + team;
  gateway.transact({ issuer: "qualification_cache_item", sequence: 1, body: { award }, now: time3 }, (draft) => {
    queueHuntingCache(draft, { weekKey: week, teamId: team, teamName: "Native Cache Team", leader: owner, members: [owner], createdAt: time3, format: "TEAM_CHEST" });
    return {};
  });
  const dim = world4.getDimension(target.dimension);
  await world4.tickingAreaManager.createTickingArea("cache_plot_capture", { dimension: dim, from: { x: 160, y: 64, z: 112 }, to: { x: 191, y: 100, z: 143 } });
  await wait(3);
  for (const t of [target, outside]) {
    const base = dim.getBlock(floor(t)), standing = dim.getBlock({ ...floor(t), x: t.x + 1 }), space = dim.getBlock(t);
    assert(base?.isAir && standing?.isAir && space?.isAir, "Cache probe would overwrite a fixture");
    base.setType("minecraft:stone");
    standing.setType("minecraft:stone");
  }
  let plot = false, allowed = 0, denied = 0;
  const ack = system5.afterEvents.scriptEventReceive.subscribe((e) => {
    if (e.sourceType !== "Server" || e.sourceEntity || e.sourceBlock) return;
    if (e.id === "qualification:cache_plot_ready" && JSON.parse(e.message).team === teamNumber(team)) plot = true;
    if (e.id === "economy:cache_base_ack") {
      if (JSON.parse(e.message).allowed) allowed++;
      else denied++;
    }
  });
  receipt.cacheInteractions = [];
  receipt.cacheRequests = 0;
  const events = world4.beforeEvents.playerInteractWithBlock.subscribe((e) => {
    if (e.player.id === client.id) receipt.cacheInteractions.push({ block: e.block.location, item: e.itemStack?.typeId, first: e.isFirstEvent, face: e.blockFace });
  });
  const requests = system5.afterEvents.scriptEventReceive.subscribe((e) => {
    if (e.id === "economy:cache_base_check") receipt.cacheRequests++;
  });
  const stop = installCacheItemUse({ platform, gateway, teams });
  const prior = platform.isNativeHuntingCacheQualified;
  platform.isNativeHuntingCacheQualified = () => true;
  try {
    system5.sendScriptEvent("qualification:cache_plot", JSON.stringify({ team: teamNumber(team), owner: leader.name }));
    await observe(() => plot, "Native cache fixture missing from the real Land Claim authority");
    bridge.publish();
    const record = cache.record(award), plan = prepareNativeHuntingCache(leader, record, () => leader.isValid, true, owner);
    assert(cache.claim(owner, award, plan, time3) === "COLLECTED", "Cache did not issue a single actual item");
    const slot = JSON.parse(plan.manifest).slots[0].slot;
    const token = items(leader).getItem(slot);
    assert(token?.typeId === "economy:hunting_cache" && token.amount === 1 && token.maxAmount === 1, "Wrong cache token");
    const free2 = Array.from({ length: 9 }, (_, i) => i).find((i) => !items(member).getItem(i));
    assert(free2 !== void 0, "Native cache recipient needs an empty hotbar slot");
    items(leader).moveItem(slot, free2, items(member));
    member.selectedSlotIndex = free2;
    await wait(2);
    assert(items(member).getItem(free2)?.typeId === "economy:hunting_cache" && !items(leader).getItem(slot), "Cache transfer failed to move the actual token");
    const use = async (t) => {
      member.teleport({ x: t.x + 1.5, y: t.y, z: t.z + 0.5 }, { dimension: dim });
      await wait(32);
      const point = floor(t), support = dim.getBlock(point);
      support.setType("minecraft:andesite");
      await wait(2);
      support.setType("minecraft:stone");
      await wait(4);
      const prior2 = receipt.cacheInteractions.length;
      client.sendMessage("QUALIFICATION_CLICK " + JSON.stringify({ ...point, slot: free2 }));
      await observe(() => receipt.cacheInteractions.length > prior2, "No native held-item interaction from the loopback client");
      const e = receipt.cacheInteractions[prior2];
      assert(e.first && e.face === Direction.Up && e.item === "economy:hunting_cache" && e.block.x === point.x && e.block.y === point.y && e.block.z === point.z, "Expected a real first use of the held cache on the selected support");
    };
    await use(target);
    await wait(6);
    assert(cache.record(award).status === "COLLECTED" && dim.getBlock(target)?.isAir && items(member).getItem(free2)?.typeId === token.typeId, "Outsider consumed a cache or changed the chest cell");
    teams.invite(owner, other, seq(owner), time3);
    teams.join(other, team, seq(other), time3, []);
    bridge.publish();
    await use(outside);
    await observe(() => denied > 0, "Land Claim never denied the out-of-base native interaction");
    assert(dim.getBlock(outside)?.isAir && cache.record(award).status === "COLLECTED" && items(member).getItem(free2)?.typeId === token.typeId, "Outside placement consumed the cache");
    await use(target);
    await observe(() => cache.record(award).status === "DELIVERED", "Native placement did not finish");
    assert(allowed > 0 && !items(member).getItem(free2), "Placement lacks Land Claim authorization or token consumption");
    const contents = observeChest(target, 1);
    assert(contents.length === 7, "Wrong frozen single-player recipe");
    const checkpoint = { team, award, target, member: other, contents };
    world4.setDynamicProperty(KEY, JSON.stringify(checkpoint));
    assert(world4.getDynamicProperty(KEY) === JSON.stringify(checkpoint), "Placeable cache checkpoint not durable");
    receipt.cachePlotSeeded = true;
    receipt.checks.nativePlaceableCacheMemberAndBase = true;
    receipt.checks.nativePlaceableCacheSingleChest = true;
  } finally {
    world4.beforeEvents.playerInteractWithBlock.unsubscribe(events);
    system5.afterEvents.scriptEventReceive.unsubscribe(requests);
    stop();
    platform.isNativeHuntingCacheQualified = prior;
    system5.afterEvents.scriptEventReceive.unsubscribe(ack);
  }
}

// source/reviews/competitive-survival-2026-10-28/competitive_market_capture.ts
import { world as world26, system as system18, GameMode, PlayerPermissionLevel as PlayerPermissionLevel4, BlockPermutation as BlockPermutation8 } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";

// source/server-addons/economy/src/gameplay/stall_selection.ts
import { system as system8, world as world11, TextPrimitive } from "@minecraft/server";

// source/server-addons/economy/src/gameplay/ui/menu.ts
import { ActionFormData, FormCancelationReason, MessageFormData } from "@minecraft/server-ui";
var TONE = { success: "\xA7a", warning: "\xA76", error: "\xA7c", value: "\xA7e", muted: "\xA77", text: "\xA7f" };
var WORDS = { back: "Back", close: "Close", cancel: "Cancel", next: "Next page", previous: "Previous page" };
var TITLE_MAX = 32;
var LABEL_MAX = 28;
function tone(kind, text) {
  return `${TONE[kind]}${text}\xA7r`;
}
function plain(text) {
  return text.replace(/§./g, "").replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim();
}
function truncate(text, max) {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, Math.max(1, max - 1)).join("") + "\u2026";
}
function menuTitle(area, screen) {
  const a = plain(area), s = screen ? plain(screen) : "";
  return truncate(s ? `${a} \xB7 ${s}` : a, TITLE_MAX);
}
var ROLE_ORDER = { primary: 0, secondary: 1, destructive: 2 };
function orderButtons(buttons) {
  return buttons.map((b, i) => ({ b, i })).sort((x, y) => ROLE_ORDER[x.b.role ?? "secondary"] - ROLE_ORDER[y.b.role ?? "secondary"] || x.i - y.i).map((x) => x.b);
}
function buttonText(button) {
  const label = truncate(plain(button.label), LABEL_MAX);
  const head = button.role === "destructive" ? tone("error", label) : label;
  return button.detail ? `${head}
${tone("muted", truncate(plain(button.detail), LABEL_MAX + 8))}` : head;
}
function buildMenu(spec) {
  const form = new ActionFormData().title(menuTitle(spec.area, spec.screen));
  const fullTitle = [spec.area, spec.screen].filter(Boolean).map((t) => plain(t)).join(" \xB7 ");
  const body = [...Array.from(fullTitle).length > TITLE_MAX ? [fullTitle] : [], ...spec.body ?? []];
  if (spec.pager && spec.pager.pages > 1) body.push(tone("muted", `Page ${spec.pager.page + 1} of ${spec.pager.pages}`));
  for (const b of spec.buttons) {
    const label = plain(b.label), detail = b.detail ? plain(b.detail) : "";
    if (Array.from(label).length > LABEL_MAX || Array.from(detail).length > LABEL_MAX + 8) body.push(detail ? `${label} \xB7 ${detail}` : label);
  }
  if (body.length) form.body(body.join("\n"));
  const ids = [];
  for (const b of orderButtons(spec.buttons)) {
    form.button(buttonText(b), b.icon ?? "textures/items/paper");
    ids.push(b.id);
  }
  if (spec.pager && spec.pager.page > 0) {
    form.button(WORDS.previous, "textures/ui/arrow_left");
    ids.push("previous");
  }
  if (spec.pager && spec.pager.page < spec.pager.pages - 1) {
    form.button(WORDS.next, "textures/ui/arrow_right");
    ids.push("next");
  }
  const exit = spec.exit ?? "back";
  if (exit !== "none") {
    form.button(exit === "close" ? WORDS.close : WORDS.back, exit === "close" ? "textures/ui/cancel" : "textures/ui/arrow_left");
    ids.push("exit");
  }
  return { form, ids };
}
function cancelKind(response) {
  return response.cancelationReason === FormCancelationReason.UserBusy ? "busy" : "closed";
}
async function showMenu(player, spec) {
  const { form, ids } = buildMenu(spec);
  const response = await form.show(player);
  if (response.canceled || response.selection === void 0) return { kind: cancelKind(response) };
  const id2 = ids[response.selection];
  return id2 === void 0 ? { kind: "closed" } : { kind: "selected", id: id2 };
}

// source/server-addons/economy/src/gameplay/bank_access.ts
import { EquipmentSlot } from "@minecraft/server";
var BANK_CARD_OWNER_PROPERTY = "economy:card_owner";
function hasAccountBankCard(player, accountId) {
  try {
    const owns = (item2) => item2?.typeId === "economy:bank_card" && item2.getDynamicProperty(BANK_CARD_OWNER_PROPERTY) === accountId;
    const inventory3 = player.getComponent("minecraft:inventory")?.container;
    if (inventory3) {
      for (let slot = 0; slot < inventory3.size; slot++) if (owns(inventory3.getItem(slot))) return true;
    }
    return owns(player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Offhand));
  } catch {
    return false;
  }
}
function requireBankAccess(player, platform) {
  if (platform.engine.getConfig?.()?.storageBackend !== "cow") return true;
  const accountId = platform.account(player);
  if (platform.engine.isAccountFenced?.(accountId)) {
    player.sendMessage("\xA7e[Central Bank] Your account has unresolved recovery. If you disconnected during combat, your saved consequence must finish first; contact an operator if it is held.");
    return false;
  }
  if (!platform.engine.getAccount(accountId)?.bankCardActivated) {
    player.sendMessage("\xA7e[Central Bank] Visit a teller and activate your Server Card for free before using this service.");
    return false;
  }
  if (!hasAccountBankCard(player, accountId)) {
    player.sendMessage("\xA7e[Central Bank] Carry your activated Server Card anywhere in your inventory or offhand. Visit a teller for a free replacement.");
    return false;
  }
  return true;
}

// source/server-addons/economy/src/runtime/stall_placement.ts
import { BlockPermutation as BlockPermutation3, world as world10 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/layout.ts
var BANK_LAYOUT = {
  "verified": true,
  "name": "economy:bank_empty",
  "structureHash": "5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84",
  "dimensions": {
    "width": 33,
    "height": 32,
    "length": 37
  },
  "centroidOffset": {
    "x": 16,
    "y": 0,
    "z": 18
  },
  "shulkers": [
    {
      "id": "retail_x3_y1_z15",
      "x": 3,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x3_y1_z17",
      "x": 3,
      "y": 1,
      "z": 17,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 17
      }
    },
    {
      "id": "retail_x3_y1_z18",
      "x": 3,
      "y": 1,
      "z": 18,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 18
      }
    },
    {
      "id": "retail_x3_y1_z20",
      "x": 3,
      "y": 1,
      "z": 20,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 20
      }
    },
    {
      "id": "retail_x5_y1_z15",
      "x": 5,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 5,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x6_y1_z15",
      "x": 6,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 6,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x8_y1_z15",
      "x": 8,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 8,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x9_y1_z16",
      "x": 9,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 9,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x13_y1_z16",
      "x": 13,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 13,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x17_y1_z26",
      "x": 17,
      "y": 1,
      "z": 26,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 17,
        "y": 2,
        "z": 26
      }
    },
    {
      "id": "retail_x21_y1_z16",
      "x": 21,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 21,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x29_y1_z16",
      "x": 29,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 29,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x31_y1_z16",
      "x": 31,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x31_y1_z17",
      "x": 31,
      "y": 1,
      "z": 17,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 17
      }
    },
    {
      "id": "retail_x31_y1_z18",
      "x": 31,
      "y": 1,
      "z": 18,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 18
      }
    },
    {
      "id": "retail_x31_y1_z20",
      "x": 31,
      "y": 1,
      "z": 20,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 20
      }
    },
    {
      "id": "retail_x22_y2_z15",
      "x": 22,
      "y": 2,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 22,
        "y": 3,
        "z": 15
      }
    },
    {
      "id": "retail_x24_y2_z15",
      "x": 24,
      "y": 2,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 24,
        "y": 3,
        "z": 15
      }
    },
    {
      "id": "retail_x3_y1_z21",
      "x": 3,
      "y": 1,
      "z": 21,
      "blockType": "economy:market_stall"
    },
    {
      "id": "retail_x3_y1_z24",
      "x": 3,
      "y": 1,
      "z": 24,
      "blockType": "economy:market_stall"
    }
  ],
  "tellers": [
    {
      "typeId": "economy:teller",
      "x": 11.5,
      "y": 1,
      "z": 12.5
    },
    {
      "typeId": "economy:teller",
      "x": 15.5,
      "y": 1,
      "z": 12.5
    },
    {
      "typeId": "economy:teller",
      "x": 19.5,
      "y": 1,
      "z": 12.5
    },
    {
      "typeId": "economy:teller",
      "x": 23.5,
      "y": 1,
      "z": 12.5
    },
    {
      "typeId": "economy:teller",
      "x": 27.5,
      "y": 1,
      "z": 12.5
    }
  ],
  "displays": [],
  "terminals": [
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 25
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 25
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 25
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 25
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 25
    },
    {
      "typeId": "economy:job_board",
      "x": 3,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 4,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 5,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 6,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 7,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 8,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 3,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 4,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 5,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 6,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 7,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 8,
      "y": 4,
      "z": 15
    }
  ],
  "overlay": [
    {
      "x": 3,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 17,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 17,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 18,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 18,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 20,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 20,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 5,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 5,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 6,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 6,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 8,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 8,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 9,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 9,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 13,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 13,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 17,
      "y": 1,
      "z": 26,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 17,
      "y": 2,
      "z": 26,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 2
      }
    },
    {
      "x": 21,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 21,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 29,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 29,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 17,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 17,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 18,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 18,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 20,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 20,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 22,
      "y": 2,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 22,
      "y": 3,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 24,
      "y": 2,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 24,
      "y": 3,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 21,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 1,
      "z": 24,
      "typeId": "economy:market_stall",
      "states": {}
    }
  ],
  "layoutVersion": 2,
  "storagePairs": [
    {
      "a": {
        "x": 22,
        "y": 13,
        "z": 9
      },
      "b": {
        "x": 22,
        "y": 13,
        "z": 10
      },
      "facing": 5,
      "approach": {
        "x": 23,
        "y": 13,
        "z": 9
      },
      "stallId": "retail_x3_y1_z15",
      "unitId": "s01A"
    },
    {
      "a": {
        "x": 22,
        "y": 13,
        "z": 18
      },
      "b": {
        "x": 22,
        "y": 13,
        "z": 19
      },
      "facing": 5,
      "approach": {
        "x": 23,
        "y": 13,
        "z": 18
      },
      "stallId": "retail_x3_y1_z15",
      "unitId": "s01B"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 25
      },
      "b": {
        "x": 23,
        "y": 13,
        "z": 26
      },
      "facing": 5,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 25
      },
      "stallId": "retail_x3_y1_z15",
      "unitId": "s01C"
    },
    {
      "a": {
        "x": 19,
        "y": 13,
        "z": 14
      },
      "b": {
        "x": 20,
        "y": 13,
        "z": 14
      },
      "facing": 2,
      "approach": {
        "x": 19,
        "y": 13,
        "z": 13
      },
      "stallId": "retail_x3_y1_z17",
      "unitId": "s02A"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 19
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 20
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x3_y1_z17",
      "unitId": "s02B"
    },
    {
      "a": {
        "x": 17,
        "y": 13,
        "z": 15
      },
      "b": {
        "x": 18,
        "y": 13,
        "z": 15
      },
      "facing": 2,
      "approach": {
        "x": 17,
        "y": 13,
        "z": 14
      },
      "stallId": "retail_x3_y1_z17",
      "unitId": "s02C"
    },
    {
      "a": {
        "x": 18,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 19,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 18,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x3_y1_z18",
      "unitId": "s03A"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 14
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 15
      },
      "facing": 5,
      "approach": {
        "x": 16,
        "y": 13,
        "z": 14
      },
      "stallId": "retail_x3_y1_z18",
      "unitId": "s03B"
    },
    {
      "a": {
        "x": 14,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 14,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x3_y1_z18",
      "unitId": "s03C"
    },
    {
      "a": {
        "x": 9,
        "y": 13,
        "z": 11
      },
      "b": {
        "x": 10,
        "y": 13,
        "z": 11
      },
      "facing": 2,
      "approach": {
        "x": 9,
        "y": 13,
        "z": 10
      },
      "stallId": "retail_x3_y1_z20",
      "unitId": "s04A"
    },
    {
      "a": {
        "x": 6,
        "y": 13,
        "z": 11
      },
      "b": {
        "x": 7,
        "y": 13,
        "z": 11
      },
      "facing": 2,
      "approach": {
        "x": 6,
        "y": 13,
        "z": 10
      },
      "stallId": "retail_x3_y1_z20",
      "unitId": "s04B"
    },
    {
      "a": {
        "x": 10,
        "y": 13,
        "z": 3
      },
      "b": {
        "x": 10,
        "y": 13,
        "z": 4
      },
      "facing": 5,
      "approach": {
        "x": 11,
        "y": 13,
        "z": 3
      },
      "stallId": "retail_x3_y1_z20",
      "unitId": "s04C"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 10
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 11
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 10
      },
      "stallId": "retail_x5_y1_z15",
      "unitId": "s05A"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 5,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 4,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x5_y1_z15",
      "unitId": "s05B"
    },
    {
      "a": {
        "x": 11,
        "y": 13,
        "z": 20
      },
      "b": {
        "x": 12,
        "y": 13,
        "z": 20
      },
      "facing": 2,
      "approach": {
        "x": 11,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x5_y1_z15",
      "unitId": "s05C"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 9
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 10
      },
      "facing": 5,
      "approach": {
        "x": 16,
        "y": 13,
        "z": 9
      },
      "stallId": "retail_x6_y1_z15",
      "unitId": "s06A"
    },
    {
      "a": {
        "x": 11,
        "y": 13,
        "z": 12
      },
      "b": {
        "x": 12,
        "y": 13,
        "z": 12
      },
      "facing": 2,
      "approach": {
        "x": 11,
        "y": 13,
        "z": 11
      },
      "stallId": "retail_x6_y1_z15",
      "unitId": "s06B"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 13
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 14
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 13
      },
      "stallId": "retail_x6_y1_z15",
      "unitId": "s06C"
    },
    {
      "a": {
        "x": 9,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 10,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 9,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x8_y1_z15",
      "unitId": "s07A"
    },
    {
      "a": {
        "x": 25,
        "y": 13,
        "z": 26
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 26
      },
      "facing": 2,
      "approach": {
        "x": 25,
        "y": 13,
        "z": 25
      },
      "stallId": "retail_x8_y1_z15",
      "unitId": "s07B"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 17
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 18
      },
      "facing": 5,
      "approach": {
        "x": 27,
        "y": 13,
        "z": 17
      },
      "stallId": "retail_x8_y1_z15",
      "unitId": "s07C"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 3
      },
      "b": {
        "x": 23,
        "y": 13,
        "z": 4
      },
      "facing": 5,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 3
      },
      "stallId": "retail_x9_y1_z16",
      "unitId": "s08A"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 20
      },
      "b": {
        "x": 23,
        "y": 13,
        "z": 21
      },
      "facing": 5,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 20
      },
      "stallId": "retail_x9_y1_z16",
      "unitId": "s08B"
    },
    {
      "a": {
        "x": 28,
        "y": 13,
        "z": 20
      },
      "b": {
        "x": 29,
        "y": 13,
        "z": 20
      },
      "facing": 2,
      "approach": {
        "x": 28,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x9_y1_z16",
      "unitId": "s08C"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 14
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 15
      },
      "facing": 5,
      "approach": {
        "x": 27,
        "y": 13,
        "z": 14
      },
      "stallId": "retail_x13_y1_z16",
      "unitId": "s09A"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 10
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 11
      },
      "facing": 5,
      "approach": {
        "x": 27,
        "y": 13,
        "z": 10
      },
      "stallId": "retail_x13_y1_z16",
      "unitId": "s09B"
    },
    {
      "a": {
        "x": 7,
        "y": 13,
        "z": 20
      },
      "b": {
        "x": 8,
        "y": 13,
        "z": 20
      },
      "facing": 2,
      "approach": {
        "x": 7,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x13_y1_z16",
      "unitId": "s09C"
    },
    {
      "a": {
        "x": 24,
        "y": 13,
        "z": 9
      },
      "b": {
        "x": 25,
        "y": 13,
        "z": 9
      },
      "facing": 2,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 8
      },
      "stallId": "retail_x17_y1_z26",
      "unitId": "s10A"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 16
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 17
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 16
      },
      "stallId": "retail_x17_y1_z26",
      "unitId": "s10B"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 6
      },
      "b": {
        "x": 23,
        "y": 13,
        "z": 7
      },
      "facing": 5,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x17_y1_z26",
      "unitId": "s10C"
    },
    {
      "a": {
        "x": 28,
        "y": 13,
        "z": 9
      },
      "b": {
        "x": 29,
        "y": 13,
        "z": 9
      },
      "facing": 2,
      "approach": {
        "x": 28,
        "y": 13,
        "z": 8
      },
      "stallId": "retail_x21_y1_z16",
      "unitId": "s11A"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 4
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 5
      },
      "facing": 5,
      "approach": {
        "x": 16,
        "y": 13,
        "z": 4
      },
      "stallId": "retail_x21_y1_z16",
      "unitId": "s11B"
    },
    {
      "a": {
        "x": 13,
        "y": 13,
        "z": 4
      },
      "b": {
        "x": 13,
        "y": 13,
        "z": 5
      },
      "facing": 5,
      "approach": {
        "x": 14,
        "y": 13,
        "z": 4
      },
      "stallId": "retail_x21_y1_z16",
      "unitId": "s11C"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 24
      },
      "b": {
        "x": 27,
        "y": 13,
        "z": 24
      },
      "facing": 2,
      "approach": {
        "x": 26,
        "y": 13,
        "z": 23
      },
      "stallId": "retail_x29_y1_z16",
      "unitId": "s12A"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 3
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 4
      },
      "facing": 5,
      "approach": {
        "x": 27,
        "y": 13,
        "z": 3
      },
      "stallId": "retail_x29_y1_z16",
      "unitId": "s12B"
    },
    {
      "a": {
        "x": 17,
        "y": 13,
        "z": 4
      },
      "b": {
        "x": 17,
        "y": 13,
        "z": 5
      },
      "facing": 5,
      "approach": {
        "x": 18,
        "y": 13,
        "z": 4
      },
      "stallId": "retail_x29_y1_z16",
      "unitId": "s12C"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 27,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 26,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x31_y1_z16",
      "unitId": "s13A"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 23
      },
      "b": {
        "x": 24,
        "y": 13,
        "z": 23
      },
      "facing": 2,
      "approach": {
        "x": 23,
        "y": 13,
        "z": 22
      },
      "stallId": "retail_x31_y1_z16",
      "unitId": "s13B"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 12
      },
      "b": {
        "x": 16,
        "y": 13,
        "z": 12
      },
      "facing": 2,
      "approach": {
        "x": 15,
        "y": 13,
        "z": 11
      },
      "stallId": "retail_x31_y1_z16",
      "unitId": "s13C"
    },
    {
      "a": {
        "x": 20,
        "y": 13,
        "z": 5
      },
      "b": {
        "x": 21,
        "y": 13,
        "z": 5
      },
      "facing": 2,
      "approach": {
        "x": 20,
        "y": 13,
        "z": 4
      },
      "stallId": "retail_x31_y1_z17",
      "unitId": "s14A"
    },
    {
      "a": {
        "x": 25,
        "y": 13,
        "z": 19
      },
      "b": {
        "x": 25,
        "y": 13,
        "z": 20
      },
      "facing": 5,
      "approach": {
        "x": 26,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x31_y1_z17",
      "unitId": "s14B"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 22
      },
      "b": {
        "x": 27,
        "y": 13,
        "z": 22
      },
      "facing": 2,
      "approach": {
        "x": 26,
        "y": 13,
        "z": 21
      },
      "stallId": "retail_x31_y1_z17",
      "unitId": "s14C"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 18
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 19
      },
      "facing": 5,
      "approach": {
        "x": 16,
        "y": 13,
        "z": 18
      },
      "stallId": "retail_x31_y1_z18",
      "unitId": "s15A"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 26
      },
      "b": {
        "x": 5,
        "y": 13,
        "z": 26
      },
      "facing": 2,
      "approach": {
        "x": 4,
        "y": 13,
        "z": 25
      },
      "stallId": "retail_x31_y1_z18",
      "unitId": "s15B"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 23
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 24
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 23
      },
      "stallId": "retail_x31_y1_z18",
      "unitId": "s15C"
    },
    {
      "a": {
        "x": 9,
        "y": 13,
        "z": 26
      },
      "b": {
        "x": 10,
        "y": 13,
        "z": 26
      },
      "facing": 2,
      "approach": {
        "x": 9,
        "y": 13,
        "z": 25
      },
      "stallId": "retail_x31_y1_z20",
      "unitId": "s16A"
    },
    {
      "a": {
        "x": 7,
        "y": 13,
        "z": 23
      },
      "b": {
        "x": 7,
        "y": 13,
        "z": 24
      },
      "facing": 5,
      "approach": {
        "x": 8,
        "y": 13,
        "z": 23
      },
      "stallId": "retail_x31_y1_z20",
      "unitId": "s16B"
    },
    {
      "a": {
        "x": 9,
        "y": 13,
        "z": 23
      },
      "b": {
        "x": 9,
        "y": 13,
        "z": 24
      },
      "facing": 5,
      "approach": {
        "x": 10,
        "y": 13,
        "z": 23
      },
      "stallId": "retail_x31_y1_z20",
      "unitId": "s16C"
    },
    {
      "a": {
        "x": 18,
        "y": 20,
        "z": 17
      },
      "b": {
        "x": 19,
        "y": 20,
        "z": 17
      },
      "facing": 2,
      "approach": {
        "x": 18,
        "y": 20,
        "z": 16
      },
      "stallId": "retail_x22_y2_z15",
      "unitId": "s17A"
    },
    {
      "a": {
        "x": 17,
        "y": 20,
        "z": 8
      },
      "b": {
        "x": 17,
        "y": 20,
        "z": 9
      },
      "facing": 5,
      "approach": {
        "x": 18,
        "y": 20,
        "z": 8
      },
      "stallId": "retail_x22_y2_z15",
      "unitId": "s17B"
    },
    {
      "a": {
        "x": 24,
        "y": 20,
        "z": 7
      },
      "b": {
        "x": 25,
        "y": 20,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 24,
        "y": 20,
        "z": 6
      },
      "stallId": "retail_x22_y2_z15",
      "unitId": "s17C"
    },
    {
      "a": {
        "x": 18,
        "y": 20,
        "z": 4
      },
      "b": {
        "x": 18,
        "y": 20,
        "z": 5
      },
      "facing": 5,
      "approach": {
        "x": 19,
        "y": 20,
        "z": 4
      },
      "stallId": "retail_x24_y2_z15",
      "unitId": "s18A"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 18
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 19
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 18
      },
      "stallId": "retail_x24_y2_z15",
      "unitId": "s18B"
    },
    {
      "a": {
        "x": 21,
        "y": 20,
        "z": 26
      },
      "b": {
        "x": 22,
        "y": 20,
        "z": 26
      },
      "facing": 2,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 25
      },
      "stallId": "retail_x24_y2_z15",
      "unitId": "s18C"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 10
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 11
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 10
      },
      "stallId": "retail_x3_y1_z21",
      "unitId": "s19A"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 3
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 4
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 3
      },
      "stallId": "retail_x3_y1_z21",
      "unitId": "s19B"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 21
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 22
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 21
      },
      "stallId": "retail_x3_y1_z21",
      "unitId": "s19C"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 13
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 14
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 13
      },
      "stallId": "retail_x3_y1_z24",
      "unitId": "s20A"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 6
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 7
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 6
      },
      "stallId": "retail_x3_y1_z24",
      "unitId": "s20B"
    },
    {
      "a": {
        "x": 21,
        "y": 20,
        "z": 16
      },
      "b": {
        "x": 22,
        "y": 20,
        "z": 16
      },
      "facing": 2,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 15
      },
      "stallId": "retail_x3_y1_z24",
      "unitId": "s20C"
    }
  ],
  "staffMinY": 6,
  "enforceStateBinding": true,
  "sourceStructureHash": "e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe",
  "registrationAnchors": [
    {
      "x": 2,
      "y": 0,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 0,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 2,
      "y": 0,
      "z": 34,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 0,
      "z": 34,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 2,
      "y": 12,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 12,
      "z": 26,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 2,
      "y": 19,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 19,
      "z": 26,
      "typeId": "minecraft:quartz_block"
    }
  ]
};

// source/server-addons/economy/src/runtime/bank_setup_layout.ts
var BANK_SETUP_TEMPLATE_SHA256 = "5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84";
var BANK_SETUP_BAYS = [{ "bayNumber": 1, "stallId": "retail_x3_y1_z15", "units": [{ "a": { "x": 11, "y": 13, "z": 4 }, "b": { "x": 12, "y": 13, "z": 4 }, "facing": 3, "unitId": "s01A", "role": "market1" }, { "a": { "x": 11, "y": 14, "z": 4 }, "b": { "x": 12, "y": 14, "z": 4 }, "facing": 3, "unitId": "s01B", "role": "market2" }, { "a": { "x": 11, "y": 15, "z": 4 }, "b": { "x": 12, "y": 15, "z": 4 }, "facing": 3, "unitId": "s01C", "role": "market3" }, { "a": { "x": 11, "y": 16, "z": 4 }, "b": { "x": 12, "y": 16, "z": 4 }, "facing": 3, "unitId": "s01J", "role": "job" }] }, { "bayNumber": 2, "stallId": "retail_x3_y1_z17", "units": [{ "a": { "x": 14, "y": 13, "z": 5 }, "b": { "x": 15, "y": 13, "z": 5 }, "facing": 3, "unitId": "s02A", "role": "market1" }, { "a": { "x": 14, "y": 14, "z": 5 }, "b": { "x": 15, "y": 14, "z": 5 }, "facing": 3, "unitId": "s02B", "role": "market2" }, { "a": { "x": 14, "y": 15, "z": 5 }, "b": { "x": 15, "y": 15, "z": 5 }, "facing": 3, "unitId": "s02C", "role": "market3" }, { "a": { "x": 14, "y": 16, "z": 5 }, "b": { "x": 15, "y": 16, "z": 5 }, "facing": 3, "unitId": "s02J", "role": "job" }] }, { "bayNumber": 3, "stallId": "retail_x3_y1_z18", "units": [{ "a": { "x": 5, "y": 13, "z": 6 }, "b": { "x": 6, "y": 13, "z": 6 }, "facing": 3, "unitId": "s03A", "role": "market1" }, { "a": { "x": 5, "y": 14, "z": 6 }, "b": { "x": 6, "y": 14, "z": 6 }, "facing": 3, "unitId": "s03B", "role": "market2" }, { "a": { "x": 5, "y": 15, "z": 6 }, "b": { "x": 6, "y": 15, "z": 6 }, "facing": 3, "unitId": "s03C", "role": "market3" }, { "a": { "x": 5, "y": 16, "z": 6 }, "b": { "x": 6, "y": 16, "z": 6 }, "facing": 3, "unitId": "s03J", "role": "job" }] }, { "bayNumber": 4, "stallId": "retail_x3_y1_z20", "units": [{ "a": { "x": 9, "y": 13, "z": 6 }, "b": { "x": 10, "y": 13, "z": 6 }, "facing": 3, "unitId": "s04A", "role": "market1" }, { "a": { "x": 9, "y": 14, "z": 6 }, "b": { "x": 10, "y": 14, "z": 6 }, "facing": 3, "unitId": "s04B", "role": "market2" }, { "a": { "x": 9, "y": 15, "z": 6 }, "b": { "x": 10, "y": 15, "z": 6 }, "facing": 3, "unitId": "s04C", "role": "market3" }, { "a": { "x": 9, "y": 16, "z": 6 }, "b": { "x": 10, "y": 16, "z": 6 }, "facing": 3, "unitId": "s04J", "role": "job" }] }, { "bayNumber": 5, "stallId": "retail_x5_y1_z15", "units": [{ "a": { "x": 12, "y": 13, "z": 6 }, "b": { "x": 13, "y": 13, "z": 6 }, "facing": 3, "unitId": "s05A", "role": "market1" }, { "a": { "x": 12, "y": 14, "z": 6 }, "b": { "x": 13, "y": 14, "z": 6 }, "facing": 3, "unitId": "s05B", "role": "market2" }, { "a": { "x": 12, "y": 15, "z": 6 }, "b": { "x": 13, "y": 15, "z": 6 }, "facing": 3, "unitId": "s05C", "role": "market3" }, { "a": { "x": 12, "y": 16, "z": 6 }, "b": { "x": 13, "y": 16, "z": 6 }, "facing": 3, "unitId": "s05J", "role": "job" }] }, { "bayNumber": 6, "stallId": "retail_x6_y1_z15", "units": [{ "a": { "x": 9, "y": 13, "z": 9 }, "b": { "x": 10, "y": 13, "z": 9 }, "facing": 3, "unitId": "s06A", "role": "market1" }, { "a": { "x": 9, "y": 14, "z": 9 }, "b": { "x": 10, "y": 14, "z": 9 }, "facing": 3, "unitId": "s06B", "role": "market2" }, { "a": { "x": 9, "y": 15, "z": 9 }, "b": { "x": 10, "y": 15, "z": 9 }, "facing": 3, "unitId": "s06C", "role": "market3" }, { "a": { "x": 9, "y": 16, "z": 9 }, "b": { "x": 10, "y": 16, "z": 9 }, "facing": 3, "unitId": "s06J", "role": "job" }] }, { "bayNumber": 7, "stallId": "retail_x8_y1_z15", "units": [{ "a": { "x": 15, "y": 13, "z": 9 }, "b": { "x": 16, "y": 13, "z": 9 }, "facing": 3, "unitId": "s07A", "role": "market1" }, { "a": { "x": 15, "y": 14, "z": 9 }, "b": { "x": 16, "y": 14, "z": 9 }, "facing": 3, "unitId": "s07B", "role": "market2" }, { "a": { "x": 15, "y": 15, "z": 9 }, "b": { "x": 16, "y": 15, "z": 9 }, "facing": 3, "unitId": "s07C", "role": "market3" }, { "a": { "x": 15, "y": 16, "z": 9 }, "b": { "x": 16, "y": 16, "z": 9 }, "facing": 3, "unitId": "s07J", "role": "job" }] }, { "bayNumber": 8, "stallId": "retail_x9_y1_z16", "units": [{ "a": { "x": 4, "y": 13, "z": 10 }, "b": { "x": 5, "y": 13, "z": 10 }, "facing": 3, "unitId": "s08A", "role": "market1" }, { "a": { "x": 4, "y": 14, "z": 10 }, "b": { "x": 5, "y": 14, "z": 10 }, "facing": 3, "unitId": "s08B", "role": "market2" }, { "a": { "x": 4, "y": 15, "z": 10 }, "b": { "x": 5, "y": 15, "z": 10 }, "facing": 3, "unitId": "s08C", "role": "market3" }, { "a": { "x": 4, "y": 16, "z": 10 }, "b": { "x": 5, "y": 16, "z": 10 }, "facing": 3, "unitId": "s08J", "role": "job" }] }, { "bayNumber": 9, "stallId": "retail_x13_y1_z16", "units": [{ "a": { "x": 15, "y": 13, "z": 11 }, "b": { "x": 16, "y": 13, "z": 11 }, "facing": 3, "unitId": "s09A", "role": "market1" }, { "a": { "x": 15, "y": 14, "z": 11 }, "b": { "x": 16, "y": 14, "z": 11 }, "facing": 3, "unitId": "s09B", "role": "market2" }, { "a": { "x": 15, "y": 15, "z": 11 }, "b": { "x": 16, "y": 15, "z": 11 }, "facing": 3, "unitId": "s09C", "role": "market3" }, { "a": { "x": 15, "y": 16, "z": 11 }, "b": { "x": 16, "y": 16, "z": 11 }, "facing": 3, "unitId": "s09J", "role": "job" }] }, { "bayNumber": 10, "stallId": "retail_x17_y1_z26", "units": [{ "a": { "x": 4, "y": 13, "z": 12 }, "b": { "x": 5, "y": 13, "z": 12 }, "facing": 3, "unitId": "s10A", "role": "market1" }, { "a": { "x": 4, "y": 14, "z": 12 }, "b": { "x": 5, "y": 14, "z": 12 }, "facing": 3, "unitId": "s10B", "role": "market2" }, { "a": { "x": 4, "y": 15, "z": 12 }, "b": { "x": 5, "y": 15, "z": 12 }, "facing": 3, "unitId": "s10C", "role": "market3" }, { "a": { "x": 4, "y": 16, "z": 12 }, "b": { "x": 5, "y": 16, "z": 12 }, "facing": 3, "unitId": "s10J", "role": "job" }] }, { "bayNumber": 11, "stallId": "retail_x21_y1_z16", "units": [{ "a": { "x": 15, "y": 13, "z": 13 }, "b": { "x": 16, "y": 13, "z": 13 }, "facing": 3, "unitId": "s11A", "role": "market1" }, { "a": { "x": 15, "y": 14, "z": 13 }, "b": { "x": 16, "y": 14, "z": 13 }, "facing": 3, "unitId": "s11B", "role": "market2" }, { "a": { "x": 15, "y": 15, "z": 13 }, "b": { "x": 16, "y": 15, "z": 13 }, "facing": 3, "unitId": "s11C", "role": "market3" }, { "a": { "x": 15, "y": 16, "z": 13 }, "b": { "x": 16, "y": 16, "z": 13 }, "facing": 3, "unitId": "s11J", "role": "job" }] }, { "bayNumber": 12, "stallId": "retail_x29_y1_z16", "units": [{ "a": { "x": 16, "y": 13, "z": 17 }, "b": { "x": 17, "y": 13, "z": 17 }, "facing": 3, "unitId": "s12A", "role": "market1" }, { "a": { "x": 16, "y": 14, "z": 17 }, "b": { "x": 17, "y": 14, "z": 17 }, "facing": 3, "unitId": "s12B", "role": "market2" }, { "a": { "x": 16, "y": 15, "z": 17 }, "b": { "x": 17, "y": 15, "z": 17 }, "facing": 3, "unitId": "s12C", "role": "market3" }, { "a": { "x": 16, "y": 16, "z": 17 }, "b": { "x": 17, "y": 16, "z": 17 }, "facing": 3, "unitId": "s12J", "role": "job" }] }, { "bayNumber": 13, "stallId": "retail_x31_y1_z16", "units": [{ "a": { "x": 5, "y": 13, "z": 19 }, "b": { "x": 6, "y": 13, "z": 19 }, "facing": 3, "unitId": "s13A", "role": "market1" }, { "a": { "x": 5, "y": 14, "z": 19 }, "b": { "x": 6, "y": 14, "z": 19 }, "facing": 3, "unitId": "s13B", "role": "market2" }, { "a": { "x": 5, "y": 15, "z": 19 }, "b": { "x": 6, "y": 15, "z": 19 }, "facing": 3, "unitId": "s13C", "role": "market3" }, { "a": { "x": 5, "y": 16, "z": 19 }, "b": { "x": 6, "y": 16, "z": 19 }, "facing": 3, "unitId": "s13J", "role": "job" }] }, { "bayNumber": 14, "stallId": "retail_x31_y1_z17", "units": [{ "a": { "x": 8, "y": 13, "z": 19 }, "b": { "x": 9, "y": 13, "z": 19 }, "facing": 3, "unitId": "s14A", "role": "market1" }, { "a": { "x": 8, "y": 14, "z": 19 }, "b": { "x": 9, "y": 14, "z": 19 }, "facing": 3, "unitId": "s14B", "role": "market2" }, { "a": { "x": 8, "y": 15, "z": 19 }, "b": { "x": 9, "y": 15, "z": 19 }, "facing": 3, "unitId": "s14C", "role": "market3" }, { "a": { "x": 8, "y": 16, "z": 19 }, "b": { "x": 9, "y": 16, "z": 19 }, "facing": 3, "unitId": "s14J", "role": "job" }] }, { "bayNumber": 15, "stallId": "retail_x31_y1_z18", "units": [{ "a": { "x": 14, "y": 13, "z": 20 }, "b": { "x": 15, "y": 13, "z": 20 }, "facing": 3, "unitId": "s15A", "role": "market1" }, { "a": { "x": 14, "y": 14, "z": 20 }, "b": { "x": 15, "y": 14, "z": 20 }, "facing": 3, "unitId": "s15B", "role": "market2" }, { "a": { "x": 14, "y": 15, "z": 20 }, "b": { "x": 15, "y": 15, "z": 20 }, "facing": 3, "unitId": "s15C", "role": "market3" }, { "a": { "x": 14, "y": 16, "z": 20 }, "b": { "x": 15, "y": 16, "z": 20 }, "facing": 3, "unitId": "s15J", "role": "job" }] }, { "bayNumber": 16, "stallId": "retail_x31_y1_z20", "units": [{ "a": { "x": 4, "y": 13, "z": 23 }, "b": { "x": 5, "y": 13, "z": 23 }, "facing": 3, "unitId": "s16A", "role": "market1" }, { "a": { "x": 4, "y": 14, "z": 23 }, "b": { "x": 5, "y": 14, "z": 23 }, "facing": 3, "unitId": "s16B", "role": "market2" }, { "a": { "x": 4, "y": 15, "z": 23 }, "b": { "x": 5, "y": 15, "z": 23 }, "facing": 3, "unitId": "s16C", "role": "market3" }, { "a": { "x": 4, "y": 16, "z": 23 }, "b": { "x": 5, "y": 16, "z": 23 }, "facing": 3, "unitId": "s16J", "role": "job" }] }, { "bayNumber": 17, "stallId": "retail_x22_y2_z15", "units": [{ "a": { "x": 7, "y": 13, "z": 23 }, "b": { "x": 8, "y": 13, "z": 23 }, "facing": 3, "unitId": "s17A", "role": "market1" }, { "a": { "x": 7, "y": 14, "z": 23 }, "b": { "x": 8, "y": 14, "z": 23 }, "facing": 3, "unitId": "s17B", "role": "market2" }, { "a": { "x": 7, "y": 15, "z": 23 }, "b": { "x": 8, "y": 15, "z": 23 }, "facing": 3, "unitId": "s17C", "role": "market3" }, { "a": { "x": 7, "y": 16, "z": 23 }, "b": { "x": 8, "y": 16, "z": 23 }, "facing": 3, "unitId": "s17J", "role": "job" }] }, { "bayNumber": 18, "stallId": "retail_x24_y2_z15", "units": [{ "a": { "x": 4, "y": 13, "z": 25 }, "b": { "x": 5, "y": 13, "z": 25 }, "facing": 3, "unitId": "s18A", "role": "market1" }, { "a": { "x": 4, "y": 14, "z": 25 }, "b": { "x": 5, "y": 14, "z": 25 }, "facing": 3, "unitId": "s18B", "role": "market2" }, { "a": { "x": 4, "y": 15, "z": 25 }, "b": { "x": 5, "y": 15, "z": 25 }, "facing": 3, "unitId": "s18C", "role": "market3" }, { "a": { "x": 4, "y": 16, "z": 25 }, "b": { "x": 5, "y": 16, "z": 25 }, "facing": 3, "unitId": "s18J", "role": "job" }] }, { "bayNumber": 19, "stallId": "retail_x3_y1_z21", "units": [{ "a": { "x": 7, "y": 13, "z": 25 }, "b": { "x": 8, "y": 13, "z": 25 }, "facing": 3, "unitId": "s19A", "role": "market1" }, { "a": { "x": 7, "y": 14, "z": 25 }, "b": { "x": 8, "y": 14, "z": 25 }, "facing": 3, "unitId": "s19B", "role": "market2" }, { "a": { "x": 7, "y": 15, "z": 25 }, "b": { "x": 8, "y": 15, "z": 25 }, "facing": 3, "unitId": "s19C", "role": "market3" }, { "a": { "x": 7, "y": 16, "z": 25 }, "b": { "x": 8, "y": 16, "z": 25 }, "facing": 3, "unitId": "s19J", "role": "job" }] }, { "bayNumber": 20, "stallId": "retail_x3_y1_z24", "units": [{ "a": { "x": 10, "y": 13, "z": 25 }, "b": { "x": 11, "y": 13, "z": 25 }, "facing": 3, "unitId": "s20A", "role": "market1" }, { "a": { "x": 10, "y": 14, "z": 25 }, "b": { "x": 11, "y": 14, "z": 25 }, "facing": 3, "unitId": "s20B", "role": "market2" }, { "a": { "x": 10, "y": 15, "z": 25 }, "b": { "x": 11, "y": 15, "z": 25 }, "facing": 3, "unitId": "s20C", "role": "market3" }, { "a": { "x": 10, "y": 16, "z": 25 }, "b": { "x": 11, "y": 16, "z": 25 }, "facing": 3, "unitId": "s20J", "role": "job" }] }, { "bayNumber": 21, "stallId": "retail_island_a_west_01", "units": [{ "unitId": "s21A", "role": "market1", "a": { "x": 23, "y": 13, "z": 3 }, "b": { "x": 24, "y": 13, "z": 3 }, "facing": 3 }, { "unitId": "s21B", "role": "market2", "a": { "x": 23, "y": 14, "z": 3 }, "b": { "x": 24, "y": 14, "z": 3 }, "facing": 3 }, { "unitId": "s21C", "role": "market3", "a": { "x": 23, "y": 15, "z": 3 }, "b": { "x": 24, "y": 15, "z": 3 }, "facing": 3 }, { "unitId": "s21J", "role": "job", "a": { "x": 23, "y": 16, "z": 3 }, "b": { "x": 24, "y": 16, "z": 3 }, "facing": 3 }] }, { "bayNumber": 22, "stallId": "retail_island_a_west_02", "units": [{ "unitId": "s22A", "role": "market1", "a": { "x": 26, "y": 13, "z": 3 }, "b": { "x": 26, "y": 13, "z": 4 }, "facing": 4 }, { "unitId": "s22B", "role": "market2", "a": { "x": 26, "y": 14, "z": 3 }, "b": { "x": 26, "y": 14, "z": 4 }, "facing": 4 }, { "unitId": "s22C", "role": "market3", "a": { "x": 26, "y": 15, "z": 3 }, "b": { "x": 26, "y": 15, "z": 4 }, "facing": 4 }, { "unitId": "s22J", "role": "job", "a": { "x": 26, "y": 16, "z": 3 }, "b": { "x": 26, "y": 16, "z": 4 }, "facing": 4 }] }, { "bayNumber": 23, "stallId": "retail_island_a_west_03", "units": [{ "unitId": "s23A", "role": "market1", "a": { "x": 29, "y": 13, "z": 8 }, "b": { "x": 30, "y": 13, "z": 8 }, "facing": 3 }, { "unitId": "s23B", "role": "market2", "a": { "x": 29, "y": 14, "z": 8 }, "b": { "x": 30, "y": 14, "z": 8 }, "facing": 3 }, { "unitId": "s23C", "role": "market3", "a": { "x": 29, "y": 15, "z": 8 }, "b": { "x": 30, "y": 15, "z": 8 }, "facing": 3 }, { "unitId": "s23J", "role": "job", "a": { "x": 29, "y": 16, "z": 8 }, "b": { "x": 30, "y": 16, "z": 8 }, "facing": 3 }] }, { "bayNumber": 24, "stallId": "retail_island_a_west_04", "units": [{ "unitId": "s24A", "role": "market1", "a": { "x": 29, "y": 13, "z": 19 }, "b": { "x": 30, "y": 13, "z": 19 }, "facing": 3 }, { "unitId": "s24B", "role": "market2", "a": { "x": 29, "y": 14, "z": 19 }, "b": { "x": 30, "y": 14, "z": 19 }, "facing": 3 }, { "unitId": "s24C", "role": "market3", "a": { "x": 29, "y": 15, "z": 19 }, "b": { "x": 30, "y": 15, "z": 19 }, "facing": 3 }, { "unitId": "s24J", "role": "job", "a": { "x": 29, "y": 16, "z": 19 }, "b": { "x": 30, "y": 16, "z": 19 }, "facing": 3 }] }, { "bayNumber": 25, "stallId": "retail_island_a_west_05", "units": [{ "unitId": "s25A", "role": "market1", "a": { "x": 4, "y": 13, "z": 14 }, "b": { "x": 4, "y": 13, "z": 15 }, "facing": 5 }, { "unitId": "s25B", "role": "market2", "a": { "x": 4, "y": 14, "z": 14 }, "b": { "x": 4, "y": 14, "z": 15 }, "facing": 5 }, { "unitId": "s25C", "role": "market3", "a": { "x": 4, "y": 15, "z": 14 }, "b": { "x": 4, "y": 15, "z": 15 }, "facing": 5 }, { "unitId": "s25J", "role": "job", "a": { "x": 4, "y": 16, "z": 14 }, "b": { "x": 4, "y": 16, "z": 15 }, "facing": 5 }] }, { "bayNumber": 26, "stallId": "retail_island_a_east_01", "units": [{ "unitId": "s26A", "role": "market1", "a": { "x": 17, "y": 13, "z": 4 }, "b": { "x": 18, "y": 13, "z": 4 }, "facing": 3 }, { "unitId": "s26B", "role": "market2", "a": { "x": 17, "y": 14, "z": 4 }, "b": { "x": 18, "y": 14, "z": 4 }, "facing": 3 }, { "unitId": "s26C", "role": "market3", "a": { "x": 17, "y": 15, "z": 4 }, "b": { "x": 18, "y": 15, "z": 4 }, "facing": 3 }, { "unitId": "s26J", "role": "job", "a": { "x": 17, "y": 16, "z": 4 }, "b": { "x": 18, "y": 16, "z": 4 }, "facing": 3 }] }, { "bayNumber": 27, "stallId": "retail_island_a_east_02", "units": [{ "unitId": "s27A", "role": "market1", "a": { "x": 22, "y": 13, "z": 5 }, "b": { "x": 23, "y": 13, "z": 5 }, "facing": 2 }, { "unitId": "s27B", "role": "market2", "a": { "x": 22, "y": 14, "z": 5 }, "b": { "x": 23, "y": 14, "z": 5 }, "facing": 2 }, { "unitId": "s27C", "role": "market3", "a": { "x": 22, "y": 15, "z": 5 }, "b": { "x": 23, "y": 15, "z": 5 }, "facing": 2 }, { "unitId": "s27J", "role": "job", "a": { "x": 22, "y": 16, "z": 5 }, "b": { "x": 23, "y": 16, "z": 5 }, "facing": 2 }] }, { "bayNumber": 28, "stallId": "retail_island_a_east_03", "units": [{ "unitId": "s28A", "role": "market1", "a": { "x": 25, "y": 13, "z": 5 }, "b": { "x": 25, "y": 13, "z": 6 }, "facing": 4 }, { "unitId": "s28B", "role": "market2", "a": { "x": 25, "y": 14, "z": 5 }, "b": { "x": 25, "y": 14, "z": 6 }, "facing": 4 }, { "unitId": "s28C", "role": "market3", "a": { "x": 25, "y": 15, "z": 5 }, "b": { "x": 25, "y": 15, "z": 6 }, "facing": 4 }, { "unitId": "s28J", "role": "job", "a": { "x": 25, "y": 16, "z": 5 }, "b": { "x": 25, "y": 16, "z": 6 }, "facing": 4 }] }, { "bayNumber": 29, "stallId": "retail_island_a_east_04", "units": [{ "unitId": "s29A", "role": "market1", "a": { "x": 27, "y": 13, "z": 6 }, "b": { "x": 27, "y": 13, "z": 7 }, "facing": 4 }, { "unitId": "s29B", "role": "market2", "a": { "x": 27, "y": 14, "z": 6 }, "b": { "x": 27, "y": 14, "z": 7 }, "facing": 4 }, { "unitId": "s29C", "role": "market3", "a": { "x": 27, "y": 15, "z": 6 }, "b": { "x": 27, "y": 15, "z": 7 }, "facing": 4 }, { "unitId": "s29J", "role": "job", "a": { "x": 27, "y": 16, "z": 6 }, "b": { "x": 27, "y": 16, "z": 7 }, "facing": 4 }] }, { "bayNumber": 30, "stallId": "retail_island_a_east_05", "units": [{ "unitId": "s30A", "role": "market1", "a": { "x": 27, "y": 13, "z": 9 }, "b": { "x": 27, "y": 13, "z": 10 }, "facing": 4 }, { "unitId": "s30B", "role": "market2", "a": { "x": 27, "y": 14, "z": 9 }, "b": { "x": 27, "y": 14, "z": 10 }, "facing": 4 }, { "unitId": "s30C", "role": "market3", "a": { "x": 27, "y": 15, "z": 9 }, "b": { "x": 27, "y": 15, "z": 10 }, "facing": 4 }, { "unitId": "s30J", "role": "job", "a": { "x": 27, "y": 16, "z": 9 }, "b": { "x": 27, "y": 16, "z": 10 }, "facing": 4 }] }, { "bayNumber": 31, "stallId": "retail_island_b_west_01", "units": [{ "unitId": "s31A", "role": "market1", "a": { "x": 27, "y": 13, "z": 12 }, "b": { "x": 27, "y": 13, "z": 13 }, "facing": 4 }, { "unitId": "s31B", "role": "market2", "a": { "x": 27, "y": 14, "z": 12 }, "b": { "x": 27, "y": 14, "z": 13 }, "facing": 4 }, { "unitId": "s31C", "role": "market3", "a": { "x": 27, "y": 15, "z": 12 }, "b": { "x": 27, "y": 15, "z": 13 }, "facing": 4 }, { "unitId": "s31J", "role": "job", "a": { "x": 27, "y": 16, "z": 12 }, "b": { "x": 27, "y": 16, "z": 13 }, "facing": 4 }] }, { "bayNumber": 32, "stallId": "retail_island_b_west_02", "units": [{ "unitId": "s32A", "role": "market1", "a": { "x": 27, "y": 13, "z": 15 }, "b": { "x": 27, "y": 13, "z": 16 }, "facing": 4 }, { "unitId": "s32B", "role": "market2", "a": { "x": 27, "y": 14, "z": 15 }, "b": { "x": 27, "y": 14, "z": 16 }, "facing": 4 }, { "unitId": "s32C", "role": "market3", "a": { "x": 27, "y": 15, "z": 15 }, "b": { "x": 27, "y": 15, "z": 16 }, "facing": 4 }, { "unitId": "s32J", "role": "job", "a": { "x": 27, "y": 16, "z": 15 }, "b": { "x": 27, "y": 16, "z": 16 }, "facing": 4 }] }, { "bayNumber": 33, "stallId": "retail_island_b_west_03", "units": [{ "unitId": "s33A", "role": "market1", "a": { "x": 27, "y": 13, "z": 18 }, "b": { "x": 27, "y": 13, "z": 19 }, "facing": 4 }, { "unitId": "s33B", "role": "market2", "a": { "x": 27, "y": 14, "z": 18 }, "b": { "x": 27, "y": 14, "z": 19 }, "facing": 4 }, { "unitId": "s33C", "role": "market3", "a": { "x": 27, "y": 15, "z": 18 }, "b": { "x": 27, "y": 15, "z": 19 }, "facing": 4 }, { "unitId": "s33J", "role": "job", "a": { "x": 27, "y": 16, "z": 18 }, "b": { "x": 27, "y": 16, "z": 19 }, "facing": 4 }] }, { "bayNumber": 34, "stallId": "retail_island_b_west_04", "units": [{ "unitId": "s34A", "role": "market1", "a": { "x": 27, "y": 13, "z": 21 }, "b": { "x": 27, "y": 13, "z": 22 }, "facing": 4 }, { "unitId": "s34B", "role": "market2", "a": { "x": 27, "y": 14, "z": 21 }, "b": { "x": 27, "y": 14, "z": 22 }, "facing": 4 }, { "unitId": "s34C", "role": "market3", "a": { "x": 27, "y": 15, "z": 21 }, "b": { "x": 27, "y": 15, "z": 22 }, "facing": 4 }, { "unitId": "s34J", "role": "job", "a": { "x": 27, "y": 16, "z": 21 }, "b": { "x": 27, "y": 16, "z": 22 }, "facing": 4 }] }, { "bayNumber": 35, "stallId": "retail_island_b_west_05", "units": [{ "unitId": "s35A", "role": "market1", "a": { "x": 27, "y": 13, "z": 24 }, "b": { "x": 27, "y": 13, "z": 25 }, "facing": 4 }, { "unitId": "s35B", "role": "market2", "a": { "x": 27, "y": 14, "z": 24 }, "b": { "x": 27, "y": 14, "z": 25 }, "facing": 4 }, { "unitId": "s35C", "role": "market3", "a": { "x": 27, "y": 15, "z": 24 }, "b": { "x": 27, "y": 15, "z": 25 }, "facing": 4 }, { "unitId": "s35J", "role": "job", "a": { "x": 27, "y": 16, "z": 24 }, "b": { "x": 27, "y": 16, "z": 25 }, "facing": 4 }] }, { "bayNumber": 36, "stallId": "retail_island_b_east_01", "units": [{ "unitId": "s36A", "role": "market1", "a": { "x": 16, "y": 13, "z": 6 }, "b": { "x": 17, "y": 13, "z": 6 }, "facing": 2 }, { "unitId": "s36B", "role": "market2", "a": { "x": 16, "y": 14, "z": 6 }, "b": { "x": 17, "y": 14, "z": 6 }, "facing": 2 }, { "unitId": "s36C", "role": "market3", "a": { "x": 16, "y": 15, "z": 6 }, "b": { "x": 17, "y": 15, "z": 6 }, "facing": 2 }, { "unitId": "s36J", "role": "job", "a": { "x": 16, "y": 16, "z": 6 }, "b": { "x": 17, "y": 16, "z": 6 }, "facing": 2 }] }, { "bayNumber": 37, "stallId": "retail_island_b_east_02", "units": [{ "unitId": "s37A", "role": "market1", "a": { "x": 19, "y": 13, "z": 6 }, "b": { "x": 19, "y": 13, "z": 7 }, "facing": 4 }, { "unitId": "s37B", "role": "market2", "a": { "x": 19, "y": 14, "z": 6 }, "b": { "x": 19, "y": 14, "z": 7 }, "facing": 4 }, { "unitId": "s37C", "role": "market3", "a": { "x": 19, "y": 15, "z": 6 }, "b": { "x": 19, "y": 15, "z": 7 }, "facing": 4 }, { "unitId": "s37J", "role": "job", "a": { "x": 19, "y": 16, "z": 6 }, "b": { "x": 19, "y": 16, "z": 7 }, "facing": 4 }] }, { "bayNumber": 38, "stallId": "retail_island_b_east_03", "units": [{ "unitId": "s38A", "role": "market1", "a": { "x": 23, "y": 13, "z": 7 }, "b": { "x": 23, "y": 13, "z": 8 }, "facing": 5 }, { "unitId": "s38B", "role": "market2", "a": { "x": 23, "y": 14, "z": 7 }, "b": { "x": 23, "y": 14, "z": 8 }, "facing": 5 }, { "unitId": "s38C", "role": "market3", "a": { "x": 23, "y": 15, "z": 7 }, "b": { "x": 23, "y": 15, "z": 8 }, "facing": 5 }, { "unitId": "s38J", "role": "job", "a": { "x": 23, "y": 16, "z": 7 }, "b": { "x": 23, "y": 16, "z": 8 }, "facing": 5 }] }, { "bayNumber": 39, "stallId": "retail_island_b_east_04", "units": [{ "unitId": "s39A", "role": "market1", "a": { "x": 25, "y": 13, "z": 8 }, "b": { "x": 25, "y": 13, "z": 9 }, "facing": 4 }, { "unitId": "s39B", "role": "market2", "a": { "x": 25, "y": 14, "z": 8 }, "b": { "x": 25, "y": 14, "z": 9 }, "facing": 4 }, { "unitId": "s39C", "role": "market3", "a": { "x": 25, "y": 15, "z": 8 }, "b": { "x": 25, "y": 15, "z": 9 }, "facing": 4 }, { "unitId": "s39J", "role": "job", "a": { "x": 25, "y": 16, "z": 8 }, "b": { "x": 25, "y": 16, "z": 9 }, "facing": 4 }] }, { "bayNumber": 40, "stallId": "retail_island_b_east_05", "units": [{ "unitId": "s40A", "role": "market1", "a": { "x": 25, "y": 13, "z": 19 }, "b": { "x": 25, "y": 13, "z": 20 }, "facing": 4 }, { "unitId": "s40B", "role": "market2", "a": { "x": 25, "y": 14, "z": 19 }, "b": { "x": 25, "y": 14, "z": 20 }, "facing": 4 }, { "unitId": "s40C", "role": "market3", "a": { "x": 25, "y": 15, "z": 19 }, "b": { "x": 25, "y": 15, "z": 20 }, "facing": 4 }, { "unitId": "s40J", "role": "job", "a": { "x": 25, "y": 16, "z": 19 }, "b": { "x": 25, "y": 16, "z": 20 }, "facing": 4 }] }];

// source/server-addons/economy/src/runtime/bank_protection_bridge.ts
import { system as system7, ScriptEventSource } from "@minecraft/server";

// source/server-addons/economy/src/runtime/bank_setup.ts
import { world as world8, system as system6, BlockPermutation as BlockPermutation2 } from "@minecraft/server";

// source/server-addons/economy/src/core/player_storage_columns.ts
var TOTAL_COLUMNS = 20;
var MAX_COLUMNS = 40;
var UNITS_PER_COLUMN = 4;
var SLOTS_PER_DOUBLE_CHEST = 54;
var VALID_FACINGS = Object.freeze([2, 3, 4, 5]);
var COLUMN_UNIT_ROLES = Object.freeze([
  "market1",
  "market2",
  "market3",
  "job"
]);
var MARKET_ROLES = Object.freeze([
  "market1",
  "market2",
  "market3"
]);
function columnCapacity(registry) {
  if (registry.capacity !== void 0 && registry.capacity !== 20 && registry.capacity !== 40) throw new ColumnError("INVALID_REGISTRY", "Unsupported storage capacity");
  return registry.capacity ?? TOTAL_COLUMNS;
}
var VALID_BINDING_STATUSES = Object.freeze([
  "RESERVED",
  "ACTIVE",
  "HELD",
  "PENDING"
]);
var ColumnError = class extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
    this.name = "ColumnError";
  }
};
function validateColumnId(id2) {
  if (typeof id2 !== "string") {
    throw new ColumnError("INVALID_REGISTRY", "columnId must be a string");
  }
  const trimmed = id2.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || trimmed.includes("\n") || trimmed.includes("\r")) {
    throw new ColumnError("INVALID_REGISTRY", "columnId invalid format or length out of range (1..128)");
  }
  return trimmed;
}
function validateStallId(id2) {
  if (typeof id2 !== "string") {
    throw new ColumnError("INVALID_REGISTRY", "stallId must be a string");
  }
  const trimmed = id2.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || trimmed.includes("\n") || trimmed.includes("\r")) {
    throw new ColumnError("INVALID_REGISTRY", "stallId invalid format or length out of range (1..128)");
  }
  return trimmed;
}
function validateUnitId(id2) {
  if (typeof id2 !== "string") {
    throw new ColumnError("INVALID_REGISTRY", "unitId must be a string");
  }
  const trimmed = id2.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || trimmed.includes("\n") || trimmed.includes("\r")) {
    throw new ColumnError("INVALID_REGISTRY", "unitId invalid format or length out of range (1..128)");
  }
  return trimmed;
}
function coordKey(p) {
  return `${p.x},${p.y},${p.z}`;
}
function isValidIntegerCoord(p) {
  if (!p || typeof p !== "object") return false;
  const c = p;
  return typeof c.x === "number" && Number.isSafeInteger(c.x) && typeof c.y === "number" && Number.isSafeInteger(c.y) && typeof c.z === "number" && Number.isSafeInteger(c.z);
}
function validateChestPairing(a, b, facing) {
  if (!isValidIntegerCoord(a) || !isValidIntegerCoord(b)) {
    throw new ColumnError("INVALID_CHEST_PAIR", "Chest coordinates must be safe integers", { a, b });
  }
  if (!VALID_FACINGS.includes(facing)) {
    throw new ColumnError("INVALID_CHEST_PAIR", `Invalid chest facing ${facing}; must be 2, 3, 4, or 5`, { facing });
  }
  if (a.y !== b.y) {
    throw new ColumnError("INVALID_CHEST_PAIR", "Chest halves must reside on the same Y elevation", { aY: a.y, bY: b.y });
  }
  const dx = Math.abs(a.x - b.x);
  const dz = Math.abs(a.z - b.z);
  if (dx + dz !== 1) {
    throw new ColumnError("INVALID_CHEST_PAIR", "Chest halves must be directly adjacent (Manhattan distance exactly 1)", { dx, dz });
  }
  if (facing === 2 || facing === 3) {
    if (a.z !== b.z || dx !== 1) {
      throw new ColumnError("INVALID_CHEST_PAIR", `Chest facing ${facing} (North/South) requires halves side-by-side along X axis`, { a, b, facing });
    }
  } else {
    if (a.x !== b.x || dz !== 1) {
      throw new ColumnError("INVALID_CHEST_PAIR", `Chest facing ${facing} (West/East) requires halves side-by-side along Z axis`, { a, b, facing });
    }
  }
}
function validateColumnRegistry(registry) {
  if (!registry || typeof registry !== "object") {
    throw new ColumnError("INVALID_REGISTRY", "Registry must be an object");
  }
  if (registry.version !== 1) {
    throw new ColumnError("INVALID_REGISTRY", `Unsupported registry version ${registry.version}`);
  }
  if (typeof registry.bankId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(registry.bankId)) {
    throw new ColumnError("INVALID_REGISTRY", "Invalid bankId format");
  }
  if (typeof registry.dimension !== "string" || registry.dimension.trim().length === 0) {
    throw new ColumnError("INVALID_REGISTRY", "Invalid dimension string");
  }
  if (!Number.isSafeInteger(registry.revision) || registry.revision < 0) {
    throw new ColumnError("INVALID_REGISTRY", "Invalid revision; must be non-negative integer");
  }
  if (registry.phase !== "BUILDING" && registry.phase !== "READY") {
    throw new ColumnError("INVALID_REGISTRY", `Unknown registry phase: ${registry.phase}`);
  }
  if (!Array.isArray(registry.columns)) {
    throw new ColumnError("INVALID_REGISTRY", "Columns must be an array");
  }
  const capacity = columnCapacity(registry);
  if (registry.phase === "BUILDING") {
    if (registry.columns.length > capacity) {
      throw new ColumnError("INVALID_REGISTRY", `Registry exceeds maximum ${capacity} columns in BUILDING phase`, {
        count: registry.columns.length
      });
    }
  } else {
    if (registry.columns.length !== capacity) {
      throw new ColumnError("REGISTRY_NOT_READY", `READY phase requires exactly ${capacity} complete columns (found ${registry.columns.length})`, {
        count: registry.columns.length,
        required: capacity
      });
    }
  }
  const seenColumnIds = /* @__PURE__ */ new Set();
  const seenStallIds = /* @__PURE__ */ new Set();
  const seenUnitIds = /* @__PURE__ */ new Set();
  const seenCoords = /* @__PURE__ */ new Set();
  for (const col of registry.columns) {
    if (!col || typeof col !== "object") {
      throw new ColumnError("INVALID_REGISTRY", "Column specification must be an object");
    }
    const colId = validateColumnId(col.columnId);
    if (seenColumnIds.has(colId)) {
      throw new ColumnError("INVALID_REGISTRY", `Duplicate columnId: ${colId}`);
    }
    seenColumnIds.add(colId);
    const stallId = validateStallId(col.stallId);
    if (seenStallIds.has(stallId)) {
      throw new ColumnError("INVALID_REGISTRY", `Duplicate stallId: ${stallId}`);
    }
    seenStallIds.add(stallId);
    if (!Array.isArray(col.units) || col.units.length !== UNITS_PER_COLUMN) {
      throw new ColumnError("ROLE_COLLISION", `Column ${colId} must contain exactly ${UNITS_PER_COLUMN} units (3 market + 1 job)`, {
        columnId: colId,
        unitCount: Array.isArray(col.units) ? col.units.length : 0
      });
    }
    const columnRoles = /* @__PURE__ */ new Set();
    for (const unit of col.units) {
      if (!unit || typeof unit !== "object") {
        throw new ColumnError("INVALID_REGISTRY", `Invalid unit in column ${colId}`);
      }
      const unitId = validateUnitId(unit.unitId);
      if (seenUnitIds.has(unitId)) {
        throw new ColumnError("INVALID_REGISTRY", `Globally duplicate unitId: ${unitId}`);
      }
      seenUnitIds.add(unitId);
      if (!COLUMN_UNIT_ROLES.includes(unit.role)) {
        throw new ColumnError("ROLE_COLLISION", `Invalid unit role ${unit.role} in column ${colId}`, { role: unit.role });
      }
      if (columnRoles.has(unit.role)) {
        throw new ColumnError("ROLE_COLLISION", `Duplicate role ${unit.role} within column ${colId}`, { role: unit.role });
      }
      columnRoles.add(unit.role);
      validateChestPairing(unit.a, unit.b, unit.facing);
      for (const p of [unit.a, unit.b]) {
        const key2 = coordKey(p);
        if (seenCoords.has(key2)) {
          throw new ColumnError("COORDINATE_COLLISION", `Coordinate ${key2} overlaps another registered storage chest`, {
            coord: key2,
            unitId,
            columnId: colId
          });
        }
        seenCoords.add(key2);
      }
    }
    for (const requiredRole of COLUMN_UNIT_ROLES) {
      if (!columnRoles.has(requiredRole)) {
        throw new ColumnError("ROLE_COLLISION", `Column ${colId} is missing required role: ${requiredRole}`, {
          columnId: colId,
          missingRole: requiredRole
        });
      }
    }
  }
}
function validateNativeWitness(unit, witness, options) {
  if (!witness || witness.loaded !== true) {
    throw new ColumnError("STORAGE_NATIVE_UNAVAILABLE", `Native chest witness unavailable or unloaded for unit ${unit.unitId}`, {
      unitId: unit.unitId,
      error: witness?.error
    });
  }
  if (witness.size !== SLOTS_PER_DOUBLE_CHEST) {
    throw new ColumnError(
      "INVALID_CHEST_PAIR",
      `Chest unit ${unit.unitId} is not a joined 54-slot pair (found ${witness.size} slots)`,
      { unitId: unit.unitId, size: witness.size, expectedSize: SLOTS_PER_DOUBLE_CHEST }
    );
  }
  if (witness.halvesMatched !== true) {
    throw new ColumnError(
      "INVALID_CHEST_PAIR",
      `Chest unit ${unit.unitId} halves do not resolve to the same native container`,
      { unitId: unit.unitId }
    );
  }
  if (typeof witness.emptySlotsCount !== "number" || !Number.isSafeInteger(witness.emptySlotsCount) || witness.emptySlotsCount < 0 || witness.emptySlotsCount > SLOTS_PER_DOUBLE_CHEST) {
    throw new ColumnError(
      "STORAGE_NATIVE_UNAVAILABLE",
      `Chest unit ${unit.unitId} reports invalid empty slot count: ${witness.emptySlotsCount}`,
      { unitId: unit.unitId, emptySlotsCount: witness.emptySlotsCount }
    );
  }
  if (options?.requireEmpty && witness.emptySlotsCount !== SLOTS_PER_DOUBLE_CHEST) {
    throw new ColumnError(
      "STORAGE_NOT_EMPTY",
      `Unit ${unit.unitId} contains items; new column allocation requires empty containers (${witness.emptySlotsCount}/${SLOTS_PER_DOUBLE_CHEST} free slots)`,
      { unitId: unit.unitId, emptySlotsCount: witness.emptySlotsCount, expected: SLOTS_PER_DOUBLE_CHEST }
    );
  }
}

// source/server-addons/economy/src/runtime/player_columns.ts
import { world as world6, ItemStack as ItemStack2 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/native_registry_store.ts
import { world as world5 } from "@minecraft/server";

// source/server-addons/economy/src/core/column_registry_codec.ts
var MAX_BYTES = 128e3;
var CHARS = 4e3;
function payloadBytes(value) {
  return utf8ByteLength2(JSON.stringify({ version: 1, data: value }));
}
function envelope(value) {
  return !!value && typeof value === "object" && "pagedRegistry" in value;
}
function readRegistryRecord(port2, key2) {
  const value = port2.get(key2);
  if (!envelope(value)) return value;
  if (value.pagedRegistry !== 1 || typeof value.id !== "string" || !/^[a-f0-9]{16}_\d+$/.test(value.id) || !Number.isSafeInteger(value.bytes) || value.bytes < 1 || value.bytes > MAX_BYTES || !Array.isArray(value.parts) || value.parts.length < 1 || value.parts.length > 40) throw Error("Invalid paged registry manifest");
  let text = "";
  const seen = /* @__PURE__ */ new Set();
  for (let i = 0; i < value.parts.length; i++) {
    const part = value.parts[i], expected = `${key2}:page:${value.id}:${i}`;
    if (!part || part.key !== expected || seen.has(part.key) || typeof part.checksum !== "string") throw Error("Invalid registry page identity");
    seen.add(part.key);
    const packet = port2.get(part.key);
    if (!packet || packet.id !== value.id || packet.index !== i || typeof packet.text !== "string" || packet.text.length > CHARS || computeChecksum3(JSON.stringify(packet)) !== part.checksum) throw Error("Registry page is missing or changed");
    text += packet.text;
  }
  if (utf8ByteLength2(text) !== value.bytes || value.id !== `${computeChecksum3(text)}_${value.bytes}`) throw Error("Paged registry content checksum changed");
  return JSON.parse(text);
}
function writeRegistryRecord(port2, key2, value) {
  const prior = port2.get(key2);
  if (envelope(prior)) readRegistryRecord(port2, key2);
  const text = JSON.stringify(value);
  if (typeof text !== "string") throw Error("Registry value must be serializable");
  const bytes = utf8ByteLength2(text);
  if (bytes > MAX_BYTES) throw Error("Registry exceeds its bounded capacity");
  const oldParts = envelope(prior) ? prior.parts : [], newKeys = /* @__PURE__ */ new Set();
  let root = value;
  if (bytes > 18e3) {
    const id2 = `${computeChecksum3(text)}_${bytes}`, parts = [];
    for (let start = 0, index2 = 0; start < text.length; start += CHARS, index2++) {
      const packet = { id: id2, index: index2, text: text.slice(start, start + CHARS) }, partKey = `${key2}:page:${id2}:${index2}`, raw = JSON.stringify(packet);
      if (payloadBytes(packet) > MAX_HOLD_PAYLOAD_BYTES) throw Error("Registry fragment exceeds native property bounds");
      const existing = port2.get(partKey);
      if (existing !== void 0 && JSON.stringify(existing) !== raw) throw Error("Registry fragment identity collision; inspect before replacing");
      if (existing === void 0) port2.set(partKey, packet);
      if (JSON.stringify(port2.get(partKey)) !== raw) throw Error("Registry page write could not be verified");
      parts.push({ key: partKey, checksum: computeChecksum3(raw) });
      newKeys.add(partKey);
    }
    root = { pagedRegistry: 1, id: id2, bytes, parts };
  }
  const encoded = JSON.stringify(root);
  if (payloadBytes(root) > MAX_HOLD_PAYLOAD_BYTES) throw Error("Registry manifest exceeds native bounds");
  port2.set(key2, root);
  if (JSON.stringify(port2.get(key2)) !== encoded) throw Error("Registry manifest write could not be verified");
  for (const part of oldParts) if (!newKeys.has(part.key)) {
    port2.remove(part.key);
    if (port2.get(part.key) !== void 0) throw Error("Obsolete registry page could not be retired");
  }
}

// source/server-addons/economy/src/runtime/native_registry_store.ts
var port = {
  get: (key2) => {
    const raw = world5.getDynamicProperty(key2);
    if (raw === void 0) return;
    if (typeof raw !== "string") throw Error("Invalid native registry property");
    return JSON.parse(raw);
  },
  set: (key2, value) => {
    const raw = JSON.stringify(value);
    if (utf8ByteLength2(raw) > 3e4) throw Error("Native registry property exceeds byte limit");
    world5.setDynamicProperty(key2, raw);
    if (world5.getDynamicProperty(key2) !== raw) throw Error("Native registry write could not be verified");
  },
  remove: (key2) => world5.setDynamicProperty(key2, void 0)
};
var verified = /* @__PURE__ */ new Map();
function readNativeRegistry(key2, validate2) {
  let cached = verified.get(key2);
  if (cached && ![...cached.reads].every(([property, raw]) => world5.getDynamicProperty(property) === raw)) {
    verified.delete(key2);
    cached = void 0;
  }
  if (!cached) {
    const reads = /* @__PURE__ */ new Map(), value2 = readRegistryRecord({ ...port, get: (property) => {
      const raw = world5.getDynamicProperty(property);
      reads.set(property, raw);
      if (raw === void 0) return;
      if (typeof raw !== "string") throw Error("Invalid native registry property");
      return JSON.parse(raw);
    } }, key2);
    cached = { reads, json: JSON.stringify(value2), validators: /* @__PURE__ */ new Set() };
    if (verified.size >= 32) verified.delete(verified.keys().next().value);
    verified.set(key2, cached);
  }
  const value = cached.json === void 0 ? void 0 : JSON.parse(cached.json);
  if (value !== void 0 && validate2 && !cached.validators.has(validate2)) {
    validate2(value);
    cached.validators.add(validate2);
  }
  return value;
}

// source/server-addons/economy/src/runtime/player_columns.ts
var DRAFT_KEY = "economy:column_setup";
var pointKey = (p) => `${p.x},${p.y},${p.z}`;
var signature = (dimension, unit) => JSON.stringify({ dimension, ...unit });
var proofKey = (unit) => `economy:column_pair:${unit.unitId}`;
function container(dimension, p) {
  const block = world6.getDimension(dimension).getBlock(p);
  if (block?.typeId !== "minecraft:chest") throw Error(`Place a normal double chest at ${pointKey(p)}`);
  const c = block.getComponent("minecraft:inventory")?.container;
  if (!c || c.size !== 54) throw Error(`The chest at ${pointKey(p)} must be a loaded 54-slot double chest`);
  return c;
}
function inspectPair(dimension, unit) {
  const dimensionRef = world6.getDimension(dimension);
  for (const p of [unit.a, unit.b]) {
    const block = dimensionRef.getBlock(p);
    if (block?.permutation.getState("facing_direction") !== unit.facing) throw Error("Chest facing changed");
    const lid = dimensionRef.getBlock({ ...p, y: p.y + 1 });
    if (!lid?.isAir && lid?.typeId !== "minecraft:chest") throw Error("Clear the space above both chest lids; only a normal chest may be stacked above");
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const q = { x: p.x + dx, y: p.y, z: p.z + dz };
      if (pointKey(q) === pointKey(unit.a) || pointKey(q) === pointKey(unit.b)) continue;
      const neighbor = dimensionRef.getBlock(q);
      if (!neighbor) throw Error("Chest neighbors are not loaded");
      if (neighbor.typeId === "minecraft:chest") throw Error("Leave a gap between different double chests");
    }
  }
  return [container(dimension, unit.a), container(dimension, unit.b)];
}
var NativeColumnWitness = class {
  queryUnitWitness(dimension, unit) {
    try {
      const [a, b] = inspectPair(dimension, unit);
      const proof = JSON.stringify({ status: "READY", signature: signature(dimension, unit) });
      return { unitId: unit.unitId, loaded: true, size: a.size, halvesMatched: world6.getDynamicProperty(proofKey(unit)) === proof && a.emptySlotsCount === b.emptySlotsCount, emptySlotsCount: a.emptySlotsCount };
    } catch (error) {
      return { unitId: unit.unitId, loaded: false, size: 0, halvesMatched: false, emptySlotsCount: 0, error: String(error) };
    }
  }
  commission(dimension, unit) {
    const [a, b] = inspectPair(dimension, unit);
    if (a.emptySlotsCount !== 54 || b.emptySlotsCount !== 54) throw Error("Empty both halves before registering storage");
    const key2 = proofKey(unit), sig = signature(dimension, unit), previous = world6.getDynamicProperty(key2);
    if (previous !== void 0) {
      const parsed = JSON.parse(String(previous));
      if (parsed.status === "INTENT") throw Error("An interrupted chest pairing probe needs operator inspection");
      if (parsed.status === "READY" && parsed.signature === sig) return;
      throw Error("This unit was already registered at another location");
    }
    const marker = new ItemStack2("minecraft:wooden_shovel", 1), token = `pair:${unit.unitId}:${Date.now()}`;
    if (marker.maxAmount !== 1) throw Error("Pair-probe marker must be nonstackable");
    marker.setDynamicProperty("economy:pair_probe", token);
    if (marker.getDynamicProperty("economy:pair_probe") !== token) throw Error("Pair-probe item properties unsupported");
    const intent = JSON.stringify({ status: "INTENT", signature: sig });
    world6.setDynamicProperty(key2, intent);
    if (world6.getDynamicProperty(key2) !== intent) throw Error("Pairing intent could not be saved");
    a.setItem(0, marker);
    if (b.getItem(0)?.getDynamicProperty("economy:pair_probe") !== token) throw Error("Chest halves do not expose the same inventory");
    b.setItem(0, void 0);
    if (a.getItem(0) !== void 0 || a.emptySlotsCount !== 54 || b.emptySlotsCount !== 54) throw Error("Pair-probe removal could not be verified");
    const proof = JSON.stringify({ status: "READY", signature: sig });
    world6.setDynamicProperty(key2, proof);
    if (world6.getDynamicProperty(key2) !== proof) throw Error("Pairing receipt could not be verified");
  }
};
function validateSetup(registry) {
  if (registry.phase === "READY") {
    validateColumnRegistry(registry);
    return;
  }
  validateColumnRegistry({ ...registry, columns: registry.columns.filter((c) => c.units.length === 4) });
  const columns = /* @__PURE__ */ new Set(), stalls = /* @__PURE__ */ new Set(), units2 = /* @__PURE__ */ new Set(), coords = /* @__PURE__ */ new Set();
  if (registry.columns.length > columnCapacity(registry)) throw Error("Storage setup exceeds its declared capacity");
  for (const column of registry.columns) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(column.columnId) || !column.stallId || columns.has(column.columnId) || stalls.has(column.stallId) || !Array.isArray(column.units) || column.units.length > 4) throw Error("Invalid pending storage column");
    columns.add(column.columnId);
    stalls.add(column.stallId);
    const roles = /* @__PURE__ */ new Set();
    for (const unit of column.units) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(unit.unitId) || units2.has(unit.unitId) || !COLUMN_UNIT_ROLES.includes(unit.role) || roles.has(unit.role)) throw Error("Duplicate or invalid storage unit");
      units2.add(unit.unitId);
      roles.add(unit.role);
      validateChestPairing(unit.a, unit.b, unit.facing);
      for (const p of [unit.a, unit.b]) {
        const key2 = pointKey(p);
        if (coords.has(key2)) throw Error("Chest already belongs to another storage unit");
        coords.add(key2);
      }
    }
  }
}
function readColumnSetup(state) {
  const registry = readNativeRegistry(DRAFT_KEY, validateSetup);
  if (registry === void 0) return { version: 1, bankId: `bank_${computeChecksum3(JSON.stringify({ dimension: state.dimension, origin: state.origin }))}`, dimension: state.dimension, revision: 1, phase: "BUILDING", columns: [] };
  const expected = `bank_${computeChecksum3(JSON.stringify({ dimension: state.dimension, origin: state.origin }))}`;
  if (registry.bankId !== expected || registry.dimension !== state.dimension) throw Error("Storage setup belongs to a different bank placement");
  return registry;
}
function registeredColumnContainer(dimension, unit) {
  const witness = new NativeColumnWitness().queryUnitWitness(dimension, unit);
  if (!witness.loaded || !witness.halvesMatched) throw Error("Assigned storage is unloaded, changed, or awaiting pairing verification");
  return container(dimension, unit.a);
}

// source/server-addons/economy/src/runtime/display_sample_identity.ts
function displaySampleIdentity(item2) {
  const potion = item2.getComponent("minecraft:potion");
  return JSON.stringify({ item: itemIdentity(item2), amount: item2.amount, ...potion ? { potion: { effect: potion.potionEffectType.id, delivery: potion.potionDeliveryType.id, duration: potion.potionEffectType.durationTicks } } : {} });
}
function prepareDisplaySampleIdentity(item2, sampleId) {
  if (item2.amount !== 1 || !/^[-a-zA-Z0-9_:]{1,120}$/.test(sampleId)) throw Error("Split one actual item into its own inventory slot for a display sample");
  const originalLore = item2.getLore();
  if (originalLore.length > 20) throw Error("This sample has unsupported native lore");
  return { version: 1, sampleId, original: displaySampleIdentity(item2), originalLore, marker: `\xA70[economy-display:${sampleId}]` };
}
var markedLore = (identity2) => identity2.originalLore.length === 20 ? [...identity2.originalLore.slice(0, 19), identity2.marker] : [...identity2.originalLore, identity2.marker];
function markDisplaySample(item2, identity2) {
  if (identity2.version !== 1 || displaySampleIdentity(item2) !== identity2.original || JSON.stringify(item2.getLore()) !== JSON.stringify(identity2.originalLore)) throw Error("Original display sample changed before marking");
  const marked = item2.clone();
  marked.setLore(markedLore(identity2));
  if (marked.amount !== 1 || !marked.getLore().includes(identity2.marker)) throw Error("Display custody marker could not be applied");
  return marked;
}
function restoreDisplaySample(item2, identity2) {
  if (identity2.version !== 1 || item2.amount !== 1 || JSON.stringify(item2.getLore()) !== JSON.stringify(markedLore(identity2))) throw Error("Display sample marker changed; native item remains held");
  const restored = item2.clone();
  restored.setLore(identity2.originalLore);
  if (displaySampleIdentity(restored) !== identity2.original) throw Error("Display sample metadata changed; native item remains held");
  return restored;
}

// source/server-addons/economy/src/runtime/bank_storage.ts
import { world as world7, BlockPermutation } from "@minecraft/server";

// source/server-addons/economy/src/core/ports.ts
var EscrowCapacityError = class extends Error {
  constructor(message = "All 162 slots assigned to this stall are occupied or reserved") {
    super(message);
    this.name = "EscrowCapacityError";
  }
};

// source/server-addons/economy/src/core/registered_storage.ts
var RegisteredStorage = class {
  constructor(store, bankId, units2, container2, clone5, fingerprint2) {
    this.store = store;
    this.bankId = bankId;
    this.units = units2;
    this.container = container2;
    this.clone = clone5;
    this.fingerprint = fingerprint2;
    if (!bankId || ![60, 120].includes(units2.length) || new Set(units2.map((u) => u.unitId)).size !== units2.length) throw new Error("Bank requires three unique market units per declared20or40stalls");
    const counts = /* @__PURE__ */ new Map();
    for (const u of units2) {
      if (!u.stallId || !u.unitId) throw new Error("Missing storage identity");
      counts.set(u.stallId, (counts.get(u.stallId) ?? 0) + 1);
    }
    if (counts.size !== units2.length / 3 || ![20, 40].includes(counts.size) || [...counts.values()].some((n) => n !== 3)) throw new Error("Bank requires three units per each declared20or40stalls");
  }
  journals = /* @__PURE__ */ new Map();
  bindings = /* @__PURE__ */ new Map();
  loaded = false;
  failed = false;
  journalKey(unit) {
    return `stock_${this.bankId}_${unit.unitId}`;
  }
  load() {
    if (this.failed) throw new Error("Stock journal held after persistence failure");
    if (this.loaded) return;
    const journals = /* @__PURE__ */ new Map();
    const bindings = /* @__PURE__ */ new Map();
    const keys = /* @__PURE__ */ new Set();
    for (const unit of this.units) {
      const raw = this.store.loadShard(this.journalKey(unit));
      if (raw !== null && utf8ByteLength2(raw) > 3e4) throw new Error("Stock unit journal exceeds byte limit");
      const journal2 = raw === null ? { version: 1, bankId: this.bankId, unitId: unit.unitId, records: [] } : JSON.parse(raw);
      if (!journal2 || journal2.version !== 1 || journal2.bankId !== this.bankId || journal2.unitId !== unit.unitId || !Array.isArray(journal2.records) || journal2.records.length > 54) throw new Error("Invalid stock journal identity");
      const slots = /* @__PURE__ */ new Set();
      for (const r of journal2.records) {
        if (!r || typeof r.key !== "string" || !r.key || keys.has(r.key) || !Number.isInteger(r.slot) || r.slot < 0 || r.slot >= 54 || slots.has(r.slot) || !["RESERVED", "WRITE_INTENT", "STORED", "TAKE_INTENT", "WITHDRAWN"].includes(r.phase) || r.role !== void 0 && r.role !== "DISPLAY") throw new Error("Invalid or duplicate stock binding");
        if (r.role === "DISPLAY" && !Array.from({ length: 6 }, (_, i) => `display:${unit.stallId}:buffer:${i}`).includes(r.key)) throw Error("Display slot is outside the six owned market buffers");
        if (r.beforeFingerprint !== void 0 && (r.role !== "DISPLAY" || r.phase !== "WRITE_INTENT" || typeof r.beforeFingerprint !== "string")) throw Error("Invalid display metadata intent evidence");
        if (["WRITE_INTENT", "STORED", "TAKE_INTENT"].includes(r.phase) && typeof r.fingerprint !== "string") throw new Error("Stock evidence missing");
        if (r.loan && (r.role === "DISPLAY" || typeof r.loan.id !== "string" || !r.loan.id || !["BORROWING", "BORROWED", "RETURNING"].includes(r.loan.phase) || typeof r.loan.original !== "string" || typeof r.loan.unit !== "string" || r.loan.remainder !== null && typeof r.loan.remainder !== "string" || !Array.from({ length: 6 }, (_, i) => `display:${unit.stallId}:buffer:${i}`).includes(r.loan.bufferKey))) throw Error("Invalid stock display loan evidence");
        keys.add(r.key);
        slots.add(r.slot);
        bindings.set(r.key, { unit, record: r });
      }
      journals.set(unit.unitId, journal2);
    }
    for (const [id2, journal2] of journals) this.journals.set(id2, journal2);
    for (const [key2, binding] of bindings) this.bindings.set(key2, binding);
    this.loaded = true;
  }
  save(unit) {
    try {
      const raw = JSON.stringify(this.journals.get(unit.unitId));
      if (utf8ByteLength2(raw) > 3e4) throw new Error("Stock unit journal exceeds byte limit");
      this.store.saveShard(this.journalKey(unit), raw);
      if (this.store.loadShard(this.journalKey(unit)) !== raw) throw new Error("Stock journal read-back mismatch");
    } catch (error) {
      this.failed = true;
      throw error;
    }
  }
  getContainer(unit) {
    const result = this.container(unit);
    if (result.size !== 54) throw new Error("Storage pair must expose one joined 54-slot container");
    return result;
  }
  binding(key2) {
    this.load();
    const value = this.bindings.get(key2);
    if (!value) throw new Error(`Missing stock reservation ${key2}`);
    return value;
  }
  reserve(key2, stallId) {
    if (!key2 || typeof key2 !== "string") throw new Error("Missing stock reservation key");
    if (key2.startsWith("display:")) throw Error("Display buffers require their six-slot reservation");
    this.load();
    if (this.bindings.has(key2)) throw new Error("Duplicate stock reservation");
    const units2 = this.units.filter((u) => u.stallId === stallId);
    if (units2.length !== 3) throw new Error("Unknown stall storage domain");
    for (const unit of units2) {
      const journal2 = this.journals.get(unit.unitId);
      const c = this.getContainer(unit);
      const reserved = new Set(journal2.records.map((r) => r.slot));
      for (let slot = 0; slot < 54; slot++) {
        if (reserved.has(slot) || c.getItem(slot) !== void 0) continue;
        const record = { key: key2, slot, phase: "RESERVED" };
        journal2.records.push(record);
        this.save(unit);
        this.bindings.set(key2, { unit, record });
        return;
      }
    }
    throw new EscrowCapacityError();
  }
  /** Six addresses inside the same three54-slot market units. Request chests
   * and other stalls are never eligible, and existing stock is never evicted. */
  reserveDisplayBuffers(stallId, count3 = 6) {
    if (count3 !== 1 && count3 !== 6) throw Error("Display custody reserves one temporary or six pool addresses");
    this.load();
    const keys = Array.from({ length: count3 }, (_, i) => `display:${stallId}:buffer:${i}`), units2 = this.units.filter((u) => u.stallId === stallId);
    if (units2.length !== 3) throw Error("Unknown display storage domain");
    for (const key2 of keys) {
      const existing = this.bindings.get(key2);
      if (existing && (existing.unit.stallId !== stallId || existing.record.role !== "DISPLAY")) throw Error("Display buffer ownership changed");
    }
    const missing = keys.filter((key2) => !this.bindings.has(key2)), free2 = [];
    for (const unit of units2) {
      const journal2 = this.journals.get(unit.unitId), reserved = new Set(journal2.records.map((r) => r.slot)), container2 = this.getContainer(unit);
      for (let slot = 0; slot < 54; slot++) if (!reserved.has(slot) && container2.getItem(slot) === void 0) free2.push({ unit, slot });
    }
    if (free2.length < missing.length) throw new EscrowCapacityError();
    for (let i = 0; i < missing.length; i++) {
      const { unit, slot } = free2[i], record = { key: missing[i], slot, phase: "RESERVED", role: "DISPLAY" };
      this.journals.get(unit.unitId).records.push(record);
      this.save(unit);
      this.bindings.set(record.key, { unit, record });
    }
    return keys;
  }
  displayBinding(key2) {
    const binding = this.binding(key2);
    if (binding.record.role !== "DISPLAY") throw Error("This address is not an owned display buffer");
    return binding;
  }
  inspectDisplay(key2) {
    const { unit, record } = this.displayBinding(key2), item2 = this.getContainer(unit).getItem(record.slot);
    return { phase: record.phase, ...record.fingerprint ? { fingerprint: record.fingerprint } : {}, ...item2 !== void 0 ? { item: this.clone(item2) } : {} };
  }
  /** Native moveItem transfers the actual stack in one engine operation. The
   * caller persists transit-container identity before invoking this method. */
  moveDisplayOut(key2, target2, targetSlot) {
    const { unit, record } = this.displayBinding(key2), source = this.getContainer(unit), item2 = this.peek(key2);
    if (record.phase !== "STORED" || item2 === void 0 || !source.moveItem || !Number.isSafeInteger(targetSlot) || targetSlot < 0 || targetSlot >= target2.size || target2.getItem(targetSlot) !== void 0) throw Error("Display transfer source, target or native move capability changed");
    record.phase = "TAKE_INTENT";
    this.save(unit);
    source.moveItem(record.slot, targetSlot, target2);
    const moved = target2.getItem(targetSlot);
    if (source.getItem(record.slot) !== void 0 || moved === void 0 || this.fingerprint(moved) !== record.fingerprint) throw Error("Display native outbound transfer is uncertain");
    record.phase = "WITHDRAWN";
    this.save(unit);
  }
  moveDisplayIn(key2, source, sourceSlot) {
    const { unit, record } = this.displayBinding(key2), target2 = this.getContainer(unit);
    if (!["RESERVED", "WITHDRAWN"].includes(record.phase) || !source.moveItem || !Number.isSafeInteger(sourceSlot) || sourceSlot < 0 || sourceSlot >= source.size || target2.getItem(record.slot) !== void 0) throw Error("Display return target, source or native move capability changed");
    const item2 = source.getItem(sourceSlot);
    if (item2 === void 0) throw Error("Display return has no actual source item");
    record.fingerprint = this.fingerprint(item2);
    record.phase = "WRITE_INTENT";
    this.save(unit);
    source.moveItem(sourceSlot, record.slot, target2);
    const moved = target2.getItem(record.slot);
    if (source.getItem(sourceSlot) !== void 0 || moved === void 0 || this.fingerprint(moved) !== record.fingerprint) throw Error("Display native inbound transfer is uncertain");
    record.phase = "STORED";
    this.save(unit);
  }
  /** Read-only physical reconciliation, never reconstructing a missing item.
   * Exactly one side must contain the complete expected native stack. */
  reconcileDisplayMove(key2, other, otherSlot, expectedFingerprint) {
    const { unit, record } = this.displayBinding(key2), home = this.getContainer(unit);
    if (!["TAKE_INTENT", "WRITE_INTENT"].includes(record.phase) || record.fingerprint !== expectedFingerprint || !Number.isSafeInteger(otherSlot) || otherSlot < 0 || otherSlot >= other.size) throw Error("Display reconciliation intent changed");
    const here = home.getItem(record.slot), there = other.getItem(otherSlot), isHere = here !== void 0 && this.fingerprint(here) === expectedFingerprint, isThere = there !== void 0 && this.fingerprint(there) === expectedFingerprint;
    if ((isHere || record.phase === "WRITE_INTENT" && here !== void 0 && this.fingerprint(here) === record.beforeFingerprint) && there === void 0) {
      record.fingerprint = this.fingerprint(here);
      record.phase = "STORED";
      delete record.beforeFingerprint;
      this.save(unit);
      return "IN_BUFFER";
    }
    if (isThere && here === void 0) {
      record.phase = "WITHDRAWN";
      delete record.beforeFingerprint;
      this.save(unit);
      return "IN_TRANSIT";
    }
    throw Error("Display custody remains held: neither a missing nor duplicated stack can be replayed");
  }
  deposit(key2, item2) {
    const { unit, record } = this.binding(key2);
    const c = this.getContainer(unit);
    if (record.loan) throw Error("Loaned stock cannot accept deposits");
    if (!["RESERVED", "WITHDRAWN"].includes(record.phase) || c.getItem(record.slot) !== void 0) throw new Error("Stock deposit would overwrite occupied or uncertain slot");
    record.fingerprint = this.fingerprint(item2);
    record.phase = "WRITE_INTENT";
    this.save(unit);
    c.setItem(record.slot, this.clone(item2));
    const written = c.getItem(record.slot);
    if (written === void 0 || this.fingerprint(written) !== record.fingerprint) throw new Error("Stock write verification failed");
    record.phase = "STORED";
    this.save(unit);
  }
  peek(key2) {
    this.load();
    const binding = this.bindings.get(key2);
    if (!binding) return void 0;
    const { unit, record } = binding;
    if (record.loan) throw Error("Listing stock is loaned to its shelf; recall and reconcile the original before sale");
    const item2 = this.getContainer(unit).getItem(record.slot);
    if (record.phase === "STORED") {
      if (item2 === void 0 || this.fingerprint(item2) !== record.fingerprint) throw new Error("Missing or altered physical stock");
      return this.clone(item2);
    }
    if (record.phase === "WRITE_INTENT" || record.phase === "TAKE_INTENT" || item2 !== void 0) throw new Error("Stock effect uncertain; reconciliation required");
    return void 0;
  }
  /** A complete sale component is already one native stack. Move it directly
   * into the recipient container in one engine call; do not clear into JS and
   * subsequently add a copied stack. Source/target evidence brackets the call. */
  prepareNativeTransfer(key2, target2, evidence, guard) {
    guard();
    const { unit, record } = this.binding(key2), source = this.getContainer(unit), item2 = this.peek(key2);
    if (record.role === "DISPLAY" || record.phase !== "STORED" || item2 === void 0 || !source.transferItem) throw Error("Native sale transfer is unavailable or source ownership changed");
    const identity2 = evidence.identity(item2), requested = evidence.amount(item2), sourceFingerprint = this.fingerprint(item2);
    if (!Number.isSafeInteger(requested) || requested < 1 || !Number.isSafeInteger(target2.size) || target2.size < 1 || target2.size > 256) throw Error("Native sale source or target is invalid");
    const snapshot = () => Array.from({ length: target2.size }, (_, slot) => target2.getItem(slot));
    const before = snapshot(), fingerprints = before.map((value) => value === void 0 ? null : this.fingerprint(value));
    const matching = (values) => values.reduce((sum, value) => sum + (value !== void 0 && evidence.identity(value) === identity2 ? evidence.amount(value) : 0), 0);
    const originalMatching = matching(before), manifest = JSON.stringify({ version: 1, bankId: this.bankId, unitId: unit.unitId, key: key2, sourceSlot: record.slot, sourceFingerprint, identity: computeChecksum3(identity2), count: requested, targetBefore: fingerprints, originalMatching });
    if (utf8ByteLength2(manifest) > 12e3) throw Error("Native sale transfer evidence exceeds its bound");
    return { manifest, execute: () => {
      try {
        guard();
      } catch {
        return { status: "NO_EFFECT", deliveredCount: 0, remainderCount: requested };
      }
      const current2 = this.getContainer(unit), actual = this.peek(key2);
      if (record.loan || record.phase !== "STORED" || actual === void 0 || this.fingerprint(actual) !== sourceFingerprint || JSON.stringify(snapshot().map((value) => value === void 0 ? null : this.fingerprint(value))) !== JSON.stringify(fingerprints)) return { status: "NO_EFFECT", deliveredCount: 0, remainderCount: requested };
      if (!current2.transferItem) throw Error("Native transfer capability disappeared");
      record.phase = "TAKE_INTENT";
      this.save(unit);
      const returned = current2.transferItem(record.slot, target2), after = snapshot(), remaining = current2.getItem(record.slot), remainderCount = remaining === void 0 ? 0 : evidence.amount(remaining), deliveredCount = matching(after) - originalMatching;
      const otherItemsIntact = before.every((value, slot) => value === void 0 || evidence.identity(value) === identity2 || after[slot] !== void 0 && this.fingerprint(after[slot]) === fingerprints[slot]);
      const valid = otherItemsIntact && Number.isSafeInteger(remainderCount) && remainderCount >= 0 && Number.isSafeInteger(deliveredCount) && deliveredCount >= 0 && deliveredCount + remainderCount === requested && (remaining === void 0 || evidence.identity(remaining) === identity2) && (returned === void 0 || remaining !== void 0 && this.fingerprint(returned) === this.fingerprint(remaining));
      if (!valid) return { status: "AMBIGUOUS", deliveredCount: 0, remainderCount: requested };
      if (remaining !== void 0) {
        record.fingerprint = this.fingerprint(remaining);
        record.phase = "STORED";
      } else record.phase = "WITHDRAWN";
      this.save(unit);
      return { status: remainderCount === 0 ? "DELIVERED" : deliveredCount === 0 ? "NO_EFFECT" : "PARTIAL", deliveredCount, remainderCount };
    } };
  }
  withdraw(key2) {
    const { unit, record } = this.binding(key2);
    const item2 = this.peek(key2);
    if (item2 === void 0 || record.phase !== "STORED") throw new Error("Stock is not available for withdrawal");
    const c = this.getContainer(unit);
    record.phase = "TAKE_INTENT";
    this.save(unit);
    c.setItem(record.slot, void 0);
    if (c.getItem(record.slot) !== void 0) throw new Error("Stock removal verification failed");
    record.phase = "WITHDRAWN";
    this.save(unit);
    return item2;
  }
  /** Only a caller's persisted transfer intent may replace its explicitly owned
   * buffer. A partial write leaves the slot journal uncertain rather than reusable. */
  replaceOwned(key2, expectedFingerprint, replacement) {
    const { unit, record } = this.binding(key2), current2 = this.peek(key2);
    if (record.phase !== "STORED" || current2 === void 0 || this.fingerprint(current2) !== expectedFingerprint) throw new Error("Owned buffer changed");
    const c = this.getContainer(unit);
    if (record.role === "DISPLAY" && replacement !== void 0) record.beforeFingerprint = record.fingerprint;
    record.phase = replacement === void 0 ? "TAKE_INTENT" : "WRITE_INTENT";
    if (replacement !== void 0) record.fingerprint = this.fingerprint(replacement);
    this.save(unit);
    c.setItem(record.slot, replacement === void 0 ? void 0 : this.clone(replacement));
    const actual = c.getItem(record.slot);
    if (replacement === void 0 ? actual !== void 0 : actual === void 0 || this.fingerprint(actual) !== record.fingerprint) throw new Error("Owned buffer replacement unverified");
    record.phase = replacement === void 0 ? "WITHDRAWN" : "STORED";
    delete record.beforeFingerprint;
    this.save(unit);
  }
  stockLoans(stallId) {
    this.load();
    return [...this.bindings].filter(([, binding]) => binding.unit.stallId === stallId && binding.record.loan).map(([key2, { record }]) => ({ key: key2, loan: { ...record.loan } }));
  }
  stockReady(stallId) {
    try {
      return this.stockLoans(stallId).length === 0;
    } catch {
      return false;
    }
  }
  /** Split one actual unit into an owned display buffer. Both physical writes
   * are bracketed by persistent evidence; unknown effects stay inaccessible. */
  borrowStockUnit(key2, bufferKey, id2, items2) {
    const source = this.binding(key2), target2 = this.displayBinding(bufferKey), record = source.record;
    if (record.loan) throw Error("Source already has a display loan; reconcile it first");
    if (source.unit.stallId !== target2.unit.stallId || !id2 || id2.length > 120) throw Error("Display loan ownership changed");
    const original = this.peek(key2), buffer = this.getContainer(target2.unit);
    if (!original || !Number.isSafeInteger(items2.amount(original)) || items2.amount(original) < 1 || !["RESERVED", "WITHDRAWN"].includes(target2.record.phase) || buffer.getItem(target2.record.slot) !== void 0) throw Error("Display loan requires verified original stock and an empty owned buffer");
    const unit = items2.withAmount(this.clone(original), 1), remainder = items2.amount(original) > 1 ? items2.withAmount(this.clone(original), items2.amount(original) - 1) : void 0;
    if (items2.amount(unit) !== 1 || items2.identity(unit) !== items2.identity(original) || remainder && (items2.amount(remainder) !== items2.amount(original) - 1 || items2.identity(remainder) !== items2.identity(original))) throw Error("Exact unit splitting capability is unavailable");
    record.loan = { id: id2, bufferKey, phase: "BORROWING", original: this.fingerprint(original), unit: this.fingerprint(unit), remainder: remainder ? this.fingerprint(remainder) : null };
    this.save(source.unit);
    target2.record.phase = "WRITE_INTENT";
    target2.record.fingerprint = record.loan.unit;
    this.save(target2.unit);
    buffer.setItem(target2.record.slot, unit);
    if (!buffer.getItem(target2.record.slot) || this.fingerprint(buffer.getItem(target2.record.slot)) !== record.loan.unit) throw Error("Borrowed unit write is uncertain");
    const native = this.getContainer(source.unit);
    native.setItem(record.slot, remainder);
    if ((native.getItem(record.slot) ? this.fingerprint(native.getItem(record.slot)) : null) !== record.loan.remainder) throw Error("Loan source reduction is uncertain");
    target2.record.phase = "STORED";
    this.save(target2.unit);
    record.loan.phase = "BORROWED";
    this.save(source.unit);
    return this.clone(unit);
  }
  /** Only exact target/source evidence authorizes resolving a split. No item is
   * created by reconciliation. A pre-reduction duplicate is removed from its
   * known owned buffer; modified/missing evidence remains fenced. */
  reconcileStockBorrow(key2, id2) {
    const source = this.binding(key2), loan = source.record.loan;
    if (!loan || loan.id !== id2 || loan.phase === "RETURNING") throw Error("Borrow recovery identity changed");
    const target2 = this.displayBinding(loan.bufferKey);
    if (source.unit.stallId !== target2.unit.stallId) throw Error("Borrow buffer owner changed");
    const sc = this.getContainer(source.unit), tc = this.getContainer(target2.unit), a = sc.getItem(source.record.slot), b = tc.getItem(target2.record.slot), af = a ? this.fingerprint(a) : null, bf = b ? this.fingerprint(b) : null;
    if (loan.phase === "BORROWED") {
      if (af !== loan.remainder || bf !== loan.unit || target2.record.phase !== "STORED") throw Error("Borrowed unit is in transit or changed; recover its native shelf custody first");
      return "BORROWED";
    }
    if (af === loan.original && (bf === null || bf === loan.unit)) {
      if (b) {
        tc.setItem(target2.record.slot, void 0);
        if (tc.getItem(target2.record.slot) !== void 0) throw Error("Duplicate split rollback is uncertain");
      }
      target2.record.phase = "WITHDRAWN";
      this.save(target2.unit);
      delete source.record.loan;
      this.save(source.unit);
      return "NO_EFFECT";
    }
    if (af === loan.remainder && bf === loan.unit) {
      target2.record.phase = "STORED";
      target2.record.fingerprint = loan.unit;
      this.save(target2.unit);
      loan.phase = "BORROWED";
      this.save(source.unit);
      return "BORROWED";
    }
    throw Error("Stock split differs from saved pre/post evidence; retain original custody for review");
  }
  /** Return the exact unmarked original unit, available in its owned display
   * buffer, to its still-reserved sale address. Full source first, then remove
   * transit unit; a crash duplicate stays protected by RETURNING evidence. */
  returnStockUnit(key2, id2, items2) {
    const source = this.binding(key2), loan = source.record.loan;
    if (!loan || loan.id !== id2) throw Error("Stock return identity changed");
    if (loan.phase === "BORROWING") {
      this.reconcileStockBorrow(key2, id2);
      if (!source.record.loan) return;
    }
    if (loan.phase === "RETURNING") {
      const target3 = this.displayBinding(loan.bufferKey), sourceItem = this.getContainer(source.unit).getItem(source.record.slot), returnedUnit = this.getContainer(target3.unit).getItem(target3.record.slot);
      if ((sourceItem ? this.fingerprint(sourceItem) : null) === loan.remainder && returnedUnit && this.fingerprint(returnedUnit) === loan.unit) {
        loan.phase = "BORROWED";
        this.save(source.unit);
      } else {
        this.reconcileStockReturn(key2, id2);
        return;
      }
    }
    const target2 = this.displayBinding(loan.bufferKey), sc = this.getContainer(source.unit), tc = this.getContainer(target2.unit), remainder = sc.getItem(source.record.slot), unit = tc.getItem(target2.record.slot);
    if ((remainder ? this.fingerprint(remainder) : null) !== loan.remainder || !unit || this.fingerprint(unit) !== loan.unit || target2.record.phase !== "STORED") throw Error("Recall the exact original shelf unit into its saved buffer before returning stock");
    if (remainder && items2.identity(remainder) !== items2.identity(unit) || items2.amount(unit) !== 1) throw Error("Recalled unit variant changed");
    const restored = items2.withAmount(this.clone(remainder ?? unit), (remainder ? items2.amount(remainder) : 0) + 1);
    if (this.fingerprint(restored) !== loan.original) throw Error("Recombined stock does not match its original native fingerprint");
    loan.phase = "RETURNING";
    this.save(source.unit);
    sc.setItem(source.record.slot, restored);
    if (!sc.getItem(source.record.slot) || this.fingerprint(sc.getItem(source.record.slot)) !== loan.original) throw Error("Returned stock write is uncertain");
    tc.setItem(target2.record.slot, void 0);
    if (tc.getItem(target2.record.slot) !== void 0) throw Error("Return transit removal is uncertain");
    this.reconcileStockReturn(key2, id2);
  }
  reconcileStockReturn(key2, id2) {
    const source = this.binding(key2), loan = source.record.loan;
    if (!loan || loan.id !== id2 || loan.phase !== "RETURNING") throw Error("Return recovery identity changed");
    const target2 = this.displayBinding(loan.bufferKey), sc = this.getContainer(source.unit), tc = this.getContainer(target2.unit), a = sc.getItem(source.record.slot), b = tc.getItem(target2.record.slot);
    if (!a || this.fingerprint(a) !== loan.original || b && this.fingerprint(b) !== loan.unit) throw Error("Stock return differs from saved original evidence; no automatic replay");
    if (b) {
      tc.setItem(target2.record.slot, void 0);
      if (tc.getItem(target2.record.slot) !== void 0) throw Error("Owned return duplicate cleanup is uncertain");
    }
    target2.record.phase = "WITHDRAWN";
    this.save(target2.unit);
    source.record.phase = "STORED";
    source.record.fingerprint = loan.original;
    delete source.record.loan;
    this.save(source.unit);
  }
  owns(key2, stallId) {
    this.load();
    return this.bindings.get(key2)?.unit.stallId === stallId;
  }
  hasFreeSlot(stallId) {
    this.load();
    const units2 = this.units.filter((u) => u.stallId === stallId);
    if (units2.length !== 3) throw new Error("Unknown stall storage domain");
    return units2.some((unit) => {
      const reserved = new Set(this.journals.get(unit.unitId).records.map((r) => r.slot)), c = this.getContainer(unit);
      for (let slot = 0; slot < 54; slot++) if (!reserved.has(slot) && c.getItem(slot) === void 0) return true;
      return false;
    });
  }
  release(key2) {
    const { unit, record } = this.binding(key2);
    if (record.loan) throw Error("Loaned stock cannot be released");
    if (!["RESERVED", "WITHDRAWN"].includes(record.phase) || this.getContainer(unit).getItem(record.slot) !== void 0) throw new Error("Cannot release occupied or uncertain stock");
    const journal2 = this.journals.get(unit.unitId);
    journal2.records = journal2.records.filter((r) => r.key !== key2);
    this.save(unit);
    this.bindings.delete(key2);
  }
  isStallEmpty(stallId) {
    this.load();
    const units2 = this.units.filter((u) => u.stallId === stallId);
    if (units2.length !== 3) throw new Error("Unknown stall storage domain");
    for (const unit of units2) {
      if (this.journals.get(unit.unitId).records.length) return false;
      const c = this.getContainer(unit);
      for (let slot = 0; slot < 54; slot++) if (c.getItem(slot) !== void 0) return false;
    }
    return true;
  }
  has(key2) {
    return this.peek(key2) !== void 0;
  }
  cloneItem(item2) {
    return this.clone(item2);
  }
};

// source/server-addons/economy/src/runtime/bank_storage.ts
var KEY2 = "bedrock_econ:bank_storage_registry";
var absolute = (origin, point) => ({ x: origin.x + point.x, y: origin.y + point.y, z: origin.z + point.z });
var coord = (p) => `${p.x},${p.y},${p.z}`;
function registryChecksum(reg) {
  const { checksum: _, ...value } = reg;
  return computeChecksum3(JSON.stringify(value));
}
function validPoint(p) {
  return !!p && [p.x, p.y, p.z].every(Number.isSafeInteger);
}
function validateUnits(units2, capacity = 20) {
  if (![20, 40].includes(capacity) || !Array.isArray(units2) || units2.length !== capacity * 3) throw new Error(`Exactly three storage units per ${capacity} stalls required`);
  const seen = /* @__PURE__ */ new Set();
  const owners = /* @__PURE__ */ new Map();
  const ids = /* @__PURE__ */ new Set();
  const counts = /* @__PURE__ */ new Map();
  for (const unit of units2) {
    if (!unit || typeof unit.unitId !== "string" || !unit.unitId || unit.unitId.length > 128 || typeof unit.stallId !== "string" || !unit.stallId || unit.stallId.length > 128 || ids.has(unit.unitId)) throw new Error("Invalid or duplicate storage unit");
    ids.add(unit.unitId);
    counts.set(unit.stallId, (counts.get(unit.stallId) ?? 0) + 1);
    for (const p of [unit.a, unit.b]) {
      if (!validPoint(p) || seen.has(coord(p))) throw new Error("Duplicate or invalid chest coordinates");
      if (p.y < 6 || p.y > 29 || p.x < 1 || p.x > 31 || p.z < 1 || p.z > 35) throw new Error("Storage coordinates must remain inside the upstairs bank");
      seen.add(coord(p));
      owners.set(coord(p), unit.unitId);
    }
    const adjacent = unit.a.y === unit.b.y && Math.abs(unit.a.x - unit.b.x) + Math.abs(unit.a.z - unit.b.z) === 1;
    if (!adjacent || ![2, 3, 4, 5].includes(unit.facing) || (unit.facing < 4 ? unit.a.z !== unit.b.z : unit.a.x !== unit.b.x)) throw new Error("Invalid chest pairing");
    const front = unit.facing === 2 ? { x: 0, z: -1 } : unit.facing === 3 ? { x: 0, z: 1 } : unit.facing === 4 ? { x: -1, z: 0 } : { x: 1, z: 0 };
    if (!validPoint(unit.approach) || ![unit.a, unit.b].some((p) => unit.approach.x === p.x + front.x && unit.approach.y === p.y && unit.approach.z === p.z + front.z)) throw new Error("Storage approach must face its pair");
  }
  if (counts.size !== capacity || [...counts.values()].some((n) => n !== 3)) throw new Error(`Three units per ${capacity} stalls required`);
  for (const unit of units2) {
    if (seen.has(coord(unit.approach))) throw new Error("Storage blocks another unit approach");
    for (const rel of [unit.a, unit.b]) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const owner = owners.get(coord({ x: rel.x + dx, y: rel.y, z: rel.z + dz }));
      if (owner !== void 0 && owner !== unit.unitId) throw new Error("Registered storage pairs must have a gap");
    }
  }
}
var expectedColumns;
function validateExpected(reg, pairs) {
  if (reg.columnRegistryHash) {
    const setup = readColumnSetup({ origin: reg.origin, dimension: reg.dimension });
    const market = JSON.stringify(reg), columns = JSON.stringify(setup);
    if (expectedColumns?.market === market && expectedColumns.columns === columns) return;
    if (setup.phase !== "READY" || setup.bankId !== reg.bankId || computeChecksum3(columns) !== reg.columnRegistryHash || JSON.stringify(reg.units) !== JSON.stringify(columnMarketPairs(reg.origin, setup))) throw new Error("Player column registry changed");
    expectedColumns = { market, columns };
    return;
  }
  if (!pairs) return;
  validateUnits(pairs);
  if (reg.layoutHash !== computeChecksum3(JSON.stringify(pairs))) throw new Error("Bank registry layout version mismatch");
  for (const unit of reg.units) {
    const expected = pairs.find((p) => p.unitId === unit.unitId);
    if (!expected || expected.stallId !== unit.stallId || expected.facing !== unit.facing) throw new Error("Storage unit ownership or facing differs from the authoritative layout");
  }
}
function validateMarketRegistry(reg) {
  if (!reg || reg.version !== 1 || typeof reg.bankId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(reg.bankId) || reg.dimension !== "minecraft:overworld" || !validPoint(reg.origin) || typeof reg.layoutHash !== "string" || !reg.layoutHash || !["BUILDING", "READY"].includes(reg.phase) || !Array.isArray(reg.units)) throw new Error("Invalid bank registry schema");
  if (reg.checksum !== registryChecksum(reg)) throw new Error("Bank registry checksum mismatch");
  validateUnits(reg.units, reg.capacity ?? 20);
  if (reg.units.some((u) => !["PLANNED", "BUILDING", "READY"].includes(u.phase)) || reg.phase === "READY" && reg.units.some((u) => u.phase !== "READY")) throw new Error("Invalid storage readiness phases");
}
function parsedRegistry(state) {
  const reg = readNativeRegistry(KEY2, validateMarketRegistry);
  if (reg === void 0) return;
  if (state && (reg.dimension !== state.dimension || coord(reg.origin) !== coord(state.origin))) throw Error("Bank registry location mismatch");
  return reg;
}
function readStorageRegistry(state, pairs) {
  const reg = parsedRegistry(state);
  if (reg) validateExpected(reg, pairs);
  return reg;
}
function columnMarketPairs(origin, registry) {
  const relative = (p) => ({ x: p.x - origin.x, y: p.y - origin.y, z: p.z - origin.z });
  return registry.columns.flatMap((column) => column.units.filter((unit) => unit.role !== "job").map((unit) => {
    const front = unit.facing === 2 ? { x: 0, z: -1 } : unit.facing === 3 ? { x: 0, z: 1 } : unit.facing === 4 ? { x: -1, z: 0 } : { x: 1, z: 0 };
    const a = relative(unit.a), b = relative(unit.b);
    return { unitId: unit.unitId, stallId: column.stallId, a, b, facing: unit.facing, approach: { x: a.x + front.x, y: a.y, z: a.z + front.z }, phase: "READY" };
  }));
}
function containerAt(dim, p) {
  const block = dim.getBlock(p);
  if (!block || block.typeId !== "minecraft:chest") throw new Error(`Native chest unavailable at ${coord(p)}`);
  const c = block.getComponent("inventory")?.container;
  if (!c || c.size !== 54) throw new Error(`Chest at ${coord(p)} is not a joined54-slot pair`);
  return c;
}
function pairContainer(reg, unit) {
  const dim = world7.getDimension(reg.dimension);
  const a = absolute(reg.origin, unit.a), b = absolute(reg.origin, unit.b);
  const approach = absolute(reg.origin, unit.approach);
  if (!dim.getBlock(approach)?.isAir || !dim.getBlock({ ...approach, y: approach.y + 1 })?.isAir) throw new Error("Storage approach is obstructed or unsupported");
  let standingY = approach.y;
  while (standingY > approach.y - 3 && dim.getBlock({ ...approach, y: standingY - 1 })?.isAir) standingY--;
  if (!dim.getBlock({ ...approach, y: standingY - 1 })?.isSolid) throw new Error("Storage approach is obstructed or unsupported");
  if (standingY !== approach.y && !reg.columnRegistryHash) throw new Error("Raised chest access requires a verified grouped column registry");
  for (const p of [a, b]) {
    const above = dim.getBlock({ ...p, y: p.y + 1 }), below = dim.getBlock({ ...p, y: p.y - 1 });
    const stackedAbove = !!reg.columnRegistryHash && above?.typeId === "minecraft:chest";
    const stackedBelow = !!reg.columnRegistryHash && below?.typeId === "minecraft:chest";
    if (!above?.isAir && !stackedAbove || !below?.isSolid && !stackedBelow) throw new Error("Storage support or lid clearance changed");
    const block = dim.getBlock(p);
    if (block?.permutation.getState("facing_direction") !== unit.facing) throw new Error("Storage chest facing changed");
    containerAt(dim, p);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const other = { x: p.x + dx, y: p.y, z: p.z + dz };
      if (coord(other) === coord(a) || coord(other) === coord(b)) continue;
      const n = dim.getBlock(other);
      if (!n) throw new Error("Storage neighbour unloaded");
      if (n.typeId === "minecraft:chest") throw new Error("Unexpected adjacent chest; pair identity uncertain");
    }
  }
  return containerAt(dim, a);
}
function storageReady(state, pairs) {
  try {
    const reg = readStorageRegistry(state, pairs);
    return !!reg && reg.phase === "READY" && reg.units.every((u) => u.phase === "READY" && pairContainer(reg, u).size === 54);
  } catch (_) {
    return false;
  }
}
function preflightUnit(reg, unit) {
  const dim = world7.getDimension(reg.dimension);
  const approach = absolute(reg.origin, unit.approach);
  if (!dim.getBlock(approach)?.isAir || !dim.getBlock({ ...approach, y: approach.y + 1 })?.isAir || !dim.getBlock({ ...approach, y: approach.y - 1 })?.isSolid) throw new Error("Storage approach is obstructed or unsupported");
  for (const rel of [unit.a, unit.b]) {
    const p = absolute(reg.origin, rel), block = dim.getBlock(p), above = dim.getBlock({ ...p, y: p.y + 1 }), below = dim.getBlock({ ...p, y: p.y - 1 });
    if (rel.y < 6 || rel.x < 1 || rel.x > 31 || rel.z < 1 || rel.z > 35 || rel.y > 29 || !block?.isAir || !above?.isAir || !below?.isSolid) throw new Error(`Storage needs clear supported upstairs space at ${coord(p)}`);
    for (const other of reg.units) if (other.unitId !== unit.unitId) {
      for (const q of [other.a, other.b]) if (q.y === rel.y && Math.abs(q.x - rel.x) + Math.abs(q.z - rel.z) <= 1) throw new Error("Registered storage pairs must have a gap");
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = dim.getBlock({ x: p.x + dx, y: p.y, z: p.z + dz });
      if (!n) throw new Error("Storage neighbour unloaded");
      if (n.typeId === "minecraft:chest") throw new Error("Existing adjacent chest prevents safe pairing");
    }
  }
}
function proposedRegistry(state, pairs) {
  if (state.dimension !== "minecraft:overworld" || !validPoint(state.origin)) throw new Error("Storage requires an integer Overworld bank origin");
  validateUnits(pairs);
  return { version: 1, bankId: `bank-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, dimension: state.dimension, origin: { ...state.origin }, layoutHash: computeChecksum3(JSON.stringify(pairs)), phase: "BUILDING", units: pairs.map((p) => ({ ...p, a: { ...p.a }, b: { ...p.b }, approach: { ...p.approach }, phase: "PLANNED" })) };
}
function registryForBuild(state, pairs) {
  return readStorageRegistry(state, pairs) ?? proposedRegistry(state, pairs);
}
function preflightStorageConstruction(state, pairs) {
  const reg = registryForBuild(state, pairs);
  if (reg.units.some((u) => u.phase === "BUILDING")) throw new Error("Interrupted storage build held for inspection; no automatic retry");
  for (const unit of reg.units) {
    if (unit.phase === "PLANNED") preflightUnit(reg, unit);
    else pairContainer(reg, unit);
  }
}
var BankChestEscrow = class {
  constructor(store, state, expectedPairs, deliveryInventory) {
    this.store = store;
    this.state = state;
    this.expectedPairs = expectedPairs;
    this.deliveryInventory = deliveryInventory;
  }
  cached;
  bankId;
  registryStamp;
  active() {
    const state = this.state();
    if (!state) throw new Error("Bank registration required");
    const reg = readStorageRegistry(state, this.expectedPairs);
    if (!reg || reg.phase !== "READY") throw new Error("Registered upstairs storage is not ready; legacy stock requires migration");
    if (this.bankId !== reg.bankId || this.registryStamp !== reg.checksum) {
      this.cached = new RegisteredStorage(this.store, reg.bankId, reg.units, (u) => {
        const latestState = this.state();
        if (!latestState) throw new Error("Bank registration disappeared");
        const current2 = readStorageRegistry(latestState, this.expectedPairs);
        if (!current2 || current2.bankId !== reg.bankId || current2.phase !== "READY") throw new Error("Bank registry changed");
        const unit = current2.units.find((p) => p.unitId === u.unitId && p.stallId === u.stallId && p.phase === "READY");
        if (!unit) throw new Error("Storage unit identity changed");
        return pairContainer(current2, unit);
      }, (item2) => item2.clone(), itemFingerprint);
      this.bankId = reg.bankId;
      this.registryStamp = reg.checksum;
    }
    return this.cached;
  }
  prepareNativeDelivery(key2, account2) {
    if (!this.deliveryInventory) throw Error("Native recipient binding is unavailable");
    const target2 = this.deliveryInventory(account2);
    const guard = () => {
      const current2 = this.deliveryInventory(account2);
      if (current2.playerId !== target2.playerId) throw Error("Native recipient session changed");
    };
    return this.active().prepareNativeTransfer(key2, target2.container, { identity: (item2) => {
      const unit = item2.clone();
      unit.amount = 1;
      return displaySampleIdentity(unit);
    }, amount: (item2) => item2.amount }, guard);
  }
  reserve(key2, stall) {
    this.active().reserve(key2, stall);
  }
  loanItems = { amount: (item2) => item2.amount, withAmount: (item2, count3) => {
    const copy2 = item2.clone();
    copy2.amount = count3;
    return copy2;
  }, identity: (item2) => {
    const unit = item2.clone();
    unit.amount = 1;
    return displaySampleIdentity(unit);
  } };
  stockLoans(stall) {
    return this.active().stockLoans(stall);
  }
  stockReady(stall) {
    return this.active().stockReady(stall);
  }
  borrowStockUnit(key2, buffer, id2) {
    return this.active().borrowStockUnit(key2, buffer, id2, this.loanItems);
  }
  reconcileStockBorrow(key2, id2) {
    return this.active().reconcileStockBorrow(key2, id2);
  }
  returnStockUnit(key2, id2) {
    this.active().returnStockUnit(key2, id2, this.loanItems);
  }
  reconcileStockReturn(key2, id2) {
    this.active().returnStockUnit(key2, id2, this.loanItems);
  }
  reserveDisplayBuffers(stall, count3 = 6) {
    return this.active().reserveDisplayBuffers(stall, count3);
  }
  inspectDisplay(key2) {
    return this.active().inspectDisplay(key2);
  }
  moveDisplayOut(key2, target2, slot) {
    this.active().moveDisplayOut(key2, target2, slot);
  }
  moveDisplayIn(key2, source, slot) {
    this.active().moveDisplayIn(key2, source, slot);
  }
  reconcileDisplayMove(key2, other, slot, fingerprint2) {
    return this.active().reconcileDisplayMove(key2, other, slot, fingerprint2);
  }
  replaceOwned(key2, fingerprint2, item2) {
    this.active().replaceOwned(key2, fingerprint2, item2);
  }
  owns(key2, stall) {
    return this.active().owns(key2, stall);
  }
  hasFreeSlot(stall) {
    return this.active().hasFreeSlot(stall);
  }
  release(key2) {
    this.active().release(key2);
  }
  deposit(key2, item2) {
    this.active().deposit(key2, item2);
  }
  withdraw(key2) {
    return this.active().withdraw(key2);
  }
  peek(key2) {
    return this.active().peek(key2);
  }
  has(key2) {
    return this.active().has(key2);
  }
  isStallEmpty(stall) {
    return this.active().isStallEmpty(stall);
  }
  cloneItem(item2) {
    return item2.clone();
  }
};

// source/server-addons/economy/src/runtime/bank_setup.ts
var KEY3 = "economy:finish_bank_setup";
var absolute2 = (state, p) => ({ x: state.origin.x + p.x, y: state.origin.y + p.y, z: state.origin.z + p.z });
var units = (state) => BANK_SETUP_BAYS.flatMap((b) => b.units.map((unit) => ({ bay: b, unit: { ...unit, a: absolute2(state, unit.a), b: absolute2(state, unit.b) } })));
var signature2 = (state) => computeChecksum3(JSON.stringify({ state, template: BANK_SETUP_TEMPLATE_SHA256, bays: BANK_SETUP_BAYS }));
var legacySignature = (state) => computeChecksum3(JSON.stringify({ state, template: BANK_SETUP_TEMPLATE_SHA256, bays: BANK_SETUP_BAYS.slice(0, 20) }));
function bound(state) {
  if (state.dimension !== "minecraft:overworld" || state.structureHash !== BANK_SETUP_TEMPLATE_SHA256) throw Error("Register the current bank template before finishing setup");
  if (![state.origin.x, state.origin.y, state.origin.z].every(Number.isSafeInteger)) throw Error("Invalid bank origin");
  for (const { unit } of units(state)) for (const p of [unit.a, unit.b]) if (p.x <= state.bounds.min.x || p.x >= state.bounds.max.x || p.z <= state.bounds.min.z || p.z >= state.bounds.max.z || p.y < state.origin.y + 6 || p.y + 1 > state.bounds.max.y) throw Error("Bay coordinates exceed protected upstairs bounds");
}
function readJournal(state) {
  const raw = world8.getDynamicProperty(KEY3);
  if (raw === void 0) return;
  if (typeof raw !== "string") throw Error("Invalid bank setup journal");
  const value = JSON.parse(raw), expected = units(state);
  const legacy = Array.isArray(value.pairs) && value.pairs.length === 80 && expected.length === 160 && value.signature === legacySignature(state);
  if (value.version !== 1 || value.signature !== signature2(state) && !legacy || !["BUILDING", "STORAGE_READY"].includes(value.phase) || !Array.isArray(value.pairs) || value.pairs.length !== expected.length && !legacy || value.pairs.some((p, i) => p.id !== expected[i].unit.unitId || !["PLANNED", "INTENT", "PLACED", "VERIFIED", "LINKED"].includes(p.phase)) || value.phase === "STORAGE_READY" && value.pairs.some((p) => p.phase !== "LINKED") || value.retainedPairs !== void 0 && (value.retainedPairs !== 80 || legacy || value.pairs.slice(0, 80).some((p) => p.phase !== "LINKED"))) throw Error("Bank setup journal does not match this placement; inspect before continuing");
  if (legacy) return { ...value, ...value.phase === "STORAGE_READY" ? { retainedPairs: 80 } : {}, signature: signature2(state), phase: "BUILDING", pairs: [...value.pairs, ...expected.slice(80).map(({ unit }) => ({ id: unit.unitId, phase: "PLANNED" }))] };
  return value;
}
function identical(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function expectedRegistry(state, current2) {
  const expectedUnits = new Map(units(state).map((entry) => [entry.unit.unitId, entry.unit]));
  for (const column of current2.columns) {
    const bay = BANK_SETUP_BAYS.find((b) => `column_${b.bayNumber}` === column.columnId && b.stallId === column.stallId);
    if (!bay) throw Error("Existing manual columns need inspection; they will not be replaced");
    for (const unit of column.units) {
      const expected = expectedUnits.get(unit.unitId);
      if (!expected || !identical(expected, unit)) throw Error("Existing manual chest coordinates need inspection");
    }
  }
}
var organizedCache;
function organizedBankSetupReady(state) {
  const placement = JSON.stringify(state), raw = world8.getDynamicProperty(KEY3), columns = world8.getDynamicProperty("economy:column_setup");
  const paged = typeof columns === "string" && columns.includes('"pagedRegistry":1');
  if (!paged && organizedCache?.placement === placement && organizedCache.journal === raw && organizedCache.columns === columns) return organizedCache.ready;
  let ready = false;
  try {
    bound(state);
    const journal2 = readJournal(state), registry = readColumnSetup(state);
    expectedRegistry(state, registry);
    ready = journal2?.phase === "STORAGE_READY" && registry.phase === "READY" && registry.columns.length === BANK_SETUP_BAYS.length;
  } catch {
  }
  organizedCache = { placement, journal: raw, columns, ready };
  return ready;
}

// source/server-addons/economy/src/runtime/storefronts.ts
import { world as world9 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/storefront_layout.ts
var STOREFRONT_OFFSETS = [{ "slotId": "left_01", "x": 4, "y": 1, "z": 16, "facing": "east" }, { "slotId": "left_02", "x": 4, "y": 1, "z": 17, "facing": "east" }, { "slotId": "left_03", "x": 4, "y": 1, "z": 18, "facing": "east" }, { "slotId": "left_04", "x": 4, "y": 1, "z": 19, "facing": "east" }, { "slotId": "left_05", "x": 4, "y": 1, "z": 20, "facing": "east" }, { "slotId": "left_06", "x": 4, "y": 1, "z": 21, "facing": "east" }, { "slotId": "left_07", "x": 4, "y": 1, "z": 22, "facing": "east" }, { "slotId": "left_08", "x": 4, "y": 1, "z": 23, "facing": "east" }, { "slotId": "left_09", "x": 4, "y": 1, "z": 24, "facing": "east" }, { "slotId": "left_10", "x": 4, "y": 1, "z": 25, "facing": "east" }, { "slotId": "right_01", "x": 30, "y": 1, "z": 16, "facing": "west" }, { "slotId": "right_02", "x": 30, "y": 1, "z": 17, "facing": "west" }, { "slotId": "right_03", "x": 30, "y": 1, "z": 18, "facing": "west" }, { "slotId": "right_04", "x": 30, "y": 1, "z": 19, "facing": "west" }, { "slotId": "right_05", "x": 30, "y": 1, "z": 20, "facing": "west" }, { "slotId": "right_06", "x": 30, "y": 1, "z": 21, "facing": "west" }, { "slotId": "right_07", "x": 30, "y": 1, "z": 22, "facing": "west" }, { "slotId": "right_08", "x": 30, "y": 1, "z": 23, "facing": "west" }, { "slotId": "right_09", "x": 30, "y": 1, "z": 24, "facing": "west" }, { "slotId": "right_10", "x": 30, "y": 1, "z": 25, "facing": "west" }, { "slotId": "island_a_west_01", "x": 10, "y": 1, "z": 18, "facing": "west" }, { "slotId": "island_a_west_02", "x": 10, "y": 1, "z": 19, "facing": "west" }, { "slotId": "island_a_west_03", "x": 10, "y": 1, "z": 20, "facing": "west" }, { "slotId": "island_a_west_04", "x": 10, "y": 1, "z": 21, "facing": "west" }, { "slotId": "island_a_west_05", "x": 10, "y": 1, "z": 22, "facing": "west" }, { "slotId": "island_a_east_01", "x": 11, "y": 1, "z": 18, "facing": "east" }, { "slotId": "island_a_east_02", "x": 11, "y": 1, "z": 19, "facing": "east" }, { "slotId": "island_a_east_03", "x": 11, "y": 1, "z": 20, "facing": "east" }, { "slotId": "island_a_east_04", "x": 11, "y": 1, "z": 21, "facing": "east" }, { "slotId": "island_a_east_05", "x": 11, "y": 1, "z": 22, "facing": "east" }, { "slotId": "island_b_west_01", "x": 23, "y": 1, "z": 18, "facing": "west" }, { "slotId": "island_b_west_02", "x": 23, "y": 1, "z": 19, "facing": "west" }, { "slotId": "island_b_west_03", "x": 23, "y": 1, "z": 20, "facing": "west" }, { "slotId": "island_b_west_04", "x": 23, "y": 1, "z": 21, "facing": "west" }, { "slotId": "island_b_west_05", "x": 23, "y": 1, "z": 22, "facing": "west" }, { "slotId": "island_b_east_01", "x": 24, "y": 1, "z": 18, "facing": "east" }, { "slotId": "island_b_east_02", "x": 24, "y": 1, "z": 19, "facing": "east" }, { "slotId": "island_b_east_03", "x": 24, "y": 1, "z": 20, "facing": "east" }, { "slotId": "island_b_east_04", "x": 24, "y": 1, "z": 21, "facing": "east" }, { "slotId": "island_b_east_05", "x": 24, "y": 1, "z": 22, "facing": "east" }];

// source/server-addons/economy/src/runtime/storefronts.ts
var KEY4 = "economy:storefront_registry";
var coord2 = (p) => `${p.x},${p.y},${p.z}`;
var stamp = (bank) => computeChecksum3(JSON.stringify([bank.dimension, bank.origin, bank.structureHash]));
function storefrontSlots(bank) {
  return STOREFRONT_OFFSETS.map((offset) => {
    const { slotId, facing } = offset, x = bank.origin.x + offset.x, y = bank.origin.y + offset.y, z = bank.origin.z + offset.z;
    return { slotId, counter: { x, y, z }, shelf: { x, y: y + 1, z }, approach: { x: x + (facing === "east" ? 1 : -1), y, z }, facing };
  });
}
function bankBound(bank) {
  if (bank.dimension !== "minecraft:overworld" || bank.structureHash !== BANK_SETUP_TEMPLATE_SHA256 || ![bank.origin.x, bank.origin.y, bank.origin.z].every(Number.isSafeInteger)) throw Error("Storefronts require the current registered bank");
}
function read(bank) {
  bankBound(bank);
  const raw = world9.getDynamicProperty(KEY4);
  if (raw === void 0) return { version: 1, bankSignature: stamp(bank), revision: 1, bindings: [] };
  if (typeof raw !== "string") throw Error("Invalid storefront registry");
  const value = JSON.parse(raw);
  if (value.version !== 1 || value.bankSignature !== stamp(bank) || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Array.isArray(value.bindings) || value.bindings.length > BANK_SETUP_BAYS.length) throw Error("Storefront registry belongs to another bank or is corrupt");
  const bays = /* @__PURE__ */ new Set(), slots = /* @__PURE__ */ new Set(), approved = storefrontSlots(bank);
  for (const row of value.bindings) {
    const bay = BANK_SETUP_BAYS.find((b) => b.bayNumber === row.bayNumber);
    if (!bay || bay.stallId !== row.stallId || row.columnId !== `column_${row.bayNumber}` || !approved.some((s) => s.slotId === row.slotId) || bays.has(row.bayNumber) || slots.has(row.slotId) || !Number.isSafeInteger(row.revision) || row.revision < 1 || typeof row.linkedBy !== "string" || !row.linkedBy || !Number.isSafeInteger(row.linkedAt) || row.linkedAt < 0) throw Error("Invalid, duplicate or stale storefront binding");
    bays.add(row.bayNumber);
    slots.add(row.slotId);
  }
  return value;
}
function storefrontBindings(bank) {
  return read(bank).bindings.map((row) => ({ ...row }));
}
function storefrontRevision(bank) {
  return read(bank).revision;
}
function inspectStorefrontSlot(bank, slotId, placed) {
  bankBound(bank);
  const slot = storefrontSlots(bank).find((s) => s.slotId === slotId);
  if (!slot) throw Error("Choose a reviewed storefront position");
  const dimension = world9.getDimension(bank.dimension), counter = dimension.getBlock(slot.counter), shelf = dimension.getBlock(slot.shelf);
  for (const p of [slot.counter, slot.shelf, slot.approach]) if (p.x <= bank.bounds.min.x || p.x >= bank.bounds.max.x || p.z <= bank.bounds.min.z || p.z >= bank.bounds.max.z || p.y >= bank.origin.y + 6) throw Error("Storefront position is outside the approved downstairs area");
  if (!counter || !shelf) throw Error("Load this storefront before setup");
  if (placed) {
    if (counter.typeId !== "economy:market_stall" || shelf.typeId !== "minecraft:birch_shelf") throw Error("Place economy:market_stall with a birch shelf directly above");
    if (shelf.permutation.getState("minecraft:cardinal_direction") !== slot.facing) throw Error(`Face the birch shelf ${slot.facing}, toward the middle aisle`);
  } else if (!counter.isAir && counter.typeId !== "economy:market_stall" || !shelf.isAir && shelf.typeId !== "minecraft:birch_shelf") throw Error("This target contains another fixture; setup does not remove it");
  if (!dimension.getBlock({ ...slot.counter, y: slot.counter.y - 1 })?.isSolid) throw Error("Counter floor support is missing");
  if (!dimension.getBlock({ ...slot.shelf, y: slot.shelf.y + 1 })?.isAir) throw Error("Keep the owner-label space above the shelf clear");
  if (!dimension.getBlock(slot.approach)?.isAir || !dimension.getBlock({ ...slot.approach, y: slot.approach.y + 1 })?.isAir || !dimension.getBlock({ ...slot.approach, y: slot.approach.y - 1 })?.isSolid) throw Error("The storefront aisle must remain clear and supported");
  return slot;
}
function bindStorefront(bank, input, assertAuthorized, canRelink) {
  assertAuthorized();
  const registry = read(bank), bay = BANK_SETUP_BAYS.find((b) => b.bayNumber === input.bayNumber);
  if (!bay || registry.revision !== input.expectedRevision) throw Error("Storefront mapping changed; reopen the preview");
  if (!input.operatorId || input.operatorId.length > 160 || !Number.isSafeInteger(input.now) || input.now < 0) throw Error("Invalid linking identity or time");
  const columns = readColumnSetup(bank), column = columns.columns.find((c) => c.columnId === `column_${bay.bayNumber}` && c.stallId === bay.stallId);
  if (columns.phase !== "READY" || column?.units.length !== 4) throw Error("Finish the numbered upstairs bay before linking its storefront");
  inspectStorefrontSlot(bank, input.slotId, true);
  if (registry.bindings.some((b) => b.slotId === input.slotId && b.bayNumber !== bay.bayNumber)) throw Error("This fixture already belongs to another numbered bay");
  const previous = registry.bindings.find((b) => b.bayNumber === bay.bayNumber);
  if (previous && previous.slotId === input.slotId) return { ...previous };
  if (previous && !canRelink(bay.stallId)) throw Error("Return or resolve display samples before moving this storefront");
  assertAuthorized();
  const binding = { bayNumber: bay.bayNumber, stallId: bay.stallId, columnId: column.columnId, slotId: input.slotId, revision: (previous?.revision ?? 0) + 1, linkedBy: input.operatorId, linkedAt: input.now };
  const next = { ...registry, revision: registry.revision + 1, bindings: [...registry.bindings.filter((b) => b.bayNumber !== bay.bayNumber), binding].sort((a, b) => a.bayNumber - b.bayNumber) };
  const raw = JSON.stringify(next);
  if (utf8ByteLength2(raw) > 3e4) throw Error("Storefront registry exceeds capacity");
  world9.setDynamicProperty(KEY4, raw);
  if (world9.getDynamicProperty(KEY4) !== raw) throw Error("Storefront link save could not be verified; inspect before retrying");
  return { ...binding };
}
function boundStorefrontAt(bank, block) {
  if (!block || block.dimension.id !== bank.dimension) return;
  const slots = storefrontSlots(bank), slot = slots.find((s) => block.typeId === "economy:market_stall" && coord2(block.location) === coord2(s.counter) || block.typeId === "minecraft:birch_shelf" && coord2(block.location) === coord2(s.shelf));
  if (!slot) return;
  const binding = read(bank).bindings.find((b) => b.slotId === slot.slotId);
  if (!binding) return;
  try {
    inspectStorefrontSlot(bank, slot.slotId, true);
  } catch {
    return;
  }
  return { binding: { ...binding }, slot };
}
function unbindStorefront(bank, expected, revision, canRelease) {
  const registry = read(bank), current2 = registry.bindings.find((row) => row.bayNumber === expected.bayNumber);
  if (registry.revision !== revision || !current2 || current2.slotId !== expected.slotId || current2.revision !== expected.revision || current2.linkedBy !== expected.linkedBy || current2.linkedAt !== expected.linkedAt || !canRelease()) throw Error("Storefront ownership or shelf custody changed");
  const raw = JSON.stringify({ ...registry, revision: registry.revision + 1, bindings: registry.bindings.filter((row) => row !== current2) });
  world9.setDynamicProperty(KEY4, raw);
  if (world9.getDynamicProperty(KEY4) !== raw) throw Error("Storefront unlink could not be verified");
}
function storefrontLabel(slotId) {
  const index2 = STOREFRONT_OFFSETS.findIndex((slot) => slot.slotId === slotId);
  if (index2 < 0) throw Error("Unknown storefront position");
  return `Stall ${index2 + 1} \xB7 ${["Left wall", "Right wall", "Island A", "Island B"][Math.floor(index2 / 10)]}`;
}

// source/server-addons/economy/src/runtime/bank_protection_bridge.ts
var ALLOWED_BANK_BOARD_IDS = [
  "economy:market_board",
  "economy:wealth_board",
  "economy:job_board",
  "economy:lottery_terminal",
  "minecraft:cartography_table",
  "minecraft:lectern",
  "minecraft:frame",
  "minecraft:glow_frame",
  "minecraft:birch_shelf"
];
var acknowledgements = /* @__PURE__ */ new Map();
var installed = false;
function bankZoneId(state) {
  return computeChecksum3(JSON.stringify([state.dimension, state.origin, state.bounds]));
}
function normalizeBankFixtures(state, layout) {
  if (!layout) return void 0;
  const stalls = [];
  const seenStalls = /* @__PURE__ */ new Set();
  let placedCounters;
  let linkedShelves = [];
  try {
    if (organizedBankSetupReady(state)) {
      const bindings = storefrontBindings(state), slots = storefrontSlots(state);
      const relative = (p) => ({ x: p.x - state.origin.x, y: p.y - state.origin.y, z: p.z - state.origin.z });
      placedCounters = bindings.map((b) => ({ ...relative(slots.find((s) => s.slotId === b.slotId).counter), blockType: "economy:market_stall" }));
      linkedShelves = bindings.map((b) => ({ ...relative(slots.find((s) => s.slotId === b.slotId).shelf), typeId: "minecraft:birch_shelf" }));
    }
  } catch {
    return void 0;
  }
  for (const s of placedCounters ?? layout.shulkers ?? []) {
    if (!Number.isSafeInteger(s.x) || !Number.isSafeInteger(s.y) || !Number.isSafeInteger(s.z)) return void 0;
    const ax = state.origin.x + s.x;
    const ay = state.origin.y + s.y;
    const az = state.origin.z + s.z;
    if (ax < state.bounds.min.x || ax > state.bounds.max.x || ay < state.bounds.min.y || ay > state.bounds.max.y || az < state.bounds.min.z || az > state.bounds.max.z) {
      return void 0;
    }
    const typeId = s.blockType ?? (layout.layoutVersion === 2 ? "economy:market_stall" : "minecraft:yellow_shulker_box");
    if (layout.layoutVersion === 2) {
      if (typeId !== "economy:market_stall") return void 0;
    } else {
      if (typeof typeId !== "string" || !typeId.includes("shulker_box")) return void 0;
    }
    const key2 = `${s.x},${s.y},${s.z}`;
    if (seenStalls.has(key2)) return void 0;
    seenStalls.add(key2);
    stalls.push({ x: s.x, y: s.y, z: s.z, typeId });
  }
  if (stalls.length > 40) return void 0;
  const boards = [];
  const seenBoards = /* @__PURE__ */ new Set();
  for (const t of [...layout.terminals ?? [], ...linkedShelves]) {
    if (!ALLOWED_BANK_BOARD_IDS.includes(t.typeId)) continue;
    if (!Number.isSafeInteger(t.x) || !Number.isSafeInteger(t.y) || !Number.isSafeInteger(t.z)) return void 0;
    const ax = state.origin.x + t.x;
    const ay = state.origin.y + t.y;
    const az = state.origin.z + t.z;
    if (ax < state.bounds.min.x || ax > state.bounds.max.x || ay < state.bounds.min.y || ay > state.bounds.max.y || az < state.bounds.min.z || az > state.bounds.max.z) {
      return void 0;
    }
    const key2 = `${t.x},${t.y},${t.z}`;
    if (seenBoards.has(key2)) return void 0;
    seenBoards.add(key2);
    boards.push({ x: t.x, y: t.y, z: t.z, typeId: t.typeId });
  }
  if (boards.length > 160) return void 0;
  stalls.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
  boards.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
  const fixtures = { stalls, boards };
  const fixtureHash = computeChecksum3(JSON.stringify(fixtures));
  return { fixtures, fixtureHash };
}
function installBankProtectionBridge() {
  if (installed) return;
  installed = true;
  system7.afterEvents.scriptEventReceive.subscribe((event) => {
    if (event.id !== "economy:bank_protection_ack" || event.sourceType !== ScriptEventSource.Server || event.sourceEntity || event.sourceBlock) return;
    try {
      const data = JSON.parse(event.message);
      if (data.version !== 1 || !["landclaim", "grave"].includes(data.addon) || typeof data.zoneId !== "string" || typeof data.ready !== "boolean") return;
      const record = acknowledgements.get(data.zoneId);
      if (!record) return;
      if (!data.ready) {
        if (data.addon === "landclaim") {
          delete record.landclaim;
          delete record.landclaimFixtureHash;
        } else {
          delete record.grave;
        }
        return;
      }
      if (data.addon === "grave") {
        record.grave = Date.now();
        return;
      }
      if (data.addon === "landclaim") {
        if (record.invalidLayout) return;
        if (record.expectedFixtureHash) {
          if (typeof data.fixtureHash !== "string" || !data.fixtureHash || data.fixtureHash !== record.expectedFixtureHash) {
            return;
          }
          record.landclaimFixtureHash = data.fixtureHash;
          record.landclaim = Date.now();
          return;
        }
        if (typeof data.fixtureHash === "string" && data.fixtureHash) {
          record.landclaimFixtureHash = data.fixtureHash;
        }
        record.landclaim = Date.now();
      }
    } catch (_) {
    }
  });
}
function requestBankProtection(state, createClaim = false, layout) {
  installBankProtectionBridge();
  const zoneId = bankZoneId(state);
  let record = acknowledgements.get(zoneId);
  if (!record) {
    record = {};
    acknowledgements.set(zoneId, record);
  }
  const payload = {
    version: 1,
    zoneId,
    dimension: state.dimension,
    bounds: state.bounds,
    origin: state.origin,
    createClaim
  };
  if (layout) {
    const normalized = normalizeBankFixtures(state, layout);
    if (!normalized) {
      delete record.landclaim;
      delete record.landclaimFixtureHash;
      delete record.expectedFixtureHash;
      record.invalidLayout = true;
      return;
    }
    record.invalidLayout = false;
    if (record.expectedFixtureHash !== normalized.fixtureHash) {
      record.expectedFixtureHash = normalized.fixtureHash;
      delete record.landclaim;
      delete record.landclaimFixtureHash;
    }
    payload.fixtureHash = normalized.fixtureHash;
    payload.fixtures = normalized.fixtures;
  } else {
    delete record.invalidLayout;
  }
  system7.sendScriptEvent("economy:bank_protection", JSON.stringify(payload));
}
function bankProtectionReady(state, layout) {
  const zoneId = bankZoneId(state);
  const a = acknowledgements.get(zoneId);
  if (!a || a.invalidLayout) return false;
  const now2 = Date.now();
  const cutoff = now2 - 9e4;
  if (a.grave === void 0 || a.grave <= cutoff || a.grave > now2) return false;
  if (a.landclaim === void 0 || a.landclaim <= cutoff || a.landclaim > now2) return false;
  if (layout) {
    const normalized = normalizeBankFixtures(state, layout);
    if (!normalized) return false;
    if (a.landclaimFixtureHash !== normalized.fixtureHash) {
      return false;
    }
  } else if (a.expectedFixtureHash) {
    if (a.landclaimFixtureHash !== a.expectedFixtureHash) return false;
  }
  return true;
}

// source/server-addons/economy/src/runtime/stall_placement.ts
var KEY5 = "economy:self_serve_stalls";
var bankKey = (bank) => JSON.stringify([bank.dimension, bank.origin, bank.structureHash]);
function journal(bank) {
  const raw = world10.getDynamicProperty(KEY5);
  if (raw === void 0) return { bank: bankKey(bank), rows: [] };
  if (typeof raw !== "string") throw Error("Storefront recovery record cannot be read");
  const data = JSON.parse(raw), slots = storefrontSlots(bank);
  if (data.bank !== bankKey(bank) || !Array.isArray(data.rows) || data.rows.length > slots.length || new Set(data.rows.map((r) => r.slot)).size !== data.rows.length || new Set(data.rows.map((r) => r.bay)).size !== data.rows.length || data.rows.some((r) => !slots.some((s) => s.slotId === r.slot) || !BANK_SETUP_BAYS.some((b) => b.bayNumber === r.bay) || !r.account || typeof r.account !== "string" || !Number.isSafeInteger(r.sequence) || r.sequence < 1 || !Number.isSafeInteger(r.at) || r.at < 0 || !["PLACING", "OPEN", "REMOVING"].includes(r.phase))) throw Error("Storefront recovery requires review");
  return data;
}
function save(bank, note, remove = false) {
  const record = journal(bank), old = record.rows.find((row) => row.slot === note.slot);
  if (old && (old.account !== note.account || old.sequence !== note.sequence || old.bay !== note.bay || old.at !== note.at)) throw Error("Storefront placement changed");
  record.rows = record.rows.filter((row) => row.slot !== note.slot);
  if (!remove) record.rows.push(note);
  const raw = JSON.stringify(record);
  world10.setDynamicProperty(KEY5, raw);
  if (world10.getDynamicProperty(KEY5) !== raw) throw Error("Storefront recovery save unverified");
}
function cells(bank, slot) {
  const dim = world10.getDimension(bank.dimension), counter = dim.getBlock(slot.counter), shelf = dim.getBlock(slot.shelf);
  if (!counter || !shelf) throw Error("Load the storefront before continuing");
  return { dim, counter, shelf };
}
function clearForBuild(bank, slot) {
  return world10.getDimension(bank.dimension).getEntities({ location: slot.counter, volume: { x: 0.999, y: 1.999, z: 0.999 } }).length === 0;
}
var StallPlacement = class {
  constructor(platform, publish = (bank) => {
    requestBankProtection(bank, false, BANK_LAYOUT);
    platform.bank.refreshDisplays();
  }) {
    this.platform = platform;
    this.publish = publish;
  }
  preview;
  ownsBay(stallId) {
    const bank = this.platform.bank.getState();
    return !!bank && journal(bank).rows.some((row) => BANK_SETUP_BAYS.some((b) => b.bayNumber === row.bay && b.stallId === stallId));
  }
  ready(bank) {
    const p = this.platform, current2 = p.bank.getState();
    if (!p.services?.gateway.ready || p.bank.isMaintenance() || !p.engine.getBankCommission()?.commissioned || !current2 || bankKey(current2) !== bankKey(bank)) throw Error("Bank services are unavailable");
  }
  positions(bank, account2, options = {}) {
    this.ready(bank);
    const p = this.platform, services = p.services, store = services.registry(), owners = services.bindings(), own = owners.find((b) => b.accountId === account2);
    if (!store || store.phase !== "READY") return [];
    const ledger = p.engine.getLedger(), links = storefrontBindings(bank), notes = journal(bank).rows;
    if (account2 && [...ledger.stalls.values()].some((s) => s.ownerAccountId === account2)) return [];
    const bays = BANK_SETUP_BAYS.filter((b) => store.columns.some((c) => c.stallId === b.stallId) && !ledger.stalls.has(b.stallId) && !notes.some((n) => n.bay === b.bayNumber) && (own ? own.stallId === b.stallId : !owners.some((o) => o.stallId === b.stallId)));
    const free2 = bays.find((b) => !links.some((row) => row.bayNumber === b.bayNumber)), result = [];
    const now2 = Date.now(), signature3 = bankKey(bank);
    if (options.preview && (!this.preview || this.preview.bank !== signature3 || now2 >= this.preview.expires)) {
      this.preview = { bank: signature3, expires: now2 + 1e3, fits: /* @__PURE__ */ new Map() };
    }
    const fits = options.preview ? this.preview?.fits : void 0;
    for (const slot of storefrontSlots(bank)) {
      if (options.slotId && options.slotId !== slot.slotId) continue;
      if (notes.some((note) => note.slot === slot.slotId)) continue;
      const link = links.find((row) => row.slotId === slot.slotId);
      if (!link && p.isNativeSelfServeQualified?.() !== true) continue;
      const bay = link ? bays.find((b) => b.bayNumber === link.bayNumber) : free2;
      if (!bay) continue;
      const key2 = slot.slotId + (link ? ":built" : ":empty");
      let valid = fits?.get(key2);
      if (valid === void 0) try {
        inspectStorefrontSlot(bank, slot.slotId, !!link);
        valid = true;
        if (!link) {
          const { counter, shelf } = cells(bank, slot);
          valid = counter.isAir && shelf.isAir;
        }
      } catch {
        valid = false;
      }
      fits?.set(key2, valid);
      if (valid) result.push({ slot, bay: bay.bayNumber, legacy: !!link });
    }
    return result;
  }
  build(player, account2, bank, position, expectedFee, guard) {
    guard();
    const [current2] = this.positions(bank, account2, { slotId: position.slot.slotId });
    if (!current2 || current2.legacy !== position.legacy) throw Error("That spot was just taken. Choose another.");
    const { slot, bay, legacy } = current2, p = this.platform, service = p.services, at2 = Date.now(), baySpec = BANK_SETUP_BAYS.find((b) => b.bayNumber === bay);
    const sequence = service.gateway.nextSequence("services:" + account2), balance = p.engine.getAccount(account2);
    if (!balance || (service.binding(account2)?.marketTier ? 0 : 10) !== expectedFee || balance.coins < expectedFee) throw Error("Opening fee or available balance changed");
    const purchase = () => service.enable(account2, "MARKET", sequence, at2, { stallId: baySpec.stallId, displayName: player.name, location: { dimension: bank.dimension, ...slot.counter } });
    if (legacy) {
      purchase();
      try {
        p.bank.refreshDisplays();
      } catch {
        throw Error("Your stall is open. Its display refresh is pending.");
      }
      return;
    }
    if (!clearForBuild(bank, slot)) throw Error("Step clear of the counter before building");
    const rev = storefrontRevision(bank), note = { slot: slot.slotId, bay, at: at2, sequence, account: account2, phase: "PLACING" };
    save(bank, note);
    try {
      const { counter, shelf } = cells(bank, slot);
      if (!counter.isAir || !shelf.isAir) throw Error("Storefront cells changed");
      counter.setType("economy:market_stall");
      shelf.setPermutation(BlockPermutation3.resolve("minecraft:birch_shelf", { "minecraft:cardinal_direction": slot.facing }));
      bindStorefront(bank, { bayNumber: bay, slotId: slot.slotId, expectedRevision: rev, operatorId: account2, now: at2 }, guard, () => false);
      purchase();
    } catch (error) {
      this.recover(bank, note);
      throw error;
    }
    try {
      this.recover(bank, note);
    } catch (error) {
      console.warn("[Storefront publication] " + String(error));
      throw Error("Your stall was purchased. Its display is awaiting recovery.");
    }
  }
  reconcile(bank) {
    this.ready(bank);
    const ledger = this.platform.engine.getLedger();
    const pending2 = [];
    for (const note of journal(bank).rows) {
      const bay = BANK_SETUP_BAYS.find((b) => b.bayNumber === note.bay);
      if (note.phase === "OPEN" && ledger.stalls.get(bay.stallId)?.ownerAccountId === note.account) continue;
      try {
        this.recover(bank, note);
      } catch (error) {
        pending2.push(note.slot + " " + String(error));
      }
    }
    if (pending2.length) throw Error(pending2.join(" / "));
  }
  recover(bank, note) {
    this.ready(bank);
    const p = this.platform, slot = storefrontSlots(bank).find((s) => s.slotId === note.slot), bay = BANK_SETUP_BAYS.find((b) => b.bayNumber === note.bay);
    const stall = p.engine.getLedger().stalls.get(bay.stallId), links = storefrontBindings(bank);
    const link = links.find((row) => row.slotId === note.slot || row.bayNumber === note.bay);
    if (link && (link.slotId !== note.slot || link.bayNumber !== note.bay || link.linkedBy !== note.account || link.linkedAt !== note.at)) throw Error("Storefront mapping changed during recovery");
    if (stall) {
      if (stall.ownerAccountId !== note.account || !link || stall.createdAt !== note.at || note.phase === "REMOVING") throw Error("Storefront ownership changed during recovery");
      if (note.phase === "PLACING") {
        inspectStorefrontSlot(bank, note.slot, true);
        this.publish(bank);
        save(bank, { ...note, phase: "OPEN" });
      }
      return;
    }
    const { counter, shelf } = cells(bank, slot);
    if (!counter.isAir && counter.typeId !== "economy:market_stall" || !shelf.isAir && (shelf.typeId !== "minecraft:birch_shelf" || shelf.permutation.getState("minecraft:cardinal_direction") !== slot.facing)) throw Error("Storefront fixtures changed during recovery");
    if (note.phase === "OPEN" && !link) throw Error("Released storefront mapping needs review");
    if (link && p.canRelinkStorefront?.(bay.stallId) !== true) throw Error("Return all display stock before removing this storefront");
    if (note.phase !== "REMOVING") {
      note = { ...note, phase: "REMOVING" };
      save(bank, note);
    }
    if (link) unbindStorefront(bank, link, storefrontRevision(bank), () => p.canRelinkStorefront?.(bay.stallId) === true);
    if (!shelf.isAir) shelf.setType("minecraft:air");
    if (!counter.isAir) counter.setType("minecraft:air");
    const after = cells(bank, slot);
    if (!after.shelf.isAir || !after.counter.isAir) throw Error("Storefront removal unverified");
    this.publish(bank);
    save(bank, note, true);
  }
};

// source/server-addons/economy/src/gameplay/stall_selection.ts
var distance = (p, spot) => Math.hypot(p.location.x - spot.slot.counter.x - 0.5, p.location.y - spot.slot.counter.y, p.location.z - spot.slot.counter.z - 0.5);
var StallSelection = class {
  constructor(platform) {
    this.platform = platform;
    this.placement = new StallPlacement(platform);
  }
  active = /* @__PURE__ */ new Map();
  interval;
  recoveryError;
  get recoveryPending() {
    return !!this.recoveryError;
  }
  placement;
  start(player) {
    const p = this.platform, bank = p.bank.getState();
    if (!bank || !p.bank.canUseTeller(player) || !p.bank.canMutate(player) || !requireBankAccess(player, p)) return;
    const prior = this.active.get(player.id);
    if (prior) this.end(prior);
    try {
      this.reconcile();
      const account2 = p.account(player), positions = this.placement.positions(bank, account2, { preview: true });
      if (!positions.length) {
        player.sendMessage("No stall position is available for your account right now.");
        return;
      }
      this.active.set(player.id, {
        player,
        account: account2,
        bank,
        positions,
        fee: p.services.binding(account2)?.marketTier ? 0 : 10,
        deadline: Date.now() + 12e4,
        phase: "PICK",
        nextRefresh: 0,
        wasCrouching: player.isSneaking,
        labels: /* @__PURE__ */ new Map()
      });
      player.sendMessage("Choose a glowing stall position and crouch. At a prebuilt stall, stand in front of the shelf.");
      if (this.interval === void 0) this.interval = system8.runInterval(() => this.tick(), 4);
    } catch (error) {
      player.sendMessage(String(error));
    }
  }
  held(id2, except) {
    return [...this.active.values()].some((s) => s !== except && s.phase === "HELD" && s.chosen?.slot.slotId === id2);
  }
  reconcile() {
    const bank = this.platform.bank.getState();
    if (!bank || !this.platform.services?.gateway.ready || this.platform.bank.isMaintenance()) return;
    try {
      this.placement.reconcile(bank);
      this.recoveryError = void 0;
    } catch (error) {
      const message = String(error);
      if (message !== this.recoveryError) console.warn("[STORE_FRONT_RECOVERY] " + message);
      this.recoveryError = message;
    }
  }
  available(bank) {
    try {
      return this.placement.positions(bank, void 0, { preview: true }).filter((s) => !this.held(s.slot.slotId)).length;
    } catch {
      return 0;
    }
  }
  end(s, message) {
    for (const shape of s.labels.values()) try {
      shape.remove();
    } catch {
    }
    s.labels.clear();
    for (const [id2, session] of this.active) if (session === s) this.active.delete(id2);
    if (!this.active.size && this.interval !== void 0) {
      system8.clearRun(this.interval);
      this.interval = void 0;
    }
    if (message && s.player.isValid) s.player.sendMessage(message);
  }
  valid(s, now2) {
    const p = s.player, b = s.bank, l = p.isValid ? p.location : void 0;
    return !!l && now2 < s.deadline && p.dimension.id === b.dimension && l.x >= b.bounds.min.x && l.x <= b.bounds.max.x && l.z >= b.origin.z + 14 && l.z <= b.bounds.max.z && l.y >= b.origin.y && l.y < b.origin.y + 6 && this.platform.account(p) === s.account;
  }
  labels(s, open) {
    const nearest = open.filter((pos) => distance(s.player, pos) <= 12).sort((a, b) => distance(s.player, a) - distance(s.player, b)).slice(0, 12);
    const keep = new Set(nearest.map((row) => row.slot.slotId));
    for (const [id2, shape] of s.labels) if (!keep.has(id2)) {
      shape.remove();
      s.labels.delete(id2);
    }
    for (const pos of nearest) {
      const id2 = pos.slot.slotId, c = pos.slot.counter, dim = s.player.dimension;
      const text = storefrontLabel(id2).replace(" \xB7 ", "\n") + (s.phase === "HELD" ? "\nStep off to build" : "");
      let shape = s.labels.get(id2);
      if (!shape) {
        shape = new TextPrimitive({ dimension: dim, x: c.x + 0.5, y: c.y + 2, z: c.z + 0.5 }, text);
        shape.defaultVisibleToAll = false;
        shape.visibleTo = [s.player];
        shape.scale = 0.55;
        shape.depthTest = true;
        world11.primitiveShapesManager.addText(shape, dim);
        s.labels.set(id2, shape);
      } else if (shape.text !== text) shape.setText(text);
    }
  }
  async review(s, spot) {
    const player = s.player;
    s.phase = "REVIEW";
    try {
      const balance = this.platform.engine.getAccount(s.account)?.coins ?? 0;
      const choice = await showMenu(player, {
        area: "Market",
        screen: "Open your stall here?",
        body: [storefrontLabel(spot.slot.slotId), `Fee: ${s.fee} coins \xB7 Balance after: ${balance - s.fee} coins`],
        buttons: [{ id: "open", label: s.fee ? `Open stall for ${s.fee} coins` : "Reopen stall for free", role: "primary" }, { id: "again", label: "Pick another" }, { id: "cancel", label: "Cancel" }],
        exit: "none"
      });
      if (![...this.active.values()].includes(s)) return;
      if (!this.valid(s, Date.now()) || choice.kind !== "selected" || choice.id === "cancel") {
        this.end(s, "Stall selection cancelled.");
        return;
      }
      if (choice.id === "again") {
        s.phase = "PICK";
        s.wasCrouching = player.isSneaking;
        return;
      }
      if (choice.id !== "open" || this.held(spot.slot.slotId, s) || distance(player, spot) > 4) {
        this.end(s, "This position is no longer available.");
        return;
      }
      s.chosen = spot;
      s.phase = "HELD";
      s.deadline = Date.now() + 3e4;
      s.nextRefresh = 0;
    } catch (error) {
      this.end(s, String(error));
    }
  }
  tick() {
    const now2 = Date.now();
    for (const s of this.active.values()) try {
      if (!this.valid(s, now2)) {
        this.end(s, "Stall selection ended.");
        continue;
      }
      if (s.phase === "REVIEW") continue;
      const p = s.player;
      if (s.phase === "HELD" && s.chosen) {
        const spot = s.chosen;
        if (distance(p, spot) > 5) {
          this.end(s, "You left the chosen position.");
          continue;
        }
        if (spot.legacy || clearForBuild(s.bank, spot.slot)) {
          this.placement.build(p, s.account, s.bank, spot, s.fee, () => {
            if (!this.valid(s, Date.now()) || !this.platform.bank.canMutate(p) || !requireBankAccess(p, this.platform)) throw Error("Bank access changed.");
          });
          this.end(s, `${storefrontLabel(spot.slot.slotId)} is open. Use the shelf to list items.`);
          try {
            p.playSound("random.levelup");
            p.spawnParticle("minecraft:totem_particle", spot.slot.approach);
          } catch {
          }
          continue;
        }
      }
      if (now2 >= s.nextRefresh) {
        s.nextRefresh = now2 + 1e3;
        if (s.phase === "PICK") s.positions = this.placement.positions(s.bank, s.account, { preview: true }).filter((pos) => !this.held(pos.slot.slotId, s));
        const open = s.chosen ? [s.chosen] : s.positions;
        for (const pos of open) {
          const c = pos.legacy ? pos.slot.approach : pos.slot.counter;
          try {
            p.spawnParticle("minecraft:basic_flame_particle", { x: c.x + 0.5, y: c.y + 0.2, z: c.z + 0.5 });
          } catch {
          }
        }
        this.labels(s, open);
        const seconds = Math.ceil((s.deadline - now2) / 1e3), clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
        writeHudOnce(p, `${s.chosen ? "Step off to build" : "Stand on a glowing spot and crouch"} \xB7 ${clock} left`, { priority: "direction", ticks: 22 });
      }
      if (s.phase === "PICK" && p.isSneaking && !s.wasCrouching) {
        const spot = s.positions.find((pos) => {
          const c = pos.legacy ? pos.slot.approach : pos.slot.counter;
          return Math.floor(p.location.x) === c.x && Math.floor(p.location.y) === c.y && Math.floor(p.location.z) === c.z;
        });
        if (spot && !this.held(spot.slot.slotId, s)) void this.review(s, spot);
      }
      s.wasCrouching = p.isSneaking;
    } catch (error) {
      this.end(s, String(error));
    }
  }
};

// source/server-addons/economy/src/runtime/competitive_qualification.ts
var COMPETITIVE_NATIVE_PROOF_SHA256 = "cb25fef4efc8650c2a05897acc0e4eda875f2059b53f576f797110d32e978ac8";
function isNativeSelfServeQualified() {
  return true;
}
function isNativeArenaHeightMoveQualified() {
  return true;
}
function isNativeShelfDisplayQualified() {
  return true;
}
function isNativeCatalogQualified() {
  return false;
}
function isNativeHuntingCacheQualified() {
  return false;
}
function isNativeStaffReserveQualified() {
  return false;
}
function isNativePracticeQualified() {
  return true;
}
function isNativeCompetitivePolicyQualified() {
  return true;
}

// source/server-addons/economy/src/core/listing_policy.ts
function listingBlockReason(typeId) {
  const id2 = typeId.trim().toLowerCase();
  if (id2.startsWith("effect99:")) return "Gravestones and grave keys can\u2019t be sold.";
  if (id2.startsWith("ba:")) return "The Advancements book can\u2019t be sold.";
  if (id2.startsWith("economy:")) return "Server Cards, compasses and other server items can\u2019t be sold.";
  return void 0;
}

// source/server-addons/economy/src/core/inventory_capacity.ts
function canFitCheckout(slots, deliveries, port2) {
  if (slots.length < 1 || slots.length > 256 || deliveries.length < 1 || deliveries.length > 96) return false;
  try {
    const valid = (count3, max) => Number.isSafeInteger(max) && max >= 1 && max <= 255 && Number.isSafeInteger(count3) && count3 >= 1 && count3 <= max;
    const virtual = slots.map((item2) => {
      if (item2 === void 0) return void 0;
      const count3 = port2.amount(item2), max = port2.maximum(item2);
      if (!valid(count3, max)) throw Error("Invalid inventory stack");
      return { item: item2, count: count3, max };
    });
    for (const item2 of deliveries) {
      const max = port2.maximum(item2);
      let remaining = port2.amount(item2);
      if (!valid(remaining, max)) return false;
      for (const slot of virtual) {
        if (!slot || slot.max !== max || slot.count >= max || !port2.stackable(slot.item, item2)) continue;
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

// source/server-addons/economy/src/runtime/inventory.ts
import {
  world as world12,
  system as system9,
  ItemStack as ItemStack4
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
    for (const p of world12.getAllPlayers()) {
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
    const worldPlayerId = world12.getDynamicProperty(`bedrock_econ:account_binding:${holderId}`);
    if (typeof worldPlayerId === "string" && worldPlayerId !== player.id) {
      throw new Error(`Conflicting world reverse binding for account ${holderId}`);
    }
    const worldAccountId = world12.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`);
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
      tick: system9.currentTick,
      handle
    }]);
    return handle;
  }
  selectStacks(holderId, slots) {
    this.activeBindings.delete(holderId);
    if (!Array.isArray(slots) || slots.length < 1 || slots.length > 6 || new Set(slots).size !== slots.length) throw Error("Choose one to six distinct inventory slots");
    const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
    if (!container2) throw Error("Player inventory container unavailable");
    const bindings = slots.map((slot) => {
      if (!Number.isSafeInteger(slot) || slot < 0 || slot >= container2.size) throw Error("Invalid component slot");
      const item2 = container2.getItem(slot);
      if (!item2) throw Error("A component slot is empty");
      return { slot, tick: system9.currentTick, handle: item2.clone() };
    });
    this.activeBindings.set(holderId, bindings);
    return bindings.map((b) => b.handle);
  }
  /** Bind an exact stackable variant across inventory slots for one synchronous
   * listing transaction. Each removal revalidates every remaining native slot. */
  selectStockGroup(holderId, slots) {
    this.activeBindings.delete(holderId);
    if (!Array.isArray(slots) || !slots.length || slots.length > 36 || new Set(slots).size !== slots.length) throw Error("Choose distinct inventory stock slots");
    const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
    if (!container2) throw Error("Inventory is unavailable");
    const group = slots.map((slot) => {
      if (!Number.isSafeInteger(slot) || slot < 0 || slot >= container2.size) throw Error("Invalid stock slot");
      const item2 = container2.getItem(slot);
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
    this.activeBindings.set(holderId, [{ slot: slots[0], tick: system9.currentTick, handle, group }]);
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
    if (binding.tick !== system9.currentTick) throw Error("Stock selection expired");
    const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
    if (!container2) throw Error("Inventory unavailable");
    for (const entry of binding.group ?? []) {
      const current2 = container2.getItem(entry.slot);
      if (!current2 || displaySampleIdentity(current2) !== displaySampleIdentity(entry.expected)) throw Error("Exact inventory stock changed");
    }
  }
  removeStockGroup(holderId, binding, count3) {
    this.verifyStockGroup(holderId, binding);
    const group = binding.group, total2 = group.reduce((sum, entry) => sum + entry.expected.amount, 0);
    if (!Number.isSafeInteger(count3) || count3 < 1 || count3 > binding.handle.maxAmount || count3 > total2) return { success: false, errorReason: "INVALID_STOCK_QUANTITY" };
    const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory").container, result = binding.handle.clone();
    result.amount = count3;
    let remaining = count3;
    for (const entry of group) {
      if (!remaining) break;
      const take = Math.min(entry.expected.amount, remaining), left = entry.expected.amount - take;
      if (left) {
        const next = entry.expected.clone();
        next.amount = left;
        container2.setItem(entry.slot, next);
        const actual = container2.getItem(entry.slot);
        if (!actual || displaySampleIdentity(actual) !== displaySampleIdentity(next)) throw Error("Stock source write is uncertain");
        entry.expected = next;
      } else {
        container2.setItem(entry.slot, void 0);
        if (container2.getItem(entry.slot) !== void 0) throw Error("Stock source removal is uncertain");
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
    const player = this.getPlayer(holderId), container2 = player.getComponent("minecraft:inventory")?.container;
    if (!player.isValid || !container2) throw Error("Authenticated recipient inventory is unavailable");
    return { container: container2, playerId: player.id };
  }
  canReceiveItems(holderId, items2) {
    try {
      const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
      if (!container2) return false;
      return canFitCheckout(Array.from({ length: container2.size }, (_, slot) => container2.getItem(slot)), items2, { amount: (item2) => item2.amount, maximum: (item2) => item2.maxAmount, stackable: (left, right) => left.isStackableWith(right) });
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
    let count3 = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (item2 && this.isOrdinaryDiamond(item2)) {
        count3 += item2.amount;
      }
    }
    return count3;
  }
  removeDiamonds(holderId, count3) {
    if (count3 <= 0) return { success: true, removedCount: 0 };
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return { success: false, removedCount: 0 };
    if (this.countDiamonds(holderId) < count3) {
      return { success: false, removedCount: 0 };
    }
    let remaining = count3;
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
    return { success: remaining === 0, removedCount: count3 - remaining };
  }
  addDiamonds(holderId, count3) {
    if (count3 <= 0) return { success: true, addedCount: 0 };
    if (this.getDiamondCapacity(holderId) < count3) {
      return { success: false, addedCount: 0 };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return { success: false, addedCount: 0 };
    let remaining = count3;
    while (remaining > 0) {
      const chunk = Math.min(remaining, 64);
      const stack = new ItemStack4("minecraft:diamond", chunk);
      const rem = inv.container.addItem(stack);
      if (rem && rem.amount > 0) {
        remaining -= chunk - rem.amount;
        break;
      }
      remaining -= chunk;
    }
    return { success: remaining === 0, addedCount: count3 - remaining };
  }
  hasItem(holderId, itemMatcher, count3) {
    if (count3 <= 0) return true;
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return false;
    const bindings = this.activeBindings.get(holderId) ?? [];
    for (const binding of bindings) if (binding.tick === system9.currentTick && itemMatcher(binding.handle)) {
      if (binding.group) {
        try {
          this.verifyStockGroup(holderId, binding);
          return binding.group.reduce((sum, entry) => sum + entry.expected.amount, 0) >= count3;
        } catch {
          return false;
        }
      }
      const actual = inv.container.getItem(binding.slot);
      if (actual && displaySampleIdentity(actual) === displaySampleIdentity(binding.handle) && actual.amount >= count3) return true;
    }
    let total2 = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (item2 && itemMatcher(item2)) {
        total2 += item2.amount;
        if (total2 >= count3) return true;
      }
    }
    return false;
  }
  removeItem(holderId, matcherOrSlot, count3) {
    if (count3 <= 0) {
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
      if (bindings.some((binding2) => binding2.tick !== system9.currentTick)) {
        this.activeBindings.delete(holderId);
        return { success: false, errorReason: "SELECTION_EXPIRED" };
      }
      const matches2 = bindings.filter((binding2) => matcherOrSlot(binding2.handle));
      if (matches2.length !== 1) return { success: false, errorReason: matches2.length ? "MATCHER_AMBIGUOUS" : "MATCHER_MISMATCH" };
      const binding = matches2[0];
      if (binding.group) return this.removeStockGroup(holderId, binding, count3);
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
    if (currentStack.amount < count3) {
      return { success: false, errorReason: "INSUFFICIENT_ITEMS" };
    }
    const removedPayload = currentStack.clone();
    removedPayload.amount = count3;
    if (currentStack.amount === count3) {
      inv.container.setItem(targetSlot, void 0);
    } else {
      currentStack.amount -= count3;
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

// source/server-addons/economy/src/runtime/listing_guarded_inventory.ts
var ListingGuardedInventory = class extends MinecraftInventory {
  isSupportedItem(item2) {
    const blocked = item2 ? listingBlockReason(item2.typeId) : void 0;
    return blocked ? { supported: false, reason: blocked } : super.isSupportedItem(item2);
  }
};

// source/server-addons/economy/src/runtime/bank_setup_evidence.ts
var BANK_SETUP_NATIVE_PROOF_SHA256 = "e735a90274b20ff055d5143002851de158d5222f824f83a64e4f742f636766c4";

// source/server-addons/economy/src/runtime/auction_qualification.ts
var AUCTION_NATIVE_QUALIFICATION_SHA256 = "ea0ec094873bbcfc3442139947e4de20ea0e08cdf3043e6e3ebcbf427d256e9a";
function isNativeAuctionDeliveryQualified(day) {
  return AUCTION_NATIVE_QUALIFICATION_SHA256.length === 64 && Number.isSafeInteger(day) && day >= 1 && day <= 24;
}

// source/server-addons/economy/src/runtime/listing_shelves.ts
var SHELF_BUSY_MESSAGE = "This shop is updating its display. Reopen the shop in a moment.";
var ListingShelves = class {
  constructor(store, engine, native, escrow, qualified) {
    this.store = store;
    this.engine = engine;
    this.native = native;
    this.escrow = escrow;
    this.qualified = qualified;
  }
  busy = /* @__PURE__ */ new Set();
  mutating = /* @__PURE__ */ new Set();
  refreshFinished = /* @__PURE__ */ new Map();
  waitingForRefresh = /* @__PURE__ */ new Set();
  // Every stall shares the bank's physical transfer blocks. Serialize only
  // calls that actually move originals through those blocks.
  workspaceTail = Promise.resolve();
  async transfer(operation) {
    const previous = this.workspaceTail;
    let release;
    this.workspaceTail = new Promise((resolve) => {
      release = resolve;
    });
    try {
      await previous;
      await operation();
    } finally {
      release();
    }
  }
  key(stall) {
    return `listing_shelf_v1_${stall}`;
  }
  state(stall) {
    const shop = this.engine.getLedger().stalls.get(stall);
    if (!shop) throw Error("Shop is unavailable");
    const raw = this.store.loadShard(this.key(stall));
    if (raw === null) return { version: 1, owner: shop.ownerAccountId, choices: [], cursor: 0, nextRotationAt: 0 };
    const value = JSON.parse(raw);
    if (value.version !== 1 || typeof value.owner !== "string" || !Array.isArray(value.choices) || value.choices.length > 9 || new Set(value.choices.map((row) => `${row.lotId}:${row.component}`)).size !== value.choices.length || value.choices.some((row) => typeof row.lotId !== "string" || !row.lotId || !Number.isSafeInteger(row.component) || row.component < 0 || row.component > 5) || !Number.isSafeInteger(value.cursor) || value.cursor < 0 || !Number.isSafeInteger(value.nextRotationAt) || value.nextRotationAt < 0) throw Error("Listing shelf selection is invalid");
    if (value.owner !== shop.ownerAccountId) {
      if (!this.native.canRelink(stall)) throw Error("Old shelf custody still belongs to its original owner");
      return { version: 1, owner: shop.ownerAccountId, choices: [], cursor: 0, nextRotationAt: 0 };
    }
    return value;
  }
  save(stall, value) {
    const raw = JSON.stringify(value);
    this.store.saveShard(this.key(stall), raw);
    if (this.store.loadShard(this.key(stall)) !== raw) throw Error("Shelf selection save unverified");
  }
  choices(stall) {
    const shop = this.engine.getLedger().stalls.get(stall);
    if (!shop || shop.status !== "ACTIVE") return [];
    return shop.lotIds.flatMap((id2) => {
      const lot = this.engine.getLedger().lots.get(id2);
      if (!lot || lot.status !== "ACTIVE" || lot.sellerAccountId !== shop.ownerAccountId || lot.catalog && !lot.catalog.stock.length) return [];
      return lot.catalog ? lot.catalog.components.map((component, index2) => ({ lotId: id2, component: index2, label: `${lot.catalog.name}: ${component.preview.nameTag || component.preview.typeId.replace("minecraft:", "").replace(/_/g, " ")}` })) : [{ lotId: id2, component: 0, label: lot.itemPreview.nameTag || lot.itemPreview.typeId.replace("minecraft:", "").replace(/_/g, " ") }];
    });
  }
  ready(stall, creating = false) {
    try {
      if (this.native.isMoving(stall) || this.busy.has(stall) && !this.mutating.has(stall)) return false;
      const record = this.native.snapshot(stall);
      if (record.status !== "READY" || record.pending) return false;
      if (creating && this.mutating.has(stall) && record.samples.length && this.qualified()) {
        const loans = this.escrow.stockLoans(stall);
        return loans.length === record.samples.length && record.samples.every((sample) => sample.place === "SHELF" && loans.some((row) => row.key === sample.sourceKey && row.loan.phase === "BORROWED" && row.loan.id === sample.identity.sampleId));
      }
      return this.escrow.stockReady(stall) && !record.samples.some((sample) => sample.sourceKey);
    } catch {
      return false;
    }
  }
  async recall(stall) {
    const record = this.native.snapshot(stall);
    if (record.samples.some((sample) => !sample.sourceKey)) {
      if (record.status !== "READY") throw Error("Legacy sample return needs owner recovery");
      return;
    }
    if (record.samples.length || record.pending || this.escrow.stockLoans(stall).length) await this.transfer(() => this.native.recallListingStock(stall));
  }
  async draw(stall, rotate = false) {
    if (!this.qualified()) return;
    const shop = this.engine.getLedger().stalls.get(stall);
    if (!shop || shop.status !== "ACTIVE") return;
    const record = this.native.snapshot(stall);
    if (record.samples.some((sample) => !sample.sourceKey)) return;
    if (record.pending) throw Error("Resolve the shelf transfer before redrawing");
    const state = this.state(stall), available = this.choices(stall), limit = (shop.tier ?? 5) >= 10 ? 9 : 3;
    let pool = state.choices.length ? state.choices.map((row) => available.find((choice) => choice.lotId === row.lotId && choice.component === row.component)).filter((row) => !!row) : available.slice(0, limit);
    if (!pool.length) pool = available.slice(0, limit);
    if (rotate && pool.length > 3) state.cursor = (state.cursor + 3) % pool.length;
    const selected = Array.from({ length: Math.min(3, pool.length) }, (_, index2) => pool[(state.cursor + index2) % pool.length]);
    const keys = selected.map((choice) => {
      const lot = this.engine.getLedger().lots.get(choice.lotId);
      return lot.catalog ? lot.catalog.stock[0].escrowSlotKeys[choice.component] : lot.escrowSlotKey;
    });
    state.nextRotationAt = Date.now() + 6e4;
    this.save(stall, state);
    if (record.samples.length && !record.samples.every((sample, i) => sample.sourceKey === keys[i])) return;
    if (keys.length > record.samples.length) await this.transfer(() => this.native.showListingStock(stall, keys));
  }
  async withStockReady(stall, guard, action, creating = false) {
    const refresh = this.refreshFinished.get(stall);
    if (refresh && !this.waitingForRefresh.has(stall)) {
      this.waitingForRefresh.add(stall);
      try {
        await refresh;
      } finally {
        this.waitingForRefresh.delete(stall);
      }
    }
    if (this.native.isMoving(stall) || this.busy.has(stall) || this.waitingForRefresh.has(stall)) throw Error(SHELF_BUSY_MESSAGE);
    this.busy.add(stall);
    try {
      guard();
      const record = this.native.snapshot(stall);
      const append = creating && this.qualified() && record.status === "READY" && !record.pending && record.samples.length > 0 && record.samples.every((s) => s.sourceKey && s.place === "SHELF");
      if (!append) await this.recall(stall);
      guard();
      this.mutating.add(stall);
      if (!this.ready(stall, creating)) throw Error("Shelf originals remain held; inspect their native custody");
      let result;
      try {
        result = action();
      } finally {
        this.mutating.delete(stall);
      }
      try {
        await this.draw(stall);
      } catch (error) {
        console.warn(`[LISTING_SHELF_DRAW] Saved transaction result retained; display requires recovery: ${String(error)}`);
      }
      return result;
    } finally {
      this.mutating.delete(stall);
      this.busy.delete(stall);
    }
  }
  async select(stall, choices, guard) {
    if (this.busy.has(stall) || this.waitingForRefresh.has(stall)) throw Error(SHELF_BUSY_MESSAGE);
    this.busy.add(stall);
    try {
      guard();
      const shop = this.engine.getLedger().stalls.get(stall), available = this.choices(stall), limit = (shop?.tier ?? 5) >= 10 ? 9 : 3;
      if (!shop || choices.length > limit || new Set(choices.map((row) => `${row.lotId}:${row.component}`)).size !== choices.length || choices.some((row) => !available.some((option) => option.lotId === row.lotId && option.component === row.component))) throw Error(`Choose up to ${limit} distinct available listing components`);
      await this.recall(stall);
      guard();
      const state = this.state(stall);
      state.choices = choices.map((row) => ({ ...row }));
      state.cursor = 0;
      state.nextRotationAt = 0;
      this.save(stall, state);
      await this.draw(stall);
    } finally {
      this.busy.delete(stall);
    }
  }
  async migrateLegacy(stall, player, guard) {
    if (this.busy.has(stall) || this.waitingForRefresh.has(stall)) throw Error(SHELF_BUSY_MESSAGE);
    this.busy.add(stall);
    try {
      guard();
      const record = this.native.snapshot(stall);
      if (record.samples.some((sample) => !sample.sourceKey)) await this.transfer(() => {
        guard();
        return this.native.returnAll(stall, player);
      });
      else await this.recall(stall);
      guard();
      await this.draw(stall);
    } finally {
      this.busy.delete(stall);
    }
  }
  async refresh(stall) {
    if (this.busy.has(stall) || this.waitingForRefresh.has(stall) || !this.qualified()) return;
    const shop = this.engine.getLedger().stalls.get(stall);
    if (!shop || shop.status !== "ACTIVE") return;
    const state = this.state(stall), record = this.native.snapshot(stall);
    if (record.samples.some((sample) => !sample.sourceKey) || record.status !== "READY" || record.pending) return;
    if (record.samples.length && ((shop.tier ?? 5) < 10 || Date.now() < state.nextRotationAt)) return;
    let release;
    this.refreshFinished.set(stall, new Promise((resolve) => {
      release = resolve;
    }));
    this.busy.add(stall);
    try {
      await this.recall(stall);
      await this.draw(stall, true);
    } finally {
      this.busy.delete(stall);
      this.refreshFinished.delete(stall);
      release();
    }
  }
};

// source/server-addons/economy/src/runtime/shelf_displays.ts
import { world as world13, system as system10, BlockPermutation as BlockPermutation4 } from "@minecraft/server";
var wait2 = () => new Promise((resolve) => system10.runTimeout(resolve, 1));
var entityProperty = "economy:display_transit";
var NativeShelfDisplays = class {
  constructor(store, escrow, context2, qualified, account2) {
    this.store = store;
    this.escrow = escrow;
    this.context = context2;
    this.qualified = qualified;
    this.account = account2;
  }
  busy = /* @__PURE__ */ new Set();
  failed = /* @__PURE__ */ new Set();
  rotatingLoaded = false;
  key(stall) {
    return `shelf_samples_${stall}`;
  }
  workKey(ctx) {
    return `shelf_workspace_${ctx.bankId}`;
  }
  buffers(stall) {
    return Array.from({ length: 6 }, (_, i) => `display:${stall}:buffer:${i}`);
  }
  ownedBuffers(stall) {
    return this.buffers(stall).filter((key2) => this.escrow.owns(key2, stall));
  }
  load(ctx) {
    const raw = this.store.loadShard(this.key(ctx.stallId));
    if (raw === null) return {
      version: 1,
      bankId: ctx.bankId,
      stallId: ctx.stallId,
      owner: ctx.owner,
      fixtureRevision: ctx.binding.revision,
      fixtureSlot: ctx.binding.slotId,
      revision: 1,
      nextSample: 1,
      status: "READY",
      cursor: 0,
      nextRotationAt: 0,
      samples: []
    };
    if (utf8ByteLength2(raw) > 3e4) throw Error("Display custody evidence exceeds its bound");
    const value = JSON.parse(raw);
    if (value.version !== 1 || value.bankId !== ctx.bankId || value.stallId !== ctx.stallId || value.owner !== ctx.owner && (value.samples?.length || value.pending) || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Number.isSafeInteger(value.nextSample) || value.nextSample < 1 || !Number.isSafeInteger(value.cursor) || value.cursor < 0 || !Number.isSafeInteger(value.nextRotationAt) || value.nextRotationAt < 0 || !["READY", "INTENT", "HELD"].includes(value.status) || !Array.isArray(value.samples) || value.samples.length > 9 || new Set(value.samples.map((s) => s.identity?.sampleId)).size !== value.samples.length || value.samples.some((s) => s.identity?.version !== 1 || typeof s.identity.original !== "string" || !s.identity.original || !Array.isArray(s.identity.originalLore) || s.identity.originalLore.length > 20 || typeof s.identity.marker !== "string" || s.identity.marker !== `\xA70[economy-display:${s.identity.sampleId}]` || s.sourceKey !== void 0 && (!s.sourceKey.startsWith("esc_") || typeof s.sourceOriginal !== "string") || !["SHELF", "BUFFER"].includes(s.place) || s.place === "BUFFER" && !this.buffers(ctx.stallId).includes(s.buffer ?? ""))) throw Error("Display ownership or custody journal is invalid");
    if (value.samples.length || value.pending) {
      if (value.fixtureRevision !== ctx.binding.revision || value.fixtureSlot !== ctx.binding.slotId) throw Error("The display fixture changed while it still owns items");
    }
    if (value.status !== "READY" && !value.pending || value.pending && (!["DEPOSIT", "ROTATE", "RETURN", "BORROW", "RECALL"].includes(value.pending.kind) || typeof value.pending.nonce !== "string" || !value.pending.nonce || typeof value.pending.hopper !== "boolean")) throw Error("Display transfer evidence is missing");
    if (value.pending?.appendPhase && (value.pending.kind !== "BORROW" || !["COPYING", "STAGED", "SWAPPING"].includes(value.pending.appendPhase) || !value.pending.workShelf))
      throw Error("Invalid private shelf append journal");
    if (value.pending && value.pending.workspace !== JSON.stringify(ctx.workspace)) throw Error("The saved private workspace changed; inspect existing custody");
    if (value.status === "READY" && (value.pending || value.samples.filter((s) => s.place === "SHELF").length > 3 || value.samples.filter((s) => s.place === "BUFFER").length > 6 || new Set(value.samples.filter((s) => s.place === "BUFFER").map((s) => s.buffer)).size !== value.samples.filter((s) => s.place === "BUFFER").length)) throw Error("Ready display positions are inconsistent");
    if (!value.samples.length && !value.pending) {
      value.owner = ctx.owner;
      value.fixtureRevision = ctx.binding.revision;
      value.fixtureSlot = ctx.binding.slotId;
    }
    return value;
  }
  save(record) {
    if (this.failed.has(record.stallId)) throw Error("Display journal is fenced after a persistence failure");
    try {
      const raw = JSON.stringify(record);
      if (utf8ByteLength2(raw) > 3e4) throw Error("Display custody evidence exceeds its bound");
      this.store.saveShard(this.key(record.stallId), raw);
      if (this.store.loadShard(this.key(record.stallId)) !== raw) throw Error("Display journal readback failed");
    } catch (error) {
      this.failed.add(record.stallId);
      throw error;
    }
  }
  isMoving(stall) {
    return this.busy.has(stall);
  }
  snapshot(stall) {
    return this.load(this.context(stall));
  }
  canRelink(stall) {
    try {
      const record = this.load(this.context(stall));
      return record.status === "READY" && !record.samples.length && !record.pending;
    } catch {
      return false;
    }
  }
  releaseEmptyBuffers(stall) {
    const record = this.load(this.context(stall));
    if (record.status !== "READY" || record.samples.length || record.pending || this.busy.has(stall)) throw Error("Return or resolve all display custody before releasing its addresses");
    for (const key2 of this.buffers(stall)) if (this.escrow.owns(key2, stall)) {
      const evidence = this.escrow.inspectDisplay(key2);
      if (evidence.item || !["RESERVED", "WITHDRAWN"].includes(evidence.phase)) throw Error("Display buffer is not proven empty");
      this.escrow.release(key2);
    }
  }
  guard(ctx, player) {
    if (!this.qualified()) throw Error("Native shelf custody is awaiting qualification");
    const current2 = this.context(ctx.stallId);
    if (![5, 10, 20].includes(ctx.tier)) throw Error("The saved market tier is unavailable");
    if (!ctx.owner) throw Error("This stall does not have an active sample owner");
    if (current2.bankId !== ctx.bankId || current2.owner !== ctx.owner || current2.binding.revision !== ctx.binding.revision || current2.binding.slotId !== ctx.binding.slotId || JSON.stringify(current2.slot) !== JSON.stringify(ctx.slot) || JSON.stringify(current2.workspace) !== JSON.stringify(ctx.workspace)) throw Error("Display ownership, bank or fixture changed");
    if (player && (!player.isValid || !world13.getAllPlayers().some((p) => p === player) || this.account(player) !== ctx.owner || player.dimension.id !== ctx.bank.dimension || Math.hypot(player.location.x - ctx.slot.approach.x, player.location.y - ctx.slot.approach.y, player.location.z - ctx.slot.approach.z) > 8)) throw Error("Return to your own storefront before managing samples");
    const dimension = world13.getDimension(ctx.bank.dimension), counter = dimension.getBlock(ctx.slot.counter), shelf = dimension.getBlock(ctx.slot.shelf);
    if (counter?.typeId !== "economy:market_stall" || shelf?.typeId !== "minecraft:birch_shelf" || shelf.permutation.getState("minecraft:cardinal_direction") !== ctx.slot.facing) throw Error("The linked counter and birch shelf are unavailable");
  }
  inventory(player) {
    const value = player.getComponent("minecraft:inventory")?.container;
    if (!value || value.size !== 36) throw Error("Native player inventory is unavailable");
    return value;
  }
  top(ctx) {
    return world13.getDimension(ctx.bank.dimension).getBlock(ctx.workspace.input);
  }
  work(ctx) {
    return world13.getDimension(ctx.bank.dimension).getBlock(ctx.workspace.shelf);
  }
  acquireWorkspace(ctx, record) {
    const expected = JSON.stringify({ bankId: ctx.bankId, stallId: ctx.stallId, nonce: record.pending.nonce, workspace: ctx.workspace }), key2 = this.workKey(ctx), saved = this.store.loadShard(key2);
    if (saved !== null && saved !== expected) throw Error("Another display owns the private transfer workspace; complete its saved recovery first");
    if (saved === null) {
      this.store.saveShard(key2, expected);
      if (this.store.loadShard(key2) !== expected) throw Error("Private workspace ownership could not be verified");
    }
  }
  prepareWorkShelf(ctx, record) {
    const block = this.work(ctx);
    if (!block) throw Error("The private transfer workspace is unloaded");
    if (!record.pending.workShelf) {
      if (!block.isAir) throw Error("The private workspace is occupied; no block will be replaced");
      record.pending.workShelf = true;
      record.pending.workEmpty = true;
      this.save(record);
    }
    if (block.isAir) {
      if (record.pending.workEmpty === false && !record.pending.cloning) throw Error("The owned private shelf disappeared while it may contain samples");
      record.pending.workEmpty = true;
      this.save(record);
      block.setPermutation(BlockPermutation4.resolve("minecraft:birch_shelf", { "minecraft:cardinal_direction": ctx.slot.facing }));
    }
    if (block.typeId !== "minecraft:birch_shelf" || block.permutation.getState("minecraft:cardinal_direction") !== ctx.slot.facing) throw Error("The owned private shelf changed");
  }
  hopper(ctx, record) {
    const block = this.top(ctx);
    if (!block) throw Error("Load the storefront before moving samples");
    this.prepareWorkShelf(ctx, record);
    if (!record.pending.hopper) {
      if (!block.isAir) throw Error("Keep the space above the shelf clear");
      record.pending.hopper = true;
      this.save(record);
    }
    if (block.isAir) block.setPermutation(BlockPermutation4.resolve("minecraft:hopper", { facing_direction: 0, toggle_bit: true }));
    if (block.typeId !== "minecraft:hopper") throw Error("Display transit block changed");
    block.setPermutation(BlockPermutation4.resolve("minecraft:hopper", { facing_direction: 0, toggle_bit: true }));
    const container2 = block.getComponent("minecraft:inventory")?.container;
    if (!container2 || container2.size !== 5) throw Error("Display transit inventory is unavailable");
    return container2;
  }
  cart(ctx, record, create) {
    const pending2 = record.pending, dimension = world13.getDimension(ctx.bank.dimension), proof = JSON.stringify([ctx.bankId, ctx.stallId, pending2.nonce]);
    let entity = pending2.cartId ? world13.getEntity(pending2.cartId) : void 0;
    if (!entity) {
      const matches2 = dimension.getEntities({ type: "economy:display_extractor" }).filter((e) => e.getDynamicProperty(entityProperty) === proof);
      if (matches2.length > 1) throw Error("Duplicate display transit identity needs review");
      entity = matches2[0];
    }
    if (entity) {
      if (entity.typeId !== "economy:display_extractor" || entity.dimension.id !== ctx.bank.dimension || entity.getDynamicProperty(entityProperty) !== proof) throw Error("Display extraction identity changed");
      return entity;
    }
    if (pending2.cartId) {
      if (!pending2.cartEmpty) throw Error("A recorded display extraction entity is missing; never replace its contents");
      delete pending2.cartId;
      delete pending2.cartEmpty;
      this.save(record);
    }
    if (!create) return;
    if (dimension.getEntities({ location: ctx.slot.counter, maxDistance: 3 }).some((entity2) => ["minecraft:hopper_minecart", "economy:display_extractor"].includes(entity2.typeId))) throw Error("Another extraction cart is near the storefront");
    entity = dimension.spawnEntity("economy:display_extractor", { x: ctx.slot.counter.x + 0.5, y: ctx.slot.counter.y + 0.5, z: ctx.slot.counter.z + 0.5 });
    entity.setDynamicProperty(entityProperty, proof);
    entity.addTag("economy:bank");
    pending2.cartId = entity.id;
    this.save(record);
    return entity;
  }
  cartInventory(entity) {
    if (!entity.isValid) throw Error("The owned display extraction entity disappeared; native custody needs review");
    const value = entity.getComponent("minecraft:inventory")?.container;
    if (!value || value.size !== 9) throw Error("Display extraction inventory is unavailable");
    return value;
  }
  sampleFor(record, item2) {
    const matches2 = record.samples.filter((s) => item2.getLore().includes(s.identity.marker));
    if (matches2.length > 1) throw Error("A sample contains conflicting display markers");
    return matches2[0];
  }
  references(ctx, record, player) {
    const refs = [];
    const add = (item2, location2) => {
      if (!item2) return;
      let sample = this.sampleFor(record, item2);
      if (sample) {
        restoreDisplaySample(item2, sample.identity);
      } else {
        const pending2 = record.pending, added = pending2.added, restoring = pending2.restoring;
        const expected = added && location2.buffer === added.buffer ? added.id : restoring && location2.buffer && location2.buffer === restoring.buffer ? restoring.id : restoring && location2.container && location2.kind === restoring.kind && location2.slot === restoring.cartSlot ? restoring.id : void 0;
        sample = record.samples.find((s) => s.identity.sampleId === expected && s.identity.original === displaySampleIdentity(item2));
      }
      if (!sample) throw Error("Unrecognized native item in display custody; it cannot be assigned or replaced");
      if (refs.some((r) => r.id === sample.identity.sampleId)) throw Error("Duplicate physical sample identity needs review");
      refs.push({ id: sample.identity.sampleId, item: item2, ...location2 });
    };
    for (const key2 of this.ownedBuffers(ctx.stallId)) {
      const inspected = this.escrow.inspectDisplay(key2);
      add(inspected.item, { buffer: key2 });
    }
    if (record.pending?.hopper) {
      const block = this.top(ctx);
      if (block?.typeId === "minecraft:hopper") {
        const container2 = block.getComponent("minecraft:inventory")?.container;
        if (!container2) throw Error("Display input inventory unavailable");
        for (let slot = 0; slot < container2.size; slot++) add(container2.getItem(slot), { container: container2, slot, kind: "INPUT" });
      } else if (!block?.isAir) throw Error("Display input block is altered");
    }
    const cart = this.cart(ctx, record, false);
    if (cart) {
      const container2 = this.cartInventory(cart);
      for (let slot = 0; slot < container2.size; slot++) add(container2.getItem(slot), { container: container2, slot, kind: "CART" });
    }
    if (player) {
      const owner = this.inventory(player);
      for (const destination of record.pending?.destinations ?? []) {
        const sample2 = record.samples.find((s) => s.identity.sampleId === destination.id), item3 = owner.getItem(destination.slot);
        if (sample2 && item3 && displaySampleIdentity(item3) === sample2.identity.original) {
          if (refs.some((r) => r.id === destination.id)) throw Error("A delivered sample also exists in native custody");
          refs.push({ id: destination.id, item: item3, container: owner, slot: destination.slot, delivered: true });
        }
      }
      const added = record.pending?.added, sample = record.samples.find((s) => s.identity.sampleId === added?.id), item2 = added ? owner.getItem(added.sourceSlot) : void 0;
      if (added && sample && item2 && !refs.some((r) => r.id === added.id) && displaySampleIdentity(item2) === sample.identity.original) refs.push({ id: added.id, item: item2, container: owner, slot: added.sourceSlot, delivered: true });
    }
    return refs;
  }
  async drain(ctx, record, expected, player, site = "SURFACE") {
    if (expected < 0 || expected > 3) throw Error("Native shelf evidence exceeds three physical positions");
    const entity = this.cart(ctx, record, true);
    let container2 = this.cartInventory(entity);
    const before = container2.size - container2.emptySlotsCount;
    if (container2.emptySlotsCount < expected) throw Error("Extraction capacity is unavailable");
    let quiet = 0, previous = before;
    for (let tick = 0; tick < 50; tick++) {
      const point = site === "SURFACE" ? ctx.slot.shelf : ctx.workspace.shelf;
      this.guard(ctx, player);
      entity.teleport({ x: point.x + 0.5, y: point.y - 0.5, z: point.z + 0.5 });
      entity.clearVelocity();
      await wait2();
      container2 = this.cartInventory(entity);
      const count3 = container2.size - container2.emptySlotsCount;
      quiet = count3 === previous ? quiet + 1 : 0;
      previous = count3;
      if (count3 - before > expected) throw Error("Unexpected extra shelf contents remain protected for review");
      if (count3 - before === expected && quiet >= 16) break;
    }
    if (container2.size - container2.emptySlotsCount - before !== expected) throw Error("The shelf contents differ from saved custody; native items remain held");
    if (site === "WORKSPACE") record.pending.workEmpty = true;
    else record.pending.surfaceEmpty = true;
    this.save(record);
  }
  cleanup(ctx, record) {
    const entity = this.cart(ctx, record, false);
    if (entity) {
      const contents = this.cartInventory(entity);
      if (contents.emptySlotsCount !== contents.size) throw Error("Cannot remove extraction with items");
      record.pending.cartEmpty = true;
      this.save(record);
      entity.remove();
      delete record.pending.cartId;
      delete record.pending.cartEmpty;
      this.save(record);
    }
    if (record.pending.hopper) {
      const block = this.top(ctx);
      if (block?.typeId === "minecraft:hopper") {
        const contents = block.getComponent("minecraft:inventory")?.container;
        if (!contents || contents.emptySlotsCount !== contents.size) throw Error("Cannot remove transit with items");
        block.setType("minecraft:air");
      } else if (!block?.isAir) throw Error("Transit block changed");
      record.pending.hopper = false;
      this.save(record);
    }
    if (record.pending.workShelf) {
      const block = this.work(ctx);
      if (block?.typeId === "minecraft:birch_shelf") {
        if (!record.pending.workEmpty) throw Error("Private shelf contents are not proven empty");
        block.setType("minecraft:air");
      } else if (!block?.isAir) throw Error("The private shelf changed");
      record.pending.workShelf = false;
      this.save(record);
    }
    const key2 = this.workKey(ctx), lease = this.store.loadShard(key2), expected = JSON.stringify({ bankId: ctx.bankId, stallId: ctx.stallId, nonce: record.pending.nonce, workspace: ctx.workspace });
    if (lease !== null && lease !== expected) throw Error("Private workspace ownership changed");
    if (lease !== null) {
      this.store.deleteShard(key2);
      if (this.store.loadShard(key2) !== null) throw Error("Private workspace release could not be verified");
    }
  }
  async push(ctx, record, player) {
    const input = this.hopper(ctx, record), block = this.top(ctx);
    record.pending.workEmpty = false;
    this.save(record);
    block.setPermutation(BlockPermutation4.resolve("minecraft:hopper", { facing_direction: 0, toggle_bit: false }));
    for (let tick = 0; tick < 40 && input.emptySlotsCount !== input.size; tick++) {
      this.guard(ctx, player);
      await wait2();
    }
    block.setPermutation(BlockPermutation4.resolve("minecraft:hopper", { facing_direction: 0, toggle_bit: true }));
    if (input.emptySlotsCount !== input.size) throw Error("Display insertion did not finish; samples remain protected");
  }
  begin(ctx, record, kind) {
    if (record.status !== "READY" || record.pending) throw Error("Resolve the saved display transfer before another action");
    if (this.store.loadShard(this.workKey(ctx)) !== null) throw Error("Another display is using the private transfer workspace. Try again after it finishes.");
    const dimension = world13.getDimension(ctx.bank.dimension);
    for (const point of [ctx.workspace.shelf, ctx.workspace.input, { ...ctx.workspace.shelf, y: ctx.workspace.shelf.y - 1 }]) if (!dimension.getBlock(point)?.isAir) throw Error("The private transfer workspace is occupied or unloaded; no existing block will be replaced");
    if (dimension.getEntities({ type: "economy:display_extractor", location: ctx.workspace.shelf, maxDistance: 3 }).length) throw Error("A previous private extraction still needs review");
    record.status = "INTENT";
    record.fixtureRevision = ctx.binding.revision;
    record.fixtureSlot = ctx.binding.slotId;
    record.pending = { kind, nonce: `${ctx.stallId}_${Date.now()}_${record.revision}`, hopper: false, workspace: JSON.stringify(ctx.workspace) };
    this.save(record);
    this.acquireWorkspace(ctx, record);
  }
  async cycle(ctx, record, desired, player) {
    const input = this.hopper(ctx, record);
    let next = 0;
    for (const sample of desired) if (sample.place === "BUFFER") this.escrow.moveDisplayOut(sample.buffer, input, next++);
    await this.drain(ctx, record, record.samples.filter((sample) => sample.place === "SHELF").length, player);
    const entity = this.cart(ctx, record, false), cart = this.cartInventory(entity);
    for (let slot = 0; slot < cart.size; slot++) {
      const item2 = cart.getItem(slot);
      if (!item2) continue;
      const sample = this.sampleFor(record, item2);
      if (!sample) throw Error("Unknown item extracted from shelf");
      if (desired.includes(sample)) cart.moveItem(slot, next++, input);
      else {
        const key2 = this.ownedBuffers(ctx.stallId).find((k) => !this.escrow.inspectDisplay(k).item && ["RESERVED", "WITHDRAWN"].includes(this.escrow.inspectDisplay(k).phase));
        if (!key2) throw Error("No owned hidden display address available");
        this.escrow.moveDisplayIn(key2, cart, slot);
        sample.place = "BUFFER";
        sample.buffer = key2;
      }
    }
    if (cart.emptySlotsCount !== cart.size) throw Error("Shelf extraction is not empty");
    record.pending.cartEmpty = true;
    this.save(record);
    entity.remove();
    delete record.pending.cartId;
    delete record.pending.cartEmpty;
    this.save(record);
    await this.push(ctx, record, player);
    this.guard(ctx, player);
    if (!record.pending.surfaceEmpty || this.work(ctx)?.typeId !== "minecraft:birch_shelf") throw Error("Native shelf move source or emptied surface changed");
    const source = ctx.workspace.shelf, target2 = ctx.slot.shelf;
    if (![source.x, source.y, source.z, target2.x, target2.y, target2.z].every(Number.isSafeInteger)) throw Error("Native display transfer coordinates are invalid");
    record.pending.cloning = true;
    this.save(record);
    const moved = world13.getDimension(ctx.bank.dimension).runCommand(`clone ${source.x} ${source.y} ${source.z} ${source.x} ${source.y} ${source.z} ${target2.x} ${target2.y} ${target2.z} replace move`);
    if (moved.successCount !== 1 || !this.work(ctx)?.isAir || world13.getDimension(ctx.bank.dimension).getBlock(target2)?.typeId !== "minecraft:birch_shelf") throw Error("The complete native shelf move could not be verified; do not repeat it");
    record.pending.workEmpty = true;
    record.pending.workShelf = false;
    this.save(record);
    for (const sample of desired) {
      sample.place = "SHELF";
      delete sample.buffer;
    }
    this.finish(ctx, record);
  }
  finish(ctx, record) {
    this.cleanup(ctx, record);
    record.status = "READY";
    delete record.pending;
    delete record.reason;
    record.revision++;
    record.nextRotationAt = Date.now() + 6e4;
    this.save(record);
  }
  async run(stall, action, player) {
    if (this.busy.has(stall)) throw Error("This shelf is already moving samples");
    this.busy.add(stall);
    let record;
    try {
      const ctx = this.context(stall);
      this.guard(ctx, player);
      record = this.load(ctx);
      await action(ctx, record);
    } catch (error) {
      if (record?.pending && !this.failed.has(stall)) {
        record.status = "HELD";
        record.reason = String(error instanceof Error ? error.message : error).slice(0, 400);
        this.save(record);
      }
      throw error;
    } finally {
      this.busy.delete(stall);
    }
  }
  cloneShelf(ctx, from, to, mode) {
    if (![from.x, from.y, from.z, to.x, to.y, to.z].every(Number.isSafeInteger)) throw Error("Invalid display transfer coordinates");
    const dim = world13.getDimension(ctx.bank.dimension), source = dim.getBlock(from);
    if (source?.typeId !== "minecraft:birch_shelf" || source.permutation.getState("minecraft:cardinal_direction") !== ctx.slot.facing) throw Error("Display stage source changed");
    const result = dim.runCommand(`clone ${from.x} ${from.y} ${from.z} ${from.x} ${from.y} ${from.z} ${to.x} ${to.y} ${to.z} replace ${mode}`);
    if (result.successCount !== 1 || dim.getBlock(to)?.typeId !== "minecraft:birch_shelf" || mode === "move" && !dim.getBlock(from)?.isAir)
      throw Error("Display stage transfer needs recovery");
  }
  /** Only the public shelf can be recalled. Collapse any private stage before
   * allowing the ordinary loan journal to examine or return physical items. */
  settleAppend(ctx, record) {
    const pending2 = record.pending, work = this.work(ctx);
    if (!pending2.appendPhase) return;
    if (!work) throw Error("Private shelf stage is unloaded");
    if (work.typeId === "minecraft:birch_shelf") {
      pending2.appendPhase = "SWAPPING";
      this.save(record);
      this.cloneShelf(ctx, ctx.workspace.shelf, ctx.slot.shelf, "move");
    } else if (!work.isAir || pending2.appendPhase === "STAGED") throw Error("Private shelf stage disappeared before cutover");
    pending2.workEmpty = true;
    pending2.workShelf = false;
    delete pending2.appendPhase;
    this.save(record);
  }
  /** Borrowed display originals remain part of the exact listing stock. */
  async showListingStock(stall, keys) {
    await this.run(stall, async (ctx, record) => {
      if (!ctx.active) throw Error("Only active shops can display listing stock");
      const existing = record.samples.length;
      if (record.pending || record.status !== "READY" || record.samples.some((sample, i) => !sample.sourceKey || sample.place !== "SHELF" || sample.sourceKey !== keys[i]))
        throw Error("Recall listing originals or return legacy samples before changing the display");
      if (!Array.isArray(keys) || keys.length > 3 || new Set(keys).size !== keys.length) throw Error("Choose up to three distinct listing components");
      if (keys.length === existing) return;
      this.escrow.reserveDisplayBuffers(stall);
      const selected = keys.slice(existing).map((key2) => {
        if (!key2.startsWith("esc_") || !this.escrow.owns(key2, stall)) throw Error("Choose stock owned by this storefront");
        const item2 = this.escrow.peek(key2);
        if (!item2) throw Error("Selected listing is sold out");
        const unit = item2.clone();
        unit.amount = 1;
        return { key: key2, item: item2, unit };
      });
      this.begin(ctx, record, "BORROW");
      for (const selectedItem of selected) {
        this.guard(ctx);
        const buffer = this.ownedBuffers(stall).find((key2) => !this.escrow.inspectDisplay(key2).item && ["RESERVED", "WITHDRAWN"].includes(this.escrow.inspectDisplay(key2).phase));
        if (!buffer) throw Error("No owned stock-display transit address is free");
        const identity2 = prepareDisplaySampleIdentity(selectedItem.unit, `${stall}_${record.nextSample++}`), sample = { identity: identity2, place: "BUFFER", buffer, sourceKey: selectedItem.key, sourceOriginal: itemFingerprint(selectedItem.item) };
        record.samples.push(sample);
        record.pending.added = { id: identity2.sampleId, sourceSlot: -1, buffer };
        this.save(record);
        this.escrow.borrowStockUnit(selectedItem.key, buffer, identity2.sampleId);
        const actual = this.escrow.inspectDisplay(buffer).item;
        if (!actual || displaySampleIdentity(actual) !== identity2.original) throw Error("Borrowed stock identity differs from the listing");
        this.escrow.replaceOwned(buffer, itemFingerprint(actual), markDisplaySample(actual, identity2));
        delete record.pending.added;
        this.save(record);
      }
      if (!existing) {
        await this.cycle(ctx, record, [...record.samples]);
        return;
      }
      const pending2 = record.pending;
      if (!this.work(ctx)?.isAir) throw Error("Private shelf stage is occupied");
      pending2.appendPhase = "COPYING";
      pending2.workShelf = true;
      pending2.workEmpty = false;
      this.save(record);
      this.cloneShelf(ctx, ctx.slot.shelf, ctx.workspace.shelf, "normal");
      pending2.appendPhase = "STAGED";
      this.save(record);
      const input = this.hopper(ctx, record);
      if (input.emptySlotsCount !== input.size) throw Error("Private input already contains an item");
      for (const [slot, sample] of record.samples.slice(existing).entries()) this.escrow.moveDisplayOut(sample.buffer, input, slot);
      await this.push(ctx, record);
      this.guard(ctx);
      this.settleAppend(ctx, record);
      for (const sample of record.samples) {
        sample.place = "SHELF";
        delete sample.buffer;
      }
      this.finish(ctx, record);
    });
  }
  /** Recall all displayed sale originals before finance/restock. Legacy inventory
   * samples use their separate original-owner return flow and are never converted. */
  async recallListingStock(stall) {
    await this.run(stall, async (ctx, record) => {
      if (record.samples.some((sample) => !sample.sourceKey)) throw Error("Legacy display samples must return to their original owner first");
      if (record.status === "READY") {
        if (!record.samples.length) return;
        this.begin(ctx, record, "RECALL");
      } else if (!record.pending) throw Error("Saved stock recall evidence is missing");
      this.acquireWorkspace(ctx, record);
      this.settleAppend(ctx, record);
      for (const sample of [...record.samples]) {
        const loan = this.escrow.stockLoans(stall).find((row) => row.key === sample.sourceKey && row.loan.id === sample.identity.sampleId);
        if (loan?.loan.phase === "BORROWING") {
          const result = this.escrow.reconcileStockBorrow(sample.sourceKey, sample.identity.sampleId);
          if (result === "NO_EFFECT") {
            record.samples = record.samples.filter((row) => row !== sample);
            this.save(record);
          }
        } else if (loan?.loan.phase === "RETURNING") {
          this.escrow.reconcileStockReturn(sample.sourceKey, sample.identity.sampleId);
          record.samples = record.samples.filter((row) => row !== sample);
          this.save(record);
        } else if (!loan) {
          const original = this.escrow.peek(sample.sourceKey);
          if (!original || itemFingerprint(original) !== sample.sourceOriginal || record.pending.restoring?.id !== sample.identity.sampleId && !(record.pending.added?.id === sample.identity.sampleId && !this.escrow.inspectDisplay(record.pending.added.buffer).item)) throw Error("Missing stock loan cannot be inferred or recreated");
          record.samples = record.samples.filter((row) => row !== sample);
          this.save(record);
        }
      }
      const fromWork = record.pending.surfaceEmpty === true && record.pending.workEmpty !== true && this.work(ctx)?.typeId === "minecraft:birch_shelf";
      const input = this.hopper(ctx, record);
      let refs = this.references(ctx, record), missing = record.samples.length - refs.length;
      if (missing > 0) {
        await this.drain(ctx, record, missing, void 0, fromWork ? "WORKSPACE" : "SURFACE");
        refs = this.references(ctx, record);
      }
      if (fromWork) await this.drain(ctx, record, 0, void 0, "SURFACE");
      else if (record.pending.workEmpty === false) await this.drain(ctx, record, 0, void 0, "WORKSPACE");
      if (refs.length !== record.samples.length) throw Error("Some original listing display units are missing; retain custody for review");
      for (const ref of refs) {
        const sample = record.samples.find((row) => row.identity.sampleId === ref.id);
        const loan = this.escrow.stockLoans(stall).find((row) => row.key === sample.sourceKey && row.loan.id === ref.id);
        if (!loan) throw Error("Original listing loan identity changed");
        const buffer = loan.loan.bufferKey;
        const evidence = this.escrow.inspectDisplay(buffer);
        if (["WRITE_INTENT", "TAKE_INTENT"].includes(evidence.phase)) {
          if (ref.container && ref.slot !== void 0) this.escrow.reconcileDisplayMove(buffer, ref.container, ref.slot, evidence.fingerprint);
          else if (evidence.item) {
            const empty = Array.from({ length: input.size }, (_, slot) => slot).find((slot) => !input.getItem(slot));
            if (empty === void 0) throw Error("No recall reconciliation position is free");
            this.escrow.reconcileDisplayMove(buffer, input, empty, evidence.fingerprint);
          } else throw Error("Uncertain listing-display transit needs review");
        }
        record.pending.restoring = { id: ref.id, buffer, ...ref.container ? { cartSlot: ref.slot, kind: ref.kind } : {} };
        this.save(record);
        const restored = ref.item.getLore().includes(sample.identity.marker) ? restoreDisplaySample(ref.item, sample.identity) : ref.item;
        if (displaySampleIdentity(restored) !== sample.identity.original) throw Error("Exact original listing unit changed");
        if (ref.buffer) {
          if (ref.buffer !== buffer) throw Error("Recalled stock buffer changed");
          if (itemFingerprint(ref.item) !== itemFingerprint(restored)) this.escrow.replaceOwned(buffer, itemFingerprint(ref.item), restored);
        } else {
          ref.container.setItem(ref.slot, restored);
          if (displaySampleIdentity(ref.container.getItem(ref.slot)) !== sample.identity.original) throw Error("Native unmark readback failed");
          this.escrow.moveDisplayIn(buffer, ref.container, ref.slot);
        }
        this.escrow.returnStockUnit(sample.sourceKey, ref.id);
        record.samples = record.samples.filter((row) => row !== sample);
        this.save(record);
      }
      this.cleanup(ctx, record);
      record.samples = [];
      record.cursor = 0;
      this.finish(ctx, record);
    });
  }
  async deposit(stall, player, slot) {
    await this.run(stall, async (ctx, record) => {
      if (!ctx.active) throw Error("A closed shop can only return its remaining display samples");
      const maximum = ctx.tier >= 10 ? 9 : 3;
      if (record.samples.length >= maximum) throw Error(`This storefront permits ${maximum} samples; nine-sample rotation requires ten listing slots`);
      this.escrow.reserveDisplayBuffers(stall, ctx.tier >= 10 ? 6 : 1);
      let inventory3 = this.inventory(player);
      const item2 = inventory3.getItem(slot);
      if (!item2 || !Number.isSafeInteger(slot) || slot < 0 || slot >= 36 || item2.typeId.includes("shulker_box") || item2.typeId.includes("bundle")) throw Error("Choose one supported actual item in your inventory");
      const key2 = this.ownedBuffers(stall).find((key3) => !this.escrow.inspectDisplay(key3).item && ["RESERVED", "WITHDRAWN"].includes(this.escrow.inspectDisplay(key3).phase));
      if (!key2) throw Error("No hidden display transit address is free");
      const identity2 = prepareDisplaySampleIdentity(item2, `${ctx.stallId}_${record.nextSample++}`), sample = { identity: identity2, place: "BUFFER", buffer: key2 };
      this.begin(ctx, record, "DEPOSIT");
      record.pending.added = { id: identity2.sampleId, sourceSlot: slot, buffer: key2 };
      record.samples.push(sample);
      this.save(record);
      this.guard(ctx, player);
      inventory3 = this.inventory(player);
      const current2 = inventory3.getItem(slot);
      if (!current2 || displaySampleIdentity(current2) !== identity2.original) throw Error("Selected inventory sample changed");
      this.escrow.moveDisplayIn(key2, inventory3, slot);
      this.escrow.replaceOwned(key2, itemFingerprint(current2), markDisplaySample(current2, identity2));
      if (record.samples.filter((s) => s.place === "SHELF").length < 3) await this.cycle(ctx, record, [...record.samples.filter((s) => s.place === "SHELF"), sample], player);
      else this.finish(ctx, record);
      if (ctx.tier === 5) for (const key3 of this.ownedBuffers(stall)) {
        const evidence = this.escrow.inspectDisplay(key3);
        if (evidence.item || !["RESERVED", "WITHDRAWN"].includes(evidence.phase)) throw Error("Manual display transport is not empty");
        this.escrow.release(key3);
      }
    }, player);
  }
  async rotate(stall) {
    const snapshot = this.snapshot(stall);
    if (snapshot.samples.some((sample) => sample.sourceKey)) throw Error("Listing stock rotation requires the shared shelf coordinator");
    if (snapshot.status !== "READY" || snapshot.samples.length <= 3 || Date.now() < snapshot.nextRotationAt) return;
    await this.run(stall, async (ctx, record) => {
      if (!ctx.active || ctx.tier < 10 || record.status !== "READY" || record.samples.length <= 3 || Date.now() < record.nextRotationAt) return;
      this.escrow.reserveDisplayBuffers(stall);
      const desired = Array.from({ length: Math.min(3, record.samples.length) }, (_, i) => record.samples[(record.cursor + 3 + i) % record.samples.length]);
      this.begin(ctx, record, "ROTATE");
      record.cursor = (record.cursor + 3) % record.samples.length;
      await this.cycle(ctx, record, desired);
    });
  }
  /** One bounded pass over the registered bank's loaded displays. Do not spend
   * forty seconds polling forty not-yet-due shelves, or overlap native workspace
   * operations when several shelves become due together. rotate() retains each
   * shelf's own60second deadline and all current ownership/custody checks. */
  async rotateLoaded(stalls, isLoaded) {
    if (stalls.length > 40) throw Error("Rotating displays exceed the reviewed forty-stall capacity");
    if (this.rotatingLoaded || !this.qualified()) return;
    this.rotatingLoaded = true;
    try {
      for (const stall of stalls) {
        if (!this.qualified()) return;
        if (!isLoaded(stall)) continue;
        try {
          const ctx = this.context(stall);
          if (this.store.loadShard(this.workKey(ctx)) !== null) return;
          await this.rotate(stall);
        } catch (error) {
          console.warn(`[Display ${stall}] ${String(error)}`);
        }
      }
    } finally {
      this.rotatingLoaded = false;
    }
  }
  async returnAll(stall, player) {
    const before = this.snapshot(stall);
    if (before.samples.some((sample) => sample.sourceKey)) {
      await this.recallListingStock(stall);
      return;
    }
    if (before.status === "READY") {
      const inventory3 = this.inventory(player);
      if (inventory3.emptySlotsCount < before.samples.length) throw Error(`Keep ${before.samples.length} inventory slots empty before returning legacy samples`);
    }
    await this.run(stall, async (ctx, record) => {
      if (record.status === "READY") this.begin(ctx, record, "RETURN");
      else if (!record.pending) throw Error("Display recovery evidence is missing");
      this.acquireWorkspace(ctx, record);
      const fromWork = record.pending.surfaceEmpty === true && record.pending.workEmpty !== true && this.work(ctx)?.typeId === "minecraft:birch_shelf";
      const owner = this.inventory(player), input = this.hopper(ctx, record);
      let refs = this.references(ctx, record, player), missing = record.samples.length - refs.length;
      if (missing > 0) {
        await this.drain(ctx, record, missing, player, fromWork ? "WORKSPACE" : "SURFACE");
        refs = this.references(ctx, record, player);
      }
      if (fromWork) await this.drain(ctx, record, 0, player, "SURFACE");
      else if (record.pending.workEmpty === false) await this.drain(ctx, record, 0, player, "WORKSPACE");
      if (refs.length !== record.samples.length) throw Error("Not every real sample could be located; never replace missing items");
      for (const key2 of this.ownedBuffers(stall)) {
        const evidence = this.escrow.inspectDisplay(key2);
        if (!["WRITE_INTENT", "TAKE_INTENT"].includes(evidence.phase)) continue;
        const matching = refs.find((r) => itemFingerprint(r.item) === evidence.fingerprint && !r.delivered), empty2 = Array.from({ length: input.size }, (_, i) => i).find((slot) => !input.getItem(slot));
        if (evidence.item && empty2 !== void 0) this.escrow.reconcileDisplayMove(key2, input, empty2, evidence.fingerprint);
        else if (matching?.container && matching.slot !== void 0) this.escrow.reconcileDisplayMove(key2, matching.container, matching.slot, evidence.fingerprint);
        else throw Error("An uncertain sample transfer still needs native review");
      }
      const waiting = refs.filter((r) => !r.delivered), empty = Array.from({ length: owner.size }, (_, i) => i).filter((slot) => !owner.getItem(slot));
      if (empty.length < waiting.length) throw Error(`Keep ${waiting.length} inventory slots empty to return every sample`);
      const retained = (record.pending.destinations ?? []).filter((d) => refs.some((r) => r.id === d.id && r.delivered));
      record.pending.destinations = [...retained, ...waiting.map((r, i) => ({ id: r.id, slot: empty[i] }))];
      this.save(record);
      for (const ref of waiting) {
        this.guard(ctx, player);
        const sample = record.samples.find((s) => s.identity.sampleId === ref.id), destination = record.pending.destinations.find((d) => d.id === ref.id).slot;
        if (owner.getItem(destination)) throw Error("Return inventory destination changed");
        record.pending.restoring = { id: ref.id, ...ref.buffer ? { buffer: ref.buffer } : { cartSlot: ref.slot, kind: ref.kind } };
        this.save(record);
        const restored = ref.item.getLore().includes(sample.identity.marker) ? restoreDisplaySample(ref.item, sample.identity) : ref.item;
        if (displaySampleIdentity(restored) !== sample.identity.original) throw Error("Original sample metadata could not be verified");
        if (ref.buffer) {
          this.escrow.replaceOwned(ref.buffer, itemFingerprint(ref.item), restored);
          this.escrow.moveDisplayOut(ref.buffer, owner, destination);
        } else {
          ref.container.setItem(ref.slot, restored);
          if (displaySampleIdentity(ref.container.getItem(ref.slot)) !== sample.identity.original) throw Error("Native restored sample readback failed");
          ref.container.moveItem(ref.slot, destination, owner);
        }
        const actual = owner.getItem(destination);
        if (!actual || displaySampleIdentity(actual) !== sample.identity.original) throw Error("Returned sample could not be verified");
      }
      this.cleanup(ctx, record);
      record.samples = [];
      record.cursor = 0;
      this.finish(ctx, record);
      for (const key2 of this.ownedBuffers(stall)) {
        const evidence = this.escrow.inspectDisplay(key2);
        if (evidence.item || !["RESERVED", "WITHDRAWN"].includes(evidence.phase)) throw Error("Display buffer is not proven empty");
        this.escrow.release(key2);
      }
    }, player);
  }
};

// source/server-addons/economy/src/runtime/shelf_workspace.ts
var SHELF_WORKSPACE = { "version": 1, "templateSha256": "5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84", "shelf": { "x": 18, "y": 24, "z": 21 }, "input": { "x": 18, "y": 25, "z": 21 } };

// source/server-addons/economy/src/core/restock_engine.ts
var INDEX = "restock:index";
var BUFFER_INDEX = "restock:buffers";
var AutomaticRestock = class {
  constructor(gateway, custody, catalogQualified = () => false) {
    this.gateway = gateway;
    this.custody = custody;
    this.catalogQualified = catalogQualified;
  }
  templates() {
    return this.records(INDEX).map((t) => {
      if (!t || typeof t.owner !== "string" || typeof t.stallId !== "string" || typeof t.currentLotId !== "string" || !t.identity || typeof t.ordinary !== "boolean" || !Number.isSafeInteger(t.count) || t.count < 1 || !Number.isSafeInteger(t.priceCoins) || t.priceCoins < 1 || !Number.isSafeInteger(t.generation) || t.generation < 0 || !Number.isSafeInteger(t.revision) || t.revision < 1 || !Number.isSafeInteger(t.completedRestockedSales) || t.completedRestockedSales < 0 || typeof t.enabled !== "boolean" || !["READY", "INTENT", "HELD"].includes(t.status)) throw Error("Invalid restock template");
      if (t.catalog) {
        validateListingCatalog(t.catalog, t.priceCoins);
        if (t.catalog.stock.length || !Array.isArray(t.componentOrdinary) || t.componentOrdinary.length !== t.catalog.components.length || t.componentOrdinary.some((value) => typeof value !== "boolean") || t.catalog.components.reduce((sum, c) => sum + c.quantity, 0) !== t.count) throw Error("Invalid composite restock template");
      }
      return t;
    });
  }
  buffers() {
    return this.records(BUFFER_INDEX).map((b) => {
      if (!b || !b.key || !b.owner || !b.stallId || !b.identity || !b.fingerprint || typeof b.ordinary !== "boolean" || !Number.isSafeInteger(b.count) || b.count < 0 || !["INTENT", "STORED", "RESERVED", "HELD", "CONSUMED"].includes(b.status) || b.status === "STORED" && b.count === 0) throw Error("Invalid restock buffer");
      return b;
    });
  }
  records(index2) {
    const ids = this.gateway.read(index2)?.ids ?? [];
    if (!Array.isArray(ids) || ids.length > 2e3 || new Set(ids).size !== ids.length) throw Error("Invalid restock index");
    return ids.map((id2) => {
      if (typeof id2 !== "string" || !id2.startsWith(index2 === INDEX ? "restock:template:" : "restock:buffer:")) throw Error("Invalid restock record identity");
      const value = this.gateway.read(id2);
      if (!value || (index2 === INDEX ? value.id : value.key) !== id2) throw Error("Missing or mismatched restock record");
      return value;
    });
  }
  create(owner, lotId, sequence, now2) {
    const lot = this.gateway.engine.getLedger().lots.get(lotId);
    if (lot && !this.gateway.engine.isStallCustodyReady(lot.stallId)) throw Error("Recall listing shelf originals before creating a restock template");
    if (!lot || lot.sellerAccountId !== owner || lot.status !== "ACTIVE") throw Error("Choose one of your active listings as the exact restock template");
    if (lot.catalog && (this.catalogQualified() !== true || !this.custody.prepareCatalogRestock)) throw Error("Composite restocking is awaiting qualification");
    const shop = this.gateway.engine.getLedger().stalls.get(lot.stallId);
    if (!shop || shop.status !== "ACTIVE" || shop.ownerAccountId !== owner || lot.catalog && (lot.catalog.kind === "PACK" || lot.catalog.components.length > 1) && (shop.tier ?? 5) !== 20) throw Error("Active shop ownership or pack entitlement changed");
    const description = this.custody.describeListing(lot), id2 = `restock:template:${owner}:${sequence}`;
    if (!description.identity) throw Error("Item identity cannot be verified");
    this.gateway.transact({ issuer: `restock_create:${owner}`, sequence, body: { lotId, revision: lot.revision }, now: now2 }, (draft) => {
      const seller = draft.account(owner), current2 = draft.lots.get(lotId), templates = this.templates();
      if (!current2 || current2.revision !== lot.revision || current2.status !== "ACTIVE" || current2.sellerAccountId !== owner) throw Error("Listing changed");
      if (templates.some((t) => t.currentLotId === lotId)) throw Error("This listing already has a restock template");
      if (templates.filter((t) => t.stallId === lot.stallId).length >= 20) throw Error("Maximum twenty restock templates per stall");
      const template = { ...description.catalog ? { catalog: { ...description.catalog, stock: [] }, componentOrdinary: description.componentOrdinary } : {}, id: id2, owner, stallId: lot.stallId, currentLotId: lotId, identity: description.identity, ordinary: description.ordinary, count: lot.count, priceCoins: lot.priceCoins, preview: { ...lot.itemPreview, amount: lot.count }, revision: 1, generation: 0, enabled: true, status: "READY", completedRestockedSales: 0, countedLotRestocks: lot.deliveredRestockSales ?? 0, lastCountedCompletionSequence: seller.salesCompletionSequence ?? 0 };
      draft.state(id2, template);
      draft.state(INDEX, { ids: [...templates.map((t) => t.id), id2] });
      return { id: id2 };
    });
    const saved = this.templates().find((template) => template.id === id2);
    if (!saved) throw Error("Committed restock template is unavailable");
    return saved;
  }
  setEnabled(owner, id2, revision, enabled, sequence, now2) {
    this.gateway.transact({ issuer: `restock_toggle:${owner}`, sequence, body: { id: id2, revision, enabled }, now: now2 }, (draft) => {
      draft.account(owner);
      const template = draft.data(id2);
      if (!template || template.owner !== owner || template.revision !== revision || template.status !== "READY") throw Error("Restock template changed or is held");
      template.enabled = enabled;
      template.revision++;
      draft.state(id2, template);
      return { enabled };
    });
  }
  deleteTemplate(owner, id2, revision, sequence, now2) {
    this.gateway.transact({ issuer: `restock_delete:${owner}`, sequence, body: { id: id2, revision }, now: now2 }, (draft) => {
      const seller = draft.account(owner), template = draft.data(id2), templates = this.templates();
      if (!template || template.owner !== owner || template.revision !== revision || template.status !== "READY" || !templates.some((t) => t.id === id2)) throw Error("Restock template changed or is held");
      if (draft.stalls.get(template.stallId)?.ownerAccountId !== owner) throw Error("Stall ownership changed");
      const identities = new Set(template.catalog?.components.map((c) => c.identity) ?? [template.identity]);
      const held = this.buffers().some((b) => b.owner === owner && b.stallId === template.stallId && (b.approvedTemplate === id2 || b.ordinary && identities.has(b.identity)) && ["RESERVED", "INTENT", "HELD"].includes(b.status));
      if (held) throw Error("Resolve the interrupted buffer transfer before deleting this template");
      if (!seller.hasSoldRestockedStock) {
        const delivered = template.completedRestockedSales > 0 || this.gateway.engine.getLedger().operations.some((op) => op.type === "BUY" && op.details.lotId === template.currentLotId && op.details.saleCompleted === true && (Number(op.details.restockedCopies) > 0 || !template.catalog && template.generation > 0));
        if (delivered) {
          seller.hasSoldRestockedStock = true;
          seller.revision++;
          seller.updatedAt = now2;
        }
      }
      draft.state(INDEX, { ids: templates.filter((t) => t.id !== id2).map((t) => t.id) });
      draft.removeEmpty(id2);
      return { deleted: true };
    });
  }
  addBuffer(owner, id2, item2, count3, sequence, now2, approveSpecial = false) {
    const template = this.templates().find((t) => t.id === id2 && t.owner === owner);
    if (!template) throw Error("Restock template unavailable");
    const shop = this.gateway.engine.getLedger().stalls.get(template.stallId);
    if (!shop || shop.ownerAccountId !== owner || shop.status !== "ACTIVE" || template.catalog && (template.catalog.kind === "PACK" || template.catalog.components.length > 1) && (shop.tier ?? 5) !== 20) throw Error("Active shop ownership or pack entitlement changed");
    const key2 = `restock:buffer:${owner}:${sequence}`;
    if (this.gateway.read(key2)) throw Error("Buffer request was already submitted; inspect its saved status instead of adding again");
    const prepared = this.custody.prepareBuffer(owner, key2, item2, count3, template), buffer = prepared.buffer;
    if (!prepared.plan.manifest || prepared.plan.manifest.length > 12e3) throw Error("Buffer native evidence unavailable or too large");
    if (template.catalog && this.catalogQualified() !== true) throw Error("Composite restocking is awaiting qualification");
    const component = template.catalog?.components.findIndex((c) => c.identity === buffer.identity), ordinary = template.catalog ? component !== void 0 && component >= 0 ? template.componentOrdinary[component] : void 0 : template.ordinary;
    if (buffer.key !== key2 || buffer.owner !== owner || buffer.stallId !== template.stallId || (template.catalog ? ordinary === void 0 : buffer.identity !== template.identity)) throw Error("Buffer item does not match the chosen template");
    if (!Number.isSafeInteger(buffer.count) || buffer.count < 1 || !buffer.fingerprint || buffer.ordinary !== ordinary) throw Error("Buffer item does not match the chosen template");
    if (!ordinary && !approveSpecial) throw Error("Explicitly approve this individual special item for the template queue");
    if (!ordinary && !template.catalog && (buffer.count !== 1 || template.count !== 1)) throw Error("Special-item queues approve one individual item at a time");
    this.gateway.transact({ issuer: `restock_buffer:${owner}`, sequence, body: { id: id2, count: count3, approveSpecial }, now: now2 }, (draft) => {
      draft.account(owner);
      const buffers = this.buffers();
      if (buffers.length >= 2e3) throw Error("Buffer history capacity reached; operator review required");
      draft.state(key2, { ...buffer, approvedTemplate: ordinary ? void 0 : id2, manifest: prepared.plan.manifest, status: "INTENT" });
      draft.state(BUFFER_INDEX, { ids: [...buffers.map((b) => b.key), key2] });
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = prepared.plan.execute();
    } catch {
    }
    this.gateway.transact({ issuer: `restock_buffer_ack:${key2}`, sequence: 1, body: { outcome }, now: now2 }, (draft) => {
      const current2 = draft.data(key2);
      if (!current2 || current2.status !== "INTENT") throw Error("Buffer custody intent changed");
      current2.status = outcome === "COMPLETE" ? "STORED" : outcome === "NO_EFFECT" ? "CONSUMED" : "HELD";
      if (outcome === "NO_EFFECT") current2.count = 0;
      draft.state(key2, current2);
      return { status: current2.status };
    });
    if (outcome !== "COMPLETE") throw Error(outcome === "NO_EFFECT" ? "No stock was deposited" : "Buffer transfer held for operator inspection; do not retry");
  }
  returnBuffer(owner, key2, sequence, now2) {
    const buffer = this.buffers().find((b) => b.key === key2 && b.owner === owner);
    if (!buffer || buffer.status !== "STORED") throw Error("Buffer is unavailable or held in another transfer");
    if (!this.custody.prepareReturn) throw Error("Native buffer return is unavailable");
    const plan = this.custody.prepareReturn(buffer);
    if (!plan.manifest || plan.manifest.length > 12e3) throw Error("Buffer return evidence unavailable");
    this.gateway.transact({ issuer: `restock_return:${owner}`, sequence, body: { key: key2, fingerprint: buffer.fingerprint }, now: now2 }, (draft) => {
      draft.account(owner);
      const current2 = draft.data(key2);
      if (!current2 || current2.status !== "STORED" || current2.fingerprint !== buffer.fingerprint) throw Error("Buffer changed");
      current2.status = "RESERVED";
      current2.manifest = plan.manifest;
      draft.state(key2, current2);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = plan.execute();
    } catch {
    }
    const issuer = `restock_return_ack:${key2}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { outcome }, now: now2 }, (draft) => {
      const current2 = draft.data(key2);
      if (!current2 || current2.status !== "RESERVED" || current2.manifest !== plan.manifest) throw Error("Buffer return intent changed");
      current2.status = outcome === "COMPLETE" ? "CONSUMED" : outcome === "NO_EFFECT" ? "STORED" : "HELD";
      if (outcome === "COMPLETE") current2.count = 0;
      draft.state(key2, current2);
      return { status: current2.status };
    });
    if (outcome !== "COMPLETE") throw Error(outcome === "NO_EFFECT" ? "Nothing returned; inventory or stock changed" : "Buffer return held for operator inspection; do not retry");
    const drained = this.gateway.engine.reconcileDrainedStorage();
    if (!drained.ok) throw Error(drained.error.message);
  }
  reprice(owner, id2, revision, lotRevision, price, sequence, now2) {
    const guardedTemplate = this.templates().find((row) => row.id === id2);
    if (guardedTemplate && !this.gateway.engine.isStallCustodyReady(guardedTemplate.stallId)) throw Error("Recall listing shelf originals before repricing");
    const config = this.gateway.engine.getConfig();
    if (!Number.isSafeInteger(price) || price < config.minPriceCoins || price > config.maxPriceCoins) throw Error("Invalid restock price");
    this.gateway.transact({ issuer: `restock_price:${owner}`, sequence, body: { id: id2, revision, lotRevision, price }, now: now2 }, (draft) => {
      draft.account(owner);
      const current2 = draft.data(id2);
      if (!current2 || current2.owner !== owner || current2.revision !== revision || current2.status !== "READY") throw Error("Restock template changed");
      const lot = draft.lots.get(current2.currentLotId);
      if (!lot || lot.revision !== lotRevision || lot.status !== "ACTIVE" || lot.sellerAccountId !== owner) throw Error("Listing changed");
      if (lot.catalog) lot.catalog.offers = [];
      if (current2.catalog) current2.catalog.offers = [];
      lot.priceCoins = price;
      lot.revision++;
      lot.updatedAt = now2;
      current2.priceCoins = price;
      current2.revision++;
      draft.state(id2, current2);
      return { price };
    });
  }
  recordCompletedSales(now2) {
    const ledger = this.gateway.engine.getLedger();
    for (const template of this.templates()) {
      const lot = ledger.lots.get(template.currentLotId);
      if (template.catalog) {
        const counted = template.countedLotRestocks ?? 0, total2 = lot?.deliveredRestockSales ?? 0;
        if (!Number.isSafeInteger(counted) || counted < 0 || total2 < counted) throw Error("Restock sale counter is inconsistent");
        const cutoff = template.lastCountedCompletionSequence ?? 0;
        const oldSequences = ledger.operations.filter((op) => op.type === "BUY" && op.details.lotId === template.currentLotId && op.details.saleCompleted === true && op.details.lotSaleRecorded !== true && Number(op.details.restockedCopies) > 0).map((op) => op.details.saleReceipt?.completionSequence).filter((n) => Number.isSafeInteger(n) && n > cutoff);
        const added = total2 - counted + oldSequences.length;
        if (added) {
          const issuer2 = `restock_sale:${template.id}`, through = Math.max(cutoff, ...oldSequences);
          this.gateway.transact({ issuer: issuer2, sequence: this.gateway.nextSequence(issuer2), body: { through, total: total2 }, now: now2 }, (draft) => {
            const current2 = draft.data(template.id);
            if (!current2 || current2.revision !== template.revision) throw Error("Saved restocked sale progress changed");
            current2.completedRestockedSales += added;
            current2.lastCountedCompletionSequence = through;
            current2.countedLotRestocks = total2;
            current2.revision++;
            draft.state(current2.id, current2);
            return { completed: added };
          });
        }
        continue;
      }
      if (template.generation < 1 || template.lastCountedLotId === template.currentLotId) continue;
      if (lot?.status !== "SOLD" || lot.deliveredRestockSales === void 0 && !ledger.operations.some((op) => op.type === "BUY" && op.details.lotId === lot.lotId && op.details.saleCompleted === true)) continue;
      const issuer = `restock_sale:${template.id}`;
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { lotId: lot.lotId }, now: now2 }, (draft) => {
        const current2 = draft.data(template.id);
        if (!current2 || current2.currentLotId !== lot.lotId) throw Error("Restocked sale changed");
        if (current2.lastCountedLotId !== lot.lotId) {
          current2.completedRestockedSales++;
          current2.lastCountedLotId = lot.lotId;
          current2.revision++;
          draft.state(current2.id, current2);
        }
        return { completed: true };
      });
    }
  }
  refillCatalog(template, lot, now2) {
    if (!this.catalogQualified() || !this.custody.prepareCatalogRestock || !template.catalog || !lot.catalog) return false;
    const stall = this.gateway.engine.getLedger().stalls.get(template.stallId);
    if (!stall || stall.status !== "ACTIVE" || stall.ownerAccountId !== template.owner || !["ACTIVE", "SOLD"].includes(lot.status) || lot.catalog.stock.length >= 16) return false;
    if ((lot.catalog.kind === "PACK" || lot.catalog.components.length > 1) && (stall.tier ?? 5) !== 20) return false;
    if (JSON.stringify(lot.catalog.components) !== JSON.stringify(template.catalog.components)) throw Error("Listing component identity changed; review its restock template");
    if (this.gateway.engine.getLedger().operations.some((op) => op.type === "BUY" && op.details.lotId === lot.lotId && op.details.saleCompleted !== true)) return false;
    const limit = Math.min(stall.tier ?? 5, this.gateway.engine.getConfig().maxLotsPerStall);
    if (lot.status === "SOLD" && stall.lotIds.filter((id2) => this.gateway.engine.getLedger().lots.get(id2)?.status === "ACTIVE").length >= limit) return false;
    const buffers = this.buffers().filter((b) => b.owner === template.owner && b.stallId === template.stallId && b.status === "STORED" && template.catalog.components.some((component, index2) => component.identity === b.identity && b.ordinary === template.componentOrdinary[index2] && (b.ordinary || b.approvedTemplate === template.id)));
    const demand = /* @__PURE__ */ new Map();
    for (const component of template.catalog.components) demand.set(component.identity, (demand.get(component.identity) ?? 0) + component.quantity);
    if ([...demand].some(([identity2, count3]) => buffers.filter((b) => b.identity === identity2).reduce((sum, b) => sum + b.count, 0) < count3)) return false;
    const copyId = `restock_${template.id.replace(/:/g, "_")}_${template.generation + 1}`, prepared = this.custody.prepareCatalogRestock({ ...template, priceCoins: lot.priceCoins, catalog: { ...template.catalog, offers: [] } }, buffers, copyId), remaining = new Map(prepared.remaining.map((b) => [b.key, b]));
    if (!prepared.plan.manifest || prepared.plan.manifest.length > 12e3 || prepared.copy.copyId !== copyId || remaining.size !== prepared.remaining.length) throw Error("Invalid complete-pack native manifest");
    validateListingCatalog({ ...lot.catalog, stock: [...lot.catalog.stock, prepared.copy] }, lot.priceCoins);
    for (const [key2, remainder] of remaining) {
      const original = buffers.find((b) => b.key === key2);
      if (!original || !Number.isSafeInteger(remainder.count) || remainder.count < 0 || remainder.count > original.count || !remainder.fingerprint) throw Error("Invalid composite buffer evidence");
    }
    for (const [identity2, count3] of demand) {
      const consumed = buffers.filter((b) => b.identity === identity2).reduce((sum, b) => sum + b.count - (remaining.get(b.key)?.count ?? b.count), 0);
      if (consumed !== count3) throw Error("Restocking must consume every exact component quantity");
    }
    const issuer = `restock_refill:${template.id}`, sequence = this.gateway.nextSequence(issuer);
    this.gateway.transact({ issuer, sequence, body: { revision: template.revision, lotId: lot.lotId, copyId }, now: now2 }, (draft) => {
      draft.account(template.owner);
      const current2 = draft.data(template.id), target2 = draft.lots.get(lot.lotId), shop = draft.stalls.get(template.stallId);
      if (!current2 || current2.status !== "READY" || current2.revision !== template.revision || target2?.revision !== lot.revision || !shop || shop.ownerAccountId !== template.owner || shop.status !== "ACTIVE" || !target2.catalog || target2.catalog.stock.length >= 16) throw Error("Composite restock confirmation changed");
      for (const [key2] of remaining) {
        const buffer = draft.data(key2), original = buffers.find((b) => b.key === key2);
        if (!buffer || buffer.status !== "STORED" || buffer.count !== original.count || buffer.fingerprint !== original.fingerprint) throw Error("Component buffer changed");
        buffer.status = "RESERVED";
        draft.state(key2, buffer);
      }
      current2.status = "INTENT";
      current2.manifest = prepared.plan.manifest;
      current2.revision++;
      draft.state(current2.id, current2);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = prepared.plan.execute();
    } catch {
    }
    this.gateway.transact({ issuer, sequence: sequence + 1, body: { outcome, copyId }, now: now2 }, (draft) => {
      const current2 = draft.data(template.id), target2 = draft.lots.get(lot.lotId), shop = draft.stalls.get(template.stallId);
      if (!current2 || current2.status !== "INTENT" || current2.manifest !== prepared.plan.manifest || !target2?.catalog || !shop || shop.ownerAccountId !== template.owner || shop.status !== "ACTIVE" || target2.revision !== lot.revision) throw Error("Saved composite restock intent changed");
      for (const [key2, remainder] of remaining) {
        const buffer = draft.data(key2);
        if (!buffer || buffer.status !== "RESERVED") throw Error("Reserved component buffer changed");
        if (outcome === "COMPLETE") {
          buffer.count = remainder.count;
          buffer.fingerprint = remainder.fingerprint;
          buffer.status = buffer.count ? "STORED" : "CONSUMED";
        } else buffer.status = outcome === "NO_EFFECT" ? "STORED" : "HELD";
        draft.state(key2, buffer);
      }
      if (outcome === "COMPLETE") {
        target2.catalog.stock.push(prepared.copy);
        target2.status = "ACTIVE";
        target2.revision++;
        target2.updatedAt = now2;
        validateListingCatalog(target2.catalog, target2.priceCoins);
        current2.generation++;
        current2.priceCoins = target2.priceCoins;
        current2.catalog = { ...target2.catalog, stock: [] };
        draft.lots.set(target2.lotId, { ...target2, escrowSlotKey: target2.catalog.stock[0].escrowSlotKeys[0] });
        shop.revision++;
        shop.updatedAt = now2;
      }
      current2.status = outcome === "AMBIGUOUS" ? "HELD" : "READY";
      current2.revision++;
      draft.state(current2.id, current2);
      return { status: current2.status };
    });
    if (outcome === "AMBIGUOUS") throw Error("Complete-pack transfer held for inspection; no automatic retry");
    return outcome === "COMPLETE";
  }
  refill(id2, now2) {
    const template = this.templates().find((t) => t.id === id2);
    if (template && !this.gateway.engine.isStallCustodyReady(template.stallId)) return false;
    if (!template || !template.enabled || template.status !== "READY") return false;
    const ledger = this.gateway.engine.getLedger(), lot = ledger.lots.get(template.currentLotId), stall = ledger.stalls.get(template.stallId);
    if (lot?.catalog && template.catalog) return this.refillCatalog(template, lot, now2);
    if (!lot || lot.status !== "SOLD" || !stall || stall.status !== "ACTIVE" || stall.ownerAccountId !== template.owner) return false;
    if (lot.deliveredRestockSales === void 0 && !ledger.operations.some((op) => op.type === "BUY" && op.details.lotId === lot.lotId && op.details.saleCompleted === true)) return false;
    const limit = Math.min(stall.tier ?? 5, this.gateway.engine.getConfig().maxLotsPerStall);
    if (stall.lotIds.filter((id3) => ledger.lots.get(id3)?.status === "ACTIVE").length >= limit) return false;
    const buffers = this.buffers().filter((b) => b.owner === template.owner && b.stallId === template.stallId && b.status === "STORED" && b.identity === template.identity && (template.ordinary ? b.ordinary : b.approvedTemplate === template.id));
    if (buffers.reduce((n, b) => n + b.count, 0) < template.count) return false;
    const lotId = `restock_${template.id.replace(/:/g, "_")}_${template.generation + 1}`, destinationKey = `esc_${template.stallId}_${lotId}`;
    const prepared = this.custody.prepareRestock(template, buffers, destinationKey);
    if (!prepared.plan.manifest || prepared.plan.manifest.length > 12e3) throw Error("Restock native evidence unavailable or too large");
    const remaining = new Map(prepared.remaining.map((b) => [b.key, b]));
    if (remaining.size !== prepared.remaining.length || prepared.remaining.some((b) => !buffers.some((original) => original.key === b.key) || !Number.isSafeInteger(b.count) || b.count < 0 || !b.fingerprint)) throw Error("Invalid remaining buffer evidence");
    const before = buffers.reduce((n, b) => n + b.count, 0), after = buffers.reduce((n, b) => n + (remaining.get(b.key)?.count ?? b.count), 0);
    if (prepared.remaining.some((b) => b.count > buffers.find((original) => original.key === b.key).count)) throw Error("A restock plan cannot increase buffer quantities");
    if (before - after !== template.count) throw Error("Native restock plan must consume exactly the seller bundle quantity");
    const issuer = `restock_refill:${id2}`, sequence = this.gateway.nextSequence(issuer);
    this.gateway.transact({ issuer, sequence, body: { revision: template.revision, lotId }, now: now2 }, (draft) => {
      draft.account(template.owner);
      const current2 = draft.data(id2), old = draft.lots.get(template.currentLotId);
      if (!current2 || current2.revision !== template.revision || current2.status !== "READY" || old?.status !== "SOLD") throw Error("Restock state changed");
      for (const key2 of remaining.keys()) {
        const buffer = draft.data(key2), observed = buffers.find((b) => b.key === key2);
        if (!buffer || buffer.status !== "STORED" || buffer.count !== observed.count || buffer.fingerprint !== observed.fingerprint) throw Error("Buffer changed before reservation");
        buffer.status = "RESERVED";
        draft.state(key2, buffer);
      }
      current2.status = "INTENT";
      current2.manifest = prepared.plan.manifest;
      current2.revision++;
      draft.state(id2, current2);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = prepared.plan.execute();
    } catch {
    }
    this.gateway.transact({ issuer, sequence: sequence + 1, body: { outcome, lotId }, now: now2 }, (draft) => {
      const current2 = draft.data(id2);
      if (!current2 || current2.status !== "INTENT" || current2.manifest !== prepared.plan.manifest) throw Error("Restock intent changed");
      if (outcome === "COMPLETE") {
        const target2 = draft.stalls.get(template.stallId);
        if (!target2 || target2.ownerAccountId !== template.owner || target2.status !== "ACTIVE") throw Error("Restock stall changed after native transfer");
        for (const [key2, remainder] of remaining) {
          const b = draft.data(key2);
          if (!b || b.status !== "RESERVED") throw Error("Buffer ownership changed");
          b.count = remainder.count;
          b.fingerprint = remainder.fingerprint;
          b.status = b.count ? "STORED" : "CONSUMED";
          draft.state(key2, b);
        }
        draft.lots.set(lotId, { lotId, stallId: template.stallId, sellerAccountId: template.owner, count: template.count, priceCoins: template.priceCoins, itemPreview: template.preview, escrowSlotKey: destinationKey, status: "ACTIVE", revision: 1, createdAt: now2, updatedAt: now2 });
        target2.lotIds.push(lotId);
        target2.revision++;
        target2.updatedAt = now2;
        if (current2.generation > 0 && current2.lastCountedLotId !== current2.currentLotId) {
          current2.completedRestockedSales++;
          current2.lastCountedLotId = current2.currentLotId;
        }
        current2.generation++;
        current2.currentLotId = lotId;
      }
      if (outcome !== "COMPLETE") for (const key2 of remaining.keys()) {
        const buffer = draft.data(key2);
        if (!buffer || buffer.status !== "RESERVED") throw Error("Reserved buffer changed");
        buffer.status = outcome === "AMBIGUOUS" ? "HELD" : "STORED";
        draft.state(key2, buffer);
      }
      current2.status = outcome === "AMBIGUOUS" ? "HELD" : "READY";
      current2.revision++;
      draft.state(id2, current2);
      return { status: current2.status };
    });
    if (outcome === "AMBIGUOUS") throw Error("Restock custody held for inspection; no automatic retry");
    return outcome === "COMPLETE";
  }
};

// source/server-addons/economy/src/runtime/restock_custody.ts
import { ItemStack as ItemStack5 } from "@minecraft/server";
var isOrdinary = (item2) => item2.maxAmount > 1 && item2.isStackableWith(new ItemStack5(item2.typeId, 1));
var NativeRestockCustody = class {
  constructor(escrow, inventory3) {
    this.escrow = escrow;
    this.inventory = inventory3;
  }
  describeListing(lot) {
    if (lot.catalog) {
      validateListingCatalog(lot.catalog, lot.priceCoins);
      const copy2 = lot.catalog.stock[0];
      if (!copy2) throw Error("Choose an active complete pack as the restock template");
      const componentOrdinary = lot.catalog.components.map((component, index2) => {
        const key2 = copy2.escrowSlotKeys[index2], item3 = this.escrow.peek(key2), actual = item3 && this.inventory.describeExactItem(item3);
        if (!item3 || !actual || !this.escrow.owns(key2, lot.stallId) || actual.identity !== component.identity || actual.count !== component.quantity) throw Error("Exact pack stock changed");
        return isOrdinary(item3);
      });
      return { identity: "pack:" + computeChecksum3(JSON.stringify(lot.catalog.components.map((c) => ({ identity: c.identity, quantity: c.quantity })))), ordinary: componentOrdinary.every(Boolean), catalog: JSON.parse(JSON.stringify({ ...lot.catalog, stock: [] })), componentOrdinary };
    }
    if (!this.escrow.owns(lot.escrowSlotKey, lot.stallId)) throw Error("Listing stock ownership is unavailable");
    const item2 = this.escrow.peek(lot.escrowSlotKey);
    if (!item2 || item2.amount !== lot.count) throw Error("Listing stock changed");
    return { identity: itemIdentity(item2), ordinary: isOrdinary(item2) };
  }
  prepareBuffer(owner, key2, item2, count3, template) {
    if (!Number.isSafeInteger(count3) || count3 < 1 || count3 > item2.amount) throw Error("Choose a whole quantity from this inventory stack");
    const support = this.inventory.isSupportedItem(item2);
    if (!support.supported) throw Error(support.reason ?? "Unsupported buffer item");
    if (!this.escrow.hasFreeSlot(template.stallId)) throw new EscrowCapacityError();
    const ordinary = isOrdinary(item2), identity2 = template.catalog ? this.inventory.describeExactItem(item2).identity : itemIdentity(item2);
    const selected = item2.clone();
    selected.amount = count3;
    const fingerprint2 = itemFingerprint(selected);
    return { buffer: { key: key2, owner, stallId: template.stallId, identity: identity2, ordinary, count: count3, fingerprint: fingerprint2 }, plan: { manifest: JSON.stringify({ key: key2, owner, count: count3, fingerprint: fingerprint2 }), execute: () => {
      try {
        this.escrow.reserve(key2, template.stallId);
      } catch (error) {
        if (error instanceof EscrowCapacityError) return "NO_EFFECT";
        throw error;
      }
      const removed = this.inventory.removeItem(owner, (it) => it === item2, count3);
      if (!removed.success || !removed.item) {
        this.escrow.release(key2);
        return "NO_EFFECT";
      }
      this.escrow.deposit(key2, removed.item);
      return itemFingerprint(removed.item) === fingerprint2 ? "COMPLETE" : "AMBIGUOUS";
    } } };
  }
  prepareReturn(buffer) {
    if (!buffer.key.startsWith("restock:buffer:") || !this.escrow.owns(buffer.key, buffer.stallId)) throw Error("Buffer ownership unavailable");
    const item2 = this.escrow.peek(buffer.key);
    if (!item2 || item2.amount !== buffer.count || itemFingerprint(item2) !== buffer.fingerprint) throw Error("Buffer stock changed");
    if (this.inventory.getAvailableCapacity(buffer.owner, item2, item2.amount) < item2.amount) throw Error("Make inventory room for the entire buffer stack before collecting");
    return { manifest: JSON.stringify({ key: buffer.key, fingerprint: buffer.fingerprint, owner: buffer.owner }), execute: () => {
      const actual = this.escrow.peek(buffer.key);
      if (!actual || itemFingerprint(actual) !== buffer.fingerprint || this.inventory.getAvailableCapacity(buffer.owner, actual, actual.amount) < actual.amount) return "NO_EFFECT";
      const removed = this.escrow.withdraw(buffer.key), delivery = this.inventory.addItem(buffer.owner, removed);
      if (!delivery.success || delivery.ambiguous || delivery.overflowCount || delivery.deliveredCount !== removed.amount) return "AMBIGUOUS";
      this.escrow.release(buffer.key);
      return "COMPLETE";
    } };
  }
  prepareCatalogRestock(template, buffers, copyId) {
    const catalog = template.catalog;
    if (!catalog || !template.componentOrdinary) throw Error("Complete component template unavailable");
    validateListingCatalog(catalog, template.priceCoins);
    const sources = /* @__PURE__ */ new Map(), destinations = [], keys = catalog.components.map((_, i) => `esc_${template.stallId}_${copyId}_c${i + 1}`);
    if (!this.escrow.hasFreeSlot(template.stallId)) throw new EscrowCapacityError();
    for (const [index2, component] of catalog.components.entries()) {
      let needed = component.quantity, bundle;
      for (const buffer of buffers) {
        if (!needed) break;
        if (buffer.identity !== component.identity || buffer.ordinary !== template.componentOrdinary[index2] || !buffer.ordinary && buffer.approvedTemplate !== template.id) continue;
        if (!buffer.key.startsWith("restock:buffer:") || buffer.status !== "STORED" || buffer.owner !== template.owner || buffer.stallId !== template.stallId || !this.escrow.owns(buffer.key, template.stallId)) throw Error("Component buffer ownership does not match");
        let source = sources.get(buffer.key);
        if (!source) {
          const item2 = this.escrow.peek(buffer.key), actual = item2 && this.inventory.describeExactItem(item2);
          if (!item2 || !actual || actual.identity !== component.identity || actual.count !== buffer.count || itemFingerprint(item2) !== buffer.fingerprint) throw Error("Exact component buffer changed");
          source = { buffer, item: item2, remaining: item2.amount };
          sources.set(buffer.key, source);
        }
        if (!source.remaining) continue;
        if (bundle && !bundle.isStackableWith(source.item)) continue;
        const take = Math.min(needed, source.remaining);
        needed -= take;
        source.remaining -= take;
        if (!bundle) {
          bundle = source.item.clone();
          bundle.amount = take;
        } else bundle.amount += take;
      }
      if (needed || !bundle || bundle.amount !== component.quantity || bundle.amount > bundle.maxAmount || this.inventory.describeExactItem(bundle).identity !== component.identity) throw Error("A complete exact pack is unavailable; no buffer stock moved");
      destinations.push(bundle);
    }
    const pieces = [...sources.values()].filter((source) => source.remaining !== source.item.amount).map((source) => {
      const remainder = source.remaining ? source.item.clone() : void 0;
      if (remainder) remainder.amount = source.remaining;
      return { ...source, remainder };
    });
    const remaining = pieces.map((piece) => ({ key: piece.buffer.key, count: piece.remaining, fingerprint: piece.remainder ? itemFingerprint(piece.remainder) : piece.buffer.fingerprint }));
    return { copy: { copyId, escrowSlotKeys: keys }, remaining, plan: { manifest: JSON.stringify({ version: 1, copyId, destinations: destinations.map((item2, index2) => ({ key: keys[index2], fingerprint: itemFingerprint(item2) })), buffers: pieces.map((piece) => ({ key: piece.buffer.key, before: piece.buffer.fingerprint, after: piece.remainder ? itemFingerprint(piece.remainder) : null })) }), execute: () => {
      for (const piece of pieces) {
        const actual = this.escrow.peek(piece.buffer.key);
        if (!actual || itemFingerprint(actual) !== piece.buffer.fingerprint || this.inventory.describeExactItem(actual).identity !== piece.buffer.identity) return "NO_EFFECT";
      }
      const reserved = [];
      try {
        for (const key2 of keys) {
          this.escrow.reserve(key2, template.stallId);
          reserved.push(key2);
        }
      } catch (error) {
        if (!(error instanceof EscrowCapacityError)) throw error;
        for (const key2 of reserved) this.escrow.release(key2);
        return "NO_EFFECT";
      }
      for (const piece of pieces) this.escrow.replaceOwned(piece.buffer.key, piece.buffer.fingerprint, piece.remainder);
      for (const [index2, item2] of destinations.entries()) this.escrow.deposit(keys[index2], item2);
      for (const piece of pieces) if (!piece.remainder) this.escrow.release(piece.buffer.key);
      return "COMPLETE";
    } } };
  }
  prepareRestock(template, buffers, destinationKey) {
    if (!this.escrow.hasFreeSlot(template.stallId)) throw new EscrowCapacityError();
    let needed = template.count;
    const pieces = [];
    let bundle;
    for (const buffer of buffers) {
      if (!needed) break;
      if (!buffer.key.startsWith("restock:buffer:") || buffer.owner !== template.owner || buffer.stallId !== template.stallId || !this.escrow.owns(buffer.key, template.stallId)) throw Error("Restock buffer ownership does not match");
      const item2 = this.escrow.peek(buffer.key);
      if (!item2 || item2.amount !== buffer.count || itemFingerprint(item2) !== buffer.fingerprint) throw Error("Restock buffer changed; inspect custody before retrying");
      if (template.ordinary ? !isOrdinary(item2) || itemIdentity(item2) !== template.identity : buffer.approvedTemplate !== template.id || itemIdentity(item2) !== template.identity) throw Error("Restock buffer item identity does not match");
      if (bundle && template.ordinary && !bundle.isStackableWith(item2)) throw Error("Native stack identity differs");
      const taken = Math.min(needed, item2.amount);
      needed -= taken;
      if (!bundle) {
        bundle = item2.clone();
        bundle.amount = taken;
      } else bundle.amount += taken;
      const remainder = item2.amount === taken ? void 0 : item2.clone();
      if (remainder) remainder.amount = item2.amount - taken;
      pieces.push({ buffer, item: item2, remainder });
    }
    if (needed || !bundle || bundle.amount !== template.count || bundle.amount > bundle.maxAmount) throw Error("A complete seller-sized restock bundle is unavailable");
    const prepared = bundle;
    return { remaining: pieces.map((p) => ({ key: p.buffer.key, count: p.remainder?.amount ?? 0, fingerprint: p.remainder ? itemFingerprint(p.remainder) : p.buffer.fingerprint })), plan: {
      manifest: JSON.stringify({ destinationKey, count: template.count, buffers: pieces.map((p) => ({ key: p.buffer.key, before: p.buffer.fingerprint, after: p.remainder ? itemFingerprint(p.remainder) : null })) }),
      execute: () => {
        for (const p of pieces) {
          const item2 = this.escrow.peek(p.buffer.key);
          if (!item2 || itemFingerprint(item2) !== p.buffer.fingerprint) return "NO_EFFECT";
        }
        try {
          this.escrow.reserve(destinationKey, template.stallId);
        } catch (error) {
          if (error instanceof EscrowCapacityError) return "NO_EFFECT";
          throw error;
        }
        for (const p of pieces) this.escrow.replaceOwned(p.buffer.key, p.buffer.fingerprint, p.remainder);
        this.escrow.deposit(destinationKey, prepared);
        for (const p of pieces) if (!p.remainder) this.escrow.release(p.buffer.key);
        return "COMPLETE";
      }
    } };
  }
};

// source/server-addons/economy/src/runtime/platform.ts
import { world as world19, system as system15 } from "@minecraft/server";

// source/server-addons/economy/src/core/treasury_policy.ts
var STAFF_RESERVE_CONFIG = "royal:staff_reserve_config";
var STARTING_TREASURY_DIAMONDS = 1280;
var STARTING_TREASURY_COINS = STARTING_TREASURY_DIAMONDS * 10;
var TREASURY_ALERT_INTERVAL_MS = 30 * 60 * 1e3;
var STAFF_REFILL_TRIGGER_COINS = 1e3;
var STAFF_REFILL_TARGET_COINS = 5e3;
var STAFF_REFILL_MAX_DIAMONDS = 500;
function staffRefillPlan(freeCoins, verifiedStock, continuing = false) {
  if (!Number.isSafeInteger(freeCoins) || freeCoins < 0 || !Number.isSafeInteger(verifiedStock) || verifiedStock < 0 || typeof continuing !== "boolean") throw Error("Invalid staff reserve snapshot");
  if (freeCoins >= STAFF_REFILL_TARGET_COINS || !continuing && freeCoins >= STAFF_REFILL_TRIGGER_COINS) return { diamonds: 0, neededDiamonds: 0, shortage: false, complete: true };
  const neededDiamonds = Math.min(STAFF_REFILL_MAX_DIAMONDS, Math.ceil((STAFF_REFILL_TARGET_COINS - freeCoins) / 10));
  return { diamonds: Math.min(neededDiamonds, verifiedStock), neededDiamonds, shortage: verifiedStock < neededDiamonds, complete: false };
}

// source/server-addons/economy/src/core/auction_bid_evidence.ts
var key = (auctionId, accountId) => `crown-bidder:${auctionId}:${accountId}`;
function read2(record) {
  validatePublicHold(record);
  const value = JSON.parse(record.payload ?? "{}").data;
  if (record.kind !== "SERVICE_STATE" || record.coins !== 0 || !value || value.kind !== "CROWN_BIDDER" || typeof value.auctionId !== "string" || !value.auctionId || typeof value.accountId !== "string" || !value.accountId || record.holdId !== key(value.auctionId, value.accountId) || record.ownerAccountId !== value.accountId || !Number.isSafeInteger(value.acceptedCount) || value.acceptedCount < 1 || !Number.isSafeInteger(value.highest) || value.highest < 10 || !Array.isArray(value.recent) || !value.recent.length || value.recent.length > 16 || value.recent.length > value.acceptedCount || value.recent.some((bid, i) => ![bid.amount, bid.at, bid.revision].every(Number.isSafeInteger) || bid.amount < 10 || bid.at < 0 || bid.revision < 2 || i > 0 && (bid.amount <= value.recent[i - 1].amount || bid.revision <= value.recent[i - 1].revision)) || value.recent.at(-1).amount !== value.highest) throw Error("Accepted auction bidder evidence is corrupt");
  return value;
}
function prepareAcceptedCrownBid(records, auctionId, accountId, amount, revision, now2) {
  const id2 = key(auctionId, accountId), previous = records.get(id2), old = previous ? read2(previous) : void 0;
  if (!previous && records.size >= 8191) throw Error("Financial service capacity reached; auction history needs operator review before further bids");
  const data = { kind: "CROWN_BIDDER", auctionId, accountId, highest: amount, acceptedCount: (old?.acceptedCount ?? 0) + 1, recent: [...old?.recent ?? [], { amount, at: now2, revision }].slice(-16) };
  const proposed = validatePublicHold({ holdId: id2, kind: "SERVICE_STATE", ownerAccountId: accountId, coins: 0, status: "HELD", revision: (previous?.revision ?? 0) + 1, createdAt: previous?.createdAt ?? now2, payload: JSON.stringify({ version: 1, data }) });
  read2(proposed);
  return proposed;
}

// source/server-addons/economy/src/core/ledger.ts
function totalWealth(account2) {
  return account2.coins + account2.pendingCoins;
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

// source/server-addons/economy/src/core/locks.ts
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

// source/server-addons/economy/src/core/fee_policy.ts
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
function assertMonetaryConservation2(deltas2) {
  assertSafeDelta(deltas2.deltaC, "deltaC");
  assertSafeDelta(deltas2.deltaJ, "deltaJ");
  assertSafeDelta(deltas2.deltaL, "deltaL");
  assertSafeDelta(deltas2.deltaB, "deltaB");
  assertSafeDelta(deltas2.deltaR, "deltaR");
  const coinsChange = deltas2.deltaC + deltas2.deltaJ + deltas2.deltaL + deltas2.deltaB;
  const reserveEquivalentChange = DIAMOND_TO_COIN_RATE * deltas2.deltaR;
  if (coinsChange !== reserveEquivalentChange) {
    throw new FeePolicyError(
      "CONSERVATION_VIOLATION",
      `Monetary conservation violated: delta(C+J+L+B)=${coinsChange} != 10*delta(R)=${reserveEquivalentChange}`,
      { deltas: deltas2, coinsChange, reserveEquivalentChange }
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
  const deltas2 = Object.freeze({
    deltaC: fee === 0 ? 0 : -fee,
    deltaJ: 0,
    deltaL: fundedCoins,
    deltaB: burnedCoins,
    deltaR: 0
  });
  assertMonetaryConservation2(deltas2);
  return Object.freeze({
    grossFee: fee,
    fundedCoins,
    burnedCoins,
    nextUnallocatedPot,
    feeSource,
    deltas: deltas2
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
  const deltas2 = Object.freeze({
    deltaC: totalCoinsDebited === 0 ? 0 : -totalCoinsDebited,
    deltaJ: 0,
    deltaL: routing.fundedCoins,
    deltaB: routing.burnedCoins,
    deltaR: diamondCount === 0 ? 0 : -diamondCount
  });
  assertMonetaryConservation2(deltas2);
  return Object.freeze({
    diamondCount,
    baseCoinsDebited,
    feeCoins,
    totalCoinsDebited,
    fundedCoins: routing.fundedCoins,
    burnedCoins: routing.burnedCoins,
    nextUnallocatedPot: routing.nextUnallocatedPot,
    deltas: deltas2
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
  const deltas2 = Object.freeze({
    deltaC: taxCoins === 0 ? 0 : -taxCoins,
    deltaJ: 0,
    deltaL: routing.fundedCoins,
    deltaB: routing.burnedCoins,
    deltaR: 0
  });
  assertMonetaryConservation2(deltas2);
  return Object.freeze({
    grossPrice,
    initialCarry: sellerCarry,
    taxCoins,
    nextCarry,
    netSellerCoins,
    fundedCoins: routing.fundedCoins,
    burnedCoins: routing.burnedCoins,
    nextUnallocatedPot: routing.nextUnallocatedPot,
    deltas: deltas2
  });
}

// source/server-addons/economy/src/core/weekly_fees.ts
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
    for (const id2 of holds.keys()) if (id2.startsWith(PREFIX) && id2.slice(PREFIX.length) < oldest) {
      readWeeklyFees(holds, id2.slice(PREFIX.length));
      holds.delete(id2);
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

// source/server-addons/economy/src/core/fee_router.ts
var TREASURY_HOLD_ID = "royal:free";
function routeCollectedFee(state, coins, commitTimestamp, source) {
  checkedCoins(coins, "collected fee");
  const date = utcEpochToChicagoCivil(commitTimestamp);
  recordWeeklyFee(state.publicHolds, coins, commitTimestamp, source);
  const daily = dayOfWeek(date.year, date.month, date.day) === 6 ? 0 : Math.min(coins, 100 - state.monetary.lotteryPotCoins);
  state.monetary.lotteryPotCoins += daily;
  const treasury = coins - daily;
  if (!treasury) return;
  const previous = state.publicHolds.get(TREASURY_HOLD_ID);
  if (previous && (previous.kind !== "ROYAL_TREASURY" || previous.status !== "HELD")) throw new Error("Invalid Treasury root hold");
  const hold = validatePublicHold({
    ...previous,
    holdId: TREASURY_HOLD_ID,
    kind: "ROYAL_TREASURY",
    status: "HELD",
    coins: checkedCoinSum([previous?.coins ?? 0, treasury], "Treasury replenishment"),
    revision: checkedCoinSum([previous?.revision ?? 0, 1], "Treasury revision"),
    createdAt: previous?.createdAt ?? commitTimestamp
  });
  state.publicHolds.set(TREASURY_HOLD_ID, hold);
  state.monetary.publicHeldCoins = checkedCoinSum([state.monetary.publicHeldCoins, treasury], "public held coins");
}

// source/server-addons/economy/src/core/financial_gateway.ts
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
    this.holds = new Map([...ledger.publicHolds].map(([key2, value]) => [key2, clone4(value)]));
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
    const account2 = this.accounts.get(accountId);
    if (!account2) throw new Error("Account not registered");
    return account2;
  }
  debit(accountId, coins, expectedRevision) {
    checkedCoins(coins, "debit");
    const account2 = this.account(accountId);
    if (expectedRevision !== void 0 && account2.revision !== expectedRevision) throw new Error("Stale account revision");
    if (account2.coins < coins) throw new Error("Insufficient available coins");
    account2.coins -= coins;
  }
  hold(holdId) {
    return this.holds.get(identity(holdId));
  }
  data(holdId) {
    const hold = this.hold(holdId);
    return hold?.payload ? clone4(JSON.parse(hold.payload).data) : void 0;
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
    const account2 = this.accounts.get(identity(accountId));
    if (account2 && !this.engine.isAccountFenced(accountId) && checkedCoinSum([account2.coins, account2.pendingCoins, coins], "recipient balance") <= this.engine.getConfig().maxBalanceCoins) {
      account2.coins += coins;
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
    for (const account2 of this.accounts.values()) {
      const wealth = checkedCoinSum([account2.coins, account2.pendingCoins], "account wealth");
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
    return this.performTransaction(request, transition);
  }
  performTransaction(request, transition) {
    identity(request.issuer);
    checkedCoins(request.sequence, "request sequence");
    checkedCoins(request.now, "commit date");
    if (!request.sequence) throw new Error("Request sequence must be positive");
    if (this.busy) throw new Error("Financial gateway unavailable or busy");
    this.engine.enterFinancial();
    if (!this.ready) throw new Error("Financial gateway unavailable or busy");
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
        if ([...draft.accounts].some(([id2, account2]) => JSON.stringify(account2) !== JSON.stringify(ledger.accounts.get(id2))) || draft.accounts.size !== ledger.accounts.size || JSON.stringify([...draft.stalls]) !== JSON.stringify([...ledger.stalls]) || JSON.stringify([...draft.lots]) !== JSON.stringify([...ledger.lots]) || Object.keys(draft.monetary).some((key2) => key2 !== "publicHeldCoins" && draft.monetary[key2] !== ledger.monetary[key2])) throw Error("Native death capture cannot pay wallets, change goods or change request ownership before cutoff");
      }
      draft.state(`service:cursor:${request.issuer}`, {
        lastSequence: request.sequence,
        receipts: [...cursor.receipts, { sequence: request.sequence, body, result: stored }].slice(-8)
      });
      if (ledger.generation !== generation || !this.ready) throw new Error("Financial generation changed during transition");
      for (const [key2, account2] of draft.accounts) {
        const old = ledger.accounts.get(key2);
        if (JSON.stringify(account2) !== JSON.stringify(old)) {
          account2.revision = old.revision + 1;
          account2.updatedAt = request.now;
        }
      }
      draft.validate(ledger.reserveDiamonds);
      ledger.accounts = new Map([...draft.accounts].map(([key2, value]) => [key2, clone4(value)]));
      ledger.publicHolds = new Map([...draft.holds].map(([key2, value]) => [key2, clone4(value)]));
      ledger.monetary = clone4(draft.monetary);
      ledger.lots = new Map([...draft.lots].map(([key2, value]) => [key2, clone4(value)]));
      ledger.stalls = new Map([...draft.stalls].map(([key2, value]) => [key2, clone4(value)]));
      this.engine.commit();
      return Object.freeze(clone4(stored));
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
      const account2 = draft.account(accountId);
      for (const hold of draft.holds.values()) {
        if (hold.kind !== "PROTECTED_REFUND" || hold.ownerAccountId !== accountId || !hold.coins) continue;
        const room = this.engine.getConfig().maxBalanceCoins - account2.coins - account2.pendingCoins;
        const amount = Math.min(room, hold.coins);
        if (!amount) break;
        draft.reduce(hold.holdId, amount);
        account2.coins += amount;
        paid += amount;
      }
      return { paidCoins: paid, pendingCoins: [...draft.holds.values()].filter((h) => h.kind === "PROTECTED_REFUND" && h.ownerAccountId === accountId).reduce((sum, h) => sum + h.coins, 0) };
    });
  }
};

// source/server-addons/economy/src/core/weekly_competition.ts
var charterKey = (week, teamId) => `competition:charter:${week}:${teamId}`;
var beneficiaryKey = (account2) => `competition:charter_for:${account2}`;
function holdData(hold) {
  if (!hold) return;
  validatePublicHold(hold);
  return hold.payload ? JSON.parse(hold.payload).data : void 0;
}
function validateCharter(value, coins) {
  const week = weekFromKey(value?.weekKey);
  if (!value || value.version !== 1 || !value.teamId || !["ACTIVE", "EXPIRED"].includes(value.status) || !Number.isSafeInteger(value.activatedAt) || value.activatedAt < week.cutoffAt || value.expiresAt !== competitionWeek(week.nextStartAt).cutoffAt || value.activatedAt >= value.expiresAt || !Number.isSafeInteger(value.spentCoins) || value.spentCoins < 0 || value.spentCoins > 20 || coins !== (value.status === "ACTIVE" ? 20 - value.spentCoins : 0) || !Array.isArray(value.beneficiaries) || value.beneficiaries.length < 1 || value.beneficiaries.length > 4 || new Set(value.beneficiaries).size !== value.beneficiaries.length || value.beneficiaries.some((id2) => typeof id2 !== "string" || !id2) || !Array.isArray(value.halfCarry) || value.halfCarry.length > 4 || new Set(value.halfCarry.map((c) => c.accountId)).size !== value.halfCarry.length || value.halfCarry.some((c) => !value.beneficiaries.includes(c.accountId) || ![0, 1].includes(c.half))) throw Error("Invalid reserved Merchant Charter");
  return value;
}
function sellerTaxExempt(ledger, account2, now2) {
  const right = holdData(ledger.publicHolds.get("competition:tax_free:" + account2));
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

// source/server-addons/economy/src/core/engine.ts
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
    if (!this.financialCoordinator || this.enteringFinance) return;
    this.enteringFinance = true;
    try {
      this.financialCoordinator.beforeEntry(this.nativeDeathCaptureAt ?? this.financialClock());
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
    return this.nativeDeathCaptureAt ?? this.financialClock();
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
      for (const id2 of ids) {
        if (this.fencedAccounts.has(id2) || this.hasPendingCombatLog(id2)) {
          return fail("READ_ONLY_MODE", `Account '${id2}' is fenced by in-flight interrupted operation until explicit reconciliation`);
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
      if (auction.status !== "OPEN" || auction.timingPolicyVersion !== void 0) continue;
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
    if (this.financialCoordinator) {
      try {
        this.financialCoordinator.beforeCommit(this.ledger, this.nativeDeathCaptureAt ?? this.financialClock());
      } catch (error) {
        this.freezeGateway(`Evening commit checkpoint failed: ${String(error)}`);
        throw error;
      }
    }
    for (const account2 of this.ledger.accounts.values()) if (!account2.centralBankerMilestoneEligible && account2.coins + account2.pendingCoins >= 500) {
      account2.centralBankerMilestoneEligible = true;
      account2.revision++;
      account2.updatedAt = Date.now();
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
      const account2 = this.ledger.accounts.get(accountId);
      if (!account2) return fail("ACCOUNT_NOT_FOUND", "Account not found");
      if (expectedRevision !== void 0 && expectedRevision !== account2.revision) return fail("STALE_REVISION", "Balance changed; review earnings again");
      if (account2.pendingCoins === 0) return ok({ collectedCoins: 0, availableCoins: account2.coins });
      const amount = account2.pendingCoins;
      try {
        const intent = this.createAndPersistIntent("COLLECT_EARNINGS", accountId, { amount }, [accountId]);
        account2.coins += amount;
        account2.pendingCoins = 0;
        account2.revision++;
        account2.updatedAt = Date.now();
        intent.status = "COMMITTED";
        this.commit();
        return ok({ collectedCoins: amount, availableCoins: account2.coins, opId: intent.opId });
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
    const timingPolicyVersion = this.ledger.publicHolds.has("competition:launch") ? 3 : 2;
    const window = crownAuctionWindow(calendar.firstChicagoDate, day, timingPolicyVersion);
    if (now2 < window.startEpochMs || now2 >= window.endEpochMs) return ok(null);
    const id2 = `crown:${calendar.calendarId}:${day}`;
    return this.locker.withLocks(["global:crown-auction"], () => {
      const existing = this.ledger.auctions.get(id2);
      if (existing) return ok({ ...existing });
      if (Array.from(this.ledger.auctions.values()).some((a) => a.status === "OPEN")) return fail("READ_ONLY_MODE", "Prior auction settlement is pending");
      let intent;
      try {
        intent = this.createAndPersistIntent("AUCTION_OPEN", "system", { auctionId: id2, day });
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      const auction = {
        id: id2,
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
      this.ledger.auctions.set(id2, auction);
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
    return this.locker.withLocks(["global:crown-auction", ...affected.map((id2) => `acc:${id2}`)], () => {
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
      this.ledger.publicHolds.set(evidence.holdId, evidence);
      if (auction.timingPolicyVersion === void 0 && auction.endEpochMs - now2 <= 12e4 && auction.extensionsCount < 5) {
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
      const treasury = this.ledger.publicHolds.get(TREASURY_HOLD_ID);
      const nextTreasury = checkedCoinSum([treasury?.coins ?? 0, auction.currentBid], "Royal Treasury");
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
        this.ledger.publicHolds.set(TREASURY_HOLD_ID, { holdId: TREASURY_HOLD_ID, kind: "ROYAL_TREASURY", coins: nextTreasury, status: "HELD", revision: (treasury?.revision ?? 0) + 1, createdAt: treasury?.createdAt ?? now2 });
        const id2 = `claim:${auctionId}`;
        if (this.ledger.auctionClaims.has(id2)) {
          this.freezeGateway("Duplicate auction winner claim");
          return fail("CORRUPTED_DATA", "Winner claim already exists");
        }
        this.ledger.auctionClaims.set(id2, {
          id: id2,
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
      const hold = this.ledger.publicHolds.get(holdId), account2 = this.ledger.accounts.get(accountId);
      if (!hold || hold.kind !== "PROTECTED_REFUND" || hold.ownerAccountId !== accountId || hold.status !== "HELD" || !account2) return fail("INVALID_AMOUNT", "Protected refund not available");
      const amount = hold.coins;
      if (totalWealth(account2) + amount > this.config.maxBalanceCoins) return fail("BALANCE_OVERFLOW", "Free balance headroom before collecting this protected refund");
      let intent;
      try {
        intent = this.createAndPersistIntent("AUCTION_BID", accountId, { collectRefund: holdId, amount }, [accountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      account2.coins += amount;
      account2.revision++;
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
      const account2 = this.ledger.accounts.get(accountId);
      if (!account2) return fail("ACCOUNT_NOT_FOUND", "Visit a teller to register your account");
      if (account2.bankCardActivated) return ok(void 0);
      let intent;
      try {
        intent = this.createAndPersistIntent("ACTIVATE_CARD", accountId, {}, [accountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", `Card activation intent not saved: ${String(error)}`);
      }
      account2.bankCardActivated = true;
      account2.revision++;
      account2.updatedAt = Date.now();
      intent.status = "COMMITTED";
      intent.afterRevisions[accountId] = account2.revision;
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
      const envelope2 = JSON.parse(hold.payload), registration = envelope2?.data;
      if (envelope2?.version !== 1 || registration?.version !== 1 || registration.configuredBy !== configuredBy || registration.sourceId !== sourceId)
        return fail("STALE_REVISION", "Staff chest registration changed");
      const free2 = this.ledger.publicHolds.get(TREASURY_HOLD_ID)?.coins ?? 0;
      if (staffRefillPlan(free2, diamondCount, true).diamonds !== diamondCount)
        return fail("STALE_REVISION", "Treasury refill target changed");
    } catch (error) {
      return fail("CORRUPTED_DATA", String(error));
    }
    return null;
  }
  recordRoyalDeposit(actorAccountId, diamondCount, requestSequence, source) {
    const automatic = requestSequence === void 0;
    const blocked = this.checkReady(automatic ? void 0 : actorAccountId);
    if (blocked) return blocked;
    if (!this.storageManager.isCowEnabled() || !Number.isSafeInteger(diamondCount) || diamondCount < 1 || !Number.isSafeInteger(diamondCount * 10) || automatic && !source)
      return fail("INVALID_AMOUNT", "A positive whole diamond quantity and fresh request sequence are required");
    if (source && (typeof source.sourceId !== "string" || !/^[-a-zA-Z0-9_:./]{1,200}$/.test(source.sourceId) || diamondCount > 500)) return fail("INVALID_AMOUNT", "Registered staff source requires a valid identity and at most 500 diamonds per operation");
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
  }
  // ==========================================
  // STALL APIS (CLAIM, RENAME, ABANDON, FORECLOSE)
  // ==========================================
  claimStall(accountId, stallId, displayName, location2, options) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const account2 = this.getOrCreateAccount(accountId, accountId);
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
      const isFeeRequired = !options?.skipFee && (options?.requireFee === true || account2.bankCardActivated === true);
      if (isFeeRequired) {
        if (account2.coins < 10) {
          return fail("INSUFFICIENT_FUNDS", `Insufficient available coins for stall opening: required 10, available ${account2.coins}`);
        }
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("CLAIM_STALL", accountId, { stallId, location: location2, feePaid: isFeeRequired ? 10 : 0 }, [accountId]);
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist claim stall intent: ${String(err)}`);
      }
      if (isFeeRequired) {
        account2.coins -= 10;
        account2.revision++;
        account2.updatedAt = Date.now();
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
        location: location2,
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
        const account3 = this.ledger.accounts.get(accountId);
        if (account3 && Number(nonceStr) <= (account3.lastUpgradeSequence ?? 0)) {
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
      const account2 = this.ledger.accounts.get(accountId);
      if (!account2 || account2.coins < cost) {
        return fail("INSUFFICIENT_FUNDS", `Insufficient coins to upgrade stall listing capacity: required ${cost}, available ${account2?.coins ?? 0}`);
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
      account2.coins -= cost;
      if (nonceStr !== void 0) {
        account2.lastUpgradeSequence = Math.max(account2.lastUpgradeSequence ?? 0, Number(nonceStr));
      }
      account2.revision++;
      account2.updatedAt = Date.now();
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
      intent.afterRevisions[accountId] = account2.revision;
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
  }
  /**
   * Abandon safely assigns unsold active lots to owner recovery before releasing stall.
   * Serializes with buyLot by locking all active lot keys in deterministic order.
   */
  abandonStall(accountId, stallId) {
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
    const lotLockKeys = prelimStall.lotIds.map((id2) => `lot:${id2}`);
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
        for (const id2 of stall.lotIds) {
          const lot = this.ledger.lots.get(id2);
          if (lot?.status === "ACTIVE" && lot.catalog) compositeRecoveries.set(id2, this.prepareCatalogRecovery(lot, accountId, "pending-operation", "STALL_ABANDONED"));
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
    for (const [id2, stall] of this.ledger.stalls) {
      if (stall.status !== "DRAINING") continue;
      const held = Array.from(this.ledger.recoveries.values()).some((r) => r.originStallId === id2 && (r.status === "PENDING" || r.status === "BLOCKED"));
      if (held || this.isAccountFenced(stall.ownerAccountId)) continue;
      try {
        if (this.escrowPort.isStallEmpty(id2)) {
          if (this.columnAllocator && stall.columnId) {
            this.columnAllocator.releaseColumn(stall.columnId, id2);
          }
          const bindings = this.ledger.publicHolds.get("bank:column_bindings");
          if (bindings?.payload) {
            const payload = JSON.parse(bindings.payload);
            if (!Array.isArray(payload?.data?.rows)) throw new Error("Invalid storage bindings");
            const row = payload.data.rows.find((r) => r.accountId === stall.ownerAccountId && r.columnId === stall.columnId && r.stallId === id2);
            if (!row) throw new Error("Missing paid storage binding");
            row.marketTier = Math.max(row.marketTier, stall.tier ?? 5);
            row.revision++;
            bindings.payload = JSON.stringify(payload);
            bindings.revision++;
          }
          this.ledger.stalls.delete(id2);
        }
      } catch (_) {
      }
    }
  }
  forecloseStall(adminId, stallId, reason) {
    const custodyStall = stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const prelimStall = this.ledger.stalls.get(stallId);
    if (!prelimStall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
    const blocked = this.checkReady(prelimStall.ownerAccountId);
    if (blocked) return blocked;
    const lotLockKeys = prelimStall.lotIds.map((id2) => `lot:${id2}`);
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
        for (const id2 of stall.lotIds) {
          const lot = this.ledger.lots.get(id2);
          if (lot?.status === "ACTIVE" && lot.catalog) compositeRecoveries.set(id2, this.prepareCatalogRecovery(lot, ownerAccountId, "pending-operation", `STALL_FORECLOSED: ${reason}`));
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
  }
  // ==========================================
  // SHOP LISTING APIS (LIST, REPRICE, DELIST, BUY)
  // ==========================================
  listLot(sellerAccountId, stallId, item2, priceCoins, count3, pack) {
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
    if (!Number.isSafeInteger(count3) || count3 < 1) {
      return fail("INVALID_AMOUNT", "Listing count must be an integer >= 1");
    }
    const stock = pack?.kind === "LOT";
    if (stock && (!Number.isSafeInteger(pack.stockCopies) || pack.stockCopies < 1 || pack.stockCopies > 16 || pack.components.length !== 1)) return fail("INVALID_AMOUNT", "Stock must be one to sixteen complete purchases of one exact item");
    const selections = stock ? Array.from({ length: pack.stockCopies }, () => ({ item: item2, count: count3 })) : pack?.components ?? [{ item: item2, count: count3 }];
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
      const preview = { ...this.inventoryPort.createPreview(item2), ...stock ? { amount: count3 } : {} }, lotId = this.generateLotId(), escrowSlotKey = `esc_${stallId}_${lotId}`;
      const keys = selections.map((_, index2) => index2 ? `${escrowSlotKey}_c${index2 + 1}` : escrowSlotKey);
      let catalog;
      if (pack) {
        if (!this.inventoryPort.describeExactItem) return fail("ITEM_TYPE_UNSUPPORTED", "Exact native component identity is unavailable");
        try {
          if (stock && !this.inventoryPort.hasItem(sellerAccountId, (it) => it === item2, count3 * selections.length)) throw Error("Total selected stock changed");
          catalog = { version: 1, kind: stock ? "LOT" : "PACK", name: pack.name, components: (stock ? selections.slice(0, 1) : selections).map((selection) => {
            const native = this.inventoryPort.describeExactItem(selection.item);
            if (selection.count > native.count || !this.inventoryPort.hasItem(sellerAccountId, (it) => it === selection.item, selection.count)) throw Error("Selected component stock changed");
            return { quantity: selection.count, nativeMaxStack: native.nativeMaxStack, identity: native.identity, preview: { ...this.inventoryPort.createPreview(selection.item), amount: selection.count } };
          }), stock: stock ? keys.map((key2, index2) => ({ copyId: `${lotId}_stock${index2 + 1}`, escrowSlotKeys: [key2] })) : [{ copyId: lotId, escrowSlotKeys: keys }], offers: [] };
          validateListingCatalog(catalog, priceCoins);
          catalog = JSON.parse(JSON.stringify(catalog));
          if (utf8ByteLength2(JSON.stringify(catalog)) > 22e3) throw Error("Exact pack metadata exceeds the bounded listing record");
          const capacity = this.checkRecoveryCapacity(sellerAccountId, selections.length);
          if (capacity) return capacity;
        } catch (error) {
          return fail("INVALID_AMOUNT", String(error));
        }
        if (!stock) count3 = selections.reduce((sum, selection) => sum + selection.count, 0);
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "LIST",
          sellerAccountId,
          { stallId, lotId, escrowSlotKey, priceCoins, count: count3, ...catalog ? { ...stock ? { stockComponent: { quantity: catalog.components[0].quantity, identity: catalog.components[0].identity, keys }, initialStockCopies: selections.length, sourceSelection: this.inventoryPort.selectionEvidence?.(item2) } : { packComponents: catalog.components.map((component, index2) => ({ key: keys[index2], quantity: component.quantity, identity: component.identity })) }, componentIndex: 0 } : {} },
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
        for (const index2 of stored) {
          const recoveryId = this.generateRecoveryId();
          this.ledger.recoveries.set(recoveryId, { recoveryId, originStallId: stallId, ownerAccountId: sellerAccountId, opId: intent.opId, escrowSlotKey: keys[index2], itemPreview: catalog.components[stock ? 0 : index2].preview, count: selections[index2].count, reason: "PACK_LISTING_INCOMPLETE_REAL_STOCK", status: "PENDING", createdAt: Date.now() });
        }
      };
      for (const [index2, selection] of selections.entries()) {
        if (pack) {
          intent.details.componentIndex = index2;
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
            for (const key2 of reserved.slice(index2)) this.escrowPort.release(key2);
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
          this.escrowPort.deposit(keys[index2], removal.item);
          if (catalog) {
            const actual = this.inventoryPort.describeExactItem(removal.item);
            if (actual.identity !== catalog.components[stock ? 0 : index2].identity || actual.count !== selection.count) throw Error("Removed component identity or quantity differs from the confirmed pack");
          }
          stored.push(index2);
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
        count: count3,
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
        count: count3,
        escrowSlotKey,
        itemPreview: preview,
        firstListingMilestonePending: milestonePending,
        timestamp: intent.timestamp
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
  }
  delistLot(sellerAccountId, lotId, expectedRevision) {
    const custodyStall = this.ledger.lots.get(lotId)?.stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;
    const preliminary = this.ledger.lots.get(lotId);
    if (!preliminary) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
    if (preliminary.catalog) return this.locker.withLocks([`acc:${sellerAccountId}`, `stl:${preliminary.stallId}`, `lot:${lotId}`, ...preliminary.catalog.stock.flatMap((copy2) => copy2.escrowSlotKeys.map((key2) => `esc:${key2}`))], () => {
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
    const account2 = this.ledger.accounts.get(accountId);
    if (!account2) return null;
    const fields = validatedSalesFields(account2);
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
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    const evidence = this.saleNoticeSnapshots.get(snapshot);
    if (!evidence || evidence.accountId !== accountId) return fail("STALE_REVISION", "Sale notice snapshot is not an authenticated captured range");
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const account2 = this.ledger.accounts.get(accountId);
      if (!account2) return fail("ACCOUNT_NOT_FOUND", "Sale notice account missing");
      const fields = validatedSalesFields(account2);
      if (fields.salesAcknowledgedSequence !== evidence.acknowledgedSequence || snapshot.throughSequence > fields.salesCompletionSequence) {
        return fail("STALE_REVISION", "This sale notice was already superseded");
      }
      account2.salesAcknowledgedSequence = snapshot.throughSequence;
      account2.unreadSaleCount = fields.unreadSaleCount - snapshot.count;
      account2.unreadSaleGrossCoins = fields.unreadSaleGrossCoins - snapshot.grossCoins;
      account2.unreadSaleTaxCoins = fields.unreadSaleTaxCoins - snapshot.taxCoins;
      account2.unreadSaleNetCoins = fields.unreadSaleNetCoins - snapshot.netCoins;
      account2.unreadSaleRebateCoins = fields.unreadSaleRebateCoins - (snapshot.charterRebateCoins ?? 0);
      account2.revision++;
      account2.updatedAt = Date.now();
      try {
        validatedSalesFields(account2);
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
    const completedAt = this.financialClock(), carry = seller.marketTaxRemainder ?? 0;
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
    const keys = prelim.catalog?.stock.flatMap((copy2) => copy2.escrowSlotKeys) ?? [prelim.escrowSlotKey];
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
        const items2 = recovery.cargo.pieces.map((piece) => {
          if (this.escrowPort.owns?.(piece.escrowSlotKey, lot.stallId) !== true) throw Error("Stock belongs to another storage domain");
          const item2 = this.escrowPort.peek(piece.escrowSlotKey);
          if (!item2) throw Error("Stock is unavailable");
          return item2;
        });
        if (this.inventoryPort.canReceiveItems?.(buyerAccountId, items2) !== true) return fail("INSUFFICIENT_ITEM_SPACE", "Make room for the whole purchase before paying");
      } catch (error) {
        return fail("ESCROW_ERROR", String(error));
      }
      const capacity = this.checkRecoveryCapacity(buyerAccountId, 1);
      if (capacity) return capacity;
      const buyer = this.getOrCreateAccount(buyerAccountId, buyerAccountId), seller = this.getOrCreateAccount(lot.sellerAccountId, lot.sellerAccountId);
      if (buyer.coins < quote.priceCoins) return fail("INSUFFICIENT_FUNDS", `Purchase needs ${quote.priceCoins} coins; available balance is ${buyer.coins}`);
      if (totalWealth(seller) + quote.priceCoins > this.config.maxBalanceCoins || !Number.isSafeInteger(seller.lifetimeSalesCoins + quote.priceCoins)) return fail("BALANCE_OVERFLOW", "Seller earnings would exceed their balance limit");
      let intent;
      const count3 = quote.components.reduce((sum, component) => sum + component.quantity, 0);
      try {
        intent = this.createAndPersistIntent("BUY", buyerAccountId, { stallId: lot.stallId, lotId, sellerAccountId: lot.sellerAccountId, priceCoins: quote.priceCoins, count: count3, copies: quote.copies, restockedCopies: quote.stock.filter((copy2) => copy2.copyId.startsWith("restock_")).length, displayCount: catalog.kind === "PACK" || catalog.components.length > 1 ? quote.copies : count3, recoveryId: recovery.recoveryId, buyerDisplayName: buyer.displayName, sellerDisplayName: seller.displayName, itemDisplayName: catalog.name }, [buyerAccountId, lot.sellerAccountId]);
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
      return ok({ opId: intent.opId, stallId: lot.stallId, lotId, buyerAccountId, sellerAccountId: lot.sellerAccountId, priceCoins: quote.priceCoins, count: count3, copies: quote.copies, quarantined: false, deliveryPending: true, recoveryId: recovery.recoveryId, timestamp: intent.timestamp });
    });
  }
  isSaleCompleted(opId) {
    return this.ledger.operations.some((op) => op.opId === opId && op.type === "BUY" && op.details.saleCompleted === true);
  }
  buyLot(buyerAccountId, lotId, options) {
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
      const pending2 = cargo.pieces.filter((piece2) => piece2.phase === "PENDING"), piece = pending2[0];
      if (!piece) return fail("QUARANTINE_ERROR", "Remaining components require native investigation");
      try {
        const items2 = pending2.map((entry) => {
          const item2 = this.escrowPort.peek(entry.escrowSlotKey), actual = item2 && this.inventoryPort.describeExactItem?.(item2);
          if (!item2 || !actual || actual.identity !== cargo.components[entry.component].identity || actual.count !== entry.count - entry.delivered) throw Error("A recovery component changed or is unavailable");
          return item2;
        });
        if (this.inventoryPort.canReceiveItems?.(accountId, items2) !== true) return fail("INSUFFICIENT_ITEM_SPACE", "Make room for all remaining complete components before collecting");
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
  }
  reviewRecoveryIncident(adminId, recoveryId, action, reason, expectedSnapshot) {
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
      const target2 = this.getOrCreateAccount(targetAccountId, targetAccountId);
      if (totalWealth(target2) + amount > this.config.maxBalanceCoins) {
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
      target2.coins += amount;
      target2.revision++;
      target2.updatedAt = Date.now();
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
        newBalanceCoins: target2.coins,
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
      const target2 = this.ledger.accounts.get(targetAccountId);
      if (!target2) return fail("ACCOUNT_NOT_FOUND", `Account '${targetAccountId}' not found`);
      if (totalWealth(target2) < amount) {
        return fail("INSUFFICIENT_FUNDS", `Target account has ${target2.coins} coins; requires ${amount}`);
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
      const fromAvailable = Math.min(target2.coins, amount);
      target2.coins -= fromAvailable;
      target2.pendingCoins -= amount - fromAvailable;
      target2.revision++;
      target2.updatedAt = Date.now();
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
        newBalanceCoins: target2.coins,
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

// source/server-addons/economy/src/core/player_services.ts
var REGISTRY = "bank:column_registry";
var BINDINGS = "bank:column_bindings";
var PlayerServices = class {
  constructor(gateway, witness) {
    this.gateway = gateway;
    this.witness = witness;
  }
  registryPort(draft) {
    return {
      get: (key2) => draft ? draft.data(key2) : this.gateway.read(key2),
      set: (key2, value) => {
        if (!draft || !value || typeof value !== "object") throw Error("Registry publication requires an object in the existing financial transaction");
        draft.state(key2, value);
      },
      remove: (key2) => {
        if (!draft) throw Error("Registry retirement requires the existing financial transaction");
        draft.removeEmpty(key2);
      }
    };
  }
  registry(draft) {
    const registry = readRegistryRecord(this.registryPort(draft), REGISTRY);
    if (registry) validateColumnRegistry(registry);
    return registry;
  }
  bindings(draft) {
    const rows = draft?.data(BINDINGS)?.rows ?? (!draft ? this.gateway.read(BINDINGS)?.rows : void 0) ?? [];
    if (!Array.isArray(rows) || rows.length > MAX_COLUMNS) throw Error("Invalid storage ownership registry");
    const registry = this.registry(draft);
    if (registry && rows.length > columnCapacity(registry)) throw Error("Storage ownership exceeds registered capacity");
    const owners = /* @__PURE__ */ new Set(), columns = /* @__PURE__ */ new Set();
    for (const row of rows) {
      if (!row || typeof row.accountId !== "string" || !row.accountId || typeof row.columnId !== "string" || !row.columnId || typeof row.stallId !== "string" || !row.stallId || ![0, 5, 10, 20].includes(row.marketTier) || ![0, 1, 5].includes(row.requestTier) || !Number.isSafeInteger(row.revision) || row.revision < 1 || owners.has(row.accountId) || columns.has(row.columnId)) throw Error("Invalid or duplicate storage ownership");
      if (row.marketTier) {
        const stall = (draft?.stalls ?? this.gateway.engine.getLedger().stalls).get(row.stallId);
        if (stall && (stall.ownerAccountId !== row.accountId || stall.columnId !== row.columnId || ![5, 10, 20].includes(stall.tier ?? 0))) throw Error("Market ownership does not match the storage binding");
        if (stall) row.marketTier = stall.tier;
      }
      owners.add(row.accountId);
      columns.add(row.columnId);
    }
    return rows;
  }
  binding(accountId) {
    return this.bindings().find((row) => row.accountId === accountId);
  }
  ownership() {
    return this.bindings().map((row) => ({ columnId: row.columnId, accountId: row.accountId }));
  }
  column(accountId) {
    const binding = this.binding(accountId), registry = this.registry();
    const column = registry?.columns.find((c) => c.columnId === binding?.columnId);
    if (!column) throw Error("Enable a service at a teller to receive registered storage");
    return column;
  }
  register(registry, operatorId, sequence, now2) {
    validateColumnRegistry(registry);
    if (registry.phase !== "READY") throw Error("All declared storage columns must be ready before registration");
    if (!this.witness) throw Error("Native storage verification unavailable");
    const old = this.registry(), oldSignature = JSON.stringify(old);
    const prefix = !!old && old.bankId === registry.bankId && old.dimension === registry.dimension && columnCapacity(registry) >= columnCapacity(old) && old.columns.every((column, index2) => JSON.stringify(column) === JSON.stringify(registry.columns[index2]));
    if (old && (!prefix || registry.columns.length < old.columns.length)) throw Error("Registered storage can only be extended without moving or replacing its original columns");
    const oldUnits = new Set(old?.columns.flatMap((column) => column.units.map((unit) => unit.unitId)) ?? []);
    for (const column of registry.columns) for (const unit of column.units) validateNativeWitness(unit, this.witness.queryUnitWitness(registry.dimension, unit), { requireEmpty: !oldUnits.has(unit.unitId) });
    this.gateway.transact({ issuer: `columns_register:${operatorId}`, sequence, body: { bankId: registry.bankId, revision: registry.revision, checksum: computeChecksum3(JSON.stringify(registry)) }, now: now2 }, (draft) => {
      if (JSON.stringify(this.registry(draft)) !== oldSignature) throw Error("Registered storage changed before publication");
      this.bindings(draft);
      writeRegistryRecord(this.registryPort(draft), REGISTRY, registry);
      return { registered: true };
    });
  }
  enable(accountId, service, sequence, now2, market) {
    const registry = this.registry();
    if (!registry) throw Error("An operator must register upstairs storage before services can be enabled");
    return this.gateway.transact({ issuer: `services:${accountId}`, sequence, body: { service, stallId: market?.stallId ?? null }, now: now2 }, (draft) => {
      const account2 = draft.account(accountId);
      if (!account2.bankCardActivated) throw Error("Activate your server card at a teller first");
      const rows = this.bindings(draft);
      let binding = rows.find((row) => row.accountId === accountId);
      const column = registry.columns.find((c) => binding ? c.columnId === binding.columnId : !rows.some((r) => r.columnId === c.columnId) && (!market || c.stallId === market.stallId));
      if (!column) throw Error("No unassigned registered storage column is available");
      if (!this.witness) throw Error("Native storage verification unavailable");
      for (const unit of column.units) validateNativeWitness(unit, this.witness.queryUnitWitness(registry.dimension, unit), { requireEmpty: !binding });
      if (!binding) {
        binding = { accountId, columnId: column.columnId, stallId: column.stallId, marketTier: 0, requestTier: 0, revision: 1 };
        rows.push(binding);
      }
      if (service === "MARKET" && draft.stalls.get(column.stallId)?.status === "DRAINING") throw Error("Collect remaining market recovery and buffer stock before reopening your stall");
      if (service === "MARKET" && !draft.stalls.has(column.stallId)) {
        if (!market || market.stallId !== column.stallId) throw Error("Choose your assigned market stall");
        if (draft.stalls.has(market.stallId) || [...draft.stalls.values()].some((s) => s.ownerAccountId === accountId)) throw Error("Market stall already assigned");
        if (!binding.marketTier) {
          draft.debit(accountId, 10);
          draft.routeFee(10, "stallOpening", now2);
          binding.marketTier = 5;
        }
        const stall = {
          stallId: column.stallId,
          ownerAccountId: accountId,
          displayName: market.displayName.slice(0, 48),
          location: market.location,
          status: "ACTIVE",
          tier: binding.marketTier,
          columnId: column.columnId,
          revision: 1,
          lotIds: [],
          createdAt: now2,
          updatedAt: now2
        };
        draft.stalls.set(stall.stallId, stall);
      }
      if (service === "REQUESTS") binding.requestTier = binding.requestTier || 1;
      binding.revision++;
      draft.state(BINDINGS, { rows });
      return binding;
    });
  }
  upgradeRequests(accountId, sequence, revision, now2) {
    return this.gateway.transact({ issuer: `request_upgrade:${accountId}`, sequence, body: { revision }, now: now2 }, (draft) => {
      const rows = this.bindings(draft), binding = rows.find((row) => row.accountId === accountId);
      if (!binding?.requestTier) throw Error("Enable Special Requests at a teller first");
      if (binding.revision !== revision || binding.requestTier !== 1) throw Error("Request capacity changed; refresh the teller menu");
      draft.debit(accountId, 10);
      draft.routeFee(10, "requestUpgrade", now2);
      binding.requestTier = 5;
      binding.revision++;
      draft.state(BINDINGS, { rows });
      return binding;
    });
  }
};

// source/server-addons/economy/src/core/special_requests_engine.ts
var INDEX2 = "requests:index";
function validateRequestItem(item2) {
  if (!item2 || !/^minecraft:[a-z0-9_]+$/.test(item2.typeId) || !Number.isSafeInteger(item2.count) || item2.count < 1 || item2.count > 3456) throw Error("Select a valid Minecraft item and whole quantity fitting the request chest");
  if (item2.maxDamage !== void 0 && (!Number.isSafeInteger(item2.maxDamage) || item2.maxDamage < 0)) throw Error("Invalid durability requirement");
  if (item2.enchantments && (Object.keys(item2.enchantments).length > 20 || Object.entries(item2.enchantments).some(([id2, n]) => !/^\w+$/.test(id2) || !Number.isSafeInteger(n) || n < 1 || n > 255))) throw Error("Invalid enchantment requirements");
}
function validateSpecialRequest(job) {
  if (!job || typeof job.id !== "string" || !job.id || typeof job.poster !== "string" || !job.poster || !Number.isSafeInteger(job.revision) || job.revision < 1 || !Number.isSafeInteger(job.createdAt) || job.createdAt < 0 || !Number.isSafeInteger(job.expiresAt) || job.expiresAt !== job.createdAt + 2592e5 || !["OPEN", "DELIVERY_INTENT", "COMPLETE", "COLLECTION_INTENT", "COLLECTED", "CANCELLED", "EXPIRED", "HELD"].includes(job.status) || !["FUNDED", "PAID", "REFUNDED"].includes(job.rewardState)) throw Error("Corrupt Special Request");
  if (job.status === "HELD" && (job.heldPhase !== "DELIVERY" && job.heldPhase !== "COLLECTION" || job.rewardState !== (job.heldPhase === "DELIVERY" ? "FUNDED" : "PAID"))) throw Error("Invalid held request phase");
  if (["DELIVERY_INTENT", "COLLECTION_INTENT", "COMPLETE", "COLLECTED", "HELD"].includes(job.status) && (typeof job.fulfiller !== "string" || !job.fulfiller || job.fulfiller === job.poster || typeof job.manifest !== "string" || !job.manifest || job.manifest.length > 12e3)) throw Error("Missing request custody identity");
  checkedCoins(job.reward, "request reward");
  if (!job.reward) throw Error("Empty request reward");
  validateRequestItem(job.item);
  if (["OPEN", "DELIVERY_INTENT"].includes(job.status) && job.rewardState !== "FUNDED") throw Error("Unfunded request state");
  if (["COMPLETE", "COLLECTION_INTENT", "COLLECTED"].includes(job.status) && job.rewardState !== "PAID") throw Error("Unpaid completed request");
  if (["CANCELLED", "EXPIRED"].includes(job.status) && job.rewardState !== "REFUNDED") throw Error("Unrefunded terminal request");
  return job;
}
var SpecialRequests = class {
  constructor(gateway, services, custody, reportExpiryError) {
    this.gateway = gateway;
    this.services = services;
    this.custody = custody;
    this.reportExpiryError = reportExpiryError;
  }
  lastExpiryAttempt;
  all() {
    const ids = this.gateway.read(INDEX2)?.ids ?? [];
    if (!Array.isArray(ids) || ids.length > 1e3 || new Set(ids).size !== ids.length) throw Error("Invalid request index");
    const jobs = ids.map((id2) => {
      if (typeof id2 !== "string" || !id2.startsWith("request:")) throw Error("Invalid request record identity");
      const job = validateSpecialRequest(this.gateway.read(id2));
      if (job.id !== id2) throw Error("Request index and record identity disagree");
      return job;
    });
    if (checkedCoinSum(jobs.filter((j) => j.rewardState === "FUNDED").map((j) => j.reward), "request liabilities") !== this.gateway.engine.getLedger().monetary.jobHeldCoins) throw Error("Request liabilities do not reconcile with the ledger");
    return jobs;
  }
  get(id2) {
    const job = this.all().find((j) => j.id === id2);
    if (!job) throw Error("Request unavailable or mismatched identity");
    return job;
  }
  heldRewards(accountId) {
    return checkedCoinSum(this.all().filter((j) => j.poster === accountId && j.rewardState === "FUNDED").map((j) => j.reward), "held request rewards");
  }
  post(poster, item2, reward, sequence, now2) {
    validateRequestItem(item2);
    checkedCoins(reward, "reward");
    if (!reward) throw Error("Reward must be at least one coin");
    const id2 = `request:${poster}:${sequence}`;
    return this.gateway.transact({ issuer: `requests_post:${poster}`, sequence, body: { item: item2, reward }, now: now2 }, (draft) => {
      const binding = this.services.binding(poster);
      if (!binding?.requestTier) throw Error("Enable Special Requests at a teller first");
      let jobs = this.all();
      if (jobs.length >= 200) {
        const eligible = jobs.filter((j) => ["COLLECTED", "CANCELLED", "EXPIRED"].includes(j.status) && j.rewardState !== "FUNDED" && !draft.hold(`refund:${j.id}`)?.coins);
        const retired = eligible.slice(0, Math.max(0, jobs.length - 100));
        const ids = new Set(retired.map((j) => j.id));
        for (const job2 of retired) {
          draft.removeEmpty(job2.id);
          draft.removeEmpty(`service:cursor:request_transfer:${job2.id}`);
        }
        const archive = draft.data("requests:archive") ?? { count: 0, recent: [] };
        draft.state("requests:archive", { count: archive.count + retired.length, recent: [...archive.recent, ...retired.map((j) => j.id)].slice(-20) });
        jobs = jobs.filter((j) => !ids.has(j.id));
      }
      const open = jobs.filter((j) => ["OPEN", "DELIVERY_INTENT"].includes(j.status) || j.status === "HELD" && j.rewardState === "FUNDED");
      if (open.length >= 50 || open.filter((j) => j.poster === poster).length >= binding.requestTier) throw Error("Open request limit reached");
      if (jobs.length >= 1e3) throw Error("Request capacity is occupied by unresolved deliveries; collect or resolve them before posting");
      draft.debit(poster, reward);
      draft.monetary.jobHeldCoins = checkedCoinSum([draft.monetary.jobHeldCoins, reward], "request funding");
      const job = { id: id2, poster, item: item2, reward, createdAt: now2, expiresAt: now2 + 2592e5, revision: 1, status: "OPEN", rewardState: "FUNDED" };
      draft.state(id2, job);
      draft.state(INDEX2, { ids: [...jobs.map((j) => j.id), id2] });
      return job;
    });
  }
  cancel(poster, id2, sequence, revision, now2, expired = false) {
    this.gateway.transact({ issuer: `requests_cancel:${poster}`, sequence, body: { id: id2, revision, expired }, now: now2 }, (draft) => {
      const job = validateSpecialRequest(draft.data(id2));
      if (job.poster !== poster || job.revision !== revision || job.status !== "OPEN" || expired && now2 < job.expiresAt) throw Error("Request changed or cannot be refunded");
      const account2 = draft.account(poster);
      const fits = checkedCoinSum([account2.coins, account2.pendingCoins, job.reward], "refund balance") <= this.gateway.engine.getConfig().maxBalanceCoins;
      if (fits) account2.coins += job.reward;
      else draft.put(`refund:${job.id}`, "PROTECTED_REFUND", job.reward, { kind: "REQUEST_REFUND", requestId: job.id }, poster);
      draft.monetary.jobHeldCoins -= job.reward;
      job.status = expired ? "EXPIRED" : "CANCELLED";
      job.rewardState = "REFUNDED";
      job.revision++;
      draft.state(id2, job);
      return { refunded: job.reward };
    });
  }
  fulfill(fulfiller, id2, revision, now2) {
    const job = this.get(id2);
    if (job.poster === fulfiller || job.status !== "OPEN" || job.revision !== revision || now2 >= job.expiresAt) throw Error("Request changed, expired, or belongs to you");
    const recipient = this.gateway.engine.getAccount(fulfiller);
    if (!recipient || checkedCoinSum([recipient.coins, recipient.pendingCoins, job.reward], "pending earnings") > this.gateway.engine.getConfig().maxBalanceCoins) throw Error("Free bank balance capacity before fulfilling this request");
    const plan = this.custody.prepareFulfillment(job, fulfiller);
    this.transfer(job, fulfiller, plan, "DELIVERY", now2);
  }
  collect(poster, id2, revision, now2) {
    const job = this.get(id2);
    if (job.poster !== poster || job.revision !== revision || job.status !== "COMPLETE") throw Error("Delivery changed or cannot be collected");
    this.transfer(job, poster, this.custody.prepareCollection(job), "COLLECTION", now2);
  }
  transfer(job, actor, plan, phase, now2) {
    if (typeof plan.manifest !== "string" || !plan.manifest || plan.manifest.length > 12e3) throw Error("Native custody evidence unavailable or exceeds capacity");
    const issuer = `request_transfer:${job.id}`, seq = this.gateway.nextSequence(issuer), originalStatus = job.status;
    this.gateway.transact({ issuer, sequence: seq, body: { phase, revision: job.revision, actor }, now: now2 }, (draft) => {
      const current2 = validateSpecialRequest(draft.data(job.id));
      if (current2.revision !== job.revision || current2.status !== originalStatus) throw Error("Request changed before custody");
      draft.account(actor);
      current2.status = phase === "DELIVERY" ? "DELIVERY_INTENT" : "COLLECTION_INTENT";
      current2.manifest = plan.manifest;
      current2.heldPhase = phase;
      current2.fulfiller = phase === "DELIVERY" ? actor : current2.fulfiller;
      current2.revision++;
      draft.state(job.id, current2);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = plan.execute();
    } catch {
    }
    const settled = this.gateway.transact({ issuer, sequence: seq + 1, body: { phase, outcome, actor }, now: now2 }, (draft) => {
      const current2 = validateSpecialRequest(draft.data(job.id));
      if (current2.manifest !== plan.manifest || current2.status !== (phase === "DELIVERY" ? "DELIVERY_INTENT" : "COLLECTION_INTENT")) throw Error("Custody intent changed");
      if (outcome === "NO_EFFECT") current2.status = originalStatus;
      else if (outcome === "AMBIGUOUS") current2.status = "HELD";
      else if (phase === "DELIVERY") {
        const account2 = draft.account(actor);
        if (checkedCoinSum([account2.coins, account2.pendingCoins, current2.reward], "pending reward") > this.gateway.engine.getConfig().maxBalanceCoins) {
          current2.status = "HELD";
        } else {
          account2.pendingCoins += current2.reward;
          draft.monetary.jobHeldCoins -= current2.reward;
          current2.rewardState = "PAID";
          current2.status = "COMPLETE";
        }
      } else current2.status = "COLLECTED";
      current2.revision++;
      draft.state(job.id, current2);
      return { status: current2.status };
    });
    if (settled.status === "HELD") throw Error("Custody is held for operator review; do not retry");
    if (outcome !== "COMPLETE") throw Error(outcome === "NO_EFFECT" ? "Nothing transferred; capacity or item state changed" : "Custody is held for operator review; do not retry");
  }
  expire(now2) {
    const expired = this.all().filter((job) => job.status === "OPEN" && now2 >= job.expiresAt);
    const start = expired.findIndex((job) => job.id === this.lastExpiryAttempt) + 1;
    for (let offset = 0; offset < Math.min(4, expired.length); offset++) {
      const job = expired[(start + offset) % expired.length];
      this.lastExpiryAttempt = job.id;
      try {
        this.cancel(job.poster, job.id, this.gateway.nextSequence(`requests_cancel:${job.poster}`), job.revision, now2, true);
      } catch (error) {
        if (!this.gateway.ready) throw error;
        this.reportExpiryError?.(job.id, error);
      }
    }
  }
};

// source/server-addons/economy/src/runtime/request_custody.ts
import { world as world14, ItemStack as ItemStack6 } from "@minecraft/server";
var fingerprint = (item2) => item2 ? itemFingerprint(item2) : void 0;
function playerInventory(account2) {
  const players = world14.getAllPlayers().filter((p) => p.getDynamicProperty("bedrock_econ:account_id") === account2);
  if (players.length !== 1 || world14.getDynamicProperty(`bedrock_econ:account_binding:${account2}`) !== players[0].id || world14.getDynamicProperty(`bedrock_econ:player_binding:${players[0].id}`) !== account2) throw Error("Authenticated player inventory is unavailable");
  const inventory3 = players[0].getComponent("minecraft:inventory")?.container;
  if (!players[0].isValid || !inventory3) throw Error("Player inventory is unavailable");
  return inventory3;
}
function matches(item2, spec) {
  if (item2.typeId !== spec.typeId) return false;
  if (spec.maxDamage === void 0 && !spec.enchantments) {
    const ordinary = new ItemStack6(spec.typeId, 1);
    return item2.maxAmount > 1 && item2.isStackableWith(ordinary);
  }
  if (spec.maxDamage !== void 0) {
    const component = item2.getComponent("minecraft:durability");
    if (!component || component.damage > spec.maxDamage) return false;
  }
  if (spec.enchantments) {
    const component = item2.getComponent("minecraft:enchantable");
    if (!component) return false;
    const actual = Object.fromEntries(component.getEnchantments().map((e) => [e.type.id.replace(/^minecraft:/, ""), e.level]));
    if (JSON.stringify(Object.entries(actual).sort()) !== JSON.stringify(Object.entries(spec.enchantments).sort())) return false;
  }
  return true;
}
function manifestOf(job) {
  if (!job.manifest) throw Error("Delivery custody manifest is unavailable");
  const manifest = JSON.parse(job.manifest);
  if (manifest.version !== 1 || manifest.requestId !== job.id || !Array.isArray(manifest.storage) || !manifest.storage.length || manifest.storage.length > 54 || new Set(manifest.storage.map((s) => s.slot)).size !== manifest.storage.length || manifest.storage.some((s) => !Number.isSafeInteger(s.slot) || s.slot < 0 || s.slot >= 54 || typeof s.fingerprint !== "string" || !s.fingerprint)) throw Error("Invalid delivery custody manifest");
  return manifest;
}
var NativeRequestCustody = class {
  constructor(services, requests, inventory3 = playerInventory, storage = (account2) => {
    const registry = services.registry(), unit = services.column(account2).units.find((u) => u.role === "job");
    if (!registry || !unit) throw Error("Your assigned request chest is unavailable");
    return registeredColumnContainer(registry.dimension, unit);
  }) {
    this.services = services;
    this.requests = requests;
    this.inventory = inventory3;
    this.storage = storage;
  }
  prepareFulfillment(job, fulfiller) {
    const source = this.inventory(fulfiller), destination = this.storage(job.poster);
    const reserved = /* @__PURE__ */ new Set();
    for (const other of this.requests()) if (other.poster === job.poster && other.id !== job.id && ["DELIVERY_INTENT", "COMPLETE", "COLLECTION_INTENT", "HELD"].includes(other.status)) for (const slot of manifestOf(other).storage) reserved.add(slot.slot);
    let remaining = job.item.count;
    const pieces = [];
    for (let slot = 0; slot < source.size && remaining; slot++) {
      const item2 = source.getItem(slot);
      if (!item2 || !matches(item2, job.item)) continue;
      const count3 = Math.min(remaining, item2.amount);
      pieces.push({ slot, item: item2, count: count3 });
      remaining -= count3;
    }
    if (remaining) throw Error(`Deliver all ${job.item.count} matching items at once; your inventory is short by ${remaining}`);
    const moves = this.allocate(pieces, destination, reserved, false);
    return this.plan(job, "DELIVERY", source, destination, moves);
  }
  prepareCollection(job) {
    const manifest = manifestOf(job), source = this.storage(job.poster), destination = this.inventory(job.poster);
    const pieces = manifest.storage.map((entry) => {
      const item2 = source.getItem(entry.slot);
      if (!item2 || fingerprint(item2) !== entry.fingerprint) throw Error("Stored delivery changed; operator inspection is required");
      return { slot: entry.slot, item: item2, count: item2.amount };
    });
    return this.plan(job, "COLLECTION", source, destination, this.allocate(pieces, destination, /* @__PURE__ */ new Set(), true), manifest.storage);
  }
  allocate(pieces, destination, reserved, mergeExisting) {
    const virtual = /* @__PURE__ */ new Map(), moves = [];
    for (let i = 0; i < destination.size; i++) {
      const item2 = destination.getItem(i);
      if (!reserved.has(i) && (mergeExisting || !item2)) virtual.set(i, item2);
    }
    for (const piece of pieces) {
      let remaining = piece.count;
      for (const [slot, item2] of virtual) {
        if (!remaining) break;
        if (item2 && !item2.isStackableWith(piece.item)) continue;
        const count3 = Math.min(remaining, piece.item.maxAmount - (item2?.amount ?? 0));
        if (count3 <= 0) continue;
        moves.push({ ...piece, to: slot, count: count3 });
        remaining -= count3;
        const after = (item2 ?? piece.item).clone();
        after.amount = (item2?.amount ?? 0) + count3;
        virtual.set(slot, after);
      }
      if (remaining) throw Error(mergeExisting ? "Make room for the entire delivery before collecting. Nothing was moved." : "The poster\u2019s request chest is full. Ask them to collect completed deliveries. Nothing was taken.");
    }
    return moves;
  }
  plan(job, phase, source, destination, pieces, stored) {
    const sources = /* @__PURE__ */ new Map(), targets = /* @__PURE__ */ new Map(), virtualSources = /* @__PURE__ */ new Map(), virtualTargets = /* @__PURE__ */ new Map();
    const prepared = pieces.map((p) => {
      if (!sources.has(p.slot)) {
        const item2 = source.getItem(p.slot);
        if (fingerprint(item2) !== fingerprint(p.item)) throw Error("Source item changed during preparation");
        sources.set(p.slot, fingerprint(item2));
        virtualSources.set(p.slot, item2);
      }
      if (!targets.has(p.to)) targets.set(p.to, fingerprint(destination.getItem(p.to)));
      const before = virtualSources.get(p.slot);
      if (!before || before.amount < p.count) throw Error("Source quantity changed during preparation");
      const existing = virtualTargets.get(p.to) ?? destination.getItem(p.to);
      const delivered = (existing ?? before).clone();
      delivered.amount = (existing?.amount ?? 0) + p.count;
      const remainder = before.amount === p.count ? void 0 : before.clone();
      if (remainder) remainder.amount = before.amount - p.count;
      virtualSources.set(p.slot, remainder);
      virtualTargets.set(p.to, delivered);
      return { ...p, delivered, remainder };
    });
    const manifest = { version: 1, requestId: job.id, phase, storage: stored ?? [...virtualTargets].map(([slot, item2]) => ({ slot, fingerprint: itemFingerprint(item2) })), moves: prepared.map((p) => ({ from: p.slot, to: p.to, count: p.count })) };
    return { manifest: JSON.stringify(manifest), execute: () => {
      for (const [slot, before] of sources) if (fingerprint(source.getItem(slot)) !== before) return "NO_EFFECT";
      for (const [slot, before] of targets) if (fingerprint(destination.getItem(slot)) !== before) return "NO_EFFECT";
      for (const p of prepared) {
        source.setItem(p.slot, p.remainder);
        destination.setItem(p.to, p.delivered);
        if (fingerprint(source.getItem(p.slot)) !== fingerprint(p.remainder) || fingerprint(destination.getItem(p.to)) !== fingerprint(p.delivered)) return "AMBIGUOUS";
      }
      return "COMPLETE";
    } };
  }
};

// source/server-addons/economy/src/runtime/civic_zones.ts
import { world as world15, system as system11, ScriptEventSource as ScriptEventSource2 } from "@minecraft/server";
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
  const raw = world15.getDynamicProperty(CIVIC_KEY);
  return raw === void 0 ? [] : validateCivicZones(JSON.parse(String(raw)));
}
var PENDING_KEY = CIVIC_KEY + "_pending";
function civicFixture(block) {
  for (const zone of civicZones()) if (contains(zone, block.dimension.id, block.location)) {
    const f = zone.fixtures.find((f2) => f2.x === block.location.x && f2.y === block.location.y && f2.z === block.location.z && f2.typeId === block.typeId);
    if (f) return f.service;
  }
  return void 0;
}

// source/server-addons/economy/src/runtime/bank_presentation.ts
import { BlockPermutation as BlockPermutation5, world as world16 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/bank_screens_layout.ts
var BANK_SCREENS = [
  {
    "id": "market",
    "typeId": "economy:market_board",
    "x": 3,
    "y": 3,
    "z": 16,
    "width": 10,
    "height": 5,
    "direction": "east"
  },
  {
    "id": "wealth",
    "typeId": "economy:wealth_board",
    "x": 31,
    "y": 3,
    "z": 16,
    "width": 10,
    "height": 5,
    "direction": "west"
  },
  {
    "id": "requests",
    "typeId": "economy:job_board",
    "x": 3,
    "y": 3,
    "z": 15,
    "width": 6,
    "height": 2,
    "direction": "south"
  }
];
var BANK_FACADE_CLEANUP = [
  {
    "x": 5,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 11,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 14,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 17,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 20,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 23,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 29,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 3,
    "z": 28,
    "expected": "minecraft:wall_sign",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 1,
    "z": 28,
    "expected": "minecraft:wooden_button",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 1,
    "z": 26,
    "expected": "minecraft:redstone_torch",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 2,
    "z": 27,
    "expected": "minecraft:heavy_weighted_pressure_plate",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 2,
    "z": 26,
    "expected": "minecraft:dropper",
    "replacement": "minecraft:quartz_block"
  },
  {
    "x": 12,
    "y": 1,
    "z": 27,
    "expected": "minecraft:dropper",
    "replacement": "minecraft:quartz_block"
  },
  {
    "x": 22,
    "y": 3,
    "z": 28,
    "expected": "minecraft:wall_sign",
    "replacement": "minecraft:air"
  },
  {
    "x": 22,
    "y": 1,
    "z": 28,
    "expected": "minecraft:wooden_button",
    "replacement": "minecraft:air"
  },
  {
    "x": 22,
    "y": 1,
    "z": 26,
    "expected": "minecraft:redstone_torch",
    "replacement": "minecraft:air"
  },
  {
    "x": 22,
    "y": 2,
    "z": 27,
    "expected": "minecraft:heavy_weighted_pressure_plate",
    "replacement": "minecraft:air"
  },
  {
    "x": 22,
    "y": 2,
    "z": 26,
    "expected": "minecraft:dropper",
    "replacement": "minecraft:quartz_block"
  },
  {
    "x": 22,
    "y": 1,
    "z": 27,
    "expected": "minecraft:dropper",
    "replacement": "minecraft:quartz_block"
  }
];

// source/server-addons/economy/src/runtime/bank_presentation.ts
var BEFORE_SCREENS = "66b94034a582b124c6fd75f362f86b37d46251872d95e892b387a78b9edb44e2";
var BEFORE_FACADE = "f422ba031a0e3ea617972f274add22061f24fbe19eb15af20da8fd71f5466253";
function cleanFacade(state, newHash, dimension) {
  if (newHash !== BANK_LAYOUT.structureHash) throw Error("Exterior target does not match active template");
  if (world16.getDynamicProperty("bedrock_econ:commissioned") === true && world16.getDynamicProperty("bedrock_econ:maintenance_mode") !== true) throw Error("Enable maintenance before exterior cleanup");
  const changes = BANK_FACADE_CLEANUP.map((cell) => {
    const block = dimension.getBlock({ x: state.origin.x + cell.x, y: state.origin.y + cell.y, z: state.origin.z + cell.z });
    if (!block || block.typeId !== cell.expected) throw Error(`Exterior fixture changed at ${cell.x},${cell.y},${cell.z}; no blocks changed`);
    const inventory3 = block.getComponent("minecraft:inventory")?.container;
    if (inventory3 && inventory3.emptySlotsCount !== inventory3.size) throw Error("Exterior ATM contains items; remove them before cleanup");
    return { block, before: block.permutation, after: BlockPermutation5.resolve(cell.replacement) };
  });
  const done = [];
  try {
    for (const change of changes) {
      done.push(change);
      change.block.setPermutation(change.after);
    }
    const next = { ...state, structureHash: newHash };
    world16.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(next));
    if (world16.getDynamicProperty("bedrock_econ:bank_state") !== JSON.stringify(next)) throw Error("Exterior template binding failed");
    return next;
  } catch (error) {
    for (const change of done.reverse()) try {
      change.block.setPermutation(change.before);
    } catch {
    }
    world16.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(state));
    throw error;
  }
}
function installScreens(state, newHash, dimension) {
  if (world16.getDynamicProperty("bedrock_econ:maintenance_mode") !== true) throw Error("Enable maintenance before installing wall screens");
  if (newHash !== BANK_LAYOUT.structureHash) throw Error("Screen target does not match active layout");
  const writes = [];
  for (const screen of BANK_SCREENS) for (let row = 0; row < screen.height; row++) for (let col = 0; col < screen.width; col++) {
    const x = screen.x + (screen.id === "requests" ? col : 0), y = screen.y + row, z = screen.z + (screen.id === "requests" ? 0 : col);
    const block = dimension.getBlock({ x: state.origin.x + x, y: state.origin.y + y, z: state.origin.z + z });
    const backing = dimension.getBlock({ x: state.origin.x + x + (screen.direction === "east" ? -1 : screen.direction === "west" ? 1 : 0), y: state.origin.y + y, z: state.origin.z + z + (screen.direction === "south" ? -1 : 0) });
    const legacy = screen.id === "requests" && x === 4 && y === 3;
    if (!block || !block.isAir && !(legacy && block.typeId === screen.typeId) || backing?.typeId !== "minecraft:quartz_block") throw Error(`Wall screen cell or backing changed at ${x},${y},${z}; no blocks changed`);
    const edge = (col === 0 ? 1 : 0) | (col === screen.width - 1 ? 2 : 0) | (row === 0 ? 4 : 0) | (row === screen.height - 1 ? 8 : 0);
    writes.push({ block, before: block.permutation, after: BlockPermutation5.resolve(screen.typeId, { "minecraft:cardinal_direction": screen.direction, "economy:screen_edge": edge }) });
  }
  for (const [x, y, z, type] of [[3, 2, 22, "economy:market_board"], [31, 2, 22, "economy:wealth_board"]]) {
    const block = dimension.getBlock({ x: state.origin.x + x, y: state.origin.y + y, z: state.origin.z + z });
    if (block?.typeId !== type) throw Error("Previous wall panel changed; no blocks changed");
    writes.push({ block, before: block.permutation, after: BlockPermutation5.resolve("minecraft:air") });
  }
  const done = [];
  try {
    for (const item2 of writes) {
      done.push(item2);
      item2.block.setPermutation(item2.after);
    }
    const next = { ...state, structureHash: newHash };
    world16.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(next));
    if (world16.getDynamicProperty("bedrock_econ:bank_state") !== JSON.stringify(next)) throw Error("Screen presentation binding save failed");
    return next;
  } catch (error) {
    for (const item2 of done.reverse()) try {
      item2.block.setPermutation(item2.before);
    } catch {
    }
    world16.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(state));
    throw error;
  }
}
var PREVIOUS_BANK_PRESENTATION = "88451233f56a096bce01d45979815906c7f0a95dc6c4d6fb87dc68a22054f982";
function updateBankPresentation(state, newHash, dimension) {
  if (state.structureHash === newHash) return state;
  if (state.structureHash === BEFORE_FACADE) return cleanFacade(state, newHash, dimension);
  if (state.structureHash === BEFORE_SCREENS) return installScreens(state, newHash, dimension);
  if (state.structureHash !== PREVIOUS_BANK_PRESENTATION) throw Error("Unsupported bank presentation; no blocks changed");
  if (world16.getDynamicProperty("bedrock_econ:maintenance_mode") !== true) throw Error("Enable maintenance before updating bank presentation");
  const block = (x, y, z) => {
    const b = dimension.getBlock({ x: state.origin.x + x, y: state.origin.y + y, z: state.origin.z + z });
    if (!b) throw Error("Bank presentation chunk is unloaded");
    return b;
  };
  const pending2 = [];
  const matches2 = (b, center, dx) => b.typeId === (center ? "minecraft:birch_stairs" : "minecraft:wall_sign") && b.permutation.getState(center ? "weirdo_direction" : "facing_direction") === (center ? 2 : dx < 0 ? 4 : 5);
  for (const x of [11, 15, 19, 23, 27]) {
    for (const z of [11, 12]) {
      if (z === 11 && block(x, 1, z).typeId !== "minecraft:birch_stairs") throw Error("Staff chair changed");
      if (z === 12 && (!block(x, 1, z).isAir || !block(x, 2, z).isAir || block(x, 0, z).typeId !== "minecraft:quartz_block")) throw Error("Teller floor or clearance changed");
    }
    for (const dx of [-1, 0, 1]) {
      const to = block(x + dx, 1, 17);
      if (x === 15 || x === 23) {
        if (!matches2(to, dx === 0, dx)) throw Error("Aligned customer chair changed");
        continue;
      }
      const from = block(x + dx, 1, 16);
      if (matches2(from, dx === 0, dx) && to.isAir) pending2.push({ from, to, permutation: from.permutation });
      else if (!(from.isAir && matches2(to, dx === 0, dx))) throw Error("Customer chair source or destination changed; no blocks changed");
    }
  }
  const applied = [];
  try {
    for (const move of pending2) {
      applied.push(move);
      move.to.setPermutation(move.permutation);
      move.from.setPermutation(BlockPermutation5.resolve("minecraft:air"));
    }
    const next = { ...state, structureHash: newHash };
    world16.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(next));
    return next;
  } catch (error) {
    for (const move of applied.reverse()) try {
      move.from.setPermutation(move.permutation);
      move.to.setPermutation(BlockPermutation5.resolve("minecraft:air"));
    } catch {
    }
    throw error;
  }
}

// source/server-addons/economy/src/runtime/structure_signs.ts
import { BlockVolume, SignSide, system as system12, world as world17 } from "@minecraft/server";
var BANK_SIGN_REMOVALS = [
  // Former ATM/Tickets wall, now the Item Requests screen (often already screen tiles).
  { x: 4, y: 3, z: 15, texts: [["ATM"], ["Item", "Requests"]] },
  { x: 7, y: 3, z: 15, texts: [["Tickets"], ["Item", "Requests"]] },
  { x: 9, y: 3, z: 11, texts: [["ATM&Tickets", "machine"], ["Item", "Requests"]] },
  // Front-entrance "ATM" signs; also on the facade-cleanup list for upgraded banks.
  { x: 12, y: 3, z: 28, texts: [["ATM"], ["Bank", "Tellers"]] },
  { x: 22, y: 3, z: 28, texts: [["ATM"], ["Bank", "Tellers"]] },
  // Upstairs office sign with a real-looking player name.
  { x: 16, y: 15, z: 15, texts: [["CEO", "Mr. steve2443"], ["CEO", "Office"]] }
];
function signLines(text) {
  return String(text ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
}
var same2 = (a, b) => a.length === b.length && a.every((line, i) => line === b[i]);
function removeSign(block, texts) {
  if (!block) return "skipped";
  if (block.typeId === "minecraft:air") return "already";
  if (!/sign$/.test(block.typeId)) return "skipped";
  const sign = block.getComponent("minecraft:sign");
  if (!sign) return "skipped";
  const front = signLines(sign.getText(SignSide.Front)), back = signLines(sign.getText(SignSide.Back));
  if (back.length || !texts.some((text) => same2(front, text))) return "skipped";
  block.setType("minecraft:air");
  return "removed";
}
function removeBankSigns(dimension, origin) {
  const result = { removed: 0, already: 0, skipped: 0 };
  for (const spec of BANK_SIGN_REMOVALS) {
    let block;
    try {
      block = dimension.getBlock({ x: origin.x + spec.x, y: origin.y + spec.y, z: origin.z + spec.z });
    } catch {
      block = void 0;
    }
    result[removeSign(block, spec.texts)]++;
  }
  return result;
}

// source/server-addons/economy/src/runtime/bank_renovation.ts
import { system as system13, PlayerPermissionLevel, ScriptEventSource as ScriptEventSource3 } from "@minecraft/server";
var leases2 = /* @__PURE__ */ new Map();
function allowsBankFixturePlacement(bank, player, target2, typeId) {
  const lease = leases2.get(player.id);
  if (!lease) return false;
  if (Date.now() >= lease.expiresAt || Date.now() < lease.expiresAt - 12e4) {
    leases2.delete(player.id);
    return false;
  }
  try {
    lease.assertAuthorized();
    return lease.ready && player.isValid && player.playerPermissionLevel === PlayerPermissionLevel.Operator && player.dimension.id === bank.dimension && lease.zoneId === bankZoneId(bank) && Math.hypot(player.location.x - target2.x, player.location.y - target2.y, player.location.z - target2.z) <= 8 && lease.cells.some((c) => c.x === target2.x && c.y === target2.y && c.z === target2.z && c.typeId === typeId);
  } catch {
    return false;
  }
}

// source/server-addons/economy/src/runtime/bank_access_policy.ts
var BANNED_MOVEMENT_ITEMS = [
  "minecraft:ender_pearl",
  "minecraft:chorus_fruit",
  "minecraft:wind_charge"
];
var BANNED_DESTRUCTIVE_ITEMS = [
  "minecraft:flint_and_steel",
  "minecraft:fire_charge",
  "minecraft:lava_bucket",
  "minecraft:tnt",
  "minecraft:tnt_minecart",
  "minecraft:end_crystal"
];
var EXTRACTION_HAZARD_ITEMS = [
  "minecraft:hopper",
  "minecraft:piston",
  "minecraft:sticky_piston",
  "minecraft:rail",
  "minecraft:golden_rail",
  "minecraft:detector_rail",
  "minecraft:activator_rail",
  "minecraft:hopper_minecart"
];
function isMovementItem(typeId) {
  return BANNED_MOVEMENT_ITEMS.includes(typeId);
}
function isDestructiveItem(typeId) {
  return BANNED_DESTRUCTIVE_ITEMS.includes(typeId);
}
function isExtractionHazard(typeId) {
  return EXTRACTION_HAZARD_ITEMS.includes(typeId) || /hopper|piston|rail/.test(typeId);
}
function isInsideBank(pos, state, isEntity = false) {
  const margin = isEntity ? 1 : 0;
  return pos.x >= state.bounds.min.x && pos.x <= state.bounds.max.x + margin && pos.y >= state.bounds.min.y && pos.y <= state.bounds.max.y + margin && pos.z >= state.bounds.min.z && pos.z <= state.bounds.max.z + margin;
}
function classifyBankZone(pos, state, staffMinY = 6) {
  if (!isInsideBank(pos, state, true)) {
    return "outside";
  }
  if (pos.y >= state.origin.y + staffMinY) {
    return "staff_storage";
  }
  if (pos.y < state.origin.y) {
    return "staff_storage";
  }
  const relZ = pos.z - state.origin.z;
  if (relZ < 14) {
    return "staff_quarters";
  }
  return "public_concourse";
}
var ALLOWED_WALLBOARD_TYPES = [
  "economy:market_board",
  "economy:wealth_board",
  "economy:job_board",
  "economy:lottery_terminal",
  "minecraft:cartography_table",
  "minecraft:lectern",
  "minecraft:frame",
  "minecraft:glow_frame"
];
function isAuthorizedWallboard(block, state, layout) {
  if (!block?.typeId || !block.dimension?.id || block.dimension.id !== state.dimension) return false;
  if (!ALLOWED_WALLBOARD_TYPES.includes(block.typeId)) return false;
  if (!layout?.terminals || layout.terminals.length === 0) return false;
  const relX = block.location.x - state.origin.x;
  const relY = block.location.y - state.origin.y;
  const relZ = block.location.z - state.origin.z;
  const match = layout.terminals.find((t) => t.x === relX && t.y === relY && t.z === relZ);
  return !!match && match.typeId === block.typeId;
}
function isAuthorizedLotteryTerminal(block, gazeboPolicy) {
  if (block.typeId !== "economy:lottery_terminal") return false;
  if (!gazeboPolicy) return false;
  if (block.dimension.id !== gazeboPolicy.dimension) return false;
  if (gazeboPolicy.terminalOffset) {
    const tx = gazeboPolicy.origin.x + gazeboPolicy.terminalOffset.x;
    const ty = gazeboPolicy.origin.y + gazeboPolicy.terminalOffset.y;
    const tz = gazeboPolicy.origin.z + gazeboPolicy.terminalOffset.z;
    return block.location.x === tx && block.location.y === ty && block.location.z === tz;
  }
  const b = gazeboPolicy.bounds;
  return block.location.x >= b.min.x && block.location.x <= b.max.x && block.location.y >= b.min.y && block.location.y <= b.max.y && block.location.z >= b.min.z && block.location.z <= b.max.z;
}

// source/server-addons/economy/src/runtime/bank.ts
import {
  world as world18,
  system as system14,
  BlockVolume as BlockVolume2,
  BlockPermutation as BlockPermutation6,
  PlayerPermissionLevel as PlayerPermissionLevel2,
  ScriptEventSource as ScriptEventSource4
} from "@minecraft/server";
var defaultLayoutConfig = {
  verified: false,
  name: "economy:bank",
  dimensions: { width: 33, height: 32, length: 37 },
  centroidOffset: { x: 16, y: 0, z: 18 },
  shulkers: [],
  tellers: [],
  displays: [],
  terminals: []
};
function configureBankLayout(layout) {
  defaultLayoutConfig = layout;
}
function isOperator(player) {
  return player.playerPermissionLevel === PlayerPermissionLevel2.Operator;
}
function surveyFootprint(dimension, origin, layout) {
  if (dimension.id !== "minecraft:overworld") {
    return { valid: false, reason: "Bank can only be placed in minecraft:overworld" };
  }
  const { width, height, length } = layout.dimensions;
  const buffer = 2;
  const minY = origin.y - 4 - buffer;
  const maxY = origin.y + height - 1 + buffer;
  if (minY < -64 || maxY > 319) {
    return { valid: false, reason: `Bank bounds [${minY}, ${maxY}] exceed Overworld height limits [-64, 319]` };
  }
  if (Math.abs(origin.x) > 3e7 || Math.abs(origin.z) > 3e7 || Math.abs(origin.x + width) > 3e7 || Math.abs(origin.z + length) > 3e7) {
    return { valid: false, reason: "Bank bounds exceed world border limits" };
  }
  for (let dx = 0; dx < width; dx++) {
    for (let dz = 0; dz < length; dz++) {
      const x = origin.x + dx, z = origin.z + dz;
      const b = dimension.getTopmostBlock({ x, z });
      if (!b) return { valid: false, reason: `Unloaded survey column (${x}, ${z})` };
      if (b.isLiquid) return { valid: false, reason: `Liquid surface at (${x}, ${z})` };
      if (b.location.y >= origin.y) return { valid: false, reason: `Occupied bank volume at (${x}, ${b.location.y}, ${z})` };
    }
  }
  for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
    const vx = origin.x + 1 + i % 16 * 2;
    const vy = origin.y - 3;
    const vz = origin.z + 1 + Math.floor(i / 16) * 2;
    const vb = dimension.getBlock({ x: vx, y: vy, z: vz });
    if (!vb) return { valid: false, reason: `Vault chunk unloaded at (${vx}, ${vy}, ${vz})` };
    if (vb.isLiquid) return { valid: false, reason: `Liquid in vault volume at (${vx}, ${vy}, ${vz})` };
    if (!vb.isAir && vb.typeId !== "minecraft:barrel") {
      return { valid: false, reason: `Vault volume obstructed by ${vb.typeId} at (${vx}, ${vy}, ${vz}). Manual vault preparation required.` };
    }
  }
  return { valid: true };
}
function createBankRuntime(customLayout) {
  function getActiveLayout() {
    return customLayout || defaultLayoutConfig;
  }
  let activeEngine;
  const pendingPreviews = /* @__PURE__ */ new Map();
  let lastLeaderboardUpdate = 0;
  let cachedLeaderboardText = "\xA76\xA7lCentral Bank Status\xA7r\n\xA77Awaiting core data\xA7r";
  let reconciliationIntervalId;
  function getState() {
    const raw = world18.getDynamicProperty("bedrock_econ:bank_state");
    if (raw === void 0 || raw === null || raw === "") return void 0;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("Bank state dynamic property corrupted: invalid JSON syntax");
    }
    if (typeof parsed !== "object" || parsed === null || typeof parsed.cx !== "number" || !Number.isInteger(parsed.cx) || typeof parsed.cz !== "number" || !Number.isInteger(parsed.cz) || typeof parsed.dimension !== "string" || parsed.dimension !== "minecraft:overworld" || !parsed.origin || typeof parsed.origin.x !== "number" || typeof parsed.origin.y !== "number" || typeof parsed.origin.z !== "number" || ![parsed.origin.x, parsed.origin.y, parsed.origin.z].every(Number.isSafeInteger) || !parsed.bounds || !parsed.bounds.min || !parsed.bounds.max || typeof parsed.bounds.min.x !== "number" || typeof parsed.bounds.min.y !== "number" || typeof parsed.bounds.min.z !== "number" || typeof parsed.bounds.max.x !== "number" || typeof parsed.bounds.max.y !== "number" || typeof parsed.bounds.max.z !== "number" || ![parsed.bounds.min.x, parsed.bounds.min.y, parsed.bounds.min.z, parsed.bounds.max.x, parsed.bounds.max.y, parsed.bounds.max.z].every(Number.isSafeInteger) || parsed.bounds.min.x > parsed.bounds.max.x || parsed.bounds.min.y > parsed.bounds.max.y || parsed.bounds.min.z > parsed.bounds.max.z) {
      throw new Error("Bank state dynamic property corrupted: schema validation failed");
    }
    return parsed;
  }
  function stateMatchesLayout(state) {
    const layout = getActiveLayout();
    return !layout.enforceStateBinding || state.structureHash === layout.structureHash;
  }
  function assertRegistrationAvailable() {
    const existing = getState();
    const commissioned = world18.getDynamicProperty("bedrock_econ:commissioned") === true;
    if (!existing && !commissioned) return;
    const diag = activeEngine?.getDiagnostics();
    if (existing && getActiveLayout().enforceStateBinding && !stateMatchesLayout(existing) && !commissioned && !activeEngine?.getBankCommission() && diag?.totalCoins === 0 && diag.activeStalls === 0 && diag.activeLots === 0 && world18.getDynamicProperty("bedrock_econ:bank_storage_registry") === void 0) return;
    throw Error("Registration blocked: existing commissioned bank or state already present; replacement is currently unsupported");
  }
  function isMaintenance() {
    const state = getState();
    if (state && !stateMatchesLayout(state)) return true;
    const comm = world18.getDynamicProperty("bedrock_econ:commissioned") === true;
    if (!comm) return true;
    const raw = world18.getDynamicProperty("bedrock_econ:maintenance_mode");
    return raw === void 0 ? true : raw === true || raw === "true";
  }
  function setMaintenance(player, enabled) {
    if (!isOperator(player)) {
      throw new Error("Operator permission required to modify maintenance mode");
    }
    world18.setDynamicProperty("bedrock_econ:maintenance_mode", enabled);
  }
  function canMutate(player) {
    const layout = getActiveLayout();
    const state = getState();
    if (!state || !stateMatchesLayout(state)) return false;
    if (getActiveLayout().layoutVersion === 2 && !bankProtectionReady(state, getActiveLayout())) return false;
    const commProp = world18.getDynamicProperty("bedrock_econ:commissioned") === true;
    if (!commProp) return false;
    if (activeEngine) {
      const coreComm = activeEngine.getBankCommission();
      if (!coreComm || !coreComm.commissioned) return false;
      if (activeEngine.isFrozen()) return false;
      const diag = activeEngine.getDiagnostics();
      if (!diag.healthy || !diag.invariantHolds) return false;
    }
    if (isMaintenance()) return false;
    if (player.dimension.id !== state.dimension) return false;
    const ploc = player.location;
    const cx = state.cx;
    const cz = state.cz;
    const dx = ploc.x - cx;
    const dz = ploc.z - cz;
    if (dx * dx + dz * dz > 48 * 48) return false;
    if (ploc.y < state.bounds.min.y - 2 || ploc.y > state.bounds.max.y + 4) {
      return false;
    }
    if (layout.layoutVersion === 2) {
      if (!isOperator(player) && ploc.z - state.origin.z < 14) return false;
      return ploc.y < state.origin.y + (layout.staffMinY ?? 6) && storageReady(state, layout.storagePairs);
    }
    for (let i = 0; i < 80; i++) {
      const vx = state.origin.x + 1 + i % 16 * 2;
      const vy = state.origin.y - 3;
      const vz = state.origin.z + 1 + Math.floor(i / 16) * 2;
      const vb = player.dimension.getBlock({ x: vx, y: vy, z: vz });
      if (!vb || vb.typeId !== "minecraft:barrel") return false;
    }
    return true;
  }
  function stallAt(block) {
    const layout = getActiveLayout();
    const state = getState();
    if (!state || !block?.typeId || block.dimension.id !== state.dimension) return void 0;
    if (organizedBankSetupReady(state)) {
      const storefront = boundStorefrontAt(state, block);
      return storefront ? { id: storefront.binding.stallId, location: { dimension: state.dimension, ...storefront.slot.counter } } : void 0;
    }
    const relX = block.location.x - state.origin.x;
    const relY = block.location.y - state.origin.y;
    const relZ = block.location.z - state.origin.z;
    const match = layout.shulkers.find((s) => s.x === relX && s.y === relY && s.z === relZ);
    if (!match) return void 0;
    const expectedType = match.blockType ?? (layout.layoutVersion === 2 ? "economy:market_stall" : void 0);
    if (expectedType) {
      if (block.typeId !== expectedType) return void 0;
    } else if (!block.typeId.includes("shulker_box")) {
      return void 0;
    }
    return {
      id: match.id,
      location: { dimension: state.dimension, x: block.location.x, y: block.location.y, z: block.location.z }
    };
  }
  function isTerminal(block) {
    if (block && civicFixture(block)) return true;
    const layout = getActiveLayout();
    const state = getState();
    if (!block?.typeId) return false;
    if (state && block.dimension.id === state.dimension) {
      const relX = block.location.x - state.origin.x;
      const relY = block.location.y - state.origin.y;
      const relZ = block.location.z - state.origin.z;
      if (layout.layoutVersion !== 2) {
        if (layout.terminals.some((t) => t.x === relX && t.y === relY && t.z === relZ && t.typeId === block.typeId)) return true;
      }
      if (isAuthorizedWallboard(block, state, layout)) return true;
    }
    if (block.typeId === "economy:lottery_terminal") {
      return isAuthorizedLotteryTerminal(block);
    }
    return false;
  }
  function isTeller(entity) {
    try {
      if (!entity || !entity.isValid) return false;
      if (entity.typeId !== "economy:teller") return false;
      if (!entity.hasTag("economy:bank")) return false;
      const state = getState();
      if (!state) return false;
      if (entity.dimension.id !== state.dimension) return false;
      const layout = getActiveLayout();
      const loc = entity.location;
      return layout.tellers.some((t) => {
        const tx = state.origin.x + t.x;
        const ty = state.origin.y + t.y;
        const tz = state.origin.z + t.z;
        return Math.abs(loc.x - tx) <= 1.5 && Math.abs(loc.y - ty) <= 2 && Math.abs(loc.z - tz) <= 1.5;
      });
    } catch {
      return false;
    }
  }
  function canUseTeller(player) {
    try {
      if (!player || !player.isValid || !canMutate(player)) return false;
      const state = getState();
      if (!state || player.location.y >= state.origin.y + 6) return false;
      const dim = world18.getDimension(state.dimension);
      return dim.getEntities({ type: "economy:teller", tags: ["economy:bank"] }).some((entity) => {
        if (!isTeller(entity)) return false;
        const a = player.location, b = entity.location;
        return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 <= 64;
      });
    } catch {
      return false;
    }
  }
  function cardAllowed(player) {
    if (player.dimension.id !== "minecraft:overworld") return false;
    const state = getState();
    if (!state) return false;
    const cx = state.cx;
    const cz = state.cz;
    return Math.abs(player.location.x - cx) <= 1024 && Math.abs(player.location.z - cz) <= 1024;
  }
  function previewPlacement(player, cx, cz) {
    assertRegistrationAvailable();
    if (!isOperator(player)) throw new Error("Operator permission required");
    if (player.dimension.id !== "minecraft:overworld") {
      throw new Error("Bank placement only allowed in minecraft:overworld");
    }
    if (!Number.isInteger(cx) || !Number.isInteger(cz)) {
      throw new Error("Centroid coordinates CX and CZ must be finite integers");
    }
    let groundY = -64;
    const surveyLayout = getActiveLayout();
    for (let dx = 0; dx < surveyLayout.dimensions.width; dx++) {
      for (let dz = 0; dz < surveyLayout.dimensions.length; dz++) {
        const x = cx - surveyLayout.centroidOffset.x + dx;
        const z = cz - surveyLayout.centroidOffset.z + dz;
        const surface = player.dimension.getTopmostBlock({ x, z });
        if (!surface || surface.isLiquid) throw new Error(`Unloaded or liquid survey column (${x}, ${z})`);
        groundY = Math.max(groundY, surface.location.y + 1);
      }
    }
    if (!Number.isInteger(groundY)) {
      throw new Error("Player ground Y must be a finite integer");
    }
    const layout = getActiveLayout();
    const originX = cx - layout.centroidOffset.x;
    const originZ = cz - layout.centroidOffset.z;
    const origin = { x: originX, y: groundY, z: originZ };
    const survey = surveyFootprint(player.dimension, origin, layout);
    if (!survey.valid) {
      throw new Error(`Footprint survey rejected: ${survey.reason}`);
    }
    const token = "prev_" + Date.now() + "_" + Math.floor(Math.random() * 1e6);
    const preview = {
      cx,
      cz,
      groundY,
      origin,
      summary: `Placement preview origin (${originX}, ${groundY}, ${originZ}) size ${layout.dimensions.width}x${layout.dimensions.height}x${layout.dimensions.length}`,
      token,
      expiresAt: Date.now() + 6e4
    };
    pendingPreviews.set(token, { ...preview, issuedTo: player.id });
    return preview;
  }
  function place(player, preview) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    const layout = getActiveLayout();
    const stored = pendingPreviews.get(preview.token);
    if (!stored || stored.issuedTo !== player.id || Date.now() > stored.expiresAt) {
      pendingPreviews.delete(preview.token);
      throw new Error("Placement token invalid or expired");
    }
    pendingPreviews.delete(preview.token);
    preview = stored;
    const freshSurvey = surveyFootprint(player.dimension, preview.origin, layout);
    if (!freshSurvey.valid) {
      throw new Error(`Fresh placement survey failed: ${freshSurvey.reason}`);
    }
    if (!layout.verified) {
      throw new Error("Placement blocked: clean verified bank asset not certified; manual template required");
    }
    const assetId = layout.name;
    const structure = world18.structureManager.get(assetId);
    if (!structure) {
      throw new Error(`Bank structure asset '${assetId}' not found in StructureManager`);
    }
    if (structure.size.x !== layout.dimensions.width || structure.size.y !== layout.dimensions.height || structure.size.z !== layout.dimensions.length) {
      throw new Error("Structure asset dimension mismatch with layout configuration");
    }
    assertRegistrationAvailable();
    world18.structureManager.place(structure, player.dimension, preview.origin);
    register(player, preview.cx, preview.groundY, preview.cz);
  }
  function register(player, cx, groundY, cz) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    if (player.dimension.id !== "minecraft:overworld") {
      throw new Error("Bank registration only allowed in minecraft:overworld");
    }
    if (!Number.isInteger(cx) || !Number.isInteger(groundY) || !Number.isInteger(cz)) {
      throw new Error("Centroid coordinates and ground Y must be finite integers");
    }
    assertRegistrationAvailable();
    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error("Registration blocked: unverified bank layout");
    }
    const originX = cx - layout.centroidOffset.x;
    const originZ = cz - layout.centroidOffset.z;
    const origin = { x: originX, y: groundY, z: originZ };
    const survey = layout.layoutVersion === 2 ? { valid: groundY >= -58 && groundY + layout.dimensions.height + 1 <= 319 && Math.abs(origin.x - 2) < 3e7 && Math.abs(origin.z - 2) < 3e7 && Math.abs(origin.x + layout.dimensions.width + 1) < 3e7 && Math.abs(origin.z + layout.dimensions.length + 1) < 3e7, reason: "Bank bounds exceed height or world limits" } : surveyFootprint(player.dimension, origin, layout);
    if (!survey.valid) {
      throw new Error(`Registration footprint validation failed: ${survey.reason}`);
    }
    if (layout.layoutVersion === 2) {
      if (!layout.registrationAnchors || layout.registrationAnchors.length < 8 || new Set(layout.registrationAnchors.map((p) => `${p.x},${p.y},${p.z}`)).size !== layout.registrationAnchors.length) throw new Error("Registration requires certified structure anchors");
      if (layout.shulkers.length !== 20 || new Set(layout.shulkers.map((s) => s.id)).size !== 20) throw new Error("Registration requires twenty unique stall identities");
      for (const anchor of layout.registrationAnchors) {
        if (![anchor.x, anchor.y, anchor.z].every(Number.isSafeInteger) || anchor.x < 0 || anchor.x >= layout.dimensions.width || anchor.y < 0 || anchor.y >= layout.dimensions.height || anchor.z < 0 || anchor.z >= layout.dimensions.length) throw new Error("Invalid certified structure anchor");
        const block = player.dimension.getBlock({ x: origin.x + anchor.x, y: origin.y + anchor.y, z: origin.z + anchor.z });
        if (!block || block.typeId !== anchor.typeId) throw new Error(`Bank structure anchor missing or changed at ${anchor.x},${anchor.y},${anchor.z}`);
      }
    }
    for (const stall of layout.shulkers) {
      const b = player.dimension.getBlock({
        x: origin.x + stall.x,
        y: origin.y + stall.y,
        z: origin.z + stall.z
      });
      if (!b || (layout.layoutVersion === 2 ? !b.isAir && b.typeId !== "economy:market_stall" : !b.typeId.includes("shulker_box"))) {
        throw new Error(`Registration failed: stall '${stall.id}' at (${origin.x + stall.x}, ${origin.y + stall.y}, ${origin.z + stall.z}) must be ${layout.layoutVersion === 2 ? "an empty market stall destination" : "a valid shulker box"} (found ${b?.typeId ?? "unloaded"})`);
      }
    }
    for (const term of layout.terminals) {
      const b = player.dimension.getBlock({
        x: origin.x + term.x,
        y: origin.y + term.y,
        z: origin.z + term.z
      });
      if (!b) {
        throw new Error(`Registration failed: terminal at (${origin.x + term.x}, ${origin.y + term.y}, ${origin.z + term.z}) chunk unloaded`);
      }
      if (term.typeId && b.typeId !== term.typeId) {
        throw new Error(`Registration failed: terminal at (${origin.x + term.x}, ${origin.y + term.y}, ${origin.z + term.z}) expected ${term.typeId}, found ${b.typeId}`);
      }
    }
    const buffer = 2;
    const state = {
      structureHash: layout.structureHash,
      cx,
      cz,
      origin,
      dimension: player.dimension.id,
      bounds: {
        min: {
          x: originX - buffer,
          y: groundY - 4 - buffer,
          z: originZ - buffer
        },
        max: {
          x: originX + layout.dimensions.width - 1 + buffer,
          y: groundY + layout.dimensions.height - 1 + buffer,
          z: originZ + layout.dimensions.length - 1 + buffer
        }
      }
    };
    if (layout.layoutVersion === 2) preflightStorageConstruction(state, layout.storagePairs ?? []);
    world18.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(state));
    if (layout.layoutVersion === 2) requestBankProtection(state, false, layout);
    refreshDisplays();
    world18.setDynamicProperty("bedrock_econ:maintenance_mode", true);
  }
  function commission(player, claimConfirmed) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    if (!claimConfirmed) {
      throw new Error("Commission requires explicit confirmation of manual external claim for uncancellable hazards (placement, fire, piston, fluids)");
    }
    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error("Commission blocked: bank asset layout is unverified; awaiting certified asset");
    }
    if (!layout.structureHash || typeof layout.structureHash !== "string" || layout.structureHash.trim() === "") {
      throw new Error("Commission blocked: verified non-empty structureHash required in layout configuration");
    }
    const state = getState();
    if (!state) throw new Error("Bank state must be registered before commissioning");
    if (!stateMatchesLayout(state)) throw Error("This bank uses an older template. Place and register the remodeled bank before commissioning; the old building is not automatically changed.");
    const dim = world18.getDimension(state.dimension);
    if (!activeEngine) throw new Error("Commission blocked: economy engine unavailable");
    if (layout.structureHash === BANK_SETUP_TEMPLATE_SHA256 && !organizedBankSetupReady(state)) throw Error("Use Finish Bank Setup to verify all 40 numbered bays before commissioning this bank. Existing storage is not replaced by the legacy builder.");
    for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
      const pos = { x: state.origin.x + 1 + i % 16 * 2, y: state.origin.y - 3, z: state.origin.z + 1 + Math.floor(i / 16) * 2 };
      const block = dim.getBlock(pos);
      if (!block || block.isLiquid) throw new Error(`Vault preflight unavailable at ${JSON.stringify(pos)}`);
      if (block.typeId === "minecraft:barrel") {
        const container2 = block.getComponent("minecraft:inventory")?.container;
        if (!container2 || container2.size !== 27 || container2.emptySlotsCount !== 27) throw new Error("Vault preflight requires empty intact barrels");
      } else if (!block.isAir) throw new Error("Vault preflight requires prepared air space; no automatic excavation");
    }
    let applyRetailOverlay = () => {
    };
    if (layout.overlay && layout.overlay.length > 0 && !organizedBankSetupReady(state)) {
      const ownershipKey = `bedrock_econ:retail_owner_${state.origin.x}_${state.origin.y}_${state.origin.z}`;
      const ownershipFingerprint = `${state.dimension}:${layout.structureHash}:${JSON.stringify(layout.overlay)}`;
      const isOwned = world18.getDynamicProperty(ownershipKey) === ownershipFingerprint;
      const permutations = layout.overlay.map((entry) => BlockPermutation6.resolve(entry.typeId, entry.states));
      for (const entry of layout.overlay) {
        if (entry.typeId !== "minecraft:wall_sign") continue;
        const facing = entry.states?.facing_direction;
        const direction = facing === 2 ? { x: 0, z: 1 } : facing === 3 ? { x: 0, z: -1 } : facing === 4 ? { x: 1, z: 0 } : facing === 5 ? { x: -1, z: 0 } : void 0;
        if (!direction) throw new Error("Retail sign facing is invalid");
        const support = dim.getBlock({ x: state.origin.x + entry.x + direction.x, y: state.origin.y + entry.y, z: state.origin.z + entry.z + direction.z });
        if (!support?.isSolid) throw new Error("Retail sign backing is missing or altered");
      }
      for (const entry of layout.overlay) {
        const wx = state.origin.x + entry.x;
        const wy = state.origin.y + entry.y;
        const wz = state.origin.z + entry.z;
        const block = dim.getBlock({ x: wx, y: wy, z: wz });
        if (!block) throw new Error(`Retail overlay block at (${wx}, ${wy}, ${wz}) unloaded`);
        if (isOwned) {
          if (block.typeId !== entry.typeId) {
            throw new Error(`Owned retail stall altered: expected ${entry.typeId} at (${wx}, ${wy}, ${wz}) but found ${block.typeId}`);
          }
          if (entry.typeId.includes("shulker_box")) {
            const inv = block.getComponent("minecraft:inventory");
            if (!inv?.container || inv.container.size !== 27) {
              throw new Error(`Owned retail container at (${wx}, ${wy}, ${wz}) corrupted`);
            }
            if (inv.container.emptySlotsCount !== 27) {
              throw new Error(`Owned retail container at (${wx}, ${wy}, ${wz}) not empty; manual evacuation required`);
            }
          }
        } else {
          if (!block.isAir) {
            throw new Error(`Retail overlay position obstructed by non-air block ${block.typeId} at (${wx}, ${wy}, ${wz}). Refusing automatic adoption/excavation`);
          }
        }
      }
      applyRetailOverlay = () => {
        if (!isOwned) {
          for (const [index2, entry] of (layout.overlay ?? []).entries()) {
            const wx = state.origin.x + entry.x;
            const wy = state.origin.y + entry.y;
            const wz = state.origin.z + entry.z;
            const block = dim.getBlock({ x: wx, y: wy, z: wz });
            block.setPermutation(permutations[index2]);
            if (entry.typeId.includes("shulker_box")) {
              const inv = block.getComponent("minecraft:inventory");
              if (!inv?.container || inv.container.size !== 27) {
                throw new Error(`Placed retail shulker at (${wx}, ${wy}, ${wz}) missing valid 27-slot container`);
              }
            }
          }
          world18.setDynamicProperty(ownershipKey, ownershipFingerprint);
        }
      };
    }
    if (layout.layoutVersion === 2) preflightStorageConstruction(state, layout.storagePairs ?? []);
    if (layout.layoutVersion === 2) {
      const min = { x: state.bounds.min.x - 12, y: Math.max(-64, state.bounds.min.y - 12), z: state.bounds.min.z - 12 };
      const max = { x: state.bounds.max.x + 12, y: Math.min(319, state.bounds.max.y + 12), z: state.bounds.max.z + 12 };
      const types = ["minecraft:hopper", "minecraft:piston", "minecraft:sticky_piston", "minecraft:rail", "minecraft:golden_rail", "minecraft:detector_rail", "minecraft:activator_rail"];
      for (let x = min.x; x <= max.x; x += 16) for (let y = min.y; y <= max.y; y += 16) for (let z = min.z; z <= max.z; z += 16) {
        const hazards = dim.getBlocks(new BlockVolume2({ x, y, z }, { x: Math.min(x + 15, max.x), y: Math.min(y + 15, max.y), z: Math.min(z + 15, max.z) }), { includeTypes: types }, false);
        if (hazards.getCapacity() > 0) throw new Error("Remove extraction rails, hoppers and pistons within 12 blocks of the bank before commissioning.");
      }
      const carts = dim.getEntities({ type: "minecraft:hopper_minecart" }).some((entity) => entity.typeId === "minecraft:hopper_minecart" && entity.location.x >= min.x && entity.location.x <= max.x && entity.location.y >= min.y && entity.location.y <= max.y && entity.location.z >= min.z && entity.location.z <= max.z);
      if (carts) throw new Error("Remove extraction hopper minecarts within 12 blocks of the bank before commissioning.");
    }
    if (layout.layoutVersion === 2 && !bankProtectionReady(state, layout)) {
      requestBankProtection(state, true, layout);
      system14.runTimeout(() => {
        try {
          if (!bankProtectionReady(state, layout)) throw new Error("Land Claim and Grave protection must both acknowledge this bank. Check overlapping claims and addon logs.");
          const status = commission(player, claimConfirmed);
          if (status === "ready" && player.isValid) player.sendMessage("\xA7a[Central Bank] Protection verified; the bank is open.");
        } catch (error) {
          if (player.isValid) player.sendMessage(`\xA7cBank remains closed: ${String(error)}`);
        }
      }, 20);
      return "preparing";
    }
    if (layout.layoutVersion === 2) applyRetailOverlay();
    if (layout.layoutVersion === 2 && !storageReady(state, layout.storagePairs)) {
      throw new Error("Place and link all twenty upstairs storage columns with the storage setup tool before commissioning. Each needs three market double chests and one Special Requests double chest.");
    }
    if (layout.layoutVersion !== 2) applyRetailOverlay();
    for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
      const bx = state.origin.x + 1 + i % 16 * 2;
      const by = state.origin.y - 3;
      const bz = state.origin.z + 1 + Math.floor(i / 16) * 2;
      const block = dim.getBlock({ x: bx, y: by, z: bz });
      if (!block) throw new Error(`Vault block at (${bx}, ${by}, ${bz}) unloaded`);
      if (block.typeId === "minecraft:barrel") {
        const inv = block.getComponent("minecraft:inventory");
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Vault barrel ${i} does not have a 27-slot container`);
        }
        if (inv.container.emptySlotsCount !== 27) {
          throw new Error(`Vault barrel ${i} at (${bx}, ${by}, ${bz}) is not empty; existing stock overwrites prohibited`);
        }
      } else if (block.isAir) {
        block.setPermutation(BlockPermutation6.resolve("minecraft:barrel"));
        const inv = block.getComponent("minecraft:inventory");
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Constructed vault barrel ${i} missing valid 27-slot container`);
        }
      } else {
        throw new Error(
          `Vault position ${i} obstructed by non-air block ${block.typeId} at (${bx}, ${by}, ${bz}). Manual vault preparation required: clear terrain before commissioning (automatic excavation disabled).`
        );
      }
    }
    if (activeEngine) {
      const res = activeEngine.commissionBank(
        player.name,
        state.origin,
        state.bounds,
        layout.structureHash,
        state.dimension
      );
      if (!res.ok) {
        throw new Error(`Core commissionBank failed: ${res.error.message}`);
      }
    }
    world18.setDynamicProperty("bedrock_econ:commissioned", true);
    world18.setDynamicProperty("bedrock_econ:maintenance_mode", false);
    refreshDisplays();
    return "ready";
  }
  function protectedManualEditCell(state, point) {
    if (getActiveLayout().layoutVersion !== 2) return false;
    const same3 = (p) => p.x === point.x && p.y === point.y && p.z === point.z;
    if (readColumnSetup(state).columns.some((column) => column.units.some((unit) => [unit.a, unit.b].some(same3)))) return true;
    if (state.structureHash === BANK_SETUP_TEMPLATE_SHA256) {
      const slots = storefrontSlots(state);
      if (storefrontBindings(state).some((binding) => {
        const slot = slots.find((slot2) => slot2.slotId === binding.slotId);
        return [slot.counter, slot.shelf].some(same3);
      })) return true;
      const registry = readStorageRegistry(state, getActiveLayout().storagePairs);
      if (registry && new WorldStoragePort().loadShard(`shelf_workspace_${registry.bankId}`) !== null) {
        const absolute3 = (p) => ({ x: p.x + state.origin.x, y: p.y + state.origin.y, z: p.z + state.origin.z });
        if ([SHELF_WORKSPACE.shelf, SHELF_WORKSPACE.input, { ...SHELF_WORKSPACE.shelf, y: SHELF_WORKSPACE.shelf.y - 1 }].map(absolute3).some(same3)) return true;
      }
    }
    return false;
  }
  function getEscrowContainer(barrelIndex) {
    if (getActiveLayout().layoutVersion === 2) {
      const state2 = getState();
      if (!state2) return void 0;
      const reg = readStorageRegistry(state2, getActiveLayout().storagePairs);
      const unit = reg?.units[barrelIndex];
      return reg && unit ? pairContainer(reg, unit) : void 0;
    }
    if (barrelIndex < 0 || barrelIndex >= 80) return void 0;
    const state = getState();
    if (!state) return void 0;
    const dim = world18.getDimension(state.dimension);
    const bx = state.origin.x + 1 + barrelIndex % 16 * 2;
    const by = state.origin.y - 3;
    const bz = state.origin.z + 1 + Math.floor(barrelIndex / 16) * 2;
    const block = dim.getBlock({ x: bx, y: by, z: bz });
    if (!block || block.typeId !== "minecraft:barrel") return void 0;
    const inv = block.getComponent("minecraft:inventory");
    return inv?.container;
  }
  function updateLeaderboardCache(force = false) {
    const now2 = Date.now();
    if (!force && now2 - lastLeaderboardUpdate < 5e3) return;
    if (!activeEngine) return;
    lastLeaderboardUpdate = now2;
    try {
      const top = activeEngine.getHologramTopAccounts();
      const diag = activeEngine.getDiagnostics();
      const lines = [
        "\xA76\xA7lCentral Bank Status\xA7r",
        `\xA77Circulation: \xA7e${diag.totalCoins ?? 0} \xA77| Reserve: \xA7b${diag.reserveDiamonds ?? 0} \xA7r`
      ];
      if (!top || top.length === 0) {
        lines.push("\xA77No accounts registered\xA7r");
      } else {
        lines.push("\xA7e-- Top Accounts --\xA7r");
        for (const a of top.slice(0, 3)) {
          lines.push(`\xA7e#${a.rank} \xA7f${a.displayName}\xA7r: \xA7a${a.coins} coins\xA7r`);
        }
      }
      cachedLeaderboardText = lines.join("\n");
    } catch {
    }
  }
  function reconcileEntitiesAndDisplays() {
    let state;
    try {
      state = getState();
    } catch {
      return;
    }
    if (!state || !stateMatchesLayout(state)) return;
    let dim;
    try {
      dim = world18.getDimension(state.dimension);
    } catch {
      return;
    }
    if (!dim) return;
    updateLeaderboardCache();
    const layout = getActiveLayout();
    for (const spec of layout.shulkers) {
      if (!spec.sign) continue;
      const block = dim.getBlock({ x: state.origin.x + spec.sign.x, y: state.origin.y + spec.sign.y, z: state.origin.z + spec.sign.z });
      if (!block) continue;
      const sign = block.getComponent("minecraft:sign");
      if (!sign) continue;
      sign.setText("");
      sign.setWaxed(true);
    }
    if (state.structureHash === layout.structureHash) {
      try {
        removeBankSigns(dim, state.origin);
      } catch {
      }
    }
    const centroid = {
      x: state.origin.x + layout.centroidOffset.x,
      y: state.origin.y,
      z: state.origin.z + layout.centroidOffset.z
    };
    let nearbyEntities = [];
    try {
      nearbyEntities = dim.getEntities({ location: centroid, maxDistance: 48 });
    } catch {
      return;
    }
    for (let i = 0; i < layout.tellers.length; i++) {
      const tellerSpec = layout.tellers[i];
      const targetLoc = {
        x: state.origin.x + tellerSpec.x,
        y: state.origin.y + tellerSpec.y,
        z: state.origin.z + tellerSpec.z
      };
      const blockCheck = dim.getBlock({
        x: Math.floor(targetLoc.x),
        y: Math.floor(targetLoc.y),
        z: Math.floor(targetLoc.z)
      });
      if (!blockCheck) continue;
      const matching = nearbyEntities.filter(
        (e) => e.isValid && e.typeId === tellerSpec.typeId && e.hasTag("economy:bank") && (layout.enforceStateBinding ? e.hasTag(`economy:teller_slot_${i}`) : Math.abs(e.location.x - targetLoc.x) <= 2.5 && Math.abs(e.location.z - targetLoc.z) <= 2.5)
      );
      if (matching.length === 0) {
        try {
          const spawned = dim.spawnEntity(tellerSpec.typeId, targetLoc);
          spawned.addTag("economy:bank");
          spawned.addTag("economy:teller");
          spawned.addTag(`economy:teller_slot_${i}`);
          spawned.nameTag = "";
        } catch {
        }
      } else {
        const primary = matching[0];
        const distSq = (primary.location.x - targetLoc.x) ** 2 + (primary.location.y - targetLoc.y) ** 2 + (primary.location.z - targetLoc.z) ** 2;
        if (distSq > 0.05) {
          try {
            primary.teleport(targetLoc);
          } catch {
          }
        }
        if (primary.nameTag !== "") {
          primary.nameTag = "";
        }
        for (let j = 1; j < matching.length; j++) {
          try {
            matching[j].remove();
          } catch {
          }
        }
      }
    }
    for (let i = 0; i < layout.displays.length; i++) {
      const dispSpec = layout.displays[i];
      const targetLoc = {
        x: state.origin.x + dispSpec.x,
        y: state.origin.y + dispSpec.y,
        z: state.origin.z + dispSpec.z
      };
      const blockCheck = dim.getBlock({
        x: Math.floor(targetLoc.x),
        y: Math.floor(targetLoc.y),
        z: Math.floor(targetLoc.z)
      });
      if (!blockCheck) continue;
      const matching = nearbyEntities.filter(
        (e) => e.isValid && e.typeId === dispSpec.typeId && e.hasTag("economy:bank") && Math.abs(e.location.x - targetLoc.x) <= 2.5 && Math.abs(e.location.z - targetLoc.z) <= 2.5
      );
      if (matching.length === 0) {
        try {
          const spawned = dim.spawnEntity(dispSpec.typeId, targetLoc);
          spawned.addTag("economy:bank");
          spawned.addTag("economy:display");
          spawned.nameTag = cachedLeaderboardText;
        } catch {
        }
      } else {
        const primary = matching[0];
        primary.nameTag = cachedLeaderboardText;
        const distSq = (primary.location.x - targetLoc.x) ** 2 + (primary.location.y - targetLoc.y) ** 2 + (primary.location.z - targetLoc.z) ** 2;
        if (distSq > 0.05) {
          try {
            primary.teleport(targetLoc);
          } catch {
          }
        }
        for (let j = 1; j < matching.length; j++) {
          try {
            matching[j].remove();
          } catch {
          }
        }
      }
    }
  }
  function refreshDisplays() {
    updateLeaderboardCache(true);
    reconcileEntitiesAndDisplays();
  }
  function setEngine(engine) {
    activeEngine = engine;
  }
  function installProtection() {
    installBankProtectionBridge();
    system14.afterEvents.scriptEventReceive.subscribe((event) => {
      if (!["economy:bank_runtime_audit", "economy:bank_service_repair"].includes(event.id) || event.sourceType !== ScriptEventSource4.Server || event.sourceEntity || event.sourceBlock) return;
      system14.run(() => {
        try {
          const state = getState(), layout = getActiveLayout();
          if (event.id === "economy:bank_service_repair") {
            if (!state || !stateMatchesLayout(state) || !activeEngine?.getBankCommission()?.commissioned) throw Error("Repair requires the matching already-commissioned bank");
            requestBankProtection(state, true, layout);
          }
          const dim = state ? world18.getDimension(state.dimension) : void 0;
          console.warn(`[BANK_RUNTIME_AUDIT] ${JSON.stringify({ stateHash: state?.structureHash, layoutHash: layout.structureHash, stateMatches: state ? stateMatchesLayout(state) : false, rawCommissioned: world18.getDynamicProperty("bedrock_econ:commissioned"), rawMaintenance: world18.getDynamicProperty("bedrock_econ:maintenance_mode"), effectiveMaintenance: isMaintenance(), coreCommission: activeEngine?.getBankCommission(), protectionReady: state ? bankProtectionReady(state, layout) : false, storageReady: state ? storageReady(state, layout.storagePairs) : false, storageRegistry: world18.getDynamicProperty("bedrock_econ:bank_storage_registry") !== void 0, tellers: dim?.getEntities({ type: "economy:teller", tags: ["economy:bank"] }).map((e) => ({ location: e.location, authorized: isTeller(e) })), players: world18.getAllPlayers().map((p) => ({ operator: isOperator(p), location: p.location, canMutate: canMutate(p), canUseTeller: canUseTeller(p) })), screens: world18.primitiveShapesManager.getShapes().map((s) => ({ location: s.location, visibleTo: s.visibleTo.length, defaultVisibleToAll: s.defaultVisibleToAll, color: s.color })) })}`);
        } catch (error) {
          console.warn(`[BANK_RUNTIME_AUDIT] ${String(error)}`);
        }
      });
    });
    system14.afterEvents.scriptEventReceive.subscribe((event) => {
      if (event.id !== "economy:bank_presentation_upgrade" || event.sourceType !== ScriptEventSource4.Server || event.sourceEntity || event.sourceBlock) return;
      system14.run(() => {
        try {
          const state = getState(), layout = getActiveLayout();
          if (!state || !layout.structureHash) throw Error("Bank registration missing");
          const next = updateBankPresentation(state, layout.structureHash, world18.getDimension(state.dimension));
          refreshDisplays();
          requestBankProtection(next, false, layout);
          console.warn(`[BANK_PRESENTATION] ${JSON.stringify({ status: "PASS", origin: next.origin, customerChairWorldZ: next.origin.z + 17, structureHash: next.structureHash })}`);
        } catch (error) {
          console.warn(`[BANK_PRESENTATION] ${JSON.stringify({ status: "REFUSED", error: String(error) })}`);
        }
      });
    });
    system14.runInterval(() => {
      try {
        const state = getState();
        if (!state || getActiveLayout().layoutVersion !== 2) return;
        const landing = { x: state.origin.x + 16.5, y: state.origin.y + 2, z: state.origin.z + 15.5 };
        const dim = world18.getDimension(state.dimension);
        for (const player of world18.getAllPlayers()) {
          if (isOperator(player) || player.dimension.id !== state.dimension) continue;
          const p = player.location;
          if (p.x < state.bounds.min.x || p.x > state.bounds.max.x + 1 || p.z < state.bounds.min.z || p.z > state.bounds.max.z + 1) continue;
          const zone = classifyBankZone(p, state, getActiveLayout().staffMinY);
          if (zone === "public_concourse" || zone === "outside") continue;
          const feet = dim.getBlock(landing), head = dim.getBlock({ ...landing, y: landing.y + 1 }), floor2 = dim.getBlock({ ...landing, y: landing.y - 1 });
          if (feet?.isAir && head?.isAir && floor2?.isSolid) {
            player.teleport(landing, { dimension: dim });
            if (zone === "staff_storage") {
              player.sendMessage("\xA7eBank storage is staff-only. Manage stock at your stall downstairs.");
            } else {
              player.sendMessage("\xA7eBank counter and staff areas are restricted. Please remain in the lobby.");
            }
          } else {
            world18.setDynamicProperty("bedrock_econ:maintenance_mode", true);
          }
        }
      } catch (error) {
        console.warn(`[Central Bank] Access guard: ${String(error)}`);
      }
    }, 1);
    if (reconciliationIntervalId === void 0) {
      reconciliationIntervalId = system14.runInterval(() => {
        try {
          reconcileEntitiesAndDisplays();
          const state = getState();
          if (state && getActiveLayout().layoutVersion === 2) requestBankProtection(state, false, getActiveLayout());
        } catch {
        }
      }, 600);
    }
    world18.beforeEvents.playerBreakBlock.subscribe((event) => {
      if (isOperator(event.player)) return;
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.block.dimension.id !== state.dimension) return;
      const { x, y, z } = event.block.location;
      try {
        if (protectedManualEditCell(state, { x, y, z })) {
          event.cancel = true;
          return;
        }
      } catch {
        event.cancel = true;
        return;
      }
      let reg;
      try {
        reg = getActiveLayout().layoutVersion === 2 ? readStorageRegistry(state, getActiveLayout().storagePairs) : void 0;
      } catch (_) {
        event.cancel = true;
        return;
      }
      if (reg?.units.some((u) => [u.a, u.b].some((p) => p.x + state.origin.x === x && p.y + state.origin.y === y && p.z + state.origin.z === z))) {
        event.cancel = true;
        system14.run(() => showScreenNotice(event.player, "\xA7cYou cannot destroy blocks in Central Bank.\xA7r"));
        return;
      }
      if (x >= state.bounds.min.x && x <= state.bounds.max.x && y >= state.bounds.min.y && y <= state.bounds.max.y && z >= state.bounds.min.z && z <= state.bounds.max.z) {
        if (isOperator(event.player) && event.player.hasTag?.("economy:bank_demolition") === true && isMaintenance()) {
          try {
            const inventory3 = event.block.getComponent("minecraft:inventory");
            if (!inventory3 || inventory3.container && inventory3.container.emptySlotsCount === inventory3.container.size) return;
          } catch {
          }
        }
        event.cancel = true;
        system14.run(() => showScreenNotice(event.player, "\xA7cYou cannot destroy blocks in Central Bank.\xA7r"));
      }
    });
    world18.beforeEvents.playerPlaceBlock.subscribe((event) => {
      if (isOperator(event.player)) return;
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.block.dimension.id !== state.dimension) return;
      const offsets = {
        Up: { x: 0, y: 1, z: 0 },
        Down: { x: 0, y: -1, z: 0 },
        East: { x: 1, y: 0, z: 0 },
        West: { x: -1, y: 0, z: 0 },
        South: { x: 0, y: 0, z: 1 },
        North: { x: 0, y: 0, z: -1 }
      };
      const delta = offsets[event.face];
      const origin = event.block.location;
      const target2 = delta ? { x: origin.x + delta.x, y: origin.y + delta.y, z: origin.z + delta.z } : origin;
      try {
        if (protectedManualEditCell(state, target2)) {
          event.cancel = true;
          return;
        }
      } catch {
        event.cancel = true;
        return;
      }
      if (delta && isMaintenance() && allowsBankFixturePlacement(state, event.player, target2, event.permutationToPlace.type.id)) return;
      const inside = (point) => point.x >= state.bounds.min.x && point.x <= state.bounds.max.x && point.y >= state.bounds.min.y && point.y <= state.bounds.max.y && point.z >= state.bounds.min.z && point.z <= state.bounds.max.z;
      if (inside(target2) && isOperator(event.player) && event.player.hasTag?.("economy:bank_demolition") === true && isMaintenance() && !isExtractionHazard(event.permutationToPlace.type.id) && !isDestructiveItem(event.permutationToPlace.type.id)) return;
      if (inside(origin) || inside(target2)) event.cancel = true;
      if ((inside(origin) || inside(target2)) && /hopper|piston|chest|barrel/.test(event.permutationToPlace.type.id)) event.cancel = true;
      if (getActiveLayout().layoutVersion === 2 && /hopper|piston|rail/.test(event.permutationToPlace.type.id) && target2.x >= state.bounds.min.x - 12 && target2.x <= state.bounds.max.x + 12 && target2.z >= state.bounds.min.z - 12 && target2.z <= state.bounds.max.z + 12 && target2.y >= state.bounds.min.y - 12 && target2.y <= state.bounds.max.y + 12) event.cancel = true;
    });
    world18.beforeEvents.explosion.subscribe((event) => {
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.dimension.id !== state.dimension) return;
      const min = state.bounds.min;
      const max = state.bounds.max;
      const insideBank = (b) => b.x >= min.x && b.x <= max.x && b.y >= min.y && b.y <= max.y && b.z >= min.z && b.z <= max.z;
      const impacted = event.getImpactedBlocks ? event.getImpactedBlocks() : [];
      const hasInside = impacted.some(insideBank);
      if (!hasInside) return;
      if (typeof event.setImpactedBlocks === "function") {
        const allowed = impacted.filter((b) => !insideBank(b));
        event.setImpactedBlocks(allowed);
      } else {
        event.cancel = true;
      }
    });
    const cancelRestrictedItem = (player, itemStack, targetBlock) => {
      if (!itemStack?.typeId) return false;
      let state;
      try {
        state = getState();
      } catch {
        return true;
      }
      if (!state || player.dimension.id !== state.dimension) return false;
      const pLoc = player.location;
      const inBank = isInsideBank(pLoc, state, true) || targetBlock !== void 0 && isInsideBank(targetBlock.location, state);
      if (!inBank) return false;
      const typeId = itemStack.typeId;
      if (isMovementItem(typeId)) {
        if (!isOperator(player)) return true;
      }
      if (isDestructiveItem(typeId) || isExtractionHazard(typeId)) return true;
      return false;
    };
    world18.beforeEvents.playerInteractWithBlock.subscribe((event) => {
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      try {
        if (!state || event.block.dimension.id !== state.dimension) return;
        const { x, y, z } = event.block.location;
        const inBank = x >= state.bounds.min.x && x <= state.bounds.max.x && y >= state.bounds.min.y && y <= state.bounds.max.y && z >= state.bounds.min.z && z <= state.bounds.max.z;
        if (inBank && event.block.typeId === "minecraft:hopper") {
          event.cancel = true;
          return;
        }
        if (getActiveLayout().layoutVersion === 2 && event.itemStack?.typeId === "minecraft:hopper_minecart" && x >= state.bounds.min.x - 12 && x <= state.bounds.max.x + 12 && y >= state.bounds.min.y - 12 && y <= state.bounds.max.y + 12 && z >= state.bounds.min.z - 12 && z <= state.bounds.max.z + 12) {
          event.cancel = true;
          return;
        }
        if (event.itemStack && cancelRestrictedItem(event.player, event.itemStack, event.block)) {
          event.cancel = true;
          event.player?.sendMessage?.("\xA7cUse of this item is prohibited inside the bank.");
          return;
        }
        if (!inBank) {
          return;
        }
        if (event.block.typeId === "minecraft:birch_shelf") {
          event.cancel = true;
          return;
        }
        if (isOperator(event.player)) return;
        const layout = getActiveLayout();
        const isOp = isOperator(event.player);
        const maint = isMaintenance();
        if (layout.layoutVersion === 2 && y >= state.origin.y + (layout.staffMinY ?? 6)) {
          if (!maint || !isOp) {
            event.cancel = true;
            return;
          }
        }
        if (y >= state.bounds.min.y && y <= state.origin.y - 1) {
          if (!maint || !isOp) {
            event.cancel = true;
            return;
          }
        }
        if (!isOp) {
          if (layout.layoutVersion === 2 && z - state.origin.z < 14) {
            event.cancel = true;
            return;
          }
          const stall2 = stallAt(event.block);
          const term2 = isTerminal(event.block);
          if (stall2 || term2) {
            event.cancel = true;
            return;
          }
          if (layout.layoutVersion === 2 && z - state.origin.z >= 14 && ["minecraft:cartography_table", "minecraft:frame", "minecraft:glow_frame", "minecraft:lectern"].includes(event.block.typeId)) {
            return;
          }
          event.cancel = true;
          return;
        }
        const stall = stallAt(event.block);
        const term = isTerminal(event.block);
        const inv = event.block.getComponent("minecraft:inventory");
        if (stall || term || inv) {
          if (!maint) {
            event.cancel = true;
            return;
          }
        }
      } catch {
        event.cancel = true;
      }
    });
    world18.beforeEvents.playerInteractWithEntity.subscribe((event) => {
      try {
        const state2 = getState();
        if (state2 && ["minecraft:hopper_minecart", "economy:display_extractor"].includes(event.target.typeId) && event.target.dimension.id === state2.dimension && isInsideBank(event.target.location, state2, true)) {
          event.cancel = true;
          return;
        }
      } catch {
        event.cancel = true;
        return;
      }
      if (isOperator(event.player)) return;
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      try {
        if (!state || event.target.dimension.id !== state.dimension) return;
        const targetLoc = event.target.location;
        if (!isInsideBank(targetLoc, state, true)) return;
        if (event.target.typeId === "economy:display" || event.target.hasTag("economy:display") || isTeller(event.target)) {
          event.cancel = true;
          return;
        }
        if (["minecraft:frame", "minecraft:glow_frame", "minecraft:item_frame"].includes(event.target.typeId) && targetLoc.z - state.origin.z >= 14) {
          return;
        }
        if (!isOperator(event.player)) {
          event.cancel = true;
        }
      } catch {
        event.cancel = true;
      }
    });
    world18.beforeEvents.entityHurt.subscribe((event) => {
      let state;
      try {
        state = getState();
      } catch {
        return;
      }
      try {
        if (!state || event.hurtEntity.dimension.id !== state.dimension) return;
        if (event.hurtEntity.hasTag("economy:bank") || event.hurtEntity.typeId === "economy:display" || isTeller(event.hurtEntity)) {
          event.cancel = true;
        }
      } catch {
        try {
          if (state && event.hurtEntity && isInsideBank(event.hurtEntity.location, state, true)) {
            event.cancel = true;
          }
        } catch {
        }
      }
    });
    const beforeEventsObj = world18.beforeEvents;
    if (beforeEventsObj.itemUse) {
      beforeEventsObj.itemUse.subscribe((event) => {
        try {
          if (cancelRestrictedItem(event.source, event.itemStack)) {
            event.cancel = true;
            event.source?.sendMessage?.("\xA7cUse of this item is prohibited inside the bank.");
          }
        } catch {
        }
      });
    }
    if (beforeEventsObj.itemUseOn) {
      beforeEventsObj.itemUseOn.subscribe((event) => {
        try {
          if (cancelRestrictedItem(event.source, event.itemStack, event.block)) {
            event.cancel = true;
            event.source?.sendMessage?.("\xA7cUse of this item is prohibited inside the bank.");
          }
        } catch {
        }
      });
    }
  }
  return {
    getState,
    isMaintenance,
    setMaintenance,
    canMutate,
    canUseTeller,
    stallAt,
    isTerminal,
    isTeller,
    cardAllowed,
    previewPlacement,
    place,
    register,
    commission,
    refreshDisplays,
    setEngine,
    installProtection,
    getEscrowContainer
  };
}

// source/server-addons/economy/src/runtime/platform.ts
function createPlatform() {
  const storage = new WorldStoragePort();
  const bank = createBankRuntime();
  const inventory3 = new ListingGuardedInventory();
  const escrow = new BankChestEscrow(storage, () => bank.getState(), BANK_LAYOUT.storagePairs, (account3) => inventory3.deliveryTarget(account3));
  const engine = new EconomyEngine(storage, escrow, inventory3, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: "cow" });
  const initResult = engine.initialize();
  if (!initResult.ok) {
    throw new Error(`EconomyEngine failed to initialize: ${initResult.error.message}`);
  }
  const services = new PlayerServices(new FinancialGateway(engine), new NativeColumnWitness());
  const restock = new AutomaticRestock(services.gateway, new NativeRestockCustody(escrow, inventory3), () => platform?.isNativeCatalogQualified?.() === true);
  const requests = new SpecialRequests(
    services.gateway,
    services,
    new NativeRequestCustody(services, () => requests.all()),
    (id2, error) => console.warn(`[Special Requests expiry] ${id2}: ${String(error)}`)
  );
  const wealthContributionAdapter = { getOwnFundedRequestHolds: (accountId) => requests.heldRewards(accountId) };
  let platform;
  engine.installCatalogQualification(() => platform?.isNativeCatalogQualified?.() === true && !bank.isMaintenance() && services.gateway.ready);
  const shelfDisplays = new NativeShelfDisplays(storage, escrow, (stallId) => {
    const state = bank.getState();
    if (!state) throw Error("Bank registration is unavailable");
    const registry = readStorageRegistry(state, BANK_LAYOUT.storagePairs), binding = storefrontBindings(state).find((binding2) => binding2.stallId === stallId), slot = binding && storefrontSlots(state).find((slot2) => slot2.slotId === binding.slotId);
    if (!registry || registry.phase !== "READY" || !binding || !slot) throw Error("Link this storefront to its numbered storage bay first");
    const stall = engine.getLedger().stalls.get(stallId);
    if (stall && engine.isAccountFenced(stall.ownerAccountId)) throw Error("Resolve the owner account recovery before moving display custody");
    if (state.structureHash !== SHELF_WORKSPACE.templateSha256) throw Error("The private shelf workspace needs the reviewed bank template");
    const absolute3 = (point) => ({ x: state.origin.x + point.x, y: state.origin.y + point.y, z: state.origin.z + point.z });
    return { bankId: registry.bankId, bank: state, owner: stall?.ownerAccountId ?? "", active: stall?.status === "ACTIVE", tier: stall?.tier ?? 5, stallId, binding, slot, workspace: { shelf: absolute3(SHELF_WORKSPACE.shelf), input: absolute3(SHELF_WORKSPACE.input) } };
  }, () => platform?.isNativeShelfDisplayQualified?.() === true && !bank.isMaintenance() && engine.getBankCommission()?.commissioned === true && services.gateway.ready, (player) => account2(player));
  const listingShelves = new ListingShelves(storage, engine, shelfDisplays, escrow, () => platform?.isNativeShelfDisplayQualified?.() === true && platform?.isNativeCatalogQualified?.() === true && !bank.isMaintenance() && services.gateway.ready);
  engine.installStallCustodyGuard((stall, creating) => {
    try {
      const state = bank.getState();
      if (!state) return false;
      if (!storefrontBindings(state).some((binding) => binding.stallId === stall)) return escrow.stockReady(stall);
      return listingShelves.ready(stall, creating);
    } catch {
      return false;
    }
  });
  let shelfTickBusy = false;
  system15.runInterval(() => {
    if (shelfTickBusy || platform?.isNativeShelfDisplayQualified?.() !== true || platform?.isNativeCatalogQualified?.() !== true || bank.isMaintenance() || !services.gateway.ready) return;
    shelfTickBusy = true;
    void (async () => {
      try {
        const state = bank.getState();
        if (!state) return;
        const linked = new Set(storefrontBindings(state).map((binding) => binding.stallId));
        const players = world19.getAllPlayers();
        for (const stall of engine.getLedger().stalls.values()) {
          if (stall.status !== "ACTIVE" || !linked.has(stall.stallId) || !players.some((player) => player.isValid && player.dimension.id === stall.location.dimension && Math.hypot(player.location.x - stall.location.x, player.location.z - stall.location.z) < 32)) continue;
          try {
            await listingShelves.refresh(stall.stallId);
          } catch (error) {
            console.warn(`[Listing shelf ${stall.stallId}] ${String(error)}`);
          }
        }
      } finally {
        shelfTickBusy = false;
      }
    })();
  }, 20);
  bank.setEngine(engine);
  bank.installProtection();
  system15.runInterval(() => engine.collectStorageGarbage(), 20);
  let priorStallCount = -1, nextStallRecovery = 0;
  system15.runInterval(() => {
    if (bank.isMaintenance() || !services.gateway.ready) return;
    const stallCount = engine.getLedger().stalls.size;
    if (priorStallCount !== stallCount || platform?.stallSelection?.recoveryPending && Date.now() >= nextStallRecovery) {
      nextStallRecovery = Date.now() + 6e4;
      priorStallCount = stallCount;
      platform?.stallSelection?.reconcile();
    }
    try {
      requests.expire(Date.now());
    } catch (error) {
      console.warn(`[Special Requests expiry] ${String(error)}`);
    }
  }, 100);
  let restockCursor = 0;
  system15.runInterval(() => {
    if (bank.isMaintenance() || !services.gateway.ready) return;
    try {
      restock.recordCompletedSales(Date.now());
      const templates = restock.templates();
      for (let n = 0; n < Math.min(4, templates.length); n++) {
        const template = templates[restockCursor++ % templates.length], stockLot = engine.getLedger().lots.get(template.currentLotId);
        if (shelfDisplays.isMoving(template.stallId) || !template.enabled || template.status !== "READY" || !stockLot || stockLot.catalog && stockLot.catalog.stock.length >= 16 || !restock.buffers().some((buffer) => buffer.stallId === template.stallId && buffer.owner === template.owner && buffer.status === "STORED" && buffer.count > 0)) continue;
        try {
          if (platform.listingShelves) void platform.listingShelves.withStockReady(template.stallId, () => {
            if (bank.isMaintenance() || !services.gateway.ready) throw Error("Restock paused");
          }, () => restock.refill(template.id, Date.now())).catch((error) => console.warn(`[Restock shelf] ${String(error)}`));
          else restock.refill(template.id, Date.now());
        } catch (error) {
          console.warn(`[Restock ${template.id}] ${String(error)}`);
        }
      }
    } catch (error) {
      console.warn(`[Restock] ${String(error)}`);
    }
  }, 20);
  function generateUUID() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      const v = c === "x" ? r : r & 3 | 8;
      return v.toString(16);
    });
  }
  function account2(player) {
    const playerProp = player.getDynamicProperty("bedrock_econ:account_id");
    const worldProp = world19.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`);
    if (playerProp && worldProp && playerProp !== worldProp) {
      throw new Error(`Identity conflict: player DP (${playerProp}) != world binding (${worldProp}) for player ${player.id}`);
    }
    let accountId = playerProp || worldProp;
    if (accountId) {
      const boundPlayerId = world19.getDynamicProperty(`bedrock_econ:account_binding:${accountId}`);
      if (boundPlayerId && boundPlayerId !== player.id) {
        throw new Error(`Conflicting cloned account binding: account ${accountId} is bound to player ${boundPlayerId}, not ${player.id}`);
      }
    } else {
      accountId = generateUUID();
    }
    if (playerProp !== accountId) {
      player.setDynamicProperty("bedrock_econ:account_id", accountId);
    }
    if (worldProp !== accountId) {
      world19.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`, accountId);
    }
    const reverseBinding = world19.getDynamicProperty(`bedrock_econ:account_binding:${accountId}`);
    if (reverseBinding !== player.id) {
      world19.setDynamicProperty(`bedrock_econ:account_binding:${accountId}`, player.id);
    }
    const acc = engine.getAccount(accountId);
    if (!acc) {
      engine.getOrCreateAccount(accountId, player.name);
      engine.commit();
    } else if (acc.displayName !== player.name) {
      const updateResult = engine.updateDisplayName(accountId, player.name);
      if (updateResult.ok) {
        engine.commit();
      }
    }
    return accountId;
  }
  function status() {
    const diag = engine.getDiagnostics();
    const bankState = bank.getState();
    const comm = engine.getBankCommission();
    return JSON.stringify({
      healthy: diag.healthy,
      invariantHolds: diag.invariantHolds,
      discrepancyCoins: diag.discrepancyCoins,
      commissioned: comm?.commissioned === true,
      registered: bankState !== void 0,
      maintenance: bank.isMaintenance(),
      totalAccounts: diag.totalAccounts,
      totalCoins: diag.totalCoins,
      reserveDiamonds: diag.reserveDiamonds,
      activeStalls: diag.activeStalls,
      activeLots: diag.activeLots,
      quarantineCount: diag.quarantineCount,
      pendingQuarantineCount: diag.pendingQuarantineCount,
      competitiveNativeProof: COMPETITIVE_NATIVE_PROOF_SHA256,
      bankSetupNativeProof: BANK_SETUP_NATIVE_PROOF_SHA256,
      currentGeneration: diag.currentGeneration,
      shardCount: diag.shardCount,
      warnings: diag.warnings,
      tick: system15.currentTick
    });
  }
  function marketStorageStatus(accountId) {
    try {
      const binding = services.binding(accountId);
      return binding ? escrow.hasFreeSlot(binding.stallId) ? "READY" : "FULL" : "UNAVAILABLE";
    } catch {
      return "UNAVAILABLE";
    }
  }
  platform = { isNativeSelfServeQualified, isNativeArenaHeightMoveQualified, engine, inventory: inventory3, account: account2, bank, status, isNativeHuntingCacheQualified, isNativeStaffReserveQualified, isNativePracticeQualified, isNativeShelfDisplayQualified, isNativeCatalogQualified, isNativeCompetitivePolicyQualified, services, requests, restock, shelfDisplays, listingShelves, canRelinkStorefront: (stall) => shelfDisplays.canRelink(stall), wealthContributionAdapter, marketStorageStatus, isNativeAuctionDeliveryQualified };
  platform.stallSelection = new StallSelection(platform);
  system15.run(() => platform.stallSelection?.reconcile());
  return platform;
}

// source/server-addons/economy/src/gameplay/inventory_stock.ts
function inventoryStockGroups(items2) {
  const result = [];
  for (const { slot, item: item2 } of items2) {
    const unit = item2.clone();
    unit.amount = 1;
    const identity2 = displaySampleIdentity(unit);
    let group = item2.maxAmount > 1 ? result.find((group2) => group2.identity === identity2 && group2.item.isStackableWith(item2)) : void 0;
    if (!group) {
      group = { identity: identity2, item: item2.clone(), slots: [], total: 0 };
      result.push(group);
    }
    group.slots.push({ slot, count: item2.amount, fingerprint: displaySampleIdentity(item2) });
    group.total += item2.amount;
  }
  return result;
}

// source/reviews/competitive-survival-2026-10-28/catalog_service.ts
import { world as world20, ItemStack as ItemStack8, Potions as Potions2, system as system16 } from "@minecraft/server";
var assert2 = (condition, message) => {
  if (!condition) throw Error(message);
};
var wait3 = () => new Promise((resolve) => system16.runTimeout(resolve, 1));
async function waitForCatalogShelf(platform, stall) {
  const shelves = platform.listingShelves;
  if (!shelves) throw Error("Native listing shelf coordinator missing");
  let ticks = 0;
  while (!shelves.ready(stall) && ticks < 40) {
    await wait3();
    ticks++;
  }
  return { ticks, ready: shelves.ready(stall) };
}
async function catalogShelfTransaction(platform, stall, guard, action, retries, operation) {
  retries[operation] = 0;
  for (let retry = 0; ; retry++) {
    let guardEntered = false;
    const outcome = await platform.listingShelves.withStockReady(stall, () => {
      guardEntered = true;
      guard();
    }, action).then(
      (value) => ({ ok: true, value }),
      (error2) => ({ ok: false, error: error2 })
    );
    if (outcome.ok) return outcome.value;
    const error = outcome.error;
    if (guardEntered || retry === 3 || !(error instanceof Error) || error.message !== SHELF_BUSY_MESSAGE) throw error;
    retries[operation] = retry + 1;
    await new Promise((resolve) => system16.runTimeout(resolve, 13));
  }
}
function rememberCatalogKeys(keys, lot) {
  keys.set(lot.escrowSlotKey, lot.lotId);
  for (const copy2 of lot.catalog?.stock ?? []) for (const key2 of copy2.escrowSlotKeys) keys.set(key2, lot.lotId);
}
function inspectCatalogStall(platform, stall, keys) {
  const registry = readStorageRegistry(platform.bank.getState(), BANK_LAYOUT.storagePairs);
  const store = new WorldStoragePort(), shelf = platform.shelfDisplays.snapshot(stall);
  const buffers = platform.restock.buffers().filter((b) => b.stallId === stall);
  const templates = platform.restock.templates().filter((t) => t.stallId === stall);
  for (const lot of platform.engine.getLedger().lots.values()) if (lot.stallId === stall) rememberCatalogKeys(keys, lot);
  for (const b of buffers) {
    const template = templates.find((t) => t.id === b.approvedTemplate);
    if (template) keys.set(b.key, template.currentLotId);
  }
  const units2 = registry.units.filter((unit) => unit.stallId === stall).map((unit) => {
    const journalKey = `stock_${registry.bankId}_${unit.unitId}`;
    const records = JSON.parse(store.loadShard(journalKey) ?? '{"records":[]}').records;
    return { unit, journalKey, records };
  });
  const sources = /* @__PURE__ */ new Map();
  for (const { records } of units2) for (const row of records) if (row.loan) sources.set(row.loan.bufferKey, row.key);
  for (const sample of shelf.samples) if (sample.buffer && sample.sourceKey) sources.set(sample.buffer, sample.sourceKey);
  return { stall, dimension: registry.dimension, shelfStatus: shelf.status, samples: shelf.samples.length, pending: !!shelf.pending, units: units2.map(({ unit, journalKey, records }) => {
    const container2 = pairContainer(registry, unit);
    const slots = [];
    for (let slot = 0; slot < container2.size; slot++) {
      const row = records.find((r) => r.slot === slot), item2 = container2.getItem(slot);
      if (!row && !item2) continue;
      const sourceKey = row ? sources.get(row.key) : void 0;
      slots.push({
        slot,
        key: row?.key ?? null,
        phase: row?.phase ?? null,
        role: row?.role ?? null,
        sourceKey: sourceKey ?? null,
        loan: row?.loan?.id ?? null,
        restockBuffer: !!row && buffers.some((b) => b.key === row.key),
        lotId: (row && keys.get(sourceKey ?? row.key)) ?? null,
        item: item2 ? { typeId: item2.typeId, count: item2.amount } : null
      });
    }
    return { unitId: unit.unitId, journalKey, slots };
  }) };
}
function catalogStorageClear(observation) {
  const allowedKeys = Array.from({ length: 6 }, (_, index2) => `display:${observation.stall}:buffer:${index2}`);
  return observation.units.length === 3 && observation.shelfStatus === "READY" && !observation.samples && !observation.pending && observation.units.every((unit) => unit.slots.every((row) => row.role === "DISPLAY" && row.key !== null && allowedKeys.includes(row.key) && (row.phase === "RESERVED" || row.phase === "WITHDRAWN") && row.loan === null && row.sourceKey === null && row.lotId === null && !row.restockBuffer && row.item === null));
}
var CHECKPOINT = "qualification:competitive_catalog";
async function qualifyCatalogService(platform, seller, buyer, receipt) {
  const owner = platform.account(seller), customer = platform.account(buyer), services = platform.services, state = platform.bank.getState(), inventory3 = platform.inventory;
  const lotKeys = /* @__PURE__ */ new Map();
  const sellerInventory = seller.getComponent("minecraft:inventory").container, buyerInventory = buyer.getComponent("minecraft:inventory").container;
  const empty = (container2) => {
    for (let slot2 = 0; slot2 < container2.size; slot2++) if (!container2.getItem(slot2)) return slot2;
    throw Error("Qualification inventory has no empty slot");
  };
  const fund = (player, count3) => {
    const container2 = player.getComponent("minecraft:inventory").container;
    container2.setItem(empty(container2), new ItemStack8("minecraft:diamond", count3));
    assert2(platform.engine.deposit(platform.account(player), count3).ok, "Native catalog funding failed");
  };
  fund(seller, 10);
  fund(buyer, 20);
  assert2(platform.engine.activateBankCard(owner).ok && platform.engine.activateBankCard(customer).ok, "Native catalog card activation failed");
  const beforeBinding = services.binding(owner), column = beforeBinding ? services.column(owner) : services.registry().columns.find((c) => !services.ownership().some((row) => row.columnId === c.columnId));
  const linked = storefrontBindings(state).find((binding) => binding.stallId === column.stallId), slot = storefrontSlots(state).find((slot2) => slot2.slotId === linked.slotId);
  services.enable(owner, "MARKET", services.gateway.nextSequence(`services:${owner}`), Date.now(), { stallId: column.stallId, displayName: "Native complete packs", location: { ...slot.counter, dimension: state.dimension } });
  seller.teleport(slot.approach);
  buyer.teleport(slot.approach);
  platform.isNativeCatalogQualified = () => true;
  receipt.catalogQualificationOverride = true;
  const qualifySingleStock = async (tier) => {
    const first = empty(sellerInventory);
    sellerInventory.setItem(first, new ItemStack8("minecraft:cobblestone", 20));
    const second = empty(sellerInventory);
    sellerInventory.setItem(second, new ItemStack8("minecraft:cobblestone", 44));
    const variantSlot = empty(sellerInventory), variant = new ItemStack8("minecraft:cobblestone", 16);
    variant.nameTag = `Native separate stock variant ${tier}`;
    sellerInventory.setItem(variantSlot, variant);
    const variantIdentity = displaySampleIdentity(sellerInventory.getItem(variantSlot));
    const groups = inventoryStockGroups(Array.from({ length: sellerInventory.size }, (_, slot2) => ({ slot: slot2, item: sellerInventory.getItem(slot2) })).filter((row) => !!row.item));
    const grouped = groups.find((group) => group.slots.some((row) => row.slot === first));
    assert2(grouped?.total === 64 && grouped.slots.length === 2 && grouped.slots.some((row) => row.slot === second) && !grouped.slots.some((row) => row.slot === variantSlot), "Native fragmented picker merged a different named variant or lost stock");
    let refused = false;
    try {
      inventory3.selectStockGroup(owner, [first, variantSlot]);
    } catch {
      refused = true;
    }
    assert2(refused && displaySampleIdentity(sellerInventory.getItem(variantSlot)) === variantIdentity, "Native group accepted or consumed unequal metadata");
    const handle = inventory3.selectStockGroup(owner, [first, second]), listed2 = platform.engine.listStock(owner, column.stallId, handle, 16, 5, 64, `Native Stock Tier ${tier}`);
    assert2(listed2.ok, "Native all-tier stock listing failed: " + JSON.stringify(listed2));
    if (!listed2.ok) return;
    const lot2 = platform.engine.getLedger().lots.get(listed2.value.lotId);
    assert2(lot2.catalog?.stock.length === 4 && lot2.catalog.components.length === 1 && lot2.catalog.components[0].quantity === 16 && platform.engine.getLedger().stalls.get(column.stallId).lotIds.filter((id2) => id2 === lot2.lotId).length === 1, "Native stock did not use one logical listing/four complete purchases");
    assert2(!sellerInventory.getItem(first) && !sellerInventory.getItem(second) && displaySampleIdentity(sellerInventory.getItem(variantSlot)) === variantIdentity, "Native stock did not consume exactly its64ordinary fragmented units");
    rememberCatalogKeys(lotKeys, lot2);
    const bought2 = platform.engine.buyLot(customer, lot2.lotId, { copies: 4, expectedRevision: lot2.revision, expectedPrice: 5, expectedTotal: 20 });
    assert2(bought2.ok, "Native four-copy stock checkout failed: " + JSON.stringify(bought2));
    if (!bought2.ok) return;
    let delivered2 = 0;
    for (let i = 0; i < 4; i++) {
      const claimed = platform.engine.claimRecoveryItem(customer, bought2.value.recoveryId);
      assert2(claimed.ok, "Native fragmented stock delivery failed");
      if (claimed.ok) delivered2 += claimed.value.count;
      await wait3();
    }
    assert2(delivered2 === 64 && platform.engine.isSaleCompleted(bought2.value.opId) && displaySampleIdentity(sellerInventory.getItem(variantSlot)) === variantIdentity, "Native stock quantities/variant/originals changed during checkout");
    (receipt.nativeStockObservations ??= []).push({ tier, lotId: lot2.lotId, unitsPerPurchase: 16, totalUnits: 64, copies: 4, delivered: delivered2, groupedSlots: 2, namedVariantRetained: 16 });
  };
  const originalShield = new ItemStack8("minecraft:shield", 1);
  originalShield.nameTag = "Native catalog original shield";
  originalShield.setLore(["Opaque native payload stays original"]);
  originalShield.getComponent("minecraft:durability").damage = 9;
  originalShield.setDynamicProperty("economy:catalog_original", "preserved");
  const samples = [new ItemStack8("minecraft:arrow", 64), new ItemStack8("minecraft:cooked_beef", 16), originalShield, new ItemStack8("minecraft:web", 16), Potions2.resolve(Potions2.getEffectType("minecraft:swiftness"), "Consume"), Potions2.resolve(Potions2.getEffectType("minecraft:fire_resistance"), "Consume")];
  const slots = samples.map((item2) => {
    const slot2 = empty(sellerInventory);
    sellerInventory.setItem(slot2, item2);
    return slot2;
  });
  const selections = () => inventory3.selectStacks(owner, slots).map((item2, index2) => ({ item: item2, count: samples[index2].amount })), beforeItems = slots.map((slot2) => displaySampleIdentity(sellerInventory.getItem(slot2)));
  assert2((platform.engine.getLedger().stalls.get(column.stallId).tier ?? 5) === 5, "Native tier-refusal fixture requires a new five-slot shop");
  await qualifySingleStock(5);
  assert2(!platform.engine.listPack(owner, column.stallId, "Locked native pack", selections(), 20).ok, "Native five-slot shop created a locked pack");
  while ((platform.engine.getLedger().stalls.get(column.stallId).tier ?? 5) < 20) {
    assert2(platform.engine.upgradeStall(owner, column.stallId).ok, "Native catalog entitlement upgrade failed");
    await qualifySingleStock(platform.engine.getLedger().stalls.get(column.stallId).tier);
  }
  assert2(JSON.stringify(receipt.nativeStockObservations.map((row) => row.tier)) === JSON.stringify([5, 10, 20]), "Native stock did not exercise every paid-capacity tier");
  receipt.checks.nativeAllTierSingleListingStock = true;
  receipt.checks.nativeFragmentedInventoryStockIdentity = true;
  platform.isNativeCatalogQualified = () => false;
  assert2(!platform.engine.listPack(owner, column.stallId, "Unqualified native pack", selections(), 20).ok, "Closed catalog qualification permitted native listing");
  platform.isNativeCatalogQualified = () => true;
  assert2(!platform.engine.listPack(customer, column.stallId, "Foreign native pack", selections(), 20).ok, "Another account listed stock in the native owner shop");
  assert2(JSON.stringify(slots.map((slot2) => displaySampleIdentity(sellerInventory.getItem(slot2)))) === JSON.stringify(beforeItems), "A denied tier/qualification/ownership check changed native originals");
  const listed = platform.engine.listPack(owner, column.stallId, "Native Hunting Pack", selections(), 20);
  assert2(listed.ok, "Native six-component LIST failed: " + JSON.stringify(listed));
  if (!listed.ok) return;
  const lotId = listed.value.lotId, restock = platform.restock, template = restock.create(owner, lotId, restock.gateway.nextSequence(`restock_create:${owner}`), Date.now());
  for (const [index2, original] of samples.entries()) {
    const position = empty(sellerInventory);
    sellerInventory.setItem(position, original.clone());
    const item2 = inventory3.selectStack(owner, position);
    restock.addBuffer(owner, template.id, item2, item2.amount, restock.gateway.nextSequence(`restock_buffer:${owner}`), Date.now(), !template.componentOrdinary[index2]);
    await wait3();
  }
  for (let tick = 0; tick < 80 && platform.engine.getLedger().lots.get(lotId)?.catalog?.stock.length === 1; tick++) await wait3();
  assert2(platform.engine.getLedger().lots.get(lotId)?.catalog?.stock.length === 2, "Automatic native complete-pack restock failed: " + JSON.stringify({ ready: platform.engine.isStallCustodyReady(column.stallId), state: restock.templates().find((t) => t.id === template.id)?.status, buffers: restock.buffers().filter((b) => b.approvedTemplate === template.id || b.owner === owner).map((b) => [b.status, b.count]) }));
  const lot = platform.engine.getLedger().lots.get(lotId);
  assert2(lot.catalog?.stock.length === 2 && platform.engine.getLedger().stalls.get(column.stallId).lotIds.filter((id2) => id2 === lotId).length === 1, "Native restock created a second listing position");
  const guard = () => assert2(seller.isValid && buyer.isValid && platform.account(seller) === owner && platform.account(buyer) === customer, "Catalog actors changed");
  const retries = receipt.catalogShelfRetries = {};
  rememberCatalogKeys(lotKeys, lot);
  receipt.catalogShelfWaits = { quote: await waitForCatalogShelf(platform, column.stallId) };
  const buyerBefore = platform.engine.getAccount(customer).coins, sellerBefore = platform.engine.getAccount(owner).pendingCoins;
  const rejected = await catalogShelfTransaction(platform, column.stallId, guard, () => platform.engine.buyLot(customer, lotId, { copies: 2, expectedRevision: lot.revision, expectedPrice: 20, expectedTotal: 38 }), retries, "quote");
  assert2(!rejected.ok && rejected.error.code === "STALE_PRICE", "Native checkout accepted a legacy discounted quote");
  assert2(!platform.engine.repriceLot(customer, lotId, 18, lot.revision).ok, "A nonowner changed the base price");
  assert2(!platform.engine.buyLot(customer, lotId, { copies: 2, expectedRevision: 0, expectedPrice: 20, expectedTotal: 40 }).ok && platform.engine.getAccount(customer).coins === buyerBefore && platform.engine.getLedger().lots.get(lotId).catalog?.stock.length === 2, "A stale native quote reserved goods or debited a wallet");
  receipt.checks.nativeCatalogTierOwnerAccess = true;
  receipt.catalogShelfWaits.purchase = await waitForCatalogShelf(platform, column.stallId);
  const bought = await catalogShelfTransaction(platform, column.stallId, guard, () => platform.engine.buyLot(customer, lotId, { copies: 2, expectedRevision: platform.engine.getLedger().lots.get(lotId).revision, expectedPrice: 20, expectedTotal: 40 }), retries, "purchase");
  assert2(bought.ok, "Native base-price BUY failed: " + (!bought.ok && bought.error.message));
  if (!bought.ok) return;
  assert2(platform.engine.getAccount(customer).coins === buyerBefore - 40 && platform.engine.getAccount(owner).pendingCoins === sellerBefore, "Native BUY paid a seller before all components delivered");
  let delivered = 0;
  for (let i = 0; i < 12; i++) {
    const claim = platform.engine.claimRecoveryItem(customer, bought.value.recoveryId);
    assert2(claim.ok, "Native component delivery failed: " + JSON.stringify(claim));
    if (!claim.ok) return;
    delivered += claim.value.count;
    if (i < 11) assert2(platform.engine.getAccount(owner).pendingCoins === sellerBefore, "Native seller paid before final component");
    await wait3();
  }
  assert2(delivered === 2 * samples.reduce((sum, item2) => sum + item2.amount, 0), "Native pack quantity differs from all multiplied original components");
  assert2(platform.engine.isSaleCompleted(bought.value.opId) && platform.engine.getAccount(owner).pendingCoins === sellerBefore + 38, "Native 40-coin payment did not settle 38 net after 5% tax");
  assert2(platform.engine.claimRecoveryItem(customer, bought.value.recoveryId).ok === false, "Native completed pack claim replayed");
  const shieldIdentity = itemFingerprint(originalShield), shields = Array.from({ length: buyerInventory.size }, (_, slot2) => buyerInventory.getItem(slot2)).filter((item2) => item2 && itemFingerprint(item2) === shieldIdentity);
  assert2(shields.length === 2, "Native damaged/named/lore/DP shields did not retain their original metadata");
  assert2(platform.engine.getDiagnostics().invariantHolds, "Native catalog changed reserve conservation");
  receipt.checks.nativeSixComponentPackCheckout = true;
  receipt.checks.nativeBasePriceActualTax = true;
  receipt.checks.nativeCatalogCompletePackRestock = true;
  receipt.catalogCheckpoint = { version: 1, lotId, owner, customer, operationId: bought.value.opId, recoveryId: bought.value.recoveryId, delivered, charged: 40, sellerPending: platform.engine.getAccount(owner).pendingCoins, buyerCoins: platform.engine.getAccount(customer).coins };
  receipt.catalogShelfWaits.finalCheck = await waitForCatalogShelf(platform, column.stallId);
  const escrow = new BankChestEscrow(new WorldStoragePort(), () => state, BANK_LAYOUT.storagePairs);
  const emptyStall = escrow.isStallEmpty(column.stallId);
  receipt.catalogStorageStrictlyEmpty = emptyStall;
  receipt.catalogRemainingStorage = inspectCatalogStall(platform, column.stallId, lotKeys);
  assert2(catalogStorageClear(receipt.catalogRemainingStorage), "Completed catalog retains stock or unresolved custody. See catalogRemainingStorage.");
  assert2(receipt.catalogShelfWaits.finalCheck.ready, "Shelf did not report ready within 40 ticks before the empty-stall check");
}
function checkpointCatalogOriginals(buyer, witness, receipt, retained) {
  const checkpoint = receipt.catalogCheckpoint, source = buyer.getComponent("minecraft:inventory").container;
  assert2(checkpoint?.version === 1, "Native catalog must complete before saving its stopped checkpoint");
  const originals = Array.from({ length: source.size }, (_, slot) => ({ slot, item: source.getItem(slot) })).filter((row) => row.item);
  const retainedInventory = retained?.getComponent("minecraft:inventory")?.container, variants = retainedInventory ? Array.from({ length: retainedInventory.size }, (_, slot) => ({ slot, item: retainedInventory.getItem(slot) })).filter((row) => row.item?.nameTag?.startsWith("Native separate stock variant ")) : [];
  assert2(originals.length >= 6 && witness.container.emptySlotsCount === witness.container.size && witness.container.size >= originals.length + variants.length, "Native catalog witness must be empty and fit purchased goods plus retained variants");
  checkpoint.items = [];
  for (const [slot, row] of originals.entries()) {
    const identity2 = displaySampleIdentity(row.item);
    source.moveItem(row.slot, slot, witness.container);
    assert2(!source.getItem(row.slot) && displaySampleIdentity(witness.container.getItem(slot)) === identity2, "Native catalog witness transfer changed or duplicated an original");
    checkpoint.items.push({ slot, identity: identity2 });
  }
  for (const row of variants) {
    const slot = checkpoint.items.length, identity2 = displaySampleIdentity(row.item);
    retainedInventory.moveItem(row.slot, slot, witness.container);
    assert2(!retainedInventory.getItem(row.slot) && displaySampleIdentity(witness.container.getItem(slot)) === identity2, "Retained variant witness changed an original");
    checkpoint.items.push({ slot, identity: identity2 });
  }
  receipt.retainedStockVariantWitnessCount = variants.length;
  checkpoint.witness = { dimension: witness.dimension, x: witness.x, y: witness.y, z: witness.z };
  world20.setDynamicProperty(CHECKPOINT, JSON.stringify(checkpoint));
  assert2(world20.getDynamicProperty(CHECKPOINT) === JSON.stringify(checkpoint), "Native catalog checkpoint did not persist");
  receipt.catalogCheckpoint = checkpoint;
}

// source/reviews/competitive-survival-2026-10-28/catalog_recovery_service.ts
import { world as world21, ItemStack as ItemStack9 } from "@minecraft/server";
var CHECKPOINT2 = "qualification:competitive_catalog_recovery";
var BLOCKER = "Native qualification capacity blocker";
function inventory2(player) {
  return player.getComponent("minecraft:inventory").container;
}
function count2(container2, type) {
  return Array.from({ length: container2.size }, (_, slot) => container2.getItem(slot)).reduce((sum, item2) => sum + (item2?.typeId === type ? item2.amount : 0), 0);
}
function free(container2) {
  for (let slot = 0; slot < container2.size; slot++) if (!container2.getItem(slot)) return slot;
  throw Error("Native recovery fixture inventory is full");
}
async function qualifyCatalogRecovery(platform, seller, buyer, stallIds, witness, receipt) {
  const state = platform.bank.getState(), owner = platform.account(seller), customer = platform.account(buyer), nativeInventory = new MinecraftInventory(), buyerInventory = inventory2(buyer), sellerInventory = inventory2(seller);
  assert(buyerInventory.emptySlotsCount === buyerInventory.size && sellerInventory.emptySlotsCount === sellerInventory.size, "Native interruption fixtures require fresh empty actors");
  assert(witness.container.emptySlotsCount === witness.container.size && witness.container.size >= 8, "Native recovery witness must be empty");
  const checkpoint = { version: 1, cases: [], witness: { dimension: witness.dimension, x: witness.x, y: witness.y, z: witness.z }, items: [] };
  const preserve = (container2) => {
    for (let slot = 0; slot < container2.size; slot++) {
      const item2 = container2.getItem(slot);
      if (!item2) continue;
      const destination = checkpoint.items.length, identity2 = displaySampleIdentity(item2);
      container2.moveItem(slot, destination, witness.container);
      assert(!container2.getItem(slot) && displaySampleIdentity(witness.container.getItem(destination)) === identity2, "Native interruption witness changed or duplicated an original");
      checkpoint.items.push({ slot: destination, identity: identity2 });
    }
  };
  for (const [index2, scope] of ["catalog_partial", "catalog_reply_loss"].entries()) {
    const storage = new QualificationStorage(scope);
    let afterIntent;
    const hooked = { loadShard: (key2) => storage.loadShard(key2), deleteShard: (key2) => storage.deleteShard(key2), listShardKeys: (prefix) => storage.listShardKeys(prefix), saveShard: (key2, raw) => {
      storage.saveShard(key2, raw);
      if (!afterIntent) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.records) && parsed.records.some((record) => record.phase === "TAKE_INTENT")) {
        const effect = afterIntent;
        afterIntent = void 0;
        effect();
      }
    } };
    let loseReply = false;
    const escrow = new BankChestEscrow(hooked, () => state, BANK_LAYOUT.storagePairs, (account2) => nativeInventory.deliveryTarget(account2)), prepare = escrow.prepareNativeDelivery.bind(escrow);
    escrow.prepareNativeDelivery = (key2, account2) => {
      const plan = prepare(key2, account2);
      return { ...plan, execute: () => {
        const result = plan.execute();
        if (loseReply) {
          loseReply = false;
          throw Error("EXPECTED_NATIVE_CATALOG_REPLY_LOSS");
        }
        return result;
      } };
    };
    const engine = new EconomyEngine(hooked, escrow, nativeInventory, { storageBackend: "cow" });
    assert(engine.initialize().ok, "Native interruption fixture failed to initialize");
    engine.installCatalogQualification(() => true);
    engine.getOrCreateAccount(owner, "Native recovery seller");
    buyerInventory.setItem(free(buyerInventory), new ItemStack9("minecraft:diamond", 10));
    assert(engine.deposit(customer, 10).ok, "Native interruption fixture funding failed");
    assert(escrow.isStallEmpty(stallIds[index2]), "Native interruption fixture may not adopt occupied customer storage");
    assert(engine.claimStall(owner, stallIds[index2], "Native recovery fixture", { dimension: state.dimension, ...seller.location }, { tier: 20, skipFee: true }).ok, "Native interruption fixture entitlement failed");
    receipt.catalogRecoveryEntitlementsSeeded = true;
    const arrowSlot = free(sellerInventory);
    sellerInventory.setItem(arrowSlot, new ItemStack9("minecraft:arrow", 64));
    const shieldSlot = free(sellerInventory), shield = new ItemStack9("minecraft:shield", 1);
    shield.nameTag = `Original ${scope} shield`;
    shield.getComponent("minecraft:durability").damage = 13;
    shield.setDynamicProperty("economy:recovery_original", scope);
    sellerInventory.setItem(shieldSlot, shield);
    const selected = nativeInventory.selectStacks(owner, [arrowSlot, shieldSlot]), listed = engine.listPack(owner, stallIds[index2], "Native interruption pack", selected.map((item2) => ({ item: item2, count: item2.amount })), 20);
    assert(listed.ok, "Native interruption pack LIST failed");
    const bought = engine.buyLot(customer, listed.value.lotId);
    assert(bought.ok, "Native interruption fixture BUY failed");
    const sourceKey = engine.getRecoveryEntries(customer).find((record) => record.recoveryId === bought.value.recoveryId).cargo.pieces[0].escrowSlotKey;
    if (index2 === 0) {
      buyerInventory.setItem(0, new ItemStack9("minecraft:arrow", 60));
      afterIntent = () => {
        for (let slot = 1; slot < buyerInventory.size; slot++) {
          assert(!buyerInventory.getItem(slot), "Capacity fixture would overwrite an original");
          const blocker = new ItemStack9("minecraft:stone", 64);
          blocker.nameTag = BLOCKER;
          buyerInventory.setItem(slot, blocker);
        }
      };
      const partial = engine.claimRecoveryItem(customer, bought.value.recoveryId);
      assert(partial.ok && partial.value.count === 4 && escrow.peek(sourceKey)?.amount === 60 && count2(buyerInventory, "minecraft:arrow") === 64 && engine.getAccount(owner).pendingCoins === 0, "Actual native partial transfer did not preserve source remainder and unpaid sale");
      assert(!engine.claimRecoveryItem(customer, bought.value.recoveryId).ok && escrow.peek(sourceKey)?.amount === 60, "Full native inventory changed the saved recovery");
      for (let slot = 1; slot < buyerInventory.size; slot++) {
        const item2 = buyerInventory.getItem(slot);
        assert(item2?.typeId === "minecraft:stone" && item2.nameTag === BLOCKER, "Capacity cleanup would remove an unrelated original");
        buyerInventory.setItem(slot, void 0);
      }
      const remainder = engine.claimRecoveryItem(customer, bought.value.recoveryId), last = engine.claimRecoveryItem(customer, bought.value.recoveryId);
      assert(remainder.ok && remainder.value.count === 60 && last.ok && last.value.count === 1 && count2(buyerInventory, "minecraft:arrow") === 124 && engine.getAccount(owner).pendingCoins === 19 && engine.isSaleCompleted(bought.value.opId), "Native partial continuation lost originals or settled the wrong payment");
      receipt.checks.nativeCatalogPartialDeliveryRecovery = true;
    } else {
      loseReply = true;
      assert(!engine.claimRecoveryItem(customer, bought.value.recoveryId).ok && count2(buyerInventory, "minecraft:arrow") === 64 && engine.getAccount(owner).pendingCoins === 0 && engine.getFencedOpIds().length === 1, "Native transfer with lost reply did not preserve one original and hold payment");
      assert(!engine.claimRecoveryItem(customer, bought.value.recoveryId).ok && count2(buyerInventory, "minecraft:arrow") === 64, "Native reply-loss recovery replayed a component");
      receipt.catalogReplyLossInjected = true;
    }
    preserve(buyerInventory);
    const remaining = (() => {
      try {
        return escrow.peek(sourceKey)?.amount ?? 0;
      } catch {
        return 0;
      }
    })();
    checkpoint.cases.push({ scope, owner, customer, stallId: stallIds[index2], lotId: listed.value.lotId, operationId: bought.value.opId, recoveryId: bought.value.recoveryId, coins: engine.getAccount(customer).coins, pending: engine.getAccount(owner).pendingCoins, fences: engine.getFencedOpIds(), sourceKey, sourceCount: remaining });
    assert(engine.getDiagnostics().invariantHolds, "Native catalog interruption changed coin conservation");
  }
  world21.setDynamicProperty(CHECKPOINT2, JSON.stringify(checkpoint));
  assert(world21.getDynamicProperty(CHECKPOINT2) === JSON.stringify(checkpoint), "Native interruption checkpoint did not persist");
  receipt.catalogRecoveryCheckpoint = checkpoint;
}

// source/reviews/competitive-survival-2026-10-28/sample_sale_service.ts
import { world as world22, ItemStack as ItemStack10 } from "@minecraft/server";
var CHECKPOINT3 = "qualification:competitive_193";
var SCOPE = "sample_sale_193";
function context(platform, owner, stallId) {
  const bank = platform.bank.getState(), registry = readStorageRegistry(bank, BANK_LAYOUT.storagePairs), binding = storefrontBindings(bank).find((row) => row.stallId === stallId), slot = storefrontSlots(bank).find((row) => row.slotId === binding.slotId);
  const absolute3 = (p) => ({ x: p.x + bank.origin.x, y: p.y + bank.origin.y, z: p.z + bank.origin.z });
  return { bankId: registry.bankId, bank, owner, active: true, tier: 5, stallId, binding, slot, workspace: { shelf: absolute3(SHELF_WORKSPACE.shelf), input: absolute3(SHELF_WORKSPACE.input) } };
}
function arrowCount(container2) {
  return Array.from({ length: container2.size }, (_, slot) => container2.getItem(slot)).reduce((sum, item2) => sum + (item2?.typeId === "minecraft:arrow" ? item2.amount : 0), 0);
}
async function qualifyNative193(platform, seller, buyer, stall, witness, receipt) {
  const owner = platform.account(seller), customer = platform.account(buyer), state = platform.bank.getState(), store = new QualificationStorage(SCOPE), inventory3 = new MinecraftInventory(), escrow = new BankChestEscrow(store, () => state, BANK_LAYOUT.storagePairs, (account2) => inventory3.deliveryTarget(account2)), engine = new EconomyEngine(store, escrow, inventory3, { storageBackend: "cow" });
  assert(engine.initialize().ok && escrow.isStallEmpty(stall), "193-arrow fixture cannot use occupied storage");
  engine.installCatalogQualification(() => true);
  engine.getOrCreateAccount(owner, "Native arrow owner");
  assert(engine.claimStall(owner, stall, "Native 193 arrows", { dimension: state.dimension, ...seller.location }, { tier: 5, skipFee: true }).ok, "193-arrow fixture entitlement failed");
  receipt.sampleSaleEntitlementsSeeded = true;
  const source = seller.getComponent("minecraft:inventory").container, target2 = buyer.getComponent("minecraft:inventory").container;
  assert(source.emptySlotsCount === source.size && target2.emptySlotsCount === target2.size && !witness.container.getItem(witness.slot), "193-arrow actors and witness must be empty");
  const ctx = context(platform, owner, stall), samples = new NativeShelfDisplays(store, escrow, () => ctx, () => true, (player) => platform.account(player));
  seller.teleport(ctx.slot.approach, { dimension: world22.getDimension(state.dimension) });
  for (const [slot, count3] of [[0, 1], [1, 64], [2, 64], [3, 64]]) source.setItem(slot, new ItemStack10("minecraft:arrow", count3));
  target2.setItem(35, new ItemStack10("minecraft:diamond", 5));
  assert(engine.deposit(customer, 5).ok, "193-arrow fixture real funding failed");
  await samples.deposit(stall, seller, 0);
  assert(samples.snapshot(stall).samples.length === 1 && samples.snapshot(stall).samples[0].place === "SHELF", "193-arrow original did not reach the real shelf");
  const listed = engine.listLot(owner, stall, inventory3.selectStack(owner, 1), 20, 64);
  assert(listed.ok, "193-arrow native LIST failed");
  const restock = new AutomaticRestock(new FinancialGateway(engine), new NativeRestockCustody(escrow, inventory3), () => true), template = restock.create(owner, listed.value.lotId, 1, Date.now());
  for (const [slot, sequence] of [[2, 1], [3, 2]]) restock.addBuffer(owner, template.id, inventory3.selectStack(owner, slot), 64, sequence, Date.now());
  const bought = engine.buyLot(customer, listed.value.lotId, { copies: 1, expectedRevision: 1, expectedPrice: 20, expectedTotal: 20 });
  assert(bought.ok && !restock.refill(template.id, Date.now()), "193-arrow undelivered sale was restocked or not reserved");
  const claim = engine.claimRecoveryItem(customer, bought.value.recoveryId);
  assert(claim.ok && claim.value.count === 64 && restock.refill(template.id, Date.now()), "193-arrow native delivery or complete refill failed");
  const latest = restock.templates().find((row) => row.id === template.id), active2 = engine.getLedger().lots.get(latest.currentLotId), registry = readStorageRegistry(state, BANK_LAYOUT.storagePairs);
  const stock = registry.units.filter((unit) => unit.stallId === stall).reduce((sum, unit) => sum + arrowCount(pairContainer(registry, unit)), 0);
  assert(source.emptySlotsCount === source.size && arrowCount(target2) === 64 && stock === 128 && samples.snapshot(stall).samples.length === 1 && escrow.peek(active2.escrowSlotKey)?.amount === 64 && restock.buffers().reduce((sum, row) => sum + row.count, 0) === 64 && engine.getAccount(customer).coins === 30 && engine.getAccount(owner).pendingCoins === 19 && engine.getDiagnostics().invariantHolds, "193-arrow sample/sale/active-stock/buffer or money conservation failed");
  const arrowSlot = Array.from({ length: target2.size }, (_, slot) => slot).find((slot) => target2.getItem(slot)?.typeId === "minecraft:arrow"), identity2 = displaySampleIdentity(target2.getItem(arrowSlot));
  target2.moveItem(arrowSlot, witness.slot, witness.container);
  assert(!target2.getItem(arrowSlot) && displaySampleIdentity(witness.container.getItem(witness.slot)) === identity2, "193-arrow purchased original witness transfer failed");
  const checkpoint = { version: 1, owner, buyer: customer, stall, lotId: active2.lotId, templateId: template.id, recoveryId: bought.value.recoveryId, operationId: bought.value.opId, witness: { dimension: witness.dimension, x: witness.x, y: witness.y, z: witness.z, slot: witness.slot }, identity: identity2 };
  world22.setDynamicProperty(CHECKPOINT3, JSON.stringify(checkpoint));
  receipt.sampleSaleCheckpoint = checkpoint;
  receipt.checks.native193ArrowConservation = true;
}

// source/reviews/competitive-survival-2026-10-28/cache_service.ts
import { world as world23 } from "@minecraft/server";
var assert3 = (value, message) => {
  if (!value) throw Error(message);
};
var CHECKPOINT4 = "qualification:competitive_cache";
function qualifyNativeCaches(platform, player, witness, receipt) {
  const owner = platform.account(player), gateway = platform.services.gateway, service = new WeeklyHuntingCaches(gateway), container2 = player.getComponent("minecraft:inventory").container, recipe = prepareHuntingCacheItems(), weekKey = utcEpochToChicagoCivil(Date.now()).dateKey;
  assert3(recipe.length === 19 && witness.container.size >= 24 && witness.container.emptySlotsCount === witness.container.size, "Native cache recipe/witness capacity changed");
  assert3(container2.emptySlotsCount >= 19, "Native cache fixture needs nineteen empty recipient slots");
  receipt.cacheAwardProducerSeeded = true;
  receipt.cacheQualificationOverride = true;
  receipt.checks.nativeHuntingCacheOrdinaryRecipe = true;
  const queue = (teamId) => {
    const issuer = `qualification_cache:${teamId}`;
    gateway.transact({ issuer, sequence: gateway.nextSequence(issuer), body: { owner, teamId }, now: Date.now() }, (draft) => {
      draft.account(owner);
      queueHuntingCache(draft, { weekKey, teamId, teamName: "Native qualification cache", leader: owner, members: [owner], createdAt: Date.now() });
      return { queued: true };
    });
    return `competition:cache:${weekKey}:${teamId}`;
  };
  const fullId = queue("qualification_cache_full"), allowed = () => player.isValid && platform.account(player) === owner;
  assert3(service.claim(owner, fullId, prepareNativeHuntingCache(player, service.record(fullId), allowed, true), Date.now()) === "DELIVERED", "Native complete cache delivery failed");
  const full = service.record(fullId), manifest = JSON.parse(full.deliveryManifest);
  assert3(manifest.slots.length === 19, "Native cache delivery did not record all nineteen actual stack destinations");
  for (let i = 0; i < recipe.length; i++) {
    const position = manifest.slots[i].slot, actual = container2.getItem(position);
    assert3(actual && displaySampleIdentity(actual) === displaySampleIdentity(recipe[i]), "Native plain potion/shield/quantity recipe changed");
    container2.moveItem(position, i, witness.container);
    assert3(!container2.getItem(position), "Native cache witness transfer left a second source");
  }
  receipt.checks.nativeFullHuntingCacheDelivery = true;
  const heldId = queue("qualification_cache_partial");
  let writes = 0;
  const proxy = { size: container2.size, getItem: (slot) => container2.getItem(slot), setItem: (slot, item2) => {
    container2.setItem(slot, item2);
    if (++writes === 5) throw Error("EXPECTED_NATIVE_CACHE_REPLY_LOSS");
  } };
  const wrapped = { isValid: true, getComponent: () => ({ container: proxy }) };
  assert3(service.claim(owner, heldId, prepareNativeHuntingCache(wrapped, service.record(heldId), allowed, true), Date.now()) === "HELD", "Native partial cache did not hold its actual write evidence");
  assert3(writes === 5 && observeNativeHuntingCache(player, service.record(heldId), allowed) === void 0, "Incomplete native cache observation was accepted as complete");
  const partial = JSON.parse(service.record(heldId).deliveryManifest);
  for (let i = 0; i < 5; i++) {
    const position = partial.slots[i].slot, actual = container2.getItem(position);
    assert3(actual && displaySampleIdentity(actual) === displaySampleIdentity(recipe[i]), "Native partial cache lost its original written item");
    container2.moveItem(position, 19 + i, witness.container);
  }
  let attempts = 0;
  const noReplay = (id2) => ({ awardId: id2, recipient: owner, revision: service.record(id2).revision, catalog: service.record(id2).catalog, manifest: service.record(id2).deliveryManifest, hasCapacity: true, nativeQualified: true, deliver: () => {
    attempts++;
    throw Error("A finished or held native award cannot mint replacement goods");
  } });
  assert3(service.claim(owner, fullId, noReplay(fullId), Date.now()) === "DELIVERED" && service.claim(owner, heldId, noReplay(heldId), Date.now()) === "HELD" && attempts === 0, "Native cache completion/ambiguity replay attempted another delivery");
  receipt.checks.nativeHuntingCacheUncertainHeld = true;
  const checkpoint = { version: 1, recipient: owner, fullId, heldId, witness: { dimension: witness.dimension, x: witness.x, y: witness.y, z: witness.z }, items: Array.from({ length: 24 }, (_, slot) => displaySampleIdentity(witness.container.getItem(slot))) };
  world23.setDynamicProperty(CHECKPOINT4, JSON.stringify(checkpoint));
  assert3(world23.getDynamicProperty(CHECKPOINT4) === JSON.stringify(checkpoint), "Native cache stopped-recovery checkpoint did not persist");
  receipt.cacheCheckpoint = checkpoint;
  assert3(platform.engine.getDiagnostics().invariantHolds, "Native cache prizes changed coin conservation");
}

// source/reviews/competitive-survival-2026-10-28/staff_service.ts
import { world as world25, ItemStack as ItemStack11, PlayerPermissionLevel as PlayerPermissionLevel3 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/staff_reserve_bank.ts
import { world as world24, system as system17, BlockPermutation as BlockPermutation7 } from "@minecraft/server";

// source/server-addons/economy/src/core/treasury_reserve.ts
var MONITOR = "royal:staff_reserve_monitor";
function location(value) {
  if (!value || !/^[-a-zA-Z0-9_:./]{1,200}$/.test(value.sourceId) || !["minecraft:overworld", "minecraft:nether", "minecraft:the_end"].includes(value.dimension) || ![value.x, value.y, value.z].every(Number.isSafeInteger) || Math.abs(value.x) > 3e7 || Math.abs(value.z) > 3e7 || value.y < -2048 || value.y > 2048) throw Error("Invalid staff reserve location");
}
function time2(now2) {
  if (!Number.isSafeInteger(now2) || now2 < 0) throw Error("Invalid reserve monitor time");
}
function monitor(value) {
  const record = value ?? { version: 1, active: false, shortage: false, alertAt: 0 };
  if (record.version !== 1 || typeof record.active !== "boolean" || typeof record.shortage !== "boolean" || !Number.isSafeInteger(record.alertAt) || record.alertAt < 0) throw Error("Invalid staff reserve monitor");
  return record;
}
var StaffTreasuryReserve = class {
  constructor(gateway, resolve) {
    this.gateway = gateway;
    this.resolve = resolve;
  }
  config() {
    const config = this.gateway.read(STAFF_RESERVE_CONFIG);
    if (!config) return;
    location(config);
    time2(config.configuredAt);
    if (config.version !== 1 || !Number.isSafeInteger(config.revision) || config.revision < 1 || !config.configuredBy) throw Error("Invalid staff reserve registration");
    return config;
  }
  /** The native authority checks OP, the exact single protected chest, no
   * customer-column overlap, current source identity and fresh preview here. */
  configure(operator, source, expectedRevision, now2, assertAuthorized) {
    time2(now2);
    location(source);
    assertAuthorized();
    const previous = this.config();
    if ((previous?.revision ?? 0) !== expectedRevision) throw Error("Staff reserve registration changed; reopen the preview");
    const issuer = "staff_reserve_config";
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { operator, sourceId: source.sourceId, expectedRevision }, now: now2 }, (draft) => {
      assertAuthorized();
      draft.account(operator);
      const current2 = draft.data(STAFF_RESERVE_CONFIG);
      if ((current2?.revision ?? 0) !== expectedRevision) throw Error("Staff reserve registration changed");
      const config = { ...source, version: 1, revision: expectedRevision + 1, configuredBy: operator, configuredAt: now2 };
      const port2 = this.resolve(config);
      if (!port2 || port2.sourceId !== config.sourceId) throw Error("Staff reserve is not a verified protected source");
      port2.inspect();
      draft.state(STAFF_RESERVE_CONFIG, config);
      draft.state(MONITOR, { version: 1, active: false, shortage: false, alertAt: 0 });
      return config;
    });
  }
  checkpoint(value, now2) {
    if (JSON.stringify(this.gateway.read(MONITOR)) === JSON.stringify(value)) return;
    const issuer = "staff_reserve_monitor";
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { active: value.active, shortage: value.shortage, alertAt: value.alertAt }, now: now2 }, (draft) => {
      draft.state(MONITOR, value);
      return { recorded: true };
    });
  }
  tick(now2) {
    time2(now2);
    const free2 = () => this.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins ?? 0;
    const config = this.config();
    if (!config) return { status: "UNCONFIGURED", diamonds: 0, freeCoins: free2() };
    if (!this.gateway.ready) return { status: "HELD", diamonds: 0, freeCoins: free2() };
    const state = monitor(this.gateway.read(MONITOR));
    if (now2 < state.alertAt) throw Error("Staff reserve monitor clock regressed");
    const initial = staffRefillPlan(free2(), 0, state.active);
    if (initial.complete) {
      this.checkpoint({ ...state, active: false, shortage: false }, now2);
      return { status: "READY", diamonds: 0, freeCoins: free2() };
    }
    let port2, stock = 0, unavailable = false;
    try {
      port2 = this.resolve(config);
      if (!port2 || port2.sourceId !== config.sourceId) throw Error("Registered staff source unavailable");
      stock = port2.inspect().diamonds;
      if (!Number.isSafeInteger(stock) || stock < 0) throw Error("Staff diamond stock is unverified");
    } catch {
      unavailable = true;
    }
    this.checkpoint({ ...state, active: true }, now2);
    const plan = staffRefillPlan(free2(), stock, true);
    let deposited = 0;
    if (!unavailable && plan.diamonds) {
      const result = this.gateway.engine.refillFromStaffChest(config.configuredBy, plan.diamonds, port2);
      if (!result.ok) {
        if (!this.gateway.ready) return { status: "HELD", diamonds: 0, freeCoins: free2() };
        unavailable = true;
      } else deposited = result.value.depositedDiamonds;
    }
    const complete = staffRefillPlan(free2(), 0, true).complete, shortage = !complete;
    const notify = shortage && (!state.shortage || now2 >= state.alertAt + TREASURY_ALERT_INTERVAL_MS);
    this.checkpoint({ version: 1, active: !complete, shortage, alertAt: notify ? now2 : state.alertAt }, now2);
    return {
      status: unavailable ? "HELD" : shortage ? "SHORTAGE" : deposited ? "REFILLED" : "READY",
      diamonds: deposited,
      freeCoins: free2(),
      ...notify ? { notice: `Staff Treasury reserve ${unavailable ? "is unavailable" : "has insufficient ordinary diamonds"}. Free reserve: ${free2()} coins; target: 5000. Existing reward commitments remain protected.` } : {}
    };
  }
};

// source/server-addons/economy/src/runtime/treasury_reserve.ts
var NativeStaffDiamondSource = class {
  constructor(config, access) {
    this.config = config;
    this.access = access;
    this.sourceId = config.sourceId;
  }
  sourceId;
  snapshot() {
    const container2 = this.access.container(this.config);
    if (!container2 || container2.size !== 27) throw Error("Staff reserve must remain a single27-slot chest");
    const slots = [];
    let diamonds2 = 0;
    for (let slot = 0; slot < 27; slot++) {
      const item2 = container2.getItem(slot);
      if (!item2) {
        slots.push(null);
        continue;
      }
      if (!isOrdinaryDiamond(item2) || !Number.isSafeInteger(item2.amount) || item2.amount < 1 || item2.amount > 64) throw Error("Staff chest accepts only ordinary diamonds");
      slots.push(item2.amount);
      diamonds2 += item2.amount;
    }
    const manifest = JSON.stringify({ sourceId: this.sourceId, revision: this.config.revision, slots });
    return { container: container2, slots, manifest, diamonds: diamonds2 };
  }
  inspect() {
    const { diamonds: diamonds2, manifest } = this.snapshot();
    return { diamonds: diamonds2, manifest };
  }
  current() {
    const current2 = this.access.registration();
    if (!current2 || ["version", "revision", "configuredBy", "configuredAt", "sourceId", "dimension", "x", "y", "z"].some((key2) => current2[key2] !== this.config[key2])) throw Error("Staff source registration changed");
  }
  removeDiamonds(count3, expectedManifest) {
    if (!Number.isSafeInteger(count3) || count3 < 1 || count3 > 500) throw Error("Invalid staff chest removal");
    this.current();
    let before = this.snapshot();
    if (before.manifest !== expectedManifest || before.diamonds < count3) return { success: false, removedCount: 0 };
    let remaining = count3;
    for (let slot = 0; slot < 27 && remaining; slot++) {
      const amount = before.slots[slot];
      if (!amount) continue;
      this.current();
      const observed = this.snapshot();
      if (observed.manifest !== before.manifest) throw Error("Staff chest changed during diamond custody");
      const take = Math.min(remaining, amount), next = amount === take ? void 0 : observed.container.getItem(slot).clone();
      if (next) next.amount = amount - take;
      const expected = [...before.slots];
      expected[slot] = amount === take ? null : amount - take;
      observed.container.setItem(slot, next);
      const after = this.snapshot();
      if (JSON.stringify(after.slots) !== JSON.stringify(expected) || after.diamonds !== before.diamonds - take) throw Error("Staff diamond removal readback is uncertain");
      before = after;
      remaining -= take;
    }
    this.current();
    return { success: remaining === 0, removedCount: count3 - remaining };
  }
};

// source/server-addons/economy/src/runtime/staff_reserve_bank.ts
var SITE = "royal:staff_chest_site";
var wait4 = (ticks) => new Promise((resolve) => system17.runTimeout(resolve, ticks));
function inspectStaffReserveSite(platform, point, allowAir = false) {
  const bank = platform.bank.getState();
  if (!bank || bank.structureHash !== BANK_LAYOUT.structureHash || !organizedBankSetupReady(bank) || !bankProtectionReady(bank, BANK_LAYOUT)) throw Error("Finish bank setup and verify current Land Claim/Grave protection first.");
  if (![point.x, point.y, point.z].every(Number.isSafeInteger) || point.x <= bank.bounds.min.x + 1 || point.x >= bank.bounds.max.x - 1 || point.z <= bank.bounds.min.z + 1 || point.z >= bank.bounds.max.z - 1 || point.y < bank.origin.y + 6 || point.y > bank.bounds.max.y - 2) throw Error("Choose a staff-area point inside the bank, with room above and on every side.");
  const registry = readColumnSetup(bank);
  if (registry.columns.some((c) => c.units.some((u) => [u.a, u.b].some((p) => Math.abs(p.x - point.x) <= 1 && Math.abs(p.y - point.y) <= 1 && Math.abs(p.z - point.z) <= 1)))) throw Error("The staff chest must be separate from every customer storage pair.");
  const dimension = world24.getDimension(bank.dimension), block = dimension.getBlock(point);
  if (!block || block.typeId !== "minecraft:chest" && (!allowAir || block.typeId !== "minecraft:air")) throw Error("Choose an empty air cell or an empty ordinary single chest. No blocks are removed.");
  for (const delta of [{ x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 1 }]) {
    const neighbor = dimension.getBlock({ x: point.x + delta.x, y: point.y + delta.y, z: point.z + delta.z });
    if (!neighbor || /chest|hopper|piston|rail/.test(neighbor.typeId)) throw Error("Staff chest neighbors must be loaded and free of chests, extraction or moving blocks.");
  }
  if (!dimension.getBlock({ x: point.x, y: point.y - 1, z: point.z })?.isSolid || dimension.getBlock({ x: point.x, y: point.y + 1, z: point.z })?.typeId !== "minecraft:air") throw Error("The staff chest needs a solid base and one air cell above its lid.");
  const accessible = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }].some((offset) => {
    const p = { x: point.x + offset.x, y: point.y, z: point.z + offset.z };
    return dimension.getBlock(p)?.typeId === "minecraft:air" && dimension.getBlock({ ...p, y: p.y + 1 })?.typeId === "minecraft:air" && dimension.getBlock({ ...p, y: p.y - 1 })?.isSolid;
  });
  if (!accessible) throw Error("Keep one two-block-high staff approach open beside the chest.");
  const carts = dimension.getEntities({ location: point, maxDistance: 3, type: "minecraft:hopper_minecart" });
  if (carts.length) throw Error("Remove extraction carts before registering or using the staff reserve.");
  const container2 = block.typeId === "minecraft:chest" ? block.getComponent("minecraft:inventory")?.container : void 0;
  if (block.typeId === "minecraft:chest" && (!container2 || container2.size !== 27)) throw Error("The staff reserve must be a loaded single27-slot chest.");
  const empty = !container2 || container2.emptySlotsCount === 27;
  return { source: { sourceId: `staff:${bankZoneId(bank)}:${point.x}:${point.y}:${point.z}`, dimension: bank.dimension, x: point.x, y: point.y, z: point.z }, container: container2, empty };
}
function createStaffReserveService(platform, gateway) {
  const service = new StaffTreasuryReserve(gateway, (config) => {
    if (platform.isNativeStaffReserveQualified?.() !== true) return;
    return new NativeStaffDiamondSource(config, { registration: () => service.config(), container: () => {
      const inspected = inspectStaffReserveSite(platform, config);
      if (inspected.source.sourceId !== config.sourceId || inspected.source.dimension !== config.dimension || !inspected.container) throw Error("Registered staff chest identity changed");
      return inspected.container;
    } });
  });
  return service;
}
async function prepareStaffReserveChest(platform, gateway, actor, point, assertAuthorized) {
  assertAuthorized();
  let site = inspectStaffReserveSite(platform, point, true);
  const old = gateway.read(SITE);
  if (old?.phase === "INTENT") throw Error("A staff chest placement is uncertain. Inspect its saved site before attempting another placement.");
  if (site.container) {
    if (!site.empty) throw Error("Register an empty staff chest first, then stock it with ordinary diamonds.");
    return site.source;
  }
  const bank = platform.bank.getState(), bankId = bankZoneId(bank), source = site.source, issuer = "staff_chest_site";
  gateway.transact({ issuer, sequence: gateway.nextSequence(issuer), body: { sourceId: source.sourceId, actor }, now: Date.now() }, (draft) => {
    assertAuthorized();
    const current2 = inspectStaffReserveSite(platform, point, true);
    if (current2.container || current2.source.sourceId !== source.sourceId) throw Error("Staff placement changed before its intent");
    draft.state(SITE, { version: 1, sourceId: source.sourceId, bankId, actor, phase: "INTENT", at: Date.now() });
    return { intent: true };
  });
  assertAuthorized();
  site = inspectStaffReserveSite(platform, point, true);
  if (site.container || site.source.sourceId !== source.sourceId) throw Error("The staff cell changed after its placement intent. No write was attempted.");
  world24.getDimension(source.dimension).getBlock(point).setPermutation(BlockPermutation7.resolve("minecraft:chest", { facing_direction: 2 }));
  await wait4(2);
  assertAuthorized();
  site = inspectStaffReserveSite(platform, point);
  if (!site.container || !site.empty || site.source.sourceId !== source.sourceId) throw Error("Staff chest placement could not be verified; do not repeat it.");
  gateway.transact({ issuer, sequence: gateway.nextSequence(issuer), body: { placed: source.sourceId }, now: Date.now() }, (draft) => {
    assertAuthorized();
    const journal2 = draft.data(SITE);
    if (journal2?.phase !== "INTENT" || journal2.sourceId !== source.sourceId || journal2.bankId !== bankId) throw Error("Staff placement journal changed");
    journal2.phase = "PLACED";
    draft.state(SITE, journal2);
    return { placed: true };
  });
  return source;
}

// source/server-addons/economy/src/gameplay/validation.ts
var SessionManager = class {
  static activeSessions = /* @__PURE__ */ new Map();
  static tokens = /* @__PURE__ */ new Map();
  static nextToken = 0;
  static SESSION_TIMEOUT_MS = 6e4;
  /**
   * Attempts to acquire a form session for a player or player ID.
   * If a prior session timed out (>60s), it is automatically superseded.
   */
  static acquire(playerOrId, formType) {
    const id2 = typeof playerOrId === "string" ? playerOrId : playerOrId?.id;
    if (!id2) return false;
    const existing = this.activeSessions.get(id2);
    const now2 = Date.now();
    if (existing) {
      if (now2 - existing.startedAt > this.SESSION_TIMEOUT_MS) {
        this.activeSessions.delete(id2);
      } else {
        return false;
      }
    }
    this.activeSessions.set(id2, {
      playerId: id2,
      formType,
      startedAt: now2
    });
    this.tokens.set(id2, ++this.nextToken);
    return true;
  }
  /**
   * Releases an active session. Must be called in finally block after form completion/cancellation.
   */
  static release(playerOrId) {
    const id2 = typeof playerOrId === "string" ? playerOrId : playerOrId.id;
    this.activeSessions.delete(id2);
    this.tokens.delete(id2);
  }
  /**
   * Checks whether a player currently has an active session.
   */
  static isBusy(player) {
    const existing = this.activeSessions.get(player.id);
    if (!existing) return false;
    if (Date.now() - existing.startedAt > this.SESSION_TIMEOUT_MS) {
      this.activeSessions.delete(player.id);
      this.tokens.delete(player.id);
      return false;
    }
    return true;
  }
  /** Binds delayed confirmations to the exact acquired session, including when
   * a second session starts in the same millisecond as the first one. */
  static token(player) {
    return this.isBusy(player) ? this.tokens.get(player.id) : void 0;
  }
  static isCurrent(player, token) {
    return token !== void 0 && this.token(player) === token;
  }
};

// source/reviews/competitive-survival-2026-10-28/staff_service.ts
var CHECKPOINT5 = "qualification:competitive_staff";
var FAULT_SCOPE = "staff_reply_loss";
var diamonds = (container2) => Array.from({ length: container2.size }, (_, slot) => container2.getItem(slot)?.amount ?? 0).reduce((sum, count3) => sum + count3, 0);
async function qualifyStaffReserve(platform, player, point, witness, receipt) {
  const gateway = platform.services.gateway, actor = platform.account(player), bank = platform.bank.getState(), dimension = world25.getDimension(bank.dimension), wasMaintenance = platform.bank.isMaintenance();
  assert(dimension.getBlock(point)?.isAir, "Native staff qualification needs a reviewed empty air cell");
  assert(!witness.container.getItem(witness.slot), "Staff named-diamond witness slot must be empty");
  assert(player.playerPermissionLevel === PlayerPermissionLevel3.Operator, "Native staff fixture operator permission missing");
  platform.bank.setMaintenance(player, true);
  platform.isNativeStaffReserveQualified = () => true;
  receipt.staffQualificationOverride = true;
  assert(SessionManager.acquire(player, "native_staff_reserve"), "Native staff fixture could not acquire its real session");
  let token = SessionManager.token(player);
  const guard = () => {
    assert(player.isValid && player.playerPermissionLevel === PlayerPermissionLevel3.Operator && SessionManager.isCurrent(player, token) && platform.bank.isMaintenance() && player.dimension.id === bank.dimension && Math.hypot(player.location.x - point.x, player.location.y - point.y, player.location.z - point.z) <= 8, "Native staff authorization/session changed");
  };
  try {
    player.teleport({ x: point.x + 0.5, y: point.y, z: point.z + 1.5 }, { dimension });
    guard();
    SessionManager.release(player);
    let rejected = false;
    try {
      await prepareStaffReserveChest(platform, gateway, actor, point, guard);
    } catch {
      rejected = true;
    }
    assert(rejected && dimension.getBlock(point)?.isAir, "A revoked staff session changed the native site");
    assert(SessionManager.acquire(player, "native_staff_reserve_confirm"), "Native staff fixture could not reacquire session");
    token = SessionManager.token(player);
    rejected = false;
    try {
      await prepareStaffReserveChest(platform, gateway, actor, point, () => {
        throw Error("EXPECTED_AUTHORIZATION_DENIED");
      });
    } catch {
      rejected = true;
    }
    assert(rejected && dimension.getBlock(point)?.isAir, "Denied staff authorization changed the native site");
    const source = await prepareStaffReserveChest(platform, gateway, actor, point, guard), site = inspectStaffReserveSite(platform, point);
    assert(site.container?.size === 27 && site.empty, "Native one-cell staff placement was not an empty single chest");
    const service = createStaffReserveService(platform, gateway), config = service.configure(actor, source, 0, Date.now(), guard), container2 = site.container;
    receipt.checks.nativeStaffReserveSitePlacement = true;
    receipt.checks.nativeStaffReservePermissionAndSession = true;
    const named = new ItemStack11("minecraft:diamond", 1);
    named.nameTag = "Staff qualification original: never backing";
    named.setLore(["Retain this named native original"]);
    container2.setItem(9, named);
    const backingBefore = platform.engine.getLedger().reserveDiamonds, freeBefore = platform.engine.getLedger().publicHolds.get("royal:free")?.coins ?? 0;
    assert(freeBefore < 1e3, "Native staff refill fixture requires the real trigger below1000");
    const refused = service.tick(Date.now());
    assert(refused.status === "HELD" && container2.getItem(9)?.nameTag === named.nameTag && platform.engine.getLedger().reserveDiamonds === backingBefore, "Named native diamond was consumed or minted backing");
    container2.moveItem(9, witness.slot, witness.container);
    assert(!container2.getItem(9), "Named native witness transfer left a second original");
    receipt.checks.nativeStaffReserveNamedDiamondExcluded = true;
    for (let slot = 0; slot < 9; slot++) container2.setItem(slot, new ItemStack11("minecraft:diamond", 64));
    const needed = Math.ceil((5e3 - freeBefore) / 10), refilled = service.tick(Date.now());
    assert(needed <= 500 && refilled.diamonds === needed && refilled.freeCoins >= 5e3 && refilled.freeCoins <= 5009 && diamonds(container2) === 576 - needed && platform.engine.getLedger().reserveDiamonds === backingBefore + needed, "Native staff refill did not conserve actual diamond backing and free Treasury target");
    assert(service.tick(Date.now()).diamonds === 0 && diamonds(container2) === 576 - needed, "Native ready reserve consumed diamonds twice");
    receipt.checks.nativeStaffReserveActualDiamondBacking = true;
    const faultActor = "qualification_staff_fault", fault = new EconomyEngine(new QualificationStorage(FAULT_SCOPE), {}, {}, { storageBackend: "cow" });
    assert(fault.initialize().ok, "Native staff fault economy failed to initialize");
    fault.getOrCreateAccount(faultActor, faultActor);
    let writes = 0;
    const wrapped = { size: container2.size, getItem: (slot) => container2.getItem(slot), setItem: (slot, item2) => {
      container2.setItem(slot, item2);
      writes++;
      throw Error("EXPECTED_NATIVE_STAFF_REPLY_LOSS");
    } };
    const native = new NativeStaffDiamondSource(config, { registration: () => service.config(), container: () => wrapped }), before = diamonds(container2);
    const uncertain = fault.depositRoyalDiamonds(faultActor, 5, 1, native);
    assert(!uncertain.ok && uncertain.error.code === "QUARANTINE_ERROR" && writes === 1 && diamonds(container2) === before - 5 && fault.getLedger().reserveDiamonds === 0 && fault.getFencedOpIds().length === 1, "Lost native staff write did not hold without creating unsupported coins");
    assert(!fault.depositRoyalDiamonds(faultActor, 5, 2, native).ok && writes === 1, "Fenced native staff operation retried custody");
    receipt.checks.nativeStaffReserveUncertainHeld = true;
    receipt.staffLostReplyInjected = true;
    const checkpoint = { version: 1, config, remaining: diamonds(container2), backing: platform.engine.getLedger().reserveDiamonds, freeCoins: refilled.freeCoins, namedIdentity: displaySampleIdentity(witness.container.getItem(witness.slot)), witness: { dimension: witness.dimension, x: witness.x, y: witness.y, z: witness.z, slot: witness.slot }, faultActor, faultOperations: fault.getFencedOpIds() };
    world25.setDynamicProperty(CHECKPOINT5, JSON.stringify(checkpoint));
    assert(world25.getDynamicProperty(CHECKPOINT5) === JSON.stringify(checkpoint), "Native staff checkpoint did not persist");
    receipt.staffCheckpoint = checkpoint;
    assert(platform.engine.getDiagnostics().invariantHolds && fault.getDiagnostics().invariantHolds, "Native staff qualification changed coin conservation");
  } finally {
    SessionManager.release(player);
    if (player.isValid) platform.bank.setMaintenance(player, wasMaintenance);
  }
}

// source/reviews/competitive-survival-2026-10-28/competitive_market_capture.ts
system18.run(async () => {
  const receipt = { probe: "competitive-integrated-v1", phase: "competitive_market_capture", status: "FAIL", checks: {}, errors: [], clientTested: false, fixtureOnly: true };
  const players = [];
  try {
    const dimension = world26.getDimension("minecraft:overworld");
    await world26.tickingAreaManager.createTickingArea("competitive_market", { dimension, from: { x: -32, y: 60, z: -32 }, to: { x: 79, y: 127, z: 79 } });
    await wait(3);
    configureBankLayout(BANK_LAYOUT);
    const platform = createPlatform(), bank = platform.bank.getState();
    assert(bank && platform.engine.getBankCommission()?.commissioned, "Use the exact stopped commissioned disposable bank seed");
    const registry = readColumnSetup(bank);
    assert(registry.phase === "READY" && registry.columns.length === 40, "Disposable market seed lost its forty verified bays");
    for (let i = 0; i < 2; i++) {
      const player = gameTest.spawnSimulatedPlayer({ dimension, x: 16 + i * 2, y: 82, z: 18 }, `CompetitiveMarket${i}`, GameMode.Creative);
      players.push(player);
    }
    await wait(3);
    const [seller, buyer] = players;
    assert(seller.playerPermissionLevel === PlayerPermissionLevel4.Operator, "Native fixture operator permission missing");
    requestBankProtection(bank, false, BANK_LAYOUT);
    await wait(22);
    assert(bankProtectionReady(bank, BANK_LAYOUT), "Current native Land Claim/Grave bank acknowledgement missing");
    platform.bank.setMaintenance(seller, false);
    const witness = (x) => {
      const point = { x, y: 82, z: 48 }, block = dimension.getBlock(point);
      assert(block?.isAir, "Native witness would overwrite an existing block");
      block.setPermutation(BlockPermutation8.resolve("minecraft:chest", { facing_direction: 2 }));
      const container2 = block.getComponent("minecraft:inventory").container;
      assert(container2.size === 27 && container2.emptySlotsCount === 27, "Native witness is not an empty independent single chest");
      return { container: container2, dimension: dimension.id, ...point };
    };
    const catalog = witness(48), recovery = witness(51), cache = witness(54), sample = witness(57);
    await wait(2);
    receipt.stage = "193-arrow";
    await qualifyNative193(platform, seller, buyer, registry.columns[2].stallId, { ...sample, slot: 0 }, receipt);
    receipt.stage = "six-component-catalog";
    await qualifyCatalogService(platform, seller, buyer, receipt);
    checkpointCatalogOriginals(buyer, catalog, receipt, seller);
    receipt.stage = "catalog-recovery";
    await qualifyCatalogRecovery(platform, seller, buyer, [registry.columns[3].stallId, registry.columns[4].stallId], recovery, receipt);
    receipt.stage = "cache";
    qualifyNativeCaches(platform, seller, cache, receipt);
    receipt.stage = "placeable-cache";
    await qualifyPlaceableCache(platform, seller, receipt);
    receipt.stage = "staff-reserve";
    await qualifyStaffReserve(platform, seller, { x: bank.origin.x + 13, y: bank.origin.y + 20, z: bank.origin.z + 17 }, { ...sample, slot: 1 }, receipt);
    const accounts = { seller: platform.account(seller), buyer: platform.account(buyer) };
    world26.setDynamicProperty("qualification:competitive_market_accounts", JSON.stringify(accounts));
    receipt.accounts = accounts;
    assert(platform.engine.getDiagnostics().invariantHolds, "Integrated native market failed financial conservation");
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
    receipt.errorStack = error?.stack;
  } finally {
    for (const player of players) try {
      player.disconnect();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
