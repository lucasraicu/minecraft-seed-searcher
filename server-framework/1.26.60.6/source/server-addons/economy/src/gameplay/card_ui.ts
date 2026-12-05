import {communityLinks,openCommunityLink,type CommunityLink} from './community_links.js';
/**
 * Central Bank & Player Economy — Portable Server Card Interface
 * Provides balance/listing inspection and authenticated, confirmed coin transfers
 * within the configured 2048x2048 Overworld bounds.
 */

import {openReadyToCollect} from './ready_to_collect.js';
import {showMenu} from './ui/menu.js';
import {handleFinancialCommand} from './financial_gameplay.js';
import type { Player } from "@minecraft/server";
import type { EconomyPlatform, LotRecord } from "./types.js";
import { SessionManager } from "./validation.js";
import { openTerminalLeaderboard } from "./leaderboard_ui.js";
import { handleTransferFlow } from './transfers_ui.js';
import { showCapturedSaleNotice } from './sale_notices.js';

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

  const token=SessionManager.token(player);
  let community:CommunityLink|undefined;
  let showCollections=false;
  let showRankings = false;
  let showTransfer = false;
  let showOwnProfile = false;
  try {
    const accountId = platform.account(player);
    showCapturedSaleNotice(player, platform);
    const balRes = platform.engine.getBalance(accountId);
    if (!balRes.ok) { player.sendMessage(`§c[Server Card] Balance unavailable: ${balRes.error.message}`); return; }
    const coins = balRes.value.coins;
    const developmentServices = platform.engine.getConfig().storageBackend === 'cow';
    const diamonds = Math.floor(coins / (developmentServices ? 11 : 10));

    // Collect active lots owned by this player
    const ledger = platform.engine.getLedger();
    const myLots: LotRecord[] = [];

    for (const lot of ledger.lots.values()) {
      if (lot.sellerAccountId === accountId && lot.status === "ACTIVE") {
        myLots.push(lot);
      }
    }

    let bodyText =
      `§7Account: §e${player.name}§r\n` +
      `§7Available: §6${coins.toLocaleString()} coins§r\n` +
      `§7Pending: §6${balRes.value.pendingCoins.toLocaleString()} coins §7(collect at the bank)\n` +
      `§7Total wealth: §6${balRes.value.totalWealth.toLocaleString()} coins\n` +
      `§7Withdrawable value: §b${diamonds.toLocaleString()} diamonds§r\n\n` +
      `§eActive Market Listings (${myLots.length} / ${platform.engine.getConfig().maxLotsPerStall}):\n`;

    if (myLots.length === 0) {
      bodyText += "§7(No active lots currently listed)\n";
    } else {
      for (const lot of myLots) {
        const itemName = lot.itemPreview.nameTag || lot.itemPreview.typeId;
        bodyText += ` §7• §f${itemName} x${lot.count} §7— §6${lot.priceCoins} coins §7[Stall ${lot.stallId}]\n`;
      }
    }

    bodyText += developmentServices
      ? `\n§7Deposits, withdrawals and earnings collection require a teller.\n§7Transfers require your activated card within the bank territory.`
      : `\n§7Note: Server Cards are strictly read-only.\n§7Financial transactions and market operations require visiting the Central Bank.`;

    const response=await showMenu(player,{area:'Server Card',body:[bodyText],exit:'close',buttons:[
      {id:'wealth',label:'Wealth Rankings',icon:'textures/items/gold_ingot'},
      {id:'profile',label:'My profile',icon:'textures/items/book_normal'},
      ...(developmentServices?[{id:'transfer',label:'Transfer Coins',icon:'textures/items/gold_nugget'}]:[]),
      {id:'collect',label:'Ready to collect',icon:'textures/blocks/chest_front'},...communityLinks
    ]});
    if(!player.isValid||!SessionManager.isCurrent(player,token)||platform.account(player)!==accountId)return;
    if(response.kind==='selected')community=communityLinks.find(link=>link.id===response.id)?.id;
    showCollections=response.kind==='selected'&&response.id==='collect';
    showRankings=response.kind==='selected'&&response.id==='wealth';
    showOwnProfile=response.kind==='selected'&&response.id==='profile';
    showTransfer=developmentServices&&response.kind==='selected'&&response.id==='transfer';
    if (showTransfer) {
      // Reuse the card's active session; a second input cannot open another transfer.
      await handleTransferFlow(player, platform, 'card');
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
