"""Accelerated Realm candidate evaluation preserving bit-for-bit parity with realm_evaluation.py.

Additive module: leaving realm_evaluation.py byte-exact preserves the frozen automation_policy_revision_v3 hash.
Optimizations:
1. Pure Python list comprehensions in captured() avoiding expensive NumPy array slice masking on small N.
2. Invariant config (dynamic_v3_blueprint_config) hoisted to Scene __init__ (avoids 35k deepcopy calls).
3. Calibration floors and feature name sets precomputed once per side (4096 and 8192).
4. Reuses overworld palette prefix counts for luxury biomes rather than querying the 2D prefix array twice.
"""
from bisect import bisect_left
from collections import defaultdict
from itertools import combinations
import json
import math
import time

from .geometry import contains, inside, anchors
from .registry import CONTRACT_ROOT, digest
from .realm_evaluation import EvaluationBudget, load_calibration, _box, BiomeIndex


class FastRealmScene:
    def __init__(self, obs, calibration):
        from ..realm.config import dynamic_v3_blueprint_config
        self.obs = obs
        self.calibration = calibration
        self.biomes = BiomeIndex(obs)

        # Precompute integer coordinate tuples for fast list comprehensions
        self.points_list = {
            f.removeprefix('structure.'): [tuple(map(int, p[:2])) for p in points]
            for f, points in obs.get('structures', {}).items()
        }
        self.aux = (obs.get('realm') or {}).get('inventory', {})
        for name in ('ocean_ruin', 'buried_treasure', 'igloo_basement'):
            pts = self.aux.get(name, {}).get('points', [])
            self.points_list[name] = [tuple(map(int, p[:2])) for p in pts]
        self.variants = {
            (x, z): variant
            for x, z, variant in self.aux.get('bastion_variant', {}).get('points', [])
        }

        # Hoist invariant blueprint config outside the candidate loop
        cfg = dynamic_v3_blueprint_config()
        self._req_ow = list(cfg['biomes']['required_families'])
        self._req_nether = list(cfg['biomes']['nether_required'])

        # Precompute floors and required names per side (4096, 8192)
        self._floors_by_side = {}
        self._names_by_side = {}
        for s, entry_table in self.calibration.get('thresholds', {}).get('sizes', {}).items():
            f = {name: entry['thresholds'][0] for name, entry in entry_table.items() if entry['base_levels'][0] > 0}
            f.update(fortress=1, bastion=2)
            self._floors_by_side[s] = f
            self._names_by_side[s] = set(entry_table) | {'fortress', 'bastion'}

    def captured(self, name, box):
        pts = self.points_list.get(name)
        if not pts:
            return []
        b0, b1, b2, b3 = box
        return [p for p in pts if b0 <= p[0] < b2 and b1 <= p[1] < b3]

    def complete(self, name, box):
        if name in self.aux:
            entry = self.aux[name]
        else:
            entry = self.obs.get('coverage', {}).get('structure.' + name, {})
        bounded = (
            name == 'stronghold'
            and entry.get('status') == 'partial'
            and entry.get('method_id') == 'predictor_bounded_strongholds_v2'
        )
        return (
            (entry.get('status') == 'complete' or bounded)
            and len(entry.get('bounds', ())) == 4
            and contains(entry['bounds'], box)
        )

    @staticmethod
    def _spread(villages, center, deadline):
        villages = sorted(villages)
        quadrant = lambda p: (p[0] >= center[0], p[1] >= center[1])
        if len({quadrant(p) for p in villages}) < 3:
            return False, None
        edges = {i: set() for i in range(len(villages))}
        for work, (i, j) in enumerate(combinations(range(len(villages)), 2)):
            if work % 128 == 0 and (work > 100000 or time.monotonic() >= deadline):
                raise EvaluationBudget('Village spread work cap')
            a, b = villages[i], villages[j]
            if quadrant(a) != quadrant(b) and (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 >= 256 ** 2:
                edges[i].add(j)
                edges[j].add(i)
        for i in range(len(villages)):
            for j in sorted(n for n in edges[i] if n > i):
                common = [n for n in edges[i] & edges[j] if n > j]
                if common:
                    return True, (villages[i], villages[j], villages[min(common)])
        return False, None

    def evaluate(self, center, side, deadline):
        from .calibration import map_count
        from ..realm.blueprint import dynamic_v3_score
        from ..realm.dynamic import hub_bonus_v3, nether_core_bonus_v3, scenic_pair_bonus_v2

        side_str = str(side)
        table = self.calibration['thresholds']['sizes'][side_str]
        names = self._names_by_side[side_str]
        floors = self._floors_by_side[side_str]

        ow = _box(center, side // 2)
        nether_center = [n // 8 for n in center]
        nw = _box(nether_center, 512)

        if not contains(self.obs['bounds']['overworld'], ow) or not contains(self.obs['bounds']['nether'], nw):
            return dict(
                status='pending',
                reason='survey_bounds',
                center=list(center),
                score=0,
                missing=99,
                shortfall=999999,
            )

        captured = {
            name: self.captured(name, nw if name in ('fortress', 'bastion') else ow)
            for name in names
        }
        counts = {name: len(points) for name, points in captured.items()}
        if 'igloo_basement' in self.points_list:
            counts['igloo'] = len(self.captured('igloo_basement', ow))

        deficits = [name for name, floor in floors.items() if counts.get(name, 0) < floor]

        palette = self.biomes.counts('overworld', ow)
        npalette = self.biomes.counts('nether', nw)

        missing_ow = [f for f in self._req_ow if not palette.get(f)]
        missing_nether = [f for f in self._req_nether if not npalette.get(f)]

        complete = all(
            self.complete(
                name,
                ow if name not in ('fortress', 'bastion', 'bastion_variant') else nw,
            )
            for name in names | {'igloo_basement', 'bastion_variant'}
        )
        complete = complete and self.biomes.complete('overworld', ow) and self.biomes.complete('nether', nw)

        normalized = {name: map_count(counts[name], entry) for name, entry in table.items()}
        normalized.update(fortress=counts['fortress'], bastion=counts['bastion'])

        # Palette contains both regular overworld and luxury biomes; reuse palette directly
        luxury = palette
        luxury_names = [
            members[0]
            for i, (_, members) in enumerate(self.biomes.luxuries)
            if luxury.get('luxury.' + str(i))
        ]

        local = {
            name: self.captured(name, _box(center, 1024))
            for name in ('village', 'desert_pyramid', 'jungle_temple', 'outpost', 'ancient_city', 'ruined_portal')
        }
        hub = hub_bonus_v3(local, center)
        nether_core = nether_core_bonus_v3(captured, center)
        scenic = bool(scenic_pair_bonus_v2(self.biomes.surface, center, overworld_half=1024)[0])
        spread, spread_witness = self._spread(captured.get('village', []), center, deadline)
        treasure = any(self.variants.get(point) == 2 for point in captured['bastion'])

        score, components, _ = dynamic_v3_score(
            normalized,
            luxury_names,
            hub=hub,
            nether_core=nether_core,
            scenic=scenic,
            village_spread=spread,
            treasure_bastion=treasure,
        )
        nether_points = dynamic_v3_score(
            {name: counts[name] for name in ('fortress', 'bastion')},
            nether_core=nether_core,
            treasure_bastion=treasure,
        )[0]
        groups = dict(
            overworld=score - components['luxury_biomes'] - nether_points,
            luxury_biomes=components['luxury_biomes'],
            nether=nether_points,
        )
        if score > 1250 or any(
            groups[name] > maximum
            for name, maximum in [('overworld', 845), ('luxury_biomes', 265), ('nether', 140)]
        ):
            raise ValueError('Frozen score budget violated')

        return dict(
            status=('match' if not deficits and not missing_ow and not missing_nether else 'no_match') if complete else 'pending',
            reason=None if complete else 'incomplete_predictor_inventory',
            center=list(center),
            score=score,
            score_complete=bool(complete),
            counts=counts,
            floors=floors,
            missing=len(deficits) + len(missing_ow) + len(missing_nether),
            shortfall=sum(max(0, floor - counts.get(name, 0)) for name, floor in floors.items()),
            missing_structures=deficits,
            missing_overworld_biomes=missing_ow,
            missing_nether_biomes=missing_nether,
            components=components,
            group_scores=groups,
            spread_witness=spread_witness,
        )

    def axis_events(self, center, side, axis):
        result = set()
        half = side // 2
        for name, points in self.points_list.items():
            for p in points:
                value = int(p[axis])
                limits = (
                    (8 * (value - 511), 8 * (value + 513))
                    if name in ('fortress', 'bastion')
                    else (value - half + 1, value + half + 1)
                )
                for edge in limits:
                    if -1024 <= edge <= 1024 and abs(edge - center[axis]) <= 256:
                        result.update((
                            max(-1024, min(1024, (edge // 8) * 8)),
                            max(-1024, min(1024, -(-edge // 8) * 8)),
                        ))
        result.update(v for v in range(max(-1024, center[axis] - 256), min(1024, center[axis] + 256) + 1, 64))
        return sorted(result, key=lambda n: (abs(n - center[axis]), n))


def evaluate_large_realms_fast(obs, calibration=None, *, max_centers=1024, seconds=5):
    """Accelerated Realm candidate evaluation matching evaluate_large_realms bit-for-bit."""
    if type(max_centers) is not int or not 81 <= max_centers <= 4096 or type(seconds) not in (int, float) or not 0 < seconds <= 30:
        raise ValueError('Invalid public center allowance')
    calibration = load_calibration() if calibration is None else calibration
    if calibration is None:
        return dict(revision='catalog-large-realm-evaluation-v1', status='calibration_pending', sizes={})
    started = time.monotonic()
    scene = FastRealmScene(obs, calibration)
    remaining = max(0, seconds - (time.monotonic() - started))
    per_size = remaining / 2
    result = dict(
        revision='catalog-large-realm-evaluation-v1',
        calibration_id=digest(calibration),
        candidate_policy='grid81-plus-coordinate-events-v1',
        domain=[-1024, -1024, 1024, 1024],
        center_step=8,
        luxury_side='selected_overworld',
        nether_side=1024,
        sizes={},
    )
    for side in (4096, 8192):
        deadline = time.monotonic() + per_size
        evaluated = {}
        exhausted = False
        key = lambda row: (
            row['status'] != 'match',
            row.get('missing', 99),
            row.get('shortfall', 999999),
            -row['score'],
            sum(n * n for n in row['center']),
            *row['center'],
        )

        def visit(center):
            nonlocal exhausted
            center = tuple(center)
            if center in evaluated:
                return evaluated[center]
            if len(evaluated) >= max_centers or time.monotonic() >= deadline:
                exhausted = True
                return None
            try:
                row = scene.evaluate(center, side, deadline)
            except EvaluationBudget:
                exhausted = True
                return None
            evaluated[center] = row
            return row

        for center in anchors():
            if visit(center) is None and exhausted:
                break
        leaders = sorted(evaluated.values(), key=key)[:4]
        for leader in leaders:
            current = leader
            for _ in range(2):
                for axis in (0, 1):
                    candidates = []
                    for value in scene.axis_events(current['center'], side, axis):
                        center = list(current['center'])
                        center[axis] = value
                        row = visit(center)
                        if row is not None:
                            candidates.append(row)
                        if exhausted:
                            break
                    if candidates:
                        current = min([current, *candidates], key=key)
                    if exhausted:
                        break
                if exhausted:
                    break
            if exhausted:
                break
        best = min(evaluated.values(), key=key) if evaluated else dict(status='pending', reason='center_budget', score=0, center=None)
        result['sizes'][str(side)] = dict(best, candidates_evaluated=len(evaluated), search_budget_exhausted=exhausted)
    result['wall_seconds'] = time.monotonic() - started
    return result

