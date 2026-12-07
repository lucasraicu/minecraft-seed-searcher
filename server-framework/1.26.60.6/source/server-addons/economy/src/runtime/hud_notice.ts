import {system,type Player} from '@minecraft/server';

/**
 * Shared action-bar arbitration (STYLE.md § Notices).
 *
 * The action bar shows one message. Every pack that writes it announces a lease on
 * the `economy:hud_notice` script event, and every pack keeps the same lease table, so
 * a writer can tell whether a more important message currently owns the bar.
 *
 * Priorities, highest first:
 *   critical  — act now: arena countdown, border damage, combat denial
 *   event     — something just happened: protection denial, grave created, sale (default)
 *   direction — standing guidance: grave-key directions, "entering the bank"
 *   (routine) — the wealth HUD; writes only when no lease is active
 *
 * Rules: a writer may take the bar if no lease is active or its priority is at least
 * the active one (newest wins at equal priority). This applies within one pack too, so
 * Economy's own directions can't replace its arena countdown. A writer may clear the
 * bar only while it still owns the lease. Protocol messages without a
 * priority are treated as `event`, so packs that predate this keep working.
 */
export type HudPriority='direction'|'event'|'critical';
export const HUD_PRIORITY_RANK:Readonly<Record<HudPriority,number>>={direction:1,event:2,critical:3};
export const ECONOMY_HUD_SOURCE='economy';
export const MAX_NOTICE_TICKS=100;

interface Lease{until:number;priority:HudPriority;source:string;token?:object}
const leases=new Map<string,Lease>();

function current(id:string):Lease|undefined{
 const lease=leases.get(id);
 if(!lease)return undefined;
 if(lease.until<=system.currentTick){leases.delete(id);return undefined;}
 return lease;
}

/** Whether a writer at `priority` may take the bar right now. */
export function canTakeHud(id:string,priority:HudPriority):boolean{
 const lease=current(id);
 return !lease||HUD_PRIORITY_RANK[priority]>=HUD_PRIORITY_RANK[lease.priority];
}

/**
 * Record a lease another pack has announced: it has already written the bar, so the
 * latest report wins. Exception: an active local notice of higher priority keeps its
 * lease, and its next refresh (≤ 1 s) puts its text back.
 */
export function reserveHudNotice(id:string,ticks:number,opts:{priority?:HudPriority;source?:string}={}):void{
 const priority=opts.priority??'event',source=opts.source??'unknown',lease=current(id);
 if(lease?.token&&HUD_PRIORITY_RANK[lease.priority]>HUD_PRIORITY_RANK[priority])return;
 leases.set(id,{until:system.currentTick+ticks,priority,source});
}

/** Drop a lease only if `source` (and optional `token`) still owns it. Returns whether it did. */
export function releaseHudNotice(id:string,source:string,token?:object):boolean{
 const lease=current(id);
 if(!lease||lease.source!==source)return false;
 if(token!==undefined&&lease.token!==token)return false;
 leases.delete(id);return true;
}

export function releasePlayerHud(id: string): void { leases.delete(id); }

export function hudNoticeActive(id:string):boolean{return current(id)!==undefined;}
export function hudNoticeOwner(id:string):{priority:HudPriority;source:string}|undefined{
 const lease=current(id);return lease&&{priority:lease.priority,source:lease.source};
}
export function retainHudNotices(ids:ReadonlySet<string>):void{
 for(const id of leases.keys())if(!ids.has(id))leases.delete(id);
}

function announce(message:object):void{
 try{if(typeof system.sendScriptEvent==='function')system.sendScriptEvent('economy:hud_notice',JSON.stringify(message));}
 catch{/* Other packs fall back to their own timing without the announcement. */}
}

/**
 * Show an Economy action-bar notice for `ticks`, refreshed every second so it stays
 * visible. Returns false, without writing, when a higher-priority notice owns the bar.
 */
export function showScreenNotice(player:Player,text:string,ticks=80,opts:{priority?:HudPriority}={}):boolean{
 if(!player.isValid)return false;
 const priority=opts.priority??'event';
 if(!canTakeHud(player.id,priority))return false;
 const token={},until=system.currentTick+ticks;
 leases.set(player.id,{until,priority,source:ECONOMY_HUD_SOURCE,token});
 announce({player:player.id,ticks:Math.min(ticks,MAX_NOTICE_TICKS),priority,source:ECONOMY_HUD_SOURCE});
 const refresh=()=>{
  const lease=leases.get(player.id);
  if(lease?.token!==token)return;
  if(!player.isValid||system.currentTick>=until){leases.delete(player.id);return;}
  try{player.onScreenDisplay.setActionBar(text);}catch{leases.delete(player.id);return;}
  system.runTimeout(refresh,20);
 };
 refresh();
 return true;
}

export type HudNoticeMessage=
 |{kind:'reserve';player:string;ticks:number;priority:HudPriority;source:string}
 |{kind:'release';player:string;source:string};

/** Parse an `economy:hud_notice` payload; undefined for anything malformed. */
export function parseHudNoticeMessage(message:string):HudNoticeMessage|undefined{
 if(message.length>512)return undefined;
 let data:any;
 try{data=JSON.parse(message);}catch{return undefined;}
 if(!data||typeof data!=='object'||typeof data.player!=='string'||!data.player)return undefined;
 const source=data.source===undefined?'unknown':data.source;
 if(typeof source!=='string'||!/^[a-z0-9_.:-]{1,32}$/.test(source))return undefined;
 if(data.release===true)return source==='unknown'?undefined:{kind:'release',player:data.player,source};
 const priority=data.priority===undefined?'event':data.priority;
 if(!Object.prototype.hasOwnProperty.call(HUD_PRIORITY_RANK,priority))return undefined;
 if(typeof data.ticks!=='number'||!Number.isInteger(data.ticks)||data.ticks<1||data.ticks>MAX_NOTICE_TICKS)return undefined;
 return {kind:'reserve',player:data.player,ticks:data.ticks,priority,source};
}

/** Apply an announcement from another pack. Economy ignores its own echoes. */
export function applyHudNoticeMessage(message:HudNoticeMessage):void{
 if(message.source===ECONOMY_HUD_SOURCE)return;
 if(message.kind==='release')releaseHudNotice(message.player,message.source);
 else reserveHudNotice(message.player,message.ticks,{priority:message.priority,source:message.source});
}

/**
 * One action-bar write for messages that update themselves every second (trackers,
 * compasses) or flash once (combat denial). Same rules as showScreenNotice, but no
 * refresh loop: the caller writes again on its own schedule.
 */
export function writeHudOnce(player:{id?:string;isValid?:boolean;onScreenDisplay?:{setActionBar(text:string):void}},text:string,opts:{priority?:HudPriority;ticks?:number;token?:object}={}):boolean{
 if(!player||player.isValid===false||!player.onScreenDisplay)return false;
 const priority=opts.priority??'event',ticks=Math.max(1,Math.min(opts.ticks??40,MAX_NOTICE_TICKS));
 if(typeof player.id==='string'){
  if(!canTakeHud(player.id,priority))return false;
  leases.set(player.id,{until:system.currentTick+ticks,priority,source:ECONOMY_HUD_SOURCE,...(opts.token?{token:opts.token}:{})});
  announce({player:player.id,ticks,priority,source:ECONOMY_HUD_SOURCE});
 }
 try{player.onScreenDisplay.setActionBar(text);return true;}catch{if(typeof player.id==='string'&&(!opts.token||leases.get(player.id)?.token===opts.token))leases.delete(player.id);return false;}
}
