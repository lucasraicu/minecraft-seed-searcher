import { chicagoCivilToUtcEpoch, parseDateKey, shiftDateKey, utcEpochToChicagoCivil } from './lottery_schedule.js';

export interface CrownItem {
  readonly typeId: string;
  readonly amount: number;
  readonly enchantments?: Readonly<Record<string, number>>;
  readonly potion?: 'weakness';
}
export interface CrownLot {
  readonly day: number;
  readonly name: string;
  readonly delivery: 'ITEMS' | 'BUNDLE';
  readonly items: readonly CrownItem[];
}
const item=(id:string,amount=1,enchantments?:Record<string,number>):CrownItem=>({typeId:`minecraft:${id}`,amount,...(enchantments?{enchantments}:{})});
export const CROWN_LOTS:readonly CrownLot[]=Object.freeze([
  {day:1,name:'Diamond Pickaxe',delivery:'ITEMS',items:[item('diamond_pickaxe',1,{efficiency:4,unbreaking:3})]},
  {day:2,name:'Master Angler’s Rod',delivery:'ITEMS',items:[item('fishing_rod',1,{luck_of_the_sea:3,lure:3,unbreaking:3,mending:1})]},
  {day:3,name:'The Equestrian Pack',delivery:'ITEMS',items:[item('diamond_horse_armor'),item('saddle')]},
  {day:4,name:'Private Vault',delivery:'ITEMS',items:[item('ender_chest',2)]},
  {day:5,name:'Sniper Bow',delivery:'ITEMS',items:[item('bow',1,{power:4,flame:1,infinity:1,unbreaking:3})]},
  {day:6,name:'Enchanting Bundle',delivery:'BUNDLE',items:[item('bookshelf',15),item('enchanting_table'),item('lapis_lazuli',48)]},
  {day:7,name:'Netherite Ingot',delivery:'ITEMS',items:[item('netherite_ingot')]},
  {day:8,name:'Gold Reserve',delivery:'ITEMS',items:[item('gold_block',8)]},
  {day:9,name:'Fortune III Book',delivery:'ITEMS',items:[item('enchanted_book',1,{fortune:3})]},
  {day:10,name:'Feather Falling Boots',delivery:'ITEMS',items:[item('diamond_boots',1,{feather_falling:4,unbreaking:3})]},
  {day:11,name:'Alchemist’s Bundle',delivery:'BUNDLE',items:[item('brewing_stand'),item('blaze_powder',8),item('nether_wart',8),item('fermented_spider_eye',8),item('gunpowder',8),item('glass_bottle',16)]},
  {day:12,name:'Ender Cache',delivery:'ITEMS',items:[item('ender_pearl',16),item('ender_pearl',16)]},
  {day:13,name:'Totem of Undying',delivery:'ITEMS',items:[item('totem_of_undying')]},
  {day:14,name:'Curing Pack',delivery:'ITEMS',items:[item('golden_apple',2),{typeId:'minecraft:splash_potion',amount:1,potion:'weakness'},{typeId:'minecraft:splash_potion',amount:1,potion:'weakness'}]},
  {day:15,name:'Automation Bundle',delivery:'BUNDLE',items:[item('hopper',8),item('observer',8),item('sticky_piston',8),item('repeater',8),item('comparator',8),item('redstone_block',8)]},
  {day:16,name:'Silk Touch Book',delivery:'ITEMS',items:[item('enchanted_book',1,{silk_touch:1})]},
  {day:17,name:'Tidal Striker',delivery:'ITEMS',items:[item('trident',1,{impaling:4,loyalty:3,unbreaking:3})]},
  {day:18,name:'Loyal Guardian Pack',delivery:'ITEMS',items:[item('wolf_armor'),item('armadillo_scute',32)]},
  {day:19,name:'Mending Book',delivery:'ITEMS',items:[item('enchanted_book',1,{mending:1})]},
  {day:20,name:'Nether Highway',delivery:'ITEMS',items:[item('blue_ice',64)]},
  {day:21,name:'Deep Diver’s Helmet',delivery:'ITEMS',items:[item('diamond_helmet',1,{respiration:3,aqua_affinity:1,unbreaking:3})]},
  {day:22,name:'Experience Reserve',delivery:'ITEMS',items:[item('experience_bottle',64)]},
  {day:23,name:'Enchanted Golden Apple',delivery:'ITEMS',items:[item('enchanted_golden_apple')]},
  {day:24,name:'Champion’s Blade',delivery:'ITEMS',items:[item('diamond_sword',1,{sharpness:5,looting:3,unbreaking:3,mending:1})]},
]);

export interface AuctionCalendarConfig {
  readonly calendarId: string;
  readonly firstChicagoDate: string;
  readonly configuredBy: string;
  readonly configuredAt: number;
}
export interface CrownAuctionState {
  readonly id: string;
  readonly recordType: 'AUCTION';
  readonly calendarId: string;
  readonly day: number;
  readonly startEpochMs: number;
  readonly scheduledEndEpochMs: number;
  /** Version2 retains21:30close; new version3 closes bidding at 22:00. */
  readonly timingPolicyVersion?:2|3;
  readonly settlementEpochMs?:number;
  endEpochMs: number;
  extensionsCount: number;
  revision: number;
  currentBid: number;
  highBidderAccountId: string | null;
  status: 'OPEN' | 'SETTLED' | 'NO_BIDS';
  settledAt?: number;
}
export interface CrownAuctionClaim {
  readonly id: string;
  readonly recordType: 'AUCTION_CLAIM';
  readonly auctionId: string;
  readonly winnerAccountId: string;
  readonly day: number;
  readonly winningBidAmount: number;
  readonly settledAt: number;
  readonly catalogVersion?:1;
  readonly rewardSpec?:string;
  status: 'PENDING' | 'DELIVERY_INTENT' | 'CLAIMED' | 'BLOCKED';
  operationId?: string;
  claimedAt?: number;
}
export function crownAuctionWindow(firstDate:string,day:number,timingPolicyVersion:2|3=2):{startEpochMs:number;endEpochMs:number;settlementEpochMs:number}{
  if(!Number.isInteger(day)||day<1||day>24)throw new Error('Auction day outside 24-day calendar');
  if(timingPolicyVersion!==2&&timingPolicyVersion!==3)throw Error('Unknown Crown auction timing policy');
  const date=parseDateKey(shiftDateKey(firstDate,day-1));
  return {startEpochMs:chicagoCivilToUtcEpoch(date.year,date.month,date.day,0,0).epochMs,
    endEpochMs:chicagoCivilToUtcEpoch(date.year,date.month,date.day,timingPolicyVersion===3?22:21,timingPolicyVersion===3?0:30).epochMs,
    settlementEpochMs:chicagoCivilToUtcEpoch(date.year,date.month,date.day,22,0).epochMs};
}
export function crownDayAt(firstDate:string,now:number):number|null{
  const key=utcEpochToChicagoCivil(now).dateKey;
  for(let day=1;day<=24;day++)if(shiftDateKey(firstDate,day-1)===key)return day;
  return null;
}
export function crownMinimumBid(current:number):number{
  if(!Number.isSafeInteger(current)||current<0)throw new Error('Invalid current auction bid');
  const result=current===0?10:current+Math.max(2,Math.ceil(current/20));
  if(!Number.isSafeInteger(result))throw new Error('Auction bid overflow');
  return result;
}
export function validateAuctionCalendar(value:unknown):AuctionCalendarConfig{
  if(!value||typeof value!=='object')throw new Error('Invalid auction calendar');
  const c=value as AuctionCalendarConfig;
  if(typeof c.calendarId!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(c.calendarId)||typeof c.configuredBy!=='string'||!c.configuredBy||
    !Number.isSafeInteger(c.configuredAt)||c.configuredAt<0)throw new Error('Invalid auction calendar identity');
  parseDateKey(c.firstChicagoDate);crownAuctionWindow(c.firstChicagoDate,24);
  return {...c};
}
export function validateCrownRecord(value:unknown):CrownAuctionState|CrownAuctionClaim{
  if(!value||typeof value!=='object')throw new Error('Invalid crown record');
  const r=value as CrownAuctionState|CrownAuctionClaim;
  if(typeof r.id!=='string'||!r.id||!Number.isSafeInteger(r.day)||r.day<1||r.day>24)throw new Error('Invalid crown record identity');
  if(r.recordType==='AUCTION'){
    const a=value as CrownAuctionState;
    for(const n of [a.startEpochMs,a.scheduledEndEpochMs,a.endEpochMs,a.extensionsCount,a.revision,a.currentBid])if(!Number.isSafeInteger(n)||n<0)throw new Error('Invalid auction integer');
    if(a.startEpochMs>=a.scheduledEndEpochMs||a.endEpochMs<a.scheduledEndEpochMs||a.endEpochMs>a.scheduledEndEpochMs+900000||
      a.extensionsCount>5||a.endEpochMs!==a.scheduledEndEpochMs+a.extensionsCount*180000||
      !['OPEN','SETTLED','NO_BIDS'].includes(a.status)||typeof a.calendarId!=='string'||!a.calendarId||
      (a.currentBid===0)!==(a.highBidderAccountId===null)||
      (a.highBidderAccountId!==null&&(typeof a.highBidderAccountId!=='string'||!a.highBidderAccountId)))throw new Error('Invalid auction state');
    if(a.status!=='OPEN'&&(!Number.isSafeInteger(a.settledAt)||a.settledAt!<a.endEpochMs))throw new Error('Invalid auction settlement time');
    if(a.timingPolicyVersion!==undefined) {
      const date=utcEpochToChicagoCivil(a.startEpochMs);
      if(![2,3].includes(a.timingPolicyVersion)||a.extensionsCount!==0||a.endEpochMs!==a.scheduledEndEpochMs||
        a.endEpochMs!==chicagoCivilToUtcEpoch(date.year,date.month,date.day,a.timingPolicyVersion===3?22:21,a.timingPolicyVersion===3?0:30).epochMs||
        a.settlementEpochMs!==chicagoCivilToUtcEpoch(date.year,date.month,date.day,22,0).epochMs||
        (a.status!=='OPEN'&&a.settledAt!<a.settlementEpochMs))throw new Error('Invalid hard-close auction timing');
    }
    return {...a};
  }
  if(r.recordType==='AUCTION_CLAIM'){
    const c=value as CrownAuctionClaim;
    if(typeof c.auctionId!=='string'||!c.auctionId||typeof c.winnerAccountId!=='string'||!c.winnerAccountId||
      !Number.isSafeInteger(c.winningBidAmount)||c.winningBidAmount<10||!Number.isSafeInteger(c.settledAt)||c.settledAt<0||
      !['PENDING','DELIVERY_INTENT','CLAIMED','BLOCKED'].includes(c.status))throw new Error('Invalid auction claim');
    if(c.status!=='PENDING'&&(typeof c.operationId!=='string'||!c.operationId))throw new Error('Auction claim missing operation evidence');
    if(c.catalogVersion!==undefined&&(c.catalogVersion!==1||typeof c.rewardSpec!=='string'||c.rewardSpec.length>5000))throw new Error('Invalid claim catalog binding');
    if(c.status==='CLAIMED'&&(!Number.isSafeInteger(c.claimedAt)||c.claimedAt!<c.settledAt))throw new Error('Invalid auction claim time');
    return {...c};
  }
  throw new Error('Unknown Crown record type');
}
