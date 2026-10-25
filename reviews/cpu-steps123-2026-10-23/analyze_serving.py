"""Compare full semantic responses and independently retain all latency classes."""
import json
from pathlib import Path
from statistics import median
BASE=Path('/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023')
trials={arm:[json.loads((BASE/f'serving-{arm}-{i}.json').read_text()) for i in range(3)] for arm in ('before','after')}
for arm,rows in trials.items():
    for trial in rows:
        assert trial['status']=='PASS' and trial['direct_startup_seconds']<5 and trial['pool_startup_seconds']<5
        assert trial['cache_size']<=trial['cache_limit']==33554432 and trial['result_size']<=trial['result_limit']==33554432
oracle=trials['before'][0]
for arm,rows in trials.items():
    for trial in rows:
        for path in ('direct','http'):
            for x,y in zip(oracle[path],trial[path]):
                assert x['name']==y['name']
                for mode in ('cold','warm'):
                    assert x[mode]['stable']==y[mode]['stable']
                    assert x[mode]['cursor_proofs']==y[mode]['cursor_proofs']
                    assert not y[mode]['cache_hit'] and y[mode]['first_seconds']<10
        assert len(trial['products'])==len(oracle['products'])==72
        for x,y in zip(oracle['products'],trial['products']):
            assert x['product_id']==y['product_id'] and x['view']==y['view']
            assert x['stable']==y['stable'] and x['cursor_proofs']==y['cursor_proofs']
measurements=[]
for path in ('direct','http'):
    for index,case in enumerate(oracle[path]):
        record=dict(path=path,case=case['name'])
        for mode in ('cold','warm'):
            for arm in trials:
                record[arm+'_'+mode]=median(t[path][index][mode]['first_seconds'] for t in trials[arm])
            record[mode+'_reduction_percent']=100*(1-record['after_'+mode]/record['before_'+mode])
        for arm in trials:record[arm+'_hit']=median(t[path][index]['cache_hit_seconds'] for t in trials[arm])
        if case['name'] in ('broad-recommended','biome-or'):assert record['warm_reduction_percent']>=30
        else:assert record['after_warm']<=record['before_warm']*1.1
        measurements.append(record)
result=dict(status='PASS',complete_pairs=3,all_ordered_outputs_cursors_and_72_product_views_exact=True,
    cold_definition='First use of this query shape in sequential trial; prior query shapes may have populated shared projections. Only origin is fresh-process projection-cold. Result cache explicitly empty for all cold/warm samples.',
    startup_direct={arm:[t['direct_startup_seconds'] for t in rows] for arm,rows in trials.items()},
    startup_two_worker={arm:[t['pool_startup_seconds'] for t in rows] for arm,rows in trials.items()},
    measurements=measurements)
Path('reviews/cpu-steps123-2026-10-23/SERVING_RESULTS.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result,indent=2))
