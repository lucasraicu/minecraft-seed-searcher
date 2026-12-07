/** Persisted monetary obligations, separate from spendable player balances. */
export interface MonetaryState {
  withdrawalBurnCoins: number;
  marketTaxBurnCoins: number;
  ticketBurnCoins: number;
  otherFeeBurnCoins: number;
  jobHeldCoins: number;
  lotteryPotCoins: number;
  lotteryReservedCoins: number;
  lotteryClaimsCoins: number;
  publicHeldCoins: number;
}
export type PublicHoldKind = 'ROYAL_TREASURY' | 'ARENA_ESCROW' | 'BOUNTY_ESCROW' | 'MEGA_LOTTERY' | 'AUCTION_ESCROW' | 'PROTECTED_REFUND' | 'SALE_ESCROW' | 'SERVICE_STATE';
export interface PublicHoldRecord {
  readonly holdId: string;
  readonly kind: PublicHoldKind;
  readonly ownerAccountId?: string;
  readonly operationId?: string;
  coins: number;
  status: 'HELD' | 'SETTLED';
  revision: number;
  readonly createdAt: number;
  /** Bounded versioned service state committed with the hold in the same root. */
  payload?: string;
}
export function emptyMonetaryState(): MonetaryState {
  return {withdrawalBurnCoins:0,marketTaxBurnCoins:0,ticketBurnCoins:0,otherFeeBurnCoins:0,
    jobHeldCoins:0,lotteryPotCoins:0,lotteryReservedCoins:0,lotteryClaimsCoins:0,publicHeldCoins:0};
}
export function checkedCoins(value: unknown, field: string): number {
  if (typeof value!=='number'||!Number.isSafeInteger(value)||value<0) throw new Error(`Invalid nonnegative coin integer: ${field}`);
  return value;
}
export function checkedCoinSum(values: readonly number[], field: string): number {
  let total=0;
  for(const value of values){checkedCoins(value,field);total+=value;checkedCoins(total,field);}
  return total;
}
export function validateMonetaryState(value: unknown): MonetaryState {
  if(!value||typeof value!=='object')throw new Error('Invalid monetary state');
  const record=value as Record<string,unknown>,result=emptyMonetaryState();
  for(const key of Object.keys(result)as(keyof MonetaryState)[])result[key]=checkedCoins(record[key],key);
  if(result.lotteryPotCoins>100)throw new Error('Unallocated lottery prize fund exceeds 100 coins');
  checkedCoinSum(Object.values(result),'monetary total');
  return result;
}
const HOLD_KINDS:readonly PublicHoldKind[]=['ROYAL_TREASURY','ARENA_ESCROW','BOUNTY_ESCROW','MEGA_LOTTERY','AUCTION_ESCROW','PROTECTED_REFUND','SALE_ESCROW','SERVICE_STATE'];
export const MAX_HOLD_PAYLOAD_BYTES = 20000;
export function jsonBytes(text: string): number {
  let bytes = text.length;
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit <= 0x7f) continue;
    if (unit <= 0x7ff) {
      bytes++;
      continue;
    }

    bytes += 2;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) index++;
    }
  }
  return bytes;
}
export function validatePublicHold(value: unknown): PublicHoldRecord {
  return validateHold(value);
}

/** A diagnostic sweep can reuse checks on the same immutable payload string. */
export function createPublicHoldReadValidator(): typeof validatePublicHold {
  const checkedPayloads = new WeakMap<object, string>();
  return value => validateHold(value, checkedPayloads);
}

function validateHold(value: unknown, checkedPayloads?: WeakMap<object, string>): PublicHoldRecord {
  if(!value||typeof value!=='object')throw new Error('Invalid public hold');
  const r=value as Partial<PublicHoldRecord>;
  if(typeof r.holdId!=='string'||!r.holdId||!HOLD_KINDS.includes(r.kind!)||!['HELD','SETTLED'].includes(r.status!)||
    (r.ownerAccountId!==undefined&&(typeof r.ownerAccountId!=='string'||!r.ownerAccountId)))throw new Error('Invalid public hold identity');
  checkedCoins(r.coins,'public hold coins');checkedCoins(r.revision,'public hold revision');checkedCoins(r.createdAt,'public hold timestamp');
  if(r.status==='SETTLED'&&r.coins!==0)throw new Error('Settled public hold still contains coins');
  if(r.operationId!==undefined&&(typeof r.operationId!=='string'||!r.operationId))throw new Error('Invalid hold operation binding');
  if(r.kind==='SERVICE_STATE'&&r.coins!==0)throw new Error('Service metadata cannot hide currency');
  const payload = r.payload;
  if(payload!==undefined && checkedPayloads?.get(r)!==payload){
    if(typeof payload!=='string'||jsonBytes(payload)>MAX_HOLD_PAYLOAD_BYTES)throw new Error('Public hold payload exceeds limit');
    const p:unknown=JSON.parse(payload);
    if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='data,version'||
      (p as {version?:unknown}).version!==1||!(p as {data?:unknown}).data||
      typeof(p as {data?:unknown}).data!=='object')throw new Error('Invalid public hold payload');
    checkedPayloads?.set(r, payload);
  }
  return {holdId:r.holdId,kind:r.kind!,ownerAccountId:r.ownerAccountId,operationId:r.operationId,coins:r.coins!,status:r.status!,revision:r.revision!,createdAt:r.createdAt!,
    ...(payload!==undefined?{payload}:{})};
}
