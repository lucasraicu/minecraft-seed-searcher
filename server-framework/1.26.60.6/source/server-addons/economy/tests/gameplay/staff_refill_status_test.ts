import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staffRefillStatusLine, lastStaffRefillLine } from '../../src/gameplay/treasury_funding_status.js';

const base = { launched: true, maintenance: false, free: 37, active: false, stock: { status: 'VERIFIED' as const, diamonds: 100 } };

test('the funding screen names the condition that blocks a staff refill', () => {
  // Copied town, attempt 373: 37 free coins, no registered staff chest, no competition launch.
  assert.equal(staffRefillStatusLine({ ...base, launched: false, stock: { status: 'UNCONFIGURED' } }), 'Staff refill: inactive until the competitive season is launched.');
  assert.equal(staffRefillStatusLine({ ...base, stock: { status: 'UNCONFIGURED' } }), 'Staff refill: blocked, no registered staff chest.');
  assert.equal(staffRefillStatusLine({ ...base, maintenance: true }), 'Staff refill: paused while the bank is in maintenance mode.');
  assert.equal(staffRefillStatusLine({ ...base, stock: { status: 'UNAVAILABLE' } }), 'Staff refill: blocked, the registered staff chest cannot be verified.');
  assert.equal(staffRefillStatusLine({ ...base, stock: { status: 'VERIFIED', diamonds: 0 } }), 'Staff refill: blocked, the staff chest has no ordinary diamonds (497 needed).');
  assert.equal(staffRefillStatusLine({ ...base, free: 3000 }), 'Staff refill: not needed while free Treasury is at least 3000 coins.');
});

test('the funding screen shows the transfer the next check will make, capped per operation and by stock', () => {
  assert.equal(staffRefillStatusLine(base), 'Staff refill: the next check moves 100 diamonds (1000 coins) into free Treasury; 397 more diamonds are needed to reach 5000.');
  assert.equal(staffRefillStatusLine({ ...base, free: 4000, active: true, stock: { status: 'VERIFIED', diamonds: 500 } }),
    'Staff refill: the next check moves 100 diamonds (1000 coins) into free Treasury.');
  assert.equal(staffRefillStatusLine({ ...base, free: 0, stock: { status: 'VERIFIED', diamonds: 1000 } }),
    'Staff refill: the next check moves 500 diamonds (5000 coins) into free Treasury.');
});

test('the last automatic staff transfer is read from the ledger; manual deposits are not mistaken for it', () => {
  const op = (o: object) => ({ type: 'ROYAL_DEPOSIT', status: 'COMMITTED', initiatorAccountId: 'staff_reserve_monitor', timestamp: Date.UTC(2026, 11, 6, 3, 15), details: {}, ...o });
  assert.equal(lastStaffRefillLine([]), undefined);
  assert.equal(lastStaffRefillLine([op({ initiatorAccountId: 'acc_op', details: { depositedDiamonds: 5, treasuryCredit: 50 } })]), undefined);
  assert.equal(lastStaffRefillLine([op({ details: { depositedDiamonds: 40, treasuryCredit: 400 } }), op({ initiatorAccountId: 'acc_op' })]),
    'Last staff refill: 40 diamonds (400 coins) at 2026-12-06 03:15 UTC.');
  assert.equal(lastStaffRefillLine([op({ status: 'QUARANTINED', failureReason: 'Royal diamond custody ambiguous' })]),
    'Last staff refill attempt: quarantined at 2026-12-06 03:15 UTC (Royal diamond custody ambiguous).');
});
