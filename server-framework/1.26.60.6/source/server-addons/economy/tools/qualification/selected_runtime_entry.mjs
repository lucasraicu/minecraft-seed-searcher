// Production-development adapter entry. No probe/workload/benchmark imports.
import { StorageGateway } from './cow/gateway.mjs';
import { setOptimizationMask } from './cow/constants.mjs';
import { FOCUSED_OPTIMIZATIONS } from './cow/profiling.mjs';
import { clearVerifiedPageCache } from './cow/tree.mjs';
import { GCSession, runDualRootMarkSweepGC } from './cow/gc.mjs';
export function createSelectedGateway(storagePort) {
  setOptimizationMask('10100');
  FOCUSED_OPTIMIZATIONS.enabled = true;
  // A new engine instance is a restart boundary, even with an injected/reused port.
  // Recovery must verify persisted bytes rather than inherit another gateway's RAM cache.
  clearVerifiedPageCache(storagePort);
  return new StorageGateway(storagePort);
}

export function createSelectedGarbageCollector(storagePort, gateway) {
  const session = new GCSession(storagePort);
  return () => {
    if (gateway.activeDraft || gateway.getFence().isFenced()) return { phase: 'HELD', sweptKeys: [], aborted: false };
    const root = gateway.getActiveMasterRoot();
    if (!root) return { phase: 'HELD', sweptKeys: [], aborted: false };
    const result = runDualRootMarkSweepGC(storagePort, root, gateway.previousMasterRoot, {
      session, incremental: true, markBudget: 20, maxDeletions: 20, batchSize: 50,
      generationBarrier: root.generation,
    });
    return { phase: result.phase, sweptKeys: result.sweptKeys, aborted: result.aborted, reason: result.reason };
  };
}
