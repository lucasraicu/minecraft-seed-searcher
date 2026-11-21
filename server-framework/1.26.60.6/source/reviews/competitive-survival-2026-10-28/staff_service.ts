/** Actual chest placement/backing plus an explicitly injected lost native reply.
 * This exported helper does not execute, qualify or deploy anything by itself. */
import {world,ItemStack,PlayerPermissionLevel,type Container,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {EconomyEngine} from '../../server-addons/economy/src/core/engine.js';
import {inspectStaffReserveSite,prepareStaffReserveChest,createStaffReserveService} from '../../server-addons/economy/src/runtime/staff_reserve_bank.js';
import {NativeStaffDiamondSource} from '../../server-addons/economy/src/runtime/treasury_reserve.js';
import {SessionManager} from '../../server-addons/economy/src/gameplay/validation.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import type {StaffReserveConfig} from '../../server-addons/economy/src/core/treasury_reserve.js';
import {assert,QualificationStorage} from './native_support.js';
const CHECKPOINT='qualification:competitive_staff';
const FAULT_SCOPE='staff_reply_loss';
interface StaffCheckpoint {version:1;config:StaffReserveConfig;remaining:number;backing:number;freeCoins:number;namedIdentity:string;witness:{dimension:string;x:number;y:number;z:number;slot:number};faultActor:string;faultOperations:string[];}
const diamonds=(container:Container)=>Array.from({length:container.size},(_,slot)=>container.getItem(slot)?.amount??0).reduce((sum,count)=>sum+count,0);
export async function qualifyStaffReserve(platform:EconomyPlatform,player:Player,point:{x:number;y:number;z:number},witness:{container:Container;dimension:string;x:number;y:number;z:number;slot:number},receipt:any):Promise<void>{
 const gateway=platform.services!.gateway,actor=platform.account(player),bank=platform.bank.getState()!,dimension=world.getDimension(bank.dimension),wasMaintenance=platform.bank.isMaintenance();
 assert(dimension.getBlock(point)?.isAir,'Native staff qualification needs a reviewed empty air cell');
 assert(!witness.container.getItem(witness.slot),'Staff named-diamond witness slot must be empty');
 assert(player.playerPermissionLevel===PlayerPermissionLevel.Operator,'Native staff fixture operator permission missing');
 platform.bank.setMaintenance(player,true);platform.isNativeStaffReserveQualified=()=>true;receipt.staffQualificationOverride=true;
 assert(SessionManager.acquire(player,'native_staff_reserve'),'Native staff fixture could not acquire its real session');let token=SessionManager.token(player);
 const guard=()=>{assert(player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&SessionManager.isCurrent(player,token)&&platform.bank.isMaintenance()&&player.dimension.id===bank.dimension&&Math.hypot(player.location.x-point.x,player.location.y-point.y,player.location.z-point.z)<=8,'Native staff authorization/session changed');};
 try{
  player.teleport({x:point.x+.5,y:point.y,z:point.z+1.5},{dimension});guard();
  SessionManager.release(player);let rejected=false;
  try{await prepareStaffReserveChest(platform,gateway,actor,point,guard);}catch{rejected=true;}
  assert(rejected&&dimension.getBlock(point)?.isAir,'A revoked staff session changed the native site');
  assert(SessionManager.acquire(player,'native_staff_reserve_confirm'),'Native staff fixture could not reacquire session');token=SessionManager.token(player);
  rejected=false;try{await prepareStaffReserveChest(platform,gateway,actor,point,()=>{throw Error('EXPECTED_AUTHORIZATION_DENIED');});}catch{rejected=true;}
  assert(rejected&&dimension.getBlock(point)?.isAir,'Denied staff authorization changed the native site');
  const source=await prepareStaffReserveChest(platform,gateway,actor,point,guard),site=inspectStaffReserveSite(platform,point);
  assert(site.container?.size===27&&site.empty,'Native one-cell staff placement was not an empty single chest');
  const service=createStaffReserveService(platform,gateway),config=service.configure(actor,source,0,Date.now(),guard),container=site.container;
  receipt.checks.nativeStaffReserveSitePlacement=true;receipt.checks.nativeStaffReservePermissionAndSession=true;
  const named=new ItemStack('minecraft:diamond',1);named.nameTag='Staff qualification original: never backing';named.setLore(['Retain this named native original']);container.setItem(9,named);
  const backingBefore=platform.engine.getLedger().reserveDiamonds,freeBefore=platform.engine.getLedger().publicHolds.get('royal:free')?.coins??0;
  assert(freeBefore<1000,'Native staff refill fixture requires the real trigger below1000');
  const refused=service.tick(Date.now());assert(refused.status==='HELD'&&container.getItem(9)?.nameTag===named.nameTag&&platform.engine.getLedger().reserveDiamonds===backingBefore,'Named native diamond was consumed or minted backing');
  container.moveItem(9,witness.slot,witness.container);assert(!container.getItem(9),'Named native witness transfer left a second original');
  receipt.checks.nativeStaffReserveNamedDiamondExcluded=true;
  for(let slot=0;slot<9;slot++)container.setItem(slot,new ItemStack('minecraft:diamond',64));
  const needed=Math.ceil((5000-freeBefore)/10),refilled=service.tick(Date.now());
  assert(needed<=500&&refilled.diamonds===needed&&refilled.freeCoins>=5000&&refilled.freeCoins<=5009&&diamonds(container)===576-needed&&platform.engine.getLedger().reserveDiamonds===backingBefore+needed,'Native staff refill did not conserve actual diamond backing and free Treasury target');
  assert(service.tick(Date.now()).diamonds===0&&diamonds(container)===576-needed,'Native ready reserve consumed diamonds twice');
  receipt.checks.nativeStaffReserveActualDiamondBacking=true;
  // This separate *native-persisted* economy deliberately fences on a real
  // write-before-throw. The injected exception is disclosed, never presented as
  // an independently observed engine crash or clean stopped-world restore.
  const faultActor='qualification_staff_fault',fault=new EconomyEngine(new QualificationStorage(FAULT_SCOPE),{} as any,{} as any,{storageBackend:'cow'});
  assert(fault.initialize().ok,'Native staff fault economy failed to initialize');fault.getOrCreateAccount(faultActor,faultActor);let writes=0;
  const wrapped={size:container.size,getItem:(slot:number)=>container.getItem(slot),setItem:(slot:number,item:ItemStack|undefined)=>{container.setItem(slot,item);writes++;throw Error('EXPECTED_NATIVE_STAFF_REPLY_LOSS');}} as unknown as Container;
  const native=new NativeStaffDiamondSource(config,{registration:()=>service.config(),container:()=>wrapped}),before=diamonds(container);
  const uncertain=fault.depositRoyalDiamonds(faultActor,5,1,native);
  assert(!uncertain.ok&&uncertain.error.code==='QUARANTINE_ERROR'&&writes===1&&diamonds(container)===before-5&&fault.getLedger().reserveDiamonds===0&&fault.getFencedOpIds().length===1,'Lost native staff write did not hold without creating unsupported coins');
  assert(!fault.depositRoyalDiamonds(faultActor,5,2,native).ok&&writes===1,'Fenced native staff operation retried custody');
  receipt.checks.nativeStaffReserveUncertainHeld=true;receipt.staffLostReplyInjected=true;
  const checkpoint:StaffCheckpoint={version:1,config,remaining:diamonds(container),backing:platform.engine.getLedger().reserveDiamonds,freeCoins:refilled.freeCoins,namedIdentity:displaySampleIdentity(witness.container.getItem(witness.slot)!),witness:{dimension:witness.dimension,x:witness.x,y:witness.y,z:witness.z,slot:witness.slot},faultActor,faultOperations:fault.getFencedOpIds()};
  world.setDynamicProperty(CHECKPOINT,JSON.stringify(checkpoint));assert(world.getDynamicProperty(CHECKPOINT)===JSON.stringify(checkpoint),'Native staff checkpoint did not persist');receipt.staffCheckpoint=checkpoint;
  assert(platform.engine.getDiagnostics().invariantHolds&&fault.getDiagnostics().invariantHolds,'Native staff qualification changed coin conservation');
 }finally{SessionManager.release(player);if(player.isValid)platform.bank.setMaintenance(player,wasMaintenance);}
}
export function verifyStoppedStaffReserve(platform:EconomyPlatform,receipt:any):void {
 const raw=world.getDynamicProperty(CHECKPOINT);assert(typeof raw==='string','Stopped staff checkpoint missing');const checkpoint=JSON.parse(raw) as StaffCheckpoint;
 assert(checkpoint.version===1&&checkpoint.faultOperations.length===1,'Stopped staff checkpoint malformed');platform.isNativeStaffReserveQualified=()=>true;
 const service=createStaffReserveService(platform,platform.services!.gateway),site=inspectStaffReserveSite(platform,checkpoint.config);
 assert(JSON.stringify(service.config())===JSON.stringify(checkpoint.config)&&site.container&&diamonds(site.container)===checkpoint.remaining,'Stopped native staff source/configuration changed');
 const witness=world.getDimension(checkpoint.witness.dimension).getBlock(checkpoint.witness)!.getComponent('minecraft:inventory')!.container!;
 assert(displaySampleIdentity(witness.getItem(checkpoint.witness.slot)!)===checkpoint.namedIdentity,'Stopped named diamond witness changed');
 assert(platform.engine.getLedger().reserveDiamonds===checkpoint.backing&&(platform.engine.getLedger().publicHolds.get('royal:free')?.coins??0)===checkpoint.freeCoins,'Stopped staff backing/commitments changed');
 const fault=new EconomyEngine(new QualificationStorage(FAULT_SCOPE),{} as any,{} as any,{storageBackend:'cow'});assert(fault.initialize().ok,'Stopped staff fault economy failed to restore');
 assert(JSON.stringify(fault.getFencedOpIds())===JSON.stringify(checkpoint.faultOperations)&&fault.getLedger().reserveDiamonds===0,'Stopped ambiguous staff transfer lost its fence or minted backing');
 let retries=0;assert(!fault.depositRoyalDiamonds(checkpoint.faultActor,5,2,{sourceId:checkpoint.config.sourceId,inspect:()=>{retries++;throw Error('Stopped fenced transfer must not inspect or remove again');},removeDiamonds:()=>{retries++;throw Error('Cannot retry uncertain custody');}}).ok&&retries===0,'Stopped staff transfer retried physical custody');
 receipt.checks.nativeStaffReserveStoppedRecovery=true;
}
