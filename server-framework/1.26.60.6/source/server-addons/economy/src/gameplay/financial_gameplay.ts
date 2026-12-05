import {installCacheItemUse} from './place_hunting_cache.js';
import {showProfile} from './profiles_ui.js';
import {bountyRow,bountyDetails,bountyRules,bountyTime} from './bounty_presentation.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {bountyScheduleForTerms} from '../core/competitive_policy.js';
import {chicagoTime} from './crown_auction_ui.js';
import {utcEpochToChicagoCivil,dayOfWeek} from '../core/lottery_schedule.js';
import {townAt} from '../runtime/civic_zones.js';
import {StreakPassives} from '../runtime/streak_passives.js';
import {COUNTER_WINDOW,CombatEncounters,type EncounterEvidence} from '../core/combat_encounters.js';
import {PhoenixRecovery} from '../core/phoenix_recovery.js';
import {combatEffectsFor} from '../runtime/owned_combat_effects.js';
import {CombatTrophies} from '../core/combat_trophies.js';
import {prepareTrophy,observeTrophyDelivery} from '../runtime/combat_trophies.js';
import { world,system,PlayerPermissionLevel,ItemStack,ItemLockMode,type Player,type Entity,type EntityDamageSource } from '@minecraft/server';
import { ActionFormData,ModalFormData,MessageFormData } from '@minecraft/server-ui';
import type { EconomyPlatform } from './types.js';
import { FinancialGateway,ROYAL_FREE_HOLD } from '../core/financial_gateway.js';
import { LotteryServices,type RewardNotice } from '../core/lottery_services.js';
import {CombatEffects} from '../core/combat_effects.js';
import {NativeCombatEffects,type RewardPlayer} from '../runtime/combat_effects.js';
import { CombatServices,type PracticeReturn } from '../core/combat_services.js';
import {WeeklyCompetition} from '../core/weekly_competition.js';
import {EveningCoordinator} from '../core/evening_coordinator.js';
import {teamBaseBridge} from '../runtime/team_base_bridge.js';
import {TeamService} from '../core/teams.js';
import {eveningWindow} from '../core/competitive_policy.js';
import {getVerifiedWealthRanking} from './verified_wealth_snapshot.js';
import { CROWN_LOTS } from '../core/auction_calendar.js';
import {showScreenNotice} from '../runtime/hud_notice.js';
import {writeHudOnce} from '../runtime/hud_notice.js';
import {WORDS,buildConfirm,menuTitle,paginate,showConfirm,showMenu,tone} from './ui/menu.js';
import {openTeamsMenu,showTeamInbox,composeCompetitionIdentity} from './teams_ui.js';
import {createStaffReserveService} from '../runtime/staff_reserve_bank.js';
import type {StaffTreasuryReserve} from '../core/treasury_reserve.js';
import type {CombatLogRecovery} from '../core/combat_log_recovery.js';
import type {CombatLogCoordinator} from './combat_log_coordinator.js';
import {combatLogRequest} from './combat_log_native.js';
import { cancelMatch,type ColosseumMatch } from '../core/colosseum_engine.js';
import { STARTING_TREASURY_DIAMONDS, STARTING_TREASURY_COINS } from '../core/treasury_policy.js';
import { notifyTreasuryOperators } from './treasury_alerts.js';
import { canRetryDelivery } from '../core/hunt_issuance.js';
import { isPlayerAttackAllowed,validHunterAttribution } from '../core/pvp_policy.js';
import { isBountyGracePeriod } from '../core/bounty_engine.js';
import { formatTrackerCompassHud,getHeldBountyCompassIdentity,cleanupPlayerBountyCompasses,hasPlayerBountyCompass,evaluateExecutionerSense,spawnExecutionerParticles } from '../runtime/tracker_compass.js';
import { HUD_NOTICE_EVENT } from './wealth_hud.js';
import { openAuctionService } from './crown_finance_adapter.js';
import { SessionManager,validateIntegerText } from './validation.js';
import type {HallOfFameEntry} from '../core/streak_powers.js';
import { requireBankAccess } from './bank_access.js';
import { openMegaLotteryMenu,openColosseumMainMenu } from './combat_ui.js';
import {openArenaModes} from './arena_modes_ui.js';
import {readPracticeEntry} from './practice_return.js';
import { openSlayerLeaderboardMenu,openGloryEloLeaderboardMenu,sanitizePlayerDisplayName } from './slayer_standings.js';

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
}
export interface Installed {
  platform:EconomyPlatform;gateway:FinancialGateway;lottery:LotteryServices;combat:CombatServices;phoenix:PhoenixRecovery;
  weekly:WeeklyCompetition;evening:EveningCoordinator;teams:TeamService;staffReserve:StaffTreasuryReserve;
  milestoneCount?:(player:Player)=>number;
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
  return player.isValid&&available(state)&&world.getAllPlayers().some(p=>p.id===player.id&&p===player)&&
    state.platform.account(player)===account&&requireBankAccess(player,state.platform);
}
function broadcastReward(state:Installed,notice:Readonly<RewardNotice>):void {
  const pending=notice.pendingCoins>0?` Award recorded; ${notice.pendingCoins} coins protected pending account capacity.`:'';
  let message:string;
  if(notice.kind==='MEGA_CANCELLED')message='§e[MEGA] This week’s draw was cancelled: fewer than three buyers. Ticket refunds are credited or protected.';
  else if(notice.kind==='RAMPAGE'){
    message=`§c[RAMPAGE] ${name(state,notice.accountId)} reached five eligible wilderness kills. Civic bounty: ${notice.amount} coins.`;
    if(notice.accountId)distributeRampageCompasses(state,notice.accountId);
  }
  else message=`§6[${notice.kind}] ${name(state,notice.accountId)} ${notice.kind==='BOUNTY'?'earned':'won'} ${notice.amount} coins${notice.targetId?` for defeating ${name(state,notice.targetId)}`:''}.${pending}`;
  world.sendMessage(message);
  const recipient=[...state.online.values()].find(p=>p.account===notice.accountId)?.player;
  if(recipient?.isValid){
    recipient.sendMessage(`§a[Bank receipt] ${notice.paidCoins} coins credited.${pending}`);
    if(notice.kind!=='RAMPAGE'&&notice.kind!=='MEGA_CANCELLED'){
      try{recipient.playSound('random.levelup');recipient.spawnParticle('minecraft:totem_particle',recipient.location);}catch{/* Cosmetic failure cannot repay an award. */}
    }
  }
}

export function resolveAttackingPlayer(source?: EntityDamageSource): Player | undefined {
  if (!source) return undefined;
  if (source.damagingEntity?.typeId === 'minecraft:player') {
    return source.damagingEntity as Player;
  }
  const projectile = (source as any).damagingProjectile;
  if (projectile) {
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
  const bounty = state.combat.bounties().find(b => b.target === targetAccount);
  const episode = bounty?.episode ?? 1;
  const now = Date.now();
  for (const { account: hunterAccount, player } of state.online.values()) {
    if (hunterAccount === targetAccount) continue;
    if (!player.isValid) continue;
    if (hasPlayerBountyCompass(player, targetAccount, hunterAccount, episode)) continue;
    const existingIssuance = state.combat.getIssuance(hunterAccount, targetAccount, episode);
    if (existingIssuance?.status === 'AMBIGUOUS_BLOCKED' || existingIssuance?.status === 'DELIVERED') continue;
    try {
      ensureAcceptedHunt(state, hunterAccount, targetAccount, now);
    } catch (err) {
      console.warn(`[ECONOMY_COMBAT] Free Rampage entitlement failed for ${hunterAccount}: ${String(err)}`);
      continue;
    }
    const licenseId = `hunt_${hunterAccount}_${targetAccount}_ep${episode}_free`;
    deliverBountyCompass(state, player, hunterAccount, targetAccount, targetName, episode, licenseId, true);
  }
}

function ensureAcceptedHunt(state: Installed, hunterAccount: string, targetAccount: string, now: number): void {
  if (state.combat.isAcceptedHunter(hunterAccount, targetAccount, now)) return;
  const bounty = state.combat.bounties().find(b => b.target === targetAccount);
  if (!bounty || !state.combat.isWanted(targetAccount, now)) return;
  if(bounty.civic<=0&&state.combat.profile(targetAccount).streak.currentStreak<5)return;
  if(state.combat.newTermsVersion===2&&(eveningWindow(now).huntPaused||state.teams.sameTeam(hunterAccount,targetAccount)))return;
  if(state.gateway.read<{episode:number}>(`combat:counter_lost:${hunterAccount}:${targetAccount}`)?.episode===bounty.episode)return;
  const sequence = state.gateway.nextSequence(`hunt:${hunterAccount}`);
  state.combat.acceptHunt(hunterAccount, targetAccount, sequence, now, true);
}

export function installFinancialGameplay(platform:EconomyPlatform,milestoneCount?:(player:Player)=>number):void {
  if(installed){if(installed.platform!==platform)throw new Error('Finance platform already installed');return;}
  const tags=new Map<string,{hunter:string;hunterLife:number;targetLife:number;hunterDimension:string;targetDimension:string;expires:number}>();
  const retaliation=new Map<string,number>();
  const combatTagUntil=(account:string)=>{
    let expiry=0;for(const [pair,until] of retaliation)if(pair.split('/').includes(account))expiry=Math.max(expiry,until);return expiry;
  };
  const gateway=new FinancialGateway(platform.engine),weekly=new WeeklyCompetition(gateway),terms=weekly.launch()?2:1;
  const evening=new EveningCoordinator(gateway,{now:Date.now,verifiedWealth:()=>{
    const snapshot=getVerifiedWealthRanking(platform);if(snapshot.status!=='healthy')throw Error(snapshot.reason);return snapshot.entries;
  }});
  const baseAccess=teamBaseBridge(platform,gateway);
  const state:Installed={platform,milestoneCount,gateway,weekly,evening,staffReserve:createStaffReserveService(platform,gateway),lottery:new LotteryServices(gateway),
    teams:new TeamService(gateway,account=>!state.combat.isArenaAdmitted(account)&&!state.combatLog?.recovery.blocksGameplay(account)&&
      !state.combat.isWanted(account,Date.now())&&!state.combat.acceptedHunts(account,Date.now()).length&&
      combatTagUntil(account)<=Date.now(),baseAccess),
    combat:new CombatServices(gateway,terms),phoenix:new PhoenixRecovery(gateway,`phoenix_${Date.now()}_${Math.random().toString(36).slice(2)}`),online:new Map(),deathProducer:false,combatTagUntil,stop:[]};installed=state;
  state.stop.push(baseAccess.start(),installCacheItemUse(state),()=>evening.dispose());
  if(gateway.ready)evening.tick();
  const combatEffects=new CombatEffects(gateway,new NativeCombatEffects(owner=>{
    if(!available(state))return;
    const binding=[...state.online.values()].find(entry=>entry.account===owner);
    if(!binding?.player.isValid||platform.account(binding.player)!==owner||state.classify?.(binding.player)!=='WILDERNESS'||state.combat.isArenaAdmitted(owner))return;
    return binding.player as unknown as RewardPlayer;
  }));
  const online=(player:Player,respawn:boolean)=>{
    if(!player?.isValid||!available(state))return;
    const account=platform.account(player);state.online.set(player.id,{account,player});
    if(respawn){if(state.combat.newTermsVersion!==2&&!state.combat.isArenaAdmitted(account))cleanupPlayerBountyCompasses(player);combatEffectsFor(player).forgetAfterDeath();}
    if(!respawn)state.teams.observeOwnerActivity(account,Date.now());
    state.combat.beginLife(account,respawn,Date.now());
    if(platform.engine.isAccountFenced(account)){
      player.sendMessage('§e[Bank recovery] Your account has saved recovery to finish before services or rewards can be used. A held combat-log consequence requires operator review.');
      return;
    }
    state.gateway.retryClaims(account,Date.now());
    const inbox=state.lottery.takeInbox(account,Date.now());
    if(inbox){
      if(inbox.olderCount)player.sendMessage(`§e[Bank receipts] ${inbox.olderCount} earlier awards totaling ${inbox.olderCoins} coins were recorded.`);
      for(const notice of inbox.notices)player.sendMessage(`§a[Saved ${notice.kind} receipt] ${notice.amount} coins awarded${notice.pendingCoins?' with a protected pending claim':''}. Your current bank balance includes completed credits.`);
    }
    if(!respawn){
      showTeamInbox(player,state,account);
      for(const b of state.combat.bounties()){
        const isRampage=b.civic>0||state.combat.profile(b.target).streak.currentStreak>=5;
        if(b.target!==account&&isRampage&&state.combat.isWanted(b.target,Date.now())){
          if(!hasPlayerBountyCompass(player,b.target,account,b.episode)){
            const existingIssuance = state.combat.getIssuance(account, b.target, b.episode);
            if (existingIssuance?.status === 'AMBIGUOUS_BLOCKED' || existingIssuance?.status === 'DELIVERED') continue;
            try {
              ensureAcceptedHunt(state,account,b.target,Date.now());
            } catch (err) {
              console.warn(`[ECONOMY_COMBAT] Free Rampage entitlement failed on login for ${account}: ${String(err)}`);
              continue;
            }
            const targetName=name(state,b.target);
            const licenseId=`hunt_${account}_${b.target}_ep${b.episode}_free`;
            deliverBountyCompass(state, player, account, b.target, targetName, b.episode, licenseId, true);
          }
        }
      }
    }
  };
  for(const player of world.getAllPlayers())online(player,false);
  // A restarted match has no native combat proof to resume. Preserve original stakes via full cancellation refunds.
  if(available(state)){
    for(const match of state.combat.matches())if(match.state!=='GG')state.combat.settleArena(cancelMatch(match,'Server restart before committed result',Date.now()),Date.now());
    state.combat.settleSavedArenaOutcomes(Date.now());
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
  subscribe(after.playerSpawn,event=>{try{online(event.player,!event.initialSpawn);}catch(error){state.lastError=String(error);}});
  subscribe(after.playerLeave,event=>{
    const binding=state.online.get(event.playerId);state.online.delete(event.playerId);if(binding)encounters.clear(binding.account);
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
    const competitive=state.combat.newTermsVersion===2;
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
    if(event.damageSource?.cause==='magic'&&available(state)&&state.classify?.(event.hurtEntity)==='ARENA'&&
      state.arena?.qualified===true&&state.arena.allowPotionDamage?.(event.hurtEntity.id)===true)return;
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
      if(state.combat.newTermsVersion===2)state.combat.breakRespawnShield(hunter.account,hunterLife.sequence,now);
      if(targetZone==='WILDERNESS'&&hunterZone==='WILDERNESS')state.combatLog?.coordinator.acceptedHit(hunter.account,target.account);
      const episode=state.combat.newTermsVersion===2&&targetZone==='WILDERNESS'&&hunterZone==='WILDERNESS'&&!eveningWindow(now).huntPaused?
        state.combat.acceptedHunts(hunter.account,now).find(hunt=>hunt.target===target.account)?.episode:undefined;
      encounters.hit(hunter.account,target.account,hunterLife.sequence,targetLife.sequence,now,episode);
    }catch(error){encounterFailures.add(hunter.account);encounterFailures.add(target.account);state.lastError=String(error);console.warn(`[ECONOMY_COMBAT] Encounter evidence fenced: ${String(error)}`);return;}
    retaliation.set(`${target.account}/${hunter.account}`,now+10000);
    const competitive=state.combat.newTermsVersion===2,huntPaused=competitive?eveningWindow(now).huntPaused:isBountyGracePeriod(now);
    if(competitive||!huntPaused)tags.set(target.account,{hunter:hunter.account,hunterLife:hunterLife.sequence,targetLife:targetLife.sequence,hunterDimension:hunter.player.dimension.id,targetDimension:target.player.dimension.id,expires:now+10000});
    if(!huntPaused){
      ensureAcceptedHunt(state,hunter.account,target.account,now);
      try{if(state.combat.recordHunterHit(target.account,hunter.account,event.damage,now,targetZone==='WILDERNESS'&&hunterZone==='WILDERNESS'))combatEffects.pump(target.account,now);}
      catch(error){state.lastError=String(error);console.warn(`[ECONOMY_COMBAT] Adrenaline held: ${String(error)}`);}
    }
  });
  const dieSupported=subscribe(after.entityDie,event=>{
    if(!available(state)||!state.classify)return;
    const target=state.online.get(event.deadEntity?.id);if(!target)return;
    state.combatLog?.coordinator.confirmedOrdinaryDeath(target.account);
    const targetZone=state.classify(target.player);
    if(targetZone==='ARENA'||state.combat.isArenaAdmitted(target.account)){
      try{encounters.clear(target.account);state.combat.recordArenaDeath(target.account,Date.now());tags.delete(target.account);}
      catch(error){state.lastError=String(error);console.warn(`[ECONOMY_COMBAT] Arena death recovery held: ${String(error)}`);}
      return;
    }
    if(state.combat.newTermsVersion!==2)cleanupPlayerBountyCompasses(target.player);
    try{
      const life=gateway.read<{sequence:number;dead:boolean}>(`combat:life:${target.account}`);if(!life||life.dead)return;
      const killerPlayer=resolveAttackingPlayer(event.damageSource);
      const killer=killerPlayer?state.online.get(killerPlayer.id):undefined,tag=tags.get(target.account),now=Date.now();
      const direct=killer&&killer.player.dimension.id===target.player.dimension.id?killer.account:undefined;
      const consequence=state.combatLog?.recovery.read(target.account);
      const forced=consequence?.phase==='EXECUTING'&&consequence.executionEntityId===target.player.id&&consequence.lifeSequence===life.sequence;
      const competitive=state.combat.newTermsVersion===2;
      const attributed=forced?((competitive||state.combat.isAcceptedHunter(consequence.opponentAccountId,target.account,now))?consequence.opponentAccountId:undefined):
        direct??validHunterAttribution(tag&&tag.targetLife===life.sequence?{hunter:tag.hunter,expires:tag.expires,dimension:tag.targetDimension}:undefined,now,target.player.dimension.id);
      if(attributed&&!competitive)ensureAcceptedHunt(state,attributed,target.account,now);
      const killerLifeSequence=attributed?(tag?.hunter===attributed&&tag.targetLife===life.sequence?tag.hunterLife:gateway.read<{sequence:number}>(`combat:life:${attributed}`)?.sequence):undefined;
      state.combat.pendingDeath({victim:target.account,killer:attributed,...(killerLifeSequence?{killerLifeSequence}:{}),lifeSequence:life.sequence,now,wilderness:forced||!competitive||targetZone==='WILDERNESS',serverVerified:!encounterFailures.has(target.account)&&(!attributed||!encounterFailures.has(attributed)),...(attributed?{encounter:encounters.evidence(target.account,attributed,now)}:{})});
      tags.delete(target.account);encounters.clear(target.account);state.combat.resolvePendingDeaths();
      if(forced&&state.combatLog)state.combatLog.coordinator.acknowledge(combatLogRequest(consequence),{death:true,financial:true});
      if((!competitive&&attributed) || !state.combat.isWanted(target.account, now)){
        for(const b of state.online.values())cleanupPlayerBountyCompasses(b.player,{target:target.account});
        for(const p of world.getAllPlayers())cleanupPlayerBountyCompasses(p,{target:target.account});
      }
    }catch(error){state.lastError=String(error);console.warn(`[ECONOMY_COMBAT] Pending death resolution fenced: ${String(error)}`);}
  });
  state.deathProducer=preHurtSupported&&dieSupported&&typeof after.entityHurt?.subscribe==='function';
  const samples=new Map<string,{time:number;location:{x:number;y:number;z:number};dimension:string;biome:string}>();
  const heartbeatTimes=new Map<string,number>();
  const trackerTick=(now:number)=>{
    const active=[...state.online.values()];
    const byAccount=new Map(active.map(binding=>[binding.account,binding.player]));
    for(const binding of active){
      const hunter=binding.player;
      if(!hunter.isValid)continue;
      const held=getHeldBountyCompassIdentity(hunter);
      if(!held||held.hunter!==binding.account)continue;
      const issuance=state.combat.getIssuance(binding.account,held.target,held.episode);
      if(issuance?.status!=='DELIVERED'||issuance.licenseId!==held.licenseId||
        !state.combat.isAcceptedHunter(binding.account,held.target,now))continue;
      const bounty=state.combat.bounties().find(entry=>entry.target===held.target);
      if(!bounty||bounty.episode!==held.episode)continue;
      const targetAccount=held.target;
      const paused=state.combat.newTermsVersion===2?eveningWindow(now).huntPaused:isBountyGracePeriod(now),target=byAccount.get(targetAccount);
      if(!paused&&target?.isValid){
        const interval=state.combat.profile(targetAccount).streak.currentStreak>=7?5000:30000;
        const previous=samples.get(targetAccount);
        if(!previous||now-previous.time>=interval){
          let biome='Unknown';try{biome=target.dimension.getBiome(target.location)?.id??'Unknown';}catch{}
          samples.set(targetAccount,{time:now,location:{...target.location},dimension:target.dimension.id,biome});
        }
      }
      const sample=samples.get(targetAccount);
      const isLookingAtTarget=target&&target.isValid&&target.dimension.id===hunter.dimension.id&&
        (target.location.x-hunter.location.x)**2+(target.location.y-hunter.location.y)**2+(target.location.z-hunter.location.z)**2<=64;
      const reticle=isLookingAtTarget?`\n§c🎯 LOCKED: ${name(state,targetAccount)} (Wanted Outlaw)`:'';
      const text=(paused?'🧭 Hunting paused until midnight Chicago':formatTrackerCompassHud({isOnline:!!target?.isValid,
        targetDimensionId:sample?.dimension,hunterDimensionId:hunter.dimension.id,targetLocation:sample?.location,hunterLocation:hunter.location,targetBiome:sample?.biome})+
        (sample?` [${Math.max(0,Math.floor((now-sample.time)/1000))}s old]`:''))+reticle;
      try{writeHudOnce(hunter,text,{priority:'direction',ticks:30});}catch{}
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
        (target.location.x-hunter.location.x)**2+(target.location.z-hunter.location.z)**2<=150**2&&now-(heartbeatTimes.get(targetAccount)??0)>=5000){
        heartbeatTimes.set(targetAccount,now);try{target.playSound('random.orb',{pitch:0.5,volume:0.35});target.sendMessage('§c[Hunt] An accepted bounty hunter is nearby.');}catch{}
      }
    }
    for(const key of samples.keys())if(!active.some(binding=>state.combat.isAcceptedHunter(binding.account,key,now)))samples.delete(key);
    for(const key of heartbeatTimes.keys())if(!byAccount.has(key))heartbeatTimes.delete(key);
  };
  const phoenixRecoveryNotices=new Set<string>();
  const passives=new StreakPassives();
  const interval=system.runInterval(()=>{
    if(!available(state))return;
    try { notifyTreasuryOperators(world.getAllPlayers(),platform.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0,Date.now()); }
    catch(error) { console.warn(`[Treasury monitor] ${String(error)}`); }
    try{
      state.evening.tick();
      if(state.weekly.launch()){
        const refill=state.staffReserve.tick(Date.now());
        if(refill.notice)for(const player of world.getAllPlayers())if(player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator)player.sendMessage(`§e[Treasury] ${refill.notice}`);
      }
      state.combat.settleSavedArenaOutcomes(Date.now());
      for(const record of state.combat.pendingPracticeReturns().slice(0,8)){
        try{state.arena?.returnPractice?.(record);}catch(error){state.lastError=String(error);/* Protected pending state retains the exact return without native death or item replay. */}
      }
      for(const player of world.getAllPlayers().slice(0,256))if(!state.online.has(player.id))online(player,false);
      state.lottery.tick(Date.now());state.combat.resolvePendingDeaths();state.combat.settleExpired(Date.now());
      for(const auction of platform.engine.getLedger().auctions.values())if(auction.status==='OPEN'&&Date.now()>=(auction.settlementEpochMs??auction.endEpochMs)){
        const result=platform.engine.settleCrownAuction(auction.id);if(!result.ok)throw Error(result.error.message);
      }
      state.weekly.fundCharters(Date.now());
      const countBeforeOpen = platform.engine.getLedger().auctions.size;
      const opened = platform.engine.openCrownAuction();
      if (opened?.ok && opened.value && platform.engine.getLedger().auctions.size > countBeforeOpen) {
        const lot = opened.value;
        const message = `Crown Auction: ${CROWN_LOTS[lot.day - 1].name}. Bidding closes ${chicagoTime(lot.endEpochMs)}.`;
        world.sendMessage(message);
        for (const player of world.getAllPlayers()) if (player.isValid) showScreenNotice(player, message);
      }
      if(state.arena?.qualified){
        const nextMatch=state.combat.advanceArenaQueue(Date.now(),account=>state.arena?.eligible(account)===true);
        if(nextMatch){const match=state.combat.matches().find(m=>m.matchId===nextMatch);if(match)void Promise.resolve(state.arena.admit(match)).catch(error=>{state.lastError=String(error);console.warn(`[Arena queue] Admission recovery held: ${String(error)}`);});}
      }
      const now=Date.now(),window=eveningWindow(now),clockNotices=state.evening.notices().slice(0,8);
      for(const notice of clockNotices){
        const current=notice.dateKey===window.dateKey&&(notice.kind==='WILDERNESS_PEACE'?window.wildernessPeace:
          notice.kind==='CENTER_INVITATION'?now>=window.invitationAt&&!window.wildernessPeace:
          notice.kind==='HUNT_PAUSED'?window.huntPaused&&now<window.invitationAt:!window.huntPaused);
        if(!current)continue;
        const message=notice.kind==='CENTER_INVITATION'?'§eTown center: results and rewards at 22:00 Chicago. Attendance is optional.':
          notice.kind==='WILDERNESS_PEACE'?'§aWilderness peace until 00:00 Chicago. Arena matches may continue.':
          notice.kind==='HUNT_PAUSED'?'§eHunts pause until midnight. Ordinary wilderness PvP continues until 22:00 Chicago.':
          '§aWilderness PvP and unexpired hunts have resumed. Contract deadlines stay unchanged.';
        for(const player of world.getAllPlayers().slice(0,256))if(player.isValid){
          try{player.sendMessage(message);if(notice.kind==='CENTER_INVITATION')showScreenNotice(player,message);}catch{/* Informational notice; no financial delivery obligation. */}
        }
      }
      if(clockNotices.length)state.evening.acknowledgeNotices(clockNotices.map(n=>n.id),now);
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
      for(const [key,tag] of tags)if(tag.expires<=Date.now())tags.delete(key);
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
        const issuances=state.combat.hunterIssuances(binding.account);
        for(const iss of issuances){
          if((iss.status==='READY'||iss.status==='PENDING_INVENTORY_SPACE')&&canRetryDelivery(iss)){
            if(!state.combat.isWanted(iss.target,Date.now()))continue;
            const inv=(p.getComponent('minecraft:inventory') ?? p.getComponent('inventory')) as {container?:{emptySlotsCount?:number;size?:number;getItem?(slot:number):any;addItem(item:ItemStack):any}}|undefined;
            let emptyCount=inv?.container?.emptySlotsCount;
            if(emptyCount===undefined&&typeof inv?.container?.getItem==='function'){
              emptyCount=0;
              const size=typeof inv.container.size==='number'?inv.container.size:36;
              for(let i=0;i<size;i++)if(!inv.container.getItem(i))emptyCount++;
            }
            if(emptyCount!==undefined&&emptyCount>0){
              deliverBountyCompass(state,p,iss.hunter,iss.target,name(state,iss.target),iss.episode,iss.licenseId,iss.kind==='FREE_RAMPAGE');
            }
          }
        }
        const phoenixLease=state.phoenix.arm(binding.account,Date.now())??state.phoenix.current(binding.account);
        if(phoenixLease?.spentReason==='UNCERTAIN_RESTART'){
          const notice=`${binding.account}:${phoenixLease.id}`;
          if(!phoenixRecoveryNotices.has(notice)){p.sendMessage('§e[Phoenix] A restart left your previous charge uncertain. It counts as spent for this streak; your streak itself is preserved.');phoenixRecoveryNotices.add(notice);}
        }
        combatEffectsFor(p).maintain();
        combatEffects.pump(binding.account,Date.now());
        const prof=state.combat.profile(binding.account);
        const zone=state.classify?.(p);
        passives.update(p,prof.streak.currentStreak,zone==='ARENA'||state.combat.isArenaAdmitted(binding.account),zone!==undefined);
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
      state.lastError=undefined;
    }catch(error){state.lastError=String(error);console.warn(`[ECONOMY_FINANCE] Service held: ${String(error)}`);}
  },20);state.stop.push(()=>system.clearRun(interval));
}
export function setFinancialCombatPort(port:ArenaAdmissionPort|undefined,classify:(player:Player)=>'PLAZA_SAFE'|'ARENA'|'WILDERNESS'):void {
  if(!installed)return;installed.arena=port;installed.classify=player=>{const zone=classify(player);return zone==='ARENA'?zone:townAt(player.dimension.id,player.location)?'PLAZA_SAFE':zone;};
}
export function resetFinancialGameplayForTesting():void {
  for(const stop of installed?.stop??[])try{stop();}catch{}
  installed=undefined;
}
function financialError(player:Player,error:unknown):void {if(player.isValid)player.sendMessage(`§c[Bank] ${error instanceof Error?error.message:String(error)}`);}
function leaveArenaPractice(state:Installed,player:Player,account:string):void {
  if(!player.isValid||!world.getAllPlayers().some(p=>p===player)||state.platform.account(player)!==account)throw Error('Practice exit session changed');
  const match=state.combat.matches().find(m=>m.matchId===state.combat.profile(account).arenaMatch);
  if(match){
    if(match.kind!=='CASUAL'&&match.kind!=='FFA')throw Error('A ranked match cannot use the safe practice exit');
    if(!state.arena?.withdrawPractice)throw Error('Practice exit recovery is unavailable');state.arena.withdrawPractice(account);
    player.sendMessage('§a[Practice] Participation ended. Your verified entryway return is being completed.');
  }else if(state.combat.isPracticeReturnPending(account)){
    const record=state.combat.pendingPracticeReturns().find(r=>r.accountId===account);if(record)state.arena?.returnPractice?.(record);
    player.sendMessage('§e[Practice] Your saved return remains protected until its native readback succeeds.');
  }else{state.combat.cancelQueue(account,Date.now());player.sendMessage('§a[Colosseum] Waiting queue cancelled. Any reserved stake is refunded.');}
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
    if(cmd==='!slayer'||cmd==='!glory'){
      const accounts=[...state.platform.engine.getLedger().accounts.values()];
      const profile=(id:string)=>showProfile(player,state,{kind:'player',id},()=>validPlayer(state,player,account));
      if(cmd==='!slayer')await openSlayerLeaderboardMenu(player,accounts.map(a=>({...state.combat.profile(a.accountId).streak,accountId:a.accountId,displayName:a.displayName})),0,profile);
      else await openGloryEloLeaderboardMenu(player,accounts.map(a=>{const p=state.combat.profile(a.accountId);return {accountId:a.accountId,displayName:a.displayName,gloryElo:p.elo,wins:p.arenaWins,losses:p.arenaLosses,matchesPlayed:p.arenaWins+p.arenaLosses+p.arenaDraws};}),0,profile);
      return true;
    }
    if(cmd==='!arena'||cmd==='!colosseum'){
      if(!state.arena?.qualified){player.sendMessage('§c[Colosseum] Service unavailable: native death, gravestone and respawn protection not qualified.');return true;}
      await openArenaModes(player,{valid:()=>validPlayer(state,player,account),practiceAvailable:()=>state.arena?.practiceQualified===true,
        leavePractice:()=>leaveArenaPractice(state,player,account),
        joinPractice:async format=>{
          if(!validPlayer(state,player,account)||!state.arena?.practiceQualified||!state.arena.practiceEligible?.(account,format==='ffa'))throw Error('Practice entry, session or outside combat obligations changed');
          const now=Date.now(),entry=readPracticeEntry(player),sequence=state.gateway.nextSequence(`arena:${account}`),eligible=(id:string)=>state.arena?.practiceEligible?.(id,format==='ffa')===true;
          const queued=format==='ffa'?state.combat.joinFfaPractice(account,entry,sequence,now,eligible):state.combat.joinCasualArena(account,format,entry,sequence,now,eligible);
          player.sendMessage(queued.queued?'§a[Practice] Joined the free queue; waiting for matching players and the shared arena.':'§a[Practice] Admission is preparing. Combat stays protected until Fight.');
          if(queued.matchId){const match=state.combat.matches().find(m=>m.matchId===queued.matchId);if(match)await state.arena.admit(match);}
        },
        ranked:()=>openColosseumMainMenu(player,{balance:state.platform.engine.getAccount(account)!.coins,onQueue:async(mode,stake)=>{
        if(!validPlayer(state,player,account)||!state.arena?.qualified)throw Error('Player session or arena readiness changed');
        if(!state.arena.eligible(account))throw Error('Player equipment or admission ineligible');
        const queued=state.combat.joinArena(account,mode,stake,state.gateway.nextSequence(`arena:${account}`),Date.now(),id=>state.arena!.eligible(id));
        if(queued.matchId){
          const match=state.combat.matches().find(m=>m.matchId===queued.matchId)!;
          await state.arena.admit(match);
        }
        player.sendMessage(queued.queued?'§a[Colosseum] Stake reserved; waiting for matching players and the shared arena.':'§a[Colosseum] Stakes reserved; match staging.');
      }})});return true;
    }
    if(cmd==='!mega'){
      const round=state.lottery.mega(),sequence=state.gateway.nextSequence(`mega:${account}`);
      if(!round||round.status!=='OPEN'){
        const status=round?.status==='DRAWN'?'This draw has finished. Check your bank account for winnings.':round?.status==='CANCELLED'?'This round closed without enough players. Refunds go to the original buyers.':'Ticket sales are closed. Check back for the next funded Saturday draw.';
        await showMenu(player,{area:'Saturday Mega Lottery',body:[status],buttons:[]});
        return true;
      }
      await openMegaLotteryMenu(player,{roundState:round,userTickets:round?.accountTicketCounts[account]??0,
        playerBalance:state.platform.engine.getAccount(account)!.coins,onBuyTickets:async count=>{
          try{
            if(!atService()||!validPlayer(state,player,account))throw Error('Bank/player state changed');
            const token=SessionManager.token(player),current=state.lottery.mega(),balance=state.platform.engine.getAccount(account)!.coins;
            if(balance<count*10)throw Error('Not enough available coins for these entries');
            if(!round||!current||current.roundId!==round.roundId||current.accountTicketCounts[account]!==round.accountTicketCounts[account])throw Error('Mega round or your entries changed. Reopen the lottery');
            const review = await showConfirm(player, {
              area: 'Confirm Mega entries', screen: '',
              lines: [`Round: ${current.roundId}\nDraw: Saturday 22:00 Chicago\nTickets: ${count}\nCost: ${count*10} coins\nBalance after purchase: ${balance-count*10} coins\n\nPayment automatically registers these entries. No physical ticket or second enrollment is needed. If quorum fails, the full ticket cost is refunded.`],
              confirmLabel: 'Pay and enter'
            });
            if(review !== 'confirmed')return {success:false,error:'Purchase cancelled; no coins paid.'};
            const latest=state.lottery.mega();
            if(!atService()||!validPlayer(state,player,account)||!SessionManager.isCurrent(player,token)||!latest||latest.roundId!==current.roundId||latest.accountTicketCounts[account]!==current.accountTicketCounts[account]||state.platform.engine.getAccount(account)!.coins!==balance)throw Error('Mega round, balance, entries or session changed. Reopen to review');
            state.lottery.buyMega(account,count,sequence,Date.now());return {success:true};
          }
          catch(error){return {success:false,error:String(error)};}
        }});return true;
    }
    if(!SessionManager.acquire(player,'financial_service'))return true;
    const financialToken=SessionManager.token(player);
    try{
      if(cmd==='!daily'||cmd==='!lottery'){
        const bought=state.lottery.dailyTicketsToday(account,Date.now()),sequence=state.gateway.nextSequence(`daily:${account}`),round=state.lottery.daily(Date.now());
        const civil=utcEpochToChicagoCivil(Date.now()), saturday=dayOfWeek(civil.year,civil.month,civil.day)===6;
        const balance=state.platform.engine.getAccount(account)!.coins;
        const limit=saturday?0:Math.max(0,Math.min(5-bought,Math.floor(balance/5)));
        const entries=round.tickets.find(entry=>entry.accountId===account)?.tickets??0;
        const body=
          `§6${state.platform.engine.getLedger().monetary.lotteryPotCoins} coins in the draw§r\nNext draw · ${chicagoTime(round.nextDraw)}\n\n`+
          `Your entries · ${entries} in this round\nBought today · ${bought}/5     Balance · ${balance} coins\n\n`+
          (saturday?'Daily sales reopen Sunday. Saturday is the Mega draw.':bought>=5?'You have all five tickets for today.':limit===0?'One entry costs 5 coins. Add funds at the bank.':'Choose your entries. The next screen shows your total.')+
          '\nTwo different players must enter for a draw. Your entries carry over.'
        ;
        const counts=Array.from({length:limit},(_,i)=>i+1);
        const choice=await showMenu(player,{area:'Daily Lottery',body:[body],buttons:counts.map(n=>({id:'tickets:'+n,
          label:n+' ticket'+(n===1?'':'s')+' · '+(n*5)+' coins',icon:'textures/items/paper'})),exit:'close'});
        const count=choice.kind==='selected'?counts.find(n=>'tickets:'+n===choice.id):undefined;
        if(count!==undefined&&atService()&&validPlayer(state,player,account)&&SessionManager.isCurrent(player,financialToken)){
          const cost=count*5,balance=state.platform.engine.getAccount(account)!.coins,token=SessionManager.token(player),day=utcEpochToChicagoCivil(Date.now()).dateKey;
          if(balance<cost)throw Error('Not enough available coins for these tickets');
          const review = await showConfirm(player, {
            area: 'Confirm Daily entries', screen: '',
            lines: [`Round: ${round.round}\nDraw: ${chicagoTime(round.nextDraw)}\nTickets: ${count}\nCost: ${cost} coins\nBalance after purchase: ${balance-cost} coins\n\nPayment automatically registers your entries. No physical ticket or second enrollment is needed. Entries carry over until an eligible draw.`],
            confirmLabel: 'Pay and enter'
          });
          if(review !== 'confirmed')return true;
          const latest=state.lottery.daily(Date.now());
          if(!atService()||!validPlayer(state,player,account)||!SessionManager.isCurrent(player,token)||latest.round!==round.round||latest.nextDraw!==round.nextDraw||utcEpochToChicagoCivil(Date.now()).dateKey!==day||state.lottery.dailyTicketsToday(account,Date.now())!==bought||state.platform.engine.getAccount(account)!.coins!==balance)throw Error('Daily round, balance, entries or session changed. Reopen to review');
          const receipt=state.lottery.buyDaily(account,count,sequence,Date.now());player.sendMessage(`§a[Daily] Receipt — round ${receipt.round}: ${receipt.cost} coins paid; ${count} entries registered automatically; ${receipt.tickets}/5 tickets today. Balance: ${state.platform.engine.getAccount(account)!.coins} coins.`);
        }return true;
      }
      if(cmd==='!treasury'){
        if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator){player.sendMessage('§cOperator permission required.');return true;}
        const sequence=(state.platform.engine.getAccount(account)!.lastRoyalDepositSequence??0)+1;
        const form=await new ModalFormData().title('Royal Treasury replenishment').textField(
          `Free reserve: ${state.platform.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0} coins. Starting reserve target: ${STARTING_TREASURY_DIAMONDS} diamonds (${STARTING_TREASURY_COINS} coins). Deposit ordinary diamonds from your inventory (10 coins each).`,'Whole diamonds',{defaultValue:(state.platform.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0)===0?String(STARTING_TREASURY_DIAMONDS):''}).show(player);
        if(form.canceled||!form.formValues||!validPlayer(state,player,account)||player.playerPermissionLevel!==PlayerPermissionLevel.Operator)return true;
        const amount=validateIntegerText(String(form.formValues[0]),1,1000000,'Diamonds');if(!amount.valid)throw Error(amount.error);
        const result=state.platform.engine.depositRoyalDiamonds(account,amount.value!,sequence);if(!result.ok)throw Error(result.error.message);
        player.sendMessage(`§a[Treasury] ${result.value.depositedDiamonds} diamonds deposited; free reserve ${result.value.treasuryCoins} coins. No personal coins issued.`);return true;
      }
      if(!state.deathProducer||!state.classify){player.sendMessage('§c[Bounty] Service unavailable: native death attribution and protected zones are not ready.');return true;}
      await bountyMenu(state,player,account,cmd==='!trophies');return true;
    }finally{if(SessionManager.isCurrent(player,financialToken))SessionManager.release(player);}
  }catch(error){financialError(player,error);return true;}
}

async function bountyMenu(state:Installed,player:Player,account:string,openTrophies=false):Promise<void> {
  const token=SessionManager.token(player),valid=()=>validPlayer(state,player,account)&&SessionManager.isCurrent(player,token);
  for(let round=0;round<20&&valid();round++){
  const bounties=state.combat.bounties(),now=Date.now();
  type BountyChoice='targets'|'post'|'contributions'|'trophies'|'hall'|'rules';
  const main=openTrophies&&round===0?{kind:'selected' as const,id:'trophies'}:await showMenu<BountyChoice>(player,{area:'Bounties',exit:'close',
    body:[bounties.length?`${tone('value',String(bounties.length))} active ${bounties.length===1?'bounty':'bounties'}.`:'No active bounties right now.','Hunt a target for its reward, or post a bounty on someone.'],
    buttons:[
      {id:'targets',label:'Browse targets',role:'primary',detail:`${bounties.length} listed`,icon:'textures/items/iron_sword'},
      {id:'post',label:'Post a bounty',detail:'10–50 coins + 10% fee',icon:'textures/items/paper'},
      {id:'contributions',label:'My contributions',detail:'Cancel and refund'},
      {id:'trophies',label:'My trophies'},
      {id:'hall',label:'Hall of Fame'},
      {id:'rules',label:'Rules & fees',icon:'textures/items/book_normal'},
    ]});
  if(main.kind!=='selected'||main.id==='exit'||!valid())return;
  if(main.id==='rules'){await showMenu(player,{area:'Bounties',screen:'Rules & fees',body:[bountyRules(state.combat.newTermsVersion)],buttons:[],exit:'close'});return;}
  if(main.id==='targets'){
    let page=0,selectedBounty:typeof bounties[number]|undefined;
    for(let step=0;step<50&&!selectedBounty;step++){
      const view=paginate(bounties,page);page=view.page;
      const listed=await showMenu(player,{area:'Bounties',screen:'Targets',pager:{page:view.page,pages:view.pages},
        body:[bounties.length?'Choose a target to see its reward and expiry.':'No one has a bounty right now.'],
        buttons:view.items.map(b=>({id:'target:'+b.target,label:name(state,b.target),detail:bountyRow(b,now,state.combat.isWanted(b.target,now),state.combat.newTermsVersion)}))});
      if(listed.kind!=='selected'||!valid())return;
      if(listed.id==='exit')break;
      if(listed.id==='previous'){page--;continue;}if(listed.id==='next'){page++;continue;}
      selectedBounty=view.items.find(b=>'target:'+b.target===listed.id);
    }
    if(!selectedBounty)continue;
    const target=selectedBounty.target,sequence=state.gateway.nextSequence(`hunt:${account}`);
    const hunt=await showMenu(player,{area:'Bounties',screen:`Hunt ${name(state,target)}`,
      body:[bountyDetails(selectedBounty),'',`Accepting costs ${tone('value','2 coins')} and gives you a compass that tracks this target. Only accepted hunters can start this hunt.`],
      buttons:[{id:'accept',label:'Accept hunt (2 coins)',role:'primary',detail:'Includes a tracking compass',icon:'textures/items/compass_item'}]});
    if(hunt.kind!=='selected'||!valid())return;
    if(hunt.id==='accept'){
      await changeMenuInventory(player,()=>{
        if(!valid())return;
        if(JSON.stringify(state.combat.bounties().find(row=>row.target===target))!==JSON.stringify(selectedBounty))throw Error('This bounty changed; reopen it before accepting');
        const inv=(player.getComponent('minecraft:inventory') ?? player.getComponent('inventory')) as { container?: { emptySlotsCount?: number; size?: number; getItem?(slot: number): any; addItem(item: ItemStack): any } } | undefined;
        const episode = selectedBounty.episode ?? 1;
        const issued=state.combat.getIssuance(account,target,episode);
        if(issued?.status==='REVOKED')cleanupPlayerBountyCompasses(player,{hunter:account,target,episode,licenseId:issued.licenseId});
        if(issued&&issued.status!=='REVOKED'&&hasPlayerBountyCompass(player,target,account,episode,issued.licenseId)){
          player.sendMessage(`§a[Hunt] You already have an active tracking compass for ${name(state,target)}.`);
          return;
        }
        if (!inv?.container) {
          player.sendMessage("§cCannot access inventory. Please try again.");
          return;
        }
        let emptyCount = inv.container.emptySlotsCount;
        if (emptyCount === undefined && typeof inv.container.getItem === 'function') {
          emptyCount = 0;
          const size = typeof inv.container.size === 'number' ? inv.container.size : 36;
          for (let i = 0; i < size; i++) {
            if (!inv.container.getItem(i)) emptyCount++;
          }
        }
        if (emptyCount !== undefined && emptyCount <= 0) {
          player.sendMessage("§cInventory is full. Please free a slot before accepting this hunt.");
          return;
        }
        const receipt=state.combat.acceptHunt(account,target,sequence,Date.now());
        deliverBountyCompass(state, player, account, target, name(state, target), episode, receipt.licenseId, false);
      });
    }
    return;
  }
  if(main.id==='post'){
    const accounts=[...state.platform.engine.getLedger().accounts.values()].filter(a=>a.accountId!==account).slice(0,256);
    if(!accounts.length){player.sendMessage('No other registered players are available for a bounty yet.');return;}const sequence=state.gateway.nextSequence(`bounty:${account}`);
    const response=await new ModalFormData().title(menuTitle('Bounties','Post a bounty')).dropdown('Target',accounts.map(a=>a.displayName),{defaultValueIndex:0})
      .dropdown('Reward + 10% fee',['10 + 1 = 11 coins','20 + 2 = 22 coins','30 + 3 = 33 coins','40 + 4 = 44 coins','50 + 5 = 55 coins'],{defaultValueIndex:0}).show(player);
    if(response.canceled||!response.formValues||!valid())return;
    const target=accounts[Number(response.formValues[0])],amountIndex=Number(response.formValues[1]),amount=(amountIndex+1)*10;if(!target||!Number.isSafeInteger(amountIndex)||amountIndex<0||amountIndex>4)throw Error('Target or amount selection changed');
    const quotedExpiry=bountyScheduleForTerms(Date.now(),state.combat.newTermsVersion).expires,balance=state.platform.engine.getAccount(account)!.coins;
    const confirm=await buildConfirm({area:'Bounties',screen:'Confirm bounty',confirmLabel:`Pay ${amount+amount/10} coins`,lines:[
      `Bounty on ${tone('value',name(state,target.accountId))}`,
      `Reward ${amount} + fee ${amount/10} = ${tone('value',`${amount+amount/10} coins`)}`,
      `Your balance after: ${tone('value',`${balance-amount-amount/10} coins`)}`,
      `Expires: ${bountyTime(quotedExpiry)}`,
      tone('muted','You can cancel an unclaimed reward after 4 hours. The fee is not refunded.')]}).show(player);
    if(confirm.canceled||confirm.selection!==0||!valid())return;
    if(state.platform.engine.getAccount(account)!.coins!==balance||bountyScheduleForTerms(Date.now(),state.combat.newTermsVersion).expires!==quotedExpiry)throw Error('Balance or bounty deadline changed; reopen the posting review');
    const receipt=state.combat.postBounty(account,target.accountId,amount,sequence,Date.now());player.sendMessage(`§a[Bounty] ${receipt.cost} coins charged. Saved expiry: ${bountyTime(receipt.expires)}.`);
  }else if(main.id==='contributions'){
    const own=bounties.flatMap(b=>b.contributions.filter(c=>c.poster===account).map(c=>({target:b.target,contribution:c})));
    const sequence=state.gateway.nextSequence(`bounty:${account}`);
    const picked=await showMenu(player,{area:'Bounties',screen:'My contributions',
      body:[own.length?'Choose one to cancel. The reward comes back; the fee does not.':'You have no active contributions.'],
      buttons:own.map(row=>({id:'contribution:'+row.target+':'+row.contribution.id,label:name(state,row.target),detail:`${row.contribution.amount} coins`}))});
    if(picked.kind!=='selected'||picked.id==='exit'||!valid())return;
    const row=own.find(r=>'contribution:'+r.target+':'+r.contribution.id===picked.id);if(!row)return;
    const sure=await showConfirm(player,{area:'Bounties',screen:'Cancel contribution',destructive:true,confirmLabel:'Cancel and refund',cancelLabel:'Keep bounty',
      lines:[`Cancel your ${tone('value',`${row.contribution.amount} coins`)} on ${name(state,row.target)}?`,'The reward is refunded. The posting fee is kept.']});
    if(sure!=='confirmed'||!valid())return;
    const result=state.combat.cancelBounty(account,row.target,row.contribution.id,sequence,Date.now());
    player.sendMessage(`§a[Bounty] Refunded ${result.paidCoins} coins; protected pending ${result.pendingCoins}. Posting fee retained.`);
  }else if(main.id==='trophies'){
    const trophies=new CombatTrophies(state.gateway);let offset=0;
    while(valid()){
      const records=trophies.records(account).filter(record=>record.status!=='DELIVERED');
      offset=Math.min(offset,Math.max(0,Math.ceil(records.length/20)-1)*20);
      const visible=records.slice(offset,offset+20);
      const response=await showMenu(player,{area:'My bounty trophies',body:['Named vanilla heads commemorate successful hunts. If your inventory is full, your trophy stays here.'],
        buttons:visible.map(r=>({id:'trophy:'+r.key,label:name(state,r.target),detail:r.status})),pager:{page:Math.floor(offset/20),pages:Math.max(1,Math.ceil(records.length/20))},exit:'close'});
      if(response.kind!=='selected'||!valid())return;
      if(response.id==='previous'){offset=Math.max(0,offset-20);continue;}
      if(response.id==='next'){offset+=20;continue;}
      const record=visible.find(r=>'trophy:'+r.key===response.id);if(!record)return;
      if(record.status!=='PENDING'){
        const observed=observeTrophyDelivery(player,record,()=>validPlayer(state,player,account));
        if(observed){trophies.acknowledgeObservedDelivery(account,record.key,observed,Date.now());player.sendMessage('§a[Trophy] Your saved trophy was found. Delivery acknowledged; no second item was issued.');}
        else player.sendMessage('§e[Trophy] Delivery is uncertain. Operator review is needed; no second item will be issued automatically.');
        continue;
      }
      const status=await changeMenuInventory(player,()=>{
        if(!valid())throw Error('Bounty trophy session changed');
        const prepared=prepareTrophy(player,record,{target:name(state,record.target),hunter:name(state,record.hunter)},()=>validPlayer(state,player,account));
        return trophies.claim(account,record.key,prepared,Date.now());
      });
      player.sendMessage(status==='DELIVERED'?'§a[Trophy] Your bounty trophy was delivered.':status==='PENDING'?'§e[Trophy] Free one inventory slot, then collect again.':'§e[Trophy] Delivery held for operator recovery.');
      return;
    }
  }else if(main.id==='hall'){
    await hallOfFameMenu(state,player,account);
  }
  return;
  }
}

/** Read-only presentation of the latest committed induction for each account.
 * The outer bounty menu owns the form session; browsing never repeats an award. */
async function hallOfFameMenu(state:Installed,player:Player,account:string):Promise<void> {
  let page=0;
  for(let iteration=0;iteration<50&&validPlayer(state,player,account);iteration++){
    const rows:Array<{name:string;entry:HallOfFameEntry}>=[];
    for(const registered of state.platform.engine.getLedger().accounts.values()){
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
    rows.sort((a,b)=>b.entry.timestamp-a.entry.timestamp||a.entry.accountId.localeCompare(b.entry.accountId));
    const pages=Math.max(1,Math.ceil(rows.length/8));page=Math.min(page,pages-1);
    const lines=rows.slice(page*8,page*8+8).map(row=>
      `${row.name} — Ascension #${row.entry.ascensionNumber}\n${new Date(row.entry.timestamp).toISOString().slice(0,10)} UTC · ${row.entry.totalCoinsAwarded} coins recorded`);
    const response=await showMenu(player,{area:'Hall of Fame',body:[`Ten eligible wilderness bounty kills retire a streak. Latest induction per player; offline players included. Awards shown are historical receipts, not new payments.\nPage ${page+1}/${pages}\n\n${lines.join('\n\n')||'No ascensions recorded yet.'}`],
      buttons:[],pager:{page,pages},exit:'close'});
    if(response.kind!=='selected'||!validPlayer(state,player,account))return;
    if(response.id==='previous')page=Math.max(0,page-1);
    else if(response.id==='next')page=Math.min(pages-1,page+1);
    else return;
  }
}

export function authorizedCivicArenaAttack(attacker:Entity,victim:Entity):boolean {return installed?.arena?.qualified===true&&installed.arena.canFight?.(attacker.id,victim.id)===true;}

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
  guard();const launch=state.weekly.activate(operator,now,guard);
  // Consumers resolve state.combat at each callback; replace only the policy
  // owner after its durable launch commits. Existing obligations carry versions.
  if(state.combat.newTermsVersion!==2)state.combat=new CombatServices(state.gateway,2);
  state.evening.tick();return launch;
}
