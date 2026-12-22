import {truncate,LABEL_MAX} from './ui/menu.js';
import {HUNTING_CACHE_ITEMS,cacheChestContents,type HuntingCacheItem} from '../core/weekly_cache.js';
import {UNSHARED_FEE_SOURCES,WEALTH_SHARE_PERCENT,type CollectedSource} from '../core/weekly_fees.js';
import type {TeamRole} from '../core/teams.js';
import type {BasePlot} from '../core/team_bases.js';

/**
 * Teams screen text and numbers (Stage 8). Presentation only: every rule stays in
 * core/teams.ts, core/team_bases.ts and core/weekly_cache.ts.
 *
 * core/teams.ts keeps these limits as private literals. They are mirrored here for
 * display and pinned to the engine's behaviour by tests/gameplay/teams_screens_test.ts,
 * so a rule change there fails the parity test instead of showing a stale number.
 */
export const TEAM_RULES={
 maxMembers:4,
 baseSlots:2,
 nameMax:32,
 tagMax:6,
 responseDays:7,
 graceHours:24,
 switchCooldownHours:24,
 killCreditHours:24,
 ownerAbsenceDays:14,
 /** Saturday roster lock, from core/competitive_policy.ts eveningWindow (warningAt). */
 rosterLock:'from Saturday 21:45 Chicago until standings are verified (until midnight before competition launches)',
 /** Weekly cutoff, from core/competitive_policy.ts competitionWeek (cutoffAt). */
 weeklyCutoff:'Saturday 22:00 Chicago',
} as const;
/** Rows per page in every Teams list (the page size Teams has always used). */
export const TEAMS_PAGE_SIZE=6;
/** Unread notices shown on one screen; core acknowledges at most sixteen at once. */
export const NOTICES_SHOWN=8;
/** Longest Team Chat message (a Teams UI limit, not a core rule). */
export const TEAM_CHAT_MAX=160;
const TICKS_PER_MINUTE=1200;
/** Potion duration of Hunting Cache potions, from HUNTING_CACHE_CATALOG / chest catalog. */
export const CACHE_POTION_TICKS=3600;

/** Item art the vanilla RP (or economy_rp for hunting_cache) provides. */
export const TEAM_ICONS={
 team:'textures/items/banner_pattern',
 chat:'textures/items/map_empty',
 invite:'textures/items/map_filled',
 applications:'textures/items/book_enchanted',
 standings:'textures/items/gold_ingot',
 title:'textures/items/nether_star',
 cache:'textures/items/hunting_cache',
 notices:'textures/items/map_empty',
 profile:'textures/items/diamond_chestplate',
 rules:'textures/items/book_normal',
 browse:'textures/items/map_empty',
 player:'textures/items/map_empty',
 owner:'textures/items/diamond_chestplate',
 member:'textures/items/iron_chestplate',
 leadership:'textures/items/nether_star',
 base:'textures/items/map_filled',
 decline:'textures/items/map_empty',
 operator:'textures/items/compass_item',
 wealth:'textures/items/gold_ingot',
 wilderness:'textures/items/iron_sword',
 merchant:'textures/items/emerald',
 hunter:'textures/items/bow_standby',
} as const;
export function titleIcon(title:string):string{
 return title==='Merchant Champion'?TEAM_ICONS.wealth:title==='Wilderness Champion'?TEAM_ICONS.wilderness:
  title==='Top Merchant'?TEAM_ICONS.merchant:title==='Top Hunter'?TEAM_ICONS.hunter:TEAM_ICONS.title;
}

export const plural=(count:number,word:string,many=word+'s')=>`${count} ${count===1?word:many}`;
/** "Owner", "Officer", "Member". */
export const roleName=(role:TeamRole|undefined)=>{const r=role??'MEMBER';return r.charAt(0)+r.slice(1).toLowerCase();};
export const membersOf=(count:number)=>`${count} of ${TEAM_RULES.maxMembers} members`;
/** Fit "name · suffix" into one button line by shortening the name, never the number. */
export function fitLabel(name:string,suffix:string,max=LABEL_MAX):string{
 const tail=suffix?` · ${suffix}`:'';
 return truncate(name,Math.max(4,max-Array.from(tail).length))+tail;
}
/** "3 days", "5 hours", "30 minutes" (rounded up, like the grace reminder). */
export const timeLeft=(until:number,now:number)=>{
 const minutes=Math.max(0,Math.ceil((until-now)/60_000));
 return minutes>2*24*60?plural(Math.ceil(minutes/1440),'day'):minutes>60?plural(Math.ceil(minutes/60),'hour'):plural(minutes,'minute');
};

/** What joining/creating does to the player's solo land. Short lines, key facts first. */
export function soloBaseLines(plots:readonly BasePlot[],name:(plot:BasePlot)=>string,teamBases?:number,ifAccepted=false):string[]{
 const lines=plots.length
  ?[...plots.map(plot=>`Your solo base: ${name(plot)} · ${plot.published?'published':'private'}`),
   `${ifAccepted?'If accepted, it is unclaimed':'Unclaimed'} in ${TEAM_RULES.graceHours} hours unless the team reclaims it. After that anyone may build there and open its chests.`]
  :['No solo base to unclaim. Team bases are shared with teammates.'];
 if(teamBases!==undefined){
  lines.push(`Team base slots: ${teamBases} of ${TEAM_RULES.baseSlots} used`);
  if(plots.length&&teamBases>=TEAM_RULES.baseSlots)lines.push('Both slots are full; free one before you can reclaim.');
 }
 return lines;
}

const ITEM_NAMES:Readonly<Record<string,readonly [string,string]>>={
 'minecraft:arrow':['arrow','arrows'],'minecraft:cooked_beef':['cooked beef','cooked beef'],'minecraft:web':['cobweb','cobwebs'],
 'minecraft:golden_apple':['golden apple','golden apples'],'minecraft:shield':['shield','shields'],
 'potion:Regeneration':['Regeneration potion','Regeneration potions'],
 'potion:Swiftness':['Swiftness I potion','Swiftness I potions'],'potion:FireResistance':['Fire Resistance potion','Fire Resistance potions'],
};
/** Totals per item, in catalogue order, from the actual prize catalogue. */
export function cacheTotals(items:readonly HuntingCacheItem[]):Array<{name:string;count:number}>{
 const totals=new Map<string,number>();
 for(const item of items){const key=item.potion?'potion:'+item.potion:item.typeId;totals.set(key,(totals.get(key)??0)+item.amount);}
 return [...totals].map(([key,count])=>{const names=ITEM_NAMES[key]??[key.replace(/^minecraft:/,''),key.replace(/^minecraft:/,'')];return {name:count===1?names[0]:names[1],count};});
}
const joinList=(parts:string[])=>parts.length<2?parts.join(''):parts.slice(0,-1).join(', ')+' and '+parts[parts.length-1];
export const cachePotionMinutes=()=>CACHE_POTION_TICKS/TICKS_PER_MINUTE;
/** Contents of a team-chest cache for `size` winning members, from cacheChestContents. */
export function chestCacheContents(size:number,items=cacheChestContents(size)):string{
 return joinList(cacheTotals(items).map(row=>`${row.count} ${row.name}`))+'.';
}
/** Contents and free slots of a whole (legacy) cache, from HUNTING_CACHE_ITEMS. */
export function wholeCacheContents():{text:string;slots:number}{
 return {text:joinList(cacheTotals(HUNTING_CACHE_ITEMS).map(row=>`${row.count} ${row.name}`))+'.',slots:HUNTING_CACHE_ITEMS.length};
}

const UNSHARED_LABELS:Readonly<Partial<Record<CollectedSource,string>>>={
 ticket:'lottery tickets',
 templatePurchase:'templates',
 crownPeek:'crown peeks',
};

/** Team rules screen: Roster, Leadership, Bases and Weekly Crowns. */
export function teamRuleLines():string[]{
 const r=TEAM_RULES;
 const excluded=joinList(UNSHARED_FEE_SOURCES.map(source=>UNSHARED_LABELS[source]??source));
 return [
  'Roster',
  `• Up to ${r.maxMembers} members (name up to ${r.nameMax}, optional tag up to ${r.tagMax}). Bank accounts stay personal.`,
  `• Invitations and applications last ${r.responseDays} days.`,
  `• After leaving: ${r.switchCooldownHours}-hour team-switch cooldown; no kill credit between former teammates for ${r.killCreditHours} hours.`,
  `• Roster locked ${r.rosterLock}, and while in combat, arena or conflicting hunts.`,
  '',
  'Leadership',
  '• Owners manage roles and transfer ownership. Officers invite, review applications and remove members.',
  `• Owner away ${r.ownerAbsenceDays} days and offline: the senior eligible teammate may claim leadership; the old owner becomes an officer.`,
  '• Multi-member owners must transfer leadership before leaving; solo owners disband the team.',
  '',
  'Bases',
  `• ${r.baseSlots} team base slots. Solo bases are unclaimed ${r.graceHours} hours after joining unless reclaimed by the team.`,
  '• Reclaimed team bases start unpublished.',
  '',
  'Weekly Crowns',
  `• Standings freeze ${r.weeklyCutoff}. All tied teams and players win; current balances never replace a held or missing freeze.`,
  `• Wealth Crown (Merchant Champion): splits ${WEALTH_SHARE_PERCENT}% of eligible weekly fees (excludes ${excluded}) from available Royal Treasury across winning members, plus 0% market tax until the next cutoff.`,
  `• Wilderness Crown (Wilderness Champion): awards one Team Hunting Cache (${chestCacheContents(1).replace(/\.$/,'')} per winning member) to place inside a team base.`,
  '• Top Merchant & Top Hunter: top individual verified wealth and eligible wilderness kills earn titles until the next cutoff.',
 ];
}
