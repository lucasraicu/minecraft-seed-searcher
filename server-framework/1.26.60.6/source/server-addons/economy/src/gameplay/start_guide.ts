import {system,type Player} from '@minecraft/server';
import {showMenu} from './ui/menu.js';
import {SessionManager} from './validation.js';

const seen='economy:start_guide_seen';
const routes=[
 {id:'coins',label:'Earn coins',icon:'textures/items/diamond',lines:['Take a diamond to a teller downstairs in the Central Bank. Choose Deposit diamonds to receive 10 coins.','Type !bank for the bank location.']},
 {id:'friends',label:'Play with friends',icon:'textures/items/book_normal',lines:['Type !teams to create a team or browse one to join. Ask a friend to invite you using your gamertag.']},
 {id:'town',label:'Explore town',icon:'textures/items/map_empty',lines:['Visit the bank’s Market Directory wall. Select a shop to see what players are selling.','The gazebo hosts the lottery and Crown Auction.']}
];
export async function openStartGuide(player:Player,automatic=false):Promise<void>{
 if(!player.isValid||automatic&&player.getDynamicProperty(seen)===true)return;
 if(!SessionManager.acquire(player,'start_guide')){if(!automatic)player.sendMessage('Close the current menu, then type !help.');return;}
 const token=SessionManager.token(player);
 try{
  while(player.isValid&&SessionManager.isCurrent(player,token)){
   const result=await showMenu(player,{area:'Central Town',screen:'Start here',exit:'close',
    body:[
     'To hide the Coins, Pending & Kill Streak row, use your Server Card and open HUD Settings. You can do this before bank activation.',
     'Reopen this guide with !help or open the Rules Guide with !rules.',
     'Shortcuts: !teams · !claims · !bounty · !profile · !crowns · !bank.',
    ],buttons:routes});
   if(!player.isValid||!SessionManager.isCurrent(player,token))return;
   if(result.kind==='busy'){player.sendMessage('Welcome to Central Town. Type !help for the starter guide.');return;}
   if(player.getDynamicProperty(seen)!==true)player.setDynamicProperty(seen,true);
   if(result.kind!=='selected'||result.id==='exit')return;
   const route=routes.find(row=>row.id===result.id);if(!route)return;
   const back=await showMenu(player,{area:'Start here',screen:route.label,body:route.lines,buttons:[]});
   if(back.kind!=='selected')return;
  }
 }finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
}
export function welcomeNewPlayer(player:Player):void{
 system.runTimeout(()=>{if(player.isValid)void openStartGuide(player,true).catch(error=>console.warn('[Start guide] '+String(error)));},40);
}
