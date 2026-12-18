"""Test-only hand layouts and reference tables. Never production-eligible."""
from . import policy as P
from .oracle import POINT_KINDS, Layout

TEST_ONLY = {'test_only': True, 'production_eligible': False}


def layout(low32=1, slots=(), **points):
    unknown = set(points) - set(POINT_KINDS)
    if unknown:
        raise ValueError(f'Unknown kinds {sorted(unknown)}')
    return Layout(low32, {k: tuple(points.get(k, ())) for k in POINT_KINDS}, tuple(slots))


def table(**keys):
    """Reference table from explicit key lists; missing categories get a single zero key."""
    full = {c: sorted(keys.get(c, [0])) for c in P.CATEGORY_NAMES}
    return P.ReferenceTable(full, dict(TEST_ONLY, method='hand-fixture'))


def ladder(category, n, top_votes=None):
    """n distinct keys spread over every vote level, for smooth hand percentiles."""
    width = len(P.CATEGORY_TYPES[category])
    out = []
    for k in range(n):
        votes = k * (width + 1) // n if top_votes is None else min(top_votes, k * (width + 1) // n)
        out.append(P.encode(votes, [k % 200] + [0] * (width - 1)))
    return sorted(out)
