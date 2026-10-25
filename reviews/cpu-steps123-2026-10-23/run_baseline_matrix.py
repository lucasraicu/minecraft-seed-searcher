"""Three complete A/A pairs per frozen world, charged to the persistent ledger."""
import json
import statistics
import sys
from experiment import BASE, run, write


def main():
    seeds = [('sparse', '5057215709995716245'), ('dense', '4907165118633936246')]
    script = 'reviews/cpu-steps123-2026-10-23/production_benchmark.py'
    keys = ('snapshot_id', 'observation_id', 'bundle_sha256', 'summary_rows',
            'memberships', 'biome_points', 'larger_sizes')
    results = []
    for trial in range(3):
        for arm in (('a', 'b') if trial % 2 == 0 else ('b', 'a')):
            for name, seed in seeds if trial % 2 == 0 else reversed(seeds):
                label = f'baseline-{name}-{trial}-{arm}'
                target = BASE/(label+'.json')
                if not target.exists():
                    ledger = json.loads((BASE/'step1-budget.json').read_text())
                    observed = [x['seconds'] for x in ledger['attempts']
                                if x['status']=='PASS' and x['label'].startswith('baseline-')]
                    pending = 12-len(results)
                    if observed and statistics.median(observed)*pending > ledger['cap_seconds']-ledger['consumed_seconds']:
                        raise RuntimeError('Full remaining matrix no longer fits allocation; no reduced-matrix claim')
                    receipt = run('step1', label, [sys.executable, script, 'world',
                        '--label', label, '--seed', seed, '--trace', 'replay'])
                    print(json.dumps(receipt), flush=True)
                value = json.loads(target.read_text())
                expected = json.loads((BASE/('record-'+name+'.json')).read_text())
                for key in keys:
                    assert value[key] == expected[key], (label, key, 'fixed-work parity')
                results.append(dict(trial=trial, arm=arm, case=name, **value))
                write(BASE/'BASELINE_MATRIX.json', dict(status='RUNNING', rows=results,
                    all_output_fields_exact=True, reference='SOURCE_CHECKPOINT.json'))
    write(BASE/'BASELINE_MATRIX.json', dict(status='PASS', rows=results,
        all_output_fields_exact=True, reference='SOURCE_CHECKPOINT.json',
        medians={name: statistics.median(x['seconds'] for x in results if x['case']==name)
                 for name, _ in seeds},
        scope='Full configured production pipeline, finite recorded clocks/work, actual native computations and durable publication; instrumentation included; no throughput extrapolation'))
    print('Complete baseline: 12/12 exact full-record repetitions', flush=True)


if __name__ == '__main__': main()
