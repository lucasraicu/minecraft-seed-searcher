import {chicagoTime,lotIcon,lotName} from './crown_auction_ui.js';
import {type Player} from '@minecraft/server';
import {showMenu,tone,truncate} from './ui/menu.js';
import type {EconomyPlatform} from './types.js';
import {civicFixture} from '../runtime/civic_zones.js';
import {SessionManager,isPlayerInProximity} from './validation.js';
import {requireBankAccess} from './bank_access.js';
import {financialServices,handleFinancialCommand} from './financial_gameplay.js';
import {openAuctionService,todaysCrownAuction} from './crown_finance_adapter.js';
import {crownMinimumBid} from '../core/auction_calendar.js';
export interface GazeboServiceAnchor{dimension:string;x:number;y:number;z:number;}
export function gazeboServiceAvailable(player:Player,anchor:GazeboServiceAnchor):boolean{
 try{return player.isValid&&isPlayerInProximity(player,anchor,8)&&civicFixture(player.dimension.getBlock(anchor)!)==='lottery';}catch{return false;}
}
/** The registered backup block and stationary host share this single financial router. */
export async function openGazeboServices(player:Player,platform:EconomyPlatform,anchor:GazeboServiceAnchor):Promise<void>{
 const account=platform.account(player),valid=()=>{try{return gazeboServiceAvailable(player,anchor)&&platform.account(player)===account&&requireBankAccess(player,platform);}catch{return false;}};
 for(let step=0;step<30&&valid();step++){
  if(!SessionManager.acquire(player,'gazebo'))return;
  const token=SessionManager.token(player);let selected:string|undefined;
  try{
   const state=financialServices();if(!state||state.platform!==platform)throw Error('Lottery services are not ready');
   const now=Date.now(),daily=state.lottery.daily(now),pot=platform.engine.getLedger().monetary.lotteryPotCoins;
   const auction=todaysCrownAuction(platform,now),auctionOpen=auction?.status==='OPEN'&&now<auction.endEpochMs;
   const auctionLine=auction
    ?`Crown lot: ${tone('value',lotName(auction.day))} · ${auction.currentBid>0?`Bid ${auction.currentBid} coins`:auctionOpen?`Min ${crownMinimumBid(0)} coins`:'No bids'} · ${auctionOpen?`Closes ${chicagoTime(auction.endEpochMs)}`:'Bidding closed'}`
    :'Crown lot: None scheduled today';
   const auctionDetail=auction
    ?`${truncate(lotName(auction.day),20)} · ${auction.currentBid>0?`${auction.currentBid}c`:auctionOpen?`Min ${crownMinimumBid(0)}c`:'Closed'}`
    :'Lot status & winnings';
   const choice=await showMenu(player,{
    area:'Crown & Lottery',exit:'close',
    body:[
     `Daily pot: ${tone('value',`${pot} coins`)} · Next draw ${chicagoTime(daily.nextDraw)}`,
     auctionLine
    ],
    buttons:[
     {id:'daily',label:'Open lottery',detail:`Pot ${pot}c · Daily & Mega`,icon:'textures/items/paper'},
     {id:'auction',label:'Open auction',detail:auctionDetail,icon:auction?(lotIcon(auction.day)??'textures/items/gold_ingot'):'textures/items/book_normal'}
    ]
   });
   if(choice.kind!=='selected'||!valid()||!SessionManager.isCurrent(player,token))return;
   selected=choice.id;
  }catch(error){if(player.isValid)player.sendMessage(`§eCrown & Lottery: ${String(error)}`);return;}
  finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
  if(selected===undefined||selected==='exit'||!valid())return;
  if(selected==='daily'){await handleFinancialCommand(player,'!daily',valid);continue;}
  if(selected==='auction'){await openAuctionService(player,platform,false,false,()=>valid());continue;}
 }
}
