/**
 * Lottery Schedule & America/Chicago Civil Calendar Helper
 *
 * AUTHORIZED bounded calendar/schedule utility for the daily 100-coin lottery.
 *
 * SPECIFICATION & INVARIANTS:
 * - Timezone: America/Chicago (US Central Standard Time CST / Central Daylight Time CDT).
 * - Target draw time: 22:00:00.000 local Chicago time daily.
 * - Countdown start time: 21:59:00.000 local Chicago time (exact 60-second window).
 * - Exactly one lottery opportunity per Chicago civil calendar date (YYYY-MM-DD).
 * - Zero runtime dependencies on Node.js, Minecraft BDS APIs, or host Intl.
 *   Suitable for headless BDS JS execution (e.g. QuickJS / Chakra).
 * - Supported horizon: 2020-01-01 through 2099-12-31 (explicitly bounded, fails closed outside).
 * - Modern US DST rules (Energy Policy Act of 2005):
 *     - Starts: Second Sunday in March at 02:00 CST (08:00 UTC) -> clocks advance to 03:00 CDT.
 *     - Ends:   First Sunday in November at 02:00 CDT (07:00 UTC) -> clocks fall back to 01:00 CST.
 * - Current 21:59 window opens only until 22:00 deadline.
 * - Missed unstarted window (e.g. during server downtime) waits for the next night; NO catch-up draws.
 * - Dedicated dedup checkpoint: callers persist `lastAttemptedDateKey` atomically on first
 *   scheduled daily check (at 21:59 Chicago time) - even if underfunded or insufficient participants -
 *   not only on prize reservation. This prevents same-minute later funding from retrying the date,
 *   and prevents duplicate draws or re-opening on restart/clock skew.
 * - Clock skew / regression contract: if system clock steps backward such that current Chicago
 *   date key is less than `lastAttemptedDateKey`, schedule evaluation flags CLOCK_REGRESSION and
 *   refuses to open.
 * - Pure helper: NO economic side-effects, NO storage writes, NO balance alterations.
 */

// ============================================================================
// Constants & Configuration
// ============================================================================

export const LOTTERY_TIMEZONE = 'America/Chicago' as const;

export const LOTTERY_MIN_SUPPORTED_YEAR = 2020;
export const LOTTERY_MAX_SUPPORTED_YEAR = 2099;

/** 2020-01-01T00:00:00 CST in UTC epoch milliseconds (2020-01-01T06:00:00.000Z) */
export const LOTTERY_MIN_SUPPORTED_EPOCH_MS = 1577858400000;

/** 2099-12-31T23:59:59.999 CST in UTC epoch milliseconds (2100-01-01T05:59:59.999Z) */
export const LOTTERY_MAX_SUPPORTED_EPOCH_MS = 4102466399999;

export const LOTTERY_COUNTDOWN_DURATION_MS = 60_000; // 60 seconds

export const LOTTERY_COUNTDOWN_START_HOUR = 21;
export const LOTTERY_COUNTDOWN_START_MINUTE = 59;
export const LOTTERY_COUNTDOWN_START_SECOND = 0;

export const LOTTERY_TARGET_DRAW_HOUR = 22;
export const LOTTERY_TARGET_DRAW_MINUTE = 0;
export const LOTTERY_TARGET_DRAW_SECOND = 0;

export const CST_OFFSET_MINUTES = -360; // UTC-6
export const CDT_OFFSET_MINUTES = -300; // UTC-5
export const CST_OFFSET_MS = CST_OFFSET_MINUTES * 60_000; // -21,600,000 ms
export const CDT_OFFSET_MS = CDT_OFFSET_MINUTES * 60_000; // -18,000,000 ms

// ============================================================================
// Errors
// ============================================================================

export class LotteryScheduleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LotteryScheduleError';
  }
}

export class LotteryScheduleHorizonError extends LotteryScheduleError {
  constructor(message: string) {
    super(message);
    this.name = 'LotteryScheduleHorizonError';
  }
}

// ============================================================================
// Types & Interfaces
// ============================================================================

export interface ChicagoCivilDateTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly millisecond: number;
  readonly isDst: boolean;
  readonly offsetMinutes: number; // -300 for CDT, -360 for CST
  readonly dateKey: string;        // 'YYYY-MM-DD'
  readonly timeString: string;     // 'HH:MM:SS'
  readonly isoString: string;      // 'YYYY-MM-DDTHH:MM:SS.sss-05:00'
}

export interface LotteryDailyOpportunity {
  /** Stable Chicago calendar date key: YYYY-MM-DD */
  readonly dateKey: string;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  /** UTC epoch milliseconds for 21:59:00.000 local Chicago civil time */
  readonly countdownStartEpochMs: number;
  /** UTC epoch milliseconds for 22:00:00.000 local Chicago civil time (closing deadline) */
  readonly drawTargetEpochMs: number;
  /** Whether Chicago is in Daylight Saving Time (CDT) on this evening */
  readonly isDst: boolean;
  /** Offset in minutes (-300 or -360) */
  readonly offsetMinutes: number;
}

export type LotteryScheduleStatus =
  | 'BEFORE_WINDOW'    // Current time is before 21:59 local Chicago time today
  | 'WINDOW_ACTIVE'    // Inside the 21:59:00 - 21:59:59.999 window, eligible to start countdown
  | 'ALREADY_ATTEMPTED'// Inside or after window, caller already attempted scheduled check today
  | 'ALREADY_CONSUMED' // Deprecated backward-compatible alias for ALREADY_ATTEMPTED
  | 'MISSED_WINDOW'    // At or after 22:00:00 local, unstarted window missed, waits for next night
  | 'AFTER_WINDOW'     // At or after 22:00:00 local, and today's opportunity was already attempted
  | 'CLOCK_REGRESSION';// Current civil date is older than lastAttemptedDateKey (clock stepped backward)

export interface LotteryScheduleEvaluation {
  readonly nowUtcMs: number;
  readonly nowCivil: ChicagoCivilDateTime;
  readonly status: LotteryScheduleStatus;
  readonly isWindowOpen: boolean;
  readonly isWindowMissed: boolean;
  readonly isAlreadyAttempted: boolean;
  /** @deprecated Backward-compatible alias for isAlreadyAttempted */
  readonly isAlreadyConsumed: boolean;
  readonly clockRegression: boolean;
  readonly currentOpportunity: LotteryDailyOpportunity;
  /** Next upcoming opportunity, or null if beyond the supported horizon (e.g. at end of 2099-12-31) */
  readonly nextOpportunity: LotteryDailyOpportunity | null;
  readonly remainingCountdownMs: number | null;
}

// ============================================================================
// Validation & Formatting Helpers
// ============================================================================

export function isValidEpoch(epochMs: number): boolean {
  return (
    Number.isSafeInteger(epochMs) &&
    epochMs >= LOTTERY_MIN_SUPPORTED_EPOCH_MS &&
    epochMs <= LOTTERY_MAX_SUPPORTED_EPOCH_MS
  );
}

export function assertValidEpoch(epochMs: number, context: string = 'epochMs'): void {
  if (!Number.isSafeInteger(epochMs)) {
    throw new LotteryScheduleError(`${context} must be a safe integer: ${epochMs}`);
  }
  if (epochMs < LOTTERY_MIN_SUPPORTED_EPOCH_MS || epochMs > LOTTERY_MAX_SUPPORTED_EPOCH_MS) {
    throw new LotteryScheduleHorizonError(
      `${context} ${epochMs} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_EPOCH_MS}, ${LOTTERY_MAX_SUPPORTED_EPOCH_MS}] (years 2020-2099)`
    );
  }
}

const DATE_KEY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDateKey(dateKey: string): { year: number; month: number; day: number } {
  if (typeof dateKey !== 'string') {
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

export function isValidDateKey(dateKey: string): boolean {
  try {
    parseDateKey(dateKey);
    return true;
  } catch {
    return false;
  }
}

export function assertValidDateKey(dateKey: string): void {
  parseDateKey(dateKey);
}

export function formatDateKey(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ============================================================================
// Pure Gregorian Calendar Algorithms (Howard Hinnant Algorithm)
// ============================================================================

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
}

export function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 1: return 31;
    case 2: return isLeapYear(year) ? 29 : 28;
    case 3: return 31;
    case 4: return 30;
    case 5: return 31;
    case 6: return 30;
    case 7: return 31;
    case 8: return 31;
    case 9: return 30;
    case 10: return 31;
    case 11: return 30;
    case 12: return 31;
    default:
      throw new LotteryScheduleError(`Invalid month: ${month}`);
  }
}

/**
 * Days from Unix Epoch (1970-01-01) for a given civil Gregorian date.
 */
export function civilToDays(year: number, month: number, day: number): number {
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

/**
 * Converts days from Unix Epoch (1970-01-01) to civil Gregorian date.
 */
export function daysToCivil(days: number): { year: number; month: number; day: number } {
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
    day: d,
  };
}

/**
 * Day of week for civil date: 0 = Sunday, 1 = Monday, ..., 6 = Saturday.
 */
export function dayOfWeek(year: number, month: number, day: number): number {
  const days = civilToDays(year, month, day);
  return ((days + 4) % 7 + 7) % 7;
}

/**
 * Second Sunday of March (day of month, 8..14).
 */
export function getSecondSundayOfMarch(year: number): number {
  const dow = dayOfWeek(year, 3, 1);
  const firstSunday = 1 + ((7 - dow) % 7);
  return firstSunday + 7;
}

/**
 * First Sunday of November (day of month, 1..7).
 */
export function getFirstSundayOfNovember(year: number): number {
  const dow = dayOfWeek(year, 11, 1);
  return 1 + ((7 - dow) % 7);
}

/**
 * Returns UTC epoch milliseconds for the two DST transition instants in America/Chicago for a given year:
 * 1. springStartUtcMs: Second Sunday in March at 02:00:00 CST (08:00:00 UTC).
 * 2. fallEndUtcMs: First Sunday in November at 02:00:00 CDT (07:00:00 UTC).
 */
export function getDstTransitionsForYear(year: number): { springStartUtcMs: number; fallEndUtcMs: number } {
  if (year < LOTTERY_MIN_SUPPORTED_YEAR || year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Year ${year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  const springDay = getSecondSundayOfMarch(year);
  const springStartUtcMs = civilToDays(year, 3, springDay) * 86_400_000 + 8 * 3_600_000;

  const fallDay = getFirstSundayOfNovember(year);
  const fallEndUtcMs = civilToDays(year, 11, fallDay) * 86_400_000 + 7 * 3_600_000;

  return { springStartUtcMs, fallEndUtcMs };
}

/**
 * Determines whether an absolute UTC epoch falls within America/Chicago Daylight Saving Time (CDT).
 */
export function isChicagoDst(epochMs: number): boolean {
  assertValidEpoch(epochMs, 'epochMs');
  const approxDays = Math.floor(epochMs / 86_400_000);
  const approxYear = daysToCivil(approxDays).year;
  const year = Math.max(LOTTERY_MIN_SUPPORTED_YEAR, Math.min(LOTTERY_MAX_SUPPORTED_YEAR, approxYear));
  const { springStartUtcMs, fallEndUtcMs } = getDstTransitionsForYear(year);

  return epochMs >= springStartUtcMs && epochMs < fallEndUtcMs;
}

/**
 * Returns the America/Chicago timezone offset in minutes at the given UTC epoch:
 * -300 for CDT (UTC-5), -360 for CST (UTC-6).
 */
export function getChicagoOffsetMinutes(epochMs: number): number {
  return isChicagoDst(epochMs) ? CDT_OFFSET_MINUTES : CST_OFFSET_MINUTES;
}

// ============================================================================
// UTC Epoch <-> America/Chicago Civil Date Converters
// ============================================================================

/**
 * Converts a UTC epoch millisecond timestamp to local America/Chicago civil date and time.
 * Pure deterministic arithmetic; does not use Intl or host environment timezone.
 */
export function utcEpochToChicagoCivil(epochMs: number): ChicagoCivilDateTime {
  assertValidEpoch(epochMs, 'epochMs');
  const isDst = isChicagoDst(epochMs);
  const offsetMinutes = isDst ? CDT_OFFSET_MINUTES : CST_OFFSET_MINUTES;
  const offsetMs = offsetMinutes * 60_000;

  const localEpochMs = epochMs + offsetMs;
  const localDays = Math.floor(localEpochMs / 86_400_000);
  let msOfDay = localEpochMs - localDays * 86_400_000;
  if (msOfDay < 0) msOfDay += 86_400_000;

  const hour = Math.floor(msOfDay / 3_600_000);
  const remHour = msOfDay % 3_600_000;
  const minute = Math.floor(remHour / 60_000);
  const remMin = remHour % 60_000;
  const second = Math.floor(remMin / 1000);
  const millisecond = remMin % 1000;

  const civil = daysToCivil(localDays);
  const dateKey = formatDateKey(civil.year, civil.month, civil.day);

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  const timeString = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
  const tzOffsetSuffix = isDst ? '-05:00' : '-06:00';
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
    isoString,
  };
}

/**
 * Converts America/Chicago local civil date and time components to an absolute UTC epoch.
 * For ambiguous repeated hours during fall back, preferDst controls resolution (default true -> CDT).
 * For non-existent hours during spring forward, throws LotteryScheduleError.
 */
export function chicagoCivilToUtcEpoch(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number = 0,
  millisecond: number = 0,
  preferDst: boolean = true
): { epochMs: number; isDst: boolean; offsetMinutes: number } {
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
  if (
    hour < 0 || hour > 23 ||
    minute < 0 || minute > 59 ||
    second < 0 || second > 59 ||
    millisecond < 0 || millisecond > 999
  ) {
    throw new LotteryScheduleError(`Invalid time components: ${hour}:${minute}:${second}.${millisecond}`);
  }

  const baseLocalMs =
    civilToDays(year, month, day) * 86_400_000 +
    hour * 3_600_000 +
    minute * 60_000 +
    second * 1000 +
    millisecond;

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
    return preferDst
      ? { epochMs: candidateCdtUtc, isDst: true, offsetMinutes: CDT_OFFSET_MINUTES }
      : { epochMs: candidateCstUtc, isDst: false, offsetMinutes: CST_OFFSET_MINUTES };
  }
  throw new LotteryScheduleError(
    `Civil time ${year}-${month}-${day} ${hour}:${minute}:${second} does not exist in America/Chicago due to DST spring forward.`
  );
}

// ============================================================================
// Lottery Opportunity & Window Utilities
// ============================================================================

/**
 * Returns the exact daily lottery opportunity for a Chicago civil date (YYYY-MM-DD or {year, month, day}).
 */
export function getLotteryOpportunityForDate(
  dateInput: string | { year: number; month: number; day: number }
): LotteryDailyOpportunity {
  const { year, month, day } = typeof dateInput === 'string' ? parseDateKey(dateInput) : dateInput;
  if (year < LOTTERY_MIN_SUPPORTED_YEAR || year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Year ${year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  const dateKey = formatDateKey(year, month, day);

  // 21:59:00.000 local Chicago time (countdown start)
  const startConv = chicagoCivilToUtcEpoch(
    year,
    month,
    day,
    LOTTERY_COUNTDOWN_START_HOUR,
    LOTTERY_COUNTDOWN_START_MINUTE,
    LOTTERY_COUNTDOWN_START_SECOND,
    0
  );

  // 22:00:00.000 local Chicago time (target draw deadline)
  const drawConv = chicagoCivilToUtcEpoch(
    year,
    month,
    day,
    LOTTERY_TARGET_DRAW_HOUR,
    LOTTERY_TARGET_DRAW_MINUTE,
    LOTTERY_TARGET_DRAW_SECOND,
    0
  );

  // Invariant verification: draw target must be exactly start + 60,000 ms
  if (drawConv.epochMs - startConv.epochMs !== LOTTERY_COUNTDOWN_DURATION_MS) {
    throw new LotteryScheduleError(
      `Lottery opportunity duration invariant violation on ${dateKey}: expected ${LOTTERY_COUNTDOWN_DURATION_MS}ms, got ${drawConv.epochMs - startConv.epochMs}ms`
    );
  }

  return {
    dateKey,
    year,
    month,
    day,
    countdownStartEpochMs: startConv.epochMs,
    drawTargetEpochMs: drawConv.epochMs,
    isDst: startConv.isDst,
    offsetMinutes: startConv.offsetMinutes,
  };
}

/**
 * Shifts a Chicago dateKey by dayDelta days (+1 for tomorrow, -1 for yesterday).
 */
export function shiftDateKey(dateKey: string, dayDelta: number): string {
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

/**
 * Evaluates the authoritative schedule state at `nowUtcMs` against the optional caller dedup checkpoint `lastAttemptedDateKey`.
 *
 * CALLER CONTRACTS & INVARIANTS:
 * 1. Dedup Checkpoint & Atomic Attempt:
 *    When the caller performs its first scheduled daily check at 21:59 for date D, it must atomically persist
 *    `lastAttemptedDateKey = D` regardless of whether funding/participation requirements are met or whether
 *    a countdown/prize reservation is started. Passing `lastAttemptedDateKey` ensures this helper will return
 *    `ALREADY_ATTEMPTED` for date D, preventing same-minute retry on later funding, preventing double-draws,
 *    and preventing re-opening on server restart or clock jitter.
 * 2. Unstarted Missed Opportunity:
 *    If `nowUtcMs >= drawTargetEpochMs` (past 22:00) and date D was not attempted/started, the opportunity is
 *    missed (`isWindowMissed = true`). Per approved policy, missed unstarted opportunities wait for the
 *    next night (`nextOpportunity = tomorrow`); NO catch-up draw is permitted.
 * 3. Countdown Window:
 *    The window is open (`isWindowOpen = true`, status `WINDOW_ACTIVE`) strictly between 21:59:00.000
 *    and 21:59:59.999 Chicago civil time (`nowUtcMs >= countdownStart && nowUtcMs < drawTarget`).
 *    At or after 22:00:00.000, `isWindowOpen` is false.
 * 4. Backward Clock Regression:
 *    If system time steps backward such that `nowCivil.dateKey < lastAttemptedDateKey`, this helper
 *    flags `clockRegression = true`, status `CLOCK_REGRESSION`, and refuses to open the window.
 * 5. Ticket Purchases:
 *    Ticket purchases may continue during an active countdown until `drawTargetEpochMs`. Callers check
 *    `canAcceptTicketPurchase(nowUtcMs, drawTargetEpochMs)`.
 */
export function evaluateLotterySchedule(
  nowUtcMs: number,
  lastAttemptedDateKey?: string | null
): LotteryScheduleEvaluation {
  assertValidEpoch(nowUtcMs, 'nowUtcMs');

  if (lastAttemptedDateKey != null) {
    assertValidDateKey(lastAttemptedDateKey);
  }

  const nowCivil = utcEpochToChicagoCivil(nowUtcMs);
  const todayOpportunity = getLotteryOpportunityForDate({
    year: nowCivil.year,
    month: nowCivil.month,
    day: nowCivil.day,
  });

  const getTomorrowOpportunity = (): LotteryDailyOpportunity | null => {
    try {
      const tomorrowDateKey = shiftDateKey(todayOpportunity.dateKey, 1);
      return getLotteryOpportunityForDate(tomorrowDateKey);
    } catch (err) {
      if (err instanceof LotteryScheduleHorizonError) {
        return null;
      }
      throw err;
    }
  };

  const clockRegression = lastAttemptedDateKey != null && todayOpportunity.dateKey < lastAttemptedDateKey;
  const isAlreadyAttempted =
    lastAttemptedDateKey != null &&
    (todayOpportunity.dateKey === lastAttemptedDateKey || todayOpportunity.dateKey < lastAttemptedDateKey);

  let status: LotteryScheduleStatus;
  let isWindowOpen = false;
  let isWindowMissed = false;
  let nextOpportunity: LotteryDailyOpportunity | null = null;
  let remainingCountdownMs: number | null = null;

  if (clockRegression) {
    status = 'CLOCK_REGRESSION';
    isWindowOpen = false;
    isWindowMissed = false;
    try {
      const nextLegitDateKey = shiftDateKey(lastAttemptedDateKey!, 1);
      nextOpportunity = getLotteryOpportunityForDate(nextLegitDateKey);
    } catch (err) {
      if (err instanceof LotteryScheduleHorizonError) {
        nextOpportunity = null;
      } else {
        throw err;
      }
    }
  } else if (nowUtcMs < todayOpportunity.countdownStartEpochMs) {
    status = 'BEFORE_WINDOW';
    isWindowOpen = false;
    isWindowMissed = false;
    nextOpportunity = todayOpportunity;
  } else if (nowUtcMs < todayOpportunity.drawTargetEpochMs) {
    if (isAlreadyAttempted) {
      status = 'ALREADY_ATTEMPTED';
      isWindowOpen = false;
      isWindowMissed = false;
      nextOpportunity = getTomorrowOpportunity();
    } else {
      status = 'WINDOW_ACTIVE';
      isWindowOpen = true;
      isWindowMissed = false;
      remainingCountdownMs = todayOpportunity.drawTargetEpochMs - nowUtcMs;
      nextOpportunity = getTomorrowOpportunity();
    }
  } else {
    if (isAlreadyAttempted) {
      status = 'AFTER_WINDOW';
      isWindowOpen = false;
      isWindowMissed = false;
    } else {
      status = 'MISSED_WINDOW';
      isWindowOpen = false;
      isWindowMissed = true;
    }
    nextOpportunity = getTomorrowOpportunity();
  }

  return {
    nowUtcMs,
    nowCivil,
    status,
    isWindowOpen,
    isWindowMissed,
    isAlreadyAttempted,
    isAlreadyConsumed: isAlreadyAttempted,
    clockRegression,
    currentOpportunity: todayOpportunity,
    nextOpportunity,
    remainingCountdownMs,
  };
}

/**
 * Returns the next upcoming lottery opportunity for a given time, or null if beyond the supported horizon.
 * Fails closed (returns null) when no future opportunity exists within the horizon.
 */
export function getNextLotteryOpportunity(
  nowUtcMs: number,
  lastAttemptedDateKey?: string | null
): LotteryDailyOpportunity | null {
  return evaluateLotterySchedule(nowUtcMs, lastAttemptedDateKey).nextOpportunity;
}

/**
 * Pure ticket-admission gate: checks if current epoch is strictly before the closing deadline.
 * At or after drawDeadlineEpochMs, returns false.
 */
export function canAcceptTicketPurchase(nowUtcMs: number, drawDeadlineEpochMs: number): boolean {
  if (!Number.isSafeInteger(nowUtcMs) || !Number.isSafeInteger(drawDeadlineEpochMs)) {
    return false;
  }
  return nowUtcMs < drawDeadlineEpochMs;
}
