// Read-only diagnostics of the reviewed prototype; no native/world operations.
import assert from 'node:assert/strict';
import { StorageGateway } from '../../server-addons/economy/tools/qualification/cow/gateway.mjs';
import { setOptimizationMask } from '../../server-addons/economy/tools/qualification/cow/constants.mjs';

async function fixture(mask) {
  setOptimizationMask(mask);
  const data = new Map();
  const gateway = new StorageGateway({
    loadShard: key => data.get(key) ?? null,
    saveShard: (key, value) => data.set(key, value),
    deleteShard: key => data.delete(key),
  });
  await gateway.initFreshChunked(1, {
    econ_acc: [{ accountId: 'a', coins: 1000, pendingCoins: 0 }],
    econ_job: [{ jobId: 'j', status: 'OPEN', jobSlots: [{ status: 'FUNDED', escrowCoins: 10 }] }],
  }, { reserveDiamonds: 101, jobHeldCoins: 10 });
  gateway.assertConservation('valid fixture');
  gateway.beginTransactionDraft(2, 3);
  return gateway;
}

const incremental = await fixture('11101');
incremental.stageRecord('econ_job', 'j', {
  jobId: 'j', status: 'OPEN',
  jobSlots: [{ status: 'FUNDED', escrowCoins: -5 }, { status: 'FUNDED', escrowCoins: 15 }],
});
const accepted = incremental.assertConservation('negative slot, E on');
setOptimizationMask('11100');
let fullScanError;
try { incremental.assertConservation('same draft, E off'); }
catch (error) { fullScanError = error.message; }
assert.equal(accepted.J, 10);
assert.match(fullScanError ?? '', /Invalid escrowCoins/);

const sharing = await fixture('01000');
const slots = [{ status: 'FUNDED', escrowCoins: 10 }];
const record = { jobId: 'k', status: 'OPEN', jobSlots: slots };
Object.defineProperty(record, Symbol.for('COW_GATEWAY_IMMUTABLE'), { value: true });
Object.freeze(record);
sharing.stageRecord('econ_job', 'k', record);
slots[0].escrowCoins = 500;
const staged = sharing.activeDraft.dirtyRecords.get('econ_job').get('k');
const encoded = JSON.parse(sharing.activeDraft.preEncoded.get('final:econ_job:k').raw);
assert.equal(staged, record);
assert.equal(staged.jobSlots[0].escrowCoins, 500);
assert.equal(encoded.jobSlots[0].escrowCoins, 10);

console.log(JSON.stringify({
  factorE: { candidateAccepted: accepted, fullScanRejected: fullScanError },
  factorB: {
    callerRecordRetained: staged === record,
    stagedCoins: staged.jobSlots[0].escrowCoins,
    preEncodedCoins: encoded.jobSlots[0].escrowCoins,
  },
  interpretation: 'Both reviewed correctness defects reproduced; this is not a qualification pass.',
}, null, 2));
