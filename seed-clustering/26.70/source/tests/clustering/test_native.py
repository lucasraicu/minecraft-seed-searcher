"""Steps 2-3: placement parity, oracle parity and agreement of the three execution modes."""
import numpy as np
import pytest

from seed_search.clustering import policy as P
from seed_search.clustering.native import (NativeError, layout_from_positions, points_from_layout, proposal_entry)
from seed_search.clustering.oracle import Oracle

EDGES = [0, 1, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff]


def fields(e):
    common = (e['grid'], e['distance'], tuple(e['alloc']))
    if 'numerator' in e:          # overall and control entries
        return common + (e['numerator'], e['passed'], e['votes'], tuple(e['keys']), tuple(e['twice']))
    return common + (e['key'],)


def by_board(rows):
    out = {}
    for r in rows:
        e = proposal_entry(r)
        out[(e['low32'], e['board'])] = e
    return out


def test_placement_parity_scalar_avx2_vendor(ext, contexts):
    ctx = contexts['initial']
    seen = {k: 0 for k in range(11)}
    negative = basements = 0
    for low in EDGES + list(range(58)):
        opt = ctx.positions(low)
        assert opt == ctx.positions(low, reference=True), low
        assert opt == ctx.positions(low, 0x9E3779B9, reference=True), low       # upper half is irrelevant
        if ext.avx2_usable:
            assert opt == ctx.positions(low, flags=('avx2',)), low
        for k, x, z, b in opt:
            seen[k] += 1
            negative += x < 0 or z < 0
            basements += b
            lo, hi = (-634, 634) if k in (5, 6) else (-2000, 2000)
            assert lo <= x < hi and lo <= z < hi
    assert all(seen.values()) and negative and basements


def test_basement_float_threshold(ext):
    assert not ext.float_basement(0x7FFFFFBF)
    assert ext.float_basement(0x7FFFFFC0) and ext.float_basement(0x7FFFFFFF) and ext.float_basement(0x80000000)
    vals = [ext.float_basement(v) for v in range(0x7FFFFF00, 0x80000100)]
    assert vals == sorted(vals)


@pytest.mark.parametrize('profile', ['initial', 'trial'])
def test_exhaustive_and_control_match_oracle(contexts, tables, profile):
    ctx, oracle = contexts[profile], Oracle(profile, tables[profile])
    lows = [64, 65, 66, 67, 0xffffffff]
    rows, _ = ctx.batch(lows, mode='exhaustive')
    crow, _ = ctx.batch(lows, mode='control')
    native = by_board(rows) | by_board(crow)
    for low in lows:
        lay = layout_from_positions(low, ctx.positions(low))
        ref = oracle.evaluate(lay, control=True)
        for board, e in ref.items():
            n = native.get((low, board))
            if e is None:
                assert n is None, (low, board)
                continue
            assert n is not None, (low, board)
            assert fields(n) == fields(dict(e, board=board)), (low, board)
        cal, _ = ctx.batch([low] * 3, mode='calibrate', grid=[0, 1922, 3843])
        for row, g in zip(cal, (0, 1922, 3843)):
            assert tuple(int(k) for k in row['keys']) == oracle.center_keys(lay, g)
        best, _ = ctx.batch([low], mode='best_grid')
        assert tuple(int(k) for k in best[0]['keys']) == oracle.best_grid_keys(lay)
        red, _ = ctx.batch([low], mode='reduced')
        _, _, cnt = oracle.counts(lay)
        expect = max(((int(cnt['bastion'][g] >= 2 and cnt['fortress'][g] >= 1)), int(cnt['mansion'][g]),
                      int(cnt['outpost'][g]), int(cnt['monument'][g])) for g in range(P.GRID_SIZE))
        assert int(red[0]['keys'][0]) == expect[0] << 24 | expect[1] << 16 | expect[2] << 8 | expect[3]


def primary(e):
    return e['numerator'] if e['board'] == 'overall' else e['key']


@pytest.mark.parametrize('profile', ['initial', 'trial'])
def test_exhaustive_local_adaptive_agree(ext, contexts, profile):
    ctx = contexts[profile]
    lows = np.arange(0, 2048, dtype=np.uint32)
    ref = by_board(ctx.batch(lows, mode='exhaustive', threads=8)[0])
    variants = [dict(), dict(flags=('region_skip',)), dict(flags=('expl_first',)), dict(threads=1)]
    if ext.avx2_usable:
        variants.append(dict(flags=('avx2', 'region_skip', 'expl_first'), threads=4))
    for v in variants:
        got = by_board(ctx.batch(lows, mode='local', threads=v.get('threads', 8), flags=v.get('flags', ()))[0])
        assert {k: fields(e) for k, e in got.items()} == {k: fields(e) for k, e in ref.items()}, v
    # A committed snapshot with full boards: cutoffs at a mid-ranked primary value per board.
    cut = []
    for b in P.BOARDS:
        vals = sorted((primary(e) for (low, bb), e in ref.items() if bb == b), reverse=True)
        cut.append(vals[min(len(vals) - 1, 40)] if vals else 0)
    snap = {'full': [1] * 6, 'cut': cut}
    expect = {k: fields(e) for k, e in ref.items() if primary(e) >= cut[P.BOARDS.index(k[1])]}
    for flags in ((), ('region_skip', 'expl_first')):
        rows, status = ctx.batch(lows, mode='adaptive', snapshot=snap, flags=flags, threads=8)
        assert {k: fields(e) for k, e in by_board(rows).items()} == expect
    # Adaptive pruning must actually avoid work, not just discard results.
    _, s_local = ctx.batch(lows, mode='local', threads=8)
    _, s_skip = ctx.batch(lows, mode='local', threads=8, flags=('region_skip',))
    assert status['regions'].sum() < s_local['regions'].sum() <= len(lows) * 788
    assert s_skip['regions'].sum() <= s_local['regions'].sum()


def test_hand_fixture_points_match_oracle(ext, tables):
    from tests.clustering.test_policy_oracle import five_of_five, base, layout, pts
    ctx, oracle = ext.context('initial', tables['initial']), Oracle('initial', tables['initial'])
    cases = [five_of_five(3), layout(4, **base(ancient_city=[], bastion=[])),
             layout(5, slots=[(0, 300, True), (16, 300, False)], **base()), layout(6)]
    for lay in cases:
        ref = oracle.evaluate(lay, control=True)
        for mode in ('exhaustive', 'local'):
            rows, _ = ctx.eval_points(lay.low32, points_from_layout(lay), mode=mode)
            got = by_board(rows)
            if mode == 'exhaustive':
                got |= by_board(ctx.eval_points(lay.low32, points_from_layout(lay), mode='control')[0])
            for board, e in ref.items():
                if board == 'control' and mode != 'exhaustive':
                    continue
                n = got.get((lay.low32, board))
                assert (n is None) == (e is None), (lay.low32, board, mode)
                if e is not None:
                    assert fields(n) == fields(dict(e, board=board)), (lay.low32, board, mode)


def test_native_refusals(ext, contexts, tables):
    ctx = contexts['initial']
    with pytest.raises(NativeError) as err:
        ctx.batch([1, 2], mode='exhaustive', flags=('region_skip',))
    assert err.value.code == -1
    with pytest.raises(NativeError):
        ctx.batch([1], threads=0)
    with pytest.raises(NativeError) as err:
        ctx.eval_points(1, [(0, 0, 0, 0)] * 17)
    assert err.value.code == -5
    ffi, lib = ext.ffi, ext.lib
    out = np.zeros(11, dtype=ext.dtype)
    status = np.zeros(2, dtype=ext.status_dtype)
    inputs = np.zeros(2, dtype=ext.input_dtype)
    rc = lib.cl_batch(ctx._ptr, ffi.cast('const CLInput *', ffi.from_buffer(inputs)), 2, 1, 0, ffi.NULL, 1,
                      ffi.cast('CLProposal *', ffi.from_buffer(out)), 11, ffi.cast('CLStatus *', ffi.from_buffer(status)))
    assert rc == -4                                    # capacity below six per input fails before any work
    assert not status['nproposals'].any()
    cfg = ffi.new('CLConfig *')
    refs = np.array([3, 2, 1], dtype=np.uint64)
    cfg.abi, cfg.nref = 2, 3
    for i in range(5):
        cfg.refs[i] = ffi.cast('const uint64_t *', ffi.from_buffer(refs))
    err_code = ffi.new('int32_t *')
    assert lib.cl_create(cfg, err_code) == ffi.NULL and err_code[0] == -2
    cfg.abi = 1
    assert lib.cl_create(cfg, err_code) == ffi.NULL and err_code[0] == -3      # unsorted references
