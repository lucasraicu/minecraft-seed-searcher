import { world, type Player } from '@minecraft/server';
import { streakKillRewards, type PlayerStreakState } from '../core/streak_powers.js';
import { NativeCombatEffects, type RewardPlayer } from '../runtime/combat_effects.js';
import { combatEffectsFor } from '../runtime/owned_combat_effects.js';
import { appendAuditRecord, isOperator } from './admin_recovery_tools.js';

const enabledKey = 'economy:streak_test_world';
type TestTier = 3 | 5 | 7;
const overlays = new Map<string, { tier: TestTier; phoenixSpent: boolean }>();

export function testStreakTier(player: Pick<Player, 'id'> | undefined): TestTier | undefined {
  const overlay = player ? overlays.get(player.id) : undefined;
  return overlay && world.getDynamicProperty(enabledKey) === true ? overlay.tier : undefined;
}

export function testPhoenixState(player: Player, saved: PlayerStreakState): PlayerStreakState | undefined {
  const tier = testStreakTier(player);
  if (!tier) return;
  const spent = overlays.get(player.id)?.phoenixSpent === true;
  return { ...saved, currentStreak: tier, phoenixAvailable: tier === 7 && !spent, phoenixConsumedThisStreak: spent };
}

export function consumeTestPhoenix(player: Player): void {
  const overlay = overlays.get(player.id);
  if (!overlay || overlay.tier !== 7 || overlay.phoenixSpent) throw Error('Test Phoenix charge unavailable');
  overlay.phoenixSpent = true;
}

export function clearTestStreak(playerId: string): void {
  overlays.delete(playerId);
}

export function configureTestStreak(operator: Player, target: Player, action: string, inWilderness: boolean): string {
  if (!isOperator(operator) || !target.isValid) throw Error('Test streaks require an online player and an operator');
  const tier = Number(action);
  const setting = action === 'enable' || action === 'disable';
  if (!setting && (!['0','3','5','7'].includes(action) || world.getDynamicProperty(enabledKey) !== true)) {
    throw Error('Enable streak testing on the disposable test world, then choose 0, 3, 5, or 7');
  }
  if (!setting && tier !== 0 && !inWilderness) throw Error('Move the player to the wilderness before applying powers');

  const audit = { timestamp: Date.now(), operatorId: operator.id, operatorName: operator.name,
    targetId: setting ? 'world' : target.id, action: 'STREAK_TEST' as const, reason: action };
  if (!appendAuditRecord({ ...audit, status: 'ATTEMPTED' })) throw Error('Streak test audit is unavailable');
  try {
    if (setting) {
      world.setDynamicProperty(enabledKey, action === 'enable');
      if (world.getDynamicProperty(enabledKey) !== (action === 'enable')) throw Error('Test world setting did not save');
      if (action === 'disable') {
        for (const player of world.getAllPlayers()) {
          if (overlays.has(player.id)) removeTestEffects(player);
        }
        overlays.clear();
      }
    } else {
      if (overlays.has(target.id)) removeTestEffects(target);
      if (tier !== 0) {
        const now = Date.now(), effects = new NativeCombatEffects(() => target as unknown as RewardPlayer);
        const plan = effects.prepare({ owner: target.id, key: 'test_tier', id: 'test_tier', lifeSequence: 0,
          kind: 'KILL_REWARDS', status: 'PENDING', createdAt: now, rewards: streakKillRewards(tier)!, streak: tier }, now);
        if (plan?.execute() !== 'APPLIED') throw Error('Test streak effects could not be verified');
        overlays.set(target.id, { tier: tier as TestTier, phoenixSpent: false });
      }
    }
  } catch (error) {
    appendAuditRecord({ ...audit, status: 'FAILED', error: String(error) });
    throw error;
  }
  appendAuditRecord({ ...audit, status: 'COMMITTED' });
  console.log(`[STREAK_POWERS] ${JSON.stringify({ operator: operator.name, player: target.name, test: action })}`);
  return setting ? `Streak test mode ${action}d.` : tier === 0 ? 'Test tier cleared.' : `Applied test tier ${tier}.`;
}

function removeTestEffects(player: Player): void {
  const tier = overlays.get(player.id)?.tier;
  overlays.delete(player.id);
  const owned = combatEffectsFor(player);
  owned.suppress('speed');
  if (tier && tier >= 5) {
    owned.suppress('night_vision');
    owned.suppress('absorption');
  }
  if (tier && tier >= 7) owned.suppress('strength');
}
