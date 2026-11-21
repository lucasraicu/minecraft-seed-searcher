import {system,type Player} from '@minecraft/server';

const noticeUntil=new Map<string,number>();
const active=new Map<string,object>();

/** A bounded shared action-bar lease; newer warnings replace older directions. */
export function reserveHudNotice(id:string,ticks:number):void {
 noticeUntil.set(id,Math.max(noticeUntil.get(id)??0,system.currentTick+ticks));
 active.delete(id);
}
export function hudNoticeActive(id:string):boolean {
 const until=noticeUntil.get(id);
 if(until===undefined)return false;
 if(until<=system.currentTick){noticeUntil.delete(id);active.delete(id);return false;}
 return true;
}
export function retainHudNotices(ids:ReadonlySet<string>):void {
 for(const id of noticeUntil.keys())if(!ids.has(id)){noticeUntil.delete(id);active.delete(id);}
}
export function showScreenNotice(player:Player,text:string,ticks=80):void {
 if(!player.isValid)return;
 reserveHudNotice(player.id,ticks);
 const token={},until=system.currentTick+ticks;active.set(player.id,token);
 const refresh=()=>{
  if(active.get(player.id)!==token)return;
  if(!player.isValid||system.currentTick>=until){active.delete(player.id);return;}
  try{player.onScreenDisplay.setActionBar(text);}catch{active.delete(player.id);return;}
  system.runTimeout(refresh,20);
 };
 refresh();
}
