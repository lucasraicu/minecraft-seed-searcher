#!/usr/bin/env python3
"""Freeze the physical block check of the 26.70 Ice Caves rule before its world runs.

/locate says whether the game reports a monument or shipwreck at a site; it does not show
what is built there. This check reads the blocks instead, in one BDS 1.26.70.3 world of
calibration seed 8461863610616213128 (the last approved world attempt, 38 of 38):

  monuments   4 sites missing in 1.26.70.3 but present in 1.26.52.3, 3 present controls,
              and the one site the predictors keep that neither version reports
  shipwrecks  4 sites missing in 1.26.70.3 but present in 1.26.52.3, 2 present controls
  Ice Caves   at each missing site, predicted Ice Caves blocks inside the volume whose
              Ice Caves make the rule veto it, and a predicted non-Ice block above two of them

Probes. Each observer request is one chunk.
  monument   the chunk at the site, the middle of the 58-block-wide building: every block of
             the column at the site from Y 39 to 62, and Y 39 to 54 five blocks off it
  shipwreck  the 2x2 chunks around the site chunk's corner, which hold part of the ship for
             every rotation: a 3x3 grid of columns per chunk at h-1, h+1, h+3 and h+5, plus
             h+7 on four columns, where h is the estimated sea floor (median over the area).
             A second pass at the end fills the gaps: shifted columns, the heights between.

Pre-registered reading:
  A monument is present when any of its probe blocks is prismarine (any kind), a sea
  lantern, a gold block or a sponge. A shipwreck is present when any of its probe blocks is
  wooden: planks, log, wood, stairs, slab, fence, fence gate, trapdoor or door of a wood kind.
  Wood together with rail or cobweb is flagged as a possible mineshaft.
  Missing sites should show none and present controls some. If a present control shows none,
  the probe cannot see that structure, and missing sites of that type are inconclusive
  rather than absent.
  Predicted Ice Caves blocks should read ice_caves, and the blocks above them the
  predicted biome.
Requests run in the listed order and the harness skips the rest when fewer than 15 s
remain, so the probes that matter most come first.

  PYTHONPATH=src python scripts/bedrock_26_70/make_physical_check.py
"""
import hashlib
import json
import re
import statistics
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from paired_worlds import MAX_COMMAND_CHARS, observe_command  # noqa: E402

from seed_search.backend import Backend, biome_name, lib  # noqa: E402
from seed_search.profile import active_profile  # noqa: E402

OUT = ROOT / 'fixtures/bedrock-26.70/physical-check/cases.json'
LABELS = ROOT / 'fixtures/bedrock-26.70/calibration/labels.json'
SEED = '8461863610616213128'
RULE = {'monument': (28, -4), 'shipwreck': (20, 4)}  # radius, lowest vetoing Ice Caves Y (native/bridge.c)
INT_MIN = -(1 << 31)
# id, structure, site, role, in order of priority
SITES = [('M1', 'monument', (-1736, 1288), 'missing'), ('M2', 'monument', (-1944, 200), 'present'),
         ('M3', 'monument', (-1416, 184), 'missing'), ('M4', 'monument', (-1816, 696), 'present'),
         ('M5', 'monument', (-1336, 664), 'missing'), ('M6', 'monument', (-696, 1368), 'missing'),
         ('M7', 'monument', (-120, 408), 'present'),
         ('S1', 'shipwreck', (-1224, 680), 'missing'), ('S2', 'shipwreck', (-168, 1368), 'present'),
         ('S3', 'shipwreck', (-1336, 1320), 'missing'), ('S4', 'shipwreck', (-1848, 184), 'present'),
         ('S5', 'shipwreck', (-1048, 920), 'missing'), ('S6', 'shipwreck', (-520, 1208), 'missing'),
         ('M8', 'monument', (648, 1160), 'neither')]
PRESENCE = {
    'monument': {'contains': ['prismarine'],
                 'ids': ['minecraft:sea_lantern', 'minecraft:gold_block', 'minecraft:sponge', 'minecraft:wet_sponge']},
    'shipwreck': {'regex': r'^minecraft:(stripped_)?(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak)'
                           r'_(planks|log|wood|stairs|slab|double_slab|fence|fence_gate|trapdoor|door)$',
                  'ids': ['minecraft:trapdoor', 'minecraft:wooden_door', 'minecraft:fence_gate', 'minecraft:planks',
                          'minecraft:log', 'minecraft:log2', 'minecraft:wood', 'minecraft:wooden_slab',
                          'minecraft:double_wooden_slab', 'minecraft:fence']},
    'mineshaft_flags': ['minecraft:rail', 'minecraft:web'],
}


def pt(x, y, z):
    return ['overworld', int(x), int(y), int(z)]


def monument_probe(x, z):
    points = [pt(x, y, z) for y in range(39, 63)] + [pt(x - 5, y, z + 5) for y in range(39, 55)]
    assert len({(p[1] // 16, p[3] // 16) for p in points}) == 1
    return points


def shipwreck_chunks(x, z):
    cx, cz = (x - 8) // 16, (z - 8) // 16  # the site is the chunk middle; its corner is (cx*16, cz*16)
    return [(cx, cz), (cx - 1, cz), (cx, cz - 1), (cx - 1, cz - 1)]


def shipwreck_probe(chunk, h, second):
    cx, cz = chunk
    cols = (4, 9, 14) if second else (2, 7, 12)
    levels = [h + d for d in ((0, 2, 4, 6) if second else (-1, 1, 3, 5))]
    extra = h + (8 if second else 7)
    points = [pt(cx * 16 + a, y, cz * 16 + b) for a in cols for b in cols for y in levels]
    mid = cols[1]
    points += [pt(cx * 16 + a, extra, cz * 16 + b) for a, b in ((cols[0], mid), (mid, cols[0]), (cols[2], mid), (mid, cols[2]))]
    return points


def floor_estimate(b, x, z):
    c = (x - 8, z - 8)
    xs = range(c[0] - 16, c[0] + 16, 4)
    zs = range(c[1] - 16, c[1] + 16, 4)
    heights, _ = b.heights([[a, d] for a in xs for d in zs], vertical_step=1)
    return int(statistics.median(heights.tolist()))


def ice_witness(b, st, x, z, probe_chunks):
    """Predicted Ice Caves blocks at or above the rule's Y inside the rule's volume, in one
    chunk (a probe chunk when one has them), with a predicted non-Ice block above two."""
    radius, low = RULE[st]
    ice = next(i for i in range(256) if biome_name(i) == 'ice_caves')
    xs, zs = np.arange(x - radius, x + radius + 1), np.arange(z - radius, z + radius + 1)
    gx, gz = np.meshgrid(xs, zs, indexing='ij')
    found = []
    for y in range(63, low - 1, -1):
        p = np.stack([gx.ravel(), np.full(gx.size, y), gz.ravel()], 1).astype(np.int32)
        found += [tuple(int(v) for v in q) for q in p[b.biome_points(p) == ice]]
    if not found:
        raise SystemExit(f'no predicted Ice Caves block for the vetoed site {st} {x},{z}')
    by_chunk = {}
    for q in found:
        by_chunk.setdefault((q[0] // 16, q[2] // 16), []).append(q)
    chunk = next((c for c in probe_chunks if c in by_chunk), None)
    if chunk is None:
        chunk = max(by_chunk, key=lambda c: max(q[1] for q in by_chunk[c]))
    chosen, columns = [], set()
    for q in sorted(by_chunk[chunk], key=lambda q: (-q[1], q[0], q[2])):
        if (q[0], q[2]) not in columns:
            chosen.append(q)
            columns.add((q[0], q[2]))
        if len(chosen) == 4:
            break
    points = [dict(point=pt(*q), predicted='ice_caves') for q in chosen]
    for q in chosen[:2]:
        for y in range(q[1] + 4, 64):
            name = biome_name(b.biome(q[0], y, q[2]))
            if name != 'ice_caves':
                points.append(dict(point=pt(q[0], y, q[2]), predicted=name))
                break
    return chunk, points


def main():
    if active_profile() != 'bedrock-26.70':
        raise SystemExit('run with PYTHONPATH=src from the 26.70 checkout (needs the 26.70 native build)')
    if OUT.exists():
        raise SystemExit(f'{OUT} is frozen; delete it only before its world has run')
    labels = {(r['st'], tuple(r['pos'])): r for r in json.loads(LABELS.read_text())['rows'] if r['seed'] == SEED}
    sites, probes, second, ice_reads, extra = [], [], [], [], []
    with Backend(SEED) as b:
        handle = b._handle()
        kept = {st: set(b.structures(st, (-2600, -2600, 1600, 2600), viable=True)) for st in RULE}
        for sid, st, (x, z), role in SITES:
            label = labels[(st, (x, z))]
            radius, low = RULE[st]
            top = lib.ss_ice_caves_top(handle, x, z, radius, -64, 63)
            top = None if top == INT_MIN else top
            model_kept = (x, z) in kept[st]
            expected = {'missing': 'absent', 'present': 'present', 'neither': None}[role]
            want = {'missing': (True, False), 'present': (True, True), 'neither': (False, False)}[role]
            if (label['e52'], label['e70']) != want:
                raise SystemExit(f'{sid}: calibration label {label} does not match role {role}')
            if role != 'neither' and model_kept != label['e70']:
                raise SystemExit(f'{sid}: the 26.70 model does not match the calibration label')
            site = dict(id=sid, structure=st, site=[x, z], role=role, found_1_26_52_3=label['e52'],
                        found_1_26_70_3=label['e70'], model_2670='kept' if model_kept else 'vetoed',
                        ice_caves_top_within_rule_radius=top, rule=dict(radius=radius, vetoing_y_at_least=low),
                        expected=expected)
            if st == 'monument':
                chunks = [(x // 16, z // 16)]
                req = [dict(site=sid, kind='probe', points=monument_probe(x, z))]
                (extra if role == 'neither' else probes).extend(req)
            else:
                h = floor_estimate(b, x, z)
                site['floor_estimate'] = h
                chunks = shipwreck_chunks(x, z)
                probes += [dict(site=sid, kind='probe', points=shipwreck_probe(c, h, False)) for c in chunks]
                second += [dict(site=sid, kind='probe', points=shipwreck_probe(c, h, True)) for c in chunks]
            site['probe_chunks'] = [list(c) for c in chunks]
            if role == 'missing':
                chunk, points = ice_witness(b, st, x, z, chunks)
                site['ice_witness_chunk'] = list(chunk)
                ice_reads.append(dict(site=sid, kind='ice', points=[p['point'] for p in points],
                                      predicted=[p['predicted'] for p in points]))
            sites.append(site)
    requests = probes + ice_reads + extra + second
    for r in requests:
        if len({(p[1] // 16, p[3] // 16) for p in r['points']}) != 1 or len(observe_command(r['points'])) > MAX_COMMAND_CHARS:
            raise SystemExit(f"request for {r['site']} is not one chunk within the command cap")
    locates = [dict(dimension='overworld', structure=s['structure'], origin=s['site'], site=s['id']) for s in sites]
    bridge = (ROOT / 'native/bridge.c').read_bytes()
    doc = dict(
        purpose='Read the blocks at monument and shipwreck sites that 1.26.70.3 drops over Ice Caves, '
                'and at present controls, to test that /locate absence means nothing is built',
        world_settings=dict(level_type='DEFAULT', experiments='none', version='1.26.70.3'),
        method=dict(locate='from each exact site; an answer within match_distance means /locate finds it',
                    match_distance=dict(monument=4, shipwreck=4),
                    probes=__doc__.split('Probes.', 1)[1].split('Pre-registered reading:', 1)[0].strip(),
                    reading=__doc__.split('Pre-registered reading:', 1)[1].split('Requests run', 1)[0].strip(),
                    order='requests run in the listed order: monument probes, shipwreck probes, Ice Caves '
                          'reads, the neither-version monument, then the shipwreck second pass; the harness '
                          'skips the rest when fewer than 15 s remain'),
        presence=PRESENCE,
        model=dict(profile=active_profile(), bridge_c_sha256=hashlib.sha256(bridge).hexdigest()),
        labels_sha256=hashlib.sha256(LABELS.read_bytes()).hexdigest(),
        seeds=[dict(seed=SEED, role='physical check: one 1.26.70.3 world', sites=sites, locates=locates,
                    requests=requests)])
    re.compile(PRESENCE['shipwreck']['regex'])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, indent=1) + '\n')
    n = sum(len(r['points']) for r in requests)
    print(json.dumps(dict(out=str(OUT), sha256=hashlib.sha256(OUT.read_bytes()).hexdigest(), sites=len(sites),
                          locates=len(locates), requests=len(requests), points=n,
                          order=[(r['site'], r['kind']) for r in requests][:12])))


if __name__ == '__main__':
    main()
