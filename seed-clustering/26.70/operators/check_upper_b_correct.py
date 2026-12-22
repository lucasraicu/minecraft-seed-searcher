"""Test corrected timing, boundary pause, old reservation reconciliation and new fresh extension."""
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path[:0] = [str(Path(__file__).resolve().parent),
               str(Path(__file__).resolve().parent.parent/'source/tests/clustering')]
with TemporaryDirectory() as scratch:
    root = Path(scratch).resolve()
    os.environ['CLUSTERING_DATA'] = scratch
    import upper_b_correct as fix
    from test_rank_storage import _StockFake, _UpperFake
    b,a = fix.b,fix.a
    a_root,old,new = [root/name for name in ('A','old','new')]
    for d in (a_root,old,new): d.mkdir()
    def fails(fn):
        try:
            fn()
        except (ValueError,RuntimeError,OSError):
            return
        raise AssertionError('Expected refusal')
    # Independent receipt arithmetic, including a repeated-window regression.
    groups = [dict(run=f'g{i}',tier=i,count=100) for i in range(4)]
    for i,g in enumerate(groups):
        for j in (50,100):
            a.p.seal(a_root/f'g{i}-{j}.json',dict(previous=j-50,target=j,cost={'cpu':50.}))
    summary = dict(cpu=400.,total=400,digest='fixture',recommendation='inconclusive',
                   intervals=[[1.1,1.5],[1.1,1.5]],tiers=[
                       dict(inputs=100,hits={'600':n,'650':n}) for n in (30,30,20,20)])
    result=fix.corrected_cpu(a_root,summary,groups)
    assert result['recommendation']=='top' and abs(result['cpu_ratio']-1.5)<1e-9
    a.p.seal(a_root/'g0-copy.json',dict(previous=50,target=100,cost={'cpu':50.}))
    fails(lambda:fix.corrected_cpu(a_root,summary,groups))
    for f in a_root.glob('g*.json'):f.unlink()

    a.BUDGET,a.EDGES,a.WINDOWS=(440,520,600,680),(80,160,240,320),3
    lows=list(range(10000,10320))
    groups,_=a.roster(lows,set(),[],lambda:False)
    stock,upper=_StockFake(rate=100),_UpperFake(rate=100)
    stock.threads=upper.threads=6
    a.runs.RUNS_ROOT.mkdir(parents=True)
    started=a.p.now()
    cpu=a.execute(a_root,groups,upper,stock,lambda:False,started,fixture=True)
    unique=sum(a.p.opened(f)['cost']['cpu'] for g in groups for f in a_root.glob(g['run']+'-*.json'))
    assert unique<=sum(cpu)<=a.p.elapsed(started)['cpu']+.01
    report=a.summarize(a_root,groups,cpu)
    report['total']=sum(a.BUDGET)
    parents,costs,reserve=b.verified_parents(a_root,report,groups,upper)
    parent=next(x for x in parents if len(x['remaining'])>=32)
    units=parent['remaining'][:28]
    with patch.object(b,'WINDOW',300), patch.object(b.C,'CHUNK',8):
        b.continuation(old,parent,units,42,upper,stock,lambda:False,fixture=True)
    name='upper-ab-v1-b001'
    b.status(old,'stock and polish',run=name)
    (old/'attempt-fixture.log').touch()
    (old/'attempt-fixture.rc').write_text('0\n')
    with patch.object(fix.runs,'lock_held',side_effect=[True,False]):
        outcome=fix.wait_boundary(new,old,lambda:False)
    assert outcome['exit']=='0' and (old/'pause.request').exists()
    assert a.p.opened(new/'handoff.json')['after']==name
    # An uncreated manifest from the pause race does not consume exposure.
    a.p.seal(old/'cohort-race.json',dict(job={'run':'upper-ab-v1-b999'}))
    old_used,reports,reserve=fix.reconcile_old(new,old,parents,costs,reserve,upper,stock,lambda:False)
    assert sum(old_used)==28*42 and reports['upper-ab-v1-b999']['uncreated']
    exclude={u['low32'] for u in units}
    assert all(u['low32'] not in exclude for x in parents for u in x['remaining'])
    next_parent=next(x for x in parents if len(x['remaining'])>=28)
    with patch.object(b,'WINDOW',300), patch.object(b.C,'CHUNK',8):
        b.continuation(new,next_parent,next_parent['remaining'][:28],42,upper,stock,lambda:False,
                       fixture=True,prefix='upper-ab-v1-bc')
    assert a.p.opened(new/'finished-upper-ab-v1-bc001.json')['stock']['scheduled']==28*42
    assert b.next_cohort(parents,[.47,.43,.05,.05],[0]*4,[1e-6]*4,1.,100,cap=0) is None
    assert b.next_cohort(parents,[.47,.43,.05,.05],[0]*4,[1e-6]*4,1.,100,cap=1000) is None
    print('PASS: unique timings, verified boundary, orphan manifest, cap, old-family exclusion and fresh corrected continuation')
