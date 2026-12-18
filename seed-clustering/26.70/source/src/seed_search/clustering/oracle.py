"""Independent Python reference for the six boards, the control order and calibration keys.

It shares no algorithm with the native scanner: window counts come from direct membership of
every position at every center, and shared temple slots are resolved by enumerating every
feasible count tuple (Pyramid, Hut, Igloo, Jungle) including unassigned slots. Small fixtures
can additionally enumerate every physical role assignment. Use it for hand cases and bounded
samples only; it is far too slow for scans.
"""
from dataclasses import dataclass, field
from functools import lru_cache
import itertools

import numpy as np

from . import policy as P

POINT_KINDS = ('mansion', 'outpost', 'monument', 'village', 'ancient_city', 'bastion', 'fortress',
               'ruined_portal', 'shipwreck', 'ocean_ruin')
_GX = np.array([P.center(g)[0] for g in range(P.GRID_SIZE)], dtype=np.int64)
_GZ = np.array([P.center(g)[1] for g in range(P.GRID_SIZE)], dtype=np.int64)


@dataclass(frozen=True)
class Layout:
    low32: int
    points: dict            # kind -> tuple of (x, z) block coordinates (Nether kinds in Nether blocks)
    slots: tuple = ()       # tuple of (x, z, basement) shared temple slots
    extras: dict = field(default_factory=dict)

    def __post_init__(self):
        if set(self.points) != set(POINT_KINDS):
            raise ValueError('Layout needs every point kind')
        if not 0 <= self.low32 < 1 << 32:
            raise ValueError('low32 out of range')


def _members(kind, pts, grids=None):
    """Window membership of every position at every center (rows: grids, default all)."""
    rows = P.GRID_SIZE if grids is None else len(grids)
    if not pts:
        return np.zeros((rows, 0), dtype=bool)
    a = np.array(pts, dtype=np.int64)
    if kind in P.NETHER_TYPES:
        x, z, half = 8 * a[:, 0], 8 * a[:, 1], P.NETHER_HALF_SCALED
    else:
        x, z, half = a[:, 0], a[:, 1], P.OW_HALF
    X, Z = (_GX[:, None], _GZ[:, None]) if grids is None else (_GX[grids][:, None], _GZ[grids][:, None])
    return (X - half <= x) & (x < X + half) & (Z - half <= z) & (z < Z + half)


@lru_cache(maxsize=None)
def _tuples(s):
    """Every (pyramid, hut, igloo, jungle) count tuple with sum <= s."""
    rows = [t for t in itertools.product(range(s + 1), repeat=4) if sum(t) <= s]
    return np.array(rows, dtype=np.int64).reshape(-1, 4)


def _enc(votes, fields):
    key = votes.astype(np.uint64) << np.uint64(P.VOTE_SHIFT)
    for i, f in enumerate(fields):
        f = np.asarray(f, dtype=np.int64)
        if np.any(f < 0) or np.any(f > P.FIELD_MAX):
            raise P.CountOverflow('Count outside the validated key range')
        key = key | (f.astype(np.uint64) << np.uint64(40 - P.FIELD_BITS * i))
    return key


class Oracle:
    def __init__(self, profile, table):
        self.profile = profile
        self.t = P.targets(profile)
        self.table = table
        self._cache = {}

    def twice(self, category, keys):
        a = self.table.keys[category]
        k = np.asarray(keys, dtype=np.uint64)
        return np.searchsorted(a, k, 'left').astype(np.int64) + np.searchsorted(a, k, 'right').astype(np.int64)

    # ---- allocation at one center -------------------------------------------------
    def _alloc(self, c):
        """Best tuples at a center with counts c (dict): overall (gate >= 4), control (no gate),
        and the Starter and Exploration specialists (own key only).

        Rare, Underground and Nether are fixed at a center, so the argmax depends only on the
        counts below and on how many of Starter/Exploration must pass (4 - fixed passes).
        """
        ck = (c['village'], c['S'], c['B'], c['ruined_portal'], c['shipwreck'], c['ocean_ruin'])
        best = self._cache.get(ck)
        if best is None:
            best = self._cache[ck] = self._alloc_counts(c)
        need = P.OVERALL_GATE - c['fixed_pass']
        out = {'starter': best['starter'], 'exploration': best['exploration']}
        for mode, k in (('control', 0), ('overall', max(need, 0))):
            b = best['need'][k] if k <= 2 else None
            out[mode] = None if b is None else dict(b, passed=b['pass2'] + c['fixed_pass'], votes=b['votes2'] + c['fixed_votes'])
        return out

    def _alloc_counts(self, c):
        t = self.t
        tup = _tuples(c['S'])
        tup = tup[tup[:, 2] <= c['B']]
        py, h, i, j = tup.T
        n, v = len(tup), c['village']
        s_votes = int(v >= t['village']) + (py >= t['desert_pyramid']).astype(np.int64)
        s_key = _enc(s_votes, [np.full(n, v), py])
        e_votes = (int(c['ruined_portal'] >= t['ruined_portal']) + int(c['shipwreck'] >= t['shipwreck']) +
                   int(c['ocean_ruin'] >= t['ocean_ruin']) + (h >= t['swamp_hut']).astype(np.int64) +
                   (i >= t['igloo']) + (j >= t['jungle_temple']))
        e_key = _enc(e_votes, [np.full(n, c['ruined_portal']), np.full(n, c['shipwreck']), h, i,
                               np.full(n, c['ocean_ruin']), j])
        s_two, e_two = self.twice('starter', s_key), self.twice('exploration', e_key)
        pass2 = (s_votes >= P.MAJORITY['starter']).astype(np.int64) + (e_votes >= P.MAJORITY['exploration'])
        votes2 = s_votes + e_votes
        num = P.WEIGHTS[1] * s_two + P.WEIGHTS[4] * e_two
        # lexsort: the last key is primary; larger is better, so sort ascending on negatives.
        order = np.lexsort((_neg(e_key), _neg(s_key), -votes2, -pass2, -num))
        need = []
        for k in range(3):
            sel = order[pass2[order] >= k]
            if not len(sel):
                need.append(None)
                continue
            q = int(sel[0])
            need.append(dict(alloc=tuple(int(x) for x in tup[q]), s_key=int(s_key[q]), e_key=int(e_key[q]),
                             s_two=int(s_two[q]), e_two=int(e_two[q]), pass2=int(pass2[q]), votes2=int(votes2[q])))
        q = int(np.argmax(np.where((h == 0) & (i == 0) & (j == 0), s_key, 0)))
        starter = dict(alloc=tuple(int(x) for x in tup[q]), key=int(s_key[q]))
        q = int(np.argmax(np.where(py == 0, e_key, 0)))
        exploration = dict(alloc=tuple(int(x) for x in tup[q]), key=int(e_key[q]))
        return {'need': need, 'starter': starter, 'exploration': exploration}

    # ---- per layout ----------------------------------------------------------------
    def counts(self, layout, grids=None):
        """Membership and counts at every center, or at the listed grids (rows in that order)."""
        mem = {k: _members(k, layout.points[k], grids) for k in POINT_KINDS}
        slot_mem = _members('slot', [(x, z) for x, z, _ in layout.slots], grids)
        basement = np.array([b for _, _, b in layout.slots], dtype=bool)
        cnt = {k: m.sum(axis=1) for k, m in mem.items()}
        cnt['S'] = slot_mem.sum(axis=1)
        cnt['B'] = (slot_mem & basement[None, :]).sum(axis=1) if len(layout.slots) else cnt['S'] * 0
        return mem, slot_mem, cnt

    def _row(self, cnt, g):
        t = self.t
        c = {k: int(cnt[k][g]) for k in cnt}
        rk = P.category_key('rare', c, t)
        uk = P.category_key('underground', c, t)
        nk = P.category_key('nether', c, t)
        c.update(fixed_pass=P.passes('rare', rk) + P.passes('underground', uk) + P.passes('nether', nk),
                 fixed_votes=P.votes_of(rk) + P.votes_of(uk) + P.votes_of(nk))
        return c, rk, uk, nk, self._alloc(c)

    def _entry(self, board, g, row):
        c, rk, uk, nk, al = row
        if board in ('overall', 'control'):
            a = al[board]
            if a is None:
                return None
            keys = (rk, a['s_key'], uk, nk, a['e_key'])
            twices = (self.table.twice_rank('rare', rk), a['s_two'], self.table.twice_rank('underground', uk),
                      self.table.twice_rank('nether', nk), a['e_two'])
            return dict(grid=g, alloc=a['alloc'], keys=keys, twice=twices, numerator=P.numerator(twices),
                        passed=a['passed'], votes=a['votes'], eligible=a['passed'] >= P.OVERALL_GATE)
        if board in ('starter', 'exploration'):
            key, alloc = al[board]['key'], al[board]['alloc']
        else:
            key, alloc = {'rare': rk, 'underground': uk, 'nether': nk}[board], (0, 0, 0, 0)
        return dict(grid=g, alloc=alloc, key=key) if P.passes(board, key) else None

    def evaluate(self, layout, *, control=False, boards=P.BOARDS):
        """Best entry per board (None when its gate fails everywhere), plus the control entry."""
        mem, slot_mem, cnt = self.counts(layout)
        rows = [self._row(cnt, g) for g in range(P.GRID_SIZE)]
        result = {}
        for board in tuple(boards) + (('control',) if control else ()):
            cands = [e for g in range(P.GRID_SIZE) if (e := self._entry(board, g, rows[g])) is not None]
            result[board] = self._choose(board, cands, layout, mem, slot_mem)
        return result

    def at_center(self, layout, grid, board='overall'):
        """The board's exact entry at one center with its canonical witness, or None."""
        mem, slot_mem, cnt = self.counts(layout, [grid])
        e = self._entry(board, grid, self._row(cnt, 0))
        return None if e is None else self._choose(board, [e], layout, mem, slot_mem)

    def _choose(self, board, cands, layout, mem, slot_mem):
        if not cands:
            return None
        if board in ('overall', 'control'):
            prim = lambda e: (e['numerator'], e['passed'], e['votes'], e['keys'])
        else:
            prim = lambda e: e['key']
        best = max(prim(e) for e in cands)
        tied = [e for e in cands if prim(e) == best]
        for e in tied:
            e['x'], e['z'] = P.center(e['grid'])
            e['low32'] = layout.low32
            w = witness(layout, board, e['grid'], e['alloc'], mem, slot_mem)
            e['distance'], e['lists'], e['assigned'] = w['distance'], w['lists'], w['assigned']
        return min(tied, key=P.order_for(board))

    # ---- calibration ---------------------------------------------------------------
    def center_keys(self, layout, grid):
        """Best key per category at one center, each independently (both temple users see all slots)."""
        _, _, cnt = self.counts(layout)
        c = {k: int(cnt[k][grid]) for k in cnt}
        return self._center_keys(c)

    def _center_keys(self, c):
        t = self.t
        c = dict(c, fixed_pass=0, fixed_votes=0)
        al = self._alloc(c)
        return (P.category_key('rare', c, t), al['starter']['key'],
                P.category_key('underground', c, t), P.category_key('nether', c, t), al['exploration']['key'])

    def best_grid_keys(self, layout):
        _, _, cnt = self.counts(layout)
        best = [0] * 5
        for g in range(P.GRID_SIZE):
            keys = self._center_keys({k: int(cnt[k][g]) for k in cnt})
            best = [max(a, b) for a, b in zip(best, keys)]
        return tuple(best)


def _neg(u):
    """Order-reversing int64 view of uint64 keys (keys < 2^56 so the cast is exact)."""
    return -u.astype(np.int64)


def witness(layout, board, grid, alloc, mem=None, slot_mem=None):
    """Canonical witness: counted positions, role assignment, distance and sorted lists.

    Non-slot types count every position in the window. Counted slots minimise total distance
    subject to the Igloo basement requirement; roles are then assigned lexicographically
    earliest in table order (Pyramid, Hut, Igloo, Jungle) while preserving feasibility.
    """
    X, Z = P.center(grid)
    types = P.TYPES if board in ('overall', 'control') else P.CATEGORY_TYPES[board]
    lists, dist = {}, 0
    for kind in POINT_KINDS:
        if kind not in types:
            continue
        pts = sorted((x, z) for x, z in layout.points[kind] if P.in_window(kind, x, z, X, Z))
        lists[kind] = pts
        dist += sum(P.distance(kind, x, z, X, Z) for x, z in pts)
    py, h, i, j = alloc
    slot_types = [t for t in P.SLOT_TYPES if t in types]
    if slot_types:
        inside = [(x, z, b) for x, z, b in layout.slots if P.in_window('slot', x, z, X, Z)]
        chosen = _nearest_subset(inside, py + h + i + j, i, X, Z)
        dist += sum(P.distance('slot', x, z, X, Z) for x, z, _ in chosen)
        roles = _assign(chosen, (py, h, i, j))
        for t, r in zip(P.SLOT_TYPES, roles):
            if t in types:
                lists[t] = r
    ordered = tuple(tuple(lists.get(t, ())) for t in P.TYPES if t in types)
    assigned = {t: len(lists.get(t, ())) for t in types}
    return {'distance': dist, 'lists': ordered, 'assigned': assigned, 'positions': lists}


def _nearest_subset(slots, n, need_basement, X, Z):
    """Minimum-distance subset of n slots with at least need_basement basement slots.

    Exact: try every basement share t and take the t nearest basement and n-t nearest others.
    Ties are broken by (distance, x, z) order, which makes the choice deterministic.
    """
    if n == len(slots):
        return sorted(slots)
    key = lambda s: (P.distance('slot', s[0], s[1], X, Z), s[0], s[1])
    base = sorted((s for s in slots if s[2]), key=key)
    other = sorted((s for s in slots if not s[2]), key=key)
    best = None
    for t in range(need_basement, min(n, len(base)) + 1):
        if n - t > len(other):
            continue
        pick = base[:t] + other[:n - t]
        cost = (sum(key(s)[0] for s in pick), sorted(pick))
        if best is None or cost < best:
            best = cost
    if best is None:
        raise ValueError('Infeasible slot allocation')
    return best[1]


def _assign(chosen, counts):
    """Lexicographically earliest role lists over the chosen slots, keeping Igloos feasible."""
    py, h, i, j = counts
    left = sorted(chosen)
    roles = []
    for role, need in enumerate((py, h, i, j)):
        pick = []
        for s in left:
            if len(pick) == need:
                break
            if role == 2 and not s[2]:
                continue
            # Pyramid and Hut may take a basement slot only if enough remain for the Igloos.
            if role < 2 and s[2] and sum(r[2] for r in left if r not in pick) - 1 < i:
                continue
            pick.append(s)
        if len(pick) != need:
            raise ValueError('Infeasible role assignment')
        for s in pick:
            left.remove(s)
        roles.append([(x, z) for x, z, _ in pick])
    return roles


def brute_force_assignments(layout, grid, profile, table, board='overall'):
    """Every physical role assignment of the slots in one window (small fixtures only).

    Returns (best primary fields, minimum distance, lexicographically smallest lists) over all
    assignments, so tests can check the tuple enumeration and canonical witness independently.
    """
    t = P.targets(profile)
    X, Z = P.center(grid)
    inside = [(x, z, b) for x, z, b in layout.slots if P.in_window('slot', x, z, X, Z)]
    if len(inside) > 8:
        raise ValueError('Brute force is limited to eight slots')
    counts = {k: sum(P.in_window(k, x, z, X, Z) for x, z in layout.points[k]) for k in POINT_KINDS}
    best = None
    for roles in itertools.product(range(5), repeat=len(inside)):
        if any(r == 3 and not s[2] for r, s in zip(roles, inside)):
            continue
        c = dict(counts)
        for k, name in enumerate(P.SLOT_TYPES, 1):
            c[name] = roles.count(k)
        keys = tuple(P.category_key(cat, c, t) for cat in P.CATEGORY_NAMES)
        twices = tuple(table.twice_rank(cat, k) for cat, k in zip(P.CATEGORY_NAMES, keys))
        passed = sum(P.passes(cat, k) for cat, k in zip(P.CATEGORY_NAMES, keys))
        if board == 'overall' and passed < P.OVERALL_GATE:
            continue
        prim = (P.numerator(twices), passed, sum(P.votes_of(k) for k in keys), keys)
        dist = sum(P.distance(k, x, z, X, Z) for k in POINT_KINDS for x, z in layout.points[k]
                   if P.in_window(k, x, z, X, Z))
        dist += sum(P.distance('slot', s[0], s[1], X, Z) for r, s in zip(roles, inside) if r)
        lists = tuple(tuple(sorted((s[0], s[1]) for r, s in zip(roles, inside) if r == k)) for k in range(1, 5))
        # Smaller is better: larger primary fields, then distance, then lists.
        cand = ((-prim[0], -prim[1], -prim[2], tuple(-k for k in keys)), dist, lists, prim)
        if best is None or cand[:3] < best[:3]:
            best = cand
    if best is None:
        return None
    return {'primary': best[3], 'distance': best[1], 'slot_lists': best[2]}
