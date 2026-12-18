"""Step 1: policy arithmetic and the independent oracle on hand fixtures."""
import random

import pytest

from seed_search.clustering import policy as P
from seed_search.clustering.fixtures import layout, table, ladder
from seed_search.clustering.oracle import Oracle, brute_force_assignments

G0 = 31 * P.GRID_N + 31          # center (16, 16)
assert P.center(G0) == (16, 16)


def pts(n, x=0, z=0, step=16):
    return [(x + step * k, z) for k in range(n)]


def base(**over):
    """Counts that pass Rare, Underground and Nether under Initial, near (16, 16)."""
    kw = dict(mansion=pts(2), outpost=pts(2, z=40), monument=pts(2, z=80), village=pts(8, z=120),
              ancient_city=pts(3, z=160), bastion=[(2, 2), (3, 2)], fortress=[(2, 4)],
              ruined_portal=pts(8, z=200))
    kw.update(over)
    return kw


def test_key_order_and_examples():
    t = P.targets('initial')
    rk = lambda m, o, n, tg=t: P.category_key('rare', dict(mansion=m, outpost=o, monument=n), tg)
    # Initial: (3,2,2) has three votes, (2,5,4) has three too; then Mansion decides.
    assert P.votes_of(rk(3, 2, 2)) == P.votes_of(rk(2, 5, 4)) == 3 and rk(3, 2, 2) > rk(2, 5, 4)
    tt = P.targets('trial')
    assert P.votes_of(rk(4, 4, 17, tt)) == 3 and P.votes_of(rk(9, 9, 16, tt)) == 2
    assert rk(4, 4, 17, tt) > rk(9, 9, 16, tt)
    with pytest.raises(P.CountOverflow):
        P.encode(1, [256])
    with pytest.raises(P.CountOverflow):
        P.encode(1, [True])


def test_weighted_arithmetic_examples():
    n = 100
    four = P.numerator([2 * p for p in (100, 95, 90, 90, 0)])
    five = P.numerator([2 * 84] * 5)
    assert four / (2 * n) == 85.25 and five / (2 * n) == 84 and four > five


def test_percentile_plateau_unseen_and_ceiling():
    tb = table(rare=[1, 2, 2, 2, 3], starter=[0] * 5, underground=[0] * 5, nether=[0] * 5, exploration=[0] * 5)
    assert tb.twice_rank('rare', 2) == 2 * 1 + 3          # midpoint of the plateau
    assert tb.twice_rank('rare', 0) == 0                  # unseen below
    assert tb.twice_rank('rare', 4) == 10 and tb.percent(10) == 100.0   # above the maximum: exactly 100
    tb2 = table(rare=[1, 3, 3], starter=[0] * 3, underground=[0] * 3, nether=[0] * 3, exploration=[0] * 3)
    assert tb2.twice_rank('rare', 3) == 2 + 2              # tied maximum gets its midpoint
    with pytest.raises(ValueError):
        table(rare=[0, 1], starter=[0])


def test_split_sacrificing_a_vote():
    s0, s1, s2 = (P.encode(v, [8, py]) for v, py in ((1, 0), (1, 1), (2, 2)))
    tb = table(rare=[0] * 10, underground=[0] * 10, nether=[0] * 10, starter=[s1] * 10,
               exploration=[P.encode(3, [0] * 6)] * 10)
    lay = layout(slots=[(0, 300, True), (16, 300, False), (32, 300, False)], **base())
    o = Oracle('initial', tb)
    e = o.at_center(lay, G0)
    assert e['alloc'] == (2, 1, 0, 0)
    assert e['passed'] == 4 and e['votes'] == 10 and e['numerator'] == 1800
    # The rejected alternative keeps every Exploration vote (11 votes) but scores 200 less.
    assert e['keys'][1] == s2
    bf = brute_force_assignments(lay, G0, 'initial', tb)
    assert bf['primary'] == (e['numerator'], e['passed'], e['votes'], e['keys'])
    assert bf['distance'] == e['distance']
    assert bf['slot_lists'] == tuple(tuple(e['lists'][P.TYPES.index(t)]) for t in P.SLOT_TYPES)


def five_of_five(low32):
    return layout(low32, slots=[(0, 300, True), (16, 300, False), (32, 300, False), (48, 300, False), (64, 300, False)],
                  shipwreck=pts(4, z=240), ocean_ruin=pts(2, z=280), **base())


def test_four_of_five_beats_five_of_five_and_lower_mansion_wins():
    a = five_of_five(10)
    o0 = Oracle('initial', table())
    ka = o0.at_center(a, G0)['keys']
    tb = table(**{c: [k] * 10 for c, k in zip(P.CATEGORY_NAMES, ka)})
    o = Oracle('initial', tb)
    ea = o.at_center(a, G0)
    # Against its own keys a third Pyramid lifts Starter above every reference (25 x 20) while
    # Exploration drops below them (10 x 0) yet still passes: 300 + 500 + 200 + 150 + 0.
    assert ea['passed'] == 5 and ea['alloc'][0] == 3 and ea['numerator'] == 1150
    # b: two fewer slots and no Shipwrecks fail Exploration, but beats every reference elsewhere
    b = layout(11, slots=[(0, 300, True), (16, 300, False), (32, 300, False), (48, 300, False)],
               **base(village=pts(9, z=120), outpost=pts(3, z=40), ancient_city=pts(4, z=160), bastion=[(2, 2), (3, 2), (4, 2)]))
    eb = o.at_center(b, G0)
    assert eb['passed'] == 4 and not P.passes('exploration', eb['keys'][4])
    assert eb['numerator'] == 20 * (30 + 25 + 20 + 15) and eb['numerator'] > ea['numerator']
    best = min((dict(ea, low32=10), dict(eb, low32=11)), key=P.overall_order)
    assert best['low32'] == 11
    # Lower Mansion winner: c has 2 Mansions and wins on the other categories.
    c = layout(12, slots=b.slots, **base(mansion=pts(2), village=pts(9, z=120), outpost=pts(3, z=40),
                                          ancient_city=pts(4, z=160), bastion=[(2, 2), (3, 2), (4, 2)]))
    d = layout(13, slots=b.slots, **base(mansion=pts(5)))
    ec, ed = o.at_center(c, G0), o.at_center(d, G0)
    assert ec['numerator'] > ed['numerator']


def test_rejected_three_of_five_and_control_keeps_failures():
    lay = layout(5, **base(ancient_city=[], bastion=[]))
    o = Oracle('initial', table())
    res = o.evaluate(lay, control=True)
    assert res['overall'] is None and res['rare'] is not None
    assert res['control'] is not None and res['control']['eligible'] is False and res['control']['passed'] <= 3


def test_missed_category_still_contributes():
    under = [P.encode(0, [1])] * 5 + [P.encode(0, [2])] * 5
    tb = table(rare=[0] * 10, starter=[0] * 10, nether=[0] * 10, exploration=[0] * 10, underground=under)
    o = Oracle('initial', tb)
    slots = [(0, 300, True), (16, 300, False), (32, 300, False), (48, 300, False), (64, 300, False)]
    common = dict(shipwreck=pts(4, z=240), ocean_ruin=pts(2, z=280))
    hi = o.at_center(layout(1, slots=slots, **common, **base(ancient_city=pts(2, z=160))), G0)
    lo = o.at_center(layout(2, slots=slots, **common, **base(ancient_city=pts(1, z=160))), G0)
    assert hi['passed'] == lo['passed'] == 4 and hi['numerator'] - lo['numerator'] == 20 * 10


def test_identical_scores_break_on_distance_then_low32():
    o = Oracle('initial', table())
    near, far = five_of_five(7), layout(3, slots=five_of_five(0).slots, shipwreck=pts(4, z=240),
                                        ocean_ruin=pts(2, z=280), **base(ruined_portal=pts(8, z=-600)))
    en, ef = o.at_center(near, G0), o.at_center(far, G0)
    assert en['numerator'] == ef['numerator'] and en['keys'] == ef['keys'] and ef['distance'] > en['distance']
    assert min((en, ef), key=P.overall_order) is en
    twin = o.at_center(five_of_five(2), G0)
    assert twin['distance'] == en['distance'] and min((en, twin), key=P.overall_order) is twin


def test_specialists_use_only_their_own_key_and_votes_first():
    o = Oracle('trial', table())
    lay = layout(9, mansion=pts(4), outpost=pts(4, z=40), monument=pts(17, z=80, step=8))
    res = o.evaluate(lay)
    assert res['overall'] is None and res['rare']['key'] == P.encode(3, [4, 4, 17])
    assert res['starter'] is None and res['exploration'] is None


@pytest.mark.parametrize('profile', ['initial', 'trial'])
def test_tuple_enumeration_matches_physical_brute_force(profile):
    rng = random.Random(20261217)
    tb = table(**{c: ladder(c, 40) for c in P.CATEGORY_NAMES})
    o = Oracle(profile, tb)
    checked = 0
    for trial in range(40):
        ns = rng.randrange(0, 7)
        slots = [(rng.randrange(-900, 900), rng.randrange(-900, 900), rng.random() < 0.3) for _ in range(ns)]
        kw = {k: [(rng.randrange(-900, 900), rng.randrange(-900, 900)) for _ in range(rng.randrange(0, 6))]
              for k in ('mansion', 'outpost', 'monument', 'village', 'ancient_city', 'ruined_portal', 'shipwreck', 'ocean_ruin')}
        kw['bastion'] = [(rng.randrange(-100, 100), rng.randrange(-100, 100)) for _ in range(rng.randrange(0, 4))]
        kw['fortress'] = [(rng.randrange(-100, 100), rng.randrange(-100, 100)) for _ in range(rng.randrange(0, 3))]
        lay = layout(trial, slots=slots, **kw)
        for board in ('overall', 'control'):
            e = o.at_center(lay, G0, board)
            bf = brute_force_assignments(lay, G0, profile, tb, 'overall' if board == 'overall' else 'control')
            if e is None:
                assert bf is None
                continue
            assert bf['primary'] == (e['numerator'], e['passed'], e['votes'], e['keys'])
            assert bf['distance'] == e['distance']
            assert bf['slot_lists'] == tuple(tuple(e['lists'][P.TYPES.index(t)]) for t in P.SLOT_TYPES)
            checked += 1
    assert checked >= 40
