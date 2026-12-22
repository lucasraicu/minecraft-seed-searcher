import {communityLinks,openCommunityLink,type CommunityLink} from './community_links.js';
/**
 * Central Bank & Player Economy — Portable Server Card Interface
 * Provides balance/listing inspection and authenticated, confirmed coin transfers
 * within the configured 2048x2048 Overworld bounds.
 */

import {openReadyToCollect} from './ready_to_collect.js';
import { plain, showMenu, tone, type MenuSpec } from './ui/menu.js';
import {handleFinancialCommand} from './financial_gameplay.js';
import { system, type Player } from "@minecraft/server";
import type { EconomyPlatform, LotRecord } from "./types.js";
import { SessionManager } from "./validation.js";
import { openTerminalLeaderboard } from "./leaderboard_ui.js";
import { handleTransferFlow } from './transfers_ui.js';
import { showCapturedSaleNotice } from './sale_notices.js';
import { openRulesGuide } from './rules_guide_ui.js';
import { buildServerCardStatusLines, buildShortCalendarLines, buildTownScheduleSnapshot } from './town_schedule.js';
import { isWealthHudVisible, setWealthHudVisible } from './wealth_hud.js';

const MAX_CARD_ITERATIONS = 50;

function delayTicks(ticks: number): Promise<void> {
  return new Promise((resolve) => system.runTimeout(resolve, ticks));
}

async function showCardMenuWithBusyRetry<K extends string>(
  player: Player,
  spec: MenuSpec<K>,
  retryOnBusy: boolean,
  canContinue: () => boolean
) {
  const maxAttempts = retryOnBusy ? 6 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (!canContinue()) return { kind: 'closed' } as const;
    const res = await showMenu(player, spec);
    if (res.kind !== 'busy') return res;
    if (attempt < maxAttempts && canContinue()) await delayTicks(5);
  }
  return { kind: 'busy' } as const;
}

async function openHudSettings(player: Player, platform: EconomyPlatform, canContinue: () => boolean): Promise<boolean> {
  while (canContinue()) {
    let visible: boolean;
    try {
      visible = isWealthHudVisible(player);
    } catch {
      player.sendMessage('§c[HUD Settings] Could not load your preference. Try again.');
      return true;
    }
    const response = await showMenu(player, {
      area: 'Server Card',
      screen: 'HUD Settings',
      exit: 'back',
      body: [`Coins, Pending & Kill Streak: ${visible ? tone('success', 'On') : tone('muted', 'Off')}`],
      buttons: [{ id: 'toggle', label: visible ? 'Turn off' : 'Turn on' }],
    });
    if (!canContinue() || response.kind !== 'selected') return false;
    if (response.id === 'exit') return true;
    try {
      setWealthHudVisible(player, platform, !visible);
    } catch {
      player.sendMessage('§c[HUD Settings] Could not save your preference. Try again.');
      return true;
    }
  }
  return false;
}

/**
 * Handles use of the portable economy:bank_card item.
 */
export async function openCardUI(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  // Strict geographical range check (2048x2048 Overworld centered on CX/CZ)
  if (!platform.bank.cardAllowed(player)) {
    player.sendMessage(
      "§c[Server Card] Signal unreachable. Server Cards function exclusively within the certified 2048x2048 Overworld territory."
    );
    return;
  }


  if (!SessionManager.acquire(player, "bank_card")) {
    player.sendMessage("§e[Server Card] You already have an open menu.");
    return;
  }

  const accountId = platform.account(player);
  const token=SessionManager.token(player);
  let community:CommunityLink|undefined;
  let showCollections=false;
  let showRankings = false;
  let showOwnProfile = false;
  try {
    for (let iter = 0; iter < MAX_CARD_ITERATIONS; iter++) {
      const canContinue = () =>
        player.isValid &&
        SessionManager.isCurrent(player, token) &&
        platform.account(player) === accountId &&
        platform.bank.cardAllowed(player);
      if (!canContinue()) return;
      if (iter === 0) showCapturedSaleNotice(player, platform);
      const balRes = platform.engine.getBalance(accountId);
      if (!balRes.ok) { player.sendMessage(`§c[Server Card] Balance unavailable: ${balRes.error.message}`); return; }
      const coins = balRes.value.coins;
      const developmentServices = platform.engine.getConfig().storageBackend === 'cow';
      const diamonds = Math.floor(coins / (developmentServices ? 11 : 10));
      const scheduleSnapshot = buildTownScheduleSnapshot(platform, accountId, Date.now());

      // Collect active lots owned by this player
      const ledger = platform.engine.getLedger();
      const myLots: LotRecord[] = [];

      for (const lot of ledger.lots.values()) {
        if (lot.sellerAccountId === accountId && lot.status === "ACTIVE") {
          myLots.push(lot);
        }
      }

      let bodyText =
        `Account: ${tone('value', plain(player.name))}\n` +
        `Available: ${tone('value', `${coins.toLocaleString()} coins`)}\n` +
        `Pending: ${tone('value', `${balRes.value.pendingCoins.toLocaleString()} coins`)} ${tone('muted', '(collect at the bank)')}\n` +
        `Total wealth: ${tone('value', `${balRes.value.totalWealth.toLocaleString()} coins`)}\n` +
        `Withdrawable value: ${tone('value', `${diamonds.toLocaleString()} diamonds`)}\n\n` +
        `${buildServerCardStatusLines(scheduleSnapshot).join('\n')}\n\n` +
        `${tone('value', `Active Market Listings (${myLots.length} / ${platform.engine.getConfig().maxLotsPerStall})`)}\n`;

      if (myLots.length === 0) {
        bodyText += tone('muted', 'No active lots currently listed') + '\n';
      } else {
        for (const lot of myLots) {
          const itemName = plain(lot.itemPreview.nameTag || lot.itemPreview.typeId);
          bodyText += ` • ${itemName} x${lot.count} — ${tone('value', `${lot.priceCoins} coins`)} ${tone('muted', `[Stall ${lot.stallId}]`)}\n`;
        }
      }

      bodyText += developmentServices
        ? `\n§7Deposits, withdrawals and earnings collection require a teller.\n§7Transfers require your activated card within the bank territory.`
        : `\n§7Note: Server Cards are strictly read-only.\n§7Financial transactions and market operations require visiting the Central Bank.`;

      const response=await showCardMenuWithBusyRetry(player,{area:'Server Card',body:[bodyText],exit:'close',buttons:[
        {id:'wealth',label:'Wealth Rankings',icon:'textures/items/gold_ingot'},
        {id:'profile',label:'My profile',icon:'textures/items/book_normal'},
        ...(developmentServices?[{id:'transfer',label:'Transfer Coins',icon:'textures/items/gold_nugget'}]:[]),
        {id:'collect',label:'Ready to collect',icon:'textures/blocks/chest_front'},
        {id:'calendar',label:'Calendar',detail:'Chicago schedule & live status',icon:'textures/items/clock_item'},
        {id:'rules_guide',label:'Rules Guide',detail:'Chapters & !rules recovery',icon:'textures/items/book_written'},
        {id:'hud_settings',label:'HUD Settings',detail:'Show or hide the balance row'},
        ...communityLinks
      ]}, iter === 0, canContinue);
      if(!player.isValid||!SessionManager.isCurrent(player,token)||platform.account(player)!==accountId)return;
      if (response.kind === 'busy') {
        player.sendMessage("§e[Server Card] Screen busy. Close chat or current UI and use your Server Card again.");
        return;
      }
      if(response.kind!=='selected'||response.id==='exit')return;
      if(response.id==='hud_settings'){
        if (!(await openHudSettings(player, platform, canContinue))) return;
        continue;
      }
      if(response.id==='rules_guide'){
        const nav=await openRulesGuide(player,platform,{callerOwnsSession:true});
        if(nav!=='back')return;
        continue;
      }
      if(response.id==='calendar'){
        while(canContinue()){
          const calSnapshot=buildTownScheduleSnapshot(platform,accountId,Date.now());
          const calRes=await showMenu(player,{
            area:'Server Card',
            screen:'Calendar',
            exit:'back',
            body:buildShortCalendarLines(calSnapshot),
            buttons:[{id:'full_calendar',label:'Full calendar',detail:'Open full schedule in guide',icon:'textures/items/book_written'}],
          });
          if(!canContinue())return;
          if(calRes.kind!=='selected')return;
          if(calRes.id==='exit')break;
          if(calRes.id==='full_calendar'){
            const nav=await openRulesGuide(player,platform,{callerOwnsSession:true,startChapter:'calendar'});
            if(nav!=='back')return;
          }
        }
        continue;
      }
      community=communityLinks.find(link=>link.id===response.id)?.id;
      if(community)break;
      if(response.id==='collect'){showCollections=true;break;}
      if(response.id==='wealth'){showRankings=true;break;}
      if(response.id==='profile'){showOwnProfile=true;break;}
      if (developmentServices && response.id === 'transfer') {
        // Reuse the card's active session; a second input cannot open another transfer.
        if (!(await handleTransferFlow(player, platform, 'card'))) return;
        continue;
      }
      return;
    }
  } finally {
    if(SessionManager.isCurrent(player,token))SessionManager.release(player);
  }

  // Hand off only after releasing the card's form session.
  if(community&&player.isValid&&platform.bank.cardAllowed(player))await openCommunityLink(player,community);
  if(showCollections&&player.isValid&&platform.bank.cardAllowed(player))await openReadyToCollect(player,platform);
  if(showOwnProfile&&player.isValid&&platform.bank.cardAllowed(player))await handleFinancialCommand(player,'!profile');
  if (showRankings && player.isValid && platform.bank.cardAllowed(player)) {
    await openTerminalLeaderboard(player, platform);
  }
}
