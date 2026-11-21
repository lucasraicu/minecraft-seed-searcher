import type { AccountRecord, DetailedSaleReceipt } from './types.js';
import { checkedCoins, checkedCoinSum } from './financial_state.js';

export function validatedSalesFields(record: Partial<AccountRecord>): Required<Pick<AccountRecord,
 'marketTaxRemainder'|'recentSales'|'salesCompletionSequence'|'salesAcknowledgedSequence'|
 'unreadSaleCount'|'unreadSaleGrossCoins'|'unreadSaleTaxCoins'|'unreadSaleNetCoins'|'unreadSaleRebateCoins'>> {
  const marketTaxRemainder=checkedCoins(record.marketTaxRemainder??0,'marketTaxRemainder');
  if(marketTaxRemainder>19)throw new Error('Market tax carry exceeds 19');
  const salesCompletionSequence=checkedCoins(record.salesCompletionSequence??0,'salesCompletionSequence');
  const salesAcknowledgedSequence=checkedCoins(record.salesAcknowledgedSequence??0,'salesAcknowledgedSequence');
  const unreadSaleCount=checkedCoins(record.unreadSaleCount??0,'unreadSaleCount');
  const unreadSaleGrossCoins=checkedCoins(record.unreadSaleGrossCoins??0,'unreadSaleGrossCoins');
  const unreadSaleTaxCoins=checkedCoins(record.unreadSaleTaxCoins??0,'unreadSaleTaxCoins');
  const unreadSaleNetCoins=checkedCoins(record.unreadSaleNetCoins??0,'unreadSaleNetCoins');
  const unreadSaleRebateCoins=checkedCoins(record.unreadSaleRebateCoins??0,'unreadSaleRebateCoins');
  if(salesAcknowledgedSequence>salesCompletionSequence||unreadSaleCount!==salesCompletionSequence-salesAcknowledgedSequence||
    unreadSaleGrossCoins!==checkedCoinSum([unreadSaleTaxCoins,unreadSaleNetCoins],'unread total')||
    (unreadSaleCount===0&&(unreadSaleGrossCoins!==0||unreadSaleRebateCoins!==0))||unreadSaleRebateCoins>unreadSaleTaxCoins)throw new Error('Invalid sale acknowledgement totals');
  const receipts=record.recentSales??[];
  if(!Array.isArray(receipts)||receipts.length>20)throw new Error('Invalid recent sale receipt window');
  let last=0;const ids=new Set<string>();
  const recentSales=receipts.map(raw=>{
    const r=raw as DetailedSaleReceipt;
    if(!r||typeof r.saleId!=='string'||!r.saleId||ids.has(r.saleId)||typeof r.buyerDisplayName!=='string'||
      typeof r.itemDisplayName!=='string'||r.buyerDisplayName.length>96||r.itemDisplayName.length>160)throw new Error('Invalid sale receipt identity');
    for(const field of ['completionSequence','bundleCount','grossCoins','taxCoins','netCoins','timestamp']as const)checkedCoins(r[field],field);
    if(r.charterRebateCoins!==undefined&&(checkedCoins(r.charterRebateCoins,'Charter rebate')>r.taxCoins||r.charterRebateCoins>20))throw Error('Invalid sale Charter rebate');
    if(r.bundleCount<1||r.completionSequence<=last||r.completionSequence>salesCompletionSequence||
      r.grossCoins!==checkedCoinSum([r.taxCoins,r.netCoins],'receipt total'))throw new Error('Invalid sale receipt amounts/order');
    last=r.completionSequence;ids.add(r.saleId);return {...r};
  });
  return {marketTaxRemainder,recentSales,salesCompletionSequence,salesAcknowledgedSequence,
    unreadSaleCount,unreadSaleGrossCoins,unreadSaleTaxCoins,unreadSaleNetCoins,unreadSaleRebateCoins};
}

export function appendCompletedSale(account: AccountRecord, receipt: Omit<DetailedSaleReceipt,'completionSequence'>): DetailedSaleReceipt {
  const fields=validatedSalesFields(account);
  const sequence=checkedCoinSum([fields.salesCompletionSequence,1],'sale sequence');
  const completed={...receipt,completionSequence:sequence};
  Object.assign(account,fields,{
    salesCompletionSequence:sequence,recentSales:[...fields.recentSales,completed].slice(-20),
    unreadSaleCount:checkedCoinSum([fields.unreadSaleCount,1],'unread sales'),
    unreadSaleGrossCoins:checkedCoinSum([fields.unreadSaleGrossCoins,receipt.grossCoins],'unread gross'),
    unreadSaleTaxCoins:checkedCoinSum([fields.unreadSaleTaxCoins,receipt.taxCoins],'unread tax'),
    unreadSaleNetCoins:checkedCoinSum([fields.unreadSaleNetCoins,receipt.netCoins],'unread net'),
    unreadSaleRebateCoins:checkedCoinSum([fields.unreadSaleRebateCoins,receipt.charterRebateCoins??0],'unread Charter rebate'),
  });
  validatedSalesFields(account);
  return completed;
}
