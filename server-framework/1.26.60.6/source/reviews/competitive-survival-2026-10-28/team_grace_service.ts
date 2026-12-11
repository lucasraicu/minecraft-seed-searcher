import {world,system,GameMode,type Player} from '@minecraft/server';
// @ts-ignore native test dependency
import * as gameTest from '@minecraft/server-gametest';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {teamBaseBridge} from '../../server-addons/economy/src/runtime/team_base_bridge.js';
import {teamNumber} from '../../server-addons/economy/src/core/team_bases.js';
import {TeamService} from '../../server-addons/economy/src/core/teams.js';
import {assert,wait} from './native_support.js';

const KEY='qualification:grace_transition', DAY=86400000;
// Wednesday at 18:00 UTC, well outside Saturday's competitive roster lock.
const start=Date.UTC(2030,11,4,18);
interface Plot {serial:number;team:number;published:boolean;owner:string;}
async function query(request:string,owners?:Player[]):Promise<(Plot|null)[]> {
 let rows:(Plot|null)[]|undefined;
 const subscription=system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=='qualification:grace_report'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;
  const ack=JSON.parse(event.message);if(ack.request===request)rows=ack.rows;
 });
 try{
  system.sendScriptEvent('qualification:grace_plots',JSON.stringify({request,action:owners?'seed':'inspect',owners:owners?.map(p=>({id:p.id,name:p.name}))}));
  for(let i=0;i<60&&!rows;i++)await wait(1);
  assert(rows?.length===2,'Land Claim did not return both native plot observations');return rows;
 }finally{system.afterEvents.scriptEventReceive.unsubscribe(subscription);}
}
function publishAt(bridge:ReturnType<typeof teamBaseBridge>,now:number) {
 const previous=Date.now;try{Date.now=()=>now;bridge.publish();}finally{Date.now=previous;}
}
export async function captureGrace(platform:EconomyPlatform,owner:Player,receipt:any){
 const dim=world.getDimension('minecraft:overworld'),gateway=platform.services!.gateway,bridge=teamBaseBridge(platform,gateway);
 const other=gameTest.spawnSimulatedPlayer({dimension:dim,x:22,y:82,z:18},'NativeGraceMember',GameMode.Creative) as Player;
 try{
  await wait(3);const leader=platform.account(owner),member=platform.account(other);
  const seeded=await query('capture_seed',[owner,other]),[house,second]=seeded;assert(house&&second,'Missing seeded houses');
  const teams=new TeamService(gateway,()=>true,bridge),seq=(id:string)=>gateway.nextSequence('teams:'+id);
  const team=teams.create(leader,'Native Grace Team','GRACE',seq(leader),start,[house.serial]).teamId;
  teams.invite(leader,member,seq(leader),start);teams.join(member,team,seq(member),start,[second.serial]);
  publishAt(bridge,start+DAY-1);await wait(24);
  const before=await query('capture_before_expiry');
  assert(before.every((plot,i)=>plot&&plot.serial===seeded[i]!.serial&&plot.team===0&&plot.owner===seeded[i]!.owner),'Native solo house released before its last protected millisecond');
  teams.reclaimBase(leader,second.serial,seq(leader),start+DAY-1);publishAt(bridge,start+DAY-1);await wait(24);
  const [solo,reclaimed]=await query('capture_reclaimed');
  assert(solo?.owner===owner.id&&solo.team===0&&reclaimed?.team===teamNumber(team)&&!reclaimed.published,'Native manager reclaim did not privatize exactly one house');
  world.setDynamicProperty(KEY,JSON.stringify({house:house.serial,second:second.serial,team:teamNumber(team),owner:owner.id}));
  receipt.checks.nativeTeamGraceAndPrivateReclaim=true;
 }finally{try{(other as any).disconnect();}catch{}}
}
export async function restoreGrace(platform:EconomyPlatform,receipt:any){
 const raw=world.getDynamicProperty(KEY);assert(typeof raw==='string','No native grace checkpoint');
 const saved=JSON.parse(raw),bridge=teamBaseBridge(platform,platform.services!.gateway);
 publishAt(bridge,start+DAY-1);await wait(24);
 const [solo,team]=await query('restore_before_expiry');
 assert(solo&&team&&solo.serial===saved.house&&solo.owner===saved.owner&&team.serial===saved.second&&team.team===saved.team&&!team.published,'Cold grace or private team ownership changed');
 publishAt(bridge,start+DAY);await wait(24);
 const [released,retained]=await query('restore_expired');
 assert(released===null&&retained&&retained.serial===saved.second&&retained.team===saved.team&&!retained.published,'Protected land changed incorrectly at expiry');
 receipt.checks.nativeStoppedTeamGraceExpiry=true;
}
