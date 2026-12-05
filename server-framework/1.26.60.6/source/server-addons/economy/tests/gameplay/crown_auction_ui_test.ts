import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ActionFormData, MessageFormData, ModalFormData } from '@minecraft/server-ui';
import { openCrownAuctionMenu, openCrownClaimsMenu, type CrownMenuSnapshot } from '../../src/gameplay/crown_auction_ui.js';
import { SessionManager } from '../../src/gameplay/validation.js';

async function fixture(run: (f: any) => Promise<void>) {
  const messages: string[] = [], bids: any[] = [], claims: any[] = [], forms: any[] = [];
  const epoch = Date.UTC(2026, 9, 26);
  let identity = 'alice', access = true, time = epoch + 100;
  const state: CrownMenuSnapshot = { activated: true, availableCoins: 100, maxBidCoins: 120, nextBidSequence: 7,
    auction: { id: 'auction1', day: 1, revision: 3, currentBid: 20, highBidderName: 'Alice', ownBidCoins: 20,
      closesAt: epoch + 1000, settlesAt: epoch + 2000, status: 'OPEN' },
    claims: [{ id: 'claim1', day: 14, revision: 2, winningBidCoins: 30, status: 'PENDING' }] };
  const player: any = { id: 'crown-ui', isValid: true, sendMessage: (message: string) => messages.push(message) };
  const port: any = { account: () => identity, access: () => ({ allowed: access, reason: 'Return to the teller' }),
    snapshot: () => state, now: () => time,
    bid: (request: any) => { bids.push(request); return { ok: true, message: 'Bid saved' }; },
    claim: (request: any) => { claims.push(request); return { ok: true, message: 'Reward delivered' }; } };
  const originals = [ActionFormData.prototype.show, ModalFormData.prototype.show, MessageFormData.prototype.show];
  const f: any = { messages, bids, claims, forms, state, player, port, actions: [0, 4],
    confirm: () => {}, setAccess: (v: boolean) => { access = v; }, setIdentity: (v: string) => { identity = v; },
    setTime: (v: number) => { time = epoch + v; } };
  ActionFormData.prototype.show = async function () { forms.push(this); return { canceled: false, selection: f.actions.shift() ?? 4 } as any; };
  ModalFormData.prototype.show = async () => ({ canceled: false, formValues: [f.amount ?? '30'] } as any);
  MessageFormData.prototype.show = async function () { forms.push(this); f.confirm(); return { canceled: false, selection: f.cancel ? 1 : 0 } as any; };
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
    f.actions = cancel ? [1,4] : [1,0,4];
    f.cancel = cancel;
    await openCrownAuctionMenu(f.player,f.port);
    assert.equal(paid,cancel ? 0 : 1);
    assert.equal(f.forms.some((form:any)=>form.titleText==='Upcoming Crown lots'),!cancel);
    assert.ok(!f.forms.some((form:any)=>JSON.stringify(form).includes('Lots & calendar')));
  });
});
test('a claim confirmation submits its saved ID and revision without charging again', async () => {
  await fixture(async f => {
    await openCrownClaimsMenu(f.player, f.port);
    assert.deepEqual(f.claims, [{ accountId: 'alice', claimId: 'claim1', expectedRevision: 2 }]);
    assert.ok(f.forms.some((form: any) => JSON.stringify(form).includes('Collection fee: 0 coins')));
  });
});
test('ambiguous, completed and changed claims are never automatically retried', async () => {
  for (const status of ['BLOCKED', 'DELIVERY_INTENT', 'CLAIMED']) {
    await fixture(async f => { f.state.claims[0].status = status; await openCrownClaimsMenu(f.player, f.port); assert.equal(f.claims.length, 0); });
  }
  await fixture(async f => { f.confirm = () => { f.state.claims[0].revision++; };
    await openCrownClaimsMenu(f.player, f.port); assert.equal(f.claims.length, 0); });
});
test('claim rejection preserves gateway error and makes only one submission', async () => {
  await fixture(async f => {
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
    f.actions = [0]; await openCrownClaimsMenu(f.player, f.port);
    assert.equal(f.claims.length, 1);
  });
});
test('public auction menu shows only the authenticated owners reward status and never collects remotely', async () => {
  await fixture(async f => {
    f.actions = [2, 0, 0, 1, 4];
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
      await openCrownClaimsMenu(f.player, f.port, { callerOwnsSession: true });
      assert.equal(f.claims.length, 1);
      assert.equal(SessionManager.isBusy(f.player), true);
    } finally { SessionManager.release(f.player); }
  });
});

test('ranked bidder navigation shows recorded accepted evidence without submitting a financial action',async()=>{
 await fixture(async f=>{
  f.state.auction.bidders=[{kind:'CROWN_BIDDER',auctionId:'auction1',accountId:'alice',displayName:'Offline Alice',highest:20,acceptedCount:2,recent:[{amount:10,at:Date.UTC(2026,9,26),revision:2},{amount:20,at:Date.UTC(2026,9,26)+1,revision:3}]}];
  f.actions=[3,0,0,1,4];await openCrownAuctionMenu(f.player,f.port);
  assert.equal(f.bids.length,0);assert.equal(f.claims.length,0);assert(f.forms.some((form:any)=>form.buttons?.some((b:any)=>b.text.includes('Offline Alice')&&b.text.includes('20 coins'))));assert(f.forms.some((form:any)=>form.bodyText?.includes('2 recorded accepted bids')));
 });
});
