"""M0: the chunk-centre temperature/humidity pre-filter is a necessary condition of the game Mansion rule.

Premises are checked mechanically on the MC_26_60 table (scripts/bedrock_26_70/mansion_m0_leaf_scan.py):
every Dark Forest / Pale Garden leaf lies inside T in [-1500, 2000], H >= 3000; the tree walk is an
exact nearest-leaf search; each allowed depth slice covers its whole box. Then, at the parameter level,
points just outside the box (any C, E, depth, W) never resolve to an allowed biome, cold or from any
cached allowed leaf (the `dat` warm start keeps a cached leaf on ties). Natural fixtures pin T/H exactly
at the box edges, with negative coordinates, against the full game predictor. The 1M-seed empirical
check is scripts/bedrock_26_70/mansion_m0_check.c (runs/bedrock-26.70/mansion-track-c/m0/).
"""
import importlib.util
import itertools
from pathlib import Path

import pytest

from seed_search.backend import Backend
from seed_search.profile import loaded_profile

ROOT = Path(__file__).resolve().parents[1]
PROFILE = loaded_profile()
only_2670 = pytest.mark.skipif(PROFILE != 'bedrock-26.70', reason='26.70 build only')


def _scan_module():
    spec = importlib.util.spec_from_file_location('mansion_m0_leaf_scan',
                                                  ROOT / 'scripts/bedrock_26_70/mansion_m0_leaf_scan.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


SCAN = _scan_module()
TREE = SCAN.Tree(*SCAN.parse(SCAN.DEFAULT_TABLE))
OK_STRUCTURE, STRUCTURE, LEAVES = SCAN.check_structure(TREE)
ALLOWED = [i for i in LEAVES if TREE.biome(i) in SCAN.ALLOWED]


def inside_box(T, H):
    return -1500 <= T <= 2000 and H >= 3000


def warm(np_, alt):
    """climateToBiome with a cached leaf: get_resulting_node(np, bt, 0, alt, dist(alt), 0)."""
    return SCAN.exact_search(TREE, np_, alt=alt, ds=SCAN.dist(np_, TREE.box(alt)))


def test_leaf_scan_matches_the_independent_decode():
    assert STRUCTURE['nodes'] == 9331 and STRUCTURE['leaves'] == 7776
    names = [SCAN.ALLOWED[TREE.biome(i)] for i in ALLOWED]
    assert (names.count('dark_forest'), names.count('dark_forest_hills'), names.count('pale_garden')) == (172, 0, 40)
    for i in ALLOWED:
        T, H = TREE.box(i)[0], TREE.box(i)[1]
        assert -1500 <= T[0] and T[1] <= 2000 and H[0] >= 3000, (i, T, H)
    assert {TREE.box(i)[0] for i in ALLOWED} == {(-1500, 2000)}
    assert {TREE.box(i)[1] for i in ALLOWED} == {(3000, 10000)}


def test_tree_walk_is_an_exact_nearest_leaf_search():
    assert OK_STRUCTURE, STRUCTURE['problems']
    assert STRUCTURE['leaves_reached_once'] == 7776 and STRUCTURE['inner_nodes_checked'] == 1554


@pytest.mark.parametrize('depth', sorted({TREE.box(i)[4] for i in ALLOWED}))
def test_each_allowed_depth_slice_covers_its_box(depth):
    for exact in (True, False):
        sl = [i for i in LEAVES if (TREE.box(i)[4] == depth if exact else
                                    TREE.box(i)[4][0] <= depth[0] and depth[1] <= TREE.box(i)[4][1])]
        boxes = [SCAN.five(TREE.box(i)) for i in sl]
        R = [(min(b[k][0] for b in boxes), max(b[k][1] for b in boxes)) for k in range(5)]
        assert R[0][0] < -1500 and R[0][1] > 2000 and R[1][0] < 3000
        assert SCAN.covered(R, boxes)


OUTSIDE_TH = [(-1501, 5000), (2001, 5000), (-10001, 4000), (12000, 3000), (500, 2999), (-1500, 2999),
              (2000, 2999), (0, -10001), (-1501, 2999), (2001, 10000)]
OTHER = [(-1100, 2500, -9667), (12000, -12000, 12000), (-12000, 12000, -12000), (300, 500, 9500),
         (5000, -2225, 0)]
DEPTHS = [0, 10000, 3000, -5000, 15000, 1]


def test_points_just_outside_the_box_never_resolve_to_an_allowed_biome():
    for (T, H), (C, E, W), D in itertools.product(OUTSIDE_TH, OTHER, DEPTHS):
        np_ = [T, H, C, E, D, W]
        assert TREE.biome(SCAN.exact_search(TREE, np_)) not in SCAN.ALLOWED, np_


def test_a_cached_allowed_leaf_never_wins_outside_the_box():
    for (T, H), (C, E, W), D in itertools.product(OUTSIDE_TH[:6], OTHER[:2], (0, 10000)):
        np_ = [T, H, C, E, D, W]
        for alt in ALLOWED:
            assert TREE.biome(warm(np_, alt)) not in SCAN.ALLOWED, (np_, alt)


def test_the_box_is_tight():
    """Each edge value itself is reachable by an allowed biome, so the box cannot be narrowed."""
    found = {}
    for i in ALLOWED:
        b = TREE.box(i)
        mid = [(lo + hi) // 2 for lo, hi in b]
        for key, k, v in (('T-', 0, -1500), ('T+', 0, 2000), ('H-', 1, 3000)):
            np_ = list(mid)
            np_[k] = v
            if TREE.biome(SCAN.exact_search(TREE, np_)) in SCAN.ALLOWED:
                found.setdefault(key, np_)
    assert set(found) == {'T-', 'T+', 'H-'}, found


# Natural fixtures: (index, seed, Mansion x, z, centre T, centre H, game predictor accepts)
EDGE = [(5563, 4593546784293612153, -1128, 312, -939, 3000, False),
        (5033, 4929107622218355400, 296, 1768, 2000, 4412, False),
        (2968, 3948222653210061382, -1192, 712, 2001, 3835, False),
        (6943, -166995172116567969, -712, 744, 2001, 4094, False),
        (1637, -2763092558525963714, 1720, 1832, -498, 2999, False),
        (3459, -4229146315005415637, 232, -728, 266, 2999, False)]
ACCEPTED = [(901, 2242057297156392750, 824, 424, 1471, 3664, True),
            (1155, 2636708703816862897, -936, -632, 1259, 5582, True),
            (2020, -7424317274981271129, 1752, -1912, -71, 3591, True),
            (3234, 4369718896105940344, -696, -808, -196, 3813, True),
            (1591, -6125884071529927740, 1448, -1144, 1499, 3251, True)]


@only_2670
@pytest.mark.parametrize('fixture', EDGE + ACCEPTED, ids=[str(f[0]) for f in EDGE + ACCEPTED])
def test_natural_centre_quart_th_and_the_game_predictor(fixture):
    index, seed, x, z, T, H, accepted = fixture
    qx, qz = ((x >> 4) * 16 + 8) >> 2, ((z >> 4) * 16 + 8) >> 2
    with Backend(seed) as backend:
        climate = backend.grid(4 * qx, 4 * qz, 1, 1, 4, 63)['climate'][0, 0]  # quart (qx, qz), np / 10000
        viable = backend.structures('mansion', (x - 16, z - 16, x + 16, z + 16), True)
        raw = backend.structures('mansion', (x - 16, z - 16, x + 16, z + 16), False)
    assert (round(climate[0] * 10000), round(climate[1] * 10000)) == (T, H)
    assert (x, z) in raw
    assert ((x, z) in viable) == accepted
    if not inside_box(T, H):
        assert not accepted  # the pre-filter's necessary condition, on the real predictor
