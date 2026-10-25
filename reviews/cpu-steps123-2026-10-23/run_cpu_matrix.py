"""Counterbalanced full-production reference/candidate pairs, fixed exact work."""
import json
import os
import statistics
import sys
from experiment import BASE, run, write


def main():
    cases = [('sparse', '5057215709995716245'), ('dense', '4907165118633936246')]
    script = 'reviews/cpu-steps123-2026-10-23/production_benchmark.py'
    keys = ('observation_id', 'bundle_sha256', 'summary_rows', 'memberships', 'biome_points', 'larger_sizes')
    rows = []
    for trial in range(3):
        for arm in (('after', 'before') if trial % 2 == 0 else ('before', 'after')):
            for name, seed in cases if trial % 2 == 0 else reversed(cases):
                label = f'cpu-{name}-{trial}-{arm}'
                path = BASE/(label+'.json')
                if not path.exists():
                    env = dict(os.environ, CPU_SOURCE=str(BASE/('candidate' if arm=='after' else 'reference')))
                    command = [sys.executable, script, 'world', '--label', label,
                               '--seed', seed, '--trace', 'replay']
                    if arm == 'after': command.append('--candidate')
                    receipt = run('step2', label, command, env=env)
                    print(json.dumps(receipt), flush=True)
                value = json.loads(path.read_text())
                expected = json.loads((BASE/('record-'+name+'.json')).read_text())
                for key in keys: assert value[key] == expected[key], (label, key)
                rows.append(dict(trial=trial, arm=arm, case=name, **value))
                write(BASE/'CPU_MATRIX.json', dict(status='RUNNING', rows=rows, all_bound_outputs_exact=True))
    medians = {name: {arm: statistics.median(x['seconds'] for x in rows
                    if x['case']==name and x['arm']==arm) for arm in ('before','after')}
               for name, _ in cases}
    report = dict(status='PASS', rows=rows, all_bound_outputs_exact=True, medians=medians,
        speedups={name: v['before']/v['after'] for name,v in medians.items()},
        scope='Three counterbalanced complete finite-work production pairs per known world; actual native execution/durable publication; changed policy verified explicitly')
    write(BASE/'CPU_MATRIX.json', report)
    print(json.dumps(dict(medians=medians, speedups=report['speedups'])), flush=True)


if __name__ == '__main__': main()
