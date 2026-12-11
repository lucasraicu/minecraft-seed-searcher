#!/usr/bin/env python3
"""Freeze the Ice Caves calibration batch (monuments and shipwrecks), before any world runs.

For SHA-labeled seeds, list every monument/shipwreck start valid under the 26.52 rules
inside ±2000 and classify the Ice Caves around it with the planned 26.70 biome table.
Keep the 6 seeds with the most Ice-affected sites. Each kept site is queried in the game
with /locate from the site itself: the game answers that site only if it exists.
Usage: make_calibration.py <probe_MC_26_50> <ice_probe>
"""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'fixtures/bedrock-26.70/calibration/cases.json'
TYPES = {'monument': 8, 'shipwreck': 7}
RADIUS, MAX_LOCATES, CONTROLS = 24, 60, 6


def seed_for(i):
    return str(int.from_bytes(hashlib.sha256(f'bedrock-26.70-calibration-{i}'.encode()).digest()[:8], 'big', signed=True))


def run(binary, lines):
    return subprocess.run([binary], input='\n'.join(lines) + '\n', capture_output=True, text=True, check=True).stdout.splitlines()


def main():
    probe50, ice = sys.argv[1], sys.argv[2]
    seeds = [seed_for(i) for i in range(150)]
    placement = run(probe50, [f'P {s} {t} -2000 -2000 2000 2000' for s in seeds for t in TYPES.values()])
    sites = []
    for k, line in enumerate(placement):
        seed, name = seeds[k // len(TYPES)], list(TYPES)[k % len(TYPES)]
        for item in filter(None, line.split(';')):
            x, z, viable = map(int, item.split(','))
            if viable:
                sites.append(dict(seed=seed, structure=name, position=[x, z]))
    profiles = run(ice, [f"I {s['seed']} {s['position'][0]} {s['position'][1]} {RADIUS}" for s in sites])
    for s, p in zip(sites, profiles):
        miny, maxy, dist, cmin, cmax = p.split()
        s['ice'] = None if miny == 'none' else dict(min_y=int(miny), max_y=int(maxy), horizontal=int(dist),
                                                   center=None if cmin == 'none' else [int(cmin), int(cmax)])
    by_seed = {}
    for s in sites:
        by_seed.setdefault(s['seed'], []).append(s)
    ranked = sorted(by_seed, key=lambda seed: -sum(1 for s in by_seed[seed] if s['ice']))
    cases = []
    for seed in ranked[:6]:
        affected = [s for s in by_seed[seed] if s['ice']][:MAX_LOCATES - CONTROLS]
        controls = [s for s in by_seed[seed] if not s['ice']][:CONTROLS]
        cases.append(dict(seed=seed, role='calibration: most Ice-affected monument/shipwreck sites',
                          sites=affected + controls,
                          locates=[dict(dimension='overworld', structure=s['structure'], origin=s['position'])
                                   for s in affected + controls],
                          points=[]))
    data = json.dumps(dict(
        purpose='Calibrate which monument/shipwreck sites BDS 1.26.70.3 drops over Ice Caves',
        world_settings=dict(level_type='DEFAULT', experiments='none'),
        method='locate from each exact site; answer equal to the site means it exists',
        ice_scan=dict(radius_blocks=RADIUS, y_range=[-64, 80], step=4, biome_table='MC_26_50 generator + 26.60 tree'),
        seeds=cases), indent=1) + '\n'
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists() and OUT.read_text() != data:
        sys.exit('calibration cases already frozen with different content')
    OUT.write_text(data)
    print('sites scanned', len(sites), 'with ice', sum(1 for s in sites if s['ice']))
    for c in cases:
        print(c['seed'], len(c['locates']), 'locates,', sum(1 for s in c['sites'] if s['ice']), 'ice-affected,',
              sum(1 for s in c['sites'] if s['ice'] and s['ice']['center']), 'with ice in the site column')
    print('sha256', hashlib.sha256(data.encode()).hexdigest())


if __name__ == '__main__':
    main()
