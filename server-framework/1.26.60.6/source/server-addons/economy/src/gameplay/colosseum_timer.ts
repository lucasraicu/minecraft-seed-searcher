/**
 * Colosseum match clock for display only. The engine still ends an ACTIVE match at
 * MAX_MATCH_DURATION_MS as a draw with stakes refunded; nothing here changes that rule.
 * Fighters see "Colosseum · m:ss left" in the action bar at `direction` priority, so any
 * event or critical notice (arena countdown, combat denial, other packs) wins the bar.
 */
import {MAX_MATCH_DURATION_MS,type ColosseumMatch} from '../core/colosseum_engine.js';
import {ECONOMY_HUD_SOURCE,releaseHudNotice,writeHudOnce,type HudPriority} from '../runtime/hud_notice.js';

export const MATCH_TIMER_PRIORITY='direction' as const;
/** Lease length: a little over the 1-second refresh so the bar never flickers between writes. */
export const MATCH_TIMER_TICKS=30;
export const CANCEL_NOTICE_TICKS=80;

/** Milliseconds left before the timeout draw, or undefined when the match is not fighting. */
export function matchTimeLeftMs(match:Pick<ColosseumMatch,'state'|'combatStartedAt'|'stagingStartedAt'|'createdAt'>,now:number):number|undefined{
  if(match.state!=='ACTIVE')return undefined;
  const start=match.combatStartedAt??match.stagingStartedAt??match.createdAt;
  return Math.max(0,MAX_MATCH_DURATION_MS-(now-start));
}
/** "2:41" — whole seconds, rounded up so 0:00 shows only at the timeout itself. */
export function formatClock(ms:number):string{
  const seconds=Math.max(0,Math.ceil(ms/1000));
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
}
export function matchTimerText(ms:number):string{return `Colosseum · ${formatClock(ms)} left`;}

export interface ArenaClockSnapshot{
  readonly state:ColosseumMatch['state'];
  readonly timeLeftMs?:number;
  readonly countdownMs?:number;
  readonly checkpoint?:{readonly x:number;readonly y:number;readonly z:number};
}

/** The live (runtime) match by id; combat_integration registers it so menus avoid an import cycle. */
let clockSource:((matchId:string)=>Pick<ColosseumMatch,'state'|'combatStartedAt'|'stagingStartedAt'|'createdAt'>|undefined)|undefined;
let arenaClockSource:((matchId:string,now:number)=>ArenaClockSnapshot|undefined)|undefined;
export function setMatchClockSource(source:typeof clockSource):void{clockSource=source;}
export function setArenaClockSource(source:typeof arenaClockSource):void{arenaClockSource=source;}
export function liveMatchTimeLeftMs(matchId:string,now:number):number|undefined{
  try{const match=clockSource?.(matchId);return match?matchTimeLeftMs(match,now):undefined;}catch{return undefined;}
}
export function liveArenaClockSnapshot(matchId:string,now:number):ArenaClockSnapshot|undefined{
  try{
    const snap=arenaClockSource?.(matchId,now);
    if(snap)return snap;
    const match=clockSource?.(matchId);
    if(!match)return undefined;
    const left=matchTimeLeftMs(match,now);
    return {state:match.state,...(left!==undefined?{timeLeftMs:left}:{})};
  }catch{return undefined;}
}

export interface HudPlayer{id:string;isValid?:boolean;onScreenDisplay?:{setActionBar(text:string):void}}
export interface ColosseumHudEntry{player:HudPlayer;text:string;priority?:HudPriority;ticks?:number;}
/**
 * Keeps one arbitrated Colosseum HUD line per participant (lobby clock, entrance
 * checkpoint wait, protected countdown, or active fight clock) via the single
 * Economy HUD lease writer. Higher-priority notices (events, critical alerts,
 * other packs) always win the bar, and cleanup clears only displays still owned
 * by this HUD instance.
 */
export class MatchTimerHud{
  private readonly shown=new Map<string,HudPlayer>();
  private readonly token={};
  update(fighters:readonly {player:HudPlayer;match:Pick<ColosseumMatch,'state'|'combatStartedAt'|'stagingStartedAt'|'createdAt'>}[],now:number):void{
    const entries:ColosseumHudEntry[]=[];
    for(const {player,match} of fighters){
      const left=matchTimeLeftMs(match,now);
      if(left===undefined)continue;
      entries.push({player,text:matchTimerText(left)});
    }
    this.sync(entries);
  }
  /** True while any player still shows this timer, so a later sync([]) would release it. */
  isShowing():boolean{return this.shown.size>0;}
  sync(entries:readonly ColosseumHudEntry[]):void{
    const seen=new Set<string>();
    for(const {player,text,priority=MATCH_TIMER_PRIORITY,ticks=MATCH_TIMER_TICKS} of entries){
      if(!player||player.isValid===false)continue;
      seen.add(player.id);this.shown.set(player.id,player);
      writeHudOnce(player,text,{priority,ticks,token:this.token});
    }
    for(const [id,player] of this.shown)if(!seen.has(id)){this.shown.delete(id);this.clear(player);}
  }
  /** Publish a brief cancellation notice (`event` priority) without later clearing it. */
  notifyCancelled(players:readonly HudPlayer[],reason?:string):void{
    const clean=reason?reason.replace(/^Error:\s*/,'').trim():'';
    const short=clean.length>48?`${clean.slice(0,47)}…`:clean;
    const text=short?`Colosseum · Cancelled: ${short}`:'Colosseum · Match cancelled';
    const cancelToken={};
    for(const player of players){
      if(!player||player.isValid===false)continue;
      this.shown.delete(player.id);
      writeHudOnce(player,text,{priority:'event',ticks:CANCEL_NOTICE_TICKS,token:cancelToken});
    }
  }
  /** Clear one player's Colosseum HUD line only if this instance still owns the bar. */
  clear(player:HudPlayer):void{
    if(!releaseHudNotice(player.id,ECONOMY_HUD_SOURCE,this.token))return;
    try{if(player.isValid!==false)player.onScreenDisplay?.setActionBar('');}catch{/* Player left. */}
  }
  reset():void{
    for(const [,player] of this.shown)this.clear(player);
    this.shown.clear();
  }
  get active():number{return this.shown.size;}
}
