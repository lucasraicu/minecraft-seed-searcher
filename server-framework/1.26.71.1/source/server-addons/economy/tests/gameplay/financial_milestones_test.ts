import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serviceUiFixture} from './service_fixture.js';
import {SpecialRequests} from '../../src/core/special_requests_engine.js';
import {retryFinancialMilestones} from '../../src/gameplay/financial_milestones.js';
test('Market Maker is produced by 500 completed gross sales, including pending earnings, rather than net proceeds',()=>{
 const f=serviceUiFixture(),now=Date.now(),buyer='milestone_buyer';
 f.services.enable(f.account,'MARKET',1,now,{stallId:f.services.registry()!.columns[0].stallId,displayName:'Milestone Shop',location:{dimension:f.player.dimension.id,...f.player.location}});
 const stall=[...f.engine.getLedger().stalls.values()][0];
 f.inventory.getOrCreateInventory(buyer).diamonds=60;assert.equal(f.engine.deposit(buyer,60).ok,true);
 const grants:string[]=[],companion={loadPersistedMilestones:()=>new Set<string>(),isMilestoneConfirmed:()=>false,grantMilestone:(_p:any,id:string)=>{grants.push(id);return true;}};
 for(const [index,price] of [499,1].entries()){
  const item={id:`milestone_carrots_${index}`,typeId:'minecraft:carrot',amount:16};f.inventory.getOrCreateInventory(f.account).items.push(item);
  const listed=f.engine.listLot(f.account,stall.stallId,item,price,16);assert.equal(listed.ok,true);if(!listed.ok)throw Error(listed.error.message);
  assert.equal(f.engine.buyLot(buyer,listed.value.lotId).ok,true);
  retryFinancialMilestones(f.player as any,f.platform,companion);
  assert.equal(grants.includes('server_milestones:market_maker'),index===1);
 }
 const account=f.engine.getAccount(f.account)!;assert.equal(account.lifetimeSalesCoins,500);assert.equal(account.pendingCoins,475);
 assert.ok(grants.includes('server_milestones:central_banker'));
});

test('uncertain 500-coin delivery cannot produce Market Maker or Central Banker from a reservation',()=>{
 const f=serviceUiFixture(),now=Date.now(),buyer='milestone_uncertain_buyer';
 f.services.enable(f.account,'MARKET',1,now,{stallId:f.services.registry()!.columns[0].stallId,displayName:'Pending Shop',location:{dimension:f.player.dimension.id,...f.player.location}});
 const stall=[...f.engine.getLedger().stalls.values()][0],item={id:'uncertain_carrots',typeId:'minecraft:carrot',amount:16};
 f.inventory.getOrCreateInventory(buyer).diamonds=60;assert.equal(f.engine.deposit(buyer,60).ok,true);
 f.inventory.getOrCreateInventory(f.account).items.push(item);
 const listed=f.engine.listLot(f.account,stall.stallId,item,500,16);assert.equal(listed.ok,true);if(!listed.ok)throw Error(listed.error.message);
 f.inventory.addItem=()=>{throw Error('ambiguous native delivery');};
 const bought=f.engine.buyLot(buyer,listed.value.lotId);assert.equal(bought.ok,true);if(bought.ok)assert.equal(bought.value.quarantined,true);
 const grants:string[]=[];retryFinancialMilestones(f.player as any,f.platform,{loadPersistedMilestones:()=>new Set<string>(),isMilestoneConfirmed:()=>false,grantMilestone:(_p:any,id:string)=>{grants.push(id);return true;}});
 assert.ok(!grants.includes('server_milestones:market_maker'));assert.ok(!grants.includes('server_milestones:central_banker'));
 assert.equal(f.engine.getAccount(f.account)!.lifetimeSalesCoins,0);
});

test('Reliable Courier requires five distinct paid requests, permits the same poster and waits for confirmed BA acknowledgement',()=>{
 const f=serviceUiFixture(),poster='poster',now=Date.now();
 f.engine.getOrCreateAccount(poster,'Poster');
 const inventory=(f.engine as any).inventoryPort;inventory.getOrCreateInventory(poster).diamonds=20;assert.equal(f.engine.deposit(poster,20).ok,true);assert.equal(f.engine.activateBankCard(poster).ok,true);
 const binding=f.services.enable(poster,'REQUESTS',1,now);f.services.upgradeRequests(poster,1,binding.revision,now);
 const requests=new SpecialRequests(f.services.gateway,f.services,{prepareFulfillment:()=>({manifest:'observed items',execute:()=> 'COMPLETE'}),prepareCollection:()=>({manifest:'observed collection',execute:()=> 'COMPLETE'})});f.platform.requests=requests as any;
 const grants:string[]=[],confirmed=new Set<string>(),companion={loadPersistedMilestones:()=>confirmed,isMilestoneConfirmed:(_p:any,id:string)=>confirmed.has(id),grantMilestone:(_p:any,id:string)=>{grants.push(id);return true;}};
 for(let i=1;i<=4;i++){const job=requests.post(poster,{typeId:'minecraft:carrot',count:16},1,i,now);requests.fulfill(f.account,job.id,job.revision,now);}
 retryFinancialMilestones(f.player as any,f.platform,companion);assert.ok(grants.includes('server_milestones:special_delivery'));assert.ok(!grants.includes('server_milestones:reliable_courier'));
 const fifth=requests.post(poster,{typeId:'minecraft:carrot',count:16},1,5,now);requests.fulfill(f.account,fifth.id,fifth.revision,now);
 retryFinancialMilestones(f.player as any,f.platform,companion);assert.equal(grants.filter(id=>id.endsWith(':reliable_courier')).length,1);
 retryFinancialMilestones(f.player as any,f.platform,companion);assert.equal(grants.filter(id=>id.endsWith(':reliable_courier')).length,2);
 confirmed.add('server_milestones:reliable_courier');retryFinancialMilestones(f.player as any,f.platform,companion);assert.equal(grants.filter(id=>id.endsWith(':reliable_courier')).length,2);
});

test('milestone retries audit only a possible award and detect same-generation ledger changes', t => {
 const f = serviceUiFixture();
 const confirmed = new Set<string>();
 const grants: string[] = [];
 const companion = {
  loadPersistedMilestones: () => confirmed,
  isMilestoneConfirmed: (_player: unknown, id: string) => confirmed.has(id),
  grantMilestone: (_player: unknown, id: string) => { grants.push(id); return true; }
 };
 const retry = () => retryFinancialMilestones(f.player as any, f.platform, companion);
 const diagnostic = f.engine.getDiagnostics.bind(f.engine);
 const checks = t.mock.method(f.engine, 'getDiagnostics', diagnostic);
 retry();
 assert.equal(checks.mock.callCount(), 0, 'the ineligible player needs no audit');

 f.inventory.getOrCreateInventory(f.account).diamonds = 50;
 assert.equal(f.engine.deposit(f.account, 50).ok, true);
 checks.mock.resetCalls();
 retry();
 assert.equal(checks.mock.callCount(), 1);
 assert.deepEqual(grants, ['server_milestones:central_banker']);

 const ledger = f.engine.getLedger();
 ledger.monetary.publicHeldCoins++;
 retry();
 assert.equal(checks.mock.callCount(), 2, 'eligibility never reuses a stale verdict');
 assert.equal(grants.length, 1);

 ledger.monetary.publicHeldCoins--;
 confirmed.add('server_milestones:central_banker');
 retry();
 assert.equal(checks.mock.callCount(), 2, 'durable acknowledgement ends the retry');
});
