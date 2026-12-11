import {gameplayPlayers} from '../runtime/map_surveyor_identity.js';
import {world,system,type Player} from '@minecraft/server';
import type {BankState} from '../runtime/bank.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import type {EconomyPlatform} from './types.js';
import {showScreenNotice} from '../runtime/hud_notice.js';

type Position={x:number;y:number;z:number};
interface EntrySample {key:string;position:Position;nextWelcome:number;nextExitWelcome:number;nextChime:number;}
export const CIVIC_ENTRY_SOUND={id:'note.bell',pitch:1.15,volume:.45};
export const CIVIC_EXIT_SOUND={id:'note.bell',pitch:.8,volume:.45};
/** Detect inward front-door crossings, rather than entering the claim's large box. */
export class BankEntryTracker {
 private readonly samples=new Map<string,EntrySample>();
 observe(id:string,dimension:string,p:Position,bank:BankState|undefined,now:number): {direction:'entry'|'exit';welcome:boolean}|undefined {
  if(!bank || dimension!==bank.dimension){this.samples.delete(id);return undefined;}
  const key=`${dimension}:${bank.origin.x},${bank.origin.y},${bank.origin.z}`;
  const last=this.samples.get(id),position={...p};
  const nextWelcome=last?.key===key?last.nextWelcome:0;
  const nextChime=last?.key===key?last.nextChime:0;
  const nextExitWelcome=last?.key===key?last.nextExitWelcome:0;
  this.samples.set(id,{key,position,nextWelcome,nextExitWelcome,nextChime});
  if(!last||last.key!==key)return undefined; // Logins/reloads and first observations do not welcome.
  const local=(q:Position)=>({x:q.x-bank.origin.x,y:q.y-bank.origin.y,z:q.z-bank.origin.z});
  const a=local(last.position),b=local(p);
  const door=(x:number)=>(x>=15&&x<17)||(x>=18&&x<20);
  if(!door(a.x)||!door(b.x)||Math.min(a.z,b.z)<24||Math.max(a.z,b.z)>31||
     a.y<1||a.y>4||b.y<1||b.y>4||Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>4)return undefined;
  const direction=a.z>=27.5&&b.z<27.5?'entry':a.z<27.5&&b.z>=27.5?'exit':undefined;
  if(!direction||now<nextChime)return undefined;
  const welcome=now>=(direction==='entry'?nextWelcome:nextExitWelcome);
  this.samples.set(id,{key,position,nextWelcome:welcome&&direction==='entry'?now+30000:nextWelcome,nextExitWelcome:welcome&&direction==='exit'?now+30000:nextExitWelcome,nextChime:now+1000});
  return {direction,welcome};
 }
 retain(ids:ReadonlySet<string>):void {for(const id of this.samples.keys())if(!ids.has(id))this.samples.delete(id);}
}
let installed=false;
export function installBankWelcome(platform:EconomyPlatform):void {
 if(installed)return;installed=true;
 const tracker=new BankEntryTracker();
 system.runInterval(()=>{
  try{
   const state=platform.bank.getState();
   const bank=state?.structureHash===BANK_LAYOUT.structureHash?state:undefined;
   const players=gameplayPlayers().filter(p=>p?.isValid);tracker.retain(new Set(players.map(p=>p.id)));
   for(const player of players){
    if(!player.isValid)continue;
    const crossing=tracker.observe(player.id,player.dimension.id,player.location,bank,Date.now());if(!crossing)continue;
    const sound=crossing.direction==='entry'?CIVIC_ENTRY_SOUND:CIVIC_EXIT_SOUND;
    try{player.playSound(sound.id,{pitch:sound.pitch,volume:sound.volume});}catch{/* Audio failure does not affect access or welcome. */}
    if(!crossing.welcome)continue;
    void showBankWelcome(player,crossing.direction).catch(error=>console.warn(`[BANK_WELCOME] ${String(error)}`));
   }
  }catch(error){console.warn(`[BANK_WELCOME] ${String(error)}`);}
 },5);
}
export async function showBankWelcome(player:Player,direction:'entry'|'exit'='entry'):Promise<void> {
 showScreenNotice(player,direction==='exit'?'§eLeaving Central Bank §7— thanks for visiting.§r':'§6Central Bank §f— Tellers ahead\n§fMarket left • Wealth right • Requests by counter§r',80,{priority:'direction'});
}
