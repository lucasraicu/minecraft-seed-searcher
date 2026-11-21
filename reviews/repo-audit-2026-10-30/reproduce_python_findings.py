"""Read-only-source audit repros; all persistent fixtures live in TemporaryDirectory."""
from pathlib import Path
import json
import sys
import tempfile
import threading

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'src'), str(ROOT / 'tests/gpu'), str(ROOT / 'tests/catalog')]
from test_gpu_frame_adapter import make_test_header, make_inputs_payload
from seed_search.gpu.frame_adapter import FakeGpuDevice, GpuFrameHostAdapter, encode_frame
from seed_search.realm.top_tracker import Top50Tracker


def frame(run='submitted', batch='0', start=0):
    return encode_frame(make_test_header(run_id=run, batch_id=batch, input_start=start),
                        {'inputs': make_inputs_payload(start, 4)})


def main():
    findings = {}
    class WrongJob:
        def execute(self, _):
            return FakeGpuDevice().execute(frame('different-run', '7', 400))
    adapter = GpuFrameHostAdapter(WrongJob())
    seen = []
    receipt = adapter.submit_and_continue(frame(), lambda out: seen.append(
        [out.header['run_id'], out.header['batch_id'], out.header['input_start']]))
    findings['gpu_wrong_job_accepted'] = dict(receipt=receipt.status, submitted_ack=adapter.is_acknowledged('submitted','0'), continuation=seen)
    assert receipt.status == 'ACKNOWLEDGED' and seen[0][0] != 'submitted'

    class PausedDevice:
        def __init__(self): self.entered=threading.Event(); self.release=threading.Event()
        def execute(self, data):
            self.entered.set()
            if not self.release.wait(10): raise TimeoutError('audit device timeout')
            return FakeGpuDevice().execute(data)
    device=PausedDevice(); adapter=GpuFrameHostAdapter(device); seen=[]; errors=[]
    def submit():
        try: adapter.submit_and_continue(frame(), lambda _: seen.append('continued'))
        except Exception as e: errors.append(repr(e))
    thread=threading.Thread(target=submit); thread.start()
    assert device.entered.wait(10)
    cancelled=adapter.cancel_batch('submitted','0')
    device.release.set(); thread.join(10); assert not thread.is_alive() and not errors
    findings['gpu_cancelled_job_acknowledged']=dict(cancelled=cancelled,continuation=seen,acknowledged=adapter.is_acknowledged('submitted','0'))
    assert cancelled and seen and adapter.is_acknowledged('submitted','0')

    tracker=Top50Tracker(capacity=2)
    for seed,score in [('1',900),('2',800)]:
        tracker.observe(dict(seed=seed,id=seed,qualification='PENDING',baseline_score_observed=score))
    cutoff=tracker.cutoff_score()
    better=dict(seed='3',id='3',qualification='PREDICTED',baseline_score_observed=100)
    accepted=tracker.observe(better)
    findings['tier_unsafe_score_cutoff']=dict(cutoff=cutoff,better_qualified_score=100,tracker_accepts=accepted,score_pruner_would_reject=100<cutoff)
    assert accepted and 100<cutoff

    # Use the existing real CAS/snapshot fixture, bypassing only pytest's fixture wrapper.
    from test_automation_query import catalog, request
    with tempfile.TemporaryDirectory(prefix='seed-audit-catalog-') as tmp:
        gen=catalog.__wrapped__(Path(tmp).resolve()); service,sid=next(gen)
        try:
            row=service.query({'request':request(service,sid)})['results'][0]
            invalid_layout='d'*64
            detail=service.detail(sid,row['world_id'],invalid_layout)
            findings['catalog_unknown_layout_substituted']=dict(requested=invalid_layout,returned=detail['layout']['layout_id'],ok=detail['ok'])
            assert detail['ok'] and detail['layout']['layout_id']!=invalid_layout
        finally:
            try: next(gen)
            except StopIteration: pass
    print(json.dumps(findings,indent=2))


if __name__=='__main__': main()
