"""Scalar/bulk grouping normalizes ordered real native points, never cached answers."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
import pytest
from production_trace import Trace,install,TraceMismatch
from seed_search.backend import Backend


def test_scalar_bulk_grouping_exact_and_corruption_fails():
    points=[[x,63,z] for z in range(-9,9) for x in range(-9,9)]
    record=Trace('record')
    with install(record):
        with Backend(-1) as backend:
            expected=[backend.biome(*p) for p in points]
    oracle=record.finish()
    replay=Trace('replay',expected=oracle)
    with install(replay):
        with Backend(-1) as backend:actual=backend.biome_points(points).tolist()
    replay.finish();assert actual==expected
    for bad in (points[::-1],points[:-1],points+[points[0]]):
        with pytest.raises(TraceMismatch):
            replay=Trace('replay',expected=oracle)
            with install(replay):
                with Backend(-1) as backend:backend.biome_points(bad)
            replay.finish()
