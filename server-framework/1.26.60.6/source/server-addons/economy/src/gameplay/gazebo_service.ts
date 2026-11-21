import {type Player} from '@minecraft/server';
import {ActionFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {civicFixture} from '../runtime/civic_zones.js';
import {SessionManager,isPlayerInProximity} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {financialServices,handleFinancialCommand} from './financial_gameplay.js';
import {openAuctionService} from './crown_finance_adapter.js';
export interface GazeboServiceAnchor{dimension:string;x:number;y:number;z:number;}
export function gazeboServiceAvailable(player:Player,anchor:GazeboServiceAnchor):boolean{
 try{return player.isValid&&isPlayerInProximity(player,anchor,8)&&civicFixture(player.dimension.getBlock(anchor)!)==='lottery';}catch{return false;}
}
/** The registered backup block and stationary host share this single financial router. */
export async function openGazeboServices(player:Player,platform:EconomyPlatform,anchor:GazeboServiceAnchor):Promise<void>{
 const account=platform.account(player),valid=()=>{try{return gazeboServiceAvailable(player,anchor)&&platform.account(player)===account&&requireBankAccess(player,platform);}catch{return false;}};
 for(let step=0;step<30&&valid();step++){
  if(!SessionManager.acquire(player,'gazebo'))return;
  const token=SessionManager.token(player);let selected:number|undefined;
  try{
   const state=financialServices();if(!state||state.platform!==platform)throw Error('Lottery services are not ready');
   const choice=await new ActionFormData().title('Lottery & Auctions').body('Choose a service. Lottery payment registers your entries automatically. Auction bids reserve your offered coins; there is no admission charge.')
    .button('Daily Lottery','textures/items/paper').button('Mega Lottery','textures/items/diamond').button('Crown Auction','textures/items/gold_ingot').button('My Entries & Rewards','textures/items/book_normal').button('Rules & Times','textures/items/clock_item').button('Close').show(player);
   if(choice.canceled||!valid()||!SessionManager.isCurrent(player,token))return;selected=choice.selection;
  }catch(error){if(player.isValid)player.sendMessage(`§eLottery & Auctions: ${String(error)}`);return;}
  finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
  if(selected===undefined||selected===5||!valid())return;
  if(selected===0){await handleFinancialCommand(player,'!daily');continue;}
  if(selected===1){await handleFinancialCommand(player,'!mega');continue;}
  if(selected===2){await openAuctionService(player,platform,false,false,()=>valid());continue;}
  if(selected!==3&&selected!==4)return;
  if(!SessionManager.acquire(player,'gazebo-information'))return;
  const informationToken=SessionManager.token(player);
  try{
   const state=financialServices();if(!state||state.platform!==platform||!valid())return;
   const now=Date.now(),daily=state.lottery.daily(now),mega=state.lottery.mega(),claims=[...platform.engine.getLedger().auctionClaims.values()].filter(claim=>claim.winnerAccountId===account),auction=[...platform.engine.getLedger().auctions.values()].sort((a,b)=>b.startEpochMs-a.startEpochMs)[0];
   const body=selected===3?`Daily round ${daily.round}: ${daily.tickets.find(entry=>entry.accountId===account)?.tickets??0} registered entries; ${state.lottery.dailyTicketsToday(account,now)}/5 purchased today.\nMega ${mega?.roundId??'not open'}: ${mega?.accountTicketCounts[account]??0} entries.\nCrown rewards ready: ${claims.filter(claim=>claim.status==='PENDING').length}; held for review: ${claims.filter(claim=>claim.status==='BLOCKED'||claim.status==='DELIVERY_INTENT').length}.\n\nCollect Crown items at a teller. Offline rewards remain saved. Lottery prizes and refunds use the same bank account; no ticket redemption or second enrollment.`:
    `All times use America/Chicago.\nDaily: 5 coins per ticket, max5 per Chicago day, 100coin prize. Eligible draws22:00, Saturday closed. Needs2 distinct buyers; entries carry until an eligible draw.\nMega: 10 coins per ticket, max3 per round, 200coin Saturday22:00 prize. Needs3 distinct buyers; full ticket refund if quorum fails.\nCrown: no admission charge. Only the leader’s bid stays held; outbid coins are refunded. Current auction close: ${auction?new Date(auction.endEpochMs).toISOString():'not scheduled'}; settlement: ${auction?new Date(auction.settlementEpochMs??auction.endEpochMs).toISOString():'not scheduled'}. Saved auction terms govern existing rounds.\n\nPayment confirms automatic entry.`;
   await new ActionFormData().title(selected===3?'My Entries & Rewards':'Rules & Times').body(body).button('Back to Lottery & Auctions').show(player);
  }catch(error){if(player.isValid)player.sendMessage(`§eLottery & Auctions: ${String(error)}. Reopen to check saved results.`);return;}finally{if(SessionManager.isCurrent(player,informationToken))SessionManager.release(player);}
 }
}
