import {BlockPermutation,world,type Player} from '@minecraft/server';
import type {EconomyPlatform} from './platform.js';
import type {BankState} from './bank.js';
import {BANK_LAYOUT} from './layout.js';
import {BANK_SETUP_BAYS} from './bank_setup_layout.js';
import {requestBankProtection} from './bank_protection_bridge.js';
import {bindStorefront,inspectStorefrontSlot,storefrontBindings,storefrontRevision,storefrontSlots,unbindStorefront,type StorefrontSlot} from './storefronts.js';

const KEY='economy:self_serve_stalls';
interface Note {
  slot:string;bay:number;account:string;at:number;sequence:number;phase:'PLACING'|'OPEN'|'REMOVING';
}
interface Journal {bank:string;rows:Note[];}
export interface StallPosition {slot:StorefrontSlot;bay:number;legacy:boolean;}
const bankKey=(bank:BankState)=>JSON.stringify([bank.dimension,bank.origin,bank.structureHash]);
function journal(bank:BankState):Journal {
  const raw=world.getDynamicProperty(KEY);
  if(raw===undefined)return {bank:bankKey(bank),rows:[]};
  if(typeof raw!=='string')throw Error('Storefront recovery record cannot be read');
  const data=JSON.parse(raw) as Journal,slots=storefrontSlots(bank);
  if(data.bank!==bankKey(bank)||!Array.isArray(data.rows)||data.rows.length>slots.length||
    new Set(data.rows.map(r=>r.slot)).size!==data.rows.length||new Set(data.rows.map(r=>r.bay)).size!==data.rows.length||
    data.rows.some(r=>!slots.some(s=>s.slotId===r.slot)||!BANK_SETUP_BAYS.some(b=>b.bayNumber===r.bay)||!r.account||typeof r.account!=='string'||
      !Number.isSafeInteger(r.sequence)||r.sequence<1||!Number.isSafeInteger(r.at)||r.at<0||!['PLACING','OPEN','REMOVING'].includes(r.phase)))throw Error('Storefront recovery requires review');
  return data;
}
function save(bank:BankState,note:Note,remove=false):void {
  const record=journal(bank),old=record.rows.find(row=>row.slot===note.slot);
  if(old&&(old.account!==note.account||old.sequence!==note.sequence||old.bay!==note.bay||old.at!==note.at))throw Error('Storefront placement changed');
  record.rows=record.rows.filter(row=>row.slot!==note.slot);
  if(!remove)record.rows.push(note);
  const raw=JSON.stringify(record);
  world.setDynamicProperty(KEY,raw);
  if(world.getDynamicProperty(KEY)!==raw)throw Error('Storefront recovery save unverified');
}
function cells(bank:BankState,slot:StorefrontSlot) {
  const dim=world.getDimension(bank.dimension),counter=dim.getBlock(slot.counter),shelf=dim.getBlock(slot.shelf);
  if(!counter||!shelf)throw Error('Load the storefront before continuing');
  return {dim,counter,shelf};
}
export function clearForBuild(bank:BankState,slot:StorefrontSlot):boolean {
  return world.getDimension(bank.dimension).getEntities({location:slot.counter,volume:{x:.999,y:1.999,z:.999}}).length===0;
}

/** Physical ownership survives release so a restored server can finish removing just the fixtures it built. */
export class StallPlacement {
  private preview?:{bank:string;expires:number;fits:Map<string,boolean>};
  constructor(private readonly platform:EconomyPlatform,private readonly publish=(bank:BankState)=>{requestBankProtection(bank,false,BANK_LAYOUT);platform.bank.refreshDisplays();}){}
  ownsBay(stallId:string):boolean {
    const bank=this.platform.bank.getState();
    return !!bank&&journal(bank).rows.some(row=>BANK_SETUP_BAYS.some(b=>b.bayNumber===row.bay&&b.stallId===stallId));
  }
  private ready(bank:BankState):void {
    const p=this.platform,current=p.bank.getState();
    if(!p.services?.gateway.ready||p.bank.isMaintenance()||!p.engine.getBankCommission()?.commissioned||!current||bankKey(current)!==bankKey(bank))throw Error('Bank services are unavailable');
  }
  positions(bank:BankState,account?:string,options:{preview?:boolean;slotId?:string}={}):StallPosition[] {
    this.ready(bank);
    const p=this.platform,services=p.services!,store=services.registry(),owners=services.bindings(),own=owners.find(b=>b.accountId===account);
    if(!store||store.phase!=='READY')return [];
    const ledger=p.engine.getLedger(),links=storefrontBindings(bank),notes=journal(bank).rows;
    if(account&&[...ledger.stalls.values()].some(s=>s.ownerAccountId===account))return [];
    const bays=BANK_SETUP_BAYS.filter(b=>store.columns.some(c=>c.stallId===b.stallId)&&!ledger.stalls.has(b.stallId)&&
      !notes.some(n=>n.bay===b.bayNumber)&&(own?own.stallId===b.stallId:!owners.some(o=>o.stallId===b.stallId)));
    const free=bays.find(b=>!links.some(row=>row.bayNumber===b.bayNumber)),result:StallPosition[]=[];
    const now=Date.now(),signature=bankKey(bank);
    if(options.preview&&(!this.preview||this.preview.bank!==signature||now>=this.preview.expires)){
      this.preview={bank:signature,expires:now+1000,fits:new Map()};
    }
    const fits=options.preview?this.preview?.fits:undefined;
    for(const slot of storefrontSlots(bank)){
      if(options.slotId&&options.slotId!==slot.slotId)continue;
      if(notes.some(note=>note.slot===slot.slotId))continue;
      const link=links.find(row=>row.slotId===slot.slotId);
      if(!link&&p.isNativeSelfServeQualified?.()!==true)continue;
      const bay=link?bays.find(b=>b.bayNumber===link.bayNumber):free;
      if(!bay)continue;
      const key=slot.slotId+(link?':built':':empty');
      let valid=fits?.get(key);
      if(valid===undefined)try{
        inspectStorefrontSlot(bank,slot.slotId,!!link);
        valid=true;
        if(!link){const {counter,shelf}=cells(bank,slot);valid=counter.isAir&&shelf.isAir;}
      }catch{valid=false;}
      fits?.set(key,valid);
      if(valid)result.push({slot,bay:bay.bayNumber,legacy:!!link});
    }
    return result;
  }
  build(player:Player,account:string,bank:BankState,position:StallPosition,expectedFee:number,guard:()=>void):void {
    guard();
    const [current]=this.positions(bank,account,{slotId:position.slot.slotId});
    if(!current||current.legacy!==position.legacy)throw Error('That spot was just taken. Choose another.');
    const {slot,bay,legacy}=current,p=this.platform,service=p.services!,at=Date.now(),baySpec=BANK_SETUP_BAYS.find(b=>b.bayNumber===bay)!;
    const sequence=service.gateway.nextSequence('services:'+account),balance=p.engine.getAccount(account);
    if(!balance||(service.binding(account)?.marketTier?0:10)!==expectedFee||balance.coins<expectedFee)throw Error('Opening fee or available balance changed');
    const purchase=()=>service.enable(account,'MARKET',sequence,at,{stallId:baySpec.stallId,displayName:player.name,location:{dimension:bank.dimension,...slot.counter}});
    if(legacy){
      purchase();
      try{p.bank.refreshDisplays();}catch{throw Error('Your stall is open. Its display refresh is pending.');}
      return;
    }
    if(!clearForBuild(bank,slot))throw Error('Step clear of the counter before building');
    const rev=storefrontRevision(bank),note:Note={slot:slot.slotId,bay,at,sequence,account,phase:'PLACING'};
    save(bank,note);
    try{
      const {counter,shelf}=cells(bank,slot);
      if(!counter.isAir||!shelf.isAir)throw Error('Storefront cells changed');
      counter.setType('economy:market_stall');
      shelf.setPermutation(BlockPermutation.resolve('minecraft:birch_shelf',{'minecraft:cardinal_direction':slot.facing}));
      bindStorefront(bank,{bayNumber:bay,slotId:slot.slotId,expectedRevision:rev,operatorId:account,now:at},guard,()=>false);
      // The link changes the protection fixture hash. Its final authorization and purchase run synchronously.
      purchase();
    }catch(error){this.recover(bank,note);throw error;}
    try{this.recover(bank,note);}catch(error){
      console.warn('[Storefront publication] '+String(error));
      throw Error('Your stall was purchased. Its display is awaiting recovery.');
    }
  }
  reconcile(bank:BankState):void {
    this.ready(bank);
    const ledger=this.platform.engine.getLedger();
    const pending:string[]=[];
    for(const note of journal(bank).rows){
      const bay=BANK_SETUP_BAYS.find(b=>b.bayNumber===note.bay)!;
      if(note.phase==='OPEN'&&ledger.stalls.get(bay.stallId)?.ownerAccountId===note.account)continue;
      try{this.recover(bank,note);}catch(error){pending.push(note.slot+' '+String(error));}
    }
    if(pending.length)throw Error(pending.join(' / '));
  }
  private recover(bank:BankState,note:Note):void {
    this.ready(bank);
    const p=this.platform,slot=storefrontSlots(bank).find(s=>s.slotId===note.slot)!,bay=BANK_SETUP_BAYS.find(b=>b.bayNumber===note.bay)!;
    const stall=p.engine.getLedger().stalls.get(bay.stallId),links=storefrontBindings(bank);
    const link=links.find(row=>row.slotId===note.slot||row.bayNumber===note.bay);
    if(link&&(link.slotId!==note.slot||link.bayNumber!==note.bay||link.linkedBy!==note.account||link.linkedAt!==note.at))throw Error('Storefront mapping changed during recovery');
    if(stall){
      if(stall.ownerAccountId!==note.account||!link||stall.createdAt!==note.at||note.phase==='REMOVING')throw Error('Storefront ownership changed during recovery');
      if(note.phase==='PLACING'){
        inspectStorefrontSlot(bank,note.slot,true);
        this.publish(bank);
        save(bank,{...note,phase:'OPEN'});
      }
      return;
    }
    const {counter,shelf}=cells(bank,slot);
    if((!counter.isAir&&counter.typeId!=='economy:market_stall')||(!shelf.isAir&&(shelf.typeId!=='minecraft:birch_shelf'||shelf.permutation.getState('minecraft:cardinal_direction')!==slot.facing)))throw Error('Storefront fixtures changed during recovery');
    if(note.phase==='OPEN'&&!link)throw Error('Released storefront mapping needs review');
    if(link&&p.canRelinkStorefront?.(bay.stallId)!==true)throw Error('Return all display stock before removing this storefront');
    if(note.phase!=='REMOVING'){note={...note,phase:'REMOVING'};save(bank,note);}
    if(link)unbindStorefront(bank,link,storefrontRevision(bank),()=>p.canRelinkStorefront?.(bay.stallId)===true);
    if(!shelf.isAir)shelf.setType('minecraft:air');
    if(!counter.isAir)counter.setType('minecraft:air');
    const after=cells(bank,slot);
    if(!after.shelf.isAir||!after.counter.isAir)throw Error('Storefront removal unverified');
    this.publish(bank);save(bank,note,true);
  }
}
