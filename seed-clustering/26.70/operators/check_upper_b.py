"""Test the Phase B handoff and real continuation APIs in a synthetic run root."""
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

op = Path(__file__).resolve().parent
sys.path[:0] = [str(op),str(op.parent/'source/tests/clustering')]
with TemporaryDirectory() as scratch:
    root = Path(scratch).resolve()
    os.environ['CLUSTERING_DATA'] = scratch
    import upper_b as b
    from test_rank_storage import _StockFake, _UpperFake

    def fails(fn):
        try:
            fn()
        except (ValueError,RuntimeError,OSError):
            return
        raise AssertionError('Expected refusal')

    rows = [dict(inputs=100,hits={'600':h,'650':h//2}) for h in (12,24,10,11)]
    assert all(
        abs(x-y)<1e-10 for x,y in zip(b.allocation('top',rows,[1]*4),[.3,.6,.05,.05]))
    assert b.allocation('lower',rows,[1]*4) == [0,0,.1,.9]
    assert b.allocation('inconclusive',rows,[2,3,5,99]) == [.2,.3,.5,0]
    a_root, b_root = root/'A',root/'B'
    a_root.mkdir()
    b_root.mkdir()
    (a_root/'attempt-test.log').touch()
    rc = a_root/'attempt-test.rc'
    rc.write_text('1\n')
    fails(lambda:b.wait_for_a(a_root,lambda:False))
    rc.write_text('0\n')
    b.status(a_root,'Phase A complete')
    fails(lambda:b.wait_for_a(a_root,lambda:False))
    b.p.seal(a_root/'SUCCESS.json',dict(total=10))
    with b.runs.writer_lock(a_root), patch.object(b.time,'sleep'):
        visits = iter([False,False,True])
        fails(lambda:b.wait_for_a(a_root,lambda:next(visits)))
    assert b.wait_for_a(a_root,lambda:False)['total'] == 10

    a = b.a
    a.BUDGET, a.EDGES, a.WINDOWS = (440,520,600,680),(80,160,240,320),3
    lows = list(range(10000,10320))
    groups,_ = a.roster(lows,set(),[],lambda:False)
    stock, upper = _StockFake(rate=100), _UpperFake(rate=100)
    stock.threads = upper.threads = 6
    a.runs.RUNS_ROOT.mkdir(parents=True)
    cpu = a.execute(a_root,groups,upper,stock,lambda:False,a.p.now(),fixture=True)
    report = a.summarize(a_root,groups,cpu)
    report['total'] = sum(a.BUDGET)
    parents,costs,reserve = b.verified_parents(a_root,report,groups,upper)
    assert len(parents) == len(groups) and reserve > 0
    weights = b.allocation('inconclusive',report['tiers'],[80,80,80,80])
    assert b.next_cohort(parents,weights,[0]*4,costs,reserve,0) is None
    assert b.next_cohort(parents,weights,[b.CAP,0,0,0],costs,reserve,120) is None
    choice = b.next_cohort(parents,weights,[0]*4,[.000001]*4,.02,120)
    assert choice is not None and choice[0]['group']['tier'] < 3
    parent = next(x for x in parents if len(x['remaining']) >= 28)
    units = parent['remaining'][:28]
    pick = dict(parent_run_id=parent['group']['run'],parent_identity_digest=parent['identity'],units=units)
    pick['digest'] = b.p.P.digest(pick)
    start = parent['group']['depth']
    fails(lambda:b.rc.create_parent_bound_continuation(
        b.runs.RUNS_ROOT/parent['group']['run'],pick,run_id='bad',cont_start=start+1,cont_end=start+99,
        evaluator=upper,stage_budget=10000,fixture=True,include_fixtures=True))
    with patch.object(b,'WINDOW',300), patch.object(b.C,'CHUNK',8):
        b.continuation(b_root,parent,units,42,upper,stock,lambda:False,fixture=True)
    f = b.p.opened(b_root/'finished-upper-ab-v1-b001.json')
    assert f['stock']['scheduled'] == 28*42 and f['stock']['stock']['receipts'] == 24
    with b.C.Campaign(b.runs.RUNS_ROOT/'upper-ab-v1-b001',upper) as c:
        assert c.identity['rounds'] == [[28,start,start+42]]
        assert len(list(c.conn.execute('SELECT * FROM results WHERE ordinal<?',(start,)))) == 0
    fails(lambda:b.continuation(b_root,parent,units,42,upper,stock,lambda:False,fixture=True))
    assert list(b_root.glob('candidate-*.json'))
    print('PASS: failed and locked A, all allocations, time and seed limits, verified A to B, fresh range, 766, stock and restore')
