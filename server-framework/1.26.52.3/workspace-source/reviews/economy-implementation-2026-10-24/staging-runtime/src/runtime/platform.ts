import { world, system, Player, ItemStack } from '@minecraft/server';
import { EconomyEngine } from '../core/engine.js';
import { DEFAULT_ECONOMY_CONFIG } from '../core/types.js';
import { MinecraftInventory } from './inventory.js';
import { BarrelEscrowPort } from './escrow.js';
import { WorldStoragePort } from './storage.js';
import { BankRuntime, createBankRuntime } from './bank.js';

export interface EconomyPlatform {
  engine: EconomyEngine<ItemStack>;
  inventory: MinecraftInventory;
  account(player: Player): string;
  bank: BankRuntime;
  status(): string;
}

export function createPlatform(): EconomyPlatform {
  const storage = new WorldStoragePort();
  const inventory = new MinecraftInventory();
  const bank = createBankRuntime();
  const escrow = new BarrelEscrowPort(bank);
  const engine = new EconomyEngine(storage, inventory, escrow, DEFAULT_ECONOMY_CONFIG);

  if (typeof (engine as any).initialize === 'function') {
    (engine as any).initialize();
  }

  bank.setEngine(engine);
  bank.installProtection();

  function generateUUID(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function account(player: Player): string {
    const playerProp = player.getDynamicProperty('bedrock_econ:account_id') as string | undefined;
    const worldProp = world.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`) as string | undefined;

    if (playerProp && worldProp && playerProp !== worldProp) {
      throw new Error(`Identity conflict: player DP (${playerProp}) != world binding (${worldProp}) for player ${player.id}`);
    }

    let accountId = playerProp || worldProp;
    if (!accountId) {
      accountId = generateUUID();
      player.setDynamicProperty('bedrock_econ:account_id', accountId);
      world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`, accountId);
    } else {
      if (!playerProp) player.setDynamicProperty('bedrock_econ:account_id', accountId);
      if (!worldProp) world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`, accountId);
    }

    const accResult = engine.getAccount(accountId);
    if (!accResult.ok) {
      if (typeof (engine as any).registerAccount === 'function') {
        (engine as any).registerAccount(accountId, player.name);
      }
    } else if (accResult.value.displayName !== player.name) {
      accResult.value.displayName = player.name;
    }

    return accountId;
  }

  function status(): string {
    const diag = engine.getDiagnostics();
    const state = bank.getState();
    return JSON.stringify({
      healthy: diag.healthy,
      commissioned: state ? true : false,
      maintenance: bank.isMaintenance(),
      totalAccounts: diag.totalAccounts,
      totalCoins: diag.totalCoins,
      reserveDiamonds: diag.reserveDiamonds,
      activeStalls: diag.activeStalls,
      activeLots: diag.activeLots,
      tick: system.currentTick
    });
  }

  return { engine, inventory, account, bank, status };
}
