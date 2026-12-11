#!/usr/bin/env python3
"""Score a frozen 26.70 case file against BDS 1.26.70.3 world reports.

Reads fixtures/bedrock-26.70/verification/cases.json (or --cases, e.g. the shipwreck
holdout) and every observed 1.26.70.3 report
in the budget ledger made from that exact file (matched by SHA-256). A locate from an
exact predicted site "finds" the site when the answer lies within the frozen
match_distance (Chebyshev, blocks). Each predictor is then right or wrong per site:
predicted 'viable' should be found, anything else should not. Points compare the
game's biome id with each predictor's biome name.
Writes results.json next to the case file.
"""
import argparse
import ast
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

from paired_worlds import ROOT, load_ledger

CASES = ROOT / 'fixtures/bedrock-26.70/verification/cases.json'
ANSWER = re.compile(r'is at block (-?\d+), \(y\?\), (-?\d+)')
TEMPLES = {'desert_pyramid', 'jungle_temple'}


def aliases():
    tree = ast.parse((ROOT / 'src/seed_search/realm/biomes.py').read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], 'id', None) == 'ALIASES':
            names = ast.literal_eval(node.value)
            names.setdefault('hell', 'nether_wastes')
            names.setdefault('soulsand_valley', 'soul_sand_valley')
            return names
    raise SystemExit('ALIASES not found')


def selected_reports(digest):
    reports = {}
    for attempt in load_ledger()['attempts']:
        if attempt['status'] != 'observed':
            continue
        report = json.loads(Path(attempt['report']).read_text())
        if report['cases_sha256'] != digest:
            continue
        key = (attempt['version'], attempt['seed'])
        if key in reports or key != (report['version'], report['seed']) or report['status'] != 'observed':
            raise ValueError(f'Duplicate or inconsistent report {key}')
        reports[key] = report
    return reports


def aligned_locates(queries, rows):
    # Keep the occurrence within each (dimension, structure, origin) group.
    def keyed(items):
        counts = Counter()
        result = {}
        for row in items:
            base = (row['dimension'], row['structure'], tuple(row['origin']))
            key = (*base, counts[base])
            result[key] = row
            counts[base] += 1
        return result
    expected, received = keyed(queries), keyed(rows)
    if expected.keys() != received.keys():
        raise ValueError('Locate requests differ from frozen batch')
    for key, query in expected.items():
        row = received[key]
        if any(row.get(k) != v for k, v in query.items()):
            raise ValueError(f'Locate metadata differs at {key}')
        yield row


def validate_points(expected, rows):
    coords = [[r[k] for k in ('dimension', 'x', 'y', 'z')] for r in rows]
    if coords != expected:
        raise ValueError('Point dimensions, coordinates or length differ from frozen batch')


def locate_result(row, origin, tolerance):
    output = row.get('output') or ''
    match = ANSWER.search(output)
    if 'error' not in row and match:
        answer = [int(match[1]), int(match[2])]
        distance = max(abs(a-b) for a,b in zip(answer, origin, strict=True))
        return answer, distance, distance <= tolerance
    negative = 'error' not in row and output.startswith(('Could not find', 'No valid structure'))
    return None, None, False if negative else None


def right_prediction(prediction, found):
    if found is None or prediction in (None, 'unknown', 'error'):
        return None
    return (prediction == 'viable') == found


def label(value):
    return 'unknown' if value is None else 'found' if value else 'missing'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--cases', type=Path, default=CASES)
    cases_path = ap.parse_args().cases.resolve()
    out = cases_path.with_name('results.json')
    raw = cases_path.read_bytes()
    cases, digest = json.loads(raw), hashlib.sha256(raw).hexdigest()
    limit = cases['method']['match_distance']
    names = aliases()
    batch = selected_reports(digest)
    reports = {seed:r for (v,seed),r in batch.items() if v == '1.26.70.3'}
    controls = {seed:r for (v,seed),r in batch.items() if v == '1.26.52.3'}
    expected = {c['seed'] for c in cases['seeds']}
    control_seeds = {'-427042152067281488', '-1835926627166167224'} if digest == hashlib.sha256(CASES.read_bytes()).hexdigest() else set()
    if set(reports) != expected or set(controls) != control_seeds or len(expected) != len(cases['seeds']):
        raise ValueError('Missing or unexpected report in frozen verification batch')
    sites, points = [], []
    for case in cases['seeds']:
        r = reports[case['seed']]
        control = controls.get(case['seed'])
        old = list(aligned_locates(case['locates'], control['locates'])) if control else None
        if control:
            validate_points(case['points'], control['points'])
        for i, (q, got) in enumerate(zip(case['locates'], aligned_locates(case['locates'], r['locates']), strict=True)):
            answer, dist, found = locate_result(got, q['origin'], limit[q['type']])
            row = dict(seed=case['seed'], **{k: q[k] for k in ('type', 'role', 'origin', 'predicted_2652', 'predicted_2670')},
                       answer=answer, distance=dist, found=found,
                       right_2652=right_prediction(q['predicted_2652'], found),
                       right_2670=right_prediction(q['predicted_2670'], found))
            # Bedrock 'temple' covers desert pyramids, jungle temples, swamp huts and igloos, which
            # share start positions; a temple answer at a start predicted non-viable for this kind
            # can be another kind there, so it is reported but not scored.
            if q['type'] in TEMPLES and found and 'viable' not in (q['predicted_2652'], q['predicted_2670']):
                row['excluded'] = 'temple answer at a shared temple start (another temple kind may stand here)'
            if old is not None:
                row['found_in_1_26_52_3'] = locate_result(old[i], q['origin'], limit[q['type']])[2]
            sites.append(row)
        validate_points(case['points'], r['points'])
        for kind, p, a52, a70, got in zip(case['point_kinds'], case['points'], case['points_predicted_2652'],
                                          case['points_predicted_2670'], r['points'], strict=True):
            if [got['dimension'], got['x'], got['y'], got['z']] != p:
                raise SystemExit('point order differs from the frozen case')
            game = None if 'error' in got or not got.get('biome') else got['biome'].removeprefix('minecraft:')
            game = names.get(game, game)
            points.append(dict(seed=case['seed'], kind=kind, point=p, game=game, predicted_2652=a52, predicted_2670=a70,
                               right_2652=None if game is None else a52 == game, right_2670=None if game is None else a70 == game))
    table = defaultdict(Counter)
    for s in sites:
        if 'excluded' in s:
            continue
        key = f"{s['type']} | {s['role']}"
        if s['found'] is None:
            table[key]['unknown'] += 1
            continue
        table[key]['sites'] += 1
        table[key]['found'] += s['found']
        table[key]['right_2652'] += s['right_2652'] is True
        table[key]['right_2670'] += s['right_2670'] is True
        for version in ('2652', '2670'):
            if s[f'right_{version}'] is None:
                table[key][f'unknown_{version}'] += 1
    ptable = defaultdict(Counter)
    for p in points:
        if p['game'] is None:
            ptable[p['kind']]['unknown'] += 1
            continue
        ptable[p['kind']]['points'] += 1
        ptable[p['kind']]['right_2652'] += p['right_2652']
        ptable[p['kind']]['right_2670'] += p['right_2670']
    result = dict(cases_sha256=digest, worlds=sorted(reports), sites=sites, points=points,
                  summary={k: dict(v) for k, v in sorted(table.items())},
                  points_summary={k: dict(v) for k, v in sorted(ptable.items())},
                  paired_controls=sorted(controls),
                  excluded=[s for s in sites if 'excluded' in s],
                  wrong_2670=[s for s in sites if s['right_2670'] is False and 'excluded' not in s],
                  wrong_points_2670=[p for p in points if p['right_2670'] is False])
    paired = defaultdict(Counter)
    for s in sites:
        if 'found_in_1_26_52_3' in s and 'excluded' not in s:
            paired[f"{s['type']} | {s['role']}"][f"52 {label(s['found_in_1_26_52_3'])}, "
                                                 f"70 {label(s['found'])}"] += 1
    result['paired_summary'] = {k: dict(v) for k, v in sorted(paired.items())}
    out.write_text(json.dumps(result, indent=1) + '\n')
    print(f'worlds scored: {len(reports)} of {len(cases["seeds"])}')
    print(f"{'type | role':62s} sites found right52 right70")
    for k, v in result['summary'].items():
        print(f"{k:62s} {v.get('sites',0):5d} {v.get('found',0):5d} {v.get('right_2652',0):7d} {v.get('right_2670',0):7d}")
    for k, v in result['points_summary'].items():
        print(f"points {k:8s} {v.get('points',0):4d}  right52 {v.get('right_2652',0):4d}  right70 {v.get('right_2670',0):4d}")
    print('26.70 wrong sites:', len(result['wrong_2670']), ' wrong points:', len(result['wrong_points_2670']))
    for k, v in result['paired_summary'].items():
        print(f'paired {k:55s}', dict(sorted(v.items())))


if __name__ == '__main__':
    main()
