import assert from 'node:assert/strict';
import type {ColosseumMatch} from '../../src/core/colosseum_engine.js';
import type {FinancialGateway} from '../../src/core/financial_gateway.js';

/** Preserve the funded record and its roster, with the pre-Ready admission schema. */
export function restoreLegacyArena(gateway:FinancialGateway,matchId:string):ColosseumMatch {
  const key=`arena:match:${matchId}`;
  const funded=gateway.read<ColosseumMatch>(key);
  assert.ok(funded);
  assert.equal(funded.state,'QUEUED');
  const {readyProtocol,protectedCountdownStartedAt,...saved}=funded;
  const legacy:ColosseumMatch=saved.kind==='FFA'?{...saved,admissionClosesAt:saved.createdAt+30_000}:saved;
  const now=Math.max(funded.createdAt,gateway.engine.financialNow());
  gateway.transact({issuer:'fixture_legacy_arena',sequence:gateway.nextSequence('fixture_legacy_arena'),body:{matchId},now},draft=>{
    const hold=draft.hold(key);
    assert.ok(hold);
    draft.put(key,'ARENA_ESCROW',hold.coins,legacy);
    return {restored:true};
  });
  return legacy;
}
