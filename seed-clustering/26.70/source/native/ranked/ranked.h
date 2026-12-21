/* Standalone ranked-family native ABI.
 * Two-pass family ranking kernel, binary64 / prototype binary32 tables,
 * fused multi-variant reference scoring, compact 16-byte summaries, and raw diagnostics. */
#ifndef RANKED_H_
#define RANKED_H_

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

enum {
    RANK_ABI_VERSION = 1,
    RANK_GRID_N = 31,
    RANK_GRID_SIZE = 961,
    RANK_GRID_STEP = 64,
    RANK_NP = 10,
    RANK_MAX_COUNT = 200,
    RANK_MAX_POOL = 64,
    RANK_PROTO_MAX = 63,
    RANK_MAX_THREADS = 128,
    RANK_MAX_BATCH = 65536,
    RANK_SIM_REPS = 48,
    RANK_RAW_CAP = 256,
    RANK_NK_RAW = 13
};

enum {
    RANK_VAR_BASE = 0,
    RANK_VAR_A = 1,
    RANK_VAR_B = 2,
    RANK_VAR_C = 3,
    RANK_VAR_PROTOTYPE = 4,
    RANK_NUM_VARIANTS = 5
};

enum {
    RANK_K_MAN = 0,
    RANK_K_OUT = 1,
    RANK_K_VIL = 2,
    RANK_K_MON = 3,
    RANK_K_CITY = 4,
    RANK_K_POOL = 5,
    RANK_K_SHIP = 6,
    RANK_K_PORT = 7,
    RANK_K_FORT = 8,
    RANK_K_BAST = 9,
    RANK_K_BRAW = 10,
    RANK_K_TREAS = 11,
    RANK_K_SHST = 12
};

enum {
    RANK_OK = 0,
    RANK_E_ARG = -1,
    RANK_E_ABI = -2,
    RANK_E_CAPACITY = -3,
    RANK_E_OVERFLOW = -4,
    RANK_E_ALLOC = -5,
    RANK_E_THREAD = -6,
    RANK_E_VENDOR = -7,
    RANK_E_INTERNAL = -8
};

enum {
    RANK_F_AVX2_COMPILED = 1,
    RANK_F_AVX2_USABLE = 2
};

enum {
    RANK_CF_ZERO_MASS = 1 << 0,
    RANK_CF_MISSING_SH = 1 << 1,
    RANK_CF_MISSING_NETHER_BONUS = 1 << 2,
    RANK_CF_CLIPPED_COUNTS = 1 << 3,
    RANK_CF_CLIPPED_SH = 1 << 4,
    RANK_CF_CLIPPED_NETHER_BONUS = 1 << 5,
    RANK_CF_PROTOTYPE = 1 << 6,
    RANK_CF_DETAILED = 1 << 7
};

typedef struct {
    int32_t key;
    int32_t best_center;
    int32_t feasible_centers;
    int32_t best_counts[RANK_NP];
    int32_t best_basement;
    int32_t best_static;
    double peak;
    double log_score;
    double effective_centers;
    double weighted_counts[RANK_NP];
    double weighted_basement;
    double weighted_lsh;
    double weighted_nether_bonus;
    double best_lsh;
    double best_nether_bonus;
    uint8_t compact[16];
} RankDiagnostics;

typedef struct {
    uint32_t low32;
    int32_t origin;
    int32_t prototype;
    uint32_t pop_a;
    uint32_t pop_b;
    float sh_angle;
    int32_t sh_dist;
    int32_t count[RANK_NK_RAW];
    int32_t x[RANK_NK_RAW][RANK_RAW_CAP];
    int32_t z[RANK_NK_RAW][RANK_RAW_CAP];
    uint8_t pool_basement[RANK_RAW_CAP];
    uint32_t pool_bseeds[RANK_RAW_CAP];
    uint32_t pool_bdraws[RANK_RAW_CAP][2];
    uint8_t pal[21][21];
    uint8_t gate_4x4[4][4];
    int32_t sim_n[RANK_SIM_REPS];
    int32_t sim_xz[RANK_SIM_REPS][6];
    int16_t center_counts[RANK_GRID_SIZE][RANK_NP];
    int16_t center_braw[RANK_GRID_SIZE];
    int16_t center_basement[RANK_GRID_SIZE];
    int16_t center_sh_static[RANK_GRID_SIZE];
    int16_t center_nether_ex[RANK_GRID_SIZE];
    uint8_t center_pal_ok[RANK_GRID_SIZE];
    double center_lsh[RANK_GRID_SIZE];
} RankRawFamily;

int rank_abi_version(void);
int rank_features(void);
const char *rank_build_info(void);

/* Dump precomputed tables for independent parity verification.
 * group_out: (10, 201) doubles when non-NULL (for variants base/A/B/C; unweighted by B/C).
 * pool_out: (65, 65) doubles when non-NULL (for variants base/A/B/C).
 * proto_out: (10, 64) floats when non-NULL (for variant prototype).
 */
int rank_tables_dump(int32_t variant, double *group_out, double *pool_out, float *proto_out);

/* Score a batch of low32 family IDs for one variant and pass mode.
 * diag_out may be NULL when want_diag == 0.
 */
int rank_batch(const uint32_t *low32, size_t n, int32_t detailed, int32_t threads, int32_t origin,
               int32_t variant, int32_t want_diag, int32_t disable_pruning, int32_t *keys_out,
               RankDiagnostics *diag_out);

/* Fused multi-variant pass (detailed=1, unfiltered over candidates).
 * keys_out layout: [variant_idx * n + family_idx] (shape (nvariants, n)).
 * diag_out layout (if want_diag != 0): [variant_idx * n + family_idx].
 */
int rank_batch_multi(const uint32_t *low32, size_t n, const int32_t *variants, size_t nvariants,
                     int32_t threads, int32_t origin, int32_t want_diag, int32_t disable_pruning,
                     int32_t *keys_out, RankDiagnostics *diag_out);

/* Extract all raw per-family positions, RNG inputs, palette, simulations, and per-center arrays. */
int rank_extract_raw(uint32_t low32, int32_t origin, int32_t prototype, double theta, RankRawFamily *out);

/* Score a synthetic fixture directly from per-center arrays (for unit tests of ties, overflow, bounds).
 * counts_10: (n_centers, 10) int32
 * basement: (n_centers,) int32
 * sh_static: (n_centers,) int32
 * nether_ex: (n_centers,) int32 (used when detailed != 0 and lsh_override == NULL or always)
 * pal_ok: (n_centers,) uint8 (0 or 1; used when detailed != 0)
 * lsh_override: optional (n_centers,) double; when NULL and detailed == 0 uses static bonus,
 *               when NULL and detailed != 0 uses static stronghold floor+points (0/30/50).
 */
int rank_score_from_counts(const int32_t *counts_10, const int32_t *basement, const int32_t *sh_static,
                           const int32_t *nether_ex, const uint8_t *pal_ok, const double *lsh_override,
                           int32_t n_centers, int32_t detailed, int32_t variant, int32_t *key_out,
                           RankDiagnostics *diag_out);

#ifdef __cplusplus
}
#endif

#endif /* RANKED_H_ */
