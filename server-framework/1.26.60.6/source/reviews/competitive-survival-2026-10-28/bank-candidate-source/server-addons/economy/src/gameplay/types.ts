/**
 * Central Bank & Player Economy — Gameplay UI & Integration Types
 * Strictly aligned with frozen RuntimeContract and Core API.
 */

import type { Player, Block, Entity, ItemStack } from "@minecraft/server";
import type {
  AccountRecord,
  StallLocation,
  StallRecord,
  ItemPreview,
  LotStatus,
  LotRecord,
  BlockCoord,
  BlockBounds,
  BankCommissionRecord,
  OperationType,
  OperationStatus,
  OperationRecord,
  QuarantineStatus,
  QuarantineRecord,
  BalanceReport,
  LeaderboardEntry,
  DiagnosticsReport,
  DepositReceipt,
  WithdrawReceipt,
  ListReceipt,
  DelistReceipt,
  BuyReceipt,
  ForecloseReceipt,
  ClaimRecoveryReceipt,
  AdminReceipt,
  EconomyResult,
  EconomyError,
  EconomyConfig,
} from "../core/types.js";
import type { EconomyEngine } from "../core/engine.js";
import type { InventoryPort } from "../core/ports.js";
import type { BankRuntime, BankState, PlacementPreview } from "../runtime/bank.js";
import type { EconomyPlatform, MinecraftInventory } from "../runtime/platform.js";

export type {
  AccountRecord,
  StallLocation,
  StallRecord,
  ItemPreview,
  LotStatus,
  LotRecord,
  BlockCoord,
  BlockBounds,
  BankCommissionRecord,
  OperationType,
  OperationStatus,
  OperationRecord,
  QuarantineStatus,
  QuarantineRecord,
  BalanceReport,
  LeaderboardEntry,
  DiagnosticsReport,
  DepositReceipt,
  WithdrawReceipt,
  ListReceipt,
  DelistReceipt,
  BuyReceipt,
  ForecloseReceipt,
  ClaimRecoveryReceipt,
  AdminReceipt,
  EconomyResult,
  EconomyError,
  EconomyConfig,
  EconomyEngine,
  InventoryPort,
  BankRuntime,
  BankState,
  PlacementPreview,
  EconomyPlatform,
  MinecraftInventory,
};

/**
 * Result of validating an integer text field.
 * Strict check: no parseInt truncation, no NaN, no decimals, within bounds.
 */
export type IntegerValidationResult =
  | { readonly valid: true; readonly value: number }
  | { readonly valid: false; readonly error: string };

/**
 * Active player form session tracking to prevent concurrent conflicting modal forms.
 */
export interface PlayerFormSession {
  readonly playerId: string;
  readonly formType: string;
  readonly startedAt: number;
}
