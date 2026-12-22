import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData,MockPlayer,createMockPlatform,ItemStack} from './mock_minecraft.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from '../core/mock_ports.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {PlayerServices} from '../../src/core/player_services.js';
import {BANK_LAYOUT} from '../../src/runtime/layout.js';
import {BANK_CARD_OWNER_PROPERTY} from '../../src/gameplay/bank_access.js';
import type {ColumnRegistry,ColumnUnitRole} from '../../src/core/player_storage_columns.js';
export function serviceUiFixture(){
 const {platform}=createMockPlatform(),player=new MockPlayer('service_customer','Customer'),account=platform.account(player as any);
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 inventory.getOrCreateInventory(account).diamonds=10;assert.equal(engine.deposit(account,10).ok,true);engine.activateBankCard(account);
 platform.engine=engine as any;
 const card=new ItemStack('economy:bank_card',1);(card as any).getDynamicProperty=(key:string)=>key===BANK_CARD_OWNER_PROPERTY?account:undefined;player.inventoryItems[0]=card;
 const services=new PlayerServices(new FinancialGateway(engine),{queryUnitWitness:(_d,u)=>({unitId:u.unitId,loaded:true,size:54,halvesMatched:true,emptySlotsCount:54})});
 platform.services=services as any;
 const registry:ColumnRegistry={version:1,bankId:'bank',dimension:'minecraft:overworld',revision:1,phase:'READY',columns:BANK_LAYOUT.shulkers.map((stall,i)=>({columnId:`column_${i+1}`,stallId:stall.id,units:(['market1','market2','market3','job'] as ColumnUnitRole[]).map((role,j)=>({unitId:`unit_${i}_${j}`,role,a:{x:i*3,y:80,z:j*3},b:{x:i*3+1,y:80,z:j*3},facing:2 as const}))}))};
 services.register(registry,account,1,Date.now());
 return {platform,player,engine,account,services,inventory};
}
