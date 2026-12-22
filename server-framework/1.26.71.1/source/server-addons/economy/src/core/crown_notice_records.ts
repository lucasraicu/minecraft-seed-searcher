import {validatePublicHold} from './financial_state.js';
import type {PublicHolds} from './public_holds.js';
import type {CrownAuctionState} from './auction_calendar.js';
import type {RewardNotice} from './lottery_services.js';

export interface CrownBidNotice {
  readonly auctionId: string;
  readonly day: number;
  readonly previousBidCoins: number;
  readonly newHighBidCoins: number;
  readonly closesAtMs: number;
}

function saveCrownNotice(holds:PublicHolds,notice:RewardNotice):void {
  const key=`notice:${notice.id}`;
  if(holds.has(key)||holds.size>=8192||holds.rewardNotices.size>=1024)return;
  holds.set(key,validatePublicHold({holdId:key,kind:'SERVICE_STATE',status:'HELD',coins:0,createdAt:notice.timestamp,
    revision:1,payload:JSON.stringify({version:1,data:notice})}));
}

export function saveCrownOutbidNotice(
  holds:PublicHolds,auction:CrownAuctionState,previousAccount:string,previousBid:number,refunded:number,now:number,
):void {
  saveCrownNotice(holds,{
    id:`crown_outbid:${auction.id}:${auction.revision}`,kind:'CROWN_OUTBID',timestamp:now,
    accountId:previousAccount,amount:previousBid,paidCoins:refunded,pendingCoins:previousBid-refunded,
    crown:{auctionId:auction.id,day:auction.day,previousBidCoins:previousBid,newHighBidCoins:auction.currentBid,closesAtMs:auction.endEpochMs},
  });
}

export function saveCrownSettlementNotice(holds:PublicHolds,auction:CrownAuctionState,now:number):void {
  saveCrownNotice(holds,{
    id:`crown_settled:${auction.id}`,kind:'CROWN_SETTLED',timestamp:now,
    accountId:auction.highBidderAccountId??undefined,amount:auction.currentBid,paidCoins:0,pendingCoins:0,
    crown:{auctionId:auction.id,day:auction.day,previousBidCoins:0,newHighBidCoins:auction.currentBid,closesAtMs:auction.endEpochMs},
  });
}
