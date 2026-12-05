import type {Player} from '@minecraft/server';
import {CombatTrophies} from '../core/combat_trophies.js';
import {WeeklyHuntingCaches} from '../core/weekly_cache.js';
import {civicZones} from '../runtime/civic_zones.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {openAuctionService} from './crown_finance_adapter.js';
import {financialServices,handleFinancialCommand} from './financial_gameplay.js';
import {gazeboServiceAvailable} from './gazebo_service.js';
import {openSpecialRequestsMenu} from './special_requests_ui.js';
import {openTellerMenu} from './teller_ui.js';
import type {EconomyPlatform} from './types.js';
import {type MenuButton,showMenu} from './ui/menu.js';
import {isPlayerInProximity,SessionManager} from './validation.js';

type Collection='earnings'|'recover'|'requests'|'auction'|'caches'|'trophies';

export function collectionRows(platform:EconomyPlatform,account:string):MenuButton<Collection>[] {
 const rows:MenuButton<Collection>[]=[];
 function add(id:Collection,label:string,count:number,place:string){
  if(count>0)rows.push({id,label,detail:`${count.toLocaleString()} · ${place}`});
 }
 const balance=platform.engine.getBalance(account);
 if(!balance.ok)throw Error('Your balance is unavailable');
 add('earnings','Sale earnings (coins)',balance.value.pendingCoins,'Downstairs teller');
 add('recover','Item recovery',platform.engine.getRecoveryEntries(account).filter(row=>row.status==='PENDING').length,'Downstairs teller');
 add('requests','Fulfilled requests',platform.requests?.all().filter(row=>row.poster===account&&row.status==='COMPLETE').length??0,'Item Requests board');
 add('auction','Auction winnings',[...platform.engine.getLedger().auctionClaims.values()].filter(row=>row.winnerAccountId===account&&row.status==='PENDING').length,'Gazebo host');
 const state=financialServices();
 if(state&&state.platform===platform){
  const caches=new WeeklyHuntingCaches(state.gateway);
  let pending=0;
  for(let page=0;;page++){
   const batch=caches.availablePage(account,page);
   pending+=batch.records.filter(row=>row.status==='PENDING'&&caches.canCollect(row,account)).length;
   if(page+1>=batch.pages)break;
  }
  add('caches','Hunting caches',pending,'Team rewards');
  add('trophies','Bounty trophies',new CombatTrophies(state.gateway).records(account).filter(row=>row.status==='PENDING').length,'My trophies');
 }
 return rows;
}

export async function openReadyToCollect(player:Player,platform:EconomyPlatform):Promise<void>{
 if(!player.isValid||!SessionManager.acquire(player,'ready_to_collect'))return;
 const account=platform.account(player),token=SessionManager.token(player);
 let selected:Collection|undefined;
 try{
  const rows=collectionRows(platform,account);
  const response=await showMenu(player,{area:'Central Bank',screen:'Ready to collect',exit:'close',
   body:[rows.length?'Choose a reward to collect it or see where to pick it up.':'You have nothing waiting to collect.'],buttons:rows});
  if(response.kind==='selected'&&player.isValid&&SessionManager.isCurrent(player,token)&&platform.account(player)===account)
   selected=rows.find(row=>row.id===response.id)?.id;
 }catch(error){if(player.isValid)player.sendMessage('Could not load your collections. Reopen to try again.');console.warn('[Collections] '+String(error));}
 finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
 if(!selected)return;
 if(selected==='earnings'||selected==='recover'){
  if(platform.bank.canUseTeller(player))await openTellerMenu(player,platform,selected);
  else player.sendMessage('Visit a downstairs Central Bank teller for this collection.');
 }else if(selected==='requests'){
  const bank=platform.bank.getState();
  const anchor=bank&&BANK_LAYOUT.terminals.filter(row=>row.typeId==='economy:job_board')
   .map(row=>({dimension:bank.dimension,x:bank.origin.x+row.x,y:bank.origin.y+row.y,z:bank.origin.z+row.z}))
   .find(pos=>isPlayerInProximity(player,pos,8)&&player.dimension.getBlock(pos)?.typeId==='economy:job_board');
  if(anchor)await openSpecialRequestsMenu(player,platform,anchor,true);
  else player.sendMessage('Visit the Item Requests board at the Central Bank to collect your delivery.');
 }else if(selected==='auction'){
  const anchor=civicZones().filter(zone=>zone.kind==='gazebo').flatMap(zone=>zone.fixtures.filter(row=>row.service==='lottery').map(row=>({...row,dimension:zone.dimension})))
   .find(pos=>gazeboServiceAvailable(player,pos));
  if(anchor)await openAuctionService(player,platform,true,false,()=>gazeboServiceAvailable(player,anchor)&&platform.account(player)===account);
  else player.sendMessage('Visit the Lottery & Auctions host at the gazebo to collect your winnings.');
 }else await handleFinancialCommand(player,selected==='caches'?'!teamcache':'!trophies');
}
