"""Phase A smoke and recovery tests. All campaigns are in a temporary fixture namespace."""
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

op = Path(__file__).resolve().parent
sys.path[:0] = [str(op), str(op.parent/'source/tests/clustering')]
with TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    os.environ['CLUSTERING_DATA'] = str(root)
    import upper_ab as a
    from test_rank_storage import _StockFake, _UpperFake
    assert a.runs.RUNS_ROOT.is_relative_to(root)
    a.runs.RUNS_ROOT.mkdir(parents=True)
    def fail(fn):
        try:
            fn()
        except (ValueError, RuntimeError, OSError):
            return
        raise AssertionError('Expected refusal')
    assert a.decision([1.1,1.4],1,1.1) == 'top'
    assert a.decision([.4,.9],.9,.8) == 'lower'
    for bounds,high,cpu in [([.8,1.1],1,1),([1.1,2],.8,1.2),([.4,.9],1,1.1),([0,0],float('nan'),0)]:
        assert a.decision(bounds,high,cpu) == 'inconclusive'
    lows = list(range(10000,14096))
    taken = {lows[i-1] for i in [27,28,29,32, *range(33,40), *range(129,151), *range(513,737)]}
    groups, dropped = a.roster(lows,taken,[],lambda:False)
    a.check_groups(groups,lows)
    assert len(dropped)==257 and len(groups)==8
    totals = [0]*4
    counts = {}
    for g, target in a.windows(groups):
        last = counts.get(g['run'],0)
        if target>last:
            assert target-last <= 30000000
            totals[g['tier']] += target-last
            counts[g['run']] = target
    assert totals == [400000000,600000000,500000000,500000000]
    fail(lambda:a.check_groups(groups+[groups[0]], lows))
    fail(lambda:a.roster(lows,taken,[],lambda:True))
    fail(lambda:a.roster(lows,set(lows[:32]),[],lambda:False))
    with patch.object(a.p.fresh,'interval_hits_permutations',side_effect=lambda low,*args,**kw:low==10000):
        assert a.roster(lows,taken,[],lambda:False)[1]['1']=='permutation'
    a.BUDGET, a.EDGES, a.WINDOWS = (440,520,600,680),(80,160,240,320),3
    groups,_ = a.roster(lows,set(),[],lambda:False)
    a.check_groups(groups,lows)
    stock,upper = _StockFake(rate=100),_UpperFake(rate=100)
    stock.threads = upper.threads = 6
    first=groups[0]
    path=a.rc.create_7b_prefix_campaign(first,run_id=first['run'],evaluator=upper,key=a.KEY,fixture=True)
    fail(lambda:a.rc.create_7b_prefix_campaign(first,run_id=first['run'],evaluator=upper,key=a.KEY,fixture=True))
    assert a.sweep(root,first,17,upper,stock,lambda:False)==17
    fail(lambda:a.sweep(root,first,24,upper,stock,lambda:True))
    fail(lambda:a.finish(first,upper,stock,lambda:False))
    with a.C.Campaign(path,upper) as c:
        assert a.inspect_campaign(c,first)==17
    cpu=a.execute(root,groups,upper,stock,lambda:False,a.p.now(),fixture=True)
    summary=a.summarize(root,groups,cpu)
    assert sum(t['inputs'] for t in summary['tiers'])==2240 and not summary['phase_b_started']
    assert list(root.glob('candidate-*.json'))
    fail(lambda:a.finish(first,upper,stock,lambda:False))
    for g in groups:
        with a.C.Campaign(a.runs.RUNS_ROOT/g['run'],upper) as c:
            assert a.inspect_campaign(c,g)==g['count']
            expected = {}
            for i,u in c.units.items():
                records,_ = stock.evaluate(a.C.unit_seeds(u,0,g['depth']),0)
                expected.update({r['seed']:r['anchors'][0]['baseline_score_observed'] for _,_,r in records})
            assert dict(c.conn.execute('SELECT seed,score FROM results'))==expected
    print('PASS: exact 2B plan, freshness, tier decisions, synthetic restart, stock, polish, 766, backups and stop')
