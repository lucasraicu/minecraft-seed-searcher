"""Exact lower-32-bit Nether/Mansion feasibility diagnostic: boundaries and predictor cross-checks."""
import ctypes
import json
from ctypes import POINTER, c_int, c_uint64, c_void_p

import pytest

from seed_search.clustering import feasibility as F, native as N, runs, sampling as S
from seed_search.clustering.oracle import POINT_KINDS, Layout

KNOWN = -3336796033057908633
C6 = (-7149491891033172604, -8282482395026432135, 7408231549408194287)


def layout(**pts):
    return Layout(1, {k: tuple(pts.get(k, ())) for k in POINT_KINDS})


# The extreme center X = 976 has the Nether window 8x in [-3120, 5072), i.e. x in [-390, 633];
# X = -976 has x in [-634, 389]. Mansions need X - 1024 <= x < X + 1024: x in [-2000, 1999].
@pytest.mark.parametrize('fort,bast,mansion,feasible', [
    ([(633, 0)], [(633, 0), (633, 1)], [(1999, 0)], True),      # all at the +x limit of center 976
    ([(634, 0)], [(633, 0), (633, 1)], [(1999, 0)], False),     # fortress one block beyond every window
    ([(633, 0)], [(634, 0), (633, 1)], [(1999, 0)], False),     # second bastion beyond
    ([(633, 0)], [(633, 0), (633, 1)], [(2000, 0)], False),     # mansion beyond the last center's window
    ([(633, 0)], [(633, 0), (633, 1)], [(-2000, 0)], False),    # mansion only reachable from the far side
    ([(-634, 0)], [(-634, 5), (-600, 0)], [(-2000, 0)], True),  # the -x limit of center -976
    ([(-635, 0)], [(-634, 5), (-600, 0)], [(-2000, 0)], False),
    ([(633, 0)], [(-391, 0), (633, 1)], [(0, 0)], False),       # bastions never share a window (8*1024 apart)
    ([(0, 633)], [(0, 633), (1, 633)], [(0, 1999)], True),      # same in z
    ([(0, 0)], [(0, 0)], [(0, 0)], False),                      # one bastion: below the floor of 2
    ([], [(0, 0), (1, 1)], [(0, 0)], False),
])
def test_window_and_center_boundaries(fort, bast, mansion, feasible):
    d = F.diagnose(layout(fortress=fort, bastion=bast, mansion=mansion))
    assert d['nether_mansion_feasible'] is feasible and d['every_upper_half_rejected'] is (not feasible)


def test_nether_and_mansion_must_share_one_center():
    # Nether feasible only near X = 976, the Mansion only near X = -976: no common center.
    d = F.diagnose(layout(fortress=[(633, 0)], bastion=[(633, 0), (633, 1)], mansion=[(-1999, 0)]))
    assert d['nether_feasible'] and not d['nether_mansion_feasible'] and d['max_mansion'] == 1


def test_raw_positions_match_the_predictor_binary_and_ignore_the_upper_half(contexts):
    """Predictor binary (ss_nether_raw_pair, ss_scan without viability) against the clustering
    vendor positions, several already-evaluated upper halves per lower half."""
    ident = json.loads((runs.ROOT / 'build/clustering/evaluator-2670-serial/identity.json').read_text())
    lib = ctypes.CDLL(ident['extension'])
    lib.ss_create.argtypes, lib.ss_create.restype = [c_uint64], c_void_p
    lib.ss_destroy.argtypes = [c_void_p]
    lib.ss_nether_raw_pair.argtypes = [c_void_p, c_int, c_int, c_int, c_int, POINTER(c_int), c_int]
    lib.ss_scan.argtypes = [c_void_p, c_int, c_int, c_int, c_int, c_int, c_int, POINTER(c_int), c_int]
    lib.ss_structure_type.argtypes, lib.ss_structure_type.restype = [ctypes.c_char_p], c_int
    mansion = lib.ss_structure_type(b'mansion')
    ctx = contexts['initial']
    for seed in (KNOWN,) + C6:
        s = seed & S.M64
        low, h = s & S.M32, s >> 32
        lay = N.layout_from_positions(low, ctx.positions(low, reference=True))
        box = lambda kind, lo, hi: sorted((x, z) for x, z in lay.points[kind] if lo <= x <= hi and lo <= z <= hi)
        for upper in (h, (h + 1) & S.M32, (h + 0x9E3779B9) & S.M32):
            c = lib.ss_create((upper << 32) | low)
            try:
                buf, mb = (c_int * 768)(), (c_int * 256)()
                n = lib.ss_nether_raw_pair(c, -634, -634, 633, 633, buf, 256)
                k = lib.ss_scan(c, mansion, -2000, -2000, 1999, 1999, 0, mb, 128)
                assert n >= 0 and k >= 0
                assert sorted((buf[3 * i], buf[3 * i + 1]) for i in range(n) if buf[3 * i + 2]) == box('fortress', -634, 633)
                assert sorted((buf[3 * i], buf[3 * i + 1]) for i in range(n) if not buf[3 * i + 2]) == box('bastion', -634, 633)
                assert sorted((mb[2 * i], mb[2 * i + 1]) for i in range(k)) == box('mansion', -2000, 1999)
            finally:
                lib.ss_destroy(c)
        assert F.diagnose(lay)['nether_mansion_feasible']          # every family with a known qualifier
