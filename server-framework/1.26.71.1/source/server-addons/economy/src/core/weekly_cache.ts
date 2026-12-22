import {FinancialGateway,type FinancialDraft} from './financial_gateway.js';
import {TeamService,readTeamInDraft} from './teams.js';
import {parseDateKey} from './lottery_schedule.js';
export interface HuntingCacheItem {readonly typeId:string;readonly amount:number;readonly potion?:'Regeneration'|'Swiftness'|'FireResistance';}
/** Server-created prizes, never a withdrawal from player escrow or a bundle. */
export const HUNTING_CACHE_ITEMS:readonly HuntingCacheItem[]=Object.freeze([
  ...Array.from({length:4},()=>({typeId:'minecraft:arrow',amount:64})),
  ...Array.from({length:2},()=>({typeId:'minecraft:cooked_beef',amount:64})),
  ...Array.from({length:4},()=>({typeId:'minecraft:shield',amount:1})),
  ...Array.from({length:4},()=>({typeId:'minecraft:potion',amount:1,potion:'Swiftness' as const})),
  ...Array.from({length:4},()=>({typeId:'minecraft:potion',amount:1,potion:'FireResistance' as const})),
  {typeId:'minecraft:web',amount:16},
].map(item=>Object.freeze(item)));
export const HUNTING_CACHE_CATALOG=JSON.stringify({version:1,source:'SERVER_WEEKLY_PRIZE',items:HUNTING_CACHE_ITEMS,potionDurationTicks:3600});
export function cacheChestContents(size:number):HuntingCacheItem[]{
  return teamChestContents(size,3);
}
function teamChestContents(size:number,version:2|3):HuntingCacheItem[]{
  if(!Number.isInteger(size)||size<1||size>4)throw Error('Invalid winning team size');
  const contents:HuntingCacheItem[]=[];
  const portions=version===2?32:64;
  for(const [id,perPlayer,stack] of [['arrow',portions,64],['cooked_beef',portions,64],['web',portions/4,64],['golden_apple',2,64],['shield',1,1]] as const){
    for(let count=perPlayer*size;count>0;count-=stack)contents.push({typeId:'minecraft:'+id,amount:Math.min(stack,count)});
  }
  const potions=version===2?['Swiftness','FireResistance'] as const:['Regeneration','Swiftness','FireResistance'] as const;
  for(const potion of potions)for(let i=0;i<size;i++)contents.push({typeId:'minecraft:potion',amount:1,potion});
  return contents;
}
const chestCatalog=(size:number,version:2|3)=>version===2?
  JSON.stringify({version,items:teamChestContents(size,version),potionDurationTicks:3600}):
  JSON.stringify({version,items:teamChestContents(size,version)});
export function awardedCacheChestContents(record:HuntingCacheRecord):HuntingCacheItem[]{
  if(record.format==='TEAM_CHEST'){
    for(const version of [2,3] as const){
      if(record.catalog===chestCatalog(record.members.length,version))return teamChestContents(record.members.length,version);
    }
  }
  throw Error('Invalid saved team-chest catalog');
}
export interface ChestTarget {dimension:string;x:number;y:number;z:number;}
export interface HuntingCacheRecord {
  version:1;id:string;weekKey:string;teamId:string;teamName:string;leader:string;members:string[];recipient:string;
  format?:'TEAM_CHEST';placement?:{owner:string;target:ChestTarget;verified?:true};
  createdAt:number;revision:number;catalog:string;indexedRecipients:string[];status:'PENDING'|'INTENT'|'HELD'|'COLLECTED'|'PLACING'|'DELIVERED';
  deliveryManifest?:string;deliveredAt?:number;assignment?:{operator:string;reason:string;at:number};
  /** One staff return of an unplaced token from a player who left the winning team. DONE is final. */
  custodyRecovery?:CacheCustodyRecovery;
}
export interface CacheCustodyRecovery {operator:string;reason:string;at:number;from:string;to:string;phase:'INTENT'|'REMOVED'|'DONE'|'HELD';
  /** Form of the token proven in the holder's inventory when the intent was saved. */
  proven?:'LOCKED'|'LEGACY';}
/** PRESENT: exactly one matching token, in the form returned. ABSENT: the holder is online and readable with no token of this id.
 * UNKNOWN: offline, unreadable, altered, duplicated or otherwise unprovable custody. */
export type CacheCustody={state:'PRESENT';form:'LOCKED'|'LEGACY'}|{state:'ABSENT'}|{state:'UNKNOWN'};
/** Native custody port. custody/receiverHolds/elsewhere observe; remove/deliver write once with readback. */
export interface CacheCustodyPort {
  custody():CacheCustody;receiverHolds():boolean;
  /** True when any other observable inventory holds a token of this id, or when that cannot be ruled out. */
  elsewhere():boolean;
  remove():'REMOVED'|'NOT_REMOVED'|'AMBIGUOUS';deliver():'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS';
}
export interface HuntingCachePlan {
  readonly awardId:string;readonly recipient:string;readonly revision:number;readonly catalog:string;
  readonly manifest:string;readonly hasCapacity:boolean;readonly nativeQualified:boolean;
  deliver():'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS';
}
const PAGE=16,index=(owner:string)=>`competition:cache_inbox:${owner}`,pageKey=(owner:string,page:number)=>`${index(owner)}:${page}`;
const cacheId=(week:string,team:string)=>`competition:cache:${week}:${team}`;
const account=(id:string)=>{if(typeof id!=='string'||!/^[-a-zA-Z0-9_:./]{1,160}$/.test(id))throw Error('Invalid cache account/team identity');};
const time=(now:number)=>{if(!Number.isSafeInteger(now)||now<0)throw Error('Invalid cache timestamp');};
function validate(record:HuntingCacheRecord|undefined,id:string):HuntingCacheRecord {
  if(!record)throw Error('Hunting cache entitlement is unavailable');parseDateKey(record.weekKey);account(record.teamId);account(record.leader);account(record.recipient);time(record.createdAt);
  if(record.version!==1||record.id!==id||id!==cacheId(record.weekKey,record.teamId)||(record.format!==undefined&&record.format!=='TEAM_CHEST')||(!record.format&&record.catalog!==HUNTING_CACHE_CATALOG)||
    typeof record.teamName!=='string'||!record.teamName||record.teamName.length>32||!Number.isSafeInteger(record.revision)||record.revision<1||
    !Array.isArray(record.members)||record.members.length<1||record.members.length>4||new Set(record.members).size!==record.members.length||
    !record.members.includes(record.leader)||(!record.format&&!record.members.includes(record.recipient))||!Array.isArray(record.indexedRecipients)||record.indexedRecipients.length>4||
    new Set(record.indexedRecipients).size!==record.indexedRecipients.length||(!record.format&&!record.indexedRecipients.includes(record.recipient))||record.indexedRecipients.some(id=>!record.members.includes(id))||
    !(record.format?['PENDING','INTENT','HELD','COLLECTED','PLACING','DELIVERED']:['PENDING','INTENT','HELD','DELIVERED']).includes(record.status))throw Error('Invalid hunting cache entitlement');
  record.members.forEach(account);
  if(record.placement){
    const t=record.placement.target;account(record.placement.owner);
    if(record.format!=='TEAM_CHEST'||!['PLACING','DELIVERED'].includes(record.status)||!t||!['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(t.dimension)||
      ![t.x,t.y,t.z].every(Number.isSafeInteger)||Math.abs(t.x)>30000000||Math.abs(t.z)>30000000||Math.abs(t.y)>2048)throw Error('Invalid saved cache chest position');
  }else if(record.status==='PLACING'||record.format&&record.status==='DELIVERED')throw Error('Missing cache chest placement');

  if(record.deliveryManifest!==undefined&&(typeof record.deliveryManifest!=='string'||!record.deliveryManifest||record.deliveryManifest.length>14000))throw Error('Invalid cache delivery manifest');
  if(record.status!=='PENDING'&&!record.deliveryManifest)throw Error('Cache delivery intent is missing');
  if(record.status==='DELIVERED'){time(record.deliveredAt!);if(record.deliveredAt!<record.createdAt)throw Error('Invalid cache completion time');}
  else if(record.deliveredAt!==undefined)throw Error('Unfinished cache has a completion time');
  if(record.assignment){account(record.assignment.operator);time(record.assignment.at);if(typeof record.assignment.reason!=='string'||!record.assignment.reason||record.assignment.reason.length>200)throw Error('Invalid operator cache reassignment evidence');}
  if(record.custodyRecovery!==undefined){
    const r=record.custodyRecovery;
    if(!r||record.format!=='TEAM_CHEST'||!['INTENT','REMOVED','DONE','HELD'].includes(r.phase)||typeof r.reason!=='string'||!r.reason||r.reason.length>200||r.from===r.to
      )throw Error('Invalid cache custody recovery evidence');
    account(r.operator);account(r.from);account(r.to);time(r.at);
    if(r.proven!==undefined&&r.proven!=='LOCKED'&&r.proven!=='LEGACY')throw Error('Invalid cache custody recovery evidence');
    if(r.phase==='DONE'&&record.recipient!==r.to)throw Error('Invalid cache custody recovery evidence');
    if(r.phase!=='DONE'&&!['COLLECTED'].includes(record.status))throw Error('Cache custody recovery requires an unplaced token');
  }
  if(record.format==='TEAM_CHEST')awardedCacheChestContents(record);
  return record;
}
function count(value:{count:number}|undefined):number {
  const total=value?.count??0;if(!Number.isSafeInteger(total)||total<0)throw Error('Invalid cache inbox directory');return total;
}
function appendRecipient(draft:FinancialDraft,owner:string,id:string):void {
  account(owner);const total=count(draft.data<{count:number}>(index(owner))),page=Math.floor(total/PAGE),key=pageKey(owner,page);
  const ids=draft.data<{ids:string[]}>(key)?.ids??[];
  if(!Array.isArray(ids)||ids.length!==total%PAGE||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length||ids.includes(id))throw Error('Invalid cache inbox page');
  if(!Number.isSafeInteger(total+1))throw Error('Cache inbox overflow');
  draft.state(key,{ids:[...ids,id]});draft.state(index(owner),{count:total+1});
}
export function queueHuntingCache(draft:FinancialDraft,input:{weekKey:string;teamId:string;teamName:string;leader:string;members:string[];createdAt:number;format?:'TEAM_CHEST'}):void {
  const id=cacheId(input.weekKey,input.teamId);
  if(draft.hold(id))throw Error('Weekly team cache already exists');
  const record=validate({...input,version:1,id,recipient:input.leader,indexedRecipients:[input.leader],revision:1,catalog:input.format?chestCatalog(input.members.length,3):HUNTING_CACHE_CATALOG,status:'PENDING'},id);
  draft.state(id,record);appendRecipient(draft,record.recipient,id);
  if(record.format)appendRecipient(draft,'cacheTeam/'+record.teamId,id);
}
export class WeeklyHuntingCaches<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>){}
  record(id:string):HuntingCacheRecord {return validate(this.gateway.read<HuntingCacheRecord>(id),id);}
  /** Explicit menu paging only. No per-tick load of historical cache records. */
  page(owner:string,page=0):{page:number;pages:number;records:HuntingCacheRecord[]} {
    account(owner);if(!Number.isSafeInteger(page)||page<0)throw Error('Invalid cache page');
    const total=count(this.gateway.read<{count:number}>(index(owner))),pages=Math.ceil(total/PAGE);
    if(page>=pages)return {page,pages,records:[]};
    const ids=this.gateway.read<{ids:string[]}>(pageKey(owner,page))?.ids;
    if(!Array.isArray(ids)||ids.length!==Math.min(PAGE,total-page*PAGE)||new Set(ids).size!==ids.length)throw Error('Cache inbox page missing or corrupt');
    return {page,pages,records:ids.map(id=>this.record(id)).filter(r=>(r.recipient===owner||r.leader===owner)&&r.status!=='DELIVERED')};
  }
  canCollect(record:HuntingCacheRecord,actor:string):boolean{
    if(!record.format)return actor===record.recipient;
    if(record.status!=='PENDING')return actor===record.recipient;
    if(record.assignment)return actor===record.recipient;
    return !!new TeamService(this.gateway,()=>false).team(record.teamId)?.members.some(m=>m.accountId===actor&&m.role!=='MEMBER');
  }
  /** Team and personal indexes also cover newly promoted officers and old saved awards. */
  availablePage(owner:string,page=0):{page:number;pages:number;records:HuntingCacheRecord[]}{
    const team=new TeamService(this.gateway,()=>false).member(owner).teamId;
    const personalPages=Math.ceil(count(this.gateway.read<{count:number}>(index(owner)))/PAGE);
    const teamIndex=team?'cacheTeam/'+team:undefined;
    const teamCount=teamIndex?count(this.gateway.read<{count:number}>(index(teamIndex))):0;
    const teamPages=Math.ceil(teamCount/PAGE),pages=personalPages+teamPages;
    if(!Number.isSafeInteger(page)||page<0)throw Error('Invalid cache page');
    if(page>=pages)return {page,pages,records:[]};
    if(teamIndex&&page<teamPages){
      const ids=this.gateway.read<{ids:string[]}>(pageKey(teamIndex,page))?.ids;
      if(!Array.isArray(ids)||ids.length!==Math.min(PAGE,teamCount-page*PAGE)||new Set(ids).size!==ids.length)throw Error('Team cache index unavailable');
      return {page,pages,records:ids.map(id=>this.record(id)).filter(r=>r.teamId===team&&r.format&&['PENDING','INTENT','HELD'].includes(r.status)&&this.canCollect(r,owner))};
    }
    const personal=this.page(owner,page-teamPages);
    return {page,pages,records:personal.records.filter(r=>!r.format||(r.teamId!==team&&this.canCollect(r,owner)))};
  }
  assign(actor:string,id:string,recipient:string,expectedRevision:number,now:number,operator?:{reason:string;assertAuthorized:()=>void}):void {
    time(now);account(actor);account(recipient);if(operator)operator.assertAuthorized();
    const current=this.record(id);
    if(current.status!=='PENDING'||current.revision!==expectedRevision||!current.members.includes(recipient)||(!operator&&actor!==current.leader))throw Error('Only the snapshot leader may designate a snapshot member before delivery');
    if(operator&&(typeof operator.reason!=='string'||!operator.reason.trim()||operator.reason.trim().length>200))throw Error('Record a short operator reassignment reason');
    const issuer=`cache_assignment:${actor}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{id,recipient,expectedRevision},now},draft=>{
      if(operator)operator.assertAuthorized();draft.account(actor);
      const record=validate(draft.data<HuntingCacheRecord>(id),id);
      if(record.status!=='PENDING'||record.revision!==expectedRevision||(!operator&&actor!==record.leader)||!record.members.includes(recipient))throw Error('Cache assignment changed; reopen the menu');
      if(record.recipient!==recipient){record.recipient=recipient;if(!record.indexedRecipients.includes(recipient)){appendRecipient(draft,recipient,id);record.indexedRecipients.push(recipient);}}
      if(operator)record.assignment={operator:actor,reason:operator.reason.trim(),at:now};
      record.revision++;draft.state(id,record);return {assigned:true};
    });
  }
  claim(owner:string,id:string,plan:HuntingCachePlan,now:number):HuntingCacheRecord['status'] {
    time(now);const current=this.record(id);
    if(!this.canCollect(current,owner))throw Error('This cache requires its assigned collector or a winning team officer');
    if(current.status!=='PENDING')return current.status;
    if(!plan.nativeQualified)throw Error('Native hunting-cache delivery is not qualified');
    if(plan.awardId!==id||plan.recipient!==owner||plan.revision!==current.revision||plan.catalog!==current.catalog||
      typeof plan.manifest!=='string'||!plan.manifest||plan.manifest.length>14000)throw Error('Cache preparation does not match the saved entitlement');
    if(!plan.hasCapacity)return 'PENDING';
    const issuer=`cache_claim:${id}`,sequence=this.gateway.nextSequence(issuer);
    this.gateway.transact({issuer,sequence,body:{intent:true,revision:current.revision},now},draft=>{
      draft.account(owner);const record=validate(draft.data<HuntingCacheRecord>(id),id);
      if(record.status!=='PENDING'||record.revision!==current.revision)throw Error('Cache changed before delivery');
      if(record.format&&!record.assignment){
        if(!readTeamInDraft(draft,record.teamId).members.some(m=>m.accountId===owner&&m.role!=='MEMBER'))throw Error('Winning team officer required');
      }else if(record.recipient!==owner)throw Error('Cache collector changed');
      record.recipient=owner;
      record.status='INTENT';record.deliveryManifest=plan.manifest;record.revision++;draft.state(id,record);return {intent:true};
    });
    let outcome:'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS'='AMBIGUOUS';try{outcome=plan.deliver();}catch{/* Held; do not repeat a possibly completed native write. */}
    return this.gateway.transact({issuer,sequence:sequence+1,body:{outcome},now},draft=>{
      const record=validate(draft.data<HuntingCacheRecord>(id),id);
      if(record.status!=='INTENT'||record.deliveryManifest!==plan.manifest||record.recipient!==owner)throw Error('Cache delivery intent changed');
      record.status=outcome==='DELIVERED'?(record.format?'COLLECTED':'DELIVERED'):outcome==='NOT_DELIVERED'?'PENDING':'HELD';
      if(record.status==='DELIVERED')record.deliveredAt=now;
      if(record.status==='PENDING')delete record.deliveryManifest;
      record.revision++;draft.state(id,record);return {status:record.status};
    }).status;
  }
  place(actor:string,id:string,target:ChestTarget,now:number,port:{guard:()=>void;fill:()=>void;verify:()=>boolean;consume:()=>void}):void{
    const record=this.record(id);
    if(!record.format||!['COLLECTED','PLACING'].includes(record.status))throw Error('This Hunting Cache has already been used or is unavailable');
    const recovering=(r:HuntingCacheRecord)=>!!r.custodyRecovery&&r.custodyRecovery.phase!=='DONE';
    if(recovering(record))throw Error('This Hunting Cache is being returned to its team by staff');
    const issuer='cache_place:'+id,same=(a:ChestTarget,b:ChestTarget)=>a.dimension===b.dimension&&a.x===b.x&&a.y===b.y&&a.z===b.z;
    const checkMember=(draft:FinancialDraft)=>{if(!readTeamInDraft(draft,record.teamId).members.some(m=>m.accountId===actor))throw Error('Only a member of the winning team can use this item');};
    const step=(action:string,run:(saved:HuntingCacheRecord)=>void)=>{
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{actor,target,action},now},draft=>{
        checkMember(draft);const saved=validate(draft.data<HuntingCacheRecord>(id),id);
        run(saved);saved.revision++;draft.state(id,validate(saved,id));return {saved:true};
      });
    };
    port.guard();
    if(record.status==='COLLECTED'){
      step('begin',saved=>{if(saved.status!=='COLLECTED'||recovering(saved))throw Error('Another cache placement started');saved.status='PLACING';saved.placement={owner:actor,target:{...target}};});
      port.fill();
    }else if(!record.placement||!same(record.placement.target,target)||record.placement.owner!==actor)throw Error('This cache has a saved placement at another position');
    if(!port.verify())throw Error('Chest contents need review at the original position. The cache item is retained.');
    if(!record.placement?.verified)step('verify',saved=>{if(saved.status!=='PLACING'||!saved.placement||!same(saved.placement.target,target))throw Error('Cache position changed');saved.placement.verified=true;});
    // The entitlement is spent before removing the inert token. A crash can leave a souvenir but cannot produce another chest.
    step('finish',saved=>{if(saved.status!=='PLACING'||!saved.placement?.verified)throw Error('Cache verification missing');saved.status='DELIVERED';saved.deliveredAt=now;});
    port.consume();
  }
  /**
   * Staff return of an unplaced, locked token held by someone who is no longer on the winning team. Proven custody
   * (the exact token in the holder's inventory) is required to start. Each native step is durable before the next:
   * INTENT, then REMOVED after readback shows the token gone, then DONE after the receiver holds the one replacement.
   * A completed recovery can never run again; an ambiguous native write is HELD for review rather than retried.
   */
  recoverCustody(operatorId:string,id:string,input:{from:string;to:string;reason:string;now:number;assertAuthorized:()=>void},port:CacheCustodyPort):CacheCustodyRecovery['phase']{
    const {from,to,now}=input,reason=String(input.reason??'').trim();time(now);account(operatorId);account(from);account(to);input.assertAuthorized();
    if(!reason||reason.length>200)throw Error('Record a short operator recovery reason');
    const teams=new TeamService(this.gateway,()=>false),current=this.record(id);
    if(!current.format||current.status!=='COLLECTED')throw Error('Only an unplaced team cache token can be recovered');
    const prior=current.custodyRecovery;
    if(prior?.phase==='DONE')throw Error('This cache token was already recovered once; inspect its saved recovery receipt');
    if(prior?.phase==='HELD')throw Error('This cache recovery is held for staff review; its last token change could not be verified, so check both inventories. Nothing is retried automatically');
    if(prior&&(prior.from!==from||prior.to!==to))throw Error('Finish the saved recovery for its original holder and receiver first');
    const issuer='cache_custody:'+id;
    // Eligibility is rechecked from saved state immediately before every native write, on every resume path.
    const eligible=()=>{
      input.assertAuthorized();
      const saved=this.record(id),team=teams.team(saved.teamId);
      if(!team)throw Error('The winning team no longer exists; an operator must review this award');
      if(team.members.some(m=>m.accountId===from))throw Error('The holder is still on the winning team; they can place the cache themselves');
      if(!team.members.some(m=>m.accountId===to))throw Error('The receiver must be a current member of the original winning team');
      return saved;
    };
    const step=(phase:CacheCustodyRecovery['phase'],check:(saved:HuntingCacheRecord)=>void,proven?:CacheCustodyRecovery['proven'])=>this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{operatorId,from,to,phase},now},draft=>{
      input.assertAuthorized();const saved=validate(draft.data<HuntingCacheRecord>(id),id);check(saved);
      const team=readTeamInDraft(draft,saved.teamId);
      if(team.members.some(m=>m.accountId===from))throw Error('The holder is still on the winning team; they can place the cache themselves');
      // HELD records the outcome of a native write that already happened, so it is saved even if the receiver left since.
      if(phase!=='HELD'&&!team.members.some(m=>m.accountId===to))throw Error('The receiver must be a current member of the original winning team');
      const kept=proven??saved.custodyRecovery?.proven;
      saved.custodyRecovery={operator:operatorId,reason,at:now,from,to,phase,...(kept?{proven:kept}:{})};if(phase==='DONE')saved.recipient=to;
      saved.revision++;draft.state(id,validate(saved,id));return {phase};
    });
    let phase=prior?.phase;
    if(!phase){
      eligible();
      const custody=port.custody();
      if(custody.state!=='PRESENT')throw Error('The holder does not have this exact cache token; custody is not proven');
      step('INTENT',saved=>{if(saved.status!=='COLLECTED'||saved.custodyRecovery)throw Error('Cache changed; reopen recovery');},custody.form);phase='INTENT';
    }
    if(phase==='INTENT'){
      const saved=eligible(),custody=port.custody();let removed:'REMOVED'|'NOT_REMOVED'|'AMBIGUOUS';
      if(custody.state==='UNKNOWN')throw Error('The holder must be online with a readable inventory holding exactly the cache token; nothing was changed');
      if(custody.state==='PRESENT'){eligible();removed=port.remove();}
      else{
        // Verified absence after a saved intent is our own interrupted removal only for a locked token (it cannot leave the
        // inventory otherwise) that no other observable player holds. A legacy token may have been dropped or handed over:
        // hold it for review and never issue a replacement.
        removed=saved.custodyRecovery?.proven==='LOCKED'&&!port.elsewhere()?'REMOVED':'AMBIGUOUS';
      }
      if(removed==='NOT_REMOVED')throw Error('The token could not be removed; nothing was changed. Retry with the holder online');
      const next=removed==='REMOVED'?'REMOVED':'HELD';
      step(next,current=>{if(current.custodyRecovery?.phase!=='INTENT')throw Error('Cache recovery changed');});
      if(next==='HELD')return 'HELD';phase='REMOVED';
    }
    if(phase==='REMOVED'){
      eligible();let delivered:'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS';
      if(port.receiverHolds())delivered='DELIVERED';else{eligible();delivered=port.deliver();}
      if(delivered==='NOT_DELIVERED')return 'REMOVED';
      const next=delivered==='DELIVERED'?'DONE':'HELD';
      step(next,current=>{if(current.custodyRecovery?.phase!=='REMOVED')throw Error('Cache recovery changed');});return next;
    }
    return phase;
  }
  /** Native read-only observation of every saved destination; no observation
   * may create, repair, replace or redeliver any missing part of the prize. */
  acknowledgeObserved(owner:string,id:string,manifest:string,now:number):void {
    time(now);const current=this.record(id);
    if(current.recipient!==owner||current.deliveryManifest!==manifest)throw Error('Cache observation does not match its saved delivery');
    if(current.status==='DELIVERED'||current.status==='COLLECTED')return;
    if(!['INTENT','HELD'].includes(current.status))throw Error('Cache observation does not match its saved delivery');
    const issuer=`cache_observed:${id}`;
    this.gateway.transact({issuer,sequence:1,body:{owner},now},draft=>{
      draft.account(owner);const record=validate(draft.data<HuntingCacheRecord>(id),id);
      if(record.recipient!==owner||!['INTENT','HELD'].includes(record.status)||record.deliveryManifest!==manifest)throw Error('Cache observation changed');
      record.status=record.format?'COLLECTED':'DELIVERED';if(!record.format)record.deliveredAt=now;record.revision++;draft.state(id,record);return {acknowledged:true};
    });
  }
}
