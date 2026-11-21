import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const addon = fileURLToPath(new URL('../../server-addons/economy/', import.meta.url));
const require = createRequire(join(addon, 'package.json'));
const base = mkdtempSync(join(tmpdir(), 'codex-combat-fixes-'));

await require('esbuild').build({
  entryPoints: [
    'runtime/combat_runtime.ts',
    'core/colosseum_engine.ts',
    'core/mega_lottery.ts',
    'core/royal_treasury.ts',
    'core/streak_powers.ts',
  ].map(p => join(addon, 'src', p)),
  outbase: join(addon, 'src'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  outdir: base,
  outExtension: { '.js': '.mjs' },
});

const { CombatRuntime } = await import(base + '/runtime/combat_runtime.mjs');
const { createMatch } = await import(base + '/core/colosseum_engine.mjs');
const { createInitialTreasuryState, checkTreasuryHealth, routeDateAwareFee, verifyMacroInvariant } = await import(base + '/core/royal_treasury.mjs');
const { createInitialStreakState, processWildernessBountyKill } = await import(base + '/core/streak_powers.mjs');
const { computeMegaRoundSchedule, openMegaRound, purchaseMegaTickets, evaluateMegaDraw, calculateMegaLiabilities, settleMegaRefund } = await import(base + '/core/mega_lottery.mjs');

const T = Date.parse('2026-10-26T18:00:00Z');

function matchRuntime(env) {
  const r = new CombatRuntime(undefined, env);
  r.registerMatch(createMatch({
    matchId: 'audit',
    mode: '1v1',
    stakeTier: 5,
    createdAt: T,
    participants: [
      { playerId: 'a', team: 'team_a', initialRating: 1000 },
      { playerId: 'b', team: 'team_b', initialRating: 1000 },
    ],
  }));
  r.startStagingMatch('audit', T + 1000);
  r.startCombatMatch('audit', T + 2000);
  return r;
}

function hit(id, attacker, damage) {
  return {
    hurtEntityId: id,
    damage,
    damageSource: { cause: 'entity_attack', damagingEntityId: attacker },
    hurtLocation: { x: 190, y: 70, z: 200 },
    hurtDimension: 'minecraft:overworld',
    cancel: false,
  };
}

console.log('--- Verifying Codex 11 Issues Fixes ---');

// 1. Issue 5: Sequential Same-Timestamp Final Hits -> DRAW
{
  const r = matchRuntime();
  const first = r.handleEntityHurtBefore(hit('a', 'b', 20), T + 3000);
  const second = r.handleEntityHurtBefore(hit('b', 'a', 20), T + 3000);

  assert.equal(first.action, 'ARENA_ZERO_LOSS_KO');
  assert.equal(second.action, 'ARENA_ZERO_LOSS_KO');
  assert.equal(r.getMatch('audit').outcome, 'DRAW');
  console.log('✔ Issue 5 FIXED: Sequential opposing final hits in shared resolution boundary resolve to DRAW.');
}

// 2. Issue 4: Authoritative Live Health
{
  const health = new Map();
  const writes = [];
  const env = {
    getPlayerHealth: id => ({ currentValue: health.get(id) ?? 20, effectiveMax: 20 }),
    restoreHealthAndSaturation: (id, h) => { health.set(id, h ?? 20); writes.push('restore:' + id); },
    teleportPlayer: () => writes.push('teleport'),
    applyEffect: () => writes.push('effect'),
    removeEffect: () => {},
    setOnFire: () => {},
    applyKnockback: () => {},
    broadcastMessage: () => writes.push('broadcast'),
    sendMessage: () => {},
    playSound: () => {},
  };
  const r = matchRuntime(env);
  health.set('a', 5);
  writes.length = 0; // Clear startup writes from startCombatMatch

  const result = r.handleEntityHurtBefore(hit('a', 'b', 6), T + 3000);
  assert.equal(result.action, 'ARENA_ZERO_LOSS_KO');
  assert.equal(result.cancelled, true);
  console.log('✔ Issue 4 FIXED: Authoritative live health overrides cached values and intercepts lethal damage.');

  // 3. Issue 3: Zero Synchronous Pre-Hurt Mutations
  assert.equal(writes.length, 0, 'Must not perform any synchronous world mutations in BeforeEvent');
  const executed = r.processDeferredMutations();
  assert.ok(executed > 0, 'Mutations must be executed in writable phase');
  assert.ok(writes.some(w => w.startsWith('restore:')), 'Deferred health restoration executed');
  console.log('✔ Issue 3 FIXED: Zero synchronous mutations in pre-hurt; all mutations queued and executed in writable tick phase.');
}

// 4. Issue 9: Durable Reconnect Recovery Across Restarts
{
  CombatRuntime.clearGlobalRecoveryState();
  const r = matchRuntime();
  const first = r.handlePlayerDisconnect('a', T + 3000);
  assert.equal(first.inArena, true);

  // After restart, new CombatRuntime recovers player at safe plaza
  const restarted = new CombatRuntime();
  const result = restarted.handlePlayerReconnect('a');
  assert.equal(result.restoredAtPlaza, true);
  console.log('✔ Issue 9 FIXED: Disconnect recovery state persists across CombatRuntime rebuilds.');
}

// 5. Issue 2: Mega Lottery Cancellation Liability & Settle Refund
{
  const schedule = computeMegaRoundSchedule(T);
  let round = openMegaRound(schedule, createInitialTreasuryState()).nextRound;
  round = purchaseMegaTickets(round, 'onlyBuyer', 1, 100, T).nextRound;

  const cancelled = evaluateMegaDraw(round, schedule.drawTargetEpochMs);
  assert.equal(cancelled.outcome, 'CANCELLED');
  assert.equal(cancelled.nextRound.refunds[0].status, 'PENDING');
  assert.equal(cancelled.deltas.deltaC, 0, 'Cancellation does not prematurely credit coins');
  assert.equal(cancelled.deltas.deltaT_royal, 200, 'Prize returned to Treasury');
  assert.equal(cancelled.deltas.deltaL_mega, -200, 'Prize liability deducted');
  assert.equal(calculateMegaLiabilities(cancelled.nextRound), 10, 'Refund liability preserved in L_mega');

  const later = settleMegaRefund(cancelled.nextRound, 'onlyBuyer');
  assert.equal(later.refundCoins, 10);
  assert.equal(later.nextRound.refunds[0].status, 'CREDITED');
  assert.equal(later.deltas.deltaC, 10, 'Coins credited only upon settlement');
  assert.equal(later.deltas.deltaL_mega, -10, 'Liability cleared only upon settlement');
  console.log('✔ Issue 2 FIXED: Cancellation preserves refund liabilities until settled with exact balancing deltas.');
}

// 6. Issue 11: Treasury Solvency Invariant Under Legitimate Fee Inflow
{
  const initial = createInitialTreasuryState();
  const fee = routeDateAwareFee({
    fee: 50,
    epochMs: Date.parse('2026-10-31T18:00:00Z'), // Saturday
    currentDailyPot: 0,
    currentFreeTreasury: initial.freeTreasury,
    feeSource: 'withdrawal',
  });
  const next = { ...initial, freeTreasury: fee.nextFreeTreasury };
  const macro = {
    C: 0,
    J_jobs: 0,
    J_arena: 0,
    J_bounty: 0,
    L_daily: 0,
    L_mega: 0,
    T_royal: next.freeTreasury,
    B: 0,
    R: 1005,
  };
  assert.equal(verifyMacroInvariant(macro), true);
  assert.equal(checkTreasuryHealth(next, { globalMacroLedger: macro }).status, 'HEALTHY');
  assert.equal(checkTreasuryHealth(next).isSolvent, true);
  console.log('✔ Issue 11 FIXED: Treasury health recognizes legitimate fee replenishment as solvent.');
}

// 7. Issue 10: Strict Ascension Civic Collateral Requirement
{
  const streak = { ...createInitialStreakState('ascender', 'Ascender'), currentStreak: 9, killStreakBest: 9, slayerKillsTotal: 9 };
  const context = {
    killerAccountId: 'ascender',
    killerDisplayName: 'Ascender',
    victimAccountId: 'victim',
    victimDisplayName: 'Victim',
    isEligibleWildernessBounty: true,
    timestamp: T,
  };
  const missing = processWildernessBountyKill(streak, context);
  const knownZero = processWildernessBountyKill(streak, { ...context, activeCivicBountyOnKiller: 0 });

  assert.equal(missing.ascensionResult.civicBountySweptCoins, 0, 'Missing collateral strictly defaults to 0');
  assert.equal(knownZero.ascensionResult.civicBountySweptCoins, 0);
  assert.equal(missing.ascensionResult.totalCoinsAwarded, 200, 'Ascension awards exactly 200c Treasury reward');
  assert.equal(knownZero.ascensionResult.totalCoinsAwarded, 200);
  console.log('✔ Issue 10 FIXED: Ascension requires funded civic collateral and never invents 50c from thin air.');
}

console.log('--- ALL VERIFICATIONS PASSED ---');
