import { hudClientPrelude } from '../../../tests/helpers/hud_client_inline.mjs';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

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
    DEFAULT_MAX_CLAIM_SIZE_Z: 50, DEFAULT_CLAIM_TOOL: 'minecraft:feather',
    CLAIM_DEPTH: 20, INSPECTOR_TOOL: 'minecraft:stick', CLICK_DELAY_MS: 0,
    PROTECTED_BLOCKS: new Set(['minecraft:chest']), SHOW_BORDER_PARTICLES_ON_ENTRY: false,
    HEAL_IN_CLAIMS: false, isAdmin: player => Boolean(player.admin),
    visualizeClaim: (...args) => outlines.push(args),
  });
  for (const name of ['database.js', 'team-bases.js', 'bank-bridge.js', 'combat-policy.js', 'protection-manager.js']) {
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
  return { ...api, claim, player, properties, intervals, outlines, emit };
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
