import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ActionFormData, FormCancelationReason, MessageFormData, ModalFormData } from '@minecraft/server-ui';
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

test('transfer UI shows readable names, icon, offline note, Back, whole-coin prompt and Send N coins review',async()=>{
  const accounts=new Map<string,any>([
    ['alice',{accountId:'alice',displayName:'Alice',coins:100,revision:2,bankCardActivated:true}],
    ['bob',{accountId:'bob',displayName:'§aBob',coins:0,revision:3}],
    ['dup1',{accountId:'dup1',displayName:'Twin',coins:0,revision:1}],
    ['dup2',{accountId:'dup2',displayName:'§eTwin',coins:0,revision:1}],
  ]);
  const calls:any[]=[];
  const card={typeId:'economy:bank_card',getDynamicProperty:(k:string)=>k===BANK_CARD_OWNER_PROPERTY?'alice':undefined};
  const player:any={id:'transfer-ui-2',name:'Alice',isValid:true,sendMessage:()=>{},
    getComponent:(n:string)=>n==='minecraft:inventory'?{container:{size:1,getItem:()=>card}}:undefined};
  const platform:any={account:()=>'alice',bank:{canUseTeller:()=>true,cardAllowed:()=>true},engine:{
    getConfig:()=>({storageBackend:'cow'}),getAccount:(id:string)=>accounts.get(id),getLedger:()=>({accounts}),
    transferCoins:(...args:any[])=>{calls.push(args);return {ok:true,value:{opId:'op2',amountCoins:25,senderAvailableCoins:75}};}}};
  const origA=ActionFormData.prototype.show,origM=ModalFormData.prototype.show,origC=MessageFormData.prototype.show;
  try{
    ActionFormData.prototype.show=async function(){
      const form=this as any;
      assert.equal(form.titleText,'Bank · Transfer coins');
      assert.match(form.bodyText,/Offline players can receive coins/);
      assert.deepEqual(form.buttons.map((b:any)=>b.text),['Bob','Back']);
      assert.equal(form.buttons[0].icon,'textures/items/name_tag');
      assert.equal(form.buttons[1].icon,'textures/ui/arrow_left');
      return {canceled:false,selection:0} as any;
    };
    ModalFormData.prototype.show=async function(){
      const form=this as any;
      assert.equal(form.titleText,'Send to Bob');
      assert.equal(form.controls[0].type,'textField');
      assert.match(form.controls[0].label,/whole coins/i);
      assert.match(form.controls[0].label,/Available: 100 coins/);
      return {canceled:false,formValues:['25']} as any;
    };
    MessageFormData.prototype.show=async function(){
      const form=this as any;
      assert.equal(form.titleText,'Bank · Confirm transfer');
      assert.match(form.bodyText,/Recipient:.*Bob/);
      assert.match(form.bodyText,/Transfer amount:.*25 coins/);
      assert.match(form.bodyText,/Transfer fee: 0 coins/);
      assert.match(form.bodyText,/Balance after transfer:.*75 coins/);
      assert.equal(form.btn1,'Send 25 coins');
      assert.equal(form.btn2,'Cancel');
      return {canceled:false,selection:0} as any;
    };
    await handleTransferFlow(player,platform,'teller');
    assert.equal(calls.length,1);
  }finally{ActionFormData.prototype.show=origA;ModalFormData.prototype.show=origM;MessageFormData.prototype.show=origC;}
});

test('transfer recipient list paginates cleanly in alphabetical order and supports Back',async()=>{
  const accounts=new Map<string,any>([['alice',{accountId:'alice',displayName:'Alice',coins:100,revision:1,bankCardActivated:true}]]);
  for(const name of ['Zed','Amy','Dan','Eli','Fay','Gus','Hal','Ivy','Jan','Ken']){
    accounts.set('id_'+name.toLowerCase(),{accountId:'id_'+name.toLowerCase(),displayName:name,coins:0,revision:1});
  }
  const calls:any[]=[];
  const card={typeId:'economy:bank_card',getDynamicProperty:(k:string)=>k===BANK_CARD_OWNER_PROPERTY?'alice':undefined};
  const player:any={id:'transfer-ui-3',name:'Alice',isValid:true,sendMessage:()=>{},
    getComponent:(n:string)=>n==='minecraft:inventory'?{container:{size:1,getItem:()=>card}}:undefined};
  const platform:any={account:()=>'alice',bank:{canUseTeller:()=>true,cardAllowed:()=>true},engine:{
    getConfig:()=>({storageBackend:'cow'}),getAccount:(id:string)=>accounts.get(id),getLedger:()=>({accounts}),
    transferCoins:(...args:any[])=>{calls.push(args);return {ok:true,value:{opId:'op3',amountCoins:10,senderAvailableCoins:90}};}}};
  const origA=ActionFormData.prototype.show;
  const pagesSeen:string[][]=[];
  try{
    let step=0;
    ActionFormData.prototype.show=async function(){
      const form=this as any;
      pagesSeen.push(form.buttons.map((b:any)=>b.text));
      if(step===0){step++;return {canceled:false,selection:8} as any;} // Next page
      return {canceled:false,selection:3} as any; // Back on page 2 (Zed, Previous page, Back -> index 3? Wait: 2 items + prev + back = index 3)
    };
    await handleTransferFlow(player,platform,'teller');
    assert.deepEqual(pagesSeen[0],['Amy','Dan','Eli','Fay','Gus','Hal','Ivy','Jan','Next page','Back']);
    assert.deepEqual(pagesSeen[1],['Ken','Zed','Previous page','Back']);
    assert.equal(calls.length,0);
  }finally{ActionFormData.prototype.show=origA;}
});

test('balance revision change during amount entry aborts before confirmation',async()=>{
  const accounts=new Map<string,any>([
    ['alice',{accountId:'alice',displayName:'Alice',coins:100,revision:2,bankCardActivated:true}],
    ['bob',{accountId:'bob',displayName:'Bob',coins:0,revision:3}],
  ]);
  let confirmedShown=false;
  const messages:string[]=[];
  const card={typeId:'economy:bank_card',getDynamicProperty:(k:string)=>k===BANK_CARD_OWNER_PROPERTY?'alice':undefined};
  const player:any={id:'transfer-ui-4',name:'Alice',isValid:true,sendMessage:(m:string)=>messages.push(m),
    getComponent:(n:string)=>n==='minecraft:inventory'?{container:{size:1,getItem:()=>card}}:undefined};
  const platform:any={account:()=>'alice',bank:{canUseTeller:()=>true,cardAllowed:()=>true},engine:{
    getConfig:()=>({storageBackend:'cow'}),getAccount:(id:string)=>accounts.get(id),getLedger:()=>({accounts}),
    transferCoins:()=>{throw new Error('must not execute');}}};
  const origA=ActionFormData.prototype.show,origM=ModalFormData.prototype.show,origC=MessageFormData.prototype.show;
  try{
    ActionFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
    ModalFormData.prototype.show=async()=>{accounts.get('alice').revision=3;return {canceled:false,formValues:['25']} as any;};
    MessageFormData.prototype.show=async()=>{confirmedShown=true;return {canceled:false,selection:0} as any;};
    await handleTransferFlow(player,platform,'teller');
    assert.equal(confirmedShown,false);
    assert.ok(messages.some(m=>m.includes('Balances changed')));
  }finally{ActionFormData.prototype.show=origA;ModalFormData.prototype.show=origM;MessageFormData.prototype.show=origC;}
});

test('amount modal cancel restores prior recipient page; explicit Back returns true and native close returns false',async()=>{
  const accounts=new Map<string,any>([['alice',{accountId:'alice',displayName:'Alice',coins:100,revision:1,bankCardActivated:true}]]);
  for(const name of ['Zed','Amy','Dan','Eli','Fay','Gus','Hal','Ivy','Jan','Ken']){
    accounts.set('id_'+name.toLowerCase(),{accountId:'id_'+name.toLowerCase(),displayName:name,coins:0,revision:1});
  }
  let transferCalls=0;
  let allowed=true;
  const card={typeId:'economy:bank_card',getDynamicProperty:(k:string)=>k===BANK_CARD_OWNER_PROPERTY?'alice':undefined};
  const player:any={id:'transfer-ui-5',name:'Alice',isValid:true,sendMessage:()=>{},
    getComponent:(n:string)=>n==='minecraft:inventory'?{container:{size:1,getItem:()=>card}}:undefined};
  const platform:any={account:()=>'alice',bank:{canUseTeller:()=>allowed,cardAllowed:()=>allowed},engine:{
    getConfig:()=>({storageBackend:'cow'}),getAccount:(id:string)=>accounts.get(id),getLedger:()=>({accounts}),
    transferCoins:()=>{transferCalls++;throw new Error('must not execute');}}};
  const origA=ActionFormData.prototype.show,origM=ModalFormData.prototype.show;
  const pagesSeen:string[][]=[];
  try{
    let actionStep=0;
    ActionFormData.prototype.show=async function(){
      pagesSeen.push((this as any).buttons.map((b:any)=>b.text));
      if(actionStep===0){actionStep++;return {canceled:false,selection:8} as any;} // Next page
      if(actionStep===1){actionStep++;return {canceled:false,selection:0} as any;} // Pick Ken on page 2
      return {canceled:false,selection:3} as any; // Explicit Back on restored page 2
    };
    ModalFormData.prototype.show=async()=>({canceled:true,cancelationReason:FormCancelationReason.UserClosed} as any);
    assert.equal(await handleTransferFlow(player,platform,'card'),true);
    assert.deepEqual(pagesSeen,[
      ['Amy','Dan','Eli','Fay','Gus','Hal','Ivy','Jan','Next page','Back'],
      ['Ken','Zed','Previous page','Back'],
      ['Ken','Zed','Previous page','Back'],
    ]);

    // UserBusy on modal does NOT restore recipient list
    pagesSeen.length=0;
    actionStep=0;
    ActionFormData.prototype.show=async function(){
      pagesSeen.push((this as any).buttons.map((b:any)=>b.text));
      return {canceled:false,selection:0} as any;
    };
    ModalFormData.prototype.show=async()=>({canceled:true,cancelationReason:FormCancelationReason.UserBusy} as any);
    assert.equal(await handleTransferFlow(player,platform,'card'),false);
    assert.equal(pagesSeen.length,1);

    // Losing access before modal cancel does NOT restore recipient list
    pagesSeen.length=0;
    ModalFormData.prototype.show=async()=>{allowed=false;return {canceled:true,cancelationReason:FormCancelationReason.UserClosed} as any;};
    assert.equal(await handleTransferFlow(player,platform,'card'),false);
    assert.equal(pagesSeen.length,1);

    // Native X on recipient list returns false
    allowed=true;
    ActionFormData.prototype.show=async()=>({canceled:true,cancelationReason:FormCancelationReason.UserClosed} as any);
    assert.equal(await handleTransferFlow(player,platform,'teller'),false);
    assert.equal(transferCalls,0);
  }finally{ActionFormData.prototype.show=origA;ModalFormData.prototype.show=origM;}
});

test('explicit confirmation Cancel restores prior recipient list, while native X close on confirmation exits cleanly',async()=>{
  const accounts=new Map<string,any>([
    ['alice',{accountId:'alice',displayName:'Alice',coins:100,revision:2,bankCardActivated:true}],
    ['bob',{accountId:'bob',displayName:'Bob',coins:0,revision:3}],
  ]);
  let transferCalls=0;
  let allowed=true;
  const card={typeId:'economy:bank_card',getDynamicProperty:(k:string)=>k===BANK_CARD_OWNER_PROPERTY?'alice':undefined};
  const player:any={id:'transfer-ui-6',name:'Alice',isValid:true,sendMessage:()=>{},
    getComponent:(n:string)=>n==='minecraft:inventory'?{container:{size:1,getItem:()=>card}}:undefined};
  const platform:any={account:()=>'alice',bank:{canUseTeller:()=>allowed,cardAllowed:()=>allowed},engine:{
    getConfig:()=>({storageBackend:'cow'}),getAccount:(id:string)=>accounts.get(id),getLedger:()=>({accounts}),
    transferCoins:()=>{transferCalls++;throw new Error('must not execute');}}};
  const origA=ActionFormData.prototype.show,origM=ModalFormData.prototype.show,origC=MessageFormData.prototype.show;
  try{
    // 1. Explicit Cancel (selection: 1, canceled: false) -> restores recipient list -> Back returns true
    let listOpens=0;
    ActionFormData.prototype.show=async()=>{
      listOpens++;
      return {canceled:false,selection:listOpens===1?0:1} as any; // Bob then Back
    };
    ModalFormData.prototype.show=async()=>({canceled:false,formValues:['25']} as any);
    MessageFormData.prototype.show=async()=>({canceled:false,selection:1} as any);
    assert.equal(await handleTransferFlow(player,platform,'teller'),true);
    assert.equal(listOpens,2);

    // 2. Native X close on confirmation (canceled: true) -> exits immediately without restoring recipient list
    for(const nativeClose of [
      {canceled:true,cancelationReason:FormCancelationReason.UserClosed},
      {canceled:true,cancelationReason:FormCancelationReason.UserBusy},
      {canceled:true,selection:1},
    ]){
      listOpens=0;
      ActionFormData.prototype.show=async()=>{listOpens++;return {canceled:false,selection:0} as any;};
      MessageFormData.prototype.show=async()=>nativeClose as any;
      assert.equal(await handleTransferFlow(player,platform,'card'),false);
      assert.equal(listOpens,1,'native close on confirmation must not restore recipient list');
    }

    // 3. Explicit Cancel after losing access -> exits cleanly without restoring recipient list
    listOpens=0;
    ActionFormData.prototype.show=async()=>{listOpens++;return {canceled:false,selection:0} as any;};
    MessageFormData.prototype.show=async()=>{allowed=false;return {canceled:false,selection:1} as any;};
    assert.equal(await handleTransferFlow(player,platform,'card'),false);
    assert.equal(listOpens,1);
    assert.equal(transferCalls,0);
  }finally{ActionFormData.prototype.show=origA;ModalFormData.prototype.show=origM;MessageFormData.prototype.show=origC;}
});
