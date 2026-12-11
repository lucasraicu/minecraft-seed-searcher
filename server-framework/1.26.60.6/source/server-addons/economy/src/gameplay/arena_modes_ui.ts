import {menuLabels} from './ui/menu_labels.js';
import {showMenu,type MenuButton,type MenuSpec} from './ui/menu.js';
import type {Player} from '@minecraft/server';
import {SessionManager} from './validation.js';
import {formatClock} from './colosseum_timer.js';
import {
  MAX_MATCH_DURATION_MS,
  getWagerEconomics,
  isValidStakeTier,
  type ColosseumMode,
  type StakeTier,
} from '../core/colosseum_engine.js';
import {sanitizePlayerDisplayName} from './slayer_standings.js';
import {
  buildColosseumEconomicsBody,
  confirmRankedJoinWithFreshQuote,
  formatCoinsExact,
  formatViewerGloryLine,
  resolveColosseumViewer,
  showColosseumAuditedResultsMenu,
  showConfirmWithClose,
  type ColosseumAuditedResult,
  type ColosseumQuoteProvider,
  type ColosseumViewerStats,
  type ExplicitConfirmResult,
} from './combat_ui.js';

export type PracticeFormat='1v1'|'2v2'|'ffa';

/** The one open hosted lobby, as the attendant shows it. */
export interface ArenaLobbyInfo {
  generation?:number;
  kind:'RANKED'|'CASUAL'|'FFA';
  mode:PracticeFormat;
  stake:number|null;
  hostId?:string;
  hostName:string;
  /** Optional live Glory Elo of the lobby host when supplied. */
  hostElo?:number;
  joined:number;
  needed:number;
  secondsLeft:number;
  /** The viewer already joined this lobby. */
  member:boolean;
  /** True only when the viewer is the current authoritative lobby host. */
  isHost?:boolean;
  /** True only when the lobby can genuinely start right now (e.g. FFA 2..8, arena free, entrants eligible). */
  canStartNow?:boolean;
  /** Optional roster display names currently in the lobby. */
  roster?:readonly string[];
  /** Optional authoritative account IDs matching the displayed roster. */
  rosterIds?:readonly string[];
  /** Optional explicit spectate availability for this lobby. */
  canSpectate?:boolean;
}

/** A match holds the arena; nobody can host until it ends. */
export interface ArenaBusyInfo {
  label:string;
  sides:readonly (readonly string[])[];
  /** Until the 5-minute timeout draw, when the fight is running. */
  timeLeftMs?:number;
  /** Optional match kind ('RANKED' | 'CASUAL' | 'FFA'). */
  kind?:'RANKED'|'CASUAL'|'FFA';
  /** Optional phase ('QUEUED' | 'STAGING' | 'ACTIVE' | 'GG' | 'CANCELLED' | 'RECOVERY'). */
  state?:string;
  /** Optional remaining countdown ms when waiting for entrance, staging, or GG. */
  countdownMs?:number;
  /** Optional entrance checkpoint block coordinates for waiting-for-entrance guidance. */
  checkpoint?:{readonly x:number;readonly y:number;readonly z:number};
  /** Optional cancellation reason when state === 'CANCELLED'. */
  cancelReason?:string;
  /** Optional whether the viewer is a participant. */
  member?:boolean;
  /** Optional whether safe practice leave/queue cancel is allowed right now. */
  canLeave?:boolean;
  /** Optional whether spectating is available for this match. */
  canSpectate?:boolean;
}

export interface ArenaModesOptions {
  valid():boolean;
  practiceAvailable():boolean;
  ranked():Promise<unknown>;
  joinPractice(format:PracticeFormat):void|Promise<void>;
  leavePractice():void|Promise<void>;
  /** Hosted-lobby rule: the open lobby, if any. */
  lobby?():ArenaLobbyInfo|undefined;
  /** Hosted-lobby rule: the running match, if the arena is busy. */
  busy?():ArenaBusyInfo|undefined;
  /** Join the open ranked lobby at its exact format and stake. */
  joinRanked?(mode:'1v1'|'2v2',stake:number):Promise<void>;
  /** Host-only start of an eligible open lobby using its exact displayed snapshot. */
  startLobby?(lobby:ArenaLobbyInfo):void|Promise<void>;
  /** Optional live viewer stats (Glory Elo, W/L/D, balance) — omitted if unavailable. */
  viewer?:ColosseumViewerStats|(()=>ColosseumViewerStats|undefined);
  /** Optional live quote provider for ranked live-lobby joins (re-checked after confirmation). */
  quote?:ColosseumQuoteProvider;
  /** Optional check for whether safe practice/queue exit is allowed right now. */
  canLeave?():boolean;
  /** Optional spectate action (wired separately). */
  spectate?():void|Promise<void>;
  /** Optional Glory standings action (wired separately). */
  leaderboard?():void|Promise<void>;
  /** Optional audited results callback (wired separately). */
  openResults?():void|Promise<void>;
  /** Optional audited results list/getter (never faked when empty or absent). */
  auditedResults?:readonly ColosseumAuditedResult[]|(()=>readonly ColosseumAuditedResult[]|undefined);
  /** Optional top-level exit mode ('close' by default). */
  exit?:'back'|'close';
  /** Optional callback invoked when exit === 'back' and Back is pressed. */
  onBack?():void|Promise<void>;
}

export function lobbyLabel(kind:ArenaLobbyInfo['kind'],mode:PracticeFormat):string{
  return kind==='FFA'?'FFA Practice':`${kind==='RANKED'?'Ranked':'Casual'} ${mode}`;
}

const clock=(seconds:number)=>{
  const s=Math.max(0,Math.floor(seconds));
  return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
};

/** final_colosseum_lobby: only actual Start/Join/Leave/Spectate actions; no second lobby or disabled fake button. */
export function lobbySpec(
  lobby:ArenaLobbyInfo,
  opts?:{canSpectate?:boolean;canLeave?:boolean}
):MenuSpec<'start'|'join'|'leave'|'spectate'>{
  const label=lobbyLabel(lobby.kind,lobby.mode);
  const hostName=sanitizePlayerDisplayName(lobby.hostName);
  const hasHostElo=typeof lobby.hostElo==='number'&&Number.isFinite(lobby.hostElo);
  const hostDisplay=hasHostElo?`${hostName} (${Math.round(lobby.hostElo!)} Elo)`:hostName;
  const isRankedEcon=lobby.kind==='RANKED'&&lobby.stake!==null&&lobby.mode!=='ffa'&&isValidStakeTier(lobby.stake);
  const econ=isRankedEcon?getWagerEconomics(lobby.mode as '1v1'|'2v2',lobby.stake as StakeTier):undefined;
  const stake=econ
    ?`${lobby.stake}c stake · ${econ.totalPot}c pot · ${formatCoinsExact(econ.houseFee/econ.totalPlayers)}c/player fee (in pot) · ${econ.normalPerWinnerPayout}c payout${lobby.mode==='2v2'?' ea':''}`
    :lobby.stake?`${lobby.stake} coins · ${lobby.stake*lobby.needed} coins`:'None · free';
  const rosterText=lobby.roster?.length
    ?`Roster: ${lobby.roster.map(n=>sanitizePlayerDisplayName(n)).join(', ')}`
    :undefined;
  const buttons:MenuButton<'start'|'join'|'leave'|'spectate'>[]=[];
  if(lobby.isHost&&lobby.canStartNow){
    buttons.push({
      id:'start',
      label:'Start now',
      role:'primary',
      detail:`Start with ${lobby.joined} fighters`,
      icon:lobby.kind==='RANKED'?'textures/items/gold_sword':'textures/items/iron_sword',
    });
  }
  if(lobby.member){
    if(opts?.canLeave!==false){
      buttons.push({
        id:'leave',
        label:'Leave lobby',
        detail:lobby.stake?'Your stake is refunded':'Exit practice lobby',
        icon:'textures/ui/arrow_left',
      });
    }
  }else if(lobby.joined<lobby.needed){
    buttons.push({
      id:'join',
      label:'Join current match',
      detail:`${label}${lobby.stake?` · ${lobby.stake} coin stake`:' · free'}`,
      icon:lobby.kind==='RANKED'?'textures/items/gold_sword':'textures/items/iron_sword',
    });
  }
  if(opts?.canSpectate??lobby.canSpectate){
    buttons.push({
      id:'spectate',
      label:'Spectate arena',
      detail:'Watch match · throwable potions allowed',
      icon:'textures/items/ender_eye',
    });
  }
  const timeLeft=clock(lobby.secondsLeft);
  const rosterLine=`${lobby.joined} of ${lobby.needed} joined`;
  return {
    area:'Colosseum',
    screen:'Open lobby',
    theme:'arena',
    exit:'close',
    summary:{caption:'Lobby closes in',headline:timeLeft,note:`Host: ${hostDisplay}.`},
    body:[
      `Open lobby: ${label}`,
      `Host: ${hostDisplay} · ${rosterLine}`,
      `Lobby closes in ${timeLeft}`,
      ...(rosterText?[rosterText]:[]),
      `Stake · payout: ${stake}`,
      ...(lobby.kind==='FFA'?['The host can choose Start now with 2–8 eligible fighters. No coins are charged.']:[]),
    ],
    facts:[
      ['Format',label],
      ['Host',hostDisplay],
      ['Roster',rosterLine],
      ['Stake · payout',stake],
    ],
    buttons,
  };
}

/** final_colosseum_busy: distinct screens for waiting entrance, protected countdown, active fight, GG, cancellation and recovery. */
export function busySpec(
  busy:ArenaBusyInfo,
  opts?:{canLeave?:boolean;canSpectate?:boolean}
):MenuSpec<'leave'|'spectate'>{
  const state=busy.state??'ACTIVE';
  const time=busy.timeLeftMs!==undefined
    ?formatClock(busy.timeLeftMs)
    :busy.countdownMs!==undefined
      ?formatClock(busy.countdownMs)
      :undefined;
  const sideRows:[string,string][]=busy.sides.map((side,i)=>[
    busy.sides.length>2?`Fighter ${i+1}`:`Team ${i+1}`,
    side.map(n=>sanitizePlayerDisplayName(n)).join(' · '),
  ]);
  const allowLeave=opts?.canLeave!==false&&busy.canLeave!==false&&!(busy.kind==='RANKED'&&busy.canLeave!==true);
  const allowSpectate=state!=='CANCELLED'&&state!=='RECOVERY'&&(opts?.canSpectate??busy.canSpectate===true);
  const buttons:MenuButton<'leave'|'spectate'>[]=[];
  if(allowSpectate){
    buttons.push({
      id:'spectate',
      label:'Spectate match',
      detail:'Watch at entrance · throwable potions allowed',
      icon:'textures/items/ender_eye',
    });
  }
  if(allowLeave){
    const preFight=state==='QUEUED'||state==='STAGING';
    buttons.push({
      id:'leave',
      label:preFight?'Leave match':'Leave practice or queue',
      detail:preFight?'Cancel before Fight':'Safe exit or cancel queue',
      icon:'textures/ui/arrow_left',
    });
  }
  if(state==='QUEUED'){
    const checkpointText=busy.checkpoint?` at (${busy.checkpoint.x}, ${busy.checkpoint.y}, ${busy.checkpoint.z})`:'';
    const instructions=busy.checkpoint?`Use the entrance checkpoint${checkpointText} to confirm.`:
      'Stay in the public Colosseum area and choose Ready when prompted.';
    const facts:[string,string][]=[['Format',busy.label],...sideRows,...(time?[['Confirm in',time] as [string,string]]:[])];
    return {
      area:'Colosseum',
      screen:busy.checkpoint?'Entrance check':'Ready',
      theme:'arena',
      exit:'close',
      summary:{caption:busy.label,headline:time?`Confirm in ${time}`:'Waiting for the roster',note:instructions},
      body:[
        `Waiting for confirmation: ${busy.label}`,
        instructions,
        ...sideRows.map(([k,v])=>`${k}: ${v}`),
        ...(time?[`Confirm in: ${time}`]:[]),
      ],
      facts,
      buttons,
    };
  }
  if(state==='STAGING'){
    const facts:[string,string][]=[['Format',busy.label],...sideRows,...(time?[['Countdown',time] as [string,string]]:[])];
    const note='Stay in the fighting pit. Combat is protected until the countdown ends.';
    return {
      area:'Colosseum',
      screen:'Protected countdown',
      theme:'arena',
      exit:'close',
      summary:{caption:busy.label,headline:time?`Starts in ${time}`:'Protected countdown',note},
      body:[
        `Protected countdown: ${busy.label}`,
        note,
        ...sideRows.map(([k,v])=>`${k}: ${v}`),
        ...(time?[`Countdown: ${time}`]:[]),
      ],
      facts,
      buttons,
    };
  }
  if(state==='CANCELLED'){
    const reason=busy.cancelReason??'Match cancelled. Any reserved stakes were refunded.';
    const facts:[string,string][]=[['Format',busy.label],...sideRows,['Status','Cancelled']];
    return {
      area:'Colosseum',
      screen:'Match cancelled',
      theme:'arena',
      exit:'close',
      summary:{caption:busy.label,headline:'Cancelled',note:reason},
      body:[
        `Match cancelled: ${busy.label}`,
        ...(busy.cancelReason?[`Reason: ${busy.cancelReason}`]:[]),
        ...sideRows.map(([k,v])=>`${k}: ${v}`),
        'Any reserved stakes were refunded. Waiting for spawn cleanup to finish.',
      ],
      facts,
      buttons,
    };
  }
  if(state==='GG'){
    const facts:[string,string][]=[['Format',busy.label],...sideRows,...(time?[['Ending in',time] as [string,string]]:[])];
    return {
      area:'Colosseum',
      screen:'Match ending',
      theme:'arena',
      exit:'close',
      summary:{caption:busy.label,headline:time?`Ending in ${time}`:'Match ending',note:'Settling match results and returning fighters.'},
      body:[`Match ending: ${busy.label}`,...sideRows.map(([k,v])=>`${k}: ${v}`),...(time?[`Ending in: ${time}`]:[])],
      facts,
      buttons,
    };
  }
  if(state==='RECOVERY'){
    return {
      area:'Colosseum',
      screen:'Arena recovery',
      theme:'arena',
      exit:'close',
      summary:{caption:'Arena recovery',headline:'Cleanup pending',note:'Arena cleanup or return is finishing before the next lobby can open.'},
      body:['Arena recovery in progress.', 'Arena cleanup or return is finishing before the next lobby can open.'],
      facts:[['Status','Recovery pending']],
      buttons,
    };
  }
  const timeLabel=busy.timeLeftMs!==undefined?'Time left':'Countdown';
  const facts:[string,string][]=[
    ['Format',busy.label],
    ...sideRows,
    ...(time?[[timeLabel,time] as [string,string]]:[]),
  ];
  const timeoutClock=formatClock(MAX_MATCH_DURATION_MS);
  const timeoutMinutes=Math.round(MAX_MATCH_DURATION_MS/60_000);
  const stakeNote=busy.kind==='RANKED'?' Stakes are refunded (0 fee, 0 Elo).':' This is free practice.';
  const rule=`A timeout at ${timeoutMinutes} minutes (${timeoutClock}) is a draw.${stakeNote}`;
  return {
    area:'Colosseum',
    screen:'Match in progress',
    theme:'arena',
    exit:'close',
    summary:{caption:busy.label,headline:time?`${time} left`:'Fight running',note:rule},
    body:[`Match in progress: ${busy.label}`,...facts.slice(1).map(([k,v])=>`${k}: ${v}`),rule],
    facts,
    buttons,
  };
}

async function confirmPractice(player:Player,format:PracticeFormat):Promise<ExplicitConfirmResult>{
  return showConfirmWithClose(player, {
    area: format==='ffa'?'Join FFA Practice?':`Join casual ${format}?`, screen: '', theme:'arena',
    lines: ['Real deaths. Gold hearts, armor and Totems work normally. Your remaining items stay in your owner-only grave; arena XP is preserved. Respawn just outside the schematic entryway, then your previous personal spawn is restored.\n\n'+
    'No stakes, fee or Elo. Spectators may throw any potion. Their direct attacks and arrows stay blocked. Wilderness powers and awards are disabled.\n\n'+
    (format==='ffa'?'The first entrant hosts a 60-second lobby. Ready opens at eight fighters, or at expiry with two or more. A host can also start with two or more. One survivor ends the round. Five minutes gives no winner.\n\n':
      'The first entrant hosts a 60-second lobby. Ready opens when the lobby fills. If it does not fill, the lobby closes.\n\n')+
    'Everyone has 30 seconds to choose Ready inside the public Colosseum area. The protected countdown begins after the whole group enters the pit.\n\n'+
    'Leave practice or !leavepractice exits safely and restores your entry health and food. Wear and consumed items stay used. You cannot rejoin that round. Actual deaths use normal respawn health and food.'],
    confirmLabel: format==='ffa'?'Join Practice':'Join casual queue',
    summary:{caption:format==='ffa'?'FFA Practice':`Casual ${format}`,headline:'Free',note:'Real deaths. Items stay in your owner-only grave; arena XP is preserved.'},
    facts:[['Stakes, fee and Elo','None'],['Admission',format==='ffa'?'60-second lobby · 2–8 fighters':'60-second lobby · starts when full'],
      ['Respawn','Just outside the entryway'],['Leave anytime','Leave practice or queue']]
  });
}

async function confirmLeavePractice(
  player:Player,
  context:{kind:'ranked_lobby';mode:PracticeFormat;stake:number}|{kind:'pre_fight';ranked:boolean}|{kind:'practice'}
):Promise<ExplicitConfirmResult>{
  if(context.kind==='ranked_lobby'){
    return showConfirmWithClose(player,{
      area:'Colosseum',
      screen:'Leave ranked lobby?',
      theme:'arena',
      lines:[
        `Leaves the open Ranked ${context.mode} lobby and refunds your ${context.stake} coin stake.`,
        'You will be removed from the lobby roster before matchmaking locks.',
      ],
      confirmLabel:'Leave lobby',
      cancelLabel:'Cancel',
    });
  }
  if(context.kind==='pre_fight'){
    return showConfirmWithClose(player,{
      area:'Colosseum',
      screen:'Leave match?',
      theme:'arena',
      lines:['Leaving cancels this match for everyone.',
        context.ranked?'All reserved stakes are refunded. There is no fee or Elo change.':'There is no fee or Elo change.'],
      confirmLabel:'Leave match',
      cancelLabel:'Cancel',
    });
  }
  return showConfirmWithClose(player,{
    area:'Colosseum',
    screen:'Leave practice?',
    theme:'arena',
    lines:[
      'Exits practice safely to the schematic entryway and restores your entry health and food.',
      'Actual arena deaths use normal respawn health and food.',
      'Gear wear and consumed items stay used. You cannot rejoin that round.',
      'If you are waiting in a queue or lobby, your entry is cancelled and any reserved stake is refunded.',
    ],
    confirmLabel:'Leave practice',
    cancelLabel:'Cancel',
  });
}

function buildMainArenaBody(
  available:boolean,
  viewer?:ColosseumViewerStats
):string[]{
  const viewerParts:string[]=[];
  const eloLine=formatViewerGloryLine(viewer);
  if(eloLine)viewerParts.push(eloLine);
  if(typeof viewer?.balance==='number'&&Number.isFinite(viewer.balance)){
    viewerParts.push(`Balance: §6${viewer.balance.toLocaleString()} coins§r`);
  }
  return [
    ...(viewerParts.length?[viewerParts.join(' · ')]:[]),
    'Bring your own gear. Real deaths, owner-only graves, and preserved arena XP.',
    ...(!available?['Casual and FFA are awaiting native qualification.']:[]),
  ];
}

/** A mode choice and explicit death disclosure precede every free admission.
 * Exact session tokens prevent delayed confirmations from enrolling players.
 * Hosted lobbies: a running match shows only its status, an open lobby offers only
 * actual Join/Leave/Spectate actions, and a free arena lets the first entrant host. */
export async function openArenaModes(player:Player,options:ArenaModesOptions):Promise<void>{
  if(!player.isValid||!options.valid()||!SessionManager.acquire(player,'arena_modes'))return;
  const token=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,token)&&options.valid();
  let nextAction:'ranked'|'leaderboard'|'openResults'|'back'|undefined;
  try{
    for(let step=0;step<30&&current();step++){
      const busy=options.busy?.();
      if(busy){
        const allowLeave=options.canLeave?.()!==false&&busy.canLeave!==false&&!(busy.kind==='RANKED'&&busy.canLeave!==true);
        const allowSpectate=Boolean(options.spectate)&&busy.canSpectate!==false;
        const choice=await showMenu(player,busySpec(busy,{canLeave:allowLeave,canSpectate:allowSpectate}));
        if(!current()||choice.kind!=='selected'||choice.id==='exit')return;
        if(choice.id==='spectate'&&allowSpectate&&options.spectate){
          SessionManager.release(player);
          await options.spectate();
          return;
        }
        if(choice.id==='leave'&&allowLeave){
          const preFight=busy.state==='QUEUED'||busy.state==='STAGING';
          const confirmed=await confirmLeavePractice(player,preFight?{kind:'pre_fight',ranked:busy.kind==='RANKED'}:{kind:'practice'});
          if(confirmed==='cancelled'&&current())continue;
          if(confirmed==='confirmed'&&current()&&options.canLeave?.()!==false){
            SessionManager.release(player);
            await options.leavePractice();
          }
        }
        return;
      }

      const lobby=options.lobby?.();
      if(lobby){
        const allowLeave=options.canLeave?.()!==false;
        const allowSpectate=Boolean(options.spectate)&&lobby.canSpectate!==false;
        const choice=await showMenu(player,lobbySpec(lobby,{canLeave:allowLeave,canSpectate:allowSpectate}));
        if(!current()||choice.kind!=='selected'||choice.id==='exit')return;
        if(choice.id==='spectate'&&allowSpectate&&options.spectate){
          SessionManager.release(player);
          await options.spectate();
          return;
        }
        if(choice.id==='leave'){
          if(!lobby.member||!allowLeave)return;
          const confirmed=await confirmLeavePractice(
            player,
            lobby.kind==='RANKED'&&lobby.stake!==null
              ?{kind:'ranked_lobby',mode:lobby.mode,stake:lobby.stake}
              :{kind:'practice'}
          );
          if(confirmed==='cancelled'&&current())continue;
          if(confirmed==='confirmed'&&current()&&options.canLeave?.()!==false){
            SessionManager.release(player);
            await options.leavePractice();
          }
          return;
        }
        if(choice.id==='start'){
          if(!lobby.isHost||!lobby.canStartNow||!options.startLobby)return;
          if(options.busy?.()){player.sendMessage('§e[Colosseum] A match has already started in the arena.');return;}
          const latest=options.lobby?.();
          const displayedRoster=lobby.rosterIds??lobby.roster??[];
          const latestRoster=latest?(latest.rosterIds??latest.roster??[]):[];
          if(
            !latest||
            !latest.isHost||
            !latest.canStartNow||
            latest.generation!==lobby.generation||
            latest.kind!==lobby.kind||
            latest.mode!==lobby.mode||
            latest.stake!==lobby.stake||
            latest.hostId!==lobby.hostId||
            latest.hostName!==lobby.hostName||
            latest.joined!==lobby.joined||
            latestRoster.length!==displayedRoster.length||
            latestRoster.some((id,i)=>id!==displayedRoster[i])
          ){
            player.sendMessage('§e[Colosseum] The open lobby changed while reviewing. Reopen to check.');
            return;
          }
          SessionManager.release(player);
          await options.startLobby(lobby);
          return;
        }
        if(choice.id!=='join')return;
        if(lobby.kind==='RANKED'){
          if(lobby.mode==='ffa'||lobby.stake===null||!isValidStakeTier(lobby.stake)||!options.joinRanked)return;
          const mode:ColosseumMode=lobby.mode;
          const stake:StakeTier=lobby.stake;
          const viewer=resolveColosseumViewer(options.viewer);
          const knownOpponentElo=
            mode==='1v1'&&lobby.joined===1&&typeof lobby.hostElo==='number'&&Number.isFinite(lobby.hostElo)
              ?lobby.hostElo
              :undefined;
          const confirmed=await confirmRankedJoinWithFreshQuote({
            player,
            mode,
            stakeTier:stake,
            isCurrent:current,
            initialFallback:{
              balance:viewer?.balance,
              viewerElo:viewer?.elo,
              opponentElo:knownOpponentElo,
              opponentLabel:knownOpponentElo!==undefined?lobby.hostName:undefined,
            },
            quoteProvider:options.quote,
            recheckState:()=>{
              if(options.busy?.())return {ok:false,reason:'A match has already started in the arena.'};
              const latest=options.lobby?.();
              if(!latest)return {ok:false,reason:'The open ranked lobby closed while confirming.'};
              if(
                latest.kind!=='RANKED'||
                latest.mode!==lobby.mode||
                latest.stake!==lobby.stake||
                latest.hostName!==lobby.hostName||
                latest.hostElo!==lobby.hostElo
              ){
                return {ok:false,reason:'The open ranked lobby changed while confirming. Reopen to review.'};
              }
              if(latest.member)return {ok:false,reason:'You are already in this lobby.'};
              if(latest.joined>=latest.needed)return {ok:false,reason:'The open lobby filled while confirming.'};
              return {ok:true};
            },
          });
          if(!confirmed.confirmed){
            if(confirmed.reason==='cancelled'&&current())continue;
            return;
          }
          if(current()){
            SessionManager.release(player);
            await options.joinRanked(mode,stake);
          }
          return;
        }

        const format:PracticeFormat=lobby.kind==='FFA'?'ffa':lobby.mode;
        if(!options.practiceAvailable()){player.sendMessage('§e[Practice] Casual and FFA need native qualification before admission.');return;}
        const confirmed=await confirmPractice(player,format);
        if(confirmed==='cancelled'&&current())continue;
        if(confirmed!=='confirmed'||!current()||!options.practiceAvailable())return;
        if(options.busy?.()){player.sendMessage('§e[Colosseum] A match started while confirming.');return;}
        const latest=options.lobby?.();
        if(!latest||latest.kind!==lobby.kind||latest.mode!==lobby.mode||latest.member||latest.joined>=latest.needed){
          player.sendMessage('§e[Colosseum] The open lobby changed or filled while confirming. Reopen to review.');
          return;
        }
        SessionManager.release(player);
        await options.joinPractice(format);
        return;
      }

      const available=options.practiceAvailable();
      const viewer=resolveColosseumViewer(options.viewer);
      const hasResults=Boolean(options.openResults||options.auditedResults!==undefined);
      const allowLeave=options.canLeave?.()!==false;
      const buttons:MenuButton<'ranked'|'1v1'|'2v2'|'ffa'|'rules'|'leaderboard'|'results'|'leave'>[]=[
        {id:'rules',label:'Rules & fee table',detail:'Purses, per-player fees & deaths',icon:'textures/items/book_normal'},
        {id:'ranked',label:menuLabels.ranked,detail:'5c/10c/25c stakes · Glory Elo',icon:'textures/items/gold_sword'},
        {id:'1v1',label:menuLabels.casualSolo,detail:'Free · no stakes or Elo',icon:'textures/items/iron_sword'},
        {id:'2v2',label:menuLabels.casualPairs,detail:'Free · no stakes or Elo',icon:'textures/items/iron_sword'},
        {id:'ffa',label:menuLabels.ffa,detail:'2–8 fighters · 60-second lobby',icon:'textures/items/wooden_sword'},
        ...(options.leaderboard?[{id:'leaderboard' as const,label:'Glory standings',detail:'Arena Elo rankings',icon:'textures/items/gold_ingot'}]:[]),
        ...(hasResults?[{id:'results' as const,label:'Recent results',detail:'Audited match outcomes',icon:'textures/items/paper'}]:[]),
        ...(allowLeave?[{id:'leave' as const,label:menuLabels.leavePractice,detail:'Safe exit or cancel queue',icon:'textures/ui/arrow_left'}]:[]),
      ];
      const exitMode=options.exit??'close';
      const choice=await showMenu(player,{
        area:'Colosseum',
        theme:'arena',
        exit:exitMode,
        body:buildMainArenaBody(available,viewer),
        summary:{caption:'One shared arena',headline:'Choose a mode',note:'Ranked: coin stakes and Glory Elo. Casual and FFA: no stakes, fee or Elo. Real deaths, owner-only graves.'},
        buttons,
      });
      if(!current()||choice.kind!=='selected')return;
      if(choice.id==='exit'){
        if(exitMode==='back')nextAction='back';
        return;
      }
      if(choice.id==='ranked'){nextAction='ranked';return;}
      if(choice.id==='leaderboard'&&options.leaderboard){nextAction='leaderboard';return;}
      if(choice.id==='rules'){
        const nav=await showMenu(player,{
          area:'Colosseum',
          screen:'Rules & fee table',
          theme:'arena',
          body:[buildColosseumEconomicsBody()],
          buttons:[],
          exit:'back',
        });
        if(nav.kind==='selected'&&nav.id==='exit'&&current())continue;
        return;
      }
      if(choice.id==='results'){
        if(options.openResults){nextAction='openResults';return;}
        if(options.auditedResults!==undefined){
          const list=typeof options.auditedResults==='function'?options.auditedResults():options.auditedResults;
          const nav=await showColosseumAuditedResultsMenu(player,list,current,'back');
          if(nav==='back'&&current())continue;
        }
        return;
      }
      if(choice.id==='leave'){
        if(!allowLeave)return;
        const confirmed=await confirmLeavePractice(player,{kind:'practice'});
        if(confirmed==='cancelled'&&current())continue;
        if(confirmed==='confirmed'&&current()&&options.canLeave?.()!==false){
          SessionManager.release(player);
          await options.leavePractice();
        }
        return;
      }
      if(choice.id!=='1v1'&&choice.id!=='2v2'&&choice.id!=='ffa')return;
      if(!options.practiceAvailable()){player.sendMessage('§e[Practice] Casual and FFA need native qualification before admission.');return;}
      const format:PracticeFormat=choice.id;
      const confirmed=await confirmPractice(player,format);
      if(confirmed==='cancelled'&&current())continue;
      if(current()&&confirmed==='confirmed'&&options.practiceAvailable()){
        if(options.busy?.()||options.lobby?.()){
          player.sendMessage('§e[Colosseum] Another lobby or match became active while confirming. Reopen to review.');
          return;
        }
        // Native admission can wait for the group/countdown. Release this form
        // before it waits so Leave Practice remains immediately available.
        SessionManager.release(player);
        await options.joinPractice(format);
      }
      return;
    }
  }catch(error){
    if(player.isValid)player.sendMessage(`§c[Colosseum] ${error instanceof Error?error.message:String(error)}`);
  }finally{
    if(SessionManager.isCurrent(player,token))SessionManager.release(player);
    if(nextAction&&player.isValid&&options.valid()){
      if(nextAction==='ranked')await options.ranked();
      else if(nextAction==='leaderboard'&&options.leaderboard)await options.leaderboard();
      else if(nextAction==='openResults'&&options.openResults)await options.openResults();
      else if(nextAction==='back'&&options.onBack)await options.onBack();
    }
  }
}
