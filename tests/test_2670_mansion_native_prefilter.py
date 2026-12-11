"""Game-rule Mansion pre-filter (Bedrock 26.70, track C M1 phase 2).

The pre-filter tests temperature/humidity (T in [-1500,2000], H >= 3000) at the
chunk-centre quart (((x>>4)*16+8)>>2, same for z): one of the 17x17 points the
game's isViableStructurePos(Mansion) samples, and by the M0 leaf proof a
necessary condition. A C harness calls the very helpers the first filter uses.
"""
import json
import os
import subprocess

import pytest

from scripts.build_blueprint_batch import ROOT, UNITS
from seed_search.realm.native_batch import seeds_np

pytestmark = pytest.mark.skipif(os.environ.get('SEED_SEARCH_BEDROCK_PROFILE') != '26.70',
                                reason='26.70 native Mansion pre-filter')

HARNESS = r'''
#include "bridge.c"
#include "blueprint_batch.inc"
#include <stdio.h>
#include <stdlib.h>
int main(int argc,char **argv) {
    /* mode q: quart formula; mode s: seed list -> every Mansion start in [-4000,3999]^2. */
    if(argv[1][0]=='q') {
        for(int i=2;i<argc;i++){int v=atoi(argv[i]);printf("%d %d\n",v,nb_mansion_quart(v));}
        return 0;
    }
    StructureConfig cfg;if(!getStructureConfig(Mansion,MC_26_50,&cfg))return 2;
    int size=cfg.regionSize*16;
    for(int i=2;i<argc;i++) {
        uint64_t seed=(uint64_t)strtoll(argv[i],NULL,10);
        SeedContext *ctx=ss_create(seed);if(!ctx)return 3;
        const BiomeNoise *bn=&ctx->overworld.bn;
        for(int rx=floordiv(-4000,size);rx<=floordiv(3999,size);rx++)
          for(int rz=floordiv(-4000,size);rz<=floordiv(3999,size);rz++) {
            Pos p;if(!getStructurePos(Mansion,MC_26_50,seed,rx,rz,&p))continue;
            int qx=nb_mansion_quart(p.x),qz=nb_mansion_quart(p.z);
            printf("%s %d %d %d %d %d %d\n",argv[i],p.x,p.z,
                   nb_mansion_humidity_quart(bn,qx,qz),nb_mansion_prefilter(bn,p.x,p.z),
                   !!isViableStructurePos(Mansion,&ctx->overworld,p.x,p.z,0),
                   ss_biome(ctx,DIM_OVERWORLD,p.x,63,p.z));
          }
        ss_destroy(ctx);
    }
    return 0;
}
'''


@pytest.fixture(scope='module')
def harness(tmp_path_factory):
    out = tmp_path_factory.mktemp('mansion-prefilter')
    (out / 'harness.c').write_text(HARNESS)
    binary = out / 'harness'
    cmd = ['clang', '-O2', '-std=c11', '-fwrapv', '-DSS_BEDROCK_2670=1', '-DSS_SOURCE_FINGERPRINT="test"',
           '-I' + str(ROOT / 'native'), '-I' + str(ROOT / 'vendor/cubiomes-bedrock'), str(out / 'harness.c'),
           *[str(ROOT / f'vendor/cubiomes-bedrock/{u}.c') for u in UNITS], '-lm', '-o', str(binary)]
    subprocess.run(cmd, check=True, capture_output=True, text=True)
    return binary


def _run(binary, *args):
    return subprocess.run([str(binary), *map(str, args)], check=True, capture_output=True, text=True).stdout


def test_chunk_centre_quart_matches_the_game_at_negative_coordinates(harness):
    values = [-4001, -1993, -1000, -33, -32, -17, -16, -15, -9, -8, -1, 0, 1, 7, 8, 15, 16, 17, 1000, 3999]
    got = dict(tuple(map(int, line.split())) for line in _run(harness, 'q', *values).splitlines())
    # Python's >> floors like the game's arithmetic shift (finders.c chunkX = x >> 4).
    assert got == {v: ((v >> 4) * 16 + 8) >> 2 for v in values}
    assert got[-1] == got[-16] == -2 and got[-17] == -6 and got[0] == got[15] == 2


def test_prefilter_never_rejects_a_viable_mansion(harness):
    seeds = [5780976786115285109, 4784358843064175824, -6037411633544026721,
             *[int(s) for s in seeds_np(0, 160, 2026121005)]]
    rows = [line.split() for line in _run(harness, 's', *seeds).splitlines()]
    starts = [(int(x), int(z), int(h), int(pre), int(viable), int(y63)) for _, x, z, h, pre, viable, y63 in rows]
    assert len(starts) > 4000
    # Necessary condition: no viable Mansion is rejected, at any sign of x or z.
    assert [s for s in starts if s[4] and not s[3]] == []
    # The humidity stage is part of the pre-filter (staged order only).
    assert all(h or not pre for _, _, h, pre, _, _ in starts)
    # Non-vacuous: rejects and viable starts occur in every quadrant.
    for sx in (-1, 1):
        for sz in (-1, 1):
            quadrant = [s for s in starts if (s[0] < 0) == (sx < 0) and (s[1] < 0) == (sz < 0)]
            assert any(not s[3] for s in quadrant) and any(s[4] for s in quadrant)
    # The game rule's point: viable Mansions whose Y=63 biome is not Dark Forest pass.
    dark = 29
    assert any(s[4] and s[3] and s[5] != dark for s in starts)
    print(json.dumps({'starts': len(starts), 'prefilter_pass': sum(s[3] for s in starts),
                      'viable': sum(s[4] for s in starts)}))
