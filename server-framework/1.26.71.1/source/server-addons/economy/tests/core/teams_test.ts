import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {TeamService,teamRosterLocked} from '../../src/core/teams.js';
import {chicagoCivilToUtcEpoch} from '../../src/core/lottery_schedule.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
const T=chicagoCivilToUtcEpoch(2026,10,28,12,0).epochMs,DAY=86_400_000;
function fixture() {
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const account of ['a','b','c','d','e','f']){inventory.getOrCreateInventory(account).diamonds=10;assert.equal(engine.deposit(account,10).ok,true);}
  const gateway=new FinancialGateway(engine),blocked=new Set<string>(),teams=new TeamService(gateway,id=>!blocked.has(id));
  const seq=(id:string)=>gateway.nextSequence(`teams:${id}`);
  const create=(actor:string,name=actor)=>teams.create(actor,name,name,seq(actor),T).teamId;
  const join=(actor:string,target:string,teamId:string,now=T)=>{teams.invite(actor,target,seq(actor),now);teams.join(target,teamId,seq(target),now);};
  return {storage,inventory,escrow,engine,gateway,blocked,teams,seq,create,join};
}
describe('Authoritative teams in the financial root',()=>{
  it('persists one four-member roster with individual balances and no fifth member',()=>{
    const f=fixture(),team=f.create('a');f.join('a','b',team);f.join('a','c',team);f.join('a','d',team);
    assert.throws(()=>f.teams.invite('a','e',f.seq('a'),T),/four/);
    assert.equal(f.teams.team(team)!.members.length,4);assert.equal(f.teams.sameTeam('a','d'),true);assert.equal(f.teams.sameTeam('a','e'),false);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new TeamService(new FinancialGateway(cold),()=>true);
    assert.equal(restored.member('d').teamId,team);assert.deepEqual(restored.team(team),f.teams.team(team));
    for(const account of cold.getLedger().accounts.values())assert.equal(account.coins,100);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('requires real invitation/application consent and current officer permission',()=>{
    const f=fixture(),team=f.create('a');
    assert.throws(()=>f.teams.join('b',team,f.seq('b'),T),/invitation/);
    f.join('a','b',team);assert.throws(()=>f.teams.invite('b','c',f.seq('b'),T),/officer/);
    f.teams.setRole('a','b','OFFICER',f.teams.team(team)!.revision,f.seq('a'),T);
    f.teams.apply('c',team,f.seq('c'),T);f.teams.decideApplication('b','c',true,f.seq('b'),T);
    assert.equal(f.teams.member('c').teamId,team);assert.deepEqual(f.teams.team(team)!.applications,[]);
    assert.throws(()=>f.teams.decideApplication('b','d',true,f.seq('b'),T),/no longer/);
    f.teams.apply('d',team,f.seq('d'),T);f.teams.decideApplication('b','d',false,f.seq('b'),T);
    assert.equal(f.teams.member('d').teamId,undefined);
  });
  it('checks Saturday Chicago lock exactly, including standard/daylight time and Sunday release',()=>{
    for(const [month,day] of [[10,31],[11,7]]) {
      const cutoff=chicagoCivilToUtcEpoch(2026,month,day,21,45).epochMs;
      assert.equal(teamRosterLocked(cutoff-1),false);assert.equal(teamRosterLocked(cutoff),true);
      const sunday=new Date(Date.UTC(2026,month-1,day+1));
      assert.equal(teamRosterLocked(chicagoCivilToUtcEpoch(sunday.getUTCFullYear(),sunday.getUTCMonth()+1,sunday.getUTCDate(),0,0).epochMs),false);
      const f=fixture(),team=f.create('a');f.teams.invite('a','b',f.seq('a'),cutoff-1);
      assert.throws(()=>f.teams.join('b',team,f.seq('b'),cutoff),/locked/);
      assert.throws(()=>f.teams.leave('a',f.teams.team(team)!.revision,true,f.seq('a'),cutoff),/locked/);
    }
  });
  it('rechecks combat/hunts/arena eligibility for both sides before a roster mutation',()=>{
    const f=fixture(),team=f.create('a');f.teams.invite('a','b',f.seq('a'),T);f.blocked.add('a');
    assert.throws(()=>f.teams.join('b',team,f.seq('b'),T),/Finish combat/);assert.equal(f.teams.member('b').teamId,undefined);
    f.blocked.clear();f.teams.join('b',team,f.seq('b'),T);f.blocked.add('b');
    assert.throws(()=>f.teams.kick('a','b',f.teams.team(team)!.revision,f.seq('a'),T),/Finish combat/);
    assert.throws(()=>f.teams.setRole('a','b','OWNER',f.teams.team(team)!.revision,f.seq('a'),T),/Finish combat/);
  });
  it('requires departure confirmation and fresh revision, preserves former-teammate exclusions across restart',()=>{
    const f=fixture(),team=f.create('a');f.join('a','b',team);const old=f.teams.departurePreview('b');f.join('a','c',team);
    assert.ok(/24-hour/.test(old.warning));
    assert.throws(()=>f.teams.leave('b',old.revision,true,f.seq('b'),T),/changed/);
    const revision=f.teams.team(team)!.revision;
    assert.throws(()=>f.teams.leave('b',revision,false,f.seq('b'),T),/Confirm/);
    f.teams.leave('b',revision,true,f.seq('b'),T);
    assert.equal(f.teams.sameTeam('a','b'),false);assert.equal(f.teams.formerTeammates('a','b',T+DAY-1),true);
    assert.equal(f.teams.formerTeammates('b','c',T+DAY-1),true);assert.equal(f.teams.formerTeammates('a','b',T+DAY),false);
    assert.throws(()=>f.teams.create('b','Other','NEW',f.seq('b'),T+DAY-1),/24 hours/);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new TeamService(new FinancialGateway(cold),()=>true);
    assert.equal(restored.formerTeammates('a','b',T+DAY-1),true);assert.equal(restored.member('a').notices.length,1);
    f.teams.create('b','Other','NEW',f.seq('b'),T+DAY);
    assert.equal(f.teams.member('b').teamId,'team_2');assert.equal(f.teams.team(team)!.members.length,2);
  });
  it('does not let officers remove officers or transfer ownership, and requires owner transfer before leave',()=>{
    const f=fixture(),team=f.create('a');f.join('a','b',team);f.join('a','c',team);
    for(const target of ['b','c'])f.teams.setRole('a',target,'OFFICER',f.teams.team(team)!.revision,f.seq('a'),T);
    assert.throws(()=>f.teams.kick('b','c',f.teams.team(team)!.revision,f.seq('b'),T),/Cannot remove/);
    assert.throws(()=>f.teams.setRole('b','c','OWNER',f.teams.team(team)!.revision,f.seq('b'),T),/owner/);
    assert.throws(()=>f.teams.leave('a',f.teams.team(team)!.revision,true,f.seq('a'),T),/Transfer leadership/);
    f.teams.setRole('a','b','OWNER',f.teams.team(team)!.revision,f.seq('a'),T);
    assert.equal(f.teams.team(team)!.members.find(m=>m.accountId==='b')!.role,'OWNER');
    f.teams.leave('a',f.teams.team(team)!.revision,true,f.seq('a'),T);
    assert.equal(f.teams.member('a').teamId,undefined);
  });
  it('keeps a disbanded identity for award snapshots and rejects stale invitations',()=>{
    const f=fixture(),team=f.create('a');f.teams.invite('a','b',f.seq('a'),T);
    f.teams.leave('a',f.teams.team(team)!.revision,true,f.seq('a'),T);
    assert.equal(f.teams.team(team)!.disbandedAt,T);assert.deepEqual(f.teams.list(),[]);
    assert.throws(()=>f.teams.join('b',team,f.seq('b'),T),/closed/);
    assert.equal(f.teams.create('b','a','a',f.seq('b'),T).teamId,'team_2');
    assert.equal(f.teams.team(team)!.disbandedAt,T);
  });
  it('replay cannot create a second team or bypass names, tags and registered identity',()=>{
    const f=fixture();const first=f.teams.create('a','Alpha','ALP',1,T);
    assert.deepEqual(f.teams.create('a','Alpha','ALP',1,T+1),first);assert.equal(f.teams.list().length,1);
    assert.throws(()=>f.teams.create('a','Beta','BET',1,T),/different arguments/);
    assert.throws(()=>f.teams.create('b','alpha','B',f.seq('b'),T),/already used/);
    assert.throws(()=>f.teams.create('b','Other','§cBAD',f.seq('b'),T),/Invalid/);
    assert.throws(()=>f.teams.create('unknown','Other','B',1,T),/registered/);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('acknowledges only selected offline notices and cannot remove a later departure notice',()=>{
    const f=fixture(),team=f.create('a');f.join('a','b',team);f.join('a','c',team);
    f.teams.kick('a','b',f.teams.team(team)!.revision,f.seq('a'),T);
    const first=f.teams.member('a').notices[0].id;
    f.teams.kick('a','c',f.teams.team(team)!.revision,f.seq('a'),T+1);
    f.teams.acknowledgeNotices('a',[first],f.seq('a'),T+2);
    assert.equal(f.teams.member('a').notices.length,1);assert.notEqual(f.teams.member('a').notices[0].id,first);
    assert.equal(f.teams.member('b').notices.length,1);
  });
});


it('protects solo houses during grace, requires renewed consent and enforces capacity when reclaiming',()=>{
 const f=fixture(),plots=[{serial:11,owner:'id:native-a',team:0},{serial:12,owner:'id:native-b',team:0}];
 const opened=new Set<string>();let ready=true;
 const teams=new TeamService(f.gateway,()=>true,{
   plots:()=>plots,nativeOwner:id=>'native-'+id,
   assertChestClosed:id=>{if(opened.has(id))throw Error('Close the open base container');},
   invalidate:()=>{ready=false;},publish:()=>{ready=true;}
 });
 assert.throws(()=>teams.create('a','Owls','OWL',f.seq('a'),T),/land changed/);
 assert.equal(teams.member('a').teamId,undefined);
 const id=teams.create('a','Owls','OWL',f.seq('a'),T,[11]).teamId;
 assert.deepEqual(teams.soloBaseIds('a'),[11]);teams.reclaimBase('a',11,f.seq('a'),T+1);
 teams.apply('b',id,f.seq('b'),T,[12]);
 plots[1].serial=13;
 assert.equal(teams.decideApplication('a','b',true,f.seq('a'),T).needsConsent,true);
 assert.equal(teams.member('b').teamId,undefined);
 teams.join('b',id,f.seq('b'),T,[13]);
 assert.deepEqual(teams.soloBaseIds('b'),[13]);
 teams.reclaimBase('b',13,f.seq('b'),T+DAY-1);
 assert.deepEqual(f.gateway.read('base:title:13'),{team:1,privateOnReclaim:true});
 plots.push({serial:14,owner:'id:native-c',team:0});
 teams.invite('a','c',f.seq('a'),T);
 teams.join('c',id,f.seq('c'),T,[14]);
 assert.throws(()=>teams.reclaimBase('c',14,f.seq('c'),T+1),/occupied/);
 assert.throws(()=>teams.reclaimBase('a',14,f.seq('a'),T+DAY),/no longer/);
 assert.deepEqual(teams.soloBaseIds('c'),[14]);assert.equal(teams.member('c').teamId,id);
 opened.add('b');const rev=teams.team(id)!.revision;
 assert.throws(()=>teams.kick('a','b',rev,f.seq('a'),T),/open base/);
 assert.equal(ready,true);assert.equal(teams.member('b').teamId,id);
 opened.clear();teams.kick('a','b',rev,f.seq('a'),T);
 assert.deepEqual(teams.soloBaseIds('b'),[]);assert.equal(teams.member('b').teamId,undefined);
 teams.leave('c',teams.team(id)!.revision,true,f.seq('c'),T);
 assert.throws(()=>teams.leave('a',teams.team(id)!.revision,true,f.seq('a'),T),/Release the team bases/);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
 assert.equal(cold.initialize().ok,true);assert.deepEqual(new FinancialGateway(cold).read('base:title:13'),{team:1,privateOnReclaim:true});
});

it('expires both kinds of consent at exactly seven days and clears competing applications atomically',()=>{
 const f=fixture(),first=f.create('a'),second=f.create('c');
 f.teams.apply('b',first,f.seq('b'),T);f.teams.invite('c','b',f.seq('c'),T);
 assert.deepEqual(f.teams.invitations('b',T+7*DAY-1),[second]);assert.deepEqual(f.teams.invitations('b',T+7*DAY),[]);

 assert.throws(()=>f.teams.join('b',second,f.seq('b'),T+7*DAY),/expired/);
 assert.throws(()=>f.teams.decideApplication('a','b',true,f.seq('a'),T+7*DAY),/expired/);
 f.teams.invite('c','b',f.seq('c'),T+7*DAY);f.teams.join('b',second,f.seq('b'),T+7*DAY);
 assert.deepEqual(f.teams.team(first)!.applications,[]);
 f.teams.apply('d',first,f.seq('d'),T);f.teams.apply('d',second,f.seq('d'),T);
 f.teams.withdrawApplication('d',second,f.seq('d'),T);assert.deepEqual(f.teams.team(second)!.applications,[]);
 f.teams.create('d','Independent','IND',f.seq('d'),T);assert.deepEqual(f.teams.team(first)!.applications,[]);
});

describe('Leadership after an owner absence',()=>{
 for(const officer of [false,true])it('permits exactly the senior '+(officer?'officer':'member')+' at fourteen days and keeps the returning owner as officer',()=>{
  const f=fixture(),id=f.create('a'),end=T+14*DAY;
  f.join('a','b',id,T+1);f.join('a','c',id,T+2);
  if(officer)f.teams.setRole('a','c','OFFICER',f.teams.team(id)!.revision,f.seq('a'),T+3);
  const team=f.teams.team(id)!,eligible=officer?'c':'b';
  assert.equal(f.teams.leadershipCandidate(team,end-1),undefined);
  assert.equal(f.teams.leadershipCandidate(team,end),eligible);
  const claim=(actor:string,online=false)=>f.teams.transferLeadership(actor,id,actor,team.revision,f.seq(actor),end,{ownerOnline:()=>online});
  assert.throws(()=>claim(officer?'b':'c'),/Leadership is unavailable/);assert.throws(()=>claim(eligible,true),/Leadership is unavailable/);
  claim(eligible);f.teams.observeOwnerActivity('a',end+1);
  assert.equal(f.teams.team(id)!.members.find(m=>m.accountId==='a')!.role,'OFFICER');
  assert.equal(f.teams.team(id)!.members.find(m=>m.accountId===eligible)!.role,'OWNER');
  assert.equal(f.teams.member('a').notices.length,1);assert.equal(f.teams.member('c').notices.length,1);
  assert.throws(()=>claim(eligible),/Roster changed/);
 });
 it('rechecks a returning owner, starts legacy teams with a fresh absence window and verifies the operator at confirmation',()=>{
  const f=fixture(),id=f.create('a');f.join('a','b',id);
  const team=f.teams.team(id)!,now=T+14*DAY;
  f.teams.observeOwnerActivity('a',now-1);
  assert.equal(f.teams.leadershipCandidate(team,now),undefined);
  f.gateway.transact({issuer:'fixture_legacy_roster',sequence:1,body:{},now},draft=>{draft.removeEmpty('team:owner_activity:'+id);return {};});
  f.teams.observeOwnerActivity('b',now);assert.equal(f.teams.leadershipCandidate(team,now),undefined);
  assert.equal(f.teams.leadershipCandidate(team,now+14*DAY),'b');
  let calls=0;const assign=()=>f.teams.transferLeadership('f',id,'b',team.revision,f.seq('f'),now,{ownerOnline:()=>true,authorizeOperator:()=>{if(++calls===2)throw Error('Operator revoked');}});
  assert.throws(assign,/Operator revoked/);assert.equal(f.teams.team(id)!.revision,team.revision);
  assign();assert.equal(f.teams.team(id)!.members.find(m=>m.role==='OWNER')?.accountId,'b');
 });
});

it('declining an invitation removes the exact offer and refuses an outdated confirmation',()=>{
 const f=fixture(),second=f.create('c');f.teams.invite('c','b',f.seq('c'),T);
 const expiry=f.teams.member('b').invitationExpiry![second];
 assert.throws(()=>f.teams.declineInvitation('b',second,expiry-1,f.seq('b'),T+7*DAY-1),/changed/);
 f.teams.declineInvitation('b',second,expiry,f.seq('b'),T+7*DAY-1);assert.deepEqual(f.teams.invitations('b',T+7*DAY-1),[]);
});

it('a name match alone cannot move an old house into grace or authorize team ownership',()=>{
 const f=fixture(),label=f.engine.getAccount('a')!.displayName;
 const plot={serial:17,owner:'name:'+label,team:0};
 const teams=new TeamService(f.gateway,()=>true,{plots:()=>[plot],nativeOwner:()=> 'native-a',
  invalidate(){},publish(){},assertChestClosed(){}});
 assert.throws(()=>teams.soloBaseIds('a'),/verify your name-owned house/);
 assert.throws(()=>teams.create('a','Oak','OAK',f.seq('a'),T,[17]),/verify your name-owned house/);
 assert.equal(teams.member('a').teamId,undefined);assert.equal(f.gateway.read('base:grace:17'),undefined);
 plot.owner='id:native-a';
 assert.deepEqual(teams.soloBaseIds('a'),[17]);
 assert.ok(teams.create('a','Oak','OAK',f.seq('a'),T,[17]).teamId);
});

describe('Optional team tags',()=>{
 it('allows multiple distinct untagged teams while preserving name uniqueness, nonempty tag uniqueness, old tagged rows and normal authorization',()=>{
  const f=fixture();
  const taggedId=f.teams.create('a','Legacy','LEG',1,T).teamId;
  const untagged1=f.teams.create('b','Alpha','',1,T).teamId;
  const untagged2=f.teams.create('c','Bravo','   ',1,T).teamId;
  assert.equal(f.teams.team(taggedId)!.tag,'LEG');
  assert.equal(f.teams.team(untagged1)!.tag,'');
  assert.equal(f.teams.team(untagged2)!.tag,'');
  assert.equal(f.teams.list().length,3);
  // Replay idempotency with equivalent blank/whitespace tag, and mismatch rejection for supplied tag.
  assert.deepEqual(f.teams.create('b','Alpha','  ',1,T+1),{teamId:untagged1});
  assert.throws(()=>f.teams.create('b','Alpha','ALP',1,T+1),/different arguments/);
  // Case-insensitive name uniqueness and nonempty tag uniqueness still apply.
  assert.throws(()=>f.teams.create('d','alpha','',f.seq('d'),T),/already used/);
  assert.throws(()=>f.teams.create('d','Delta','leg',f.seq('d'),T),/already used/);
  // Supplied invalid tags remain rejected.
  assert.throws(()=>f.teams.create('d','Delta','TOOLONG',f.seq('d'),T),/Invalid/);
  assert.throws(()=>f.teams.create('d','Delta','§cBAD',f.seq('d'),T),/Invalid/);
  assert.throws(()=>f.teams.create('d','Delta','\n',f.seq('d'),T),/Invalid/);
  // Normal membership and authorization continue on untagged teams.
  f.teams.invite('b','d',f.seq('b'),T);
  f.teams.join('d',untagged1,f.seq('d'),T);
  assert.throws(()=>f.teams.invite('d','e',f.seq('d'),T),/officer/);
  f.teams.setRole('b','d','OFFICER',f.teams.team(untagged1)!.revision,f.seq('b'),T);
  f.teams.invite('d','e',f.seq('d'),T);
  f.teams.join('e',untagged1,f.seq('e'),T);
  // Cold restart reloads both tagged and untagged records cleanly.
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
  assert.equal(cold.initialize().ok,true);
  const restored=new TeamService(new FinancialGateway(cold),()=>true);
  assert.equal(restored.team(taggedId)!.tag,'LEG');
  assert.equal(restored.team(untagged1)!.tag,'');
  assert.equal(restored.team(untagged2)!.tag,'');
  assert.equal(restored.list().length,3);
 });
});
