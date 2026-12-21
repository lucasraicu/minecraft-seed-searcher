"""Small integration check in a disposable namespace with synthetic evaluators and keys."""
from pathlib import Path
import os
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np


def main():
    op = Path(__file__).resolve().parent
    src = op.parent / 'source'
    sys.path[:0] = list(map(str, (op, src / 'src', src / 'tests/clustering')))
    with tempfile.TemporaryDirectory() as d:
        home = Path(d).resolve()
        os.environ['CLUSTERING_DATA'] = str(home)
        import pilot as p
        from test_rank_storage import _StockFake, _UpperFake
        assert p.runs.RUNS_ROOT.is_relative_to(home)
        p.runs.RUNS_ROOT.mkdir(parents=True)
        root = home / 'trial'
        (root / 'charges').mkdir(parents=True)
        p.N, p.COUNT, p.K, p.DEPTH = 4096, 4, 32, 8

        def fake(ids, *, detailed, threads, diagnostics=False):
            keys = ids.view('i4') // 1000
            if not diagnostics:
                return keys
            a = np.ones(len(ids), dtype='i4')
            mat = np.repeat(a[:, None], 10, axis=1)
            return keys, dict(best_center=a, feasible_centers=a, effective_centers=a,
                peak=a, weighted_lsh=a, weighted_nether_bonus=a, best_counts=mat,
                best_basement=a, best_static=a, weighted_counts=mat)

        model = SimpleNamespace(identity={}, tables=lambda: (np.zeros(2),))
        with patch.object(p.rn, 'default_extension', return_value=model), patch.object(p.rn, 'score', fake):
            p.inventory(root, {}, lambda: False)
            plan = p.read_plan(root, {})
            p.seal(root / 'ranking.json', dict(plan=plan['digest'], inputs=p.COUNT*p.N, rate=200000, cpu=2.0, wall=.08192))
            import check_inventory
            assert check_inventory.check(root, {})['verified']
            for b, block in enumerate(plan['blocks']):
                check = p.check_block(root, p.opened(root / 'setup.json'), b, block['scan_start'])
                assert check == block
                original, _, _ = p.fresh.scan_block(p.KEY, p.N, plan['excluded'], start=block['scan_start'])
                scored = p.S.control_hashes(p.DRAW ^ b, original)
                ordered = original[np.lexsort((original, scored))]
                assert [u['low32'] for u in block['units']['control']] == ordered[:p.K].tolist()
        ev, stock = _UpperFake(rate=48), _StockFake(rate=48)
        with patch.object(os, 'cpu_count', return_value=48):
            p.sweep(root, {}, ev, lambda: False)
            p.sweep(root, {}, ev, lambda: False)
            p.finish(root, {}, stock, ev, lambda: False)
            before = ev.polish_calls
            p.finish(root, {}, stock, ev, lambda: False)
            assert before == ev.polish_calls and before > 0
        assert len(p.charges(root)) > 0
        import audit_pilot
        resources = {}
        for stage in ('inventory', 'sweep', 'finish'):
            resources[stage] = root / (stage + '.resources')
            resources[stage].write_text('25 24 1 1')
        audit = audit_pilot.analyze(root, {}, ev, resources, fixture=True)
        assert audit['summary']['pairs'] == p.COUNT
        print('Synthetic pilot passed')


if __name__ == '__main__':
    main()
