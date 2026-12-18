"""Exact lower-32-bit feasibility diagnostic (metadata only; selection policy unchanged).

Mirrors the first rejection of the unchanged 26.70 dynamic-v3 predictor's raw preflight
(native/blueprint_dynamic.inc: nb_preflight_early_reject -> nb_dynamic_raw_bounds_core, game-rule
Mansion policy, Overworld half 1024, Nether half 512). Every seed with this lower half is rejected
before any climate work unless some final center C = (X, Z), X and Z multiples of 8 in
[-976, 976] (976 = 2000 - 1024), has in its windows:
  >= 1 raw Fortress start and >= 2 raw Bastion starts:  X - 4096 <= 8x < X + 4096 (Nether blocks)
  >= 1 raw Mansion start:                              X - 1024 <=  x < X + 1024
(and likewise in z). Raw starts are the region attempts before biome viability (ss_nether_raw_pair
classifies each Nether region as Fortress or Bastion; ss_scan without viability for Mansions), so
they depend only on the lower 32 bits; viable starts are a subset, so failing here is a necessary
rejection for every upper half. Trial Chambers are not used (they depend on the upper half).
"""
import numpy as np

from . import policy as P

MAX_CENTER = 2000 - P.OW_HALF                       # 976
CENTERS = np.arange(-MAX_CENTER, MAX_CENTER + 1, 8)  # 245 final-center coordinates per axis
GOALS = {'fortress': 1, 'bastion': 2, 'mansion': 1}  # predictor hard floors (config structures.hard_floors)
VERSION = 'clustering-feasibility-v1'


def _counts(points, scale, half):
    """Points inside the window of every center, as a 245 x 245 matrix (x rows, z columns)."""
    if not points:
        return np.zeros((len(CENTERS), len(CENTERS)), dtype=np.int32)
    p = np.asarray(points, dtype=np.int64) * scale
    mx = (CENTERS[None, :] - half <= p[:, :1]) & (p[:, :1] < CENTERS[None, :] + half)
    mz = (CENTERS[None, :] - half <= p[:, 1:]) & (p[:, 1:] < CENTERS[None, :] + half)
    return mx.T.astype(np.int32) @ mz.astype(np.int32)


def diagnose(layout):
    """layout: points per kind (N.layout_from_positions). Returns the diagnostic record."""
    f = _counts(layout.points['fortress'], 8, P.NETHER_HALF_SCALED)
    b = _counts(layout.points['bastion'], 8, P.NETHER_HALF_SCALED)
    m = _counts(layout.points['mansion'], 1, P.OW_HALF)
    nether = (f >= GOALS['fortress']) & (b >= GOALS['bastion'])
    joint = nether & (m >= GOALS['mansion'])
    return {'version': VERSION, 'nether_feasible': bool(nether.any()), 'nether_mansion_feasible': bool(joint.any()),
            'max_fortress': int(f.max()), 'max_bastion': int(b.max()), 'max_mansion': int(m.max()),
            'nether_feasible_centers': int(nether.sum()), 'joint_feasible_centers': int(joint.sum()),
            'every_upper_half_rejected': not bool(joint.any())}
