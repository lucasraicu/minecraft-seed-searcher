import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ArenaCheckpoint,type CheckpointTap,type CheckpointPacket} from '../../src/gameplay/arena_checkpoint.js';
function fixture(){
 let tap!:(event:CheckpointTap)=>void,ack!:(payload:unknown,trusted:boolean)=>void,serial=0;
 const timers=new Map<number,()=>void>(),deferred:Array<()=>void>=[],sent:CheckpointPacket[]=[],countdowns:number[]=[],delays:number[]=[];
 const checkpoint={x:10,y:64,z:10},dimension={id:'minecraft:overworld'};
 const players=['a','b'].map(id=>({id,isValid:true,dimension,location:{x:10,y:65,z:10},sendMessage:()=>{}}));
 const bridge=new ArenaCheckpoint({subscribeTap:cb=>{tap=cb;return ()=>{};},subscribeAck:cb=>{ack=cb;return ()=>{};},
  send:packet=>sent.push(packet),schedule:(cb,ticks)=>{delays.push(ticks);const id=++serial;timers.set(id,cb);return id;},clear:id=>{timers.delete(id);},
  defer:cb=>deferred.push(cb),nonce:()=>`request_${++serial}`,showCountdown:(_player,seconds)=>countdowns.push(seconds)},dimension.id,checkpoint,{x:10.5,y:65,z:10.5});
 const interact=(player=players[0])=>{const event={player,block:{dimension,location:checkpoint},cancel:false};tap(event);return event;};
 const flush=()=>{while(deferred.length)deferred.shift()!();};
 const approve=(packet:CheckpointPacket,trusted=true)=>ack({...packet,ready:true},trusted);
 return {bridge,players,timers,sent,countdowns,delays,interact,flush,approve,ack};
}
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
