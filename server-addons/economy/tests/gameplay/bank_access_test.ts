import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANK_CARD_OWNER_PROPERTY, bindUnboundBankCards, hasAccountBankCard, requireBankAccess } from '../../src/gameplay/bank_access.js';

function fixture(activated=true) {
  const messages:string[]=[];
  const slots=new Map<number,any>();let offhand:any;
  const player:any={isValid:true,sendMessage:(text:string)=>messages.push(text),getComponent:(type:string)=>
    type==='minecraft:inventory'?{container:{size:36,getItem:(i:number)=>slots.get(i),setItem:(i:number,v:any)=>slots.set(i,v)}}:
    type==='minecraft:equippable'?{getEquipment:()=>offhand,setEquipment:(_slot:unknown,v:any)=>{offhand=v;}}:undefined};
  const platform:any={account:()=> 'alice',engine:{getConfig:()=>({storageBackend:'cow'}),getAccount:()=>({bankCardActivated:activated})}};
  function card(owner?:string){const props=new Map<string,unknown>();if(owner)props.set(BANK_CARD_OWNER_PROPERTY,owner);
    return {typeId:'economy:bank_card',getDynamicProperty:(key:string)=>props.get(key),setDynamicProperty:(key:string,value:unknown)=>props.set(key,value)};}
  return {player,platform,messages,slots,card,setOffhand:(value:any)=>{offhand=value;}};
}
test('activation is checked before card presence and missing step is explicit',()=>{
  const f=fixture(false);f.slots.set(0,f.card('alice'));
  assert.equal(requireBankAccess(f.player,f.platform),false);assert.match(f.messages[0],/activate.*free/);
});
test('a card paired to another authenticated account cannot authorize access',()=>{
  const f=fixture();f.slots.set(0,f.card('bob'));
  assert.equal(requireBankAccess(f.player,f.platform),false);assert.equal(hasAccountBankCard(f.player,'bob'),true);
  f.slots.set(35,f.card('alice'));assert.equal(requireBankAccess(f.player,f.platform),true);
});
test('paired offhand card is accepted without holding it in main hand',()=>{
  const f=fixture();f.setOffhand(f.card('alice'));assert.equal(requireBankAccess(f.player,f.platform),true);
});
test('retry pairs unbound replacement cards and never reassigns another player card',()=>{
  const f=fixture();const foreign=f.card('bob');f.slots.set(0,foreign);f.slots.set(4,f.card());
  bindUnboundBankCards(f.player,'alice');
  assert.equal(foreign.getDynamicProperty(BANK_CARD_OWNER_PROPERTY),'bob');
  assert.equal(f.slots.get(4).getDynamicProperty(BANK_CARD_OWNER_PROPERTY),'alice');
  assert.equal(requireBankAccess(f.player,f.platform),true);
  bindUnboundBankCards(f.player,'alice');assert.equal(requireBankAccess(f.player,f.platform),true);
});
test('unavailable inventory fails closed instead of trusting card text',()=>{
  const f=fixture();f.player.getComponent=()=>{throw new Error('unloaded');};
  assert.equal(requireBankAccess(f.player,f.platform),false);
});
