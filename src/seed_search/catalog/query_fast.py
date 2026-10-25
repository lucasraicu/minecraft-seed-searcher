"""Exact winner selection over verified projections; original scorer renders winners."""
import math

from . import scoring
from .query import _rank_features, LCM
from .registry import REGISTRY_V3
from .request import validate_request_v3, load_request_v3


def rank_v3(summaries, request, limit=1000, *, keep_keys=False, registry=None):
    if type(limit) is not int or limit < 1:
        raise ValueError('Limit must be a positive integer')
    definition = REGISTRY_V3 if registry is None else registry
    req = (load_request_v3(request, registry=definition) if isinstance(request, str)
           else validate_request_v3(request, registry=definition))
    features = {f['id']: f for f in definition['features']}
    ow = list(definition.get('overworld_radii', (256, 512, 1024)))
    nether = list(definition.get('nether_radii', (64, 128, 256)))
    prepared = []
    for row in req['rows']:
        ids = [row['feature']] if row['kind']=='structure_count' else row['any_of']
        dimension = features[ids[0]]['dimension']
        inside = row['scope']['kind']=='inside_border'
        radius = None if inside else row['scope']['radius']
        scope = 3 if inside else (ow if dimension=='overworld' else nether).index(radius)
        normalizer = (req['border_side']//2 if dimension=='overworld' else 512) if inside else radius
        prepared.append((row, ids, scope, normalizer, None if inside else radius*radius))
    required = [v for v in prepared if v[0]['rule']=='required']
    preferred = [v for v in prepared if v[0]['rule']=='preferred']
    matches, pending = {}, {}
    for summary in summaries:
        if summary.get('border_side') != req['border_side'] or req['anchor_mode'] not in summary.get('anchor_modes', []):
            continue
        feature_map = summary['features']
        blocks = getattr(feature_map, 'blocks', None)
        slots = feature_map.slots if blocks is not None else None
        values = {}

        def value(fid, scope):
            key = (fid, scope)
            if key in values:
                return values[key]
            if blocks is None:
                data = feature_map[fid]
                result = data['counts'][scope], data['complete'][scope], data['nearest_d2']
            else:
                slot, feature = slots[fid]
                block = blocks[slot]
                if not isinstance(block, list) or len(block) != 4:
                    raise ValueError('Invalid packed feature block')
                counts, complete, distance, witness = block
                if feature['kind']=='biome_witness':
                    if type(counts) is not int or not 0 <= counts <= 15:
                        raise ValueError('Invalid packed biome mask')
                    count = int(bool(counts & (1 << scope)))
                else:
                    if not isinstance(counts, list) or len(counts) != 4:
                        raise ValueError('Invalid packed structure counts')
                    count = counts[scope]
                if type(complete) is not int or not 0 <= complete <= 15:
                    raise ValueError('Invalid packed completeness mask')
                if (witness is None) != (distance is None):
                    raise ValueError('Incomplete packed witness')
                result = count, bool(complete & (1 << scope)), distance
            values[key] = result
            return result

        failed, unknown = False, False
        for row, ids, scope, _, _ in required:
            if row['kind']=='structure_count':
                count, complete, _ = value(ids[0], scope)
                if count < row['at_least']:
                    if complete:
                        failed = True
                        break
                    unknown = True
            elif not any(value(fid, scope)[0] > 0 for fid in ids):
                unknown = True
        if failed:
            continue
        distance_tie = 0
        for row, ids, scope, normalizer, radius2 in prepared:
            nearest = None
            for fid in ids:
                count, _, d2 = value(fid, scope)
                if count and d2 is not None and (radius2 is None or d2 <= radius2):
                    nearest = d2 if nearest is None else min(nearest, d2)
            distance_tie += (1000000 if nearest is None else
                min(math.isqrt(nearest * 10**12)//normalizer, 1000000))
        if preferred:
            total = 0
            for row, ids, scope, _, _ in preferred:
                weight = row['importance']
                if row['kind']=='structure_count':
                    count = value(ids[0], scope)[0]
                    total += weight * (min(count, row['at_least']) * LCM // row['at_least'])
                elif any(value(fid, scope)[0] > 0 for fid in ids):
                    total += weight * LCM
        else:
            total, _, _ = scoring.profile_units(summary['legacy'], req['fallback_profile'])
        # Unary Decimal negation uses the caller's context exactly as the oracle.
        key = (-total, distance_tie, int(summary['seed']) & ((1 << 64)-1),
               summary['anchor'][0], summary['anchor'][1], summary['layout_id'])
        destination = pending if unknown else matches
        wid = summary['world_id']
        if wid not in destination or key < destination[wid][0]:
            destination[wid] = key, summary
    winners = [row for _, row in matches.values()]
    winners.extend(row for wid, (_, row) in pending.items() if wid not in matches)
    # Exact original payload/contribution math and final ordering, on one row/world.
    return _rank_features(winners, req, limit, keep_keys=keep_keys, registry=definition)
