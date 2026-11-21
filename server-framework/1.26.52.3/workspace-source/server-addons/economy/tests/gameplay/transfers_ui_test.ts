import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ActionFormData,MessageFormData,ModalFormData } from '@minecraft/server-ui';
import { handleTransferFlow } from '../../src/gameplay/transfers_ui.js';
import { BANK_CARD_OWNER_PROPERTY } from '../../src/gameplay/bank_access.js';

async function fixture(change?: (f: any) => void) {
  const accounts=new Map<string,any>([['alice',{accountId:'alice',displayName:'Alice',coins:100,revision:2,bankCardActivated:true}],
    ['bob',{accountId:'bob',displayName:'Bob',coins:0,revision:3}]]);
  const messages:string[]=[];const calls:any[]=[];
  let atBank=true,identity='alice';
  const card={typeId:'economy:bank_card',getDynamicProperty:(key:string)=>key===BANK_CARD_OWNER_PROPERTY?identity:undefined};
  const player:any={id:'transfer-ui',name:'Alice',isValid:true,sendMessage:(m:string)=>messages.push(m),
    getComponent:(name:string)=>name==='minecraft:inventory'?{container:{size:1,getItem:()=>card}}:undefined};
  const platform:any={account:()=>identity,bank:{canUseTeller:()=>atBank,cardAllowed:()=>atBank},engine:{
    getConfig:()=>({storageBackend:'cow'}),getAccount:(id:string)=>accounts.get(id),getLedger:()=>({accounts}),
    transferCoins:(...args:any[])=>{calls.push(args);return {ok:true,value:{opId:'transfer-ui-op',amountCoins:25,senderAvailableCoins:75}};}}};
  const f:any={accounts,messages,calls,player,platform,setAtBank:(v:boolean)=>{atBank=v;},setIdentity:(v:string)=>{identity=v;}};
  const original=[ActionFormData.prototype.show,ModalFormData.prototype.show,MessageFormData.prototype.show];
  ActionFormData.prototype.show=async function(){
    assert.ok((this as any).buttons.some((b:any)=>b.text==='Bob'));
    assert.ok((this as any).buttons.every((b:any)=>!b.text.includes('bob')));
    return {canceled:false,selection:0} as any;
  };
  ModalFormData.prototype.show=async()=>({canceled:false,formValues:['25']} as any);
  MessageFormData.prototype.show=async()=>{change?.(f);return {canceled:false,selection:0} as any;};
  try{await handleTransferFlow(player,platform,'teller');return f;}
  finally{ActionFormData.prototype.show=original[0] as any;ModalFormData.prototype.show=original[1] as any;MessageFormData.prototype.show=original[2] as any;}
}
test('transfer chooser sends authenticated IDs, exact amount, nonce and both captured revisions',async()=>{
  const f=await fixture();assert.deepEqual(f.calls,[['alice','bob',25,'1',{sender:2,recipient:3}]]);
  assert.ok(f.messages.some((m:string)=>m.includes('Sent 25 coins to Bob')));
});
test('walking away during confirmation prevents the payment call',async()=>{
  const f=await fixture(f=>f.setAtBank(false));assert.equal(f.calls.length,0);
});
test('identity change during confirmation cannot send from the prior account',async()=>{
  const f=await fixture(f=>f.setIdentity('bob'));assert.equal(f.calls.length,0);
});
test('recipient rename during confirmation rejects the stale displayed identity',async()=>{
  const f=await fixture(f=>{f.accounts.get('bob').displayName='SomeoneElse';});assert.equal(f.calls.length,0);
});
