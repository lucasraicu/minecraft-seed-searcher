import type {Player} from '@minecraft/server';
import {CombatTrophies} from '../core/combat_trophies.js';
import {WeeklyHuntingCaches} from '../core/weekly_cache.js';
import {civicZones} from '../runtime/civic_zones.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {openAuctionService} from './crown_finance_adapter.js';
import {financialServices,handleFinancialCommand} from './financial_gameplay.js';
import {gazeboServiceAvailable} from './gazebo_service.js';
import {openSpecialRequestsMenu} from './special_requests_ui.js';
import {listBankCollectionTargets} from './teller_collection_bank.js';
import {listCompetitiveCollectionTargets} from './teller_collection_competitive.js';
import type {
 TellerCollectionContext,
 TellerCollectionKind,
 TellerCollectionResult,
 TellerCollectionStatus,
 TellerCollectionTarget,
} from './teller_collection_types.js';
import {openTellerMenu} from './teller_ui.js';
import {playTransactionSuccessFeedback} from './transaction_feedback.js';
import type {EconomyPlatform} from './types.js';
import {type MenuButton,WORDS,paginate,plain,showConfirm,showMenu} from './ui/menu.js';
import {isPlayerInProximity,SessionManager} from './validation.js';

type Collection='earnings'|'recover'|'requests'|'auction'|'caches'|'trophies';

export interface ReadyToCollectOptions{
 origin?:'teller'|'card';
 listTargets?:(context:TellerCollectionContext)=>readonly TellerCollectionTarget[];
}

export type TellerCollectionTargetMeta=Omit<TellerCollectionTarget,'collect'>;

export interface TellerCollectionAttempt{
 readonly target:TellerCollectionTargetMeta;
 readonly status:TellerCollectionStatus;
 readonly delivered:number;
}

export interface TellerCollectionRunResult{
 readonly attempts:readonly TellerCollectionAttempt[];
 readonly skippedTargets:readonly TellerCollectionTargetMeta[];
 readonly stoppedReason?:'held'|'access-lost';
 readonly coinsCollected:number;
 readonly itemsCollected:number;
 readonly kindCollected:Readonly<Record<TellerCollectionKind,number>>;
 readonly kindTargetCounts:Readonly<Record<TellerCollectionKind,number>>;
}

const ITEMS_PER_PAGE=6;
const MAX_MENU_ITERATIONS=50;

const KIND_INFO:Readonly<Record<TellerCollectionKind,{
 group:string;
 icon:string;
 claimLabel:string;
}>>={
 earnings:{group:'Sale earnings',icon:'textures/items/gold_ingot',claimLabel:'Collect coins'},
 recovery:{group:'Item recovery',icon:'textures/blocks/chest_front',claimLabel:'Claim into inventory'},
 request:{group:'Fulfilled requests',icon:'textures/items/map_empty',claimLabel:'Claim into inventory'},
 auction:{group:'Auction winnings',icon:'textures/items/gold_nugget',claimLabel:'Collect reward'},
 cache:{group:'Hunting caches',icon:'textures/blocks/chest_front',claimLabel:'Collect reward'},
 trophy:{group:'Bounty trophies',icon:'textures/items/compass_item',claimLabel:'Collect reward'},
};

const KIND_ORDER:readonly TellerCollectionKind[]=['earnings','recovery','request','auction','cache','trophy'];

export function formatTargetQuantity(kind:TellerCollectionKind,quantity:number):string{
 const n=quantity.toLocaleString();
 switch(kind){
  case 'earnings':return `${n} ${quantity===1?'coin':'coins'}`;
  case 'recovery':
  case 'request':return `${n} ${quantity===1?'item':'items'}`;
  case 'auction':return `${n} ${quantity===1?'reward':'rewards'}`;
  case 'cache':return `${n} ${quantity===1?'cache':'caches'}`;
  case 'trophy':return `${n} ${quantity===1?'trophy':'trophies'}`;
 }
}

export function listTellerCollectionTargets(context:TellerCollectionContext):TellerCollectionTarget[]{
 return [...listBankCollectionTargets(context), ...listCompetitiveCollectionTargets(context)];
}

function countFreeSlots(player:Player):number|undefined{
 try{
  const inv=(player.getComponent('minecraft:inventory')??player.getComponent('inventory' as any)) as
   {container?:{emptySlotsCount?:number;size?:number;getItem?(slot:number):unknown}}|undefined;
  const container=inv?.container;
  if(!container)return undefined;
  if(typeof container.emptySlotsCount==='number'&&Number.isSafeInteger(container.emptySlotsCount)){
   return container.emptySlotsCount;
  }
  if(typeof container.size==='number'&&typeof container.getItem==='function'){
   let free=0;
   for(let i=0;i<container.size;i++){
    if(!container.getItem(i))free++;
   }
   return free;
  }
 }catch{
  return undefined;
 }
 return undefined;
}

function snapshotTargetMeta(target:TellerCollectionTarget):TellerCollectionTargetMeta{
 return {
  kind:target.kind,
  key:target.key,
  label:target.label,
  quantity:target.quantity,
  icon:target.icon,
 };
}

function snapshotTargets(targets:readonly TellerCollectionTarget[]):TellerCollectionTarget[]{
 const out:TellerCollectionTarget[]=[];
 for(const target of targets){
  if(!Number.isSafeInteger(target.quantity)||target.quantity<=0)continue;
  out.push({
   kind:target.kind,
   key:String(target.key),
   label:plain(target.label)||KIND_INFO[target.kind].group,
   quantity:target.quantity,
   icon:target.icon,
   collect:target.collect,
  });
 }
 return out;
}

function summarizeTargets(targets:readonly TellerCollectionTarget[]):{
 coinsTotal:number;
 itemsTotal:number;
 auctionTotal:number;
 cacheTotal:number;
 trophyTotal:number;
 groupCounts:Record<TellerCollectionKind,number>;
 groupQuantities:Record<TellerCollectionKind,number>;
}{
 const groupCounts:Record<TellerCollectionKind,number>={
  earnings:0,recovery:0,request:0,auction:0,cache:0,trophy:0,
 };
 const groupQuantities:Record<TellerCollectionKind,number>={
  earnings:0,recovery:0,request:0,auction:0,cache:0,trophy:0,
 };
 for(const target of targets){
  groupCounts[target.kind]+=1;
  groupQuantities[target.kind]+=target.quantity;
 }
 return {
  coinsTotal:groupQuantities.earnings,
  itemsTotal:groupQuantities.recovery+groupQuantities.request,
  auctionTotal:groupQuantities.auction,
  cacheTotal:groupQuantities.cache,
  trophyTotal:groupQuantities.trophy,
  groupCounts,
  groupQuantities,
 };
}

function buildTellerListBody(
 targets:readonly TellerCollectionTarget[],
 freeSlots:number|undefined
):string[]{
 const freeSlotsText=freeSlots===undefined?'Unavailable':String(freeSlots);
 if(!targets.length){
  return [
   'You have nothing waiting to collect.',
   `Free inventory slots: ${freeSlotsText}`,
   'Lottery and Colosseum coins are paid automatically.',
  ];
 }
 const summary=summarizeTargets(targets);
 const lines:string[]=[`Free inventory slots: ${freeSlotsText}`];
 for(const kind of KIND_ORDER){
  const count=summary.groupCounts[kind];
  if(count<=0)continue;
  const qty=summary.groupQuantities[kind];
  if(kind==='earnings'){
   lines.push(`${KIND_INFO[kind].group}: ${formatTargetQuantity(kind,qty)}`);
  }else if(kind==='recovery'||kind==='request'){
   lines.push(`${KIND_INFO[kind].group}: ${count} (${formatTargetQuantity(kind,qty)})`);
  }else{
   lines.push(`${KIND_INFO[kind].group}: ${formatTargetQuantity(kind,qty)}`);
  }
 }
 lines.push('Lottery and Colosseum coins are paid automatically.');
 return lines;
}

function buildReviewLines(
 targets:readonly TellerCollectionTarget[],
 freeSlots:number|undefined,
 singleTarget?:TellerCollectionTarget
):string[]{
 const freeSlotsText=freeSlots===undefined?'Unavailable':String(freeSlots);
 const summary=summarizeTargets(targets);
 const lines:string[]=[];
 if(singleTarget){
  lines.push(`Reward: ${singleTarget.label} (${KIND_INFO[singleTarget.kind].group})`);
 }
 lines.push(`Free inventory slots: ${freeSlotsText}`);
 lines.push(`Coins: ${formatTargetQuantity('earnings',summary.coinsTotal)}`);
 lines.push(`Items: ${formatTargetQuantity('recovery',summary.itemsTotal)}`);
 if(summary.auctionTotal>0){
  lines.push(`Auction winnings: ${formatTargetQuantity('auction',summary.auctionTotal)}`);
 }
 if(summary.cacheTotal>0){
  lines.push(`Hunting caches: ${formatTargetQuantity('cache',summary.cacheTotal)}`);
 }
 if(summary.trophyTotal>0){
  lines.push(`Bounty trophies: ${formatTargetQuantity('trophy',summary.trophyTotal)}`);
 }
 if(!singleTarget){
  lines.push(`Entries to collect: ${targets.length}`);
 }
 lines.push('Anything that does not fit stays waiting safely for later.');
 return lines;
}

export async function runTellerCollection(
 targets:readonly TellerCollectionTarget[],
 valid:()=>boolean
):Promise<TellerCollectionRunResult>{
 const attempts:TellerCollectionAttempt[]=[];
 const skippedTargets:TellerCollectionTargetMeta[]=[];
 const kindCollected:Record<TellerCollectionKind,number>={
  earnings:0,recovery:0,request:0,auction:0,cache:0,trophy:0,
 };
 const kindTargetCounts:Record<TellerCollectionKind,number>={
  earnings:0,recovery:0,request:0,auction:0,cache:0,trophy:0,
 };
 let stoppedReason:'held'|'access-lost'|undefined;

 for(let i=0;i<targets.length;i++){
  const target=targets[i];
  const meta=snapshotTargetMeta(target);

  if(!valid()){
   stoppedReason='access-lost';
   for(let j=i;j<targets.length;j++){
    skippedTargets.push(snapshotTargetMeta(targets[j]));
   }
   break;
  }

  let result:TellerCollectionResult;
  try{
   result=await target.collect();
  }catch{
   result={status:'held',delivered:0};
  }

  const delivered=Number.isSafeInteger(result.delivered)&&result.delivered>0?result.delivered:0;
  const status=result.status;
  attempts.push({target:meta,status,delivered});
  if(delivered>0){
   kindCollected[meta.kind]+=delivered;
   kindTargetCounts[meta.kind]+=1;
  }

  if(status==='held'||status==='access-lost'){
   stoppedReason=status;
   for(let j=i+1;j<targets.length;j++){
    skippedTargets.push(snapshotTargetMeta(targets[j]));
   }
   break;
  }
 }

 return {
  attempts,
  skippedTargets,
  stoppedReason,
  coinsCollected:kindCollected.earnings,
  itemsCollected:kindCollected.recovery+kindCollected.request,
  kindCollected,
  kindTargetCounts,
 };
}

export function formatCollectionReceipt(run:TellerCollectionRunResult):{
 headline:string;
 lines:string[];
 chatMessage:string;
}{
 const lines:string[]=[];
 let headline='Collection complete.';
 if(run.stoppedReason==='access-lost'){
  headline='Collection stopped: teller access changed. Remaining rewards were not touched.';
 }else if(run.stoppedReason==='held'){
  headline='Collection stopped: a reward needs operator review. Remaining rewards were not touched.';
 }else if(run.attempts.some(a=>a.status==='waiting'||a.status==='partial'||a.status==='stale'||a.status==='unavailable')){
  headline='Collection finished. Uncollected rewards remain waiting safely.';
 }

 lines.push(headline);
 if(run.coinsCollected>0){
  lines.push(`Coins collected: ${formatTargetQuantity('earnings',run.coinsCollected)}`);
 }
 if(run.itemsCollected>0){
  lines.push(`Items collected: ${formatTargetQuantity('recovery',run.itemsCollected)}`);
 }
 if(run.kindCollected.auction>0){
  lines.push(`Auction winnings collected: ${formatTargetQuantity('auction',run.kindCollected.auction)}`);
 }
 if(run.kindCollected.cache>0){
  lines.push(`Hunting caches collected: ${formatTargetQuantity('cache',run.kindCollected.cache)}`);
 }
 if(run.kindCollected.trophy>0){
  lines.push(`Bounty trophies collected: ${formatTargetQuantity('trophy',run.kindCollected.trophy)}`);
 }

 const totalDeliveredUnits=
  run.coinsCollected+
  run.itemsCollected+
  run.kindCollected.auction+
  run.kindCollected.cache+
  run.kindCollected.trophy;
 if(totalDeliveredUnits===0){
  lines.push('Nothing was moved.');
 }

 for(const attempt of run.attempts){
  const label=attempt.target.label;
  if(attempt.status==='partial'){
   const left=Math.max(0,attempt.target.quantity-attempt.delivered);
   lines.push(`Partial: ${label} (${formatTargetQuantity(attempt.target.kind,attempt.delivered)} delivered, ${formatTargetQuantity(attempt.target.kind,left)} waiting)`);
  }else if(attempt.status==='waiting'){
   lines.push(`Waiting (no space): ${label}`);
  }else if(attempt.status==='unavailable'){
   lines.push(`Delivery unavailable (rewards remain saved): ${label}`);
  }else if(attempt.status==='stale'){
   lines.push(attempt.delivered>0
    ?`Changed after partial delivery: ${label} (${formatTargetQuantity(attempt.target.kind,attempt.delivered)} delivered)`
    :`Changed before claim: ${label}`);
  }else if(attempt.status==='held'){
   lines.push(attempt.delivered>0
    ?`Held for review after partial delivery: ${label} (${formatTargetQuantity(attempt.target.kind,attempt.delivered)} delivered)`
    :`Held for review: ${label}`);
  }else if(attempt.status==='access-lost'){
   lines.push(attempt.delivered>0
    ?`Stopped (access lost): ${label} (${formatTargetQuantity(attempt.target.kind,attempt.delivered)} delivered)`
    :`Stopped (access lost): ${label}`);
  }
 }

 if(run.skippedTargets.length>0){
  lines.push(`Not attempted: ${run.skippedTargets.length} remaining ${run.skippedTargets.length===1?'reward':'rewards'}`);
 }

 const chatParts:string[]=[];
 if(run.coinsCollected>0)chatParts.push(formatTargetQuantity('earnings',run.coinsCollected));
 if(run.itemsCollected>0)chatParts.push(formatTargetQuantity('recovery',run.itemsCollected));
 if(run.kindCollected.auction>0)chatParts.push(`${formatTargetQuantity('auction',run.kindCollected.auction)} (auction)`);
 if(run.kindCollected.cache>0)chatParts.push(`${formatTargetQuantity('cache',run.kindCollected.cache)} (cache)`);
 if(run.kindCollected.trophy>0)chatParts.push(`${formatTargetQuantity('trophy',run.kindCollected.trophy)} (trophy)`);
 const prefix=run.stoppedReason?'§e[Collections] ':'§a[Collections] ';
 const chatMessage=chatParts.length
  ?`${prefix}Collected ${chatParts.join(', ')}.${run.stoppedReason?' Stopped before remaining rewards.':''}`
  :`${run.stoppedReason?'§e':'§7'}[Collections] ${headline}`;

 return {headline,lines,chatMessage};
}

async function showReceipt(
 player:Player,
 platform:EconomyPlatform,
 account:string,
 token:number|undefined,
 run:TellerCollectionRunResult
):Promise<void>{
 const receipt=formatCollectionReceipt(run);
 const fullyClean=
  !run.stoppedReason&&
  run.attempts.some(a=>a.status==='collected')&&
  !run.attempts.some(a=>a.status==='held'||a.status==='partial');
 if(fullyClean){
  playTransactionSuccessFeedback(player,platform,{accountId:account});
 }
 if(player.isValid){
  player.sendMessage(receipt.chatMessage);
 }
 if(player.isValid&&SessionManager.isCurrent(player,token)&&platform.account(player)===account){
  await showMenu(player,{
   area:'Central Bank',
   screen:'Receipt',
   exit:'close',
   body:receipt.lines,
   buttons:[],
  });
 }
}

async function openTellerReadyToCollect(
 player:Player,
 platform:EconomyPlatform,
 options?:ReadyToCollectOptions
):Promise<void>{
 if(!player.isValid)return;
 if(!platform.bank.canUseTeller(player)){
  player.sendMessage('§eVisit an active downstairs Central Bank teller to collect rewards here.');
  return;
 }
 if(!SessionManager.acquire(player,'ready_to_collect')){
  player.sendMessage('§e[Central Bank] You already have an active menu open.');
  return;
 }
 const token=SessionManager.token(player);
 try{
  const account=platform.account(player);
  const valid=():boolean=>{
   try{
    return (
     player.isValid&&
     SessionManager.isCurrent(player,token)&&
     platform.account(player)===account&&
     platform.bank.canUseTeller(player)
    );
   }catch{
    return false;
   }
  };
  if(!valid())return;

  const listTargets=options?.listTargets??listTellerCollectionTargets;
  const quotedTargets=snapshotTargets(listTargets({player,platform,account,valid}));
  if(!valid())return;

  if(quotedTargets.length===0){
   await showMenu(player,{
    area:'Central Bank',
    screen:'Ready to collect',
    exit:'close',
    body:buildTellerListBody(quotedTargets,countFreeSlots(player)),
    buttons:[],
   });
   return;
  }

  let page=0;
  for(let iter=0;iter<MAX_MENU_ITERATIONS&&valid();iter++){
   const list=paginate(quotedTargets,page,ITEMS_PER_PAGE);
   page=list.page;
   const freeSlots=countFreeSlots(player);
   const collectAllDetail=`${quotedTargets.length} ${quotedTargets.length===1?'entry':'entries'} waiting`;

   type RowId='collect_all'|`row:${number}`;
   const buttons:MenuButton<RowId>[]=[
    {
     id:'collect_all',
     label:'Collect all',
     role:'primary',
     detail:collectAllDetail,
     icon:'textures/blocks/chest_front',
    },
    ...list.items.map((target,idx)=>({
     id:`row:${page*ITEMS_PER_PAGE+idx}` as RowId,
     label:target.label,
     detail:target.label===KIND_INFO[target.kind].group
      ?formatTargetQuantity(target.kind,target.quantity)
      :`${KIND_INFO[target.kind].group} · ${formatTargetQuantity(target.kind,target.quantity)}`,
     icon:target.icon??KIND_INFO[target.kind].icon,
    })),
   ];

   const response=await showMenu<RowId>(player,{
    area:'Central Bank',
    screen:'Ready to collect',
    exit:'close',
    pager:{page:list.page,pages:list.pages},
    body:buildTellerListBody(quotedTargets,freeSlots),
    buttons,
   });
   if(!valid()||response.kind!=='selected'||response.id==='exit')return;
   if(response.id==='previous'){page=Math.max(0,page-1);continue;}
   if(response.id==='next'){page=Math.min(list.pages-1,page+1);continue;}

   if(response.id==='collect_all'){
    if(!valid())return;
    const confirm=await showConfirm(player,{
     area:'Central Bank',
     screen:'Collect all',
     lines:buildReviewLines(quotedTargets,countFreeSlots(player)),
     confirmLabel:'Collect all',
     cancelLabel:WORDS.cancel,
    });
    if(confirm==='busy'||!valid())return;
    if(confirm!=='confirmed')continue;

    const run=await runTellerCollection(quotedTargets,valid);
    await showReceipt(player,platform,account,token,run);
    return;
   }

   if(response.id.startsWith('row:')){
    const idx=Number(response.id.slice(4));
    const target=Number.isSafeInteger(idx)?quotedTargets[idx]:undefined;
    if(!target)return;

    for(let detailIter=0;detailIter<MAX_MENU_ITERATIONS&&valid();detailIter++){
     const info=KIND_INFO[target.kind];
     const detailFreeSlots=countFreeSlots(player);
     const detail=await showMenu<'claim'>(player,{
      area:'Central Bank',
      screen:'Reward details',
      exit:'back',
      body:[
       `${info.group}: ${target.label}`,
       `Quantity: ${formatTargetQuantity(target.kind,target.quantity)}`,
       `Free inventory slots: ${detailFreeSlots===undefined?'Unavailable':detailFreeSlots}`,
       'Anything that does not fit stays waiting safely for later.',
      ],
      buttons:[{
       id:'claim',
       label:info.claimLabel,
       role:'primary',
       detail:formatTargetQuantity(target.kind,target.quantity),
       icon:target.icon??info.icon,
      }],
     });
     if(!valid()||detail.kind!=='selected')return;
     if(detail.id==='exit')break;
     if(detail.id!=='claim')return;

     if(!valid())return;
     const confirm=await showConfirm(player,{
      area:'Central Bank',
      screen:'Confirm claim',
      lines:buildReviewLines([target],countFreeSlots(player),target),
      confirmLabel:info.claimLabel,
      cancelLabel:WORDS.cancel,
     });
     if(confirm==='busy'||!valid())return;
     if(confirm!=='confirmed')continue;

     const run=await runTellerCollection([target],valid);
     await showReceipt(player,platform,account,token,run);
     return;
    }
   }
  }
 }catch(error){
  if(player.isValid)player.sendMessage('Could not load your collections. Reopen to try again.');
  console.warn('[Collections] '+String(error));
 }finally{
  if(SessionManager.isCurrent(player,token))SessionManager.release(player);
 }
}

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

async function openSourceLocalReadyToCollect(player:Player,platform:EconomyPlatform):Promise<void>{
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

export async function openReadyToCollect(
 player:Player,
 platform:EconomyPlatform,
 options?:ReadyToCollectOptions
):Promise<void>{
 if(options?.origin==='teller'){
  await openTellerReadyToCollect(player,platform,options);
  return;
 }
 await openSourceLocalReadyToCollect(player,platform);
}
