#!/usr/bin/env python3
"""Dump one checkout's predictions for fixed seeds (run with that checkout's PYTHONPATH).

The same command under the 26.52 checkout (main) and the 26.70 worktree gives two files
that make_verification.py compares; nothing here depends on which profile is loaded.

  predict_dump.py structures <seeds.json> <out.json>
      raw and viable starts for every verified structure type (Overworld +-2000,
      Nether +-1000), plus stronghold starts
  predict_dump.py biomes <seeds.json> <out.npz> [step]
      biome ids on a block lattice (default step 16) over [-2000,2000) at Y 63/0/-48/160
  predict_dump.py points <points.json> <out.json>
      biome name at listed [seed, dimension, x, y, z] points
  predict_dump.py shipwrecks <seeds.json> <out.json> <half>
      raw and viable shipwreck starts over [-half, half) (half <= 7000)
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

from seed_search import _native
from seed_search.backend import Backend, biome_name

OVERWORLD = ['village', 'mansion', 'monument', 'stronghold', 'desert_pyramid', 'jungle_temple',
             'ancient_city', 'trial_chamber', 'ruined_portal', 'shipwreck', 'mineshaft', 'outpost',
             'buried_treasure']
NETHER = ['fortress', 'bastion']
PLANES = (63, 0, -48, 160)


def active_profile():
    # Works under checkouts that predate seed_search.profile (those are 26.52 builds).
    getter = getattr(_native.lib, 'ss_bedrock_profile', None)
    return _native.ffi.string(getter()).decode() if getter is not None else 'bedrock-26.52'


def provenance():
    return dict(profile=active_profile(), native=Path(_native.__file__).name,
                native_sha256=hashlib.sha256(Path(_native.__file__).read_bytes()).hexdigest())


def structures(seeds):
    out = {}
    for seed in seeds:
        with Backend(seed) as b:
            row = {}
            for name in OVERWORLD + NETHER:
                bounds = (-1000, -1000, 999, 999) if name in NETHER else (-2000, -2000, 1999, 1999)
                row[name] = dict(raw=b.structures(name, bounds, viable=False),
                                 viable=b.structures(name, bounds, viable=True))
            out[seed] = row
    return out


def biomes(seeds, step):
    xs = np.arange(-2000, 2000, step, dtype=np.int32)
    grids = {}
    for seed in seeds:
        with Backend(seed) as b:
            planes = []
            for y in PLANES:
                pts = np.array([(x, y, z) for x in xs for z in xs], dtype=np.int32)
                vals = np.concatenate([b.biome_points(pts[i:i + 100000]) for i in range(0, len(pts), 100000)])
                planes.append(vals.reshape(len(xs), len(xs)))
            grids[seed] = np.stack(planes)
    return xs, grids


def shipwrecks(seeds, half):
    if not 0 < half <= 7000:
        raise SystemExit('half must be in 1..7000')
    out = {}
    for seed in seeds:
        with Backend(seed) as b:
            box = (-half, -half, half - 1, half - 1)
            out[seed] = dict(raw=b.structures('shipwreck', box, viable=False),
                             viable=b.structures('shipwreck', box, viable=True))
    return out


def points(rows):
    out = []
    for seed, dim, x, y, z in rows:
        with Backend(seed) as b:
            out.append(biome_name(b.biome(x, y, z, 0 if dim == 'overworld' else -1)))
    return out


def main():
    mode, src, dst = sys.argv[1:4]
    data = json.loads(Path(src).read_text())
    if mode == 'structures':
        Path(dst).write_text(json.dumps(dict(provenance=provenance(), seeds=structures(data)), default=list) + '\n')
    elif mode == 'biomes':
        xs, grids = biomes(data, int(sys.argv[4]) if len(sys.argv) > 4 else 16)
        np.savez_compressed(dst, xs=xs, planes=np.array(PLANES), seeds=np.array(list(grids)),
                            grids=np.stack([grids[s] for s in grids]), profile=np.array(active_profile()))
    elif mode == 'shipwrecks':
        Path(dst).write_text(json.dumps(dict(provenance=provenance(), half=int(sys.argv[4]),
                                             seeds=shipwrecks(data, int(sys.argv[4]))), default=list) + '\n')
    elif mode == 'points':
        Path(dst).write_text(json.dumps(dict(provenance=provenance(), names=points(data))) + '\n')
    else:
        sys.exit(__doc__)
    print(dst)


if __name__ == '__main__':
    main()
