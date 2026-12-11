import {gameplayPlayers} from './map_surveyor_identity.js';
import { isMapSurveyor } from './map_surveyor_identity.js';
import {StallSelection} from '../gameplay/stall_selection.js';
import {isNativeSelfServeQualified,isNativeArenaHeightMoveQualified,COMPETITIVE_NATIVE_PROOF_SHA256,isNativeHuntingCacheQualified,isNativeStaffReserveQualified,isNativePracticeQualified,isNativeShelfDisplayQualified,isNativeCatalogQualified,isNativeCompetitivePolicyQualified} from './competitive_qualification.js';
import { ListingGuardedInventory } from './listing_guarded_inventory.js';
import {BANK_SETUP_NATIVE_PROOF_SHA256} from './bank_setup_evidence.js';
import {isNativeAuctionDeliveryQualified} from './auction_qualification.js';
import {ListingShelves} from './listing_shelves.js';
import {NativeShelfDisplays} from './shelf_displays.js';
import {storefrontBindings,storefrontSlots} from './storefronts.js';
import {readStorageRegistry} from './bank_storage.js';
import {SHELF_WORKSPACE} from './shelf_workspace.js';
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
  stallSelection?:StallSelection;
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
  isNativeHuntingCacheQualified?():boolean;
  isNativeStaffReserveQualified?():boolean;
  isNativePracticeQualified?():boolean;
  isNativeArenaHeightMoveQualified?():boolean;
  isNativeShelfDisplayQualified?():boolean;
  isNativeSelfServeQualified?():boolean;
  isNativeCatalogQualified?():boolean;
  isNativeCompetitivePolicyQualified?():boolean;
  shelfDisplays?:NativeShelfDisplays;
  listingShelves?:ListingShelves;
  marketStorageStatus?(accountId:string):'READY'|'FULL'|'UNAVAILABLE';
  canRelinkStorefront?(stallId:string):boolean;
}

export interface RestockIntervalDeps {
  bank: Pick<BankRuntime, 'isMaintenance'>;
  services: { gateway: Pick<FinancialGateway<ItemStack>, 'ready'> };
  engine: EconomyEngine<ItemStack>;
  restock: AutomaticRestock<ItemStack>;
  shelfDisplays: Pick<NativeShelfDisplays, 'isMoving'>;
  listingShelves?: Pick<ListingShelves, 'withStockReady'>;
  cursor: number;
  now?: () => number;
  onError?: (scope: string, error: unknown) => void;
}

/** Evaluates up to four restock templates per tick using one read-only shortlisted
 * buffer snapshot per stable observation; actual writes recheck authoritative state. */
export function runRestockCycle(deps: RestockIntervalDeps): number {
  const { bank, services, engine, restock, shelfDisplays, listingShelves } = deps;
  let cursor = deps.cursor;
  if (bank.isMaintenance() || !services.gateway.ready) return cursor;
  const now = deps.now ?? Date.now;
  const logError = deps.onError ?? ((scope: string, error: unknown) => console.warn(`${scope} ${String(error)}`));
  try {
    restock.recordCompletedSales(now());
    const templates = restock.observeTemplates();
    const checks = Math.min(4, templates.length);
    for (let n = 0; n < checks; n++) {
      const template = templates[cursor++ % templates.length];
      const stockLot = engine.getLedger().lots.get(template.currentLotId);
      if (
        shelfDisplays.isMoving(template.stallId) ||
        !template.enabled ||
        template.status !== 'READY' ||
        !stockLot ||
        (stockLot.catalog && stockLot.catalog.stock.length >= 16) ||
        !restock.shortlistedBuffers().hasStoredFor(template.owner, template.stallId)
      ) {
        continue;
      }
      try {
        if (listingShelves) {
          void listingShelves
            .withStockReady(
              template.stallId,
              () => {
                if (bank.isMaintenance() || !services.gateway.ready) throw Error('Restock paused');
              },
              () => restock.refill(template.id, now())
            )
            .catch((error) => logError('[Restock shelf]', error));
        } else {
          restock.refill(template.id, now());
        }
      } catch (error) {
        logError(`[Restock ${template.id}]`, error);
      }
    }
  } catch (error) {
    logError('[Restock]', error);
  }
  return cursor;
}

/** Horizontal radius within which a viewer keeps a listing shelf display refreshed. */
export const SHELF_VIEW_RADIUS=32;
export interface ShelfRefreshTick {busy:boolean}
export interface ShelfRefreshDeps {
  qualified:()=>boolean;
  players:()=>readonly Pick<Player,'isValid'|'dimension'|'location'>[];
  stalls:()=>Iterable<{stallId:string;status:string;location:{dimension:string;x:number;z:number}}>;
  bank:Pick<BankRuntime,'isMaintenance'|'getState'>;
  gateway:Pick<FinancialGateway<ItemStack>,'ready'>;
  refresh:(stallId:string)=>Promise<void>;
  warn?:(message:string)=>void;
}
/**
 * One 20-tick listing shelf pass (display only; sale, stock and custody gates live in the refresh and
 * transaction paths). A shelf refreshes only when a valid player is within SHELF_VIEW_RADIUS of an ACTIVE
 * stall, so the viewer test runs first on in-memory ledger stalls and live player positions: with no
 * eligible viewer the pass returns before the Bank state read, maintenance check and ledger audit.
 * With a viewer in range the original gates, Bank binding check and per-stall range recheck run unchanged.
 */
export function runShelfRefreshTick(tick:ShelfRefreshTick,deps:ShelfRefreshDeps):void{
  if(tick.busy||!deps.qualified())return;
  const players=deps.players().filter(player=>player.isValid);
  if(!players.length)return;
  const inView=(stall:{location:{dimension:string;x:number;z:number}})=>players.some(player=>player.isValid&&player.dimension.id===stall.location.dimension&&
    Math.hypot(player.location.x-stall.location.x,player.location.z-stall.location.z)<SHELF_VIEW_RADIUS);
  let viewed=false;
  for(const stall of deps.stalls())if(stall.status==='ACTIVE'&&inView(stall)){viewed=true;break;}
  if(!viewed||deps.bank.isMaintenance()||!deps.gateway.ready)return;
  tick.busy=true;
  const warn=deps.warn??(message=>console.warn(message));
  void (async()=>{try{
    const state=deps.bank.getState();if(!state)return;const linked=new Set(storefrontBindings(state).map(binding=>binding.stallId));
    for(const stall of deps.stalls()){
      if(stall.status!=='ACTIVE'||!linked.has(stall.stallId)||!inView(stall))continue;
      try{await deps.refresh(stall.stallId);}catch(error){warn(`[Listing shelf ${stall.stallId}] ${String(error)}`);}
    }
  }finally{tick.busy=false;}})();
}

export function createPlatform(): EconomyPlatform {
  const storage = new WorldStoragePort();
  const bank = createBankRuntime();
  const inventory = new ListingGuardedInventory();
  const escrow = new BankChestEscrow(storage, () => bank.getState(), BANK_LAYOUT.storagePairs,account=>inventory.deliveryTarget(account));
  // Development integration approved at the measured 53.3 ms method.
  // This source selection does not deploy or certify a generated/live pack.
  const engine = new EconomyEngine(storage, escrow, inventory, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' });

  const initResult = engine.initialize();
  if (!initResult.ok) {
    throw new Error(`EconomyEngine failed to initialize: ${initResult.error.message}`);
  }

  const services = new PlayerServices(new FinancialGateway(engine), new NativeColumnWitness());
  const restock=new AutomaticRestock(services.gateway,new NativeRestockCustody(escrow,inventory),()=>platform?.isNativeCatalogQualified?.()===true);
  const requests: SpecialRequests = new SpecialRequests(services.gateway, services, new NativeRequestCustody(services, () => requests.all()),
    (id,error) => console.warn(`[Special Requests expiry] ${id}: ${String(error)}`));
  const wealthContributionAdapter = {getOwnFundedRequestHolds: (accountId:string) => requests.heldRewards(accountId)};
  let platform:EconomyPlatform;
  engine.installCatalogQualification(()=>platform?.isNativeCatalogQualified?.()===true&&!bank.isMaintenance()&&services.gateway.ready);
  const shelfDisplays=new NativeShelfDisplays(storage,escrow,stallId=>{
    const state=bank.getState();if(!state)throw Error('Bank registration is unavailable');
    const registry=readStorageRegistry(state,BANK_LAYOUT.storagePairs),binding=storefrontBindings(state).find(binding=>binding.stallId===stallId),slot=binding&&storefrontSlots(state).find(slot=>slot.slotId===binding.slotId);
    if(!registry||registry.phase!=='READY'||!binding||!slot)throw Error('Link this storefront to its numbered storage bay first');
    const stall=engine.getLedger().stalls.get(stallId);if(stall&&engine.isAccountFenced(stall.ownerAccountId))throw Error('Resolve the owner account recovery before moving display custody');
    if(state.structureHash!==SHELF_WORKSPACE.templateSha256)throw Error('The private shelf workspace needs the reviewed bank template');
    const absolute=(point:{x:number;y:number;z:number})=>({x:state.origin.x+point.x,y:state.origin.y+point.y,z:state.origin.z+point.z});
    return {bankId:registry.bankId,bank:state,owner:stall?.ownerAccountId??'',active:stall?.status==='ACTIVE',tier:stall?.tier??5,stallId,binding,slot,workspace:{shelf:absolute(SHELF_WORKSPACE.shelf),input:absolute(SHELF_WORKSPACE.input)}};
  },()=>platform?.isNativeShelfDisplayQualified?.()===true&&!bank.isMaintenance()&&engine.getBankCommission()?.commissioned===true&&services.gateway.ready,player=>account(player));
  const listingShelves=new ListingShelves(storage,engine,shelfDisplays,escrow,()=>platform?.isNativeShelfDisplayQualified?.()===true&&platform?.isNativeCatalogQualified?.()===true&&!bank.isMaintenance()&&services.gateway.ready);
  engine.installStallCustodyGuard((stall,creating)=>{try{
    const state=bank.getState();if(!state)return false;
    if(!storefrontBindings(state).some(binding=>binding.stallId===stall))return escrow.stockReady(stall);
    return listingShelves.ready(stall,creating);
  }catch{return false;}});
  const shelfTick:ShelfRefreshTick={busy:false};
  system.runInterval(()=>{
    runShelfRefreshTick(shelfTick,{
      qualified:()=>platform?.isNativeShelfDisplayQualified?.()===true&&platform?.isNativeCatalogQualified?.()===true,
      players:gameplayPlayers,stalls:()=>engine.getLedger().stalls.values(),
      bank,gateway:services.gateway,refresh:stallId=>listingShelves.refresh(stallId),
    });
  },20);
  bank.setEngine(engine);
  bank.installProtection();

  // Separate metered maintenance tick; never runs inside an inventory/coin commit.
  system.runInterval(() => engine.collectStorageGarbage(), 20);
  let priorStallCount=-1,nextStallRecovery=0;
  system.runInterval(() => {
    if (bank.isMaintenance() || !services.gateway.ready) return;
    const stallCount=engine.getLedger().stalls.size;
    if(priorStallCount!==stallCount||(platform?.stallSelection?.recoveryPending&&Date.now()>=nextStallRecovery)){
      nextStallRecovery=Date.now()+60000;
      priorStallCount=stallCount;
      platform?.stallSelection?.reconcile();
    }
    try { requests.expire(Date.now()); } catch(error) { console.warn(`[Special Requests expiry] ${String(error)}`); }
  }, 100);

  let restockCursor=0;
  system.runInterval(()=>{
    restockCursor=runRestockCycle({bank,services,engine,restock,shelfDisplays,listingShelves:platform?.listingShelves,cursor:restockCursor});
  },20);

  function generateUUID(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function account(player: Player): string {
    if(isMapSurveyor(player))throw Error('The map surveyor has no player account');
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
      competitiveNativeProof:COMPETITIVE_NATIVE_PROOF_SHA256,
      bankSetupNativeProof:BANK_SETUP_NATIVE_PROOF_SHA256,
      currentGeneration: diag.currentGeneration,
      shardCount: diag.shardCount,
      warnings: diag.warnings,
      tick: system.currentTick
    });
  }

  function marketStorageStatus(accountId:string):'READY'|'FULL'|'UNAVAILABLE'{
    try{const binding=services.binding(accountId);return binding?(escrow.hasFreeSlot(binding.stallId)?'READY':'FULL'):'UNAVAILABLE';}catch{return 'UNAVAILABLE';}
  }
  platform={ isNativeSelfServeQualified,isNativeArenaHeightMoveQualified,engine, inventory, account, bank, status,isNativeHuntingCacheQualified,isNativeStaffReserveQualified,isNativePracticeQualified,isNativeShelfDisplayQualified,isNativeCatalogQualified,isNativeCompetitivePolicyQualified, services, requests, restock, shelfDisplays,listingShelves,canRelinkStorefront:stall=>shelfDisplays.canRelink(stall),wealthContributionAdapter,marketStorageStatus,isNativeAuctionDeliveryQualified };
  platform.stallSelection=new StallSelection(platform);
  system.run(()=>platform.stallSelection?.reconcile());
  return platform;
}
