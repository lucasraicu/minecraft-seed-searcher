/* Native two-pass ranked-family kernel, table generator, fused reference scorer, and diagnostics.
 * Portable C11 with pthreads; AVX2 MT19937 4-output kernel gated at runtime on x86_64. */
#include "ranked.h"
#include "finders.h"
#include "biomenoise.h"

#ifdef RANK_INLINE_STRUCT_CONFIG
static int rank_get_structure_config(int structureType, int mc, StructureConfig *sconf) {
    if (mc != MC_26_50 || !sconf) return 0;
    switch (structureType) {
    case Desert_Pyramid: *sconf = (StructureConfig){14357617,  32, 24, Desert_Pyramid, DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Jungle_Pyramid: *sconf = (StructureConfig){14357617,  32, 24, Jungle_Pyramid, DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Swamp_Hut:      *sconf = (StructureConfig){14357617,  32, 24, Swamp_Hut,      DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Igloo:          *sconf = (StructureConfig){14357617,  32, 24, Igloo,          DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Outpost:        *sconf = (StructureConfig){165745296, 80, 56, Outpost,        DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Village:        *sconf = (StructureConfig){10387312,  34, 26, Village,        DIM_OVERWORLD, 0.02f, BEDROCK_RANDOM}; return 1;
    case Stronghold:     *sconf = (StructureConfig){97858791, 200,150, Stronghold,     DIM_OVERWORLD, 0.25f, BEDROCK_RANDOM}; return 1;
    case Shipwreck:      *sconf = (StructureConfig){165745295, 24, 20, Shipwreck,      DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Monument:       *sconf = (StructureConfig){10387313,  32, 27, Monument,       DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Mansion:        *sconf = (StructureConfig){10387319,  80, 60, Mansion,        DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Ruined_Portal:  *sconf = (StructureConfig){40552231,  40, 25, Ruined_Portal,  DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Ancient_City:   *sconf = (StructureConfig){20083232,  24, 16, Ancient_City,   DIM_OVERWORLD, 0.0f,  BEDROCK_RANDOM}; return 1;
    case Fortress:       *sconf = (StructureConfig){30084232,  30, 26, Fortress,       DIM_NETHER,    0.0f,  BEDROCK_RANDOM}; return 1;
    case Bastion:        *sconf = (StructureConfig){30084232,  30, 26, Bastion,        DIM_NETHER,    0.0f,  BEDROCK_RANDOM}; return 1;
    default: return 0;
    }
}
#else
#define rank_get_structure_config getStructureConfig
#endif

#include <limits.h>
#include <math.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef RANK_SOURCE_DIGEST
#define RANK_SOURCE_DIGEST "unset"
#endif

#ifndef RANK_BUILD_FLAGS
#define RANK_BUILD_FLAGS "unset"
#endif

#define PI_ 3.14159265358979323846
#define P_STRIDE 32
#define NCEN RANK_GRID_SIZE
#define MAXR 200
#define MAX_SEEDS 600

int rank_avx2_compiled(void);
int rank_avx2_usable(void);
void rank_mt4_avx2(const uint32_t *seeds, int n, uint32_t (*out)[4]);

/* Physical region grids generated for ranking. */
enum {
    RG_NET = 0,
    RG_MAN = 1,
    RG_OUT = 2,
    RG_PORT = 3,
    RG_VIL = 4,
    RG_POOL = 5,
    RG_MON = 6,
    RG_CITY = 7,
    RG_SHIP = 8,
    RG_NUM = 9
};

enum { TH_003 = 0, TH_004 = 1, TH_005 = 2, TH_PROTO = 3, TH_NUM = 4 };

typedef struct {
    int32_t bx, bz;
    uint32_t offset;
    int8_t i0[2], i1[2], j0[2], j1[2]; /* [0]: origin -976, [1]: origin -960 */
} RankRegion;

typedef struct {
    RankRegion r[MAXR];
    int n;
    int range;
    int blocks;
    int nether;
    int tri;
    int kind;
} RankGrid;

static const int GRID_STYPE[RG_NUM] = {
    Bastion, Mansion, Outpost, Ruined_Portal, Village,
    Desert_Pyramid, Monument, Ancient_City, Shipwreck
};
static const int GRID_KIND[RG_NUM] = {
    RANK_K_BRAW, RANK_K_MAN, RANK_K_OUT, RANK_K_PORT, RANK_K_VIL,
    RANK_K_POOL, RANK_K_MON, RANK_K_CITY, RANK_K_SHIP
};
static const int GRID_TRI[RG_NUM] = {0, 1, 1, 0, 1, 0, 1, 1, 0};

/* Floors for the 10 structure groups in RANK_K_MAN .. RANK_K_BAST order. */
static const int GROUP_FLOOR[RANK_NP] = {1, 1, 6, 1, 2, 1, 4, 8, 1, 2};
static const double THETA_VAL[TH_NUM] = {0.03, 0.04, 0.05, (double)0.03f};
static const double PV_VILLAGE = 0.437;

/* Global read-only tables initialized once via pthread_once. */
static pthread_once_t G_INIT_ONCE = PTHREAD_ONCE_INIT;
static int G_INIT_ERR = RANK_OK;
static RankGrid G_GRIDS[RG_NUM];
static RankRegion G_SH_REG[4]; /* Stronghold regions in [-1, 0] x [-1, 0] */
static double G_TAB[TH_NUM][RANK_NP][RANK_MAX_COUNT + 1];
static double P_TAB[TH_NUM][RANK_MAX_POOL + 1][RANK_MAX_POOL + 1];
static float PROTO_LUT[RANK_NP][RANK_PROTO_MAX + 1];

/* ---------------------------------------------------------------- integer & math helpers */
static inline int fdiv(int a, int b) {
    int q = a / b, r = a % b;
    return (r != 0 && ((r < 0) != (b < 0))) ? q - 1 : q;
}
static inline int cdiv(int a, int b) { return -fdiv(-a, b); }

static inline int origin_idx(int32_t origin) {
    if (origin == -976) return 0;
    if (origin == -960) return 1;
    return -1;
}

static inline void span_origin(int p, int nether, int32_t origin, int *lo, int *hi) {
    int a = nether ? 8 * p - 4095 : p - 1023;
    int b = nether ? 8 * p + 4096 : p + 1024;
    int l = cdiv(a - origin, RANK_GRID_STEP);
    int h = fdiv(b - origin, RANK_GRID_STEP);
    *lo = l < 0 ? 0 : l;
    *hi = h > RANK_GRID_N - 1 ? RANK_GRID_N - 1 : h;
}

static inline int in_ow(int px, int pz, int X, int Z) {
    return X - 1024 <= px && px < X + 1024 && Z - 1024 <= pz && pz < Z + 1024;
}

static inline int in_ne(int px, int pz, int X, int Z) {
    return X - 4096 <= 8 * px && 8 * px < X + 4096 && Z - 4096 <= 8 * pz && 8 * pz < Z + 4096;
}

static inline uint64_t smix(uint64_t x) {
    x += 0x9E3779B97F4A7C15ULL;
    x = (x ^ (x >> 30)) * 0xBF58476D1CE4E5B9ULL;
    x = (x ^ (x >> 27)) * 0x94D049BB133111EBULL;
    return x ^ (x >> 31);
}

/* Exact IEEE-754 round-to-nearest-even for values within signed 32-bit range. */
static inline int rne_int32(double val, int32_t *out) {
    if (!isfinite(val) || val <= -2147483648.0 || val >= 2147483647.5) return RANK_E_OVERFLOW;
    double fl = floor(val);
    double frac = val - fl;
    int64_t q = (int64_t)fl;
    if (frac > 0.5) {
        q += 1;
    } else if (frac == 0.5) {
        if (q & 1LL) q += 1;
    }
    if (q <= (int64_t)INT32_MIN || q > (int64_t)INT32_MAX) return RANK_E_OVERFLOW;
    *out = (int32_t)q;
    return RANK_OK;
}

static inline uint8_t quant_u8_clamp(double val, int *clipped) {
    if (!isfinite(val)) { *clipped = 1; return 254; }
    double fl = floor(val);
    double frac = val - fl;
    int64_t q = (int64_t)fl;
    if (frac > 0.5 || (frac == 0.5 && (q & 1LL))) q += 1;
    if (q < 0) { *clipped = 1; return 0; }
    if (q > 254) { *clipped = 1; return 254; }
    return (uint8_t)q;
}

/* ---------------------------------------------------------------- MT19937 first-k outputs */
static inline void mt_first(uint32_t seed, int k, uint32_t *out) {
    uint32_t m[6], x = seed;
    m[0] = x;
    for (uint32_t i = 1; i <= (uint32_t)k; i++) m[i] = x = 1812433253u * (x ^ (x >> 30)) + i;
    for (uint32_t i = (uint32_t)k + 1; i < 397; i++) x = 1812433253u * (x ^ (x >> 30)) + i;
    for (int i = 0; i < k; i++) {
        x = 1812433253u * (x ^ (x >> 30)) + (uint32_t)(397 + i);
        uint32_t y = (m[i] & 0x80000000u) | (m[i + 1] & 0x7fffffffu);
        uint32_t v = x ^ (y >> 1) ^ ((y & 1u) * 0x9908b0dfu);
        v ^= v >> 11;
        v ^= (v << 7) & 0x9d2c5680u;
        v ^= (v << 15) & 0xefc60000u;
        v ^= v >> 18;
        out[i] = v;
    }
}

static inline int float_basement(uint32_t draw) {
    return (float)(draw * (1.0 / 4294967296.0)) >= 0.5f;
}

static inline uint32_t basement_seed(uint32_t pop_a, uint32_t pop_b, uint32_t low32, int x, int z) {
    int cx = fdiv(x, 16), cz = fdiv(z, 16);
    return ((uint32_t)cx * (pop_a | 1u) + (uint32_t)cz * (pop_b | 1u)) ^ low32;
}

/* ---------------------------------------------------------------- table builders */
typedef struct {
    int floor;
    double p;
    int npts;
    int pts[6];
} GroupSpec;

static const GroupSpec GROUP_SPECS[RANK_NP] = {
    {1, 0.012, 3, {0, 45, 70, 0, 0, 0}},     /* man */
    {1, 0.46,  4, {0, 20, 40, 50, 0, 0}},    /* out */
    {6, 0.437, 6, {0, 10, 20, 30, 40, 50}},  /* vil */
    {1, 0.085, 4, {0, 25, 40, 50, 0, 0}},    /* mon */
    {2, 0.098, 5, {0, 20, 40, 55, 65, 0}},   /* city */
    {1, 0.0,   1, {0, 0, 0, 0, 0, 0}},       /* pool (handled separately) */
    {4, 0.18,  5, {0, 5, 10, 15, 20, 0}},    /* ship */
    {8, 1.0,   5, {0, 5, 10, 15, 20, 0}},    /* port */
    {1, 1.0,   4, {0, 20, 35, 50, 0, 0}},    /* fort */
    {2, 1.0,   4, {0, 20, 35, 50, 0, 0}},    /* bast */
};

static void fill_binom_log_table(const GroupSpec *sp, double theta, int max_n, double *out) {
    if (sp->p >= 1.0) {
        for (int n = 0; n <= max_n; n++) {
            if (n < sp->floor) out[n] = -INFINITY;
            else {
                int idx = n - sp->floor;
                if (idx >= sp->npts) idx = sp->npts - 1;
                out[n] = theta * (double)sp->pts[idx];
            }
        }
        return;
    }
    double b[RANK_MAX_COUNT + 1];
    double w[RANK_MAX_COUNT + 1];
    memset(b, 0, sizeof b);
    b[0] = 1.0;
    for (int j = 0; j <= max_n; j++) {
        if (j < sp->floor) w[j] = 0.0;
        else {
            int idx = j - sp->floor;
            if (idx >= sp->npts) idx = sp->npts - 1;
            w[j] = exp(theta * (double)sp->pts[idx]);
        }
    }
    double q = 1.0 - sp->p;
    for (int n = 0; n <= max_n; n++) {
        if (n < sp->floor) {
            out[n] = -INFINITY;
        } else {
            double m = 0.0;
            for (int j = sp->floor; j <= n; j++) m += b[j] * w[j];
            out[n] = m > 0.0 ? log(m) : -INFINITY;
        }
        if (n < max_n) {
            for (int j = n + 1; j >= 1; j--) b[j] = b[j] * q + b[j - 1] * sp->p;
            b[0] *= q;
        }
    }
}

static void fill_candidate_pool_table(double theta, double out[RANK_MAX_POOL + 1][RANK_MAX_POOL + 1]) {
    static const int ptsD[4] = {0, 25, 45, 60};
    static const int ptsJ[4] = {0, 20, 40, 50};
    static const int ptsH[4] = {0, 25, 40, 50};
    static const int ptsI[3] = {0, 30, 50};
    const double pD = 0.11, pJ = 0.028, pH = 0.0037, pI = 0.0196;
    const double pNoneN = 1.0 - (pD + pJ + pH);
    const double pNoneB = 1.0 - (pD + pJ + pH + pI);

    for (int s = 0; s <= RANK_MAX_POOL; s++)
        for (int b = 0; b <= RANK_MAX_POOL; b++) out[s][b] = -INFINITY;

    double wt[5][4][4][3];
    for (int d = 1; d <= 4; d++)
        for (int j = 0; j < 4; j++)
            for (int h = 0; h < 4; h++)
                for (int i = 0; i < 3; i++)
                    wt[d][j][h][i] = exp(theta * (double)(ptsD[d - 1] + ptsJ[j] + ptsH[h] + ptsI[i]));

    static double dpN[RANK_MAX_POOL + 1][5][4][4];
    memset(dpN, 0, sizeof dpN);
    dpN[0][0][0][0] = 1.0;
    for (int n = 0; n < RANK_MAX_POOL; n++) {
        for (int d = 0; d < 5; d++)
            for (int j = 0; j < 4; j++)
                for (int h = 0; h < 4; h++) {
                    double v = dpN[n][d][j][h];
                    if (v == 0.0) continue;
                    dpN[n + 1][d][j][h] += v * pNoneN;
                    dpN[n + 1][d < 4 ? d + 1 : 4][j][h] += v * pD;
                    dpN[n + 1][d][j < 3 ? j + 1 : 3][h] += v * pJ;
                    dpN[n + 1][d][j][h < 3 ? h + 1 : 3] += v * pH;
                }
    }

    double cur[5][4][4][3], nxt[5][4][4][3];
    for (int n = 0; n <= RANK_MAX_POOL; n++) {
        memset(cur, 0, sizeof cur);
        for (int d = 0; d < 5; d++)
            for (int j = 0; j < 4; j++)
                for (int h = 0; h < 4; h++) cur[d][j][h][0] = dpN[n][d][j][h];
        int max_b = RANK_MAX_POOL - n;
        for (int b = 0; b <= max_b; b++) {
            int s = n + b;
            if (s >= 1) {
                double m = 0.0;
                for (int d = 1; d <= 4; d++)
                    for (int j = 0; j < 4; j++)
                        for (int h = 0; h < 4; h++)
                            for (int i = 0; i < 3; i++) m += cur[d][j][h][i] * wt[d][j][h][i];
                out[s][b] = m > 0.0 ? log(m) : -INFINITY;
            }
            if (b < max_b) {
                memset(nxt, 0, sizeof nxt);
                for (int d = 0; d < 5; d++)
                    for (int j = 0; j < 4; j++)
                        for (int h = 0; h < 4; h++)
                            for (int i = 0; i < 3; i++) {
                                double v = cur[d][j][h][i];
                                if (v == 0.0) continue;
                                nxt[d][j][h][i] += v * pNoneB;
                                nxt[d < 4 ? d + 1 : 4][j][h][i] += v * pD;
                                nxt[d][j < 3 ? j + 1 : 3][h][i] += v * pJ;
                                nxt[d][j][h < 3 ? h + 1 : 3][i] += v * pH;
                                nxt[d][j][h][i < 2 ? i + 1 : 2] += v * pI;
                            }
                memcpy(cur, nxt, sizeof cur);
            }
        }
    }
}

static void fill_prototype_tables(void) {
    static const GroupSpec proto_pool[4] = {
        {1, 0.11,   4, {0, 25, 45, 60, 0, 0}},
        {0, 0.028,  4, {0, 20, 40, 50, 0, 0}},
        {0, 0.0037, 4, {0, 25, 40, 50, 0, 0}},
        {0, 0.0098, 3, {0, 30, 50, 0, 0, 0}},
    };
    double tmp[RANK_MAX_COUNT + 1];
    for (int k = 0; k < RANK_NP; k++) {
        if (k == RANK_K_POOL) continue;
        for (int n = 0; n <= RANK_PROTO_MAX; n++) PROTO_LUT[k][n] = (float)G_TAB[TH_003][k][n];
    }
    double acc[RANK_PROTO_MAX + 1];
    for (int n = 0; n <= RANK_PROTO_MAX; n++) acc[n] = 0.0;
    for (int p = 0; p < 4; p++) {
        fill_binom_log_table(&proto_pool[p], 0.03, RANK_PROTO_MAX, tmp);
        for (int n = 0; n <= RANK_PROTO_MAX; n++) {
            if (!isfinite(tmp[n]) || !isfinite(acc[n])) acc[n] = -INFINITY;
            else acc[n] += tmp[n];
        }
    }
    for (int n = 0; n <= RANK_PROTO_MAX; n++) PROTO_LUT[RANK_K_POOL][n] = (float)acc[n];
}

static int setup_grid_one(int g) {
    StructureConfig sc, other;
    if (!rank_get_structure_config(GRID_STYPE[g], MC_26_50, &sc)) return RANK_E_VENDOR;
    if (g == RG_NET) {
        if (!rank_get_structure_config(Fortress, MC_26_50, &other) || other.salt != sc.salt ||
            other.regionSize != sc.regionSize || other.chunkRange != sc.chunkRange)
            return RANK_E_VENDOR;
    }
    if (g == RG_POOL) {
        static const int shared[3] = {Swamp_Hut, Igloo, Jungle_Temple};
        for (int t = 0; t < 3; t++) {
            if (!rank_get_structure_config(shared[t], MC_26_50, &other) || other.salt != sc.salt ||
                other.regionSize != sc.regionSize || other.chunkRange != sc.chunkRange)
                return RANK_E_VENDOR;
        }
    }
    RankGrid *G = &G_GRIDS[g];
    G->nether = (g == RG_NET);
    G->tri = GRID_TRI[g];
    G->range = sc.chunkRange;
    G->blocks = sc.regionSize * 16;
    G->kind = GRID_KIND[g];
    int d = (g == RG_OUT) ? 0 : 8;
    int lo = G->nether ? -634 : -2000;
    int hi = G->nether ? 634 : 2000;
    if (G->range < 1 || d + 16 * (G->range - 1) > G->blocks - 1) return RANK_E_CAPACITY;
    G->n = 0;
    for (int rx = fdiv(lo, G->blocks); rx <= fdiv(hi - 1, G->blocks); rx++) {
        for (int rz = fdiv(lo, G->blocks); rz <= fdiv(hi - 1, G->blocks); rz++) {
            if (G->n >= MAXR) return RANK_E_CAPACITY;
            RankRegion *R = &G->r[G->n++];
            R->bx = G->blocks * rx + d;
            R->bz = G->blocks * rz + d;
            R->offset = (uint32_t)((uint64_t)(int64_t)rx * 341873128712ULL +
                                   (uint64_t)(int64_t)rz * 132897987541ULL +
                                   (uint64_t)(int64_t)sc.salt);
            static const int32_t ORIGINS[2] = {-976, -960};
            for (int oi = 0; oi < 2; oi++) {
                int a, b, c, e;
                span_origin(R->bx, G->nether, ORIGINS[oi], &a, &b);
                span_origin(R->bx + 16 * (G->range - 1), G->nether, ORIGINS[oi], &c, &e);
                R->i0[oi] = (int8_t)a;
                R->i1[oi] = (int8_t)e;
                span_origin(R->bz, G->nether, ORIGINS[oi], &a, &b);
                span_origin(R->bz + 16 * (G->range - 1), G->nether, ORIGINS[oi], &c, &e);
                R->j0[oi] = (int8_t)a;
                R->j1[oi] = (int8_t)e;
            }
        }
    }
    if (G->n > RANK_MAX_COUNT) return RANK_E_CAPACITY;
    if (g == RG_POOL && G->n > RANK_MAX_POOL) return RANK_E_CAPACITY;
    return RANK_OK;
}

static int setup_stronghold_regions(void) {
    StructureConfig sc;
    if (!rank_get_structure_config(Stronghold, MC_26_50, &sc)) return RANK_E_VENDOR;
    int idx = 0;
    for (int rx = -1; rx <= 0; rx++) {
        for (int rz = -1; rz <= 0; rz++) {
            int a = sc.regionSize * rx + 100;
            int b = sc.regionSize * rz + 100;
            RankRegion *R = &G_SH_REG[idx++];
            R->bx = a;
            R->bz = b;
            R->offset = (uint32_t)(784295783249ULL * (uint64_t)(int64_t)a +
                                   827828252345ULL * (uint64_t)(int64_t)b +
                                   (uint64_t)(int64_t)sc.salt);
        }
    }
    return RANK_OK;
}

static void init_tables_and_grids(void) {
    for (int ti = 0; ti < TH_NUM; ti++) {
        double th = THETA_VAL[ti];
        for (int k = 0; k < RANK_NP; k++) {
            if (k == RANK_K_POOL) {
                for (int n = 0; n <= RANK_MAX_COUNT; n++) G_TAB[ti][k][n] = -INFINITY;
            } else {
                fill_binom_log_table(&GROUP_SPECS[k], th, RANK_MAX_COUNT, G_TAB[ti][k]);
            }
        }
        fill_candidate_pool_table(th, P_TAB[ti]);
    }
    fill_prototype_tables();
    for (int g = 0; g < RG_NUM; g++) {
        int e = setup_grid_one(g);
        if (e != RANK_OK) { G_INIT_ERR = e; return; }
    }
    G_INIT_ERR = setup_stronghold_regions();
}

static inline int ensure_init(void) {
    pthread_once(&G_INIT_ONCE, init_tables_and_grids);
    return G_INIT_ERR;
}

/* ---------------------------------------------------------------- per-thread scratch & planes */
typedef struct {
    int32_t x[RANK_NK_RAW][RANK_RAW_CAP];
    int32_t z[RANK_NK_RAW][RANK_RAW_CAP];
    int n[RANK_NK_RAW];
    uint32_t net_off[16]; /* raw bastion region offsets aligned with RANK_K_BRAW */
    uint8_t pool_base[RANK_RAW_CAP];
    uint32_t bseeds[RANK_RAW_CAP];
    uint32_t bdraws[RANK_RAW_CAP][4];
    int16_t pl[RANK_NP + 2][P_STRIDE * P_STRIDE]; /* 0..9: groups, 10: basement, 11: sh_static */
    uint8_t live[NCEN];
    int32_t live_pref[P_STRIDE * P_STRIDE];
    int live_count;
    uint32_t seeds[MAX_SEEDS];
    uint32_t draws[MAX_SEEDS][4];
    const RankRegion *reg_list[MAX_SEEDS];
    uint8_t pal[21][21];
    uint8_t pal_done[21][21];
    uint8_t gate[4][4];
    int32_t sim_n[RANK_SIM_REPS];
    int32_t sim_xz[RANK_SIM_REPS][6];
    int32_t sh_static_cnt[NCEN];
    int32_t nether_ex[NCEN];
    double lsh_vals[TH_NUM][NCEN];
    int use_avx2;
} RankScratch;

static inline void reset_planes(RankScratch *s) {
    memset(s->n, 0, sizeof s->n);
    memset(s->pl, 0, sizeof s->pl);
}

static inline void add_pt(RankScratch *s, int k, int x, int z) {
    int i = s->n[k]++;
    s->x[k][i] = x;
    s->z[k][i] = z;
}

static void build_plane(RankScratch *s, int plane_idx, int src_kind, int nether, int32_t origin, int filter_base) {
    int16_t *d = s->pl[plane_idx];
    for (int q = 0; q < s->n[src_kind]; q++) {
        if (filter_base && !s->pool_base[q]) continue;
        int i0, i1, j0, j1;
        span_origin(s->x[src_kind][q], nether, origin, &i0, &i1);
        span_origin(s->z[src_kind][q], nether, origin, &j0, &j1);
        if (i0 > i1 || j0 > j1) continue;
        d[i0 * P_STRIDE + j0]++;
        d[(i1 + 1) * P_STRIDE + j0]--;
        d[i0 * P_STRIDE + j1 + 1]--;
        d[(i1 + 1) * P_STRIDE + j1 + 1]++;
    }
    for (int i = 1; i < RANK_GRID_N; i++)
        for (int j = 0; j < RANK_GRID_N; j++) d[i * P_STRIDE + j] += d[(i - 1) * P_STRIDE + j];
    for (int i = 0; i < RANK_GRID_N; i++)
        for (int j = 1; j < RANK_GRID_N; j++) d[i * P_STRIDE + j] += d[i * P_STRIDE + j - 1];
}

static void build_live_prefix(RankScratch *s) {
    memset(s->live_pref, 0, sizeof s->live_pref);
    for (int i = 0; i < RANK_GRID_N; i++) {
        for (int j = 0; j < RANK_GRID_N; j++) {
            s->live_pref[(i + 1) * P_STRIDE + j + 1] =
                (int32_t)s->live[i * RANK_GRID_N + j] +
                s->live_pref[i * P_STRIDE + j + 1] +
                s->live_pref[(i + 1) * P_STRIDE + j] -
                s->live_pref[i * P_STRIDE + j];
        }
    }
}

static inline int rect_any(const int32_t *mp, int i0, int i1, int j0, int j1) {
    if (i0 > i1 || j0 > j1) return 0;
    return (mp[(i1 + 1) * P_STRIDE + j1 + 1] - mp[i0 * P_STRIDE + j1 + 1] -
            mp[(i1 + 1) * P_STRIDE + j0] + mp[i0 * P_STRIDE + j0]) > 0;
}

static inline void draw_mt4_batch(const RankScratch *s, const uint32_t *seeds, int n, uint32_t (*draws)[4], int kdraws) {
    if (n <= 0) return;
    if (s->use_avx2) {
        rank_mt4_avx2(seeds, n, draws);
    } else {
        for (int q = 0; q < n; q++) mt_first(seeds[q], kdraws, draws[q]);
    }
}

static void gen_grid(RankScratch *s, uint32_t low32, int g, int oidx, int32_t origin, int use_skip) {
    const RankGrid *G = &G_GRIDS[g];
    int m = 0;
    if (use_skip) build_live_prefix(s);
    for (int r = 0; r < G->n; r++) {
        const RankRegion *R = &G->r[r];
        if (use_skip && !rect_any(s->live_pref, R->i0[oidx], R->i1[oidx], R->j0[oidx], R->j1[oidx])) continue;
        s->reg_list[m] = R;
        s->seeds[m++] = low32 + R->offset;
    }
    draw_mt4_batch(s, s->seeds, m, s->draws, G->tri ? 4 : G->nether ? 3 : 2);
    unsigned range = (unsigned)G->range;
    int lo = G->nether ? -634 : -2000;
    int hi = G->nether ? 634 : 2000;
    for (int q = 0; q < m; q++) {
        const uint32_t *o = s->draws[q];
        int x = (int)(o[0] % range), z = (int)(o[1] % range);
        int k = G->kind;
        if (G->tri) {
            x = (x + z) / 2;
            z = (int)((o[2] % range + o[3] % range) / 2);
        } else if (G->nether && (o[2] % 6u) < 2u) {
            k = RANK_K_FORT;
        }
        x = s->reg_list[q]->bx + 16 * x;
        z = s->reg_list[q]->bz + 16 * z;
        if (x >= lo && x < hi && z >= lo && z < hi) {
            if (k == RANK_K_BRAW) s->net_off[s->n[RANK_K_BRAW]] = s->reg_list[q]->offset;
            add_pt(s, k, x, z);
        }
    }
    if (g == RG_NET) {
        build_plane(s, RANK_K_FORT, RANK_K_FORT, 1, origin, 0);
        build_plane(s, RANK_K_BAST, RANK_K_BRAW, 1, origin, 0);
    } else {
        build_plane(s, G->kind, G->kind, 0, origin, 0);
    }
}

static void gen_pool_basements(RankScratch *s, uint32_t low32, int32_t origin, int check_live) {
    int np = s->n[RANK_K_POOL];
    if (np == 0) return;
    uint32_t pop[2];
    mt_first(low32, 2, pop);
    uint32_t pop_a = pop[0] >> 1, pop_b = pop[1] >> 1;
    if (check_live) build_live_prefix(s);
    int active_idx[RANK_RAW_CAP];
    int na = 0;
    for (int q = 0; q < np; q++) {
        s->pool_base[q] = 0;
        if (check_live) {
            int i0, i1, j0, j1;
            span_origin(s->x[RANK_K_POOL][q], 0, origin, &i0, &i1);
            span_origin(s->z[RANK_K_POOL][q], 0, origin, &j0, &j1);
            if (!rect_any(s->live_pref, i0, i1, j0, j1)) continue;
        }
        s->bseeds[na] = basement_seed(pop_a, pop_b, low32, s->x[RANK_K_POOL][q], s->z[RANK_K_POOL][q]);
        active_idx[na++] = q;
    }
    draw_mt4_batch(s, s->bseeds, na, s->bdraws, 2);
    for (int q = 0; q < na; q++) {
        s->pool_base[active_idx[q]] = (uint8_t)float_basement(s->bdraws[q][1]);
    }
    build_plane(s, RANK_NP, RANK_K_POOL, 0, origin, 1);
}

static void gen_static_strongholds(RankScratch *s, uint32_t low32, int32_t origin) {
    uint32_t seeds[4], draws[4][4];
    for (int r = 0; r < 4; r++) seeds[r] = low32 + G_SH_REG[r].offset;
    draw_mt4_batch(s, seeds, 4, draws, 3);
    for (int r = 0; r < 4; r++) {
        int x = -50 + (int)(draws[r][0] % 100u) + G_SH_REG[r].bx;
        int z = -50 + (int)(draws[r][1] % 100u) + G_SH_REG[r].bz;
        if ((float)(draws[r][2] * (1.0 / 4294967296.0)) >= 0.25f) continue;
        x = x * 16 + 4;
        z = z * 16 + 4;
        if (x >= -2000 && x < 2000 && z >= -2000 && z < 2000) add_pt(s, RANK_K_SHST, x, z);
    }
    build_plane(s, RANK_NP + 1, RANK_K_SHST, 0, origin, 0);
}

static void update_live_floor(RankScratch *s, int plane_idx, int floor_val) {
    int cnt = 0;
    const int16_t *p = s->pl[plane_idx];
    for (int g = 0; g < NCEN; g++) {
        if (!s->live[g]) continue;
        int ix = (g / RANK_GRID_N) * P_STRIDE + (g % RANK_GRID_N);
        if (p[ix] < floor_val) s->live[g] = 0;
        else cnt++;
    }
    s->live_count = cnt;
}

/* ---------------------------------------------------------------- Nether & simulation helpers */
static inline int nb_bit(int id) {
    switch (id) {
    case nether_wastes: return 1;
    case soul_sand_valley: return 2;
    case crimson_forest: return 4;
    case warped_forest: return 8;
    case basalt_deltas: return 16;
    default: return 0;
    }
}

static uint8_t eval_pal_cell(const NetherNoise *nn, RankScratch *s, int i, int j) {
    if (s->pal_done[i][j]) return s->pal[i][j];
    int bx = fdiv(-640 + 64 * i - 2, 4);
    int bz = fdiv(-640 + 64 * j - 2, 4);
    int m = 0;
    for (int d = 0; d < 4; d++) m |= nb_bit(getNetherBiome(nn, bx + (d & 1), 0, bz + (d >> 1), NULL));
    s->pal[i][j] = (uint8_t)m;
    s->pal_done[i][j] = 1;
    return (uint8_t)m;
}

static int check_pal_macro(const NetherNoise *nn, RankScratch *s, int u, int v, int full_eval) {
    int x0 = u + 1, z0 = v + 1, x1 = u + 17, z1 = v + 17;
    int m = 0;
    for (int i = x0; i < x1; i++) {
        for (int j = z0; j < z1; j++) {
            m |= eval_pal_cell(nn, s, i, j);
            if (!full_eval && m == 31) return 1;
        }
    }
    return m == 31;
}

static void run_nether_detailed(RankScratch *s, uint32_t low32, int32_t origin, int full_eval) {
    NetherNoise nn;
    setNetherSeed(&nn, (uint64_t)low32);
    s->n[RANK_K_BAST] = 0;
    s->n[RANK_K_TREAS] = 0;
    for (int q = 0; q < s->n[RANK_K_BRAW]; q++) {
        int qx = s->x[RANK_K_BRAW][q], qz = s->z[RANK_K_BRAW][q];
        int cx = fdiv(qx, 16), cz = fdiv(qz, 16);
        int ok = 1;
        for (int a = cx * 4 - 1; a <= cx * 4 && ok; a++) {
            for (int b = cz * 4 - 1; b <= cz * 4; b++) {
                if (getNetherBiome(&nn, a, 0, b, NULL) == basalt_deltas) { ok = 0; break; }
            }
        }
        if (ok) {
            add_pt(s, RANK_K_BAST, qx, qz);
            uint32_t d[5];
            mt_first(low32 + s->net_off[q], 5, d);
            if ((d[4] % 4u) == 1u) add_pt(s, RANK_K_TREAS, qx, qz);
        }
    }
    memset(s->pl[RANK_K_BAST], 0, sizeof s->pl[RANK_K_BAST]);
    build_plane(s, RANK_K_BAST, RANK_K_BAST, 1, origin, 0);
    if (!full_eval) {
        update_live_floor(s, RANK_K_BAST, GROUP_FLOOR[RANK_K_BAST]);
        if (s->live_count == 0) return;
    }

    memset(s->pal_done, 0, sizeof s->pal_done);
    memset(s->gate, 0, sizeof s->gate);
    if (full_eval) {
        for (int i = 0; i < 21; i++)
            for (int j = 0; j < 21; j++) (void)eval_pal_cell(&nn, s, i, j);
        for (int u = 0; u < 4; u++)
            for (int v = 0; v < 4; v++) s->gate[u][v] = (uint8_t)check_pal_macro(&nn, s, u, v, 1);
    } else {
        uint8_t need_uv[4][4] = {{0}};
        for (int g = 0; g < NCEN; g++) {
            if (!s->live[g]) continue;
            int X = origin + RANK_GRID_STEP * (g / RANK_GRID_N);
            int Z = origin + RANK_GRID_STEP * (g % RANK_GRID_N);
            int u = cdiv(X + 1024, 512) - 1;
            int v = cdiv(Z + 1024, 512) - 1;
            need_uv[u][v] = 1;
        }
        for (int u = 0; u < 4; u++)
            for (int v = 0; v < 4; v++)
                if (need_uv[u][v]) s->gate[u][v] = (uint8_t)check_pal_macro(&nn, s, u, v, 0);
        int cnt = 0;
        for (int g = 0; g < NCEN; g++) {
            if (!s->live[g]) continue;
            int X = origin + RANK_GRID_STEP * (g / RANK_GRID_N);
            int Z = origin + RANK_GRID_STEP * (g % RANK_GRID_N);
            int u = cdiv(X + 1024, 512) - 1;
            int v = cdiv(Z + 1024, 512) - 1;
            if (!s->gate[u][v]) s->live[g] = 0;
            else cnt++;
        }
        s->live_count = cnt;
    }
}

static void run_village_stronghold_sims(RankScratch *s, uint32_t low32, float *out_angle, int32_t *out_dist) {
    uint32_t sd[2];
    mt_first(low32, 2, sd);
    float angle0 = (float)(2.0 * PI_ * (double)(float)(sd[0] * (1.0 / 4294967296.0)));
    int dist0 = 40 + (int)(sd[1] % 16u);
    if (out_angle) *out_angle = angle0;
    if (out_dist) *out_dist = dist0;

    int nv = s->n[RANK_K_VIL];
    int vx[RANK_RAW_CAP], vz[RANK_RAW_CAP];
    for (int i = 0; i < nv; i++) {
        vx[i] = fdiv(s->x[RANK_K_VIL][i], 16);
        vz[i] = fdiv(s->z[RANK_K_VIL][i], 16);
    }

    for (int rep = 0; rep < RANK_SIM_REPS; rep++) {
        float angle = angle0;
        int dist = dist0;
        int n = 0, guard = 0;
        uint64_t seed_r = smix(((uint64_t)low32 << 8) + (uint64_t)rep);
        while (n < 3 && guard++ < 200) {
            int cx = (int)floor(cos(angle) * dist);
            int cz = (int)floor(sin(angle) * dist);
            int placed = 0;
            int used[8], nu = 0;
            while (1) {
                int best = -1;
                for (int i = 0; i < nv; i++) {
                    int x = vx[i], z = vz[i];
                    if (x < cx - 8 || x > cx + 7 || z < cz - 8 || z > cz + 7) continue;
                    int u = 0;
                    for (int j = 0; j < nu; j++) { if (used[j] == i) { u = 1; break; } }
                    if (u) continue;
                    if (best < 0 || x < vx[best] || (x == vx[best] && z < vz[best])) best = i;
                }
                if (best < 0 || nu >= 8) break;
                used[nu++] = best;
                uint64_t h = smix(seed_r ^ (uint64_t)(best + 1) * 0x9E3779B97F4A7C15ULL);
                if ((h >> 11) * 0x1p-53 < PV_VILLAGE) {
                    s->sim_xz[rep][2 * n] = s->x[RANK_K_VIL][best] - 4;
                    s->sim_xz[rep][2 * n + 1] = s->z[RANK_K_VIL][best] - 4;
                    n++;
                    placed = 1;
                    break;
                }
            }
            if (placed) { angle += 0.6f * PI_; dist += 8; }
            else { angle += 0.25f * PI_; dist += 4; }
        }
        s->sim_n[rep] = n;
    }
}

static inline int nether_extras_at(const RankScratch *s, int X, int Z) {
    int px = fdiv(X, 8), pz = fdiv(Z, 8), ex = 0;
    for (int j = 0; j < s->n[RANK_K_FORT]; j++) {
        int64_t dx = (int64_t)s->x[RANK_K_FORT][j] - px;
        int64_t dz = (int64_t)s->z[RANK_K_FORT][j] - pz;
        if (dx * dx + dz * dz <= 65536LL) { ex += 10; break; }
    }
    for (int j = 0; j < s->n[RANK_K_BAST]; j++) {
        int64_t dx = (int64_t)s->x[RANK_K_BAST][j] - px;
        int64_t dz = (int64_t)s->z[RANK_K_BAST][j] - pz;
        if (dx * dx + dz * dz <= 65536LL) { ex += 10; break; }
    }
    for (int j = 0; j < s->n[RANK_K_TREAS]; j++) {
        if (in_ne(s->x[RANK_K_TREAS][j], s->z[RANK_K_TREAS][j], X, Z)) { ex += 20; break; }
    }
    return ex;
}

static inline double center_lsh_detailed(const RankScratch *s, int st, int X, int Z, const double exp_sh[4]) {
    double msh = 0.0;
    for (int r = 0; r < RANK_SIM_REPS; r++) {
        int n = st;
        int sn = s->sim_n[r];
        for (int j = 0; j < sn; j++) n += in_ow(s->sim_xz[r][2 * j], s->sim_xz[r][2 * j + 1], X, Z);
        if (n > 0) msh += exp_sh[n > 3 ? 3 : n];
    }
    msh /= (double)RANK_SIM_REPS;
    return msh > 0.0 ? log(msh) : -INFINITY;
}

/* ---------------------------------------------------------------- scoring & compact features */
static inline int variant_theta_idx(int32_t variant) {
    switch (variant) {
    case RANK_VAR_BASE:
    case RANK_VAR_B: return TH_003;
    case RANK_VAR_PROTOTYPE: return TH_PROTO;
    case RANK_VAR_A: return TH_004;
    case RANK_VAR_C: return TH_005;
    default: return -1;
    }
}

static void pack_compact(const RankDiagnostics *d, int32_t detailed, int32_t variant, uint8_t out[16]) {
    uint8_t flags = 0;
    if (detailed) flags |= RANK_CF_DETAILED;
    if (variant == RANK_VAR_PROTOTYPE) flags |= RANK_CF_PROTOTYPE;

    if (d->feasible_centers <= 0) {
        flags |= RANK_CF_ZERO_MASS;
        if (!detailed) flags |= RANK_CF_MISSING_SH | RANK_CF_MISSING_NETHER_BONUS;
        for (int k = 0; k < 12; k++) out[k] = 255;
        out[12] = 0;
        out[13] = 0;
        out[14] = 255;
        out[15] = flags;
        return;
    }

    int clip_cnt = 0;
    for (int k = 0; k < RANK_NP; k++) out[k] = quant_u8_clamp(d->weighted_counts[k] * 4.0, &clip_cnt);
    if (clip_cnt) flags |= RANK_CF_CLIPPED_COUNTS;

    if (!detailed) {
        out[10] = 255;
        out[11] = 255;
        flags |= RANK_CF_MISSING_SH | RANK_CF_MISSING_NETHER_BONUS;
    } else {
        int clip_sh = 0, clip_nb = 0;
        out[10] = quant_u8_clamp(d->weighted_lsh * 32.0 + 128.0, &clip_sh);
        out[11] = quant_u8_clamp(d->weighted_nether_bonus * 128.0, &clip_nb);
        if (clip_sh) flags |= RANK_CF_CLIPPED_SH;
        if (clip_nb) flags |= RANK_CF_CLIPPED_NETHER_BONUS;
    }

    uint16_t fc = (uint16_t)d->feasible_centers;
    out[12] = (uint8_t)(fc & 0xFFu);
    out[13] = (uint8_t)((fc >> 8) & 0xFFu);
    int clip_eff = 0;
    out[14] = quant_u8_clamp(d->effective_centers / 4.0, &clip_eff);
    out[15] = flags;
}

typedef struct {
    const int16_t *counts[RANK_NP];
    const int16_t *basement;
    const int16_t *sh_static;
    const int32_t *nether_ex;
    const uint8_t *pal_ok;
    const double *lsh;
    int32_t n_centers;
    int32_t stride;
} CenterArrays;

static int score_centers(const CenterArrays *ca, int32_t detailed, int32_t variant, int32_t want_diag,
                         int32_t *key_out, RankDiagnostics *diag_out) {
    int ti = variant_theta_idx(variant);
    if (ti < 0 || ca->n_centers <= 0 || ca->n_centers > NCEN) return RANK_E_ARG;
    double theta = THETA_VAL[ti];
    int is_proto = (variant == RANK_VAR_PROTOTYPE);

    double t_vals[NCEN];
    int16_t feas_g[NCEN];
    int n_feas = 0;
    double max_t = -INFINITY;
    int32_t best_g = -1;

    for (int g = 0; g < ca->n_centers; g++) {
        if (detailed && ca->pal_ok && !ca->pal_ok[g]) continue;
        int ix = (ca->stride == 1) ? g : ((g / RANK_GRID_N) * P_STRIDE + (g % RANK_GRID_N));

        double s = 0.0;
        int ok = 1;
        if (is_proto) {
            for (int k = 0; k < RANK_NP; k++) {
                int c = ca->counts[k][ix];
                if (c < 0) return RANK_E_CAPACITY;
                float term = PROTO_LUT[k][c > RANK_PROTO_MAX ? RANK_PROTO_MAX : c];
                if (!isfinite(term)) { ok = 0; break; }
                s += (double)term;
            }
        } else {
            int base = ca->basement ? ca->basement[ix] : 0;
            for (int k = 0; k < RANK_NP; k++) {
                int c = ca->counts[k][ix];
                double term;
                if (k == RANK_K_POOL) {
                    if (c < 0 || c > RANK_MAX_POOL || base < 0 || base > c) return RANK_E_CAPACITY;
                    term = P_TAB[ti][c][base];
                } else {
                    if (c < 0 || c > RANK_MAX_COUNT) return RANK_E_CAPACITY;
                    term = G_TAB[ti][k][c];
                    if (variant == RANK_VAR_B) {
                        if (k == RANK_K_VIL) term *= 0.5;
                        else if (k == RANK_K_MON) term *= 1.5;
                    } else if (variant == RANK_VAR_C) {
                        if (k == RANK_K_MAN) term *= 1.5;
                    }
                }
                if (!isfinite(term)) { ok = 0; break; }
                s += term;
            }
        }
        if (!ok) continue;

        double lsh = ca->lsh[g];
        if (!isfinite(lsh)) continue;
        double nb = detailed ? theta * (double)(ca->nether_ex ? ca->nether_ex[g] : 0) : 0.0;
        double total = s + nb + lsh;
        if (!isfinite(total)) continue;

        feas_g[n_feas] = (int16_t)g;
        t_vals[n_feas] = total;
        n_feas++;
        if (best_g < 0 || total > max_t) {
            max_t = total;
            best_g = g;
        }
    }

    if (n_feas == 0) {
        *key_out = INT32_MIN;
        if (want_diag && diag_out) {
            memset(diag_out, 0, sizeof *diag_out);
            diag_out->key = INT32_MIN;
            diag_out->best_center = -1;
            diag_out->feasible_centers = 0;
            for (int k = 0; k < RANK_NP; k++) {
                diag_out->best_counts[k] = -1;
                diag_out->weighted_counts[k] = NAN;
            }
            diag_out->best_basement = -1;
            diag_out->log_score = -INFINITY;
            diag_out->effective_centers = 0.0;
            diag_out->weighted_basement = NAN;
            diag_out->weighted_lsh = NAN;
            diag_out->weighted_nether_bonus = NAN;
            diag_out->best_lsh = NAN;
            diag_out->best_nether_bonus = NAN;
            pack_compact(diag_out, detailed, variant, diag_out->compact);
        }
        return RANK_OK;
    }

    double sum_exp = 0.0;
    for (int i = 0; i < n_feas; i++) sum_exp += exp(t_vals[i] - max_t);
    double log_score = max_t + log(sum_exp / (double)ca->n_centers);
    if (is_proto) log_score = (double)(float)log_score;

    int32_t key = 0;
    int qerr = rne_int32(log_score * 1000000.0, &key);
    if (qerr != RANK_OK) return qerr;
    *key_out = key;

    if (want_diag && diag_out) {
        RankDiagnostics d;
        memset(&d, 0, sizeof d);
        d.key = key;
        d.best_center = best_g;
        d.feasible_centers = n_feas;
        d.log_score = log_score;
        d.peak = max_t;

        double sum_w2 = 0.0;
        double wc[RANK_NP] = {0};
        double wb = 0.0, wlsh = 0.0, wnb = 0.0;
        for (int i = 0; i < n_feas; i++) {
            int g = feas_g[i];
            int ix = (ca->stride == 1) ? g : ((g / RANK_GRID_N) * P_STRIDE + (g % RANK_GRID_N));
            double w = exp(t_vals[i] - max_t) / sum_exp;
            sum_w2 += w * w;
            for (int k = 0; k < RANK_NP; k++) wc[k] += w * (double)ca->counts[k][ix];
            if (!is_proto && ca->basement) wb += w * (double)ca->basement[ix];
            wlsh += w * ca->lsh[g];
            if (detailed) wnb += w * theta * (double)(ca->nether_ex ? ca->nether_ex[g] : 0);
        }
        d.effective_centers = sum_w2 > 0.0 ? 1.0 / sum_w2 : 0.0;
        for (int k = 0; k < RANK_NP; k++) d.weighted_counts[k] = wc[k];
        d.weighted_basement = is_proto ? NAN : wb;
        d.weighted_lsh = wlsh;
        d.weighted_nether_bonus = detailed ? wnb : NAN;

        int bix = (ca->stride == 1) ? best_g : ((best_g / RANK_GRID_N) * P_STRIDE + (best_g % RANK_GRID_N));
        for (int k = 0; k < RANK_NP; k++) d.best_counts[k] = ca->counts[k][bix];
        d.best_basement = (is_proto || !ca->basement) ? -1 : ca->basement[bix];
        d.best_static = ca->sh_static ? ca->sh_static[bix] : -1;
        d.best_lsh = ca->lsh[best_g];
        d.best_nether_bonus = detailed ? theta * (double)(ca->nether_ex ? ca->nether_ex[best_g] : 0) : NAN;
        pack_compact(&d, detailed, variant, d.compact);
        *diag_out = d;
    }
    return RANK_OK;
}

/* ---------------------------------------------------------------- family evaluation */
static void prepare_family_planes(RankScratch *s, uint32_t low32, int32_t origin, int detailed,
                                  int is_proto, int disable_pruning) {
    int oidx = origin_idx(origin);
    int use_skip = !disable_pruning;
    reset_planes(s);
    memset(s->live, 1, sizeof s->live);
    s->live_count = NCEN;

    /* Order of grids: cheapest and most selective first to prune early without losing exactness. */
    gen_grid(s, low32, RG_NET, oidx, origin, 0);
    if (use_skip) {
        update_live_floor(s, RANK_K_FORT, GROUP_FLOOR[RANK_K_FORT]);
        if (s->live_count > 0) update_live_floor(s, RANK_K_BAST, GROUP_FLOOR[RANK_K_BAST]);
        if (s->live_count == 0) return;
    }

    static const int EARLY_GRIDS[3] = {RG_MAN, RG_OUT, RG_PORT};
    for (int i = 0; i < 3; i++) {
        int g = EARLY_GRIDS[i];
        gen_grid(s, low32, g, oidx, origin, use_skip);
        if (use_skip) {
            update_live_floor(s, GRID_KIND[g], GROUP_FLOOR[GRID_KIND[g]]);
            if (s->live_count == 0) return;
        }
    }

    /* Village index order in K_VIL is used by sim_sh in detailed mode, so never region-skip RG_VIL when detailed. */
    gen_grid(s, low32, RG_VIL, oidx, origin, use_skip && !detailed);
    if (use_skip) {
        update_live_floor(s, RANK_K_VIL, GROUP_FLOOR[RANK_K_VIL]);
        if (s->live_count == 0) return;
    }

    static const int LATE_GRIDS[4] = {RG_POOL, RG_MON, RG_CITY, RG_SHIP};
    for (int i = 0; i < 4; i++) {
        int g = LATE_GRIDS[i];
        gen_grid(s, low32, g, oidx, origin, use_skip);
        if (use_skip) {
            update_live_floor(s, GRID_KIND[g], GROUP_FLOOR[GRID_KIND[g]]);
            if (s->live_count == 0) return;
        }
    }

    if (!is_proto) {
        gen_pool_basements(s, low32, origin, use_skip);
    }

    if (detailed) {
        run_nether_detailed(s, low32, origin, disable_pruning);
        if (use_skip && s->live_count == 0) return;
        run_village_stronghold_sims(s, low32, NULL, NULL);
    }

    gen_static_strongholds(s, low32, origin);
}

static int eval_single(RankScratch *s, uint32_t low32, int32_t detailed, int32_t origin, int32_t variant,
                       int32_t want_diag, int32_t disable_pruning, int32_t *key_out, RankDiagnostics *diag_out) {
    int ti = variant_theta_idx(variant);
    if (ti < 0) return RANK_E_ARG;
    int is_proto = (variant == RANK_VAR_PROTOTYPE);

    prepare_family_planes(s, low32, origin, detailed, is_proto, disable_pruning);

    if (!disable_pruning && s->live_count == 0) {
        CenterArrays empty_ca = {{0}};
        empty_ca.n_centers = NCEN;
        empty_ca.stride = 0;
        /* Fast zero-mass path without scanning 961 centers. */
        *key_out = INT32_MIN;
        if (want_diag && diag_out) {
            memset(diag_out, 0, sizeof *diag_out);
            diag_out->key = INT32_MIN;
            diag_out->best_center = -1;
            diag_out->feasible_centers = 0;
            for (int k = 0; k < RANK_NP; k++) {
                diag_out->best_counts[k] = -1;
                diag_out->weighted_counts[k] = NAN;
            }
            diag_out->best_basement = -1;
            diag_out->log_score = -INFINITY;
            diag_out->effective_centers = 0.0;
            diag_out->weighted_basement = NAN;
            diag_out->weighted_lsh = NAN;
            diag_out->weighted_nether_bonus = NAN;
            diag_out->best_lsh = NAN;
            diag_out->best_nether_bonus = NAN;
            pack_compact(diag_out, detailed, variant, diag_out->compact);
        }
        (void)empty_ca;
        return RANK_OK;
    }

    double theta = THETA_VAL[ti];
    double exp_sh[4] = {0.0, 1.0, exp(theta * 30.0), exp(theta * 50.0)};
    static const double CHEAP_SH[4] = {0.0, 0.0, 30.0, 50.0};
    uint8_t pal_ok[NCEN];

    for (int g = 0; g < NCEN; g++) {
        if (!disable_pruning && !s->live[g]) {
            pal_ok[g] = 0;
            s->nether_ex[g] = 0;
            s->lsh_vals[ti][g] = -INFINITY;
            continue;
        }
        int ix = (g / RANK_GRID_N) * P_STRIDE + (g % RANK_GRID_N);
        int st = s->pl[RANK_NP + 1][ix];
        if (detailed) {
            int X = origin + RANK_GRID_STEP * (g / RANK_GRID_N);
            int Z = origin + RANK_GRID_STEP * (g % RANK_GRID_N);
            int u = cdiv(X + 1024, 512) - 1;
            int v = cdiv(Z + 1024, 512) - 1;
            pal_ok[g] = s->gate[u][v];
            if (!pal_ok[g]) {
                s->nether_ex[g] = 0;
                s->lsh_vals[ti][g] = -INFINITY;
                continue;
            }
            s->nether_ex[g] = nether_extras_at(s, X, Z);
            s->lsh_vals[ti][g] = center_lsh_detailed(s, st, X, Z, exp_sh);
        } else {
            pal_ok[g] = 1;
            s->nether_ex[g] = 0;
            s->lsh_vals[ti][g] = theta * CHEAP_SH[st > 3 ? 3 : st];
        }
    }

    CenterArrays ca;
    for (int k = 0; k < RANK_NP; k++) ca.counts[k] = s->pl[k];
    ca.basement = is_proto ? NULL : s->pl[RANK_NP];
    ca.sh_static = s->pl[RANK_NP + 1];
    ca.nether_ex = s->nether_ex;
    ca.pal_ok = pal_ok;
    ca.lsh = s->lsh_vals[ti];
    ca.n_centers = NCEN;
    ca.stride = 0;
    return score_centers(&ca, detailed, variant, want_diag, key_out, diag_out);
}

static int eval_multi(RankScratch *s, uint32_t low32, int32_t origin, const int32_t *variants, size_t nvariants,
                      int32_t want_diag, int32_t disable_pruning, size_t n_stride, size_t fam_idx,
                      int32_t *keys_out, RankDiagnostics *diag_out) {
    int has_cand = 0, has_proto = 0;
    int need_th[TH_NUM] = {0};
    for (size_t v = 0; v < nvariants; v++) {
        int ti = variant_theta_idx(variants[v]);
        if (ti < 0) return RANK_E_ARG;
        need_th[ti] = 1;
        if (variants[v] == RANK_VAR_PROTOTYPE) has_proto = 1;
        else has_cand = 1;
    }

    prepare_family_planes(s, low32, origin, 1, !has_cand && has_proto, disable_pruning);
    if (!disable_pruning && s->live_count == 0) {
        for (size_t v = 0; v < nvariants; v++) {
            size_t pos = v * n_stride + fam_idx;
            keys_out[pos] = INT32_MIN;
            if (want_diag && diag_out) {
                RankDiagnostics *d = &diag_out[pos];
                memset(d, 0, sizeof *d);
                d->key = INT32_MIN;
                d->best_center = -1;
                for (int k = 0; k < RANK_NP; k++) { d->best_counts[k] = -1; d->weighted_counts[k] = NAN; }
                d->best_basement = -1;
                d->log_score = -INFINITY;
                d->weighted_basement = NAN;
                d->weighted_lsh = NAN;
                d->weighted_nether_bonus = NAN;
                d->best_lsh = NAN;
                d->best_nether_bonus = NAN;
                pack_compact(d, 1, variants[v], d->compact);
            }
        }
        return RANK_OK;
    }

    double exp_sh[TH_NUM][4];
    for (int ti = 0; ti < TH_NUM; ti++) {
        if (!need_th[ti]) continue;
        double th = THETA_VAL[ti];
        exp_sh[ti][0] = 0.0;
        exp_sh[ti][1] = 1.0;
        exp_sh[ti][2] = exp(th * 30.0);
        exp_sh[ti][3] = exp(th * 50.0);
    }

    uint8_t pal_ok[NCEN];
    for (int g = 0; g < NCEN; g++) {
        if (!disable_pruning && !s->live[g]) {
            pal_ok[g] = 0;
            s->nether_ex[g] = 0;
            continue;
        }
        int X = origin + RANK_GRID_STEP * (g / RANK_GRID_N);
        int Z = origin + RANK_GRID_STEP * (g % RANK_GRID_N);
        int u = cdiv(X + 1024, 512) - 1;
        int v = cdiv(Z + 1024, 512) - 1;
        pal_ok[g] = s->gate[u][v];
        if (!pal_ok[g]) {
            s->nether_ex[g] = 0;
            continue;
        }
        int ix = (g / RANK_GRID_N) * P_STRIDE + (g % RANK_GRID_N);
        int st = s->pl[RANK_NP + 1][ix];
        s->nether_ex[g] = nether_extras_at(s, X, Z);
        for (int ti = 0; ti < TH_NUM; ti++) {
            if (need_th[ti]) s->lsh_vals[ti][g] = center_lsh_detailed(s, st, X, Z, exp_sh[ti]);
        }
    }

    for (size_t v = 0; v < nvariants; v++) {
        int32_t var = variants[v];
        int ti = variant_theta_idx(var);
        CenterArrays ca;
        for (int k = 0; k < RANK_NP; k++) ca.counts[k] = s->pl[k];
        ca.basement = (var == RANK_VAR_PROTOTYPE) ? NULL : s->pl[RANK_NP];
        ca.sh_static = s->pl[RANK_NP + 1];
        ca.nether_ex = s->nether_ex;
        ca.pal_ok = pal_ok;
        ca.lsh = s->lsh_vals[ti];
        ca.n_centers = NCEN;
        ca.stride = 0;
        size_t pos = v * n_stride + fam_idx;
        int e = score_centers(&ca, 1, var, want_diag, &keys_out[pos],
                              (want_diag && diag_out) ? &diag_out[pos] : NULL);
        if (e != RANK_OK) return e;
    }
    return RANK_OK;
}

/* ---------------------------------------------------------------- threading */
typedef struct {
    const uint32_t *low32;
    size_t n;
    int32_t detailed;
    int32_t origin;
    int32_t variant;
    const int32_t *variants;
    size_t nvariants;
    int32_t want_diag;
    int32_t disable_pruning;
    int32_t *keys_out;
    RankDiagnostics *diag_out;
    size_t chunk;
    int use_avx2;
    atomic_size_t next;
    atomic_int err;
} BatchJob;

static void *batch_worker(void *arg) {
    BatchJob *J = (BatchJob *)arg;
    RankScratch *s = calloc(1, sizeof *s);
    if (!s) {
        atomic_store(&J->err, RANK_E_ALLOC);
        return NULL;
    }
    s->use_avx2 = J->use_avx2;
    for (;;) {
        size_t start = atomic_fetch_add(&J->next, J->chunk);
        if (start >= J->n) break;
        size_t end = start + J->chunk;
        if (end > J->n) end = J->n;
        for (size_t i = start; i < end; i++) {
            if (atomic_load_explicit(&J->err, memory_order_relaxed) != RANK_OK) break;
            int e;
            if (J->variants) {
                e = eval_multi(s, J->low32[i], J->origin, J->variants, J->nvariants,
                               J->want_diag, J->disable_pruning, J->n, i, J->keys_out, J->diag_out);
            } else {
                e = eval_single(s, J->low32[i], J->detailed, J->origin, J->variant,
                                J->want_diag, J->disable_pruning, &J->keys_out[i],
                                (J->want_diag && J->diag_out) ? &J->diag_out[i] : NULL);
            }
            if (e != RANK_OK) {
                int expected = RANK_OK;
                atomic_compare_exchange_strong(&J->err, &expected, e);
                break;
            }
        }
    }
    free(s);
    return NULL;
}

static int run_batch_job(BatchJob *J, int32_t threads) {
    int nt = (size_t)threads > J->n ? (int)J->n : (int)threads;
    J->use_avx2 = !getenv("RANK_FORCE_SCALAR") && rank_avx2_usable();
    size_t chunk = J->n / (size_t)(nt * 8);
    if (chunk < 1) chunk = 1;
    if (chunk > 32) chunk = 32;
    J->chunk = chunk;
    atomic_init(&J->next, 0);
    atomic_init(&J->err, RANK_OK);

    if (nt == 1) {
        batch_worker(J);
        return atomic_load(&J->err);
    }
    pthread_t th[RANK_MAX_THREADS];
    int started = 0;
    for (; started < nt; started++) {
        if (pthread_create(&th[started], NULL, batch_worker, J) != 0) break;
    }
    for (int t = 0; t < started; t++) pthread_join(th[t], NULL);
    if (started < nt) return RANK_E_THREAD;
    return atomic_load(&J->err);
}

/* ---------------------------------------------------------------- public API */
int rank_abi_version(void) { return RANK_ABI_VERSION; }

int rank_features(void) {
    return (rank_avx2_compiled() ? RANK_F_AVX2_COMPILED : 0) |
           (rank_avx2_usable() ? RANK_F_AVX2_USABLE : 0);
}

const char *rank_build_info(void) {
    return "{\"abi\":1,\"source_digest\":\"" RANK_SOURCE_DIGEST "\",\"placement_model\":\"MC_26_50\"}";
}

int rank_tables_dump(int32_t variant, double *group_out, double *pool_out, float *proto_out) {
    int e = ensure_init();
    if (e != RANK_OK) return e;
    if (variant < 0 || variant >= RANK_NUM_VARIANTS) return RANK_E_ARG;
    if (variant == RANK_VAR_PROTOTYPE) {
        if (proto_out) memcpy(proto_out, PROTO_LUT, sizeof PROTO_LUT);
        return RANK_OK;
    }
    int ti = variant_theta_idx(variant);
    if (group_out) memcpy(group_out, G_TAB[ti], sizeof G_TAB[ti]);
    if (pool_out) memcpy(pool_out, P_TAB[ti], sizeof P_TAB[ti]);
    return RANK_OK;
}

int rank_batch(const uint32_t *low32, size_t n, int32_t detailed, int32_t threads, int32_t origin,
               int32_t variant, int32_t want_diag, int32_t disable_pruning, int32_t *keys_out,
               RankDiagnostics *diag_out) {
    int e = ensure_init();
    if (e != RANK_OK) return e;
    if (n > RANK_MAX_BATCH || threads < 1 || threads > RANK_MAX_THREADS || origin_idx(origin) < 0) return RANK_E_ARG;
    if (variant < 0 || variant >= RANK_NUM_VARIANTS) return RANK_E_ARG;
    if (n == 0) return RANK_OK;
    if (!low32 || !keys_out || (want_diag && !diag_out)) return RANK_E_ARG;

    BatchJob J = {
        .low32 = low32, .n = n, .detailed = detailed ? 1 : 0, .origin = origin,
        .variant = variant, .variants = NULL, .nvariants = 0,
        .want_diag = want_diag ? 1 : 0, .disable_pruning = disable_pruning ? 1 : 0,
        .keys_out = keys_out, .diag_out = diag_out
    };
    return run_batch_job(&J, threads);
}

int rank_batch_multi(const uint32_t *low32, size_t n, const int32_t *variants, size_t nvariants,
                     int32_t threads, int32_t origin, int32_t want_diag, int32_t disable_pruning,
                     int32_t *keys_out, RankDiagnostics *diag_out) {
    int e = ensure_init();
    if (e != RANK_OK) return e;
    if (n > RANK_MAX_BATCH || nvariants == 0 || nvariants > RANK_NUM_VARIANTS ||
        threads < 1 || threads > RANK_MAX_THREADS || origin_idx(origin) < 0) return RANK_E_ARG;
    for (size_t v = 0; v < nvariants; v++) {
        if (variants[v] < 0 || variants[v] >= RANK_NUM_VARIANTS) return RANK_E_ARG;
    }
    if (n == 0) return RANK_OK;
    if (!low32 || !variants || !keys_out || (want_diag && !diag_out)) return RANK_E_ARG;

    BatchJob J = {
        .low32 = low32, .n = n, .detailed = 1, .origin = origin,
        .variant = 0, .variants = variants, .nvariants = nvariants,
        .want_diag = want_diag ? 1 : 0, .disable_pruning = disable_pruning ? 1 : 0,
        .keys_out = keys_out, .diag_out = diag_out
    };
    return run_batch_job(&J, threads);
}

int rank_extract_raw(uint32_t low32, int32_t origin, int32_t prototype, double theta, RankRawFamily *out) {
    int e = ensure_init();
    if (e != RANK_OK) return e;
    int oidx = origin_idx(origin);
    if (oidx < 0 || !out || !isfinite(theta)) return RANK_E_ARG;

    RankScratch *s = calloc(1, sizeof *s);
    if (!s) return RANK_E_ALLOC;
    s->use_avx2 = rank_avx2_usable();
    reset_planes(s);

    for (int g = 0; g < RG_NUM; g++) gen_grid(s, low32, g, oidx, origin, 0);

    uint32_t pop[2];
    mt_first(low32, 2, pop);
    out->low32 = low32;
    out->origin = origin;
    out->prototype = prototype ? 1 : 0;
    out->pop_a = pop[0] >> 1;
    out->pop_b = pop[1] >> 1;

    if (!prototype) {
        gen_pool_basements(s, low32, origin, 0);
    }
    int16_t braw_pl[P_STRIDE * P_STRIDE];
    memcpy(braw_pl, s->pl[RANK_K_BAST], sizeof braw_pl);
    run_nether_detailed(s, low32, origin, 1);
    run_village_stronghold_sims(s, low32, &out->sh_angle, &out->sh_dist);
    gen_static_strongholds(s, low32, origin);

    for (int k = 0; k < RANK_NK_RAW; k++) {
        out->count[k] = s->n[k];
        if (s->n[k] > 0) {
            memcpy(out->x[k], s->x[k], sizeof(int32_t) * (size_t)s->n[k]);
            memcpy(out->z[k], s->z[k], sizeof(int32_t) * (size_t)s->n[k]);
        }
    }
    if (!prototype && s->n[RANK_K_POOL] > 0) {
        memcpy(out->pool_basement, s->pool_base, (size_t)s->n[RANK_K_POOL]);
        memcpy(out->pool_bseeds, s->bseeds, sizeof(uint32_t) * (size_t)s->n[RANK_K_POOL]);
        for (int q = 0; q < s->n[RANK_K_POOL]; q++) {
            out->pool_bdraws[q][0] = s->bdraws[q][0];
            out->pool_bdraws[q][1] = s->bdraws[q][1];
        }
    } else {
        memset(out->pool_basement, 0, sizeof out->pool_basement);
        memset(out->pool_bseeds, 0, sizeof out->pool_bseeds);
        memset(out->pool_bdraws, 0, sizeof out->pool_bdraws);
    }
    memcpy(out->pal, s->pal, sizeof out->pal);
    memcpy(out->gate_4x4, s->gate, sizeof out->gate_4x4);
    memcpy(out->sim_n, s->sim_n, sizeof out->sim_n);
    memcpy(out->sim_xz, s->sim_xz, sizeof out->sim_xz);

    double exp_sh[4] = {0.0, 1.0, exp(theta * 30.0), exp(theta * 50.0)};
    for (int g = 0; g < NCEN; g++) {
        int ix = (g / RANK_GRID_N) * P_STRIDE + (g % RANK_GRID_N);
        int X = origin + RANK_GRID_STEP * (g / RANK_GRID_N);
        int Z = origin + RANK_GRID_STEP * (g % RANK_GRID_N);
        for (int k = 0; k < RANK_NP; k++) out->center_counts[g][k] = s->pl[k][ix];
        out->center_braw[g] = braw_pl[ix];
        out->center_basement[g] = prototype ? 0 : s->pl[RANK_NP][ix];
        int st = s->pl[RANK_NP + 1][ix];
        out->center_sh_static[g] = (int16_t)st;
        out->center_nether_ex[g] = (int16_t)nether_extras_at(s, X, Z);
        int u = cdiv(X + 1024, 512) - 1;
        int v = cdiv(Z + 1024, 512) - 1;
        out->center_pal_ok[g] = s->gate[u][v];
        out->center_lsh[g] = center_lsh_detailed(s, st, X, Z, exp_sh);
    }
    free(s);
    return RANK_OK;
}

int rank_score_from_counts(const int32_t *counts_10, const int32_t *basement, const int32_t *sh_static,
                           const int32_t *nether_ex, const uint8_t *pal_ok, const double *lsh_override,
                           int32_t n_centers, int32_t detailed, int32_t variant, int32_t *key_out,
                           RankDiagnostics *diag_out) {
    int e = ensure_init();
    if (e != RANK_OK) return e;
    int ti = variant_theta_idx(variant);
    if (ti < 0 || !counts_10 || !key_out || n_centers <= 0 || n_centers > NCEN) return RANK_E_ARG;

    int16_t cnt_buf[RANK_NP][NCEN];
    int16_t base_buf[NCEN];
    int16_t sh_buf[NCEN];
    double lsh_buf[NCEN];
    double theta = THETA_VAL[ti];
    static const double SH_PTS[4] = {0.0, 0.0, 30.0, 50.0};

    for (int g = 0; g < n_centers; g++) {
        for (int k = 0; k < RANK_NP; k++) {
            int32_t v = counts_10[g * RANK_NP + k];
            if (v < 0 || (k == RANK_K_POOL && variant != RANK_VAR_PROTOTYPE && v > RANK_MAX_POOL) ||
                (k != RANK_K_POOL && variant != RANK_VAR_PROTOTYPE && v > RANK_MAX_COUNT)) {
                return RANK_E_CAPACITY;
            }
            cnt_buf[k][g] = (int16_t)v;
        }
        int32_t b = basement ? basement[g] : 0;
        if (variant != RANK_VAR_PROTOTYPE && (b < 0 || b > cnt_buf[RANK_K_POOL][g])) return RANK_E_CAPACITY;
        base_buf[g] = (int16_t)b;
        int st = sh_static ? sh_static[g] : 0;
        if (st < 0) return RANK_E_ARG;
        sh_buf[g] = (int16_t)st;
        if (lsh_override) {
            lsh_buf[g] = lsh_override[g];
        } else if (detailed) {
            lsh_buf[g] = st == 0 ? -INFINITY : theta * SH_PTS[st > 3 ? 3 : st];
        } else {
            lsh_buf[g] = theta * SH_PTS[st > 3 ? 3 : st];
        }
    }

    CenterArrays ca;
    for (int k = 0; k < RANK_NP; k++) ca.counts[k] = cnt_buf[k];
    ca.basement = (variant == RANK_VAR_PROTOTYPE) ? NULL : base_buf;
    ca.sh_static = sh_buf;
    ca.nether_ex = nether_ex;
    ca.pal_ok = pal_ok;
    ca.lsh = lsh_buf;
    ca.n_centers = n_centers;
    ca.stride = 1;
    return score_centers(&ca, detailed ? 1 : 0, variant, diag_out != NULL, key_out, diag_out);
}
