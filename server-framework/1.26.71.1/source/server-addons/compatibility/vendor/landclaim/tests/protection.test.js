import { hudClientPrelude } from '../../../tests/helpers/hud_client_inline.mjs';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PLAYER_CLAIM_SIZE } from '../scripts/config.js';

function fixture() {
  const properties = new Map(), players = [], intervals = [], outlines = [];
  const signals = () => new Proxy({}, { get(target, key) {
    return target[key] ??= { callbacks: [], subscribe(callback) { this.callbacks.push(callback); } };
  } });
  const world = { beforeEvents: signals(), afterEvents: signals(), getPlayers: () => players,
    getDynamicProperty: key => properties.get(key),
    setDynamicProperty: (key, value) => value === undefined ? properties.delete(key) : properties.set(key, value) };
  const context = vm.createContext({ world, console, Map, Set, Date, Math,
    system: { run: callback => callback(), runInterval: callback => intervals.push(callback) },
    DATA_KEY: 'claims', DEFAULT_CLAIM_LIMIT: 3, DEFAULT_MAX_CLAIM_SIZE_X: 50,
    DEFAULT_MAX_CLAIM_SIZE_Z: 50, MAX_PLAYER_CLAIM_SIZE, DEFAULT_CLAIM_TOOL: 'minecraft:feather',
    CLAIM_DEPTH: 20, INSPECTOR_TOOL: 'minecraft:stick', CLICK_DELAY_MS: 0,
    PROTECTED_BLOCKS: new Set(['minecraft:chest']), SHOW_BORDER_PARTICLES_ON_ENTRY: false,
    HEAL_IN_CLAIMS: false, isAdmin: player => Boolean(player.admin),
    visualizeClaim: (...args) => outlines.push(args),
  });
  for (const name of ['database.js', 'team-bases.js', 'civic-arena-combat.js', 'bank-bridge.js', 'combat-policy.js', 'protection-manager.js']) {
    const source = readFileSync(new URL(`../scripts/${name}`, import.meta.url), 'utf8')
      .replace(/^import .*;\r?$/gm, '').replace(/^export /gm, '');
    vm.runInContext(name === 'protection-manager.js' ? hudClientPrelude() + source : source, context, { filename: name });
  }
  const api = vm.runInContext('loadAllData(); ({ ALL_DATA, getClaimAt, loadAllData, initializeProtection, handleClaimTool })', context);
  api.initializeProtection();
  const claim = { id: 1, owner: 'Owner', name: 'Hill House', min: { x: -10, z: -10 },
    max: { x: 10, z: 10 }, baseY: 64, flags: { tnt: true, pvp: true, interact: true },
    welcomeMessage: 'Please close the gate.', muteMessages: true, members: [], visitors: [] };
  api.ALL_DATA.claims.push(claim);
  const player = { name: 'Visitor', isValid: true, location: { x: 0, y: 64, z: 0 },
    dimension: { id: 'minecraft:overworld' }, notices: [],
    onScreenDisplay: { setActionBar: message => player.notices.push(message) },
    sendMessage: message => player.notices.push(message), playSound() {}, addEffect() {}, removeEffect() {} };
  players.push(player);
  const emit = (kind, event, payload) => world[kind][event].callbacks.forEach(callback => callback(payload));
  return { ...api, context, claim, player, properties, intervals, outlines, emit };
}

test('actual claim lookup isolates Overworld, Nether and End including legacy claims', () => {
  const f = fixture();
  assert.equal(f.getClaimAt(f.player.location, 'minecraft:overworld'), f.claim);
  for (const dimension of ['minecraft:nether', 'minecraft:the_end', undefined]) {
    assert.equal(f.getClaimAt(f.player.location, dimension), undefined);
  }
  assert.equal(f.getClaimAt({ x: 11, y: 64, z: 0 }, 'minecraft:overworld'), undefined);
});

test('entry cannot mute name, welcome or outline, and dimension change exits claim', () => {
  const f = fixture();
  f.intervals.forEach(callback => callback());
  assert.ok(f.player.notices.some(message => message.includes('Hill House') && message.includes('Please close the gate.')));
  assert.equal(f.outlines.length, 1);
  f.player.dimension.id = 'minecraft:nether';
  f.intervals.forEach(callback => callback());
  // Farewell remains optional; re-entry must still notify after leaving dimensions.
  f.player.dimension.id = 'minecraft:overworld';
  f.intervals.forEach(callback => callback());
  assert.equal(f.player.notices.filter(message => message.includes('Please close the gate.')).length, 2);
  assert.equal(f.outlines.length, 2);
});

test('TNT protection cannot be disabled by owner flag and does not leak dimensions', () => {
  const f = fixture();
  const blocks = ['minecraft:overworld', 'minecraft:nether'].map(id => ({ location: f.player.location, dimension: { id } }));
  let remaining;
  f.emit('beforeEvents', 'explosion', { getImpactedBlocks: () => blocks, setImpactedBlocks: result => { remaining = result; } });
  assert.deepEqual(remaining, [blocks[1]]);
});

test('claim creation is denied outside Overworld before any confirmation or mutation', () => {
  const f = fixture();
  for (const dimension of ['minecraft:nether', 'minecraft:the_end']) {
    f.player.dimension.id = dimension;
    f.handleClaimTool(f.player, f.player.location);
  }
  assert.equal(f.ALL_DATA.claims.length, 1);
  assert.equal(f.player.notices.filter(message => message.includes('Overworld')).length, 2);
});

test('Nether block deletion cannot erase a legacy Overworld block log', () => {
  const f = fixture();
  f.properties.set('log:0,64,0', 'Owner|1');
  f.emit('afterEvents', 'playerBreakBlock', { player: f.player,
    block: { location: f.player.location, dimension: { id: 'minecraft:nether' } },
    brokenBlockPermutation: { type: { id: 'minecraft:stone' } } });
  assert.equal(f.properties.get('log:0,64,0'), 'Owner|1');
});

test('PvP owner setting cancels player damage without suppressing mob damage or potion effects', () => {
  const f = fixture();
  f.player.typeId = 'minecraft:player';
  f.claim.flags.pvp = false;
  const event = { hurtEntity: f.player, damageSource: { damagingEntity: { typeId: 'minecraft:player', location:{x:20,y:64,z:0}, dimension:{id:'minecraft:overworld'} } }, cancel: false };
  f.emit('beforeEvents', 'entityHurt', event);
  assert.equal(event.cancel, true);
  f.claim.flags.pvp = true;
  event.cancel = false;
  f.emit('beforeEvents', 'entityHurt', event);
  assert.equal(event.cancel, false);
  f.claim.flags.pvp = false;
  event.damageSource.damagingEntity.typeId = 'minecraft:zombie';
  f.emit('beforeEvents', 'entityHurt', event);
  assert.equal(event.cancel, false);
});

test('visitor block placement is canceled before mutation rather than deleting/refunding a placed block', () => {
  const f = fixture();
  const event = { player: f.player, block: { location: f.player.location, dimension: f.player.dimension }, cancel: false };
  f.emit('beforeEvents', 'playerPlaceBlock', event);
  assert.equal(event.cancel, true);
});

test('corrupt storage pauses Overworld mutations instead of leaving claims unprotected', () => {
  const f = fixture();
  f.properties.set('claims_head', 'invalid');
  assert.equal(f.loadAllData(), false);
  const event = { player: f.player, block: { location: { x: 100, y: 64, z: 100 }, dimension: f.player.dimension }, cancel: false };
  f.emit('beforeEvents', 'playerPlaceBlock', event);
  assert.equal(event.cancel, true);
  assert.ok(f.player.notices.some(message => message.includes('storage unavailable')));
});

function claimFixture(scope = { team: 0, manager: true, limit: 3 }) {
  const f = fixture(), forms = [];
  Object.assign(f.player, { id: 'visitor-id', notices: [] });
  f.context.baseScope = () => scope;
  f.context.quotaClaims = () => [];
  f.context.buildConfirm = spec => ({ spec });
  f.context.forceShow = async (player, form) => { forms.push(form); return { canceled: true }; };
  const select = (pos1, pos2) => { f.handleClaimTool(f.player, pos1); f.handleClaimTool(f.player, pos2); };
  return { ...f, forms, select };
}

test('a selection sharing any X/Z block with a claim is refused before the confirm screen at every height', async () => {
  const f = claimFixture();
  // Far below the existing claim's protected depth (baseY 64, depth 20): still the same column.
  f.select({ x: 5, y: -60, z: 5 }, { x: 15, y: -50, z: 15 });
  // Touching edge: x = 10 is inside both inclusive rectangles.
  f.select({ x: 10, y: 200, z: -10 }, { x: 20, y: 210, z: -5 });
  await Promise.resolve();
  assert.equal(f.player.notices.filter(message => message === '§cThis area overlaps another claim!').length, 2);
  assert.equal(f.forms.length, 0);
  assert.equal(f.ALL_DATA.claims.length, 1);
  // The confirm-time recheck applies the same column rule.
  f.context.confirmBaseSelection(f.player, { x: 5, z: 5 }, { x: 15, z: 15 }, -60, false, 0);
  assert.ok(f.player.notices.includes('§cThis area overlaps a current claim. Please select another area.'));
  assert.equal(f.ALL_DATA.claims.length, 1);
});

test('an adjacent selection that shares no X/Z block still reaches the confirm screen', async () => {
  const f = claimFixture();
  f.select({ x: 11, y: 64, z: -10 }, { x: 20, y: 64, z: 10 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.player.notices.some(message => /overlaps/.test(message)), false);
  assert.equal(f.forms.length, 1);
  assert.ok(f.player.notices.includes('§eClaim creation canceled.'));
});

test('solo and team claims enforce the inclusive 64-block cap even with a legacy size override', async () => {
  for (const team of [0, 4]) {
    const f = claimFixture({ team, manager: true, limit: team ? 2 : 1 });
    f.ALL_DATA.players[f.player.name] = { limits: { claims: 6, maxSize: { x: 75, z: 75 } } };
    const origin = { x: 100, y: 64, z: 100 };
    for (const [x, z] of [[164, 163], [163, 164]]) {
      f.select(origin, { x, y: 64, z });
      assert.match(f.player.notices.at(-1), /max size is 64x64/);
      f.context.confirmBaseSelection(f.player, origin, { x, z }, 64, false, team);
      assert.match(f.player.notices.at(-1), /Claim limits changed/);
    }
    assert.equal(f.forms.length, 0);
    assert.equal(f.ALL_DATA.claims.length, 1);

    f.context.forceShow = async (player, form) => { f.forms.push(form); return { canceled: false, selection: 0 }; };
    f.select(origin, { x: 163, y: 64, z: 163 });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.forms.length, 1);
    assert.equal(f.ALL_DATA.claims.length, 2);
    assert.equal(f.ALL_DATA.claims.at(-1).max.x, 163);
    assert.equal(f.ALL_DATA.claims.at(-1).max.z, 163);
  }
});

test('a team member who is not owner or officer is refused a team base at selection and at confirmation', async () => {
  const f = claimFixture({ team: 4, manager: false, limit: 3 });
  f.select({ x: 30, y: 64, z: 30 }, { x: 35, y: 64, z: 35 });
  await Promise.resolve();
  assert.ok(f.player.notices.includes('Only the team owner or an officer can create a team base.'));
  assert.equal(f.forms.length, 0);
  f.context.confirmBaseSelection(f.player, { x: 30, z: 30 }, { x: 35, z: 35 }, 64, false, 4);
  assert.ok(f.player.notices.includes('§cClaim limits changed while this menu was open. Please select the area again.'));
  assert.equal(f.ALL_DATA.claims.length, 1);
});

function walk(f, location) {
  Object.assign(f.player.location, location);
  f.player.notices.length = 0;
  f.intervals.forEach(callback => callback());
  return f.player.notices.join('\n');
}

test('enter and leave notices fire across the X/Z edge and across the protected depth', () => {
  const f = fixture();
  f.claim.muteMessages = false;
  walk(f, { x: 20, y: 64, z: 0 });
  assert.match(walk(f, { x: 0, y: 64, z: 0 }), /Entering 'Hill House'/);
  assert.equal(walk(f, { x: 20, y: 64, z: 0 }), "§a~ Leaving 'Hill House' ~");
  assert.match(walk(f, { x: 10, y: 64, z: 0 }), /Entering 'Hill House'/);
  assert.equal(walk(f, { x: 10, y: 44, z: 0 }), '', 'baseY 64 minus depth 20 is still protected');
  assert.equal(walk(f, { x: 10, y: 43, z: 0 }), "§a~ Leaving 'Hill House' (below protected depth) ~");
  assert.equal(f.getClaimAt(f.player.location, 'minecraft:overworld'), undefined);
  assert.match(walk(f, { x: 10, y: 50, z: 0 }), /Entering 'Hill House'/);
});

test('below-depth leaving keeps a custom farewell and muted claims stay silent', () => {
  const f = fixture();
  Object.assign(f.claim, { muteMessages: false, farewellMessage: 'Come back soon' });
  walk(f, { x: 0, y: 64, z: 0 });
  assert.equal(walk(f, { x: 0, y: 10, z: 0 }), 'Come back soon');
  walk(f, { x: 0, y: 64, z: 0 });
  f.claim.muteMessages = true;
  assert.equal(walk(f, { x: 0, y: 10, z: 0 }), '');
});

test('a claim without baseY has no depth limit and gives no vertical leave notice', () => {
  const f = fixture();
  delete f.claim.baseY;
  f.claim.muteMessages = false;
  walk(f, { x: 0, y: 64, z: 0 });
  assert.equal(walk(f, { x: 0, y: -60, z: 0 }), '');
  assert.equal(f.getClaimAt(f.player.location, 'minecraft:overworld'), f.claim);
});
