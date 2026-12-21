"""Analytical 32-pool fixture. All policies overlap, with no actual seed evaluations."""
from pathlib import Path
import sys

op = Path(__file__).resolve().parent
sys.path[:0] = [str(op), str(op.parent/'source/src')]
import audit_extension as a


def check():
    parent, future = dict(groups=[]), dict(groups=[], scores=[])
    picks = dict(units=[], pools=[])
    for i in range(32):
        parent['groups'].append(dict(block=i,start=0,end=96,stratum='top',scores=[550],cpu_seconds=3600))
        pos = list(range(16*i, 16*i+4))
        picks['pools'].append(dict(union_size=4, policies={key:pos for key in a.POLICY}))
        for group,n in [('union',4),('passed_over',10),('control',2)]:
            start = len(picks['units'])
            for j in range(n):
                picks['units'].append(dict(parent_pos=start+j, labels=[dict(inclusion_prob=10/92)]))
                future['scores'].append([600] if j==0 else [])
            future['groups'].append(dict(block=i, start=start, end=start+n, scores=[600], stratum=group,
                policies='+'.join(a.POLICY) if group=='union' else 'none', cpu_seconds=3600, evaluated=n*983040))
    rows, groups = a.summarize(parent, future, picks)
    report = a.stats.analyze_heldout_pools(rows, draws=1000)
    a.crosscheck(rows, report, draws=1000)
    assert report['experiment_unique_evaluations']==503316480
    assert groups['best_score']['families']==128 and groups['control']['families']==64
    assert report['policies']['challenger']['incremental_hits_550']==32
    assert report['policies']['structural_rank']['whole_550_per_cpu_hour']==1
    assert not report['challenger_beats_structural_rank']
    print('Matched-pool accounting and bootstrap passed')


if __name__ == '__main__':
    check()
