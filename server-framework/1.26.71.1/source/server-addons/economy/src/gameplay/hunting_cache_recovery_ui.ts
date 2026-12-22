import {world,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ActionFormData,ModalFormData,MessageFormData} from '@minecraft/server-ui';
import {WeeklyHuntingCaches,type HuntingCacheRecord} from '../core/weekly_cache.js';
import {cacheTokenId} from '../runtime/weekly_cache.js';
import {nativeCacheCustodyPort} from '../runtime/hunting_cache_custody.js';
import type {Installed} from './financial_gameplay.js';
type Services=Pick<Installed,'gateway'|'teams'|'platform'>;
const clean=(text:string)=>text.replace(/§./g,'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,32);
const PHASE:Record<string,string>={
 DONE:'§a[Cache] Token returned to the team member. The recovery is saved and cannot run again.',
 REMOVED:'§e[Cache] Token removed from the former member and saved. The receiver needs a free inventory slot; reopen recovery to finish.',
 HELD:'§e[Cache] The outcome could not be verified: the former member or the receiver may or may not hold the token now. The recovery is held for staff review; check both inventories before acting. Nothing will be retried automatically.',
 INTENT:'§e[Cache] Recovery saved. Reopen it with the former member online to finish.',
};
function tokenIn(player:Player):string|undefined{
 try{const c=player.getComponent('minecraft:inventory')?.container;if(!c)return;for(let i=0;i<c.size;i++){const id=cacheTokenId(c.getItem(i));if(id)return id;}}catch{}return;
}
/**
 * Operator-only return of an unplaced team cache token from a player who left the winning team to a current
 * member of that team. Start: choose the online holder (custody is proven from their inventory). Resume: choose
 * the online receiver and the award week. Each step re-checks operator permission.
 */
export async function openCacheCustodyRecovery(player:Player,state:Services,valid:()=>boolean=()=>true):Promise<void>{
 const authorize=()=>{if(!player.isValid||!valid()||player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission is required to recover a cache token');};
 authorize();
 const caches=new WeeklyHuntingCaches(state.gateway),name=(account:string)=>clean(state.platform.engine.getAccount(account)?.displayName??account);
 const online=world.getAllPlayers().filter(p=>p.isValid);
 const mode=await new ActionFormData().title('Recover Cache Token').body('Operator only. Returns an unplaced Hunting Cache token from a player who left the winning team to a current team member, once.')
  .button('Start with the holder\nThey must be online with the token').button('Resume a saved recovery\nChoose the receiver').show(player);
 authorize();if(mode.canceled)return;
 let record:HuntingCacheRecord,holder:Player|undefined,receiver:Player|undefined;
 if(mode.selection===0){
  const holders=online.map(p=>({p,id:tokenIn(p)})).filter((row):row is {p:Player;id:string}=>!!row.id);
  if(!holders.length)throw Error('No online player is carrying a Hunting Cache token');
  const pick=new ActionFormData().title('Token Holder');for(const row of holders)pick.button(clean(row.p.name));
  const chosen=await pick.show(player);authorize();const row=holders[chosen.selection??-1];if(chosen.canceled||!row)return;
  holder=row.p;record=caches.record(row.id);
  const members=new Set(state.teams.team(record.teamId)?.members.map(m=>m.accountId)??[]);
  if(members.has(state.platform.account(holder)))throw Error('This holder is still on the winning team and can place the cache');
  const receivers=online.filter(p=>p!==holder&&members.has(state.platform.account(p)));
  if(!receivers.length)throw Error('A current member of the winning team must be online to receive the token');
  const to=new ActionFormData().title('Receiver');for(const p of receivers)to.button(clean(p.name));
  const target=await to.show(player);authorize();receiver=receivers[target.selection??-1];if(target.canceled||!receiver)return;
 }else{
  const pick=new ActionFormData().title('Receiver');for(const p of online)pick.button(clean(p.name));
  const chosen=await pick.show(player);authorize();receiver=online[chosen.selection??-1];if(chosen.canceled||!receiver)return;
  const team=state.teams.member(state.platform.account(receiver)).teamId;if(!team)throw Error('The receiver is not on a team');
  const week=await new ModalFormData().title('Saved Recovery').textField('Award week (YYYY-MM-DD)','Week of the saved cache').show(player);authorize();
  if(week.canceled||!week.formValues)return;
  record=caches.record(`competition:cache:${String(week.formValues[0]).trim()}:${team}`);
  const saved=record.custodyRecovery;if(!saved||saved.phase==='DONE'||saved.to!==state.platform.account(receiver))throw Error('No unfinished recovery for this receiver and week');
  holder=online.find(p=>state.platform.account(p)===saved.from);
 }
 const from=record.custodyRecovery?.from??state.platform.account(holder!),to=state.platform.account(receiver);
 let reason=record.custodyRecovery?.reason;
 if(!reason){
  const form=await new ModalFormData().title('Recovery Reason').textField('Short reason · saved with the award','Why the token returns to the team').show(player);authorize();
  if(form.canceled||!form.formValues)return;reason=String(form.formValues[0]??'').trim();if(!reason)throw Error('Record a short recovery reason');
 }
 const confirm=await new MessageFormData().title('Recover Cache Token?').body(`Award: ${clean(record.teamName)} · ${record.weekKey}\nFrom: ${name(from)} (left the team)\nTo: ${name(to)}\nReason: ${reason}\n\nRemoves the token from the former member, then gives one protected token to the receiver. The recovery runs once and is saved with the award.`)
  .button1('Recover token').button2('Cancel').show(player);
 authorize();if(confirm.canceled||confirm.selection!==0)return;
 const phase=caches.recoverCustody(state.platform.account(player),record.id,{from,to,reason,now:Date.now(),assertAuthorized:authorize},nativeCacheCustodyPort(record,holder,receiver,world.getAllPlayers().filter(p=>p!==holder&&p!==receiver)));
 player.sendMessage(PHASE[phase]??`§e[Cache] Recovery ${phase.toLowerCase()}.`);
 if(phase==='DONE'&&receiver.isValid)receiver.sendMessage('§a[Cache] Staff returned your team\'s Hunting Cache token. Use it inside your team base.');
}
