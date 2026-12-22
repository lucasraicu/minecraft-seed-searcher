import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateFixturesAndBuild } from '../../tools/runtime_check.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const genDir = path.resolve(__dirname, '.generated');

let MinecraftInventory, BarrelEscrowPort, WorldStoragePort, mockControl, world, system, ItemStack, Player, Block;

before(async () => {
  if (!fs.existsSync(path.resolve(genDir, 'inventory.mjs'))) {
    await generateFixturesAndBuild();
  }
  const mc = await import(path.resolve(genDir, 'mock_minecraft.mjs'));
  mockControl = mc.mockControl;
  world = mc.world;
  system = mc.system;
  ItemStack = mc.ItemStack;
  Player = mc.Player;
  Block = mc.Block;
  const inv = await import(path.resolve(genDir, 'inventory.mjs'));
  MinecraftInventory = inv.MinecraftInventory;
  const esc = await import(path.resolve(genDir, 'escrow.mjs'));
  BarrelEscrowPort = esc.BarrelEscrowPort;
  const sto = await import(path.resolve(genDir, 'storage.mjs'));
  WorldStoragePort = sto.WorldStoragePort;
});

beforeEach(() => {
  mockControl.reset();
});

describe('MinecraftInventory Adapter', () => {
  function setupPlayer(holderId, playerId = 'p1') {
    const p = new Player(playerId);
    p.setDynamicProperty('bedrock_econ:account_id', holderId);
    world.setDynamicProperty(`bedrock_econ:account_binding:${holderId}`, playerId);
    world.setDynamicProperty(`bedrock_econ:player_binding:${playerId}`, holderId);
    mockControl.addPlayer(p);
    return p;
  }

  it('resolves account bindings and rejects duplicate or conflicting reverse bindings', () => {
    const inv = new MinecraftInventory();
    setupPlayer('acc1', 'p1');
    assert.equal(inv.countDiamonds('acc1'), 0);

    const pDup = new Player('p2');
    pDup.setDynamicProperty('bedrock_econ:account_id', 'acc1');
    mockControl.addPlayer(pDup);
    assert.throws(() => inv.countDiamonds('acc1'), /Duplicate players found/);

    mockControl.reset();
    const pSolo = setupPlayer('acc2', 'p3');
    world.setDynamicProperty('bedrock_econ:account_binding:acc2', 'pWrong');
    assert.throws(() => inv.countDiamonds('acc2'), /Conflicting world reverse binding for account/);

    world.setDynamicProperty('bedrock_econ:account_binding:acc2', 'p3');
    world.setDynamicProperty('bedrock_econ:player_binding:p3', 'accWrong');
    assert.throws(() => inv.countDiamonds('acc2'), /Conflicting world reverse binding for player/);
  });

  it('filters ordinary diamonds from named, lore, dynamic property, enchant, and damaged items', () => {
    const inv = new MinecraftInventory();
    const p = setupPlayer('acc1', 'p1');
    const c = p.container;

    c.setItem(0, new ItemStack('minecraft:diamond', 10));
    const named = new ItemStack('minecraft:diamond', 5);
    named.nameTag = 'Named';
    c.setItem(1, named);
    const lored = new ItemStack('minecraft:diamond', 5);
    lored.setLore(['Custom Lore']);
    c.setItem(2, lored);
    const dped = new ItemStack('minecraft:diamond', 5);
    // Defensive malformed/imported metadata fixture: native setters reject stackable items.
    dped._dp.set('tag', 'val');
    c.setItem(3, dped);
    const damaged = new ItemStack('minecraft:diamond', 5);
    damaged._damage = 2;
    c.setItem(4, damaged);
    const ench = new ItemStack('minecraft:diamond', 5);
    ench._enchants.push({ type: { id: 'unbreaking' }, level: 1 });
    c.setItem(5, ench);

    assert.equal(inv.countDiamonds('acc1'), 10);
    const addRes = inv.addDiamonds('acc1', 54);
    assert.equal(addRes.success, true);
    assert.equal(c.getItem(0).amount, 64);
  });

  it('checks complete checkout capacity without sharing an empty slot or merging distinct metadata',()=>{
    const inv=new MinecraftInventory(),player=setupPlayer('acc1','p1'),container=player.container;
    for(let slot=0;slot<container.size-1;slot++)container.setItem(slot,new ItemStack('minecraft:shield',1));
    const arrows=new ItemStack('minecraft:arrow',32),more=new ItemStack('minecraft:arrow',32),shield=new ItemStack('minecraft:shield',1);
    assert.equal(inv.getAvailableCapacity('acc1',arrows,32),32);assert.equal(inv.getAvailableCapacity('acc1',shield,1),1);
    assert.equal(inv.canReceiveItems('acc1',[arrows,shield]),false);assert.equal(inv.canReceiveItems('acc1',[arrows,more]),true);
    more.setLore(['Different exact arrows']);assert.equal(inv.canReceiveItems('acc1',[arrows,more]),false);
    assert.equal(container.getItem(container.size-1),undefined);assert.equal(arrows.amount,32);assert.equal(more.amount,32);
    assert.equal(inv.canReceiveItems('acc1',[]),false);
  });

  it('binds six component selections to one tick and detects changed nonstackable metadata before removal',()=>{
    const inv=new MinecraftInventory(),player=setupPlayer('acc1','p1');
    const first=new ItemStack('minecraft:shield',1),second=new ItemStack('minecraft:shield',1);first.nameTag='First';second.nameTag='Second';
    player.container.setItem(0,first);player.container.setItem(1,second);system.currentTick=20;
    const handles=inv.selectStacks('acc1',[0,1]);assert.equal(inv.removeItem('acc1',item=>item===handles[0],1).success,true);
    const changed=player.container.getItem(1);changed.nameTag='Swapped';player.container.setItem(1,changed);
    assert.equal(inv.removeItem('acc1',item=>item===handles[1],1).errorReason,'SLOT_MUTATED');assert.equal(player.container.getItem(1).nameTag,'Swapped');
    const fresh=inv.selectStacks('acc1',[1]);system.currentTick++;assert.equal(inv.removeItem('acc1',item=>item===fresh[0],1).errorReason,'SELECTION_EXPIRED');
    assert.throws(()=>inv.selectStacks('acc1',[1,1]),/distinct/);assert.equal(player.container.getItem(1).amount,1);
  });

  it('enforces selection expiration on tick advance preventing stale replay', () => {
    const inv = new MinecraftInventory();
    const p = setupPlayer('acc1', 'p1');
    const item = new ItemStack('minecraft:apple', 5);
    p.container.setItem(0, item);

    system.currentTick = 100;
    const handle = inv.selectStack('acc1', 0);
    assert.equal(handle.typeId, 'minecraft:apple');
    assert.equal(inv.hasItem('acc1', it => it.typeId === 'minecraft:apple', 5), true);

    system.currentTick = 101;
    const res = inv.removeItem('acc1', it => it.typeId === 'minecraft:apple', 5);
    assert.equal(res.success, false);
    assert.equal(res.errorReason, 'SELECTION_EXPIRED');
  });

  it('addItem calculates exact remainder and preserves ambiguous: true on write throw', () => {
    const inv = new MinecraftInventory();
    const p = setupPlayer('acc1', 'p1');
    for (let i = 0; i < 36; i++) p.container.setItem(i, new ItemStack('minecraft:stone', 64));

    const overflow = inv.addItem('acc1', new ItemStack('minecraft:diamond', 10));
    assert.equal(overflow.success, false);
    assert.equal(overflow.remainderCount, 10);

    p.container.setItem(0, undefined);
    p.container.throwOnAdd = true;
    const fault = inv.addItem('acc1', new ItemStack('minecraft:diamond', 10));
    assert.equal(fault.success, false);
    assert.equal(fault.ambiguous, true);
  });

  it('selects and removes an unstackable written book using its current-tick slot binding', () => {
    const inventory = new MinecraftInventory();
    const player = setupPlayer('book-owner', 'book-player');
    const book = new ItemStack('minecraft:written_book', 1);
    book.maxAmount = 1;
    book.nameTag = 'Owner Journal';
    book.__payload = { pages: ['Page one', 'Page two'], author: 'Player' };
    player.container.setItem(0, book);
    const selected = inventory.selectStack('book-owner', 0);
    assert.equal(selected.isStackableWith(selected), false);
    assert.equal(inventory.hasItem('book-owner', item => item.typeId === selected.typeId, 1), true);
    const result = inventory.removeItem('book-owner', item => item.typeId === selected.typeId, 1);
    assert.equal(result.success, true);
    assert.equal(player.container.getItem(0), undefined);
    assert.deepEqual(result.item.__payload, book.__payload);
  });

  it('preserves opaque custom payload and rejects nested container items without flattening', () => {
    const inv = new MinecraftInventory();
    const book = new ItemStack('minecraft:written_book', 1);
    book.__payload = { customNbt: 'secret_proof', pages: ['Page 1'] };
    const cloned = book.clone();
    assert.deepEqual(cloned.__payload, book.__payload);

    const shulker = new ItemStack('minecraft:shulker_box', 1);
    shulker._comps.set('inventory', { container: { size: 27 } });
    const check = inv.isSupportedItem(shulker);
    assert.equal(check.supported, false);
    assert.match(check.reason, /Nested containers/);
    for (const typeId of ['minecraft:shulker_box', 'minecraft:red_shulker_box', 'minecraft:bundle', 'minecraft:blue_bundle']) {
      const opaque = new ItemStack(typeId, 1);
      assert.equal(inv.isSupportedItem(opaque).supported, false, `${typeId} must be refused even without an inventory component`);
    }
  });
});

describe('BarrelEscrowPort Adapter', () => {
  const mockBank = {
    getState: () => ({ dimension: 'overworld', origin: { x: 10, y: 64, z: 10 } })
  };

  function setupVaultBlocks() {
    for (let b = 0; b < BarrelEscrowPort.TOTAL_BARRELS; b++) {
      const coords = {
        x: 10 + 1 + (b % 16) * 2,
        y: 64 - 3,
        z: 10 + 1 + Math.floor(b / 16) * 2
      };
      mockControl.setBlock('overworld', coords, new Block('minecraft:barrel', 27));
    }
  }

  it('persists mapping and retrieves item across adapter recreation', () => {
    setupVaultBlocks();
    const escrow1 = new BarrelEscrowPort(mockBank);
    const item = new ItemStack('minecraft:netherite_sword', 1);
    item.__payload = { uniqueUuid: 'uuid-123' };
    escrow1.deposit('trade_1', item);

    const escrow2 = new BarrelEscrowPort(mockBank);
    assert.equal(escrow2.has('trade_1'), true);
    const peeked = escrow2.peek('trade_1');
    assert.equal(peeked.typeId, 'minecraft:netherite_sword');
    assert.deepEqual(peeked.__payload, { uniqueUuid: 'uuid-123' });

    const out = escrow2.withdraw('trade_1');
    assert.equal(out.typeId, 'minecraft:netherite_sword');
    assert.equal(escrow2.has('trade_1'), false);
  });

  it('deposit strictly rejects overwriting existing slotKey even if peek is empty', () => {
    setupVaultBlocks();
    const escrow = new BarrelEscrowPort(mockBank);
    world.setDynamicProperty('bedrock_econ:escrow:trade_stale', JSON.stringify({
      slotIndex: 0, barrelIndex: 0, containerSlot: 0, typeId: 'minecraft:dirt', amount: 1
    }));
    world.setDynamicProperty('bedrock_econ:escrow_slot_0', 'trade_stale');

    assert.throws(
      () => escrow.deposit('trade_stale', new ItemStack('minecraft:dirt', 1)),
      /overwriting is strictly prohibited/
    );
  });

  it('peek and withdraw fail closed on corrupt metadata, out of bounds, or reverse binding mismatch', () => {
    setupVaultBlocks();
    const escrow = new BarrelEscrowPort(mockBank);
    world.setDynamicProperty('bedrock_econ:escrow:bad_json', '{not-json');
    assert.throws(() => escrow.peek('bad_json'), /Corrupt escrow slot metadata/);

    world.setDynamicProperty('bedrock_econ:escrow:bad_bounds', JSON.stringify({
      slotIndex: 2160, barrelIndex: 80, containerSlot: 0
    }));
    assert.throws(() => escrow.peek('bad_bounds'), /Corrupt escrow slot metadata/);

    world.setDynamicProperty('bedrock_econ:escrow:bad_reverse', JSON.stringify({
      slotIndex: 0, barrelIndex: 0, containerSlot: 0
    }));
    world.setDynamicProperty('bedrock_econ:escrow_slot_0', 'different_key');
    assert.throws(() => escrow.peek('bad_reverse'), /Escrow reverse slot binding mismatch/);
  });

  it('peek and withdraw fail closed on unloaded barrel block', () => {
    const escrow = new BarrelEscrowPort(mockBank);
    world.setDynamicProperty('bedrock_econ:escrow:unloaded', JSON.stringify({
      slotIndex: 0, barrelIndex: 0, containerSlot: 0
    }));
    world.setDynamicProperty('bedrock_econ:escrow_slot_0', 'unloaded');
    assert.throws(() => escrow.peek('unloaded'), /Escrow block unloaded/);
  });

  it('has proves physical item presence and rejects phantom approval', () => {
    setupVaultBlocks();
    const escrow = new BarrelEscrowPort(mockBank);
    world.setDynamicProperty('bedrock_econ:escrow:phantom', JSON.stringify({
      slotIndex: 0, barrelIndex: 0, containerSlot: 0
    }));
    world.setDynamicProperty('bedrock_econ:escrow_slot_0', 'phantom');
    assert.equal(escrow.has('phantom'), false);
  });

  it('getContainer rejects invalid containers or non-barrel blocks', () => {
    const coords = { x: 11, y: 61, z: 11 };
    mockControl.setBlock('overworld', coords, new Block('minecraft:chest', 27));
    const escrow = new BarrelEscrowPort(mockBank);
    world.setDynamicProperty('bedrock_econ:escrow:chest_target', JSON.stringify({
      slotIndex: 0, barrelIndex: 0, containerSlot: 0
    }));
    world.setDynamicProperty('bedrock_econ:escrow_slot_0', 'chest_target');
    assert.throws(() => escrow.peek('chest_target'), /not a barrel/);
  });

  it('withdraw clear throw preserves incident and avoids double physical item', () => {
    setupVaultBlocks();
    const escrow = new BarrelEscrowPort(mockBank);
    escrow.deposit('tx_clear_fail', new ItemStack('minecraft:gold_ingot', 5));
    const coords = { x: 11, y: 61, z: 11 };
    const block = world.getDimension('overworld').getBlock(coords);
    block.container.throwOnSet.set(0, 'Clear hardware fault');

    assert.throws(() => escrow.withdraw('tx_clear_fail'), /Clear hardware fault/);
    assert.equal(world.getDynamicProperty('bedrock_econ:escrow:tx_clear_fail') !== undefined, true);
  });
});

describe('WorldStoragePort Adapter', () => {
  it('handles multi-byte non-ASCII UTF-8 and enforces 30k byte boundary', () => {
    const storage = new WorldStoragePort();
    const emojiStr = '😀'.repeat(7400); // 7400 * 4 = 29600 bytes
    storage.saveShard('shard_utf8', emojiStr);
    assert.equal(storage.loadShard('shard_utf8'), emojiStr);

    const oversize = 'A'.repeat(30001);
    assert.throws(() => storage.saveShard('shard_big', oversize), /exceeds 30000 UTF-8 byte limit/);
  });

  it('listShardKeys and deleteShard maintain index integrity without cross-key reset', () => {
    const storage = new WorldStoragePort();
    storage.saveShard('alpha:1', 'v1');
    storage.saveShard('alpha:2', 'v2');
    storage.saveShard('beta:1', 'v3');

    const list = storage.listShardKeys('alpha:');
    assert.deepEqual(list.sort(), ['alpha:1', 'alpha:2']);

    storage.deleteShard('alpha:1');
    assert.equal(storage.loadShard('alpha:1'), null);
    assert.equal(storage.loadShard('alpha:2'), 'v2');
    assert.deepEqual(storage.listShardKeys('alpha:'), ['alpha:2']);
  });

  it('fails closed on corrupt shard index property', () => {
    const storage = new WorldStoragePort();
    world.setDynamicProperty('bedrock_econ:shard_index', '{corrupted_json');
    assert.throws(() => storage.loadShard('any_key'), /Corrupted shard index/);
  });
});
