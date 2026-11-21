/** Real native damage, death, respawn and before-leave producers. Private claims
 * are seeded by the disclosed server-only fixture inside the Land Claim pack;
 * the production claim protection and departure-safety listeners are unchanged. */
import {world,system,GameMode,EntityDamageCause,PlayerPermissionLevel,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {WeeklyCompetition} from '../../server-addons/economy/src/core/weekly_competition.js';
import {chicagoCivilToUtcEpoch,utcEpochToChicagoCivil} from '../../server-addons/economy/src/core/lottery_schedule.js';
import {installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../server-addons/economy/src/gameplay/financial_gameplay.js';
import {installCombatAndBountySubsystem,createBedrockCombatEnvironmentPort,productionCombatReadiness,resetCombatSubsystemForTesting} from '../../server-addons/economy/src/gameplay/combat_integration.js';
import {assert,wait} from './native_support.js';
const KEY='qualification:competitive_policy_world';
const health=(player:Player)=>player.getComponent('minecraft:health')!.currentValue;
export async function qualifyNativePolicyWorld(platform:EconomyPlatform,players:readonly [Player,Player,Player],receipt:any):Promise<void>{
 const originalNow=Date.now,start=originalNow(),civil=utcEpochToChicagoCivil(start-86400000),noon=chicagoCivilToUtcEpoch(civil.year,civil.month,civil.day,12,0).epochMs;let realClock=false;
 Date.now=()=>realClock?originalNow():noon+originalNow()-start;
 const [a,b,admin]=players,owner=platform.account(a),attacker=platform.account(b),operator=platform.account(admin),acknowledgements=new Map<string,any>();
 const listener=(event:any)=>{if(event.id==='qualification:private_claim_fixture_ack'&&event.sourceType==='Server'&&!event.sourceEntity&&!event.sourceBlock)try{const packet=JSON.parse(event.message);acknowledgements.set(packet.requestId,packet);}catch{}};
 system.afterEvents.scriptEventReceive.subscribe(listener);
 try{
  assert(admin.playerPermissionLevel===PlayerPermissionLevel.Operator,'Native world fixture needs an actual Operator');
  new WeeklyCompetition(platform.services!.gateway).activate(operator,Date.now(),()=>assert(admin.isValid&&admin.playerPermissionLevel===PlayerPermissionLevel.Operator,'Native fixture Operator changed'));
  platform.isNativeCompetitivePolicyQualified=()=>true;platform.isNativePracticeQualified=()=>true;receipt.policyNativeReadinessOverride=true;receipt.practiceProofOverrideForPolicy=true;receipt.productionReadinessGetters=true;receipt.policyDaytimeClockFixture=true;receipt.privateClaimsSeededInAuthoritativePack=true;
  installFinancialGameplay(platform);const resolver=(id:string)=>players.find(player=>player.isValid&&(player.id===id||platform.account(player)===id)),environment=createBedrockCombatEnvironmentPort(resolver),dimension=world.getDimension('minecraft:overworld');
  const installed=installCombatAndBountySubsystem(platform,{...productionCombatReadiness(platform),playerResolver:resolver,combatEnvPort:environment,zoneConfig:{dimension:dimension.id,arenaBounds:{min:{x:118,y:80,z:118},max:{x:131,y:100,z:126}},arenaPublicBounds:{min:{x:116,y:79,z:116},max:{x:139,y:103,z:129}},plazaSafeBounds:{min:{x:133,y:79,z:118},max:{x:139,y:84,z:124}},safePlazaSpawn:{x:135.5,y:80,z:120.5},arenaSpectatorSpawn:{x:135.5,y:80,z:120.5},arenaTeamSpawns:{team_a:[{x:120.5,y:80,z:120.5},{x:120.5,y:80,z:122.5}],team_b:[{x:126.5,y:80,z:120.5},{x:126.5,y:80,z:122.5}]}}});
  assert(installed.operational,'Native competitive damage producer is not operational: '+JSON.stringify(installed.readiness));const finance=financialServices()!;assert(finance.combat.newTermsVersion===2&&finance.combatLog?.qualified(),'Native policy did not install the actual v2/logout producer');
  for(const player of players)player.setGameMode(GameMode.Survival);await wait(5);
  receipt.nativeClaimDimensions=[];
  for(const id of ['minecraft:overworld','minecraft:nether','minecraft:the_end']){
   const d=world.getDimension(id);await world.tickingAreaManager.createTickingArea('competitive_policy_'+id.split(':')[1],{dimension:d,from:{x:144,y:64,z:112},to:{x:191,y:100,z:143}});await wait(2);
   // Nether terrain is generated on first entry even in a flat Overworld. This
   // explicit disposable-only19x9 fixture excavates four headroom layers there;
   // it never adopts/clears a container or changes the bank/customer region.
   for(let x=160;x<=178;x++){for(let z=116;z<=124;z++)for(let y=79;y<=83;y++){
    const block=d.getBlock({x,y,z});assert(block&&!block.getComponent('minecraft:inventory'),'Native terrain fixture encountered unavailable or container custody');
    assert(id==='minecraft:nether'||block.isAir||block.typeId==='minecraft:stone','Native non-Nether fixture would replace '+block.typeId);
   }if(x%4===0)await wait(1);}
   for(let x=160;x<=178;x++){for(let z=116;z<=124;z++){
    d.getBlock({x,y:79,z})!.setType('minecraft:stone');if(id==='minecraft:nether')for(let y=80;y<=83;y++)d.getBlock({x,y,z})!.setType('minecraft:air');
   }if(x%4===0)await wait(1);}if(id==='minecraft:nether')receipt.nativeDisposableNetherTerrainFixture=true;
   const requestId='qualification_policy_'+id.split(':')[1];dimension.runCommand('scriptevent qualification:private_claim_fixture '+JSON.stringify({version:1,requestId,dimension:id,owner:a.name}));await wait(4);
   assert(acknowledgements.get(requestId)?.ready===true&&acknowledgements.get(requestId)?.owner===a.name,'Real authoritative private claim fixture was not verified in '+id);
   a.teleport({x:172.5,y:80,z:120.5},{dimension:d});b.teleport({x:176.5,y:80,z:120.5},{dimension:d});a.getComponent('minecraft:health')!.setCurrentValue(20);await wait(12);
   const before=health(a);a.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(2);assert(health(a)<before,'Ordinary unlicensed native wilderness PvP was blocked in '+id);
   a.teleport({x:166.5,y:80,z:120.5},{dimension:d});a.getComponent('minecraft:health')!.setCurrentValue(20);b.getComponent('minecraft:health')!.setCurrentValue(20);await wait(12);
   const insideBefore=health(a),outsideBefore=health(b);a.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:b});b.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:a});await wait(2);
   assert(health(a)===insideBefore&&health(b)===outsideBefore,'Native private PvP protection was not bilateral in '+id);receipt.nativeClaimDimensions.push(id);
  }
  a.teleport({x:172.5,y:80,z:120.5},{dimension});b.teleport({x:176.5,y:80,z:120.5},{dimension});a.setSpawnPoint({dimension,x:172,y:80,z:120});await wait(12);
  a.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(5);assert(health(a)<=0&&finance.combat.profile(attacker).streak.currentStreak===1,'Actual ordinary native death did not reach competitive credit');
  assert((a as any).respawn()!==false,'Native shield fixture did not actually respawn');await wait(8);assert(finance.combat.respawnShieldUntil(owner,Date.now())!==undefined,'Actual native respawn did not create its thirty-second shield');
  const shielded=health(a);a.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(2);assert(health(a)===shielded,'Native outgoing attack damaged a respawn-shielded target');
  b.getComponent('minecraft:health')!.setCurrentValue(20);await wait(12);b.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:a});await wait(2);assert(health(b)<20&&finance.combat.respawnShieldUntil(owner,Date.now())===undefined,'Confirmed native outgoing hit did not remove the attacker shield');
  await wait(12);const unshielded=health(a);a.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(2);assert(health(a)<unshielded,'Native expired-on-attack shield continued blocking damage');
  receipt.checks.nativeOrdinaryPvpBilateralClaimsAndShield=true;
  // Use real wall time for the cross-pack five-second departure proof. Moving
  // forward from the daytime fixture avoids fabricating a bridge timestamp.
  realClock=true;finance.evening.tick();await wait(12);const graveIds=dimension.getEntities({type:'entity:grave_inventory'}).map(entity=>entity.id),balance=platform.engine.getAccount(attacker)!.coins;
  // Seed a current tag after changing the fixture clock to real bridge time;
  // actual native hit authorization/credit was exercised above. The departure,
  // captured location, claim lookup and trusted acknowledgement remain native.
  finance.combatLog!.coordinator.acceptedHit(attacker,owner);receipt.protectedBaseCombatTagSeeded=true;a.teleport({x:166.5,y:80,z:120.5},{dimension});(a as any).disconnect();await wait(12);
  const record=finance.combatLog!.recovery.read(owner);assert(record?.phase==='EXEMPT'&&record.safety?.status==='SAFE'&&record.safety.claimId==='qualification_policy_claim_overworld'&&!platform.engine.isAccountFenced(owner),'Native protected-base before-leave did not obtain an exact fresh authoritative exemption');
  assert(dimension.getEntities({type:'entity:grave_inventory'}).map(entity=>entity.id).every(id=>graveIds.includes(id))&&platform.engine.getAccount(attacker)!.coins===balance,'Safe native base departure fabricated a grave or payout');
  world.setDynamicProperty(KEY,JSON.stringify({version:1,owner,attacker,record,balance}));receipt.checks.nativeProtectedBaseDeparture=true;receipt.protectedDeparture=record;
 }finally{resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();Date.now=originalNow;system.afterEvents.scriptEventReceive.unsubscribe(listener);}
}
export function verifyStoppedNativePolicyWorld(platform:EconomyPlatform,receipt:any):void {
 const raw=world.getDynamicProperty(KEY);assert(typeof raw==='string','Stopped native producer checkpoint missing');const saved=JSON.parse(raw);assert(saved.version===1,'Stopped producer checkpoint malformed');
 const hold=platform.engine.getLedger().publicHolds.get(`combat:disconnect:${saved.owner}`),record=hold?.payload?JSON.parse(hold.payload).data:undefined;
 assert(JSON.stringify(record)===JSON.stringify(saved.record)&&record?.phase==='EXEMPT'&&!platform.engine.isAccountFenced(saved.owner)&&platform.engine.getAccount(saved.attacker)?.coins===saved.balance,'Stopped native protected departure lost its exemption or replayed a payout');receipt.checks.nativeProtectedBaseStoppedRecovery=true;
}
