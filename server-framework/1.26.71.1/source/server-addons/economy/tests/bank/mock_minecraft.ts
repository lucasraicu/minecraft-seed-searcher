export class ItemStack {
  private properties = new Map<string, unknown>();
  constructor(public typeId: string, public amount = 1) {}
  getDynamicProperty(key: string): unknown { return this.properties.get(key); }
  setDynamicProperty(key: string, value: unknown): void { this.properties.set(key, value); }
}

export const PlayerPermissionLevel = {
  Visitor: 0,
  Member: 1,
  Operator: 2
} as const;

export enum SignSide { Back = 'Back', Front = 'Front' }

export class BlockPermutation {
  typeId: string;
  states: Record<string, any>;
  constructor(typeId: string, states: Record<string, any> = {}) {
    this.typeId = typeId;
    this.states = states;
  }
  getState(name: string) { return this.states[name]; }
  get type() { return {id: this.typeId}; }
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
  signBackText: string = "";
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

  setType(typeId: string) { this.setPermutation(BlockPermutation.resolve(typeId)); }

  getComponent(id: string) {
    if (id === "minecraft:inventory" || id === "inventory") {
      if (this.typeId === "minecraft:barrel" || this.typeId === "minecraft:chest" || this.typeId.includes("shulker_box")) {
        return { container: this.container };
      }
      return undefined;
    }
    if (id === "minecraft:sign") {
      return {
        getText: (side = SignSide.Front) => side === SignSide.Front ? this.signText : this.signBackText,
        setText: (t: string, side = SignSide.Front) => {
          if (side === SignSide.Front) this.signText = t;
          else this.signBackText = t;
        },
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
  teleport(loc: { x: number; y: number; z: number }, _opts?: any) { this.location = { ...loc }; }
  remove() { this.isValid = false; }
  getComponent(id: string) {
    if (id === 'inventory' || id === 'minecraft:inventory') {
      return { container: { size: 36, getItem: () => undefined } };
    }
    return undefined;
  }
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
    return mockHost.blocks.get(`${this.id}:${Math.floor(pos.x)},${Math.floor(pos.y)},${Math.floor(pos.z)}`);
  }
  getBlocks(volume: BlockVolume, filter: {includeTypes: string[]}) {
    const matches = [...mockHost.blocks.values()].filter(b => b.dimension.id === this.id && filter.includeTypes.includes(b.typeId) && b.location.x >= volume.min.x && b.location.x <= volume.max.x && b.location.y >= volume.min.y && b.location.y <= volume.max.y && b.location.z >= volume.min.z && b.location.z <= volume.max.z);
    return { getCapacity: () => matches.length };
  }
  getTopmostBlock(pos: { x: number; z: number }) {
    return this.getBlock({ x: pos.x, y: 64, z: pos.z }) || new MockBlock(this, { x: pos.x, y: 64, z: pos.z }, "minecraft:grass_block");
  }
  getEntities(filter?: { type?: string; tags?: string[] }) {
    return mockHost.entities.filter(e => {
      if (e.dimension.id !== this.id || !e.isValid) return false;
      if (filter?.type && e.typeId !== filter.type) return false;
      if (filter?.tags && !filter.tags.every(t => e.hasTag(t))) return false;
      return true;
    });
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
  players: [] as any[],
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
    this.players = [];
    system._intervals.clear();
    system._timeouts.clear();
    system.sentEvents = [];
    this.invalidPermutations.clear();
    this.stats = { setPermutationCalls: 0, dynamicPropsSet: 0 };
    world.beforeEvents.playerBreakBlock.listeners = [];
    world.beforeEvents.playerPlaceBlock.listeners = [];
    world.beforeEvents.explosion.listeners = [];
    world.beforeEvents.playerInteractWithBlock.listeners = [];
    world.beforeEvents.playerInteractWithEntity.listeners = [];
    world.beforeEvents.entityHurt.listeners = [];
    world.beforeEvents.itemUse.listeners = [];
    world.beforeEvents.itemUseOn.listeners = [];
  }
};

export const world = {
  getAllPlayers() { return mockHost.players; },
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
    playerPlaceBlock: new BeforeEventSignal<any>(),
    explosion: new BeforeEventSignal<any>(),
    playerInteractWithBlock: new BeforeEventSignal<any>(),
    playerInteractWithEntity: new BeforeEventSignal<any>(),
    entityHurt: new BeforeEventSignal<any>(),
    itemUse: new BeforeEventSignal<any>(),
    itemUseOn: new BeforeEventSignal<any>()
  }
};

export const system = {
  _intervals: new Map<number, () => void>(),
  _nextId: 1,
  _timeouts: new Map<number, () => void>(),
  sentEvents: [] as {id:string;message:string}[],
  afterEvents: { scriptEventReceive: new BeforeEventSignal<any>() },
  sendScriptEvent(id:string,message:string) { this.sentEvents.push({id,message}); },
  run(fn:()=>void) { return this.runTimeout(fn); },
  runTimeout(fn:()=>void,_ticks?:number) { const id=this._nextId++;this._timeouts.set(id,fn);return id; },
  _flushTimeouts() { const callbacks=[...this._timeouts.values()];this._timeouts.clear();for(const fn of callbacks)fn(); },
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

export const ScriptEventSource = {Server:'Server', Entity:'Entity', Block:'Block'} as const;
export class BlockVolume {
  constructor(public min:{x:number;y:number;z:number},public max:{x:number;y:number;z:number}) {}
}
