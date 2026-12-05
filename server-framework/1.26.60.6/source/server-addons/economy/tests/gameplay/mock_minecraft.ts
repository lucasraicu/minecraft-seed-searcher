/**
 * Central Bank & Player Economy — Test Doubles for Minecraft Script API
 * In-memory mock framework enabling fixture testing for forms, permissions, BA events, and concurrency.
 */

import { EconomyEngine } from "./.generated/core/engine.js";
import { DEFAULT_ECONOMY_CONFIG, type ItemPreview } from "./.generated/core/types.js";
import type {
  StoragePort,
  EscrowPort,
  InventoryPort,
  ItemDeliveryResult,
  ItemSupportCheck,
} from "./.generated/core/ports.js";
import type {
  EconomyPlatform,
  BankRuntime,
  BankState,
  PlacementPreview,
} from "./.generated/runtime/platform.js";

export enum ScriptEventSource { Server = "Server", Entity = "Entity", Block = "Block", NPCDialogue = "NPCDialogue" }
export const StructureSaveMode={Memory:'Memory',World:'World'} as const;
export const StructureRotation={None:'None',Rotate90:'Rotate90',Rotate180:'Rotate180',Rotate270:'Rotate270'} as const;
export class TextPrimitive{
 public visibleTo:any[]=[];public defaultVisibleToAll=false;public color:any;
 public removed=false;public useRotation=false;public rotation:any;public depthTest=false;public backfaceVisible=true;public textBackfaceVisible=true;public backgroundColorOverride:any;public scale=1;public lineGapHeight=0;
 constructor(public location:any,public text:string){}
 setText(text:string){this.text=text;}setLocation(location:any){this.location=location;}remove(){this.removed=true;}
}
export enum EquipmentSlot { Head = "Head", Chest = "Chest", Legs = "Legs", Feet = "Feet", Offhand = "Offhand", Mainhand = "Mainhand" }
export enum ItemLockMode { none = "none", inventory = "inventory", slot = "slot" }

export enum PlayerPermissionLevel {
  Visitor = 0,
  Member = 1,
  Operator = 2,
  Custom = 3,
}

export enum CommandPermissionLevel {
  Any = 0,
  GameDirectors = 1,
  Admin = 2,
  Host = 3,
  Owner = 4,
}

export enum CustomCommandParamType {
  BlockType = "BlockType",
  Boolean = "Boolean",
  EntitySelector = "EntitySelector",
  EntityType = "EntityType",
  Enum = "Enum",
  String = "String",
  Float = "Float",
  Integer = "Integer",
  ItemType = "ItemType",
  Location = "Location",
  PlayerSelector = "PlayerSelector",
}

export enum CustomCommandSource {
  Block = "Block",
  Entity = "Entity",
  NPCDialogue = "NPCDialogue",
  Server = "Server",
}

export enum CustomCommandStatus {
  Success = 0,
  Failure = 1,
}

export interface CustomCommandParameter {
  name: string;
  type: CustomCommandParamType;
}

export interface CustomCommand {
  name: string;
  description: string;
  permissionLevel: CommandPermissionLevel;
  cheatsRequired?: boolean;
  mandatoryParameters?: CustomCommandParameter[];
  optionalParameters?: CustomCommandParameter[];
}

export interface CustomCommandOrigin {
  readonly sourceType: CustomCommandSource;
  readonly initiator?: any;
  readonly sourceBlock?: any;
  readonly sourceEntity?: any;
}

export interface CustomCommandResult {
  message?: string;
  status: CustomCommandStatus;
}

export class ItemStack {
  public lockMode = "none";
  public keepOnDeath = false;
  public maxAmount = 64;
  public nameTag?: string;
  public isStackableWith(other:ItemStack):boolean {return this.typeId===other.typeId&&this.nameTag===other.nameTag&&this.maxAmount>1;}
  public getComponent(_id:string):undefined {return undefined;}
  constructor(public typeId: string, public amount: number = 1) {}
}

export const ItemTypes = {getAll:()=>[{id:'minecraft:carrot'},{id:'minecraft:potato'}]};

// Shared gameplay tests must not silently qualify native Crown item capabilities.
// The dedicated Crown runner owns faithful native-shaped item construction tests.
export const EnchantmentTypes = { get: (_id: string) => undefined };
export const Potions = {
  resolve: () => { throw new Error('Native potion preparation unavailable in shared gameplay mock'); },
  getEffectType: () => undefined,
};

export enum ItemLockMode { inventory = "inventory", none = "none", slot = "slot" }
export enum EquipmentSlot { Offhand = "Offhand" }

export enum FormCancelationReason { UserBusy = "UserBusy", UserClosed = "UserClosed" }

export class ActionFormData {
  public titleText?: string;
  public bodyText?: string;
  public buttons: { text: string; icon?: string }[] = [];
  public title(t: any) { this.titleText = t; return this; }
  public body(b: any) { this.bodyText = b; return this; }
  public button(text: any, icon?: string) { this.buttons.push({ text, icon }); return this; }
  public show(player: any): Promise<any> { return Promise.resolve({ canceled: true }); }
}

export class MessageFormData {
  public titleText?: string;
  public bodyText?: string;
  public btn1?: string;
  public btn2?: string;
  public title(t: any) { this.titleText = t; return this; }
  public body(b: any) { this.bodyText = b; return this; }
  public button1(b: any) { this.btn1 = b; return this; }
  public button2(b: any) { this.btn2 = b; return this; }
  public show(player: any): Promise<any> { return Promise.resolve({ selection: 1 }); }
}

export class ModalFormData {
  public titleText?: string;
  public controls: any[] = [];
  public title(t: any) { this.titleText = t; return this; }
  public textField(label: any, placeholder: any, options?: any) {
    this.controls.push({ type: "textField", label, placeholder, options });
    return this;
  }
  public slider(label: any, min: number, max: number, options?: any) {
    this.controls.push({ type: "slider", label, min, max, options });
    return this;
  }
  public toggle(label: any, options?: any) {
    this.controls.push({ type: "toggle", label, options });
    return this;
  }
  public dropdown(label: any, items: any[], options?: any) {
    this.controls.push({ type: "dropdown", label, items, options });
    return this;
  }
  public submitButton(t: any) { return this; }
  public show(player: any): Promise<any> { return Promise.resolve({ canceled: true }); }
}

class EventSignal {
  public listeners: Function[] = [];
  public subscribe(fn: Function) {
    this.listeners.push(fn);
    return fn;
  }
  public unsubscribe(fn: Function) {
    this.listeners = this.listeners.filter((l) => l !== fn);
  }
}

const worldProperties=new Map<string,unknown>();
export const world = {
  gameRules:{keepInventory:true},
  getDynamicProperty:(key:string)=>worldProperties.get(key),
  setDynamicProperty:(key:string,value:unknown)=>{if(value===undefined)worldProperties.delete(key);else worldProperties.set(key,value);},
  getDynamicPropertyIds:()=>[...worldProperties.keys()],
  beforeEvents: {
    playerPlaceBlock: new EventSignal(),
    playerBreakBlock: new EventSignal(),
    playerInteractWithBlock: new EventSignal(),
    playerInteractWithEntity: new EventSignal(),
    itemUse: new EventSignal(),
    chatSend: new EventSignal(),
  },
  afterEvents: {
    gameRuleChange: new EventSignal(),
    playerSpawn: new EventSignal(),
    playerInventoryItemChange: new EventSignal(),
    playerInventoryItemChange: new EventSignal(),
  },
  sendMessage: (msg: string) => {},
  getAllPlayers: () => [] as any[],
};

export const system = {
  currentTick: 0,
  beforeEvents: {
    startup: new EventSignal(),
  },
  afterEvents: {
    scriptEventReceive: new EventSignal(),
  },
  run: (fn: Function) => { fn(); },
  runInterval: (fn: Function, ticks: number) => 0,
  runTimeout: (fn: Function, ticks: number) => { if(ticks === 1) queueMicrotask(() => fn()); return 0; },
  clearRun: (_id:number) => {},
  sendScriptEvent: (id: string, message: string) => {},
};

export interface MockItemStack {
  typeId: string;
  amount: number;
  nameTag?: string;
  damage?: number;
  maxDamage?: number;
  enchantmentsSummary?: string[];
  lore?: string[];
}

export class MockPlayer {
  getEffects():Array<{typeId:string;amplifier:number;duration:number}>{return [];}
  public id: string;
  public name: string;
  public isValid = true;
  public dimension: { id: string };
  public location: { x: number; y: number; z: number };
  public playerPermissionLevel: PlayerPermissionLevel;
  public typeId = "minecraft:player";
  public inventoryItems: (MockItemStack | undefined)[] = new Array(36).fill(undefined);
  public messagesSent: string[] = [];
  public cursorItem?: ItemStack;
  private readonly properties = new Map<string, unknown>();

  public getDynamicProperty(key: string): unknown { return this.properties.get(key); }
  public setDynamicProperty(key: string, value?: unknown): void {
    if (value === undefined) this.properties.delete(key);
    else this.properties.set(key, value);
  }

  constructor(id: string, name: string, isOp = false) {
    this.id = id;
    this.name = name;
    this.dimension = { id: "minecraft:overworld" };
    this.location = { x: 0, y: 64, z: 0 };
    this.playerPermissionLevel = isOp
      ? PlayerPermissionLevel.Operator
      : PlayerPermissionLevel.Member;
  }

  public sendMessage(msg: string): void {
    this.messagesSent.push(msg);
  }

  public getComponent(comp: string): { container: MockContainer } | { item?: ItemStack } | undefined {
    if (comp === "minecraft:inventory") {
      return { container: new MockContainer(this) };
    }
    if (comp === "minecraft:cursor_inventory") return { item: this.cursorItem };
    return undefined;
  }
}

export class MockContainer {
  constructor(private readonly player: MockPlayer) {}

  public get size(): number {
    return this.player.inventoryItems.length;
  }

  public getItem(slot: number): MockItemStack | undefined {
    return this.player.inventoryItems[slot];
  }

  public setItem(slot: number, item?: MockItemStack): void {
    this.player.inventoryItems[slot] = item;
  }

  public addItem(item: MockItemStack): MockItemStack | undefined {
    for (let i = 0; i < this.size; i++) {
      if (!this.player.inventoryItems[i]) {
        this.player.inventoryItems[i] = { ...item };
        return undefined;
      }
    }
    return item; // overflow
  }
}

export class MockStoragePort implements StoragePort {
  public shards = new Map<string, string>();

  public loadShard(key: string): string | null {
    return this.shards.get(key) ?? null;
  }
  public saveShard(key: string, data: string): void {
    this.shards.set(key, data);
  }
  public deleteShard(key: string): void {
    this.shards.delete(key);
  }
  public listShardKeys(prefix = ""): string[] {
    return Array.from(this.shards.keys()).filter((k) => k.startsWith(prefix));
  }
}

export class MockEscrowPort implements EscrowPort<MockItemStack> {
  public storage = new Map<string, MockItemStack>();
  public domains = new Map<string, string>();

  public reserve(key: string, stallId: string): void {
    if (this.domains.has(key) || this.storage.has(key)) throw new Error("Duplicate reservation");
    this.domains.set(key, stallId);
  }
  public release(key: string): void {
    if (this.storage.has(key)) throw new Error("Cannot release occupied storage");
    this.domains.delete(key);
  }
  public isStallEmpty(stallId: string): boolean {
    return !Array.from(this.domains.values()).includes(stallId);
  }

  public deposit(slotKey: string, item: MockItemStack): void {
    this.storage.set(slotKey, { ...item });
  }
  public withdraw(slotKey: string): MockItemStack {
    const item = this.storage.get(slotKey);
    if (!item) throw new Error(`Escrow slot '${slotKey}' is empty`);
    this.storage.delete(slotKey);
    return item;
  }
  public peek(slotKey: string): MockItemStack | undefined {
    const it = this.storage.get(slotKey);
    return it ? { ...it } : undefined;
  }
  public has(slotKey: string): boolean {
    return this.storage.has(slotKey);
  }
  public cloneItem(item: MockItemStack): MockItemStack {
    return { ...item };
  }
}

export class MockInventoryPort {
  public players = new Map<string, MockPlayer>();

  public registerPlayer(player: MockPlayer): void {
    this.players.set(player.id, player);
    this.players.set(`acc_${player.id}`, player);
  }

  public getPlayer(holderId: string): MockPlayer | undefined {
    return this.players.get(holderId) || this.players.get(holderId.replace(/^acc_/, ""));
  }

  public selectStack(holderId: string, slot: number): MockItemStack {
    const player = this.getPlayer(holderId);
    if (!player) throw new Error("Player not found");
    const it = player.inventoryItems[slot];
    if (!it) throw new Error("Slot empty");
    return { ...it };
  }

  public isSupportedItem(item: MockItemStack): ItemSupportCheck {
    return { supported: true };
  }

  public createPreview(item: MockItemStack): ItemPreview {
    return {
      typeId: item.typeId,
      nameTag: item.nameTag,
      amount: item.amount,
      damage: item.damage,
      maxDamage: item.maxDamage,
      enchantmentsSummary: item.enchantmentsSummary,
      lore: item.lore,
    };
  }

  public getAvailableCapacity(holderId: string, itemTemplate: MockItemStack, requestedCount: number): number {
    return 64;
  }

  public getDiamondCapacity(holderId: string): number {
    const p = this.getPlayer(holderId);
    if (!p) return 0;
    let free = 0;
    for (const it of p.inventoryItems) {
      if (!it) free += 64;
      else if (it.typeId === "minecraft:diamond") free += Math.max(0, 64 - it.amount);
    }
    return free;
  }

  public countDiamonds(holderId: string): number {
    const p = this.getPlayer(holderId);
    if (!p) return 0;
    let count = 0;
    for (const it of p.inventoryItems) {
      if (it && it.typeId === "minecraft:diamond") count += it.amount;
    }
    return count;
  }

  public removeDiamonds(holderId: string, count: number): { success: boolean; removedCount: number } {
    const p = this.getPlayer(holderId);
    if (!p) return { success: false, removedCount: 0 };
    let needed = count;
    for (let i = 0; i < p.inventoryItems.length && needed > 0; i++) {
      const it = p.inventoryItems[i];
      if (it && it.typeId === "minecraft:diamond") {
        if (it.amount <= needed) {
          needed -= it.amount;
          p.inventoryItems[i] = undefined;
        } else {
          it.amount -= needed;
          needed = 0;
        }
      }
    }
    return { success: needed === 0, removedCount: count - needed };
  }

  public addDiamonds(holderId: string, count: number): { success: boolean; addedCount: number } {
    const p = this.getPlayer(holderId);
    if (!p) return { success: false, addedCount: 0 };
    let toAdd = count;
    for (let i = 0; i < p.inventoryItems.length && toAdd > 0; i++) {
      const it = p.inventoryItems[i];
      if (!it) {
        const amt = Math.min(64, toAdd);
        p.inventoryItems[i] = { typeId: "minecraft:diamond", amount: amt };
        toAdd -= amt;
      } else if (it.typeId === "minecraft:diamond" && it.amount < 64) {
        const canFit = 64 - it.amount;
        const amt = Math.min(canFit, toAdd);
        it.amount += amt;
        toAdd -= amt;
      }
    }
    return { success: toAdd === 0, addedCount: count - toAdd };
  }

  public hasItem(holderId: string, itemMatcher: (item: MockItemStack) => boolean, count: number): boolean {
    const p = this.getPlayer(holderId);
    if (!p) return false;
    let found = 0;
    for (const it of p.inventoryItems) {
      if (it && itemMatcher(it)) found += it.amount;
    }
    return found >= count;
  }

  public removeItem(
    holderId: string,
    matcherOrSlot: number | ((item: MockItemStack) => boolean),
    count: number
  ): { success: boolean; item?: MockItemStack; errorReason?: string } {
    const p = this.getPlayer(holderId);
    if (!p) return { success: false, errorReason: "Player not found" };

    let targetIndex = -1;
    if (typeof matcherOrSlot === "number") {
      targetIndex = matcherOrSlot;
    } else {
      targetIndex = p.inventoryItems.findIndex((it) => it && matcherOrSlot(it));
    }

    if (targetIndex < 0 || targetIndex >= p.inventoryItems.length) {
      return { success: false, errorReason: "Item not found in inventory" };
    }

    const it = p.inventoryItems[targetIndex];
    if (!it || it.amount < count) {
      return { success: false, errorReason: "Insufficient slot quantity" };
    }

    it.amount -= count;
    const returned = { ...it, amount: count };
    if (it.amount === 0) p.inventoryItems[targetIndex] = undefined;
    return { success: true, item: returned };
  }

  public addItem(holderId: string, item: MockItemStack): ItemDeliveryResult<MockItemStack> {
    const p = this.getPlayer(holderId);
    if (!p) return { success: false, overflowCount: item.amount, errorReason: "Player not found" };

    for (let i = 0; i < p.inventoryItems.length; i++) {
      if (!p.inventoryItems[i]) {
        p.inventoryItems[i] = { ...item };
        return { success: true, overflowCount: 0, deliveredCount: item.amount };
      }
    }
    return { success: false, overflowCount: item.amount, remainderItem: item, errorReason: "Inventory full" };
  }
}

export class MockBankRuntime implements BankRuntime {
  public maintenance = false;
  public commissioned = true;
  public state: BankState = {
    cx: 0,
    cz: 0,
    origin: { x: -16, y: 64, z: -18 },
    dimension: "minecraft:overworld",
    bounds: { min: { x: -16, y: 64, z: -18 }, max: { x: 16, y: 95, z: 18 } },
  };
  public stalls = new Map<string, { id: string; location: { dimension: string; x: number; y: number; z: number } }>();
  public terminals = new Set<string>();
  public tellerEntityId = "teller_entity_01";
  public displaysRefreshed = 0;

  public getState(): BankState | undefined {
    return this.commissioned ? this.state : undefined;
  }
  public isMaintenance(): boolean {
    return this.maintenance;
  }
  public setMaintenance(player: any, enabled: boolean): void {
    if (player.playerPermissionLevel !== PlayerPermissionLevel.Operator) {
      throw new Error("Operator check failed");
    }
    this.maintenance = enabled;
  }
  public canUseTeller(player: any): boolean { return this.canMutate(player); }
  public canMutate(player: any): boolean {
    return this.commissioned && !this.maintenance && player.isValid;
  }
  public stallAt(block: any): { id: string; location: { dimension: string; x: number; y: number; z: number } } | undefined {
    const key = `${block.location.x},${block.location.y},${block.location.z}`;
    return this.stalls.get(key);
  }
  public isTerminal(block: any): boolean {
    const key = `${block.location.x},${block.location.y},${block.location.z}`;
    return this.terminals.has(key);
  }
  public isTeller(entity: any): boolean {
    return entity.id === this.tellerEntityId;
  }
  public cardAllowed(player: any): boolean {
    return (
      player.dimension.id === "minecraft:overworld" &&
      Math.abs(player.location.x - this.state.cx) <= 1024 &&
      Math.abs(player.location.z - this.state.cz) <= 1024
    );
  }
  public previewPlacement(player: any, cx: number, cz: number): PlacementPreview {
    return {
      cx,
      cz,
      groundY: 64,
      origin: { x: cx - 16, y: 64, z: cz - 18 },
      summary: `Centroid: (${cx}, ${cz})`,
      token: "preview_token_123",
    };
  }
  public place(player: any, preview: PlacementPreview): void {
    this.state = {
      cx: preview.cx,
      cz: preview.cz,
      origin: preview.origin,
      dimension: "minecraft:overworld",
      bounds: {
        min: preview.origin,
        max: { x: preview.origin.x + 32, y: preview.origin.y + 31, z: preview.origin.z + 36 },
      },
    };
  }
  public register(player: any, cx: number, groundY: number, cz: number): void {
    this.state = {
      cx,
      cz,
      origin: { x: cx - 16, y: groundY, z: cz - 18 },
      dimension: "minecraft:overworld",
      bounds: {
        min: { x: cx - 16, y: groundY, z: cz - 18 },
        max: { x: cx + 16, y: groundY + 31, z: cz + 18 },
      },
    };
  }
  public commission(player: any, claimConfirmed: boolean): void {
    if (!claimConfirmed) throw new Error("Claim must be confirmed");
    this.commissioned = true;
  }
  public refreshDisplays(): void {
    this.displaysRefreshed++;
  }
}

export function createMockPlatform(): {
  platform: EconomyPlatform;
  engine: EconomyEngine<MockItemStack>;
  inventory: MockInventoryPort;
  bank: MockBankRuntime;
} {
  const storage = new MockStoragePort();
  const escrow = new MockEscrowPort();
  const inventory = new MockInventoryPort();
  const engine = new EconomyEngine<MockItemStack>(
    storage,
    escrow,
    inventory as unknown as InventoryPort<MockItemStack>,
    DEFAULT_ECONOMY_CONFIG
  );

  engine.initialize();

  const bank = new MockBankRuntime();

  const platform: EconomyPlatform = {
    engine: engine as any,
    inventory: inventory as any,
    account: (player) => `acc_${player.id}`,
    bank,
    status: () => (bank.commissioned ? "Active" : "Uncommissioned"),
  };

  return { platform, engine, inventory, bank };
}
export class BlockPermutation {
  readonly type: {id:string};
  constructor(typeId:string,private readonly states:Record<string,string|number|boolean>={}) {this.type={id:typeId};}
  static resolve(typeId:string,states:Record<string,string|number|boolean>={}) {return new BlockPermutation(typeId,states);}
  getState(name:string):string|number|boolean|undefined {return this.states[name];}
}

/** Volume used by Dimension.getBlocks; the test dimension decides what it contains. */
export class BlockVolume { constructor(public from: any, public to: any) {} }
export enum SignSide { Back = 'Back', Front = 'Front' }
