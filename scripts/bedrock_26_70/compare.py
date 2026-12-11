#!/usr/bin/env python3
"""Compare observed 1.26.52.3 and 1.26.70.3 paired-check reports, seed by seed.

Uses the latest observed report per (version, seed). Writes
fixtures/bedrock-26.70/paired-check/comparison.json and prints a summary.
A query counts as identical only when both versions answered it; anything
unanswered stays 'unknown', never 'identical'.
"""
import hashlib
import json
from score_verification import aligned_locates, selected_reports, validate_points, locate_result
import re
from pathlib import Path

from paired_worlds import CASES, ROOT

OUT = ROOT / 'fixtures/bedrock-26.70/paired-check/comparison.json'
OLD, NEW = '1.26.52.3', '1.26.70.3'


def normalize(text):
    # Keep the structure answer itself; drop log decoration only.
    return re.sub(r'\s+', ' ', text).strip()


def latest_reports():
    raw = CASES.read_bytes()
    cases = json.loads(raw)
    found = selected_reports(hashlib.sha256(raw).hexdigest())
    expected = {(version, c['seed']) for version in (OLD, NEW) for c in cases['seeds']}
    if found.keys() != expected:
        raise ValueError('Missing or unexpected paired reports')
    for c in cases['seeds']:
        for version in (OLD, NEW):
            r = found[version, c['seed']]
            r['locates'] = list(aligned_locates(c.get('locates', cases['locates']), r['locates']))
            validate_points(c.get('points', cases['points']), r['points'])
    return found


def main():
    cases = json.loads(CASES.read_bytes())
    reports = latest_reports()
    seeds, totals = [], dict(locate_identical=0, locate_different=0, point_identical=0, point_different=0, unknown_seeds=0)
    for case in cases['seeds']:
        seed = case['seed']
        old, new = reports[OLD, seed], reports[NEW, seed]
        unknown = False
        locate_diffs = []
        for a, b in zip(old['locates'], new['locates']):
            if any(locate_result(row, row['origin'], 0)[2] is None for row in (a,b)):
                totals['locate_unknown'] = totals.get('locate_unknown', 0) + 1
                unknown = True
                continue
            same = normalize(a['output']) == normalize(b['output'])
            totals['locate_identical' if same else 'locate_different'] += 1
            if not same:
                locate_diffs.append(dict(dimension=a['dimension'], structure=a['structure'], origin=a['origin'],
                                         old=a['output'], new=b['output']))
        point_diffs = []
        for a, b in zip(old['points'], new['points']):
            if any('error' in row or not row.get('biome') or not row.get('block') for row in (a,b)):
                totals['point_unknown'] = totals.get('point_unknown', 0) + 1
                unknown = True
                continue
            same = a['biome'] == b['biome'] and a['block'] == b['block']
            totals['point_identical' if same else 'point_different'] += 1
            if not same:
                point_diffs.append(dict(old=a, new=b))
        totals['unknown_seeds'] += int(unknown)
        seeds.append(dict(seed=seed, role=case['role'], status='different' if locate_diffs or point_diffs else 'unknown' if unknown else 'identical',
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
