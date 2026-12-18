"""Fixed clustering policy: types, categories, targets, keys, percentiles and total orders.

Everything here is integer arithmetic. Keys pack (votes, counts in priority order) into one
uint64 so that integer order equals the lexicographic (votes, counts) order. Counts are never
capped: a count outside 0..255 raises instead of saturating.
"""
import hashlib
import json

import numpy as np

POLICY_VERSION = 'clustering-policy-v1'
TIE_ORDER_VERSION = 'clustering-ties-v1'

# 14 types in table order. Bastion and Fortress positions are Nether block coordinates.
TYPES = ('mansion', 'outpost', 'monument', 'village', 'desert_pyramid', 'ancient_city',
         'bastion', 'fortress', 'ruined_portal', 'shipwreck', 'swamp_hut', 'igloo',
         'ocean_ruin', 'jungle_temple')
NETHER_TYPES = ('bastion', 'fortress')
SLOT_TYPES = ('desert_pyramid', 'swamp_hut', 'igloo', 'jungle_temple')

# (name, types in priority order, integer weight, votes needed for a strict majority)
CATEGORIES = (
    ('rare', ('mansion', 'outpost', 'monument'), 30),
    ('starter', ('village', 'desert_pyramid'), 25),
    ('underground', ('ancient_city',), 20),
    ('nether', ('bastion', 'fortress'), 15),
    ('exploration', ('ruined_portal', 'shipwreck', 'swamp_hut', 'igloo', 'ocean_ruin', 'jungle_temple'), 10),
)
CATEGORY_NAMES = tuple(c[0] for c in CATEGORIES)
CATEGORY_TYPES = {c[0]: c[1] for c in CATEGORIES}
WEIGHTS = tuple(c[2] for c in CATEGORIES)
MAJORITY = {c[0]: len(c[1]) // 2 + 1 for c in CATEGORIES}
OVERALL_GATE = 4

BOARDS = ('overall',) + CATEGORY_NAMES
CAPACITY = {'overall': 1000, **{c: 100 for c in CATEGORY_NAMES}}
CONTROL_CAPACITY = 100

PROFILES = {
    'initial': dict(mansion=2, outpost=2, monument=2, village=8, desert_pyramid=2, ancient_city=3,
                    bastion=2, fortress=1, ruined_portal=8, shipwreck=4, swamp_hut=1, igloo=1,
                    ocean_ruin=2, jungle_temple=1),
    'trial': dict(mansion=4, outpost=4, monument=17, village=16, desert_pyramid=2, ancient_city=30,
                  bastion=3, fortress=1, ruined_portal=12, shipwreck=30, swamp_hut=1, igloo=1,
                  ocean_ruin=43, jungle_temple=1),
}

# One 32-block grid of 62 x 62 centers; half-open 2,048 Overworld and linked 1,024 Nether windows.
GRID_N = 62
GRID_ORIGIN = -976
GRID_STEP = 32
GRID_SIZE = GRID_N * GRID_N
OW_HALF = 1024
NETHER_HALF_SCALED = 4096  # Nether half-width 512 in Nether blocks, compared as 8*x
DISCOVERY = {'overworld': (-2000, 2000), 'nether': (-634, 634)}

FIELD_BITS = 8
FIELD_MAX = (1 << FIELD_BITS) - 1
VOTE_SHIFT = 48


class CountOverflow(ValueError):
    pass


def targets(profile):
    if profile not in PROFILES:
        raise ValueError(f'Unknown target profile {profile!r}; choose initial or trial')
    return dict(PROFILES[profile])


def encode(votes, counts):
    if not 0 <= votes <= len(counts) <= 6:
        raise ValueError('Invalid vote or field count')
    key = votes << VOTE_SHIFT
    for i, c in enumerate(counts):
        if type(c) is not int and not isinstance(c, np.integer) or not 0 <= c <= FIELD_MAX:
            raise CountOverflow(f'Count {c!r} outside the validated 0..{FIELD_MAX} key range')
        key |= int(c) << (40 - FIELD_BITS * i)
    return key


def decode(category, key):
    n = len(CATEGORY_TYPES[category])
    return key >> VOTE_SHIFT, tuple((key >> (40 - FIELD_BITS * i)) & FIELD_MAX for i in range(n))


def category_key(category, counts, tgt):
    """counts: mapping type -> assigned count (uncapped)."""
    types = CATEGORY_TYPES[category]
    values = [counts[t] for t in types]
    votes = sum(v >= tgt[t] for t, v in zip(types, values))
    return encode(votes, values)


def votes_of(key):
    return key >> VOTE_SHIFT


def passes(category, key):
    return votes_of(key) >= MAJORITY[category]


def center(grid):
    i, j = divmod(grid, GRID_N)
    return GRID_ORIGIN + GRID_STEP * i, GRID_ORIGIN + GRID_STEP * j


def in_window(kind, x, z, X, Z):
    if kind in NETHER_TYPES:
        return X - NETHER_HALF_SCALED <= 8 * x < X + NETHER_HALF_SCALED and \
            Z - NETHER_HALF_SCALED <= 8 * z < Z + NETHER_HALF_SCALED
    return X - OW_HALF <= x < X + OW_HALF and Z - OW_HALF <= z < Z + OW_HALF


def distance(kind, x, z, X, Z):
    if kind in NETHER_TYPES:
        return (8 * x - X) ** 2 + (8 * z - Z) ** 2
    return 16 * ((x - X) ** 2 + (z - Z) ** 2)


class ReferenceTable:
    """Frozen sorted reference keys per category. 2L+E uses two binary searches."""

    def __init__(self, keys, identity):
        if set(keys) != set(CATEGORY_NAMES):
            raise ValueError('Reference table needs all five categories')
        self.keys = {}
        sizes = set()
        for c in CATEGORY_NAMES:
            a = np.asarray(keys[c], dtype=np.uint64)
            if a.ndim != 1 or a.size == 0 or np.any(a[1:] < a[:-1]):
                raise ValueError(f'Reference keys for {c} must be a nonempty sorted vector')
            self.keys[c] = np.ascontiguousarray(a)
            sizes.add(a.size)
        if len(sizes) != 1:
            raise ValueError('All categories must have the same reference count')
        self.n = sizes.pop()
        self.identity = dict(identity)
        self.digest = table_digest(self.keys)

    def twice_rank(self, category, key):
        a = self.keys[category]
        k = np.uint64(key)
        return int(np.searchsorted(a, k, 'left')) + int(np.searchsorted(a, k, 'right'))

    def percent(self, twice_rank):
        return 100.0 * twice_rank / (2 * self.n)


def table_digest(keys):
    h = hashlib.sha256()
    for c in CATEGORY_NAMES:
        a = np.asarray(keys[c], dtype='<u8')
        h.update(c.encode() + b'\0' + len(a).to_bytes(8, 'little') + a.tobytes())
    return h.hexdigest()


def numerator(twice_ranks):
    return sum(w * r for w, r in zip(WEIGHTS, twice_ranks))


def overall_order(entry):
    """Sort key, smaller is better. entry fields: numerator, passed, votes, keys(5), distance,
    low32, X, Z and optional lists (sorted (x,z) lists per type in table order)."""
    return (-entry['numerator'], -entry['passed'], -entry['votes'], *(-k for k in entry['keys']),
            entry['distance'], entry['low32'], entry['x'], entry['z'], entry.get('lists', ()))


def specialist_order(entry):
    return (-entry['key'], entry['distance'], entry['low32'], entry['x'], entry['z'], entry.get('lists', ()))


def order_for(board):
    return overall_order if board in ('overall', 'control') else specialist_order


def policy_identity(profile):
    return {'version': POLICY_VERSION, 'tie_order': TIE_ORDER_VERSION, 'profile': profile,
            'targets': targets(profile), 'weights': dict(zip(CATEGORY_NAMES, WEIGHTS)),
            'majority': MAJORITY, 'overall_gate': OVERALL_GATE, 'capacity': CAPACITY,
            'control_capacity': CONTROL_CAPACITY, 'key_encoding': {'field_bits': FIELD_BITS, 'vote_shift': VOTE_SHIFT},
            'geometry': {'grid_n': GRID_N, 'origin': GRID_ORIGIN, 'step': GRID_STEP, 'ow_half': OW_HALF,
                         'nether_half_scaled': NETHER_HALF_SCALED, 'discovery': DISCOVERY}}


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'))


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()
