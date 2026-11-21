export const PlayerPermissionLevel = {
  Visitor: 0,
  Member: 1,
  Operator: 2
} as const;

export class BlockPermutation {
  typeId: string;
  states: Record<string, any>;
  constructor(typeId: string, states: Record<string, any> = {}) {
    this.typeId = typeId;
    this.states = states;
  }
  static resolve(typeId: string, states: Record<string, any> = {}) {
    if (mockHost.invalidPermutations.has(typeId)) {
      throw new Error(`Invalid permutation: ${typeId}`);
    }
    return new BlockPermutation(typeId, states);
  }
}

export class MockBlock {
  dimension: any;
  location: { x: number; y: number; z: number };
  typeId: string;
  isAir: boolean;
  isLiquid: boolean;
  isSolid: boolean;
  permutation: BlockPermutation;
  container: { size: number; emptySlotsCount: number; getItem: () => any };
  signText: string = "";
  signWaxed: boolean = false;

  constructor(dim: any, loc: { x: number; y: number; z: number }, typeId = "minecraft:air") {
    this.dimension = dim;
    this.location = { ...loc };
    this.typeId = typeId;
    this.isAir = typeId === "minecraft:air";
    this.isLiquid = typeId.includes("water") || typeId.includes("lava");
    this.isSolid = !this.isAir && !this.isLiquid;
    this.permutation = new BlockPermutation(typeId);
    this.container = { size: 27, emptySlotsCount: 27, getItem: () => undefined };
  }

  setPermutation(perm: BlockPermutation) {
    mockHost.stats.setPermutationCalls++;
    this.permutation = perm;
    this.typeId = perm.typeId;
    this.isAir = perm.typeId === "minecraft:air";
    this.isLiquid = perm.typeId.includes("water") || perm.typeId.includes("lava");
    this.isSolid = !this.isAir && !this.isLiquid;
  }

  getComponent(id: string) {
    if (id === "minecraft:inventory") {
      if (this.typeId === "minecraft:barrel" || this.typeId.includes("shulker_box")) {
        return { container: this.container };
      }
      return undefined;
    }
    if (id === "minecraft:sign") {
      return {
        setText: (t: string) => { this.signText = t; },
        setWaxed: (w: boolean) => { this.signWaxed = w; },
        text: this.signText,
        waxed: this.signWaxed
      };
    }
    return undefined;
  }
}

export class MockEntity {
  typeId: string;
  location: { x: number; y: number; z: number };
  dimension: any;
  tags: Set<string>;
  nameTag: string = "";
  isValid: boolean = true;

  constructor(typeId: string, loc: { x: number; y: number; z: number }, dim: any) {
    this.typeId = typeId;
    this.location = { ...loc };
    this.dimension = dim;
    this.tags = new Set();
  }

  hasTag(t: string) { return this.tags.has(t); }
  addTag(t: string) { this.tags.add(t); }
  removeTag(t: string) { this.tags.delete(t); }
  teleport(loc: { x: number; y: number; z: number }) { this.location = { ...loc }; }
  remove() { this.isValid = false; }
}

class BeforeEventSignal<T> {
  listeners: ((e: T) => void)[] = [];
  subscribe(fn: (e: T) => void) {
    this.listeners.push(fn);
    return fn;
  }
  trigger(event: T) {
    for (const fn of this.listeners) fn(event);
    return event;
  }
}

class MockDimension {
  id: string;
  constructor(id: string) { this.id = id; }
  getBlock(pos: { x: number; y: number; z: number }) {
    return mockHost.blocks.get(`${this.id}:${pos.x},${pos.y},${pos.z}`);
  }
  getTopmostBlock(pos: { x: number; z: number }) {
    return this.getBlock({ x: pos.x, y: 64, z: pos.z }) || new MockBlock(this, { x: pos.x, y: 64, z: pos.z }, "minecraft:grass_block");
  }
  getEntities() {
    return mockHost.entities.filter(e => e.dimension.id === this.id && e.isValid);
  }
  spawnEntity(typeId: string, loc: { x: number; y: number; z: number }) {
    const ent = new MockEntity(typeId, loc, this);
    mockHost.entities.push(ent);
    return ent;
  }
}

export const mockHost = {
  dynamicProperties: new Map<string, any>(),
  blocks: new Map<string, MockBlock>(),
  entities: [] as MockEntity[],
  invalidPermutations: new Set<string>(),
  stats: { setPermutationCalls: 0, dynamicPropsSet: 0 },
  dimensions: new Map<string, MockDimension>(),

  getDimension(id: string) {
    let dim = this.dimensions.get(id);
    if (!dim) {
      dim = new MockDimension(id);
      this.dimensions.set(id, dim);
    }
    return dim;
  },

  setBlock(dimId: string, pos: { x: number; y: number; z: number }, typeId = "minecraft:air") {
    const dim = this.getDimension(dimId);
    const b = new MockBlock(dim, pos, typeId);
    this.blocks.set(`${dimId}:${pos.x},${pos.y},${pos.z}`, b);
    return b;
  },

  deleteBlock(dimId: string, pos: { x: number; y: number; z: number }) {
    this.blocks.delete(`${dimId}:${pos.x},${pos.y},${pos.z}`);
  },

  reset() {
    this.dynamicProperties.clear();
    this.blocks.clear();
    this.entities = [];
    this.invalidPermutations.clear();
    this.stats = { setPermutationCalls: 0, dynamicPropsSet: 0 };
    world.beforeEvents.playerBreakBlock.listeners = [];
    world.beforeEvents.explosion.listeners = [];
    world.beforeEvents.playerInteractWithBlock.listeners = [];
    world.beforeEvents.playerInteractWithEntity.listeners = [];
    world.beforeEvents.entityHurt.listeners = [];
  }
};

export const world = {
  getDynamicProperty(key: string) { return mockHost.dynamicProperties.get(key); },
  setDynamicProperty(key: string, val: any) {
    mockHost.stats.dynamicPropsSet++;
    if (val === undefined) mockHost.dynamicProperties.delete(key);
    else mockHost.dynamicProperties.set(key, val);
  },
  getDimension(id: string) { return mockHost.getDimension(id); },
  structureManager: {
    get: () => ({ size: { x: 33, y: 32, z: 37 } }),
    place: () => {}
  },
  beforeEvents: {
    playerBreakBlock: new BeforeEventSignal<any>(),
    explosion: new BeforeEventSignal<any>(),
    playerInteractWithBlock: new BeforeEventSignal<any>(),
    playerInteractWithEntity: new BeforeEventSignal<any>(),
    entityHurt: new BeforeEventSignal<any>()
  }
};

export const system = {
  _intervals: new Map<number, () => void>(),
  _nextId: 1,
  runInterval(fn: () => void) {
    const id = this._nextId++;
    this._intervals.set(id, fn);
    return id;
  },
  clearRun(id: number) { this._intervals.delete(id); },
  _tick() {
    for (const fn of this._intervals.values()) fn();
  }
};
