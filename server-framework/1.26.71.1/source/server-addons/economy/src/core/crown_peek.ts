import { CROWN_LOTS, crownDayAt } from './auction_calendar.js';
import {recordWeeklyFee} from './weekly_fees.js';
import { FinancialGateway, ROYAL_FREE_HOLD } from './financial_gateway.js';
import { checkedCoinSum } from './financial_state.js';

export const CROWN_PEEK_PRICE = 50;
interface Unlock { auctionId: string }
const unlockKey = (account: string) => `crown:peek:${account}`;

export function crownPeekStatus<T>(gateway: FinancialGateway<T>, account: string, now: number) {
  const ledger = gateway.engine.getLedger();
  const calendar = ledger.auctionCalendar;
  if (!calendar) return;
  const day = crownDayAt(calendar.firstChicagoDate, now);
  if (!day || day >= CROWN_LOTS.length) return;
  const auctionId = `crown:${calendar.calendarId}:${day}`;
  if (!ledger.auctions.has(auctionId)) return;
  return { auctionId, day, unlocked: gateway.read<Unlock>(unlockKey(account))?.auctionId === auctionId };
}

export function unlockCrownPeek<T>(gateway: FinancialGateway<T>, account: string, expectedAuction: string, now: number): number[] {
  const status = crownPeekStatus(gateway, account, now);
  if (!status || status.auctionId !== expectedAuction) throw Error('The auction day changed. Reopen the auction.');
  if (!gateway.engine.getAccount(account)?.bankCardActivated) throw Error('Activate your card first.');
  if (!status.unlocked) {
    const issuer = `crown_peek:${account}`;
    gateway.transact({ issuer, sequence: gateway.nextSequence(issuer), body: { auctionId: expectedAuction }, now }, draft => {
      if (draft.data<Unlock>(unlockKey(account))?.auctionId === expectedAuction) return {};
      draft.debit(account, CROWN_PEEK_PRICE);
      const balance = draft.hold(ROYAL_FREE_HOLD)?.coins ?? 0;
      draft.put(ROYAL_FREE_HOLD, 'ROYAL_TREASURY', checkedCoinSum([balance, CROWN_PEEK_PRICE], 'Treasury balance'));
      recordWeeklyFee(draft.holds,CROWN_PEEK_PRICE,now,'crownPeek');
      draft.state(unlockKey(account), { auctionId: expectedAuction });
      return {};
    });
  }
  return CROWN_LOTS.slice(status.day, status.day + 3).map(lot => lot.day);
}
