import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  ARENA_READY_WINDOW_MS,
  ArenaReadyForms,
  type ArenaReadyChoice,
  type ArenaReadyParticipant,
  type ArenaReadyPrompt,
  type ArenaReadyState,
} from '../../src/gameplay/arena_ready.js';

const present: ArenaReadyState = {connected: true, valid: true, inside: true, eligible: true};
const roster = [{id: 'a', stake: 5}, {id: 'b', stake: 10}] as const;

function fixture() {
  let now = 0;
  let timerId = 0;
  const timers = new Map<number, {at: number; run: () => void}>();
  const pending = new Map<string, (choice: ArenaReadyChoice) => void>();
  const states = new Map<string, ArenaReadyState>();
  const forms: Array<{participant: ArenaReadyParticipant; prompt: ArenaReadyPrompt}> = [];
  const notices: Array<{id: string; message: string}> = [];
  const ready = new ArenaReadyForms({
    now: () => now,
    schedule: (run, ticks) => {
      assert.ok(ticks >= 1, 'form retries must yield to another Bedrock tick');
      timers.set(++timerId, {at: now + ticks * 50, run});
      return timerId;
    },
    clear: id => { timers.delete(id); },
    inspect: ({id}) => states.get(id) ?? present,
    notify: ({id}, message) => { notices.push({id, message}); },
    show: (participant, prompt) => {
      assert.equal(pending.has(participant.id), false, 'this fighter cannot have two live forms');
      forms.push({participant, prompt});
      return new Promise(resolve => { pending.set(participant.id, resolve); });
    },
  });
  const answer = async (id: string, choice: ArenaReadyChoice) => {
    const respond = pending.get(id);
    assert.ok(respond, `Missing live form for ${id}`);
    pending.delete(id);
    respond(choice);
    await Promise.resolve();
  };
  const advance = (to: number) => {
    for (const [id, timer] of timers) {
      if (timer.at > to) continue;
      now = timer.at;
      timers.delete(id);
      timer.run();
    }
    now = to;
  };
  return {
    ready, forms, notices, pending, timers, answer, advance, nowAt: (to: number) => {now = to;},
    state: (id: string, changes: Partial<ArenaReadyState>) => { states.set(id, {...present, ...changes}); },
  };
}

test('locks one immutable roster and returns a single result for duplicate starts', async () => {
  const f = fixture();
  const participants = roster.map(participant => ({...participant}));
  const first = f.ready.wait('ranked-1', participants);
  const duplicate = f.ready.wait('ranked-1', participants);
  assert.equal(first, duplicate);
  assert.throws(() => f.ready.wait('ranked-1', [{id:'a',stake:5},{id:'c',stake:5}]), /already locked/);
  assert.throws(() => f.ready.wait('bad-roster', [{id:'a',stake:5},{id:'a',stake:5}]), /unique reserved fighters/);
  participants[0].stake = 50;
  assert.deepEqual(f.forms.map(entry => entry.prompt), [
    {deadline: ARENA_READY_WINDOW_MS, stake: 5}, {deadline: ARENA_READY_WINDOW_MS, stake: 10},
  ]);
  await f.answer('a', 'ready');
  assert.equal(f.timers.size, 1, 'one fighter alone is not unanimous');
  assert.deepEqual([...f.pending.keys()], ['b']);
  await f.answer('b', 'ready');
  assert.deepEqual(await first, {kind:'ready', deadline: ARENA_READY_WINDOW_MS});
  assert.equal(f.timers.size, 0);
  assert.equal(f.ready.wait('ranked-1', roster), first);
});

test('Back at second 29 reopens on the same deadline and can still reach unanimity', async () => {
  const f = fixture();
  const result = f.ready.wait('free', [{id:'a',stake:0},{id:'b',stake:0}]);
  await f.answer('b', 'ready');
  f.advance(29_000);
  await f.answer('a', 'retry');
  assert.equal(f.forms.length, 2, 'the popup does not reopen in the reply callback');
  f.advance(29_100);
  assert.equal(f.forms.length, 3);
  assert.deepEqual(f.forms.at(-1)?.prompt, {deadline:30_000,stake:0});
  await f.answer('a', 'ready');
  assert.deepEqual(await result, {kind:'ready',deadline:30_000});
});

test('an unanswered fighter times out the whole roster even if a last reply arrives at expiry', async () => {
  const f = fixture();
  const result = f.ready.wait('timeout', roster);
  await f.answer('a', 'ready');
  f.nowAt(30_000);
  await f.answer('b', 'ready');
  assert.deepEqual(await result, {kind:'cancelled',reason:'The 30-second Ready deadline expired.',participantId:'b'});
  assert.equal(f.timers.size, 0);

  const next = f.ready.wait('timeout-without-reply', roster);
  f.advance(60_000);
  assert.equal((await next).kind, 'cancelled');
});

test('superseding the lobby ignores stale replies and preserves each live form slot until the old form settles', async () => {
  const f = fixture();
  const previous = f.ready.wait('older', roster);
  f.advance(200);
  const next = f.ready.wait('newer', [{id:'a',stake:25},{id:'b',stake:25}]);
  assert.deepEqual(await previous, {kind:'cancelled',reason:'The selected arena lobby changed.'});
  assert.equal(f.forms.length, 2);
  assert.equal(f.ready.cancel('older','Late cancellation'), false);

  await f.answer('a', 'leave');
  f.advance(300);
  assert.equal(f.forms.length, 3);
  assert.deepEqual(f.forms.at(-1)?.prompt, {deadline:30_200,stake:25});
  // The previous fighter's Ready also belongs to the closed generation.
  await f.answer('b', 'ready');
  f.advance(400);
  assert.equal(f.forms.length, 4);
  await f.answer('a', 'ready');
  assert.equal(f.timers.size, 1);
  await f.answer('b', 'ready');
  assert.deepEqual(await next, {kind:'ready',deadline:30_200});
});

test('a fighter initially outside gets directions and may enter before confirming', async () => {
  const f = fixture();
  f.state('a', {inside:false,eligible:false,reason:'Go to the Colosseum public area.'});
  const result = f.ready.wait('outside', roster);
  await f.answer('a', 'ready');
  assert.ok(f.notices.some(notice => notice.id==='a' && notice.message.includes('Colosseum public area')));
  await f.answer('b', 'ready');
  f.state('a', present);
  f.advance(100);
  assert.equal(f.forms.at(-1)?.prompt.deadline, 30_000);
  await f.answer('a', 'ready');
  assert.equal((await result).kind, 'ready');
});

test('an exit by an unconfirmed fighter cancels when they had already entered the public area', async () => {
  const f = fixture();
  f.state('a', {inside:false,eligible:false});
  const result = f.ready.wait('exit', roster);
  f.state('a', present);
  f.advance(100);
  f.state('a', {inside:false,eligible:false,reason:'Return to the public area.'});
  f.advance(200);
  assert.deepEqual(await result, {kind:'cancelled',reason:'Return to the public area.',participantId:'a'});
});

test('rechecks prior Ready fighters during the last reply and cancels when one becomes combat tagged', async () => {
  const f = fixture();
  const result = f.ready.wait('last-reply-race', roster);
  await f.answer('a', 'ready');
  f.state('a', {eligible:false,reason:'Combat tag is active.'});
  await f.answer('b', 'ready');
  assert.deepEqual(await result, {kind:'cancelled',reason:'Combat tag is active.',participantId:'a'});
});

test('one leave or disconnect cancels a partially confirmed group of four', async () => {
  const team = [...roster,{id:'c',stake:5},{id:'d',stake:5}];
  for (const incident of ['leave','disconnect'] as const) {
    const f = fixture();
    const result = f.ready.wait(incident, team);
    await f.answer('a', 'ready');
    await f.answer('b', 'ready');
    if (incident === 'leave') await f.answer('c', 'leave');
    else { f.state('c', {connected:false}); f.advance(100); }
    assert.deepEqual(await result, {
      kind:'cancelled',participantId:'c',
      reason:incident==='leave' ? 'A fighter chose to leave the match.' : 'A fighter disconnected.',
    });
    assert.equal(f.timers.size, 0);
    await f.answer('d', 'ready');
    assert.equal(f.timers.size, 0);
  }
});
