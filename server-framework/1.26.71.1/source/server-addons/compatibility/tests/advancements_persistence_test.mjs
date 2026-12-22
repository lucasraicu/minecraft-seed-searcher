// Achievement persistence (device findings): progress is filed under the player ID, unlocks and
// criteria are saved in the tick they change, counters within the periodic flush, the saved
// record is what the book reads after rejoin and restart, and an unreadable stored record is
// never replaced by an empty one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const PROGRESS = readFileSync(new URL('../vendor/advancements/scripts/core/progress.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replace(/^export /gm, '');

const SOURCE = readFileSync(new URL('../vendor/advancements/scripts/core/store.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replace(/^export /gm, '');

/** One server process over a world whose dynamic properties outlive it. */
function boot(saved) {
  const queued = [], intervals = [], leaves = [], shutdowns = [], errors = [];
  const world = {
    getDynamicProperty: k => saved.get(k), setDynamicProperty: (k, v) => v === undefined ? saved.delete(k) : saved.set(k, v),
    getDynamicPropertyIds: () => [...saved.keys()], afterEvents: { playerLeave: { subscribe: fn => leaves.push(fn) } },
  };
  const system = { currentTick: 0, run: fn => queued.push(fn), runInterval: (fn, t) => intervals.push({ fn, t }),
    beforeEvents: { shutdown: { subscribe: fn => shutdowns.push(fn) } } };
  const ctx = vm.createContext({ world, system, console, log: { error: m => errors.push(m), warn() {}, debug() {} },
    passValue: (_p, _k, read) => read(), checkedInPass: () => false, isMapSurveyor: () => false });
  vm.runInContext(SOURCE, ctx);
  ctx.startStore();
  return {
    ctx, errors,
    endTick: () => { while (queued.length) queued.shift()(); },
    flush: () => intervals.find(i => i.t === 40).fn(),
    leave: id => leaves.forEach(fn => fn({ playerId: id })),
    shutdown: () => shutdowns.forEach(fn => fn()),
    book: player => { const r = ctx.recordOf(player); return { done: r.isDone('story:mine'), criteria: [...r.criteriaOf('adventure:biomes')], counter: r.getState('blocks_mined', 0) }; },
  };
}
const steve = { id: '-4294967295', name: 'Steve', isValid: true };

test('a scheduled unlock saves ahead of the periodic flush; counters save on the flush', () => {
  const saved = new Map(), s = boot(saved);
  const rec = s.ctx.recordOf(steve);
  rec.setDone('story:mine', 1000);
  rec.addCriterion('adventure:biomes', 'plains');
  s.endTick();
  assert.match(saved.get('ba2:p:' + steve.id), /"story:mine":1000/, 'unlock on disk without waiting for the flush');
  assert.match(saved.get('ba2:p:' + steve.id), /"plains"/);
  rec.addState('blocks_mined', 37);
  s.endTick();
  assert.doesNotMatch(saved.get('ba2:p:' + steve.id), /blocks_mined/, 'counters ride the 2-second flush');
  s.flush();
  assert.match(saved.get('ba2:p:' + steve.id), /"blocks_mined":37/);
});

test('rejoin and a clean restart show the exact unlock and counter, and the counter continues from the saved value', () => {
  const saved = new Map();
  let s = boot(saved);
  const rec = s.ctx.recordOf(steve);
  rec.setDone('story:mine', 1000); rec.addCriterion('adventure:biomes', 'plains'); rec.addState('blocks_mined', 37);
  s.leave(steve.id);
  assert.deepEqual(s.book(steve), { done: true, criteria: ['plains'], counter: 37 }, 'after rejoin');
  s.shutdown();
  s = boot(saved); // clean restart: nothing cached, the book loads the saved record first
  assert.deepEqual(s.book(steve), { done: true, criteria: ['plains'], counter: 37 }, 'after restart');
  s.ctx.recordOf(steve).addState('blocks_mined', 1);
  s.flush();
  s = boot(saved);
  assert.equal(s.book(steve).counter, 38);
});

test('a stored record with a missing chunk or bad JSON is never replaced by an empty one', () => {
  for (const damage of [
    ...['#0', '#bad', 'null', '{"c":{"story:mine":5}}'].map(value => saved => saved.set('ba2:p:' + steve.id, value)),
    saved => { saved.set('ba2:p:' + steve.id, '#2'); saved.set(`ba2:pc:${steve.id}:0`, '{"v":2,"d":{"story:mine":1'); },
    saved => { saved.set('ba2:p:' + steve.id, '{"v":2,"d":{"story:mine"'); },
  ]) {
    const saved = new Map(); damage(saved);
    const before = new Map(saved), s = boot(saved);
    const rec = s.ctx.recordOf(steve); // sets the name, which marks the record dirty
    assert.equal(rec.available, false);
    assert.equal(rec.setDone('story:other', 5), false);
    assert.equal(rec.addCriterion('story:other', 'c'), false);
    s.endTick(); s.flush(); s.leave(steve.id); s.shutdown();
    assert.deepEqual(saved, before, 'stored bytes untouched');
    assert.equal(s.errors.length, 1);
    assert.match(s.errors[0], /stored copy is kept/);
  }
});

test('a brand-new player still gets a record saved under their ID', () => {
  const saved = new Map(), s = boot(saved);
  s.ctx.recordOf(steve).setDone('story:root', 1);
  s.endTick();
  assert.equal(JSON.parse(saved.get('ba2:p:' + steve.id)).n, 'Steve');
});

test('a deleted record cannot be resurrected by a queued save', () => {
  const saved = new Map(), s = boot(saved);
  s.ctx.recordOf(steve).setDone('story:mine', 1000);
  s.ctx.deleteRecord(steve.id);
  s.endTick();
  assert.equal(boot(saved).book(steve).done, false);
  assert.equal(saved.size, 0);
});

test('unreadable progress prevents criterion and grant rewards until a successful reload', () => {
  const key = 'ba2:p:' + steve.id;
  const saved = new Map([[key, '#0']]);
  const s = boot(saved);
  const advancement = {id:'story:mine', required:1, requirements:[['hit']], criteria:{hit:true}, criterionOrder:['hit']};
  Object.assign(s.ctx, { getAdvancement:() => advancement, isTabOpen:() => true, getSetting:() => true, guard:(_what, fn) => fn() });
  vm.runInContext(PROGRESS, s.ctx);
  let awards = 0;
  s.ctx.onComplete(() => awards++);
  assert.equal(s.ctx.awardCriterion(steve, advancement.id, 'hit'), false);
  assert.equal(s.ctx.grant(steve, advancement.id), false);
  s.endTick();
  assert.equal(awards, 0);
  assert.equal(saved.get(key), '#0');
  saved.set(key, '{"v":2,"d":{}}');
  s.leave(steve.id);
  assert.equal(s.ctx.awardCriterion(steve, advancement.id, 'hit'), true);
  assert.equal(awards, 1);
});
