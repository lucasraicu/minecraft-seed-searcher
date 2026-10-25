import assert from 'node:assert/strict';
import { test } from 'node:test';
import { world, PlayerPermissionLevel } from '@minecraft/server';
import { ActionFormData, MessageFormData, ModalFormData } from '@minecraft/server-ui';
import { openTellerMenu } from '../../server-addons/economy/src/gameplay/teller_ui.js';
import { initializeChatAndBroadcasts } from '../../server-addons/economy/src/gameplay/chat_and_commands.js';
import { reviewBlockedRecovery } from '../../server-addons/economy/src/gameplay/blocked_recovery_review.js';
let serial=0;
function fixture() { const messages:string[]=[]; const player:any={id:`audit-${++serial}`,name:'AuditOperator',isValid:true,playerPermissionLevel:PlayerPermissionLevel.Operator,sendMessage:(s:string)=>messages.push(s)};return{player,messages}; }
test('CONFIRMED: Back to Teller button closes flow without reopening teller',async()=>{
 const {player}=fixture();let actions=0;let label='';
 ActionFormData.prototype.show=async function(){actions++;return{selection:0,canceled:false};};
 MessageFormData.prototype.show=async function(){label=(this as any).btn1;return{selection:0,canceled:false};};
 await openTellerMenu(player,{account:()=>player.id,engine:{getBalance:()=>({ok:true,value:{coins:10}})},bank:{isMaintenance:()=>true,canMutate:()=>false}} as any);
 assert.equal(label,'Back to Teller');assert.equal(actions,1);
});
test('CONFIRMED: failed balance lookup is presented as zero coins',async()=>{
 const {player}=fixture();let body='';ActionFormData.prototype.show=async function(){body=(this as any).bodyText;return{canceled:true};};
 await openTellerMenu(player,{account:()=>player.id,engine:{getBalance:()=>({ok:false,error:{message:'Ledger unavailable'}})},bank:{isMaintenance:()=>true,canMutate:()=>false}} as any);
 assert.match(body,/Account Balance:.*0 coins/);assert.doesNotMatch(body,/Ledger unavailable/);
});
test('CONFIRMED: !admin is swallowed without opening admin or feedback',()=>{
 const {player,messages}=fixture();let actions=0;ActionFormData.prototype.show=async function(){actions++;return{canceled:true};};
 (world.beforeEvents.chatSend as any).listeners=[];initializeChatAndBroadcasts({} as any);
 const ev={sender:player,message:'!admin',cancel:false};for(const cb of(world.beforeEvents.chatSend as any).listeners)cb(ev);
 assert.equal(ev.cancel,true);assert.equal(actions,0);assert.equal(messages.length,0);
});
test('CONFIRMED: REJECT demands untouched-escrow attestation although write-off is requested',async()=>{
 const {player,messages}=fixture();let reviews=0;
 ModalFormData.prototype.show=async()=>({canceled:false,formValues:[2,'Confirmed lost escrow after external investigation',false,false,true]});
 const record={recoveryId:'r',status:'BLOCKED',opId:'o',count:1,escrowSlotKey:'',ownerAccountId:'a',reason:'Missing stack',itemPreview:{typeId:'minecraft:diamond'}};
 await reviewBlockedRecovery(player,{bank:{isMaintenance:()=>true,getEscrowContainer:()=>({size:27})},engine:{getDiagnostics:()=>({invariantHolds:true}),isFrozen:()=>false,getFencedOpIds:()=>[],getLedger:()=>({corrupted:false,recoveries:new Map([['r',record]])}),reviewRecoveryIncident:()=>{reviews++;return{ok:true}}}},'r');
 assert.equal(reviews,0);assert(messages.some(s=>s.includes('untouched escrow verification required')));
});
