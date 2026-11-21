import {openBufferReturns} from './restock_ui.js';
import {playTransactionSuccessFeedback} from './transaction_feedback.js';
import {ActionFormData,MessageFormData} from '@minecraft/server-ui';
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
  const choice=await new ActionFormData().title('Bank Card Services').body(`Storage: ${binding?binding.columnId:'assigned when you first enable a service'}\nOne column includes three market double chests and a separate request double chest.\n\nCard activation does not charge you or enable paid services.`)
   .button(title).button(requestTier===0?'Enable Special Requests: free, 1 active':requestTier===1?'Upgrade Special Requests: 10 coins, 5 active':'Special Requests: 5 active, fully upgraded').button('Collect unused market buffer stock').show(player);
  if(choice.canceled||choice.selection===undefined||!valid())return;
  if(choice.selection===2){await openBufferReturns(player,platform);return;}
  if(choice.selection===0&&marketOpen&&tier===20||choice.selection===1&&requestTier===5)return;
  const market=choice.selection===0;
  if(!market&&choice.selection!==1)return;
  const cost=market?(!marketOpen&&tier>0?0:tier===10?20:10):(requestTier===1?10:0);
  const sequence=services.gateway.nextSequence(market?'services:'+account:requestTier===1?'request_upgrade:'+account:'services:'+account);
  const upgradeSequence=(platform.engine.getAccount(account)?.lastUpgradeSequence??0)+1;
  const confirm=await new MessageFormData().title('Confirm bank service').body(`${market?title:requestTier===1?'Upgrade to five active Special Requests':'Enable one free active Special Request'}\n\nCharge: ${cost} coins. ${binding?'Your existing column will be reused.':'One available column will be assigned exclusively to you.'}`)
   .button1('Confirm').button2('Cancel').show(player);
  if(confirm.canceled||confirm.selection!==0||!valid())return;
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
  playTransactionSuccessFeedback(player,platform,{opId:`service:${account}:${market?'market':'requests'}:${tier}:${requestTier}:${sequence}`,accountId:account});player.sendMessage('§aBank Card services updated. Your storage column is exclusive to your account.');
 }catch(error){if(player.isValid)player.sendMessage(`§cBank service: ${String(error)}`);}
}
