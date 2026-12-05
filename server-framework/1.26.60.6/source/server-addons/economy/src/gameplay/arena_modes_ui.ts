import {menuLabels} from './ui/menu_labels.js';
import {showConfirm} from './ui/menu.js';
import type {Player} from '@minecraft/server';
import {showMenu} from './ui/menu.js';
import {SessionManager} from './validation.js';
export type PracticeFormat='1v1'|'2v2'|'ffa';
export interface ArenaModesOptions {
  valid():boolean;
  practiceAvailable():boolean;
  ranked():Promise<void>;
  joinPractice(format:PracticeFormat):void|Promise<void>;
  leavePractice():void|Promise<void>;
}
/** A mode choice and explicit death disclosure precede every free admission.
 * Exact session tokens prevent delayed confirmations from enrolling players. */
export async function openArenaModes(player:Player,options:ArenaModesOptions):Promise<void>{
  if(!player.isValid||!SessionManager.acquire(player,'arena_modes'))return;
  const token=SessionManager.token(player),current=()=>player.isValid&&SessionManager.isCurrent(player,token)&&options.valid();
  let ranked=false;
  try{
    const available=options.practiceAvailable();
    const choice=await showMenu(player,{area:'Colosseum',exit:'close',body:[
      'One shared arena. Bring your own gear. Normal wear and consumable use apply.',
      'Ranked: coin stakes and Glory Elo. Casual and FFA: no stakes, fee or Elo.',
      available?'All modes use real deaths, owner-only graves and preserved arena XP.':'Casual and FFA are awaiting native qualification. Ranked readiness is checked separately.'
    ],buttons:[{id:'ranked',label:menuLabels.ranked},{id:'1v1',label:menuLabels.casualSolo},{id:'2v2',label:menuLabels.casualPairs},
      {id:'ffa',label:menuLabels.ffa,detail:'2–8 fighters · 30-second join window'},{id:'leave',label:menuLabels.leavePractice}]});
    if(!current()||choice.kind!=='selected')return;
    if(choice.id==='ranked'){ranked=true;return;}
    if(choice.id==='leave'){await options.leavePractice();return;}
    if(choice.id!=='1v1'&&choice.id!=='2v2'&&choice.id!=='ffa')return;
    if(!options.practiceAvailable()){player.sendMessage('§e[Practice] Casual and FFA need native qualification before admission.');return;}
    const format:PracticeFormat=choice.id;
    const confirmed = await showConfirm(player, {
      area: format==='ffa'?'Join FFA Practice?':`Join casual ${format}?`, screen: '',
      lines: ['Real deaths. Gold hearts, armor and Totems work normally. Your remaining items stay in your owner-only grave; arena XP is preserved. Respawn just outside the schematic entryway, then your previous personal spawn is restored.\n\n'+
      'No stakes, fee or Elo. Spectators may throw any potion. Their direct attacks and arrows stay blocked. Wilderness powers and awards are disabled.\n\n'+
      (format==='ffa'?'Confirm at the arena entrance. The first two entrants start a 30-second join window, then the roster locks. One survivor ends the round; five minutes gives no winner.\n\n':'Wait for a matching group, then accept at the entrance checkpoint.\n\n')+
      'Leave practice or !leavepractice exits safely and restores your entry health and food. Wear and consumed items stay used. You cannot rejoin that round. Actual deaths use normal respawn health and food.'],
      confirmLabel: format==='ffa'?'Join Practice':'Join casual queue'
    });
    if(current()&&confirmed === 'confirmed'&&options.practiceAvailable()){
      // Native admission can wait for the group/countdown. Release this form
      // before it waits so Leave Practice remains immediately available.
      SessionManager.release(player);await options.joinPractice(format);
    }
  }catch(error){if(player.isValid)player.sendMessage(`§c[Colosseum] ${error instanceof Error?error.message:String(error)}`);}
  finally{
    if(SessionManager.isCurrent(player,token))SessionManager.release(player);
    if(ranked&&player.isValid&&options.valid())await options.ranked();
  }
}
