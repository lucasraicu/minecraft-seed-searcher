import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {PhoenixRecovery} from '../../src/core/phoenix_recovery.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
function fixture(){const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);engine.getOrCreateAccount('owner','Owner');engine.commit();const gateway=new FinancialGateway(engine),combat=new CombatServices(gateway);combat.beginLife('owner',false,1000);
 gateway.transact({issuer:'fixture_profile',sequence:1,body:{},now:1000},draft=>{const p=combat.profile('owner');p.streak={...p.streak,currentStreak:7,phoenixAvailable:true,phoenixConsumedThisStreak:false};draft.state('combat:profile:owner',p);return {seeded:true};});return {storage,inventory,escrow,engine,gateway,combat,service:new PhoenixRecovery(gateway,'boot1')};}
test('Phoenix requires durable arming and consumption retires the charge once across restart',()=>{
 const f=fixture();assert.equal(f.service.authorized('owner'),false);const lease=f.service.arm('owner',1001)!;assert.equal(lease.status,'ARMED');assert.equal(f.service.authorized('owner'),true);
 const generation=f.engine.getLedger().generation;f.service.arm('owner',1002);assert.equal(f.engine.getLedger().generation,generation);
 f.service.consume('owner',lease.id,1003);f.service.consume('owner',lease.id,1004);assert.equal(f.combat.profile('owner').streak.phoenixAvailable,false);assert.equal(f.combat.profile('owner').streak.currentStreak,7);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);const recovered=new PhoenixRecovery(new FinancialGateway(cold),'boot2');assert.equal(recovered.authorized('owner'),false);assert.equal(recovered.arm('owner',1005),undefined);
});
test('uncertain crash charge is spent rather than silently permitting another interception',()=>{
 const f=fixture();f.service.arm('owner',1001);const recovered=new PhoenixRecovery(f.gateway,'boot2');assert.equal(recovered.authorized('owner'),false);assert.equal(recovered.arm('owner',1002)!.status,'CONSUMED');assert.equal(recovered.authorized('owner'),false);assert.equal(f.combat.profile('owner').streak.phoenixAvailable,false);assert.equal(recovered.current('owner')!.spentReason,'UNCERTAIN_RESTART');
 recovered.consume('owner',1,1003);assert.equal(recovered.authorized('owner'),false);
});
test('arena admission blocks Phoenix arming without resetting wilderness eligibility',()=>{
 const f=fixture();f.gateway.transact({issuer:'fixture_arena',sequence:1,body:{},now:1001},draft=>{const p=f.combat.profile('owner');p.arenaMatch='arena1';draft.state('combat:profile:owner',p);return {arena:true};});
 assert.equal(f.service.arm('owner',1002),undefined);assert.equal(f.combat.profile('owner').streak.phoenixAvailable,true);
});
test('wrong incarnation or lease cannot consume another life charge',()=>{
 const f=fixture(),lease=f.service.arm('owner',1001)!;assert.throws(()=>f.service.consume('owner',lease.id+1,1002),/not authorized/);
 f.gateway.transact({issuer:'fixture_life',sequence:1,body:{},now:1003},draft=>{draft.state('combat:life:owner',{sequence:2,dead:false});return {changed:true};});assert.equal(f.service.authorized('owner'),false);assert.throws(()=>f.service.consume('owner',lease.id,1004),/not authorized/);
});

test('stale eligibility cannot rearm a consumed charge; a later ascension epoch can earn a new one',()=>{
 const f=fixture(),lease=f.service.arm('owner',1001)!;f.service.consume('owner',lease.id,1002);
 const set=(sequence:number,ascensions:number)=>f.gateway.transact({issuer:'fixture_eligibility',sequence,body:{ascensions},now:1003+sequence},draft=>{const p=f.combat.profile('owner');p.streak={...p.streak,currentStreak:7,totalAscensions:ascensions,phoenixAvailable:true,phoenixConsumedThisStreak:false};draft.state('combat:profile:owner',p);return {seeded:true};});
 set(1,0);assert.equal(f.service.arm('owner',1005)!.status,'CONSUMED');assert.equal(f.service.authorized('owner'),false);
 set(2,1);assert.equal(f.service.arm('owner',1006)!.status,'ARMED');assert.equal(f.service.authorized('owner'),true);
});
