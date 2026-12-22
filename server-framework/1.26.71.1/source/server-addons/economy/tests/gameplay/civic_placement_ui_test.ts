import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,ActionFormData,ModalFormData,MessageFormData,MockPlayer,createMockPlatform} from './mock_minecraft.js';
import {openStructurePlacement} from '../../src/gameplay/civic_placement_ui.js';

for(const selection of [0,1,2])for(const mode of [0,1])test(`structure selector ${selection}, mode ${mode}: center/base forms, cancel without writes`,async()=>{
 const {platform}=createMockPlatform(),player=new MockPlayer('structure-ui','Operator',true);platform.bank.maintenance=true;
 const action=ActionFormData.prototype.show,modal=ModalFormData.prototype.show,get=world.getDynamicProperty;let pages=0,forms=0;
 try{
  world.getDynamicProperty=()=>undefined;
  ActionFormData.prototype.show=async function(){
   if(pages++===0){assert.deepEqual(this.buttons.slice(0,3).map(b=>b.text),['Arena','Lottery Gazebo','Nether Portal Hub']);return {selection} as any;}
   assert.match(this.buttons[0].text,/Place new/);assert.match(this.buttons[1].text,/Register existing/);return {selection:mode} as any;
  };
  ModalFormData.prototype.show=async function(){forms++;assert.equal(this.controls.length,4);assert.equal(this.controls[0].label,'Center X');assert.match(this.controls[1].label,/Ground \/ entrance Y|Base Y/);assert.equal(this.controls[2].label,'Center Z');return {canceled:true} as any;};
  await openStructurePlacement(player as any,platform);assert.equal(forms,1);assert.equal(pages,2);assert(!player.messagesSent.some(s=>s.includes('placed and registered')));
 }finally{ActionFormData.prototype.show=action;ModalFormData.prototype.show=modal;world.getDynamicProperty=get;}
});
test('cancelling placement preview preserves the world and shows the derived footprint from center/base inputs',async()=>{
 const {platform}=createMockPlatform(),player=new MockPlayer('preview-ui','Operator',true);platform.bank.maintenance=true;
 const action=ActionFormData.prototype.show,modal=ModalFormData.prototype.show,confirm=MessageFormData.prototype.show,get=world.getDynamicProperty,dim=(world as any).getDimension,players=world.getAllPlayers,set=(world as any).setDynamicProperty;
 let pages=0,writes=0;
 try{
  world.getDynamicProperty=()=>undefined;(world as any).setDynamicProperty=()=>{writes++;};world.getAllPlayers=()=>[];
  platform.bank.getState=()=>undefined;
  (world as any).getDimension=()=>({getEntities:()=>[],getTopmostBlock:({x,z}:any)=>({location:{x,y:3,z},isSolid:true}),getBlock:()=>({isAir:true})});
  ActionFormData.prototype.show=async()=>({selection:pages++===0?1:0} as any);
  ModalFormData.prototype.show=async()=>({formValues:['100','4','200',1]} as any);
  MessageFormData.prototype.show=async function(){assert.match(this.bodyText!,/Center X\/Z: 100, 200/);assert.match(this.bodyText!,/Ground \/ entrance Y: 4/);assert.match(this.bodyText!,/X 85 to 115, Z 185 to 215/);return {selection:1} as any;};
  await openStructurePlacement(player as any,platform);assert.equal(writes,0);
 }finally{ActionFormData.prototype.show=action;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=confirm;world.getDynamicProperty=get;(world as any).getDimension=dim;world.getAllPlayers=players;(world as any).setDynamicProperty=set;}
});
