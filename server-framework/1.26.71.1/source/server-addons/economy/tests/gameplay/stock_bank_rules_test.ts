import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { ActionFormData, FormCancelationReason } from '@minecraft/server-ui';
import { bankRulesSpec } from '../../src/gameplay/stock_bank_rules.js';
import { openTellerMenu } from '../../src/gameplay/teller_ui.js';
import { SessionManager } from '../../src/gameplay/validation.js';
import { buildMenu } from '../../src/gameplay/ui/menu.js';
import { createMockPlatform, MockPlayer } from './mock_minecraft.js';

describe('Stage 7A Stock Bank Rules & Fees', () => {
  const captured: Array<{ title: string; body: string; buttons: { text: string; icon?: string }[] }> = [];
  const queue: any[] = [];

  beforeEach(() => {
    captured.length = 0;
    queue.length = 0;

    ActionFormData.prototype.show = async function () {
      const form = this as any;
      captured.push({
        title: form.titleText ?? '',
        body: form.bodyText ?? '',
        buttons: [...(form.buttons ?? [])],
      });
      return queue.shift() ?? { canceled: true, cancelationReason: FormCancelationReason.UserClosed };
    };
  });

  it('derives live nondefault deposit rate, active cow withdrawal/tax, card cooldown, tiers and template price', () => {
    const spec = bankRulesSpec({
      config: {
        storageBackend: 'cow',
        diamondToCoinRate: 25,
        maxBalanceCoins: 50_000,
        minPriceCoins: 2,
        maxPriceCoins: 2500,
        maxLotsPerStall: 15,
      },
    });
    const { form, ids } = buildMenu(spec);
    const body = (form as any).bodyText as string;

    assert.equal((form as any).titleText, 'Bank · Rules & fees');
    assert.deepEqual(ids, ['exit']);
    assert.deepEqual((form as any).buttons.map((b: any) => b.text), ['Back']);

    assert.match(body, /1 ordinary diamond = 25 coins/);
    assert.match(body, /50,000 coins/);
    assert.match(body, /Current \(active\): 11 coins per diamond \(10 base \+ 1-coin fee\)/);
    assert.match(body, /Legacy: 25 coins per diamond \(0-coin fee\)/);
    assert.match(body, /Transfer fee: 0 coins/);
    assert.match(body, /Offline players can receive coins/);
    assert.match(body, /unique registered display names/);
    assert.match(body, /Current sales tax \(active\): 5% with fractional tax carried to the seller’s next sale/);
    assert.match(body, /Legacy mode: 0% market sales tax/);
    assert.match(body, /pending earnings until collected at a downstairs teller \(0 fee/);
    assert.match(body, /Activation: free \(0 coins\) at a downstairs teller, paired to your account/);
    assert.match(body, /reserves no stall or storage column until you enable a service/);
    assert.match(body, /Ask an operator for a lost card/);
    assert.match(body, /10 coins to open \(5 listings\), \+10c for 10, \+20c for 20 \(40c total; reopen closed stall free at saved tier; max 15 lots, prices 2–2,500c\)/);
    assert.match(body, /Free \(0 coins\) for 1 active request; \+10 coins for 5 active requests/);
    assert.match(body, /Price: 100 coins each/);
    assert.match(body, /needs 1 empty inventory slot/);
    assert.match(body, /read-only/i);
  });

  it('distinguishes active legacy withdrawal and 0% market tax when storageBackend is legacy', () => {
    const spec = bankRulesSpec({
      config: {
        storageBackend: 'legacy',
        diamondToCoinRate: 15,
      },
    });
    const { form } = buildMenu(spec);
    const body = (form as any).bodyText as string;

    assert.match(body, /1 ordinary diamond = 15 coins/);
    assert.match(body, /Legacy \(active\): 15 coins per diamond \(0-coin fee\)/);
    assert.match(body, /Current fee policy: 11 coins per diamond \(10 base \+ 1-coin fee\)/);
    assert.match(body, /Legacy sales tax \(active\): 0% market tax/);
    assert.match(body, /free \(0 coins\) at a downstairs teller\./);
  });

  it('opens read-only Bank Rules & fees from live Teller with nondefault rate, returns on Back, and closes cleanly on X', async () => {
    const env = createMockPlatform();
    const player = new MockPlayer('rules-teller', 'RulesAlice');
    SessionManager.release(player as any);
    env.inventory.registerPlayer(player);
    const accountId = env.platform.account(player as any);
    const acc = env.engine.getOrCreateAccount(accountId, player.name);
    acc.coins = 123;
    acc.revision++;

    const realConfig = env.engine.getConfig();
    env.engine.getConfig = () => ({ ...realConfig, storageBackend: 'cow', diamondToCoinRate: 20 });

    const seenTokens: Array<number | undefined> = [];
    const origShow = ActionFormData.prototype.show;
    ActionFormData.prototype.show = async function () {
      seenTokens.push(SessionManager.token(player as any));
      return origShow.call(this, player as any);
    };

    try {
      // Find Rules & fees on Teller dynamically (after deposit..collect + communityLinks)
      // On mock platform without stallSelection: 0..8 = deposit..collect, 9..11 = communityLinks, 12 = rules
      queue.push({ canceled: false, selection: 12 }); // Rules & fees
      queue.push({ canceled: false, selection: 0 }); // Back -> reopens Teller
      queue.push({ canceled: false, selection: 12 }); // Rules & fees again
      queue.push({ canceled: true, cancelationReason: FormCancelationReason.UserClosed }); // Native X

      await openTellerMenu(player as any, env.platform);

      assert.equal(captured.length, 4);
      assert.equal(captured[0].title, 'Bank · Teller');
      assert.match(captured[0].buttons[12].text, /^Rules & fees/);
      assert.equal(captured[0].buttons[12].icon, 'textures/items/book_normal');

      assert.equal(captured[1].title, 'Bank · Rules & fees');
      assert.match(captured[1].body, /1 ordinary diamond = 20 coins/);
      assert.match(captured[1].body, /Current \(active\): 11 coins per diamond/);
      assert.match(captured[1].body, /Ask an operator for a lost card/);
      assert.deepEqual(captured[1].buttons.map((b) => b.text), ['Back']);

      assert.equal(captured[2].title, 'Bank · Teller');
      assert.equal(captured[3].title, 'Bank · Rules & fees');

      assert.ok(seenTokens[0] !== undefined);
      assert.equal(seenTokens[1], seenTokens[0]);
      assert.equal(seenTokens[2], seenTokens[0]);
      assert.equal(seenTokens[3], seenTokens[0]);
      assert.equal(env.engine.getAccount(accountId)?.coins, 123);
      assert.equal(SessionManager.isBusy(player as any), false);
    } finally {
      ActionFormData.prototype.show = origShow;
    }
  });
});
