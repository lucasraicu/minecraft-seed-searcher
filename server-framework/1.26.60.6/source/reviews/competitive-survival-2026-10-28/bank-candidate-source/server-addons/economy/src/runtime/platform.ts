import {isNativeAuctionDeliveryQualified} from './auction_qualification.js';
import {AutomaticRestock} from '../core/restock_engine.js';
import {NativeRestockCustody} from './restock_custody.js';
import { world, system, Player, ItemStack } from '@minecraft/server';
import { EconomyEngine } from '../core/engine.js';
import { FinancialGateway } from '../core/financial_gateway.js';
import { PlayerServices } from '../core/player_services.js';
import { SpecialRequests } from '../core/special_requests_engine.js';
import { NativeRequestCustody } from './request_custody.js';
import { NativeColumnWitness } from './player_columns.js';
import { DEFAULT_ECONOMY_CONFIG } from '../core/types.js';
import { MinecraftInventory } from './inventory.js';
import { BankChestEscrow } from './bank_storage.js';
import { BANK_LAYOUT } from './layout.js';
import { WorldStoragePort } from './storage.js';
import { BankRuntime, createBankRuntime } from './bank.js';
export { MinecraftInventory } from './inventory.js';

export interface EconomyPlatform {
  engine: EconomyEngine<ItemStack>;
  inventory: MinecraftInventory;
  services?: PlayerServices;
  requests?: SpecialRequests;
  restock?: AutomaticRestock<ItemStack>;
  wealthContributionAdapter?: {getOwnFundedRequestHolds(accountId:string,platform:EconomyPlatform):number};
  account(player: Player): string;
  bank: BankRuntime;
  status(): string;
  isNativeAuctionDeliveryQualified?(day:number):boolean;
  marketStorageStatus?(accountId:string):'READY'|'FULL'|'UNAVAILABLE';
  canRelinkStorefront?(stallId:string):boolean;
}

export function createPlatform(): EconomyPlatform {
  const storage = new WorldStoragePort();
  const bank = createBankRuntime();
  const escrow = new BankChestEscrow(storage, () => bank.getState(), BANK_LAYOUT.storagePairs);
  const inventory = new MinecraftInventory();
  // Development integration approved at the measured 53.3 ms method.
  // This source selection does not deploy or certify a generated/live pack.
  const engine = new EconomyEngine(storage, escrow, inventory, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' });

  const initResult = engine.initialize();
  if (!initResult.ok) {
    throw new Error(`EconomyEngine failed to initialize: ${initResult.error.message}`);
  }

  const services = new PlayerServices(new FinancialGateway(engine), new NativeColumnWitness());
  const restock=new AutomaticRestock(services.gateway,new NativeRestockCustody(escrow,inventory));
  const requests: SpecialRequests = new SpecialRequests(services.gateway, services, new NativeRequestCustody(services, () => requests.all()));
  const wealthContributionAdapter = {getOwnFundedRequestHolds: (accountId:string) => requests.heldRewards(accountId)};
  bank.setEngine(engine);
  bank.installProtection();

  // Separate metered maintenance tick; never runs inside an inventory/coin commit.
  system.runInterval(() => engine.collectStorageGarbage(), 20);
  system.runInterval(() => {
    if (bank.isMaintenance() || !services.gateway.ready) return;
    try { requests.expire(Date.now()); } catch(error) { console.warn(`[Special Requests expiry] ${String(error)}`); }
  }, 100);

  let restockCursor=0;
  system.runInterval(()=>{
    if(bank.isMaintenance()||!services.gateway.ready)return;
    try{
      restock.recordCompletedSales(Date.now());
      const templates=restock.templates();
      for(let n=0;n<Math.min(4,templates.length);n++){
        const template=templates[restockCursor++%templates.length];
        try{restock.refill(template.id,Date.now());}catch(error){console.warn(`[Restock ${template.id}] ${String(error)}`);}
      }
    }catch(error){console.warn(`[Restock] ${String(error)}`);}
  },20);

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
    if (accountId) {
      const boundPlayerId = world.getDynamicProperty(`bedrock_econ:account_binding:${accountId}`) as string | undefined;
      if (boundPlayerId && boundPlayerId !== player.id) {
        throw new Error(`Conflicting cloned account binding: account ${accountId} is bound to player ${boundPlayerId}, not ${player.id}`);
      }
    } else {
      accountId = generateUUID();
    }

    if (playerProp !== accountId) {
      player.setDynamicProperty('bedrock_econ:account_id', accountId);
    }
    if (worldProp !== accountId) {
      world.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`, accountId);
    }
    const reverseBinding = world.getDynamicProperty(`bedrock_econ:account_binding:${accountId}`) as string | undefined;
    if (reverseBinding !== player.id) {
      world.setDynamicProperty(`bedrock_econ:account_binding:${accountId}`, player.id);
    }

    const acc = engine.getAccount(accountId);
    if (!acc) {
      engine.getOrCreateAccount(accountId, player.name);
      engine.commit();
    } else if (acc.displayName !== player.name) {
      const updateResult = engine.updateDisplayName(accountId, player.name);
      if (updateResult.ok) {
        engine.commit();
      }
    }

    return accountId;
  }

  function status(): string {
    const diag = engine.getDiagnostics();
    const bankState = bank.getState();
    const comm = engine.getBankCommission();
    return JSON.stringify({
      healthy: diag.healthy,
      invariantHolds: diag.invariantHolds,
      discrepancyCoins: diag.discrepancyCoins,
      commissioned: comm?.commissioned===true,
      registered: bankState!==undefined,
      maintenance: bank.isMaintenance(),
      totalAccounts: diag.totalAccounts,
      totalCoins: diag.totalCoins,
      reserveDiamonds: diag.reserveDiamonds,
      activeStalls: diag.activeStalls,
      activeLots: diag.activeLots,
      quarantineCount: diag.quarantineCount,
      pendingQuarantineCount: diag.pendingQuarantineCount,
      currentGeneration: diag.currentGeneration,
      shardCount: diag.shardCount,
      warnings: diag.warnings,
      tick: system.currentTick
    });
  }

  function marketStorageStatus(accountId:string):'READY'|'FULL'|'UNAVAILABLE'{
    try{const binding=services.binding(accountId);return binding?(escrow.hasFreeSlot(binding.stallId)?'READY':'FULL'):'UNAVAILABLE';}catch{return 'UNAVAILABLE';}
  }
  return { engine, inventory, account, bank, status, services, requests, restock, wealthContributionAdapter,marketStorageStatus,isNativeAuctionDeliveryQualified };
}
