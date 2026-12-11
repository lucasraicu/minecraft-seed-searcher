import {system,world,PlayerPermissionLevel} from '@minecraft/server';
import {ActionFormData,ModalFormData} from '@minecraft/server-ui';

const MARKER='§r§2§a§5§r';
const KEY='town_probe:forms_enabled';
const commands=new Set(['!uipreview on','!uipreview off','!uipreview action','!uipreview stall','!uipreview modal','!uipreview ordinary']);
world.beforeEvents.chatSend.subscribe(event=>{
 const command=event.message.trim().toLowerCase();
 if(!commands.has(command))return;
 event.cancel=true;
 const player=event.sender;
 system.run(async()=>{
  if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator)return;
  if(command==='!uipreview on'||command==='!uipreview off'){
   const enabled=command.endsWith(' on');world.setDynamicProperty(KEY,enabled);
   player.sendMessage('Preview routing '+(enabled?'on':'off')+'.');return;
  }
  const marked=command!=='!uipreview ordinary'&&world.getDynamicProperty(KEY)===true;
  const prefix=marked?MARKER:'';
  if(command==='!uipreview stall'){
   await stallPreview(player,marked);return;
  }
  if(command==='!uipreview modal'){
   const res=await new ModalFormData().title(prefix+'Claim name').textField('Claim name','Northbank Lodge').show(player);
   if(player.isValid)player.sendMessage(res.canceled?'Preview closed.':'Native text field submitted.');
  }else{
   const res=await new ActionFormData().title(prefix+'Central Bank').body('Choose a counter service.').button('Deposit diamonds','textures/items/diamond').button('Close','textures/ui/cancel').show(player);
   if(player.isValid)player.sendMessage(res.canceled||res.selection!==0?'Preview closed.':'Deposit selected in preview.');
  }
 });
});

const offers=[
 ['Iron ingots','16 for 8 coins','iron_ingot'],['Golden apples','2 for 12 coins','apple_golden'],
 ['Diamond boots','1 for 35 coins','diamond_boots'],['Fishing rod','1 for 6 coins','fishing_rod_uncast'],
 ['Ender pearls','4 for 14 coins','ender_pearl'],['Mining pack','1 pack for 25 coins','iron_pickaxe'],
 ['Diamonds','1 for 9 coins','diamond'],
];
async function stallPreview(player,marked){
 let page=0;
 for(let step=0;step<60&&player.isValid;step++){
  const form=new ActionFormData().title((marked?'§r§2§6§a§r':'')+'Rowan’s stall')
    .body('Seller\nRowan\n\nEach price buys the quantity shown.\n\nPage '+(page+1)+' of 2');
  const rows=offers.slice(page*6,page*6+6);
  for(let i=0;i<6;i++){
   const row=rows[i];
   if(row)form.button(row[0]+'\n'+row[1],'textures/items/'+row[2]);else form.button('');
  }
  form.button('Back','textures/ui/cancel').button(page?'Previous page':'').button(page?'':'Next page');
  const res=await form.show(player);
  if(res.canceled||res.selection===6)return;
  if(res.selection===7&&page){page--;continue;}
  if(res.selection===8&&!page){page++;continue;}
  const row=rows[res.selection];
  if(row)await new ActionFormData().title(row[0]).body(row[1]).button('Back').show(player);
 }
}
