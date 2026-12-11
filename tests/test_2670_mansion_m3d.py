"""M3d: the chunk-centre T/H pre-filter before the full Mansion grid in nb_pair (26.70 game rule).

The pre-filter is a necessary condition of isViableStructurePos(Mansion) for the MC_26_60 table (M0,
tests/test_2670_mansion_prefilter.py), so nb_pair's flag (and the mansion_cache entry) cannot change.
These tests compile scripts/bedrock_26_70/mansion_m3d_check.c against this checkout's real native
code (bridge.c + blueprint_batch.inc, 26.70 profile) and check:
- soundness and flag identity on every Mansion start of 1,000 seeds (about 10,000 starts) and on the
  M0 natural fixtures (Pale Garden, hillside, mixed-area, box-edge and Dark Forest starts);
- the M3a mirror in nb_mansion_humidity_quart: identical to the historical sampleDoublePerlin_4x
  version on random quarts, negative included, with the shift samples equal bit for bit.
The old rule and 26.52 keep isViableStructurePos alone (source check below).
"""
import json
import re
import subprocess
from pathlib import Path

import pytest

from seed_search.profile import loaded_profile

ROOT = Path(__file__).resolve().parents[1]
PROFILE = loaded_profile()
UNITS = ('noise', 'biomes', 'layers', 'biomenoise', 'cave', 'generator', 'finders', 'util', 'quadbase', 'mt')

# (seed, Mansion x, Mansion z) from runs/bedrock-26.70/mansion-track-c/m0/examples.json (M0 1M check).
M0_STARTS = [
    (4159333935134431388, -1896, 1896), (-7424317274981271129, 1752, -1912), (-6125884071529927740, 1448, -1144),
    (2470360888147579718, 1864, 1848), (4369718896105940344, -696, -808), (6075496783915070498, 1672, -1848),
    (2080755895365738271, -344, -920), (1450036368058047136, 344, -1736), (-697769192695675999, 232, 472),
    (-597992590279707788, 600, 504), (-7751993237612517269, 760, 664), (-6046381509551485373, 1688, 1752),
    (2636708703816862897, -936, -632), (-3555821942242624108, -872, 1784), (1602917530449241917, 1496, 1720),
    (2242057297156392750, 824, 424), (2360223241509524438, -1256, 1848), (1640519314310404836, -776, -824),
    (-2101649696883290592, 424, 1960), (-4931439307406717443, -952, -600), (6608690593905429294, -744, 456),
    (1152118935589937399, -776, 1704), (4627210300169028734, 1640, 488), (3020598731553304092, 168, -552),
    (1354835845960412941, 1880, -920), (6191531662916611451, 1896, 408), (-2435095552845641726, -952, -680),
    (1295831481829114295, -680, 1624), (15435432680463397, 1720, 1832), (-1892507183290322693, 1928, 184),
    (-1283923724327872863, 1896, 632), (5204947541785628596, -584, -808), (5033133523810244364, 392, -1752),
    (-2606959012126976886, 1816, -1080), (5290493523902898555, -856, -1016), (2836776243797482023, 1784, -872),
    (4470099030836422295, 328, -760), (-6868301278855311359, 392, 792), (5474818201164513130, -792, 216),
    (6549126892833506735, 600, 1656), (1406385026842934749, -1976, 728), (3095765831458305725, -1896, 344),
    (-2763092558525963714, 1720, 1832), (-3035944600720055907, 136, 728), (6578584201655044207, -712, 616),
    (5408773811824755250, 344, -888), (-4229146315005415637, 232, -728), (-2202869730063180930, 744, -904),
    (-5429072485385820510, -1960, 1960), (-5478062614473657673, -1944, 1496), (-5772144915934649846, 296, 1736),
    (6423967226798402632, 1688, -872), (-3214017441995145008, 440, -1768), (-5027700336953360226, 1688, -776),
    (6515602048471865936, 1560, 504), (-5544215235493965951, -792, 872), (7105526566306111769, -584, 1672),
    (-2683025870398163245, 328, -488), (-5278393320434088484, -904, 1592), (2240503900052334064, 600, 264),
]


@pytest.fixture(scope='module')
def check(tmp_path_factory):
    out = tmp_path_factory.mktemp('m3d') / 'mansion_m3d_check'
    cmd = ['cc', '-O3', '-std=c11', '-fwrapv', '-fno-inline-functions', '-DSS_BEDROCK_2670=1', '-Wno-unknown-pragmas',
           '-Inative', '-Ivendor/cubiomes-bedrock', 'scripts/bedrock_26_70/mansion_m3d_check.c',
           *[f'vendor/cubiomes-bedrock/{u}.c' for u in UNITS], '-lm', '-o', str(out)]
    subprocess.run(cmd, cwd=ROOT, check=True, capture_output=True)
    return out


def run(check, *args):
    proc = subprocess.run([str(check), *map(str, args)], capture_output=True, text=True, timeout=300)
    result = json.loads(proc.stdout)
    assert proc.returncode == 0, result
    return result


def test_prefilter_never_rejects_a_viable_start_and_flags_are_unchanged(check, tmp_path):
    fixtures = tmp_path / 'm0-starts.txt'
    fixtures.write_text(''.join(f'{s} {x} {z}\n' for s, x, z in M0_STARTS))
    r = run(check, 'sound', 0, 1000, fixtures)
    assert r['starts'] > 9000 and r['viable'] > 30 and r['prefilter_rejects'] > r['starts'] // 2
    assert r['prefilter_reject_but_viable'] == r['flag_mismatches'] == r['old_rule_flag_mismatches'] == 0
    assert r['fixture_starts'] == len(M0_STARTS) and r['fixture_viable'] >= 36
    assert r['fixture_prefilter_rejects'] > 0
    assert (r['fixture_prefilter_reject_but_viable'] == r['fixture_flag_mismatches'] ==
            r['fixture_old_rule_flag_mismatches'] == 0)


def test_humidity_helper_scalar_shift_equals_the_4x_version(check):
    r = run(check, 'helper', 64, 4000)
    assert r['samples'] == 64 * 4000 and 0 < r['humid'] < r['samples']
    assert r['mismatches'] == r['shift_bit_mismatches'] == 0


def test_prefilter_is_compiled_only_for_the_2670_game_rule():
    src = (ROOT / 'native/blueprint_batch.inc').read_text()
    body = src[src.index('static int nb_mansion_viable('):src.index('static int nb_pair(')]
    assert re.search(r'#if SS_BEDROCK_2670\s*\n\s*if\(w->p->mansion_rule==NB_MANSION_RULE_GAME&&'
                     r'!nb_mansion_prefilter\(&w->ctx->overworld\.bn,x,z\)\)return 0;\s*\n#endif', body)
    assert 'return !!isViableStructurePos(Mansion,&w->ctx->overworld,x,z,0);' in body
    pair = src[src.index('static int nb_pair('):]
    pair = pair[:pair.index('\n}\n')]
    assert 'w->flags[i]=nb_mansion_viable(w,x,z);' in pair
    assert 'isViableStructurePos' not in pair
    helper = (ROOT / 'native/blueprint_dynamic.inc').read_text()
    helper = helper[helper.index('static int nb_mansion_humidity_quart('):]
    helper = helper[:helper.index('\n}\n')]
    assert 'sampleDoublePerlin_4x' not in helper
