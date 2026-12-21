"""Exercise bounded cost windows and independent replay in an isolated synthetic campaign."""
import os
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch


def main():
    here = Path(__file__).resolve().parent
    sys.path[:0] = list(map(str, (here, here.parent / 'source/src', here.parent / 'source/tests/clustering')))
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp).resolve()
        os.environ['CLUSTERING_DATA'] = str(base)
        import trial as t
        from test_rank_storage import _StockFake, _UpperFake
        t.DEPTH = 16
        t.CAP['bands'] = 60*t.DEPTH
        assert t.runs.RUNS_ROOT.is_relative_to(base)
        root = base / 'bands'
        root.mkdir()
        upper, stock = _UpperFake(rate=100), _StockFake(rate=100)
        units = []
        for i in range(60):
            h, d = t.C.family_schedule(17, i)
            units.append(dict(kind='family', low32=i, offset=h, stride=d,
                              labels=[dict(block=i//30, stratum='control')]))
        roster = t.p.seal(root / 'roster.json', dict(units=units, depth=t.DEPTH, pilot_plan_digest='mock'))
        path = t.rc.create_7a_campaign(roster, run_id=t.RUN['bands'], evaluator=upper)
        with patch.object(os, 'cpu_count', return_value=48):
            t.sweep(root, 'bands', roster, path, upper, lambda: False)
            t.finish(root, 'bands', roster, path, upper, stock, lambda: False)
        assert len(t.p.opened(root / 'verification.json')['rows']) >= 24
        assert len((root / 'windows.jsonl').read_text().splitlines()) == 2
        print('Synthetic group timing and verification passed')


if __name__ == '__main__':
    main()
