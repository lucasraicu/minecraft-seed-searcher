/* Clustering scanner: placement, exact window counts, shared-slot allocation, bounds and boards.
 * Portable C11. The only optimized code outside this file is the AVX2 MT unit (cl_avx2.c). */
#include "cl.h"
#include "finders.h"

#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef CL_SOURCE_DIGEST
#define CL_SOURCE_DIGEST "unset"
#endif

int cl_avx2_compiled(void);
int cl_avx2_usable(void);
void cl_mt4_avx2(const uint32_t *seeds, int n, uint32_t (*out)[4]);

enum { K_BASE = CL_NKINDS, NPL = CL_NKINDS + 1 };
enum { G_MAN, G_OUT, G_MON, G_VIL, G_CITY, G_PORT, G_SLOT, G_WRECK, G_RUIN, G_NET, NG };
enum { T_MAN, T_OUT, T_MON, T_VIL, T_PYR, T_CITY, T_BAS, T_FORT, T_PORT, T_WRECK, T_HUT, T_IGL, T_RUIN, T_JUN };
enum { B_ALL, B_RARE, B_STAR, B_UNDER, B_NETH, B_EXPL, B_CONTROL };
#define N CL_GRID_N
#define P (CL_GRID_N + 1)
#define NCEN (CL_GRID_N * CL_GRID_N)
enum { MAXP = 200, MAXR = 200, MAXS = 64, MAXB = 5 * MAXR };   /* MAXB: one batch of 1A region draws */

static const int GTYPE[NG] = {Mansion, Outpost, Monument, Village, Ancient_City, Ruined_Portal, Desert_Pyramid,
                              Shipwreck, Ocean_Ruin, Bastion};
static const int GKIND[NG] = {CL_K_MANSION, CL_K_OUTPOST, CL_K_MONUMENT, CL_K_VILLAGE, CL_K_CITY, CL_K_PORTAL,
                              CL_K_SLOT, CL_K_SHIPWRECK, CL_K_RUIN, CL_K_BASTION};
static const int GTRI[NG] = {1, 1, 1, 1, 1, 0, 0, 0, 0, 0};
/* Families each board needs beyond step 1A, as physical grid bits. */
#define BIT(g) (1u << (g))
static const unsigned NEED[CL_NB] = {
    BIT(G_OUT) | BIT(G_MON) | BIT(G_SLOT) | BIT(G_WRECK) | BIT(G_RUIN), BIT(G_OUT) | BIT(G_MON), BIT(G_SLOT), 0, 0,
    BIT(G_SLOT) | BIT(G_WRECK) | BIT(G_RUIN)};
static const unsigned EARLY = BIT(G_NET) | BIT(G_MAN) | BIT(G_VIL) | BIT(G_PORT) | BIT(G_CITY);
static const int MAJ[CL_NC] = {2, 2, 1, 2, 4};

typedef struct { int32_t bx, bz; uint32_t offset; int8_t i0, i1, j0, j1; } Region;
typedef struct { Region r[MAXR]; int n, range, nether, tri, blocks; } Grid;
typedef struct { uint8_t h, i, j, v; } BestE;

struct CLContext {
    int32_t t[CL_NT], w[CL_NC];
    int64_t nref;
    uint64_t *uk[CL_NC];    /* distinct reference keys, ascending */
    uint32_t *ule[CL_NC];   /* references <= uk[i] */
    int64_t nu[CL_NC];
    Grid g[NG];
    int maxc[NPL];
    uint32_t *R, *R1, *R2, *S, *S1, *U, *NT, *E1, *E2;
    uint64_t *W1[5];   /* weight x first-pass percentile: R1[m], S1[v], U[c], NT[b, f], E1[p] */
    BestE be[MAXS + 1][MAXS + 1];
};

typedef struct { int m, o, mon, v, c, b, f, p, w, ru, S, B; } Counts;
typedef struct { uint64_t num, k[CL_NC]; uint32_t two[CL_NC]; int passed, votes, py, h, i, j, ok; } Split;

typedef struct {
    int32_t x[NPL][MAXP], z[NPL][MAXP];
    uint8_t base[MAXP];
    int n[NPL];
    int32_t pl[NPL][P * P];
    unsigned have;
    uint32_t pop_a, pop_b;
    uint32_t seeds[MAXB], draws[MAXB][4], bseeds[MAXP], bdraws[MAXP][4];   /* b*: basement draws */
    const Region *list[MAXB];
    uint8_t live[CL_NB][NCEN], mask[NCEN];
    int32_t mp[P * P];
    int32_t order[NCEN], ties[NCEN];
    uint64_t ub[NCEN], ubo[NCEN];   /* ubo: overall bound from the latest liveness pass */
    unsigned alive;                 /* boards alive after the latest liveness pass */
    unsigned dirty;                 /* planes written since the last reset */
    int thr_ok, thr_has[CL_NB];     /* first-pass thresholds for the cut they were derived from */
    uint64_t thr_cut[CL_NB];
    int thr_m, thr_v, thr_c, thr_p;
    uint8_t thr_bf[(MAXP + 1) * (MAXP + 1)];
    const int32_t *fixture;
    size_t nfixture;
    uint32_t regions, exact, dist;
} Scratch;

/* ---------------------------------------------------------------- integer helpers */
static inline int fdiv(int a, int b) { int q = a / b, r = a % b; return (r != 0 && ((r < 0) != (b < 0))) ? q - 1 : q; }
static inline int cdiv(int a, int b) { return -fdiv(-a, b); }
static inline int mini(int a, int b) { return a < b ? a : b; }
static inline int ge(int c, int t) { return c >= t; }
static inline uint64_t key7(int v, int a, int b, int c, int d, int e, int f) {
    return (uint64_t)v << 48 | (uint64_t)a << 40 | (uint64_t)b << 32 | (uint64_t)c << 24 | (uint64_t)d << 16 |
           (uint64_t)e << 8 | (uint64_t)f;
}
/* Inclusive grid index range of centers whose window contains coordinate p (Nether p in Nether blocks). */
static void span(int p, int nether, int *lo, int *hi) {
    int a = nether ? 8 * p - 4095 : p - 1023, b = nether ? 8 * p + 4096 : p + 1024;
    int l = cdiv(a + 976, 32), h = fdiv(b + 976, 32);
    *lo = l < 0 ? 0 : l;
    *hi = h > N - 1 ? N - 1 : h;
}
static inline int center_x(int g) { return -976 + 32 * (g / N); }
static inline int center_z(int g) { return -976 + 32 * (g % N); }
static inline int is_nether(int k) { return k == CL_K_BASTION || k == CL_K_FORTRESS; }
static inline int inside(int k, int x, int z, int X, int Z) {
    if (is_nether(k)) return X - 4096 <= 8 * x && 8 * x < X + 4096 && Z - 4096 <= 8 * z && 8 * z < Z + 4096;
    return X - 1024 <= x && x < X + 1024 && Z - 1024 <= z && z < Z + 1024;
}

/* ---------------------------------------------------------------- MT19937, first k tempered outputs */
static void mt_first(uint32_t seed, int k, uint32_t *out) {
    uint32_t m[5], x = seed;
    m[0] = x;
    for (uint32_t i = 1; i <= (uint32_t)k; i++) m[i] = x = 1812433253u * (x ^ (x >> 30)) + i;
    for (uint32_t i = (uint32_t)k + 1; i < 397; i++) x = 1812433253u * (x ^ (x >> 30)) + i;
    for (int i = 0; i < k; i++) {
        x = 1812433253u * (x ^ (x >> 30)) + (uint32_t)(397 + i);
        uint32_t y = (m[i] & 0x80000000u) | (m[i + 1] & 0x7fffffffu);
        uint32_t v = x ^ (y >> 1) ^ ((y & 1u) * 0x9908b0dfu);
        v ^= v >> 11; v ^= (v << 7) & 0x9d2c5680u; v ^= (v << 15) & 0xefc60000u; v ^= v >> 18;
        out[i] = v;
    }
}
int cl_float_basement(uint32_t draw) { return (float)(draw * (1.0 / 4294967296.0)) >= 0.5f; }
static uint32_t basement_seed(const Scratch *s, uint32_t low32, int x, int z) {
    int cx = x >> 4, cz = z >> 4;
    return ((uint32_t)cx * (s->pop_a | 1u) + (uint32_t)cz * (s->pop_b | 1u)) ^ low32;
}
static int basement(const Scratch *s, uint32_t low32, int x, int z) {
    uint32_t r[2];
    mt_first(basement_seed(s, low32, x, z), 2, r);   /* rotation draw, then the basement float */
    return cl_float_basement(r[1]);
}

/* ---------------------------------------------------------------- percentiles */
/* 2L + E = (references < k) + (references <= k), from the distinct keys and their cumulative counts. */
static uint32_t twice(const CLContext *C, int c, uint64_t k) {
    const uint64_t *u = C->uk[c];
    int64_t lo = 0, hi = C->nu[c];
    while (lo < hi) { int64_t m = lo + (hi - lo) / 2; if (u[m] <= k) lo = m + 1; else hi = m; }
    if (lo == 0) return 0;                      /* every reference is above k */
    uint32_t le = C->ule[c][lo - 1];            /* u[lo - 1] <= k < u[lo] */
    if (u[lo - 1] < k) return 2 * le;           /* no reference equals k */
    return le + (lo > 1 ? C->ule[c][lo - 2] : 0);
}

/* Best Hut/Igloo/Jungle allocation of r slots with bb basement slots: votes, then Hut, Igloo, Jungle. */
static BestE best_expl(const int32_t *t, int r, int bb) {
    BestE best = {0, 0, 0, 0};
    uint64_t bk = 0;
    int found = 0;
    for (int mask = 0; mask < 8; mask++) {
        int hh = mask & 1, ih = (mask >> 1) & 1, jh = (mask >> 2) & 1;
        if ((!hh && t[T_HUT] == 0) || (!ih && t[T_IGL] == 0) || (!jh && t[T_JUN] == 0)) continue;
        int need = (hh ? t[T_HUT] : 0) + (ih ? t[T_IGL] : 0) + (jh ? t[T_JUN] : 0);
        if (need > r || (ih && t[T_IGL] > bb)) continue;
        int ch = hh ? r : t[T_HUT] - 1, ci = ih ? bb : mini(t[T_IGL] - 1, bb), cj = jh ? r : t[T_JUN] - 1;
        int a = hh ? t[T_HUT] : 0, b = ih ? t[T_IGL] : 0, c = jh ? t[T_JUN] : 0, sur = r - need, add;
        add = mini(sur, ch - a); a += add; sur -= add;
        add = mini(sur, ci - b); b += add; sur -= add;
        add = mini(sur, cj - c); c += add;
        uint64_t k = key7(hh + ih + jh, 0, 0, a, b, 0, c);
        if (!found || k > bk) { bk = k; best = (BestE){(uint8_t)a, (uint8_t)b, (uint8_t)c, (uint8_t)(hh + ih + jh)}; found = 1; }
    }
    return best;
}

/* ---------------------------------------------------------------- context */
static int setup_grid(CLContext *C, int g) {
    StructureConfig sc, other;
    if (!getStructureConfig(GTYPE[g], MC_26_50, &sc)) return CL_E_VENDOR;
    if (g == G_NET) {
        if (!getStructureConfig(Fortress, MC_26_50, &other) || other.salt != sc.salt ||
            other.regionSize != sc.regionSize || other.chunkRange != sc.chunkRange) return CL_E_VENDOR;
    }
    if (g == G_SLOT) {
        const int shared[3] = {Swamp_Hut, Igloo, Jungle_Temple};
        for (int k = 0; k < 3; k++)
            if (!getStructureConfig(shared[k], MC_26_50, &other) || other.salt != sc.salt ||
                other.regionSize != sc.regionSize || other.chunkRange != sc.chunkRange) return CL_E_VENDOR;
    }
    Grid *G = &C->g[g];
    G->nether = g == G_NET;
    G->tri = GTRI[g];
    G->range = sc.chunkRange;
    G->blocks = sc.regionSize * 16;
    int d = g == G_OUT ? 0 : 8, lo = G->nether ? -634 : -2000, hi = G->nether ? 634 : 2000;
    if (G->range < 1 || d + 16 * (G->range - 1) > G->blocks - 1) return CL_E_POLICY;   /* starts stay in their region */
    G->n = 0;
    for (int rx = fdiv(lo, G->blocks); rx <= fdiv(hi - 1, G->blocks); rx++)
        for (int rz = fdiv(lo, G->blocks); rz <= fdiv(hi - 1, G->blocks); rz++) {
            if (G->n >= MAXR) return CL_E_POLICY;
            Region *R = &G->r[G->n++];
            R->bx = G->blocks * rx + d;
            R->bz = G->blocks * rz + d;
            R->offset = (uint32_t)((uint64_t)(int64_t)rx * 341873128712ULL + (uint64_t)(int64_t)rz * 132897987541ULL +
                                   (uint64_t)(int64_t)sc.salt);
            int a, b, c, e;
            span(R->bx, G->nether, &a, &b);
            span(R->bx + 16 * (G->range - 1), G->nether, &c, &e);
            R->i0 = (int8_t)a; R->i1 = (int8_t)e;
            span(R->bz, G->nether, &a, &b);
            span(R->bz + 16 * (G->range - 1), G->nether, &c, &e);
            R->j0 = (int8_t)a; R->j1 = (int8_t)e;
        }
    return CL_OK;
}

void cl_free(CLContext *C) {
    if (!C) return;
    for (int c = 0; c < CL_NC; c++) { free(C->uk[c]); free(C->ule[c]); }
    free(C->R); free(C->R1); free(C->R2); free(C->S); free(C->S1); free(C->U); free(C->NT); free(C->E1); free(C->E2);
    for (int q = 0; q < 5; q++) free(C->W1[q]);
    free(C);
}

#define DIM(k) (C->maxc[k] + 1)
CLContext *cl_create(const CLConfig *cfg, int32_t *error) {
    int32_t dummy;
    if (!error) error = &dummy;
    *error = CL_E_ARG;
    if (!cfg) return NULL;
    if (cfg->abi != CL_ABI_VERSION) { *error = CL_E_ABI; return NULL; }
    if (cfg->nref < 1 || cfg->nref > (1LL << 30)) return NULL;
    for (int i = 0; i < CL_NT; i++) if (cfg->targets[i] < 0 || cfg->targets[i] > 255) { *error = CL_E_POLICY; return NULL; }
    for (int i = 0; i < CL_NC; i++) if (cfg->weights[i] < 0 || cfg->weights[i] > 1000 || !cfg->refs[i]) { *error = CL_E_POLICY; return NULL; }
    CLContext *C = calloc(1, sizeof *C);
    if (!C) { *error = CL_E_ALLOC; return NULL; }
    memcpy(C->t, cfg->targets, sizeof C->t);
    memcpy(C->w, cfg->weights, sizeof C->w);
    C->nref = cfg->nref;
    for (int c = 0; c < CL_NC; c++) {
        const uint64_t *r = cfg->refs[c];
        for (int64_t i = 1; i < cfg->nref; i++)
            if (r[i] < r[i - 1]) { cl_free(C); *error = CL_E_POLICY; return NULL; }
        C->uk[c] = malloc(sizeof(uint64_t) * (size_t)cfg->nref);
        C->ule[c] = malloc(sizeof(uint32_t) * (size_t)cfg->nref);
        if (!C->uk[c] || !C->ule[c]) { cl_free(C); *error = CL_E_ALLOC; return NULL; }
        int64_t u = 0;
        for (int64_t i = 0; i < cfg->nref; i++) {
            if (u == 0 || r[i] != C->uk[c][u - 1]) C->uk[c][u++] = r[i];
            C->ule[c][u - 1] = (uint32_t)(i + 1);
        }
        C->nu[c] = u;
    }
    for (int g = 0; g < NG; g++) {
        int e = setup_grid(C, g);
        if (e) { cl_free(C); *error = e; return NULL; }
        C->maxc[GKIND[g]] = C->g[g].n;
    }
    C->maxc[CL_K_FORTRESS] = C->g[G_NET].n;
    C->maxc[K_BASE] = C->g[G_SLOT].n;
    for (int k = 0; k < NPL; k++) if (C->maxc[k] > 255 || C->maxc[k] > MAXP) { cl_free(C); *error = CL_E_POLICY; return NULL; }
    if (C->maxc[CL_K_SLOT] > MAXS) { cl_free(C); *error = CL_E_POLICY; return NULL; }
    const int32_t *t = C->t;
    int dm = DIM(CL_K_MANSION), dob = DIM(CL_K_OUTPOST), dmo = DIM(CL_K_MONUMENT), dv = DIM(CL_K_VILLAGE),
        ds = DIM(CL_K_SLOT), dc = DIM(CL_K_CITY), db = DIM(CL_K_BASTION), df = DIM(CL_K_FORTRESS), dp = DIM(CL_K_PORTAL),
        dw = DIM(CL_K_SHIPWRECK);
    C->R = malloc(sizeof(uint32_t) * dm * dob * dmo); C->R1 = malloc(sizeof(uint32_t) * dm);
    C->R2 = malloc(sizeof(uint32_t) * dm * dob); C->S = malloc(sizeof(uint32_t) * dv * ds);
    C->S1 = malloc(sizeof(uint32_t) * dv); C->U = malloc(sizeof(uint32_t) * dc); C->NT = malloc(sizeof(uint32_t) * db * df);
    C->E1 = malloc(sizeof(uint32_t) * dp); C->E2 = malloc(sizeof(uint32_t) * dp * dw);
    if (!C->R || !C->R1 || !C->R2 || !C->S || !C->S1 || !C->U || !C->NT || !C->E1 || !C->E2) { cl_free(C); *error = CL_E_ALLOC; return NULL; }
    for (int m = 0; m < dm; m++) {
        C->R1[m] = twice(C, 0, key7(ge(m, t[T_MAN]) + 2, m, 255, 255, 0, 0, 0));
        for (int o = 0; o < dob; o++) {
            C->R2[m * dob + o] = twice(C, 0, key7(ge(m, t[T_MAN]) + ge(o, t[T_OUT]) + 1, m, o, 255, 0, 0, 0));
            for (int n = 0; n < dmo; n++)
                C->R[(m * dob + o) * dmo + n] =
                    twice(C, 0, key7(ge(m, t[T_MAN]) + ge(o, t[T_OUT]) + ge(n, t[T_MON]), m, o, n, 0, 0, 0));
        }
    }
    for (int v = 0; v < dv; v++) {
        C->S1[v] = twice(C, 1, key7(ge(v, t[T_VIL]) + 1, v, 255, 0, 0, 0, 0));
        for (int p = 0; p < ds; p++) C->S[v * ds + p] = twice(C, 1, key7(ge(v, t[T_VIL]) + ge(p, t[T_PYR]), v, p, 0, 0, 0, 0));
    }
    for (int c = 0; c < dc; c++) C->U[c] = twice(C, 2, key7(ge(c, t[T_CITY]), c, 0, 0, 0, 0, 0));
    for (int b = 0; b < db; b++)
        for (int f = 0; f < df; f++) C->NT[b * df + f] = twice(C, 3, key7(ge(b, t[T_BAS]) + ge(f, t[T_FORT]), b, f, 0, 0, 0, 0));
    for (int p = 0; p < dp; p++) {
        C->E1[p] = twice(C, 4, key7(ge(p, t[T_PORT]) + 5, p, 255, 255, 255, 255, 255));
        for (int w = 0; w < dw; w++)
            C->E2[p * dw + w] = twice(C, 4, key7(ge(p, t[T_PORT]) + ge(w, t[T_WRECK]) + 4, p, w, 255, 255, 255, 255));
    }
    for (int r = 0; r <= C->maxc[CL_K_SLOT]; r++)
        for (int bb = 0; bb <= r; bb++) C->be[r][bb] = best_expl(t, r, bb);
    const uint32_t *src[5] = {C->R1, C->S1, C->U, C->NT, C->E1};
    const int len[5] = {dm, dv, dc, db * df, dp};
    for (int q = 0; q < 5; q++) {
        if (!(C->W1[q] = malloc(sizeof(uint64_t) * (size_t)len[q]))) { cl_free(C); *error = CL_E_ALLOC; return NULL; }
        for (int i = 0; i < len[q]; i++) C->W1[q][i] = (uint64_t)C->w[q] * src[q][i];
    }
    *error = CL_OK;
    return C;
}

int cl_max_count(const CLContext *C, int32_t kind) { return C && kind >= 0 && kind < NPL ? C->maxc[kind] : -1; }
int cl_abi_version(void) { return CL_ABI_VERSION; }
int cl_features(void) { return (cl_avx2_compiled() ? 1 : 0) | (cl_avx2_usable() ? 2 : 0); }
const char *cl_build_info(void) {
    return "{\"abi\":1,\"source_digest\":\"" CL_SOURCE_DIGEST "\",\"placement_model\":\"MC_26_50\"}";
}

/* ---------------------------------------------------------------- generation */
static void add_point(Scratch *s, int k, int x, int z, int b) {
    int i = s->n[k]++;
    s->x[k][i] = x;
    s->z[k][i] = z;
    if (k == CL_K_SLOT) s->base[i] = (uint8_t)b;
}
static void plane(Scratch *s, int k) {   /* each plane is written at most once per layout; reset() zeroed it */
    int32_t *d = s->pl[k];
    s->dirty |= 1u << k;
    int src = k == K_BASE ? CL_K_SLOT : k;
    for (int q = 0; q < s->n[src]; q++) {
        if (k == K_BASE && !s->base[q]) continue;
        int i0, i1, j0, j1;
        span(s->x[src][q], is_nether(src), &i0, &i1);
        span(s->z[src][q], is_nether(src), &j0, &j1);
        if (i0 > i1 || j0 > j1) continue;
        d[i0 * P + j0]++; d[(i1 + 1) * P + j0]--; d[i0 * P + j1 + 1]--; d[(i1 + 1) * P + j1 + 1]++;
    }
    /* Inclusive 2D prefix over [0, N)^2 as a column pass (vectorizable across j) then a row pass:
     * the same integer sums as the one-pass inclusion-exclusion form. */
    for (int i = 1; i < N; i++)
        for (int j = 0; j < N; j++) d[i * P + j] += d[(i - 1) * P + j];
    for (int i = 0; i < N; i++)
        for (int j = 1; j < N; j++) d[i * P + j] += d[i * P + j - 1];
}
static int rect_any(const int32_t *mp, int i0, int i1, int j0, int j1) {
    if (i0 > i1 || j0 > j1) return 0;
    int32_t v = mp[(i1 + 1) * P + j1 + 1] - mp[i0 * P + j1 + 1] - mp[(i1 + 1) * P + j0] + mp[i0 * P + j0];
    return v > 0;
}

/* Region seeds of grid g appended at s->seeds[n0..]: all regions, or (mask given) those whose possible
 * start rectangle meets a center that still matters. Returns the new end. */
static int gen_collect(const CLContext *C, Scratch *s, uint32_t low32, int g, const uint8_t *mask, int n0) {
    const Grid *G = &C->g[g];
    if (mask) {
        memset(s->mp, 0, sizeof s->mp);
        for (int i = 0; i < N; i++)
            for (int j = 0; j < N; j++)
                s->mp[(i + 1) * P + j + 1] = mask[i * N + j] + s->mp[i * P + j + 1] + s->mp[(i + 1) * P + j] - s->mp[i * P + j];
    }
    int n = n0;
    for (int r = 0; r < G->n; r++) {
        const Region *R = &G->r[r];
        if (mask && !rect_any(s->mp, R->i0, R->i1, R->j0, R->j1)) continue;
        s->list[n] = R;
        s->seeds[n++] = low32 + R->offset;
    }
    s->regions += (uint32_t)(n - n0);
    return n;
}
static void gen_draws(const CLContext *C, Scratch *s, int g, int flags, int a, int b) {
    const Grid *G = &C->g[g];
    if (flags & CL_F_AVX2) cl_mt4_avx2(s->seeds + a, b - a, s->draws + a);
    else for (int q = a; q < b; q++) mt_first(s->seeds[q], G->tri ? 4 : G->nether ? 3 : 2, s->draws[q]);
}
/* Starts of grid g from the draws of its regions [a, b), then basements and planes. */
static void gen_place(const CLContext *C, Scratch *s, uint32_t low32, int g, int flags, int a, int b) {
    const Grid *G = &C->g[g];
    int k1 = GKIND[g], k2 = g == G_NET ? CL_K_FORTRESS : -1;
    unsigned range = (unsigned)G->range;
    int lo = G->nether ? -634 : -2000, hi = G->nether ? 634 : 2000;
    for (int q = a; q < b; q++) {
        const uint32_t *o = s->draws[q];
        int x = (int)(o[0] % range), z = (int)(o[1] % range), k = k1;
        if (G->tri) { x = (x + z) / 2; z = (int)((o[2] % range + o[3] % range) / 2); }
        else if (G->nether && o[2] % 6u < 2) k = CL_K_FORTRESS;
        x = s->list[q]->bx + 16 * x;
        z = s->list[q]->bz + 16 * z;
        if (x >= lo && x < hi && z >= lo && z < hi) add_point(s, k, x, z, 0);
    }
    if (k1 == CL_K_SLOT) {   /* basement draws for every slot start, vectorized like the region draws */
        int ns = s->n[CL_K_SLOT];
        if (flags & CL_F_AVX2) {
            for (int q = 0; q < ns; q++) s->bseeds[q] = basement_seed(s, low32, s->x[CL_K_SLOT][q], s->z[CL_K_SLOT][q]);
            cl_mt4_avx2(s->bseeds, ns, s->bdraws);
            for (int q = 0; q < ns; q++) s->base[q] = (uint8_t)cl_float_basement(s->bdraws[q][1]);
        } else for (int q = 0; q < ns; q++) s->base[q] = (uint8_t)basement(s, low32, s->x[CL_K_SLOT][q], s->z[CL_K_SLOT][q]);
    }
    plane(s, k1);
    if (k2 >= 0) plane(s, k2);
    if (k1 == CL_K_SLOT) plane(s, K_BASE);
}
static void gen_start(Scratch *s, int g) {
    s->have |= BIT(g);
    s->n[GKIND[g]] = 0;
    if (g == G_NET) s->n[CL_K_FORTRESS] = 0;
}

/* Generate one physical grid. mask (may be NULL) lists centers that still matter: regions whose
 * every possible start misses all of them are skipped, so counts are exact only at those centers. */
static int gen(const CLContext *C, Scratch *s, uint32_t low32, int g, int flags, const uint8_t *mask) {
    if (s->have & BIT(g)) return CL_OK;
    gen_start(s, g);
    if (s->fixture) {
        int k1 = GKIND[g], k2 = g == G_NET ? CL_K_FORTRESS : -1;
        for (size_t q = 0; q < s->nfixture; q++) {
            const int32_t *e = s->fixture + CL_POINT_INTS * q;
            if (e[0] == k1 || e[0] == k2) add_point(s, e[0], e[1], e[2], e[3]);
        }
        plane(s, k1);
        if (k2 >= 0) plane(s, k2);
        if (k1 == CL_K_SLOT) plane(s, K_BASE);
        return CL_OK;
    }
    int n = gen_collect(C, s, low32, g, mask, 0);
    gen_draws(C, s, g, flags, 0, n);
    gen_place(C, s, low32, g, flags, 0, n);
    return CL_OK;
}

/* Several unmasked grids with one batch of region draws (more independent lanes per kernel call). */
static int gen_all(const CLContext *C, Scratch *s, uint32_t low32, unsigned grids, int flags) {
    if (s->fixture || !(flags & CL_F_AVX2)) {
        for (int g = 0; g < NG; g++) if (grids & BIT(g)) gen(C, s, low32, g, flags, NULL);
        return CL_OK;
    }
    int end[NG], n = 0;
    for (int g = 0; g < NG; g++) {
        end[g] = n;
        if (!(grids & BIT(g)) || (s->have & BIT(g))) continue;
        gen_start(s, g);
        end[g] = n = gen_collect(C, s, low32, g, NULL, n);
    }
    cl_mt4_avx2(s->seeds, n, s->draws);
    for (int g = 0, a = 0; g < NG; g++) {
        if (end[g] == a) continue;
        gen_place(C, s, low32, g, flags, a, end[g]);
        a = end[g];
    }
    return CL_OK;
}

/* Independent vendor reference: widened scalar region enumeration, both Nether calls, all four temple types. */
static int reference_points(const CLContext *C, uint64_t seed, int32_t *out, size_t cap, size_t *len) {
    size_t n = 0;
    for (int g = 0; g < NG; g++) {
        const Grid *G = &C->g[g];
        int lo = G->nether ? -634 : -2000, hi = G->nether ? 634 : 2000;
        for (int rx = fdiv(lo, G->blocks) - 2; rx <= fdiv(hi - 1, G->blocks) + 2; rx++)
            for (int rz = fdiv(lo, G->blocks) - 2; rz <= fdiv(hi - 1, G->blocks) + 2; rz++) {
                Pos p, q;
                int k = GKIND[g], ok;
                if (g == G_NET) {
                    int b = getStructurePos(Bastion, MC_26_50, seed, rx, rz, &p);
                    int f = getStructurePos(Fortress, MC_26_50, seed, rx, rz, &q);
                    if (b == f) return CL_E_VENDOR;
                    if (f) { p = q; k = CL_K_FORTRESS; }
                    ok = 1;
                } else {
                    ok = getStructurePos(GTYPE[g], MC_26_50, seed, rx, rz, &p);
                    if (g == G_SLOT) {
                        const int shared[3] = {Swamp_Hut, Igloo, Jungle_Temple};
                        for (int t = 0; t < 3; t++) {
                            int o2 = getStructurePos(shared[t], MC_26_50, seed, rx, rz, &q);
                            if (o2 != ok || (ok && (q.x != p.x || q.z != p.z))) return CL_E_VENDOR;
                        }
                    }
                }
                if (!ok || p.x < lo || p.x >= hi || p.z < lo || p.z >= hi) continue;
                int b = 0;
                if (k == CL_K_SLOT) {
                    StructureVariant v;
                    if (!getVariant(&v, Igloo, MC_26_50, seed, p.x, p.z, -1)) return CL_E_VENDOR;
                    b = v.basement ? 1 : 0;
                }
                if (n + 1 > cap) return CL_E_CAPACITY;
                int32_t *e = out + CL_POINT_INTS * n++;
                e[0] = k; e[1] = p.x; e[2] = p.z; e[3] = b;
            }
    }
    *len = n;
    return CL_OK;
}

/* ---------------------------------------------------------------- evaluation */
static void counts_at(const Scratch *s, int g, Counts *c) {
    int ix = (g / N) * P + g % N;
    c->m = s->pl[CL_K_MANSION][ix]; c->o = s->pl[CL_K_OUTPOST][ix]; c->mon = s->pl[CL_K_MONUMENT][ix];
    c->v = s->pl[CL_K_VILLAGE][ix]; c->c = s->pl[CL_K_CITY][ix]; c->b = s->pl[CL_K_BASTION][ix];
    c->f = s->pl[CL_K_FORTRESS][ix]; c->p = s->pl[CL_K_PORTAL][ix]; c->w = s->pl[CL_K_SHIPWRECK][ix];
    c->ru = s->pl[CL_K_RUIN][ix]; c->S = s->pl[CL_K_SLOT][ix]; c->B = s->pl[K_BASE][ix];
}
#define RIX(m, o, n) (((m) * DIM(CL_K_OUTPOST) + (o)) * DIM(CL_K_MONUMENT) + (n))
static uint64_t rare_key(const CLContext *C, const Counts *c) {
    const int32_t *t = C->t;
    return key7(ge(c->m, t[T_MAN]) + ge(c->o, t[T_OUT]) + ge(c->mon, t[T_MON]), c->m, c->o, c->mon, 0, 0, 0);
}
static uint64_t starter_key(const CLContext *C, int v, int py) {
    return key7(ge(v, C->t[T_VIL]) + ge(py, C->t[T_PYR]), v, py, 0, 0, 0, 0);
}
static uint64_t under_key(const CLContext *C, const Counts *c) { return key7(ge(c->c, C->t[T_CITY]), c->c, 0, 0, 0, 0, 0); }
static uint64_t nether_key(const CLContext *C, const Counts *c) {
    return key7(ge(c->b, C->t[T_BAS]) + ge(c->f, C->t[T_FORT]), c->b, c->f, 0, 0, 0, 0);
}
static uint64_t expl_key(const CLContext *C, const Counts *c, int r, int bb, BestE *e) {
    const int32_t *t = C->t;
    *e = C->be[r][bb];
    return key7(ge(c->p, t[T_PORT]) + ge(c->w, t[T_WRECK]) + ge(c->ru, t[T_RUIN]) + e->v, c->p, c->w, e->h, e->i, c->ru, e->j);
}
static inline int votes(uint64_t k) { return (int)(k >> 48); }

/* Exact joint allocation at one center: every Pyramid count, best Exploration key for the rest. */
static int best_split(const CLContext *C, const Counts *c, int gate, Split *best) {
    const int32_t *w = C->w;
    uint64_t rk = rare_key(C, c), uk = under_key(C, c), nk = nether_key(C, c);
    uint32_t r2 = C->R[RIX(c->m, c->o, c->mon)], u2 = C->U[c->c], n2 = C->NT[c->b * DIM(CL_K_FORTRESS) + c->f];
    int fixed_pass = (votes(rk) >= 2) + (votes(uk) >= 1) + (votes(nk) >= 2), fixed_votes = votes(rk) + votes(uk) + votes(nk);
    uint64_t fixed_num = (uint64_t)w[0] * r2 + (uint64_t)w[2] * u2 + (uint64_t)w[3] * n2;
    best->ok = 0;
    for (int py = 0; py <= c->S; py++) {
        int r = c->S - py, bb = mini(c->B, r);
        BestE e;
        uint64_t sk = starter_key(C, c->v, py), ek = expl_key(C, c, r, bb, &e);
        if (e.h + e.i + e.j != r) return CL_E_INTERNAL;   /* the best key always assigns every slot */
        int passed = fixed_pass + (votes(sk) >= 2) + (votes(ek) >= 4);
        if (gate && passed < 4) continue;
        uint32_t s2 = C->S[c->v * DIM(CL_K_SLOT) + py], e2 = twice(C, 4, ek);
        Split x = {fixed_num + (uint64_t)w[1] * s2 + (uint64_t)w[4] * e2, {rk, sk, uk, nk, ek}, {r2, s2, u2, n2, e2},
                   passed, fixed_votes + votes(sk) + votes(ek), py, e.h, e.i, e.j, 1};
        int better = !best->ok;
        if (!better) {
            if (x.num != best->num) better = x.num > best->num;
            else if (x.passed != best->passed) better = x.passed > best->passed;
            else if (x.votes != best->votes) better = x.votes > best->votes;
            else for (int q = 0; q < CL_NC; q++) if (x.k[q] != best->k[q]) { better = x.k[q] > best->k[q]; break; }
        }
        if (better) *best = x;
    }
    return CL_OK;
}
static void sift_down(uint64_t *h, int n, int i) {   /* max-heap */
    uint64_t v = h[i];
    for (;;) {
        int c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && h[c + 1] > h[c]) c++;
        if (h[c] <= v) break;
        h[i] = h[c];
        i = c;
    }
    h[i] = v;
}
static int split_cmp(const Split *a, const Split *b) {
    if (a->num != b->num) return a->num > b->num ? 1 : -1;
    if (a->passed != b->passed) return a->passed > b->passed ? 1 : -1;
    if (a->votes != b->votes) return a->votes > b->votes ? 1 : -1;
    for (int q = 0; q < CL_NC; q++) if (a->k[q] != b->k[q]) return a->k[q] > b->k[q] ? 1 : -1;
    return 0;
}

/* Upper bounds from partial knowledge (bits of generated grids). Unknown counts take field value 255
 * and an assumed vote; temple slots are granted in full to both Starter and Exploration. */
static void bounds(const CLContext *C, const Counts *c, unsigned kn, int two4, uint64_t ubk[CL_NC], uint32_t ub2[CL_NC], int ubv[CL_NC]) {
    const int32_t *t = C->t;
    int gm = ge(c->m, t[T_MAN]);
    if (kn & BIT(G_MON)) { ubk[0] = rare_key(C, c); ub2[0] = C->R[RIX(c->m, c->o, c->mon)]; }
    else if (kn & BIT(G_OUT)) { ubk[0] = key7(gm + ge(c->o, t[T_OUT]) + 1, c->m, c->o, 255, 0, 0, 0); ub2[0] = C->R2[c->m * DIM(CL_K_OUTPOST) + c->o]; }
    else { ubk[0] = key7(gm + 2, c->m, 255, 255, 0, 0, 0); ub2[0] = C->R1[c->m]; }
    if (kn & BIT(G_SLOT)) { ubk[1] = starter_key(C, c->v, c->S); ub2[1] = C->S[c->v * DIM(CL_K_SLOT) + c->S]; }
    else { ubk[1] = key7(ge(c->v, t[T_VIL]) + 1, c->v, 255, 0, 0, 0, 0); ub2[1] = C->S1[c->v]; }
    ubk[2] = under_key(C, c); ub2[2] = C->U[c->c];
    ubk[3] = nether_key(C, c); ub2[3] = C->NT[c->b * DIM(CL_K_FORTRESS) + c->f];
    int gp = ge(c->p, t[T_PORT]), wk = (kn & BIT(G_WRECK)) != 0;
    if (!(kn & BIT(G_SLOT))) {
        if (!wk) { ubk[4] = key7(gp + 5, c->p, 255, 255, 255, 255, 255); ub2[4] = C->E1[c->p]; }
        else { ubk[4] = key7(gp + ge(c->w, t[T_WRECK]) + 4, c->p, c->w, 255, 255, 255, 255); ub2[4] = C->E2[c->p * DIM(CL_K_SHIPWRECK) + c->w]; }
    } else {
        BestE e;
        if (wk && (kn & BIT(G_RUIN))) ubk[4] = expl_key(C, c, c->S, mini(c->B, c->S), &e);
        else {
            e = C->be[c->S][mini(c->B, c->S)];
            ubk[4] = wk ? key7(gp + ge(c->w, t[T_WRECK]) + 1 + e.v, c->p, c->w, e.h, e.i, 255, 255)
                        : key7(gp + 2 + e.v, c->p, 255, 255, 255, 255, 255);
        }
        ub2[4] = two4 ? twice(C, 4, ubk[4]) : 0;   /* only the overall bound reads the percentile */
    }
    for (int q = 0; q < CL_NC; q++) ubv[q] = votes(ubk[q]);
}
static uint64_t ub_num(const CLContext *C, const uint32_t ub2[CL_NC]) {
    uint64_t s = 0;
    for (int q = 0; q < CL_NC; q++) s += (uint64_t)C->w[q] * ub2[q];
    return s;
}

static uint64_t distance(const Scratch *s, int board, int g) {
    static const int kinds[CL_NB][7] = {
        {-1},   /* overall and control count every kind, handled below */
        {CL_K_MANSION, CL_K_OUTPOST, CL_K_MONUMENT, -1}, {CL_K_VILLAGE, CL_K_SLOT, -1}, {CL_K_CITY, -1},
        {CL_K_BASTION, CL_K_FORTRESS, -1}, {CL_K_PORTAL, CL_K_SHIPWRECK, CL_K_RUIN, CL_K_SLOT, -1}};
    int X = center_x(g), Z = center_z(g);
    uint64_t d = 0;
    for (int q = 0; q < NPL - 1; q++) {
        int k;
        if (board == B_ALL || board == B_CONTROL) k = q;
        else { k = kinds[board][q]; if (k < 0) break; }
        for (int e = 0; e < s->n[k]; e++) {
            int x = s->x[k][e], z = s->z[k][e];
            if (!inside(k, x, z, X, Z)) continue;
            int64_t dx, dz;
            if (is_nether(k)) { dx = 8 * (int64_t)x - X; dz = 8 * (int64_t)z - Z; d += (uint64_t)(dx * dx + dz * dz); }
            else { dx = (int64_t)x - X; dz = (int64_t)z - Z; d += 16u * (uint64_t)(dx * dx + dz * dz); }
        }
    }
    return d;
}

/* Choose among tied centers: minimum distance, then lowest grid index (= signed X, then Z). */
static int pick(Scratch *s, int board, int nties, uint64_t *dist) {
    int best = -1;
    uint64_t bd = 0;
    for (int q = 0; q < nties; q++) {
        uint64_t d = distance(s, board, s->ties[q]);
        s->dist++;
        if (best < 0 || d < bd || (d == bd && s->ties[q] < best)) { best = s->ties[q]; bd = d; }
    }
    *dist = bd;
    return best;
}

static void emit_split(CLProposal *o, const CLInput *in, int board, int grid, const Split *x, uint64_t dist) {
    memset(o, 0, sizeof *o);
    o->index = in->index; o->low32 = in->low32; o->board = board; o->grid = grid; o->numerator = x->num;
    memcpy(o->keys, x->k, sizeof o->keys);
    for (int q = 0; q < CL_NC; q++) o->twice[q] = (int32_t)x->two[q];
    o->passed = x->passed; o->votes = x->votes; o->eligible = x->passed >= 4; o->distance = dist;
    o->alloc[0] = x->py; o->alloc[1] = x->h; o->alloc[2] = x->i; o->alloc[3] = x->j;
}

/* Overall or control board. order: visit candidates by descending bound (local/adaptive) or all. */
static int board_overall(const CLContext *C, Scratch *s, const CLInput *in, int board, int pruned, int has_cut,
                         uint64_t cut, CLProposal *out, int *nout) {
    int gate = board == B_ALL, ncand = 0, nties = 0;
    Counts c;
    Split best = {0}, x;
    /* Pruned: visit live centers by descending bound, then ascending grid index (one packed key per
     * center, all distinct), popped from a max-heap so only the visited prefix is ordered. The bound
     * is the one liveness computed under the same knowledge. */
    for (int g = 0; g < NCEN; g++) {
        if (pruned && !s->live[B_ALL][g]) continue;
        if (pruned) s->ub[ncand] = s->ubo[g] << 12 | (uint64_t)(4095 - g);
        s->order[ncand++] = g;
    }
    if (pruned) for (int q = ncand / 2 - 1; q >= 0; q--) sift_down(s->ub, ncand, q);
    for (int q = 0, left = ncand; q < ncand; q++) {
        int g = s->order[q];
        if (pruned) {
            uint64_t top = s->ub[0];
            if (best.ok && (top >> 12) < best.num) break;
            g = 4095 - (int)(top & 4095);
            s->ub[0] = s->ub[--left];
            sift_down(s->ub, left, 0);
        }
        counts_at(s, g, &c);
        int e = best_split(C, &c, gate, &x);
        if (e) return e;
        s->exact++;
        if (!x.ok) continue;
        int cmp = best.ok ? split_cmp(&x, &best) : 1;
        if (cmp > 0) { best = x; nties = 0; }
        if (cmp >= 0) s->ties[nties++] = g;
    }
    if (!best.ok || (has_cut && best.num < cut)) return CL_OK;
    uint64_t d;
    int g = pick(s, board, nties, &d);
    emit_split(out + (*nout)++, in, board, g, &best, d);
    return CL_OK;
}

static uint64_t specialist_key(const CLContext *C, const Counts *c, int board, int *alloc) {
    BestE e;
    alloc[0] = alloc[1] = alloc[2] = alloc[3] = 0;
    switch (board) {
    case B_RARE: return rare_key(C, c);
    case B_STAR: alloc[0] = c->S; return starter_key(C, c->v, c->S);
    case B_UNDER: return under_key(C, c);
    case B_NETH: return nether_key(C, c);
    default: { uint64_t k = expl_key(C, c, c->S, mini(c->B, c->S), &e); alloc[1] = e.h; alloc[2] = e.i; alloc[3] = e.j; return k; }
    }
}

static int board_specialist(const CLContext *C, Scratch *s, const CLInput *in, int board, int pruned, int has_cut,
                            uint64_t cut, CLProposal *out, int *nout) {
    uint64_t best = 0;
    int nties = 0, found = 0, alloc[4], balloc[4] = {0};
    Counts c;
    for (int g = 0; g < NCEN; g++) {
        if (pruned && !s->live[board][g]) continue;
        counts_at(s, g, &c);
        uint64_t k = specialist_key(C, &c, board, alloc);
        s->exact++;
        if (alloc[0] + alloc[1] + alloc[2] + alloc[3] != (board == B_STAR || board == B_EXPL ? c.S : 0)) return CL_E_INTERNAL;
        if (votes(k) < MAJ[board - 1]) continue;
        if (!found || k > best) { best = k; nties = 0; found = 1; memcpy(balloc, alloc, sizeof alloc); }
        if (k == best) s->ties[nties++] = g;
    }
    if (!found || (has_cut && best < cut)) return CL_OK;
    uint64_t d;
    int g = pick(s, board, nties, &d);
    CLProposal *o = out + (*nout)++;
    memset(o, 0, sizeof *o);
    o->index = in->index; o->low32 = in->low32; o->board = board; o->grid = g; o->keys[board - 1] = best;
    o->twice[board - 1] = (int32_t)twice(C, board - 1, best);
    o->votes = votes(best); o->passed = 1; o->eligible = 1; o->distance = d;
    memcpy(o->alloc, balloc, sizeof balloc);
    return CL_OK;
}

/* Mark live centers per board under current knowledge; returns bitmask of boards still alive.
 * Every bound is a valid upper bound, so a center found dead stays dead: later passes revisit only
 * centers still live, and only for boards whose bounds depend on families generated after 1A
 * (Underground and Nether depend on 1A alone and keep their first-pass marks). */
/* Smallest count whose key reaches the cut (keys strictly increase with the count); max + 1 if none. */
static int threshold(const CLContext *C, int kind, int has, uint64_t cut, uint64_t (*key)(const CLContext *, int)) {
    if (!has) return 0;
    for (int n = 0; n <= C->maxc[kind]; n++) if (key(C, n) >= cut) return n;
    return C->maxc[kind] + 1;
}
static uint64_t k1_rare(const CLContext *C, int m) { return key7(ge(m, C->t[T_MAN]) + 2, m, 255, 255, 0, 0, 0); }
static uint64_t k1_star(const CLContext *C, int v) { return key7(ge(v, C->t[T_VIL]) + 1, v, 255, 0, 0, 0, 0); }
static uint64_t k1_under(const CLContext *C, int c) { return key7(ge(c, C->t[T_CITY]), c, 0, 0, 0, 0, 0); }
static uint64_t k1_expl(const CLContext *C, int p) { return key7(ge(p, C->t[T_PORT]) + 5, p, 255, 255, 255, 255, 255); }

/* The first liveness pass knows exactly the 1A families (EARLY). There bounds() reduces to: Rare,
 * Starter, Underground and Exploration keys strictly increasing in one count (Mansions, Villages,
 * Cities, Portals) with their majorities folded into a count threshold, Nether a (Bastion, Fortress)
 * table, and the overall bound a sum of five weighted percentile tables. Same marks and bounds. */
static unsigned liveness_first(const CLContext *C, Scratch *s, const int has_cut[CL_NB], const uint64_t cut[CL_NB]) {
    const int32_t *t = C->t;
    int df = DIM(CL_K_FORTRESS), db = DIM(CL_K_BASTION);
    int same = s->thr_ok;
    for (int b = 0; b < CL_NB && same; b++) same = s->thr_has[b] == has_cut[b] && (!has_cut[b] || s->thr_cut[b] == cut[b]);
    if (!same) {
        s->thr_m = threshold(C, CL_K_MANSION, has_cut[B_RARE], cut[B_RARE], k1_rare);         /* votes >= 2 always */
        s->thr_v = threshold(C, CL_K_VILLAGE, has_cut[B_STAR], cut[B_STAR], k1_star);
        if (s->thr_v < t[T_VIL]) s->thr_v = t[T_VIL];                                          /* votes >= 2 */
        s->thr_c = threshold(C, CL_K_CITY, has_cut[B_UNDER], cut[B_UNDER], k1_under);
        if (s->thr_c < t[T_CITY]) s->thr_c = t[T_CITY];                                        /* votes >= 1 */
        s->thr_p = threshold(C, CL_K_PORTAL, has_cut[B_EXPL], cut[B_EXPL], k1_expl);          /* votes >= 4 always */
        for (int b = 0; b < db; b++)
            for (int f = 0; f < df; f++) {
                uint64_t k = key7(ge(b, t[T_BAS]) + ge(f, t[T_FORT]), b, f, 0, 0, 0, 0);
                s->thr_bf[b * df + f] = votes(k) >= MAJ[3] && (!has_cut[B_NETH] || k >= cut[B_NETH]);
            }
        for (int b = 0; b < CL_NB; b++) { s->thr_has[b] = has_cut[b]; s->thr_cut[b] = cut[b]; }
        s->thr_ok = 1;
    }
    const int32_t *pm = s->pl[CL_K_MANSION], *pv = s->pl[CL_K_VILLAGE], *pc = s->pl[CL_K_CITY], *pb = s->pl[CL_K_BASTION],
                  *pf = s->pl[CL_K_FORTRESS], *pp = s->pl[CL_K_PORTAL];
    const uint64_t *w0 = C->W1[0], *w1 = C->W1[1], *w2 = C->W1[2], *w3 = C->W1[3], *w4 = C->W1[4];
    int tv = t[T_VIL], tc = t[T_CITY], tb = t[T_BAS], tf = t[T_FORT], h0 = has_cut[B_ALL];
    uint64_t c0 = cut[B_ALL];
    unsigned any[CL_NB] = {0};
    for (int g = 0; g < NCEN; g++) {
        int ix = (g / N) * P + g % N, m = pm[ix], v = pv[ix], c = pc[ix], b = pb[ix], f = pf[ix], p = pp[ix];
        int bf = b * df + f;
        uint8_t l0 = 0;
        if ((v >= tv) + (c >= tc) + (b >= tb && f >= tf) >= 2) {   /* overall 4/5: Rare and Exploration pass */
            uint64_t ub = w0[m] + w1[v] + w2[c] + w3[bf] + w4[p];
            s->ubo[g] = ub;
            l0 = !h0 || ub >= c0;
        }
        uint8_t l1 = m >= s->thr_m, l2 = v >= s->thr_v, l3 = c >= s->thr_c, l4 = s->thr_bf[bf], l5 = p >= s->thr_p;
        s->live[0][g] = l0; s->live[1][g] = l1; s->live[2][g] = l2; s->live[3][g] = l3; s->live[4][g] = l4; s->live[5][g] = l5;
        any[0] |= l0; any[1] |= l1; any[2] |= l2; any[3] |= l3; any[4] |= l4; any[5] |= l5;
    }
    unsigned alive = 0;
    for (int b = 0; b < CL_NB; b++) if (any[b]) alive |= 1u << b;
    s->alive = alive;
    return alive;
}

static unsigned liveness(const CLContext *C, Scratch *s, unsigned want, const int has_cut[CL_NB], const uint64_t cut[CL_NB],
                         int first) {
    if (first && want == (1u << CL_NB) - 1 && s->have == EARLY) return liveness_first(C, s, has_cut, cut);
    unsigned later = 0;
    for (int b = 0; b < CL_NB; b++) if (NEED[b]) later |= 1u << b;
    unsigned redo = first ? want : want & later, alive = first ? 0 : s->alive & want & ~redo;
    Counts c;
    uint64_t k[CL_NC]; uint32_t two[CL_NC]; int v[CL_NC];
    for (int g = 0; g < NCEN; g++) {
        unsigned m = 0;
        for (int b = 0; b < CL_NB; b++) if ((redo & (1u << b)) && (first || s->live[b][g])) m |= 1u << b;
        if (!m) continue;
        counts_at(s, g, &c);
        bounds(C, &c, s->have, (int)(m & 1u), k, two, v);
        if (m & 1u) {
            int pass = (v[0] >= 2) + (v[1] >= 2) + (v[2] >= 1) + (v[3] >= 2) + (v[4] >= 4);
            s->ubo[g] = ub_num(C, two);
            s->live[0][g] = pass >= 4 && (!has_cut[0] || s->ubo[g] >= cut[0]);
            if (s->live[0][g]) alive |= 1u;
        }
        for (int b = 1; b < CL_NB; b++) {
            if (!(m & (1u << b))) continue;
            s->live[b][g] = v[b - 1] >= MAJ[b - 1] && (!has_cut[b] || k[b - 1] >= cut[b]);
            if (s->live[b][g]) alive |= 1u << b;
        }
    }
    s->alive = alive;
    return alive;
}

static void reset(Scratch *s, const int32_t *fixture, size_t nfixture) {
    memset(s->n, 0, sizeof s->n);
    for (int k = 0; k < NPL; k++) if (s->dirty & (1u << k)) memset(s->pl[k], 0, sizeof s->pl[k]);   /* all planes zero */
    s->dirty = 0;
    s->have = 0; s->regions = s->exact = s->dist = 0;
    s->fixture = fixture; s->nfixture = nfixture;
}

static int evaluate(const CLContext *C, Scratch *s, const CLInput *in, int mode, int flags, const CLSnapshot *snap,
                    CLProposal *out, CLStatus *st) {
    uint32_t low = in->low32;
    int e = CL_OK, nout = 0;
    if (!s->fixture) { uint32_t o[2]; mt_first(low, 2, o); s->pop_a = o[0] >> 1; s->pop_b = o[1] >> 1; }
    int pruned = mode == CL_MODE_LOCAL || mode == CL_MODE_ADAPTIVE;
    unsigned all = (1u << NG) - 1;
    if (mode == CL_MODE_REDUCED) all = BIT(G_NET) | BIT(G_MAN) | BIT(G_OUT) | BIT(G_MON);
    e = gen_all(C, s, low, pruned ? EARLY : all, flags);
    if (e) return e;
    Counts c;
    if (mode == CL_MODE_CALIBRATE || mode == CL_MODE_BEST_GRID) {
        uint64_t k[CL_NC] = {0};
        int a[4];
        for (int g = mode == CL_MODE_CALIBRATE ? in->grid : 0; g < (mode == CL_MODE_CALIBRATE ? in->grid + 1 : NCEN); g++) {
            counts_at(s, g, &c);
            for (int b = 1; b < CL_NB; b++) { uint64_t x = specialist_key(C, &c, b, a); if (x > k[b - 1]) k[b - 1] = x; }
        }
        memset(out, 0, sizeof *out);
        out->index = in->index; out->low32 = low; out->board = -1; out->grid = mode == CL_MODE_CALIBRATE ? in->grid : -1;
        memcpy(out->keys, k, sizeof k);
        nout = 1;
    } else if (mode == CL_MODE_REDUCED) {
        uint64_t best = 0;
        for (int g = 0; g < NCEN; g++) {
            counts_at(s, g, &c);
            uint64_t x = (uint64_t)(c.b >= 2 && c.f >= 1) << 24 | (uint64_t)c.m << 16 | (uint64_t)c.o << 8 | (uint64_t)c.mon;
            if (x > best) best = x;
        }
        memset(out, 0, sizeof *out);
        out->index = in->index; out->low32 = low; out->board = -1; out->grid = -1; out->keys[0] = best;
        nout = 1;
    } else if (mode == CL_MODE_CONTROL) {
        e = board_overall(C, s, in, B_CONTROL, 0, 0, 0, out, &nout);
    } else {
        int has_cut[CL_NB] = {0};
        uint64_t cut[CL_NB] = {0};
        if (mode == CL_MODE_ADAPTIVE && snap)
            for (int b = 0; b < CL_NB; b++) { has_cut[b] = snap->full[b] != 0; cut[b] = snap->cut[b]; }
        unsigned alive = (1u << CL_NB) - 1;
        if (pruned) {
            for (int first = 1;; first = 0) {
                alive = liveness(C, s, alive, has_cut, cut, first);
                unsigned need = 0;
                for (int b = 0; b < CL_NB; b++) if (alive & (1u << b)) need |= NEED[b];
                need &= ~s->have;
                if (!need) break;
                static const int normal[5] = {G_OUT, G_MON, G_SLOT, G_WRECK, G_RUIN}, first[5] = {G_WRECK, G_SLOT, G_RUIN, G_OUT, G_MON};
                const int *ord = (flags & CL_F_EXPL_FIRST) && (alive & ((1u << B_ALL) | (1u << B_RARE) | (1u << B_STAR))) == 0 ? first : normal;
                int g = -1;
                for (int q = 0; q < 5; q++) if (need & BIT(ord[q])) { g = ord[q]; break; }
                const uint8_t *mask = NULL;
                if (flags & CL_F_REGION_SKIP) {   /* union of live centers over boards needing this grid */
                    memset(s->mask, 0, NCEN);
                    for (int b = 0; b < CL_NB; b++)
                        if ((alive & (1u << b)) && (NEED[b] & BIT(g))) for (int q = 0; q < NCEN; q++) s->mask[q] |= s->live[b][q];
                    mask = s->mask;
                }
                e = gen(C, s, low, g, flags, mask);
                if (e) return e;
            }
        }
        for (int b = 0; b < CL_NB && !e; b++) {
            if (!(alive & (1u << b))) continue;
            if (b == B_ALL) e = board_overall(C, s, in, B_ALL, pruned, has_cut[0], cut[0], out, &nout);
            else e = board_specialist(C, s, in, b, pruned, has_cut[b], cut[b], out, &nout);
        }
    }
    st->nproposals = nout;
    st->families = s->have;
    st->regions = s->regions;
    st->exact_centers = s->exact;
    st->distance_centers = s->dist;
    return e;
}

/* ---------------------------------------------------------------- batch */
typedef struct {
    const CLContext *C; const CLInput *in; size_t n; int mode, flags; const CLSnapshot *snap;
    CLProposal *out; CLStatus *st; atomic_size_t next; atomic_int failed;
} Job;

static void *worker(void *arg) {
    Job *J = arg;
    Scratch *s = calloc(1, sizeof *s);   /* zero planes (dirty = 0), no thresholds */
    if (!s) { atomic_store(&J->failed, CL_E_ALLOC); return NULL; }
    for (;;) {
        size_t i = atomic_fetch_add(&J->next, 1);
        if (i >= J->n) break;
        reset(s, NULL, 0);
        memset(&J->st[i], 0, sizeof J->st[i]);
        J->st[i].error = evaluate(J->C, s, &J->in[i], J->mode, J->flags, J->snap, J->out + CL_PER_INPUT * i, &J->st[i]);
    }
    free(s);
    return NULL;
}

static int check_flags(int mode, int flags) {
    if (flags & ~(CL_F_AVX2 | CL_F_REGION_SKIP | CL_F_EXPL_FIRST)) return CL_E_ARG;
    if ((flags & CL_F_AVX2) && !cl_avx2_usable()) return CL_E_CPU;
    if ((flags & (CL_F_REGION_SKIP | CL_F_EXPL_FIRST)) && mode != CL_MODE_LOCAL && mode != CL_MODE_ADAPTIVE) return CL_E_ARG;
    return CL_OK;
}

int cl_batch(const CLContext *C, const CLInput *in, size_t n, int32_t mode, int32_t flags, const CLSnapshot *snap,
             int32_t threads, CLProposal *out, size_t capacity, CLStatus *status) {
    if (!C || !in || !out || !status || n == 0 || n > 65536 || mode < 0 || mode > CL_MODE_REDUCED) return CL_E_ARG;
    if (threads < 1 || threads > CL_MAX_THREADS) return CL_E_ARG;
    if (capacity / CL_PER_INPUT < n) return CL_E_CAPACITY;
    int e = check_flags(mode, flags);
    if (e) return e;
    if (mode == CL_MODE_CALIBRATE)
        for (size_t i = 0; i < n; i++) if (in[i].grid < 0 || in[i].grid >= NCEN) return CL_E_ARG;
    Job J = {C, in, n, mode, flags, snap, out, status, 0, 0};
    atomic_init(&J.next, 0);
    atomic_init(&J.failed, 0);
    int nt = (size_t)threads > n ? (int)n : threads;
    pthread_t th[CL_MAX_THREADS];
    int started = 0;
    if (nt == 1) worker(&J);
    else {
        for (; started < nt; started++) if (pthread_create(&th[started], NULL, worker, &J)) break;
        for (int t = 0; t < started; t++) pthread_join(th[t], NULL);
        if (started == 0) return CL_E_THREAD;
        /* Fewer threads than requested still completed every input; report it as an error anyway. */
        if (started < nt) return CL_E_THREAD;
    }
    if (atomic_load(&J.failed)) return atomic_load(&J.failed);
    for (size_t i = 0; i < n; i++) if (status[i].error) return status[i].error;
    return CL_OK;
}

int cl_positions(const CLContext *C, uint32_t low32, uint32_t upper, int32_t reference, int32_t flags, int32_t *out,
                 size_t capacity, size_t *length) {
    if (!C || !out || !length) return CL_E_ARG;
    if (reference) return reference_points(C, (uint64_t)upper << 32 | low32, out, capacity, length);
    if (flags & ~CL_F_AVX2) return CL_E_ARG;
    if ((flags & CL_F_AVX2) && !cl_avx2_usable()) return CL_E_CPU;
    Scratch *s = calloc(1, sizeof *s);   /* zero planes (dirty = 0), no thresholds */
    if (!s) return CL_E_ALLOC;
    reset(s, NULL, 0);
    uint32_t o[2];
    mt_first(low32, 2, o);
    s->pop_a = o[0] >> 1; s->pop_b = o[1] >> 1;
    int e = CL_OK;
    for (int g = 0; g < NG && !e; g++) e = gen(C, s, low32, g, flags, NULL);
    size_t n = 0;
    for (int k = 0; k < CL_NKINDS && !e; k++)
        for (int q = 0; q < s->n[k]; q++) {
            if (n + 1 > capacity) { e = CL_E_CAPACITY; break; }
            int32_t *x = out + CL_POINT_INTS * n++;
            x[0] = k; x[1] = s->x[k][q]; x[2] = s->z[k][q]; x[3] = k == CL_K_SLOT ? s->base[q] : 0;
        }
    free(s);
    *length = n;
    return e;
}

int cl_eval_points(const CLContext *C, uint64_t index, uint32_t low32, const int32_t *points, size_t npoints, int32_t mode,
                   const CLSnapshot *snap, CLProposal *out, size_t capacity, CLStatus *status) {
    if (!C || (!points && npoints) || !out || !status || mode < 0 || mode > CL_MODE_REDUCED || mode == CL_MODE_CALIBRATE) return CL_E_ARG;
    if (capacity < CL_PER_INPUT) return CL_E_CAPACITY;
    int count[CL_NKINDS] = {0};
    for (size_t q = 0; q < npoints; q++) {
        const int32_t *e = points + CL_POINT_INTS * q;
        if (e[0] < 0 || e[0] >= CL_NKINDS || e[3] < 0 || e[3] > 1 || (e[3] && e[0] != CL_K_SLOT)) return CL_E_ARG;
        if (e[1] < -100000 || e[1] > 100000 || e[2] < -100000 || e[2] > 100000) return CL_E_ARG;
        if (++count[e[0]] > C->maxc[e[0]]) return CL_E_COUNT;
    }
    Scratch *s = calloc(1, sizeof *s);   /* zero planes (dirty = 0), no thresholds */
    if (!s) return CL_E_ALLOC;
    reset(s, points, npoints);
    memset(status, 0, sizeof *status);
    CLInput in = {index, low32, 0};
    int e = evaluate(C, s, &in, mode, 0, snap, out, status);
    status->error = e;
    free(s);
    return e;
}
