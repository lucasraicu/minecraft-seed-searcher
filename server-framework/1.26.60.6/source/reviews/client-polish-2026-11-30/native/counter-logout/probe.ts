// The native policy seed contains a commissioned bank and verified wilderness floor.
import {world,system,EntityDamageCause,GameMode,ItemStack,type Player} from '@minecraft/server';
// @ts-ignore isolated BDS fixture module
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform} from '../../../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../../../server-addons/economy/src/runtime/layout.js';
import {financialServices,installFinancialGameplay} from '../../../../server-addons/economy/src/gameplay/financial_gameplay.js';
import {installCombatAndBountySubsystem,createBedrockCombatEnvironmentPort,productionCombatReadiness} from '../../../../server-addons/economy/src/gameplay/combat_integration.js';
import {assert,wait} from '../../../competitive-survival-2026-10-28/native_support.js';

const key='qualification:unsafe_counter_test';
system.run(async()=>{
 const prior=world.getDynamicProperty(key);
 const receipt:any={probe:'unsafe-counter-logout-v1',phase:prior?'restore':'capture',status:'FAIL',errors:[]};
 const actors:Player[]=[];
 try{
  configureBankLayout(BANK_LAYOUT);const p=createPlatform(),dim=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('logout_test_'+receipt.phase,{dimension:dim,from:{x:160,y:64,z:112},to:{x:191,y:100,z:143}});
  await wait(5);
  const gateway=p.services!.gateway;
  const observed=(hunter:string,target:string)=>({
   record:gateway.read<any>('combat:disconnect:'+hunter),notice:gateway.read<any>('combat:counter_won:'+target),
   hunterCoins:p.engine.getAccount(hunter)?.coins,targetCoins:p.engine.getAccount(target)?.coins
  });
  if(prior){
   const saved=JSON.parse(String(prior)),value=observed(saved.hunter,saved.target);
   assert(JSON.stringify(value)===JSON.stringify(saved.observed),'Stopped receipt, credit or wallet changed');
   receipt.counter=value.record.counterResult;
  }else{
   p.isNativeCompetitivePolicyQualified=()=>true;p.isNativePracticeQualified=()=>true;
   installFinancialGameplay(p);
   const resolver=(id:string)=>actors.find(a=>a.isValid&&(a.id===id||p.account(a)===id));
   const installed=installCombatAndBountySubsystem(p,{...productionCombatReadiness(p),playerResolver:resolver,combatEnvPort:createBedrockCombatEnvironmentPort(resolver),zoneConfig:{dimension:dim.id,arenaBounds:{min:{x:118,y:80,z:118},max:{x:131,y:100,z:126}},arenaPublicBounds:{min:{x:116,y:79,z:116},max:{x:139,y:103,z:129}},plazaSafeBounds:{min:{x:133,y:79,z:118},max:{x:139,y:84,z:124}},safePlazaSpawn:{x:135.5,y:80,z:120.5},arenaSpectatorSpawn:{x:135.5,y:80,z:120.5},arenaTeamSpawns:{team_a:[{x:120.5,y:80,z:120.5},{x:120.5,y:80,z:122.5}],team_b:[{x:126.5,y:80,z:120.5},{x:126.5,y:80,z:122.5}]}}});
   assert(installed.operational,'Combat hooks unavailable: '+JSON.stringify(installed.readiness));
   for(const [i,name] of ['CounterSponsor','CounterDefender','CounterHunter'].entries()){
    actors.push(gameTest.spawnSimulatedPlayer({dimension:dim,x:172.5+i*2,y:80,z:120.5},name,GameMode.Survival));
   }
   await wait(30);
   const [s,d,h]=actors,[sponsor,target,hunter]=actors.map(a=>p.account(a)),f=financialServices()!;
   assert(f.combatLog?.qualified()&&f.classify?.(h)==='WILDERNESS'&&f.classify?.(d)==='WILDERNESS','Wilderness combat-log producer unavailable');
   for(const player of [s,d,h]){
    const inv=player.getComponent('minecraft:inventory')!.container!;
    assert(!inv.getItem(35),'Fixture funding slot occupied');inv.setItem(35,new ItemStack('minecraft:diamond',4));
    assert(p.engine.deposit(p.account(player),4).ok,'Native funding failed');
   }
   f.combat.postBounty(sponsor,target,20,gateway.nextSequence('bounty:'+sponsor),Date.now());
   f.combat.acceptHunt(hunter,target,gateway.nextSequence('hunt:'+hunter),Date.now());
   const before=observed(hunter,target);
   d.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:h});await wait(2);
   const episode=f.counterDeparture?.(hunter,Date.now());
   assert(episode?.huntEpisode&&episode.defender===target,'Accepted hit missing');
   await wait(240);
   receipt.elapsedMs=Date.now()-episode.lastHitAt;
   assert(receipt.elapsedMs>10000&&receipt.elapsedMs<60000,'Departure outside required counter interval');
   (h as any).disconnect();await wait(35);
   const value=observed(hunter,target);
   assert(value.record?.safety?.status==='UNSAFE'&&value.record.counterResult?.amount===5&&value.notice?.hunter===hunter,'Unsafe departure or counter settlement missing: '+JSON.stringify(value));
   assert(value.hunterCoins===before.hunterCoins!-5&&value.targetCoins===before.targetCoins!+5&&!f.combat.isAcceptedHunter(hunter,target,Date.now()),'Wallet or licence failed');
   world.setDynamicProperty(key,JSON.stringify({hunter,target,observed:value}));receipt.counter=value.record.counterResult;
  }
  receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{for(const a of actors)if(a.isValid)(a as any).disconnect();console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
