import {test} from 'node:test';
import assert from 'node:assert/strict';
import {system} from '@minecraft/server';
import {showScreenNotice,reserveHudNotice,hudNoticeActive,retainHudNotices} from '../../src/runtime/hud_notice.js';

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
