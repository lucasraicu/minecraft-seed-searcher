"""Ordered replay into six bounded boards, transition events and verified evidence.

Proposals are offered in ascending scan index (board order within an index). Only an actual
insertion allocates a reference id and evidence; a proposal that loses to the current full list,
including a stale-snapshot survivor, leaves no trace. Each insertion appends: insert, evict (when
full), leader (first or changed), cutoff (first fill or changed).
"""
import bisect

import numpy as np

from . import native as N, policy as P
from .oracle import POINT_KINDS, Oracle

OVERALL_FIELDS = ('numerator', 'passed', 'votes') + tuple(f'{c}_key' for c in P.CATEGORY_NAMES) + (
    'distance', 'low32', 'x', 'z')
SPECIALIST_FIELDS = ('key', 'distance', 'low32', 'x', 'z')


def order(board, entry):
    """Canonical comparison tuple (smaller is better). Distinct low32s never tie past low32."""
    full = P.order_for(board)(entry)
    return full[:-1]


def deciding(board, a, b):
    """Name of the first field on which entry a beats or loses to b."""
    names = OVERALL_FIELDS if board in ('overall', 'control') else SPECIALIST_FIELDS
    for name, x, y in zip(names, order(board, a), order(board, b)):
        if x != y:
            return name
    return 'identical'


def named(category, key):
    votes, counts = P.decode(category, int(key))
    return {'votes': int(votes), 'counts': dict(zip(P.CATEGORY_TYPES[category], map(int, counts)))}


def primary(board, entry):
    return entry['numerator'] if board == 'overall' else entry['key']


class Board:
    def __init__(self, name, capacity):
        self.name, self.capacity = name, capacity
        self.keys, self.refs = [], []
        self.entries = {}                    # ref -> entry
        self.low32s = set()
        self.leader = self.cutoff = None     # reference ids

    @property
    def full(self):
        return len(self.refs) >= self.capacity

    def admits(self, entry):
        return not self.full or order(self.name, entry) < self.keys[-1]

    def insert(self, entry, ref):
        """Insert an admitted entry. Returns the ordered events."""
        name = self.name
        if entry['low32'] in self.low32s:
            raise RuntimeError(f'{name}: low32 {entry["low32"]} offered twice')
        k = order(name, entry)
        old_leader, old_cutoff = self.leader, self.cutoff
        events = []
        pos = bisect.bisect_left(self.keys, k)
        self.keys.insert(pos, k)
        self.refs.insert(pos, ref)
        self.entries[ref] = entry
        self.low32s.add(entry['low32'])
        evicted = gone = None
        if len(self.refs) > self.capacity:
            self.keys.pop()
            evicted = self.refs.pop()
            gone = self.entries.pop(evicted)
            self.low32s.discard(gone['low32'])
        seen = {**self.entries, evicted: gone}
        if evicted is None:
            events.append(dict(kind='insert', old_ref=None, new_ref=ref, deciding='admitted'))
        else:
            why = deciding(name, entry, gone)
            events.append(dict(kind='insert', old_ref=evicted, new_ref=ref, deciding=why))
            events.append(dict(kind='evict', old_ref=evicted, new_ref=ref, deciding=why))
        self.leader = self.refs[0]
        if self.leader != old_leader:
            why = 'first' if old_leader is None else deciding(name, entry, seen[old_leader])
            events.append(dict(kind='leader', old_ref=old_leader, new_ref=self.leader, deciding=why))
        if self.full:
            self.cutoff = self.refs[-1]
            if self.cutoff != old_cutoff:
                why = 'filled' if old_cutoff is None else deciding(name, seen[self.cutoff], seen[old_cutoff])
                events.append(dict(kind='cutoff', old_ref=old_cutoff, new_ref=self.cutoff, deciding=why))
        return events

    def snapshot(self):
        return (int(self.full), primary(self.name, self.entries[self.refs[-1]]) if self.full else 0)

    def ranked(self):
        return list(self.refs)


def new_boards(capacity=None):
    capacity = capacity or P.CAPACITY
    return {b: Board(b, capacity[b]) for b in P.BOARDS}


def snapshot(boards):
    pairs = [boards[b].snapshot() for b in P.BOARDS]
    return {'full': [p[0] for p in pairs], 'cut': [p[1] for p in pairs]}


class Replay:
    """Offers native proposal rows to the boards in ascending (index, board) order. Returns the
    insertions (ref, entry, evidence or None) and the ordered events they produced."""

    def __init__(self, boards, next_ref=1, next_seq=1, evidence=None):
        self.boards, self.next_ref, self.next_seq, self.evidence = boards, next_ref, next_seq, evidence

    def offer(self, rows):
        rows = rows[np.lexsort((rows['board'], rows['index']))]
        if len(rows) and (rows['board'].max() > 5 or not np.all(rows['eligible'][rows['board'] == 0])):
            raise RuntimeError('Native batch returned a control or ineligible overall proposal in a scan mode')
        rows = rows[self._may_enter(rows)]
        inserted, events = [], []
        for row in rows:
            entry = N.proposal_entry(row)
            board = self.boards[entry['board']]
            if not board.admits(entry):
                continue
            ref, self.next_ref = self.next_ref, self.next_ref + 1
            ev = self.evidence.build(entry['board'], entry) if self.evidence else None
            inserted.append((ref, entry, ev))
            for e in board.insert(entry, ref):
                events.append((self.next_seq, entry['board'], e['kind'], entry['index'], entry['low32'],
                               e['old_ref'], e['new_ref'], e['deciding']))
                self.next_seq += 1
        return inserted, events


    def _may_enter(self, rows):
        """Rows that do not lose to their full board's worst entry as it stands before this batch.
        A worst entry only improves during the batch, so every other row would be refused anyway."""
        keep = np.ones(len(rows), dtype=bool)
        for b, name in enumerate(P.BOARDS):
            board = self.boards[name]
            if not board.full:
                continue
            w, sel = board.entries[board.refs[-1]], rows['board'] == b
            if name == 'overall':
                loses = rows['numerator'] < np.uint64(w['numerator'])
            else:
                key, d, low = rows['keys'][:, b - 1], rows['distance'], rows['low32']
                wk, wd, wl = np.uint64(w['key']), np.uint64(w['distance']), np.uint32(w['low32'])
                loses = (key < wk) | ((key == wk) & ((d > wd) | ((d == wd) & (low > wl))))
            keep &= ~(sel & loses)
        return keep


class Evidence:
    """Independent reconstruction: vendor reference positions, then the Python oracle's exact entry
    and canonical witness at the proposed center. Any disagreement is fatal."""

    def __init__(self, ctx):
        self.ctx = ctx
        self.oracle = Oracle(ctx.profile, ctx.table)
        self._layouts = {}   # low32 -> reference layout; one layout often enters several boards

    def layout(self, low32):
        if low32 not in self._layouts:
            if len(self._layouts) >= 256:
                self._layouts.clear()
            self._layouts[low32] = N.layout_from_positions(low32, self.ctx.positions(low32, reference=True))
        return self._layouts[low32]

    def build(self, board, entry):
        low32, grid = entry['low32'], entry['grid']
        layout = self.layout(low32)
        exact = self.oracle.at_center(layout, grid, board)
        if exact is None:
            raise RuntimeError(f'{board} evidence for low32 {low32} at grid {grid}: oracle finds no entry')
        fields = ('numerator', 'passed', 'votes', 'keys', 'twice', 'eligible') if board in ('overall', 'control') else ('key',)
        for f in fields + ('distance', 'alloc'):
            if exact[f] != entry[f]:
                raise RuntimeError(f'{board} evidence for low32 {low32} at grid {grid}: {f} {exact[f]} != native {entry[f]}')
        X, Z = entry['x'], entry['z']
        opportunities = {k: sum(P.in_window(k, x, z, X, Z) for x, z in layout.points[k]) for k in POINT_KINDS}
        inside = [b for x, z, b in layout.slots if P.in_window('slot', x, z, X, Z)]
        opportunities.update(shared_slots=len(inside), basement_slots=sum(inside))
        cities = sorted((x, z) for x, z in layout.points['ancient_city'] if P.in_window('ancient_city', x, z, X, Z))
        mx, mz = (min(c[0] for c in cities), min(c[1] for c in cities)) if cities else (0, 0)
        pattern = [[x - mx, z - mz] for x, z in cities]
        out = {'board': board, 'index': entry['index'], 'low32': low32, 'grid': grid, 'x': X, 'z': Z,
               'distance': entry['distance'], 'alloc': list(entry['alloc']),
               'windows': {'overworld': [X - P.OW_HALF, X + P.OW_HALF, Z - P.OW_HALF, Z + P.OW_HALF],
                           'nether_scaled': [X - P.NETHER_HALF_SCALED, X + P.NETHER_HALF_SCALED,
                                             Z - P.NETHER_HALF_SCALED, Z + P.NETHER_HALF_SCALED]},
               'assigned': exact['assigned'], 'opportunities': opportunities,
               'lists': [[list(p) for p in lst] for lst in exact['lists']],
               'city_pattern': P.digest(pattern)[:16], 'city_pattern_size': len(pattern),
               'provenance': 'vendor-reference-positions+python-oracle'}
        if board in ('overall', 'control'):
            n2 = 2 * self.ctx.table.n
            out.update(numerator=entry['numerator'], passed=entry['passed'], votes=entry['votes'],
                       eligible=entry['eligible'], keys=[str(k) for k in entry['keys']], twice=list(entry['twice']),
                       score=entry['numerator'] / n2,
                       contributions={c: {'key': named(c, k), 'percent': 100 * t / n2, 'weight': w,
                                          'weighted': w * t / n2, 'passes': P.passes(c, k)}
                                      for c, k, t, w in zip(P.CATEGORY_NAMES, entry['keys'], entry['twice'], P.WEIGHTS)})
        else:
            out.update(key=str(entry['key']), counts=named(board, entry['key']))
        return out


def check_record(entry, data, table, tgt):
    """Consistency of one stored evidence record with its entry, the policy and the table, from the
    stored witness alone (no layout regeneration). Raises ValueError naming the first failure."""
    board, X, Z = entry['board'], entry['x'], entry['z']
    if not 0 <= entry['grid'] < P.GRID_SIZE or P.center(entry['grid']) != (X, Z):
        raise ValueError('center differs from its grid cell')
    shared = ('board', 'index', 'low32', 'grid', 'x', 'z', 'distance')
    overall = board in ('overall', 'control')
    if any(data.get(f) != entry[f] for f in shared) or tuple(data.get('alloc', ())) != entry['alloc']:
        raise ValueError('evidence fields differ from the entry')
    types = P.TYPES if overall else P.CATEGORY_TYPES[board]
    present = [t for t in P.TYPES if t in types]
    lists = data['lists']
    if len(lists) != len(present) or set(data['assigned']) != set(types):
        raise ValueError('witness lists do not match the board types')
    dist = 0
    for t, pts in zip(present, lists):
        kind = 'slot' if t in P.SLOT_TYPES else t
        if len(pts) != data['assigned'][t] or any(not P.in_window(kind, x, z, X, Z) for x, z in pts) \
                or pts != sorted(pts):
            raise ValueError(f'{t} witness positions are inconsistent')
        if t not in P.SLOT_TYPES and data['opportunities'][t] != len(pts):
            raise ValueError(f'{t} count differs from the positions in the window')
        dist += sum(P.distance(kind, x, z, X, Z) for x, z in pts)
    if dist != entry['distance']:
        raise ValueError('distance differs from the witness positions')
    slots = tuple(data['assigned'].get(t, 0) for t in P.SLOT_TYPES)
    expected_alloc = slots if any(t in types for t in P.SLOT_TYPES) else (0, 0, 0, 0)
    if entry['alloc'] != expected_alloc or sum(slots) > data['opportunities']['shared_slots'] \
            or slots[2] > data['opportunities']['basement_slots']:
        raise ValueError('temple slot allocation or basement eligibility is inconsistent')
    if overall:
        keys = tuple(P.category_key(c, data['assigned'], tgt) for c in P.CATEGORY_NAMES)
        twice = tuple(table.twice_rank(c, k) for c, k in zip(P.CATEGORY_NAMES, keys))
        passed = sum(P.passes(c, k) for c, k in zip(P.CATEGORY_NAMES, keys))
        if keys != entry['keys'] or twice != entry['twice'] or entry['numerator'] != P.numerator(twice) \
                or entry['passed'] != passed or entry['votes'] != sum(P.votes_of(k) for k in keys) \
                or entry['eligible'] is not (passed >= P.OVERALL_GATE) \
                or [data.get(f) for f in ('numerator', 'passed', 'votes', 'eligible')] != \
                [entry[f] for f in ('numerator', 'passed', 'votes', 'eligible')] \
                or data.get('keys') != [str(k) for k in keys] or data.get('twice') != list(twice):
            raise ValueError('category keys, percentiles, votes or numerator are inconsistent')
    elif entry['key'] != P.category_key(board, data['assigned'], tgt) or data.get('key') != str(entry['key']) \
            or not P.passes(board, entry['key']) or data.get('counts') != named(board, entry['key']):
        raise ValueError('category key, votes or counts are inconsistent')
