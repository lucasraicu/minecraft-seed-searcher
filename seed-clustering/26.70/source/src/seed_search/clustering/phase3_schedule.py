"""Phase 3 schedule construction and offline validation. No evaluation, no writes.

A plan holds, per block, one discovery pool of fresh low32 layouts and three arms drawn from that
same pool: B (uniform draw without replacement, independent of every score), W10 (best initial
profile scores) and R10 (best expected structure scores). Each arm becomes one campaign of
`families` units searched over upper ordinals [0, depth). Units in the same slot of every arm share
one paired upper schedule (offset h, odd stride d); a family selected by several arms occupies a
different slot in each, and every slot that shares a family gets a schedule whose uppers are
disjoint from the earlier ones, so no full seed is scheduled twice.

validate_plan regenerates pools, selections and schedules from their specifications, checks
labels, counterbalancing, within-run and prior-exposure uniqueness and the budget, and reports every
problem found. check_progress compares saved campaign state with the plan for coverage and restart.
"""
from collections import Counter, defaultdict
from contextlib import closing
import itertools
import json
import math
import sqlite3
from pathlib import Path

import numpy as np

from . import campaign as C, policy as P, sampling as S

SCHEMA = 'phase3-schedule-v1'
SLOT_RULE = 'paired-slots-v2'          # pilot.match generalised to named arms and per-block keys
DRAW_RULE = 'control-hash-uniform-v1'  # first n of the pool by (control_hash(key, low32), low32)
TOP_RULE = 'descending-score-ascending-low32-v1'
ARMS = ('b', 'w10', 'r10')
LABELS = {'b': 'B', 'w10': 'W10', 'r10': 'R10'}
ORDERS = tuple(itertools.permutations(ARMS))
DEPTH, FAMILIES, POOL, BLOCKS = 8192, 1000, 10_000, 24
# Authorised measurement caps (phase3/notes/WORKTREES.md step 3).
AUTHORISED = {'layouts': 240_000, 'scheduled': 589_824_000, 'replay': 6_495_264, 'polish': 7_200}
VERIFICATION = {'routine_receipts': 10, 'stock_rejection_receipts': 1, 'stock_qualifier_checks': 7_200,
                'polish_per_campaign': 100}
_INV = {m: pow(m, -1, 1 << 64) for m in (0x94D049BB133111EB, 0xBF58476D1CE4E5B9)}


class ScheduleError(ValueError):
    pass


def _key(base, block):
    return (int(base) + block) & S.M64


def _scores(mapping):
    """{low32: float | None} from int or decimal-string keys; rejects NaN and out-of-range keys."""
    out = {}
    for k, v in mapping.items():
        low = int(k)
        if not 0 <= low <= S.M32 or low in out:
            raise ScheduleError(f'Score key {k!r} is not a distinct unsigned low32')
        if v is not None and (isinstance(v, bool) or not math.isfinite(float(v))):
            raise ScheduleError(f'Score of {low} is not finite')
        out[low] = None if v is None else float(v)
    return out


# ---- construction (deterministic; also used to regenerate during validation) -------------------
def pool_low32(spec):
    """Layouts of scan indices [start, end) in order, minus the frozen skip list, first `size` kept."""
    lows = S.low32_range(spec['order'], int(spec['start']), int(spec['end']),
                         None if spec.get('key') is None else int(spec['key'])).astype(np.uint64)
    if spec.get('skip'):
        lows = lows[~np.isin(lows, np.asarray(spec['skip'], dtype=np.uint64))]
    if spec.get('size') is not None:
        if len(lows) < spec['size']:
            raise ScheduleError('Pool range holds fewer fresh layouts than its size')
        lows = lows[:spec['size']]
    return lows


def fresh_pool_spec(order, key, start, size, prior, *, step=4096):
    """Shortest index range from start holding `size` layouts outside prior exposure, with the
    skipped layouts frozen. Skipping depends only on earlier campaigns, never on scores."""
    skip, kept, index = [], 0, start
    while kept < size:
        if index >= 1 << 32:
            raise ScheduleError('Not enough fresh layouts in the index domain')
        for low in S.low32_range(order, index, min(index + step, 1 << 32), key).tolist():
            index += 1
            if low in prior.forbidden or low in prior.families:
                skip.append(low)
            else:
                kept += 1
                if kept == size:
                    break
    return {'order': order, 'key': key, 'start': start, 'end': index, 'size': size, 'skip': sorted(skip)}


def draw_uniform(pool, key, n):
    pool = np.asarray(pool, dtype=np.uint64)
    if n > len(pool):
        raise ScheduleError('Uniform draw needs more layouts than the pool holds')
    order = np.lexsort((pool, S.control_hashes(key, pool)))
    return [int(pool[i]) for i in order[:n]]


def select_top(scores, n):
    """Top n by descending score, ties by ascending unsigned low32. None (infeasible) never selected.
    Undersupply is a stop, never a silent short arm."""
    ranked = sorted(((s, l) for l, s in _scores(scores).items() if s is not None), key=lambda t: (-t[0], t[1]))
    if len(ranked) < n:
        raise ScheduleError(f'Only {len(ranked)} eligible layouts for a top-{n} selection: stop')
    boundary = ranked[n - 1][0]
    nxt = ranked[n][0] if len(ranked) > n else None
    return [l for _, l in ranked[:n]], {'boundary_score': boundary, 'next_score': nxt,
                                        'tie_at_boundary': nxt == boundary, 'eligible': len(ranked)}


def assign_slots(selected, key, arms=ARMS):
    """Order each arm's families into slots so a shared family never repeats a slot."""
    n = len(selected[arms[0]])
    seen, slots = defaultdict(list), {}
    for index, name in enumerate(arms):
        units = sorted(selected[name], key=lambda low: (S.control_hash(key ^ index, low), low))
        if len(units) != n or len(set(units)) != n:
            raise ScheduleError(f'Arm {name} needs {n} distinct families')
        for i in range(n):
            prior = seen[units[i]]
            if i in prior:
                j = next((j for j in range(n) if j not in prior and i not in seen[units[j]]), None)
                if j is None:
                    raise ScheduleError('No valid slot permutation')
                units[i], units[j] = units[j], units[i]
        for slot, low in enumerate(units):
            seen[low].append(slot)
        slots[name] = units
    return slots


def pair_schedules(slots, key, depth, arms=ARMS):
    """One (h, d) per slot: the first of 64 candidates disjoint from every earlier slot sharing a family."""
    n = len(slots[arms[0]])
    where = defaultdict(list)
    for name in arms:
        for s, low in enumerate(slots[name]):
            where[low].append(s)
    schedules = []
    for slot in range(n):
        earlier = sorted({i for name in arms for i in where[slots[name][slot]] if i < slot})
        occupied = np.concatenate([S.uppers(*schedules[i], 0, depth) for i in earlier]) if earlier else None
        for attempt in range(64):
            pair = C.family_schedule(key, slot + attempt * n)
            if occupied is None or not np.isin(S.uppers(*pair, 0, depth), occupied).any():
                break
        else:
            raise ScheduleError('Could not construct disjoint upper schedules')
        schedules.append([int(pair[0]), int(pair[1])])
    return schedules


def build_block(block, pool_spec, scores, *, keys, families=FAMILIES, depth=DEPTH, order=None):
    pool = pool_low32(pool_spec)
    selection, info = {'b': draw_uniform(pool, _key(keys['draw'], block), families)}, {}
    info['b'] = {'rule': DRAW_RULE, 'key': str(_key(keys['draw'], block))}
    for arm in ('w10', 'r10'):
        selection[arm], boundary = select_top(scores[arm], families)
        info[arm] = {'rule': TOP_RULE, **boundary}
    for arm in ARMS:
        info[arm]['digest'] = P.digest(selection[arm])
    ranks = {arm: {low: i + 1 for i, low in enumerate(selection[arm])} for arm in ARMS}
    labels = {low: [{'arm': LABELS[a], 'rank': ranks[a][low]} for a in ARMS if low in ranks[a]]
              for low in set().union(*selection.values())}
    slot_key = _key(keys['slot'], block)
    slots = assign_slots(selection, slot_key)
    schedules = pair_schedules(slots, slot_key, depth)
    units = {a: [{'low32': low, 'offset': h, 'stride': d, 'labels': labels[low]}
                 for low, (h, d) in zip(slots[a], schedules)] for a in ARMS}
    return {'block': block, 'pool': dict(pool_spec), 'order': list(order or ORDERS[block % len(ORDERS)]),
            'selection': info, 'schedules': schedules, 'units': units}


def make_plan(pool_specs, scores, *, keys, families=FAMILIES, depth=DEPTH, pool_size=POOL,
              verification=None, orders=None):
    """scores[block][arm] is the frozen {low32: score | None} map of that block's whole pool."""
    blocks = [build_block(b, spec, scores[b], keys=keys, families=families, depth=depth,
                          order=None if orders is None else orders[b]) for b, spec in enumerate(pool_specs)]
    plan = {'schema': SCHEMA, 'slot_rule': SLOT_RULE, 'arms': list(ARMS), 'families': families, 'depth': depth,
            'pool_size': pool_size, 'keys': {k: str(int(v)) for k, v in keys.items()},
            'verification': dict(verification or VERIFICATION), 'blocks': blocks}
    plan['budget'] = budget(plan)
    plan['digest'] = plan_digest(plan)
    return plan


def plan_digest(plan):
    return P.digest({k: v for k, v in plan.items() if k != 'digest'})


def budget(plan):
    n = len(plan['blocks']) * len(plan['arms'])
    v, receipt = plan['verification'], min(plan['depth'], C.CHUNK)
    return {'campaigns': n, 'layouts': len(plan['blocks']) * plan['pool_size'],
            'scheduled': n * plan['families'] * plan['depth'],
            'replay': n * (v['routine_receipts'] + v['stock_rejection_receipts']) * receipt + v['stock_qualifier_checks'],
            'polish': n * v['polish_per_campaign']}


def campaign_name(arm, block):
    return f'{arm}-{block}'


def sequence(plan):
    return [campaign_name(arm, b['block']) for b in sorted(plan['blocks'], key=lambda b: b['block']) for arm in b['order']]


def _immutable(db):
    """Read-only SQLite connection that never writes WAL/SHM files or takes locks."""
    from urllib.parse import quote
    db = Path(db).resolve()
    if not db.is_file():
        raise FileNotFoundError(f'No campaign database at {db}')
    return sqlite3.connect(f'file:{quote(str(db))}?immutable=1', uri=True)


# ---- prior exposure ----------------------------------------------------------------------------
def invert_permutation(seeds):
    """index + run_key (mod 2^64) of seeds produced by native_batch.seeds_np (splitmix64 finalizer)."""
    x = np.asarray(seeds, dtype=np.uint64).copy()
    x ^= (x >> np.uint64(31)) ^ (x >> np.uint64(62))
    x *= np.uint64(_INV[0x94D049BB133111EB])
    x ^= (x >> np.uint64(27)) ^ (x >> np.uint64(54))
    x *= np.uint64(_INV[0xBF58476D1CE4E5B9])
    x ^= (x >> np.uint64(30)) ^ (x >> np.uint64(60))
    return x


def progression_hits(offset, stride, start, end, uppers):
    """Mask of uppers equal to offset + k*stride (mod 2^32) for some ordinal k in [start, end)."""
    inv = np.uint64(pow(int(stride), -1, 1 << 32))
    k = (((np.asarray(uppers, dtype=np.uint64) - np.uint64(offset)) & np.uint64(S.M32)) * inv) & np.uint64(S.M32)
    return (k >= np.uint64(start)) & (k < np.uint64(end))


class Exposure:
    """Full seeds already evaluated (or reserved) elsewhere."""

    def __init__(self):
        self.families = defaultdict(list)     # low32 -> [(offset, stride, start, end, source)]
        self.permutations = []                # [(run_key, start, end, source)]
        self.forbidden = {}                   # low32 -> reason (whole family excluded)

    def add_family(self, low32, offset, stride, start, end, source):
        if end > start:
            self.families[int(low32)].append((int(offset), int(stride), int(start), int(end), source))

    def add_permutation(self, run_key, start, end, source):
        if end > start:
            self.permutations.append((int(run_key) & S.M64, int(start), int(end), source))

    def forbid(self, lows, reason):
        for low in lows:
            self.forbidden.setdefault(int(low) & S.M32, reason)

    @classmethod
    def from_campaigns(cls, paths, *, planned=False, into=None):
        """Read campaign databases immutably. Exposure is [start, cursor) per unit and round, or the
        whole round with planned=True. Sibling families are excluded wholesale."""
        ex = into or cls()
        for path in map(Path, paths):
            name = f'{path.parent.name}/{path.name}'
            with closing(_immutable(path / 'campaign.sqlite')) as conn:
                units = {pos: (k, l, o, d, rk) for pos, k, l, o, d, rk, _ in conn.execute('SELECT * FROM units')}
                rounds = {r: (a, b) for r, a, b in conn.execute('SELECT round, start, end FROM rounds')}
                for r, pos, cursor in conn.execute('SELECT round, pos, cursor FROM coverage'):
                    kind, low, h, d, rk = units[pos]
                    a, b = rounds[r]
                    end = b if planned else cursor
                    if kind == 'family':
                        ex.add_family(low, h, d, a, end, name)
                    elif kind == 'permutation':
                        ex.add_permutation(int(rk), a, end, name)
                    elif kind.startswith('sibling'):
                        ex.forbid([low], f'sibling campaign {name}')
                    else:
                        raise ScheduleError(f'{name}: unknown unit kind {kind}')
        return ex


# ---- validation ---------------------------------------------------------------------------------
class _Problems:
    def __init__(self, limit=200):
        self.items, self.counts, self.limit = [], Counter(), limit

    def add(self, code, message, **context):
        self.counts[code] += 1
        if len(self.items) < self.limit:
            self.items.append({'code': code, 'message': message, **context})

    def __bool__(self):
        return bool(self.counts)


def _unit_seeds(unit, depth):
    return S.full_seeds(unit['low32'], unit['offset'], unit['stride'], 0, depth)


def validate_plan(plan, *, scores=None, prior=None, caps=AUTHORISED, expected_blocks=BLOCKS,
                  check_permutations=True, chunk_units=64):
    """Every problem found, plus counts. scores (optional) are the frozen per-block score maps used
    to regenerate selections; without them selections are checked for consistency only."""
    bad = _Problems()
    arms, n, depth = tuple(plan.get('arms', ())), plan.get('families'), plan.get('depth')
    if plan.get('schema') != SCHEMA or plan.get('slot_rule') != SLOT_RULE or arms != ARMS:
        bad.add('schema', 'Plan schema, slot rule or arm list differs from this validator')
        return _report(plan, bad, {})
    if plan.get('digest') != plan_digest(plan):
        bad.add('digest', 'Plan digest does not match its content (edited after freezing)')
    blocks = plan['blocks']
    if [b['block'] for b in blocks] != list(range(len(blocks))):
        bad.add('blocks', 'Block numbers are not 0..k-1 in order')
    if expected_blocks is not None and len(blocks) != expected_blocks:
        bad.add('blocks', f'{len(blocks)} blocks, expected {expected_blocks}')
    keys = {k: int(v) for k, v in plan['keys'].items()}

    # Counterbalanced execution orders.
    orders = Counter(tuple(b['order']) for b in blocks)
    if any(o not in ORDERS for o in orders):
        bad.add('order', 'An execution order is not a permutation of the arms')
    elif len(blocks) % len(ORDERS) == 0 and set(orders.values()) != {len(blocks) // len(ORDERS)}:
        bad.add('order', f'Execution orders are not balanced: {dict((".".join(k), v) for k, v in orders.items())}')

    # Pools: regenerated, full size, distinct, disjoint across blocks and from prior exposure.
    owner, pools = {}, {}
    for b in blocks:
        pool = pool_low32(b['pool'])
        pools[b['block']] = set(int(x) for x in pool)
        if len(pool) != plan['pool_size'] or len(pools[b['block']]) != len(pool):
            bad.add('pool', 'Pool size or distinctness', block=b['block'])
        for low in pools[b['block']]:
            if low in owner:
                bad.add('pool-overlap', 'Layout in two pools', low32=low, blocks=[owner[low], b['block']])
            owner[low] = b['block']
            if prior is not None and low in prior.forbidden:
                bad.add('prior-family', f'Pool layout is excluded: {prior.forbidden[low]}', low32=low, block=b['block'])
            if prior is not None and low in prior.families:
                bad.add('prior-family', 'Pool layout was searched before ('
                        + ', '.join(sorted({e[4] for e in prior.families[low]})) + ')', low32=low, block=b['block'])

    for b in blocks:
        skip = b['pool'].get('skip') or []
        if skip != sorted(set(skip)):
            bad.add('pool', 'Skip list must be sorted and distinct', block=b['block'])
        if prior is None and skip:
            bad.add('skip-unjustified', 'Skipped layouts need the prior exposure that excludes them', block=b['block'])
        elif prior is not None:
            unjustified = [l for l in skip if l not in prior.forbidden and l not in prior.families]
            if unjustified:
                bad.add('skip-unjustified', f'{len(unjustified)} skipped layouts are not prior exposure',
                        block=b['block'], low32=unjustified[0])

    # Selections, labels and paired schedules.
    families_seen = defaultdict(list)
    for b in blocks:
        i, units = b['block'], b['units']
        if set(units) != set(arms) or any(len(units[a]) != n for a in arms):
            bad.add('units', f'Each arm needs {n} units', block=i)
            continue
        sel = {a: [u['low32'] for u in units[a]] for a in arms}
        for a in arms:
            if len(set(sel[a])) != n:
                bad.add('duplicate-family', 'A family repeats within an arm', block=i, arm=a)
            if not set(sel[a]) <= pools[i]:
                bad.add('outside-pool', 'Selected family is not in the block pool', block=i, arm=a)
        ranked = {'b': draw_uniform(pool_low32(b['pool']), _key(keys['draw'], i), n)}
        if set(sel['b']) != set(ranked['b']):
            bad.add('b-draw', 'B differs from the score-independent uniform draw', block=i)
        for a in ('w10', 'r10'):
            if scores is None:
                ranked[a] = _label_order(units[a], a, n)
                continue
            block_scores = _scores(scores[i][a])
            if set(block_scores) != pools[i]:
                bad.add('score-coverage', 'Scores must cover exactly the block pool', block=i, arm=a)
            try:
                ranked[a], _ = select_top(block_scores, n)
            except ScheduleError as exc:
                bad.add('undersupply', str(exc), block=i, arm=a)
                ranked[a] = []
            if set(ranked[a]) != set(sel[a]):
                bad.add('selection', 'Arm differs from the frozen top selection', block=i, arm=a)
        ranks = {a: {low: r + 1 for r, low in enumerate(ranked[a])} for a in arms}
        for a in arms:
            wrong = [u['low32'] for u in units[a] if u['labels'] != [
                {'arm': LABELS[x], 'rank': ranks[x][u['low32']]} for x in arms if u['low32'] in ranks[x]]]
            if wrong:
                bad.add('labels', f'{len(wrong)} units do not name every selecting arm and its rank', block=i,
                        arm=a, low32=wrong[0])
        sched = b['schedules']
        if len(sched) != n or any(not (0 <= h <= S.M32 and 0 < d <= S.M32 and d % 2) for h, d in sched):
            bad.add('schedule', 'Schedules need one 32-bit offset and odd stride per slot', block=i)
            continue
        for a in arms:
            if [[u['offset'], u['stride']] for u in units[a]] != sched:
                bad.add('pairing', 'Arm does not use the shared slot schedules', block=i, arm=a)
        try:
            slot_key = _key(keys['slot'], i)
            slots = assign_slots(sel, slot_key)
            if slots != sel or pair_schedules(slots, slot_key, depth) != sched:
                bad.add('determinism', 'Slots or schedules differ from their regeneration', block=i)
        except ScheduleError as exc:
            bad.add('determinism', str(exc), block=i)
        for a in arms:
            for u in units[a]:
                families_seen[u['low32']].append((i, a, u))

    # Full-seed uniqueness within the run and against prior exposure.
    duplicates = 0
    for low, uses in families_seen.items():
        if len(uses) > 1:
            uppers = np.concatenate([S.uppers(u['offset'], u['stride'], 0, depth) for _, _, u in uses])
            dup = len(uppers) - len(np.unique(uppers))
            if dup:
                duplicates += dup
                bad.add('duplicate-seed', f'{dup} full seeds scheduled twice', low32=low,
                        campaigns=[campaign_name(a, i) for i, a, _ in uses])
        if prior is not None and low in prior.families:
            for _, _, u in uses:
                uppers = S.uppers(u['offset'], u['stride'], 0, depth)
                for h, d, s, e, source in prior.families[low]:
                    hits = int(progression_hits(h, d, s, e, uppers).sum())
                    if hits:
                        bad.add('prior-seed', f'{hits} full seeds already evaluated in {source}', low32=low)
    permutation_hits = 0
    if prior is not None and prior.permutations and check_permutations:
        units = [u for b in blocks for a in arms for u in b['units'].get(a, [])]
        ranges = _merged(prior.permutations)
        for start in range(0, len(units), chunk_units):
            x = invert_permutation(np.concatenate([_unit_seeds(u, depth) for u in units[start:start + chunk_units]]))
            for key, s, e, source in ranges:
                idx = x - np.uint64(key)
                hit = int(((idx - np.uint64(s)) < np.uint64(e - s)).sum())
                if hit:
                    permutation_hits += hit
                    bad.add('prior-seed', f'{hit} full seeds already evaluated in {source}')

    # Budget.
    computed = budget(plan)
    if plan.get('budget') != computed:
        bad.add('budget', f'Declared budget {plan.get("budget")} differs from the arithmetic {computed}')
    for k, cap in (caps or {}).items():
        if computed.get(k, 0) > cap:
            bad.add('cap', f'{k} {computed[k]:,} exceeds the authorised {cap:,}')
    return _report(plan, bad, {'budget': computed, 'families': len(families_seen),
                               'shared_families': sum(len(v) > 1 for v in families_seen.values()),
                               'duplicate_full_seeds': duplicates, 'prior_permutation_hits': permutation_hits,
                               'orders': {'.'.join(k): v for k, v in orders.items()}})


def _merged(permutations):
    """Overlapping or adjacent ranges of one run key merged (sources joined)."""
    out = []
    for key, s, e, source in sorted(permutations):
        if out and out[-1][0] == key and s <= out[-1][2]:
            k, s0, e0, src = out[-1]
            out[-1] = (k, s0, max(e0, e), src if source in src.split(', ') else f'{src}, {source}')
        else:
            out.append((key, s, e, source))
    return out


def _label_order(units, arm, n):
    """Rank order recorded in the labels (consistency only, when no scores are supplied)."""
    by_rank = {lb['rank']: u['low32'] for u in units for lb in u['labels'] if lb.get('arm') == LABELS[arm]}
    return [by_rank[r] for r in sorted(by_rank)] if sorted(by_rank) == list(range(1, n + 1)) else []


def _report(plan, bad, counts):
    return {'ok': not bad, 'plan_digest': plan.get('digest'), 'problem_counts': dict(bad.counts),
            'problems': bad.items, **counts}


def require_valid(plan, **kw):
    report = validate_plan(plan, **kw)
    if not report['ok']:
        raise ScheduleError(json.dumps(report['problems'][:20], default=str))
    return report


# ---- coverage and restart -----------------------------------------------------------------------
def read_state(path):
    """Immutable snapshot of one campaign database for check_progress."""
    with closing(_immutable(Path(path) / 'campaign.sqlite')) as conn:
        meta = dict(conn.execute('SELECT key, value FROM meta'))
        ident = json.loads(meta['identity'])
        return {'units': [{'low32': l, 'offset': o, 'stride': d, 'labels': json.loads(lb)}
                          for _, _, l, o, d, _, lb in conn.execute('SELECT * FROM units ORDER BY pos')],
                'rounds': ident['rounds'], 'status': meta['status'], 'plan': ident.get('source', {}).get('plan'),
                'coverage': dict(conn.execute('SELECT pos, cursor FROM coverage WHERE round = 1')),
                'receipt_seeds': conn.execute('SELECT COALESCE(SUM(end - start), 0) FROM receipts').fetchone()[0]}


def check_progress(plan, states):
    """states: {campaign name: read_state(...)} for every campaign directory that exists.
    Completed campaigns must form a prefix of the execution sequence, at most one may be partial and
    nothing may exist beyond it. Returns where to resume."""
    bad, seq = _Problems(), sequence(plan)
    blocks = {b['block']: b for b in plan['blocks']}
    for name in set(states) - set(seq):
        bad.add('unknown-campaign', 'Campaign is not part of the plan', campaign=name)
    first_open, evaluated = None, 0
    for i, name in enumerate(seq):
        state = states.get(name)
        if state is None:
            first_open = i if first_open is None else first_open
            continue
        arm, block = name.rsplit('-', 1)
        expected = blocks[int(block)]['units'][arm]
        if state['units'] != expected:
            bad.add('unit-drift', 'Stored units, schedules or labels differ from the plan', campaign=name)
        if state['rounds'] != [[plan['families'], 0, plan['depth']]]:
            bad.add('round-drift', 'Stored rounds differ from the plan', campaign=name)
        if state.get('plan') is not None and state['plan'] != plan['digest']:
            bad.add('plan-drift', 'Campaign was created from a different plan digest', campaign=name)
        cov = state['coverage']
        if sorted(cov) != list(range(plan['families'])) or any(not 0 <= c <= plan['depth'] for c in cov.values()):
            bad.add('coverage', 'Coverage cursors are missing or outside [0, depth]', campaign=name)
        if sum(cov.values()) != state['receipt_seeds']:
            bad.add('coverage', 'Receipts do not account for the coverage cursors', campaign=name)
        done = state['status'] == 'complete'
        if done and any(c != plan['depth'] for c in cov.values()):
            bad.add('coverage', 'Complete campaign with incomplete coverage', campaign=name)
        evaluated += state['receipt_seeds']
        if first_open is not None and first_open < i:
            bad.add('out-of-order', f'Campaign exists after the unfinished {seq[first_open]}', campaign=name)
        elif not done:
            first_open = i
    total = budget(plan)['scheduled']
    nxt = None if first_open is None else seq[first_open]
    return {'ok': not bad, 'problems': bad.items, 'problem_counts': dict(bad.counts),
            'completed': first_open if first_open is not None else len(seq), 'next': nxt,
            'resume_partial': nxt in states, 'evaluated_seeds': evaluated, 'remaining_seeds': total - evaluated}
