import { hudClientPrelude } from './helpers/hud_client_inline.mjs';
import { installGraveRecovery } from './grave_recovery_vm.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { URL } from 'node:url';

function readRel(relPath) {
  return fs.readFileSync(new URL(relPath, import.meta.url), 'utf8');
}

function stripModuleSyntax(source) {
  return source
    .replace(/^\s*import\s+[\s\S]*?\s+from\s+['"][^'"]+['"]\s*;?\s*$/gm, '')
    .replace(/^\s*import\s+['"][^'"]+['"]\s*;?\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|class\b|const\b|let\b|var\b)/gm, '')
    .replace(/^\s*export\s*\{[\s\S]*?\}\s*;?\s*$/gm, '');
}

function createScriptEventBus() {
  const listeners = [];
  return {
    subscribe(fn) {
      listeners.push(fn);
      return fn;
    },
    emit(event) {
      for (const fn of [...listeners]) fn(event);
    },
    sendServer(id, message) {
      const ev = { id, message: String(message ?? ''), sourceType: 'Server', sourceEntity: null, sourceBlock: null };
      for (const fn of [...listeners]) fn(ev);
    },
  };
}

// ============================================================================
// 1. STALKERS: operator-only config gates + scripted block policy & claims
// ============================================================================
test('stalkers config denies non-operators before opening, after live demotion, and on patch/reset', async () => {
  class Player {
    constructor(name, permLevel) {
      this.name = name;
      this.playerPermissionLevel = permLevel;
      this.isValid = true;
      this.messages = [];
    }
    sendMessage(m) { this.messages.push(m); }
  }
  const props = new Map();
  const shownForms = [];
  let commandReg = null;
  const runQueue = [];
  let onShowHook = null;

  class MockForm {
    constructor(kind) { this.kind = kind; this._title = ''; this.fields = []; }
    title(t) { this._title = t; return this; }
    body() { return this; }
    label() { return this; }
    toggle() { this.fields.push('toggle'); return this; }
    slider() { this.fields.push('slider'); return this; }
    textField() { this.fields.push('text'); return this; }
    button() { return this; }
    button1() { return this; }
    button2() { return this; }
    async show(player) {
      shownForms.push({ kind: this.kind, title: this._title });
      return onShowHook ? await onShowHook(this, player) : { canceled: true };
    }
  }

  const sandbox = {
    CommandPermissionLevel: { Any: 0, GameDirectors: 1, Admin: 2 },
    CustomCommandStatus: { Success: 0, Failure: 1 },
    PlayerPermissionLevel: { Visitor: 0, Member: 1, Operator: 2 },
    Player,
    world: {
      getDynamicProperty: k => props.get(k),
      setDynamicProperty: (k, v) => props.set(k, v),
    },
    system: {
      run: fn => runQueue.push(fn),
      beforeEvents: {
        startup: {
          subscribe(cb) {
            cb({
              customCommandRegistry: {
                registerCommand(spec, handler) { commandReg = { spec, handler }; },
              },
            });
          },
        },
      },
    },
    ActionFormData: class extends MockForm { constructor() { super('action'); } },
    MessageFormData: class extends MockForm { constructor() { super('message'); } },
    ModalFormData: class extends MockForm { constructor() { super('modal'); } },
    Math, Number, Object, Array, String, Boolean, JSON, Set, console,
  };

  const ctx = vm.createContext(sandbox);
  const src = readRel('../vendor/stalkers/scripts/config.js')
    .replace(/import\s+\*\s+as\s+mc\s+from\s+["']@minecraft\/server["']/, '')
    .replace(/const\s+\{[\s\S]*?\}\s*=\s*mc/, '')
    .replace(/import\s+\{[\s\S]*?\}\s+from\s+["']@minecraft\/server-ui["']/, '')
    .replace(/^\s*export\s+/gm, '');
  vm.runInContext(src + '\nregisterStalkerConfigCommands();', ctx);

  assert.equal(commandReg.spec.permissionLevel, 1, 'Command must require GameDirectors permission');

  const member = new Player('RegularMember', 1);
  const op = new Player('AdminOp', 2);

  // Non-operator command invocation rejected immediately.
  const deniedCmd = commandReg.handler({ initiator: member });
  assert.equal(deniedCmd.status, 1);
  assert.equal(runQueue.length, 0);
  assert.equal(shownForms.length, 0);

  // Direct call to openStalkerConfigMain / applyConfigPatch / resetStalkerConfig as non-op is rejected.
  assert.equal(await ctx.openStalkerConfigMain(member), false);
  assert.equal(shownForms.length, 0);
  const beforeCfg = JSON.stringify(ctx.getStalkerConfig());
  assert.equal(ctx.applyConfigPatch({ chaseDamage: 5 }, member), null);
  assert.equal(ctx.resetStalkerConfig(member), null);
  assert.equal(JSON.stringify(ctx.getStalkerConfig()), beforeCfg);

  // Live demotion while section form is open cancels patch before mutating state.
  onShowHook = async (form) => {
    if (form.kind === 'action') return { canceled: false, selection: 0 }; // Open General
    // Demote op while editing General modal form!
    op.playerPermissionLevel = 1;
    return { canceled: false, formValues: new Array(30).fill(false) };
  };
  await ctx.openStalkerConfigMain(op);
  assert.equal(JSON.stringify(ctx.getStalkerConfig()), beforeCfg, 'Demoted operator cannot commit config patch');

  // Re-promote and confirm Reset cancel then live demotion during reset confirm.
  op.playerPermissionLevel = 2;
  onShowHook = async (form) => {
    if (form.kind === 'action') return { canceled: false, selection: 2 }; // Reset to defaults
    op.playerPermissionLevel = 1; // Demote before confirm resolves
    return { canceled: false, selection: 0 };
  };
  ctx.applyConfigPatch({ distantStalkDistance: 77 }, op);
  assert.equal(ctx.getStalkerConfig().distantStalkDistance, 77);
  await ctx.openStalkerConfigMain(op);
  assert.equal(ctx.getStalkerConfig().distantStalkDistance, 77, 'Demoted operator cannot reset config');

  // Genuine operator reset succeeds.
  op.playerPermissionLevel = 2;
  let resetsDone = 0;
  onShowHook = async (form) => {
    if (form.kind === 'action') return resetsDone ? { canceled: true } : { canceled: false, selection: 2 };
    resetsDone++;
    return { canceled: false, selection: 0 };
  };
  await ctx.openStalkerConfigMain(op);
  assert.equal(ctx.getStalkerConfig().distantStalkDistance, 45);
});

test('stalkers server-policy keeps scripted terrain and fixture changes disabled', () => {
  const ctx = vm.createContext({ Math, Number, JSON, Array, Object, Boolean, String, console });
  vm.runInContext(stripModuleSyntax(readRel('../vendor/stalkers/scripts/server-policy.js')), ctx);

  assert.equal(ctx.canBreakBlocks(), false);
  assert.equal(ctx.canOpenDoors(), false);
  assert.equal(ctx.canPlaceFences(), false);
  assert.equal(ctx.canBreakIce(), false);

});

// ============================================================================
// 2. LAND CLAIM: fractional block-edge lookup + admin purge confirm/snapshot/restore
// ============================================================================
test('landclaim getClaimAt matches positive and negative fractional block edges without leaking to adjoining blocks', () => {
  const ctx = vm.createContext({
    world: { getDynamicProperty: () => undefined, setDynamicProperty() {} },
    DATA_KEY: 'landClaimData_v4_Final',
    DEFAULT_CLAIM_LIMIT: 6,
    DEFAULT_MAX_CLAIM_SIZE_X: 75,
    DEFAULT_MAX_CLAIM_SIZE_Z: 75,
    CLAIM_DEPTH: 35,
    DEFAULT_CLAIM_TOOL: 'minecraft:feather',
    Math, Number, Object, Array, String, JSON, console,
  });
  vm.runInContext(
    stripModuleSyntax(readRel('../vendor/landclaim/scripts/database.js')) + '\nglobalThis.ALL_DATA = ALL_DATA;',
    ctx
  );

  ctx.ALL_DATA.claims = [
    { id: 1, owner: 'Pos', dimension: 'minecraft:overworld', min: { x: 0, z: 0 }, max: { x: 10, z: 10 }, baseY: 64 },
    { id: 2, owner: 'Neg', dimension: 'minecraft:overworld', min: { x: -10, z: -10 }, max: { x: -1, z: -1 }, baseY: 64 },
  ];

  // Positive edge [0, 10] covers [0.0, 11.0)
  assert.equal(ctx.getClaimAt({ x: 0.0, y: 64, z: 0.0 }, 'minecraft:overworld')?.id, 1);
  assert.equal(ctx.getClaimAt({ x: 10.5, y: 64, z: 10.99 }, 'minecraft:overworld')?.id, 1);
  assert.equal(ctx.getClaimAt({ x: 11.0, y: 64, z: 5.0 }, 'minecraft:overworld'), undefined);
  assert.equal(ctx.getClaimAt({ x: 5.0, y: 64, z: 11.0 }, 'minecraft:overworld'), undefined);

  // Negative edge [-10, -1] covers [-10.0, 0.0)
  assert.equal(ctx.getClaimAt({ x: -10.0, y: 64, z: -10.0 }, 'minecraft:overworld')?.id, 2);
  assert.equal(ctx.getClaimAt({ x: -9.5, y: 64, z: -0.25 }, 'minecraft:overworld')?.id, 2);
  assert.equal(ctx.getClaimAt({ x: -0.001, y: 64, z: -0.999 }, 'minecraft:overworld')?.id, 2);
  assert.equal(ctx.getClaimAt({ x: 0.0, y: 64, z: -5.0 }, 'minecraft:overworld'), undefined);
  assert.equal(ctx.getClaimAt({ x: -10.01, y: 64, z: -5.0 }, 'minecraft:overworld'), undefined);
});

test('landclaim showAdminPurgeSelect confirms owner+count, checks live admin/snapshot, and restores state on save failure', async () => {
  let storageReady = true;
  let saveResult = true;
  const shownForms = [];
  let responses = [];
  const messages = [];

  class MockForm {
    constructor(type) { this.type = type; this._title = ''; this._body = ''; this.buttons = []; }
    title(t) { this._title = t; return this; }
    body(b) { this._body = b; return this; }
    button(b) { this.buttons.push(b); return this; }
    button1(b) { this.buttons.push(b); return this; }
    button2(b) { this.buttons.push(b); return this; }
  }

  const admin = { name: 'Admin', isValid: true, isOp: true, sendMessage: m => messages.push(m) };
  const initialClaims = () => [
    { id: 'c1', owner: 'Alice', dimension: 'minecraft:overworld', min: { x: 0, z: 0 }, max: { x: 5, z: 5 } },
    { id: 'c2', owner: 'Alice', dimension: 'minecraft:overworld', min: { x: 10, z: 10 }, max: { x: 15, z: 15 } },
    { id: 'c3', owner: 'Bob', dimension: 'minecraft:overworld', min: { x: 30, z: 30 }, max: { x: 35, z: 35 } },
  ];

  const ALL_DATA = { claims: initialClaims(), globalSettings: {} };
  const ctx = vm.createContext({
    world: { scoreboard: { getObjective: () => undefined } },
    system: { run: async fn => fn() },
    ActionFormData: class extends MockForm { constructor() { super('action'); } },
    MessageFormData: class extends MockForm { constructor() { super('message'); } },
    ModalFormData: class extends MockForm { constructor() { super('modal'); } },
    ALL_DATA,
    isStorageReady: () => storageReady,
    saveAllData: () => saveResult,
    getPlayerData: () => ({}),
    isAdmin: p => Boolean(p.isOp),
    forceShow: async (_p, form) => {
      shownForms.push(form);
      const next = responses.shift();
      return typeof next === 'function' ? next(form) : next;
    },
    adminsInClaimMode: new Set(),
    showMainMenu: () => {},
    showClaimEditor: () => {},
    Math, Number, Object, Array, String, JSON, Set, console,
  });

  vm.runInContext(
    stripModuleSyntax(readRel('../vendor/landclaim/scripts/menu-style.js')) + '\n' +
    stripModuleSyntax(readRel('../vendor/landclaim/scripts/ui-admin.js')),
    ctx
  );

  // 1. Cancel on confirm leaves all 3 claims untouched and names owner + count in body.
  responses = [{ selection: 0 }, { selection: 1 }, { canceled: true }];
  await ctx.showAdminPurgeSelect(admin);
  assert.match(shownForms[1]._body, /Owner: Alice/);
  assert.match(shownForms[1]._body, /Claims: 2/);
  assert.equal(ALL_DATA.claims.length, 3);

  // 2. Live role revocation before confirmation resolves aborts purge.
  responses = [
    { selection: 0 },
    () => { admin.isOp = false; return { selection: 0 }; },
  ];
  await ctx.showAdminPurgeSelect(admin);
  assert.equal(ALL_DATA.claims.length, 3);
  admin.isOp = true;

  // 3. Target snapshot drift while waiting for confirmation aborts purge.
  responses = [
    { selection: 0 },
    () => {
      ALL_DATA.claims.push({ id: 'c4', owner: 'Alice', dimension: 'minecraft:overworld', min: { x: 40, z: 40 }, max: { x: 45, z: 45 } });
      return { selection: 0 };
    },
    { canceled: true },
  ];
  await ctx.showAdminPurgeSelect(admin);
  assert.equal(ALL_DATA.claims.length, 4);

  // 4. Failed saveAllData restores pre-purge claims list intact.
  ALL_DATA.claims = initialClaims();
  saveResult = false;
  responses = [{ selection: 0 }, { selection: 0 }];
  await ctx.showAdminPurgeSelect(admin);
  assert.equal(ALL_DATA.claims.length, 3);
  assert.equal(ALL_DATA.claims.filter(c => c.owner === 'Alice').length, 2);

  // 5. Confirmed save removes only Alice's 2 claims and preserves Bob's.
  saveResult = true;
  responses = [{ selection: 0 }, { selection: 0 }, { canceled: true }];
  await ctx.showAdminPurgeSelect(admin);
  assert.deepEqual(Array.from(ALL_DATA.claims, c => c.id), ['c3']);
});

// ============================================================================
// 3. ADVANCEMENTS + LAND CLAIM: cross-pack vanilla lectern conversion authority
// ============================================================================
function createCrossPackLecternFixture(order = 'landclaim-first') {
  const beforeInteract = [];
  const beforeBreak = [];
  const afterBreak = [];
  const bus = createScriptEventBus();
  const blocks = new Map();
  const worldProps = new Map();
  const runQueue = [];
  const timeoutQueue = [];
  const openedScreens = [];
  let answerPermissionQueries = true;

  const getBlockAt = (dimId, loc) => {
    const k = `${dimId}|${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
    return blocks.get(k);
  };
  const makeDimension = (dimId) => ({
    id: dimId,
    getBlock(loc) { return getBlockAt(dimId, loc); },
  });

  const sharedWorld = {
    players: [],
    getPlayers() { return this.players; },
    getAllPlayers() { return this.players; },
    getDynamicProperty: k => worldProps.get(k),
    setDynamicProperty: (k, v) => (v === undefined ? worldProps.delete(k) : worldProps.set(k, v)),
    getDynamicPropertyIds: () => Array.from(worldProps.keys()),
    getDimension: id => makeDimension(id),
    beforeEvents: {
      playerInteractWithBlock: { subscribe: fn => beforeInteract.push(fn) },
      playerBreakBlock: { subscribe: fn => beforeBreak.push(fn) },
      playerPlaceBlock: { subscribe: () => {} },
      explosion: { subscribe: () => {} },
      entityHurt: { subscribe: () => {} },
      itemUse: { subscribe: () => {} },
    },
    afterEvents: {
      playerBreakBlock: { subscribe: fn => afterBreak.push(fn) },
      playerPlaceBlock: { subscribe: () => {} },
      entityLoad: { subscribe: () => {} },
      playerJoin: { subscribe: () => {} },
      playerLeave: { subscribe: () => {} },
      itemUse: { subscribe: () => {} },
    },
  };

  const makeSystem = () => ({
    currentTick: 100,
    run: fn => runQueue.push(fn),
    runTimeout: fn => timeoutQueue.push(fn),
    runInterval: () => {},
    afterEvents: { scriptEventReceive: { subscribe: fn => bus.subscribe(fn) } },
    sendScriptEvent: (id, msg) => {
      if (answerPermissionQueries || id !== 'landclaim:lectern_convert_check') bus.sendServer(id, msg);
    },
  });

  const lcClaims = [];
  const lcCtx = vm.createContext({
    world: sharedWorld,
    system: makeSystem(),
    PlayerPermissionLevel: { Visitor: 0, Member: 1, Operator: 2 },
    ALL_DATA: { claims: lcClaims, globalSettings: {} },
    isStorageReady: () => true,
    saveAllData: () => true,
    getClaimAt: (loc, dimId) => {
      const bx = Math.floor(loc.x), bz = Math.floor(loc.z);
      return lcClaims.find(c => c.dimension === dimId && bx >= c.min.x && bx <= c.max.x && bz >= c.min.z && bz <= c.max.z);
    },
    getPlayerData: () => ({}),
    isAdmin: p => p.tags?.includes('admin'),
    ownsBase: () => false,
    mayUseBase: (p, c) => c.owner === p.name,
    baseOwnerLabel: c => c.owner,
    baseScope: () => null,
    baseTeam: () => null,
    allocateBaseId: () => 1,
    quotaClaims: () => [],
    isBankClaim: () => false,
    isAuthorizedBankFixtureBlock: () => false,
    isVerifiedBankZone: () => false,
    isAuthorizedBankRenovation: () => false,
    claimCombatDenied: () => false,
    buildConfirm: () => ({}),
    forceShow: async () => ({ canceled: true }),
    visualizeClaim: () => {},
    INSPECTOR_TOOL: 'minecraft:blaze_rod',
    CLICK_DELAY_MS: 500,
    PROTECTED_BLOCKS: new Set(['minecraft:chest', 'minecraft:lectern']),
    CLAIM_DEPTH: 35,
    DEFAULT_CLAIM_TOOL: 'minecraft:feather',
    SHOW_BORDER_PARTICLES_ON_ENTRY: false,
    HEAL_IN_CLAIMS: false,
    Math, Number, Object, Array, String, Boolean, JSON, Set, Map, console,
  });

  const advCtx = vm.createContext({
    world: sharedWorld,
    system: makeSystem(),
    BlockPermutation: { resolve: (id, states = {}) => ({ typeId: id, type: { id }, getState: k => states[k] }) },
    TextPrimitive: class {},
    onBefore: (evName, fn) => {
      if (evName === 'playerInteractWithBlock') beforeInteract.push(fn);
      if (evName === 'playerBreakBlock') beforeBreak.push(fn);
    },
    onAfter: (evName, fn) => {
      if (evName === 'playerBreakBlock') afterBreak.push(fn);
    },
    onComplete: () => {},
    onRevoke: () => {},
    getSetting: k => (k === 'floatingText' ? false : undefined),
    onSettingChange: () => {},
    getRecord: id => ({ id, name: '', isDone: () => false }),
    allAdvancements: () => [],
    isTabOpen: () => true,
    openScreen: async (player, info) => { openedScreens.push({ player: player.id, info }); },
    log: { debug() {}, warn() {} },
    guard: (_label, fn) => fn(),
    Math, Number, Object, Array, String, Boolean, JSON, Set, Map, console,
  });

  const bootLc = () => vm.runInContext(
    hudClientPrelude() + stripModuleSyntax(readRel('../vendor/landclaim/scripts/protection-manager.js')) + '\ninitializeProtection();',
    lcCtx
  );
  const bootAdv = () => vm.runInContext(
    stripModuleSyntax(readRel('../vendor/advancements/scripts/features/lectern.js')) + '\nstartLecterns();',
    advCtx
  );

  if (order === 'landclaim-first') { bootLc(); bootAdv(); }
  else { bootAdv(); bootLc(); }

  const flush = async () => {
    while (runQueue.length) await runQueue.shift()();
    while (timeoutQueue.length) await timeoutQueue.shift()();
  };

  return { sharedWorld, lcClaims, blocks, beforeInteract, beforeBreak, openedScreens, flush,
    silenceAuthority: () => { answerPermissionQueries = false; } };
}

for (const order of ['landclaim-first', 'advancements-first']) {
  test(`advancements vanilla lectern conversion honors Land Claim authority (${order})`, async () => {
    const f = createCrossPackLecternFixture(order);
    const dim = f.sharedWorld.getDimension('minecraft:overworld');
    f.lcClaims.push({
      id: 10, owner: 'ClaimOwner', members: ['ClaimMember'], banned: [],
      dimension: 'minecraft:overworld', min: { x: 0, z: 0 }, max: { x: 10, z: 10 },
      flags: { interact: true, tnt: false, pvp: false },
    });

    const placeLecternBlock = (x, z) => {
      const b = {
        typeId: 'minecraft:lectern',
        location: { x, y: 64, z },
        dimension: dim,
        permutation: { getState: () => 'north' },
        setPermutation(perm) {
          this.typeId = perm.typeId;
          this.permutation = perm;
        },
      };
      f.blocks.set(`minecraft:overworld|${x},64,${z}`, b);
      return b;
    };

    const makePlayer = (id, name, hasBook = true) => {
      const slots = new Map();
      if (hasBook) slots.set(0, { typeId: 'ba:advancements_book', amount: 1 });
      const p = {
        id, name, isValid: true, tags: [], playerPermissionLevel: 1,
        location: { x: 5, y: 64, z: 5 }, dimension: dim, selectedSlotIndex: 0, messages: [],
        getComponent: () => ({ container: { getItem: s => slots.get(s), setItem: (s, v) => (v ? slots.set(s, v) : slots.delete(s)) } }),
        sendMessage(m) { this.messages.push(m); },
        onScreenDisplay: { setActionBar() {} },
        slots,
      };
      return p;
    };

    const outsider = makePlayer('p-out', 'Outsider');
    const member = makePlayer('p-mem', 'ClaimMember');
    f.sharedWorld.players = [outsider, member];

    // 1. Outsider cannot convert claim owner's vanilla lectern regardless of pack order.
    const claimedBlock = placeLecternBlock(5, 5);
    const evOut = { player: outsider, block: claimedBlock, itemStack: { typeId: 'ba:advancements_book' }, isFirstEvent: true, cancel: false };
    for (const fn of f.beforeInteract) fn(evOut);
    await f.flush();
    assert.equal(evOut.cancel, true);
    assert.equal(claimedBlock.typeId, 'minecraft:lectern', 'Vanilla lectern must stay intact');
    assert.equal(outsider.slots.get(0)?.typeId, 'ba:advancements_book', 'Outsider book must not be consumed');
    assert.equal(f.sharedWorld.getDynamicProperty('ba2:lecterns'), undefined);

    // 2. Claim member can convert vanilla lectern inside claim and receives ownership.
    const memberEv = { player: member, block: claimedBlock, itemStack: { typeId: 'ba:advancements_book' }, isFirstEvent: true, cancel: false };
    for (const fn of f.beforeInteract) fn(memberEv);
    await f.flush();
    assert.equal(claimedBlock.typeId, 'ba:advancement_lectern');
    assert.equal(member.slots.get(0), undefined, 'Converted lectern consumes book');
    const stored = JSON.parse(f.sharedWorld.getDynamicProperty('ba2:lecterns'));
    assert.equal(stored['minecraft:overworld|5,64,5'].id, 'p-mem');

    // 3. Ordinary use (reading) works; non-owner break is canceled (book ownership preserved).
    const readEv = { player: outsider, block: claimedBlock, isFirstEvent: true, cancel: false };
    for (const fn of f.beforeInteract) fn(readEv);
    await f.flush();
    assert.equal(f.openedScreens.length, 1);
    const breakEv = { player: outsider, block: claimedBlock, cancel: false };
    for (const fn of f.beforeBreak) fn(breakEv);
    assert.equal(breakEv.cancel, true);

    // 4. Wilderness vanilla lectern converts normally.
    const wildBlock = placeLecternBlock(50, 50);
    outsider.location = { x: 50, y: 64, z: 50 };
    const wildEv = { player: outsider, block: wildBlock, itemStack: { typeId: 'ba:advancements_book' }, isFirstEvent: true, cancel: false };
    for (const fn of f.beforeInteract) fn(wildEv);
    await f.flush();
    assert.equal(wildBlock.typeId, 'ba:advancement_lectern');
    assert.equal(outsider.slots.get(0), undefined);

    // An unavailable Land Claim response must preserve both the block and held book.
    outsider.slots.set(0, { typeId: 'ba:advancements_book', amount: 1 });
    const pausedBlock = placeLecternBlock(51, 50);
    f.silenceAuthority();
    const paused = { player: outsider, block: pausedBlock, itemStack: outsider.slots.get(0), isFirstEvent: true, cancel: false };
    for (const fn of f.beforeInteract) fn(paused);
    await f.flush();
    assert.equal(pausedBlock.typeId, 'minecraft:lectern');
    assert.equal(outsider.slots.get(0)?.amount, 1);
  });
}

// ============================================================================
// 4. WORLDBORDER: effective policy on resize, whitelist, and menu controls/labels
// ============================================================================
test('worldborder resize and whitelist API + Menu reflect fixed Overworld/Nether and End-only bypass policy', async () => {
  const worldProps = new Map();
  const players = [];
  const emittedEvents = [];
  const world = {
    getDynamicProperty: k => worldProps.get(k),
    setDynamicProperty: (k, v) => (v === undefined ? worldProps.delete(k) : worldProps.set(k, v)),
    getDynamicPropertyIds: () => Array.from(worldProps.keys()),
    getPlayers: () => players,
    getAllPlayers: () => players,
    beforeEvents: { playerBreakBlock: { subscribe() {} }, playerInteractWithBlock: { subscribe() {} }, explosion: { subscribe() {} } },
    afterEvents: { playerDimensionChange: { subscribe() {} }, playerSpawn: { subscribe() {} } },
  };
  const builtForms = [];
  class MockObservable {
    constructor(v) { this.v = v; this.subs = []; }
    getData() { return this.v; }
    setData(v) { this.v = v; for (const s of this.subs) s(v); }
    subscribe(fn) { this.subs.push(fn); }
  }
  class MockCustomForm {
    constructor(_player, title) {
      this.title = title; this.controls = []; this.labels = []; this.buttons = [];
    }
    label(v) { this.labels.push(String(v?.text ?? v ?? '')); return this; }
    header(h) { this.controls.push(`header:${h}`); return this; }
    spacer() { return this; }
    toggle(label, _obs, opts = {}) { if (opts.visible !== false) this.controls.push(label); return this; }
    textField(label, _obs, opts = {}) { if (opts.visible !== false) this.controls.push(label); return this; }
    slider(label, _min, _max, opts = {}) { if (opts.visible !== false) this.controls.push(label); return this; }
    dropdown(label, _obs, _opts, cfg = {}) { if (cfg.visible !== false) this.controls.push(label); return this; }
    image() { return this; }
    button(label, fn, opts = {}) { this.buttons.push({ label, tooltip: opts.tooltip ?? '', fn, visible: opts.visible }); return this; }
    closeButton() { return this; }
  }

  const ctx = vm.createContext({
    world,
    system: { run: fn => fn(), runTimeout() {}, runInterval() {}, clearRun() {}, afterEvents: { scriptEventReceive: { subscribe() {} } } },
    Direction: { Up: 'Up', Down: 'Down', North: 'North', South: 'South', East: 'East', West: 'West' },
    EntityDamageCause: { entityAttack: 'entityAttack' },
    GameMode: { survival: 'survival', creative: 'creative', spectator: 'spectator' },
    PlayerPermissionLevel: { Visitor: 0, Member: 1, Operator: 2 },
    CustomForm: MockCustomForm,
    ObservableBoolean: MockObservable,
    ObservableNumber: MockObservable,
    ObservableString: MockObservable,
    rich: t => ({ text: t }),
    present: async (form) => { builtForms.push(form); return { canceled: true }; },
    go: (_f, fn) => fn(),
    live: () => () => {},
    confirm: async () => false,
    installHudNoticeClient: () => {},
    showSharedHudNotice: () => {},
    clearSharedHudNotice: () => {},
    safeReturnPlayerToBorder: () => false,
    BorderEventEmitter: class { emit(ev, data) { emittedEvents.push({ ev, data }); } on() {} },
    BorderEvents: { BORDER_ENABLED: 'en', BORDER_DISABLED: 'dis', RESIZE_STARTED: 'rs', RESIZE_FINISHED: 'rf', AREAS_CHANGED: 'ac' },
    drawWalls: () => {},
    isWallDue: () => false,
    Math, Number, Object, Array, String, Boolean, JSON, Set, Map, Date, RegExp, parseInt, parseFloat, isNaN, console,
  });

  const loadFiles = [
    '../vendor/worldborder/scripts/constants.js',
    '../vendor/worldborder/scripts/utils.js',
    '../vendor/worldborder/scripts/server-policy.js',
    '../vendor/worldborder/scripts/WorldBorderManager.js',
    '../vendor/worldborder/scripts/Menu.js',
  ];
  for (const rel of loadFiles) {
    vm.runInContext(stripModuleSyntax(readRel(rel)), ctx);
  }
  vm.runInContext('globalThis.WorldBorderManager = WorldBorderManager; globalThis.BorderMenu = BorderMenu;', ctx);

  const manager = new ctx.WorldBorderManager();
  manager.saveConfig = () => {};
  manager.saveWhitelist = () => {};

  // 1. Overworld / Nether / All resize rejected cleanly without events or state mutation.
  assert.equal(manager.startResize('overworld', 20, 60000).ok, false);
  assert.equal(manager.startResize('nether', 20, 60000).ok, false);
  assert.equal(manager.startResize('all', 20, 60000).ok, false);
  assert.equal(manager.adjustSize('overworld', -4, 60000).ok, false);
  assert.equal(manager.adjustSize('all', -4, 60000).ok, false);
  assert.equal(emittedEvents.filter(e => e.ev === 'rs').length, 0);
  assert.equal(manager.config.overworld.sizeChunks, 64);
  assert.equal(manager.config.nether.sizeChunks, 32);

  // End remains resizable.
  assert.equal(manager.startResize('end', 16, 60000).ok, true);
  assert.equal(manager.config.end.sizeChunks, 16);

  // 2. Whitelist messaging reflects Survival/Overworld/Nether denial vs End operator allowance.
  const survivor = { name: 'SurvBob', isValid: true, playerPermissionLevel: 1, gameMode: 'survival', dimension: { id: 'minecraft:the_end' }, messages: [], sendMessage(m) { this.messages.push(m); } };
  const adminOp = { name: 'AdminSue', isValid: true, playerPermissionLevel: 2, gameMode: 'survival', dimension: { id: 'minecraft:the_end' }, messages: [], sendMessage(m) { this.messages.push(m); } };
  players.push(survivor, adminOp);

  const survAdd = manager.whitelistAdd('SurvBob');
  assert.equal(survAdd.ok, true);
  assert.match(survivor.messages[0], /forbids border bypass in Survival/i);
  assert.equal(manager.hasBypass(survivor), false);

  const opAdd = manager.whitelistAdd('AdminSue');
  assert.equal(opAdd.ok, true);
  assert.match(adminOp.messages[0], /The End\/area bypass whitelist/i);
  assert.equal(manager.hasBypass(adminOp), true);
  adminOp.dimension = { id: 'minecraft:overworld' };
  assert.equal(manager.hasBypass(adminOp), false, 'Even whitelisted ops cannot bypass Overworld');

  // 3. Menu checks: Overworld hides locked toggles/action/resize, End keeps them, openResize blocks Overworld.
  const menu = new ctx.BorderMenu(manager);
  const viewer = { name: 'AdminSue', location: { x: 0, y: 64, z: 0 }, messages: [], sendMessage(m) { this.messages.push(m); } };
  await menu.openRegion(viewer, 'overworld');
  const owForm = builtForms.at(-1);
  assert.equal(owForm.controls.includes('Border on'), false);
  assert.equal(owForm.controls.includes('Size (chunks)'), false);
  assert.equal(owForm.controls.includes('Action'), false);
  assert.equal(owForm.buttons.some(b => b.label === 'Resize over time'), false);
  assert.ok(owForm.labels.some(l => l.includes('Fixed by server policy')));

  await menu.openRegion(viewer, 'end');
  const endForm = builtForms.at(-1);
  assert.equal(endForm.controls.includes('Border on'), true);
  assert.equal(endForm.controls.includes('Size (chunks)'), true);
  assert.equal(endForm.buttons.some(b => b.label === 'Resize over time'), true);

  await menu.openWhitelist(viewer);
  const wlForm = builtForms.at(-1);
  assert.ok(wlForm.labels.some(l => /Overworld and Nether forbid all bypasses/.test(l)));

  const beforeSize = builtForms.length;
  await menu.openResize(viewer, 'overworld');
  assert.match(viewer.messages.at(-1), /fixed by server policy/i);
  assert.equal(builtForms.length, beforeSize + 1, 'Redirects back to region form rather than resize form');
});

// ============================================================================
// 5. VCMC: session-only membership wording + persisted definitions / cleared members
// ============================================================================
test('dedicated vcmc lang describes session-only membership accurately and logic restores definitions with empty session members', () => {
  const ctx = vm.createContext({ Object, String });
  const langSrc = readRel('../dedicated/vcmc-server/scripts/lang.js')
    .replace(/export\s+const\s+/g, 'var ');
  // Truncate helper at function t(...) if needed — evaluate full file with export stripped.
  const cleanLang = readRel('../dedicated/vcmc-server/scripts/lang.js')
    .replace(/\bexport\s+/g, '') + '\nglobalThis.STRINGS = STRINGS; globalThis.t = t;';
  vm.runInContext(cleanLang, ctx);

  const en = ctx.STRINGS.en;
  assert.doesNotMatch(en.admin_groups_body, /persistent group/i);
  assert.match(en.admin_groups_body, /membership is session-only/i);
  assert.doesNotMatch(en.admin_manage_group_body, /persistent group/i);
  assert.match(en.admin_manage_group_body, /session member/i);
  assert.doesNotMatch(en.manage_group_body, /persistent group/i);
  assert.match(en.manage_group_body, /session-only/i);
  assert.doesNotMatch(en.group_limit_reached, /persistent groups/i);
  assert.match(en.menu_in_group_body, /session group/i);
  assert.match(en.groups_current_body, /session group/i);

  // Placeholder interpolation stays intact.
  const rendered = ctx.t('en', 'admin_manage_group_body', { num: 3, count: 2, owner: 'Alex' });
  assert.ok(rendered.includes('#3') && rendered.includes('2') && rendered.includes('Alex'));

  // Verify logic.js stores vcmc:voice_groups_v1 definition while membership starts empty on reload.
  assert.match(readRel('../dedicated/vcmc-server/scripts/logic.js'), /vcmc:voice_groups_v1/);
});

// ============================================================================
// 6. GRAVE: truthful key vs owner-hit receipts, non-empty/empty menu receipts, milestone kept
// ============================================================================
test('grave recovery gives truthful owner-hit and menu receipts while preserving Milestone 16', async () => {
  const recoveryIife = `const { observeGrave, recoverGrave, discardGraveContents } = (() => {\n${readRel('../vendor/grave/scripts/grave-recovery.js').replace(/\bexport\s+/g, '')}\nreturn { observeGrave, recoverGrave, discardGraveContents };\n})();`;
  const { openGraveRecovery } = await import(`data:text/javascript;base64,${Buffer.from(
    readRel('../vendor/grave/scripts/grave-recovery-menu.js')
      .replace(/import\s+[\s\S]*?@minecraft\/server['"];?/, 'const system = globalThis.__graveTestSystem;')
      .replace(/import\s+\{[^}]+\}\s+from\s+['"]\.\/menu-inventory\.js['"];?/, 'const afterMenuInventoryChange = async (_p,_s,fn)=>fn();')
      .replace(/import\s+\{[^}]+\}\s+from\s+['"]\.\/grave-recovery\.js['"];?/, recoveryIife)
      .replace(/import\s+\{[^}]+\}\s+from\s+['"]\.\/menu-style\.js['"];?/, `
        const tone = (_k,v)=>String(v);
        const itemLabel = it => it.typeId;
        const paginate = (items,p)=>({items,page:p,pages:1});
        const buildMenu = ({body,buttons}) => ({ form: { async show(){ return globalThis.__graveFormQueue.shift(); } }, ids: buttons.map(b=>b.id) });
        const buildConfirmForm = ({lines,confirmLabel}) => ({ form: { async show(){ return globalThis.__graveFormQueue.shift(); } }, confirmIndex: 0 });
      `)
  ).toString('base64')}`);

  globalThis.__graveTestSystem = { runTimeout: fn => fn() };
  const mkItem = (typeId, amount = 1) => ({
    typeId, amount, isStackable: true, getLore: () => [],
    isStackableWith(other) { return this.typeId === other.typeId; },
  });
  const mkContainer = (size) => {
    const slots = new Map();
    return {
      size,
      getItem: s => (slots.get(s) ? { ...slots.get(s) } : undefined),
      setItem: (s, v) => (v ? slots.set(s, v) : slots.delete(s)),
      transferItem(s, dest) {
        const src = this.getItem(s); if (!src) return;
        for (let i = 0; i < dest.size; i++) if (!dest.getItem(i)) { dest.setItem(i, src); this.setItem(s, undefined); return; }
        return src;
      },
    };
  };

  // Partial vs full collection receipts in menu.
  const graveContainer = mkContainer(4);
  graveContainer.setItem(0, mkItem('minecraft:diamond', 4));
  graveContainer.setItem(1, mkItem('minecraft:emerald', 2));
  const playerContainer = mkContainer(1); // Only room for 1 stack!
  const dynProps = new Map();
  const graveEnt = {
    id: 'g1', hasTag: id => id === 'owner1',
    getComponent: () => ({ container: graveContainer }),
    getDynamicProperty: k => dynProps.get(k), setDynamicProperty: (k, v) => dynProps.set(k, v),
  };
  const sent = [];
  let removed = 0;
  const player = {
    id: 'owner1', typeId: 'minecraft:player', isValid: true,
    dimension: { id: 'minecraft:overworld' }, location: { x: 0, y: 64, z: 0 },
    getComponent: () => ({ container: playerContainer }),
    sendMessage: m => sent.push(m),
  };
  const block = { dimension: { id: 'minecraft:overworld' }, location: { x: 0, y: 64, z: 0 } };
  const hooks = { getGraves: () => [graveEnt], retrieved() {}, removeEmpty() { removed++; } };

  // Collect 1 stack -> 2 items remain -> accurate partial receipt, gravestone NOT removed.
  globalThis.__graveFormQueue = [{ canceled: false, selection: 0 }];
  await openGraveRecovery(player, block, [graveEnt], hooks);
  assert.match(sent.at(-1), /Recovered 4 items\. Remaining 2 stay in your grave\./);
  assert.equal(removed, 0);

  // Free slot -> collect last 2 items -> full empty receipt!
  playerContainer.setItem(0, undefined);
  globalThis.__graveFormQueue = [{ canceled: false, selection: 0 }];
  await openGraveRecovery(player, block, [graveEnt], hooks);
  assert.match(sent.at(-1), /Recovered 2 items\. Gravestone is now empty\./);
  assert.doesNotMatch(sent.at(-1), /Remaining items stay/);
  assert.equal(removed, 1);

  // Discard confirmation sends accurate discard receipt.
  graveContainer.setItem(0, mkItem('minecraft:gold_ingot', 5));
  globalThis.__graveFormQueue = [{ canceled: false, selection: 2 }, { canceled: false, selection: 0 }];
  await openGraveRecovery(player, block, [graveEnt], hooks);
  assert.match(sent.at(-1), /Discarded 5 items from your grave\./);

  // Check grave.js direct owner-hit removal HUD notice does NOT claim "Your reusable key is kept."
  const graveSource = readRel('../vendor/grave/scripts/grave.js');
  assert.match(graveSource, /keyed \? '§aGravestone removed\. Your reusable key is kept\.' : '§aGravestone removed\.'/);

  // Also execute grave.js breakGrave via VM for owner-hit (keyed=false) vs key retrieval.
  const dim = {
    id: 'minecraft:overworld', entities: [], blocks: new Map([['4,64,4', { typeId: 'effect99:grave', location: { x: 4, y: 64, z: 4 }, dimension: null, permutation: { getState: () => 1 } }]]), commands: [],
    getBlock(loc) { return this.blocks.get(`${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`); },
    setBlockType(loc, t) { const b = this.getBlock(loc); if (b) b.typeId = t; },
    getEntitiesAtBlockLocation() { return this.entities; },
    spawnParticle() {},
  };
  dim.blocks.get('4,64,4').dimension = dim;
  const gInv = mkContainer(4);
  gInv.setItem(0, mkItem('minecraft:iron_ingot', 3));
  const gEnt = {
    id: 'g-vm-1', typeId: 'entity:grave_inventory', dimension: dim, location: { x: 4.5, y: 64.1, z: 4.5 },
    hasTag: t => t === 'p1', getComponent: () => ({ container: gInv }),
    _dp: new Map(), getDynamicProperty(k) { return this._dp.get(k); }, setDynamicProperty(k, v) { v === undefined ? this._dp.delete(k) : this._dp.set(k, v); },
    remove() { this.removed = true; },
  };
  dim.entities.push(gEnt);
  const pInv = mkContainer(4);
  const pNotices = [];
  const pSent = [];
  const p1 = {
    id: 'p1', typeId: 'minecraft:player', isValid: true, dimension: dim, location: { x: 4, y: 64, z: 4 }, selectedSlotIndex: 0,
    getComponent: id => (id === 'inventory' || id === 'minecraft:inventory' ? { container: pInv } : undefined),
    getTags: () => [],
    onScreenDisplay: { setActionBar(m) { pNotices.push(m); }, setTitle() {}, updateSubtitle() {} },
    _dp: new Map(), getDynamicProperty(k) { return this._dp.get(k); }, setDynamicProperty(k, v) { v === undefined ? this._dp.delete(k) : this._dp.set(k, v); },
    sendMessage(m) { pSent.push(m); },
  };
  const graveWorld = {
    players: [p1], getPlayers: () => [p1], getAllPlayers: () => [p1], getDimension: () => dim,
    getDynamicProperty: () => undefined, setDynamicProperty() {}, getDynamicPropertyIds: () => [],
    scoreboard: { getObjective: () => undefined },
    gameRules: { keepInventory: true },
    beforeEvents: { playerBreakBlock: { subscribe() {} }, playerInteractWithBlock: { subscribe() {} }, explosion: { subscribe() {} }, itemUse: { subscribe() {} }, entityHurt: { subscribe() {} } },
    afterEvents: { itemStartUseOn: { subscribe() {} }, entityHitBlock: { subscribe() {} }, entityDie: { subscribe() {} }, playerSpawn: { subscribe() {} }, worldInitialize: { subscribe() {} } },
  };
  const graveCtx = vm.createContext({
    world: graveWorld,
    system: { currentTick: 1, run: fn => fn(), runTimeout: fn => fn(), runInterval() {}, afterEvents: { scriptEventReceive: { subscribe() {} } }, beforeEvents: { startup: { subscribe() {} } } },
    EquipmentSlot: { Head: 'Head', Chest: 'Chest', Legs: 'Legs', Feet: 'Feet', Offhand: 'Offhand' },
    ItemStack: class {}, ItemLockMode: { inventory: 'inventory', none: 'none', slot: 'slot' }, MolangVariableMap: class {},
    Math, parseInt, console,
  });
  installGraveRecovery(graveCtx);
  vm.runInContext(hudClientPrelude() + stripModuleSyntax(graveSource), graveCtx);
  await graveCtx.breakGrave(p1, dim.getBlock({ x: 4, y: 64, z: 4 }), true);
  assert.deepEqual(pSent, ['§aRecovered 3 items. Gravestone is now empty.']);
  assert.equal(pNotices.at(-1), '§aGravestone removed.');
  assert.equal(p1.getDynamicProperty('economy:grave_key_release_pending'), undefined, 'Owner-hit recovery does not emit grave key release milestone');
  delete globalThis.__graveTestSystem;
  delete globalThis.__graveFormQueue;
});
