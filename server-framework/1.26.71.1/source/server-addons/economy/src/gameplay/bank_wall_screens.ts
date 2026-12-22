import {gameplayPlayers} from '../runtime/map_surveyor_identity.js';
import {BOARD_ICONS} from './board_icons.js';
import {friendlyItemName} from './item_presentation.js';
import {isRequestActive} from './request_activity.js';
import {world,system,TextPrimitive,type Player} from '@minecraft/server';
import {bankLabelViewers} from './bank_label_visibility.js';
import type {EconomyPlatform} from './types.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {BANK_SCREENS} from '../runtime/bank_screens_layout.js';
import {getRankedLeaderboard} from './leaderboard_ui.js';
import {FinancialGateway} from '../core/financial_gateway.js';
import {WeeklyCompetition} from '../core/weekly_competition.js';

const clean=(value:unknown,max=30)=>String(value??'').replace(/§./g,'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,max);
export function wallScreenText(platform:EconomyPlatform,now=Date.now()):Record<'market'|'wealth'|'requests',string>{
 const lots=[...platform.engine.getLedger().lots.values()].filter(lot=>lot.status==='ACTIVE');
 const ranking=getRankedLeaderboard(platform);
 const requests=(platform.requests?.all()??[]).filter(job=>isRequestActive(job,now));
 const bank=platform.stallSelection&&platform.bank.getState();
 const availability=bank&&platform.stallSelection?[`${platform.stallSelection.available(bank)} stalls available · open one at a teller`]:[];
 const screens={
  market:[`${BOARD_ICONS.market} MARKET DIRECTORY`,`${lots.length} active listings`,...availability,...lots.slice(0,4).map(lot=>`${clean(lot.itemPreview.nameTag||friendlyItemName(lot.itemPreview.typeId),22)}  ${lot.priceCoins} coins`),...(lots.length?[]:['No listings yet']), 'Use the screen to browse'].join('\n'),
  wealth:[`${BOARD_ICONS.wealth} WEALTH RANKINGS`,...ranking.entries.slice(0,5).map(entry=>`${entry.rank}. ${clean(entry.displayName,20)}  ${entry.coins.toLocaleString()}`),...(ranking.entries.length?[]:['No ranked accounts yet']),'Use the screen for full rankings'].join('\n'),
  requests:[`${BOARD_ICONS.requests} ITEM REQUESTS`,`${requests.length} town request${requests.length===1?'':'s'}`,...requests.slice(0,1).map(job=>`${clean(friendlyItemName(job.item.typeId),18)} x${job.item.count}  ${job.reward} coins`),...(requests.length?[]:['No open requests yet']),'Use the screen to browse or post'].join('\n')
 };
 // Alternate the existing wealth screen; no new structure or overlapping label.
 if(Math.floor(now/10000)%2===1&&platform.engine.getLedger().publicHolds.has('competition:launch')){
  const weekly=new WeeklyCompetition(new FinancialGateway(platform.engine)),result=weekly.latestResult();
  if(result?.status==='FROZEN'){
   const summary=(names:string[])=>names.length?`${clean(names[0],22)}${names.length>1?` +${names.length-1} tied`:''}`:'No winner';
   const teamNames=(ids:string[])=>ids.map(id=>weekly.teamSnapshot(result.weekKey,id)?.name??'Team');
   const playerNames=(ids:string[])=>ids.map(id=>platform.engine.getAccount(id)?.displayName??'Player');
   screens.wealth=['WEEKLY CROWNS',`Week ${result.weekKey}`,
    `Wealth: ${summary(teamNames(result.wealthWinners))}`,`Wilderness: ${summary(teamNames(result.wildernessWinners))}`,
    `Top Merchant: ${summary(playerNames(result.topMerchants))}`,`Top Hunter: ${summary(playerNames(result.topHunters))}`,'Use !crowns for all ties'].join('\n');
  }else screens.wealth=['WEEKLY CROWNS',result?.status==='HELD'?'Result held for staff review':'First full week awaiting results','Standings freeze Saturday 22:00 Chicago','Use !teams for your team'].join('\n');
 }
 return screens;
}
export class BankWallScreenController{
 private shapes=new Map<string,TextPrimitive>();private key='';
 private lastText?:ReturnType<typeof wallScreenText>;
 clear():void{for(const shape of this.shapes.values())try{shape.remove();}catch{}this.shapes.clear();this.key='';this.lastText=undefined;}
 refresh(platform:EconomyPlatform,players:readonly Player[]):void{
  const bank=platform.bank.getState();
  if(!bank||bank.structureHash!==BANK_LAYOUT.structureHash){this.clear();return;}
  const viewers=bankLabelViewers(bank,players,'public');
  if(!viewers.length){this.clear();return;}
  const key=JSON.stringify([bank.dimension,bank.origin]),texts=wallScreenText(platform);
  if(key!==this.key)this.clear();this.key=key;
  for(const screen of BANK_SCREENS){
   const fixture={x:bank.origin.x+screen.x,y:bank.origin.y+screen.y,z:bank.origin.z+screen.z};
   const localViewers=bankLabelViewers(bank,viewers,'public',fixture);
   if(!localViewers.length){try{this.shapes.get(screen.id)?.remove();}catch{}this.shapes.delete(screen.id);continue;}
   let shape=this.shapes.get(screen.id);
   if(!shape){
    const height=screen.height,location={dimension:world.getDimension(bank.dimension),x:bank.origin.x+screen.x+(screen.direction==='east'?.08:screen.direction==='west'?.92:screen.width/2),y:bank.origin.y+screen.y+height/2,z:bank.origin.z+screen.z+(screen.direction==='south'?.08:screen.width/2)};
    shape=new TextPrimitive(location,texts[screen.id]);shape.useRotation=true;shape.rotation={x:0,y:screen.direction==='east'?270:screen.direction==='west'?90:180,z:0};
    shape.depthTest=true;shape.backfaceVisible=false;shape.textBackfaceVisible=false;shape.backgroundColorOverride={red:0,green:0,blue:0,alpha:0};
    shape.color={red:1,green:1,blue:1,alpha:1};shape.defaultVisibleToAll=false;shape.visibleTo=[...localViewers];
    shape.scale=screen.id==='requests'?.55:1;shape.lineGapHeight=1;
    world.primitiveShapesManager.addText(shape,location.dimension);this.shapes.set(screen.id,shape);
   }else if(this.lastText?.[screen.id]!==texts[screen.id])shape.setText(texts[screen.id]);
   shape.visibleTo=[...localViewers];
  }
  this.lastText=texts;
 }
}
let installed=false;
export function installBankWallScreens(platform:EconomyPlatform):void{
 if(installed)return;installed=true;
 const controller=new BankWallScreenController();
 system.runInterval(()=>{try{controller.refresh(platform,gameplayPlayers());}catch(error){controller.clear();console.warn(`[BANK_SCREENS] ${String(error)}`);}},40);
}
