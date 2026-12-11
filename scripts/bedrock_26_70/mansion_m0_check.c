/* M0 item 4 of the Bedrock 26.70 Mansion plan: empirical check of the chunk-centre T/H pre-filter
 * against the untouched game predictor isViableStructurePos(Mansion, ...).
 *
 * Generator setup mirrors the native search exactly: this file includes native/bridge.c compiled with
 * -DSS_BEDROCK_2670=1, uses ss_create (setupGenerator MC_26_50, overworld.bn.mc = MC_26_60) and, per seed,
 * ctx->seed = seed; applySeed(&ctx->overworld, DIM_OVERWORLD, seed) as nb_eval does
 * (native/blueprint_batch.inc:375). Seeds: seed_from_index(index, run_key) of src/seed_search/seeds.py
 * (run_key 0 = the v3 preset's search.run_key). Mansion starts: the region loop of
 * nb_dynamic_raw_preflight (native/blueprint_dynamic.inc:976-982) over [-2000,1999]^2, all raw starts, no cap.
 *
 * Per start: prefilter = isDarkForestPossible(bn, qx, qz) at the chunk-centre quart
 * qx = ((x>>4)*16+8)>>2 (same for z); full = isViableStructurePos(Mansion, g, x, z, 0);
 * y63 = ss_biome(ctx, DIM_OVERWORLD, x, 63, z) (what nb_point records). Also checks that the
 * pre-filter's T/H equal sampleBiomeNoise's np[0..1] at that quart, at the quart y the full check uses.
 *
 * Build (from the worktree root):
 *   cc -O3 -std=c11 -fwrapv -fno-inline-functions -DSS_BEDROCK_2670=1 [-Xpreprocessor -fopenmp -I$P/include
 *      -L$P/lib -lomp -Wl,-rpath,$P/lib] -Inative -Ivendor/cubiomes-bedrock scripts/bedrock_26_70/mansion_m0_check.c
 *      vendor/cubiomes-bedrock/{noise,biomes,layers,biomenoise,cave,generator,finders,util,quadbase,mt}.c -lm -o OUT
 * Usage: OUT START END THREADS OUT_JSON EXAMPLES_JSON
 */
#include "bridge.c"
#include <stdio.h>
#include <inttypes.h>

#define MAXEX 50
enum { K_PALE_Y63, K_HILLSIDE, K_MIXED, K_EDGE, K_OLD_ACCEPT, K_VIOLATION, K_N };
static const char *KNAMES[K_N] = { "pale_garden_y63", "hillside_other_y63", "mixed_area_refused",
                                   "box_edge", "dark_forest_y63_accept", "violation" };
typedef struct { uint64_t index; int64_t seed; int x, z, y63, majority, T, H, full, pre, qy; } Ex;
static Ex ex[K_N][MAXEX];
static int nex[K_N];

static uint64_t seed_from_index(uint64_t index, uint64_t run_key) {
    uint64_t z = index + run_key;
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
    z ^= z >> 31;
    return z;
}

/* T and H exactly as isDarkForestPossible computes them (biomenoise.c:948-968). */
static void prefilter_th(const BiomeNoise *bn, int x, int z, int64_t *T, int64_t *H) {
    double xs[4] = { (double)x, (double)z, 0, 0 };
    double ys[4] = { 0,         (double)x, 0, 0 };
    double zs[4] = { (double)z, 0,         0, 0 };
    double shift[4];
    sampleDoublePerlin_4x(&bn->climate[NP_SHIFT], xs, ys, zs, shift);
    double px = x + shift[0] * 4.0, pz = z + shift[1] * 4.0;
    float t = (float)sampleDoublePerlin(&bn->climate[NP_TEMPERATURE], px, 0, pz);
    float h = (float)sampleDoublePerlin(&bn->climate[NP_HUMIDITY], px, 0, pz);
    *T = (int64_t)(10000.0F * t);
    *H = (int64_t)(10000.0F * h);
}

static int is_allowed(int id) { return id == dark_forest || id == dark_forest_hills || id == pale_garden; }

/* Majority biome over the full check's 17x17 grid (same sampling and warm start as areBiomesViable). */
static int grid_majority(const Generator *g, int x, int z, int qy) {
    int sx = (x >> 4) * 16 + 8, sz = (z >> 4) * 16 + 8;
    int x1 = (sx - 32) >> 2, x2 = (sx + 32) >> 2, z1 = (sz - 32) >> 2, z2 = (sz + 32) >> 2;
    static _Thread_local int cnt[256];
    memset(cnt, 0, sizeof(cnt));
    for (int i = x1; i <= x2; i++) {
        uint64_t dat = 0;
        for (int j = z1; j <= z2; j++) {
            int id = sampleBiomeNoise(&g->bn, NULL, i, qy, j, &dat, 0);
            if (id >= 0 && id < 256) cnt[id]++;
        }
    }
    int best = -1, bn = -1;
    for (int i = 0; i < 256; i++) if (cnt[i] > bn) { bn = cnt[i]; best = i; }
    return best;
}

static void add_ex(int k, Ex e) {
    #pragma omp critical(ex)
    { if (nex[k] < MAXEX) ex[k][nex[k]++] = e; }
}

int main(int argc, char **argv) {
    if (argc != 6) { fprintf(stderr, "usage: %s START END THREADS OUT_JSON EXAMPLES_JSON\n", argv[0]); return 2; }
    uint64_t start = strtoull(argv[1], 0, 10), end = strtoull(argv[2], 0, 10);
    int threads = atoi(argv[3]);
    if (!SS_BEDROCK_2670) { fprintf(stderr, "build with -DSS_BEDROCK_2670=1\n"); return 2; }
    StructureConfig mcfg;
    if (!getStructureConfig(Mansion, MC_26_50, &mcfg)) return 3;
    int msize = mcfg.regionSize * 16;
    uint64_t total = 0, full_n = 0, pre_n = 0, viol = 0, old_n = 0, pale63 = 0, hill63 = 0, th_mismatch = 0,
             seeds_with = 0, mixed = 0, edge = 0;
    (void)threads;
    #pragma omp parallel num_threads(threads) reduction(+:total,full_n,pre_n,viol,old_n,pale63,hill63,th_mismatch,seeds_with,mixed,edge)
    {
        SeedContext *ctx = ss_create(0);
        Generator *g = &ctx->overworld;
        #pragma omp for schedule(static, 64)
        for (int64_t ii = (int64_t)start; ii < (int64_t)end; ii++) {
            uint64_t index = (uint64_t)ii, seed = seed_from_index(index, 0);
            ctx->seed = seed;
            applySeed(&ctx->overworld, DIM_OVERWORLD, seed);
            int any = 0;
            for (int rx = floordiv(-2000, msize); rx <= floordiv(1999, msize); rx++)
              for (int rz = floordiv(-2000, msize); rz <= floordiv(1999, msize); rz++) {
                Pos p;
                if (!(getStructurePos(Mansion, MC_26_50, seed, rx, rz, &p) && inside(p, -2000, -2000, 1999, 1999)))
                    continue;
                total++;
                int qx = ((p.x >> 4) * 16 + 8) >> 2, qz = ((p.z >> 4) * 16 + 8) >> 2;
                int pre = isDarkForestPossible(&g->bn, qx, qz);
                int full = !!isViableStructurePos(Mansion, g, p.x, p.z, 0);
                int64_t T, H;
                prefilter_th(&g->bn, qx, qz, &T, &H);
                float height; int hid;
                mapApproxHeight(&height, &hid, g, NULL, p.x >> 2, p.z >> 2, 1, 1);
                int qy = ((int)height + 23 - 32) >> 2;
                int64_t np[6];
                int centre_id = sampleBiomeNoise(&g->bn, np, qx, qy, qz, NULL, 0);
                if (np[0] != T || np[1] != H) th_mismatch++;
                if ((T >= -1500 && T <= 2000 && H >= 3000) != pre) th_mismatch++;
                pre_n += pre; full_n += full;
                Ex e = { index, (int64_t)seed, p.x, p.z, -1, -1, (int)T, (int)H, full, pre, qy };
                if (full) {
                    any = 1;
                    int y63 = ss_biome(ctx, DIM_OVERWORLD, p.x, 63, p.z);
                    e.y63 = y63;
                    if (y63 == dark_forest) { old_n++; if (nex[K_OLD_ACCEPT] < MAXEX) { e.majority = grid_majority(g, p.x, p.z, qy); add_ex(K_OLD_ACCEPT, e); } }
                    else if (y63 == pale_garden) { pale63++; if (nex[K_PALE_Y63] < MAXEX) { e.majority = grid_majority(g, p.x, p.z, qy); add_ex(K_PALE_Y63, e); } }
                    else { hill63++; if (nex[K_HILLSIDE] < MAXEX) { e.majority = grid_majority(g, p.x, p.z, qy); add_ex(K_HILLSIDE, e); } }
                }
                if (!pre && full) { viol++; e.majority = grid_majority(g, p.x, p.z, qy); add_ex(K_VIOLATION, e); }
                if (pre && !full && is_allowed(centre_id)) {
                    mixed++;
                    if (nex[K_MIXED] < MAXEX) { e.y63 = ss_biome(ctx, DIM_OVERWORLD, p.x, 63, p.z); e.majority = grid_majority(g, p.x, p.z, qy); add_ex(K_MIXED, e); }
                }
                if (T == -1500 || T == -1501 || T == 2000 || T == 2001 || H == 3000 || H == 2999) {
                    edge++;
                    if (nex[K_EDGE] < MAXEX) { e.y63 = ss_biome(ctx, DIM_OVERWORLD, p.x, 63, p.z); e.majority = grid_majority(g, p.x, p.z, qy); add_ex(K_EDGE, e); }
                }
              }
            seeds_with += any;
        }
        ss_destroy(ctx);
    }
    FILE *f = fopen(argv[4], "w");
    if (!f) return 4;
    fprintf(f, "{\n \"start\": %" PRIu64 ", \"end\": %" PRIu64 ", \"run_key\": 0, \"threads\": %d,\n", start, end, threads);
    fprintf(f, " \"mansions_total\": %" PRIu64 ", \"full_accepts\": %" PRIu64 ", \"prefilter_passes\": %" PRIu64 ",\n", total, full_n, pre_n);
    fprintf(f, " \"violations_prefilter_reject_full_accept\": %" PRIu64 ",\n", viol);
    fprintf(f, " \"full_accepts_y63_dark_forest\": %" PRIu64 ", \"full_accepts_y63_pale_garden\": %" PRIu64 ", \"full_accepts_y63_other_hillside\": %" PRIu64 ",\n", old_n, pale63, hill63);
    fprintf(f, " \"seeds_with_full_accept\": %" PRIu64 ", \"prefilter_pass_centre_allowed_full_reject\": %" PRIu64 ",\n", seeds_with, mixed);
    fprintf(f, " \"centre_th_at_box_edge\": %" PRIu64 ", \"th_mismatch_vs_sampleBiomeNoise\": %" PRIu64 ",\n", edge, th_mismatch);
    fprintf(f, " \"pass\": %s\n}\n", (viol == 0 && th_mismatch == 0) ? "true" : "false");
    fclose(f);
    f = fopen(argv[5], "w");
    if (!f) return 4;
    fprintf(f, "{\n \"note\": \"seed = seed_from_index(index, 0); x,z = Mansion start; y63 = ss_biome at (x,63,z); majority = most common biome id on the full check's 17x17 grid at quart y qy; T,H at the chunk-centre quart; biome ids: dark_forest 29, pale_garden 186\"");
    for (int k = 0; k < K_N; k++) {
        fprintf(f, ",\n \"%s\": [", KNAMES[k]);
        for (int i = 0; i < nex[k]; i++) {
            Ex *e = &ex[k][i];
            fprintf(f, "%s\n  {\"index\": %" PRIu64 ", \"seed\": %" PRId64 ", \"x\": %d, \"z\": %d, \"y63\": %d, \"majority\": %d, \"T\": %d, \"H\": %d, \"full\": %d, \"prefilter\": %d, \"qy\": %d}",
                    i ? "," : "", e->index, e->seed, e->x, e->z, e->y63, e->majority, e->T, e->H, e->full, e->pre, e->qy);
        }
        fprintf(f, "%s]", nex[k] ? "\n " : "");
    }
    fprintf(f, "\n}\n");
    fclose(f);
    printf("mansions=%" PRIu64 " full=%" PRIu64 " pre=%" PRIu64 " violations=%" PRIu64 " th_mismatch=%" PRIu64 "\n", total, full_n, pre_n, viol, th_mismatch);
    return (viol == 0 && th_mismatch == 0) ? 0 : 1;
}
