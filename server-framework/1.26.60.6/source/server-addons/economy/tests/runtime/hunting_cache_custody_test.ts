import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Container,ItemStack,ItemLockMode} from '@minecraft/server';
import {WeeklyHuntingCaches,queueHuntingCache,type HuntingCacheRecord,type CacheCustodyPort} from '../../src/core/weekly_cache.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {TeamService} from '../../src/core/teams.js';
import {prepareNativeHuntingCache,observeNativeHuntingCache,huntingCacheToken,cacheItemIdentity,cacheTokenForms,cacheTokenId,isLockedCacheToken} from '../../src/runtime/weekly_cache.js';
import {refreshCacheTokens,nativeCacheCustodyPort} from '../../src/runtime/hunting_cache_custody.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from '../core/mock_ports.js';
const T=1793500000000,WEEK='2026-11-08';

function fixture(){
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
 let engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const account of ['leader','member','leaver','stranger','operator'])engine.getOrCreateAccount(account,account);
 let gateway=new FinancialGateway(engine),service=new WeeklyHuntingCaches(gateway),teams=new TeamService(gateway,()=>true);
 const seq=(actor:string)=>gateway.nextSequence('teams:'+actor);
 const team=teams.create('leader','Winners','WIN',seq('leader'),T).teamId;
 for(const id of ['member','leaver']){teams.invite('leader',id,seq('leader'),T);teams.join(id,team,seq(id),T);}
 teams.setRole('leader','leaver','OFFICER',teams.team(team)!.revision,seq('leader'),T);
 const id=`competition:cache:${WEEK}:${team}`;
 gateway.transact({issuer:'custody_fixture',sequence:1,body:{},now:T},draft=>{queueHuntingCache(draft,{format:'TEAM_CHEST',weekKey:WEEK,teamId:team,teamName:'Winners',leader:'leader',members:['leader','member','leaver'],createdAt:T});return {};});
 const players=new Map<string,any>();
 const player=(account:string)=>{let p=players.get(account);if(!p){const container=new Container(36);p={id:'native_'+account,name:account,account,isValid:true,container,getComponent:(c:string)=>c==='minecraft:inventory'?{container}:undefined};players.set(account,p);}return p;};
 const context=()=>({caches:service,account:(p:any)=>p.account,teamOf:(account:string)=>teams.member(account).teamId});
 const tokens=()=>[...players.values()].flatMap(p=>Array.from({length:36},(_,slot)=>p.container.getItem(slot)).filter((item:any)=>cacheTokenId(item)===id));
 const collect=(account='leader')=>{const plan=prepareNativeHuntingCache(player(account),service.record(id),()=>true,true,account);return service.claim(account,id,plan,T+1);};
 return {get engine(){return engine;},get service(){return service;},get teams(){return teams;},gateway:()=>gateway,team,id,player,context,tokens,collect,seq,
  record:()=>service.record(id),
  /** Cold restart: a new engine over the same saved storage. Native inventories persist. */
  restart(){engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);gateway=new FinancialGateway(engine);service=new WeeklyHuntingCaches(gateway);teams=new TeamService(gateway,()=>true);},
  leave(account:string){teams.leave(account,teams.team(team)!.revision,true,seq(account),T+2);}};
}
const port=(f:ReturnType<typeof fixture>,from:string,to:string)=>nativeCacheCustodyPort(f.record(),f.player(from),f.player(to));
const recover=(f:ReturnType<typeof fixture>,from:string,to:string,p:CacheCustodyPort=port(f,from,to),authorized=()=>{})=>f.service.recoverCustody('operator',f.id,{from,to,reason:'Left the team with the token',now:T+3,assertAuthorized:authorized},p);
/** Writes the pre-protection token and a matching recorded manifest, as an older build saved it. */
function legacyHeld(f:ReturnType<typeof fixture>,account='leader',status:'INTENT'|'HELD'='HELD'){
 const record=f.record(),legacy=huntingCacheToken(record,true),manifest=JSON.stringify({version:1,awardId:f.id,recipient:account,source:'SERVER_WEEKLY_PRIZE',slots:[{slot:4,item:cacheItemIdentity(legacy)}]});
 f.player(account).container.setItem(4,legacy);
 f.gateway().transact({issuer:'legacy_fixture',sequence:1,body:{},now:T},draft=>{const saved=draft.data<HuntingCacheRecord>(f.id)!;Object.assign(saved,{status,recipient:account,deliveryManifest:manifest,revision:saved.revision+1});draft.state(f.id,saved);return {};});
 return manifest;
}

test('a newly issued team token is locked in the inventory, kept on death and verified by native readback',()=>{
 const f=fixture();assert.equal(f.collect(),'COLLECTED');
 const [token]=f.tokens();assert.equal(f.tokens().length,1);assert.equal(token.lockMode,ItemLockMode.inventory);assert.equal(token.keepOnDeath,true);assert.equal(isLockedCacheToken(token),true);
 const manifest=JSON.parse(f.record().deliveryManifest!);assert.equal(manifest.slots[0].item,cacheTokenForms(f.record()).locked);assert.match(JSON.parse(JSON.parse(manifest.slots[0].item).identity).lock,/^inventory$/);assert.equal(JSON.parse(JSON.parse(manifest.slots[0].item).identity).keep,true);
 // A container that silently drops the lock fails readback and holds the delivery instead of collecting it.
 const g=fixture(),p=g.player('leader'),set=p.container.setItem.bind(p.container);
 p.container.setItem=(slot:number,item:any)=>{if(item){item=item.clone();item.lockMode=ItemLockMode.none;}set(slot,item);};
 assert.equal(g.collect(),'HELD');
});

test('full inventory: no token, no write, entitlement stays PENDING',()=>{
 const f=fixture();for(let i=0;i<36;i++)f.player('leader').container.setItem(i,new ItemStack('minecraft:stone',64));
 assert.equal(f.collect(),'PENDING');assert.equal(f.tokens().length,0);assert.equal(f.record().status,'PENDING');
});

test('old INTENT/HELD delivery is verified in its recorded unlocked form, then upgraded once without a second token',()=>{
 for(const status of ['INTENT','HELD'] as const){
  const f=fixture(),manifest=legacyHeld(f,'leader',status),p=f.player('leader');
  assert.equal(refreshCacheTokens(p,f.context()).skipped[0].reason,`awaiting ${status} delivery acknowledgement`);assert.equal(p.container.getItem(4).lockMode,'none');
  const observed=observeNativeHuntingCache(p,f.record(),()=>true);assert.equal(observed,manifest);
  f.service.acknowledgeObserved('leader',f.id,observed!,T+1);assert.equal(f.record().status,'COLLECTED');
  const result=refreshCacheTokens(p,f.context());assert.deepEqual(result.upgraded,[f.id]);
  assert.equal(isLockedCacheToken(p.container.getItem(4)),true);assert.equal(cacheItemIdentity(p.container.getItem(4)),cacheTokenForms(f.record()).locked);
  assert.deepEqual(refreshCacheTokens(p,f.context()),{upgraded:[],retired:[],skipped:[]});assert.equal(f.tokens().length,1);
 }
});

test('recorded-form verification rejects altered tokens and manifests; an already-upgraded token is still recognised',()=>{
 const f=fixture(),manifest=legacyHeld(f),p=f.player('leader');
 const upgraded=p.container.getItem(4).clone();upgraded.lockMode=ItemLockMode.inventory;upgraded.keepOnDeath=true;p.container.setItem(4,upgraded);
 assert.equal(observeNativeHuntingCache(p,f.record(),()=>true),manifest,'same token upgraded in place');
 const renamed=upgraded.clone();renamed.setLore(['Forged','Use inside your team base']);p.container.setItem(4,renamed);
 assert.equal(observeNativeHuntingCache(p,f.record(),()=>true),undefined);assert.equal(refreshCacheTokens(p,f.context()).skipped[0].reason,'token differs from its issued form');
 const g=fixture();legacyHeld(g);const other=JSON.stringify({version:1,awardId:g.id,recipient:'leader',source:'SERVER_WEEKLY_PRIZE',slots:[{slot:4,item:'{"forged":true}'}]});
 g.gateway().transact({issuer:'forged_manifest',sequence:1,body:{},now:T},draft=>{const saved=draft.data<HuntingCacheRecord>(g.id)!;saved.deliveryManifest=other;draft.state(g.id,saved);return {};});
 assert.equal(observeNativeHuntingCache(g.player('leader'),g.record(),()=>true),undefined);
});

test('a legacy token held outside the winning team is never locked to the wrong player',()=>{
 const f=fixture();legacyHeld(f,'leaver');f.service.acknowledgeObserved('leaver',f.id,f.record().deliveryManifest!,T+1);f.leave('leaver');
 const p=f.player('leaver');assert.equal(refreshCacheTokens(p,f.context()).skipped[0].reason,'held outside the winning team; staff recovery required');assert.equal(p.container.getItem(4).lockMode,'none');
});

test('a token left after verified placement is retired only for the placing team, using the spent receipt',()=>{
 const f=fixture();f.collect('leader');
 const target={dimension:'minecraft:overworld',x:1,y:80,z:2};
 f.service.place('member',f.id,target,T+2,{guard:()=>{},fill:()=>{},verify:()=>true,consume:()=>{/* crash before removal */}});assert.equal(f.record().status,'DELIVERED');
 const outsider=fixture();outsider.collect('leader');outsider.service.place('member',outsider.id,target,T+2,{guard:()=>{},fill:()=>{},verify:()=>true,consume:()=>{}});
 outsider.player('stranger').container.setItem(0,outsider.player('leader').container.getItem(0).clone());outsider.player('leader').container.setItem(0,undefined);
 assert.equal(refreshCacheTokens(outsider.player('stranger'),outsider.context()).skipped[0].reason,'spent token held outside the winning team');assert.equal(outsider.tokens().length,1);
 assert.deepEqual(refreshCacheTokens(f.player('leader'),f.context()).retired,[f.id]);assert.equal(f.tokens().length,0);
 assert.throws(()=>f.service.place('member',f.id,target,T+3,{guard:()=>{},fill:()=>{},verify:()=>true,consume:()=>{}}),/already been used/);
});

test('staff recovery after leaving the team needs proven custody and returns exactly one token, once',()=>{
 const f=fixture();f.collect('leaver');assert.equal(f.tokens().length,1);
 assert.throws(()=>recover(f,'leaver','member'),/still on the winning team/);
 f.leave('leaver');
 assert.throws(()=>recover(f,'leaver','stranger'),/current member/);
 assert.throws(()=>recover(f,'member','leader'),/still on the winning team/);
 const before=f.record().revision;
 assert.throws(()=>recover(f,'leaver','member',port(f,'stranger','member')),/custody is not proven/);assert.equal(f.record().revision,before);assert.equal(f.record().custodyRecovery,undefined);
 assert.throws(()=>recover(f,'leaver','member',undefined,()=>{throw Error('Operator permission removed');}),/permission/);assert.equal(f.record().custodyRecovery,undefined);
 assert.equal(recover(f,'leaver','member'),'DONE');
 assert.equal(f.tokens().length,1);assert.equal(cacheTokenId(f.player('leaver').container.getItem(0)),undefined);
 assert.equal(isLockedCacheToken(f.tokens()[0]),true);assert.equal(f.record().recipient,'member');assert.equal(f.record().custodyRecovery?.phase,'DONE');assert.equal(f.record().custodyRecovery?.from,'leaver');
 assert.throws(()=>recover(f,'leaver','member'),/already recovered once/);assert.equal(f.tokens().length,1);
 f.restart();assert.throws(()=>recover(f,'leaver','member'),/already recovered once/);
 f.service.place('member',f.id,{dimension:'minecraft:overworld',x:1,y:80,z:2},T+4,{guard:()=>{},fill:()=>{},verify:()=>true,consume:()=>{}});assert.equal(f.record().status,'DELIVERED');
});

test('recovery with a full receiver saves REMOVED, then finishes after a cold restart without a second token',()=>{
 const f=fixture();f.collect('leaver');f.leave('leaver');
 const receiver=f.player('member');for(let i=0;i<36;i++)receiver.container.setItem(i,new ItemStack('minecraft:stone',64));
 assert.equal(recover(f,'leaver','member'),'REMOVED');assert.equal(f.tokens().length,0);
 assert.throws(()=>f.service.place('member',f.id,{dimension:'minecraft:overworld',x:1,y:80,z:2},T+4,{guard:()=>{},fill:()=>{},verify:()=>true,consume:()=>{}}),/being returned/);
 f.restart();receiver.container.setItem(7,undefined);
 assert.equal(recover(f,'leaver','member'),'DONE');assert.equal(f.tokens().length,1);assert.equal(cacheTokenId(receiver.container.getItem(7)),f.id);
 assert.throws(()=>recover(f,'leaver','member'),/already recovered once/);assert.equal(f.tokens().length,1);
});

test('a crash after native removal but before REMOVED is saved finishes once on retry; ambiguous writes are held',()=>{
 const f=fixture();f.collect('leaver');f.leave('leaver');
 const real=port(f,'leaver','member');
 assert.throws(()=>recover(f,'leaver','member',{...real,remove:()=>{real.remove();throw Error('process stopped');}}),/process stopped/);
 assert.equal(f.record().custodyRecovery?.phase,'INTENT');assert.equal(f.tokens().length,0);
 f.restart();assert.equal(recover(f,'leaver','member'),'DONE');assert.equal(f.tokens().length,1);

 const g=fixture();g.collect('leaver');g.leave('leaver');
 assert.equal(recover(g,'leaver','member',{...port(g,'leaver','member'),deliver:()=>'AMBIGUOUS'}),'HELD');
 assert.throws(()=>recover(g,'leaver','member'),/held for staff review/);
 assert.throws(()=>g.service.place('member',g.id,{dimension:'minecraft:overworld',x:1,y:80,z:2},T+4,{guard:()=>{},fill:()=>{},verify:()=>true,consume:()=>{}}),/being returned/);
 const h=fixture();h.collect('leaver');h.leave('leaver');
 assert.equal(recover(h,'leaver','member',{...port(h,'leaver','member'),remove:()=>'AMBIGUOUS'}),'HELD');assert.equal(h.tokens().length,1,'ambiguous removal never issues a replacement');
});

const stopBeforeRemoval=(f:ReturnType<typeof fixture>)=>{
 assert.throws(()=>recover(f,'leaver','member',{...port(f,'leaver','member'),remove:()=>{throw Error('stopped before the native write');}}),/stopped before/);
 assert.equal(f.record().custodyRecovery?.phase,'INTENT');assert.equal(f.tokens().length,1);
};

test('an offline or unreadable holder under a saved intent never leads to a replacement (review finding 1)',()=>{
 const f=fixture();f.collect('leaver');f.leave('leaver');stopBeforeRemoval(f);
 assert.equal(f.record().custodyRecovery?.proven,'LOCKED');
 f.restart();
 assert.throws(()=>recover(f,'leaver','member',nativeCacheCustodyPort(f.record(),undefined,f.player('member'))),/readable inventory/);
 assert.equal(f.tokens().length,1);assert.equal(cacheTokenId(f.player('member').container.getItem(0)),undefined);assert.equal(f.record().custodyRecovery?.phase,'INTENT');
 const offline=f.player('leaver');offline.isValid=false;
 assert.throws(()=>recover(f,'leaver','member'),/readable inventory/);assert.equal(f.tokens().length,1);
 offline.isValid=true;
 // A duplicated or altered token of the same id is contested custody: nothing changes.
 const extra=huntingCacheToken(f.record());offline.container.setItem(9,extra);
 assert.throws(()=>recover(f,'leaver','member'),/readable inventory/);assert.equal(f.tokens().length,2);
 offline.container.setItem(9,undefined);
 // Once the holder is back online with exactly the token, the saved intent finishes once.
 assert.equal(recover(f,'leaver','member'),'DONE');assert.equal(f.tokens().length,1);assert.equal(cacheTokenId(f.player('leaver').container.getItem(0)),undefined);
});

test('verified absence after an intent is held unless it can only be our own locked removal (review finding 1)',()=>{
 // Legacy token: it can leave the inventory on its own, so absence is held for review and nothing is issued.
 const f=fixture();legacyHeld(f,'leaver','HELD');
 f.gateway().transact({issuer:'legacy_collected',sequence:1,body:{},now:T},draft=>{const saved=draft.data<HuntingCacheRecord>(f.id)!;Object.assign(saved,{status:'COLLECTED',revision:saved.revision+1});draft.state(f.id,saved);return {};});
 f.leave('leaver');stopBeforeRemoval(f);assert.equal(f.record().custodyRecovery?.proven,'LEGACY');
 f.player('leaver').container.setItem(4,undefined);f.restart();
 assert.equal(recover(f,'leaver','member'),'HELD');assert.equal(f.tokens().length,0,'no replacement for an untraced legacy token');
 assert.throws(()=>recover(f,'leaver','member'),/held for staff review/);
 // Locked token found with another online player: contested, held, no replacement.
 const g=fixture();g.collect('leaver');g.leave('leaver');stopBeforeRemoval(g);
 const slot=Array.from({length:36},(_,i)=>i).find(i=>cacheTokenId(g.player('leaver').container.getItem(i))===g.id)!;
 g.player('stranger').container.setItem(0,g.player('leaver').container.getItem(slot));g.player('leaver').container.setItem(slot,undefined);
 g.restart();
 assert.equal(recover(g,'leaver','member',nativeCacheCustodyPort(g.record(),g.player('leaver'),g.player('member'),[g.player('stranger')])),'HELD');
 assert.equal(g.tokens().length,1);assert.equal(cacheTokenId(g.player('member').container.getItem(0)),undefined);
});

test('eligibility is rechecked before every resumed native write (review finding 2)',()=>{
 // INTENT resume: the receiver left, so the holder keeps the token.
 const f=fixture();f.collect('leaver');f.leave('leaver');stopBeforeRemoval(f);
 f.restart();f.leave('member');
 assert.throws(()=>recover(f,'leaver','member'),/current member/);
 assert.equal(f.tokens().length,1);assert.equal(cacheTokenId(f.player('leaver').container.getItem(0)),f.id);assert.equal(f.record().custodyRecovery?.phase,'INTENT');
 // INTENT resume: permission revoked, or the holder rejoined: still no removal.
 const g=fixture();g.collect('leaver');g.leave('leaver');stopBeforeRemoval(g);g.restart();
 assert.throws(()=>recover(g,'leaver','member',undefined,()=>{throw Error('Operator permission removed');}),/permission/);assert.equal(g.tokens().length,1);
 g.teams.invite('leader','leaver',g.seq('leader'),T+90_000_000);g.teams.join('leaver',g.team,g.seq('leaver'),T+90_000_000);
 assert.throws(()=>recover(g,'leaver','member'),/still on the winning team/);assert.equal(g.tokens().length,1);
 // REMOVED resume: the receiver left, so nothing is delivered.
 const h=fixture();h.collect('leaver');h.leave('leaver');
 const receiver=h.player('member');for(let i=0;i<36;i++)receiver.container.setItem(i,new ItemStack('minecraft:stone',64));
 assert.equal(recover(h,'leaver','member'),'REMOVED');receiver.container.setItem(7,undefined);
 h.restart();h.leave('member');
 assert.throws(()=>recover(h,'leaver','member'),/current member/);assert.equal(h.tokens().length,0);assert.equal(h.record().custodyRecovery?.phase,'REMOVED');
 // Every native write sees a fresh authorization check immediately before it.
 const k=fixture();k.collect('leaver');k.leave('leaver');let checks=0;const live=port(k,'leaver','member');
 const order:string[]=[];
 assert.equal(recover(k,'leaver','member',{...live,remove:()=>{order.push('remove@'+checks);return live.remove();},deliver:()=>{order.push('deliver@'+checks);return live.deliver();}},()=>{checks++;}),'DONE');
 const [r,d]=order.map(o=>Number(o.split('@')[1]));assert.ok(r>2&&d>r+1,`authorization rechecked before each write: ${order}`);
});
