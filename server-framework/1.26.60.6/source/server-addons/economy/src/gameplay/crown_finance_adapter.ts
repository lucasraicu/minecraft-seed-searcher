import { crownPeekStatus, unlockCrownPeek } from '../core/crown_peek.js';
import { utcEpochToChicagoCivil } from '../core/lottery_schedule.js';
import {crownBidderEvidence} from '../core/auction_bid_evidence.js';
import {prepareNativeCrownDelivery} from '../runtime/crown_delivery.js';
import { world, type Player } from '@minecraft/server';
import type { EconomyPlatform } from './types.js';
import { requireBankAccess } from './bank_access.js';
import { openCrownAuctionMenu, openCrownClaimsMenu, type CrownAuctionMenuPort } from './crown_auction_ui.js';
import { prepareMinecraftCrownReward } from '../runtime/crown_items.js';
import type { CrownAuctionClaim } from '../core/auction_calendar.js';

function claimRevision(claim: CrownAuctionClaim): number {
  return claim.status === 'PENDING' ? 1 : claim.status === 'DELIVERY_INTENT' ? 2 : claim.status === 'BLOCKED' ? 3 : 4;
}

/** Native per-day capability is explicit. A generic boolean/API presence is not evidence. */
export function isLotNativeDeliveryQualified(platform:EconomyPlatform,day:number):boolean {
  if(!Number.isSafeInteger(day)||day<1||day>24)return false;
  try{return platform.isNativeAuctionDeliveryQualified?.(day)===true;}catch{return false;}
}

/** Native delivery uses preselected empty slots, never drops or reconstructs items
 * from lossy JSON. After any uncertain write, finance blocks the original claim. */
export function crownFinancePort(player: Player, platform: EconomyPlatform,serviceAccess?:()=>boolean): CrownAuctionMenuPort {
  const boundAccount = platform.account(player);
  const allowed = (service: 'auction' | 'claims'): boolean => {
    try {
      return (
        player.isValid &&
        world.getAllPlayers().some((p) => p === player) &&
        platform.account(player) === boundAccount &&
        platform.engine.getBankCommission()?.commissioned === true &&
        !platform.bank.isMaintenance() &&
        platform.engine.getDiagnostics().healthy &&
        requireBankAccess(player, platform) &&
        serviceAccess?.()===true
      );
    } catch {
      return false;
    }
  };
  return {
    account: (requester) => {
      if (requester !== player || platform.account(player) !== boundAccount) {
        throw Error('Auction identity changed');
      }
      return boundAccount;
    },
    access: (_requester, service) => ({
      allowed: allowed(service),
      reason:
        service === 'claims'
          ? 'Visit the auction host with your paired Server Card.'
          : 'Visit the auction host with your paired Server Card.',
    }),
    peek: (account, auctionId) => {
      if (account !== boundAccount || !allowed('auction') || !platform.services) throw Error('Auction access changed.');
      return unlockCrownPeek(platform.services.gateway, account, auctionId, Date.now());
    },
    snapshot: (account) => {
      if (account !== boundAccount) throw Error('Claim owner mismatch');
      const acc = platform.engine.getAccount(account);
      if (!acc) throw Error('Bank account missing');
      const now = Date.now(), today = utcEpochToChicagoCivil(now).dateKey;
      const auctions = platform.engine.getLedger().auctions;
      const auction = [...auctions.values()].find(lot => utcEpochToChicagoCivil(lot.startEpochMs).dateKey === today);
      let supported = true;
      if (auction?.status === 'OPEN') {
        try {
          prepareMinecraftCrownReward(auction.day);
        } catch {
          supported = false;
        }
        if (!isLotNativeDeliveryQualified(platform, auction.day)) {
          supported = false;
        }
      } else {
        supported = false;
      }
      return {
        peek: platform.services && crownPeekStatus(platform.services.gateway, account, now),
        activated: acc.bankCardActivated === true,
        availableCoins: acc.coins,
        maxBidCoins: supported
          ? Math.min(
              platform.engine.getConfig().maxBalanceCoins,
              acc.coins + (auction?.highBidderAccountId === account ? auction.currentBid : 0)
            )
          : 0,
        nextBidSequence: (acc.lastAuctionBidSequence ?? 0) + 1,
        auction: auction
          ? {
              id: auction.id,
              day: auction.day,
              revision: auction.revision,
              currentBid: auction.currentBid,
              bidders:crownBidderEvidence(platform.engine.getLedger().publicHolds,auction.id).map(row=>({...row,displayName:platform.engine.getAccount(row.accountId)?.displayName??'Registered player'})),
              highBidderName: auction.highBidderAccountId
                ? platform.engine.getAccount(auction.highBidderAccountId)?.displayName ?? 'Registered player'
                : null,
              ownBidCoins: auction.highBidderAccountId === account ? auction.currentBid : 0,
              closesAt: auction.endEpochMs,
              settlesAt: auction.settlementEpochMs ?? auction.endEpochMs,
              status: auction.status,
            }
          : null,
        claims: [...platform.engine.getLedger().auctionClaims.values()]
          .filter((c) => c.winnerAccountId === account)
          .map((c) => ({
            id: c.id,
            day: c.day,
            revision: claimRevision(c),
            winningBidCoins: c.winningBidAmount,
            status: c.status,
          })),
      };
    },
    bid: (request) => {
      if (request.accountId !== boundAccount || !allowed('auction')) {
        return { ok: false, message: 'Account, card or bank access changed.' };
      }
      const auction = platform.engine.getLedger().auctions.get(request.auctionId);
      if (!auction) return { ok: false, message: 'Auction unavailable.' };
      if (!isLotNativeDeliveryQualified(platform, auction.day)) {
        return { ok: false, message: 'Native reward delivery for this lot is not qualified on this server.' };
      }
      try {
        prepareMinecraftCrownReward(auction.day);
      } catch (error) {
        return { ok: false, message: `This lot cannot yet be prepared exactly on this server: ${String(error)}` };
      }
      const result = platform.engine.bidCrownAuction(
        boundAccount,
        request.auctionId,
        request.amount,
        request.sequence,
        request.expectedRevision
      );
      return result.ok
        ? {
            ok: true,
            message: `Bid of ${result.value.currentBid} coins reserved. Bidding closes at ${result.value.timingPolicyVersion===3?'22:00':'21:30'}; settlement at 22:00 Chicago.`,
          }
        : { ok: false, message: result.error.message };
    },
    claim: (request) => {
      if (request.accountId !== boundAccount || !allowed('claims')) {
        return { ok: false, message: 'Return to the auction host with your paired card.' };
      }
      const claim = platform.engine.getLedger().auctionClaims.get(request.claimId);
      if (!claim || claim.winnerAccountId !== boundAccount || claimRevision(claim) !== request.expectedRevision) {
        return { ok: false, message: 'Claim status changed; refresh your rewards.' };
      }
      try {
        const prepared=prepareNativeCrownDelivery(player,claim.day,()=>allowed('claims'),isLotNativeDeliveryQualified(platform,claim.day));
        const result=platform.engine.deliverCrownClaim(boundAccount,claim.id,prepared);
        return result.ok
          ? { ok: true, message: 'Exact auction reward delivered; saved claim marked collected.' }
          : { ok: false, message: result.error.message };
      } catch (error) {
        return { ok: false, message: `Reward stays unclaimed: ${String(error)}` };
      }
    },
  };
}

export async function openAuctionService(
  player: Player,
  platform: EconomyPlatform,
  claimsOnly = false,
  callerOwnsSession = false,
  serviceAccess?:()=>boolean
): Promise<void> {
  const port = crownFinancePort(player, platform,serviceAccess);
  if (claimsOnly) await openCrownClaimsMenu(player, port, { callerOwnsSession });
  else await openCrownAuctionMenu(player, port, { callerOwnsSession });
}
