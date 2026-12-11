// Advancements lectern ownership store: v1 migration ordering and fail-closed corruption handling.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const STORE = 'ba2:lecterns';
const V1 = 'ba:lectern:';
const OW = 'minecraft:overworld';
const SOURCE = fs.readFileSync(new URL('../vendor/advancements/scripts/features/lectern.js', import.meta.url), 'utf8')
  .replace(/^\s*import\s+[\s\S]*?\s+from\s+['"][^'"]+['"]\s*;?\s*$/gm, '')
  .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b)/gm, '');

/** Persistent world properties shared across simulated restarts, with fault injection. */
function createStorage(initial = {}) {
  const props = new Map(Object.entries(initial));
  const faults = { failWrite: null, dropWrite: null, failDelete: null, failGet: null };
  const writes = [];
  return {
    props, faults, writes,
    api: {
      getDynamicProperty(k) {
        if (faults.failGet?.(k)) throw new Error(`simulated read failure ${k}`);
        return props.get(k);
      },
      setDynamicProperty(k, v) {
        writes.push([k, v]);
        if (v === undefined && faults.failDelete?.(k)) throw new Error(`simulated delete failure ${k}`);
        if (v !== undefined && faults.failWrite?.(k)) throw new Error(`simulated write failure ${k}`);
        if (v !== undefined && faults.dropWrite?.(k)) return;
        if (v === undefined) props.delete(k); else props.set(k, v);
      },
      getDynamicPropertyIds: () => [...props.keys()],
    },
  };
}

/** Boots lectern.js against the storage (one server start). */
function boot(storage, { allowConversion = true } = {}) {
  const beforeInteract = [], beforeBreak = [], afterBreak = [], scriptListeners = [];
  const runQueue = [], warnings = [], opened = [];
  const blocks = new Map();
  const dim = { id: OW, getBlock: (l) => blocks.get(`${Math.floor(l.x)},${Math.floor(l.y)},${Math.floor(l.z)}`), getEntities: () => [] };
  const world = {
    // Delegate at call time so tests can swap storage behaviour after boot.
    getDynamicProperty: (k) => storage.api.getDynamicProperty(k),
    setDynamicProperty: (k, v) => storage.api.setDynamicProperty(k, v),
    getDynamicPropertyIds: () => storage.api.getDynamicPropertyIds(),
    getAllPlayers: () => [], primitiveShapesManager: { getShapes: () => [] },
  };
  const system = {
    run: (fn) => runQueue.push(fn),
    runTimeout: (fn) => runQueue.push(fn),
    runInterval: () => {},
    afterEvents: { scriptEventReceive: { subscribe: (fn) => scriptListeners.push(fn) } },
    sendScriptEvent(id, msg) {
      if (id !== 'landclaim:lectern_convert_check') return;
      const req = JSON.parse(msg);
      const ev = { id: 'landclaim:lectern_convert_ack', sourceType: 'Server', message: JSON.stringify({ id: req.id, allowed: allowConversion }) };
      for (const fn of scriptListeners) fn(ev);
    },
  };
  const ctx = vm.createContext({
    world, system,
    BlockPermutation: { resolve: (id, states = {}) => ({ typeId: id, type: { id }, getState: (k) => states[k] }) },
    TextPrimitive: class {},
    onBefore: (n, fn) => { if (n === 'playerInteractWithBlock') beforeInteract.push(fn); if (n === 'playerBreakBlock') beforeBreak.push(fn); },
    onAfter: (n, fn) => { if (n === 'playerBreakBlock') afterBreak.push(fn); },
    onComplete: () => {}, onRevoke: () => {},
    getSetting: (k) => (k === 'floatingText' ? false : undefined),
    onSettingChange: () => {},
    getRecord: (id) => ({ id, name: '', isDone: () => false }),
    allAdvancements: () => [], isTabOpen: () => true,
    openScreen: async (player, info) => { opened.push({ player: player.id, owner: info.playerId }); },
    log: { debug() {}, warn: (m) => warnings.push(m) },
    guard: (_l, fn) => fn(),
    Math, Number, Object, Array, String, Boolean, JSON, Set, Map, Error, console,
  });
  vm.runInContext(`${SOURCE}\nstartLecterns();`, ctx);

  const flush = async () => { while (runQueue.length) await runQueue.shift()(); };
  const lectern = (x, y, z, typeId = 'ba:advancement_lectern') => {
    const b = { typeId, location: { x, y, z }, dimension: dim, permutation: { getState: () => 'north' },
      setPermutation(p) { this.typeId = p.typeId; this.permutation = p; } };
    blocks.set(`${x},${y},${z}`, b);
    return b;
  };
  const player = (id) => {
    const slots = new Map([[0, { typeId: 'ba:advancements_book', amount: 1 }]]);
    return { id, name: `Name-${id}`, isValid: true, dimension: dim, location: { x: 0, y: 64, z: 0 }, selectedSlotIndex: 0, slots, messages: [],
      getComponent: () => ({ container: { getItem: (s) => slots.get(s), setItem: (s, v) => (v ? slots.set(s, v) : slots.delete(s)) } }),
      sendMessage(m) { this.messages.push(m); } };
  };
  const tryBreak = async (p, block) => {
    const ev = { player: p, block, cancel: false };
    for (const fn of beforeBreak) fn(ev);
    if (!ev.cancel) {
      const permType = block.typeId;
      block.typeId = 'minecraft:air';
      for (const fn of afterBreak) fn({ player: p, block, dimension: dim, brokenBlockPermutation: { type: { id: permType } } });
    }
    await flush();
    return !ev.cancel;
  };
  const interact = async (p, block, itemStack) => {
    const ev = { player: p, block, itemStack, isFirstEvent: true, cancel: false };
    for (const fn of beforeInteract) fn(ev);
    await flush();
    return ev;
  };
  return { tryBreak, interact, lectern, player, warnings, opened, flush };
}

const v1Row = (id) => JSON.stringify({ playerId: id, playerName: `Name-${id}` });
const legacyWorld = () => ({ [`${V1}1,64,1`]: v1Row('p0'), [`${V1}2,64,2`]: v1Row('p1') });
const storedOwners = (s) => JSON.parse(s.props.get(STORE));

test('failed consolidated write keeps every v1 key and protects lecterns in memory', async () => {
  const s = createStorage(legacyWorld());
  s.faults.failWrite = (k) => k === STORE;
  const g = boot(s);
  assert.equal(s.props.has(STORE), false);
  assert.equal(s.props.get(`${V1}1,64,1`), v1Row('p0'));
  assert.equal(s.props.get(`${V1}2,64,2`), v1Row('p1'));
  assert.equal(s.writes.some(([, v]) => v === undefined), false, 'no v1 key may be deleted');
  // Still protected this session: a stranger cannot break, the owner can read.
  const block = g.lectern(1, 64, 1);
  assert.equal(await g.tryBreak(g.player('stranger'), block), false);
  await g.interact(g.player('stranger'), block);
  assert.deepEqual(g.opened, [{ player: 'stranger', owner: 'p0' }]);
});

test('import retries after a failed write and then survives repeated restarts', async () => {
  const s = createStorage(legacyWorld());
  s.faults.failWrite = (k) => k === STORE;
  boot(s);
  s.faults.failWrite = null;
  boot(s); // Restart with working storage.
  assert.deepEqual(Object.keys(storedOwners(s)).sort(), ['?|1,64,1', '?|2,64,2']);
  assert.equal(storedOwners(s)['?|1,64,1'].id, 'p0');
  assert.equal([...s.props.keys()].some((k) => k.startsWith(V1)), false, 'verified v1 keys removed');
  const bytes = s.props.get(STORE);
  for (let i = 0; i < 3; i++) boot(s);
  assert.equal(s.props.get(STORE), bytes, 'store is stable across restarts');
  // Owner access after migration: stranger denied, owner may break and the row is removed.
  const g = boot(s);
  const block = g.lectern(2, 64, 2);
  assert.equal(await g.tryBreak(g.player('stranger'), block), false);
  assert.equal(await g.tryBreak(g.player('p1'), block), true);
  assert.equal(storedOwners(s)['?|2,64,2'], undefined);
  assert.equal(storedOwners(s)['?|1,64,1'].id, 'p0');
});

test('silently dropped write (readback mismatch) keeps v1 keys', () => {
  const s = createStorage(legacyWorld());
  s.faults.dropWrite = (k) => k === STORE;
  boot(s);
  assert.equal(s.props.has(STORE), false);
  assert.equal([...s.props.keys()].filter((k) => k.startsWith(V1)).length, 2);
});

test('partial cleanup leaves the undeleted v1 key and a restart finishes it', () => {
  const s = createStorage(legacyWorld());
  s.faults.failDelete = (k) => k === `${V1}2,64,2`;
  boot(s);
  assert.equal(s.props.has(`${V1}1,64,1`), false);
  assert.equal(s.props.get(`${V1}2,64,2`), v1Row('p1'));
  const bytes = s.props.get(STORE);
  s.faults.failDelete = null;
  boot(s);
  assert.equal(s.props.has(`${V1}2,64,2`), false);
  assert.equal(s.props.get(STORE), bytes, 'retrying cleanup does not rewrite the store');
});

test('malformed and conflicting v1 keys are preserved; valid siblings migrate', () => {
  const s = createStorage({
    [STORE]: JSON.stringify({ '?|3,64,3': { id: 'p-store', name: 'Store' } }),
    [`${V1}1,64,1`]: v1Row('p0'),
    [`${V1}3,64,3`]: v1Row('p-legacy'), // conflicts with the consolidated owner
    [`${V1}4,64,4`]: '{not json',
    [`${V1}5,64,5`]: JSON.stringify({ playerName: 'NoId' }),
    [`${V1}bad`]: v1Row('p9'),
  });
  boot(s);
  const owners = storedOwners(s);
  assert.equal(owners['?|1,64,1'].id, 'p0');
  assert.equal(owners['?|3,64,3'].id, 'p-store', 'consolidated owner wins');
  assert.equal(s.props.has(`${V1}1,64,1`), false);
  for (const k of ['3,64,3', '4,64,4', '5,64,5', 'bad']) assert.equal(s.props.has(V1 + k), true, `${k} preserved`);
});

test('v1 rows already present with the same owner are cleaned without a rewrite', () => {
  const store = JSON.stringify({ '?|1,64,1': { id: 'p0', name: 'Name-p0' } });
  const s = createStorage({ [STORE]: store, [`${V1}1,64,1`]: v1Row('p0') });
  boot(s);
  assert.equal(s.props.get(STORE), store);
  assert.equal(s.writes.filter(([k]) => k === STORE).length, 0);
  assert.equal(s.props.has(`${V1}1,64,1`), false);
});

const MALFORMED = {
  'invalid JSON': '{"minecraft:overworld|1,64,1": {"id": "p0"',
  'array': '[]',
  'null': 'null',
  'entry without id': JSON.stringify({ 'minecraft:overworld|1,64,1': { name: 'x' } }),
  'malformed key': JSON.stringify({ 'nopos': { id: 'p0', name: 'x' } }),
  'non-string property': 42,
};
for (const [label, raw] of Object.entries(MALFORMED)) {
  test(`malformed consolidated store (${label}) fails closed and keeps bytes and legacy keys`, async () => {
    const s = createStorage({ [STORE]: raw, ...legacyWorld() });
    const g = boot(s);
    assert.equal(s.writes.length, 0, 'nothing is written or deleted');
    assert.equal(g.warnings.some((w) => w.includes('unreadable')), true);
    // Existing lectern: nobody (not even a plausible owner) may break it.
    const block = g.lectern(1, 64, 1);
    for (const id of ['stranger', 'p0']) assert.equal(await g.tryBreak(g.player(id), block), false, `${id} break denied`);
    assert.equal(block.typeId, 'ba:advancement_lectern');
    // Reading cannot authenticate an owner either.
    const reader = g.player('reader');
    const read = await g.interact(reader, block);
    assert.equal(read.cancel, true);
    assert.equal(g.opened.length, 0);
    assert.match(String(reader.messages.at(-1)), /unavailable/);
    // New ownership is refused: the vanilla lectern and the book are untouched.
    const vanilla = g.lectern(9, 64, 9, 'minecraft:lectern');
    const p = g.player('p-new');
    const conv = await g.interact(p, vanilla, p.slots.get(0));
    assert.equal(conv.cancel, true);
    assert.equal(vanilla.typeId, 'minecraft:lectern');
    assert.equal(p.slots.get(0)?.amount, 1);
    // Restarting still refuses and never rewrites the stored bytes.
    boot(s);
    assert.equal(s.props.get(STORE), raw);
    assert.equal(s.writes.length, 0);
    assert.equal([...s.props.keys()].filter((k) => k.startsWith(V1)).length, 2);
  });
}

test('unreadable store property (read throws) fails closed', async () => {
  const s = createStorage({ [STORE]: '{}', ...legacyWorld() });
  s.faults.failGet = (k) => k === STORE;
  const g = boot(s);
  assert.equal(await g.tryBreak(g.player('p0'), g.lectern(1, 64, 1)), false);
  assert.equal(s.writes.length, 0);
});

test('conversion persists ownership before converting; a failed write keeps block and book', async () => {
  const s = createStorage();
  const g = boot(s);
  const vanilla = g.lectern(3, 64, 3, 'minecraft:lectern');
  const p = g.player('p7');
  s.faults.failWrite = (k) => k === STORE;
  await g.interact(p, vanilla, p.slots.get(0));
  assert.equal(s.writes.filter(([k]) => k === STORE).length, 1, 'the ownership write was attempted');
  assert.equal(vanilla.typeId, 'minecraft:lectern');
  assert.equal(p.slots.get(0)?.amount, 1);
  assert.equal(s.props.has(STORE), false);
  // Not left owned in memory either: a stranger's later conversion is not blocked by a phantom owner.
  s.faults.failWrite = null;
  await g.interact(p, vanilla, p.slots.get(0));
  assert.equal(vanilla.typeId, 'ba:advancement_lectern');
  assert.equal(p.slots.has(0), false);
  assert.equal(storedOwners(s)[`${OW}|3,64,3`].id, 'p7');
  // Survives restart: owner retained.
  const g2 = boot(s);
  const block = g2.lectern(3, 64, 3);
  assert.equal(await g2.tryBreak(g2.player('stranger'), block), false);
  assert.equal(await g2.tryBreak(g2.player('p7'), block), true);
  assert.deepEqual(storedOwners(s), {});
});

// --- Codex review findings (December 4) -------------------------------------

test('store that becomes malformed after startup is never overwritten; conversion is refused', async () => {
  const s = createStorage({ [STORE]: JSON.stringify({ [`${OW}|9,64,9`]: { id: 'p9', name: 'Nine' } }) });
  const g = boot(s);
  s.props.set(STORE, '{"incomplete":'); // corrupted externally after boot
  const vanilla = g.lectern(1, 64, 1, 'minecraft:lectern');
  const p = g.player('member');
  await g.interact(p, vanilla, p.slots.get(0));
  assert.equal(s.props.get(STORE), '{"incomplete":', 'unknown bytes retained');
  assert.equal(vanilla.typeId, 'minecraft:lectern');
  assert.equal(p.slots.get(0)?.amount, 1, 'book retained');
  assert.equal(s.writes.filter(([k]) => k === STORE).length, 0);
  // Fenced for the rest of the session: even the recorded owner cannot break.
  assert.equal(await g.tryBreak(g.player('p9'), g.lectern(9, 64, 9)), false);
});

test('store replaced with different valid bytes after startup is fenced, not overwritten', async () => {
  const s = createStorage();
  const g = boot(s);
  const foreign = JSON.stringify({ [`${OW}|5,64,5`]: { id: 'other', name: 'Other' } });
  s.props.set(STORE, foreign);
  const vanilla = g.lectern(2, 64, 2, 'minecraft:lectern');
  const p = g.player('member');
  await g.interact(p, vanilla, p.slots.get(0));
  assert.equal(s.props.get(STORE), foreign);
  assert.equal(vanilla.typeId, 'minecraft:lectern');
});

test('ambiguous readback after a write fences the store', async () => {
  const s = createStorage();
  const g = boot(s);
  const vanilla = g.lectern(2, 64, 2, 'minecraft:lectern');
  const p = g.player('member');
  const real = s.api.setDynamicProperty;
  s.api.setDynamicProperty = (k, v) => real(k, k === STORE ? '{"torn":' : v); // storage persists other bytes
  await g.interact(p, vanilla, p.slots.get(0));
  s.api.setDynamicProperty = real;
  assert.equal(s.props.get(STORE), '{"torn":');
  assert.equal(vanilla.typeId, 'minecraft:lectern');
  assert.equal(p.slots.get(0)?.amount, 1);
  const again = g.lectern(3, 64, 3, 'minecraft:lectern');
  await g.interact(p, again, p.slots.get(0));
  assert.equal(again.typeId, 'minecraft:lectern', 'fenced for the session');
  assert.equal(s.props.get(STORE), '{"torn":');
});

test('a write that throws but did persist is accepted after readback', async () => {
  const s = createStorage();
  const g = boot(s);
  const real = s.api.setDynamicProperty;
  s.api.setDynamicProperty = (k, v) => { real(k, v); if (k === STORE) throw new Error('late failure report'); };
  const vanilla = g.lectern(2, 64, 2, 'minecraft:lectern');
  const p = g.player('member');
  await g.interact(p, vanilla, p.slots.get(0));
  s.api.setDynamicProperty = real;
  assert.equal(vanilla.typeId, 'ba:advancement_lectern');
  assert.equal(storedOwners(s)[`${OW}|2,64,2`].id, 'member');
});

test('malformed v1 evidence without a verified owner locks only that coordinate', async () => {
  const s = createStorage({
    [STORE]: JSON.stringify({ [`${OW}|3,64,3`]: { id: 'healthy', name: 'Healthy' } }),
    [`${V1}1,64,1`]: '{broken',
    [`${V1}4,64,4`]: JSON.stringify({ playerName: 'NoId' }),
  });
  const g = boot(s);
  for (const [x, label] of [[1, 'bad JSON'], [4, 'no id']]) {
    const locked = g.lectern(x, 64, x);
    assert.equal(await g.tryBreak(g.player('member'), locked), false, `${label}: break denied`);
    assert.equal(locked.typeId, 'ba:advancement_lectern');
    const reader = g.player('reader');
    await g.interact(reader, locked);
    assert.equal(g.opened.length, 0, `${label}: collection/reading denied`);
  }
  // A new conversion cannot claim an unresolved coordinate either.
  const vanilla = g.lectern(1, 64, 1, 'minecraft:lectern');
  const p = g.player('member');
  await g.interact(p, vanilla, p.slots.get(0));
  assert.equal(vanilla.typeId, 'minecraft:lectern');
  // Unrelated healthy owners keep working.
  const healthy = g.lectern(3, 64, 3);
  assert.equal(await g.tryBreak(g.player('stranger'), healthy), false);
  assert.equal(await g.tryBreak(g.player('healthy'), healthy), true);
  assert.equal(storedOwners(s)[`${OW}|3,64,3`], undefined);
  assert.equal(s.props.get(`${V1}1,64,1`), '{broken', 'evidence retained');
});

test('malformed v1 evidence at a coordinate with a verified owner does not lock it', async () => {
  const s = createStorage({
    [STORE]: JSON.stringify({ [`${OW}|1,64,1`]: { id: 'owner', name: 'Owner' } }),
    [`${V1}1,64,1`]: '{broken',
  });
  const g = boot(s);
  const block = g.lectern(1, 64, 1);
  assert.equal(await g.tryBreak(g.player('stranger'), block), false);
  assert.equal(await g.tryBreak(g.player('owner'), block), true);
});
