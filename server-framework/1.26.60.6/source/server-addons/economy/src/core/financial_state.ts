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
  let bytes=0;
  for(const char of text) { const code=char.codePointAt(0)!;bytes+=code<=127?1:code<=2047?2:code<=65535?3:4; }
  return bytes;
}
export function validatePublicHold(value: unknown): PublicHoldRecord {
  if(!value||typeof value!=='object')throw new Error('Invalid public hold');
  const r=value as Partial<PublicHoldRecord>;
  if(typeof r.holdId!=='string'||!r.holdId||!HOLD_KINDS.includes(r.kind!)||!['HELD','SETTLED'].includes(r.status!)||
    (r.ownerAccountId!==undefined&&(typeof r.ownerAccountId!=='string'||!r.ownerAccountId)))throw new Error('Invalid public hold identity');
  checkedCoins(r.coins,'public hold coins');checkedCoins(r.revision,'public hold revision');checkedCoins(r.createdAt,'public hold timestamp');
  if(r.status==='SETTLED'&&r.coins!==0)throw new Error('Settled public hold still contains coins');
  if(r.operationId!==undefined&&(typeof r.operationId!=='string'||!r.operationId))throw new Error('Invalid hold operation binding');
  if(r.kind==='SERVICE_STATE'&&r.coins!==0)throw new Error('Service metadata cannot hide currency');
  if(r.payload!==undefined){
    if(typeof r.payload!=='string'||jsonBytes(r.payload)>MAX_HOLD_PAYLOAD_BYTES)throw new Error('Public hold payload exceeds limit');
    const p:unknown=JSON.parse(r.payload);
    if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='data,version'||
      (p as {version?:unknown}).version!==1||!(p as {data?:unknown}).data||
      typeof(p as {data?:unknown}).data!=='object')throw new Error('Invalid public hold payload');
  }
  return {holdId:r.holdId,kind:r.kind!,ownerAccountId:r.ownerAccountId,operationId:r.operationId,coins:r.coins!,status:r.status!,revision:r.revision!,createdAt:r.createdAt!,
    ...(r.payload!==undefined?{payload:r.payload}:{})};
}
