"""Shared fixtures. Raw layouts used by this suite: ascending low32 [0, 24576), six unsigned edge
values and keyed-permutation indices [0, 4096) (see notes/PROGRESS.md for the ledger)."""
import pytest

from seed_search.clustering import calibrate
from seed_search.clustering.native import Extension

CAL_START, CAL_COUNT = 16384, 2048     # calibration slice, disjoint from scan fixtures [0, 16384)


@pytest.fixture(scope='session')
def ext():
    return Extension()


@pytest.fixture(scope='session')
def tables(ext):
    return {p: calibrate.build(ext, p, method='random-window', order='ascending', sample_key=0, center_key=0x5eed,
                               start=CAL_START, count=CAL_COUNT, threads=4, test_only=True)
            for p in ('initial', 'trial')}


@pytest.fixture(scope='session')
def contexts(ext, tables):
    return {p: ext.context(p, t) for p, t in tables.items()}


# ---- run fixtures (steps 4-7): everything under ../runs/.pytest-<id>, removed afterwards ----------
import shutil
import uuid

from seed_search.clustering import policy as P, runs, store

SCAN_END = 1024
SMALL_CAP = {'overall': 12, **{c: 4 for c in P.CATEGORY_NAMES}}


@pytest.fixture(scope='session')
def runs_root():
    root = runs.check_root(runs.RUNS_ROOT) / f'.pytest-{uuid.uuid4().hex[:8]}'
    root.mkdir(parents=True)
    yield root
    shutil.rmtree(root, ignore_errors=True)


@pytest.fixture(scope='session')
def cal_runs(ext, runs_root):
    for p in ('initial', 'trial'):
        calibrate.create_run(f'cal-{p}', ext, p, root=runs_root, method='random-window', order='ascending',
                             sample_key=0, center_key=0x5eed, start=CAL_START, count=CAL_COUNT, threads=4,
                             test_only=True)
    return {p: f'cal-{p}' for p in ('initial', 'trial')}


def new_scan(ext, root, run_id, *, profile='initial', mode='adaptive', end=SCAN_END, capacity=SMALL_CAP, **kw):
    return store.create(run_id, ext=ext, table_run=f'cal-{profile}', profile=profile, order='ascending', key=None,
                        start=0, end=end, mode=mode, control_key=7, capacity=capacity, root=root, **kw)


@pytest.fixture(scope='session')
def reference_scan(ext, runs_root, cal_runs):
    """One complete uninterrupted adaptive scan with its export: the recovery baseline."""
    path = new_scan(ext, runs_root, 'reference')
    with store.Scan(path, ext) as scan:
        assert scan.run(workers=4, batch=128) == 'complete'
    return path, store.export(path, ext)
