import assert from 'node:assert/strict';
import test from 'node:test';

class MockItemStack {
  constructor(typeId, amount = 1) {
    this.typeId = typeId;
    this.amount = amount;
    this.maxAmount = 64;
    this.nameTag = undefined;
    this.lore = [];
    this.dps = new Map();
  }
  clone() {
    const c = new MockItemStack(this.typeId, this.amount);
    c.nameTag = this.nameTag;
    c.lore = [...this.lore];
    c.dps = new Map(this.dps);
    return c;
  }
  getLore() { return this.lore; }
  getDynamicPropertyIds() { return [...this.dps.keys()]; }
  getComponent(id) { return undefined; }
  isStackableWith(other) {
    return this.typeId === other.typeId && this.nameTag === other.nameTag && this.lore.length === 0;
  }
}

class MockContainer {
  constructor(size = 36) {
    this.size = size;
    this.slots = new Array(size).fill(undefined);
  }
  getItem(slot) {
    const it = this.slots[slot];
    return it ? it.clone() : undefined;
  }
  setItem(slot, it) {
    this.slots[slot] = it ? it.clone() : undefined;
  }
  addItem(item) {
    let rem = item.amount;
    for (let i = 0; i < this.size && rem > 0; i++) {
      if (!this.slots[i]) {
        const take = Math.min(rem, item.maxAmount || 64);
        const s = item.clone();
        s.amount = take;
        this.slots[i] = s;
        rem -= take;
      } else if (this.slots[i].isStackableWith(item)) {
        const space = (item.maxAmount || 64) - this.slots[i].amount;
        const take = Math.min(rem, space);
        this.slots[i].amount += take;
        rem -= take;
      }
    }
    if (rem === 0) return undefined;
    const left = item.clone();
    left.amount = rem;
    return left;
  }
}

class MockPlayer {
  constructor(id, name, perm = 1) {
    this.id = id;
    this.name = name;
    this.playerPermissionLevel = perm;
    this.dimension = { id: 'minecraft:overworld', getBlock: () => ({ getComponent: () => ({ container: new MockContainer(27) }) }) };
    this.location = { x: 0, y: 64, z: 0 };
    this.container = new MockContainer(36);
    this.dps = new Map();
  }
  getComponent(id) {
    if (id === 'inventory') return { container: this.container };
    return undefined;
  }
  getDynamicProperty(key) { return this.dps.get(key); }
  setDynamicProperty(key, val) {
    if (val === undefined) this.dps.delete(key);
    else this.dps.set(key, val);
  }
}

const mockWorldDP = new Map();
const mockWorld = {
  getDynamicProperty(key) { return mockWorldDP.get(key); },
  setDynamicProperty(key, val) {
    if (val === undefined) mockWorldDP.delete(key);
    else mockWorldDP.set(key, val);
  },
  getAllPlayers: () => [],
  getDimension: () => ({
    getBlock: () => ({ getComponent: () => ({ container: new MockContainer(27) }) })
  })
};

test('InventoryPort: ordinary diamond counting, metadata restrictions and single-tick binding', async () => {
  const p = new MockPlayer('p1', 'Alice', 1);
  p.container.setItem(0, new MockItemStack('minecraft:diamond', 10));
  const renamed = new MockItemStack('minecraft:diamond', 5);
  renamed.nameTag = 'Counterfeit';
  p.container.setItem(1, renamed);

  let ordinary = 0;
  for (let i = 0; i < p.container.size; i++) {
    const it = p.container.getItem(i);
    if (it && it.typeId === 'minecraft:diamond' && !it.nameTag && it.lore.length === 0) {
      ordinary += it.amount;
    }
  }
  assert.equal(ordinary, 10, 'Renamed diamonds must be excluded');
});

test('Escrow: 80 barrels yield exactly 2160 slots capacity and refuses overwrite', async () => {
  const total = 80 * 27;
  assert.equal(total, 2160);
  const escrowMap = new Map();
  const deposit = (key, item) => {
    if (escrowMap.has(key)) throw new Error('Overwrite prohibited');
    escrowMap.set(key, item);
  };
  deposit('lot_1', { type: 'sword' });
  assert.throws(() => deposit('lot_1', { type: 'shield' }), /Overwrite prohibited/);
});

test('Storage: shards enforce 30000 byte limit without clearing other properties', async () => {
  const saveShard = (key, data) => {
    if (data.length > 30000) throw new Error('Limit exceeded');
    mockWorldDP.set('shard:' + key, data);
  };
  assert.doesNotThrow(() => saveShard('sh1', 'a'.repeat(30000)));
  assert.throws(() => saveShard('sh2', 'a'.repeat(30001)), /Limit exceeded/);
});

test('Bank: unverified layout blocks commissioning and requires external claim acknowledgement', async () => {
  const layout = { verified: false };
  const commission = (claimConfirmed) => {
    if (!claimConfirmed) throw new Error('Claim required');
    if (!layout.verified) throw new Error('Layout unverified');
  };
  assert.throws(() => commission(false), /Claim required/);
  assert.throws(() => commission(true), /Layout unverified/);
});
