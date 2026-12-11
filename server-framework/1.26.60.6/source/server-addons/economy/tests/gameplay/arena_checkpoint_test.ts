import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ArenaCheckpoint,type CheckpointBlock,type CheckpointTap,type CheckpointPacket} from '../../src/gameplay/arena_checkpoint.js';
function fixture(entranceSupported?:()=>boolean,registeredBlock?:()=>CheckpointBlock|undefined){
 let tap!:(event:CheckpointTap)=>void,ack!:(payload:unknown,trusted:boolean)=>void,serial=0,tick=100,nowMs=10_000;
 const timers=new Map<number,()=>void>(),deferred:Array<()=>void>=[],sent:CheckpointPacket[]=[],countdowns:number[]=[],delays:number[]=[];
 const checkpoint={x:10,y:64,z:10},dimension={id:'minecraft:overworld'};
 const players=['a','b'].map(id=>({id,isValid:true,dimension,location:{x:10,y:65,z:10},messages:[] as string[],sendMessage(m:string){this.messages.push(m);}}));
 const bridge=new ArenaCheckpoint({entranceSupported,getRegisteredBlock:registeredBlock,currentTick:()=>tick,now:()=>nowMs,
  subscribeTap:cb=>{tap=cb;return ()=>{};},subscribeAck:cb=>{ack=cb;return ()=>{};},
  send:packet=>sent.push(packet),schedule:(cb,ticks)=>{delays.push(ticks);const id=++serial;timers.set(id,cb);return id;},clear:id=>{timers.delete(id);},
  defer:cb=>deferred.push(cb),nonce:()=>`request_${++serial}`,showCountdown:(_player,seconds)=>countdowns.push(seconds)},dimension.id,checkpoint,{x:10.5,y:65,z:10.5});
 const interact=(player=players[0],extra?:Partial<CheckpointTap>)=>{const event={player,block:{dimension,location:checkpoint},cancel:false,...extra};tap(event);return event;};
 const flush=()=>{while(deferred.length)deferred.shift()!();};
 const approve=(packet:CheckpointPacket,trusted=true)=>ack({...packet,ready:true},trusted);
 return {bridge,players,timers,sent,countdowns,delays,interact,flush,approve,ack,tap:(ev:CheckpointTap)=>tap(ev),advanceTick:(dt=1)=>{tick+=dt;nowMs+=dt*50;},checkpoint,dimension};
}
test('an unloaded entrance can recover after startup and a removed floor blocks admission',async()=>{
 let supported=false;
 const f=fixture(()=>supported);
 assert.equal(f.bridge.atEntrance(f.players[0]),false);
 supported=true;assert.equal(f.bridge.atEntrance(f.players[0]),true);
 const pending=f.bridge.prepare('match',f.players,()=>true);
 const rejected=assert.rejects(pending,/Return to the arena/);
 f.interact();supported=false;f.flush();await rejected;
 assert.equal(f.sent.some(p=>p.action==='ARM'),false);
});
test('all fighters must physically tap then receive a correlated trusted acknowledgement',async()=>{
 const f=fixture();let ready=false;const pending=f.bridge.prepare('match',f.players,()=>true).then(()=>{ready=true;});
 assert.deepEqual(f.delays,[3600,3600],'The full group receives one three-minute acceptance window');
 assert.equal(f.sent.length,0);assert.equal(f.interact().cancel,true);assert.equal(f.sent.length,0);
 f.flush();const first=f.sent[0];assert.equal(first.action,'ARM');
 f.approve(first,false);await Promise.resolve();assert.equal(ready,false);
 f.ack({...first,requestId:'stale',ready:true},true);await Promise.resolve();assert.equal(ready,false);
 f.approve(first);f.interact(f.players[1]);f.flush();f.approve(f.sent[1]);await pending;assert.equal(ready,true);assert.equal(f.timers.size,0);
 await assert.rejects(f.bridge.prepare('other',f.players,()=>true),/another match/);
 f.bridge.finish('match',f.players.map(p=>p.id));assert.equal(f.sent.filter(p=>p.action==='FINISH').length,2);
});
test('timeout rolls back every participant including one whose acknowledgement was already accepted',async()=>{
 const f=fixture(),pending=f.bridge.prepare('match',f.players,()=>true);const rejected=assert.rejects(pending,/timed out/);
 f.interact();f.flush();f.approve(f.sent[0]);for(const callback of [...f.timers.values()])callback();await rejected;
 assert.equal(f.sent.filter(p=>p.action==='FINISH').length,2);assert.equal(f.timers.size,2,'Only bounded cleanup retry timers remain');
 for(const packet of f.sent.filter(p=>p.action==='FINISH'))f.approve(packet);
 assert.equal(f.timers.size,0);
});
test('duplicate taps do not publish duplicate spawn requests',async()=>{
 const f=fixture(),pending=f.bridge.prepare('match',f.players,()=>true);const rejected=assert.rejects(pending,/stopped/);
 f.interact();f.interact();f.flush();assert.equal(f.sent.length,1);f.bridge.dispose();await rejected;
});
test('moving away before the deferred write cancels preparation without arming',async()=>{
 const f=fixture(),pending=f.bridge.prepare('match',f.players,()=>true);const rejected=assert.rejects(pending,/Return/);
 f.interact();f.players[0].location.x=100;f.flush();await rejected;assert.equal(f.sent.some(p=>p.action==='ARM'),false);
});
test('foreign player objects with the same id cannot confirm readiness',async()=>{
 const f=fixture(),pending=f.bridge.prepare('match',f.players,()=>true);const rejected=assert.rejects(pending,/session/);
 f.interact({...f.players[0]});await rejected;assert.equal(f.sent.some(p=>p.action==='ARM'),false);
});

test('all accepted fighters receive the full thirty-second screen countdown before fighting',async()=>{
 const f=fixture();let finished=false;
 const waiting=f.bridge.countdown(f.players,()=>true).then(()=>{finished=true;});
 assert.deepEqual(f.countdowns,[30,30]);
 for(let second=0;second<30;second++){
  assert.equal(finished,false);
  const callbacks=[...f.timers.values()];f.timers.clear();for(const cb of callbacks)cb();await Promise.resolve();
 }
 await waiting;assert.equal(finished,true);
 assert.deepEqual(f.countdowns,Array.from({length:30},(_,i)=>[30-i,30-i]).flat());
 f.bridge.announceFight(f.players);assert.deepEqual(f.countdowns.slice(-2),[0,0]);
});
test('lost readiness interrupts the countdown and never renders Fight',async()=>{
 const f=fixture();let valid=true;const waiting=f.bridge.countdown(f.players,()=>valid);
 const rejected=assert.rejects(waiting,/preparation failed/);valid=false;
 for(const cb of [...f.timers.values()])cb();await rejected;assert.deepEqual(f.countdowns,[30,30]);
});

test('arena protection activates only after accepted players move to the pit and receive new acknowledgements',async()=>{
 const f=fixture(),prepared=f.bridge.prepare('match',f.players,()=>true);
 for(const player of f.players){f.interact(player);f.flush();f.approve(f.sent.at(-1)!);}await prepared;
 for(const player of f.players)player.location={x:30,y:65,z:30};
 const activation=f.bridge.activate('match',f.players,()=>true);f.flush();
 const packets=f.sent.filter(p=>p.action==='ACTIVATE');assert.equal(packets.length,2);
 for(const packet of packets)f.approve(packet);await activation;
});

test('lost cleanup acknowledgements retry the same request without letting another match start',async()=>{
 const f=fixture();f.bridge.finish('old',['a']);f.bridge.finish('old',['a']);
 assert.equal(f.sent.length,1);const first=f.sent[0];
 for(let attempt=0;attempt<2;attempt++){
  const callbacks=[...f.timers.values()];f.timers.clear();for(const callback of callbacks)callback();
 }
 assert.equal(f.sent.length,3);assert.ok(f.sent.every(packet=>packet.requestId===first.requestId));
 assert.equal(f.timers.size,0,'Retries are bounded; unresolved durable work remains fenced');
 await assert.rejects(f.bridge.prepare('new',f.players,()=>true),/another match/);
 f.approve(first);const pending=f.bridge.prepare('new',f.players,()=>true);
 const cancelled=assert.rejects(pending,/stopped/);f.bridge.dispose();await cancelled;
});
test('withdrawing one casual fighter resolves only their readiness and preserves the other fighters checkpoint lifecycle',async()=>{
 const f=fixture(),pending=f.bridge.prepare('match',f.players,()=>true);f.bridge.withdraw('match','a');
 const finish=f.sent.find(packet=>packet.action==='FINISH')!;f.approve(finish);
 f.interact(f.players[1]);f.flush();f.approve(f.sent.find(packet=>packet.action==='ARM')!);await pending;
 f.players[1].location={x:30,y:65,z:30};const activation=f.bridge.activate('match',f.players,()=>true);f.flush();
 const packets=f.sent.filter(packet=>packet.action==='ACTIVATE');assert.equal(packets.length,1);assert.equal(packets[0].playerId,'b');f.approve(packets[0]);await activation;
 assert.equal(f.sent.some(packet=>packet.action==='ACTIVATE'&&packet.playerId==='a'),false);
 await assert.rejects(f.bridge.prepare('other',f.players,()=>true),/another match/);
 f.bridge.finish('match',['b']);f.approve(f.sent.at(-1)!);
 const next=f.bridge.prepare('next',f.players,()=>true);const cancelled=assert.rejects(next,/stopped/);f.bridge.dispose();await cancelled;
});
test('confirmed FFA entrance admission still needs trusted native acknowledgements and allows a later entrant in the same round',async()=>{
 const f=fixture();const first=f.bridge.preparePractice('round',f.players[0],()=>true,600);assert.equal(f.sent.length,0);f.flush();
 f.approve(f.sent[0],false);assert.equal(f.timers.size,1);f.approve(f.sent[0]);await first;
 f.players[0].location={x:30,y:65,z:30};const active=f.bridge.activatePractice('round',f.players[0],()=>true);f.flush();f.approve(f.sent.at(-1)!);await active;
 const next=f.bridge.preparePractice('round',f.players[1],()=>true,200);f.flush();f.approve(f.sent.at(-1)!);await next;
 assert.deepEqual(f.sent.map(p=>p.action),['ARM','ACTIVATE','ARM']);
 await assert.rejects(f.bridge.preparePractice('other',f.players[1],()=>true,200),/entrance/);
 f.bridge.withdraw('round','b');f.approve(f.sent.at(-1)!);await assert.rejects(f.bridge.preparePractice('round',f.players[1],()=>true,100),/entrance/);
 f.bridge.finish('round',['a']);f.approve(f.sent.at(-1)!);f.players[0].location={x:10,y:65,z:10};
 const fresh=f.bridge.preparePractice('new',f.players[0],()=>true,600);f.flush();f.approve(f.sent.at(-1)!);await fresh;
});
test('FFA confirmation from outside the entrance or after its admission timeout cannot arm a spawn',async()=>{
 const f=fixture();f.players[0].location.x=100;await assert.rejects(f.bridge.preparePractice('round',f.players[0],()=>true,600),/entrance/);assert.equal(f.sent.length,0);
 const pending=f.bridge.preparePractice('round',f.players[1],()=>true,1),rejected=assert.rejects(pending,/countdown ended/);
 for(const callback of [...f.timers.values()])callback();f.flush();await rejected;assert.equal(f.sent.length,0);
});
test('too-far phone taps give actionable feedback without cancelling preparation, deduplicate repeat events, and recover once closer',async()=>{
 const f=fixture();let ready=false;
 const pending=f.bridge.prepare('match',f.players,()=>true).then(()=>{ready=true;});
 assert.equal(f.bridge.checkpointDeadline('match'),10_000+3600*50);
 assert.equal(f.bridge.checkpointDeadline('match',25_000),25_000+3600*50);
 assert.equal(f.bridge.isAwaitingTap('a','match'),true);
 // Symmetric centered distance: block center is (10.5, 64.5, 10.5); x=16.6 -> dist 6.12 > 6
 f.players[0].location={x:16.6,y:64.5,z:10.5};
 assert.equal(f.interact(f.players[0]).cancel,true);
 // Same-tick duplicate event and isFirstEvent=false are deduplicated
 assert.equal(f.interact(f.players[0]).cancel,true);
 assert.equal(f.interact(f.players[0],{isFirstEvent:false}).cancel,true);
 f.flush();
 assert.equal(f.sent.length,0);
 assert.equal(f.players[0].messages.filter(m=>m.includes('Move closer')).length,1);
 assert.equal(f.bridge.isAwaitingTap('a','match'),true);

 // Moving within centered 6-block reach and tapping on next tick succeeds
 f.advanceTick(1);
 assert.equal(f.bridge.checkpointDeadline('match',25_000),25_000+3599*50);
 f.players[0].location={x:16.3,y:64.5,z:10.5};
 assert.equal(f.interact(f.players[0]).cancel,true);
 f.flush();
 assert.equal(f.sent.length,1);
 assert.equal(f.bridge.isAwaitingTap('a','match'),false);
 f.approve(f.sent[0]);
 f.interact(f.players[1]);f.flush();f.approve(f.sent[1]);
 await pending;assert.equal(ready,true);
 f.bridge.finish('match',['a','b']);
 for(const p of f.sent.filter(x=>x.action==='FINISH'))f.approve(p);
 assert.equal(f.bridge.checkpointDeadline('match'),undefined);
});
test('registered bed checkpoint accepts only its verified paired half and rejects adjacent unrelated beds or non-beds',async()=>{
 const makeBed=(loc:{x:number;y:number;z:number},dir:number,head:boolean):CheckpointBlock=>({
  dimension:{id:'minecraft:overworld'},location:loc,typeId:'minecraft:bed',
  permutation:{getState:(name:string)=>name==='direction'?dir:name==='head_piece_bit'?head:undefined},
 });
 let reg:CheckpointBlock=makeBed({x:10,y:64,z:10},3,false);
 const f=fixture(undefined,()=>reg);
 const pending=f.bridge.prepare('bed_match',f.players,()=>true);

 // Wrong adjacent bed (offset in Z instead of east +X, or mismatched direction/head) is ignored
 const wrongBed={player:f.players[0],block:makeBed({x:10,y:64,z:11},3,true),cancel:false};
 f.tap(wrongBed);assert.equal(wrongBed.cancel,false);
 const sameHalfBit={player:f.players[0],block:makeBed({x:11,y:64,z:10},3,false),cancel:false};
 f.tap(sameHalfBit);assert.equal(sameHalfBit.cancel,false);

 // Verified paired head half at (11,64,10) matches and cancels vanilla sleep
 const pairedHead={player:f.players[0],block:makeBed({x:11,y:64,z:10},3,true),cancel:false};
 f.tap(pairedHead);assert.equal(pairedHead.cancel,true);
 f.flush();assert.equal(f.sent.length,1);assert.equal(f.sent[0].action,'ARM');

 // Non-bed stays exact even at paired coordinates
 reg={dimension:f.dimension,location:f.checkpoint,typeId:'minecraft:stone'};
 const nonBedAdjacent={player:f.players[1],block:{dimension:f.dimension,location:{x:11,y:64,z:10},typeId:'minecraft:stone'},cancel:false};
 f.tap(nonBedAdjacent);assert.equal(nonBedAdjacent.cancel,false);
 f.interact(f.players[1]);f.flush();
 f.approve(f.sent[0]);f.approve(f.sent[1]);
 await pending;
});
