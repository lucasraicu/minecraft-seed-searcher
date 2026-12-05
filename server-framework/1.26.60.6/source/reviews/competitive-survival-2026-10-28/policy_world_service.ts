/** Real native damage, death, respawn and before-leave producers. Private claims
 * are seeded by the disclosed server-only fixture inside the Land Claim pack;
 * the production claim protection and departure-safety listeners are unchanged. */
import {world,system,GameMode,ItemStack,EntityDamageCause,PlayerPermissionLevel,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {WeeklyCompetition} from '../../server-addons/economy/src/core/weekly_competition.js';
import {chicagoCivilToUtcEpoch,utcEpochToChicagoCivil} from '../../server-addons/economy/src/core/lottery_schedule.js';
import {installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../server-addons/economy/src/gameplay/financial_gameplay.js';
import {installCombatAndBountySubsystem,createBedrockCombatEnvironmentPort,productionCombatReadiness,resetCombatSubsystemForTesting} from '../../server-addons/economy/src/gameplay/combat_integration.js';
import {assert,wait} from './native_support.js';
const KEY='qualification:competitive_policy_world';
const health=(player:Player)=>player.getComponent('minecraft:health')!.currentValue;
export async function qualifyNativePolicyWorld(platform:EconomyPlatform,players:readonly [Player,Player,Player],receipt:any):Promise<void>{
 const originalNow=Date.now,start=originalNow(),civil=utcEpochToChicagoCivil(start-86400000),noon=chicagoCivilToUtcEpoch(civil.year,civil.month,civil.day,12,0).epochMs;let realClock=false, elapsedFixtureMs=0;
 Date.now=()=>realClock?originalNow():noon+originalNow()-start+elapsedFixtureMs;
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
  // A fresh hunter/target pair avoids the earlier unlicensed fight. All damage below
  // is native. Advance only the documented daytime fixture clock to test beyond 10s.
  for(const actor of [a,admin]){
   const inv=actor.getComponent('minecraft:inventory')!.container!;
   assert(!inv.getItem(35),'Counter fixture funding slot occupied');
   inv.setItem(35,new ItemStack('minecraft:diamond',4));
   assert(platform.engine.deposit(platform.account(actor),4).ok,'Native counter funding failed');
  }
  finance.combat.postBounty(owner,attacker,20,finance.gateway.nextSequence('bounty:'+owner),Date.now());
  finance.combat.acceptHunt(operator,attacker,finance.gateway.nextSequence('hunt:'+operator),Date.now());
  admin.teleport({x:174.5,y:80,z:120.5},{dimension});
  b.getComponent('minecraft:health')!.setCurrentValue(14);await wait(12);
  b.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:admin});await wait(2);
  const fight=finance.counterDeparture?.(operator,Date.now());
  assert(fight?.huntEpisode&&fight.defender===attacker,'Actual licensed hit did not open a counter window');
  elapsedFixtureMs+=40000;
  const hunterCoins=platform.engine.getAccount(operator)!.coins,targetCoins=platform.engine.getAccount(attacker)!.coins;
  const remaining=finance.counterDeparture?.(operator,Date.now());assert(remaining?.lastHitAt===fight.lastHitAt,'Hunter window lost before sixty seconds');
  admin.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(5);
  assert(health(admin)<=0&&!finance.combat.isAcceptedHunter(operator,attacker,Date.now()),'Native defensive kill retained the hunter licence');
  assert(platform.engine.getAccount(operator)!.coins===hunterCoins-5&&platform.engine.getAccount(attacker)!.coins===targetCoins+5,'Native counter transferred the wrong wallet amount');
  const counterNotice=finance.gateway.read<{amount:number;life:number;hunter:string;heal:boolean}>('combat:counter_won:'+attacker);
  assert(counterNotice?.hunter===operator&&counterNotice.amount===5&&counterNotice.heal===true,'Native counter reward receipt missing');
  receipt.checks.nativeLicensedCounterAfterFortySeconds=true;
  const counter={hunter:operator,target:attacker,life:fight.initiatorLife,notice:counterNotice,hunterCoins:hunterCoins-5,targetCoins:targetCoins+5};
  // Use real wall time for the cross-pack five-second departure proof. Moving
  // forward from the daytime fixture avoids fabricating a bridge timestamp.
  realClock=true;finance.evening.tick();await wait(12);const graveIds=dimension.getEntities({type:'entity:grave_inventory'}).map(entity=>entity.id),balance=platform.engine.getAccount(attacker)!.coins;
  // Seed a current tag after changing the fixture clock to real bridge time;
  // actual native hit authorization/credit was exercised above. The departure,
  // captured location, claim lookup and trusted acknowledgement remain native.
  finance.combatLog!.coordinator.acceptedHit(attacker,owner);receipt.protectedBaseCombatTagSeeded=true;a.teleport({x:166.5,y:80,z:120.5},{dimension});(a as any).disconnect();await wait(12);
  const record=finance.combatLog!.recovery.read(owner);assert(record?.phase==='EXEMPT'&&record.safety?.status==='SAFE'&&record.safety.claimId==='qualification_policy_claim_overworld'&&!platform.engine.isAccountFenced(owner),'Native protected-base before-leave did not obtain an exact fresh authoritative exemption');
  assert(dimension.getEntities({type:'entity:grave_inventory'}).map(entity=>entity.id).every(id=>graveIds.includes(id))&&platform.engine.getAccount(attacker)!.coins===balance,'Safe native base departure fabricated a grave or payout');
  // The clock handover can separately settle yesterday's bounties. Compare cold
  // balances to the final capture tick; the exact five-coin transfer was checked above.
  counter.hunterCoins=platform.engine.getAccount(operator)!.coins;counter.targetCoins=balance;
  world.setDynamicProperty(KEY,JSON.stringify({version:1,owner,attacker,record,balance,counter}));receipt.checks.nativeProtectedBaseDeparture=true;receipt.protectedDeparture=record;
 }finally{resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();Date.now=originalNow;system.afterEvents.scriptEventReceive.unsubscribe(listener);}
}
export function verifyStoppedNativePolicyWorld(platform:EconomyPlatform,receipt:any):void {
 const raw=world.getDynamicProperty(KEY);assert(typeof raw==='string','Stopped native producer checkpoint missing');const saved=JSON.parse(raw);assert(saved.version===1,'Stopped producer checkpoint malformed');
 const counter=saved.counter,gateway=platform.services!.gateway;
 assert(counter&&counter.notice.life===counter.life&&JSON.stringify(gateway.read('combat:counter_won:'+counter.target))===JSON.stringify(counter.notice),'Stopped counter receipt changed');
 assert(platform.engine.getAccount(counter.hunter)?.coins===counter.hunterCoins&&platform.engine.getAccount(counter.target)?.coins===counter.targetCoins,'Stopped counter balances changed');
 receipt.checks.nativeCounterStoppedOnce=true;
 const hold=platform.engine.getLedger().publicHolds.get(`combat:disconnect:${saved.owner}`),record=hold?.payload?JSON.parse(hold.payload).data:undefined;
 assert(JSON.stringify(record)===JSON.stringify(saved.record)&&record?.phase==='EXEMPT'&&!platform.engine.isAccountFenced(saved.owner)&&platform.engine.getAccount(saved.attacker)?.coins===saved.balance,'Stopped native protected departure lost its exemption or replayed a payout');receipt.checks.nativeProtectedBaseStoppedRecovery=true;
}
