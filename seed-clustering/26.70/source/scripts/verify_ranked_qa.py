"""Verify bounded Linux qualification ledgers against frozen cases and current binaries.

Use after running the six archive suites in a separate, private qualification
root. This is a read-only audit. It never retries an interrupted suite.
"""
import argparse
import json
from pathlib import Path

from seed_search.clustering import guard, policy, release, runs


def audit(root, prefix):
    require = release.require
    manifest = release.check_files()
    stock, upper = release.engines(6)
    build = dict(manifest=manifest, stock=policy.digest(stock.identity),
                 upper=policy.digest(upper.identity),
                 predictor=release.sha(Path(guard.evaluator_profile()['path'])))
    verified = {}
    for suite, caps in release.CAPS.items():
        path, info = runs.open_run(prefix + '-' + suite, 'comparison', root=root)
        require(info['fixture'] and info['suite'] == suite, 'Non-fixture or wrong suite')
        result = json.loads((path / 'finished.json').read_bytes())
        require(result['suite'] == suite and result['build'] == build, 'Identity drift')
        ledger = path / 'ledger.jsonl'
        calls = polish = count = 0
        seeds = set()
        with ledger.open() as stream:
            for i, case in enumerate(release.cases(suite)):
                e, p = release.costs(suite, case)
                require(json.loads(next(stream)) == dict(start=i, evaluations=e, polish=p),
                        f'Invalid {suite} start {i}')
                require(json.loads(next(stream)) == dict(finished=i), f'Invalid {suite} end {i}')
                if suite == 'history':
                    records = [case['record']] if case['kind'] == 'a' else case['records'].values()
                    seeds.update(str(r['seed']) for r in records)
                count += 1
                calls += e
                polish += p
            require(next(stream, None) is None, 'Unexpected additional work')
        require((count, calls, polish) == caps ==
                (result['cases'], result['evaluations'], result['polish']), 'Cap drift')
        require(suite != 'history' or len(seeds) == 1037, 'History positive count drift')
        verified[suite] = dict(cases=count, evaluations=calls, polish=polish,
                               elapsed=result['elapsed'], ledger=release.sha(ledger))
    require(sum(r['evaluations'] for r in verified.values()) == 13939790, 'Total drift')
    require(sum(r['polish'] for r in verified.values()) == 100, 'Polish drift')
    return dict(build=build, suites=verified)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('prefix')
    print(json.dumps(audit(runs.check_root(runs.RUNS_ROOT), parser.parse_args().prefix),
                     sort_keys=True, indent=2))
