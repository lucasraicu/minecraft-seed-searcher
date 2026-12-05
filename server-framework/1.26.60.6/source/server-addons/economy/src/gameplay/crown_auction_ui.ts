import type {CrownBidderEvidence} from '../core/auction_bid_evidence.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import type { Player } from '@minecraft/server';
import { ActionFormData, ModalFormData } from '@minecraft/server-ui';
import { CROWN_LOTS, crownMinimumBid } from '../core/auction_calendar.js';
import { utcEpochToChicagoCivil } from '../core/lottery_schedule.js';
import { validateIntegerText, sanitizeDisplayName, SessionManager } from './validation.js';
import {showMenu,showConfirm,paginate} from './ui/menu.js';
import { itemIcon } from './item_presentation.js';

export interface CrownMenuAuction {
  id: string; day: number; revision: number; currentBid: number;
  highBidderName: string | null; ownBidCoins: number; closesAt: number; settlesAt: number;
  status: 'OPEN' | 'SETTLED' | 'NO_BIDS';
  bidders?:readonly (CrownBidderEvidence&{displayName:string})[];
}
export interface CrownMenuClaim {
  id: string; day: number; revision: number; winningBidCoins: number;
  status: 'PENDING' | 'DELIVERY_INTENT' | 'CLAIMED' | 'BLOCKED';
}
export interface CrownMenuSnapshot {
  peek?: { auctionId: string; unlocked: boolean };
  activated: boolean; availableCoins: number; maxBidCoins: number;
  nextBidSequence: number; auction: CrownMenuAuction | null; claims: readonly CrownMenuClaim[];
}
type MenuResult = { ok: true; message: string } | { ok: false; message: string };
/** Adapter is supplied by the integrating chat. Every mutation must revalidate
 * ownership, card/access, revision, funds and durable transaction state server-side.
 * Menus never change ledger records or grant rewards themselves.
 */
export interface CrownAuctionMenuPort {
  peek?(accountId: string, auctionId: string): readonly number[];

  account(player: Player): string;
  access(player: Player, service: 'auction' | 'claims'): { allowed: boolean; reason?: string };
  snapshot(accountId: string): CrownMenuSnapshot;
  bid(request: { accountId: string; auctionId: string; amount: number; sequence: number; expectedRevision: number }): MenuResult;
  claim(request: { accountId: string; claimId: string; expectedRevision: number }): MenuResult;
  now?(): number;
}
export interface CrownMenuOptions {
  /** Only the teller/router that already acquired the global form session may set this. */
  callerOwnsSession?: boolean;
}

const sessions = new Set<string>();
const clean = (value: string): string => sanitizeDisplayName(value, 48);
export function chicagoTime(epoch: number): string {
  const civil = utcEpochToChicagoCivil(epoch);
  return `${civil.dateKey} ${String(civil.hour).padStart(2, '0')}:${String(civil.minute).padStart(2, '0')} Chicago`;
}
function lotName(day: number): string { return CROWN_LOTS[day - 1]?.name ?? 'Unavailable lot'; }
/** The lot's headline item (its first item), shown as the button icon. */
function lotIcon(day: number): string | undefined { const first = CROWN_LOTS[day - 1]?.items[0]; return first ? itemIcon(first.typeId) : undefined; }
function lotDetails(day: number): string {
  const lot = CROWN_LOTS[day - 1];
  if (!lot) throw new Error('Auction catalog day unavailable');
  return `Day ${lot.day}: ${lot.name}\n${lot.delivery === 'BUNDLE' ? 'One physical bundle containing:' : 'Reward contents:'}\n` +
    lot.items.map(item => `${item.amount} × ${item.typeId.replace('minecraft:', '').replace(/_/g, ' ')}` +
      (item.potion ? ' (standard weakness)' : '') +
      (item.enchantments ? ` — ${Object.entries(item.enchantments).map(([id, level]) => `${id.replace(/_/g, ' ')} ${level}`).join(', ')}` : '')).join('\n') +
    '\nEquipment has full durability. Rewards wait safely for collection at the auction host, including while you are offline.';
}

async function withSession(player: Player, port: CrownAuctionMenuPort, service: 'auction' | 'claims',
  body: (accountId: string, allowed: () => boolean) => Promise<void>, options: CrownMenuOptions): Promise<void> {
  if (!player.isValid) return;
  const playerId = player.id;
  if (sessions.has(playerId)) { player.sendMessage('§eAn auction menu is already open. Close it before trying again.'); return; }
  if (options.callerOwnsSession ? !SessionManager.isBusy(player) : !SessionManager.acquire(player, `crown-${service}`)) {
    player.sendMessage('§eClose your current menu, then reopen the Crown Auction service.'); return;
  }
  // End before the shared manager's60s lease can be superseded. An old form must
  // neither submit under a replacement lease nor release another menu's session.
  const token=SessionManager.token(player);
  const expiresAt = Date.now() + 59_000;
  sessions.add(playerId);
  try {
    const accountId = port.account(player);
    const allowed = () => {
      if (!player.isValid || port.account(player) !== accountId) return false;
      if (Date.now() >= expiresAt) { player.sendMessage('§eThis menu expired. Reopen it to review the latest auction state.'); return false; }
      if (!SessionManager.isCurrent(player,token)) return false;
      const access = port.access(player, service);
      if (!access.allowed) { player.sendMessage(`§e${access.reason ?? 'Return to the bank to use this service.'}`); return false; }
      if (!port.snapshot(accountId).activated) {
        player.sendMessage('§eVisit a teller to activate your server card, then carry your paired card in your inventory.'); return false;
      }
      return true;
    };
    if (allowed()) await body(accountId, allowed);
  } catch {
    if (player.isValid) player.sendMessage('§cAuction service unavailable. Reopen the menu to check the saved result before trying again.');
  } finally {
    sessions.delete(playerId);
    if (!options.callerOwnsSession && SessionManager.isCurrent(player,token)) SessionManager.release(playerId);
  }
}

export async function openCrownAuctionMenu(player: Player, port: CrownAuctionMenuPort, options: CrownMenuOptions = {}): Promise<void> {
  await withSession(player, port, 'auction', async (accountId, allowed) => {
    for (let step = 0; step < 50 && allowed(); step++) {
      // Copy before await: the engine may mutate its live records while a form is open.
      const state = { ...port.snapshot(accountId) }, auction = state.auction ? { ...state.auction } : null;
      const open = auction?.status === 'OPEN' && (port.now?.() ?? Date.now()) < auction.closesAt;
      const minimum=crownMinimumBid(auction?.currentBid??0);
      const standing=auction?.ownBidCoins ? 'You are leading' : auction?.currentBid ? `Leader · ${clean(auction.highBidderName??'Player')}` : 'No bids yet';
      const info=auction ? `§6${lotName(auction.day)}§r · Day ${auction.day}\n${standing} · ${auction.currentBid} coins\n`+
        `${auction.currentBid?'Next valid bid':'Opening minimum'}: ${minimum} coins\nBidding closes: ${chicagoTime(auction.closesAt)}\nSettlement: ${chicagoTime(auction.settlesAt)}\n\n`+
        `Your held funds: ${auction.ownBidCoins} coins · Available: ${state.availableCoins} coins\n`+
        (open?'Outbid coins return to your account.':'Bidding is closed.') : 'No lot has been announced today.';
      const response=await showMenu(player,{area:'Daily Crown Auction',body:[info],exit:'close',buttons:[
        {id:'bid',label:open?'Review a bid':'Refresh status',detail:open?`Minimum ${minimum} coins`:undefined,icon:'textures/items/gold_ingot'},
        {id:'peek',label:state.peek?.unlocked?'Reopen sneak peek':'3-day sneak peek',icon:'textures/items/book_normal'},
        {id:'winnings',label:'My auction winnings',icon:'textures/blocks/chest_front'},
        {id:'history',label:'Ranked bidders and history',icon:'textures/items/paper'}
      ]});
      if(!allowed()||response.kind!=='selected'||response.id==='exit')return;
      if(response.id==='history'&&auction){await showBidderHistory(player,port,accountId,auction.id,allowed);continue;}
      if(response.id==='peek'){
        if (!state.peek || !port.peek) { player.sendMessage('No upcoming lots are available to preview.'); continue; }
        if (!state.peek.unlocked) {
          const confirm=await showConfirm(player,{area:'Crown Auction',screen:'Sneak peek',
            lines:['See up to three upcoming lots for 50 coins. Reopen this peek free until midnight Chicago time.'],confirmLabel:'Pay 50 coins',cancelLabel:'Back'});
          if(confirm!=='confirmed'||!allowed())continue;
        }
        try {
          const days = port.peek(accountId, state.peek.auctionId);
          const back=await showMenu(player,{area:'Upcoming Crown lots',body:days.map(day=>`Day ${day} · ${lotName(day)}`),buttons:[]});
          if(back.kind!=='selected')return;
        } catch (error) { player.sendMessage(`§e${error instanceof Error ? error.message : String(error)}`); }
        continue;
      }
      if (response.id === 'winnings') {
        await showRewardStatus(player, port, accountId, allowed); continue;
      }
      if (response.id !== 'bid' || !open || !auction) continue;
      const min = crownMinimumBid(auction.currentBid);
      const amountForm = await new ModalFormData().title(`Bid: ${lotName(auction.day)}`)
        .textField(`Whole coins — minimum ${min}; maximum ${state.maxBidCoins}`, 'Bid amount').show(player);
      if (!allowed() || amountForm.canceled || !amountForm.formValues) return;
      const parsed = validateIntegerText(typeof amountForm.formValues[0] === 'string' ? amountForm.formValues[0] : '', min, state.maxBidCoins, 'Bid');
      if (!parsed.valid) { player.sendMessage(`§e${parsed.error}`); continue; }
      const amount = parsed.value!;
      const confirmation=await showConfirm(player,{area:'Crown Auction',screen:'Confirm Crown bid',lines:[`${lotDetails(auction.day)}\n\nYour total bid: ${amount} coins.\nAdditional coins held: ${Math.max(0, amount - auction.ownBidCoins)}.\nAvailable after bid: ${state.availableCoins-Math.max(0,amount-auction.ownBidCoins)} coins.\nOutbid funds are returned to your account; capped refunds stay protected for collection.`],confirmLabel:'Confirm bid'});
      if (!allowed() || confirmation!=='confirmed') return;
      const current = port.snapshot(accountId).auction;
      if (!current || current.id !== auction.id || current.revision !== auction.revision || current.status !== 'OPEN' ||
          (port.now?.() ?? Date.now()) >= current.closesAt) {
        player.sendMessage('§eThis auction changed or closed. Review its current price before bidding.'); continue;
      }
      const result = port.bid({ accountId, auctionId: auction.id, amount, sequence: state.nextBidSequence, expectedRevision: auction.revision });
      player.sendMessage(`${result.ok ? '§a' : '§c'}${result.message}`);
      return; // One submission per menu session; never retry after an uncertain result.
    }
  }, options);
}

async function showBidderHistory(player:Player,port:CrownAuctionMenuPort,accountId:string,auctionId:string,allowed:()=>boolean):Promise<void>{
 let page=0;
 for(let step=0;step<50&&allowed();step++){
  const auction=port.snapshot(accountId).auction;if(!auction||auction.id!==auctionId)return;
  const rows=(auction.bidders??[]).map(row=>({...row,recent:row.recent.map(bid=>({...bid}))}));
  const list=paginate(rows,page);page=list.page;
  const response=await showMenu(player,{area:'Crown Auction',screen:'Bidder history',pager:list,
   body:[rows.length?'Highest accepted bid per player. Only the leader’s coins are held.':'No recorded bids.'],
   buttons:list.items.map((row,i)=>({id:'bidder:'+row.accountId,label:`${page*8+i+1}. ${clean(row.displayName)}`,detail:`${row.highest} coins`,icon:'textures/items/gold_nugget'}))});
  if(!allowed()||response.kind!=='selected'||response.id==='exit')return;
  if(response.id==='previous'){page--;continue;}if(response.id==='next'){page++;continue;}
  const chosen=list.items.find(row=>'bidder:'+row.accountId===response.id);if(!chosen)return;
  const detail=await showMenu(player,{area:'Crown Auction',screen:'Bid history',buttons:[],body:[
   clean(chosen.displayName),`${chosen.acceptedCount} recorded accepted bids. Showing latest ${chosen.recent.length}.`,
   ...chosen.recent.slice().reverse().map(bid=>`${bid.amount} coins · ${chicagoTime(bid.at)}`)]});
  if(detail.kind!=='selected')return;
 }
}

async function chooseWinning(player:Player,claims:readonly CrownMenuClaim[],page:number,collect:boolean){
 const list=paginate(claims,page);
 const result=await showMenu(player,{area:'Crown Auction',screen:'My winnings',pager:list,exit:collect?'close':'back',
  body:[claims.length?(collect?'Make room for the full prize before collecting.':'Collect ready winnings at the auction host.'):'Your winning items appear here after settlement.'],
  buttons:list.items.map(claim=>({id:claim.id,label:lotName(claim.day),detail:claim.status==='PENDING'?'Ready to collect':claim.status==='CLAIMED'?'Collected':'Held for operator review',icon:lotIcon(claim.day)}))});
 return {result,list};
}

async function showRewardStatus(player: Player, port: CrownAuctionMenuPort, accountId: string, allowed: () => boolean): Promise<void> {
  let page = 0;
  for (let step = 0; step < 50 && allowed(); step++) {
    const claims = port.snapshot(accountId).claims.map(claim => ({ ...claim }));
    const {result:response,list}=await chooseWinning(player,claims,page,false);page=list.page;
    if(!allowed()||response.kind!=='selected'||response.id==='exit')return;
    if(response.id==='previous'){page--;continue;}if(response.id==='next'){page++;continue;}
    const chosen=list.items.find(claim=>claim.id===response.id);if(!chosen)return;
    const detail=await showMenu(player,{area:'Crown Auction',screen:'Winning item',buttons:[],body:[lotDetails(chosen.day),
      `Winning bid: ${chosen.winningBidCoins} coins.`,chosen.status==='PENDING'?'Ready to collect at the auction host.':chosen.status==='CLAIMED'?'Already collected.':'Ask an operator to review this saved delivery.']});
    if(detail.kind!=='selected')return;
  }
}

export async function showOperatorCrownCalendar(player: Player, allowed: () => boolean): Promise<void> {
  let page = 0;
  for (let step = 0; step < 50 && allowed(); step++) {
    const lots = CROWN_LOTS.slice(page * 6, page * 6 + 6);
    const result=await showMenu(player,{area:'Crown Calendar',body:['Choose a lot to see its exact contents.'],
      buttons:lots.map(lot=>({id:'day:'+lot.day,label:'Day '+lot.day+' · '+lot.name,icon:lotIcon(lot.day)})),pager:{page,pages:Math.ceil(CROWN_LOTS.length/6)}});
    if(!allowed()||result.kind!=='selected')return;
    if(result.id==='previous'){page--;continue;}if(result.id==='next'){page++;continue;}
    const lot=lots.find(row=>'day:'+row.day===result.id);if(!lot)return;
    await showMenu(player,{area:lot.name,body:[lotDetails(lot.day)],buttons:[]});
  }
}

export async function openCrownClaimsMenu(player: Player, port: CrownAuctionMenuPort, options: CrownMenuOptions = {}): Promise<void> {
  await withSession(player, port, 'claims', async (accountId, allowed) => {
    let page = 0;
    for (let step = 0; step < 50 && allowed(); step++) {
      const claims = port.snapshot(accountId).claims.map(claim => ({ ...claim }));
      const {result:response,list}=await chooseWinning(player,claims,page,true);page=list.page;
      if(!allowed()||response.kind!=='selected'||response.id==='exit')return;
      if(response.id==='previous'){page--;continue;}if(response.id==='next'){page++;continue;}
      const chosen=list.items.find(claim=>claim.id===response.id);if(!chosen)return;
      if (chosen.status !== 'PENDING') {
        player.sendMessage(chosen.status === 'CLAIMED' ? '§eThis reward has already been collected.' : '§eDelivery needs operator review. Your saved claim will not be automatically reissued.'); continue;
      }
      const confirm=await showConfirm(player,{area:'Crown Auction',screen:'Collect Crown reward',lines:[`${lotDetails(chosen.day)}\n\nWinning bid: ${chosen.winningBidCoins} coins (already paid).\nCollection fee: 0 coins.`],confirmLabel:'Collect reward'});
      if (!allowed() || confirm!=='confirmed') return;
      const result = await changeMenuInventory(player, () => {
        if (!allowed()) return undefined;
        const fresh = port.snapshot(accountId).claims.find(claim => claim.id === chosen.id);
        if (!fresh || fresh.status !== 'PENDING' || fresh.revision !== chosen.revision) {
          player.sendMessage('§eThe saved claim changed. Reopen this menu to check its status.');
          return undefined;
        }
        return port.claim({ accountId, claimId: chosen.id, expectedRevision: chosen.revision });
      });
      if (!result) return;
      player.sendMessage(`${result.ok ? '§a' : '§c'}${result.message}`);
      return;
    }
  }, options);
}
