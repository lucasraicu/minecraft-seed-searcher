import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { world, system, ActionFormData, ModalFormData, MessageFormData, MockPlayer, createMockPlatform } from './mock_minecraft.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockStoragePort, MockEscrowPort, MockInventoryPort } from '../core/mock_ports.js';
import { CIVIC_KEY } from '../../src/runtime/civic_zones.js';
import { BANK_CARD_OWNER_PROPERTY } from '../../src/gameplay/bank_access.js';
import { SessionManager } from '../../src/gameplay/validation.js';
import { installFinancialGameplay, resetFinancialGameplayForTesting, handleFinancialCommand, financialServices } from '../../src/gameplay/financial_gameplay.js';
import { openGazeboServices, gazeboServiceAvailable } from '../../src/gameplay/gazebo_service.js';
import { openCrownAuctionMenu, openCrownClaimsMenu, type CrownAuctionMenuPort, type CrownMenuSnapshot } from '../../src/gameplay/crown_auction_ui.js';
import { CROWN_LOTS } from '../../src/core/auction_calendar.js';

const T = Date.parse('2026-10-26T17:00:00Z'); // Monday 12:00 Chicago
const SAT = Date.parse('2026-10-31T17:00:00Z'); // Saturday 12:00 Chicago

const originalNow = Date.now;
const originalActionShow = ActionFormData.prototype.show;
const originalMessageShow = MessageFormData.prototype.show;
const originalModalShow = ModalFormData.prototype.show;
const originalGetPlayers = world.getAllPlayers;
const originalRunInterval = system.runInterval;

beforeEach(() => {
  Date.now = () => T;
  MessageFormData.prototype.show = async () => ({ canceled: false, selection: 0 } as any);
  resetFinancialGameplayForTesting();
  system.runInterval = () => 0;
});

afterEach(() => {
  resetFinancialGameplayForTesting();
  Date.now = originalNow;
  ActionFormData.prototype.show = originalActionShow;
  MessageFormData.prototype.show = originalMessageShow;
  ModalFormData.prototype.show = originalModalShow;
  world.getAllPlayers = originalGetPlayers;
  system.runInterval = originalRunInterval;
});

function setupLotteryFixture(diamonds = 20) {
  const player = new MockPlayer('stock_payer', 'Rowan');
  const { platform } = createMockPlatform();
  platform.bank.maintenance = false;
  const storage = new MockStoragePort();
  const inventory = new MockInventoryPort();
  const escrow = new MockEscrowPort();
  const engine = new EconomyEngine(storage, escrow, inventory, { storageBackend: 'cow' });
  assert.equal(engine.initialize().ok, true);
  const account = platform.account(player as any);
  inventory.getOrCreateInventory(account).diamonds = diamonds;
  if (diamonds > 0) assert.equal(engine.deposit(account, diamonds).ok, true);
  engine.activateBankCard(account);
  engine.getBankCommission = () => ({ commissioned: true } as any);
  platform.engine = engine as any;
  let owned = true;
  player.getComponent = () => ({
    container: {
      size: 1,
      getItem: () => (owned ? { typeId: 'economy:bank_card', getDynamicProperty: (k: string) => (k === BANK_CARD_OWNER_PROPERTY ? account : undefined) } : undefined),
    },
  } as any);
  world.getAllPlayers = () => [player] as any;
  installFinancialGameplay(platform);
  return {
    player,
    platform,
    engine,
    inventory,
    account,
    removeCard: () => {
      owned = false;
    },
  };
}

function setupGazeboZone(player: MockPlayer) {
  const anchor = { dimension: player.dimension.id, ...player.location };
  const savedGet = world.getDynamicProperty;
  const savedGetBlock = (player.dimension as any).getBlock;
  const fixtureBlock = { typeId: 'minecraft:chiseled_quartz_block', dimension: player.dimension, location: { ...player.location } };
  const zone = {
    id: 'civic:gazebo',
    kind: 'gazebo',
    name: 'Gazebo',
    dimension: anchor.dimension,
    min: { x: anchor.x - 3, y: anchor.y - 1, z: anchor.z - 3 },
    max: { x: anchor.x + 3, y: anchor.y + 4, z: anchor.z + 3 },
    fixtures: [{ x: anchor.x, y: anchor.y, z: anchor.z, typeId: fixtureBlock.typeId, service: 'lottery' }],
  };
  world.getDynamicProperty = (key: string) => (key === CIVIC_KEY ? JSON.stringify([zone]) : savedGet(key));
  (player.dimension as any).getBlock = () => fixtureBlock;
  return {
    anchor,
    restore() {
      world.getDynamicProperty = savedGet;
      (player.dimension as any).getBlock = savedGetBlock;
    },
  };
}

test('chooser: stock Crown & Lottery shows two main icon buttons, live pot/lot data, Close last, and omits bid/close when unscheduled', async () => {
  const f = setupLotteryFixture();
  const gazebo = setupGazeboZone(f.player);
  const forms: Array<{ title: string; body: string; buttons: Array<{ text: string; icon?: string }> }> = [];
  ActionFormData.prototype.show = async function () {
    forms.push({ title: this.titleText ?? '', body: this.bodyText ?? '', buttons: [...this.buttons] });
    return { canceled: false, selection: this.buttons.length - 1 };
  };
  try {
    await openGazeboServices(f.player as any, f.platform, gazebo.anchor);
    assert.equal(forms.length, 1);
    assert.equal(forms[0].title, 'Crown & Lottery');
    assert.deepEqual(
      forms[0].buttons.map((b) => b.text.split('\n')[0]),
      ['Open lottery', 'Open auction', 'Close']
    );
    assert.equal(forms[0].buttons[0].icon, 'textures/items/paper');
    assert.equal(forms[0].buttons[1].icon, 'textures/items/book_normal');
    assert.equal(forms[0].buttons[2].icon, 'textures/ui/cancel');
    assert.match(forms[0].body, /Daily pot: §e0 coins§r · Next draw 2026-10-26 22:00 Chicago/);
    assert.match(forms[0].body, /Crown lot: None scheduled today/);
    assert.doesNotMatch(forms[0].body, /Closes/);

    // Now seed today's open Crown auction lot (Day 7: Netherite Ingot) and a pot of 25 coins.
    f.engine.getLedger().monetary.lotteryPotCoins = 25;
    f.engine.getLedger().auctions.set('auc-day7', {
      id: 'auc-day7',
      recordType: 'AUCTION',
      calendarId: 'cal-1',
      day: 7,
      startEpochMs: Date.parse('2026-10-26T05:00:00Z'),
      scheduledEndEpochMs: Date.parse('2026-10-27T03:00:00Z'),
      endEpochMs: Date.parse('2026-10-27T03:00:00Z'),
      settlementEpochMs: Date.parse('2026-10-27T03:00:00Z'),
      extensionsCount: 0,
      revision: 2,
      currentBid: 42,
      highBidderAccountId: f.account,
      status: 'OPEN',
    });

    await openGazeboServices(f.player as any, f.platform, gazebo.anchor);
    assert.equal(forms.length, 2);
    assert.equal(forms[1].buttons[1].icon, 'textures/items/netherite_ingot');
    assert.match(forms[1].body, /Daily pot: §e25 coins§r/);
    assert.match(forms[1].body, new RegExp(`Crown lot: §e${CROWN_LOTS[6].name}§r · Bid 42 coins · Closes`));
    assert.equal(SessionManager.isBusy(f.player as any), false);
  } finally {
    gazebo.restore();
  }
});

test('daily stock list: approved order, preserves 4/5 ticket purchases, icons, and clear no-purchase state', async () => {
  const f = setupLotteryFixture(20);
  const seen: Array<{ title: string; body: string; buttons: Array<{ text: string; icon?: string }> }> = [];
  ActionFormData.prototype.show = async function () {
    seen.push({ title: this.titleText ?? '', body: this.bodyText ?? '', buttons: [...this.buttons] });
    // Pick 4 tickets (index 3) on first call, then Close on any subsequent.
    return { canceled: false, selection: seen.length === 1 ? 3 : this.buttons.length - 1 };
  };
  await handleFinancialCommand(f.player as any, '!daily');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].title, 'Daily Lottery');
  assert.deepEqual(
    seen[0].buttons.map((b) => b.text.split('\n')[0]),
    ['1 ticket', '2 tickets', '3 tickets', '4 tickets', '5 tickets', 'Last draw', 'Mega Lottery', 'How the draw works', 'Close']
  );
  assert.ok(seen[0].buttons.every((b) => typeof b.icon === 'string' && b.icon.startsWith('textures/')));
  assert.equal(f.engine.getAccount(f.account)!.coins, 180);
  assert.equal(financialServices()!.lottery.dailyTicketsToday(f.account, T), 4);

  // With 4 bought today (1 left in daily cap), only 1 ticket is offered.
  seen.length = 0;
  ActionFormData.prototype.show = async function () {
    seen.push({ title: this.titleText ?? '', body: this.bodyText ?? '', buttons: [...this.buttons] });
    return { canceled: false, selection: 0 };
  };
  await handleFinancialCommand(f.player as any, '!daily');
  assert.deepEqual(
    seen[0].buttons.map((b) => b.text.split('\n')[0]),
    ['1 ticket', 'Last draw', 'Mega Lottery', 'How the draw works', 'Close']
  );
  assert.equal(f.engine.getAccount(f.account)!.coins, 175);
  assert.equal(financialServices()!.lottery.dailyTicketsToday(f.account, T), 5);

  // At daily cap (5/5): 0 ticket buttons, clear explanation, only informational/navigation options.
  seen.length = 0;
  ActionFormData.prototype.show = async function () {
    seen.push({ title: this.titleText ?? '', body: this.bodyText ?? '', buttons: [...this.buttons] });
    return { canceled: false, selection: this.buttons.length - 1 };
  };
  await handleFinancialCommand(f.player as any, '!daily');
  assert.deepEqual(
    seen[0].buttons.map((b) => b.text.split('\n')[0]),
    ['Last draw', 'Mega Lottery', 'How the draw works', 'Close']
  );
  assert.match(seen[0].body, /You have all five tickets for today/);

  // Saturday: 0 ticket buttons, clear Saturday explanation.
  Date.now = () => SAT;
  seen.length = 0;
  await handleFinancialCommand(f.player as any, '!daily');
  assert.deepEqual(
    seen[0].buttons.map((b) => b.text.split('\n')[0]),
    ['Last draw', 'Mega Lottery', 'How the draw works', 'Close']
  );
  assert.match(seen[0].body, /Daily sales reopen Sunday/);

  // Insufficient balance (< 5 coins): 0 ticket buttons, clear bank explanation.
  Date.now = () => T;
  resetFinancialGameplayForTesting();
  const poor = setupLotteryFixture(1); // 10 coins
  financialServices()!.lottery.buyDaily(poor.account, 2, 1, T); // 0 coins left, 2/5 bought
  seen.length = 0;
  await handleFinancialCommand(poor.player as any, '!daily');
  assert.deepEqual(
    seen[0].buttons.map((b) => b.text.split('\n')[0]),
    ['Last draw', 'Mega Lottery', 'How the draw works', 'Close']
  );
  assert.match(seen[0].body, /One ticket costs 5 coins/);
  assert.equal(SessionManager.isBusy(f.player as any), false);
  assert.equal(SessionManager.isBusy(poor.player as any), false);
});

test('navigation: Results -> My entries -> Back keeps context, refreshes Daily, opens How the draw works and Mega', async () => {
  const f = setupLotteryFixture(10);
  const visited: string[] = [];
  const actions: Array<(buttons: Array<{ text: string }>) => any> = [
    (btns) => btns.findIndex((b) => b.text.startsWith('Last draw')), // Daily -> Last draw
    (btns) => btns.findIndex((b) => b.text.startsWith('My entries')), // Results -> My entries
    (btns) => btns.findIndex((b) => b.text === 'Back'), // My entries -> Back to Results
    (btns) => btns.findIndex((b) => b.text === 'Back'), // Results -> Back to Daily
    (btns) => btns.findIndex((b) => b.text.startsWith('How the draw works')), // Daily -> How the draw works
    (btns) => btns.findIndex((b) => b.text === 'Back'), // Rules -> Back to Daily
    (btns) => btns.findIndex((b) => b.text.startsWith('Mega Lottery')), // Daily -> Mega Lottery
    (btns) => btns.findIndex((b) => b.text === 'Back'), // Mega Lottery -> Back to Daily
    (btns) => btns.findIndex((b) => b.text === 'Close'), // Back in Daily -> Close
  ];
  let step = 0;
  ActionFormData.prototype.show = async function () {
    visited.push(`${this.titleText}::${this.bodyText?.split('\n')[0] ?? ''}`);
    if (step === 3) {
      // Simulate a real live ticket purchase by another account while browsing Results/Entries.
      const bob = new MockPlayer('bob', 'Bob');
      const bobAccount = f.platform.account(bob as any);
      f.inventory.getOrCreateInventory(bobAccount).diamonds = 5;
      assert.equal(f.engine.deposit(bobAccount, 5).ok, true);
      financialServices()!.lottery.buyDaily(bobAccount, 2, 1, T);
    }
    const pick = actions[step++]?.(this.buttons);
    return typeof pick === 'number' ? { canceled: false, selection: pick } : pick;
  };

  await handleFinancialCommand(f.player as any, '!daily');
  assert.equal(step, actions.length);
  assert.deepEqual(
    visited.map((entry) => entry.split('::')[0]),
    [
      'Daily Lottery',
      'Daily Lottery · Draw results',
      'Daily Lottery · My entries',
      'Daily Lottery · Draw results',
      'Daily Lottery',
      'Daily Lottery · How the draw wo…',
      'Daily Lottery',
      'Saturday Mega Lottery',
      'Daily Lottery',
    ]
  );
  // Daily refreshed its pot after returning from Draw results.
  assert.match(visited[4], /§e10 coins§r in the draw/);
  assert.equal(f.engine.getAccount(f.account)!.coins, 100);
  assert.equal(SessionManager.isBusy(f.player as any), false);
});

test('cancel, X close, UserBusy and dock reach loss never buy and release session cleanly', async () => {
  const f = setupLotteryFixture(10);
  const gazebo = setupGazeboZone(f.player);
  try {
    // 1. UserBusy on Chooser.
    ActionFormData.prototype.show = async () => ({ canceled: true, cancelationReason: 'UserBusy' });
    await openGazeboServices(f.player as any, f.platform, gazebo.anchor);
    assert.equal(f.engine.getAccount(f.account)!.coins, 100);
    assert.equal(SessionManager.isBusy(f.player as any), false);

    // 2. X close inside Draw results / My entries never buys.
    let call = 0;
    ActionFormData.prototype.show = async function () {
      call++;
      if (call === 1) return { canceled: false, selection: this.buttons.findIndex((b) => b.text.startsWith('Last draw')) };
      if (call === 2) return { canceled: false, selection: this.buttons.findIndex((b) => b.text.startsWith('My entries')) };
      return { canceled: true, cancelationReason: 'UserClosed' };
    };
    await handleFinancialCommand(f.player as any, '!daily');
    assert.equal(call, 3);
    assert.equal(f.engine.getAccount(f.account)!.coins, 100);
    assert.equal(SessionManager.isBusy(f.player as any), false);

    // 2b. Native X close inside How the draw works exits immediately without returning to Daily or buying.
    call = 0;
    const ruleScreens: Array<{ title: string; body: string; buttons: string[] }> = [];
    ActionFormData.prototype.show = async function () {
      call++;
      ruleScreens.push({
        title: this.titleText ?? '',
        body: this.bodyText ?? '',
        buttons: this.buttons.map((b) => b.text.split('\n')[0]),
      });
      if (call === 1) return { canceled: false, selection: this.buttons.findIndex((b) => b.text.startsWith('How the draw works')) };
      return { canceled: true, cancelationReason: 'UserClosed' };
    };
    await handleFinancialCommand(f.player as any, '!daily');
    assert.equal(call, 2);
    assert.deepEqual(ruleScreens[1].buttons, ['Back']);
    assert.match(ruleScreens[1].body, /22:00 Chicago/);
    assert.match(ruleScreens[1].body, /Saturday is an off-day/);
    assert.match(ruleScreens[1].body, /overflow and all Saturday fees go to the Royal Treasury/);
    assert.match(ruleScreens[1].body, /at least 2 distinct buyers/);
    assert.equal(f.engine.getAccount(f.account)!.coins, 100);
    assert.equal(SessionManager.isBusy(f.player as any), false);

    // 3. Cancel (selection 1) and X close and UserBusy on Confirm never buy.
    for (const confirmResp of [
      { canceled: false, selection: 1 },
      { canceled: true, cancelationReason: 'UserClosed' },
      { canceled: true, cancelationReason: 'UserBusy' },
    ]) {
      ActionFormData.prototype.show = async () => ({ canceled: false, selection: 0 });
      MessageFormData.prototype.show = async function () {
        assert.equal(this.btn1, 'Pay and enter');
        assert.equal(this.btn2, 'Cancel');
        return confirmResp as any;
      };
      await handleFinancialCommand(f.player as any, '!daily');
      assert.equal(f.engine.getAccount(f.account)!.coins, 100);
      assert.equal(financialServices()!.lottery.dailyTicketsToday(f.account, T), 0);
      assert.equal(SessionManager.isBusy(f.player as any), false);
    }

    // 4. Walking out of gazebo dock reach (> 8 blocks) blocks openGazeboServices and active buy.
    f.player.location = { x: 20, y: 64, z: 0 };
    assert.equal(gazeboServiceAvailable(f.player as any, gazebo.anchor), false);
    let shown = false;
    ActionFormData.prototype.show = async () => {
      shown = true;
      return { canceled: true };
    };
    await openGazeboServices(f.player as any, f.platform, gazebo.anchor);
    assert.equal(shown, false);
  } finally {
    gazebo.restore();
  }
});

test('auction winnings live on auction side with pagination, authorized claim path, and fail-closed guards', async () => {
  const player = new MockPlayer('winner', 'Winner');
  let claimsAllowed = true;
  let claimedIds: string[] = [];
  const claims = Array.from({ length: 10 }, (_, idx) => ({
    id: `claim-${idx + 1}`,
    day: (idx % 24) + 1,
    revision: 1,
    winningBidCoins: 20 + idx,
    status: (idx === 0 ? 'PENDING' : idx === 9 ? 'BLOCKED' : 'CLAIMED') as 'PENDING' | 'CLAIMED' | 'BLOCKED',
  }));
  const port: CrownAuctionMenuPort = {
    account: () => 'acc-winner',
    access: (_p, service) => ({
      allowed: service === 'claims' ? claimsAllowed : true,
      reason: 'Visit the auction host with your paired Server Card.',
    }),
    snapshot: () =>
      ({
        activated: true,
        availableCoins: 100,
        maxBidCoins: 100,
        nextBidSequence: 1,
        auction: null,
        claims,
      } satisfies CrownMenuSnapshot),
    bid: () => ({ ok: false, message: 'No auction' }),
    claim: (req) => {
      claimedIds.push(req.claimId);
      claims[0].status = 'CLAIMED';
      claims[0].revision = 4;
      return { ok: true, message: 'Claimed!' };
    },
    now: () => T,
  };

  // Pagination: 10 claims -> page 1 has 8 items + Next page + Back; page 2 has 2 items + Previous page + Back.
  const seenMenus: Array<{ title: string; buttons: string[] }> = [];
  let step = 0;
  ActionFormData.prototype.show = async function () {
    const labels = this.buttons.map((b) => b.text.split('\n')[0]);
    seenMenus.push({ title: this.titleText ?? '', buttons: labels });
    step++;
    if (step === 1) return { canceled: false, selection: labels.indexOf('My auction winnings') };
    if (step === 2) return { canceled: false, selection: labels.indexOf('Next page') };
    if (step === 3) return { canceled: false, selection: 1 }; // 10th claim (BLOCKED) -> read-only detail
    if (step === 4) return { canceled: false, selection: 0 }; // Back to page 2
    if (step === 5) return { canceled: false, selection: labels.indexOf('Previous page') };
    if (step === 6) return { canceled: false, selection: 0 }; // 1st claim (PENDING) -> Winning item
    if (step === 7) {
      assert.ok(labels.includes('Collect reward'));
      assert.deepEqual(claimedIds, []);
      return { canceled: false, selection: labels.indexOf('Collect reward') };
    }
    return { canceled: false, selection: labels.indexOf('Close') };
  };
  MessageFormData.prototype.show = async function () {
    assert.equal(this.btn1, 'Collect reward');
    assert.equal(this.btn2, 'Cancel');
    return { canceled: false, selection: 0 };
  };

  await openCrownAuctionMenu(player as any, port, { allowClaimWinnings: true });
  assert.deepEqual(claimedIds, ['claim-1']);
  assert.equal(seenMenus[1].buttons.length, 10); // 8 claims + Next page + Back
  assert.equal(seenMenus[2].buttons.length, 4); // 2 claims + Previous page + Back
  assert.equal(seenMenus[3].title, 'Crown Auction · Winning item');
  assert.equal(SessionManager.isBusy(player as any), false);

  // Denied claims access blocks collection even if auction browsing is allowed.
  claimedIds = [];
  claims[0].status = 'PENDING';
  claims[0].revision = 1;
  claimsAllowed = false;
  step = 0;
  ActionFormData.prototype.show = async function () {
    const labels = this.buttons.map((b) => b.text.split('\n')[0]);
    step++;
    if (step === 1) return { canceled: false, selection: labels.indexOf('My auction winnings') };
    if (step === 2) return { canceled: false, selection: 0 }; // Shows read-only detail instead of claiming
    if (step === 3) {
      assert.ok(!labels.includes('Collect reward'));
      return { canceled: false, selection: labels.indexOf('Back') };
    }
    if (step === 4) return { canceled: false, selection: labels.indexOf('Back') };
    return { canceled: false, selection: labels.indexOf('Close') };
  };
  await openCrownAuctionMenu(player as any, port, { allowClaimWinnings: true });
  assert.deepEqual(claimedIds, []);

  // Shared openCrownClaimsMenu path still collects when authorized and refuses Cancel.
  claimsAllowed = true;
  let confirmations = 0;
  const chooseFromTeller = async (confirm: boolean) => {
    const choices = [null, 'Collect reward', 'Back', 'Close'];
    ActionFormData.prototype.show = async function () {
      const label = choices.shift();
      assert.notEqual(label, undefined, 'The collection form unexpectedly reopened');
      if (label === null) return { canceled: false, selection: 0 };
      const selection = this.buttons.findIndex(button => button.text.split('\n')[0] === label);
      assert.ok(selection >= 0, `Expected the ${label} action`);
      return { canceled: false, selection };
    };
    MessageFormData.prototype.show = async () => {
      confirmations++;
      return { canceled: false, selection: confirm ? 0 : 1 };
    };
    await openCrownClaimsMenu(player as any, port);
  };
  await chooseFromTeller(false);
  assert.equal(confirmations, 1);
  assert.deepEqual(claimedIds, []);

  await chooseFromTeller(true);
  assert.equal(confirmations, 2);
  assert.deepEqual(claimedIds, ['claim-1']);
  assert.equal(SessionManager.isBusy(player as any), false);
});
