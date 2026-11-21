import {world,system,BlockPermutation,type Container} from '@minecraft/server';
import type {EconomyPlatform} from './platform.js';
import {StaffTreasuryReserve,type StaffReserveLocation,type StaffReserveConfig} from '../core/treasury_reserve.js';
import {FinancialGateway} from '../core/financial_gateway.js';
import {NativeStaffDiamondSource} from './treasury_reserve.js';
import {BANK_LAYOUT} from './layout.js';
import {organizedBankSetupReady} from './bank_setup.js';
import {bankProtectionReady,bankZoneId} from './bank_protection_bridge.js';
import {readColumnSetup} from './player_columns.js';
interface SiteJournal {version:1;sourceId:string;bankId:string;actor:string;phase:'INTENT'|'PLACED';at:number;}
const SITE='royal:staff_chest_site';
const wait=(ticks:number)=>new Promise<void>(resolve=>system.runTimeout(resolve,ticks));
export function inspectStaffReserveSite(platform:EconomyPlatform,point:{x:number;y:number;z:number},allowAir=false):{source:StaffReserveLocation;container?:Container;empty:boolean}{
  const bank=platform.bank.getState();
  if(!bank||bank.structureHash!==BANK_LAYOUT.structureHash||!organizedBankSetupReady(bank)||!bankProtectionReady(bank,BANK_LAYOUT))throw Error('Finish bank setup and verify current Land Claim/Grave protection first.');
  if(![point.x,point.y,point.z].every(Number.isSafeInteger)||point.x<=bank.bounds.min.x+1||point.x>=bank.bounds.max.x-1||point.z<=bank.bounds.min.z+1||point.z>=bank.bounds.max.z-1||
    point.y<bank.origin.y+6||point.y>bank.bounds.max.y-2)throw Error('Choose a staff-area point inside the bank, with room above and on every side.');
  const registry=readColumnSetup(bank);
  if(registry.columns.some(c=>c.units.some(u=>[u.a,u.b].some(p=>Math.abs(p.x-point.x)<=1&&Math.abs(p.y-point.y)<=1&&Math.abs(p.z-point.z)<=1))))throw Error('The staff chest must be separate from every customer storage pair.');
  const dimension=world.getDimension(bank.dimension),block=dimension.getBlock(point);
  if(!block||(block.typeId!=='minecraft:chest'&&(!allowAir||block.typeId!=='minecraft:air')))throw Error('Choose an empty air cell or an empty ordinary single chest. No blocks are removed.');
  for(const delta of [{x:-1,y:0,z:0},{x:1,y:0,z:0},{x:0,y:-1,z:0},{x:0,y:1,z:0},{x:0,y:0,z:-1},{x:0,y:0,z:1}]){
    const neighbor=dimension.getBlock({x:point.x+delta.x,y:point.y+delta.y,z:point.z+delta.z});
    if(!neighbor||/chest|hopper|piston|rail/.test(neighbor.typeId))throw Error('Staff chest neighbors must be loaded and free of chests, extraction or moving blocks.');
  }
  if(!dimension.getBlock({x:point.x,y:point.y-1,z:point.z})?.isSolid||dimension.getBlock({x:point.x,y:point.y+1,z:point.z})?.typeId!=='minecraft:air')throw Error('The staff chest needs a solid base and one air cell above its lid.');
  const accessible=[{x:1,z:0},{x:-1,z:0},{x:0,z:1},{x:0,z:-1}].some(offset=>{
    const p={x:point.x+offset.x,y:point.y,z:point.z+offset.z};
    return dimension.getBlock(p)?.typeId==='minecraft:air'&&dimension.getBlock({...p,y:p.y+1})?.typeId==='minecraft:air'&&dimension.getBlock({...p,y:p.y-1})?.isSolid;
  });if(!accessible)throw Error('Keep one two-block-high staff approach open beside the chest.');
  const carts=dimension.getEntities({location:point,maxDistance:3,type:'minecraft:hopper_minecart'});if(carts.length)throw Error('Remove extraction carts before registering or using the staff reserve.');
  const container=block.typeId==='minecraft:chest'?(block.getComponent('minecraft:inventory') as {container?:Container}|undefined)?.container:undefined;
  if(block.typeId==='minecraft:chest'&&(!container||container.size!==27))throw Error('The staff reserve must be a loaded single27-slot chest.');
  const empty=!container||container.emptySlotsCount===27;
  return {source:{sourceId:`staff:${bankZoneId(bank)}:${point.x}:${point.y}:${point.z}`,dimension:bank.dimension,x:point.x,y:point.y,z:point.z},container,empty};
}
export function createStaffReserveService(platform:EconomyPlatform,gateway:FinancialGateway):StaffTreasuryReserve {
  const service:StaffTreasuryReserve=new StaffTreasuryReserve(gateway,(config:StaffReserveConfig)=>{
    if(platform.isNativeStaffReserveQualified?.()!==true)return;
    return new NativeStaffDiamondSource(config,{registration:()=>service.config(),container:()=>{
      const inspected=inspectStaffReserveSite(platform,config);
      if(inspected.source.sourceId!==config.sourceId||inspected.source.dimension!==config.dimension||!inspected.container)throw Error('Registered staff chest identity changed');
      return inspected.container;
    }});
  });return service;
}
/** Explicit preview confirmation permits creating one empty chest in one air
 * cell. Write-ahead uncertainty never authorizes another placement or clearing. */
export async function prepareStaffReserveChest(platform:EconomyPlatform,gateway:FinancialGateway,actor:string,point:{x:number;y:number;z:number},assertAuthorized:()=>void):Promise<StaffReserveLocation>{
  assertAuthorized();let site=inspectStaffReserveSite(platform,point,true);
  const old=gateway.read<SiteJournal>(SITE);
  if(old?.phase==='INTENT')throw Error('A staff chest placement is uncertain. Inspect its saved site before attempting another placement.');
  if(site.container){if(!site.empty)throw Error('Register an empty staff chest first, then stock it with ordinary diamonds.');return site.source;}
  const bank=platform.bank.getState()!,bankId=bankZoneId(bank),source=site.source,issuer='staff_chest_site';
  gateway.transact({issuer,sequence:gateway.nextSequence(issuer),body:{sourceId:source.sourceId,actor},now:Date.now()},draft=>{
    assertAuthorized();const current=inspectStaffReserveSite(platform,point,true);if(current.container||current.source.sourceId!==source.sourceId)throw Error('Staff placement changed before its intent');
    draft.state(SITE,{version:1,sourceId:source.sourceId,bankId,actor,phase:'INTENT',at:Date.now()} satisfies SiteJournal);return {intent:true};
  });
  assertAuthorized();site=inspectStaffReserveSite(platform,point,true);
  if(site.container||site.source.sourceId!==source.sourceId)throw Error('The staff cell changed after its placement intent. No write was attempted.');
  // Pinned native chest placement uses the same verified state as bank setup.
  world.getDimension(source.dimension).getBlock(point)!.setPermutation(BlockPermutation.resolve('minecraft:chest' as string,{facing_direction:2}));await wait(2);
  assertAuthorized();site=inspectStaffReserveSite(platform,point);
  if(!site.container||!site.empty||site.source.sourceId!==source.sourceId)throw Error('Staff chest placement could not be verified; do not repeat it.');
  gateway.transact({issuer,sequence:gateway.nextSequence(issuer),body:{placed:source.sourceId},now:Date.now()},draft=>{
    assertAuthorized();const journal=draft.data<SiteJournal>(SITE);
    if(journal?.phase!=='INTENT'||journal.sourceId!==source.sourceId||journal.bankId!==bankId)throw Error('Staff placement journal changed');
    journal.phase='PLACED';draft.state(SITE,journal);return {placed:true};
  });return source;
}
