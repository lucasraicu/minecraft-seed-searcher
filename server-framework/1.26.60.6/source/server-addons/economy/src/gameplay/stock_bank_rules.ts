import {
  REQUEST_CAPACITY_MAX,
  REQUEST_CAPACITY_STARTER,
  REQUEST_UPGRADE_COST_COINS,
  SALES_TAX_DIVISOR,
  STALL_OPENING_COST_COINS,
  STALL_TIER_INTERMEDIATE,
  STALL_TIER_MAX,
  STALL_TIER_STARTER,
  STALL_TOTAL_CUMULATIVE_COST_COINS,
  STALL_UPGRADE_10_COST_COINS,
  STALL_UPGRADE_20_COST_COINS,
  WITHDRAWAL_BASE_COINS_PER_DIAMOND,
  WITHDRAWAL_FEE_COINS_PER_DIAMOND,
  WITHDRAWAL_TOTAL_COINS_PER_DIAMOND,
} from '../core/fee_policy.js';
import { NETHERITE_TEMPLATE_PRICE } from '../core/template_shop.js';
import { DEFAULT_ECONOMY_CONFIG, type EconomyConfig } from '../core/types.js';
import { tone, type MenuSpec } from './ui/menu.js';

export interface BankRulesContext {
  readonly config?: Partial<EconomyConfig>;
}

/**
 * Builds the read-only body lines for Bank Rules & fees from live EconomyConfig
 * and canonical core policy constants.
 */
export function bankRulesLines(context: BankRulesContext = {}): string[] {
  const config = context.config;
  const rate = config?.diamondToCoinRate ?? DEFAULT_ECONOMY_CONFIG.diamondToCoinRate;
  const isCow = config?.storageBackend === 'cow';
  const maxBalance = config?.maxBalanceCoins ?? DEFAULT_ECONOMY_CONFIG.maxBalanceCoins;
  const minPrice = config?.minPriceCoins ?? DEFAULT_ECONOMY_CONFIG.minPriceCoins;
  const maxPrice = config?.maxPriceCoins ?? DEFAULT_ECONOMY_CONFIG.maxPriceCoins;
  const maxLotsPerStall = config?.maxLotsPerStall ?? DEFAULT_ECONOMY_CONFIG.maxLotsPerStall;
  const marketTaxPercent = Math.round(100 / SALES_TAX_DIVISOR);

  const withdrawalSection = isCow
    ? [
        `• Current (active): ${WITHDRAWAL_TOTAL_COINS_PER_DIAMOND} coins per diamond (${WITHDRAWAL_BASE_COINS_PER_DIAMOND} base + ${WITHDRAWAL_FEE_COINS_PER_DIAMOND}-coin fee).`,
        `• Legacy: ${rate} coins per diamond (0-coin fee).`,
      ]
    : [
        `• Legacy (active): ${rate} coins per diamond (0-coin fee).`,
        `• Current fee policy: ${WITHDRAWAL_TOTAL_COINS_PER_DIAMOND} coins per diamond (${WITHDRAWAL_BASE_COINS_PER_DIAMOND} base + ${WITHDRAWAL_FEE_COINS_PER_DIAMOND}-coin fee).`,
      ];

  const marketTaxSection = isCow
    ? [
        `• Current sales tax (active): ${marketTaxPercent}% with fractional tax carried to the seller’s next sale. Wealth Crown exemptions or Charter rebates apply when earned.`,
        '• Legacy mode: 0% market sales tax.',
      ]
    : [
        `• Legacy sales tax (active): 0% market tax (current fee policy is ${marketTaxPercent}% with fractional tax carry).`,
      ];

  return [
    tone('value', 'Deposits & Balance Cap'),
    `• Deposit quote: 1 ordinary diamond = ${rate} coins.`,
    `• Balance cap: ${maxBalance.toLocaleString()} coins (available + pending earnings).`,
    '',
    tone('value', 'Withdrawals'),
    ...withdrawalSection,
    '• Requires open inventory space and bank diamond reserve.',
    '',
    tone('value', 'Transfers'),
    '• Transfer fee: 0 coins (whole coins only; capped by recipient balance limit).',
    '• Offline players can receive coins. Recipients need unique registered display names.',
    '',
    tone('value', 'Market Tax & Collect Earnings'),
    ...marketTaxSection,
    '• Collect earnings: sale and fulfilled request payouts wait in pending earnings until collected at a downstairs teller (0 fee; total wealth and rank stay the same).',
    '',
    tone('value', 'Server Card'),
    `• Activation: free (0 coins) at a downstairs teller${isCow ? ', paired to your account' : ''}.`,
    '• Entitlement: activating reserves no stall or storage column until you enable a service.',
    '• Initial delivery needs 1 empty inventory slot. Ask an operator for a lost card.',
    '',
    tone('value', 'Market & Requests Tiers'),
    '• Exclusive storage column: assigned on your first service and shared by Market & Requests.',
    `• Market stall: ${STALL_OPENING_COST_COINS} coins to open (${STALL_TIER_STARTER} listings), +${STALL_UPGRADE_10_COST_COINS}c for ${STALL_TIER_INTERMEDIATE}, +${STALL_UPGRADE_20_COST_COINS}c for ${STALL_TIER_MAX} (${STALL_TOTAL_CUMULATIVE_COST_COINS}c total; reopen closed stall free at saved tier; max ${maxLotsPerStall} lots, prices ${minPrice}–${maxPrice.toLocaleString()}c).`,
    `• Item Requests: Free (0 coins) for ${REQUEST_CAPACITY_STARTER} active request; +${REQUEST_UPGRADE_COST_COINS} coins for ${REQUEST_CAPACITY_MAX} active requests.`,
    '',
    tone('value', 'Netherite Upgrade Template'),
    `• Price: ${NETHERITE_TEMPLATE_PRICE.toLocaleString()} coins each at a downstairs teller.`,
    '• Delivery: requires 1 empty inventory slot (checked before charging).',
    '',
    '• Viewing rules is read-only; no coins or items move.',
  ];
}

/**
 * Stock ActionForm spec for Bank Rules & fees with native scrolling and Back.
 */
export function bankRulesSpec(context: BankRulesContext = {}): MenuSpec<never> {
  return {
    area: 'Bank',
    screen: 'Rules & fees',
    theme: 'bank',
    exit: 'back',
    body: bankRulesLines(context),
    buttons: [],
  };
}
