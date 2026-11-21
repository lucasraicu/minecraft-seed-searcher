import type { StoragePort } from '../core/ports.js';
import { CombatRecoveryStore } from './combat_recovery_store.js';
import { CombatRuntime, type CombatRecoveryStateSnapshot, type CombatLoggingKillEvidence,
  type PlazaRestorationRecord } from './combat_runtime.js';

/** Consumers must durably deduplicate by consequence ID, including after a restart.
 * A receipt asserts verified external effects, never an attempted payment/grave.
 * No production consumer is qualified until native custody and financial gates pass. */
export interface CombatRecoveryActions {
  readonly isQualified: boolean;
  restorePlaza?(record: PlazaRestorationRecord, guard: () => boolean):
    { readonly verified: true; readonly restorationId: string } | undefined;
  completeCombatLog?(record: CombatLoggingKillEvidence, guard: () => boolean):
    { readonly verified: true; readonly settlementId: string; readonly grave?: true; readonly settlement?: true } | undefined;
}

export function validateCombatRecoveryState(value: unknown): value is CombatRecoveryStateSnapshot {
  try {
    if (!value || typeof value !== 'object' || (value as {version?: unknown}).version !== 2) return false;
    const probe = new CombatRuntime();
    probe.importRecoveryState(value);
    return true;
  } catch { return false; }
}

/** One synchronous owner per world namespace. Markers contain no currency or item custody.
 * Any ambiguous external effect/publication fences this owner instead of retrying blindly. */
export class CombatLifecycle {
  private readonly store: CombatRecoveryStore<CombatRecoveryStateSnapshot>;
  private fault?: string;
  private committed = '';

  constructor(readonly runtime: CombatRuntime, storage: StoragePort) {
    this.store = new CombatRecoveryStore(storage, {
      schemaVersion: 2, encode: JSON.stringify,
      decode: (raw, version) => {
        if (version !== 2) throw new Error('Unsupported combat recovery codec');
        return JSON.parse(raw);
      }, validate: validateCombatRecoveryState,
    });
    try {
      const loaded = this.store.load();
      if (loaded.state) runtime.importRecoveryState(loaded.state);
      this.committed = JSON.stringify(loaded.state ? runtime.exportRecoveryState() :
        {version:2,plazaRestorations:[],combatLogEvidences:[]});
    } catch (err) { this.fence(err); }
  }

  get failure(): string | undefined { return this.fault; }
  get healthy(): boolean { return this.fault === undefined && !this.store.isFenced(); }

  private fence(error: unknown): void { this.fault = String(error); }
  private assertHealthy(): void {
    if (!this.healthy) throw new Error(`COMBAT_RECOVERY_FENCED: ${this.fault ?? this.store.getFenceReason()}`);
  }

  persist(): void {
    this.assertHealthy();
    const snapshot = this.runtime.exportRecoveryState();
    const encoded = JSON.stringify(snapshot);
    if (encoded === this.committed) return;
    try {
      this.store.save(snapshot, this.store.getSequenceNumber());
      this.committed = encoded;
    } catch (err) { this.fence(err); throw err; }
  }

  disconnect(playerId: string, timestamp: number, sessionIdentity: string, externalWildernessConsequence=false): void {
    this.assertHealthy();
    this.runtime.handlePlayerDisconnect(playerId, timestamp, sessionIdentity,externalWildernessConsequence);
    this.persist(); // Before broadcasts or any external grave/settlement consumer.
  }

  reconnect(playerId: string, isCurrentSession: () => boolean, actions?: CombatRecoveryActions): void {
    this.assertHealthy();
    if (!isCurrentSession()) return;
    this.runtime.handlePlayerReconnect(playerId); // Read-only lookup, never completion.
    if (actions?.isQualified !== true) return;
    try {
      const restoration = this.runtime.getPendingPlazaRestoration(playerId);
      if (restoration && actions.restorePlaza && isCurrentSession()) {
        const receipt = actions.restorePlaza(restoration, isCurrentSession);
        if (receipt) {
          if (!isCurrentSession() || receipt.verified !== true || receipt.restorationId !== restoration.restorationId) {
            throw new Error('Unverified or stale plaza recovery receipt');
          }
          if (!this.runtime.acknowledgePlazaRestoration(playerId, restoration.restorationId, restoration.sessionIdentity)) {
            throw new Error('Plaza recovery identity changed');
          }
          this.persist();
        }
      }
      const accountId = this.runtime.resolveAccountId(playerId);
      const evidence = this.runtime.exportRecoveryState().combatLogEvidences.find(e => e.victimAccountId === accountId);
      if (evidence && actions.completeCombatLog && isCurrentSession()) {
        const receipt = actions.completeCombatLog(evidence, isCurrentSession);
        if (receipt) {
          if (!isCurrentSession() || receipt.verified !== true || receipt.settlementId !== evidence.settlementId ||
            (receipt.grave !== true && receipt.settlement !== true)) throw new Error('Unverified or stale combat-log receipt');
          const result = this.runtime.acknowledgeCombatLogConsequence(playerId, evidence.settlementId, receipt);
          if (!result.acknowledged) throw new Error('Combat-log identity changed');
          this.persist();
        }
      }
    } catch (err) { this.fence(err); throw err; }
  }
}
