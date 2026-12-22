import {PlayerPermissionLevel,type Player} from '@minecraft/server';
import {MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {SessionManager} from './validation.js';
import {financialServices,activateCompetitiveGameplay} from './financial_gameplay.js';
import {CURRENT_COMPETITIVE_TERMS,firstCompetitionSunday,personalCycleTerms} from '../core/competitive_policy.js';
import {STARTING_TREASURY_COINS} from '../core/treasury_policy.js';
import {ROYAL_FREE_HOLD} from '../core/financial_gateway.js';
import {utcEpochToChicagoCivil} from '../core/lottery_schedule.js';
/** Called within the existing Operator form session, after native/source and
 * physical setup acceptance; this is a persistent policy change, not a fee. */
export async function openCompetitionSetup(player:Player,platform:EconomyPlatform):Promise<void>{
 const token=SessionManager.token(player),bank=platform.bank.getState(),placement=JSON.stringify(bank),state=financialServices(),initial=JSON.stringify(state?.weekly.launch()),initialTerms=state?.combat.newTermsVersion;
 const guard=()=>{
  if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||!SessionManager.isCurrent(player,token))throw Error('Operator session changed. Reopen competition setup');
  if(!bank||player.dimension.id!==bank.dimension||Math.hypot(player.location.x-bank.cx,player.location.z-bank.cz)>48||JSON.stringify(platform.bank.getState())!==placement||!platform.bank.isMaintenance())throw Error('Return to this bank in maintenance mode');
  if(!state||state.platform!==platform||!state.gateway.ready||platform.engine.getBankCommission()?.commissioned!==true)throw Error('Commission and recover this bank before activating competition');
  if([platform.isNativeCompetitivePolicyQualified,platform.isNativePracticeQualified,platform.isNativeHuntingCacheQualified,platform.isNativeStaffReserveQualified,platform.isNativeShelfDisplayQualified,platform.isNativeCatalogQualified].some(check=>check?.call(platform)!==true))throw Error('Current-source native qualification is incomplete. No competitive rules were activated');
  if(!state.staffReserve.config())throw Error('Register the Staff Diamond Reserve first');
 };
 try{
  guard();const existing=state!.weekly.launch();
  if(existing&&initialTerms===CURRENT_COMPETITIVE_TERMS){player.sendMessage('§eFunded Ascension and Competition are active.');return;}
  const firstWeek=existing?.firstWeekStartAt??firstCompetitionSunday(Date.now());
  const terms=personalCycleTerms(CURRENT_COMPETITIVE_TERMS);
  const free=platform.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0;
  const confirmation=await new MessageFormData().title(existing?'Enable Funded Ascension':'Launch Competitive Season').body([
    existing?'Enable new funded Ascension cycles for the active season.':'Launch the persistent competitive season and shared evening schedule.',
    `First full competition week: ${utcEpochToChicagoCivil(firstWeek).dateKey}, 00:00 Chicago.`,
    'Weekly standings freeze Saturday at 22:00 Chicago. The roster locks at 21:45.',
    `Existing funded bounties, cycles and paid deadlines keep their saved terms. New funded cycles reserve ${terms.reserveCoins} coins and pay a base Ascension prize of ${terms.ascensionCoins} coins.`,
    `Verified free Treasury: ${free} coins. Required for activation: ${STARTING_TREASURY_COINS} coins.`,
  ].join('\n\n')).button1(existing?'Enable Funding':'Launch Season').button2('Cancel').show(player);
  if(confirmation.canceled||confirmation.selection!==0)return;guard();
  if(JSON.stringify(state!.weekly.launch())!==initial||state!.combat.newTermsVersion!==initialTerms)throw Error('Competition launch changed while this form was open. Reopen setup');
  if(!existing&&firstCompetitionSunday(Date.now())!==firstWeek)throw Error('The competition week changed. Reopen setup to review the new first week');
  const result=activateCompetitiveGameplay(platform,platform.account(player),Date.now(),guard);
  player.sendMessage(`§aCompetitive rules activated. First full week starts ${utcEpochToChicagoCivil(result.firstWeekStartAt).dateKey},00:00 Chicago. Existing funded obligations remain intact.`);
 }catch(error){if(player.isValid)player.sendMessage(`§eCompetition setup: ${String(error instanceof Error?error.message:error).slice(0,300)}`);}
}
