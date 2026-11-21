import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BankEntryTracker,showBankWelcome,CIVIC_ENTRY_SOUND,CIVIC_EXIT_SOUND} from '../../src/gameplay/bank_entry.js';
import {MockPlayer,ActionFormData} from './mock_minecraft.js';
import {SessionManager} from '../../src/gameplay/validation.js';
const bank:any={dimension:'minecraft:overworld',origin:{x:-209,y:4,z:139}};
const point=(x:number,z:number)=>({x:bank.origin.x+x,y:5,z:bank.origin.z+z});
const sample=(t:BankEntryTracker,x:number,z:number,time:number,dim=bank.dimension)=>t.observe('p',dim,point(x,z),bank,time);
test('front doors trigger entry/exit chimes; welcome has a separate cooldown',()=>{
 const t=new BankEntryTracker();assert.equal(sample(t,15.5,29,0),undefined);
 assert.deepEqual(sample(t,15.5,26.5,2000),{direction:'entry',welcome:true});
 assert.equal(sample(t,15.5,26,3000),undefined);
 assert.deepEqual(sample(t,15.5,28,4000),{direction:'exit',welcome:true});
 assert.deepEqual(sample(t,15.5,26,6000),{direction:'entry',welcome:false});
 sample(t,15.5,29,31000);assert.deepEqual(sample(t,15.5,26.5,34000),{direction:'entry',welcome:true});
 assert.equal(CIVIC_ENTRY_SOUND.id,CIVIC_EXIT_SOUND.id);assert.notEqual(CIVIC_ENTRY_SOUND.pitch,CIVIC_EXIT_SOUND.pitch);
});
test('login, reload, side walls, long teleports and dimension changes do not welcome',()=>{
 for(const [a,b] of [[point(15.5,26),point(15.5,25)],[point(3,29),point(3,26)],[point(17.5,29),point(17.5,26)],[point(15.5,40),point(15.5,26)]]){
  const t=new BankEntryTracker();assert.equal(t.observe('p',bank.dimension,a,bank,0),undefined);assert.equal(t.observe('p',bank.dimension,b,bank,2000),undefined);
 }
 const t=new BankEntryTracker();sample(t,15.5,29,0);assert.equal(sample(t,15.5,26,2000,'minecraft:nether'),undefined);assert.equal(sample(t,15.5,26,4000),undefined);
 t.retain(new Set());assert.equal(sample(t,15.5,26,6000),undefined);
});
test('entry and exit use a nonblocking HUD even while a service menu is open',async()=>{
 const p=new MockPlayer('welcome-player','Visitor'),show=ActionFormData.prototype.show;let calls=0;const messages:string[]=[];
 (p as any).onScreenDisplay={setActionBar:(text:string)=>messages.push(text)};
 try{
  ActionFormData.prototype.show=async function(){calls++;throw Error('entry must not open a form');};
  SessionManager.acquire(p as any,'existing');await showBankWelcome(p as any);await showBankWelcome(p as any,'exit');
  assert.equal(calls,0);assert.equal(SessionManager.isBusy(p as any),true);
  assert.match(messages[0],/Central Bank.*Tellers ahead/);assert.match(messages[0],/Market left.*Wealth right/);assert.match(messages[1],/Leaving Central Bank/);
 }finally{ActionFormData.prototype.show=show;SessionManager.release(p as any);}
});
