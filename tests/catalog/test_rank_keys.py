"""Exact mixed numeric ordering when integer ranks avoid Fraction allocation."""
from decimal import Decimal
from fractions import Fraction
from itertools import product

import pytest

from seed_search.catalog.harvest import _validate_rank


def test_mixed_rank_order_matches_fraction_reference():
    values = [-(2**100), -(2**63), -1, 0, 1, 2**53 + 1, 2**100,
              {'numerator': 1, 'denominator': 3},
              {'numerator': 6, 'denominator': 3},
              {'numerator': -(2**101), 'denominator': 2},
              {'decimal': '0.3333333333333333333333333333333333333'},
              {'decimal': '9007199254740993.0'}, {'decimal': '-0.001'}, '0', 'abc']

    def reference(item):
        if type(item) is int: return 0, Fraction(item, 1)
        if isinstance(item, str): return 1, item
        if 'decimal' in item: return 0, Fraction(Decimal(item['decimal']))
        return 0, Fraction(item['numerator'], item['denominator'])

    for a, b in product(values, repeat=2):
        actual_a, actual_b = _validate_rank([a, 'tie']), _validate_rank([b, 'tie'])
        expected_a, expected_b = (reference(a), (1, 'tie')), (reference(b), (1, 'tie'))
        assert (actual_a < actual_b, actual_a == actual_b, actual_a > actual_b) == (
            expected_a < expected_b, expected_a == expected_b, expected_a > expected_b)


@pytest.mark.parametrize('item', [True, False, 1.0, float('nan'), None, [],
    {'numerator': True, 'denominator': 1}, {'numerator': 1, 'denominator': False},
    {'numerator': 1, 'denominator': 0}, {'decimal': '-0.0'}, {'decimal': 'NaN'}])
def test_malformed_rank_still_rejected(item):
    with pytest.raises(ValueError): _validate_rank([item])
