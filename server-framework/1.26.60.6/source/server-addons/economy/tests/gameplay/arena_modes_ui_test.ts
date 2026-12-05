import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData,MockPlayer} from './mock_minecraft.js';
import {openArenaModes,type PracticeFormat} from '../../src/gameplay/arena_modes_ui.js';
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
test('free-mode entrance choice discloses actual deaths and requires explicit confirmation before joining',async()=>{
 const player=new MockPlayer('practice_ui','Alice'),joined:PracticeFormat[]=[];let copy='';
 const action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;
 ActionFormData.prototype.show=choose('Join FFA Practice');
 MessageFormData.prototype.show=async function(){copy=(this as any).bodyText;return press(this,'Join Practice');};
 try{await openArenaModes(player as any,{valid:()=>true,practiceAvailable:()=>true,ranked:async()=>{},joinPractice:format=>{assert.equal(SessionManager.isBusy(player as any),false,'An admission wait must not block safe Leave Practice');joined.push(format);},leavePractice:()=>{}});}
 finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;}
 assert.deepEqual(joined,['ffa']);assert.match(copy,/Real deaths/);assert.match(copy,/Gold hearts/);assert.match(copy,/schematic entryway/);assert.match(copy,/No stakes, fee or Elo/);assert.match(copy,/30-second/);assert.equal(SessionManager.isBusy(player as any),false);
});
test('a cancelled or unqualified practice confirmation never enrolls the player',async()=>{
 const action=ActionFormData.prototype.show,confirm=MessageFormData.prototype.show;let joins=0,confirms=0;
 ActionFormData.prototype.show=choose('Casual 1v1');MessageFormData.prototype.show=async function(){confirms++;return press(this,'Cancel');};
 try{for(const qualified of [true,false])await openArenaModes(new MockPlayer(`practice_cancel_${qualified}`,'Alice') as any,{valid:()=>true,practiceAvailable:()=>qualified,ranked:async()=>{},joinPractice:()=>{joins++;},leavePractice:()=>{}});}
 finally{ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;}
 assert.equal(joins,0);assert.equal(confirms,1);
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
test('safe leave does not depend on free-mode qualification and ranked navigation releases the mode session first',async()=>{
 const player=new MockPlayer('practice_leave','Alice'),action=ActionFormData.prototype.show;let leaves=0,ranked=0;
 ActionFormData.prototype.show=choose('Leave practice or queue');
 const options={valid:()=>true,practiceAvailable:()=>false,ranked:async()=>{assert.equal(SessionManager.isBusy(player as any),false);ranked++;},joinPractice:()=>{throw Error('No admission');},leavePractice:()=>{leaves++;}};
 try{await openArenaModes(player as any,options);ActionFormData.prototype.show=choose('Ranked 1v1 / 2v2');await openArenaModes(player as any,options);}finally{ActionFormData.prototype.show=action;}
 assert.equal(leaves,1);assert.equal(ranked,1);
});
