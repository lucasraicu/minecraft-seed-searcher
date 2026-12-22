import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData,MockPlayer} from './mock_minecraft.js';
import {busySpec,lobbySpec,openArenaModes,type ArenaBusyInfo,type ArenaLobbyInfo,type PracticeFormat} from '../../src/gameplay/arena_modes_ui.js';
import type {ColosseumAuditedResult} from '../../src/gameplay/combat_ui.js';
import type {RankedMatchHistoryEntry} from '../../src/core/combat_services.js';
import {SessionManager} from '../../src/gameplay/validation.js';
function choose(label:string){
 return async function(this:ActionFormData){
  const selection=this.buttons.findIndex(button=>button.text.split('\n')[0]===label);assert.ok(selection>=0,label);
  return {canceled:false,selection};
 };
}
function press(form:MessageFormData,label:string){
 const selection=[form.btn1,form.btn2].indexOf(label);assert.ok(selection>=0,label);return {canceled:false,selection};
}
test('joining FFA discloses actual deaths and the separate Ready window before fighters enter the pit',async()=>{
 const player=new MockPlayer('practice_ui','Alice'),joined:PracticeFormat[]=[];let copy='';
 const action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 ActionFormData.prototype.show=choose('Join FFA Practice');
 MessageFormData.prototype.show=async function(){copy=(this as any).bodyText;return press(this,'Join Practice');};
 try{await openArenaModes(player as any,{valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{},joinPractice:format=>{assert.equal(SessionManager.isBusy(player as any),false,'An admission wait must not block safe Leave Practice');joined.push(format);},leavePractice:()=>{}});}
 finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;}
 assert.deepEqual(joined,['ffa']);assert.match(copy,/Real deaths/);assert.match(copy,/Gold hearts/);
 assert.match(copy,/schematic entryway/);assert.match(copy,/No stakes, fee or Elo/);
 assert.match(copy,/Ready opens at eight fighters, or at expiry with two or more/);
 assert.match(copy,/host can also start with two or more/);
 assert.match(copy,/30 seconds to choose Ready inside the public Colosseum area/);
 assert.match(copy,/protected countdown begins after the whole group enters the pit/);
 assert.equal(SessionManager.isBusy(player as any),false);
});
test('a cancelled or unqualified practice confirmation never enrolls the player',async()=>{
 const action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;let joins=0,confirms=0,actionShows=0;
 ActionFormData.prototype.show=async function(){
  actionShows++;
  const label=actionShows===1?'Casual 1v1':actionShows===2?'Close':'Casual 1v1';
  return choose(label).call(this);
 };
 MessageFormData.prototype.show=async function(){confirms++;return press(this,'Cancel');};
 try{
  for(const qualified of [true,false])await openArenaModes(new MockPlayer(`practice_cancel_${qualified}`,'Alice') as any,{valid:()=>true,practiceAvailable:()=>qualified,ranked:async()=>{},joinPractice:()=>{joins++;},leavePractice:()=>{}});
  assert.equal(joins,0);assert.equal(confirms,1);assert.equal(actionShows,3);

  // Native X and UserBusy on practice confirmation leave immediately without restoring parent
  for(const reason of ['UserClosed','UserBusy'] as const){
   let closedActionShows=0;
   ActionFormData.prototype.show=async function(){closedActionShows++;return choose('Casual 1v1').call(this);};
   MessageFormData.prototype.show=async()=>({canceled:true,cancelationReason:reason});
   await openArenaModes(new MockPlayer(`practice_${reason}`,'Alice') as any,{valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{},joinPractice:()=>{joins++;},leavePractice:()=>{}});
   assert.equal(closedActionShows,1);assert.equal(joins,0);
  }
 }finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;}
});
test('stale practice confirmations cannot enroll a player or release a replacement menu session',async()=>{
 const player=new MockPlayer('practice_stale','Alice'),action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;let joins=0;
 ActionFormData.prototype.show=choose('Casual 2v2');MessageFormData.prototype.show=async function(){
  SessionManager.release(player as any);SessionManager.acquire(player as any,'replacement');return press(this,'Join casual queue');
 };
 try{await openArenaModes(player as any,{valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{},joinPractice:()=>{joins++;},leavePractice:()=>{}});}
 finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;}
 assert.equal(joins,0);assert.equal(SessionManager.isBusy(player as any),true);SessionManager.release(player as any);
});
test('safe leave requires explicit restore/wear/exclusion confirmation, does not depend on free-mode qualification, and ranked navigation releases session first',async()=>{
 const player=new MockPlayer('practice_leave','Alice'),action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 let leaves=0,ranked=0,leaveCopy='';
 const options={valid:()=>true,practiceAvailable:()=>false,ranked:async()=>{assert.equal(SessionManager.isBusy(player as any),false);ranked++;},joinPractice:()=>{throw Error('No admission');},leavePractice:()=>{leaves++;}};
 try{
  // Cancel on leave confirmation restores parent without invoking leavePractice
  let leaveActionStep=0;
  ActionFormData.prototype.show=async function(){
   leaveActionStep++;
   return choose(leaveActionStep===1?'Leave practice or queue':'Close').call(this);
  };
  MessageFormData.prototype.show=async function(){leaveCopy=(this as any).bodyText;return press(this,'Cancel');};
  await openArenaModes(player as any,options);
  assert.equal(leaveActionStep,2);
  assert.equal(leaves,0);
  assert.match(leaveCopy,/restores your entry health and food/);
  assert.match(leaveCopy,/Gear wear and consumed items stay used/);
  assert.match(leaveCopy,/cannot rejoin that round/);

  // Native X on leave confirmation leaves immediately without restoring parent
  let closedLeaveSteps=0;
  ActionFormData.prototype.show=async function(){closedLeaveSteps++;return choose('Leave practice or queue').call(this);};
  MessageFormData.prototype.show=async()=>({canceled:true,cancelationReason:'UserClosed'});
  await openArenaModes(player as any,options);
  assert.equal(closedLeaveSteps,1);
  assert.equal(leaves,0);

  // Confirming leave executes leavePractice even when practiceAvailable() is false
  ActionFormData.prototype.show=choose('Leave practice or queue');
  MessageFormData.prototype.show=async function(){return press(this,'Leave practice');};
  await openArenaModes(player as any,options);
  assert.equal(leaves,1);

  // Ranked navigation releases session first
  ActionFormData.prototype.show=choose('Ranked 1v1 / 2v2');
  await openArenaModes(player as any,options);
  assert.equal(ranked,1);
 }finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;SessionManager.release(player as any);}
});
test('Colosseum heading shows live Elo and W/L/D when supplied, rules subscreen Back, and optional leaderboard/results',async()=>{
 const player=new MockPlayer('arena_heading','Alice'),action=ActionFormData.prototype.show;
 const screens:{title:string;body:string;buttons:string[]}[]=[];
 let leaderboardOpened=0;
 let step=0;
 ActionFormData.prototype.show=async function(){
  step++;
  const buttons=((this as any).buttons||[]).map((b:any)=>b.text.split('\n')[0]);
  screens.push({title:(this as any).titleText||'',body:(this as any).bodyText||'',buttons});
  // Step 1: open Rules & fee table -> Step 2: Back -> Step 3: open Recent results -> Step 4: Back -> Step 5: open Glory standings
  if(step===1)return {canceled:false,selection:buttons.indexOf('Rules & fee table')};
  if(step===2)return {canceled:false,selection:buttons.indexOf('Back')};
  if(step===3)return {canceled:false,selection:buttons.indexOf('Recent results')};
  if(step===4)return {canceled:false,selection:buttons.indexOf('Back')};
  return {canceled:false,selection:buttons.indexOf('Glory standings')};
 };
 try{
  await openArenaModes(player as any,{
   valid:()=>true,
   practiceAvailable:()=>true,
   viewer:{elo:1145,wins:6,losses:2,draws:1,balance:75},
   leaderboard:async()=>{assert.equal(SessionManager.isBusy(player as any),false);leaderboardOpened++;},
   auditedResults:[{label:'Ranked 1v1',outcomeText:'Alice won',stake:10,eloDelta:16}],
   ranked:async()=>{},
   joinPractice:()=>{},
   leavePractice:()=>{},
  });
  assert.equal(screens.length,5);
  assert.ok(screens[0].body.includes('1145'));
  assert.ok(screens[0].body.includes('6W'));
  assert.ok(screens[0].body.includes('2L'));
  assert.ok(screens[0].body.includes('1D'));
  assert.match(screens[0].body,/Balance: .*75 coins/);
  assert.match(screens[0].body,/Bring your own gear\./);
  assert.deepEqual(screens[0].buttons.slice(0,5),
    ['Rules & fee table','Ranked 1v1 / 2v2','Casual 1v1','Casual 2v2','Join FFA Practice']);
  assert.ok(screens[1].body.includes('0.5c/player'));
  assert.ok(screens[1].body.includes('2.5c/player'));
  assert.ok(screens[3].body.includes('Alice won'));
  assert.equal(leaderboardOpened,1);
  assert.equal(SessionManager.isBusy(player as any),false);

  // Without viewer stats, no fake Elo or W/L/D is rendered
  screens.length=0;step=0;
  ActionFormData.prototype.show=async function(){
   screens.push({title:(this as any).titleText||'',body:(this as any).bodyText||'',buttons:[]});
   return {canceled:true};
  };
  await openArenaModes(player as any,{valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{},joinPractice:()=>{},leavePractice:()=>{}});
  assert.equal(screens[0].body.includes('Glory Elo:'),false);
  assert.equal(screens[0].body.includes('0W-'),false);
 }finally{ActionFormData.prototype.show=action;SessionManager.release(player as any);}
});
test('Lobby and busy specs show host Elo, roster/countdown, draw rule, and only actual actions',()=>{
 const rankedLobby:ArenaLobbyInfo={
  kind:'RANKED',mode:'1v1',stake:25,hostName:'§aHostBob',hostElo:1180,joined:1,needed:2,secondsLeft:42,member:false,roster:['§aHostBob'],canSpectate:true,
 };
 const spec=lobbySpec(rankedLobby);
 const body=spec.body!.join('\n');
 assert.ok(body.includes('HostBob (1180 Elo)'));
 assert.ok(body.includes('1 of 2 joined'));
 assert.ok(body.includes('0:42'));
 assert.ok(body.includes('2.5c/player fee'));
 assert.deepEqual(spec.buttons.map(b=>b.id),['join','spectate']);

 // Full lobby offers no join button
 const fullSpec=lobbySpec({...rankedLobby,joined:2});
 assert.deepEqual(fullSpec.buttons.map(b=>b.id),['spectate']);

 // Busy ranked match shows countdown and draw/refund rule, hides unsafe leave practice
 const busyInfo:ArenaBusyInfo={label:'Ranked 1v1',sides:[['HostBob'],['Rival']],timeLeftMs:125_000,kind:'RANKED',canSpectate:true};
 const bSpec=busySpec(busyInfo);
 const busyBody=bSpec.body!.join('\n');
 assert.ok(busyBody.includes('Ranked 1v1'));
 assert.ok(busyBody.includes('HostBob'));
 assert.ok(busyBody.includes('Rival'));
 assert.ok(busyBody.includes('2:05'));
 assert.ok(busyBody.includes('5 minutes (5:00) is a draw'));
 assert.deepEqual(bSpec.buttons.map(b=>b.id),['spectate']);

 // Busy casual match retains exact leave label & action
 const casualBusy=busySpec({label:'Casual 1v1',sides:[['Alice'],['Bob']],timeLeftMs:60_000,kind:'CASUAL',canLeave:true});
 assert.deepEqual(casualBusy.buttons.map(b=>({id:b.id,label:b.label})),[{id:'leave',label:'Leave practice or queue'}]);

 // RankedMatchHistoryEntry is structurally compatible with ColosseumAuditedResult
 const auditedCompat:readonly ColosseumAuditedResult[]=[] as readonly RankedMatchHistoryEntry[];
 assert.equal(auditedCompat.length,0);
});
test('Ranked live-lobby join requires quote confirm, uses fresh host Elo, and rejects stale lobby/quote changes',async()=>{
 const player=new MockPlayer('ranked_lobby_join','Alice'),action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 let currentLobby:ArenaLobbyInfo|undefined={
  kind:'RANKED',mode:'1v1',stake:10,hostName:'HostBob',hostElo:1200,joined:1,needed:2,secondsLeft:35,member:false,
 };
 let joinedRanked=0,confirmCopy='',confirmBtn='';
 try{
  // 1. Stale lobby (lobby disappears while confirming) -> must NOT call joinRanked
  ActionFormData.prototype.show=choose('Join current match');
  MessageFormData.prototype.show=async function(){
   confirmCopy=(this as any).bodyText||'';
   confirmBtn=this.btn1||'';
   currentLobby=undefined;
   return press(this,'Stake 10c & join 1v1');
  };
  await openArenaModes(player as any,{
   valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{},joinPractice:()=>{},leavePractice:()=>{},
   lobby:()=>currentLobby,
   viewer:{elo:1000,balance:50},
   joinRanked:async()=>{joinedRanked++;},
  });
  assert.equal(joinedRanked,0);
  assert.equal(confirmBtn,'Stake 10c & join 1v1');
  assert.ok(confirmCopy.includes('Available balance: 50 coins'));
  assert.ok(confirmCopy.includes('Remaining after stake: 40 coins'));
  assert.ok(confirmCopy.includes('Per-player fee: 1c'));
  assert.ok(confirmCopy.includes('Winner payout: 18 coins'));
  assert.ok(confirmCopy.includes('your 1000 vs HostBob 1200'));
  assert.ok(confirmCopy.includes('Win +24 (1024)'));
  assert.ok(player.messagesSent.some(m=>m.includes('lobby closed while confirming')));

  // 2. Fresh lobby & fresh quote succeeds
  currentLobby={kind:'RANKED',mode:'1v1',stake:10,hostName:'HostBob',hostElo:1200,joined:1,needed:2,secondsLeft:30,member:false};
  let joinArgs:[string,number]|undefined;
  MessageFormData.prototype.show=async function(){return press(this,'Stake 10c & join 1v1');};
  await openArenaModes(player as any,{
   valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{},joinPractice:()=>{},leavePractice:()=>{},
   lobby:()=>currentLobby,
   viewer:{elo:1000,balance:50},
   quote:(mode,stakeTier)=>({mode,stakeTier,balance:50,available:true,viewerElo:1000,opponentElo:1200,opponentLabel:'HostBob'}),
   joinRanked:async(m,s)=>{assert.equal(SessionManager.isBusy(player as any),false);joinArgs=[m,s];joinedRanked++;},
  });
  assert.equal(joinedRanked,1);
  assert.deepEqual(joinArgs,['1v1',10]);
  assert.equal(SessionManager.isBusy(player as any),false);
 }finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;SessionManager.release(player as any);}
});
test('Arena mode menus restore concrete parent on explicit Cancel and leave flow on native X/UserBusy across lobby, waiting-room leave, and Casual/FFA',async()=>{
 const player=new MockPlayer('arena_cancel_matrix','Alice'),action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 let joinRankedCalls=0,joinPracticeCalls=0,leaveCalls=0;
 const base={
  valid:()=>true,
  practiceAvailable:()=>true,
  ranked:async()=>{},
  joinRanked:async()=>{joinRankedCalls++;},
  joinPractice:()=>{joinPracticeCalls++;},
  leavePractice:()=>{leaveCalls++;},
  viewer:{elo:1020,balance:100},
 };
 try{
  const scenarios:{name:string;button:string;expectedTitle:string;expectedBtn1:string;refund?:boolean;opts:Partial<typeof base>&{busy?:()=>ArenaBusyInfo|undefined;lobby?:()=>ArenaLobbyInfo|undefined;canLeave?:()=>boolean}}[]=[
   {
    name:'ranked lobby join',
    button:'Join current match',
    expectedTitle:'Colosseum · Open lobby',
    expectedBtn1:'Stake 10c & join 1v1',
    opts:{lobby:()=>({kind:'RANKED',mode:'1v1',stake:10,hostName:'HostBob',hostElo:1100,joined:1,needed:2,secondsLeft:30,member:false})},
   },
   {
    name:'ranked lobby waiting-room leave',
    button:'Leave lobby',
    expectedTitle:'Colosseum · Open lobby',
    expectedBtn1:'Leave lobby',
    opts:{lobby:()=>({kind:'RANKED',mode:'1v1',stake:10,hostName:'Alice',joined:1,needed:2,secondsLeft:30,member:true})},
   },
   {
    name:'ranked pre-fight Leave match',
    button:'Leave match',
    expectedTitle:'Colosseum · Ready',
    expectedBtn1:'Leave match',
    refund:true,
    opts:{busy:()=>({label:'Ranked 1v1',kind:'RANKED',state:'QUEUED',sides:[['Alice'],['Bob']],countdownMs:20_000,member:true,canLeave:true}),canLeave:()=>true},
   },
   {
    name:'free pre-fight Leave match',
    button:'Leave match',
    expectedTitle:'Colosseum · Protected countdown',
    expectedBtn1:'Leave match',
    refund:false,
    opts:{busy:()=>({label:'FFA Practice',kind:'FFA',state:'STAGING',sides:[['Alice'],['Bob']],countdownMs:20_000,member:true,canLeave:true}),canLeave:()=>true},
   },
   {
    name:'casual lobby join',
    button:'Join current match',
    expectedTitle:'Colosseum · Open lobby',
    expectedBtn1:'Join casual queue',
    opts:{lobby:()=>({kind:'CASUAL',mode:'2v2',stake:null,hostName:'HostBob',joined:1,needed:4,secondsLeft:40,member:false})},
   },
   {
    name:'free arena FFA join',
    button:'Join FFA Practice',
    expectedTitle:'Colosseum',
    expectedBtn1:'Join Practice',
    opts:{},
   },
  ];
  for(const s of scenarios){
   const seenTitles:string[]=[];
   const tokens:Array<number|undefined>=[];
   let step=0;
   ActionFormData.prototype.show=async function(){
    step++;
    seenTitles.push((this as any).titleText||'');
    tokens.push(SessionManager.token(player as any));
    return choose(step===1?s.button:'Close').call(this);
   };
   MessageFormData.prototype.show=async function(){
    assert.equal((this as any).btn1,s.expectedBtn1,s.name);
    assert.equal((this as any).btn2,'Cancel',s.name);
    if(s.refund!==undefined){
     assert.equal(this.titleText,'Colosseum · Leave match?');
     assert.match(this.bodyText!,/Leaving cancels this match for everyone/);
     assert.match(this.bodyText!,/There is no fee or Elo change/);
     assert.equal(this.bodyText!.includes('All reserved stakes are refunded'),s.refund);
    }
    return press(this,'Cancel');
   };
   await openArenaModes(player as any,{...base,...s.opts});
   assert.deepEqual(seenTitles,[s.expectedTitle,s.expectedTitle],`${s.name}: Cancel restores parent`);
   assert.ok(tokens[0]!==undefined&&tokens[1]===tokens[0],`${s.name}: preserves session token`);
   assert.equal(SessionManager.isBusy(player as any),false);

   for(const reason of ['UserClosed','UserBusy'] as const){
    let closedSteps=0;
    ActionFormData.prototype.show=async function(){closedSteps++;return choose(s.button).call(this);};
    MessageFormData.prototype.show=async()=>({canceled:true,cancelationReason:reason});
    await openArenaModes(player as any,{...base,...s.opts});
    assert.equal(closedSteps,1,`${s.name}: ${reason} exits immediately`);
    assert.equal(SessionManager.isBusy(player as any),false);
   }
  }
  assert.equal(joinRankedCalls,0);
  assert.equal(joinPracticeCalls,0);
  assert.equal(leaveCalls,0);
 }finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;SessionManager.release(player as any);}
});
test('busySpec distinguishes Ready from a legacy checkpoint, protected countdown, active fight, GG and cancellation',()=>{
 const pending:ArenaBusyInfo={label:'Casual 1v1',sides:[['Alice'],['Bob']],kind:'CASUAL',state:'QUEUED',member:true,canLeave:true};
 const ready=busySpec({...pending,countdownMs:29_000});
 assert.equal(ready.screen,'Ready');
 assert.match(ready.body!.join('\n'),/Stay in the public Colosseum area and choose Ready when prompted/);
 assert.match(ready.body!.join('\n'),/Confirm in: 0:29/);
 assert.doesNotMatch(ready.body!.join('\n'),/checkpoint/);
 assert.deepEqual(ready.buttons.map(({id,label})=>[id,label]),[['leave','Leave match']]);

 const legacy=busySpec({...pending,countdownMs:175_000,checkpoint:{x:10,y:64,z:10}});
 assert.equal(legacy.screen,'Entrance check');
 assert.match(legacy.body!.join('\n'),/Use the entrance checkpoint at \(10, 64, 10\) to confirm/);
 assert.match(legacy.body!.join('\n'),/Confirm in: 2:55/);
 assert.deepEqual(legacy.buttons.map(b=>b.id),['leave']);

 const staging=busySpec({label:'Casual 1v1',sides:[['Alice'],['Bob']],kind:'CASUAL',state:'STAGING',countdownMs:28_000,member:true,canLeave:true});
 assert.equal(staging.screen,'Protected countdown');
 assert.ok(staging.body!.join('\n').includes('Combat is protected'));
 assert.ok(staging.body!.join('\n').includes('0:28'));
 assert.deepEqual(staging.buttons.map(({id,label})=>[id,label]),[['leave','Leave match']]);

 const active=busySpec({label:'Casual 1v1',sides:[['Alice'],['Bob']],kind:'CASUAL',state:'ACTIVE',timeLeftMs:290_000,member:true,canLeave:true,canSpectate:true});
 assert.equal(active.screen,'Match in progress');
 assert.ok(active.body!.join('\n').includes('4:50'));
 assert.deepEqual(active.buttons.map(({id,label})=>[id,label]),[['spectate','Spectate match'],['leave','Leave practice or queue']]);

 const gg=busySpec({label:'Casual 1v1',sides:[['Alice'],['Bob']],kind:'CASUAL',state:'GG',countdownMs:4_000});
 assert.equal(gg.screen,'Match ending');
 assert.ok(gg.body!.join('\n').includes('0:04'));

 const cancelled=busySpec({label:'Casual 1v1',sides:[['Alice'],['Bob']],kind:'CASUAL',state:'CANCELLED',cancelReason:'The 30-second Ready deadline expired.',canLeave:true,canSpectate:true});
 assert.equal(cancelled.screen,'Match cancelled');
 assert.match(cancelled.body!.join('\n'),/The 30-second Ready deadline expired/);
 assert.match(cancelled.body!.join('\n'),/Any reserved stakes were refunded/);
 assert.deepEqual(cancelled.buttons.map(b=>b.id),['leave']);
});
test('lobbySpec exposes host-only Start now without disabled fake buttons and rejects stale lobby snapshots on startLobby',async()=>{
 const baseLobby:ArenaLobbyInfo={
  generation:3,kind:'FFA',mode:'ffa',stake:null,hostId:'acc_alice',hostName:'Alice',joined:2,needed:8,secondsLeft:45,member:true,isHost:true,canStartNow:true,roster:['Alice','Bob'],rosterIds:['acc_alice','acc_bob'],
 };
 assert.deepEqual(lobbySpec(baseLobby).buttons.map(b=>b.id),['start','leave']);
 assert.deepEqual(lobbySpec({...baseLobby,isHost:false}).buttons.map(b=>b.id),['leave']);
 assert.deepEqual(lobbySpec({...baseLobby,canStartNow:false}).buttons.map(b=>b.id),['leave']);

 const player=new MockPlayer('start_now_host','Alice'),action=ActionFormData.prototype.show;
 let started:ArenaLobbyInfo|undefined,startCalls=0;
 try{
  ActionFormData.prototype.show=choose('Start now');
  await openArenaModes(player as any,{
   valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{},joinPractice:()=>{},leavePractice:()=>{},
   lobby:()=>baseLobby,
   startLobby:snap=>{started=snap;startCalls++;},
  });
  assert.equal(startCalls,1);
  assert.deepEqual(started?.rosterIds,['acc_alice','acc_bob']);
  assert.equal(SessionManager.isBusy(player as any),false);

  // Roster mutation between menu render and click rejects without invoking startLobby
  let liveLobby:ArenaLobbyInfo|undefined=baseLobby;
  ActionFormData.prototype.show=async function(){
   liveLobby={...baseLobby,joined:3,roster:['Alice','Bob','Charlie'],rosterIds:['acc_alice','acc_bob','acc_charlie']};
   return choose('Start now').call(this);
  };
  await openArenaModes(player as any,{
   valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{},joinPractice:()=>{},leavePractice:()=>{},
   lobby:()=>liveLobby,
   startLobby:()=>{startCalls++;},
  });
  assert.equal(startCalls,1);
  assert.ok(player.messagesSent.some(m=>m.includes('open lobby changed')));
 }finally{ActionFormData.prototype.show=action;SessionManager.release(player as any);}
});
