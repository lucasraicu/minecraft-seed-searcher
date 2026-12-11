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


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--cases', type=Path, default=CASES)
    cases_path = ap.parse_args().cases.resolve()
    out = cases_path.with_name('results.json')
    raw = cases_path.read_bytes()
    cases, digest = json.loads(raw), hashlib.sha256(raw).hexdigest()
    limit = cases['method']['match_distance']
    names = aliases()
    reports, controls = {}, {}
    for a in load_ledger()['attempts']:
        if a['status'] == 'observed' and a['version'] in ('1.26.70.3', '1.26.52.3'):
            r = json.loads(Path(a['report']).read_text())
            if r['cases_sha256'] == digest:
                (reports if a['version'] == '1.26.70.3' else controls)[r['seed']] = r
    sites, points = [], []
    for case in cases['seeds']:
        r = reports.get(case['seed'])
        if r is None:
            continue
        if len(r['locates']) != len(case['locates']):
            raise SystemExit(f"{case['seed']}: report has {len(r['locates'])} locates, case {len(case['locates'])}")
        for q, got in zip(case['locates'], r['locates']):
            if (got['structure'], got['origin']) != (q['structure'], q['origin']):
                raise SystemExit('report order differs from the frozen case')
            m = ANSWER.search(got['output'])
            answer = [int(m[1]), int(m[2])] if m else None
            dist = max(abs(answer[0] - q['origin'][0]), abs(answer[1] - q['origin'][1])) if answer else None
            found = dist is not None and dist <= limit[q['type']]
            row = dict(seed=case['seed'], **{k: q[k] for k in ('type', 'role', 'origin', 'predicted_2652', 'predicted_2670')},
                       answer=answer, distance=dist, found=found,
                       right_2652=(q['predicted_2652'] == 'viable') == found,
                       right_2670=(q['predicted_2670'] == 'viable') == found)
            # Bedrock 'temple' covers desert pyramids, jungle temples, swamp huts and igloos, which
            # share start positions; a temple answer at a start predicted non-viable for this kind
            # can be another kind there, so it is reported but not scored.
            if q['type'] in TEMPLES and found and 'viable' not in (q['predicted_2652'], q['predicted_2670']):
                row['excluded'] = 'temple answer at a shared temple start (another temple kind may stand here)'
            control = controls.get(case['seed'])
            if control is not None:
                c = control['locates'][len([x for x in sites if x['seed'] == case['seed']])]
                cm = ANSWER.search(c['output'])
                cd = max(abs(int(cm[1]) - q['origin'][0]), abs(int(cm[2]) - q['origin'][1])) if cm else None
                row['found_in_1_26_52_3'] = cd is not None and cd <= limit[q['type']]
            sites.append(row)
        for kind, p, a52, a70, got in zip(case['point_kinds'], case['points'], case['points_predicted_2652'],
                                          case['points_predicted_2670'], r['points']):
            if [got['dimension'], got['x'], got['y'], got['z']] != p:
                raise SystemExit('point order differs from the frozen case')
            game = got.get('biome', 'error').removeprefix('minecraft:')
            game = names.get(game, game)
            points.append(dict(seed=case['seed'], kind=kind, point=p, game=game, predicted_2652=a52, predicted_2670=a70,
                               right_2652=a52 == game, right_2670=a70 == game))
    table = defaultdict(Counter)
    for s in sites:
        if 'excluded' in s:
            continue
        key = f"{s['type']} | {s['role']}"
        table[key]['sites'] += 1
        table[key]['found'] += s['found']
        table[key]['right_2652'] += s['right_2652']
        table[key]['right_2670'] += s['right_2670']
    ptable = defaultdict(Counter)
    for p in points:
        ptable[p['kind']]['points'] += 1
        ptable[p['kind']]['right_2652'] += p['right_2652']
        ptable[p['kind']]['right_2670'] += p['right_2670']
    result = dict(cases_sha256=digest, worlds=sorted(reports), sites=sites, points=points,
                  summary={k: dict(v) for k, v in sorted(table.items())},
                  points_summary={k: dict(v) for k, v in sorted(ptable.items())},
                  paired_controls=sorted(controls),
                  excluded=[s for s in sites if 'excluded' in s],
                  wrong_2670=[s for s in sites if not s['right_2670'] and 'excluded' not in s],
                  wrong_points_2670=[p for p in points if not p['right_2670']])
    paired = defaultdict(Counter)
    for s in sites:
        if 'found_in_1_26_52_3' in s and 'excluded' not in s:
            paired[f"{s['type']} | {s['role']}"][f"52 {'found' if s['found_in_1_26_52_3'] else 'missing'}, "
                                                 f"70 {'found' if s['found'] else 'missing'}"] += 1
    result['paired_summary'] = {k: dict(v) for k, v in sorted(paired.items())}
    out.write_text(json.dumps(result, indent=1) + '\n')
    print(f'worlds scored: {len(reports)} of {len(cases["seeds"])}')
    print(f"{'type | role':62s} sites found right52 right70")
    for k, v in result['summary'].items():
        print(f"{k:62s} {v['sites']:5d} {v['found']:5d} {v['right_2652']:7d} {v['right_2670']:7d}")
    for k, v in result['points_summary'].items():
        print(f"points {k:8s} {v['points']:4d}  right52 {v['right_2652']:4d}  right70 {v['right_2670']:4d}")
    print('26.70 wrong sites:', len(result['wrong_2670']), ' wrong points:', len(result['wrong_points_2670']))
    for k, v in result['paired_summary'].items():
        print(f'paired {k:55s}', dict(sorted(v.items())))


if __name__ == '__main__':
    main()
