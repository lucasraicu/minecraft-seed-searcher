/* M3d checks against the real native code (bridge.c + blueprint_batch.inc, 26.70 profile):
 *
 *   helper SEED_COUNT QUARTS   M3a mirror: nb_mansion_humidity_quart (scalar shift) equals the
 *                              historical sampleDoublePerlin_4x version, on random quarts
 *                              (negative included) for SEED_COUNT seeds; the two shift samples
 *                              are also compared bit for bit.
 *   sound START END [FILE]     For every Mansion start in [-2000,1999]^2 (nb_dynamic_raw_preflight's
 *                              region loop) of seed_from_index(i, 0), i in [START, END), and for each
 *                              "seed x z" line of FILE: under the game rule, a pre-filter reject
 *                              implies an isViableStructurePos reject, and the flag nb_pair records
 *                              (nb_mansion_viable) equals the old flag (isViableStructurePos alone);
 *                              under the old rule the flag is isViableStructurePos.
 *
 * Exit 0 only if every comparison holds. Build: mansion_m0_check_build.sh-style flags, see
 * tests/test_2670_mansion_m3d.py.
 */
#include "bridge.c"
#include "blueprint_batch.inc"
#include <stdio.h>
#include <inttypes.h>

static uint64_t seed_from_index(uint64_t index, uint64_t run_key) {
    uint64_t z = index + run_key;
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
    z ^= z >> 31;
    return z;
}

/* The helper before M3a, verbatim. */
static int old_humidity_quart(const BiomeNoise *bn,int qx,int qz) {
    double xs[4]={(double)qx,(double)qz,0,0};
    double ys[4]={0,(double)qx,0,0};
    double zs[4]={(double)qz,0,0,0};
    double shift[4];
    sampleDoublePerlin_4x(&bn->climate[NP_SHIFT],xs,ys,zs,shift);
    double px=qx+shift[0]*4.0,pz=qz+shift[1]*4.0;
    float h=(float)sampleDoublePerlin(&bn->climate[NP_HUMIDITY],px,0,pz);
    return (int64_t)(10000.0F*h)>=3000;
}

static uint64_t rng_state = 0x2670d3d3ULL;
static uint64_t rnd(void) { rng_state = rng_state * 6364136223846793005ULL + 1442695040888963407ULL; return rng_state >> 11; }

static int helper(int seeds, int quarts) {
    SeedContext *ctx = ss_create(0);
    long n = 0, bad = 0, bad_shift = 0, ones = 0;
    for (int s = 0; s < seeds; s++) {
        uint64_t seed = seed_from_index((uint64_t)s * 7919u, 0);
        applySeed(&ctx->overworld, DIM_OVERWORLD, seed);
        const BiomeNoise *bn = &ctx->overworld.bn;
        for (int q = 0; q < quarts; q++) {
            int span = q % 3 == 0 ? 600 : q % 3 == 1 ? 20000 : 4000000;
            int qx = (int)(rnd() % (2u * span + 1)) - span, qz = (int)(rnd() % (2u * span + 1)) - span;
            int a = old_humidity_quart(bn, qx, qz), b = nb_mansion_humidity_quart(bn, qx, qz);
            n++; ones += b; bad += a != b;
            double xs[4]={(double)qx,(double)qz,0,0}, ys[4]={0,(double)qx,0,0}, zs[4]={(double)qz,0,0,0}, sh[4];
            sampleDoublePerlin_4x(&bn->climate[NP_SHIFT], xs, ys, zs, sh);
            double sx = sampleDoublePerlin(&bn->climate[NP_SHIFT], qx, 0, qz);
            double sz = sampleDoublePerlin(&bn->climate[NP_SHIFT], qz, qx, 0);
            if (memcmp(&sx, &sh[0], sizeof sx) || memcmp(&sz, &sh[1], sizeof sz)) bad_shift++;
        }
    }
    ss_destroy(ctx);
    printf("{\"mode\": \"helper\", \"samples\": %ld, \"humid\": %ld, \"mismatches\": %ld, \"shift_bit_mismatches\": %ld}\n",
           n, ones, bad, bad_shift);
    return bad || bad_shift || ones == 0 || ones == n;
}

typedef struct { long starts, viable, pre_reject, pre_reject_viable, flag_mismatch, old_rule_mismatch; } Counts;

static void check_start(NBWorker *game, NBWorker *old, int x, int z, Counts *c) {
    int full = !!isViableStructurePos(Mansion, &game->ctx->overworld, x, z, 0);
    int pre = nb_mansion_prefilter(&game->ctx->overworld.bn, x, z);
    c->starts++; c->viable += full;
    if (!pre) { c->pre_reject++; if (full) c->pre_reject_viable++; }
    if (nb_mansion_viable(game, x, z) != full) c->flag_mismatch++;
    if (nb_mansion_viable(old, x, z) != full) c->old_rule_mismatch++;
}

static int sound(uint64_t start, uint64_t end, const char *file) {
    SeedContext *ctx = ss_create(0);
    NBPolicy pg, po; memset(&pg, 0, sizeof pg); memset(&po, 0, sizeof po);
    pg.mansion_rule = NB_MANSION_RULE_GAME; po.mansion_rule = NB_MANSION_RULE_DARK_Y63;
    NBWorker wg, wo; memset(&wg, 0, sizeof wg); memset(&wo, 0, sizeof wo);
    wg.ctx = wo.ctx = ctx; wg.p = &pg; wo.p = &po;
    StructureConfig mcfg;
    if (!getStructureConfig(Mansion, MC_26_50, &mcfg)) return 3;
    int msize = mcfg.regionSize * 16;
    Counts c = {0}, f = {0};
    for (uint64_t i = start; i < end; i++) {
        uint64_t seed = seed_from_index(i, 0);
        ctx->seed = seed; applySeed(&ctx->overworld, DIM_OVERWORLD, seed);
        for (int rx = floordiv(-2000, msize); rx <= floordiv(1999, msize); rx++)
          for (int rz = floordiv(-2000, msize); rz <= floordiv(1999, msize); rz++) {
            Pos p;
            if (getStructurePos(Mansion, MC_26_50, seed, rx, rz, &p) && inside(p, -2000, -2000, 1999, 1999))
                check_start(&wg, &wo, p.x, p.z, &c);
          }
    }
    if (file) {
        FILE *in = fopen(file, "r");
        if (!in) return 4;
        long long s; int x, z;
        while (fscanf(in, "%lld %d %d", &s, &x, &z) == 3) {
            ctx->seed = (uint64_t)s; applySeed(&ctx->overworld, DIM_OVERWORLD, (uint64_t)s);
            check_start(&wg, &wo, x, z, &f);
        }
        fclose(in);
    }
    ss_destroy(ctx);
    printf("{\"mode\": \"sound\", \"seeds\": %" PRIu64 ", \"starts\": %ld, \"viable\": %ld, \"prefilter_rejects\": %ld, "
           "\"prefilter_reject_but_viable\": %ld, \"flag_mismatches\": %ld, \"old_rule_flag_mismatches\": %ld, "
           "\"fixture_starts\": %ld, \"fixture_viable\": %ld, \"fixture_prefilter_rejects\": %ld, "
           "\"fixture_prefilter_reject_but_viable\": %ld, \"fixture_flag_mismatches\": %ld, \"fixture_old_rule_flag_mismatches\": %ld}\n",
           end - start, c.starts, c.viable, c.pre_reject, c.pre_reject_viable, c.flag_mismatch, c.old_rule_mismatch,
           f.starts, f.viable, f.pre_reject, f.pre_reject_viable, f.flag_mismatch, f.old_rule_mismatch);
    return c.pre_reject_viable || c.flag_mismatch || c.old_rule_mismatch ||
           f.pre_reject_viable || f.flag_mismatch || f.old_rule_mismatch;
}

int main(int argc, char **argv) {
    if (!SS_BEDROCK_2670) { fprintf(stderr, "build with -DSS_BEDROCK_2670=1\n"); return 2; }
    if (argc == 4 && !strcmp(argv[1], "helper")) return helper(atoi(argv[2]), atoi(argv[3]));
    if ((argc == 4 || argc == 5) && !strcmp(argv[1], "sound"))
        return sound(strtoull(argv[2], 0, 10), strtoull(argv[3], 0, 10), argc == 5 ? argv[4] : NULL);
    fprintf(stderr, "usage: %s helper SEEDS QUARTS | sound START END [FILE]\n", argv[0]);
    return 2;
}
