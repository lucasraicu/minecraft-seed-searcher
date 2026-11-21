import { world, ItemStack, Dimension, Container } from '@minecraft/server';
import { EscrowPort } from '../core/ports.js';
import { BankRuntime } from './bank.js';

interface EscrowSlotMeta {
  slotIndex: number;
  barrelIndex: number;
  containerSlot: number;
  typeId: string;
  amount: number;
}

export class BarrelEscrowPort implements EscrowPort<ItemStack> {
  public static readonly TOTAL_BARRELS = 80;
  public static readonly SLOTS_PER_BARREL = 27;
  public static readonly TOTAL_CAPACITY = 2160;

  constructor(private bank: BankRuntime) {}
  reserve(_key: string, _stallId: string): void { throw new Error('Legacy vault requires migration before listing'); }
  release(_key: string): void { throw new Error('Legacy vault requires migration'); }
  isStallEmpty(_stallId: string): boolean { throw new Error('Legacy vault requires migration'); }


  private getBarrelCoords(origin: { x: number; y: number; z: number }, barrelIndex: number): { x: number; y: number; z: number } {
    return {
      x: origin.x + 1 + (barrelIndex % 16) * 2,
      y: origin.y - 3,
      z: origin.z + 1 + Math.floor(barrelIndex / 16) * 2
    };
  }

  private getContainer(dimension: Dimension, coords: { x: number; y: number; z: number }): Container {
    const block = dimension.getBlock(coords);
    if (!block) throw new Error(`Escrow block unloaded at (${coords.x}, ${coords.y}, ${coords.z})`);
    if (block.typeId !== 'minecraft:barrel') {
      throw new Error(`Escrow block at (${coords.x}, ${coords.y}, ${coords.z}) is not a barrel: ${block.typeId}`);
    }
    const comp = block.getComponent('inventory') as unknown as { container?: Container } | undefined;
    if (!comp || !comp.container || comp.container.size !== BarrelEscrowPort.SLOTS_PER_BARREL) {
      throw new Error(`Escrow block at (${coords.x}, ${coords.y}, ${coords.z}) is not a valid 27-slot container`);
    }
    return comp.container;
  }

  private findNextFreeSlot(dimension: Dimension, origin: { x: number; y: number; z: number }): {
    slotIndex: number;
    barrelIndex: number;
    containerSlot: number;
    container: Container;
  } {
    for (let i = 0; i < BarrelEscrowPort.TOTAL_CAPACITY; i++) {
      const rawKey = world.getDynamicProperty(`bedrock_econ:escrow_slot_${i}`);
      if (rawKey !== undefined) continue;
      const incident = world.getDynamicProperty(`bedrock_econ:escrow_incident_${i}`);
      if (incident !== undefined) continue;
      const barrelIndex = Math.floor(i / BarrelEscrowPort.SLOTS_PER_BARREL);
      const containerSlot = i % BarrelEscrowPort.SLOTS_PER_BARREL;
      const coords = this.getBarrelCoords(origin, barrelIndex);
      const container = this.getContainer(dimension, coords);
      const existing = container.getItem(containerSlot);
      if (existing !== undefined) continue;
      return { slotIndex: i, barrelIndex, containerSlot, container };
    }
    throw new Error('Escrow vault full (all 2160 slots occupied or reserved)');
  }

  deposit(slotKey: string, item: ItemStack): void {
    if (world.getDynamicProperty(`bedrock_econ:escrow:${slotKey}`) !== undefined) {
      throw new Error(`Escrow slotKey ${slotKey} already exists; overwriting is strictly prohibited`);
    }
    const state = this.bank.getState();
    if (!state) throw new Error('Bank state not initialized; escrow deposit refused');
    const dimension = world.getDimension(state.dimension);
    const { slotIndex, barrelIndex, containerSlot, container } = this.findNextFreeSlot(dimension, state.origin);

    const meta: EscrowSlotMeta = {
      slotIndex,
      barrelIndex,
      containerSlot,
      typeId: item.typeId,
      amount: item.amount
    };

    world.setDynamicProperty(`bedrock_econ:escrow:${slotKey}`, JSON.stringify(meta));
    world.setDynamicProperty(`bedrock_econ:escrow_slot_${slotIndex}`, slotKey);

    try {
      container.setItem(containerSlot, item.clone());
      const verified = container.getItem(containerSlot);
      if (!verified || verified.typeId !== item.typeId || verified.amount !== item.amount) {
        throw new Error(`Item write verification failed at barrel ${barrelIndex} slot ${containerSlot}`);
      }
    } catch (err) {
      world.setDynamicProperty(`bedrock_econ:escrow_incident_${slotIndex}`, `DEPOSIT_ERROR:${Date.now()}:${err}`);
      throw new Error(`Escrow deposit failed during container write: ${err}`);
    }
  }

  private parseSlotMeta(slotKey: string, rawMeta: string): EscrowSlotMeta {
    let meta: EscrowSlotMeta;
    try {
      meta = JSON.parse(rawMeta) as EscrowSlotMeta;
    } catch (err) {
      throw new Error(`Corrupt escrow slot metadata for ${slotKey}, failing closed: ${err}`);
    }
    if (
      typeof meta !== 'object' ||
      meta === null ||
      !Number.isInteger(meta.slotIndex) ||
      !Number.isInteger(meta.barrelIndex) ||
      !Number.isInteger(meta.containerSlot) ||
      meta.slotIndex < 0 ||
      meta.slotIndex >= BarrelEscrowPort.TOTAL_CAPACITY ||
      meta.barrelIndex !== Math.floor(meta.slotIndex / BarrelEscrowPort.SLOTS_PER_BARREL) ||
      meta.containerSlot !== (meta.slotIndex % BarrelEscrowPort.SLOTS_PER_BARREL)
    ) {
      throw new Error(`Corrupt escrow slot metadata structure for ${slotKey}`);
    }
    const reverseKey = world.getDynamicProperty(`bedrock_econ:escrow_slot_${meta.slotIndex}`);
    if (reverseKey !== slotKey) {
      throw new Error(`Escrow reverse slot binding mismatch for ${slotKey} at slot ${meta.slotIndex}`);
    }
    return meta;
  }

  withdraw(slotKey: string): ItemStack {
    const rawMeta = world.getDynamicProperty(`bedrock_econ:escrow:${slotKey}`);
    if (typeof rawMeta !== 'string' || !rawMeta) {
      throw new Error(`Escrow slot ${slotKey} not found`);
    }
    const meta = this.parseSlotMeta(slotKey, rawMeta);
    const state = this.bank.getState();
    if (!state) throw new Error('Bank state not initialized; escrow withdraw refused');
    const dimension = world.getDimension(state.dimension);
    const coords = this.getBarrelCoords(state.origin, meta.barrelIndex);
    const container = this.getContainer(dimension, coords);

    const item = container.getItem(meta.containerSlot);
    if (!item) {
      world.setDynamicProperty(`bedrock_econ:escrow_incident_${meta.slotIndex}`, `PHANTOM_STOCK:${Date.now()}`);
      throw new Error(`Phantom stock detected: escrow slot ${slotKey} expected item but barrel slot was empty`);
    }

    const returned = item.clone();
    container.setItem(meta.containerSlot, undefined);
    const afterClear = container.getItem(meta.containerSlot);
    if (afterClear !== undefined) {
      world.setDynamicProperty(`bedrock_econ:escrow_incident_${meta.slotIndex}`, `CLEAR_FAILED:${Date.now()}`);
      throw new Error(`Failed to clear escrow container slot ${meta.containerSlot} during withdraw for ${slotKey}`);
    }

    world.setDynamicProperty(`bedrock_econ:escrow:${slotKey}`, undefined);
    world.setDynamicProperty(`bedrock_econ:escrow_slot_${meta.slotIndex}`, undefined);
    return returned;
  }

  peek(slotKey: string): ItemStack | undefined {
    const rawMeta = world.getDynamicProperty(`bedrock_econ:escrow:${slotKey}`);
    if (rawMeta === undefined || rawMeta === null) return undefined;
    if (typeof rawMeta !== 'string' || !rawMeta) {
      throw new Error(`Corrupt escrow slot metadata for ${slotKey}`);
    }
    const meta = this.parseSlotMeta(slotKey, rawMeta);
    const state = this.bank.getState();
    if (!state) throw new Error('Bank state not initialized; escrow peek refused');
    const dimension = world.getDimension(state.dimension);
    const coords = this.getBarrelCoords(state.origin, meta.barrelIndex);
    const container = this.getContainer(dimension, coords);
    const item = container.getItem(meta.containerSlot);
    return item ? item.clone() : undefined;
  }

  has(slotKey: string): boolean {
    return this.peek(slotKey) !== undefined;
  }

  cloneItem(item: ItemStack): ItemStack {
    return item.clone();
  }
}
