#!/usr/bin/env python3
"""M0 items 1 and 2 of the Bedrock 26.70 Mansion plan: leaf scan and nearest-leaf argument.

Reads the MC_26_60 biome parameter tree (vendor/cubiomes-bedrock/tables/btree266.h), which
climateToBiome uses for the 26.70 Overworld (bn.mc = MC_26_60), and checks mechanically:

1. Leaf scan: every leaf whose biome is dark_forest, dark_forest_hills or pale_garden, with its
   full 6-D box (T, H, C, E, depth, W; integer parameter units x10000). Each must lie inside
   T in [-1500, 2000] and H >= 3000; otherwise the tightest box containing all of them is reported.

2. Nearest-leaf argument premises:
   a. Tree structure: walking the node layout exactly as get_resulting_node does (same step/depth
      rule), every position the walk treats as a leaf is a 0xFF node, every 0xFF node is reached
      exactly once, and every non-root inner node's box contains each child's box. Together with the
      code's pruning rule (a child is skipped only when its box distance >= the current best) this
      makes the search an exact nearest-leaf search.
   b. Coverage: for each allowed leaf D, the leaves whose depth interval contains D's depth interval
      (the "slice") cover the whole bounding box R of the slice in (T, H, C, E, W), integer points.
   c. Margins: R_T.lo < -1500, R_T.hi > 2000, R_H.lo < 3000, and D lies inside R in every dimension.
   From a-c: for any point P with T outside [-1500, 2000] or H < 3000, a slice leaf L containing
   clamp_R(P) is strictly nearer than D and is not allowed (proof in LEAF-REPORT.md).

Usage: mansion_m0_leaf_scan.py [--table PATH] [--json OUT]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TABLE = ROOT / 'vendor/cubiomes-bedrock/tables/btree266.h'
DIMS = ('T', 'H', 'C', 'E', 'D', 'W')  # byte i of a node = parameter index for dimension i
ALLOWED = {29: 'dark_forest', 157: 'dark_forest_hills', 186: 'pale_garden'}  # biomes.h values
BOX_T = (-1500, 2000)
BOX_H_LO = 3000


def parse(path):
    text = Path(path).read_text()
    text_nc = re.sub(r'//[^\n]*', '', text)
    order = int(re.search(r'btree266_order\s*=\s*(\d+)', text_nc).group(1))
    steps = [int(v) for v in re.search(r'btree266_steps\[\]\s*=\s*\{([^}]*)\}', text_nc).group(1).replace(' ', '').split(',') if v]
    pbody = re.search(r'btree266_param\[\]\[2\]\s*=\s*\{(.*?)\};', text_nc, re.S).group(1)
    params = [(int(a), int(b)) for a, b in re.findall(r'\{\s*(-?\d+)\s*,\s*(-?\d+)\s*\}', pbody)]
    nbody = re.search(r'btree266_nodes\[\]\s*=\s*\{(.*?)\};', text_nc, re.S).group(1)
    nodes = [int(v, 16) for v in re.findall(r'0x[0-9A-Fa-f]+', nbody)]
    return order, steps, params, nodes


class Tree:
    def __init__(self, order, steps, params, nodes):
        self.order, self.steps, self.params, self.nodes = order, steps, params, nodes
        self.len = len(nodes)

    def is_leaf_node(self, idx):
        return (self.nodes[idx] >> 56) == 0xFF

    def biome(self, idx):
        return (self.nodes[idx] >> 48) & 0xFF

    def box(self, idx):
        node = self.nodes[idx]
        return tuple(self.params[(node >> (8 * i)) & 0xFF] for i in range(6))

    def children(self, idx, depth):
        """Children exactly as get_resulting_node iterates them; None when the walk returns idx."""
        if self.steps[depth] == 0:
            return None
        while True:
            step = self.steps[depth]
            depth += 1
            if not (idx + step >= self.len):
                break
        inner = self.nodes[idx] >> 48
        out = []
        for _ in range(self.order):
            out.append((inner, depth))
            inner += step
            if inner >= self.len:
                break
        return out


def dist(np_, box):
    ds = 0
    for v, (lo, hi) in zip(np_, box):
        d = v - hi if v - hi > 0 else (lo - v if lo - v > 0 else 0)
        ds += d * d
    return ds


def check_structure(t):
    """Premise 2a. Returns (ok, details, leaves_in_walk_order)."""
    problems = []
    seen = {}
    stack = [(0, 0, None)]
    inner_checked = 0
    while stack:
        idx, depth, parent = stack.pop()
        if not 0 <= idx < t.len:
            problems.append(f'node index {idx} out of range')
            continue
        ch = t.children(idx, depth)
        if ch is None:
            if not t.is_leaf_node(idx):
                problems.append(f'walk returns non-0xFF node {idx} as a leaf')
            seen[idx] = seen.get(idx, 0) + 1
        else:
            if t.is_leaf_node(idx):
                problems.append(f'walk expands 0xFF node {idx} as inner')
                continue
            if idx != 0:
                pb = t.box(idx)
                for cidx, _ in ch:
                    if not 0 <= cidx < t.len:
                        continue
                    cb = t.box(cidx)
                    for k in range(6):
                        if not (pb[k][0] <= cb[k][0] and cb[k][1] <= pb[k][1]):
                            problems.append(f'inner {idx} box {DIMS[k]}{pb[k]} does not contain child {cidx} {cb[k]}')
                inner_checked += 1
            for cidx, cdepth in ch:
                stack.append((cidx, cdepth, idx))
    all_leaves = [i for i in range(t.len) if t.is_leaf_node(i)]
    missing = [i for i in all_leaves if i not in seen]
    dup = [i for i, n in seen.items() if n != 1]
    if missing:
        problems.append(f'{len(missing)} 0xFF nodes never reached: {missing[:10]}')
    if dup:
        problems.append(f'{len(dup)} leaves reached more than once: {dup[:10]}')
    root_params = [(t.nodes[0] >> (8 * i)) & 0xFF for i in range(6)]
    details = {'nodes': t.len, 'leaves': len(all_leaves), 'leaves_reached_once': len(seen) - len(dup),
               'inner_nodes_checked': inner_checked, 'root_node': hex(t.nodes[0]),
               'root_param_indices': root_params, 'param_entries': len(t.params),
               'root_biome_byte': t.biome(0), 'problems': problems}
    return not problems, details, all_leaves


def covered(region, boxes):
    """True iff every integer point of region (list of 5 (lo,hi)) lies in some box (5-D closed)."""
    boxes = [b for b in boxes if all(b[k][0] <= region[k][1] and region[k][0] <= b[k][1] for k in range(5))]
    if not boxes:
        return False
    for b in boxes:
        if all(b[k][0] <= region[k][0] and region[k][1] <= b[k][1] for k in range(5)):
            return True
    # split on a box boundary strictly inside the region
    for b in boxes:
        for k in range(5):
            lo, hi = region[k]
            if lo < b[k][0] <= hi:
                left = list(region); right = list(region)
                left[k] = (lo, b[k][0] - 1); right[k] = (b[k][0], hi)
                return covered(left, boxes) and covered(right, boxes)
            if lo <= b[k][1] < hi:
                left = list(region); right = list(region)
                left[k] = (lo, b[k][1]); right[k] = (b[k][1] + 1, hi)
                return covered(left, boxes) and covered(right, boxes)
    raise AssertionError('unreachable: an intersecting box neither contains nor splits the region')


def five(box):
    return (box[0], box[1], box[2], box[3], box[5])


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--table', default=str(DEFAULT_TABLE))
    ap.add_argument('--json')
    a = ap.parse_args(argv)
    t = Tree(*parse(a.table))
    out = {'table': str(Path(a.table).relative_to(ROOT) if Path(a.table).is_relative_to(ROOT) else a.table),
           'order': t.order, 'steps': t.steps}

    ok_struct, sdet, leaves = check_structure(t)
    out['structure'] = dict(sdet, ok=ok_struct)

    allowed = [i for i in leaves if t.biome(i) in ALLOWED]
    rows = []
    for i in allowed:
        b = t.box(i)
        inside = BOX_T[0] <= b[0][0] and b[0][1] <= BOX_T[1] and b[1][0] >= BOX_H_LO
        rows.append({'node': i, 'biome': ALLOWED[t.biome(i)], 'box': dict(zip(DIMS, b)), 'inside_box': inside})
    tight = {d: (min(r['box'][d][0] for r in rows), max(r['box'][d][1] for r in rows)) for d in DIMS} if rows else {}
    item1 = bool(rows) and all(r['inside_box'] for r in rows)
    out['item1'] = {'pass': item1, 'allowed_leaves': rows, 'count': len(rows),
                    'by_biome': {n: sum(r['biome'] == n for r in rows) for n in ALLOWED.values()},
                    'tightest_box': tight}

    # Item 2: coverage per distinct depth interval of the allowed leaves.
    slices = []
    ok_cov = True
    # Two slice definitions, both checked: 'equal' = leaves with exactly D's depth interval (the table
    # has no offset dimension, so this is "same depth interval and offset"); 'contains' = leaves whose
    # depth interval contains D's (also sufficient for the depth term).
    for mode, dz in [(m, z) for z in sorted({t.box(i)[4] for i in allowed}) for m in ('equal', 'contains')]:
        if mode == 'equal':
            sl = [i for i in leaves if t.box(i)[4] == dz]
        else:
            sl = [i for i in leaves if t.box(i)[4][0] <= dz[0] and dz[1] <= t.box(i)[4][1]]
        boxes = [five(t.box(i)) for i in sl]
        R = [(min(b[k][0] for b in boxes), max(b[k][1] for b in boxes)) for k in range(5)]
        cov = covered(R, boxes)
        margins = R[0][0] < BOX_T[0] and R[0][1] > BOX_T[1] and R[1][0] < BOX_H_LO
        d_inside = all(all(R[k][0] <= five(t.box(i))[k][0] and five(t.box(i))[k][1] <= R[k][1] for k in range(5))
                       for i in allowed if t.box(i)[4] == dz)
        ok = cov and margins and d_inside
        ok_cov &= ok
        slices.append({'slice_mode': mode, 'depth_interval': dz, 'slice_leaves': len(sl),
                       'allowed_in_slice': sum(1 for i in allowed if t.box(i)[4] == dz),
                       'R': dict(zip(('T', 'H', 'C', 'E', 'W'), R)), 'covered': cov,
                       'margins_ok': margins, 'allowed_inside_R': d_inside, 'ok': ok})
    out['item2_coverage'] = {'pass': ok_cov, 'slices': slices}
    out['item2_pass'] = ok_struct and ok_cov and item1

    # Randomised cross-check of the argument against the exact search (cold and warm start).
    import random
    rng = random.Random(2670)
    ap_leaf = lambda np_: exact_search(t, np_)
    viol = 0; tested = 0
    for _ in range(30000):
        np_ = [rng.randint(-13000, 13000) for _ in range(6)]
        if rng.random() < 0.5:
            np_[4] = rng.choice([0, 10000, rng.randint(-2000, 12000)])
        if BOX_T[0] <= np_[0] <= BOX_T[1] and np_[1] >= BOX_H_LO:
            continue
        tested += 1
        leaf = ap_leaf(np_)
        if t.biome(leaf) in ALLOWED:
            viol += 1
    out['random_outside_box_points'] = {'tested': tested, 'allowed_nearest': viol}

    print(json.dumps(out, indent=1, default=list))
    if a.json:
        Path(a.json).parent.mkdir(parents=True, exist_ok=True)
        Path(a.json).write_text(json.dumps(out, indent=1, default=list) + '\n')
    return 0 if out['item2_pass'] and viol == 0 else 1


def exact_search(t, np_, alt=0, ds=None, idx=0, depth=0):
    """Port of get_resulting_node (cold start: alt=0, ds=UINT64_MAX)."""
    if ds is None:
        ds = (1 << 64) - 1
    if t.steps[depth] == 0:
        return idx
    while True:
        step = t.steps[depth]; depth += 1
        if not (idx + step >= t.len):
            break
    inner = t.nodes[idx] >> 48
    leaf = alt
    for _ in range(t.order):
        ds_inner = dist(np_, t.box(inner))
        if ds_inner < ds:
            leaf2 = exact_search(t, np_, leaf, ds, inner, depth)
            ds_leaf2 = ds_inner if inner == leaf2 else dist(np_, t.box(leaf2))
            if ds_leaf2 < ds:
                ds = ds_leaf2; leaf = leaf2
        inner += step
        if inner >= t.len:
            break
    return leaf


if __name__ == '__main__':
    sys.exit(main())
