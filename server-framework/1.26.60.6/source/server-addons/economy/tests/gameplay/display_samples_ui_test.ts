import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActionFormData,MessageFormData,MockPlayer} from './mock_minecraft.js';
import {openDisplaySamples} from '../../src/gameplay/display_samples_ui.js';
import {SessionManager} from '../../src/gameplay/validation.js';
function fixture(){
 const player=new MockPlayer('sample_owner','Alice'),stall:any={stallId:'s1',ownerAccountId:'a',location:{dimension:player.dimension.id,...player.location}},calls={deposit:0,returned:0,reconciled:0};let qualified=true,owner='a',status='READY';
 player.inventoryItems[0]={typeId:'minecraft:diamond',amount:1} as any;
 const platform:any={account:()=>owner,engine:{getLedger:()=>({stalls:new Map([['s1',stall]])}),getConfig:()=>({storageBackend:'legacy'}),reconcileDrainedStorage:()=>{calls.reconciled++;}},
  bank:{canMutate:()=>true},isNativeCatalogQualified:()=>qualified,listingShelves:{choices:()=>[],migrateLegacy:()=>{calls.returned++;calls.reconciled++;}},isNativeShelfDisplayQualified:()=>qualified,shelfDisplays:{snapshot:()=>({samples:[{}],status}),deposit:()=>{calls.deposit++;},returnAll:()=>{calls.returned++;}}};
 return {player,platform,stall,calls,qualify:(value:boolean)=>{qualified=value;},changeOwner:()=>{owner='b';},hold:()=>{status='HELD';}};
}
async function forms(f:ReturnType<typeof fixture>,action:(this:ActionFormData)=>Promise<any>,confirm:(this:MessageFormData)=>Promise<any>){
 const original=ActionFormData.prototype.show,message=MessageFormData.prototype.show;ActionFormData.prototype.show=action;MessageFormData.prototype.show=confirm;
 SessionManager.acquire(f.player as any,'stall');try{await openDisplaySamples(f.player as any,f.platform,f.stall);}finally{ActionFormData.prototype.show=original;MessageFormData.prototype.show=message;if(SessionManager.isBusy(f.player as any))SessionManager.release(f.player as any);}
}
test('legacy sample UI only returns original samples and never offers new independent deposits',async()=>{
 const f=fixture();let shown=0,copy='';await forms(f,async function(){shown++;assert(!this.buttons.some(button=>/Add one sample|Deposit/.test(button.text)));return {canceled:false,selection:0};},async function(){copy=(this as any).bodyText;return {canceled:false,selection:0};});
 assert.equal(shown,1);assert.equal(f.calls.deposit,0);assert.equal(f.calls.returned,1);assert.match(copy,/exactly once/);assert.match(copy,/sale stock/);
});
test('an ownership change or replacement session during sample confirmation cannot move an item',async()=>{
 for(const change of ['owner','session']){
  const f=fixture();await forms(f,async()=>({canceled:false,selection:0}),async()=>{if(change==='owner')f.changeOwner();else{SessionManager.release(f.player as any);SessionManager.acquire(f.player as any,'other');}return {canceled:false,selection:0};});assert.equal(f.calls.deposit,0);assert.equal(f.calls.returned,0);
 }
});
test('held sample recovery uses its explicit return action and then reconciles a draining shop',async()=>{
 const f=fixture();f.hold();let labels:string[]=[],copy='';await forms(f,async function(){labels=this.buttons.map(b=>b.text);return {canceled:false,selection:labels.indexOf('Return Old Samples & Migrate')};},async function(){copy=(this as any).bodyText;return {canceled:false,selection:0};});
 assert.ok(labels.includes('Return Old Samples & Migrate'));assert.match(copy,/original samples/);assert.equal(f.calls.returned,1);assert.equal(f.calls.reconciled,1);assert.equal(f.calls.deposit,0);
});
test('unqualified display custody cannot deposit or return through a form choice',async()=>{
 const f=fixture();f.qualify(false);await forms(f,async()=>({canceled:false,selection:0}),async()=>{throw Error('Unqualified custody must not reach confirmation');});assert.equal(f.calls.deposit,0);assert.equal(f.calls.returned,0);assert.ok(f.player.messagesSent.some(message=>message.includes('awaiting current-source native qualification')));
});
