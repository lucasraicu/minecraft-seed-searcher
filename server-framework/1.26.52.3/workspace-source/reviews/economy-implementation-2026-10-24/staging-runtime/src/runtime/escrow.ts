import { world, ItemStack, Block, Dimension } from '@minecraft/server';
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

  private getBarrelCoords(origin: { x: number; y: number; z: number }, barrelIndex: number): { x: number; y: number; z: number } {
    const row = Math.floor(barrelIndex / 10);
    const col = barrelIndex % 10;
    return {
      x: origin.x + 2 + col * 3,
      y: origin.y - 3,
      z: origin.z + 2 + row * 4
    };
  }

  private getContainer(dimension: Dimension, coords: { x: number; y: number; z: number }) {
    const block = dimension.getBlock(coords);
    if (!block) throw new Error(`Escrow block unloaded at (${coords.x}, ${coords.y}, ${coords.z})`);
    const comp = block.getComponent('inventory') as any;
    if (!comp || !comp.container) {
      throw new Error(`Escrow block at (${coords.x}, ${coords.y}, ${coords.z}) is not a valid container`);
    }
    return comp.container;
  }

  private findNextFreeSlot(): number {
    for (let i = 0; i < BarrelEscrowPort.TOTAL_CAPACITY; i++) {
      const raw = world.getDynamicProperty(`bedrock_econ:escrow_slot_${i}`);
      if (!raw) return i;
    }
    throw new Error('Escrow vault full (all 2160 slots occupied)');
  }

  deposit(slotKey: string, item: ItemStack): void {
    if (this.has(slotKey)) {
      throw new Error(`Escrow slotKey ${slotKey} already exists; overwriting is strictly prohibited`);
    }
    const state = this.bank.getState();
    if (!state) throw new Error('Bank state not initialized; escrow deposit refused');
    const dimension = world.getDimension(state.dimension);
    const slotIndex = this.findNextFreeSlot();
    const barrelIndex = Math.floor(slotIndex / BarrelEscrowPort.SLOTS_PER_BARREL);
    const containerSlot = slotIndex % BarrelEscrowPort.SLOTS_PER_BARREL;
    const coords = this.getBarrelCoords(state.origin, barrelIndex);
    const container = this.getContainer(dimension, coords);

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
    } catch (err) {
      world.setDynamicProperty(`bedrock_econ:escrow:${slotKey}`, undefined);
      world.setDynamicProperty(`bedrock_econ:escrow_slot_${slotIndex}`, undefined);
      throw new Error(`Escrow deposit failed during container write: ${err}`);
    }
  }

  withdraw(slotKey: string): ItemStack {
    const rawMeta = world.getDynamicProperty(`bedrock_econ:escrow:${slotKey}`) as string | undefined;
    if (!rawMeta) throw new Error(`Escrow slot ${slotKey} not found`);
    const meta = JSON.parse(rawMeta) as EscrowSlotMeta;
    const state = this.bank.getState();
    if (!state) throw new Error('Bank state not initialized; escrow withdraw refused');
    const dimension = world.getDimension(state.dimension);
    const coords = this.getBarrelCoords(state.origin, meta.barrelIndex);
    const container = this.getContainer(dimension, coords);
    const item = container.getItem(meta.containerSlot);
    if (!item) {
      throw new Error(`Phantom stock detected: escrow slot ${slotKey} expected item but barrel slot was empty`);
    }
    const returned = item.clone();
    container.setItem(meta.containerSlot, undefined);
    world.setDynamicProperty(`bedrock_econ:escrow:${slotKey}`, undefined);
    world.setDynamicProperty(`bedrock_econ:escrow_slot_${meta.slotIndex}`, undefined);
    return returned;
  }

  peek(slotKey: string): ItemStack | undefined {
    const rawMeta = world.getDynamicProperty(`bedrock_econ:escrow:${slotKey}`) as string | undefined;
    if (!rawMeta) return undefined;
    const meta = JSON.parse(rawMeta) as EscrowSlotMeta;
    const state = this.bank.getState();
    if (!state) return undefined;
    try {
      const dimension = world.getDimension(state.dimension);
      const coords = this.getBarrelCoords(state.origin, meta.barrelIndex);
      const container = this.getContainer(dimension, coords);
      const item = container.getItem(meta.containerSlot);
      return item ? item.clone() : undefined;
    } catch {
      return undefined;
    }
  }

  has(slotKey: string): boolean {
    return world.getDynamicProperty(`bedrock_econ:escrow:${slotKey}`) !== undefined;
  }

  cloneItem(item: ItemStack): ItemStack {
    return item.clone();
  }
}
