import {test} from 'node:test';
import assert from 'node:assert/strict';
import {system} from '@minecraft/server';
import {showScreenNotice,reserveHudNotice,releaseHudNotice,hudNoticeActive,hudNoticeOwner,retainHudNotices,canTakeHud,parseHudNoticeMessage,applyHudNoticeMessage} from '../../src/runtime/hud_notice.js';

test('screen messages retain visibility, yield to new warnings, and end without stale timers',()=>{
 const original=system.runTimeout,queue:Array<()=>void>=[],text:string[]=[];
 const p:any={id:'notice',isValid:true,onScreenDisplay:{setActionBar:(value:string)=>text.push(value)}};
 (system as any).currentTick=0;(system as any).runTimeout=(fn:()=>void)=>{queue.push(fn);return 0;};
 try{
  showScreenNotice(p,'Entering Lottery Gazebo');assert.equal(text.length,1);assert(hudNoticeActive(p.id));
  (system as any).currentTick=20;queue.shift()!();assert.equal(text.length,2);
  showScreenNotice(p,'§cYou cannot destroy blocks.');queue.shift()!();assert.equal(text.length,3,'old directions cannot replace denial');
  (system as any).currentTick=40;queue.shift()!();assert.equal(text.at(-1),'§cYou cannot destroy blocks.');
  reserveHudNotice(p.id,80);queue.shift()!();assert.equal(text.length,4,'Land Claim warnings supersede our repeating notices');
  (system as any).currentTick=120;assert(!hudNoticeActive(p.id));
  showScreenNotice(p,'Leaving Central Town');p.isValid=false;queue.shift()!();assert.equal(text.length,5);
  retainHudNotices(new Set());assert(!hudNoticeActive(p.id));
 }finally{system.runTimeout=original;retainHudNotices(new Set());}
});

function harness(){
 const original={runTimeout:system.runTimeout,send:(system as any).sendScriptEvent},queue:Array<()=>void>=[],text:string[]=[],sent:any[]=[];
 const p:any={id:'arb',isValid:true,onScreenDisplay:{setActionBar:(value:string)=>text.push(value)}};
 (system as any).currentTick=0;(system as any).runTimeout=(fn:()=>void)=>{queue.push(fn);return 0;};
 (system as any).sendScriptEvent=(id:string,message:string)=>sent.push({id,message:JSON.parse(message)});
 const restore=()=>{system.runTimeout=original.runTimeout;(system as any).sendScriptEvent=original.send;retainHudNotices(new Set());};
 return {p,queue,text,sent,restore};
}

test('a lower-priority notice cannot overwrite a higher one, and equal priority replaces',()=>{
 const h=harness();
 try{
  assert.equal(showScreenNotice(h.p,'Border: turn back',80,{priority:'critical'}),true);
  assert.equal(showScreenNotice(h.p,'Entering Central Bank',80,{priority:'direction'}),false,'directions wait');
  assert.equal(showScreenNotice(h.p,'Sale complete'),false,'events wait for critical');
  assert.deepEqual(h.text,['Border: turn back']);
  assert.equal(showScreenNotice(h.p,'Border damage!',80,{priority:'critical'}),true,'newest critical replaces');
  assert.equal(h.text.at(-1),'Border damage!');
  (system as any).currentTick=80;
  assert.equal(showScreenNotice(h.p,'Entering Central Bank',80,{priority:'direction'}),true,'expired lease frees the bar');
 }finally{h.restore();}
});

test('Economy announces its own leases so other packs can respect them',()=>{
 const h=harness();
 try{
  showScreenNotice(h.p,'You cannot destroy blocks.',200,{priority:'event'});
  assert.deepEqual(h.sent,[{id:'economy:hud_notice',message:{player:'arb',ticks:100,priority:'event',source:'economy'}}],'ticks capped at the protocol limit');
  applyHudNoticeMessage(parseHudNoticeMessage(JSON.stringify({player:'arb',ticks:40,priority:'event',source:'economy'}))!);
  h.queue.shift()!();assert.equal(h.text.length,2,'our own echo does not cancel our refresh');
 }finally{h.restore();}
});

test('an announced lower-priority write does not end a local critical notice; it is restored on refresh',()=>{
 const h=harness();
 try{
  showScreenNotice(h.p,'Fight in 3',80,{priority:'critical'});
  reserveHudNotice(h.p.id,80,{priority:'direction',source:'grave'});
  assert.deepEqual(hudNoticeOwner(h.p.id),{priority:'critical',source:'economy'});
  (system as any).currentTick=20;h.queue.shift()!();assert.equal(h.text.at(-1),'Fight in 3');
 }finally{h.restore();}
});

test('only the owner can release, so a delayed clear cannot erase a newer message',()=>{
 const h=harness();
 try{
  reserveHudNotice(h.p.id,80,{priority:'event',source:'stalkers'});
  reserveHudNotice(h.p.id,80,{priority:'event',source:'landclaim'});
  assert.equal(releaseHudNotice(h.p.id,'stalkers'),false,'stalkers no longer owns the bar');
  assert(hudNoticeActive(h.p.id));
  assert.equal(releaseHudNotice(h.p.id,'landclaim'),true);
  assert(!hudNoticeActive(h.p.id));
  assert.equal(canTakeHud(h.p.id,'direction'),true);
 }finally{h.restore();}
});

test('protocol parsing accepts old and new payloads and rejects malformed ones',()=>{
 assert.deepEqual(parseHudNoticeMessage('{"player":"p","ticks":80}'),{kind:'reserve',player:'p',ticks:80,priority:'event',source:'unknown'},'pre-priority packs keep working');
 assert.deepEqual(parseHudNoticeMessage('{"player":"p","ticks":20,"priority":"direction","source":"grave"}'),{kind:'reserve',player:'p',ticks:20,priority:'direction',source:'grave'});
 assert.deepEqual(parseHudNoticeMessage('{"player":"p","release":true,"source":"stalkers"}'),{kind:'release',player:'p',source:'stalkers'});
 for(const bad of ['not json','{"player":"p","ticks":0}','{"player":"p","ticks":101}','{"player":"p","ticks":1.5}','{"player":"p","ticks":10,"priority":"urgent"}',
  '{"player":"p","release":true}','{"player":"p","ticks":10,"source":"Bad Source!"}','{"ticks":10}','x'.repeat(513)])
  assert.equal(parseHudNoticeMessage(bad),undefined,bad.slice(0,40));
});

import {writeHudOnce} from '../../src/runtime/hud_notice.js';
test('per-second trackers yield to events, and a combat denial overrides a tracker',()=>{
 const h=harness();
 try{
  assert.equal(writeHudOnce(h.p,'🧭 Target 40 blocks north',{priority:'direction',ticks:30}),true);
  assert.equal(writeHudOnce(h.p,'[Protected] Combat not authorized',{priority:'critical',ticks:40}),true,'critical replaces the tracker');
  (system as any).currentTick=20;
  assert.equal(writeHudOnce(h.p,'🧭 Target 38 blocks north',{priority:'direction',ticks:30}),false,'tracker waits');
  assert.equal(h.text.at(-1),'[Protected] Combat not authorized');
  (system as any).currentTick=40;
  assert.equal(writeHudOnce(h.p,'🧭 Target 36 blocks north',{priority:'direction',ticks:30}),true,'tracker resumes after the lease');
  assert.equal(h.sent.at(-1).message.priority,'direction');
  assert.equal(writeHudOnce({onScreenDisplay:{setActionBar(){}}},'no id still writes'),true);
 }finally{h.restore();}
});
