/**
 * Product-Preserving 20-Receipt Architecture Reusing econ_sale
 * Preserves 20 browsable receipts and accurate unread totals without bloated account records.
 */

import { COW_CONSTANTS } from './constants.mjs';
import { lookupRecordInTree } from './tree.mjs';
import { reassembleSegmentedRecord } from './segmentation.mjs';

/**
 * Appends a sale receipt to an account's compact 20-receipt ring buffer
 * and updates unread aggregate counters.
 * @param {object} account
 * @param {object} saleRecord
 * @returns {object} Updated account record
 */
export function appendReceiptToAccount(account, saleRecord) {
  const receiptId = saleRecord.saleId || saleRecord.receiptId;
  if (!receiptId) {
    throw new TypeError('Sale record missing saleId or receiptId');
  }

  const ring = Array.isArray(account.receiptRing) ? [...account.receiptRing] : [];
  ring.push(receiptId);
  while (ring.length > COW_CONSTANTS.MAX_RECEIPTS_RING) {
    ring.shift();
  }

  const grossCoins = saleRecord.priceCoins ?? 0;
  const taxCoins = saleRecord.taxCoins ?? 0;
  const netCoins = grossCoins - taxCoins;
  const unreadCount = (account.unreadSaleCount ?? 0) + 1;
  const unreadNet = (account.unreadTotalCoins ?? 0) + Math.max(0, netCoins);
  const unreadGross = (account.unreadGrossCoins ?? 0) + grossCoins;
  const unreadTax = (account.unreadTaxCoins ?? 0) + taxCoins;

  return {
    ...account,
    receiptRing: ring,
    unreadSaleCount: unreadCount,
    unreadTotalCoins: unreadNet,
    unreadGrossCoins: unreadGross,
    unreadTaxCoins: unreadTax,
    lastReceivedSaleId: receiptId,
    updatedAt: Date.now(),
  };
}

/**
 * Acknowledges unread receipt notifications over a captured range without mutating historical sale records.
 * Preserves newer sales arriving concurrently and unread gross/tax/net aggregates.
 * @param {object} account
 * @param {object | string[] | null} [capturedRange=null]
 * @returns {object} Updated account record with acknowledged range deducted
 */
export function acknowledgeAccountReceipts(account, capturedRange = null) {
  if (!account) return account;

  let ackCount = account.unreadSaleCount ?? 0;
  let ackNetCoins = account.unreadTotalCoins ?? 0;
  let ackGrossCoins = account.unreadGrossCoins ?? 0;
  let ackTaxCoins = account.unreadTaxCoins ?? 0;
  let upToSaleId = account.lastReceivedSaleId || null;

  if (capturedRange) {
    if (Array.isArray(capturedRange)) {
      ackCount = capturedRange.length;
      upToSaleId = capturedRange[capturedRange.length - 1] || null;
    } else if (typeof capturedRange === 'object') {
      if (typeof capturedRange.acknowledgedCount === 'number') {
        ackCount = capturedRange.acknowledgedCount;
      } else if (typeof capturedRange.ackCount === 'number') {
        ackCount = capturedRange.ackCount;
      }
      if (typeof capturedRange.acknowledgedCoins === 'number') {
        ackNetCoins = capturedRange.acknowledgedCoins;
      } else if (typeof capturedRange.ackNetCoins === 'number') {
        ackNetCoins = capturedRange.ackNetCoins;
      }
      if (typeof capturedRange.ackGrossCoins === 'number') {
        ackGrossCoins = capturedRange.ackGrossCoins;
      }
      if (typeof capturedRange.ackTaxCoins === 'number') {
        ackTaxCoins = capturedRange.ackTaxCoins;
      }
      if (capturedRange.upToSaleId) {
        upToSaleId = capturedRange.upToSaleId;
      }
    }
  }

  const remainingCount = Math.max(0, (account.unreadSaleCount ?? 0) - ackCount);
  const remainingNetCoins = Math.max(0, (account.unreadTotalCoins ?? 0) - ackNetCoins);
  const remainingGrossCoins = Math.max(0, (account.unreadGrossCoins ?? 0) - ackGrossCoins);
  const remainingTaxCoins = Math.max(0, (account.unreadTaxCoins ?? 0) - ackTaxCoins);

  return {
    ...account,
    receiptRing: account.receiptRing ? [...account.receiptRing] : [],
    unreadSaleCount: remainingCount,
    unreadTotalCoins: remainingNetCoins,
    unreadGrossCoins: remainingGrossCoins,
    unreadTaxCoins: remainingTaxCoins,
    lastAcknowledgedSaleId: upToSaleId,
    updatedAt: Date.now(),
  };
}

/**
 * Resolves detailed receipt view models on demand from the active snapshot's econ_sale index.
 * @param {{ loadShard: (k: string) => string | null }} storagePort
 * @param {import('./tree.mjs').CategoryRootDesc} saleRootDesc
 * @param {object} account
 * @returns {any[]} Resolved receipts
 */
export function resolveAccountReceipts(storagePort, saleRootDesc, account) {
  if (!account || !Array.isArray(account.receiptRing) || account.receiptRing.length === 0) {
    return [];
  }

  const receipts = [];
  for (const receiptId of account.receiptRing) {
    const entry = lookupRecordInTree(storagePort, saleRootDesc, receiptId);
    if (!entry) {
      throw new Error(`RECEIPT_RESOLUTION_ERROR: Missing receipt '${receiptId}' in econ_sale`);
    }
    let record = entry.data;
    if (entry.isSegmented) {
      record = reassembleSegmentedRecord(entry, storagePort);
    }
    receipts.push(record);
  }

  return receipts;
}
