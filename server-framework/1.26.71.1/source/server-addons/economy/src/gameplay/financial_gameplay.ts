import {hasServerActorName} from '../core/server_actor_names.js';
import { clearTestStreak, testStreakTier } from './streak_test_mode.js';
import {HostStandingsEvidence} from './held_standings_evidence.js';
import {claimDeadlineReminders,claimTownNotices,queueOfflineTownNotices,takeOfflineTownNotices,townNoticeWasClaimed} from './town_notice_schedule.js';
import {deliverTownNotices} from './town_notice_delivery.js';
import {formatBountyClaimNotice,formatBountyExpiryNotice,formatBountyPostedNotice,formatStreakMilestoneNotice,formatColosseumCancelledNotice,formatColosseumLobbyOpenedNotice,formatColosseumLiveNotice,formatColosseumResultNotice,formatCrownOutcomeNotice,formatCrownOutbidNotice,formatDailyOutcomeNotice,formatEveningTransitionNotice,formatMegaOutcomeNotice,formatPhoenixStatusNotice,formatSaturdayStandingsNotice,
  type TownNoticePacket} from './town_notice_formatters.js';
import {gameplayPlayers} from '../runtime/map_surveyor_identity.js';
import { isMapSurveyor, SURVEYOR_NAME } from '../runtime/map_surveyor_identity.js';
import {installCacheItemUse} from './place_hunting_cache.js';
import {showProfile} from './profiles_ui.js';
import {bountyActiveReward,bountyDetails,bountyNextExpiry,bountyPolicySummary,bountyRules,bountyTargetSummary,bountyTime,bountyTotalEscrow,contributionRowDetail,isBountyHuntingPaused} from './bounty_presentation.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {bountyScheduleForTerms} from '../core/competitive_policy.js';
import {chicagoTime} from './crown_auction_ui.js';
import {utcEpochToChicagoCivil,dayOfWeek} from '../core/lottery_schedule.js';
import {townAt} from '../runtime/civic_zones.js';
import {StreakPassives} from '../runtime/streak_passives.js';
import {COUNTER_WINDOW,CombatEncounters,type EncounterEvidence} from '../core/combat_encounters.js';
import {PhoenixRecovery} from '../core/phoenix_recovery.js';
import {combatEffectsFor} from '../runtime/owned_combat_effects.js';
import {CombatTrophies,type TrophyRecord} from '../core/combat_trophies.js';
import {prepareTrophy,observeTrophyDelivery} from '../runtime/combat_trophies.js';
import { world,system,PlayerPermissionLevel,ItemStack,ItemLockMode,type Player,type Entity,type EntityDamageSource } from '@minecraft/server';
import { ActionFormData,FormCancelationReason,ModalFormData,MessageFormData } from '@minecraft/server-ui';
import type { EconomyPlatform } from './types.js';
import { FinancialGateway,ROYAL_FREE_HOLD,type FinancialDraft } from '../core/financial_gateway.js';
import { isDailySalesOpen,LotteryServices,type RewardNotice } from '../core/lottery_services.js';
import {CombatEffects} from '../core/combat_effects.js';
import {NativeCombatEffects,type RewardPlayer} from '../runtime/combat_effects.js';
import { CombatServices,lobbySize,type DeathEvidence,type PracticeReturn,type StartLobbyExpectation } from '../core/combat_services.js';
import {WeeklyCompetition,type KillCredit} from '../core/weekly_competition.js';
import {EveningCoordinator,type EveningNotice} from '../core/evening_coordinator.js';
import {teamBaseBridge} from '../runtime/team_base_bridge.js';
import {TeamService} from '../core/teams.js';
import {CURRENT_COMPETITIVE_TERMS,eveningWindow} from '../core/competitive_policy.js';
import {getVerifiedWealthRanking} from './verified_wealth_snapshot.js';
import { CROWN_LOTS,crownDayAt,type CrownAuctionState } from '../core/auction_calendar.js';
import {showScreenNotice,writeHudOnce} from '../runtime/hud_notice.js';
import {WORDS,buildConfirm,menuTitle,modalTitle,paginate,plain,showConfirm,showMenu,tone} from './ui/menu.js';
import {dailyConfirmSpec,dailyLotterySpec,dailyRulesSpec,lotteryResultsSpec,myEntriesSpec,type DailyLotteryView} from './lottery_ui.js';
import {computeMegaRoundSchedule,megaFundingCloseEpochMs,getMegaWeekStatus,isMegaSalesWindowOpen,MEGA_MAX_TICKETS_PER_ACCOUNT,MEGA_PRIZE_COINS,MEGA_TICKET_PRICE_COINS,type MegaWeekStatus} from '../core/mega_lottery.js';
import {openTeamsMenu,showTeamInbox,composeCompetitionIdentity,type HeldStandingsEvidenceProvider} from './teams_ui.js';
import {createStaffReserveService} from '../runtime/staff_reserve_bank.js';
import type {StaffTreasuryReserve} from '../core/treasury_reserve.js';
import type {CombatLogRecovery} from '../core/combat_log_recovery.js';
import type {CombatLogCoordinator} from './combat_log_coordinator.js';
import {combatLogRequest} from './combat_log_native.js';
import { cancelMatch,isRankedMatch,type ColosseumMatch } from '../core/colosseum_engine.js';
import {
  FUNDED_ASCENSION_ACTIVATION,STARTING_TREASURY_DIAMONDS,STARTING_TREASURY_COINS,fundedAscensionActivation,
  type FundedAscensionActivation,
} from '../core/treasury_policy.js';
import { notifyTreasuryOperators,notifyStaffFunding } from './treasury_alerts.js';
import {staffFundingLines} from './treasury_funding_status.js';
import { canRetryDelivery } from '../core/hunt_issuance.js';
import { isPlayerAttackAllowed,validHunterAttribution } from '../core/pvp_policy.js';
import { CANCELLATION_LOCK_DURATION_MS,CIVIC_BOUNTY_REQUIRED_STREAK,MAX_PLAYER_POOL,POSTING_FEE_PERCENT,VALID_PLAYER_CONTRIBUTION_AMOUNTS,calculatePostingFee,isBountyGracePeriod } from '../core/bounty_engine.js';
import { TRACKER_LICENSE_COST,cleanupPlayerBountyCompasses,cleanupPlayerBountyCompassesReport,hasPlayerBountyCompass,evaluateExecutionerSense,spawnExecutionerParticles } from '../runtime/tracker_compass.js';
import { HUD_NOTICE_EVENT,setHudDirection,clearHudDirection } from './wealth_hud.js';
import { HunterTrackingView,formatNowTracking,formatTrackingRow,readTrackingSelection,writeTrackingSelection,type TrackingSample,type TrackingSelection, nextNearbyHunterAlert, type NearbyHunterAlert } from './bounty_tracking.js';
import { openAuctionService } from './crown_finance_adapter.js';
import { SessionManager,validateIntegerText } from './validation.js';
import type {HallOfFameEntry} from '../core/streak_powers.js';
import { requireBankAccess } from './bank_access.js';
import { openMegaLotteryMenu,openColosseumMainMenu,type ColosseumAuditedResult,type ColosseumJoinQuote,type ColosseumQuoteProvider,type ColosseumViewerStats } from './combat_ui.js';
import {openArenaModes,lobbyLabel,type ArenaBusyInfo,type PracticeFormat} from './arena_modes_ui.js';
import {liveArenaClockSnapshot,liveMatchTimeLeftMs} from './colosseum_timer.js';
import type {ColosseumMode,StakeTier} from '../core/colosseum_engine.js';
import {readPracticeEntry} from './practice_return.js';
import { isSafeCivicArenaMagicSource } from './civic_arena_combat.js';
import { openSlayerLeaderboardMenu,openGloryEloLeaderboardMenu,sanitizePlayerDisplayName } from './slayer_standings.js';
import { openBountyHallMenus,openBountyTrophyMenus,type BountyHallRow,type BountyTrophyRow } from './bounty_rewards_ui.js';

let checkBountyCombat: ((targetId: string, attackerId?: string) => boolean) | undefined;
export function isBountyCombatAllowed(targetId: string, attackerId?: string): boolean {
  return checkBountyCombat?.(targetId, attackerId) ?? false;
}

export interface ArenaAdmissionPort {
  readonly qualified:boolean;
  readonly practiceQualified?:boolean;
  eligible(accountId:string):boolean;
  practiceEligible?(accountId:string,atEntrance:boolean):boolean;
  admit(match:ColosseumMatch):void|Promise<void>;
  canFight?(attackerEntityId:string,targetEntityId:string):boolean;
  allowPotionDamage?(targetEntityId:string):boolean;
  returnPractice?(record:PracticeReturn):void;
  withdrawPractice?(accountId:string):void;
  leaveBeforeFight?(accountId:string):boolean;
  notifyCancellation?(accountIds:readonly string[],reason?:string):void;
  syncHud?():void;
}
export interface Installed {
  platform:EconomyPlatform;gateway:FinancialGateway;lottery:LotteryServices;combat:CombatServices;phoenix:PhoenixRecovery;
  weekly:WeeklyCompetition;evening:EveningCoordinator;teams:TeamService;staffReserve:StaffTreasuryReserve;
  milestoneCount?:(player:Player)=>number;heldStandingsEvidence?:HeldStandingsEvidenceProvider;
  online:Map<string,{account:string;player:Player}>;arena?:ArenaAdmissionPort;
  classify?:(player:Player)=>'PLAZA_SAFE'|'ARENA'|'WILDERNESS';
  deathProducer:boolean;lastError?:string;stop:Array<()=>void>;
  counterDeparture?:(hunter:string,now:number)=>EncounterEvidence|undefined;
  combatTagUntil?(accountId:string):number;
  combatLog?:{recovery:CombatLogRecovery;coordinator:CombatLogCoordinator;qualified:()=>boolean;ownsWilderness:boolean};
}
let installed:Installed|undefined;
export function getInstalledForTesting():Installed|undefined { return installed; }
export function financialServices():Installed|undefined {return installed;}
function available(state:Installed):boolean {
  try{return state.platform.bank.isMaintenance()===false&&state.platform.engine.getBankCommission()?.commissioned===true&&state.gateway.ready;}
  catch{return false;}
}
function name(state:Installed,account?:string):string {
  return sanitizePlayerDisplayName(account?state.platform.engine.getAccount(account)?.displayName??'Player':'Player');
}
function validPlayer(state:Installed,player:Player,account:string):boolean {
  return player.isValid&&available(state)&&gameplayPlayers().some(p=>p.id===player.id&&p===player)&&
    state.platform.account(player)===account&&requireBankAccess(player,state.platform);
}
function announceTown(state:Installed,packets:readonly TownNoticePacket[]):void {
  if(!packets.some(packet=>packet.messages.length))return;
  const audience=new Map([...state.online.values()].filter(row=>row.player.isValid).map(row=>[row.account,row.player]));
  try{queueOfflineTownNotices(world,Date.now(),packets,account=>audience.has(account));}
  catch{/* If private storage is unavailable the committed public outcome can still be announced. */}
  deliverTownNotices({
    publicMessage:text=>world.sendMessage(text),
    privateMessage:(account,text)=>audience.get(account)?.sendMessage(text),
    playSound:(account,sound)=>{
      const options={volume:sound.volume,pitch:sound.pitch};
      if(account)audience.get(account)?.playSound(sound.id,options);
      else for(const player of gameplayPlayers()){
        if(player.isValid)try{player.playSound(sound.id,options);}catch{}
      }
    },
  },packets);
}

function announceOnce(state:Installed,packet:TownNoticePacket,now:number,expiresAt:number):void {
  if(!packet.messages.length)return;
  announceTown(state,claimTownNotices(world,now,[{id:packet.dedupeKey,expiresAt,packet}]).map(row=>row.packet));
}

export function announceArenaLive(state:Installed,match:ColosseumMatch,now:number):void {
  if(match.state!=='ACTIVE'||state.combat.reservedArenaMatchId()!==match.matchId)return;
  const entrants=match.participants.filter(p=>!p.isEliminated&&!p.isWithdrawn&&!p.isDisconnected&&state.combat.isArenaAdmitted(p.playerId));
  if(entrants.length<2)return;
  try{
    announceOnce(state,formatColosseumLiveNotice({
      matchId:match.matchId,phase:match.state,mode:match.mode,kind:match.kind??'RANKED',fighterCount:entrants.length,
      sideANames:entrants.filter(p=>p.team==='team_a').map(p=>name(state,p.playerId)),
      sideBNames:entrants.filter(p=>p.team==='team_b').map(p=>name(state,p.playerId)),
    }),now,match.createdAt+15*60_000);
  }catch{/* Chat must never stop an admitted match. */}
}

export function announceCommittedArenaResult(state:Installed,matchId:string,now:number):void {
  try{
    const match=state.gateway.read<ColosseumMatch>(`arena:match:${matchId}`);
    const receipt=match?.settlement;
    if(!match||!receipt||receipt.matchId!==matchId)return;
    const ranked=isRankedMatch(match);
    if(match.state==='CANCELLED'&&match.publicLobbyGeneration!==undefined&&!match.combatStartedAt){
      const wasOpen=townNoticeWasClaimed(world,now,`colosseum:lobby:${match.publicLobbyGeneration}:OPEN`);
      const wasLive=townNoticeWasClaimed(world,now,`colosseum:match:${matchId}:LIVE`);
      announceOnce(state,formatColosseumCancelledNotice({
        lobbyOrMatchId:String(match.publicLobbyGeneration),kind:match.kind??'RANKED',mode:match.mode,
        previouslyAnnounced:wasOpen&&!wasLive,
        authoritativeRefundVerified:ranked&&receipt.totalRefunds===receipt.totalPot&&receipt.playerSettlements.every(p=>
          !state.gateway.engine.getLedger().publicHolds.has(`claim:${matchId}:${p.playerId}`)),
      }),now,receipt.settledAt+15*60_000);
      return;
    }
    if(match.state!=='SETTLED')return;
    const fee=receipt.houseFee/receipt.playerSettlements.length;
    const participants=receipt.playerSettlements.map(player=>{
      const amount=player.payout+player.refund;
      const pending=state.gateway.engine.getLedger().publicHolds.get(`claim:${matchId}:${player.playerId}`);
      const pendingCoins=pending?.kind==='PROTECTED_REFUND'&&pending.ownerAccountId===player.playerId?pending.coins:0;
      if(pendingCoins>amount)throw Error('Arena notice credit does not match the committed receipt');
      const outcomeLabel=receipt.outcome==='DRAW'?'DRAW':
        match.participants.find(p=>p.playerId===player.playerId)?.isWithdrawn?'WITHDRAWN':
        player.team!==receipt.outcome?'LOST':ranked&&player.isDisconnected&&player.payout===0?'FORFEITED':'WON';
      return {
        accountId:player.playerId,payoutCoins:player.payout,refundCoins:player.refund,
        feeCoins:fee,
        paidCoins:amount-pendingCoins,pendingCoins,initialRating:player.initialRating,
        newRating:player.newRating,ratingDelta:player.ratingDelta,outcomeLabel,
      } as const;
    });
    announceOnce(state,formatColosseumResultNotice({
      matchId,settled:true,kind:match.kind??'RANKED',mode:match.mode,
      outcome:receipt.outcome==='DRAW'?'DRAW':'DECISIVE',
      winnerNameOrTeam:receipt.outcome==='DRAW'?undefined:
        receipt.playerSettlements.filter(p=>p.team===receipt.outcome).map(p=>name(state,p.playerId)).join(' & '),
      rankedRefundConfirmed:ranked&&receipt.outcome==='DRAW'&&receipt.totalRefunds===receipt.totalPot,
      participants,
    }),now,receipt.settledAt+15*60_000);
  }catch{/* The saved outcome and its escrow disposition remain authoritative. */}
}

function townCrownLot(state:Installed,now:number):CrownAuctionState|undefined {
  const ledger=state.gateway.engine.getLedger(),calendar=ledger.auctionCalendar;
  if(!calendar)return;
  const day=crownDayAt(calendar.firstChicagoDate,now);
  return day===null?undefined:ledger.auctions.get(`crown:${calendar.calendarId}:${day}`);
}

function announceGazeboDeadlines(state:Installed,now:number,window:ReturnType<typeof eveningWindow>,competitive:boolean):void {
  const ledger=state.gateway.engine.getLedger();
  const daily=state.lottery.daily(now);
  const mega=state.lottery.megaClock();
  const crown=townCrownLot(state,now);
  announceTown(state,claimDeadlineReminders(world,now,{
    daily:{open:isDailySalesOpen(now),round:daily.round,closesAtMs:daily.nextDraw},
    ...(mega?{mega:{open:isMegaSalesWindowOpen(mega,now),funded:ledger.publicHolds.get('mega:prize')?.coins===MEGA_PRIZE_COINS,
      roundId:mega.roundId,closesAtMs:mega.schedule.salesCloseEpochMs}}:{}),
    ...(crown&&crown.status==='OPEN'&&now>=crown.startEpochMs&&now<crown.endEpochMs?{crown:{open:true,auctionId:crown.id,day:crown.day,closesAtMs:crown.endEpochMs,
      settlesAtMs:crown.settlementEpochMs??crown.endEpochMs}}:{}),
    competitive:{enabled:competitive,wildernessPeaceAtMs:window.cutoffAt},
  }));
}

const DAY_MS=86_400_000;
function announceScheduledTownResults(state:Installed,now:number):void {
  const scheduled:Array<{id:string;expiresAt:number;packet:TownNoticePacket}>=[];
  const crown=townCrownLot(state,now);
  if(crown?.status==='OPEN'&&crown.settlementEpochMs!==undefined&&now>=crown.endEpochMs&&now<crown.settlementEpochMs){
    const id=`crown:closed:${crown.id}:${crown.endEpochMs}`;
    scheduled.push({id,expiresAt:crown.settlementEpochMs,packet:formatCrownOutcomeNotice({eventId:id,
      outcome:'BIDDING_CLOSED_AWAITING_SETTLEMENT',auctionId:crown.id,day:crown.day,lotName:CROWN_LOTS[crown.day-1].name,
      currentBidCoins:crown.currentBid,highBidderName:crown.highBidderAccountId?name(state,crown.highBidderAccountId):null,
      settlesAtMs:crown.settlementEpochMs,nowMs:now})});
  }

  const week=computeMegaRoundSchedule(now),fundingCutoff=megaFundingCloseEpochMs(week);
  if(now>=fundingCutoff&&now<week.salesCloseEpochMs&&state.lottery.megaClock()?.roundId!==week.roundId){
    const id=`mega:skipped:${week.roundId}`;
    scheduled.push({id,expiresAt:week.salesCloseEpochMs,packet:formatMegaOutcomeNotice({eventId:id,
      outcome:'SKIPPED_UNFUNDED',roundId:week.roundId,requiredCoins:MEGA_PRIZE_COINS})});
  }

  const result=state.weekly.latestResult();
  if(result&&now<result.recordedAt+DAY_MS){
    const id=`standings:${result.weekKey}:${result.status}`;
    const teamName=(team:string)=>state.weekly.teamSnapshot(result.weekKey,team)?.name??'Team';
    const packet=result.status==='HELD'
      ?formatSaturdayStandingsNotice({eventId:id,kind:'HELD',weekKey:result.weekKey})
      :formatSaturdayStandingsNotice({eventId:id,kind:'FROZEN',weekKey:result.weekKey,
        wealthWinners:result.wealthWinners.map(teamName),wildernessWinners:result.wildernessWinners.map(teamName),
        topMerchants:result.topMerchants.map(account=>name(state,account)),topHunters:result.topHunters.map(account=>name(state,account)),
        wealthReward:result.wealthReward,charterStatus:result.charterStatus});
    scheduled.push({id,expiresAt:result.recordedAt+DAY_MS,packet});
  }

  announceTown(state,claimTownNotices(world,now,scheduled).map(entry=>entry.packet));
}

function announceEveningChat(state:Installed,now:number,window:ReturnType<typeof eveningWindow>,weeklyActive:boolean,notices:readonly EveningNotice[]):void {
  const due=notices.flatMap(notice=>{
    if(notice.dateKey!==window.dateKey||notice.kind==='CENTER_INVITATION')return [];
    const id=`evening:${notice.id}`;
    if(notice.kind==='HUNT_PAUSED'){
      if(!window.huntPaused||window.wildernessPeace)return [];
      return [{id,expiresAt:window.cutoffAt,packet:formatEveningTransitionNotice({
        eventId:id,kind:'HUNT_PAUSED_945',dateKey:notice.dateKey,peaceAtMs:window.cutoffAt,resumesAtMs:window.resumesAt,
        saturday:window.saturday,weeklyActive,
      })}];
    }
    if(notice.kind==='WILDERNESS_PEACE'){
      if(!window.wildernessPeace)return [];
      const cutoffs:Array<'DAILY'|'MEGA'|'CROWN'|'SATURDAY_STANDINGS'>=[];
      const crown=townCrownLot(state,now);
      const mega=state.lottery.megaClock();
      if(!window.saturday)cutoffs.push('DAILY');
      if(mega&&mega.schedule.salesCloseEpochMs===window.cutoffAt)cutoffs.push('MEGA');
      if(crown?.endEpochMs===window.cutoffAt)cutoffs.push('CROWN');
      return [{id,expiresAt:window.resumesAt,packet:formatEveningTransitionNotice({
        eventId:id,kind:'WILDERNESS_PEACE_1000',dateKey:notice.dateKey,resumesAtMs:window.resumesAt,coincidedCutoffs:cutoffs,
      })}];
    }
    if(window.huntPaused)return [];
    const crown=townCrownLot(state,now),mega=state.lottery.megaClock();
    return [{id,expiresAt:window.warningAt,packet:formatEveningTransitionNotice({
      eventId:id,kind:'WILDERNESS_REOPEN_0000',dateKey:notice.dateKey,competitive:true,dailyReopens:isDailySalesOpen(now),
      megaOpens:!!mega&&isMegaSalesWindowOpen(mega,now),
      ...(crown?.status==='OPEN'&&now<crown.endEpochMs?{crownDay:crown.day,crownLotName:CROWN_LOTS[crown.day-1].name}:{}),
    })}];
  });
  announceTown(state,claimTownNotices(world,now,due).map(entry=>entry.packet));
}

function broadcastReward(state:Installed,notice:Readonly<RewardNotice>):void {
  if(notice.kind==='DAILY'&&notice.accountId){
    const round=Number(notice.id.replace(/^daily_/,''));
    announceTown(state,[formatDailyOutcomeNotice({eventId:notice.id,outcome:'WON',round,
      winnerAccountId:notice.accountId,winnerName:name(state,notice.accountId),prizeCoins:notice.amount,
      paidCoins:notice.paidCoins,pendingCoins:notice.pendingCoins})]);
    return;
  }
  if(notice.kind==='DAILY_ROLLOVER'&&notice.rollover){
    announceTown(state,[formatDailyOutcomeNotice({eventId:notice.id,outcome:'ROLLOVER',potCoins:notice.amount,...notice.rollover})]);
    return;
  }
  if(notice.kind==='MEGA'&&notice.accountId){
    announceTown(state,[formatMegaOutcomeNotice({eventId:notice.id,roundId:notice.id,outcome:'WON',winnerAccountId:notice.accountId,
      winnerName:name(state,notice.accountId),prizeCoins:notice.amount,paidCoins:notice.paidCoins,pendingCoins:notice.pendingCoins})]);
    return;
  }
  if(notice.kind==='MEGA_CANCELLED'){
    announceTown(state,[formatMegaOutcomeNotice({eventId:notice.id,roundId:notice.id,outcome:'CANCELLED_REFUND',
      reason:'NO_QUORUM',refundedBuyers:notice.megaRefunds})]);
    return;
  }
  if(notice.kind==='CROWN_OUTBID'&&notice.crown&&notice.accountId){
    const {auctionId,day,previousBidCoins,newHighBidCoins,closesAtMs}=notice.crown;
    const lotName=CROWN_LOTS[day-1]?.name;
    if(lotName)announceTown(state,[formatCrownOutbidNotice({eventId:notice.id,auctionId,day,lotName,
      outbidAccountId:notice.accountId,previousBidCoins,newHighBidCoins,closesAtMs,nowMs:notice.timestamp,
      escrowDisposition:notice.pendingCoins===0?'CREDITED':notice.paidCoins===0?'PENDING_CAPACITY':'PARTIAL_PENDING',
      refundedCoins:notice.paidCoins,pendingCoins:notice.pendingCoins})]);
    return;
  }
  if(notice.kind==='CROWN_SETTLED'&&notice.crown){
    const {auctionId,day}=notice.crown,lotName=CROWN_LOTS[day-1]?.name;
    if(lotName)announceTown(state,[formatCrownOutcomeNotice(notice.accountId?
      {eventId:notice.id,outcome:'SETTLED',auctionId,day,lotName,winnerAccountId:notice.accountId,
        winnerName:name(state,notice.accountId),winningBidCoins:notice.amount}:
      {eventId:notice.id,outcome:'NO_BIDS',auctionId,day,lotName})]);
    return;
  }
  if(notice.accountId&&notice.combat&&'milestone' in notice.combat){
    const accountId=notice.accountId,playerName=name(state,accountId),eventId=notice.id;
    const common={accountId,playerName,eventId},facts=notice.combat;
    if(facts.milestone===10){
      announceTown(state,[formatStreakMilestoneNotice({...common,milestone:10,funded:facts.treasuryCoins>0,
        treasuryPrizeCoins:facts.treasuryCoins,sweptBountyCoins:facts.sweptCoins,totalAwardCoins:notice.amount,
        paidCoins:notice.paidCoins,pendingCoins:notice.pendingCoins,bestStreak:facts.bestStreak,careerKills:facts.careerKills})]);
    }else if(facts.milestone===5){
      const now=Date.now(),window=eveningWindow(now);
      const bounty=state.gateway.read<{civic:number;civicExpiry:number}>(`combat:bounty:${accountId}`);
      const civicCoins=bounty&&bounty.civic===facts.civicCoins&&bounty.civicExpiry>now?facts.civicCoins:0;
      const huntPaused=isBountyHuntingPaused(state.combat.newTermsVersion,now);
      announceTown(state,[formatStreakMilestoneNotice({...common,milestone:5,civicBountyCoins:civicCoins,
        civicBountyFunded:civicCoins>0,huntPaused,resumesAtMs:window.resumesAt,nowMs:now})]);
      if(civicCoins>0&&!huntPaused)distributeRampageCompasses(state,accountId);
    }else if(facts.milestone===7){
      announceTown(state,[formatStreakMilestoneNotice({...common,milestone:7,
        phoenixArmed:state.phoenix.authorized(accountId)})]);
    }else{
      const milestone=facts.milestone;
      announceTown(state,[formatStreakMilestoneNotice({...common,milestone})]);
    }
    return;
  }
  if(notice.kind==='BOUNTY'&&notice.accountId&&notice.targetId&&notice.combat&&'claim' in notice.combat){
    announceTown(state,[formatBountyClaimNotice({
      eventId:notice.id,hunterAccountId:notice.accountId,hunterName:name(state,notice.accountId),
      targetAccountId:notice.targetId,targetName:name(state,notice.targetId),amountCoins:notice.amount,
      paidCoins:notice.paidCoins,pendingCoins:notice.pendingCoins,stoppedStreak:notice.combat.stoppedStreak,
    })]);
    return;
  }
  if(notice.accountId&&notice.combat&&'expiry' in notice.combat){
    const {expiry,target,episode,forfeited}=notice.combat;
    const survival=expiry==='SURVIVAL';
    const {amount,paidCoins,pendingCoins}=notice;
    announceTown(state,[formatBountyExpiryNotice({
      eventId:notice.id,episode,targetAccountId:target,targetName:name(state,target),
      targetSurvivedCoins:survival?amount:0,targetPaidCoins:survival?paidCoins:0,targetPendingCoins:survival?pendingCoins:0,
      survivalForfeited:expiry==='FORFEITED',
      posterRefunds:expiry==='REFUND'?[{accountId:notice.accountId,refundCoins:amount,paidCoins,pendingCoins,forfeited}]:[],
    })]);
    return;
  }
  if(notice.kind==='STREAK_UNLOCK')return;
  const pending=notice.pendingCoins>0?` Award recorded; ${notice.pendingCoins} coins protected pending account capacity.`:'';
  let message:string;
  if(notice.kind==='RAMPAGE'){
    message=`§c[RAMPAGE] ${name(state,notice.accountId)} reached five eligible wilderness kills. Civic bounty: ${notice.amount} coins.`;
    if(notice.accountId)distributeRampageCompasses(state,notice.accountId);
  }
  else message=`§6[${notice.kind}] ${name(state,notice.accountId)} ${notice.kind==='BOUNTY'?'earned':'won'} ${notice.amount} coins${notice.targetId?` for defeating ${name(state,notice.targetId)}`:''}.${pending}`;
  world.sendMessage(message);
  const recipient=[...state.online.values()].find(p=>p.account===notice.accountId)?.player;
  if(recipient?.isValid){
    recipient.sendMessage(`§a[Bank receipt] ${notice.paidCoins} coins credited.${pending}`);
    if(notice.kind!=='RAMPAGE'){
      try{recipient.playSound('random.levelup');recipient.spawnParticle('minecraft:totem_particle',recipient.location);}catch{/* Cosmetic failure cannot repay an award. */}
    }
  }
}

export function resolveAttackingPlayer(source?: EntityDamageSource): Player | undefined {
  if (!source) return undefined;
  if (source.damagingEntity?.typeId === 'minecraft:player') {
    return source.damagingEntity as Player;
  }
  const raw = source as { damagingProjectile?: Entity; damagingEntity?: Entity };
  for (const projectile of [raw.damagingProjectile, raw.damagingEntity]) {
    if (!projectile) continue;
    try {
      const comp = projectile.getComponent('minecraft:projectile') as { owner?: Entity } | undefined;
      if (comp?.owner?.typeId === 'minecraft:player') {
        return comp.owner as Player;
      }
    } catch {}
  }
  return undefined;
}

export function createBountyCompass(
  targetName: string,
  targetAccount: string,
  hunterAccount: string,
  licenseId: string,
  episode = 1
): ItemStack {
  if (!targetAccount || !hunterAccount || !licenseId || !Number.isSafeInteger(episode) || episode < 1) {
    throw new Error('Invalid bounty compass parameters');
  }

  let item: ItemStack;
  try {
    item = new ItemStack('economy:bounty_compass', 1);
  } catch (err) {
    throw new Error(`Custom bounty compass item unsupported: ${String(err)}`);
  }

  try {
    item.nameTag = `§6Bounty Compass: ${targetName}`;
    (item as any).lockMode = ItemLockMode.inventory;
    (item as any).keepOnDeath = true;
    item.setDynamicProperty('economy:target', targetAccount);
    item.setDynamicProperty('economy:hunter', hunterAccount);
    item.setDynamicProperty('economy:license_id', licenseId);
    item.setDynamicProperty('economy:episode', episode);
  } catch (err) {
    throw new Error(`Dynamic properties or item lock unsupported: ${String(err)}`);
  }

  // Strict readback verification of lockMode, keepOnDeath, and dynamic properties
  if ((item as any).lockMode !== ItemLockMode.inventory) {
    throw new Error('Bounty compass lockMode is not inventory');
  }
  if ((item as any).keepOnDeath !== true) {
    throw new Error('Bounty compass keepOnDeath is not true');
  }
  if (
    item.getDynamicProperty('economy:target') !== targetAccount ||
    item.getDynamicProperty('economy:hunter') !== hunterAccount ||
    item.getDynamicProperty('economy:license_id') !== licenseId ||
    item.getDynamicProperty('economy:episode') !== episode
  ) {
    throw new Error('Bounty compass property verification failed');
  }

  return item;
}

export function deliverBountyCompass(
  state: Installed,
  player: Player,
  hunterAccount: string,
  targetAccount: string,
  targetName: string,
  episode: number,
  licenseId: string,
  isFree: boolean
): { delivered: boolean; spaceBlocked?: boolean; ambiguous?: boolean } {
  if (!player.isValid) return { delivered: false };
  const saved=state.combat.getIssuance(hunterAccount,targetAccount,episode);
  if (!saved || saved.licenseId!==licenseId || !canRetryDelivery(saved)) return {delivered:false,ambiguous:saved?.status==='INTENT'||saved?.status==='AMBIGUOUS_BLOCKED'};

  const inv = (player.getComponent('minecraft:inventory') ?? player.getComponent('inventory')) as {
    container?: {
      emptySlotsCount?: number;
      size?: number;
      getItem?(slot: number): any;
      addItem(item: ItemStack): any;
    };
  } | undefined;

  if (!inv?.container) {
    state.combat.recordIssuanceSpaceBlocked(hunterAccount, targetAccount, episode, Date.now(), 'CONTAINER_UNAVAILABLE');
    return { delivered: false, spaceBlocked: true };
  }

  let emptyCount = inv.container.emptySlotsCount;
  if (emptyCount === undefined && typeof inv.container.getItem === 'function') {
    emptyCount = 0;
    const size = typeof inv.container.size === 'number' ? inv.container.size : 36;
    for (let i = 0; i < size; i++) {
      if (!inv.container.getItem(i)) emptyCount++;
    }
  }

  if (!Number.isSafeInteger(emptyCount) || emptyCount! <= 0) {
    state.combat.recordIssuanceSpaceBlocked(hunterAccount, targetAccount, episode, Date.now(), 'INVENTORY_FULL');
    player.sendMessage('§e[Hunt] Your inventory is full. Your tracking compass will be delivered when space is available.');
    return { delivered: false, spaceBlocked: true };
  }

  let compass: ItemStack;
  try {
    compass = createBountyCompass(targetName, targetAccount, hunterAccount, licenseId, episode);
  } catch (err) {
    state.combat.recordIssuanceAmbiguousBlocked(hunterAccount, targetAccount, episode, 'ITEM_CREATION_FAILED: ' + String(err), Date.now());
    player.sendMessage('§c[Hunt] Failed to create custom bounty compass: unsupported native capability.');
    return { delivered: false, ambiguous: true };
  }

  state.combat.beginIssuanceWrite(hunterAccount,targetAccount,episode,Date.now());

  let leftover: any;
  let addThrew = false;
  let addErr: any;
  try {
    leftover = inv.container.addItem(compass);
  } catch (err) {
    addThrew = true;
    addErr = err;
  }

  if (addThrew) {
    state.combat.recordIssuanceAmbiguousBlocked(hunterAccount, targetAccount, episode, 'ADD_ITEM_THROW: ' + String(addErr), Date.now());
    player.sendMessage('§c[Hunt] Delivery could not be verified; automatic retry blocked.');
    return { delivered: false, ambiguous: true };
  }

  if (leftover && (leftover as any).amount > 0) {
    state.combat.recordIssuanceAmbiguousBlocked(hunterAccount, targetAccount, episode, 'ADD_ITEM_REMAINDER', Date.now());
    player.sendMessage('§c[Hunt] Partial delivery detected; automatic retry blocked.');
    return { delivered: false, ambiguous: true };
  }

  if (!hasPlayerBountyCompass(player, targetAccount, hunterAccount, episode, licenseId)) {
    state.combat.recordIssuanceAmbiguousBlocked(hunterAccount, targetAccount, episode, 'READBACK_FAILED', Date.now());
    player.sendMessage('§c[Hunt] Inventory readback verification failed; automatic retry blocked.');
    return { delivered: false, ambiguous: true };
  }

  state.combat.recordIssuanceDelivery(
    hunterAccount,
    targetAccount,
    episode,
    {
      typeId: 'economy:bounty_compass',
      licenseId,
      target: targetAccount,
      hunter: hunterAccount,
      episode,
      deliveredAt: Date.now(),
    },
    Date.now()
  );

  player.sendMessage(
    isFree
      ? `§6[Manhunt] Active Rampage Compass issued tracking §c${targetName}§6!`
      : `§a[Hunt] Accepted ${targetName}. Compass added to inventory.`
  );
  return { delivered: true };
}

function distributeRampageCompasses(state: Installed, targetAccount: string): void {
  const targetName = name(state, targetAccount);
  const now = Date.now();
  for (const { account: hunterAccount, player } of state.online.values()) {
    if (hunterAccount === targetAccount) continue;
    if (!player.isValid) continue;
    if (state.combat.isAcceptedHunter(hunterAccount, targetAccount, now)) continue;
    try {
      ensureAcceptedHunt(state, hunterAccount, targetAccount, now);
    } catch (err) {
      console.warn(`[ECONOMY_COMBAT] Free Rampage entitlement failed for ${hunterAccount}: ${String(err)}`);
      continue;
    }
    // Open Season grants eligibility. The hunter chooses when to start following this target.
    if (state.combat.isAcceptedHunter(hunterAccount, targetAccount, now))
      player.sendMessage(`§6[Manhunt] Free Rampage hunt on §c${targetName}§6. Open Bounties and choose Start free hunt to follow them.`);
  }
}

function ensureAcceptedHunt(state: Installed, hunterAccount: string, targetAccount: string, now: number): void {
  if (state.combat.isAcceptedHunter(hunterAccount, targetAccount, now)) return;
  const bounty = state.combat.bounties().find(b => b.target === targetAccount);
  if (!bounty || !state.combat.isWanted(targetAccount, now)) return;
  if (state.combat.getIssuance(hunterAccount, targetAccount, bounty.episode)?.status === 'REVOKED') return;
  if(bounty.civic<=0&&state.combat.profile(targetAccount).streak.currentStreak<5)return;
  if(state.combat.newTermsVersion!==1&&(eveningWindow(now).huntPaused||state.teams.sameTeam(hunterAccount,targetAccount)))return;
  if(state.gateway.read<{episode:number}>(`combat:counter_lost:${hunterAccount}:${targetAccount}`)?.episode===bounty.episode)return;
  const sequence = state.gateway.nextSequence(`hunt:${hunterAccount}`);
  state.combat.acceptHunt(hunterAccount, targetAccount, sequence, now, true);
}

// Bounty tracking (device findings, December 6): one selected hunt per hunter, authorized by the
// existing accepted-hunt state rather than a held item.
const trackingViews=new Map<string,HunterTrackingView>();
const compassesRetired=new Set<string>();
const trackingCache=new Map<string,TrackingSelection|null>();
function trackingSelection(player:Player):TrackingSelection|undefined{
  let cached=trackingCache.get(player.id);
  if(cached===undefined){cached=readTrackingSelection(player)??null;trackingCache.set(player.id,cached);}
  return cached??undefined;
}
/** A valid accepted hunt for this episode whose license was not revoked. Payment, issuance and
 * settlement records are read only; delivery of the retired compass is not required. */
export function trackingAuthorized(state:Installed,hunterAccount:string,selection:TrackingSelection,now:number):boolean{
  if(!state.combat.isAcceptedHunter(hunterAccount,selection.target,now,selection.episode))return false;
  const bounty=state.combat.bounties().find(entry=>entry.target===selection.target);
  if(!bounty||(bounty.episode??1)!==selection.episode)return false;
  return state.combat.getIssuance(hunterAccount,selection.target,selection.episode)?.status!=='REVOKED';
}
function stopTracking(player:Player):void{
  try{writeTrackingSelection(player,undefined);}catch{/* The cache still stops tracking this session. */}
  trackingCache.set(player.id,null);trackingViews.delete(player.id);clearHudDirection(player.id,'bounty');
}
/** Select a target; returns whether this is a new activation or a switch (the green confirmation is sent once). */
function startTracking(state:Installed,player:Player,selection:TrackingSelection):boolean{
  const previous=trackingSelection(player);
  let saved=true;
  try{writeTrackingSelection(player,selection);}catch{saved=false;}
  trackingCache.set(player.id,selection);
  if(!saved)player.sendMessage('§e[Hunt] Tracking is active for this session. Your selection could not be saved.');
  if(previous?.target===selection.target&&previous.episode===selection.episode)return false;
  trackingViews.delete(player.id);clearHudDirection(player.id,'bounty');
  player.sendMessage(formatNowTracking(name(state,selection.target)));
  return true;
}
export function resetBountyTrackingForTesting():void{trackingViews.clear();trackingCache.clear();compassesRetired.clear();}

export function installFinancialGameplay(platform:EconomyPlatform,milestoneCount?:(player:Player)=>number):void {
  if(installed){if(installed.platform!==platform)throw new Error('Finance platform already installed');return;}
  const tags=new Map<string,{hunter:string;hunterLife:number;targetLife:number;hunterDimension:string;targetDimension:string;expires:number}>();
  const retaliation=new Map<string,number>();
  const combatTagUntil=(account:string)=>{
    let expiry=0;for(const [pair,until] of retaliation)if(pair.split('/').includes(account))expiry=Math.max(expiry,until);return expiry;
  };
  const gateway=new FinancialGateway(platform.engine),weekly=new WeeklyCompetition(gateway);
  const enabled=fundedAscensionActivation(gateway.read<FundedAscensionActivation>(FUNDED_ASCENSION_ACTIVATION));
  const launch=weekly.launch();
  if(enabled&&!launch)throw Error('Funded Ascension activation has no verified competition launch');
  const terms=launch?(enabled?.termsVersion??2):1;
  const evening=new EveningCoordinator(gateway,{now:()=>Date.now(),verifiedWealth:()=>{
    const snapshot=getVerifiedWealthRanking(platform);if(snapshot.status!=='healthy')throw Error(snapshot.reason);return snapshot.entries;
  }});
  const baseAccess=teamBaseBridge(platform,gateway),heldStandingsEvidence=new HostStandingsEvidence();
  const state:Installed={platform,milestoneCount,heldStandingsEvidence,gateway,weekly,evening,staffReserve:createStaffReserveService(platform,gateway),lottery:new LotteryServices(gateway),
    teams:new TeamService(gateway,account=>!state.combat.isArenaAdmitted(account)&&!state.combatLog?.recovery.blocksGameplay(account)&&
      !state.combat.isWanted(account,Date.now())&&!state.combat.acceptedHunts(account,Date.now()).length&&
      combatTagUntil(account)<=Date.now(),baseAccess),
    combat:new CombatServices(gateway,terms,true),phoenix:new PhoenixRecovery(gateway,`phoenix_${Date.now()}_${Math.random().toString(36).slice(2)}`),online:new Map(),deathProducer:false,combatTagUntil,stop:[]};installed=state;
  state.stop.push(baseAccess.start(),installCacheItemUse(state),heldStandingsEvidence.install(),()=>evening.dispose());
  if(gateway.ready)evening.tick();
  const combatEffects=new CombatEffects(gateway,new NativeCombatEffects(owner=>{
    if(!available(state))return;
    const binding=[...state.online.values()].find(entry=>entry.account===owner);
    if(!binding?.player.isValid||platform.account(binding.player)!==owner||state.classify?.(binding.player)!=='WILDERNESS'||state.combat.isArenaAdmitted(owner))return;
    return binding.player as unknown as RewardPlayer;
  }));
  const online=(player:Player,respawn:boolean)=>{
    if(isMapSurveyor(player))return;
    if(!player?.isValid||!available(state))return;
    const account=platform.account(player);state.online.set(player.id,{account,player});
    if(respawn){if(state.combat.newTermsVersion===1&&!state.combat.isArenaAdmitted(account))cleanupPlayerBountyCompasses(player);combatEffectsFor(player).forgetAfterDeath();}
    if(!respawn)state.teams.observeOwnerActivity(account,Date.now());
    state.combat.beginLife(account,respawn,Date.now());
    if(platform.engine.isAccountFenced(account)){
      player.sendMessage('§e[Bank recovery] Your account has saved recovery to finish before services or rewards can be used. A held combat-log consequence requires operator review.');
      return;
    }
    state.gateway.retryClaims(account,Date.now());
    try{
      for(const receipt of takeOfflineTownNotices(world,Date.now(),account))player.sendMessage(receipt);
    }catch{/* Private chat recovery cannot block login or access. */}
    const inbox=state.lottery.takeInbox(account,Date.now());
    if(inbox){
      if(inbox.olderCount)player.sendMessage(`§e[Bank receipts] ${inbox.olderCount} earlier awards totaling ${inbox.olderCoins} coins were recorded.`);
      for(const notice of inbox.notices)player.sendMessage(`§a[Saved ${notice.kind} receipt] ${notice.amount} coins awarded${notice.pendingCoins?' with a protected pending claim':''}. Your current bank balance includes completed credits.`);
    }
    if(!respawn){
      showTeamInbox(player,state,account);
      const now = Date.now();
      for (const bounty of state.combat.bounties()) {
        if (bounty.target === account) continue;
        try {
          ensureAcceptedHunt(state, account, bounty.target, now);
        } catch (error) {
          console.warn(`[ECONOMY_COMBAT] Free Rampage entitlement failed on login for ${account}: ${String(error)}`);
        }
      }
    }
  };
  for(const player of gameplayPlayers())online(player,false);
  // A restarted match has no native combat proof to resume. Preserve original stakes via full cancellation refunds.
  if(available(state)){
    for(const match of state.combat.matches())if(match.state!=='GG')state.combat.settleArena(cancelMatch(match,'Server restart before committed result',Date.now()),Date.now());
    state.combat.settleSavedArenaOutcomes(Date.now());
    for(const matchId of new Set(state.combat.pendingArenaSpawnCleanup().map(row=>row.matchId)))announceCommittedArenaResult(state,matchId,Date.now());
  }
  const after=world.afterEvents as Record<string,any>;
  const before=world.beforeEvents as Record<string,any>;
  state.classify = player => {
    if(townAt(player.dimension.id,player.location))return 'PLAZA_SAFE';
    const bank=platform.engine.getBankCommission();
    const p=player.location;
    if(bank?.commissioned&&player.dimension.id===bank.dimension&&p.x>=bank.bounds.min.x&&p.x<=bank.bounds.max.x&&
      p.y>=bank.bounds.min.y&&p.y<=bank.bounds.max.y&&p.z>=bank.bounds.min.z&&p.z<=bank.bounds.max.z)return 'PLAZA_SAFE';
    return 'WILDERNESS';
  };
  const subscribe=(signal:any,fn:(event:any)=>void)=>{
    if(typeof signal?.subscribe!=='function')return false;
    signal.subscribe(fn);state.stop.push(()=>signal.unsubscribe(fn));return true;
  };
  const encounters=new CombatEncounters();
  subscribe(after.playerSpawn,({player,initialSpawn})=>{
    if(!player?.isValid)return; // Spawned and gone in the same tick: the next spawn registers them.
    const register=()=>{try{if(player.isValid)online(player,!initialSpawn);}catch(error){state.lastError=String(error);}};
    if(player.name===SURVEYOR_NAME)system.run(register);else register();
  });
  subscribe(after.playerLeave,event=>{
    const binding=state.online.get(event.playerId);state.online.delete(event.playerId);if(binding)encounters.clear(binding.account);
    trackingCache.delete(event.playerId);trackingViews.delete(event.playerId);compassesRetired.delete(event.playerId);clearHudDirection(event.playerId,'bounty');
    if(binding&&available(state))try{state.combat.cancelQueue(binding.account,Date.now());}catch(error){state.lastError=String(error);}
  });
  // Damage attribution is server-owned, bounded and never sourced from chat/UI/lore.
  const liveCounters=(now:number)=>{
    const online=new Map([...state.online.values()].map(row=>[row.account,row.player]));
    return encounters.counters(now,hit=>{
      const hunter=online.get(hit.initiator),target=online.get(hit.defender);
      return !!hunter?.isValid&&!!target?.isValid&&hunter.dimension.id===target.dimension.id&&
       state.classify?.(hunter)==='WILDERNESS'&&state.classify(target)==='WILDERNESS'&&state.combat.isAcceptedHunter(hit.initiator,hit.defender,now,hit.huntEpisode);
    });
  };
  state.counterDeparture=(hunter,now)=>liveCounters(now).find(hit=>hit.initiator===hunter);
  const encounterFailures=new Set<string>();
  const testHitUntil=new Map<string,{hunter:string;targetLife:number;expires:number}>();
  const policyAllowed=(attacker:{account:string;player:Player},target:{account:string;player:Player},now:number):boolean=>{
    if(state.combatLog?.recovery.blocksGameplay(attacker.account)||state.combatLog?.recovery.blocksGameplay(target.account))return false;
    const attackerZone=state.classify!(attacker.player),targetZone=state.classify!(target.player);
    const a=state.combat.isArenaAdmitted(attacker.account)?state.combat.profile(attacker.account).arenaMatch:undefined,
      b=state.combat.isArenaAdmitted(target.account)?state.combat.profile(target.account).arenaMatch:undefined;
    const match=a&&a===b?state.combat.matches().find(m=>m.matchId===a):undefined;
    const ap=match?.participants.find(p=>p.playerId===attacker.account),bp=match?.participants.find(p=>p.playerId===target.account);
    const targetWanted=state.combat.isWanted(target.account,now);
    const isAcceptedHunter=state.combat.isAcceptedHunter(attacker.account,target.account,now);
    const isRetaliating=retaliation.get(`${attacker.account}/${target.account}`)!==undefined&&retaliation.get(`${attacker.account}/${target.account}`)!>now;
    
    // Open Season: every non-arena player can strike a RAMPAGING outlaw on sight outside grace!
    // For regular bounties, hunters must accept at the Bounty Board (isAcceptedHunter).
    const targetBounty=state.combat.bounties().find(b=>b.target===target.account);
    const isRampageTarget=targetWanted&&(state.combat.profile(target.account).streak.currentStreak>=5||(targetBounty?.civic??0)>0);
    const openSeasonHunt=isRampageTarget&&!a&&!b;
    const acceptedHunt=isAcceptedHunter||openSeasonHunt;

    // No Safe Harbor: outlaws are not protected in PLAZA_SAFE from authorized hunters, and authorized hunters are not blocked by plaza safe status when engaging an outlaw!
    const competitive=state.combat.newTermsVersion!==1;
    const targetProtected = targetZone === 'PLAZA_SAFE' && (competitive||!acceptedHunt);
    const attackerProtected = attackerZone === 'PLAZA_SAFE' && (competitive||(!acceptedHunt&&!isRetaliating));

    return isPlayerAttackAllowed({attacker:attacker.account,target:target.account,
      sameDimension:attacker.player.dimension.id===target.player.dimension.id,
      attackerProtected,targetProtected,
      ...(competitive?{competitive:true,wildernessPeace:eveningWindow(now).wildernessPeace,sameSocialTeam:state.teams.sameTeam(attacker.account,target.account),targetRespawnShielded:state.combat.respawnShieldUntil(target.account,now)!==undefined}:{}),
      targetWanted,acceptedHunt,gracePeriod:isBountyGracePeriod(now),retaliationExpires:retaliation.get(`${attacker.account}/${target.account}`),now,
      attackerInArena:attackerZone==='ARENA'||!!a,targetInArena:targetZone==='ARENA'||!!b,
      sameActiveArena:state.arena?.qualified===true&&a!==undefined&&a===b&&state.arena.canFight?.(attacker.player.id,target.player.id)===true,
      arenaOpponent:!!ap&&!!bp&&ap.team!==bp.team});
  };
  checkBountyCombat=(targetId:string,attackerId?:string)=>{
    if(!available(state)||!targetId||!attackerId)return false;
    const target=state.online.get(targetId),attacker=state.online.get(attackerId);
    if(!target||!attacker)return false;
    return policyAllowed(attacker,target,Date.now());
  };
  state.stop.push(()=>{checkBountyCombat=undefined;});
  const preHurtSupported=subscribe(before.entityHurt,event=>{
    if(event.hurtEntity?.typeId!=='minecraft:player')return;
    try{const target=state.online.get(event.hurtEntity.id);if(target&&state.combat.practiceTransportProtected(target.account)){event.cancel=true;return;}}
    catch(error){event.cancel=true;state.lastError=String(error);return;}
    if(isSafeCivicArenaMagicSource(event.damageSource)&&available(state)&&state.classify?.(event.hurtEntity)==='ARENA'&&
      state.arena?.qualified===true&&state.arena.allowPotionDamage?.(event.hurtEntity.id)===true){
      const magicAttacker=resolveAttackingPlayer(event.damageSource);
      if(!magicAttacker||magicAttacker.isValid!==false)return;
    }
    const attackerPlayer=resolveAttackingPlayer(event.damageSource);
    if(!attackerPlayer)return;
    const target=state.online.get(event.hurtEntity.id),attacker=state.online.get(attackerPlayer.id);
    try{
      if(!available(state)||!target||!attacker||encounterFailures.has(target.account)||encounterFailures.has(attacker.account)||!policyAllowed(attacker,target,Date.now())){
        event.cancel=true;
        if(attacker?.player.isValid){
          try{
            attacker.player.playSound('item.shield.block',{pitch:0.8,volume:0.5});
            writeHudOnce(attacker.player,'§c[Protected] Combat not authorized with this player.§r',{priority:'critical',ticks:40});
          }catch{}
        }
      }
    }catch(error){event.cancel=true;state.lastError=String(error);}
  });
  subscribe(after.entityHurt,event=>{
    if(!available(state)||!state.classify||event.damage<=0)return;
    const attackerPlayer=resolveAttackingPlayer(event.damageSource);
    const target=state.online.get(event.hurtEntity?.id),hunter=attackerPlayer?state.online.get(attackerPlayer.id):undefined;
    if(!target||!hunter||target.account===hunter.account||target.player.dimension.id!==hunter.player.dimension.id)return;
    const targetZone=state.classify(target.player),hunterZone=state.classify(hunter.player);
    if(targetZone==='ARENA'||hunterZone==='ARENA')return;
    const now=Date.now();if(!policyAllowed(hunter,target,now))return;
    const hunterLife=gateway.read<{sequence:number;dead:boolean}>(`combat:life:${hunter.account}`),targetLife=gateway.read<{sequence:number;dead:boolean}>(`combat:life:${target.account}`);
    if(!hunterLife||!targetLife||hunterLife.dead||targetLife.dead)return;
    try{
      if(state.combat.newTermsVersion!==1)state.combat.breakRespawnShield(hunter.account,hunterLife.sequence,now);
      if(testStreakTier(hunter.player)||testStreakTier(target.player)){
        testHitUntil.set(target.account,{hunter:hunter.account,targetLife:targetLife.sequence,expires:now+10_000});
        return; // Use actual native effects without creating a financial combat-log encounter.
      }
      testHitUntil.delete(target.account);
      if(targetZone==='WILDERNESS'&&hunterZone==='WILDERNESS')state.combatLog?.coordinator.acceptedHit(hunter.account,target.account);
      const episode=state.combat.newTermsVersion!==1&&targetZone==='WILDERNESS'&&hunterZone==='WILDERNESS'&&!eveningWindow(now).huntPaused?
        state.combat.acceptedHunts(hunter.account,now).find(hunt=>hunt.target===target.account)?.episode:undefined;
      encounters.hit(hunter.account,target.account,hunterLife.sequence,targetLife.sequence,now,episode);
    }catch(error){encounterFailures.add(hunter.account);encounterFailures.add(target.account);state.lastError=String(error);console.warn(`[ECONOMY_COMBAT] Encounter evidence fenced: ${String(error)}`);return;}
    retaliation.set(`${target.account}/${hunter.account}`,now+10000);
    const competitive=state.combat.newTermsVersion!==1,huntPaused=competitive?eveningWindow(now).huntPaused:isBountyGracePeriod(now);
    if(competitive||!huntPaused)tags.set(target.account,{hunter:hunter.account,hunterLife:hunterLife.sequence,targetLife:targetLife.sequence,hunterDimension:hunter.player.dimension.id,targetDimension:target.player.dimension.id,expires:now+10000});
    if(!huntPaused){
      ensureAcceptedHunt(state,hunter.account,target.account,now);
      try{if(state.combat.recordHunterHit(target.account,hunter.account,event.damage,now,targetZone==='WILDERNESS'&&hunterZone==='WILDERNESS'))combatEffects.pump(target.account,now);}
      catch(error){state.lastError=String(error);console.warn(`[ECONOMY_COMBAT] Adrenaline held: ${String(error)}`);}
    }
  });
  const reportKillCredit=(event:DeathEvidence,credit:KillCredit)=>{
    if(credit.eligible||!event.killer||event.killer===event.victim||!credit.reason)return;
    const hunter=[...state.online.values()].find(binding=>binding.account===event.killer)?.player;
    if(!hunter?.isValid)return;
    const victim=name(state,event.victim);
    const until=credit.until;
    const minutes=until===undefined?undefined:Math.max(0,Math.ceil((until-Date.now())/60_000));
    const reasons:Record<NonNullable<KillCredit['reason']>,string>={
      NOT_LAUNCHED:'The Competitive season has not launched.',
      UNVERIFIED:'The server could not verify this kill.',
      ARENA_OR_OTHER_ZONE:'Only wilderness kills count.',
      TEST_DEATH:'Test deaths do not count.',
      NO_OPPONENT:'No eligible opponent was recorded.',
      SAME_TEAM:`${victim} is on your team.`,
      FORMER_TEAMMATE:`${victim} is a recent former teammate.`,
      PEACE:'Wilderness peace is active.',
      RECENT_VICTIM:minutes?
        `You already got credit for ${victim} in the last 30 minutes. Next eligible in ${minutes} min.`:
        `You already got credit for ${victim} in the 30-minute window at the time of this kill.`,
    };
    try{hunter.sendMessage(`${tone('warning','Kill not counted')} · ${reasons[credit.reason]}`);}
    catch(error){console.warn(`[ECONOMY_COMBAT] Kill credit notice failed: ${String(error)}`);}
  };
  const dieSupported=subscribe(after.entityDie,event=>{
    const testTarget=testStreakTier(event.deadEntity);
    if(testTarget)clearTestStreak(event.deadEntity.id);
    if(!available(state)||!state.classify)return;
    const target=state.online.get(event.deadEntity?.id);if(!target)return;
    state.combatLog?.coordinator.confirmedOrdinaryDeath(target.account);
    const targetZone=state.classify(target.player);
    if(targetZone==='ARENA'||state.combat.isArenaAdmitted(target.account)){
      try{encounters.clear(target.account);state.combat.recordArenaDeath(target.account,Date.now());tags.delete(target.account);}
      catch(error){state.lastError=String(error);console.warn(`[ECONOMY_COMBAT] Arena death recovery held: ${String(error)}`);}
      return;
    }
    if(state.combat.newTermsVersion===1)cleanupPlayerBountyCompasses(target.player);
    try{
      const life=gateway.read<{sequence:number;dead:boolean}>(`combat:life:${target.account}`);if(!life||life.dead)return;
      const killerPlayer=resolveAttackingPlayer(event.damageSource);
      const killer=killerPlayer?state.online.get(killerPlayer.id):undefined,tag=tags.get(target.account),now=Date.now();
      const direct=killer&&killer.player.dimension.id===target.player.dimension.id?killer.account:undefined;
      const consequence=state.combatLog?.recovery.read(target.account);
      const forced=consequence?.phase==='EXECUTING'&&consequence.executionEntityId===target.player.id&&consequence.lifeSequence===life.sequence;
      const competitive=state.combat.newTermsVersion!==1;
      const attributed=forced?((competitive||state.combat.isAcceptedHunter(consequence.opponentAccountId,target.account,now))?consequence.opponentAccountId:undefined):
        direct??validHunterAttribution(tag&&tag.targetLife===life.sequence?{hunter:tag.hunter,expires:tag.expires,dimension:tag.targetDimension}:undefined,now,target.player.dimension.id);
      if(attributed&&!competitive)ensureAcceptedHunt(state,attributed,target.account,now);
      const killerLifeSequence=attributed?(tag?.hunter===attributed&&tag.targetLife===life.sequence?tag.hunterLife:gateway.read<{sequence:number}>(`combat:life:${attributed}`)?.sequence):undefined;
      const testHit=testHitUntil.get(target.account);
      testHitUntil.delete(target.account);
      const recentlyTested=testHit?.targetLife===life.sequence&&now<testHit.expires&&(!direct||direct===testHit.hunter);
      const testing=!forced&&(recentlyTested||testTarget||testStreakTier(killer?.player)||
        (attributed?testStreakTier([...state.online.values()].find(binding=>binding.account===attributed)?.player):undefined));
      state.combat.pendingDeath({victim:target.account,killer:attributed,...(killerLifeSequence?{killerLifeSequence}:{}),lifeSequence:life.sequence,now,...(testing?{testDeath:true}:{}),wilderness:forced||targetZone==='WILDERNESS',serverVerified:!encounterFailures.has(target.account)&&(!attributed||!encounterFailures.has(attributed)),...(attributed?{encounter:encounters.evidence(target.account,attributed,now)}:{})});
      tags.delete(target.account);encounters.clear(target.account);state.combat.resolvePendingDeaths(undefined,reportKillCredit);
      if(forced&&state.combatLog)state.combatLog.coordinator.acknowledge(combatLogRequest(consequence),{death:true,financial:true});
      if((!competitive&&attributed) || !state.combat.isWanted(target.account, now)){
        // Both rosters are still covered, but a player whose scan already completed is not scanned a
        // second time; an incomplete scan (unreadable slot) is retried by the next roster as before.
        const cleaned=new Set<string>(),filter={target:target.account};
        const clean=(p:Player)=>{
          let id:string|undefined;try{id=p.id;}catch{id=undefined;}
          if(id!==undefined&&cleaned.has(id))return;
          if(cleanupPlayerBountyCompassesReport(p,filter).complete&&id!==undefined)cleaned.add(id);
        };
        for(const b of state.online.values())clean(b.player);
        for(const p of gameplayPlayers())clean(p);
      }
    }catch(error){state.lastError=String(error);console.warn(`[ECONOMY_COMBAT] Pending death resolution fenced: ${String(error)}`);}
  });
  state.deathProducer=preHurtSupported&&dieSupported&&typeof after.entityHurt?.subscribe==='function';
  const samples=new Map<string,TrackingSample>();
  const nearbyAlerts=new Map<string,NearbyHunterAlert>();
  const trackerTick=(now:number)=>{
    const active=[...state.online.values()];
    const byAccount=new Map(active.map(binding=>[binding.account,binding.player]));
    const trackedTargets=new Set<string>();
    for(const binding of active){
      const hunter=binding.player;
      if(!hunter.isValid)continue;
      // Skip all bounty display work for hunters with no selected hunt.
      const selection=trackingSelection(hunter);
      if(!selection)continue;
      if(state.combat.isArenaAdmitted(binding.account)||state.gateway.read(`arena:respawn:${binding.account}`)!==undefined||state.gateway.read(`arena:queue:${binding.account}`)!==undefined){
        clearHudDirection(hunter.id,'bounty');continue;
      }
      const targetAccount=selection.target;
      if(!trackingAuthorized(state,binding.account,selection,now)){
        // Authorization ended (expiry, revocation, settlement or a new episode): stop and forget readings.
        stopTracking(hunter);
        try{hunter.sendMessage(`§7[Hunt] Tracking ended: the hunt on ${name(state,targetAccount)} is no longer active.`);}catch{}
        continue;
      }
      trackedTargets.add(targetAccount);
      const paused=state.combat.newTermsVersion!==1?eveningWindow(now).huntPaused:isBountyGracePeriod(now),target=byAccount.get(targetAccount);
      const liveDimension = !paused && target?.isValid ? target.dimension.id : undefined;
      if (liveDimension && target) {
        const interval=(testStreakTier(target)??state.combat.profile(targetAccount).streak.currentStreak)>=7?5000:30000;
        const previous=samples.get(targetAccount);
        if(!previous||now-previous.time>=interval)samples.set(targetAccount,{time:now,location:{...target.location},dimension:liveDimension});
      }
      const sample=samples.get(targetAccount),targetName=name(state,targetAccount);
      let view=trackingViews.get(hunter.id);
      if(!view||view.target!==targetAccount||view.episode!==selection.episode)trackingViews.set(hunter.id,view=new HunterTrackingView(targetAccount,selection.episode));
      const hunterDimension=hunter.dimension.id;
      let row:string;
      if(paused)row=formatTrackingRow({kind:'paused'});
      else if(!target?.isValid)row=formatTrackingRow({kind:'offline',targetName});
      else if(liveDimension){
        // Dimension and notices update independently of the authorized coordinate sampling.
        const transition = view.observeDimension(liveDimension, hunterDimension, targetName, sample);
        if (transition && showScreenNotice(hunter, transition, 80)) view.noticeShown();
        if (liveDimension !== hunterDimension) row = formatTrackingRow({kind:'elsewhere',targetName,dimension:liveDimension});
        else if (!sample || sample.dimension !== liveDimension) row = formatTrackingRow({kind:'locating',targetName});
        else {
          let yaw=NaN;try{yaw=hunter.getRotation().y;}catch{}
          row=formatTrackingRow({kind:'reading',hunter:hunter.location,yaw,sample,now});
        }
      } else row=formatTrackingRow({kind:'offline',targetName});
      setHudDirection(hunter.id,'bounty',row,40);
      if(!paused&&target?.isValid&&target.dimension.id===hunter.dimension.id&&
        isBountyCombatAllowed(target.id,hunter.id)&&state.classify?.(hunter)!=='ARENA'&&state.classify?.(target)!=='ARENA'&&!state.combat.isArenaAdmitted(binding.account)&&!state.combat.isArenaAdmitted(targetAccount)){
        try{
          // No golden-heart estimate: until the remaining shield is observable,
          // an absorption-bearing player does not produce a low-total-health trail.
          if(!target.getEffect('absorption')){
            const health=target.getComponent('minecraft:health');
            const sense=evaluateExecutionerSense({targetAccountId:targetAccount,viewerAccountId:binding.account,hasActiveLicenseOnTarget:true,targetCurrentHp:health?.currentValue??NaN});
            if(sense.shouldEmitParticles)spawnExecutionerParticles(hunter,{x:target.location.x,y:target.location.y+.1,z:target.location.z});
          }
        }catch{/* Missing health/private-particle capability cannot expose a public trail. */}
      }
      if(!paused&&target?.isValid&&target.dimension.id===hunter.dimension.id&&
        (target.location.x-hunter.location.x)**2+(target.location.z-hunter.location.z)**2<=150**2){
        const alert = nextNearbyHunterAlert(nearbyAlerts.get(targetAccount), now);
        if (alert) {
          nearbyAlerts.set(targetAccount, alert);
          if (alert.lastBeep === now) {
            try { target.playSound('random.orb',{pitch:0.5,volume:0.35}); } catch {}
          }
          try { target.sendMessage('§c[Hunt] An accepted bounty hunter is nearby.'); } catch {}
        }
      }
    }
    for(const key of samples.keys())if(!trackedTargets.has(key))samples.delete(key);
    for(const key of nearbyAlerts.keys())if(!byAccount.has(key))nearbyAlerts.delete(key);
    for(const id of trackingViews.keys())if(!active.some(binding=>binding.player.id===id))trackingViews.delete(id);
  };
  const passives=new StreakPassives();
  let lastLotteryFailure:string|undefined;
  let nextStaffFundingCheck=0;
  const interval=system.runInterval(()=>{
    if(!available(state))return;
    try { notifyTreasuryOperators(gameplayPlayers(),platform.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0,Date.now()); }
    catch(error) { console.warn(`[Treasury monitor] ${String(error)}`); }
    try{
      state.evening.tick();
      if(state.weekly.launch()){
        const treasuryNow=Date.now();
        if(treasuryNow>=nextStaffFundingCheck){
          nextStaffFundingCheck=treasuryNow+60_000;
          notifyStaffFunding(state,gameplayPlayers(),treasuryNow);
        }
        const refill=state.staffReserve.tick(treasuryNow);
        if(refill.notice)for(const player of gameplayPlayers())if(player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator)player.sendMessage(`§e[Treasury] ${refill.notice}`);
      }
      state.combat.settleSavedArenaOutcomes(Date.now());
      for(const matchId of new Set(state.combat.pendingArenaSpawnCleanup().map(row=>row.matchId)))announceCommittedArenaResult(state,matchId,Date.now());
      for(const record of state.combat.pendingPracticeReturns().slice(0,8)){
        try{state.arena?.returnPractice?.(record);}catch(error){state.lastError=String(error);/* Protected pending state retains the exact return without native death or item replay. */}
      }
      for(const player of gameplayPlayers().slice(0,256))if(!state.online.has(player.id))online(player,false);
      let lotteryFailure: string | undefined;
      try {
        state.lottery.tick(Date.now());
      } catch (error) {
        // Continue unrelated work only after proving that the shared ledger is
        // still usable. An uncertain publication must hold all financial work.
        if (!state.gateway.ready) throw error;
        lotteryFailure = String(error);
        if(lotteryFailure!==lastLotteryFailure)console.warn(`[ECONOMY_FINANCE] Lottery held: ${lotteryFailure}`);
      }
      lastLotteryFailure=lotteryFailure;
      state.combat.resolvePendingDeaths(undefined,reportKillCredit);
      state.combat.settleExpired(Date.now());
      for(const auction of platform.engine.getLedger().auctions.values())if(auction.status==='OPEN'&&Date.now()>=(auction.settlementEpochMs??auction.endEpochMs)){
        const result=platform.engine.settleCrownAuction(auction.id);if(!result.ok)throw Error(result.error.message);
      }
      state.weekly.fundCharters(Date.now());
      // Read-only prechecks skip the full ledger audit when there is nothing to open or advance.
      // Evening state was already advanced by state.evening.tick() earlier in this pass.
      if(platform.engine.crownAuctionOpenDue())platform.engine.openCrownAuction();
      if(!state.combat.arenaQueueIdle()&&state.arena?.qualified){
        const tickNow=Date.now();
        const beforeLobby=state.combat.arenaLobby(tickNow);
        if(beforeLobby&&tickNow<beforeLobby.expiresAt&&beforeLobby.joined.length<beforeLobby.needed){
          try{announceOnce(state,formatColosseumLobbyOpenedNotice({
            lobbyGeneration:beforeLobby.generation,isPublic:true,kind:beforeLobby.kind,mode:beforeLobby.mode,
            hostName:name(state,beforeLobby.host),stakeCoins:beforeLobby.stake,
          }),tickNow,beforeLobby.expiresAt+15*60_000);}catch{/* The queue can advance without chat. */}
        }
        const queueEligible=(id:string)=>
          beforeLobby?.kind==='FFA'||beforeLobby?.kind==='CASUAL'?state.arena?.practiceEligible?.(id,false)===true:
          state.arena?.eligible(id)===true;
        const expiringRanked=beforeLobby?.kind==='RANKED'&&tickNow>=beforeLobby.expiresAt?beforeLobby:undefined;
        const preRefund=expiringRanked?.joined.map(id=>({
          id,coins:state.gateway.engine.getAccount(id)?.coins,
        }));
        const nextMatch=state.combat.advanceArenaQueue(tickNow,queueEligible);
        if(nextMatch){
          const match=state.gateway.read<ColosseumMatch>(`arena:match:${nextMatch}`)??state.combat.matches().find(m=>m.matchId===nextMatch);
          if(match)void Promise.resolve(state.arena.admit(match)).catch(error=>{state.lastError=String(error);console.warn(`[Arena queue] Admission recovery held: ${String(error)}`);});
        }else if(beforeLobby&&tickNow>=beforeLobby.expiresAt&&!state.combat.arenaLobby(tickNow)&&!state.combat.reservedArenaMatchId()){
          try{
            const publicOpenId=`colosseum:lobby:${beforeLobby.generation}:OPEN`;
            const refunded=!!expiringRanked?.stake&&!!preRefund?.length&&preRefund.every(({id,coins})=>
              coins!==undefined&&state.gateway.engine.getAccount(id)?.coins===coins+expiringRanked.stake!);
            announceOnce(state,formatColosseumCancelledNotice({
              lobbyOrMatchId:String(beforeLobby.generation),kind:beforeLobby.kind,mode:beforeLobby.mode,
              previouslyAnnounced:townNoticeWasClaimed(world,tickNow,publicOpenId),authoritativeRefundVerified:refunded,
            }),tickNow,beforeLobby.expiresAt+15*60_000);
          }catch{/* Missing chat evidence cannot hold the next lobby. */}
          state.arena.notifyCancellation?.(beforeLobby.joined,'Lobby expired without enough fighters');
        }
      }
      const now=Date.now(),window=eveningWindow(now),clockNotices=state.evening.notices().slice(0,8);
      const launchRecord=state.weekly.launch();
      const weeklyActive=Boolean(launchRecord&&now>=launchRecord.firstWeekStartAt);
      try{announceGazeboDeadlines(state,now,window,Boolean(launchRecord));}
      catch{/* An unreadable clock or notice store cannot interrupt finance. */}
      try{announceScheduledTownResults(state,now);}
      catch{/* An unreadable notice store cannot interrupt finance. */}
      if(clockNotices.length){
        try{
          announceEveningChat(state,now,window,weeklyActive,clockNotices);
          state.evening.acknowledgeNotices(clockNotices.map(n=>n.id),now);
        }catch{/* The saved notice expires on its original schedule if the chat store stays unavailable. */}
      }
      for(const notice of state.lottery.pendingNotices().slice(0,4))broadcastReward(state,state.lottery.takeNotice(notice.id,Date.now()));
      trackerTick(now);
      const shown=new Set<string>();
      for(const encounter of liveCounters(now)){
        const seconds=Math.ceil((encounter.lastHitAt+COUNTER_WINDOW-now)/1000),clock=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
        for(const binding of state.online.values()){
          if(shown.has(binding.account))continue;
          const line=binding.account===encounter.initiator?`${name(state,encounter.defender)} can turn the tables · ${clock}`:
            binding.account===encounter.defender?`Turn the tables: kill ${name(state,encounter.initiator)} · ${clock}`:undefined;
          if(line){writeHudOnce(binding.player,line,{priority:'critical',ticks:21});shown.add(binding.account);}
        }
      }
      for(const [key,tag] of tags)if(tag.expires<=now)tags.delete(key);
      for(const [key,tag] of testHitUntil)if(tag.expires<=now)testHitUntil.delete(key);
      for(const [key,expiry] of retaliation)if(expiry<=Date.now())retaliation.delete(key);
      for(const binding of state.online.values()){
        const p=binding.player;if(!p?.isValid)continue;
        const lost=state.gateway.read<{life:number;amount:number;target:string}>('combat:counter_notice:'+binding.account);
        if(lost&&p.getDynamicProperty('economy:counter_notice_life')!==lost.life){
          p.sendMessage(`${name(state,lost.target)} turned the tables: you paid ${lost.amount} coins and lost your hunt. Re-accept from !bounty for 2 coins.`);
          p.setDynamicProperty('economy:counter_notice_life',lost.life);
        }
        const won=state.gateway.read<{hunter:string;amount:number;life:number;heal:boolean}>('combat:counter_won:'+binding.account);
        if(won){
          const receipt=JSON.stringify([won.hunter,won.life]);
          if(p.getDynamicProperty('economy:counter_won')!==receipt){
            p.sendMessage(`You turned the tables on ${name(state,won.hunter)}. Award: ${won.amount} coins${won.heal?' and a 3-heart heal':''}. Their hunt on you ended.`);
            p.setDynamicProperty('economy:counter_won',receipt);
          }
        }
        // Compasses are retired: an accepted hunt is tracked from the Bounties NPC whatever its
        // delivery status, so no new compass is delivered. Held compasses carry no entitlement
        // (acceptance, payment and issuance records stay authoritative and untouched) and are
        // removed once per session; an incomplete scan is retried on the next pass.
        if(!compassesRetired.has(p.id)&&cleanupPlayerBountyCompassesReport(p).complete)compassesRetired.add(p.id);
        const phoenixLease=state.phoenix.arm(binding.account,Date.now())??state.phoenix.current(binding.account);
        if(phoenixLease?.changedAt!==undefined&&now<phoenixLease.changedAt+DAY_MS){
          const status=phoenixLease.spentReason??(state.phoenix.authorized(binding.account)?'ARMED':undefined);
          if(status)try{
            announceOnce(state,formatPhoenixStatusNotice({status,accountId:binding.account,leaseId:phoenixLease.id}),now,phoenixLease.changedAt+DAY_MS);
          }catch{/* A private chat failure does not change the saved charge. */}
        }
        combatEffectsFor(p).maintain();
        combatEffects.pump(binding.account,Date.now());
        const prof=state.combat.profile(binding.account);
        const zone=state.classify?.(p);
        passives.update(p,testStreakTier(p)??prof.streak.currentStreak,zone==='ARENA'||state.combat.isArenaAdmitted(binding.account),zone!==undefined);
        const wanted=state.combat.isWanted(binding.account,Date.now());
        const isCombatTagged=combatTagUntil(binding.account)>Date.now();
        const arenaMatch=prof.arenaMatch;
        let expectedNameTag=p.name;
        if(wanted){
          if(prof.streak.currentStreak>=5)expectedNameTag=`§4§l[RAMPAGE 🔥] §r§c${p.name}`;
          else {
            const b = state.combat.bounties().find(entry => entry.target === binding.account);
            const total = b ? (b.civic + b.contributions.reduce((sum, c) => sum + c.amount, 0)) : 50;
            expectedNameTag=`§c[WANTED ${total}c] §f${p.name}`;
          }
        }else if(arenaMatch){
          expectedNameTag=`§b[GLADIATOR] §f${p.name}`;
        }else if(isCombatTagged){
          expectedNameTag=`§c⚔ §f${p.name} §c⚔`;
        }
        if(state.weekly.launch()){
          const member=state.teams.member(binding.account),team=member.teamId?state.teams.team(member.teamId):undefined;
          const statuses:string[]=[];
          if(wanted)statuses.push(prof.streak.currentStreak>=5?'§cRAMPAGE':`§cWANTED ${state.combat.bounties().filter(b=>b.target===binding.account).reduce((sum,b)=>sum+b.civic+b.contributions.reduce((total,c)=>total+c.amount,0),0)}c`);
          if(arenaMatch)statuses.push('§bGLADIATOR');if(isCombatTagged)statuses.push('§cIN COMBAT');
          const shield=state.combat.respawnShieldUntil(binding.account,Date.now());if(shield)statuses.push(`§aSHIELD ${Math.max(1,Math.ceil((shield-Date.now())/1000))}s`);
          expectedNameTag=composeCompetitionIdentity(p.name,team?.tag,state.weekly.selectedTitle(binding.account,Date.now()),statuses);
        }
        if(p.nameTag!==expectedNameTag)try{p.nameTag=expectedNameTag;}catch{}
      }
      state.lastError=lotteryFailure;
    }catch(error){state.lastError=String(error);console.warn(`[ECONOMY_FINANCE] Service held: ${String(error)}`);}
  },20);state.stop.push(()=>system.clearRun(interval));
}
export function setFinancialCombatPort(port:ArenaAdmissionPort|undefined,classify:(player:Player)=>'PLAZA_SAFE'|'ARENA'|'WILDERNESS'):void {
  if(!installed)return;installed.arena=port;installed.classify=player=>{const zone=classify(player);return zone==='ARENA'?zone:townAt(player.dimension.id,player.location)?'PLAZA_SAFE':zone;};
}
export function resetFinancialGameplayForTesting():void {
  for(const stop of installed?.stop??[])try{stop();}catch{}
  installed=undefined;
  resetBountyTrackingForTesting();
}
function financialError(player:Player,error:unknown):void {if(player.isValid)player.sendMessage(`§c[Bank] ${error instanceof Error?error.message:String(error)}`);}
function leaveArenaPractice(state:Installed,player:Player,account:string):void {
  if(!player.isValid||!gameplayPlayers().some(p=>p===player)||state.platform.account(player)!==account)throw Error('Practice exit session changed');
  const match=state.combat.matches().find(m=>m.matchId===state.combat.profile(account).arenaMatch);
  if(match){
    if(match.readyProtocol===1&&state.arena?.leaveBeforeFight?.(account))return;
    if(match.kind!=='CASUAL'&&match.kind!=='FFA')throw Error('A ranked match cannot use the safe practice exit');
    if(!state.arena?.withdrawPractice)throw Error('Practice exit recovery is unavailable');state.arena.withdrawPractice(account);
    player.sendMessage('§a[Practice] Participation ended. Your verified entryway return is being completed.');
  }else if(state.combat.isPracticeReturnPending(account)){
    const record=state.combat.pendingPracticeReturns().find(r=>r.accountId===account);if(record)state.arena?.returnPractice?.(record);
    player.sendMessage('§e[Practice] Your saved return remains protected until its native readback succeeds.');
  }else{state.combat.cancelQueue(account,Date.now());state.arena?.syncHud?.();player.sendMessage('§a[Colosseum] Waiting queue cancelled. Any reserved stake is refunded.');}
}

function nextMegaDrawEpoch(megaWeek:MegaWeekStatus):number {
  if(megaWeek.phase==='OPEN'||megaWeek.phase==='AWAITING_FUNDING'||megaWeek.phase==='SALES_CLOSED'){
    return megaWeek.currentWeek.drawTargetEpochMs;
  }
  return computeMegaRoundSchedule(megaWeek.currentWeek.roundEndEpochMs+1).drawTargetEpochMs;
}
async function showDailyResultsFlow(player:Player,view:DailyLotteryView,valid:()=>boolean):Promise<boolean> {
  for(let step=0;step<20&&valid();step++){
    const choice=await showMenu(player,lotteryResultsSpec(view));
    if(!valid()||choice.kind!=='selected')return false;
    if(choice.id==='exit')return true;
    if(choice.id==='entries'){
      const entriesChoice=await showMenu(player,myEntriesSpec(view));
      if(!valid()||entriesChoice.kind!=='selected'||entriesChoice.id!=='exit')return false;
      continue;
    }
  }
  return false;
}

async function runMegaCommand(
  state:Installed,
  player:Player,
  account:string,
  atService:()=>boolean,
  fromDaily=false
):Promise<'back'|'closed'> {
  const now=Date.now();
  state.lottery.tick(now);
  const round=state.lottery.mega();
  const freeTreasury=state.platform.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0;
  const megaWeek=getMegaWeekStatus(round,freeTreasury,now);
  if(!round||round.status!=='OPEN'||!isMegaSalesWindowOpen(round,now)){
    if(!SessionManager.acquire(player,'mega_lottery_menu')){
      player.sendMessage('§e[Mega Lottery] You already have an open menu.');
      return 'closed';
    }
    const token=SessionManager.token(player);
    try{
      const priorNote=round&&round.roundId!==megaWeek.currentWeek.roundId
        ?(round.status==='DRAWN'
          ?`Last week (${round.roundId}): ${MEGA_PRIZE_COINS}c draw completed.`
          :round.status==='CANCELLED'
            ?`Last week (${round.roundId}): Cancelled (100% refunded).`
            :undefined)
        :undefined;
      const status=megaWeek.phase==='DRAWN'
        ?`This draw has finished (${MEGA_PRIZE_COINS}c prize). Check your bank account for winnings.`
        :megaWeek.phase==='CANCELLED'
          ?'This round closed without enough buyers. Refunds go to the original buyers.'
          :megaWeek.phase==='SALES_CLOSED'
            ?'Ticket sales are closed for this week’s draw (Saturday 22:00 Chicago).'
            :megaWeek.phase==='AWAITING_FUNDING'
              ?(megaWeek.missingCoins>0
                ?`Awaiting ${megaWeek.missingCoins} more coins in Royal Treasury (${megaWeek.freeTreasuryCoins}/${MEGA_PRIZE_COINS}c backed) before Saturday 12:00 Chicago.`
                :`${MEGA_PRIZE_COINS}c backed in Royal Treasury; opening for this week before Saturday 12:00 Chicago.`)
              :`Skipped this week: ${MEGA_PRIZE_COINS}c Royal Treasury backing missed the Saturday 12:00 Chicago cutoff (next window opens Sunday 00:00).`;
      const nextDrawLine=`Next eligible draw: ${chicagoTime(nextMegaDrawEpoch(megaWeek))}`;
      const choice=await showMenu(player,{
        area:'Saturday Mega Lottery',
        theme:'crown',
        body:priorNote?[status,nextDrawLine,priorNote]:[status,nextDrawLine],
        buttons:[],
        exit:fromDaily?'back':'close'
      });
      return fromDaily&&player.isValid&&SessionManager.isCurrent(player,token)&&
        choice.kind==='selected'&&choice.id==='exit'?'back':'closed';
    }finally{
      if(SessionManager.isCurrent(player,token))SessionManager.release(player);
    }
  }

  const initialRoundId=round.roundId;
  const initialEntries=round.accountTicketCounts[account]??0;
  const initialAccount=state.platform.engine.getAccount(account);
  if(!initialAccount)throw Error('Bank account not found');
  const shownBalance=initialAccount.coins;
  const sequence=state.gateway.nextSequence(`mega:${account}`);

  return openMegaLotteryMenu(player,{
    roundState:round,
    userTickets:initialEntries,
    playerBalance:shownBalance,
    exit:fromDaily?'back':'close',
    onBuyTickets:async count=>{
      try{
        if(!atService()||!validPlayer(state,player,account))throw Error('Bank/player state changed');
        if(!Number.isSafeInteger(count)||count<1||count>MEGA_MAX_TICKETS_PER_ACCOUNT)throw Error('Invalid Mega ticket count');
        const debitNow=Date.now();
        const latest=state.lottery.mega();
        const latestAccount=state.platform.engine.getAccount(account);
        const latestBalance=latestAccount?.coins;
        if(!latest||latest.status!=='OPEN'||!isMegaSalesWindowOpen(latest,debitNow))throw Error('Mega Lottery sales are closed');
        const latestEntries=latest.accountTicketCounts[account]??0;
        if(latest.roundId!==initialRoundId||latestEntries!==initialEntries||latestBalance!==shownBalance){
          throw Error('Mega round, balance or entries changed. Reopen to review');
        }
        if(latestEntries+count>MEGA_MAX_TICKETS_PER_ACCOUNT)throw Error('Exceeds maximum Mega tickets for this round');
        const cost=count*MEGA_TICKET_PRICE_COINS;
        if(latestBalance<cost)throw Error('Not enough available coins for these entries');
        state.lottery.buyMega(account,count,sequence,debitNow);
        return {success:true};
      }catch(error){
        return {success:false,error:error instanceof Error?error.message:String(error)};
      }
    }
  });
}

export async function handleFinancialCommand(player:Player,command:string,atService:()=>boolean=()=>true):Promise<boolean> {
  const cmd=command.toLowerCase().trim();
  if(!['!daily','!lottery','!mega','!bounty','!bounties','!trophies','!arena','!colosseum','!leavepractice','!slayer','!glory','!treasury','!profile','!auction','!auctionclaims','!team','!teams','!crowns','!teamcache'].includes(cmd))return false;
  const state=installed;
  if(cmd==='!leavepractice'&&state){try{leaveArenaPractice(state,player,state.platform.account(player));}catch(error){financialError(player,error);}return true;}
  if(!state||!available(state)){if(player.isValid)player.sendMessage('§c[Economy] Service unavailable: bank commissioning, health or financial gateway is not ready.');return true;}
  try{
    const account=state.platform.account(player);if(!validPlayer(state,player,account))return true;
    if(cmd==='!profile'){
      if(!SessionManager.acquire(player,'profile')){player.sendMessage('Close your current menu and reopen your profile.');return true;}
      const token=SessionManager.token(player);
      try{await showProfile(player,state,{kind:'player',id:account},()=>SessionManager.isCurrent(player,token)&&validPlayer(state,player,account));}
      finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
      return true;
    }
    if(['!team','!teams','!crowns','!teamcache'].includes(cmd)){
      await openTeamsMenu(player,state,()=>validPlayer(state,player,account),cmd==='!crowns'?'STANDINGS':cmd==='!teamcache'?'CACHES':'HOME');return true;
    }
    if(cmd==='!auction'||cmd==='!auctionclaims'){
      player.sendMessage('§eVisit the Lottery & Auctions host at the gazebo to bid or collect your auction winnings.');return true;
    }
    state.lottery.tick(Date.now());
    const openGloryStandings=async(exit:'close'|'back'='close',onBack?:()=>Promise<void>)=>{
      if(!validPlayer(state,player,account))return;
      const accounts=[...state.platform.engine.getLedger().accounts.values()].filter(account => !hasServerActorName(account.displayName));
      const records=accounts.map(a=>{
        const p=state.combat.profile(a.accountId);
        return {
          accountId:a.accountId,
          displayName:a.displayName,
          gloryElo:p.elo,
          wins:p.arenaWins,
          losses:p.arenaLosses,
          draws:p.arenaDraws,
          matchesPlayed:p.arenaWins+p.arenaLosses+p.arenaDraws,
        };
      });
      await openGloryEloLeaderboardMenu(player,records,{
        page:0,
        viewerAccountId:account,
        viewerName:state.platform.engine.getAccount(account)?.displayName??player.name,
        valid:()=>validPlayer(state,player,account),
        exit,
        ...(onBack?{onBack}:{}),
      });
    };
    if(cmd==='!slayer'){
      const accounts=[...state.platform.engine.getLedger().accounts.values()].filter(account => !hasServerActorName(account.displayName));
      const profile=async(id:string)=>{await showProfile(player,state,{kind:'player',id},()=>validPlayer(state,player,account));};
      await openSlayerLeaderboardMenu(player,accounts.map(a=>({...state.combat.profile(a.accountId).streak,accountId:a.accountId,displayName:a.displayName})),0,profile);
      return true;
    }
    if(cmd==='!glory'){
      await openGloryStandings('close');
      return true;
    }
    if(cmd==='!arena'||cmd==='!colosseum'){
      if(!state.arena?.qualified){player.sendMessage('§c[Colosseum] Service unavailable: native death, gravestone and respawn protection not qualified.');return true;}
      const nameOf=(id:string)=>sanitizePlayerDisplayName(state.platform.engine.getAccount(id)?.displayName??'Player');
      const lobbyIdentity=(lobby:ReturnType<CombatServices['arenaLobby']>)=>
        lobby?`${lobby.generation}:${lobby.kind}:${lobby.mode}:${lobby.stake??'free'}:${lobby.host}:${lobby.expiresAt}:${lobby.joined.join(',')}`:'none';
      const viewerStats=():ColosseumViewerStats|undefined=>{
        if(!validPlayer(state,player,account))return undefined;
        const acct=state.platform.engine.getAccount(account);
        const prof=state.combat.profile(account);
        return {
          elo:prof.elo,
          wins:prof.arenaWins,
          losses:prof.arenaLosses,
          draws:prof.arenaDraws,
          ...(acct?{balance:acct.coins}:{}),
        };
      };
      const canLeaveArena=():boolean=>{
        if(state.combat.isPracticeReturnPending(account))return true;
        const queue=state.gateway.read<{entries?:Array<{accountId:string}>}>('arena:queue');
        if(queue?.entries?.some(e=>e.accountId===account))return true;
        const matchId=state.combat.profile(account).arenaMatch;
        if(!matchId)return false;
        const match=state.gateway.read<ColosseumMatch>(`arena:match:${matchId}`);
        const phase=liveArenaClockSnapshot(matchId,Date.now())?.state??match?.state;
        return !!match&&((match.readyProtocol===1&&['QUEUED','STAGING'].includes(phase??''))||
          ((match.kind==='CASUAL'||match.kind==='FFA')&&['QUEUED','STAGING','ACTIVE'].includes(phase??'')))&&
          match.participants.some(p=>p.playerId===account&&!p.isEliminated&&!p.isWithdrawn&&!p.isDisconnected);
      };
      const ownerRankedResults=():readonly ColosseumAuditedResult[]=>{
        if(!validPlayer(state,player,account))return [];
        return state.combat.rankedHistory(account).map(entry=>{
          const allies=[nameOf(account),...entry.teammates.map(id=>nameOf(id))].join(' & ');
          const foes=entry.opponents.map(id=>nameOf(id)).join(' & ');
          return {
            matchId:entry.matchId,
            label:entry.label,
            kind:entry.kind,
            outcomeText:entry.outcomeText,
            participants:foes?[allies,foes]:entry.participants.map(id=>nameOf(id)),
            settledAtMs:entry.settledAtMs,
            stake:entry.stake,
            payout:entry.payout,
            eloDelta:entry.eloDelta,
          };
        });
      };
      const sameQuote=(a:ColosseumJoinQuote,b:ColosseumJoinQuote):boolean=>
        a.mode===b.mode&&a.stakeTier===b.stakeTier&&a.balance===b.balance&&a.viewerElo===b.viewerElo&&
        a.opponentElo===b.opponentElo&&a.lobbyId===b.lobbyId;
      let confirmedQuote:ColosseumJoinQuote|undefined;
      const computeRankedQuote=(mode:ColosseumMode,stakeTier:StakeTier):ColosseumJoinQuote=>{
        if(!validPlayer(state,player,account)||!state.arena?.qualified){
          return {mode,stakeTier,available:false,unavailableReason:'Player session or arena readiness changed.'};
        }
        const acct=state.platform.engine.getAccount(account);
        if(!acct)return {mode,stakeTier,available:false,unavailableReason:'Bank account unavailable.'};
        const balance=acct.coins,viewerElo=state.combat.profile(account).elo;
        if(!state.arena.eligible(account)){
          return {mode,stakeTier,balance,viewerElo,available:false,unavailableReason:'Player equipment or admission ineligible.'};
        }
        if(state.combat.profile(account).arenaMatch||state.combat.isPracticeReturnPending(account)||
          state.combat.pendingArenaSpawnCleanup().some(r=>r.accountId===account)){
          return {mode,stakeTier,balance,viewerElo,available:false,unavailableReason:'Finish your current match or recovery first.'};
        }
        if(state.combat.arenaBusy()){
          return {mode,stakeTier,balance,viewerElo,available:false,unavailableReason:'Match in progress. Wait for the arena to be free.'};
        }
        const now=Date.now(),lobby=state.combat.arenaLobby(now),lobbyId=lobbyIdentity(lobby);
        if(lobby){
          if(now>=lobby.expiresAt){
            return {mode,stakeTier,balance,viewerElo,lobbyId,available:false,unavailableReason:'The open lobby expired. Reopen to check the arena.'};
          }
          if(lobby.kind!=='RANKED'||lobby.mode!==mode||lobby.stake!==stakeTier){
            return {mode,stakeTier,balance,viewerElo,lobbyId,available:false,unavailableReason:'Another match is open. Join it or wait for it to finish.'};
          }
          if(lobby.joined.includes(account)){
            return {mode,stakeTier,balance,viewerElo,lobbyId,available:false,unavailableReason:'You are already in this lobby.'};
          }
          if(lobby.joined.length>=lobby.needed){
            return {mode,stakeTier,balance,viewerElo,lobbyId,available:false,unavailableReason:'This match is full.'};
          }
          const knownOpponent=mode==='1v1'&&lobby.joined.length===1?lobby.joined[0]:undefined;
          const opponentElo=knownOpponent?state.combat.profile(knownOpponent).elo:undefined;
          const opponentLabel=knownOpponent?nameOf(knownOpponent):undefined;
          return {
            mode,
            stakeTier,
            balance,
            available:true,
            viewerElo,
            ...(opponentElo!==undefined?{opponentElo,opponentLabel}:{}),
            lobbyId,
          };
        }
        return {mode,stakeTier,balance,available:true,viewerElo,lobbyId};
      };
      const rankedQuote:ColosseumQuoteProvider=(mode,stakeTier)=>{
        const quote=computeRankedQuote(mode,stakeTier);
        confirmedQuote=quote.available!==false?quote:undefined;
        return quote;
      };
      const rankedJoin=async(mode:ColosseumMode,stake:StakeTier)=>{
        const expected=confirmedQuote;
        confirmedQuote=undefined;
        if(!validPlayer(state,player,account)||!state.arena?.qualified)throw Error('Player session or arena readiness changed');
        if(!state.arena.eligible(account))throw Error('Player equipment or admission ineligible');
        const fresh=computeRankedQuote(mode,stake);
        if(fresh.available===false)throw Error(fresh.unavailableReason??'Arena entry is no longer available');
        if(fresh.balance!==undefined&&fresh.balance<stake){
          throw Error(`Insufficient available balance: Ranked ${mode} requires ${stake} coins (available: ${fresh.balance} coins).`);
        }
        if(!expected||!sameQuote(expected,fresh)){
          throw Error('Match quote or hosted lobby changed before commit. Reopen to review.');
        }
        const queued=state.combat.joinArena(account,mode,stake,state.gateway.nextSequence(`arena:${account}`),Date.now(),id=>state.arena!.eligible(id));
        if(queued.queued)state.arena?.syncHud?.();
        if(queued.matchId){
          const match=state.gateway.read<ColosseumMatch>(`arena:match:${queued.matchId}`)??state.combat.matches().find(m=>m.matchId===queued.matchId)!;
          await state.arena.admit(match);
        }
        player.sendMessage(queued.queued?'§a[Colosseum] Stake reserved in the lobby. It starts when full; if it does not fill in 60 seconds, your stake is refunded.':'§a[Colosseum] Lobby full. Stakes reserved; match staging.');
      };
      const openRankedHub=async():Promise<void>=>{
        if(!validPlayer(state,player,account)||!state.arena?.qualified)return;
        await openColosseumMainMenu(player,{
          viewer:viewerStats,
          valid:()=>validPlayer(state,player,account),
          quote:rankedQuote,
          onQueue:rankedJoin,
          auditedResults:ownerRankedResults,
          exit:'back',
          onBack:openAttendantMenu,
        });
      };
      const openAttendantMenu=async():Promise<void>=>{
        if(!validPlayer(state,player,account)||!state.arena?.qualified)return;
        await openArenaModes(player,{
          valid:()=>validPlayer(state,player,account),
          practiceAvailable:()=>state.arena?.practiceQualified===true,
          leavePractice:()=>leaveArenaPractice(state,player,account),
          canLeave:canLeaveArena,
          viewer:viewerStats,
          quote:rankedQuote,
          auditedResults:ownerRankedResults,
          busy:():ArenaBusyInfo|undefined=>{
            if(!state.combat.arenaBusy())return undefined;
            const reservedId=state.combat.reservedArenaMatchId();
            const candidate=(reservedId?state.gateway.read<ColosseumMatch>(`arena:match:${reservedId}`):undefined)??state.combat.matches()[0];
            if(!candidate||candidate.state==='SETTLED'){
              return {label:'Arena recovery',sides:[],state:'RECOVERY',canLeave:canLeaveArena(),canSpectate:false};
            }
            const kind:ArenaBusyInfo['kind']=candidate.kind==='FFA'?'FFA':candidate.kind==='CASUAL'?'CASUAL':'RANKED';
            const label=lobbyLabel(kind,candidate.mode as PracticeFormat);
            const teams=[...new Set(candidate.participants.map(p=>p.team))].map(team=>candidate.participants.filter(p=>p.team===team).map(p=>nameOf(p.playerId)));
            const member=candidate.participants.some(p=>p.playerId===account&&!p.isEliminated&&!p.isWithdrawn&&!p.isDisconnected);
            if(candidate.state==='CANCELLED'){
              return {label,sides:teams,kind,state:'CANCELLED',...(candidate.cancelReason?{cancelReason:candidate.cancelReason}:{}),member,canLeave:canLeaveArena(),canSpectate:false};
            }
            const now=Date.now();
            const snap=liveArenaClockSnapshot(candidate.matchId,now);
            const liveState=snap?.state??candidate.state;
            const left=snap?.timeLeftMs??liveMatchTimeLeftMs(candidate.matchId,now);
            return {
              label,
              sides:teams,
              kind,
              state:liveState,
              member,
              canLeave:canLeaveArena(),
              ...(left!==undefined?{timeLeftMs:left}:{}),
              ...(snap?.countdownMs!==undefined?{countdownMs:snap.countdownMs}:{}),
              ...(snap?.checkpoint?{checkpoint:snap.checkpoint}:{}),
            };
          },
          lobby:()=>{
            const now=Date.now(),lobby=state.combat.arenaLobby(now);if(!lobby)return undefined;
            const kind=lobby.kind==='FFA'?'FFA':lobby.kind==='CASUAL'?'CASUAL':'RANKED';
            const isHost=lobby.host===account;
            const minNeeded=lobby.mode==='ffa'?2:lobbySize(lobby.mode);
            const eligible=(id:string)=>
              kind!=='RANKED'?state.arena?.practiceEligible?.(id,false)===true:
              state.arena?.eligible(id)===true;
            const canStartNow=isHost&&now<lobby.expiresAt&&!state.combat.arenaBusy()&&
              lobby.joined.length>=minNeeded&&lobby.joined.length<=lobby.needed&&
              (kind==='RANKED'?state.arena?.qualified===true:state.arena?.practiceQualified===true)&&
              lobby.joined.every(eligible);
            return {
              generation:lobby.generation,
              kind,
              mode:lobby.mode as PracticeFormat,
              stake:lobby.stake,
              hostId:lobby.host,
              hostName:nameOf(lobby.host),
              ...(kind==='RANKED'?{hostElo:state.combat.profile(lobby.host).elo}:{}),
              joined:lobby.joined.length,
              needed:lobby.needed,
              secondsLeft:lobby.secondsLeft,
              member:lobby.joined.includes(account),
              isHost,
              canStartNow,
              roster:lobby.joined.map(id=>nameOf(id)),
              rosterIds:[...lobby.joined],
            };
          },
          startLobby:async displayed=>{
            if(!validPlayer(state,player,account)||!state.arena?.qualified)throw Error('Player session or arena readiness changed');
            if(displayed.generation===undefined||!displayed.rosterIds)throw Error('Open lobby changed; reopen to review');
            const now=Date.now();
            const eligible=(id:string)=>
              displayed.kind!=='RANKED'?state.arena?.practiceEligible?.(id,false)===true:
              state.arena?.eligible(id)===true;
            const expected:StartLobbyExpectation={
              generation:displayed.generation,
              kind:displayed.kind,
              mode:displayed.mode,
              stake:displayed.stake as StakeTier|null,
              host:displayed.hostId??account,
              roster:displayed.rosterIds,
            };
            const sequence=state.gateway.nextSequence(`arena_start:${account}`);
            const started=state.combat.startArenaLobby(account,expected,sequence,now,eligible);
            state.arena?.syncHud?.();
            const match=state.gateway.read<ColosseumMatch>(`arena:match:${started.matchId}`)??state.combat.matches().find(m=>m.matchId===started.matchId);
            if(match)await state.arena.admit(match);
          },
          joinRanked:(mode,stake)=>rankedJoin(mode,stake as StakeTier),
          joinPractice:async format=>{
            if(!validPlayer(state,player,account)||!state.arena?.practiceQualified||!state.arena.practiceEligible?.(account,false))throw Error('Practice entry, session or outside combat obligations changed');
            const now=Date.now(),entry=readPracticeEntry(player),sequence=state.gateway.nextSequence(`arena:${account}`),eligible=(id:string)=>state.arena?.practiceEligible?.(id,false)===true;
            const queued=format==='ffa'?state.combat.joinFfaPractice(account,entry,sequence,now,eligible):state.combat.joinCasualArena(account,format,entry,sequence,now,eligible);
            if(queued.queued)state.arena?.syncHud?.();
            player.sendMessage(queued.queued?'§a[Practice] Joined the lobby. It starts when full (FFA: at the 60-second mark with two or more).':'§a[Practice] Admission is preparing. Combat stays protected until Fight.');
            if(queued.matchId){
              const match=state.gateway.read<ColosseumMatch>(`arena:match:${queued.matchId}`)??state.combat.matches().find(m=>m.matchId===queued.matchId);
              if(match)await state.arena.admit(match);
            }
          },
          ranked:openRankedHub,
        });
      };
      await openAttendantMenu();
      return true;
    }
    if(cmd==='!mega'){
      await runMegaCommand(state,player,account,atService,false);
      return true;
    }
    if(!SessionManager.acquire(player,'financial_service'))return true;
    let financialToken=SessionManager.token(player);
    try{
      if(cmd==='!daily'||cmd==='!lottery'){
        const nameOf=(id:string)=>plain(state.platform.engine.getAccount(id)?.displayName??'Former player');
        for(let step=0;step<20;step++){
          if(!atService()||!validPlayer(state,player,account)||!SessionManager.isCurrent(player,financialToken))return true;
          const now=Date.now();
          state.lottery.tick(now);
          const bought=state.lottery.dailyTicketsToday(account,now),round=state.lottery.daily(now);
          const civil=utcEpochToChicagoCivil(now),dow=dayOfWeek(civil.year,civil.month,civil.day),saturday=dow===6;
          const salesOpen=isDailySalesOpen(now),eveningClosed=!saturday&&!salesOpen,fridayEvening=eveningClosed&&dow===5;
          const balance=state.platform.engine.getAccount(account)!.coins;
          const limit=salesOpen?Math.max(0,Math.min(5-bought,Math.floor(balance/5))):0;
          const entries=round.tickets.find(entry=>entry.accountId===account)?.tickets??0;
          const mega=state.lottery.mega();
          const freeTreasury=state.platform.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0;
          const megaWeek=getMegaWeekStatus(mega,freeTreasury,now);
          const displayMega=megaWeek.currentRound??mega;
          const view:DailyLotteryView={
            pot:state.platform.engine.getLedger().monetary.lotteryPotCoins,
            round:round.round,
            nextDraw:round.nextDraw,
            entries,
            bought,
            balance,
            limit,
            saturday,
            eveningClosed,
            fridayEvening,
            nextMegaDraw:nextMegaDrawEpoch(megaWeek),
            ...(round.lastDraw?{last:{winner:nameOf(round.lastDraw.winner),prize:round.lastDraw.prize,timestamp:round.lastDraw.timestamp}}:{}),
            mega:{
              roundId:displayMega?.roundId??megaWeek.currentWeek.roundId,
              status:displayMega?.status??'UNOPENED',
              phase:megaWeek.phase,
              myTickets:megaWeek.currentRound?.accountTicketCounts[account]??0,
              ...(megaWeek.currentRound?{distinctBuyers:megaWeek.currentRound.distinctBuyerCount}:{}),
              missingCoins:megaWeek.missingCoins,
              freeTreasuryCoins:megaWeek.freeTreasuryCoins,
              fundingCloseEpochMs:megaWeek.fundingCloseEpochMs,
              ...(displayMega?.winnerAccountId?{winner:nameOf(displayMega.winnerAccountId)}:{}),
              ...(displayMega?.drawnAtMs?{drawnAtMs:displayMega.drawnAtMs}:{})
            }
          };
          const counts=Array.from({length:limit},(_,i)=>i+1);
          const choice=await showMenu(player,dailyLotterySpec(view));
          if(choice.kind!=='selected'||choice.id==='exit'||!atService()||!validPlayer(state,player,account)||!SessionManager.isCurrent(player,financialToken))return true;
          if(choice.id==='mega'){
            if(SessionManager.isCurrent(player,financialToken))SessionManager.release(player);
            const nav=await runMegaCommand(state,player,account,atService,true);
            if(nav!=='back'||!atService()||!validPlayer(state,player,account))return true;
            if(!SessionManager.acquire(player,'financial_service'))return true;
            financialToken=SessionManager.token(player);
            continue;
          }
          if(choice.id==='results'){
            const stay=await showDailyResultsFlow(player,view,()=>atService()&&validPlayer(state,player,account)&&SessionManager.isCurrent(player,financialToken));
            if(!stay)return true;
            continue;
          }
          if(choice.id==='rules'){
            const back=await showMenu(player,dailyRulesSpec());
            if(back.kind!=='selected'||back.id!=='exit'||!atService()||!validPlayer(state,player,account)||!SessionManager.isCurrent(player,financialToken))return true;
            continue;
          }
          const count=counts.find(n=>'tickets:'+n===choice.id);
          if(count===undefined)return true;
          const cost=count*5;
          if(balance<cost)throw Error('Not enough available coins for these tickets');
          const review=await showConfirm(player,dailyConfirmSpec(view,count));
          if(review!=='confirmed'||!atService()||!validPlayer(state,player,account)||!SessionManager.isCurrent(player,financialToken))return true;
          const sequence=state.gateway.nextSequence(`daily:${account}`);
          const latest=state.lottery.daily(Date.now());
          if(latest.round!==round.round||latest.nextDraw!==round.nextDraw||utcEpochToChicagoCivil(Date.now()).dateKey!==civil.dateKey||state.lottery.dailyTicketsToday(account,Date.now())!==bought||state.platform.engine.getAccount(account)!.coins!==balance)throw Error('Daily round, balance, entries or session changed. Reopen to review');
          const receipt=state.lottery.buyDaily(account,count,sequence,Date.now());player.sendMessage(`§a[Daily] Receipt — round ${receipt.round}: ${receipt.cost} coins paid; ${count} entries registered automatically; ${receipt.tickets}/5 tickets today. Balance: ${state.platform.engine.getAccount(account)!.coins} coins.`);
          return true;
        }
        return true;
      }
      if(cmd==='!treasury'){
        if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator){player.sendMessage('§cOperator permission required.');return true;}
        const sequence=(state.platform.engine.getAccount(account)!.lastRoyalDepositSequence??0)+1;
        const canReplenish=()=>installed===state&&atService()&&validPlayer(state,player,account)&&
          SessionManager.isCurrent(player,financialToken)&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&
          (state.platform.engine.getAccount(account)?.lastRoyalDepositSequence??0)+1===sequence;
        let form:Awaited<ReturnType<ModalFormData['show']>>|undefined;
        const maxAttempts=10;
        for(let attempt=1;attempt<=maxAttempts;attempt++){
          if(!canReplenish()){
            if(player.isValid&&player.playerPermissionLevel!==PlayerPermissionLevel.Operator)player.sendMessage('§cOperator permission required.');
            return true;
          }
          const freeReserve=state.platform.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0;
          const res=await new ModalFormData().title('Royal Treasury replenishment').textField(
            [...staffFundingLines(state,Date.now()),`Starting target: ${STARTING_TREASURY_DIAMONDS} diamonds (${STARTING_TREASURY_COINS} coins).`,
              'Deposit ordinary diamonds from your inventory (10 coins each).'].join('\n'),
            'Whole diamonds',
            {defaultValue:freeReserve===0?String(STARTING_TREASURY_DIAMONDS):''}
          ).show(player);
          if(!canReplenish()){
            if(player.isValid&&player.playerPermissionLevel!==PlayerPermissionLevel.Operator)player.sendMessage('§cOperator permission required.');
            return true;
          }
          if(!res.canceled){form=res;break;}
          const isBusy=res.cancelationReason===FormCancelationReason.UserBusy||(res.cancelationReason as unknown)==='UserBusy';
          if(!isBusy)return true;
          if(attempt<maxAttempts){
            await new Promise<void>(resolve=>system.runTimeout(()=>resolve(),10));
          }
        }
        if(!form||form.canceled||!form.formValues){
          if(player.isValid)player.sendMessage('§e[Treasury] UI busy. Close chat or current UI and run !treasury again.');
          return true;
        }
        const amount=validateIntegerText(String(form.formValues[0]),1,1000000,'Diamonds');if(!amount.valid)throw Error(amount.error);
        const result=state.platform.engine.depositRoyalDiamonds(account,amount.value!,sequence);if(!result.ok)throw Error(result.error.message);
        player.sendMessage(`§a[Treasury] ${result.value.depositedDiamonds} diamonds deposited; free reserve ${result.value.treasuryCoins} coins. No personal coins issued.`);return true;
      }
      if(!state.deathProducer||!state.classify){player.sendMessage('§c[Bounty] Service unavailable: native death attribution and protected zones are not ready.');return true;}
      await bountyMenu(state,player,account,cmd==='!trophies',atService);return true;
    }finally{if(SessionManager.isCurrent(player,financialToken))SessionManager.release(player);}
  }catch(error){financialError(player,error);return true;}
}

async function bountyMenu(state:Installed,player:Player,account:string,openTrophies=false,atService:()=>boolean=()=>true):Promise<void> {
  const token=SessionManager.token(player),valid=()=>atService()&&validPlayer(state,player,account)&&SessionManager.isCurrent(player,token);
  for(let round=0;round<20&&valid();round++){
  const bounties=state.combat.bounties(),now=Date.now(),mode=state.combat.newTermsVersion;
  const activeBounties=bounties.filter(b=>state.combat.isWanted(b.target,now)&&bountyActiveReward(b,now)>0);
  const resolvingCount=bounties.length-activeBounties.length;
  const paused=isBountyHuntingPaused(mode,now);
  const balance=state.platform.engine.getAccount(account)?.coins??0;
  const ownContributions=bounties.flatMap(b=>b.contributions.filter(c=>c.poster===account));
  const readyCancelCount=ownContributions.filter(c=>now>=c.unlock&&now<c.expires).length;
  const acceptedCount=state.combat.acceptedHunts(account,now).length;
  const minAmount=VALID_PLAYER_CONTRIBUTION_AMOUNTS[0];
  const maxAmount=VALID_PLAYER_CONTRIBUTION_AMOUNTS[VALID_PLAYER_CONTRIBUTION_AMOUNTS.length-1];
  type BountyChoice='targets'|'post'|'contributions'|'trophies'|'hall'|'rules';
  const main=openTrophies&&round===0?{kind:'selected' as const,id:'trophies'}:await showMenu<BountyChoice>(player,{area:'Bounties',exit:'close',
    body:[
      `${activeBounties.length?`${tone('value',String(activeBounties.length))} active ${activeBounties.length===1?'bounty':'bounties'}`:'No active bounties right now.'}${resolvingCount>0?` · ${resolvingCount} resolving`:''}${paused?` · ${tone('warning','Hunting paused')}`:''}`,
      `Balance: ${tone('value',`${balance} coins`)}${acceptedCount>0?` · Active hunts: ${acceptedCount}`:''}`,
      `Tracking license: ${TRACKER_LICENSE_COST} coins. Accept a wanted player's hunt to start tracking automatically.`,
      bountyPolicySummary(mode,now),
    ],
    summary:{caption:'Wanted board',headline:`${activeBounties.length} active`,note:'Hunt a target for its reward, or post a bounty on someone.'},
    buttons:[
      {id:'targets',label:'Browse targets',role:'primary',detail:bounties.length?(activeBounties.length?`${activeBounties.length} active${resolvingCount?` · ${resolvingCount} resolving`:''}`:`${resolvingCount} resolving`):'No active targets',icon:'textures/items/iron_sword'},
      {id:'post',label:'Post a bounty',detail:`${minAmount}–${maxAmount} coins + ${POSTING_FEE_PERCENT}% fee`,icon:'textures/items/gold_ingot'},
      {id:'contributions',label:'My contributions',detail:ownContributions.length?`${ownContributions.length} active${readyCancelCount?` · ${readyCancelCount} ready`:''}`:'None active',icon:'textures/items/gold_nugget'},
      {id:'trophies',label:'My trophies',icon:'textures/blocks/chest_front'},
      {id:'hall',label:'Hall of Fame',icon:'textures/items/book_written'},
      {id:'rules',label:'Rules & fees',detail:'Schedules, payouts & caps',icon:'textures/items/book_normal'},
    ]});
  if(main.kind!=='selected'||main.id==='exit'||!valid())return;
  if(main.id==='rules'){
    const rulesView=await showMenu(player,{area:'Bounties',screen:'Rules & fees',theme:'bounties',body:[bountyRules(state.combat.newTermsVersion)],buttons:[],exit:'back'});
    if(rulesView.kind!=='selected'||rulesView.id!=='exit'||!valid())return;
    continue;
  }
  if(main.id==='targets'){
    let page=0;
    for(let step=0;step<50&&valid();step++){
      const browseNow=Date.now(),browseMode=state.combat.newTermsVersion,browsePaused=isBountyHuntingPaused(browseMode,browseNow);
      const sorted=[...state.combat.bounties()].sort((a,b)=>{
        const aw=Number(state.combat.isWanted(a.target,browseNow)&&bountyActiveReward(a,browseNow)>0);
        const bw=Number(state.combat.isWanted(b.target,browseNow)&&bountyActiveReward(b,browseNow)>0);
        return bw-aw||bountyActiveReward(b,browseNow)-bountyActiveReward(a,browseNow)||name(state,a.target).localeCompare(name(state,b.target))||a.target.localeCompare(b.target);
      });
      const activeCount=sorted.filter(b=>state.combat.isWanted(b.target,browseNow)&&bountyActiveReward(b,browseNow)>0).length;
      const pendingCount=sorted.length-activeCount;
      const view=paginate(sorted,page);page=view.page;
      const listed=await showMenu(player,{area:'Bounties',screen:'Targets',exit:'back',pager:{page:view.page,pages:view.pages},
        body:[
          activeCount
            ?`${tone('value',String(activeCount))} active ${activeCount===1?'target':'targets'}${pendingCount?` · ${pendingCount} resolving`:''}.`
            :pendingCount
              ?`No active hunts right now · ${pendingCount} resolving.`
              :'No one has a bounty right now.',
          browsePaused
            ?tone('warning',browseMode===2?'Hunting paused until midnight Chicago (21:45–00:00).':'Hunting paused until midnight Chicago (21:30–00:00).')
            :'Open a target to inspect funded reward, expiry, policy and tracking status.',
        ],
        summary:{caption:'Wanted players',headline:`${activeCount} active`,note:sorted.length?'Open a target to see its reward and expiry.':'No one has a bounty right now.'},
        buttons:view.items.map(b=>{
          const wanted=state.combat.isWanted(b.target,browseNow);
          const ep=b.episode??1;
          const accepted=state.combat.isAcceptedHunter(account,b.target,browseNow,ep);
          const tracking=accepted&&trackingSelection(player)?.target===b.target&&trackingSelection(player)?.episode===ep;
          const isRampage=b.civic>0||state.combat.profile(b.target).streak.currentStreak>=CIVIC_BOUNTY_REQUIRED_STREAK;
          const tag=tracking?'Tracking':accepted?'Accepted':undefined;
          const targetName=name(state,b.target);
          return {
            id:'target:'+b.target,
            label:b.target===account?`${targetName} (You)`:targetName,
            detail:bountyTargetSummary(b,browseNow,wanted,browseMode,tag),
            icon:accepted?'textures/items/compass_item':!wanted?'textures/items/paper':isRampage?'textures/items/gold_sword':'textures/items/iron_sword',
          };
        })});
      if(listed.kind!=='selected'||!valid())return;
      if(listed.id==='exit')break;
      if(listed.id==='previous'){page--;continue;}if(listed.id==='next'){page++;continue;}
      const selectedBounty=view.items.find(b=>'target:'+b.target===listed.id);
      if(!selectedBounty)continue;

      const target=selectedBounty.target,targetName=name(state,target),detailNow=Date.now(),detailMode=state.combat.newTermsVersion;
      const detailPaused=isBountyHuntingPaused(detailMode,detailNow);
      const wanted=state.combat.isWanted(target,detailNow);
      const activeReward=bountyActiveReward(selectedBounty,detailNow),totalEscrow=bountyTotalEscrow(selectedBounty);
      const nextExpiry=bountyNextExpiry(selectedBounty,detailNow);
      const episode=selectedBounty.episode??1;
      const accepted=state.combat.isAcceptedHunter(account,target,detailNow,episode);
      const issued=state.combat.getIssuance(account,target,episode);
      // A valid acceptance is honored whatever the retired compass's delivery status was.
      const trackable=accepted&&issued?.status!=='REVOKED';
      const freeHunt=issued?.kind==='FREE_RAMPAGE';
      const selected=trackingSelection(player);
      const tracking=trackable&&selected?.target===target&&selected.episode===episode;
      const isSelf=target===account,isArena=state.combat.isArenaAdmitted(account),sameTeam=detailMode===2&&state.teams.sameTeam(account,target);
      const counterLost=state.gateway.read<{episode:number}>(`combat:counter_lost:${account}:${target}`)?.episode===episode;
      const targetStreak=state.combat.profile(target).streak.currentStreak;
      const isRampage=selectedBounty.civic>0||targetStreak>=CIVIC_BOUNTY_REQUIRED_STREAK;
      const viewerBalance=state.platform.engine.getAccount(account)?.coins??0;
      let statusLine:string;
      if(!wanted){
        statusLine='Status: Resolving / settlement pending. New hunts cannot be accepted.';
      }else if(isSelf){
        statusLine='This bounty is on you. You cannot hunt yourself.';
      }else if(sameTeam){
        statusLine='Same social team: competitive rules block hunting teammates.';
      }else if(isArena){
        statusLine='Leave the Colosseum before accepting a hunt.';
      }else if(tracking){
        statusLine='Accepted hunt: active. Tracking this target in your HUD.';
      }else if(trackable){
        statusLine=freeHunt?'Free Open Season hunt. Start it to show directions in your HUD.':
          selected?`Accepted hunt: active. You are tracking ${name(state,selected.target)}.`:'Accepted hunt: active. Tracking is off.';
      }else if(accepted){
        statusLine='Accepted hunt: active.';
      }else if(detailPaused){
        statusLine=detailMode===2?'Hunting pauses 21:45–00:00 Chicago. You cannot accept a hunt right now.':'Hunting pauses 21:30–00:00 Chicago. You cannot accept a hunt right now.';
      }else if(viewerBalance<TRACKER_LICENSE_COST){
        statusLine=`Accepting costs ${tone('value',`${TRACKER_LICENSE_COST} coins`)} (balance: ${viewerBalance} coins — insufficient funds).`;
      }else{
        statusLine=`${counterLost?'Previous hunt lost to Turn the Tables. ':''}Accepting costs ${tone('value',`${TRACKER_LICENSE_COST} coins`)} (balance: ${viewerBalance} coins) and includes a tracking license.`;
      }
      const canAcceptNew=!accepted&&wanted&&!isSelf&&!detailPaused&&!isArena&&!sameTeam&&viewerBalance>=TRACKER_LICENSE_COST;
      const huntButtons=tracking
        ?[{id:'stop_tracking' as const,label:'Stop tracking',detail:'Hide directions · hunt stays accepted',icon:'textures/items/compass_item'}]
        :trackable&&!isSelf&&!isArena
          ?[{id:'track' as const,label:freeHunt?'Start free hunt':selected?'Switch tracking':'Resume tracking',role:'primary' as const,detail:'Show directions in your HUD',icon:'textures/items/compass_item'}]
          :canAcceptNew
            ?[{id:'accept' as const,label:`Accept hunt (${TRACKER_LICENSE_COST} coins)`,role:'primary' as const,detail:'Starts tracking automatically',icon:'textures/items/compass_item'}]
            :[];
      const hunt=await showMenu(player,{area:'Bounties',screen:`Hunt ${targetName}`,exit:'back',
        body:[
          `Active funded reward: ${tone('value',`${activeReward} coins`)}${totalEscrow>activeReward?` (${totalEscrow}c total escrow)`:''}${nextExpiry!==undefined?` · next expiry ${bountyTime(nextExpiry)}`:''}`,
          bountyDetails(selectedBounty,detailNow),
          bountyPolicySummary(detailMode,detailNow),
          ...(isRampage?[`Rampage outlaw (streak ${targetStreak}): eligible for Open Season.`]:[]),
          statusLine,
        ],
        buttons:huntButtons});
      if(hunt.kind!=='selected'||!valid())return;
      if(hunt.id==='exit')continue;
      if(hunt.id==='track'||hunt.id==='stop_tracking'){
        const trackNow=Date.now();
        if(hunt.id==='stop_tracking'){
          if(trackingSelection(player)?.target===target){stopTracking(player);player.sendMessage(`§7[Hunt] Stopped tracking ${targetName}. Your hunt stays accepted.`);}
          continue;
        }
        if(state.combat.isArenaAdmitted(account)){player.sendMessage('§c[Hunt] Leave the Colosseum before tracking.');continue;}
        // Same authorization the HUD uses on every refresh: hunter, target and episode must still match.
        if(!trackingAuthorized(state,account,{target,episode},trackNow)){player.sendMessage('§c[Hunt] This hunt is no longer active.');continue;}
        startTracking(state,player,{target,episode});
        return;
      }
      if(hunt.id==='accept'){
        await changeMenuInventory(player,()=>{
          if(!valid())return;
          const acceptNow=Date.now();
          if(JSON.stringify(state.combat.bounties().find(row=>row.target===target))!==JSON.stringify(selectedBounty))throw Error('This bounty changed; reopen it before accepting');
          if(!state.combat.isWanted(target,acceptNow))throw Error('This bounty is no longer active');
          const liveMode=state.combat.newTermsVersion;
          if(isBountyHuntingPaused(liveMode,acceptNow))throw Error('Hunt acceptance pauses during grace');
          if(state.combat.isArenaAdmitted(account))throw Error('Leave the arena before accepting a hunt');
          if(liveMode===2&&state.teams.sameTeam(account,target))throw Error('Cannot hunt a teammate');
          if(!state.combat.isAcceptedHunter(account,target,acceptNow,episode)){
            if((state.platform.engine.getAccount(account)?.coins??0)<TRACKER_LICENSE_COST){
              throw Error(`Not enough available coins: accepting a hunt requires ${TRACKER_LICENSE_COST} coins`);
            }
            // No item is issued, so a full inventory no longer blocks acceptance.
            const sequence=state.gateway.nextSequence(`hunt:${account}`);
            state.combat.acceptHunt(account,target,sequence,acceptNow);
          }
          if(!trackingAuthorized(state,account,{target,episode},acceptNow))throw Error('This hunt is no longer active');
          startTracking(state,player,{target,episode});
        });
        return;
      }
    }
    continue;
  }
  if(main.id==='post'){
    let selectedTargetId:string|undefined;
    let selectedAmount:typeof VALID_PLAYER_CONTRIBUTION_AMOUNTS[number]|undefined;
    for(let step=0;step<50&&valid();step++){
      const minCost=minAmount+calculatePostingFee(minAmount);
      const startBalance=state.platform.engine.getAccount(account)?.coins??0;
      if(startBalance<minCost){
        player.sendMessage(`§c[Bounty] Not enough available coins: minimum bounty costs ${minCost} coins (available: ${startBalance} coins).`);
        return;
      }
      const onlineAccounts=new Set([...state.online.values()].filter(b=>b.player.isValid).map(b=>b.account));
      const accounts=[...state.platform.engine.getLedger().accounts.values()]
        .filter(a=>a.accountId!==account)
        .sort((a,b)=>Number(onlineAccounts.has(b.accountId))-Number(onlineAccounts.has(a.accountId))||name(state,a.accountId).localeCompare(name(state,b.accountId))||a.accountId.localeCompare(b.accountId))
        .slice(0,256);
      if(!accounts.length){player.sendMessage('No other registered players are available for a bounty yet.');return;}
      const poolByTarget=new Map(state.combat.bounties().map(b=>[b.target,b.contributions.reduce((s,c)=>s+c.amount,0)]));
      const targetLabels=accounts.map(a=>{
        const pool=poolByTarget.get(a.accountId)??0;
        const label=name(state,a.accountId);
        return pool>0?`${label} (${pool}/${MAX_PLAYER_POOL}c pool)`:label;
      });
      const amounts=VALID_PLAYER_CONTRIBUTION_AMOUNTS;
      const stakeChoices=amounts.map(amt=>{
        const fee=calculatePostingFee(amt);
        return `${amt} + ${fee} fee = ${amt+fee} coins`;
      });
      const targetMatchIndex=selectedTargetId?accounts.findIndex(a=>a.accountId===selectedTargetId):-1;
      const defaultTargetIndex=targetMatchIndex>=0?targetMatchIndex:0;
      const amountMatchIndex=selectedAmount!==undefined?amounts.indexOf(selectedAmount):-1;
      const selectedTargetPool=targetMatchIndex>=0?(poolByTarget.get(accounts[targetMatchIndex].accountId)??0):0;
      const amountStillValid=amountMatchIndex>=0&&selectedAmount!==undefined&&
        startBalance>=selectedAmount+calculatePostingFee(selectedAmount)&&
        (targetMatchIndex<0||selectedTargetPool+selectedAmount<=MAX_PLAYER_POOL);
      const defaultAmountIndex=amountStillValid?amountMatchIndex:0;
      const response=await new ModalFormData()
        .title(modalTitle(menuTitle('Bounties','Post a bounty'),'Bounties','Post a bounty'))
        .dropdown(`Target · Balance: ${startBalance} coins`,targetLabels,{defaultValueIndex:defaultTargetIndex})
        .dropdown(`Reward + ${POSTING_FEE_PERCENT}% non-refundable fee`,stakeChoices,{defaultValueIndex:defaultAmountIndex})
        .show(player);
      if(response.canceled||!response.formValues||!valid())return;
      const targetIndex=Number(response.formValues[0]),amountIndex=Number(response.formValues[1]);
      const target=Number.isSafeInteger(targetIndex)?accounts[targetIndex]:undefined;
      const amount=Number.isSafeInteger(amountIndex)?amounts[amountIndex]:undefined;
      if(!target||amount===undefined)throw Error('Target or amount selection changed');
      const fee=calculatePostingFee(amount),totalCost=amount+fee;
      const quoteNow=Date.now(),quoteMode=state.combat.newTermsVersion;
      const quoteAccount=state.platform.engine.getAccount(account),quoteTargetAccount=state.platform.engine.getAccount(target.accountId);
      if(!quoteAccount||!quoteTargetAccount||target.accountId===account)throw Error('Target or player account changed');
      const balance=quoteAccount.coins;
      if(balance<totalCost)throw Error(`Not enough available coins: posting ${amount} + ${fee} fee requires ${totalCost} coins (available: ${balance} coins)`);
      const targetBounty=state.combat.bounties().find(b=>b.target===target.accountId);
      const quotedEpisode=targetBounty?.episode??0;
      const quotedCivic=targetBounty?.civic??0;
      const quotedPool=targetBounty?.contributions.reduce((s,c)=>s+c.amount,0)??0;
      const quotedContribCount=targetBounty?.contributions.length??0;
      if(targetBounty&&(targetBounty.contributions.some(c=>c.expires<=quoteNow)||(targetBounty.civic>0&&targetBounty.civicExpiry<=quoteNow))){
        throw Error('Target bounty expiry is settling; reopen the board in a moment');
      }
      if(quotedPool+amount>MAX_PLAYER_POOL){
        throw Error(`Player bounty pool capped at ${MAX_PLAYER_POOL} coins (current pool: ${quotedPool} coins; max add: ${MAX_PLAYER_POOL-quotedPool} coins)`);
      }
      const quotedExpiry=bountyScheduleForTerms(quoteNow,quoteMode).expires;
      const targetName=name(state,target.accountId);
      const lockHours=Math.round(CANCELLATION_LOCK_DURATION_MS/3_600_000);
      const confirm=await buildConfirm({area:'Bounties',screen:'Confirm bounty',confirmLabel:`Pay ${totalCost} coins`,cancelLabel:WORDS.cancel,
        summary:{caption:`Bounty on ${targetName}`,headline:`${totalCost} coins`,note:`Cancel unclaimed reward after ${lockHours} hours. ${POSTING_FEE_PERCENT}% fee is non-refundable.`},
        facts:[['Reward',`${amount} coins`],['Posting fee',`${fee} coins (${POSTING_FEE_PERCENT}%, kept)`],['Current balance',`${balance} coins`],['Balance after',`${balance-totalCost} coins`],['Expires',bountyTime(quotedExpiry)]],
        lines:[
          `Target: ${tone('value',targetName)}${quotedPool>0?` (current pool: ${quotedPool}/${MAX_PLAYER_POOL} coins)`:''}`,
          `Reward ${amount} + fee ${fee} = ${tone('value',`${totalCost} coins`)}`,
          `Current balance: ${balance} coins`,
          `Balance after: ${tone('value',`${balance-totalCost} coins`)}`,
          `Expires: ${bountyTime(quotedExpiry)}`,
          tone('muted',`Cancel unclaimed reward after ${lockHours} hours. The ${fee}-coin fee is non-refundable.`),
        ]}).show(player);
      if(!valid())return;
      if(confirm.canceled||confirm.selection===undefined)return;
      if(confirm.selection===1){selectedTargetId=target.accountId;selectedAmount=amount;continue;}
      if(confirm.selection!==0)return;
      const commitNow=Date.now(),latestMode=state.combat.newTermsVersion;
      const latestAccount=state.platform.engine.getAccount(account),latestTargetAccount=state.platform.engine.getAccount(target.accountId);
      if(!latestAccount||!latestTargetAccount||target.accountId===account||name(state,target.accountId)!==targetName){
        throw Error('Target identity or account changed; reopen the posting review');
      }
      if(latestAccount.coins!==balance||latestAccount.coins<totalCost){
        throw Error('Balance changed; reopen the posting review');
      }
      if(latestMode!==quoteMode||bountyScheduleForTerms(commitNow,latestMode).expires!==quotedExpiry){
        throw Error('Balance or bounty deadline changed; reopen the posting review');
      }
      const latestBounty=state.combat.bounties().find(b=>b.target===target.accountId);
      const latestPool=latestBounty?.contributions.reduce((s,c)=>s+c.amount,0)??0;
      if((latestBounty?.episode??0)!==quotedEpisode||(latestBounty?.civic??0)!==quotedCivic||latestPool!==quotedPool||(latestBounty?.contributions.length??0)!==quotedContribCount){
        throw Error('Target bounty state changed; reopen the posting review');
      }
      if(latestBounty&&(latestBounty.contributions.some(c=>c.expires<=commitNow)||(latestBounty.civic>0&&latestBounty.civicExpiry<=commitNow))){
        throw Error('Target bounty expiry is settling; reopen the board in a moment');
      }
      if(latestPool+amount>MAX_PLAYER_POOL){
        throw Error(`Player bounty pool capped at ${MAX_PLAYER_POOL} coins`);
      }
      const sequence=state.gateway.nextSequence(`bounty:${account}`);
      const receipt=state.combat.postBounty(account,target.accountId,amount,sequence,commitNow);
      const added=quotedCivic>0||quotedContribCount>0;
      const window=eveningWindow(commitNow);
      const notice=formatBountyPostedNotice({
        kind:added?'CONTRIBUTION':'NEW_EPISODE',episode:quotedEpisode+(added?0:1),
        contributionId:receipt.contributionId,posterAccountId:account,targetAccountId:target.accountId,
        targetName,amountCoins:amount,totalPoolCoins:quotedCivic+quotedPool+amount,feeCoins:receipt.cost-amount,
        expiresAtMs:receipt.expires,huntPaused:isBountyHuntingPaused(state.combat.newTermsVersion,commitNow),
        resumesAtMs:window.resumesAt,nowMs:commitNow,
      });
      try{
        announceTown(state,claimTownNotices(world,commitNow,[{id:notice.dedupeKey,expiresAt:receipt.expires,packet:notice}]).map(row=>row.packet));
      }catch{/* The posting receipt and the board stay authoritative if chat fails. */}
      return;
    }
    return;
  }else if(main.id==='contributions'){
    let page=0;
    for(let step=0;step<50&&valid();step++){
      const contribNow=Date.now();
      const own=state.combat.bounties()
        .flatMap(b=>b.contributions.filter(c=>c.poster===account).map(c=>({target:b.target,contribution:c})))
        .sort((a,b)=>{
          const rank=(c:typeof a.contribution)=>contribNow>=c.expires?2:contribNow>=c.unlock?0:1;
          return rank(a.contribution)-rank(b.contribution)||a.contribution.unlock-b.contribution.unlock||a.target.localeCompare(b.target);
        });
      const view=paginate(own,page);page=view.page;
      const readyCount=own.filter(r=>contribNow>=r.contribution.unlock&&contribNow<r.contribution.expires).length;
      const lockedCount=own.filter(r=>contribNow<r.contribution.unlock&&contribNow<r.contribution.expires).length;
      const totalPrincipal=own.reduce((sum,r)=>sum+r.contribution.amount,0);
      const totalFees=own.reduce((sum,r)=>sum+r.contribution.fee,0);
      const picked=await showMenu(player,{area:'Bounties',screen:'My contributions',exit:'back',pager:{page:view.page,pages:view.pages},
        body:own.length?[
          `${tone('value',`${totalPrincipal} coins`)} active across ${own.length} ${own.length===1?'bounty':'bounties'} (${readyCount} cancellable, ${lockedCount} pending).`,
          `Non-refundable fees paid (${POSTING_FEE_PERCENT}%): ${totalFees} coins.`,
          'Select an entry to view recorded unlock time or cancel.',
        ]:['You have no active contributions.'],
        buttons:view.items.map(row=>{
          const c=row.contribution;
          const expired=contribNow>=c.expires,unlocked=!expired&&contribNow>=c.unlock;
          return {
            id:'contribution:'+row.target+':'+c.id,
            label:name(state,row.target),
            detail:contributionRowDetail(c,contribNow),
            icon:expired?'textures/items/paper':unlocked?'textures/items/gold_nugget':'textures/items/gold_ingot',
          };
        })});
      if(picked.kind!=='selected'||!valid())return;
      if(picked.id==='exit')break;
      if(picked.id==='previous'){page--;continue;}if(picked.id==='next'){page++;continue;}
      const row=view.items.find(r=>'contribution:'+r.target+':'+r.contribution.id===picked.id);
      if(!row)continue;
      const reviewNow=Date.now();
      const liveMatch=state.combat.bounties().find(b=>b.target===row.target)?.contributions.find(c=>c.id===row.contribution.id&&c.poster===account);
      if(!liveMatch){
        player.sendMessage('§e[Bounty] This contribution is no longer active.');
        continue;
      }
      const targetName=name(state,row.target);
      if(reviewNow>=liveMatch.expires||reviewNow<liveMatch.unlock){
        const statusLine=reviewNow>=liveMatch.expires
          ?'Status: Expired · settlement pending (cannot cancel manually).'
          :`Status: Pending unlock · unlocks ${bountyTime(liveMatch.unlock)}.`;
        const detailRes=await showMenu(player,{area:'Bounties',screen:'Contribution',exit:'back',
          body:[
            `Target: ${tone('value',targetName)}`,
            `Active amount: ${tone('value',`${liveMatch.amount} coins`)}`,
            `Non-refundable fee paid: ${liveMatch.fee} coins`,
            statusLine,
            `Saved expiry: ${bountyTime(liveMatch.expires)}`,
            liveMatch.survivalForfeited
              ?'Target survival share forfeited; unclaimed principal fully refunds at expiry.'
              :'Recorded survival split: half to surviving target, half refunded to you.',
          ],
          buttons:[]});
        if(detailRes.kind!=='selected'||!valid())return;
        continue;
      }
      const cancelResponse=await buildConfirm({area:'Bounties',screen:'Cancel contribution',destructive:true,confirmLabel:'Cancel and refund',cancelLabel:'Keep bounty',
        lines:[
          `Cancel your ${tone('value',`${liveMatch.amount} coins`)} on ${tone('value',targetName)}?`,
          `Refund principal: ${tone('value',`${liveMatch.amount} coins`)}`,
          `Non-refundable fee kept: ${liveMatch.fee} coins`,
          `Cancellation unlocked: ${bountyTime(liveMatch.unlock)}`,
          `Saved expiry: ${bountyTime(liveMatch.expires)}`,
          'Status: Cancellable now.',
        ]}).show(player);
      if(!valid())return;
      if(cancelResponse.canceled||cancelResponse.selection===undefined)return;
      if(cancelResponse.selection!==0)continue;
      const commitNow=Date.now();
      const latest=state.combat.bounties().find(b=>b.target===row.target)?.contributions.find(c=>c.id===liveMatch.id&&c.poster===account);
      if(!latest||latest.amount!==liveMatch.amount||latest.fee!==liveMatch.fee||latest.unlock!==liveMatch.unlock||latest.expires!==liveMatch.expires){
        throw Error('Contribution state changed; reopen My contributions to review');
      }
      if(commitNow<latest.unlock)throw Error(`Bounty cancellation locked until ${bountyTime(latest.unlock)}`);
      if(commitNow>=latest.expires)throw Error('Contribution already expired');
      const sequence=state.gateway.nextSequence(`bounty:${account}`);
      const result=state.combat.cancelBounty(account,row.target,latest.id,sequence,commitNow);
      player.sendMessage(`§a[Bounty] Refunded ${result.paidCoins} coins; protected pending ${result.pendingCoins}. Non-refundable posting fee (${latest.fee} coins) retained.`);
      return;
    }
    continue;
  }else if(main.id==='trophies'){
    const trophies=new CombatTrophies(state.gateway);
    const hasLiveTrophyFence=()=>installed===state&&Boolean(state.deathProducer&&state.classify)&&valid();
    const readOwnerRecord=(key:string,expectedStatus:TrophyRecord['status'],expectedReceiptId?:string):TrophyRecord=>{
      const fresh=trophies.records(account).find(record=>record.key===key);
      if(!fresh||fresh.poster!==account||fresh.status!==expectedStatus||fresh.receiptId!==expectedReceiptId){
        throw Error('Bounty trophy state changed; reopen My bounty trophies');
      }
      return fresh;
    };
    const nav=await openBountyTrophyMenus(player,{
      valid,
      list:():BountyTrophyRow[]=>trophies.records(account).map(record=>({
        key:record.key,
        targetName:name(state,record.target),
        status:record.status,
        hunterName:name(state,record.hunter),
        streak:record.streak,
        timestamp:record.timestamp,
        ...(record.receiptId?{receiptId:record.receiptId}:{}),
      })),
      onClaim:async quoted=>{
        if(quoted.status!=='PENDING')return;
        const status=await changeMenuInventory(player,()=>{
          if(!hasLiveTrophyFence())throw Error('Bounty trophy session changed');
          const fresh=readOwnerRecord(quoted.key,'PENDING',quoted.receiptId);
          const prepared=prepareTrophy(player,fresh,{target:name(state,fresh.target),hunter:name(state,fresh.hunter)},()=>installed===state&&validPlayer(state,player,account));
          return trophies.claim(account,fresh.key,prepared,Date.now());
        });
        player.sendMessage(status==='DELIVERED'?'§a[Trophy] Your bounty trophy was delivered.':status==='PENDING'?'§e[Trophy] Free one inventory slot, then collect again.':'§e[Trophy] Delivery held for operator recovery.');
      },
      checkSaved:quoted=>{
        if(quoted.status!=='INTENT'&&quoted.status!=='HELD')return;
        if(!hasLiveTrophyFence())throw Error('Bounty trophy session changed');
        const fresh=readOwnerRecord(quoted.key,quoted.status,quoted.receiptId);
        const observed=observeTrophyDelivery(player,fresh,()=>installed===state&&validPlayer(state,player,account));
        if(observed){trophies.acknowledgeObservedDelivery(account,fresh.key,observed,Date.now());player.sendMessage('§a[Trophy] Your saved trophy was found. Delivery acknowledged; no second item was issued.');}
        else player.sendMessage('§e[Trophy] Delivery is uncertain. Operator review is needed; no second item will be issued automatically.');
      },
      exit:openTrophies?'close':'back',
    });
    if(nav==='back'&&!openTrophies&&valid())continue;
    return;
  }else if(main.id==='hall'){
    const nav=await openBountyHallMenus(player,{
      valid,
      list:()=>readHallOfFameRows(state),
      exit:'back',
    });
    if(nav==='back'&&valid())continue;
    return;
  }
  return;
  }
}

/** Read-only presentation of the latest committed induction for each account.
 * Browsing validates persisted figures and never repeats an award. */
function readHallOfFameRows(state:Installed):BountyHallRow[] {
  const rows:BountyHallRow[]=[];
  for(const registered of state.platform.engine.getLedger().accounts.values()){
    if (hasServerActorName(registered.displayName)) continue;
    const entry=state.gateway.read<HallOfFameEntry>(`combat:hall:${registered.accountId}`);
    if(!entry)continue;
    if(entry.accountId!==registered.accountId||!entry.inductionId||entry.streakRetired!==10||
      !Number.isSafeInteger(entry.timestamp)||entry.timestamp<0||entry.timestamp>8640000000000000||
      !Number.isSafeInteger(entry.ascensionNumber)||entry.ascensionNumber<1||
      !Number.isSafeInteger(entry.slayerKillsTotal)||entry.slayerKillsTotal<10||
      ![100,200].includes(entry.treasuryRewardCoins)||
      [entry.civicBountySweptCoins,entry.playerBountySweptCoins,entry.totalCoinsAwarded].some(value=>!Number.isSafeInteger(value)||value<0)||
      entry.totalCoinsAwarded!==entry.treasuryRewardCoins+entry.civicBountySweptCoins+entry.playerBountySweptCoins)throw Error('Hall of Fame record needs operator review');
    rows.push({name:sanitizePlayerDisplayName(registered.displayName),entry});
  }
  return rows;
}

export function authorizedCivicArenaAttack(attacker:Entity,victim:Entity):boolean {
  if(attacker?.typeId!=='minecraft:player'||attacker.isValid===false||victim?.typeId!=='minecraft:player'||victim.isValid===false)return false;
  return installed?.arena?.qualified===true&&installed.arena.canFight?.(attacker.id,victim.id)===true;
}
export function authorizedCivicArenaMagic(victim:Entity,damageSource:EntityDamageSource):boolean {
  if(victim?.typeId!=='minecraft:player'||victim.isValid===false)return false;
  if(!isSafeCivicArenaMagicSource(damageSource))return false;
  if(installed?.arena?.qualified!==true||installed.arena.allowPotionDamage?.(victim.id)!==true)return false;
  const attacker=resolveAttackingPlayer(damageSource);
  if(attacker&&attacker.isValid===false)return false;
  return true;
}

/** Explicit operator launch uses the same persisted competition checkpoint and
 * existing financial services. It never rewrites old funded cycle terms. */
export function activateCompetitiveGameplay(platform:EconomyPlatform,operator:string,now:number,assertAuthorized:()=>void):import('../core/weekly_competition.js').CompetitionLaunch {
  const state=installed;if(!state||state.platform!==platform)throw Error('This server’s financial services are not installed');
  const guard=()=>{
    assertAuthorized();
    if(!state.gateway.ready||platform.bank.isMaintenance()!==true||platform.engine.getBankCommission()?.commissioned!==true)throw Error('Commission the bank and remain in maintenance before activating competition');
    if(platform.isNativeCompetitivePolicyQualified?.()!==true||platform.isNativePracticeQualified?.()!==true||platform.isNativeHuntingCacheQualified?.()!==true||platform.isNativeStaffReserveQualified?.()!==true||platform.isNativeShelfDisplayQualified?.()!==true||platform.isNativeCatalogQualified?.()!==true)throw Error('Complete current-source native qualification before activating the competitive rules');
    if(!state.staffReserve.config())throw Error('Register the protected staff diamond reserve before activating competition');
  };
  guard();
  const existing=state.weekly.launch();
  const enabled=fundedAscensionActivation(state.gateway.read<FundedAscensionActivation>(FUNDED_ASCENSION_ACTIVATION));
  if(enabled){
    if(!existing)throw Error('Funded Ascension activation has no verified competition launch');
    return existing;
  }
  const source=state.staffReserve.config()!;
  const requireCapital=(freeCoins:number)=>{
    if(freeCoins<STARTING_TREASURY_COINS)throw Error(`Funded Ascension needs ${STARTING_TREASURY_COINS} free Treasury coins. Verify ${STARTING_TREASURY_COINS-freeCoins} more coins before enabling it.`);
  };
  requireCapital(state.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0);
  const enable=(draft:FinancialDraft)=>{
    guard();
    const current=state.staffReserve.config();
    if(!current||current.sourceId!==source.sourceId||current.revision!==source.revision)throw Error('Staff reserve changed before activation');
    const freeCoins=draft.hold(ROYAL_FREE_HOLD)?.coins??0;
    requireCapital(freeCoins);
    draft.state(FUNDED_ASCENSION_ACTIVATION,{
      version:1,termsVersion:CURRENT_COMPETITIVE_TERMS,enabledAt:now,enabledBy:operator,
      freeCoinsAtActivation:freeCoins,sourceId:source.sourceId,sourceRevision:source.revision,
    } satisfies FundedAscensionActivation);
  };
  const launch=existing??state.weekly.activate(operator,now,guard,enable);
  if(existing)state.gateway.transact({issuer:'funded_ascension_activation',sequence:1,body:{operator,sourceRevision:source.revision},now},draft=>{
    draft.account(operator);enable(draft);return {enabled:true};
  });
  // A verified root publishes the new terms before the runtime starts offering them.
  state.combat=new CombatServices(state.gateway,CURRENT_COMPETITIVE_TERMS);
  state.evening.tick();return launch;
}
