import {world,system,ScriptEventSource} from '@minecraft/server';
export type CivicKind='town'|'arena'|'gazebo'|'nether_hub'|'bounty'|'map';
export interface CivicPoint{x:number;y:number;z:number;}
export interface CivicZone{id:string;kind:CivicKind;name:string;dimension:string;min:CivicPoint;max:CivicPoint;fixtures:Array<CivicPoint&{typeId:string;service:'lottery'|'bounty'|'map'}>;}
export const CIVIC_KEY='bedrock_econ:civic_zones_v1';
export function contains(zone:CivicZone,dimension:string,p:CivicPoint):boolean{return zone.dimension===dimension&&p.x>=zone.min.x&&p.x<=zone.max.x&&p.y>=zone.min.y&&p.y<=zone.max.y&&p.z>=zone.min.z&&p.z<=zone.max.z;}
export function validateCivicZones(value:unknown):CivicZone[]{
 if(!Array.isArray(value)||value.length>24)throw Error('Civic registry must contain at most 24 zones');
 const ids=new Set<string>();let towns=0;
 for(const z of value){
  if(!z||typeof z.id!=='string'||!/^civic:[a-z0-9_]+$/.test(z.id)||ids.has(z.id)||!['town','arena','gazebo','nether_hub','bounty','map'].includes(z.kind)||
    typeof z.name!=='string'||z.name.length>48||!['minecraft:overworld','minecraft:nether','minecraft:the_end'].includes(z.dimension)||
    ![z.min,z.max].every(p=>p&&[p.x,p.y,p.z].every(Number.isSafeInteger))||['x','y','z'].some(k=>z.min[k]>z.max[k])||z.max.x-z.min.x>4095||z.max.z-z.min.z>4095||z.min.y < -64||z.max.y>319||Math.max(Math.abs(z.min.x),Math.abs(z.max.x),Math.abs(z.min.z),Math.abs(z.max.z))>29999000||!Array.isArray(z.fixtures)||z.fixtures.length>16)throw Error('Invalid civic zone');
  ids.add(z.id);if(z.kind==='town'&&++towns>1)throw Error('Only one manually bounded central town is supported');
  for(const f of z.fixtures)if(![f.x,f.y,f.z].every(Number.isSafeInteger)||!contains(z,z.dimension,f)||!['lottery','bounty','map'].includes(f.service)||!/^minecraft:[a-z_]+$/.test(f.typeId))throw Error('Invalid exact civic fixture');
 }
 return value as CivicZone[];
}
export function civicZones():CivicZone[]{const raw=world.getDynamicProperty(CIVIC_KEY);return raw===undefined?[]:validateCivicZones(JSON.parse(String(raw)));}
const NO_CIVIC_ZONES:readonly Readonly<CivicZone>[]=Object.freeze([]);
let civicView:{raw:string;zones:readonly Readonly<CivicZone>[]}|undefined;
function deepFreeze<T>(value:T):T{if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const child of Object.values(value))deepFreeze(child);}return value;}
/** Shared read-only view for hot read-only callers (spawn, damage and 5-tick guards, townAt). Same
 * validated zones as civicZones(); the saved registry is still read on every call and re-parsed only
 * when its text changes. A registry that fails validation throws on every call, as before. The result
 * is deep-frozen and shared: use civicZones() for a private copy to modify or keep. */
export function civicZonesView():readonly Readonly<CivicZone>[]{
 const raw=world.getDynamicProperty(CIVIC_KEY);if(raw===undefined)return NO_CIVIC_ZONES;
 const text=String(raw);
 if(civicView?.raw!==text)civicView={raw:text,zones:deepFreeze(validateCivicZones(JSON.parse(text)))};
 return civicView.zones;
}
const PENDING_KEY=CIVIC_KEY+'_pending';
export function civicRegistrationPending():boolean{return world.getDynamicProperty(PENDING_KEY)!==undefined;}
export function waitForCivicRegistration(zone:CivicZone):Promise<void>{
 const expected=JSON.stringify(zone),deadline=system.currentTick+100;
 return new Promise((resolve,reject)=>{
  const poll=()=>{try{
   if(!civicRegistrationPending()){
    if(civicZones().some(z=>JSON.stringify(z)===expected))resolve();else reject(Error('Land Claim registration was rejected; the placed structure remains for operator review'));
   }else if(system.currentTick>=deadline)reject(Error('Structure placed; claim acknowledgement is still pending. Do not place it again.'));
   else system.runTimeout(poll,5);
  }catch(error){reject(error);}};poll();
 });
}
export function saveCivicZone(zone:CivicZone):void{
 installCivicAcknowledgements();
 if(world.getDynamicProperty(PENDING_KEY)!==undefined)throw Error('A civic registration is awaiting the Land Claim acknowledgement; retry shortly or inspect server diagnostics');
 const old=civicZones(),next=validateCivicZones([...old.filter(z=>z.id!==zone.id),zone]);
 const pending={requestId:`civic_${Date.now()}_${Math.floor(Math.random()*1000000)}`,zones:next};
 const encoded=JSON.stringify(pending);world.setDynamicProperty(PENDING_KEY,encoded);
 if(world.getDynamicProperty(PENDING_KEY)!==encoded)throw Error('Civic registration save not verified');
 try{broadcastCivicZones();}catch(error){console.warn(`[CIVIC_REGISTRATION] Pending claim bridge acknowledgement: ${String(error)}`);}
}
export function broadcastCivicZones():void{
 const raw=world.getDynamicProperty(PENDING_KEY),pending=raw===undefined?undefined:JSON.parse(String(raw));
 world.getDimension('minecraft:overworld').runCommand('scriptevent economy:civic_zones '+JSON.stringify({version:1,zones:pending?.zones??civicZones(),requestId:pending?.requestId??'heartbeat'}));
}
let bridgeInstalled=false;
export function installCivicAcknowledgements():void{
 if(bridgeInstalled)return;bridgeInstalled=true;
 system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=='economy:civic_zones_ack'||event.sourceType!==ScriptEventSource.Server||event.sourceEntity||event.sourceBlock)return;
  try{
   const ack=JSON.parse(event.message),raw=world.getDynamicProperty(PENDING_KEY);if(raw===undefined)return;
   const pending=JSON.parse(String(raw));if(ack.requestId!==pending.requestId)return;
   if(ack.ready===true){validateCivicZones(pending.zones);world.setDynamicProperty(CIVIC_KEY,JSON.stringify(pending.zones));}
   else console.warn(`[CIVIC_REGISTRATION_REJECTED] ${String(ack.error)}`);
   world.setDynamicProperty(PENDING_KEY,undefined);
  }catch(error){console.warn(`[CIVIC_ACK] ${String(error)}`);}
 });
}
export function townAt(dimension:string,p:CivicPoint):Readonly<CivicZone>|undefined{return civicZonesView().find(z=>z.kind==='town'&&contains(z,dimension,p));}
export function civicFixture(block:{dimension:{id:string};location:CivicPoint;typeId:string}):'lottery'|'bounty'|'map'|undefined{
 for(const zone of civicZones())if(contains(zone,block.dimension.id,block.location)){
  const f=zone.fixtures.find(f=>f.x===block.location.x&&f.y===block.location.y&&f.z===block.location.z&&f.typeId===block.typeId);if(f)return f.service;
 }
 return undefined;
}
