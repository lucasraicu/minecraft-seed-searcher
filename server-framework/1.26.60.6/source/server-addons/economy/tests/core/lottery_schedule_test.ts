import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOTTERY_TIMEZONE,
  LOTTERY_MIN_SUPPORTED_YEAR,
  LOTTERY_MAX_SUPPORTED_YEAR,
  LOTTERY_MIN_SUPPORTED_EPOCH_MS,
  LOTTERY_MAX_SUPPORTED_EPOCH_MS,
  LOTTERY_COUNTDOWN_DURATION_MS,
  CST_OFFSET_MINUTES,
  CDT_OFFSET_MINUTES,
  LotteryScheduleError,
  LotteryScheduleHorizonError,
  isLeapYear,
  getDaysInMonth,
  civilToDays,
  daysToCivil,
  dayOfWeek,
  getSecondSundayOfMarch,
  getFirstSundayOfNovember,
  getDstTransitionsForYear,
  isChicagoDst,
  getChicagoOffsetMinutes,
  utcEpochToChicagoCivil,
  chicagoCivilToUtcEpoch,
  getLotteryOpportunityForDate,
  shiftDateKey,
  evaluateLotterySchedule,
  getNextLotteryOpportunity,
  canAcceptTicketPurchase,
  isValidEpoch,
  parseDateKey,
  formatDateKey,
} from '../../src/core/lottery_schedule.js';

/**
 * Independent reference helper using Node's built-in Intl.DateTimeFormat
 * with 'America/Chicago' timezone.
 */
function getIntlChicagoReference(epochMs: number): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateKey: string;
  isDst: boolean;
  offsetMinutes: number;
} {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  });
  const parts = dtf.formatToParts(new Date(epochMs));
  const partMap: Record<string, string> = {};
  for (const part of parts) {
    partMap[part.type] = part.value;
  }
  const year = parseInt(partMap.year, 10);
  const month = parseInt(partMap.month, 10);
  const day = parseInt(partMap.day, 10);
  let hour = parseInt(partMap.hour, 10);
  if (hour === 24) hour = 0;
  const minute = parseInt(partMap.minute, 10);
  const second = parseInt(partMap.second, 10);

  // Derive offsetMinutes mathematically from local civil time vs UTC epoch
  const localAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const diffMs = localAsUtcMs - epochMs;
  const offsetMinutes = Math.round(diffMs / 60_000);
  const isDst = offsetMinutes === CDT_OFFSET_MINUTES;

  const dateKey = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateKey,
    isDst,
    offsetMinutes,
  };
}

describe('Gregorian Calendar & Leap Year Primitives', () => {
  it('correctly identifies leap years across 4, 100, and 400 year rules', () => {
    assert.equal(isLeapYear(2020), true);
    assert.equal(isLeapYear(2021), false);
    assert.equal(isLeapYear(2022), false);
    assert.equal(isLeapYear(2023), false);
    assert.equal(isLeapYear(2024), true);
    assert.equal(isLeapYear(2028), true);
    assert.equal(isLeapYear(2096), true);
    assert.equal(isLeapYear(2100), false); // Century non-leap
    assert.equal(isLeapYear(2000), true);  // 400-year leap
  });

  it('returns correct days per month in leap and non-leap years', () => {
    assert.equal(getDaysInMonth(2024, 1), 31);
    assert.equal(getDaysInMonth(2024, 2), 29); // Leap
    assert.equal(getDaysInMonth(2023, 2), 28); // Non-leap
    assert.equal(getDaysInMonth(2024, 3), 31);
    assert.equal(getDaysInMonth(2024, 4), 30);
    assert.equal(getDaysInMonth(2024, 5), 31);
    assert.equal(getDaysInMonth(2024, 6), 30);
    assert.equal(getDaysInMonth(2024, 7), 31);
    assert.equal(getDaysInMonth(2024, 8), 31);
    assert.equal(getDaysInMonth(2024, 9), 30);
    assert.equal(getDaysInMonth(2024, 10), 31);
    assert.equal(getDaysInMonth(2024, 11), 30);
    assert.equal(getDaysInMonth(2024, 12), 31);
    assert.throws(() => getDaysInMonth(2024, 0), LotteryScheduleError);
    assert.throws(() => getDaysInMonth(2024, 13), LotteryScheduleError);
  });

  it('performs lossless civilToDays and daysToCivil roundtrips', () => {
    const testDates = [
      { year: 2020, month: 1, day: 1 },
      { year: 2020, month: 2, day: 29 },
      { year: 2021, month: 2, day: 28 },
      { year: 2021, month: 3, day: 1 },
      { year: 2024, month: 2, day: 29 },
      { year: 2026, month: 10, day: 25 },
      { year: 2099, month: 12, day: 31 },
    ];
    for (const d of testDates) {
      const days = civilToDays(d.year, d.month, d.day);
      const civil = daysToCivil(days);
      assert.deepEqual(civil, d, `Roundtrip failed for ${JSON.stringify(d)}`);
    }
  });

  it('computes accurate dayOfWeek matching known calendar dates', () => {
    // 1970-01-01 was Thursday (4)
    assert.equal(dayOfWeek(1970, 1, 1), 4);
    // 2024-02-29 was Thursday (4)
    assert.equal(dayOfWeek(2024, 2, 29), 4);
    // 2026-10-25 is Sunday (0)
    assert.equal(dayOfWeek(2026, 10, 25), 0);
  });

  it('formats date keys with proper zero-padding', () => {
    assert.equal(formatDateKey(2026, 3, 5), '2026-03-05');
    assert.equal(formatDateKey(2026, 10, 25), '2026-10-25');
  });
});

describe('America/Chicago Modern US DST Calculation', () => {
  it('exposes correct timezone and horizon constants', () => {
    assert.equal(LOTTERY_TIMEZONE, 'America/Chicago');
    assert.equal(LOTTERY_MIN_SUPPORTED_YEAR, 2020);
    assert.equal(LOTTERY_MAX_SUPPORTED_YEAR, 2099);
  });

  it('correctly determines isChicagoDst and offset minutes', () => {
    // Summer (July) -> CDT
    const summerUtc = Date.UTC(2026, 6, 4, 18, 0, 0);
    assert.equal(isChicagoDst(summerUtc), true);
    assert.equal(getChicagoOffsetMinutes(summerUtc), CDT_OFFSET_MINUTES);

    // Winter (December) -> CST
    const winterUtc = Date.UTC(2026, 11, 25, 18, 0, 0);
    assert.equal(isChicagoDst(winterUtc), false);
    assert.equal(getChicagoOffsetMinutes(winterUtc), CST_OFFSET_MINUTES);
  });

  it('correctly calculates second Sunday in March and first Sunday in November', () => {
    // 2024: March 10, Nov 3
    assert.equal(getSecondSundayOfMarch(2024), 10);
    assert.equal(getFirstSundayOfNovember(2024), 3);

    // 2025: March 9, Nov 2
    assert.equal(getSecondSundayOfMarch(2025), 9);
    assert.equal(getFirstSundayOfNovember(2025), 2);

    // 2026: March 8, Nov 1
    assert.equal(getSecondSundayOfMarch(2026), 8);
    assert.equal(getFirstSundayOfNovember(2026), 1);
  });

  it('identifies exact transition moments in UTC epoch milliseconds', () => {
    const transitions2026 = getDstTransitionsForYear(2026);
    // 2026-03-08 at 02:00 CST = 08:00 UTC
    const expectedSpring2026 = Date.UTC(2026, 2, 8, 8, 0, 0, 0);
    assert.equal(transitions2026.springStartUtcMs, expectedSpring2026);

    // 2026-11-01 at 02:00 CDT = 07:00 UTC
    const expectedFall2026 = Date.UTC(2026, 10, 1, 7, 0, 0, 0);
    assert.equal(transitions2026.fallEndUtcMs, expectedFall2026);
  });
});

describe('Independent Reference Parity with Intl.DateTimeFormat', () => {
  it('matches Intl.DateTimeFormat across representative monthly and seasonal dates', () => {
    const testEpochs: number[] = [
      Date.UTC(2020, 0, 1, 12, 0, 0),  // Winter CST
      Date.UTC(2020, 1, 29, 12, 0, 0), // Leap day CST
      Date.UTC(2020, 6, 4, 18, 0, 0),  // Summer CDT
      Date.UTC(2023, 11, 25, 6, 0, 0), // Christmas CST
      Date.UTC(2024, 2, 10, 12, 0, 0), // Post-spring CDT
      Date.UTC(2024, 6, 21, 12, 0, 0), // Summer solstice CDT
      Date.UTC(2024, 10, 3, 12, 0, 0), // Post-fall CST
      Date.UTC(2024, 11, 21, 12, 0, 0),// Winter solstice CST
      Date.UTC(2026, 9, 25, 15, 0, 0), // Fall CDT
      Date.UTC(2026, 9, 26, 2, 59, 0), // 21:59 CDT lottery countdown
      Date.UTC(2026, 9, 26, 3, 0, 0),  // 22:00 CDT lottery draw
      Date.UTC(2030, 4, 15, 8, 30, 0), // CDT
      Date.UTC(2050, 0, 15, 20, 0, 0), // CST
      Date.UTC(2099, 11, 31, 20, 0, 0),// Near horizon boundary CST
    ];

    for (const epochMs of testEpochs) {
      const pure = utcEpochToChicagoCivil(epochMs);
      const ref = getIntlChicagoReference(epochMs);

      assert.equal(pure.year, ref.year, `Year mismatch at epoch ${epochMs}`);
      assert.equal(pure.month, ref.month, `Month mismatch at epoch ${epochMs}`);
      assert.equal(pure.day, ref.day, `Day mismatch at epoch ${epochMs}`);
      assert.equal(pure.hour, ref.hour, `Hour mismatch at epoch ${epochMs}`);
      assert.equal(pure.minute, ref.minute, `Minute mismatch at epoch ${epochMs}`);
      assert.equal(pure.second, ref.second, `Second mismatch at epoch ${epochMs}`);
      assert.equal(pure.dateKey, ref.dateKey, `DateKey mismatch at epoch ${epochMs}`);
      assert.equal(pure.isDst, ref.isDst, `isDst mismatch at epoch ${epochMs}`);
      assert.equal(pure.offsetMinutes, ref.offsetMinutes, `Offset mismatch at epoch ${epochMs}`);
    }
  });

  it('matches Intl minute-by-minute across Spring Forward transitions', () => {
    for (const year of [2024, 2025, 2026]) {
      const { springStartUtcMs } = getDstTransitionsForYear(year);

      // Test 10 minutes before and 10 minutes after the spring forward instant
      for (let offset = -10; offset <= 10; offset++) {
        const testEpoch = springStartUtcMs + offset * 60_000;
        const pure = utcEpochToChicagoCivil(testEpoch);
        const ref = getIntlChicagoReference(testEpoch);

        assert.equal(pure.isDst, ref.isDst, `isDst mismatch near spring transition ${year} offset ${offset}`);
        assert.equal(pure.offsetMinutes, ref.offsetMinutes, `offset mismatch near spring ${year} offset ${offset}`);
        assert.equal(pure.hour, ref.hour, `hour mismatch near spring ${year} offset ${offset}`);
        assert.equal(pure.minute, ref.minute, `minute mismatch near spring ${year} offset ${offset}`);
        assert.equal(pure.dateKey, ref.dateKey, `dateKey mismatch near spring ${year} offset ${offset}`);
      }
    }
  });

  it('matches Intl minute-by-minute across Fall Back transitions and repeated hours', () => {
    for (const year of [2024, 2025, 2026]) {
      const { fallEndUtcMs } = getDstTransitionsForYear(year);

      // Test 10 minutes before and 10 minutes after the fall back instant
      for (let offset = -10; offset <= 10; offset++) {
        const testEpoch = fallEndUtcMs + offset * 60_000;
        const pure = utcEpochToChicagoCivil(testEpoch);
        const ref = getIntlChicagoReference(testEpoch);

        assert.equal(pure.isDst, ref.isDst, `isDst mismatch near fall transition ${year} offset ${offset}`);
        assert.equal(pure.offsetMinutes, ref.offsetMinutes, `offset mismatch near fall ${year} offset ${offset}`);
        assert.equal(pure.hour, ref.hour, `hour mismatch near fall ${year} offset ${offset}`);
        assert.equal(pure.minute, ref.minute, `minute mismatch near fall ${year} offset ${offset}`);
        assert.equal(pure.dateKey, ref.dateKey, `dateKey mismatch near fall ${year} offset ${offset}`);
      }
    }
  });

  it('handles spring missing hour and fall repeated hour in civil-to-epoch conversion', () => {
    // 2026-03-08 is spring forward day: 02:00 -> 03:00 does not exist
    assert.throws(
      () => chicagoCivilToUtcEpoch(2026, 3, 8, 2, 30, 0),
      LotteryScheduleError
    );

    // 2026-11-01 is fall back day: 01:30 exists twice (CDT and CST)
    const firstOccur = chicagoCivilToUtcEpoch(2026, 11, 1, 1, 30, 0, 0, true);
    assert.equal(firstOccur.isDst, true);
    assert.equal(firstOccur.offsetMinutes, CDT_OFFSET_MINUTES);

    const secondOccur = chicagoCivilToUtcEpoch(2026, 11, 1, 1, 30, 0, 0, false);
    assert.equal(secondOccur.isDst, false);
    assert.equal(secondOccur.offsetMinutes, CST_OFFSET_MINUTES);
    assert.equal(secondOccur.epochMs - firstOccur.epochMs, 3_600_000); // Exactly 1 hour apart
  });
});

describe('Lottery Daily Opportunity & Invariants', () => {
  it('generates exact 60-second countdown and target draw epochs for CDT dates', () => {
    // 2026-10-25: CDT (UTC-5)
    // 21:59:00 CDT = 2026-10-26 02:59:00 UTC
    // 22:00:00 CDT = 2026-10-26 03:00:00 UTC
    const opp = getLotteryOpportunityForDate('2026-10-25');
    assert.equal(opp.dateKey, '2026-10-25');
    assert.equal(opp.isDst, true);
    assert.equal(opp.offsetMinutes, CDT_OFFSET_MINUTES);

    const expectedStartUtc = Date.UTC(2026, 9, 26, 2, 59, 0, 0);
    const expectedDrawUtc = Date.UTC(2026, 9, 26, 3, 0, 0, 0);

    assert.equal(opp.countdownStartEpochMs, expectedStartUtc);
    assert.equal(opp.drawTargetEpochMs, expectedDrawUtc);
    assert.equal(opp.drawTargetEpochMs - opp.countdownStartEpochMs, LOTTERY_COUNTDOWN_DURATION_MS);

    // Verify converted civil time for start and draw
    const civilStart = utcEpochToChicagoCivil(opp.countdownStartEpochMs);
    assert.equal(civilStart.dateKey, '2026-10-25');
    assert.equal(civilStart.timeString, '21:59:00');

    const civilDraw = utcEpochToChicagoCivil(opp.drawTargetEpochMs);
    assert.equal(civilDraw.dateKey, '2026-10-25');
    assert.equal(civilDraw.timeString, '22:00:00');
  });

  it('generates exact 60-second countdown and target draw epochs for CST dates', () => {
    // 2026-12-25: CST (UTC-6)
    // 21:59:00 CST = 2026-12-26 03:59:00 UTC
    // 22:00:00 CST = 2026-12-26 04:00:00 UTC
    const opp = getLotteryOpportunityForDate('2026-12-25');
    assert.equal(opp.dateKey, '2026-12-25');
    assert.equal(opp.isDst, false);
    assert.equal(opp.offsetMinutes, CST_OFFSET_MINUTES);

    const expectedStartUtc = Date.UTC(2026, 11, 26, 3, 59, 0, 0);
    const expectedDrawUtc = Date.UTC(2026, 11, 26, 4, 0, 0, 0);

    assert.equal(opp.countdownStartEpochMs, expectedStartUtc);
    assert.equal(opp.drawTargetEpochMs, expectedDrawUtc);
    assert.equal(opp.drawTargetEpochMs - opp.countdownStartEpochMs, LOTTERY_COUNTDOWN_DURATION_MS);
  });

  it('correctly schedules 21:59 evening on the day of Spring Forward', () => {
    // 2026-03-08: Spring forward happened at 02:00 CST (08:00 UTC).
    // By 21:59 CST/CDT evening, Chicago is already in CDT!
    const opp = getLotteryOpportunityForDate('2026-03-08');
    assert.equal(opp.isDst, true);
    assert.equal(opp.offsetMinutes, CDT_OFFSET_MINUTES);
    assert.equal(opp.drawTargetEpochMs - opp.countdownStartEpochMs, 60_000);
  });

  it('correctly schedules 21:59 evening on the day of Fall Back', () => {
    // 2026-11-01: Fall back happened at 02:00 CDT (07:00 UTC).
    // By 21:59 evening, Chicago has already returned to CST!
    const opp = getLotteryOpportunityForDate('2026-11-01');
    assert.equal(opp.isDst, false);
    assert.equal(opp.offsetMinutes, CST_OFFSET_MINUTES);
    assert.equal(opp.drawTargetEpochMs - opp.countdownStartEpochMs, 60_000);
  });
});

describe('Schedule Evaluation State Machine & Caller Contracts', () => {
  const dateKey = '2026-10-25';
  const opp = getLotteryOpportunityForDate(dateKey);

  it('evaluates BEFORE_WINDOW when current time is earlier in the day', () => {
    const beforeMs = opp.countdownStartEpochMs - 60_000; // 21:58:00 Chicago
    const evalResult = evaluateLotterySchedule(beforeMs, null);

    assert.equal(evalResult.status, 'BEFORE_WINDOW');
    assert.equal(evalResult.isWindowOpen, false);
    assert.equal(evalResult.isWindowMissed, false);
    assert.equal(evalResult.isAlreadyAttempted, false);
    assert.equal(evalResult.isAlreadyConsumed, false);
    assert.equal(evalResult.clockRegression, false);
    assert.equal(evalResult.currentOpportunity.dateKey, dateKey);
    assert.equal(evalResult.nextOpportunity?.dateKey, dateKey); // Today is still upcoming
    assert.equal(evalResult.remainingCountdownMs, null);
  });

  it('evaluates WINDOW_ACTIVE strictly during 21:59:00 to 21:59:59.999', () => {
    // Exact start: 21:59:00.000
    const startEval = evaluateLotterySchedule(opp.countdownStartEpochMs, null);
    assert.equal(startEval.status, 'WINDOW_ACTIVE');
    assert.equal(startEval.isWindowOpen, true);
    assert.equal(startEval.isWindowMissed, false);
    assert.equal(startEval.remainingCountdownMs, 60_000);
    assert.equal(startEval.nextOpportunity?.dateKey, '2026-10-26');

    // Mid-countdown: 21:59:30.000
    const midEval = evaluateLotterySchedule(opp.countdownStartEpochMs + 30_000, null);
    assert.equal(midEval.status, 'WINDOW_ACTIVE');
    assert.equal(midEval.isWindowOpen, true);
    assert.equal(midEval.remainingCountdownMs, 30_000);

    // Final millisecond of active window: 21:59:59.999
    const endEval = evaluateLotterySchedule(opp.drawTargetEpochMs - 1, null);
    assert.equal(endEval.status, 'WINDOW_ACTIVE');
    assert.equal(endEval.isWindowOpen, true);
    assert.equal(endEval.remainingCountdownMs, 1);
  });

  it('enforces Dedup Checkpoint: ALREADY_ATTEMPTED prevents duplicate window opening', () => {
    // Caller previously attempted '2026-10-25'
    const evalResult = evaluateLotterySchedule(opp.countdownStartEpochMs + 15_000, '2026-10-25');
    assert.equal(evalResult.status, 'ALREADY_ATTEMPTED');
    assert.equal(evalResult.isWindowOpen, false);
    assert.equal(evalResult.isAlreadyAttempted, true);
    assert.equal(evalResult.isAlreadyConsumed, true);
    assert.equal(evalResult.nextOpportunity?.dateKey, '2026-10-26');
  });

  it('enforces Missed Unstarted Window: past 22:00 waits for next night, no catch-up', () => {
    // Server was stopped or missed the 21:59 window; restarts at 22:05:00
    const pastDeadlineMs = opp.drawTargetEpochMs + 5 * 60_000;
    const evalResult = evaluateLotterySchedule(pastDeadlineMs, null);

    assert.equal(evalResult.status, 'MISSED_WINDOW');
    assert.equal(evalResult.isWindowOpen, false);
    assert.equal(evalResult.isWindowMissed, true);
    assert.equal(evalResult.isAlreadyAttempted, false);
    assert.equal(evalResult.isAlreadyConsumed, false);
    assert.equal(evalResult.nextOpportunity?.dateKey, '2026-10-26'); // Waits for next night
  });

  it('evaluates AFTER_WINDOW when opportunity was already executed today', () => {
    const pastDeadlineMs = opp.drawTargetEpochMs + 10 * 60_000;
    const evalResult = evaluateLotterySchedule(pastDeadlineMs, '2026-10-25');

    assert.equal(evalResult.status, 'AFTER_WINDOW');
    assert.equal(evalResult.isWindowOpen, false);
    assert.equal(evalResult.isWindowMissed, false);
    assert.equal(evalResult.isAlreadyAttempted, true);
    assert.equal(evalResult.isAlreadyConsumed, true);
    assert.equal(evalResult.nextOpportunity?.dateKey, '2026-10-26');
  });

  it('detects CLOCK_REGRESSION if system time steps backward to an earlier date', () => {
    // Last attempted is 2026-10-25, but current clock gives 2026-10-24
    const yesterdayOpp = getLotteryOpportunityForDate('2026-10-24');
    const evalResult = evaluateLotterySchedule(yesterdayOpp.countdownStartEpochMs + 10_000, '2026-10-25');

    assert.equal(evalResult.status, 'CLOCK_REGRESSION');
    assert.equal(evalResult.isWindowOpen, false);
    assert.equal(evalResult.clockRegression, true);
    // Next legitimate opportunity must be after the attempted checkpoint
    assert.equal(evalResult.nextOpportunity?.dateKey, '2026-10-26');
  });

  it('getNextLotteryOpportunity returns today before 21:59 and tomorrow after 21:59', () => {
    const beforeMs = opp.countdownStartEpochMs - 1;
    assert.equal(getNextLotteryOpportunity(beforeMs)?.dateKey, '2026-10-25');

    const insideMs = opp.countdownStartEpochMs + 10_000;
    assert.equal(getNextLotteryOpportunity(insideMs)?.dateKey, '2026-10-26');

    const afterMs = opp.drawTargetEpochMs + 10_000;
    assert.equal(getNextLotteryOpportunity(afterMs)?.dateKey, '2026-10-26');
  });
});

describe('Ticket Purchase Cutoff Invariants', () => {
  const drawDeadline = 1793000000000;

  it('admits ticket purchases strictly before the draw target deadline', () => {
    assert.equal(canAcceptTicketPurchase(drawDeadline - 1, drawDeadline), true);
    assert.equal(canAcceptTicketPurchase(drawDeadline - 1000, drawDeadline), true);
  });

  it('rejects ticket purchases at or after the draw target deadline', () => {
    assert.equal(canAcceptTicketPurchase(drawDeadline, drawDeadline), false);
    assert.equal(canAcceptTicketPurchase(drawDeadline + 1, drawDeadline), false);
    assert.equal(canAcceptTicketPurchase(drawDeadline + 60_000, drawDeadline), false);
  });

  it('rejects invalid inputs safely without throwing', () => {
    assert.equal(canAcceptTicketPurchase(NaN, drawDeadline), false);
    assert.equal(canAcceptTicketPurchase(drawDeadline - 10, Infinity), false);
    assert.equal(canAcceptTicketPurchase(1.5, drawDeadline), false);
  });
});

describe('Domain Horizon & Safe Input Validation', () => {
  it('accepts epochs within the 2020-2099 supported horizon', () => {
    assert.equal(isValidEpoch(LOTTERY_MIN_SUPPORTED_EPOCH_MS), true);
    assert.equal(isValidEpoch(LOTTERY_MAX_SUPPORTED_EPOCH_MS), true);
    assert.equal(isValidEpoch(Date.UTC(2026, 9, 25, 0, 0, 0)), true);
  });

  it('fails closed on epochs outside the 2020-2099 supported horizon', () => {
    // 2019 (too early)
    const earlyEpoch = LOTTERY_MIN_SUPPORTED_EPOCH_MS - 1;
    assert.equal(isValidEpoch(earlyEpoch), false);
    assert.throws(() => utcEpochToChicagoCivil(earlyEpoch), LotteryScheduleHorizonError);

    // 2100 (too late)
    const lateEpoch = LOTTERY_MAX_SUPPORTED_EPOCH_MS + 1;
    assert.equal(isValidEpoch(lateEpoch), false);
    assert.throws(() => utcEpochToChicagoCivil(lateEpoch), LotteryScheduleHorizonError);
  });

  it('fails closed on non-integer or malformed inputs', () => {
    assert.throws(() => utcEpochToChicagoCivil(NaN), LotteryScheduleError);
    assert.throws(() => utcEpochToChicagoCivil(Infinity), LotteryScheduleError);
    assert.throws(() => utcEpochToChicagoCivil(1700000000000.5), LotteryScheduleError);

    assert.throws(() => parseDateKey('not-a-date'), LotteryScheduleError);
    assert.throws(() => parseDateKey('2026-02-30'), LotteryScheduleError); // Non-existent date
    assert.throws(() => parseDateKey('2019-12-31'), LotteryScheduleHorizonError); // Year < 2020
    assert.throws(() => parseDateKey('2100-01-01'), LotteryScheduleHorizonError); // Year > 2099
  });

  it('shifts date keys accurately across month and leap boundaries', () => {
    assert.equal(shiftDateKey('2024-02-28', 1), '2024-02-29'); // Leap day
    assert.equal(shiftDateKey('2024-02-29', 1), '2024-03-01');
    assert.equal(shiftDateKey('2023-02-28', 1), '2023-03-01'); // Non-leap
    assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01'); // Year rollover
    assert.equal(shiftDateKey('2026-01-01', -1), '2025-12-31');
  });
});

describe('First Day 2020-01-01 00:xx Civil-to-UTC Epoch & Candidate Probing Regressions', () => {
  it('converts 2020-01-01 00:00:00 CST safely without throwing on candidate CDT probe', () => {
    const conv0000 = chicagoCivilToUtcEpoch(2020, 1, 1, 0, 0, 0, 0);
    assert.equal(conv0000.epochMs, LOTTERY_MIN_SUPPORTED_EPOCH_MS);
    assert.equal(conv0000.isDst, false);
    assert.equal(conv0000.offsetMinutes, CST_OFFSET_MINUTES);

    const civil0000 = utcEpochToChicagoCivil(LOTTERY_MIN_SUPPORTED_EPOCH_MS);
    assert.equal(civil0000.dateKey, '2020-01-01');
    assert.equal(civil0000.timeString, '00:00:00');
    assert.equal(civil0000.isDst, false);
    assert.equal(civil0000.offsetMinutes, CST_OFFSET_MINUTES);
  });

  it('converts 2020-01-01 00:59:59.999 CST safely without throwing on candidate CDT probe', () => {
    const conv0059 = chicagoCivilToUtcEpoch(2020, 1, 1, 0, 59, 59, 999);
    const expected0059 = LOTTERY_MIN_SUPPORTED_EPOCH_MS + 59 * 60_000 + 59_000 + 999;
    assert.equal(conv0059.epochMs, expected0059);
    assert.equal(conv0059.isDst, false);
    assert.equal(conv0059.offsetMinutes, CST_OFFSET_MINUTES);
  });

  it('evaluates schedule at 2020-01-01 00:00:00 and 00:59:00 as BEFORE_WINDOW without throwing', () => {
    const eval0000 = evaluateLotterySchedule(LOTTERY_MIN_SUPPORTED_EPOCH_MS);
    assert.equal(eval0000.status, 'BEFORE_WINDOW');
    assert.equal(eval0000.isWindowOpen, false);
    assert.equal(eval0000.currentOpportunity.dateKey, '2020-01-01');
    assert.equal(eval0000.nextOpportunity?.dateKey, '2020-01-01');

    const eval0059 = evaluateLotterySchedule(LOTTERY_MIN_SUPPORTED_EPOCH_MS + 59 * 60_000);
    assert.equal(eval0059.status, 'BEFORE_WINDOW');
    assert.equal(eval0059.isWindowOpen, false);
    assert.equal(eval0059.currentOpportunity.dateKey, '2020-01-01');
    assert.equal(eval0059.nextOpportunity?.dateKey, '2020-01-01');
  });
});

describe('Last Horizon Day (2099-12-31) Lazy Evaluation & Nullable nextOpportunity', () => {
  const opp2099 = getLotteryOpportunityForDate('2099-12-31');

  it('evaluates before window on 2099-12-31 with valid today nextOpportunity', () => {
    const beforeMs = opp2099.countdownStartEpochMs - 60_000; // 21:58:00 Chicago CST
    const resBefore = evaluateLotterySchedule(beforeMs);

    assert.equal(resBefore.status, 'BEFORE_WINDOW');
    assert.equal(resBefore.isWindowOpen, false);
    assert.equal(resBefore.isWindowMissed, false);
    assert.equal(resBefore.currentOpportunity.dateKey, '2099-12-31');
    assert.notEqual(resBefore.nextOpportunity, null);
    assert.equal(resBefore.nextOpportunity?.dateKey, '2099-12-31');
    assert.equal(getNextLotteryOpportunity(beforeMs)?.dateKey, '2099-12-31');
  });

  it('evaluates during active window on 2099-12-31 with null nextOpportunity (fail-closed)', () => {
    const activeMs = opp2099.countdownStartEpochMs + 30_000; // 21:59:30 Chicago CST
    const resActive = evaluateLotterySchedule(activeMs, null);

    assert.equal(resActive.status, 'WINDOW_ACTIVE');
    assert.equal(resActive.isWindowOpen, true);
    assert.equal(resActive.isWindowMissed, false);
    assert.equal(resActive.remainingCountdownMs, 30_000);
    assert.equal(resActive.currentOpportunity.dateKey, '2099-12-31');
    assert.equal(resActive.nextOpportunity, null);
    assert.equal(getNextLotteryOpportunity(activeMs, null), null);
  });

  it('evaluates during already attempted window on 2099-12-31 with null nextOpportunity', () => {
    const attemptedMs = opp2099.countdownStartEpochMs + 30_000;
    const resAttempted = evaluateLotterySchedule(attemptedMs, '2099-12-31');

    assert.equal(resAttempted.status, 'ALREADY_ATTEMPTED');
    assert.equal(resAttempted.isWindowOpen, false);
    assert.equal(resAttempted.isAlreadyAttempted, true);
    assert.equal(resAttempted.nextOpportunity, null);
    assert.equal(getNextLotteryOpportunity(attemptedMs, '2099-12-31'), null);
  });

  it('evaluates after window on 2099-12-31 (missed and attempted) with null nextOpportunity', () => {
    const afterMs = opp2099.drawTargetEpochMs + 5 * 60_000; // 22:05:00 Chicago CST

    const resMissed = evaluateLotterySchedule(afterMs, null);
    assert.equal(resMissed.status, 'MISSED_WINDOW');
    assert.equal(resMissed.isWindowMissed, true);
    assert.equal(resMissed.nextOpportunity, null);
    assert.equal(getNextLotteryOpportunity(afterMs, null), null);

    const resAfter = evaluateLotterySchedule(afterMs, '2099-12-31');
    assert.equal(resAfter.status, 'AFTER_WINDOW');
    assert.equal(resAfter.isWindowOpen, false);
    assert.equal(resAfter.isAlreadyAttempted, true);
    assert.equal(resAfter.nextOpportunity, null);
    assert.equal(getNextLotteryOpportunity(afterMs, '2099-12-31'), null);
  });

  it('evaluates at maximum supported epoch (2099-12-31T23:59:59.999 CST) without throwing', () => {
    const resMax = evaluateLotterySchedule(LOTTERY_MAX_SUPPORTED_EPOCH_MS, '2099-12-31');
    assert.equal(resMax.status, 'AFTER_WINDOW');
    assert.equal(resMax.nextOpportunity, null);
    assert.equal(resMax.nowCivil.dateKey, '2099-12-31');
    assert.equal(resMax.nowCivil.timeString, '23:59:59');
  });
});

describe('Atomic Attempt Checkpoint & Underfunded Skip Regressions', () => {
  it('marks atomic attempt on underfunded check at 21:59; same-minute 21:59:30 funding arrival remains closed', () => {
    const oppTest = getLotteryOpportunityForDate('2026-10-25');

    // 1. Initial scheduled daily check at 21:59:00.000
    const evalAt2159 = evaluateLotterySchedule(oppTest.countdownStartEpochMs, null);
    assert.equal(evalAt2159.status, 'WINDOW_ACTIVE');
    assert.equal(evalAt2159.isWindowOpen, true);

    // Caller checks preconditions: e.g. unallocated pot < 100 or participants < 2
    // Preconditions fail: caller skips starting countdown/reservation,
    // but ATOMICALLY PERSISTS lastAttemptedDateKey to close today's slot
    let lastAttemptedDateKey: string | null = null;
    lastAttemptedDateKey = evalAt2159.currentOpportunity.dateKey; // '2026-10-25'
    assert.equal(lastAttemptedDateKey, '2026-10-25');

    // 2. Later within the same minute at 21:59:30.000, new funding arrives
    // Caller evaluates schedule with the persisted lastAttemptedDateKey
    const evalAt215930 = evaluateLotterySchedule(oppTest.countdownStartEpochMs + 30_000, lastAttemptedDateKey);
    assert.equal(evalAt215930.status, 'ALREADY_ATTEMPTED');
    assert.equal(evalAt215930.isWindowOpen, false);
    assert.equal(evalAt215930.isAlreadyAttempted, true);
    assert.equal(evalAt215930.isAlreadyConsumed, true);
    assert.equal(evalAt215930.remainingCountdownMs, null);
    assert.equal(evalAt215930.nextOpportunity?.dateKey, '2026-10-26');
  });
});
