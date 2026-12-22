/**
 * Stock Bedrock Bounty Trophies and Hall of Fame presentation specs.
 * Pure, read-only builders: custody, gateway reads/writes, claim execution, and
 * observed-delivery recovery stay with the caller.
 */
import type {Player} from '@minecraft/server';
import type {TrophyRecord} from '../core/combat_trophies.js';
import type {HallOfFameEntry} from '../core/streak_powers.js';
import {itemIcon} from './item_presentation.js';
import {sanitizePlayerDisplayName} from './slayer_standings.js';
import {PAGE_SIZE,paginate,plain,showMenu,truncate,type MenuButton,type MenuSpec} from './ui/menu.js';

export type MenuExit='back'|'close'|'none';
export type BountyMenuReturn='back'|'closed';
export type BountyTrophyFriendlyStatus='Ready to collect'|'Held for review'|'Collected';
export type BountyTrophyListButtonId=`trophy:${string}`;
export type BountyTrophyDetailButtonId=`claim:${string}`|`check_saved:${string}`;
export type BountyHallListButtonId=`hall:${string}`;

export interface OpenBountyTrophyMenusOptions{
  readonly valid:()=>boolean;
  readonly list:()=>readonly BountyTrophyRow[];
  /** The caller owns the deferred native inventory operation. */
  readonly onClaim:(quoted:BountyTrophyRow)=>void|Promise<void>;
  readonly checkSaved:(quoted:BountyTrophyRow)=>void|Promise<void>;
  readonly exit:'back'|'close';
}

export interface OpenBountyHallMenusOptions{
  readonly valid:()=>boolean;
  readonly list:()=>readonly BountyHallRow[];
  readonly exit:'back'|'close';
}

export interface BountyTrophyRow{
  readonly key:string;
  readonly targetName:string;
  readonly status:TrophyRecord['status'];
  readonly hunterName?:string;
  readonly streak?:number;
  readonly timestamp?:number;
  readonly receiptId?:string;
}

export interface BountyTrophyListView{
  readonly spec:MenuSpec<BountyTrophyListButtonId>;
  readonly page:number;
  readonly pages:number;
  readonly visible:readonly BountyTrophyRow[];
  readonly rowKeys:readonly string[];
}

export interface BountyHallRow{
  readonly name:string;
  readonly entry:HallOfFameEntry;
}

export interface BountyHallListView{
  readonly spec:MenuSpec<BountyHallListButtonId>;
  readonly page:number;
  readonly pages:number;
  readonly visible:readonly BountyHallRow[];
  readonly rowKeys:readonly string[];
}

export const trophyRowButtonId=(key:string):BountyTrophyListButtonId=>`trophy:${key}`;
export const trophyClaimButtonId=(key:string):`claim:${string}`=>`claim:${key}`;
export const trophyCheckButtonId=(key:string):`check_saved:${string}`=>`check_saved:${key}`;
export const hallRowKey=(entry:Pick<HallOfFameEntry,'accountId'|'inductionId'>):string=>`${entry.accountId}:${entry.inductionId}`;
export const hallRowButtonId=(rowKey:string):BountyHallListButtonId=>`hall:${rowKey}`;

const TROPHY_STATUS_PRIORITY:Readonly<Record<TrophyRecord['status'],number>>={
  PENDING:0,
  HELD:1,
  INTENT:1,
  DELIVERED:2,
};

export function trophyStatusLabel(status:TrophyRecord['status']):BountyTrophyFriendlyStatus{
  switch(status){
    case 'PENDING':return 'Ready to collect';
    case 'INTENT':
    case 'HELD':return 'Held for review';
    case 'DELIVERED':return 'Collected';
  }
}

export function trophyStatusIcon(status:TrophyRecord['status']):string{
  switch(status){
    case 'PENDING':return itemIcon('minecraft:totem_of_undying');
    case 'INTENT':
    case 'HELD':return itemIcon('minecraft:recovery_compass');
    case 'DELIVERED':return itemIcon('minecraft:book');
  }
}

function sanitizeDisplay(raw:string|undefined|null):string{
  return sanitizePlayerDisplayName(plain(raw??''));
}

function resolveHallName(row:BountyHallRow):string{
  const primary=plain(row.name).trim();
  if(primary)return sanitizePlayerDisplayName(primary);
  return sanitizeDisplay(row.entry.displayName);
}

function formatUtcDate(timestamp:number):string{
  if(!Number.isSafeInteger(timestamp)||timestamp<0||timestamp>8640000000000000)return 'Unknown date';
  return `${new Date(timestamp).toISOString().slice(0,10)} UTC`;
}

/**
 * Pure stock MenuSpec builder for owner-filtered bounty trophies.
 * Prioritizes Ready to collect (PENDING), then Held for review (INTENT/HELD),
 * then Collected (DELIVERED), preserving caller order within each tier.
 */
export function buildBountyTrophyList(
  records:readonly BountyTrophyRow[],
  page=0,
  exit:MenuExit='close',
):BountyTrophyListView{
  const prioritized=[...records].sort(
    (a,b)=>TROPHY_STATUS_PRIORITY[a.status]-TROPHY_STATUS_PRIORITY[b.status],
  );
  const paged=paginate(prioritized,page,PAGE_SIZE);
  const buttons:MenuButton<BountyTrophyListButtonId>[]=paged.items.map(row=>({
    id:trophyRowButtonId(row.key),
    label:sanitizeDisplay(row.targetName),
    role:row.status==='PENDING'?'primary':'secondary',
    detail:trophyStatusLabel(row.status),
    icon:trophyStatusIcon(row.status),
  }));
  const body=prioritized.length
    ?[
        'Named vanilla heads commemorate successful hunts.',
        'Leave one free inventory slot to collect ready trophies here or at a bank teller.',
        'Held trophies only check your saved item and never re-issue automatically.',
      ]
    :[
        'No bounty trophies on record yet.',
        'Leave one free inventory slot to collect ready trophies here or at a bank teller.',
      ];
  const spec:MenuSpec<BountyTrophyListButtonId>={
    area:'Bounties',
    screen:'My bounty trophies',
    theme:'bounties',
    exit,
    pager:{page:paged.page,pages:paged.pages},
    summary:{
      caption:'Bounty trophies',
      headline:`${prioritized.length} on record`,
      note:'Leave one free inventory slot to collect here or at a bank teller.',
    },
    body,
    buttons,
  };
  return {
    spec,
    page:paged.page,
    pages:paged.pages,
    visible:paged.items,
    rowKeys:paged.items.map(row=>row.key),
  };
}

/**
 * Pure stock MenuSpec builder for a single bounty trophy detail screen.
 * Emits a per-row claim action only for PENDING, a read-only check-saved-delivery
 * review action for INTENT/HELD, and no action buttons for DELIVERED.
 */
export function buildBountyTrophyDetail(
  row:BountyTrophyRow,
  exit:MenuExit='back',
):MenuSpec<BountyTrophyDetailButtonId>{
  const target=sanitizeDisplay(row.targetName);
  const status=trophyStatusLabel(row.status);
  const facts:[string,string][]=[
    ['Target',target],
    ['Status',status],
  ];
  const body:string[]=[
    `Target: ${target}`,
    `Status: ${status}`,
  ];
  if(row.hunterName!==undefined&&plain(row.hunterName).trim().length>0){
    const hunter=sanitizeDisplay(row.hunterName);
    facts.push(['Hunter',hunter]);
    body.push(`Hunter: ${hunter}`);
  }
  if(typeof row.streak==='number'&&Number.isSafeInteger(row.streak)&&row.streak>=0){
    facts.push(['Target streak',String(row.streak)]);
    body.push(`Target streak: ${row.streak}`);
  }
  if(typeof row.timestamp==='number'&&Number.isSafeInteger(row.timestamp)&&row.timestamp>=0&&row.timestamp<=8640000000000000){
    const date=formatUtcDate(row.timestamp);
    facts.push(['Recorded date',date]);
    body.push(`Recorded date: ${date}`);
  }
  if(row.receiptId&&plain(row.receiptId).trim().length>0){
    const receipt=truncate(plain(row.receiptId),24);
    facts.push(['Receipt',receipt]);
    body.push(`Receipt: ${receipt}`);
  }

  const buttons:MenuButton<BountyTrophyDetailButtonId>[]=[];
  if(row.status==='PENDING'){
    body.push('Leave one free inventory slot to collect this trophy here or at a bank teller.');
    buttons.push({
      id:trophyClaimButtonId(row.key),
      label:'Collect trophy',
      role:'primary',
      detail:'Needs 1 free slot here or at teller',
      icon:trophyStatusIcon('PENDING'),
    });
  }else if(row.status==='INTENT'||row.status==='HELD'){
    body.push('Delivery is uncertain. Checking only verifies a saved item and never issues a second item automatically.');
    buttons.push({
      id:trophyCheckButtonId(row.key),
      label:'Check saved delivery',
      role:'secondary',
      detail:'Verify saved item only',
      icon:trophyStatusIcon(row.status),
    });
  }else{
    body.push('This trophy is already collected. No replacement item is issued.');
  }

  return {
    area:'Bounty trophy',
    screen:target,
    theme:'bounties',
    exit,
    summary:{caption:'Bounty trophy',headline:target,note:status},
    facts,
    body,
    buttons,
  };
}

/**
 * Pure read-only stock MenuSpec builder for validated persisted Hall of Fame rows.
 * Sorts most recent stored date first, includes offline players, and shows historical
 * receipts only with exact row IDs and Back/paging.
 */
export function buildBountyHallList(
  rows:readonly BountyHallRow[],
  page=0,
  exit:MenuExit='back',
):BountyHallListView{
  const sorted=[...rows].sort(
    (a,b)=>
      b.entry.timestamp-a.entry.timestamp||
      a.entry.accountId.localeCompare(b.entry.accountId)||
      a.entry.inductionId.localeCompare(b.entry.inductionId),
  );
  const paged=paginate(sorted,page,PAGE_SIZE);
  const hallIcon=itemIcon('minecraft:totem_of_undying');
  const buttons:MenuButton<BountyHallListButtonId>[]=paged.items.map(row=>{
    const key=hallRowKey(row.entry);
    return {
      id:hallRowButtonId(key),
      label:resolveHallName(row),
      detail:`#${row.entry.ascensionNumber} · ${row.entry.totalCoinsAwarded} coins · ${formatUtcDate(row.entry.timestamp)}`,
      icon:hallIcon,
    };
  });
  const body=[
    'Ten eligible wilderness bounty kills retire a streak. Latest induction per player; offline players included.',
    'Awards shown are historical receipts, not new payments.',
    ...(sorted.length===0?['No ascensions recorded yet.']:[]),
  ];
  const spec:MenuSpec<BountyHallListButtonId>={
    area:'Bounties',
    screen:'Hall of Fame',
    theme:'bounties',
    exit,
    pager:{page:paged.page,pages:paged.pages},
    summary:{
      caption:'Hall of Fame',
      headline:`${sorted.length} ${sorted.length===1?'inductee':'inductees'}`,
      note:'Historical receipts only.',
    },
    body,
    buttons,
  };
  return {
    spec,
    page:paged.page,
    pages:paged.pages,
    visible:paged.items,
    rowKeys:paged.items.map(row=>hallRowKey(row.entry)),
  };
}

/**
 * Pure read-only stock MenuSpec builder for a single Hall of Fame historical receipt.
 */
export function buildBountyHallDetail(
  row:BountyHallRow,
  exit:MenuExit='back',
):MenuSpec<never>{
  const playerName=resolveHallName(row);
  const entry=row.entry;
  const dateUtc=formatUtcDate(entry.timestamp);
  const facts:[string,string][]=[
    ['Player',playerName],
    ['Ascension',`#${entry.ascensionNumber}`],
    ['Retired streak',`${entry.streakRetired} kills`],
    ['Recorded date',dateUtc],
    ['Slayer kills',String(entry.slayerKillsTotal)],
    ['Treasury award',`${entry.treasuryRewardCoins} coins`],
    ['Civic bounty swept',`${entry.civicBountySweptCoins} coins`],
    ['Player bounty swept',`${entry.playerBountySweptCoins} coins`],
    ['Total recorded',`${entry.totalCoinsAwarded} coins`],
  ];
  const body=[
    `Player: ${playerName}`,
    `Ascension #${entry.ascensionNumber} · Retired streak: ${entry.streakRetired} kills`,
    `Recorded date: ${dateUtc}`,
    `Slayer kills on record: ${entry.slayerKillsTotal}`,
    `Historical receipt: ${entry.totalCoinsAwarded} coins (${entry.treasuryRewardCoins} treasury + ${entry.civicBountySweptCoins} civic + ${entry.playerBountySweptCoins} player bounty)`,
    'Historical receipt only; offline players included. Browsing issues no new payments.',
  ];
  return {
    area:'Hall of Fame',
    screen:playerName,
    theme:'bounties',
    exit,
    summary:{
      caption:`Ascension #${entry.ascensionNumber}`,
      headline:playerName,
      note:`${entry.totalCoinsAwarded} coins · ${dateUtc}`,
    },
    facts,
    body,
    buttons:[],
  };
}

const MAX_NAVIGATION_STEPS=50;

interface PagedListView<Row,ButtonId extends string>{
  readonly spec:MenuSpec<ButtonId>;
  readonly page:number;
  readonly pages:number;
  readonly visible:readonly Row[];
}

async function runPagedDetailRouter<Row,ListId extends string,DetailId extends string>(
  player:Player,
  options:{
    readonly valid:()=>boolean;
    readonly exit:'back'|'close';
    readonly buildList:(page:number)=>PagedListView<Row,ListId>;
    readonly rowButtonId:(row:Row)=>ListId;
    readonly buildDetail:(row:Row)=>MenuSpec<DetailId>;
    readonly onDetailAction?:(row:Row,actionId:DetailId)=>Promise<void>;
  },
):Promise<BountyMenuReturn>{
  let page=0;
  for(let step=0;step<MAX_NAVIGATION_STEPS;step++){
    if(!options.valid())return 'closed';
    const view=options.buildList(page);
    page=view.page;
    const listResult=await showMenu(player,view.spec);
    if(!options.valid()||listResult.kind!=='selected')return 'closed';
    if(listResult.id==='exit')return options.exit==='back'?'back':'closed';
    if(listResult.id==='previous'){page=Math.max(0,view.page-1);continue;}
    if(listResult.id==='next'){page=Math.min(view.pages-1,view.page+1);continue;}
    const selected=view.visible.find(row=>options.rowButtonId(row)===listResult.id);
    if(!selected)return 'closed';

    const detailResult=await showMenu(player,options.buildDetail(selected));
    if(!options.valid()||detailResult.kind!=='selected')return 'closed';
    if(detailResult.id==='exit')continue;
    if(detailResult.id==='previous'||detailResult.id==='next'||!options.onDetailAction)return 'closed';
    await options.onDetailAction(selected,detailResult.id);
    return 'closed';
  }
  return 'closed';
}

/**
 * Thin stock async router for owner-filtered bounty trophies (list <-> detail).
 * Re-checks session eligibility and visible key+status immediately before invoking
 * any custody callback so stale or mismatched selections cannot fire.
 */
export async function openBountyTrophyMenus(
  player:Player,
  options:OpenBountyTrophyMenusOptions,
):Promise<BountyMenuReturn>{
  return runPagedDetailRouter(player,{
    valid:options.valid,
    exit:options.exit,
    buildList:page=>buildBountyTrophyList(options.list(),page,options.exit),
    rowButtonId:row=>trophyRowButtonId(row.key),
    buildDetail:row=>buildBountyTrophyDetail(row,'back'),
    onDetailAction:async(selected,actionId)=>{
      if(!options.valid())return;
      const current=options.list().find(row=>row.key===selected.key);
      if(!current||current.status!==selected.status)return;
      if(selected.status==='PENDING'){
        if(actionId!==trophyClaimButtonId(selected.key))return;
        await options.onClaim(current);
        return;
      }
      if(selected.status==='INTENT'||selected.status==='HELD'){
        if(actionId!==trophyCheckButtonId(selected.key))return;
        await options.checkSaved(current);
      }
    },
  });
}

/**
 * Thin read-only stock async router for Hall of Fame list <-> detail browsing.
 */
export async function openBountyHallMenus(
  player:Player,
  options:OpenBountyHallMenusOptions,
):Promise<BountyMenuReturn>{
  return runPagedDetailRouter(player,{
    valid:options.valid,
    exit:options.exit,
    buildList:page=>buildBountyHallList(options.list(),page,options.exit),
    rowButtonId:row=>hallRowButtonId(hallRowKey(row.entry)),
    buildDetail:row=>buildBountyHallDetail(row,'back'),
  });
}
