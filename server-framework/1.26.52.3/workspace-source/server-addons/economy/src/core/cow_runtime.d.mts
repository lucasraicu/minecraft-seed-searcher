import type { StoragePort } from './ports.js';
export interface CowRoot {
  readonly generation: number;
  readonly categoryRoots: Record<string, { pageKey: string; count: number }>;
  readonly [key: string]: unknown;
}
export interface CowGateway {
  readonly cache: Map<string, Map<string, unknown>>;
  readonly activeDraft: { intentCommitted: boolean } | null;
  initFresh(generation: number, categories: Record<string, unknown[]>, totals: Record<string, number>): unknown;
  recover(): { masterRoot: CowRoot; meta: { phase: string } } | null;
  getActiveMasterRoot(): CowRoot | null;
  getRecord(category: string, key: string): unknown;
  getTotals(): Record<string, number>;
  beginTransactionDraft(intentGeneration: number, finalGeneration: number): void;
  stageIntentRecord(category: string, key: string, record: unknown): void;
  stageRecord(category: string, key: string, record: unknown): void;
  stageTotals(totals: Record<string, number>): void;
  commitIntent(options?: { detailedTiming: boolean }): { outcome: string; writtenKeys: string[] };
  commitFinal(options?: { detailedTiming: boolean }): { outcome: string; writtenKeys: string[] };
  assertConservation(label?: string): { C: number; J: number; L: number; B: number; R: number };
}
export function createSelectedGateway(port: StoragePort): CowGateway;
export function createSelectedGarbageCollector(port: StoragePort, gateway: CowGateway): () => {
  phase: string; sweptKeys: string[]; aborted: boolean; reason?: string;
};
