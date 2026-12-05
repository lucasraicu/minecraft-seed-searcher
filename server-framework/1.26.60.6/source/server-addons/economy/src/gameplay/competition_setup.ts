import {PlayerPermissionLevel,type Player} from '@minecraft/server';
import {MessageFormData} from '@minecraft/server-ui';
import type {EconomyPlatform} from './types.js';
import {SessionManager} from './validation.js';
import {financialServices,activateCompetitiveGameplay} from './financial_gameplay.js';
import {firstCompetitionSunday} from '../core/competitive_policy.js';
import {utcEpochToChicagoCivil} from '../core/lottery_schedule.js';
/** Called within the existing Operator form session, after native/source and
 * physical setup acceptance; this is a persistent policy change, not a fee. */
export async function openCompetitionSetup(player:Player,platform:EconomyPlatform):Promise<void>{
 const token=SessionManager.token(player),bank=platform.bank.getState(),placement=JSON.stringify(bank),state=financialServices(),initial=JSON.stringify(state?.weekly.launch());
 const guard=()=>{
  if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||!SessionManager.isCurrent(player,token))throw Error('Operator session changed. Reopen competition setup');
  if(!bank||player.dimension.id!==bank.dimension||Math.hypot(player.location.x-bank.cx,player.location.z-bank.cz)>48||JSON.stringify(platform.bank.getState())!==placement||!platform.bank.isMaintenance())throw Error('Return to this bank in maintenance mode');
  if(!state||state.platform!==platform||!state.gateway.ready||platform.engine.getBankCommission()?.commissioned!==true)throw Error('Commission and recover this bank before activating competition');
  if([platform.isNativeCompetitivePolicyQualified,platform.isNativePracticeQualified,platform.isNativeHuntingCacheQualified,platform.isNativeStaffReserveQualified,platform.isNativeShelfDisplayQualified,platform.isNativeCatalogQualified].some(check=>check?.call(platform)!==true))throw Error('Current-source native qualification is incomplete. No competitive rules were activated');
  if(!state.staffReserve.config())throw Error('Register the Staff Diamond Reserve first');
 };
 try{
  guard();const existing=state!.weekly.launch();
  if(existing){player.sendMessage(`§eCompetition is already active. First full week: ${utcEpochToChicagoCivil(existing.firstWeekStartAt).dateKey},00:00 Chicago. Existing launch and funded rights are preserved.`);return;}
  const quotedAt=Date.now(),firstWeek=firstCompetitionSunday(quotedAt);
  const confirmation=await new MessageFormData().title('Launch Competitive Season').body(`Launch the official persistent competitive season and shared evening schedule. This does not commission the bank or set up buildings.\n\nFirst full competition week: ${utcEpochToChicagoCivil(firstWeek).dateKey},00:00 Chicago.\nWeekly standings freeze Saturday 22:00 Chicago; the roster locks at 21:45.\n\nExisting funded bounties, cycles, expiry times and paid storage rights keep their recorded terms. New cycles use the approved backed150coin policy; depleted Treasury funding stays non-cash. Staff refills use only actual deposited diamonds.\n\nNo coins or items are issued by activation. Confirm only after the reviewed server setup and player checks.`).button1('Launch Season').button2('Cancel').show(player);
  if(confirmation.canceled||confirmation.selection!==0)return;guard();
  if(JSON.stringify(state!.weekly.launch())!==initial)throw Error('Competition launch changed while this form was open. Reopen setup');
  if(firstCompetitionSunday(Date.now())!==firstWeek)throw Error('The competition week changed. Reopen setup to review the new first week');
  const result=activateCompetitiveGameplay(platform,platform.account(player),Date.now(),guard);
  player.sendMessage(`§aCompetitive rules activated. First full week starts ${utcEpochToChicagoCivil(result.firstWeekStartAt).dateKey},00:00 Chicago. Existing funded obligations remain intact.`);
 }catch(error){if(player.isValid)player.sendMessage(`§eCompetition setup: ${String(error instanceof Error?error.message:error).slice(0,300)}`);}
}
