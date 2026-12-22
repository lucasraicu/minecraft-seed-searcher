import {openCompetitionSetup} from '../../src/gameplay/competition_setup.js';
import {SessionManager} from '../../src/gameplay/validation.js';
import {test,beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,MockPlayer,createMockPlatform,PlayerPermissionLevel,MessageFormData} from './mock_minecraft.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {WeeklyCompetition} from '../../src/core/weekly_competition.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from '../core/mock_ports.js';
import {chicagoCivilToUtcEpoch} from '../../src/core/lottery_schedule.js';
import {installFinancialGameplay,resetFinancialGameplayForTesting,financialServices,setFinancialCombatPort,isBountyCombatAllowed,activateCompetitiveGameplay} from '../../src/gameplay/financial_gameplay.js';
import {BANK_CARD_OWNER_PROPERTY} from '../../src/gameplay/bank_access.js';
const T=chicagoCivilToUtcEpoch(2026,11,2,12,0).epochMs;
const original={now:Date.now,players:world.getAllPlayers,interval:system.runInterval,before:{...(world.beforeEvents as any)},after:{...(world.afterEvents as any)}};
class Signal {listeners:Array<(event:any)=>void>=[];subscribe(fn:(event:any)=>void){this.listeners.push(fn);}unsubscribe(fn:(event:any)=>void){this.listeners=this.listeners.filter(f=>f!==fn);}emit(event:any){for(const fn of [...this.listeners])fn(event);}}
let now=T;
beforeEach(()=>{now=T;Date.now=()=>now;resetFinancialGameplayForTesting();system.runInterval=()=>0;for(const key of ['entityHurt','playerLeave'])(world.beforeEvents as any)[key]=new Signal();for(const key of ['entityHurt','entityDie','playerSpawn','playerLeave'])(world.afterEvents as any)[key]=new Signal();});
afterEach(()=>{resetFinancialGameplayForTesting();Date.now=original.now;world.getAllPlayers=original.players;system.runInterval=original.interval;Object.assign(world.beforeEvents,original.before);Object.assign(world.afterEvents,original.after);});
// The Land Claim pack publishes an empty directory in these wilderness-only fixtures.
beforeEach(()=>{
  const objectives=new Map<string,any>();
  const add=(id:string)=>{
    const scores=new Map<string,number>();
    const board={getScore:(k:string)=>scores.get(k),setScore:(k:string,v:number)=>scores.set(k,v),
      getScores:()=>[...scores].map(([displayName,score])=>({participant:{displayName},score})),
      removeParticipant:(p:{displayName:string})=>scores.delete(p.displayName)};
    objectives.set(id,board);return board;
  };
  (world as any).scoreboard={getObjective:(id:string)=>objectives.get(id),addObjective:add};
  add('lc_base_plots').setScore('!epoch',1);
});
function fixture(launch=true){
  const {platform}=createMockPlatform();platform.bank.maintenance=false;
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  const players=['a','b','poster','admin'].map(id=>new MockPlayer(`entity_${id}`,id.toUpperCase()));
  for(const player of players){const id=player.name.toLowerCase();inventory.getOrCreateInventory(id).diamonds=100;assert.equal(engine.deposit(id,100).ok,true);engine.activateBankCard(id);
    const properties=new Map<string,unknown>();(player as any).getDynamicProperty=(key:string)=>properties.get(key);(player as any).setDynamicProperty=(key:string,value:unknown)=>{if(value===undefined)properties.delete(key);else properties.set(key,value);};
    player.getComponent=(key:string)=>key==='minecraft:inventory'?{container:{size:1,getItem:()=>({typeId:'economy:bank_card',getDynamicProperty:(key:string)=>key===BANK_CARD_OWNER_PROPERTY?id:undefined})}} as any:undefined;
  }
  engine.getBankCommission=()=>({commissioned:true,dimension:'minecraft:overworld',bounds:{min:{x:-100,y:0,z:-100},max:{x:-90,y:1,z:-90}}} as any);platform.engine=engine as any;platform.account=(player:any)=>player.name.toLowerCase();
  if(launch)new WeeklyCompetition(new FinancialGateway(engine)).activate('admin',chicagoCivilToUtcEpoch(2026,10,28,12,0).epochMs,()=>{});
  world.getAllPlayers=()=>players as any;installFinancialGameplay(platform);const state=financialServices()!;
  setFinancialCombatPort(undefined,()=> 'WILDERNESS');
  const [a,b]=players;
  const hit=(attacker=a,target=b,projectile=false)=>{
    const damageSource=projectile?{cause:'projectile',damagingProjectile:{getComponent:()=>({owner:attacker})}}:{cause:'entityAttack',damagingEntity:attacker};
    const event={hurtEntity:target,damage:3,damageSource,cancel:false};(world.beforeEvents as any).entityHurt.emit(event);
    if(!event.cancel)(world.afterEvents as any).entityHurt.emit(event);return event;
  };
  const die=(victim=b,killer?:MockPlayer)=>{(world.afterEvents as any).entityDie.emit({deadEntity:victim,damageSource:killer?{cause:'entityAttack',damagingEntity:killer}:{cause:'fall'}});};
  return {players,a,b,platform,engine,state,storage,inventory,escrow,hit,die};
}
test('native-shaped ordinary melee/projectiles are legal in every supported dimension and accepted bounty enrollment stays separate',()=>{
  const f=fixture();assert.equal(f.state.combat.newTermsVersion,2);
  for(const dimension of ['minecraft:overworld','minecraft:nether','minecraft:the_end']){
    f.a.dimension={id:dimension};f.b.dimension={id:dimension};assert.equal(f.hit(f.a,f.b,dimension!=='minecraft:overworld').cancel,false);
  }
  f.state.combat.postBounty('poster','b',20,1,now);const before=f.engine.getAccount('a')!.coins;
  assert.equal(f.hit().cancel,false);assert.equal(f.state.combat.isAcceptedHunter('a','b',now),false);
  f.die(f.b,f.a);assert.equal(f.state.combat.profile('a').streak.currentStreak,1);assert.equal(f.engine.getAccount('a')!.coins,before);
  assert.equal(f.engine.getLedger().publicHolds.get('combat:bounty:b')!.coins,20);assert.equal(f.state.combat.profile('b').streak.currentStreak,0);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('native-shaped target and attacker civic protections are bilateral, and same social teammates cannot fight',()=>{
  const f=fixture();f.state.combat.postBounty('poster','b',10,1,now);f.state.combat.acceptHunt('a','b',1,now);
  setFinancialCombatPort(undefined,p=>p.id===f.a.id?'PLAZA_SAFE':'WILDERNESS');assert.equal(f.hit().cancel,true);
  setFinancialCombatPort(undefined,p=>p.id===f.b.id?'PLAZA_SAFE':'WILDERNESS');assert.equal(f.hit().cancel,true);
  setFinancialCombatPort(undefined,()=> 'WILDERNESS');
  // A separate fresh fixture has no conflicting accepted hunts to change its roster.
  resetFinancialGameplayForTesting();const g=fixture(),teams=g.state.teams,seq=(id:string)=>g.state.gateway.nextSequence(`teams:${id}`);
  const team=teams.create('a','Alpha','ALP',seq('a'),now).teamId;teams.invite('a','b',seq('a'),now);teams.join('b',team,seq('b'),now);
  assert.equal(g.hit().cancel,true);assert.equal(g.hit(g.a,g.b,true).cancel,true);assert.equal(isBountyCombatAllowed(g.a.id,g.b.id),false);
});
test('warning-period ordinary damage retains attribution and progress, while22:00peace blocks further native attacks',()=>{
  const f=fixture();now=chicagoCivilToUtcEpoch(2026,11,2,21,45).epochMs;
  assert.equal(f.hit().cancel,false);f.die();assert.equal(f.state.combat.profile('a').streak.currentStreak,1,'Recent authorized damage attributes the fall even while hunts pause');
  now=chicagoCivilToUtcEpoch(2026,11,2,22,0).epochMs;assert.equal(f.hit().cancel,true);
});
test('an actual respawn is shielded through reconnect until30seconds or a legal outgoing native hit',()=>{
  const f=fixture();f.die(f.a);(world.afterEvents as any).playerSpawn.emit({player:f.a,initialSpawn:false});
  assert.equal(f.state.combat.respawnShieldUntil('a',now),now+30000);assert.equal(f.hit(f.b,f.a).cancel,true);
  (world.afterEvents as any).playerSpawn.emit({player:f.a,initialSpawn:true});assert.equal(f.state.combat.respawnShieldUntil('a',now),now+30000);
  assert.equal(f.hit(f.a,f.b).cancel,false);assert.equal(f.state.combat.respawnShieldUntil('a',now),undefined);assert.equal(f.hit(f.b,f.a).cancel,false);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('a third attacker cannot erase a recent combat obligation by replacing the victim attribution tag',()=>{
 const f=fixture(),third=f.players[2];f.hit(f.a,f.b);now+=1000;f.hit(third,f.b);
 assert.equal(f.state.combatTagUntil?.('a'),T+10000);assert.equal(f.state.combatTagUntil?.('b'),T+11000);assert.equal(f.state.combatTagUntil?.('poster'),T+11000);
 assert.throws(()=>f.state.teams.create('a','Unsafe','BAD',f.state.gateway.nextSequence('teams:a'),now),/eligible|combat|unavailable/i);
 now=T+10001;assert.ok((f.state.combatTagUntil?.('a')??0)<=now);assert.ok((f.state.combatTagUntil?.('b')??0)>now);
});


function launchReady(funded=true){
 const f=fixture(false);f.platform.bank.maintenance=true;
 for(const key of ['isNativeCompetitivePolicyQualified','isNativePracticeQualified','isNativeHuntingCacheQualified','isNativeStaffReserveQualified','isNativeShelfDisplayQualified','isNativeCatalogQualified'])(f.platform as any)[key]=()=>true;
 f.state.staffReserve.config=()=>({version:1,sourceId:'verified:staff',dimension:'minecraft:overworld',x:0,y:80,z:0,revision:1,configuredBy:'admin',configuredAt:now});
 if(funded){f.inventory.getOrCreateInventory('admin').diamonds=1280;assert.equal(f.engine.depositRoyalDiamonds('admin',1280,1).ok,true);}
 return f;
}
test('explicit qualified activation switches the existing runtime policy owner immediately and preserves funded legacy promises',()=>{
 const f=launchReady();assert.equal(f.state.combat.newTermsVersion,1);f.state.combat.postBounty('poster','b',20,1,now);const promised=JSON.stringify(f.engine.getLedger().publicHolds.get('combat:bounty:b'));
 const launched=activateCompetitiveGameplay(f.platform,'admin',now,()=>{});assert.equal(f.state.combat.newTermsVersion,3);assert.equal(JSON.stringify(f.engine.getLedger().publicHolds.get('combat:bounty:b')),promised);assert.ok(launched.firstWeekStartAt>now);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 const generation=f.engine.getLedger().generation;const again=activateCompetitiveGameplay(f.platform,'admin',now,()=>{});assert.deepEqual(again,launched);assert.equal(f.engine.getLedger().generation,generation,'Repeated activation issues no award or new launch');
 f.platform.bank.maintenance=false;assert.equal(f.hit().cancel,false,'Callbacks now resolve the competitive policy owner');
});
test('existing competition upgrades v3 funding explicitly and preserves the original launch across cold load',()=>{
 const f=launchReady();
 const existing=f.state.weekly.activate('admin',now-9*86_400_000,()=>{});
 const launchBytes=JSON.stringify(f.engine.getLedger().publicHolds.get('competition:launch'));
 assert.deepEqual(activateCompetitiveGameplay(f.platform,'admin',now,()=>{}),existing);
 assert.equal(f.state.combat.newTermsVersion,3);
 assert.equal(JSON.stringify(f.engine.getLedger().publicHolds.get('competition:launch')),launchBytes);
 assert.equal(f.engine.getLedger().publicHolds.get('royal:free')?.coins,12800);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
 assert.equal(cold.initialize().ok,true);
 cold.getBankCommission=f.engine.getBankCommission;
 resetFinancialGameplayForTesting();
 f.platform.engine=cold as any;
 installFinancialGameplay(f.platform);
 assert.equal(financialServices()?.combat.newTermsVersion,3);
 assert.equal(JSON.stringify(cold.getLedger().publicHolds.get('competition:launch')),launchBytes);
});
test('missing native feature proof, missing reserve, lost authorization or an open bank cannot publish competition activation',()=>{
 for(const failure of ['proof','reserve','permission','maintenance','underfunded']){
  resetFinancialGameplayForTesting();const f=launchReady(failure!=='underfunded');if(failure==='proof')(f.platform as any).isNativeCatalogQualified=()=>false;else if(failure==='reserve')f.state.staffReserve.config=()=>undefined;else if(failure==='maintenance')f.platform.bank.maintenance=false;
  assert.throws(()=>activateCompetitiveGameplay(f.platform,'admin',now,()=>{if(failure==='permission')throw Error('Operator revoked');}));assert.equal(f.state.weekly.launch(),undefined);assert.equal(f.state.combat.newTermsVersion,1);
 }
});
test('competition activation form requires the same operator session after confirmation and discloses the first full Sunday',async()=>{
 const f=launchReady(),player=f.players[3],show=MessageFormData.prototype.show;player.playerPermissionLevel=PlayerPermissionLevel.Operator;
 (f.platform.bank as any).getState=()=>({dimension:player.dimension.id,cx:player.location.x,cz:player.location.z,origin:{x:0,y:60,z:0}});SessionManager.acquire(player as any,'admin');let body='';
 try{
  MessageFormData.prototype.show=async function(){body=this.bodyText!;SessionManager.release(player as any);SessionManager.acquire(player as any,'replacement');return {selection:0};};
  await openCompetitionSetup(player as any,f.platform);assert.match(body,/2026-11-08/);assert.match(body,/Existing funded bounties/);assert.equal(f.state.weekly.launch(),undefined);assert.equal(f.state.combat.newTermsVersion,1);
 }finally{MessageFormData.prototype.show=show;SessionManager.release(player as any);}
});
test('a death cleans matching bounty compasses once per online player and leaves every other item (patch 16)',()=>{
  const f=fixture();
  for(const player of f.players)(world.afterEvents as any).playerSpawn.emit({player,initialSpawn:true});
  const scans=new Map<string,number>(),bags=new Map<string,any[]>();
  const compass=(target:string)=>({typeId:'economy:bounty_compass',getDynamicProperty:(key:string)=>key==='economy:target'?target:undefined});
  for(const player of f.players){
    const id=player.name.toLowerCase(),card={typeId:'economy:bank_card',getDynamicProperty:(key:string)=>key===BANK_CARD_OWNER_PROPERTY?id:undefined};
    const bag=[card,player===f.a?compass('b'):player===f.players[2]?compass('a'):{typeId:'minecraft:compass'}];bags.set(id,bag);
    (player as any).selectedSlotIndex=0;
    player.getComponent=(key:string)=>key==='minecraft:inventory'?{container:{size:bag.length,
      getItem:(slot:number)=>{if(slot===1)scans.set(id,(scans.get(id)??0)+1);return bag[slot];},setItem:(slot:number,item:any)=>{bag[slot]=item;}}} as any:undefined;
  }
  f.die(f.b);
  assert.equal(bags.get('a')![1],undefined,'the compass tracking the dead player is removed');
  assert.equal(bags.get('poster')![1]?.typeId,'economy:bounty_compass','a compass for another target is kept');
  assert.equal(bags.get('admin')![1]?.typeId,'minecraft:compass','a regular compass is kept');
  for(const id of ['a','poster','admin'])assert.equal(scans.get(id),1,`${id} is scanned once, not once per roster`);
});
