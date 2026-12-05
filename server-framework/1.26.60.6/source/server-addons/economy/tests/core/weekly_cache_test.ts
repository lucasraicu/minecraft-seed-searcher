import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {WeeklyHuntingCaches,queueHuntingCache,HUNTING_CACHE_ITEMS,HUNTING_CACHE_CATALOG,type HuntingCachePlan} from '../../src/core/weekly_cache.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from './mock_ports.js';
const T=1793500000000,ID='competition:cache:2026-11-01:team_1';
function fixture(){
  const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const id of ['leader','member','later','operator'])engine.getOrCreateAccount(id,id);
  const gateway=new FinancialGateway(engine),service=new WeeklyHuntingCaches(gateway);
  const queue=(weekKey='2026-11-01',teamId='team_1')=>{
    const issuer='test_weekly_cache',sequence=gateway.nextSequence(issuer);
    gateway.transact({issuer,sequence,body:{weekKey,teamId},now:T},draft=>{queueHuntingCache(draft,{weekKey,teamId,teamName:'Alpha',leader:'leader',members:['leader','member'],createdAt:T});return {};});
  };queue();
  const plan=(outcome:'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS'='DELIVERED',owner='leader')=>{
    let writes=0;const record=service.record(ID),prepared:HuntingCachePlan={awardId:ID,recipient:owner,revision:record.revision,catalog:HUNTING_CACHE_CATALOG,
      manifest:'exact native nineteen-stack manifest',hasCapacity:true,nativeQualified:true,deliver:()=>{writes++;return outcome;}};
    return {prepared,writes:()=>writes};
  };
  return {storage,escrow,inventory,engine,gateway,service,queue,plan};
}
test('one complete19stack cache per winning team contains the exact approved consumables and no coins or unintended prizes',()=>{
  assert.equal(HUNTING_CACHE_ITEMS.length,19);
  assert.equal(HUNTING_CACHE_ITEMS.filter(i=>i.typeId==='minecraft:arrow').reduce((sum,i)=>sum+i.amount,0),256);
  assert.equal(HUNTING_CACHE_ITEMS.filter(i=>i.typeId==='minecraft:cooked_beef').reduce((sum,i)=>sum+i.amount,0),128);
  assert.equal(HUNTING_CACHE_ITEMS.filter(i=>i.typeId==='minecraft:shield').length,4);
  for(const potion of ['Swiftness','FireResistance'])assert.equal(HUNTING_CACHE_ITEMS.filter(i=>i.potion===potion).length,4);
  assert.equal(HUNTING_CACHE_ITEMS[18].typeId,'minecraft:web');assert.equal(HUNTING_CACHE_ITEMS[18].amount,16);
  const f=fixture();assert.throws(()=>f.queue(),/already exists/);assert.equal(f.service.page('leader').records.length,1);
  assert.equal(f.engine.getLedger().reserveDiamonds,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('only snapshot leader or an authorized operator may designate another snapshot member, including after disbanding',()=>{
  const f=fixture();assert.throws(()=>f.service.assign('member',ID,'member',1,T+1),/Only the snapshot leader/);
  assert.throws(()=>f.service.assign('leader',ID,'later',1,T+1),/snapshot member/);
  f.service.assign('leader',ID,'member',1,T+1);assert.equal(f.service.page('leader').records.length,1,'Snapshot leader retains management access after designation');assert.equal(f.service.page('member').records.length,1);
  f.service.assign('leader',ID,'leader',2,T+2);f.service.assign('leader',ID,'member',3,T+3);
  assert.equal(f.service.page('member').records.length,1,'Reassignment back to a former collector does not duplicate its index');
  assert.throws(()=>f.service.assign('operator',ID,'leader',4,T+4,{reason:'Leader absent',assertAuthorized:()=>{throw Error('not OP');}}),/not OP/);
  f.service.assign('operator',ID,'leader',4,T+4,{reason:'Leader absent; winner verified',assertAuthorized:()=>{}});
  assert.equal(f.service.record(ID).assignment!.operator,'operator');assert.equal(f.service.record(ID).recipient,'leader');
  assert.throws(()=>f.service.assign('leader',ID,'member',4,T+5),/before delivery/);
});
test('capacity and exact qualified preparation gate all writes; a successful claim never delivers a second prize',()=>{
  const f=fixture(),p=f.plan();
  assert.equal(f.service.claim('leader',ID,{...p.prepared,hasCapacity:false},T+1),'PENDING');assert.equal(p.writes(),0);
  assert.throws(()=>f.service.claim('leader',ID,{...p.prepared,hasCapacity:true,nativeQualified:false},T+2),/not qualified/);
  assert.throws(()=>f.service.claim('member',ID,{...p.prepared,hasCapacity:true},T+2),/assigned/);
  assert.equal(f.service.claim('leader',ID,{...p.prepared,hasCapacity:true},T+2),'DELIVERED');
  assert.equal(f.service.claim('leader',ID,{...p.prepared,hasCapacity:true},T+3),'DELIVERED');assert.equal(p.writes(),1);
  assert.equal(f.service.page('leader').records.length,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('uncertain or interrupted delivery is held across cold load, cannot be reassigned and never retries even years later',()=>{
  const f=fixture(),p=f.plan('AMBIGUOUS');assert.equal(f.service.claim('leader',ID,p.prepared,T+1),'HELD');
  assert.throws(()=>f.service.assign('operator',ID,'member',f.service.record(ID).revision,T+2,{reason:'Move prize',assertAuthorized:()=>{}}),/before delivery/);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new WeeklyHuntingCaches(new FinancialGateway(cold));assert.equal(restored.claim('leader',ID,p.prepared,T+10*365*86400000),'HELD');assert.equal(p.writes(),1);
  const record=restored.record(ID);assert.throws(()=>restored.acknowledgeObserved('leader',ID,'wrong manifest',T+3),/does not match/);
  assert.throws(()=>restored.acknowledgeObserved('member',ID,record.deliveryManifest!,T+3),/does not match/);
  restored.acknowledgeObserved('leader',ID,record.deliveryManifest!,T+3);restored.acknowledgeObserved('leader',ID,record.deliveryManifest!,T+4);
  assert.equal(restored.record(ID).status,'DELIVERED');assert.equal(p.writes(),1);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('only a proved zero-write result returns a claim to pending; stale plans cannot authorize another attempt',()=>{
  const f=fixture(),p=f.plan('NOT_DELIVERED');assert.equal(f.service.claim('leader',ID,p.prepared,T+1),'PENDING');
  assert.equal(f.service.record(ID).deliveryManifest,undefined);assert.throws(()=>f.service.claim('leader',ID,p.prepared,T+2),/does not match/);
  const next=f.plan();assert.equal(f.service.claim('leader',ID,next.prepared,T+3),'DELIVERED');assert.equal(p.writes(),1);assert.equal(next.writes(),1);
});
test('long-delayed pending awards remain directly paged without scanning every historical claim',()=>{
  const f=fixture();for(let i=2;i<=34;i++)f.queue('2026-11-01',`team_${i}`);
  const page=f.service.page('leader',1);assert.equal(page.pages,3);assert.equal(page.records.length,16);
  assert.equal(f.service.page('leader',2).records.length,2);assert.equal(f.service.page('leader',3).records.length,0);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const service=new WeeklyHuntingCaches(new FinancialGateway(cold)),record=service.record(ID),p=f.plan();
  assert.equal(record.status,'PENDING');assert.equal(service.claim('leader',ID,p.prepared,T+5*365*86400000),'DELIVERED');
});

import {cacheChestContents} from '../../src/core/weekly_cache.js';
import {TeamService} from '../../src/core/teams.js';
test('new weekly chests have the exact frozen one-to-four member assortment and stack sizes',()=>{
 for(let size=1;size<=4;size++){
  const items=cacheChestContents(size);assert.equal(items.length,[8,14,20,26][size-1]);
  for(const [id,each] of [['arrow',64],['cooked_beef',64],['web',16],['golden_apple',2],['shield',1]] as const)
   assert.equal(items.filter(i=>i.typeId==='minecraft:'+id).reduce((s,i)=>s+i.amount,0),each*size);
  assert.equal(items.filter(i=>i.potion==='Regeneration').length,size);
  assert.equal(items.filter(i=>i.potion==='Swiftness').length,size);assert.equal(items.filter(i=>i.potion==='FireResistance').length,size);
  assert.ok(items.every(i=>i.amount<=64&&(!i.potion||i.amount===1)));assert.ok(items.length<=27);
 }
 assert.throws(()=>cacheChestContents(5));
});
test('one current officer collects the cache, a current teammate can place it once, and partial world writes cannot authorize another chest',()=>{
 const f=fixture(),teams=new TeamService(f.gateway,()=>true),seq=(actor:string)=>f.gateway.nextSequence('teams:'+actor);
 const team=teams.create('leader','Winners','WIN',seq('leader'),T).teamId;
 for(const id of ['member','later']){teams.invite('leader',id,seq('leader'),T);teams.join(id,team,seq(id),T);}
 teams.setRole('leader','later','OFFICER',teams.team(team)!.revision,seq('leader'),T);
 const week='2026-11-08',id='competition:cache:'+week+':'+team;
 f.gateway.transact({issuer:'chest_fixture',sequence:1,body:{},now:T},draft=>{queueHuntingCache(draft,{format:'TEAM_CHEST',weekKey:week,teamId:team,teamName:'Winners',leader:'leader',members:['leader','member'],createdAt:T});return {};});
 const record=f.service.record(id);
 assert.ok(f.service.availablePage('leader',0).records.some(r=>r.id===id));
 assert.ok(!f.service.availablePage('leader',1).records.some(r=>r.id===id));
 assert.ok(f.service.availablePage('later').records.some(r=>r.id===id));assert.ok(!f.service.availablePage('member').records.some(r=>r.id===id));
 const plan={awardId:id,recipient:'later',revision:record.revision,catalog:record.catalog,manifest:'token-later',hasCapacity:true,nativeQualified:true,deliver:()=>'DELIVERED' as const};
 assert.throws(()=>f.service.claim('member',id,{...plan,recipient:'member'},T),/officer/);
 assert.equal(f.service.claim('later',id,plan,T),'COLLECTED');
 assert.throws(()=>f.service.claim('leader',id,{...plan,recipient:'leader'},T));
 const t={dimension:'minecraft:overworld',x:1,y:80,z:2};let fills=0,consumed=0,full=false;
 const port={guard:()=>{},fill:()=>{fills++;throw Error('interrupted chest fill');},verify:()=>full,consume:()=>{consumed++;}};
 assert.throws(()=>f.service.place('operator',id,t,T,port),/winning team/);
 assert.throws(()=>f.service.place('member',id,t,T,{...port,guard:()=>{throw Error('outside base');}}),/outside base/);assert.equal(f.service.record(id).status,'COLLECTED');
 assert.throws(()=>f.service.place('member',id,t,T,port),/interrupted/);assert.equal(consumed,0);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.ok(cold.initialize().ok);
 const restored=new WeeklyHuntingCaches(new FinancialGateway(cold));assert.throws(()=>restored.place('member',id,{...t,x:2},T,port),/another position/);
 assert.throws(()=>restored.place('member',id,t,T,port),/contents need review/);assert.equal(consumed,0);assert.equal(fills,1);
 full=true;restored.place('member',id,t,T,port);assert.equal(consumed,1);assert.equal(fills,1);assert.equal(restored.record(id).status,'DELIVERED');
 restored.acknowledgeObserved('later',id,'token-later',T);assert.equal(restored.record(id).status,'DELIVERED');
 assert.throws(()=>restored.place('member',id,t,T,port),/already been used/);assert.equal(fills,1);
});
