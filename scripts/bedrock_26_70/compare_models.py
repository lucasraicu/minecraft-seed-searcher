#!/usr/bin/env python3
"""Offline check of predictor models against the paired game observations.

MC_26_50 is compared with BDS 1.26.52.3 worlds; MC_26_60 with BDS 1.26.70.3 worlds.
Biomes: every frozen point. Structures: every monument/shipwreck position any game
reported, checked for raw placement plus viability under each model.
Usage: compare_models.py <probe_MC_26_50> <probe_MC_26_60>
"""
import ast
import json
import re
import subprocess
import sys
from pathlib import Path

from paired_worlds import ROOT
from compare import latest_reports
from score_verification import locate_result

TYPES = {'monument': 8, 'shipwreck': 7}
OUT = ROOT / 'fixtures/bedrock-26.70/paired-check/model-comparison.json'


def aliases():
    tree = ast.parse((ROOT / 'src/seed_search/realm/biomes.py').read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], 'id', None) == 'ALIASES':
            return ast.literal_eval(node.value)
    raise SystemExit('ALIASES not found')


def run_probe(binary, lines):
    out = subprocess.run([binary], input='\n'.join(lines) + '\n', capture_output=True, text=True, check=True).stdout
    replies = out.splitlines()
    if len(replies) != len(lines):
        raise ValueError('Model probe reply length differs from request')
    return replies


def main():
    probes = {'1.26.52.3': sys.argv[1], '1.26.70.3': sys.argv[2]}
    names = aliases()
    names.setdefault('hell', 'nether_wastes')  # Bedrock ids that differ from model names
    names.setdefault('soulsand_valley', 'soul_sand_valley')
    reports = latest_reports()
    seeds = sorted({s for _, s in reports})
    result = dict(biomes={}, structures=[])
    # Biomes
    for version, probe in probes.items():
        unknown = 0
        lines, expected = [], []
        for seed in seeds:
            for p in reports[(version, seed)]['points']:
                if 'error' in p or not p.get('biome'):
                    unknown += 1
                    continue
                dim = 0 if p['dimension'] == 'overworld' else -1
                lines.append(f"B {seed} {dim} {p['x']} {p['y']} {p['z']}")
                game = p['biome'].removeprefix('minecraft:')
                expected.append((seed, p, names.get(game, game)))
        got = run_probe(probe, lines)
        mismatches = [dict(seed=s, dimension=p['dimension'], xyz=[p['x'], p['y'], p['z']], game=g, model=m)
                      for (s, p, g), m in zip(expected, got) if g != m]
        result['biomes'][version] = dict(points=len(expected), matches=len(expected) - len(mismatches),
                                         mismatches=mismatches)
        if unknown:
            result['biomes'][version]['unknown'] = unknown
    # Structures: every monument/shipwreck position reported by either game version
    for seed in seeds:
        for structure, type_id in TYPES.items():
            reported = {}
            unknown = set()
            for version in probes:
                for q in reports[(version, seed)]['locates']:
                    if q['structure'] == structure:
                        if locate_result(q, q['origin'], 0)[2] is None:
                            unknown.add(version)
                            continue
                        m = re.search(r'at block (-?\d+), \(y\?\), (-?\d+)', q['output'])
                        if m:
                            reported.setdefault((int(m[1]), int(m[2])), set()).add(version)
            for (x, z), versions in sorted(reported.items()):
                row = dict(seed=seed, structure=structure, position=[x, z], reported_by=sorted(versions))
                if unknown:
                    row['unknown_in'] = sorted(unknown)
                for version, probe in probes.items():
                    # Starts within one chunk of the reported block, with viability.
                    out = run_probe(probe, [f'P {seed} {type_id} {x - 16} {z - 16} {x + 16} {z + 16}'])[0]
                    starts = [tuple(map(int, t.split(','))) for t in out.split(';') if t]
                    row['model_for_' + version] = dict(starts=starts, viable=any(v for _, _, v in starts))
                result['structures'].append(row)
    OUT.write_text(json.dumps(result, indent=2) + '\n')
    for version, b in result['biomes'].items():
        print(f"biomes {version}: {b['matches']}/{b['points']} match")
        for m in b['mismatches']:
            print('   ', m)
    print('structures (game reported by -> model viable for 26.52 / 26.70):')
    for r in result['structures']:
        print('   ', r['seed'], r['structure'], r['position'], r['reported_by'],
              r['model_for_1.26.52.3']['viable'], r['model_for_1.26.70.3']['viable'],
              r['model_for_1.26.70.3']['starts'])


if __name__ == '__main__':
    main()
