"""M3c: the first filter's early all-Mansions rejection is exact.

nb_preflight_early_reject (26.70 game-rule v3) runs nb_dynamic_raw_bounds_core
with ALL raw Mansion starts before the noise setup and may only reject. It is
exact iff a superset of a non-empty Mansion list never turns a pass into a
fail, its envelope contains the subset's, and the slot-0 count is monotone.
A C harness drives the real static core; an exhaustive aligned-centre oracle
pins the core's envelope itself.
"""
import os
import subprocess

import numpy as np
import pytest

from scripts.build_blueprint_batch import ROOT, UNITS

pytestmark = pytest.mark.skipif(os.environ.get('SEED_SEARCH_BEDROCK_PROFILE') != '26.70',
                                reason='26.70 M3c first filter')

HARNESS = r'''
#include "bridge.c"
#include "blueprint_batch.inc"
#include <stdio.h>
/* stdin, one case per line: ow nh fort_goal bast_goal mansion_goal nf f.. nb b.. nm m..
 * stdout: possible overlap env0 env1 env2 env3 count_in_env */
int main(void) {
    int ow,nh,fg,bg,mg,nf,nb,nm;
    while(scanf("%d %d %d %d %d",&ow,&nh,&fg,&bg,&mg)==5) {
        static int fort[600],bast[600];static Pos ms[64];
        if(scanf("%d",&nf)!=1)return 2;for(int i=0;i<2*nf;i++)if(scanf("%d",fort+i)!=1)return 2;
        if(scanf("%d",&nb)!=1)return 2;for(int i=0;i<2*nb;i++)if(scanf("%d",bast+i)!=1)return 2;
        if(scanf("%d",&nm)!=1)return 2;for(int i=0;i<nm;i++)if(scanf("%d %d",&ms[i].x,&ms[i].z)!=2)return 2;
        int env[4]={0,0,0,0},overlap=-7;
        int possible=nb_dynamic_raw_bounds_core(fort,nf,bast,nb,fg,bg,env,mg>0?ms:NULL,nm,mg,&overlap,ow,nh);
        int count=0;for(int i=0;i<nm;i++)if(inside(ms[i],env[0],env[1],env[2],env[3]))count++;
        printf("%d %d %d %d %d %d %d\n",possible,overlap,env[0],env[1],env[2],env[3],count);
    }
    return 0;
}
'''


@pytest.fixture(scope='module')
def core(tmp_path_factory):
    out = tmp_path_factory.mktemp('m3c-core')
    (out / 'harness.c').write_text(HARNESS)
    binary = out / 'harness'
    cmd = ['clang', '-O2', '-std=c11', '-fwrapv', '-DSS_BEDROCK_2670=1', '-DSS_SOURCE_FINGERPRINT="test"',
           '-I' + str(ROOT / 'native'), '-I' + str(ROOT / 'vendor/cubiomes-bedrock'), str(out / 'harness.c'),
           *[str(ROOT / f'vendor/cubiomes-bedrock/{u}.c') for u in UNITS], '-lm', '-o', str(binary)]
    subprocess.run(cmd, check=True, capture_output=True, text=True)

    def run(cases):
        lines = []
        for ow, nh, fg, bg, mg, fort, bast, ms in cases:
            flat = lambda pts: ' '.join(f'{x} {z}' for x, z in pts)
            lines.append(f'{ow} {nh} {fg} {bg} {mg} {len(fort)} {flat(fort)} {len(bast)} {flat(bast)} {len(ms)} {flat(ms)}')
        out = subprocess.run([str(binary)], input='\n'.join(lines) + '\n', check=True,
                             capture_output=True, text=True).stdout.splitlines()
        assert len(out) == len(cases)
        return [tuple(map(int, line.split())) for line in out]
    return run


def _edge_values(rng, lo, hi, n):
    """Signed values, biased onto 8-block rounding edges (multiples of 8 and +-1)."""
    base = rng.integers(lo // 8, hi // 8, size=n) * 8
    return np.clip(base + rng.choice([-1, 0, 0, 1, 3, 7], size=n), lo, hi)


def _points(rng, k, lo, hi):
    return [tuple(map(int, p)) for p in zip(_edge_values(rng, lo, hi, k), _edge_values(rng, lo, hi, k))]


def _passes(result, mg, n_list):
    """Caller semantics of nb_dynamic_raw_preflight's bounds + slot-0 step."""
    possible, overlap, *_, count = result
    return possible == 1 and (mg <= 0 or (overlap == 1 and count >= mg)) and (mg <= 0 or n_list >= mg)


def _cases(seed, n):
    rng = np.random.default_rng(seed)
    cases = []
    for i in range(n):
        ow, nh = [(1024, 512), (832, 416)][i % 4 == 3]
        nw = (2000 - ow) // 8 + nh
        fg, bg = int(rng.integers(1, 4)), int(rng.integers(1, 4))
        fort = _points(rng, int(rng.integers(0, 7)), -nw, nw - 1)
        bast = _points(rng, int(rng.integers(0, 7)), -nw, nw - 1)
        mg = int(rng.integers(0, 4))
        full = _points(rng, int(rng.integers(0, 12)), -2000, 1999)
        # Subset: random, exact-goal sized, or empty.
        kind = i % 3
        if kind == 0 or not full:
            sub = [p for p in full if rng.random() < 0.5]
        elif kind == 1:
            sub = list(full[:min(len(full), max(mg, 1))])
        else:
            sub = []
        cases.append((ow, nh, fg, bg, mg, fort, bast, full, sub))
    return cases


@pytest.mark.parametrize('seed', [20261211, 20261212, 20261213])
def test_superset_never_turns_a_pass_into_a_fail(core, seed):
    cases = _cases(seed, 1500)
    subs = core([(ow, nh, fg, bg, mg, f, b, sub) for ow, nh, fg, bg, mg, f, b, full, sub in cases])
    fulls = core([(ow, nh, fg, bg, mg, f, b, full) for ow, nh, fg, bg, mg, f, b, full, sub in cases])
    passes = 0
    for (ow, nh, fg, bg, mg, f, b, full, sub), rs, rf in zip(cases, subs, fulls):
        # Errors (-1) never depend on the Mansion list.
        assert (rs[0] < 0) == (rf[0] < 0)
        if mg > 0 and not sub:
            # Why the early pass is guarded: the core reads an empty list as
            # "no Mansion constraint" and reports no overlap.
            if rs[0] == 1:
                assert rs[1] == 0
            continue
        if _passes(rs, mg, len(sub)):
            passes += 1
            assert _passes(rf, mg, len(full))
            if mg > 0:
                assert rf[2] <= rs[2] and rf[3] <= rs[3] and rf[4] >= rs[4] and rf[5] >= rs[5]
                assert rf[6] >= rs[6]
    assert passes > 100


def test_goal_zero_and_error_paths_match(core):
    fort, bast = [(0, 0), (8, 8)], [(-8, 0), (0, -8)]
    ms = [(100, -100), (-1999, 1999)]
    cases = [(1024, 512, 0, 1, 1, fort, bast, ms), (1024, 512, 1, 0, 1, fort, bast, ms),
             (1024, 512, 1, 1, 0, fort, bast, ms), (1024, 512, 1, 1, 0, fort, bast, [])]
    r = core(cases)
    assert r[0][0] == r[1][0] == -1
    assert r[2][:6] == r[3][:6]  # goal 0: the Mansion list is ignored


def _oracle(ow, nh, fg, bg, mg, fort, bast, ms):
    max_c = 2000 - ow
    c = np.arange(-max_c + (-max_c) % 8, max_c + 1, 8)
    gx, gz = np.meshgrid(c, c, indexing='ij')
    def nether(points):
        n = np.zeros(gx.shape, dtype=int)
        for x, z in points:
            n += (8 * (x - nh) < gx) & (gx <= 8 * (x + nh)) & (8 * (z - nh) < gz) & (gz <= 8 * (z + nh))
        return n
    mask = (nether(fort) >= fg) & (nether(bast) >= bg)
    if mg > 0 and ms:
        near = np.zeros(gx.shape, dtype=bool)
        for x, z in ms:
            near |= (gx - ow <= x) & (x < gx + ow) & (gz - ow <= z) & (z < gz + ow)
        overlap = bool((mask & near).any())
        mask &= near
    else:
        overlap = False
    if not mask.any():
        return 0, overlap, None
    return 1, overlap, [int(gx[mask].min()) - ow, int(gz[mask].min()) - ow,
                        int(gx[mask].max()) + ow - 1, int(gz[mask].max()) + ow - 1]


def test_core_envelope_equals_exhaustive_aligned_centre_union(core):
    """Extends test_dynamic_baseline's aligned-centre oracle to Mansion lists and
    to both halves, so the monotonicity argument rests on a pinned core."""
    cases = [c[:8] for c in _cases(20261214, 240)]
    for case, (possible, overlap, *env, _) in zip(cases, core(cases)):
        ow, nh, fg, bg, mg, fort, bast, ms = case
        if len(fort) < fg or len(bast) < bg:
            assert possible == 0
            continue
        want_possible, want_overlap, want_env = _oracle(*case)
        assert possible == want_possible and overlap == int(want_overlap)
        if possible:
            assert env == want_env
