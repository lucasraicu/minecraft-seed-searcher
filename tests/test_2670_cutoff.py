"""C3: the v3 score ceiling used by the native cutoff exits.

The three coarse exits of the unrefined v3 path prune a seed or cell only when even its best
possible score stays strictly below the cutoff. The bound above the native core is derived here
from the Python scoring (luxuries with the variety bonus, optional awards outside the native
core, hub, Nether core, scenic pair, village spread and treasure Bastion): 625 under 26.70
(Ice Caves adds a luxury) and 600 under 26.52.

Checks: the compiled value (packaged and freshly built modules), the shared exit predicate on
constructed states across the old 600-625 gap, that every exit uses it, and natural seeds with
the cutoff at a real score S and one point either side, against the no-cutoff output filtered at
that cutoff, on both the unrefined grid and the production refined path.
"""
import re
from pathlib import Path

import pytest

from seed_search.profile import LEGACY_PROFILE, loaded_profile
from seed_search.realm.blueprint import DYNAMIC_V3_LUXURIES, dynamic_v3_score
from seed_search.realm.config import dynamic_v3_blueprint_config
from seed_search.realm.native_batch import METRICS, Prototype

ROOT = Path(__file__).resolve().parents[1]
PROFILE = loaded_profile()
ICE_CAVES_ACTIVE = PROFILE == 'bedrock-26.70'  # Ice Caves exist (and score) only in the 26.70 table
EXPECTED = 600 if PROFILE == LEGACY_PROFILE else 625
V2_BOUND = 389
# Seeds that hold candidates in the C0 20M rehearsal (26.70), plus non-candidates.
SEEDS = ['-2141642412746443824', '-3524204953855383735', '-4244002382487708455', '-4550089215355398641',
         '-4983033402348426277', '-5005677321995637168', '-5372765600968863012', '-6620803186826842591',
         '-7124282738288892536', '-7149491891033172604', '-721403811374782215', '-7600317637986329002',
         '-7776122825673306118', '-7812313872397135582', '-8282482395026432135', '-9190919319305809400',
         '-998562694837519829', '2097271874260972315', '2193657833129296644', '2830061355939130033',
         '4190034866190938391', '4744169492885798784', '5748050164096139150', '7408231549408194287',
         '7552496131050315362', '7730420428242870449', '836108021475490257', '8640322235975169469',
         '9026884989514898250', '0', '1', '2', '3']


def derived_bound():
    """Maximum v3 score above the native core, from the Python scoring function."""
    luxuries = [members[0] for _, members in DYNAMIC_V3_LUXURIES] + (['ice_caves'] if ICE_CAVES_ACTIVE else [])
    luxury = dynamic_v3_score({}, luxuries)[0]
    # Jungle temple is part of the native core; the other optional awards are not.
    optional = dynamic_v3_score({}, (), optional_counts={'swamp_hut': 9, 'trail_ruins': 9, 'igloo': 9,
                                                         'ocean_ruin': 9, 'buried_treasure': 9})[0]
    extras = dynamic_v3_score({}, (), hub=10**6, scenic=1, village_spread=1, treasure_bastion=1,
                              nether_core=10**6)[0]
    return luxury, optional, extras


def test_derived_bound_matches_the_profile():
    luxury, optional, extras = derived_bound()
    assert (optional, extras) == (200, 135)
    assert luxury == (290 if ICE_CAVES_ACTIVE else 265)
    assert luxury + optional + extras == EXPECTED


@pytest.fixture(scope='module')
def fresh_module(tmp_path_factory):
    from scripts.build_blueprint_batch import build
    path = tmp_path_factory.mktemp('cutoff-native')
    build(path)
    return Prototype(path, dynamic_v3_blueprint_config()).lib


def modules(fresh_module):
    import seed_search._blueprint_batch as packaged
    return {'packaged': packaged.lib, 'fresh': fresh_module}


def test_compiled_bound_equals_the_derived_bound(fresh_module):
    luxury, optional, extras = derived_bound()
    for name, lib in modules(fresh_module).items():
        assert lib.nb_v3_above_core_max() == luxury + optional + extras == EXPECTED, name


@pytest.mark.parametrize('core', [0, 37, 410])
def test_exit_predicate_keeps_equality_and_the_old_gap(fresh_module, core):
    for name, lib in modules(fresh_module).items():
        for cutoff in (core + 599, core + 600, core + 601, core + 612, core + 624, core + 625, core + 626, core + 700):
            assert lib.nb_dynamic_coarse_prunes(1, core, cutoff) == int(core + EXPECTED < cutoff), (name, cutoff)
            assert lib.nb_dynamic_coarse_prunes(0, core, cutoff) == int(core + V2_BOUND < cutoff), (name, cutoff)
        # The old 600 bound pruned states that can still reach the cutoff under 26.70.
        if EXPECTED == 625:
            assert not lib.nb_dynamic_coarse_prunes(1, core, core + 601)
            assert not lib.nb_dynamic_coarse_prunes(1, core, core + 625)
        assert not lib.nb_dynamic_coarse_prunes(1, core, core + EXPECTED)
        assert lib.nb_dynamic_coarse_prunes(1, core, core + EXPECTED + 1)


def test_every_coarse_exit_uses_the_shared_predicate():
    source = (ROOT / 'native/blueprint_dynamic.inc').read_text()
    body = source[source.index('static int nb_eval_dynamic('):]
    assert len(re.findall(r'nb_dynamic_coarse_prunes\(is_v3,\s*(?:max_core|cell_core),\s*w->p->cutoff_score\)', body)) == 3
    assert not re.search(r'is_v3\s*\?\s*600\b', source)
    assert not re.search(r'max_potential|cell_max_potential', body)


def _anchors(batch):
    def strip(value):
        if isinstance(value, dict):
            return {k: strip(v) for k, v in value.items() if k not in METRICS}
        if isinstance(value, list):
            return [strip(v) for v in value]
        return value
    return {(r['seed'], a['id']): strip(a) for r in batch.records() for a in r.get('anchors', [])}


@pytest.fixture(scope='module')
def prototype():
    return Prototype(None, dynamic_v3_blueprint_config())


@pytest.mark.parametrize('refine', [False, True], ids=['unrefined-grid', 'production-refined'])
def test_natural_cutoffs_equal_the_filtered_oracle(prototype, refine):
    with prototype.sweep(SEEDS, 4, refine_centers=refine) as batch:
        oracle = _anchors(batch)
    scores = sorted({a['baseline_score'] for a in oracle.values()})
    assert len(scores) >= 5, scores
    for score in (scores[0], scores[len(scores) // 2], scores[-1]):
        for cutoff in (score - 1, score, score + 1):
            with prototype.sweep(SEEDS, 4, refine_centers=refine, cutoff_score=cutoff) as batch:
                kept = _anchors(batch)
            expected = {k: v for k, v in oracle.items() if v['baseline_score'] >= cutoff}
            assert kept == expected, (refine, cutoff)
