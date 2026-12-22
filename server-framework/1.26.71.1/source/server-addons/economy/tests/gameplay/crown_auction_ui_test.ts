import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayerPermissionLevel } from '@minecraft/server';
import { ActionFormData, MessageFormData, ModalFormData } from '@minecraft/server-ui';
import { openCrownAuctionMenu, openCrownClaimsMenu, showOperatorCrownCalendar, type CrownMenuSnapshot } from '../../src/gameplay/crown_auction_ui.js';
import { utcEpochToChicagoCivil } from '../../src/core/lottery_schedule.js';
import { CROWN_LOTS } from '../../src/core/auction_calendar.js';
import { SessionManager } from '../../src/gameplay/validation.js';

async function fixture(run: (f: any) => Promise<void>) {
  const messages: string[] = [], bids: any[] = [], claims: any[] = [], forms: any[] = [];
  const epoch = Date.UTC(2026, 9, 26);
  let identity = 'alice', access = true, time = epoch + 100;
  const state: CrownMenuSnapshot = { activated: true, availableCoins: 100, maxBidCoins: 120, nextBidSequence: 7,
    auction: { id: 'auction1', day: 1, revision: 3, currentBid: 20, highBidderName: 'Alice', ownBidCoins: 20,
      closesAt: epoch + 1000, settlesAt: epoch + 2000, status: 'OPEN' },
    claims: [{ id: 'claim1', day: 14, revision: 2, winningBidCoins: 30, status: 'PENDING' }] };
  const player: any = { id: 'crown-ui', isValid: true, playerPermissionLevel: PlayerPermissionLevel.Member, sendMessage: (message: string) => messages.push(message) };
  const port: any = { account: () => identity, access: () => ({ allowed: access, reason: 'Return to the teller' }),
    snapshot: () => state, now: () => time,
    bid: (request: any) => { bids.push(request); return { ok: true, message: 'Bid saved' }; },
    claim: (request: any) => { claims.push(request); return { ok: true, message: 'Reward delivered' }; } };
  const originals = [ActionFormData.prototype.show, ModalFormData.prototype.show, MessageFormData.prototype.show];
  const f: any = { messages, bids, claims, forms, state, player, port, actions: [0, 'Close'],
    confirm: () => {}, setAccess: (v: boolean) => { access = v; }, setIdentity: (v: string) => { identity = v; },
    setTime: (v: number) => { time = epoch + v; } };
  ActionFormData.prototype.show = async function () {
    forms.push(this);
    const next = f.actions.shift();
    if (next && typeof next === 'object') return next as any;
    const label = typeof next === 'string' ? next : next === undefined ? 'Close' : undefined;
    const selection = label ? this.buttons.findIndex((button: any) => button.text.split('\n')[0] === label) : next;
    return { canceled: false, selection } as any;
  };
  ModalFormData.prototype.show = async () => ({ canceled: false, formValues: [f.amount ?? '30'] } as any);
  MessageFormData.prototype.show = async function () {
    forms.push(this);
    f.confirm();
    if (f.confirmResponse) return f.confirmResponse as any;
    return { canceled: false, selection: f.cancel ? 1 : 0 } as any;
  };
  try { await run(f); }
  finally { ActionFormData.prototype.show = originals[0] as any; ModalFormData.prototype.show = originals[1] as any; MessageFormData.prototype.show = originals[2] as any; }
}

test('auction confirmation submits exact identity, captured revision and one persisted sequence', async () => {
  await fixture(async f => {
    await openCrownAuctionMenu(f.player, f.port);
    assert.deepEqual(f.bids, [{ accountId: 'alice', auctionId: 'auction1', amount: 30, sequence: 7, expectedRevision: 3 }]);
    assert.ok(f.messages.includes('§aBid saved'));
    assert.ok(f.forms.some((form: any) => JSON.stringify(form).includes('Additional coins held: 10')));
  });
});
test('stale, closed, inaccessible and changed-identity confirmations cannot submit a bid', async () => {
  for (const change of [(f: any) => { f.state.auction.revision++; }, (f: any) => f.setTime(1000),
    (f: any) => f.setAccess(false), (f: any) => f.setIdentity('bob')]) {
    await fixture(async f => { f.confirm = () => change(f); await openCrownAuctionMenu(f.player, f.port); assert.equal(f.bids.length, 0); });
  }
});
test('cancel and invalid whole-coin amounts do not create a bid', async () => {
  for (const amount of ['29.5', '1e2', '121', '-5']) {
    await fixture(async f => { f.amount = amount; await openCrownAuctionMenu(f.player, f.port); assert.equal(f.bids.length, 0); });
  }
  await fixture(async f => { f.cancel = true; await openCrownAuctionMenu(f.player, f.port); assert.equal(f.bids.length, 0); });
});
test('activation failure explains the missing teller/card step before showing a menu', async () => {
  await fixture(async f => { f.state.activated = false; await openCrownAuctionMenu(f.player, f.port);
    assert.equal(f.forms.length, 0); assert.ok(f.messages[0].includes('activate your server card')); });
});
test('future lots require a daily peek confirmation and a cancelled payment reveals nothing', async () => {
  for (const cancel of [true, false]) await fixture(async f => {
    f.state.peek = {auctionId:'auction1',unlocked:false};
    let paid = 0;
    f.port.peek = (account:string, id:string) => {assert.equal(account,'alice');assert.equal(id,'auction1');paid++;return [2,3,4];};
    f.actions = cancel ? ['3-day sneak peek','Close'] : ['3-day sneak peek',0,'Close'];
    f.cancel = cancel;
    await openCrownAuctionMenu(f.player,f.port);
    assert.equal(paid,cancel ? 0 : 1);
    assert.equal(f.forms.some((form:any)=>form.titleText==='Upcoming Crown lots'),!cancel);
    assert.ok(!f.forms.some((form:any)=>JSON.stringify(form).includes('Lots & calendar')));
  });
});
test('a claim confirmation submits its saved ID and revision without charging again', async () => {
  await fixture(async f => {
    f.actions = [0, 0];
    await openCrownClaimsMenu(f.player, f.port);
    assert.deepEqual(f.claims, [{ accountId: 'alice', claimId: 'claim1', expectedRevision: 2 }]);
    assert.equal(f.forms[0]?.titleText, 'Crown Auction · My winnings');
    assert.equal(f.forms[0]?.buttons?.[0]?.icon, 'textures/items/apple_golden');
    assert.equal(f.forms[1]?.titleText, 'Crown Auction · Winning item');
    assert.match(f.forms[1]?.buttons?.[0]?.text ?? '', /^Collect reward/);
    assert.ok(f.forms.some((form: any) => JSON.stringify(form).includes('Collection fee: 0 coins')));
  });
});
test('ambiguous, completed and changed claims are never automatically retried', async () => {
  for (const status of ['BLOCKED', 'DELIVERY_INTENT', 'CLAIMED']) {
    await fixture(async f => {
      f.state.claims[0].status = status;
      f.actions = [0, 0, 1];
      await openCrownClaimsMenu(f.player, f.port);
      assert.equal(f.claims.length, 0);
      assert.equal(f.forms[1]?.titleText, 'Crown Auction · Winning item');
      assert.deepEqual(f.forms[1]?.buttons?.map((b: any) => b.text), ['Back']);
    });
  }
  await fixture(async f => {
    let confirmed = false;
    f.actions = [0, 0];
    f.confirm = () => { confirmed = true; f.state.claims[0].revision++; };
    await openCrownClaimsMenu(f.player, f.port);
    assert.equal(confirmed, true);
    assert.equal(f.claims.length, 0);
  });
  await fixture(async f => {
    let steps = 0;
    f.actions = [0, 0];
    const origSnap = f.port.snapshot;
    f.port.snapshot = () => {
      steps++;
      if (steps >= 4) f.state.claims[0].revision++;
      return origSnap();
    };
    await openCrownClaimsMenu(f.player, f.port);
    assert.equal(f.claims.length, 0);
    assert.ok(f.messages.some((m: string) => m.includes('saved claim changed')));
  });
});
test('claim rejection preserves gateway error and makes only one submission', async () => {
  await fixture(async f => {
    f.actions = [0, 0];
    f.port.claim = (request: any) => { f.claims.push(request); return { ok: false, message: 'Make room for all three stacks.' }; };
    await openCrownClaimsMenu(f.player, f.port);
    assert.equal(f.claims.length, 1); assert.ok(f.messages.some((m: string) => m.includes('all three stacks')));
  });
});
test('thrown adapter failure releases the menu session for a later visit', async () => {
  await fixture(async f => {
    f.port.bid = () => { throw new Error('uncertain commit'); };
    await openCrownAuctionMenu(f.player, f.port);
    assert.ok(f.messages.some((m: string) => m.includes('saved result')));
    f.actions = [0, 0]; await openCrownClaimsMenu(f.player, f.port);
    assert.equal(f.claims.length, 1);
  });
});
test('public auction menu shows only the authenticated owners reward status and never collects remotely', async () => {
  await fixture(async f => {
    f.actions = ['My auction winnings', 0, 0, 1, 'Close'];
    await openCrownAuctionMenu(f.player, f.port);
    assert.ok(f.forms.some((form: any) => JSON.stringify(form).includes('Ready to collect at the auction host')));
    assert.equal(f.claims.length, 0);
  });
});
test('a second auction form cannot overlap a pending confirmation', async () => {
  await fixture(async f => {
    let second: Promise<void> | undefined;
    f.confirm = () => { second = openCrownAuctionMenu(f.player, f.port); };
    await openCrownAuctionMenu(f.player, f.port); await second;
    assert.equal(f.bids.length, 1);
    assert.ok(f.messages.some((message: string) => message.includes('already open')));
  });
});
test('auction respects other bank menus and nested teller claims preserve the callers session', async () => {
  await fixture(async f => {
    assert.equal(SessionManager.acquire(f.player, 'teller'), true);
    try {
      await openCrownAuctionMenu(f.player, f.port);
      assert.equal(f.forms.length, 0);
      assert.equal(SessionManager.isBusy(f.player), true);
      f.actions = [0, 0];
      await openCrownClaimsMenu(f.player, f.port, { callerOwnsSession: true });
      assert.equal(f.claims.length, 1);
      assert.equal(SessionManager.isBusy(f.player), true);
    } finally { SessionManager.release(f.player); }
  });
});

test('ranked bidder navigation shows recorded accepted evidence without submitting a financial action',async()=>{
 await fixture(async f=>{
  f.state.auction.bidders=[{kind:'CROWN_BIDDER',auctionId:'auction1',accountId:'alice',displayName:'Offline Alice',highest:20,acceptedCount:2,recent:[{amount:10,at:Date.UTC(2026,9,26),revision:2},{amount:20,at:Date.UTC(2026,9,26)+1,revision:3}]}];
  f.actions=['Bidder history',0,0,1,'Close'];await openCrownAuctionMenu(f.player,f.port);
  assert.equal(f.bids.length,0);assert.equal(f.claims.length,0);assert(f.forms.some((form:any)=>form.buttons?.some((b:any)=>b.text.includes('Offline Alice')&&b.text.includes('20 coins')&&b.icon==='textures/items/gold_nugget')));assert(f.forms.some((form:any)=>form.bodyText?.includes('2 recorded accepted bids')));
 });
});

test('winnings view, paging, Back, Cancel and X preserve state and require explicit Collect before confirmation', async () => {
  await fixture(async f => {
    f.state.claims = Array.from({ length: 10 }, (_, idx) => ({
      id: `claim-${idx + 1}`,
      day: (idx % 24) + 1,
      revision: idx + 1,
      winningBidCoins: 20 + idx,
      status: idx === 0 ? 'PENDING' : idx === 8 ? 'CLAIMED' : idx === 9 ? 'BLOCKED' : 'PENDING',
    }));
    // Flow: Winnings p1 -> Next page (p2) -> pick claim-10 (idx 1, BLOCKED) -> Back (stays p2)
    //       -> Previous page (p1) -> pick claim-1 (idx 0, PENDING) -> Collect reward -> Cancel (returns to Winning item)
    //       -> Collect reward -> Confirm!
    let confirms = 0;
    f.confirm = () => {
      confirms++;
      f.cancel = confirms === 1;
    };
    f.actions = [
      8, // Next page on My winnings (8 items + Next + Close)
      1, // claim-10 (BLOCKED) on page 2
      0, // Back from Winning item -> returns to page 2
      2, // Previous page (2 items + Previous + Close)
      0, // claim-1 (PENDING) on page 1 -> Winning item
      0, // Collect reward -> Confirm (Cancel on 1st try, returns to Winning item)
      0, // Collect reward -> Confirm (Confirm on 2nd try)
    ];
    await openCrownClaimsMenu(f.player, f.port);
    assert.equal(confirms, 2);
    assert.deepEqual(f.claims, [{ accountId: 'alice', claimId: 'claim-1', expectedRevision: 1 }]);
    assert.equal(f.forms[0].titleText, 'Crown Auction · My winnings');
    assert.equal(f.forms[1].titleText, 'Crown Auction · My winnings');
    assert.match(f.forms[1].buttons[0].text, /Collected/);
    assert.match(f.forms[1].buttons[1].text, /Held for operator review/);
    assert.equal(f.forms[2].titleText, 'Crown Auction · Winning item');
    assert.equal(f.forms[3].titleText, 'Crown Auction · My winnings');
    assert.equal(f.forms[3].buttons.length, 4); // Back stayed on page 2
    assert.equal(f.forms[4].titleText, 'Crown Auction · My winnings');
    assert.equal(f.forms[4].buttons.length, 10); // Previous page returned to page 1
  });

  // X (UserClosed) on Winning item or Confirm never submits a claim.
  for (const closeAt of ['detail', 'confirm'] as const) {
    await fixture(async f => {
      f.actions = closeAt === 'detail'
        ? [0, { canceled: true, cancelationReason: 'UserClosed' }]
        : [0, 0];
      if (closeAt === 'confirm') f.confirmResponse = { canceled: true, cancelationReason: 'UserClosed' };
      await openCrownClaimsMenu(f.player, f.port);
      assert.equal(f.claims.length, 0);
    });
  }
});

test('bidder list paging supports Next/Previous/Back/X without financial mutation', async () => {
  await fixture(async f => {
    f.state.auction.bidders = Array.from({ length: 10 }, (_, idx) => ({
      kind: 'CROWN_BIDDER',
      auctionId: 'auction1',
      accountId: `acc-${idx + 1}`,
      displayName: `Bidder ${idx + 1}`,
      highest: 100 - idx,
      acceptedCount: 1,
      recent: [{ amount: 100 - idx, at: Date.UTC(2026, 9, 26) + idx, revision: idx + 2 }],
    }));
    // Auction -> Bidder history -> Next page (idx 8) -> pick 9th bidder (idx 0) -> Back -> Previous (idx 2) -> X
    f.actions = ['Bidder history', 8, 0, 0, 2, { canceled: true, cancelationReason: 'UserClosed' }];
    await openCrownAuctionMenu(f.player, f.port);
    assert.equal(f.bids.length, 0);
    assert.equal(f.claims.length, 0);
    const bidderPages = f.forms.filter((form: any) => form.titleText === 'Crown Auction · Bidder history');
    assert.equal(bidderPages.length, 4);
    assert.ok(bidderPages[1].buttons[0].text.includes('9. Bidder 9'));
    assert.ok(bidderPages[2].buttons[0].text.includes('9. Bidder 9'));
    assert.ok(bidderPages[3].buttons[0].text.includes('1. Bidder 1'));
    assert.ok(f.forms.some((form: any) => form.titleText === 'Crown Auction · Bid history' && form.bodyText.includes('Bidder: Bidder 9')));
  });
});

test('operator Crown calendar enforces operator access, 6-per-page navigation, detail Back and permission drops', async () => {
  await fixture(async f => {
    await showOperatorCrownCalendar(f.player, () => true);
    assert.equal(f.forms.length, 0);
  });

  await fixture(async f => {
    f.player.playerPermissionLevel = PlayerPermissionLevel.Operator;
    // Page 1 -> Next -> Page 2 -> Day 7 (idx 0) -> Back -> Previous -> Back (exit)
    f.actions = [6, 0, 0, 6, 7];
    await showOperatorCrownCalendar(f.player, () => true);
    const pages = f.forms.filter((form: any) => form.titleText === 'Crown Calendar');
    assert.equal(pages.length, 4);
    assert.equal(pages[0].buttons[0].icon, 'textures/items/diamond_pickaxe');
    assert.match(pages[0].buttons[5].text, /Bundle \(3\)/);
    assert.equal(pages[1].buttons[0].icon, 'textures/items/netherite_ingot');
    const detail = f.forms.find((form: any) => form.titleText === 'Crown Calendar · Netherite Ingot');
    assert.ok(detail);
    assert.match(detail.bodyText, /Day 7: Netherite Ingot/);
    assert.match(detail.bodyText, /Equipment has full durability\. Rewards wait safely/);
  });

  // Dropping operator permission mid-calendar exits immediately before opening detail.
  await fixture(async f => {
    Object.defineProperty(f.player, 'playerPermissionLevel', {
      configurable: true,
      get: () => (f.forms.length === 0 ? PlayerPermissionLevel.Operator : PlayerPermissionLevel.Member),
    });
    f.actions = [0, 0];
    await showOperatorCrownCalendar(f.player, () => true);
    assert.equal(f.forms.length, 1);
  });
});

test('Crown Rules & fees is reachable from auction listing, shows exact close vs settlement and peek/collection rules, and respects Back/X/access', async () => {
  await fixture(async f => {
    // Use realistic Chicago 21:30 close vs 22:00 settlement on 2026-10-26 (CDT, UTC-5)
    f.state.auction.closesAt = Date.UTC(2026, 9, 27, 2, 30); // 2026-10-26 21:30 Chicago
    f.state.auction.settlesAt = Date.UTC(2026, 9, 27, 3, 0); // 2026-10-26 22:00 Chicago
    f.setTime(-5000);
    // Rules -> Back -> Rules -> X (UserClosed)
    f.actions = ['Rules & fees', 0, 'Rules & fees', { canceled: true, cancelationReason: 'UserClosed' }];
    await openCrownAuctionMenu(f.player, f.port, { allowClaimWinnings: true });

    assert.equal(f.bids.length, 0);
    assert.equal(f.claims.length, 0);
    assert.equal(f.forms[0].titleText, 'Daily Crown Auction');
    assert.match(f.forms[0].buttons.find((button:any) => button.text.startsWith('Rules & fees')).text, /^Rules & fees/);
    assert.equal(f.forms[0].buttons.at(-1).text, 'Close');

    const rulesForm = f.forms[1];
    assert.equal(rulesForm.titleText, 'Crown Auction · Rules & fees');
    assert.deepEqual(rulesForm.buttons.map((b: any) => b.text), ['Back']);
    assert.match(rulesForm.bodyText, /24-day lot calendar/);
    assert.match(rulesForm.bodyText, /Opens 00:00 Chicago\. New lots close and settle at 22:00\. Each open lot shows its saved close and settlement times/);
    assert.match(rulesForm.bodyText, /Today \(Day 1\): closes 2026-10-26 21:30 Chicago; settles 2026-10-26 22:00 Chicago/);
    assert.match(rulesForm.bodyText, /Opening minimum: 10 coins\. Minimum raise: 2 coins or 5% rounded up, whichever is greater\./);
    assert.match(rulesForm.bodyText, /Today’s next valid bid: 22 coins/);
    assert.match(rulesForm.bodyText, /Only the current leader’s coins are held in escrow/);
    assert.match(rulesForm.bodyText, /Outbid funds return to your available balance/);
    assert.match(rulesForm.bodyText, /Fee: 50 coins .* preview up to 3 upcoming lots/);
    assert.match(rulesForm.bodyText, /Days 1–23 of the 24-day calendar/);
    assert.match(rulesForm.bodyText, /Free to reopen .* until midnight Chicago/);
    assert.match(rulesForm.bodyText, /Collection fee: 0 coins/);
    assert.match(rulesForm.bodyText, /Gazebo Lottery & Auctions host \(claiming enabled here\) and at a downstairs Bank Teller via Ready to collect/);
    assert.equal(f.forms[2].titleText, 'Daily Crown Auction');
    assert.equal(f.forms[3].titleText, 'Crown Auction · Rules & fees');
    assert.equal(f.forms.length, 4);
  });

  // Dropping access while viewing Rules exits cleanly without reopening the listing.
  await fixture(async f => {
    const origShow = ActionFormData.prototype.show;
    let shown = 0;
    ActionFormData.prototype.show = async function () {
      f.forms.push(this);
      shown++;
      if (shown === 1) return { canceled: false, selection: this.buttons.findIndex((button:any) => button.text.startsWith('Rules & fees')) } as any;
      f.setAccess(false);
      return { canceled: false, selection: 0 } as any; // Back clicked after access lost
    };
    try {
      await openCrownAuctionMenu(f.player, f.port);
      assert.equal(f.forms.length, 2);
      assert.equal(f.forms[1].titleText, 'Crown Auction · Rules & fees');
      assert.equal(f.forms[1].bodyText.includes('claiming enabled here'), false);
    } finally {
      ActionFormData.prototype.show = origShow;
    }
  });
});

test('unaffordable Crown Peek blocks before confirmation while already-unlocked peek reopens free', async () => {
  await fixture(async f => {
    f.state.availableCoins = 49;
    f.state.peek = { auctionId: 'auction1', unlocked: false };
    let confirms = 0;
    let peeks = 0;
    const origConfirm = MessageFormData.prototype.show;
    MessageFormData.prototype.show = async function () {
      confirms++;
      return { canceled: false, selection: 0 } as any;
    };
    f.port.peek = () => {
      peeks++;
      return [2, 3, 4];
    };
    f.actions = ['3-day sneak peek', 'Close'];
    try {
      await openCrownAuctionMenu(f.player, f.port);
    } finally {
      MessageFormData.prototype.show = origConfirm;
    }
    assert.match(f.forms[0].buttons[2].text, /Need 50c \(you have 49c\)/);
    assert.equal(confirms, 0);
    assert.equal(peeks, 0);
    assert.ok(f.messages.some(m => /Sneak Peek: requires 50 coins \(available: 49 coins\)/.test(m)));
    assert.equal(SessionManager.isBusy(f.player), false);
  });

  await fixture(async f => {
    f.state.availableCoins = 0;
    f.state.peek = { auctionId: 'auction1', unlocked: true };
    let confirms = 0;
    let peeks = 0;
    const origConfirm = MessageFormData.prototype.show;
    MessageFormData.prototype.show = async function () {
      confirms++;
      return { canceled: false, selection: 0 } as any;
    };
    f.port.peek = () => {
      peeks++;
      return [2, 3, 4];
    };
    f.actions = ['Reopen sneak peek', 3, 'Close'];
    try {
      await openCrownAuctionMenu(f.player, f.port);
    } finally {
      MessageFormData.prototype.show = origConfirm;
    }
    assert.match(f.forms[0].buttons[2].text, /Unlocked · Free to reopen today/);
    assert.equal(confirms, 0);
    assert.equal(peeks, 1);
    assert.equal(f.forms.some((form: any) => form.titleText === 'Upcoming Crown lots'), true);
    assert.equal(SessionManager.isBusy(f.player), false);
  });
});

test('unlocked Crown Peek reopens free at 22:30 Chicago with 0 balance and expires at midnight Chicago', async () => {
  const { EconomyEngine } = await import('../../src/core/engine.js');
  const { FinancialGateway } = await import('../../src/core/financial_gateway.js');
  const { crownPeekStatus, unlockCrownPeek } = await import('../../src/core/crown_peek.js');
  const { MockStoragePort, MockEscrowPort, MockInventoryPort } = await import('../core/mock_ports.js');

  const engine = new EconomyEngine(new MockStoragePort(), new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
  assert.equal(engine.initialize().ok, true);
  const gateway = new FinancialGateway(engine);
  const account = 'acc_peek_clock';
  engine.getOrCreateAccount(account, 'PeekTester');
  engine.activateBankCard(account);
  engine.adminGiveCoins('op', account, 50, 'seed exact peek price');

  // Day 1 is 2026-10-26 Chicago (CDT = UTC-5)
  const day1Morning = Date.parse('2026-10-26T17:00:00Z'); // 12:00 CDT
  const day1After22 = Date.parse('2026-10-27T03:30:00Z'); // 22:30 CDT (same day after 22:00!)
  const day2Midnight = Date.parse('2026-10-27T05:00:00Z'); // 00:00 CDT next day (midnight!)

  engine.getLedger().auctionCalendar = {
    calendarId: 'cal_peek',
    firstChicagoDate: '2026-10-26',
    configuredBy: 'op',
    configuredAt: day1Morning,
  };
  engine.getLedger().auctions.set('crown:cal_peek:1', {
    id: 'crown:cal_peek:1',
    recordType: 'AUCTION',
    calendarId: 'cal_peek',
    day: 1,
    startEpochMs: Date.parse('2026-10-26T05:00:00Z'),
    scheduledEndEpochMs: Date.parse('2026-10-27T03:00:00Z'),
    endEpochMs: Date.parse('2026-10-27T03:00:00Z'),
    settlementEpochMs: Date.parse('2026-10-27T03:00:00Z'),
    extensionsCount: 0,
    revision: 1,
    currentBid: 0,
    highBidderAccountId: null,
    status: 'OPEN',
  });
  engine.getLedger().auctions.set('crown:cal_peek:2', {
    id: 'crown:cal_peek:2',
    recordType: 'AUCTION',
    calendarId: 'cal_peek',
    day: 2,
    startEpochMs: day2Midnight,
    scheduledEndEpochMs: Date.parse('2026-10-28T03:00:00Z'),
    endEpochMs: Date.parse('2026-10-28T03:00:00Z'),
    settlementEpochMs: Date.parse('2026-10-28T03:00:00Z'),
    extensionsCount: 0,
    revision: 1,
    currentBid: 0,
    highBidderAccountId: null,
    status: 'OPEN',
  });

  // Pay 50c once on Day 1 -> balance becomes 0
  assert.deepEqual(unlockCrownPeek(gateway, account, 'crown:cal_peek:1', day1Morning), [2, 3, 4]);
  assert.equal(engine.getAccount(account)!.coins, 0);

  // At 22:30 CDT (past 22:00!), Day 1 peek is STILL unlocked and reopens free even with 0 coins!
  assert.equal(crownPeekStatus(gateway, account, day1After22)?.unlocked, true);
  assert.deepEqual(unlockCrownPeek(gateway, account, 'crown:cal_peek:1', day1After22), [2, 3, 4]);
  assert.equal(engine.getAccount(account)!.coins, 0);

  // At 00:00 CDT (midnight), Day 2 starts and Day 1 peek expires!
  const day2Status = crownPeekStatus(gateway, account, day2Midnight);
  assert.equal(day2Status?.day, 2);
  assert.equal(day2Status?.unlocked, false);
});

test('returning bidder standing requires saved bidder evidence and never infers balance or coin return', async () => {
  const at = Date.UTC(2026, 9, 26, 12, 0);
  // Confirmed leading when ownBidCoins > 0 matches saved bidder evidence.
  await fixture(async f => {
    f.state.auction.closesAt = Date.UTC(2026, 9, 27, 2, 30);
    f.state.auction.settlesAt = Date.UTC(2026, 9, 27, 3, 0);
    f.setTime(-5000);
    f.state.auction.bidders = [{
      kind: 'CROWN_BIDDER',
      auctionId: 'auction1',
      accountId: 'alice',
      displayName: 'Alice',
      highest: 20,
      acceptedCount: 2,
      recent: [{ amount: 10, at, revision: 2 }, { amount: 20, at: at + 1, revision: 3 }],
    }];
    f.actions = ['Close'];
    await openCrownAuctionMenu(f.player, f.port);
    const body = f.forms[0].bodyText;
    assert.match(body, /You are leading · 20 coins/);
    assert.match(body, /Your standing: Confirmed leading \(20 coins · 2 accepted bids\)/);
  });

  // Confirmed previously outbid uses saved bidder evidence without inferring balance or coin return.
  await fixture(async f => {
    f.state.availableCoins = 5;
    f.state.auction.currentBid = 30;
    f.state.auction.highBidderName = 'Bob';
    f.state.auction.ownBidCoins = 0;
    f.state.auction.closesAt = Date.UTC(2026, 9, 27, 2, 30);
    f.state.auction.settlesAt = Date.UTC(2026, 9, 27, 3, 0);
    f.setTime(-5000);
    f.state.auction.bidders = [
      { kind: 'CROWN_BIDDER', auctionId: 'auction1', accountId: 'bob', displayName: 'Bob', highest: 30, acceptedCount: 1, recent: [{ amount: 30, at: at + 2, revision: 4 }] },
      { kind: 'CROWN_BIDDER', auctionId: 'auction1', accountId: 'alice', displayName: 'Alice', highest: 20, acceptedCount: 1, recent: [{ amount: 20, at, revision: 3 }] },
    ];
    f.actions = ['Close'];
    await openCrownAuctionMenu(f.player, f.port);
    const body = f.forms[0].bodyText;
    assert.match(body, /Leader · Bob · 30 coins/);
    assert.match(body, /Your standing: Previously outbid \(your highest accepted bid: 20 coins · 1 accepted bid\)/);
    assert.match(body, /Your held funds: 0 coins · Available: 5 coins/);
    assert.doesNotMatch(body, /20 coins returned|returned 20/);
  });

  // Without saved bidder evidence for this player (or inconsistent non-outbid evidence), no standing is claimed.
  for (const bidders of [
    undefined,
    [{ kind: 'CROWN_BIDDER', auctionId: 'auction1', accountId: 'bob', displayName: 'Bob', highest: 30, acceptedCount: 1, recent: [{ amount: 30, at, revision: 4 }] }],
    [{ kind: 'CROWN_BIDDER', auctionId: 'auction1', accountId: 'alice', displayName: 'Alice', highest: 30, acceptedCount: 1, recent: [{ amount: 30, at, revision: 4 }] }],
  ]) {
    await fixture(async f => {
      f.state.auction.currentBid = 30;
      f.state.auction.highBidderName = 'Bob';
      f.state.auction.ownBidCoins = 0;
      f.state.auction.bidders = bidders as any;
      f.actions = ['Close'];
      await openCrownAuctionMenu(f.player, f.port);
      assert.doesNotMatch(f.forms[0].bodyText, /Your standing:/);
      assert.doesNotMatch(f.forms[0].bodyText, /Previously outbid|Confirmed leading/);
    });
  }
});

test('auction phases show truthful Chicago deadlines before and after close, handle shared deadlines, and hide next minimum after close', async () => {
  const close2130 = Date.UTC(2026, 9, 27, 2, 30); // 2026-10-26 21:30 Chicago
  const settle2200 = Date.UTC(2026, 9, 27, 3, 0); // 2026-10-26 22:00 Chicago

  // Open with shared 22:00 deadline shows combined deadline and next minimum in menu and rules.
  await fixture(async f => {
    f.state.auction.closesAt = settle2200;
    f.state.auction.settlesAt = settle2200;
    f.port.now = () => settle2200 - 60_000;
    f.actions = ['Rules & fees', 0, 'Close']; // Rules -> Back -> Close
    await openCrownAuctionMenu(f.player, f.port);
    const mainBody = f.forms[0].bodyText;
    assert.match(mainBody, /Next valid bid: 22 coins/);
    assert.match(mainBody, /Bidding closes & settles: 2026-10-26 22:00 Chicago/);
    assert.doesNotMatch(mainBody, /\nSettlement:/);
    assert.match(f.forms[0].buttons[0].text, /^Review a bid\n.*Minimum 22 coins/);
    const rulesBody = f.forms[1].bodyText;
    assert.match(rulesBody, /Today \(Day 1\): closes and settles 2026-10-26 22:00 Chicago\./);
    assert.match(rulesBody, /Today’s next valid bid: 22 coins\./);
  });

  // Closed pending settlement (distinct 21:30 close vs 22:00 settle) hides next minimum everywhere.
  await fixture(async f => {
    f.state.auction.closesAt = close2130;
    f.state.auction.settlesAt = settle2200;
    f.port.now = () => close2130 + 60_000; // 21:31 Chicago (after close, before settlement)
    f.actions = ['Bidder history', 0, 'Rules & fees', 0, 'Close']; // Bidder history -> Back -> Rules -> Back -> Close
    await openCrownAuctionMenu(f.player, f.port);
    const mainBody = f.forms[0].bodyText;
    assert.match(mainBody, /Bidding closed: 2026-10-26 21:30 Chicago/);
    assert.match(mainBody, /Settlement: 2026-10-26 22:00 Chicago/);
    assert.match(mainBody, /Bidding is closed; awaiting settlement\./);
    assert.doesNotMatch(mainBody, /Next valid bid|Opening minimum|Bidding closes:/);
    assert.match(f.forms[0].buttons[0].text, /^Refresh status\n.*Closed · Pending settlement/);
    assert.match(f.forms[1].bodyText, /Highest bid \(bidding closed\): 20 coins \(You\)/);
    const rulesBody = f.forms[3].bodyText;
    assert.match(rulesBody, /Today \(Day 1\): bidding closed 2026-10-26 21:30 Chicago; settles 2026-10-26 22:00 Chicago \(pending settlement\)\./);
    assert.doesNotMatch(rulesBody, /Today’s next valid bid/);
  });

  // Closed pending settlement with shared 22:00 deadline (now >= 22:00 before settlement tick).
  await fixture(async f => {
    f.state.auction.closesAt = settle2200;
    f.state.auction.settlesAt = settle2200;
    f.state.auction.currentBid = 0;
    f.state.auction.highBidderName = null;
    f.state.auction.ownBidCoins = 0;
    f.port.now = () => settle2200 + 60_000;
    f.actions = ['Rules & fees', 0, 'Close'];
    await openCrownAuctionMenu(f.player, f.port);
    const mainBody = f.forms[0].bodyText;
    assert.match(mainBody, /No bids placed/);
    assert.match(mainBody, /Bidding closed · Settlement due: 2026-10-26 22:00 Chicago/);
    assert.doesNotMatch(mainBody, /Next valid bid|Opening minimum|Bidding closes/);
    assert.match(f.forms[1].bodyText, /Today \(Day 1\): bidding closed 2026-10-26 22:00 Chicago; settlement pending\./);
    assert.doesNotMatch(f.forms[1].bodyText, /Today’s next valid bid/);
  });

  // Settled phase (shared deadline, confirmed winner) and NO_BIDS phase (distinct deadlines).
  await fixture(async f => {
    f.state.auction.status = 'SETTLED';
    f.state.auction.settledAt = settle2200 + 120_000;
    f.state.auction.closesAt = settle2200;
    f.state.auction.settlesAt = settle2200;
    f.state.auction.bidders = [{
      kind: 'CROWN_BIDDER',
      auctionId: 'auction1',
      accountId: 'alice',
      displayName: 'Alice',
      highest: 20,
      acceptedCount: 1,
      recent: [{ amount: 20, at: settle2200 - 120_000, revision: 3 }],
    }];
    f.port.now = () => settle2200 + 60_000;
    f.actions = ['Bidder history', 1, 'Rules & fees', 0, 'Close'];
    await openCrownAuctionMenu(f.player, f.port);
    const mainBody = f.forms[0].bodyText;
    assert.match(mainBody, /You won this lot · 20 coins/);
    assert.match(mainBody, /Your standing: Confirmed winner \(20 coins · 1 accepted bid\)/);
    assert.match(mainBody, /Bidding closed: 2026-10-26 22:00 Chicago/);
    assert.match(mainBody, /Settled: 2026-10-26 22:02 Chicago/);
    assert.match(mainBody, /Your held funds: 0 coins/);
    assert.match(mainBody, /Auction settled\. Winners can collect at the auction host\./);
    assert.doesNotMatch(mainBody, /Next valid bid|Opening minimum/);
    assert.match(f.forms[1].bodyText, /Winning bid: 20 coins \(You\)/);
    assert.match(f.forms[3].bodyText, /Today \(Day 1\): Bidding closed: 2026-10-26 22:00 Chicago · Settled: 2026-10-26 22:02 Chicago\./);
    assert.doesNotMatch(f.forms[3].bodyText, /Today’s next valid bid/);
  });

  await fixture(async f => {
    f.state.auction.status = 'NO_BIDS';
    f.state.auction.currentBid = 0;
    f.state.auction.highBidderName = null;
    f.state.auction.ownBidCoins = 0;
    f.state.auction.closesAt = close2130;
    f.state.auction.settlesAt = settle2200;
    f.port.now = () => settle2200 + 60_000;
    f.actions = ['Rules & fees', 0, 'Close'];
    await openCrownAuctionMenu(f.player, f.port);
    const mainBody = f.forms[0].bodyText;
    assert.match(mainBody, /Closed without bids/);
    assert.match(mainBody, /Bidding closed: 2026-10-26 21:30 Chicago/);
    assert.match(mainBody, /Scheduled settlement: 2026-10-26 22:00 Chicago/);
    assert.match(mainBody, /Bidding is closed\. No winner was settled\./);
    assert.doesNotMatch(mainBody, /Next valid bid|Opening minimum|Your standing:/);
    assert.match(f.forms[0].buttons[0].text, /^Refresh status\n.*Closed without bids/);
    assert.match(f.forms[1].bodyText, /Today \(Day 1\): closed without bids \(bidding closed 2026-10-26 21:30 Chicago; settlement 2026-10-26 22:00 Chicago\)\./);
  });
});

test('today’s Master Angler reward card opens exact named enchantments as separate rows', async () => {
  await fixture(async f => {
    f.state.auction.day = 2;
    f.actions = ['Master Angler’s Rod', 'Back', 'Close'];
    await openCrownAuctionMenu(f.player, f.port);
    const [main, enchantments] = f.forms;
    assert.doesNotMatch(main.bodyText, /Outbid coins return/);
    const rewardCard = main.buttons.find((button:any) => button.text.startsWith('Master Angler’s Rod'));
    assert.match(rewardCard.text, /View enchantments/);
    assert.equal(rewardCard.icon, 'textures/items/fishing_rod_uncast');
    assert.equal(enchantments.titleText, 'Crown Auction · Enchantments');
    const body = enchantments.bodyText.replace(/§./g, '');
    for (const exact of ['Luck of the Sea  III','Lure  III','Unbreaking  III','Mending  I']) {
      assert.ok(body.split('\n').includes(exact), body);
    }
    assert.equal(f.bids.length, 0);
    assert.equal(f.claims.length, 0);
  });
});

test('a saved reward recipe supplies every item in the gallery without changing bids or claims', async () => {
  await fixture(async f => {
    const original = CROWN_LOTS[5];
    const saved = {...original, name: 'Saved enchanting reward', items: original.items.map((item,i) =>
      i === 0 ? {...item, amount: 14} : item)};
    f.state.auction.day = 6;
    f.state.auction.status = 'SETTLED';
    f.state.auction.rewardSpec = JSON.stringify(saved);
    f.actions = ['Saved enchanting reward', 'Lapis Lazuli', 'Back', 'Back', 'Close'];
    const snapshot = JSON.stringify(f.state);
    await openCrownAuctionMenu(f.player, f.port);
    const [main,gallery,item] = f.forms;
    assert.match(main.buttons.find((button:any) => button.text.startsWith(saved.name)).text, /3 items · View gallery/);
    assert.equal(gallery.titleText, 'Crown Auction · Reward gallery');
    assert.match(gallery.bodyText, /Delivered as one bundle/);
    assert.deepEqual(gallery.buttons.slice(0,3).map((button:any) => button.text.replace(/§./g, '')),
      ['Bookshelf\nQuantity 14','Enchanting Table\nQuantity 1','Lapis Lazuli\nQuantity 48']);
    assert.equal(item.titleText, 'Crown Auction · Reward item');
    assert.match(item.bodyText, /48 × Lapis Lazuli/);
    assert.equal(JSON.stringify(f.state), snapshot);
    assert.equal(f.bids.length, 0);
    assert.equal(f.claims.length, 0);
  });
});

test('an already saved claim keeps its original reward details when its catalog day differs', async () => {
  await fixture(async f => {
    const recorded = {day:14,name:'Awarded curing lot',delivery:'ITEMS',
      items:[{typeId:'minecraft:splash_potion',amount:1,potion:'weakness'}]};
    f.state.claims[0].rewardSpec = JSON.stringify(recorded);
    f.actions = ['Awarded curing lot','Back','Close'];
    await openCrownClaimsMenu(f.player, f.port);
    assert.match(f.forms[1].bodyText, /Awarded curing lot/);
    assert.match(f.forms[1].bodyText, /Splash Potion of Weakness/);
    assert.doesNotMatch(f.forms[1].bodyText, /Golden Apple/);
    assert.equal(f.claims.length, 0);
  });
});
