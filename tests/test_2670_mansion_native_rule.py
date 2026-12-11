"""Native Mansion rule (Bedrock 26.70, track C M1).

* dark_forest_y63 (policy zero-init) reproduces the pre-change native output
  bit for bit; the digests below were taken from a build of 8b7ffbb.
* game_viability counts every isViableStructurePos-accepted Mansion, also when
  its Y=63 biome is not Dark Forest (hillside caves, Pale Garden).
* Under the game rule the Overworld generator is fully seeded before nb_pair,
  whatever worker history precedes a seed (cold worker, early rejects).
"""
import hashlib
import json
import os

import pytest

from seed_search.realm.config import dynamic_v3_blueprint_config
from seed_search.realm import native_batch
from seed_search.realm.native_batch import Prototype, seeds_np

pytestmark = pytest.mark.skipif(os.environ.get('SEED_SEARCH_BEDROCK_PROFILE') != '26.70',
                                reason='26.70 native Mansion rule')

DARK_Y63, GAME = 0, 1

# Leaderboard of the 26.70 acceptance rehearsal (a7b632f, 20M seeds).
LEADERS = [int(s) for s in (
    '-7776122825673306118 -7124282738288892536 -4550089215355398641 -721403811374782215 '
    '2097271874260972315 9026884989514898250 4190034866190938391 -9190919319305809400 '
    '7730420428242870449 -4983033402348426277 -3524204953855383735 -7600317637986329002 '
    '4744169492885798784 -998562694837519829 -7812313872397135582 -7149491891033172604 '
    '7408231549408194287 2830061355939130033 -6620803186826842591 7552496131050315362 '
    '5748050164096139150 8640322235975169469 -5005677321995637168 -2141642412746443824 '
    '-5372765600968863012 -8282482395026432135 836108021475490257 -4244002382487708455 '
    '2193657833129296644').split()]

# Natural seeds whose only viable Mansion in [-2000,1999]^2 has a non-Dark-Forest
# Y=63 biome: (seed, Mansion start, Y=63 biome name).
HILLSIDE = (5780976786115285109, (312, -664), 'lush_caves')
PALE = (4784358843064175824, (1304, 1592), 'pale_garden')

# Old-rule reference: 8b7ffbb packaged build, 26.70 profile, one thread.
# name -> (results, anchors, diag counters, sha256 of the raw anchor rows)
REFERENCE = {
    'leaders_survivors_refined': (29, 29, [29] * 12,
                                  '403beb21fd028959621c18c34d70ed789a6cbc7efd2c7945f5b930b4eab4105a'),
    'leaders_full': (29, 29, [29] * 12,
                     '001d65556e7af7d842cdb7def67c5dc09c7512cac6b36e29683a0b6ff21f0e42'),
    'v3_random_survivors': (0, 0, [4096, 1155, 585, 160, 136, 98, 0, 0, 0, 0, 0, 0],
                            '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'),
    'v3_random_full': (512, 0, [512, 139, 64, 19, 457, 13, 0, 0, 0, 0, 0, 0],
                       '0ad815107e25d7e62c328bbcfb7757f7eec658cd543c312a7c8ef7b966581c2e'),
    'fixtures': (8, 2, [8, 7, 7, 5, 7, 4, 4, 3, 3, 3, 2, 2],
                 'c0b509b0f2291b26bb0875aea9717e477c580f1a90dc4ff83f9716bea1f9a672'),
}


def _prototype(rule, directory=None, cfg=None):
    p = Prototype(directory, cfg or dynamic_v3_blueprint_config())
    p.policy.mansion_rule = rule  # sweep() copies this policy per call
    return p


def _anchor_row(a):
    o = a.observations[0]
    ids = [o.mansion_ids[i] for i in range(o.viable.n)] if o.full and o.mansion_ids else []
    return [a.x, a.z, a.score, a.count_missing, a.biome_mask, a.biome_n, a.radial_key,
            a.centroid_x, a.centroid_z, a.centroid_score, a.stronghold_count, a.hub_bonus, a.bonus_total,
            a.refinement_grid_step, a.refinement_coarse_points, a.refinement_fine_points,
            o.viable.n, ids, [[a.observations[k].viable.n, a.observations[k].floor.n] for k in range(13)]]


def _rows(batch):
    out = []
    for i in range(batch.pointer.result_count):
        r = batch.pointer.results[i]
        out.append([str(r.seed), [_anchor_row(r.anchors[j]) for j in range(r.nanchors)]])
    return out


def _sweep(p, seeds, **kw):
    """Raw rows and diag counters of one sweep (one worker at threads=1)."""
    p.lib.nb_diag_reset()
    with p.sweep(seeds, threads=1, **kw) as b:
        rows = _rows(b)
    d = p.ffi.new('uint64_t[12]')
    p.lib.nb_diag_get(d)
    return rows, list(d)


def _digest(rows):
    return hashlib.sha256(json.dumps(rows, separators=(',', ':')).encode()).hexdigest()


def _scenario(name):
    rnd = [int(s) for s in seeds_np(0, 1024, 2026121001)]
    return {
        'leaders_survivors_refined': (LEADERS, dict(retention='survivors', refine_centers=True)),
        'leaders_full': (LEADERS, dict(retention='full')),
        'v3_random_survivors': ([int(s) for s in seeds_np(0, 4096, 2026121002)], dict(retention='survivors')),
        'v3_random_full': (rnd[:512], dict(retention='full')),
    }[name]


FIXTURES = [(0, 0, m) for m in (-1, 0, 26, 27, 1, 5, 12, 28)]


@pytest.mark.parametrize('name', sorted(REFERENCE))
def test_old_rule_is_bit_identical_to_pre_change_build(name):
    p = _prototype(DARK_Y63)
    assert p.policy.mansion_rule == DARK_Y63
    if name == 'fixtures':
        p.lib.nb_diag_reset()
        rows = []
        for f in FIXTURES:
            with p.sweep([12345], threads=1, fixtures=[f]) as b:
                rows += _rows(b)
        d = p.ffi.new('uint64_t[12]')
        p.lib.nb_diag_get(d)
        diag = list(d)
    else:
        seeds, kw = _scenario(name)
        rows, diag = _sweep(p, seeds, **kw)
    n, anchors, ref_diag, sha = REFERENCE[name]
    assert (len(rows), sum(len(a) for _, a in rows), _digest(rows)) == (n, anchors, sha)
    if name == 'v3_random_survivors':
        # M3f moves Stronghold discovery after Outpost, Pyramid and Ancient City.
        # Only the Stronghold and Outpost stage diagnostics can change here.
        assert diag[:4] == ref_diag[:4] and diag[6:] == ref_diag[6:]
        assert 0 < diag[4] < diag[5] <= diag[3]
        assert diag[4] < ref_diag[4] and diag[5] >= ref_diag[5]
    else:
        assert diag == ref_diag


@pytest.mark.parametrize('value,expected', [(None, DARK_Y63), ('dark_forest_y63', DARK_Y63),
                                            ('game_viability', GAME), ('bogus', ValueError)])
def test_policy_marshalling(monkeypatch, value, expected):
    # Config validation of the key is the Python track's; isolate the native marshalling.
    monkeypatch.setattr(native_batch, 'validate_config', lambda cfg: None)
    cfg = dynamic_v3_blueprint_config()
    if value is None:
        cfg['structures'].pop('mansion_rule', None)  # absent key: the historical rule
    else:
        cfg['structures']['mansion_rule'] = value
    if expected is ValueError:
        with pytest.raises(ValueError, match='Mansion rule'):
            Prototype(None, cfg)
    else:
        assert Prototype(None, cfg).policy.mansion_rule == expected


@pytest.mark.parametrize('case', [HILLSIDE, PALE], ids=['hillside_dark_forest', 'pale_garden'])
def test_game_rule_counts_viable_mansion_without_dark_forest_at_y63(case):
    from seed_search.backend import Backend, biome_name
    seed, start, y63 = case
    with Backend(seed) as be:
        viable = be.structures('mansion', (-2000, -2000, 1999, 1999), viable=True)
        assert [tuple(v) for v in viable] == [start]
        assert biome_name(be.biome(start[0], 63, start[1])) == y63
    # diag[3]: seeds passing the macro Mansion count (nb_dynamic_count on mansion_ids).
    _, old = _sweep(_prototype(DARK_Y63), [seed], retention='survivors')
    _, game = _sweep(_prototype(GAME), [seed], retention='survivors')
    assert old[3] == 0 and game[3] == 1
    _, game_full = _sweep(_prototype(GAME), [seed], retention='full')
    assert game_full[3] == 1


def test_game_rule_fixture_counts_pale_y63_mansions_through_anchor_path():
    """Fixture slot 27 turns every fixture Mansion's Y=63 biome into Pale Garden.
    The old rule loses the anchor; the game rule keeps the Dark Forest anchor's
    centre, score, centroid and radial key (count, centroid, radial, events)."""
    rows = {}
    for rule in (DARK_Y63, GAME):
        p = _prototype(rule)
        for missing in (-1, 27):
            with p.sweep([12345], threads=1, fixtures=[(0, 0, missing)]) as b:
                rows[rule, missing] = _rows(b)[0][1]
    dark_ids = {a[17][0] for a in rows[DARK_Y63, -1]}
    assert rows[DARK_Y63, -1] and rows[DARK_Y63, 27] == []
    assert rows[GAME, -1] == rows[DARK_Y63, -1]
    pale = rows[GAME, 27]
    assert len(pale) == len(rows[DARK_Y63, -1]) and {a[17][0] for a in pale} != dark_ids
    strip = lambda anchors: [a[:17] + a[18:] for a in anchors]  # drop the informational Y=63 ids
    assert strip(pale) == strip(rows[DARK_Y63, -1])


@pytest.mark.parametrize('refine', [False, True], ids=['unrefined', 'refined'])
def test_new_rule_stronghold_deferral_after_ancient_city(refine):
    def run(p, seed, retention, **kwargs):
        p.lib.nb_diag_reset()
        with p.sweep([seed], threads=1, retention=retention, refine_centers=refine, **kwargs) as batch:
            row = batch.pointer.results[0] if batch.pointer.result_count else None
            anchors = [] if row is None else [_anchor_row(row.anchors[i]) for i in range(row.nanchors)]
            discovery = None if row is None else int(row.discovery.n)
        counters = p.ffi.new('uint64_t[12]')
        p.lib.nb_diag_get(counters)
        return anchors, discovery, list(counters)

    # New M2 candidate in the canonical 1M window. The old rule rejects it.
    new_seed = 3286420684344501695
    old, _, _ = run(_prototype(DARK_Y63), new_seed, 'survivors')
    p = _prototype(GAME)
    compact, compact_discovery, diag = run(p, new_seed, 'survivors')
    full, full_discovery, _ = run(p, new_seed, 'full')
    assert not old and compact and compact == full
    assert compact_discovery == full_discovery and compact_discovery > 0
    assert diag[3:6] == [1, 1, 1]

    # Pale Garden witnesses are admitted, but a missing City must short-circuit
    # before Stronghold discovery only on the survivor path. Full retains it.
    missing_city_and_dark_y63 = (1 << 4) | (1 << 27)
    fixture = dict(fixtures=[(0, 0, -1)], fixture_masks=[missing_city_and_dark_y63])
    compact, _, diag = run(p, 12345, 'survivors', **fixture)
    full, discovery, _ = run(p, 12345, 'full', **fixture)
    assert compact == full == []
    assert diag[3:6] == [1, 0, 1]
    assert discovery == 2


def _per_seed(p, seeds, **kw):
    rows, diag = [], [0] * 12
    for s in seeds:
        r, d = _sweep(p, [s], **kw)
        rows += r
        diag = [x + y for x, y in zip(diag, d)]
    return rows, diag


# Cold worker starts on a seed that reaches nb_pair; then early rejects
# interleaved with seeds that reach nb_pair and with anchored leaders.
MIXED = [HILLSIDE[0], *[int(s) for s in seeds_np(0, 24, 2026121004)], PALE[0], *LEADERS[:3],
         *[int(s) for s in seeds_np(24, 16, 2026121004)], -6037411633544026721, LEADERS[3]]


@pytest.mark.parametrize('retention', ['survivors', 'full'])
def test_game_rule_seeding_is_independent_of_worker_history(retention):
    p = _prototype(GAME)
    batch, diag = _sweep(p, MIXED, retention=retention)
    fresh, fresh_diag = _per_seed(p, MIXED, retention=retention)
    assert batch == fresh and diag == fresh_diag
    # The mix really exercises both paths: early rejects and nb_pair entrants.
    assert 0 < diag[2] < diag[0] and diag[3] >= 3
    assert sum(len(a) for _, a in batch) == 4


def test_game_rule_survivor_path_matches_fully_seeded_full_retention():
    """Full retention seeds the whole generator up front (applySeed); the compact
    survivor path relies on the preflight/audit seeding. A worker that is never
    fully seeded is wrong in the same way for every seed, so worker-history
    equality alone cannot see it; this cross-check can."""
    p = _prototype(GAME)
    survivors, _ = _sweep(p, MIXED, retention='survivors')
    full, _ = _sweep(p, MIXED, retention='full')
    assert len(survivors) == 4 and survivors == [r for r in full if r[1]]


@pytest.fixture(scope='module')
def preflight_disabled_build(tmp_path_factory):
    from scripts.build_blueprint_batch import build
    path = tmp_path_factory.mktemp('mansion-rule-no-preflight')
    build(path, dynamic_preflight=False)
    return path


@pytest.mark.parametrize('retention', ['survivors', 'full'])
def test_game_rule_seeding_without_preflight(preflight_disabled_build, retention):
    p = _prototype(GAME, preflight_disabled_build)
    batch, diag = _sweep(p, MIXED, retention=retention)
    fresh, fresh_diag = _per_seed(p, MIXED, retention=retention)
    assert batch == fresh and diag == fresh_diag


def test_game_rule_final_centres_do_not_depend_on_the_preflight(preflight_disabled_build):
    """The preflight narrows the inventory envelope, which may move the coarse
    event-cell centroid diagnostics, never the refined centre, score or radial key."""
    final = lambda rows: [[s, [a[:3] + a[6:7] for a in anchors]] for s, anchors in rows]
    disabled, _ = _sweep(_prototype(GAME, preflight_disabled_build), MIXED, retention='survivors', refine_centers=True)
    packaged, _ = _sweep(_prototype(GAME), MIXED, retention='survivors', refine_centers=True)
    assert len(packaged) == 4 and final(disabled) == final(packaged)
