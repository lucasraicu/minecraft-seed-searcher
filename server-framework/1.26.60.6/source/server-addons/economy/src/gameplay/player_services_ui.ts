import {openBufferReturns} from './restock_ui.js';
import {playTransactionSuccessFeedback} from './transaction_feedback.js';
import {showMenu,showConfirm} from './ui/menu.js';
import type {Player} from '@minecraft/server';
import type {EconomyPlatform} from './types.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {requireBankAccess} from './bank_access.js';
/** Called inside the teller's existing session; every confirmation is revalidated. */
export async function openPlayerServicesMenu(player:Player,platform:EconomyPlatform):Promise<void>{
 const services=platform.services;if(!services){player.sendMessage('§cPlayer services are unavailable.');return;}
 const account=platform.account(player);
 const valid=()=>player.isValid&&platform.account(player)===account&&platform.bank.canUseTeller(player)&&requireBankAccess(player,platform);
 if(!valid())return;
 try{
  const binding=services.binding(account),stall=binding?platform.engine.getLedger().stalls.get(binding.stallId):undefined;
  const marketOpen=stall?.status==='ACTIVE',tier=stall?.tier??binding?.marketTier??0,requestTier=binding?.requestTier??0;
  const title=!marketOpen&&tier>0?`Reopen stall: free, ${tier} paid listings`:tier===0?'Open stall: 10 coins, 5 listings':tier===5?'Upgrade stall: +10 coins, 10 listings':tier===10?'Upgrade stall: +20 coins, 20 listings':'Stall fully upgraded: 20 listings';
  const requests=requestTier===0?'Enable Item Requests: free, 1 active':requestTier===1?'Upgrade Item Requests: 10 coins, 5 active':'Item Requests: 5 active, fully upgraded';
  const choice=await showMenu(player,{area:'Server Card Services',body:[
   `Storage: ${binding?binding.columnId:'assigned when you enable a service'}`,
   'Each storage column has three market double chests and one separate request double chest.',title,requests
  ],buttons:[{id:'market',label:'Market stall',detail:title,icon:'textures/blocks/chest_front'},
   {id:'requests',label:'Item Requests',detail:requests,icon:'textures/items/paper'},
   {id:'collect',label:'Collect unused market stock',icon:'textures/blocks/chest_front'}]});
  if(choice.kind!=='selected'||choice.id==='exit'||!valid())return;
  if(choice.id==='collect'){await openBufferReturns(player,platform);return;}
  if(choice.id==='market'&&marketOpen&&tier===20||choice.id==='requests'&&requestTier===5)return;
  const market=choice.id==='market';
  if(!market&&choice.id!=='requests')return;
  if(market&&!marketOpen&&platform.stallSelection){platform.stallSelection.start(player);return;}
  const cost=market?(!marketOpen&&tier>0?0:tier===10?20:10):(requestTier===1?10:0);
  const sequence=services.gateway.nextSequence(market?'services:'+account:requestTier===1?'request_upgrade:'+account:'services:'+account);
  const upgradeSequence=(platform.engine.getAccount(account)?.lastUpgradeSequence??0)+1;
  const confirm=await showConfirm(player,{area:'Bank',screen:'Confirm service',
   lines:[market?title:requestTier===1?'Upgrade to five active Item Requests':'Enable one free active Item Request',
    `Charge: ${cost} coins`,binding?'Your existing column will be reused.':'One available column will be assigned exclusively to you.'],
   confirmLabel:cost?`Pay ${cost} coins`:'Enable service'});
  if(confirm!=='confirmed'||!valid())return;
  const latest=services.binding(account);
  if(latest?.revision!==binding?.revision)throw Error('Your services changed. Reopen the teller menu.');
  if(market&&marketOpen&&tier>0){
   if(!stall)throw Error('Stall unavailable');
   const result=platform.engine.upgradeStall(account,stall.stallId,{expectedTier:tier===5?10:20,expectedCost:cost,expectedRevision:stall.revision,requestId:String(upgradeSequence)});
   if(!result.ok)throw Error(result.error.message);
  }else if(!market&&requestTier===1){
   services.upgradeRequests(account,sequence,binding!.revision,Date.now());
  }else if(!market){
   services.enable(account,'REQUESTS',sequence,Date.now());
  }else{
   const registry=services.registry();
   const column=registry?.columns.find(c=>binding?c.columnId===binding.columnId:!services.bindings().some(b=>b.columnId===c.columnId));
   if(!column)throw Error('No unassigned storage column is available. Ask an operator.');
   const state=platform.bank.getState(),placement=BANK_LAYOUT.shulkers.find(s=>s.id===column.stallId);
   if(!state||!placement)throw Error('The assigned market stall is not registered in this bank');
   services.enable(account,'MARKET',sequence,Date.now(),{stallId:column.stallId,displayName:`${player.name}'s Shop`,location:{dimension:state.dimension,x:state.origin.x+placement.x,y:state.origin.y+placement.y,z:state.origin.z+placement.z}});
  }
  platform.bank.refreshDisplays();
  playTransactionSuccessFeedback(player,platform,{opId:`service:${account}:${market?'market':'requests'}:${tier}:${requestTier}:${sequence}`,accountId:account});player.sendMessage('§aServer Card services updated. Your storage column is exclusive to your account.');
 }catch(error){if(player.isValid)player.sendMessage(`§cBank service: ${String(error)}`);}
}
