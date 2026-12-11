#!/usr/bin/env python3
"""Compare observed 1.26.52.3 and 1.26.70.3 paired-check reports, seed by seed.

Uses the latest observed report per (version, seed). Writes
fixtures/bedrock-26.70/paired-check/comparison.json and prints a summary.
A query counts as identical only when both versions answered it; anything
unanswered stays 'unknown', never 'identical'.
"""
import json
import re
from pathlib import Path

from paired_worlds import CASES, ROOT, RUNTIME, load_ledger

OUT = ROOT / 'fixtures/bedrock-26.70/paired-check/comparison.json'
OLD, NEW = '1.26.52.3', '1.26.70.3'


def normalize(text):
    # Keep the structure answer itself; drop log decoration only.
    return re.sub(r'\s+', ' ', text).strip()


def latest_reports():
    found = {}
    for a in load_ledger()['attempts']:
        if a['status'] == 'observed':
            found[(a['version'], a['seed'])] = json.loads(Path(a['report']).read_text())
    return found


def main():
    cases = json.loads(CASES.read_bytes())
    reports = latest_reports()
    seeds, totals = [], dict(locate_identical=0, locate_different=0, point_identical=0, point_different=0, unknown_seeds=0)
    for case in cases['seeds']:
        seed = case['seed']
        old, new = reports.get((OLD, seed)), reports.get((NEW, seed))
        if old is None or new is None:
            totals['unknown_seeds'] += 1
            seeds.append(dict(seed=seed, role=case['role'], status='unknown',
                              missing=[v for v, r in ((OLD, old), (NEW, new)) if r is None]))
            continue
        locate_diffs = []
        for a, b in zip(old['locates'], new['locates']):
            same = normalize(a['output']) == normalize(b['output'])
            totals['locate_identical' if same else 'locate_different'] += 1
            if not same:
                locate_diffs.append(dict(dimension=a['dimension'], structure=a['structure'], origin=a['origin'],
                                         old=a['output'], new=b['output']))
        point_diffs = []
        for a, b in zip(old['points'], new['points']):
            same = 'error' not in a and 'error' not in b and a['biome'] == b['biome'] and a['block'] == b['block']
            totals['point_identical' if same else 'point_different'] += 1
            if not same:
                point_diffs.append(dict(old=a, new=b))
        seeds.append(dict(seed=seed, role=case['role'], status='identical' if not locate_diffs and not point_diffs else 'different',
                          locates=len(old['locates']), points=len(old['points']),
                          locate_differences=locate_diffs, point_differences=point_diffs))
    result = dict(old=OLD, new=NEW, cases_sha256=next(iter(reports.values()))['cases_sha256'] if reports else None,
                  totals=totals, seeds=seeds)
    OUT.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(totals))
    for s in seeds:
        print(s['seed'], s['status'], len(s.get('locate_differences', [])), len(s.get('point_differences', [])))


if __name__ == '__main__':
    main()
