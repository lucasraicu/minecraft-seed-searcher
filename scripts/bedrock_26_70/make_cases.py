#!/usr/bin/env python3
"""Write the frozen paired-check case file for Bedrock 1.26.52.3 vs 1.26.70.3.

Every seed, locate origin and biome point is fixed here, before any world runs.
The same file is used unchanged for both server versions. Held-out seeds come
from SHA-256 of fixed labels so anyone can reproduce them.
"""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'fixtures/bedrock-26.70/paired-check/cases.json'


def holdout(i):
    digest = hashlib.sha256(f'bedrock-26.70-paired-holdout-{i}'.encode()).digest()
    return str(int.from_bytes(digest[:8], 'big', signed=True))


SEEDS = [
    dict(seed='-3509659830737203357', role='prior BDS 1.26.52.3 audit seed'),
    dict(seed='-9103892851552028103', role='prior BDS 1.26.52.3 audit seed'),
    dict(seed='12345', role='largest saved 26.52 reference set'),
    *[dict(seed=holdout(i), role=f'held-out sha256 label bedrock-26.70-paired-holdout-{i}') for i in (1, 2, 3)],
]

# Every structure type the personal dynamic-envelope-2048-v3 policy scores or
# requires, as Bedrock /locate identifiers ("temple" covers desert pyramids and
# jungle temples on Bedrock).
OVERWORLD_STRUCTURES = ['village', 'mansion', 'monument', 'stronghold', 'temple',
                        'ancient_city', 'trial_chambers', 'ruined_portal', 'shipwreck',
                        'mineshaft', 'pillager_outpost', 'buried_treasure']
NETHER_STRUCTURES = ['fortress', 'bastion_remnant']
OVERWORLD_ORIGINS = [(0, 0), (-1500, 1500)]
NETHER_ORIGINS = [(0, 0), (-400, 400)]

# Biome/block reads: surface plus the four cave planes the search samples.
OVERWORLD_COLUMNS = [(8, 8), (600, 600), (-600, 600), (600, -600), (-600, -600),
                     (1000, 8), (8, -1000), (-1000, 8)]
OVERWORLD_YS = [63, 0, -16, -32, -48]
NETHER_COLUMNS = [(8, 8), (200, -200)]
NETHER_YS = [32, 64, 100]


def cases():
    locates = [dict(dimension='overworld', structure=s, origin=list(o))
               for o in OVERWORLD_ORIGINS for s in OVERWORLD_STRUCTURES]
    locates += [dict(dimension='nether', structure=s, origin=list(o))
                for o in NETHER_ORIGINS for s in NETHER_STRUCTURES]
    points = [['overworld', x, y, z] for x, z in OVERWORLD_COLUMNS for y in OVERWORLD_YS]
    points += [['nether', x, y, z] for x, z in NETHER_COLUMNS for y in NETHER_YS]
    return dict(
        purpose='Paired game-vs-game check: identical frozen queries on BDS 1.26.52.3 and 1.26.70.3',
        world_settings=dict(level_type='DEFAULT', experiments='none', generator='normal infinite'),
        seeds=SEEDS, locates=locates, points=points)


def main():
    data = json.dumps(cases(), indent=2) + '\n'
    if OUT.exists():
        if OUT.read_text() != data:
            sys.exit(f'{OUT} already exists with different content; frozen cases are never rewritten')
        print('unchanged', hashlib.sha256(data.encode()).hexdigest())
        return
    OUT.write_text(data)
    print('written', hashlib.sha256(data.encode()).hexdigest())


if __name__ == '__main__':
    main()
