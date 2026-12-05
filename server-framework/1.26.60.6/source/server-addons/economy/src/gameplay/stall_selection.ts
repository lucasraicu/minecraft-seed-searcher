import {system,world,TextPrimitive,type Player} from '@minecraft/server';
import {showMenu} from './ui/menu.js';
import {requireBankAccess} from './bank_access.js';
import {writeHudOnce} from '../runtime/hud_notice.js';
import {clearForBuild,StallPlacement,type StallPosition} from '../runtime/stall_placement.js';
import {storefrontLabel} from '../runtime/storefronts.js';
import type {BankState} from '../runtime/bank.js';
import type {EconomyPlatform} from './types.js';

interface Selector {
 player:Player;account:string;bank:BankState;deadline:number;phase:'PICK'|'REVIEW'|'HELD';fee:number;
 positions:StallPosition[];nextRefresh:number;wasCrouching:boolean;chosen?:StallPosition;labels:Map<string,TextPrimitive>;
}
const distance=(p:Player,spot:StallPosition)=>Math.hypot(p.location.x-spot.slot.counter.x-.5,p.location.y-spot.slot.counter.y,p.location.z-spot.slot.counter.z-.5);
export class StallSelection {
 private readonly active=new Map<string,Selector>();
 private interval?:number;
 private recoveryError?:string;
 get recoveryPending():boolean{return !!this.recoveryError;}
 readonly placement:StallPlacement;
 constructor(private readonly platform:EconomyPlatform){this.placement=new StallPlacement(platform);}
 start(player:Player):void{
  const p=this.platform,bank=p.bank.getState();
  if(!bank||!p.bank.canUseTeller(player)||!p.bank.canMutate(player)||!requireBankAccess(player,p))return;
  const prior=this.active.get(player.id);if(prior)this.end(prior);
  try{
   this.reconcile();
   const account=p.account(player),positions=this.placement.positions(bank,account,{preview:true});
   if(!positions.length){player.sendMessage('No stall position is available for your account right now.');return;}
   this.active.set(player.id,{player,account,bank,positions,fee:p.services!.binding(account)?.marketTier?0:10,
    deadline:Date.now()+120000,phase:'PICK',nextRefresh:0,wasCrouching:player.isSneaking,labels:new Map()});
   player.sendMessage('Choose a glowing stall position and crouch. At a prebuilt stall, stand in front of the shelf.');
   if(this.interval===undefined)this.interval=system.runInterval(()=>this.tick(),4);
  }catch(error){player.sendMessage(String(error));}
 }
 private held(id:string,except?:Selector):boolean{return [...this.active.values()].some(s=>s!==except&&s.phase==='HELD'&&s.chosen?.slot.slotId===id);}
 reconcile():void {
  const bank=this.platform.bank.getState();
  if(!bank||!this.platform.services?.gateway.ready||this.platform.bank.isMaintenance())return;
  try{this.placement.reconcile(bank);this.recoveryError=undefined;}catch(error){
   const message=String(error);
   if(message!==this.recoveryError)console.warn('[STORE_FRONT_RECOVERY] '+message);
   this.recoveryError=message;
  }
 }
 available(bank:BankState):number{
  try{return this.placement.positions(bank,undefined,{preview:true}).filter(s=>!this.held(s.slot.slotId)).length;}catch{return 0;}
 }
 private end(s:Selector,message?:string):void{
  for(const shape of s.labels.values())try{shape.remove();}catch{}
  s.labels.clear();
  for(const [id,session] of this.active)if(session===s)this.active.delete(id);
  if(!this.active.size&&this.interval!==undefined){system.clearRun(this.interval);this.interval=undefined;}
  if(message&&s.player.isValid)s.player.sendMessage(message);
 }
 private valid(s:Selector,now:number):boolean{
  const p=s.player,b=s.bank,l=p.isValid?p.location:undefined;
  return !!l&&now<s.deadline&&p.dimension.id===b.dimension&&l.x>=b.bounds.min.x&&l.x<=b.bounds.max.x&&
   l.z>=b.origin.z+14&&l.z<=b.bounds.max.z&&l.y>=b.origin.y&&l.y<b.origin.y+6&&this.platform.account(p)===s.account;
 }
 private labels(s:Selector,open:StallPosition[]):void{
  const nearest=open.filter(pos=>distance(s.player,pos)<=12).sort((a,b)=>distance(s.player,a)-distance(s.player,b)).slice(0,12);
  const keep=new Set(nearest.map(row=>row.slot.slotId));
  for(const [id,shape] of s.labels)if(!keep.has(id)){shape.remove();s.labels.delete(id);}
  for(const pos of nearest){
   const id=pos.slot.slotId,c=pos.slot.counter,dim=s.player.dimension;
   const text=storefrontLabel(id).replace(' · ','\n')+(s.phase==='HELD'?'\nStep off to build':'');
   let shape=s.labels.get(id);
   if(!shape){shape=new TextPrimitive({dimension:dim,x:c.x+.5,y:c.y+2,z:c.z+.5},text);shape.defaultVisibleToAll=false;shape.visibleTo=[s.player];shape.scale=.55;shape.depthTest=true;world.primitiveShapesManager.addText(shape,dim);s.labels.set(id,shape);}
   else if(shape.text!==text)shape.setText(text);
  }
 }
 private async review(s:Selector,spot:StallPosition):Promise<void>{
  const player=s.player;s.phase='REVIEW';
  try{
   const balance=this.platform.engine.getAccount(s.account)?.coins??0;
   const choice=await showMenu(player,{area:'Market',screen:'Open your stall here?',body:[storefrontLabel(spot.slot.slotId),`Fee: ${s.fee} coins · Balance after: ${balance-s.fee} coins`],
    buttons:[{id:'open',label:s.fee?`Open stall for ${s.fee} coins`:'Reopen stall for free',role:'primary'},{id:'again',label:'Pick another'},{id:'cancel',label:'Cancel'}],exit:'none'});
   if(![...this.active.values()].includes(s))return;
   if(!this.valid(s,Date.now())||choice.kind!=='selected'||choice.id==='cancel'){this.end(s,'Stall selection cancelled.');return;}
   if(choice.id==='again'){s.phase='PICK';s.wasCrouching=player.isSneaking;return;}
   if(choice.id!=='open'||this.held(spot.slot.slotId,s)||distance(player,spot)>4){this.end(s,'This position is no longer available.');return;}
   s.chosen=spot;s.phase='HELD';s.deadline=Date.now()+30000;s.nextRefresh=0;
  }catch(error){this.end(s,String(error));}
 }
 private tick():void{
  const now=Date.now();
  for(const s of this.active.values())try{
   if(!this.valid(s,now)){this.end(s,'Stall selection ended.');continue;}
   if(s.phase==='REVIEW')continue;
   const p=s.player;
   if(s.phase==='HELD'&&s.chosen){
    const spot=s.chosen;
    if(distance(p,spot)>5){this.end(s,'You left the chosen position.');continue;}
    if(spot.legacy||clearForBuild(s.bank,spot.slot)){
     this.placement.build(p,s.account,s.bank,spot,s.fee,()=>{if(!this.valid(s,Date.now())||!this.platform.bank.canMutate(p)||!requireBankAccess(p,this.platform))throw Error('Bank access changed.');});
     this.end(s,`${storefrontLabel(spot.slot.slotId)} is open. Use the shelf to list items.`);
     try{p.playSound('random.levelup');p.spawnParticle('minecraft:totem_particle',spot.slot.approach);}catch{}
     continue;
    }
   }
   if(now>=s.nextRefresh){
    s.nextRefresh=now+1000;
    if(s.phase==='PICK')s.positions=this.placement.positions(s.bank,s.account,{preview:true}).filter(pos=>!this.held(pos.slot.slotId,s));
    const open=s.chosen?[s.chosen]:s.positions;
    for(const pos of open){const c=pos.legacy?pos.slot.approach:pos.slot.counter;try{p.spawnParticle('minecraft:basic_flame_particle',{x:c.x+.5,y:c.y+.2,z:c.z+.5});}catch{}}
    this.labels(s,open);
    const seconds=Math.ceil((s.deadline-now)/1000),clock=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
    writeHudOnce(p,`${s.chosen?'Step off to build':'Stand on a glowing spot and crouch'} · ${clock} left`,{priority:'direction',ticks:22});
   }
   if(s.phase==='PICK'&&p.isSneaking&&!s.wasCrouching){
    const spot=s.positions.find(pos=>{const c=pos.legacy?pos.slot.approach:pos.slot.counter;return Math.floor(p.location.x)===c.x&&Math.floor(p.location.y)===c.y&&Math.floor(p.location.z)===c.z;});
    if(spot&&!this.held(spot.slot.slotId,s))void this.review(s,spot);
   }
   s.wasCrouching=p.isSneaking;
  }catch(error){this.end(s,String(error));}
 }
}
