#include "bridge.h"
#include "generator.h"
#include "finders.h"
#include "cave.h"
#include "util.h"
#include <stdlib.h>
#include <string.h>
#include <limits.h>
#include <math.h>
#ifndef SS_SOURCE_FINGERPRINT
#define SS_SOURCE_FINGERPRINT "unversioned"
#endif
const char *ss_source_fingerprint(void) { return SS_SOURCE_FINGERPRINT; }
/* Bedrock profile, fixed at compile time (native/build.py, SEED_SEARCH_BEDROCK_PROFILE).
 * 0 = BDS 1.26.52.3: unchanged MC_26_50 behavior (default).
 * 1 = BDS 1.26.70.3: the same MC_26_50 generator and structure logic, with only the
 *     Overworld biome table switched to the 26.60 tree (adds Ice Caves), Ice Caves in
 *     the biome catalog, and the measured Ice Caves veto for monuments and shipwrecks.
 *     Evidence: reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md. */
#ifndef SS_BEDROCK_2670
#define SS_BEDROCK_2670 0
#endif
/* Luxury bit for Ice Caves in bonus_biome_members; only ever set by the 26.70 policy. */
#define SS_ICE_CAVES_LUX_BIT (1u<<10)
const char *ss_bedrock_profile(void) { return SS_BEDROCK_2670 ? "bedrock-26.70" : "bedrock-26.52"; }
#ifdef _OPENMP
#include <omp.h>
#endif

/* The opaque handle owns all generator/spline buffers. Never copy it. */
struct SeedContext {
    uint64_t seed;
    Generator overworld, nether, end;
    int end_ready;
    TerrainNoise terrain;
    TerrainShaper shaper;
    int terrain_ready;
    int threads;
};

/* Pinned raw model: the expensive noise term is constant within each eight-Y
 * cell. Preserve the exact scalar expression and all Y decisions; this is not
 * interpolation or a coarse vertical scan. No state crosses columns/seeds. */
typedef struct DensityCell { int y; double noise; } DensityCell;
static double density_cell(const TerrainNoise *terrain, double offset, double factor,
                           int x, int y, int z, DensityCell *cell) {
    int m=floordiv(y,8);
    if (cell->y!=m) {
        cell->noise=sampleSurfaceNoise(&terrain->sn,floordiv(x,4),m,floordiv(z,4))/128.0;
        cell->y=m;
    }
    double g=(1.0-(double)y/128.0)+offset;
    double e=g*factor;
    e *= (e>0.0) ? 4.0 : 1.0;
    double result=e+cell->noise;
    if(result>64.0)result=64.0;
    if(result<-64.0)result=-64.0;
    int yc=m+8;
    result=clampedLerp(((double)(48-yc)-8.0)/2.0,-0.0781250,result);
    result=clampedLerp((double)yc/3.0,0.1171875,result);
    if(result>64.0)result=64.0;
    if(result<-64.0)result=-64.0;
    return result;
}

SeedContext *ss_create(uint64_t seed) {
    SeedContext *ctx = calloc(1, sizeof(*ctx));
    if (!ctx) return NULL;
    ctx->seed = seed;
    ctx->threads = 1;
    setupGenerator(&ctx->overworld, MC_26_50, 0);
    setupGenerator(&ctx->nether, MC_26_50, 0);
#if SS_BEDROCK_2670
    /* Only the climate-to-biome table changes; g->mc stays MC_26_50 so every
     * verified Bedrock-specific generator/structure branch remains active. */
    ctx->overworld.bn.mc = MC_26_60;
#endif
    applySeed(&ctx->overworld, DIM_OVERWORLD, seed);
    applySeed(&ctx->nether, DIM_NETHER, seed);
    return ctx;
}
void ss_destroy(SeedContext *ctx) { free(ctx); }
int ss_openmp_enabled(void) {
#ifdef _OPENMP
    return 1;
#else
    return 0;
#endif
}
const char *ss_openmp_library(void) {
#ifdef SS_OPENMP_LIBRARY
    return SS_OPENMP_LIBRARY;
#else
    return NULL;
#endif
}
int ss_set_threads(SeedContext *ctx,int threads) {
    if(!ctx || threads<1 || threads>36 || (threads>1 && !ss_openmp_enabled()))return -1;
    ctx->threads=threads;
    return 0;
}
int ss_model(void) { return MC_26_50; }
const char *ss_model_name(void) { return mc2str(MC_26_50); }
const char *ss_biome_name(int id) {
    /* Pinned util.c omits these existing enum entries. */
    switch (id) {
        case small_end_islands: return "small_end_islands";
        case end_midlands: return "end_midlands";
        case end_highlands: return "end_highlands";
        case end_barrens: return "end_barrens";
        case grove: return "grove";
        case snowy_slopes: return "snowy_slopes";
        case jagged_peaks: return "jagged_peaks";
        case frozen_peaks: return "frozen_peaks";
        case ice_caves: return "ice_caves";
        default: return biome2str(MC_26_50,id);
    }
}
int ss_biome_catalog(int id,int *dimension,int *generates) {
    if(!dimension || !generates || id<0 || id>255)return -1;
    *dimension=getDimension(id);
#if SS_BEDROCK_2670
    if(id==ice_caves){*dimension=DIM_OVERWORLD;*generates=1;return 1;}
#endif
    *generates=(*dimension==DIM_OVERWORLD)?isOverworld(MC_26_50,id):biomeExists(MC_26_50,id);
    return biomeExists(MC_26_50,id);
}
int ss_structure_type(const char *name) {
    if (!strcmp(name,"desert_pyramid")) return Desert_Pyramid;
    if (!strcmp(name,"jungle_temple")) return Jungle_Pyramid;
    if (!strcmp(name,"swamp_hut")) return Swamp_Hut;
    if (!strcmp(name,"igloo")) return Igloo;
    if (!strcmp(name,"ocean_ruin")) return Ocean_Ruin;
    if (!strcmp(name,"mansion")) return Mansion;
    if (!strcmp(name,"buried_treasure")) return Treasure;
    if (!strcmp(name,"trail_ruins")) return Trail_Ruins;
    if (!strcmp(name,"abandoned_camp")) return Abandoned_Camp;
    if (!strcmp(name,"ruined_portal_nether")) return Ruined_Portal_N;
    if (!strcmp(name,"end_city")) return End_City;
    if (!strcmp(name,"trial_chamber")) return Trial_Chambers;
    if (!strcmp(name,"stronghold")) return Stronghold;
    if (!strcmp(name,"mineshaft")) return Mineshaft;
    if (!strcmp(name,"ancient_city")) return Ancient_City;
    if (!strcmp(name,"village")) return Village;
    if (!strcmp(name,"ruined_portal")) return Ruined_Portal;
    if (!strcmp(name,"shipwreck")) return Shipwreck;
    if (!strcmp(name,"monument")) return Monument;
    if (!strcmp(name,"outpost")) return Outpost;
    if (!strcmp(name,"fortress")) return Fortress;
    if (!strcmp(name,"bastion")) return Bastion;
    return -1;
}
int ss_structure_rng(int type) {
    StructureConfig config;
    return getStructureConfig(type, MC_26_50, &config) ? config.rngType : -1;
}
/* Ice Caves scans read biome cells exactly as sampleBiomeNoise(bn,NULL,qx,qy,qz,NULL,0)
 * does, but only once per quart column for the expensive part: in the vendored
 * sampleBiomeNoiseCore (vendor/cubiomes-bedrock/biomenoise.c) every climate term except
 * depth is independent of y. ss_climate_column and ss_climate_cell repeat that function
 * statement for statement, with the same types and evaluation order; keep them in step
 * with it. ss_ice_caves_selfcheck compares both paths cell by cell (tests call it). */
float getSpline(const Spline *sp, const float *vals); /* biomenoise.c; not in its header */
typedef struct { int64_t np[6]; double off; } SSClimateColumn;
static void ss_climate_column(const BiomeNoise *bn,int x,int z,SSClimateColumn *col) {
    float t = 0, h = 0, c = 0, e = 0, w = 0;
    double px = x, pz = z;
    double shift_x = sampleDoublePerlin(&bn->climate[NP_SHIFT], x, 0, z);
    double shift_z = sampleDoublePerlin(&bn->climate[NP_SHIFT], z, x, 0);
    px += shift_x * 4.0;
    pz += shift_z * 4.0;
    c = sampleDoublePerlin(&bn->climate[NP_CONTINENTALNESS], px, 0, pz);
    e = sampleDoublePerlin(&bn->climate[NP_EROSION], px, 0, pz);
    w = sampleDoublePerlin(&bn->climate[NP_WEIRDNESS], px, 0, pz);
    float np_param[] = {
        c, e, -3.0F * ( fabsf( fabsf(w) - 0.6666667F ) - 0.33333334F ), w,
    };
    col->off = getSpline(bn->sp, np_param) + 0.015F;
    t = sampleDoublePerlin(&bn->climate[NP_TEMPERATURE], px, 0, pz);
    h = sampleDoublePerlin(&bn->climate[NP_HUMIDITY], px, 0, pz);
    col->np[0] = (int64_t)(10000.0F*t);
    col->np[1] = (int64_t)(10000.0F*h);
    col->np[2] = (int64_t)(10000.0F*c);
    col->np[3] = (int64_t)(10000.0F*e);
    col->np[4] = 0;
    col->np[5] = (int64_t)(10000.0F*w);
}
static int ss_climate_cell(const BiomeNoise *bn,SSClimateColumn *col,int qy) {
    double blockY = (double)(qy * 4);
    float d = 1.0 - blockY / 128.0 - 83.0/160.0 + col->off;
    col->np[4] = (int64_t)(10000.0F*d);
    return climateToBiome(bn->mc, (const uint64_t*)col->np, NULL);
}
/* The biome tables climateToBiome uses for MC_26_40..MC_26_50 (26.52) and MC_26_60 (26.70),
 * and exact copies of its NULL-hint nearest-leaf search (biomenoise.c get_np_dist and
 * get_resulting_node), so that a lookup also yields its leaf. Leaves are the nodes whose
 * top byte is 0xFF; a leaf's biome is byte 6. The 26.52 table has no Ice Caves leaf and
 * the 26.70 table has exactly one. */
#include "tables/btree264.h"
#include "tables/btree266.h"
static const BiomeTree ss_btree264 = {
    btree264_steps, &btree264_param[0][0], btree264_nodes, btree264_order,
    sizeof(btree264_nodes) / sizeof(uint64_t)
};
static const BiomeTree ss_btree266 = {
    btree266_steps, &btree266_param[0][0], btree266_nodes, btree266_order,
    sizeof(btree266_nodes) / sizeof(uint64_t)
};
static uint64_t ss_np_dist(const uint64_t np[6], const BiomeTree *bt, int idx) {
    uint64_t ds = 0, node = bt->nodes[idx];
    uint64_t a, b, d;
    uint32_t i;
    for (i = 0; i < 6; i++) {
        idx = (node >> 8*i) & 0xFF;
        a = np[i] - bt->param[2*idx + 1];
        b = bt->param[2*idx + 0] - np[i];
        d = (int64_t)a > 0 ? a : (int64_t)b > 0 ? b : 0;
        d = d * d;
        ds += d;
    }
    return ds;
}
static int ss_tree_leaf(const uint64_t np[6], const BiomeTree *bt, int idx, int alt, uint64_t ds, int depth) {
    if (bt->steps[depth] == 0)
        return idx;
    uint32_t step;
    do {
        step = bt->steps[depth];
        depth++;
    } while (idx+step >= bt->len);
    uint64_t node = bt->nodes[idx];
    uint16_t inner = node >> 48;
    int leaf = alt;
    uint32_t i, n;
    for (i = 0, n = bt->order; i < n; i++) {
        uint64_t ds_inner = ss_np_dist(np, bt, inner);
        if (ds_inner < ds) {
            int leaf2 = ss_tree_leaf(np, bt, inner, leaf, ds, depth);
            uint64_t ds_leaf2;
            if (inner == leaf2)
                ds_leaf2 = ds_inner;
            else
                ds_leaf2 = ss_np_dist(np, bt, leaf2);
            if (ds_leaf2 < ds) {
                ds = ds_leaf2;
                leaf = leaf2;
            }
        }
        inner += step;
        if (inner >= bt->len)
            break;
    }
    return leaf;
}
static int ss_leaf_biome(const BiomeTree *bt, int leaf) { return (int)((bt->nodes[leaf] >> 48) & 0xFF); }
/* The mirrored table for this Overworld model and its Ice Caves leaf (-1: none), or NULL
 * when climateToBiome would use a table not mirrored here. */
static const BiomeTree *ss_ice_tree(int mc, int *ice_leaf) {
    static _Atomic int leaf264 = -2, leaf266 = -2;
    const BiomeTree *bt = mc >= MC_26_60 ? &ss_btree266 : mc >= MC_26_40 ? &ss_btree264 : NULL;
    if (!bt) return NULL;
    _Atomic int *cache = bt == &ss_btree266 ? &leaf266 : &leaf264;
    int leaf = *cache;
    if (leaf == -2) {
        leaf = -1;
        for (uint32_t i = 0; i < bt->len; i++)
            if ((bt->nodes[i] >> 56) == 0xFF && ss_leaf_biome(bt, (int)i) == ice_caves) { leaf = (int)i; break; }
        *cache = leaf;
    }
    *ice_leaf = leaf;
    return bt;
}
/* Highest block Y (4*qy) of an Ice Caves biome cell among the 4x4x4 biome cells whose
 * quart columns intersect x±radius, z±radius, over cells y_min..y_max (block Y, floored
 * to quarts). Returns INT_MIN when none. Cells are sampled directly, as the game stores
 * biomes. With stop_at_first, returns the first Ice Caves cell found instead (a veto
 * needs only to know that one exists in the range).
 * A cell is Ice Caves only when the tree's nearest leaf is the Ice Caves leaf. A cell is
 * skipped without a lookup when the last non-Ice leaf found (the witness) is strictly
 * nearer than the Ice Caves leaf: the nearest leaf is then no farther than the witness,
 * so it is not Ice Caves, ties included. Every other cell gets the full search. */
static int ss_ice_caves_scan(Generator *g,int x,int z,int radius,int y_min,int y_max,int stop_at_first) {
    int qx0=floordiv(x-radius,4),qx1=floordiv(x+radius,4);
    int qz0=floordiv(z-radius,4),qz1=floordiv(z+radius,4);
    int qy0=floordiv(y_min,4),qy1=floordiv(y_max,4),top=INT_MIN;
    int ice_leaf=-1,witness=-1;
    const BiomeTree *bt=ss_ice_tree(g->bn.mc,&ice_leaf);
    if(bt && ice_leaf<0)return INT_MIN;
    for(int qx=qx0;qx<=qx1;qx++)
        for(int qz=qz0;qz<=qz1;qz++) {
            SSClimateColumn col;
            ss_climate_column(&g->bn,qx,qz,&col);
            for(int qy=qy1;qy>=qy0&&4*qy>top;qy--) {
                int is_ice;
                if(!bt)is_ice=ss_climate_cell(&g->bn,&col,qy)==ice_caves;
                else {
                    double blockY = (double)(qy * 4);
                    float d = 1.0 - blockY / 128.0 - 83.0/160.0 + col.off;
                    col.np[4] = (int64_t)(10000.0F*d);
                    const uint64_t *np=(const uint64_t*)col.np;
                    if(witness>=0 && ss_np_dist(np,bt,witness)<ss_np_dist(np,bt,ice_leaf))continue;
                    int leaf=ss_tree_leaf(np,bt,0,0,(uint64_t)-1,0);
                    is_ice=leaf==ice_leaf;
                    if(!is_ice)witness=leaf;
                }
                if(is_ice) {
                    if(stop_at_first)return 4*qy;
                    top=4*qy;break;
                }
            }
        }
    return top;
}
/* The original cell-by-cell scan, kept as the reference for ss_ice_caves_top_reference. */
static int ss_ice_caves_scan_reference(Generator *g,int x,int z,int radius,int y_min,int y_max) {
    int qx0=floordiv(x-radius,4),qx1=floordiv(x+radius,4);
    int qz0=floordiv(z-radius,4),qz1=floordiv(z+radius,4);
    for(int qy=floordiv(y_max,4);qy>=floordiv(y_min,4);qy--)
        for(int qx=qx0;qx<=qx1;qx++)
            for(int qz=qz0;qz<=qz1;qz++)
                if(sampleBiomeNoise(&g->bn,NULL,qx,qy,qz,NULL,0)==ice_caves)return 4*qy;
    return INT_MIN;
}
static int ss_ice_caves_top_g(Generator *g,int x,int z,int radius,int y_min,int y_max) {
    return ss_ice_caves_scan(g,x,z,radius,y_min,y_max,0);
}
/* Measured 26.70 rule: a monument or shipwreck whose biome check volume reaches Ice Caves
 * is not generated. Evidence: fixtures/bedrock-26.70/{calibration,verification,
 * shipwreck-holdout} and reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md.
 * Monument: radius 28, Ice Caves at y >= -4 classified 44/44 calibration sites (perfect
 *   band 24-32); held-out verification 10/10 disagreements and 4/4 kept near-ice sites.
 * Shipwreck: radius 20 (the radius of the game's shipwreck biome check off beaches), Ice
 *   Caves at y >= 4: no false keeps on the 141 labelled sites (38 absent in 1.26.70.3,
 *   103 present), 16 present sites conservatively dropped. The first fit (radius 12,
 *   y >= 4) kept two shipwrecks that exist in 1.26.52.3 but not in 1.26.70.3. */
#ifndef SS_ICE_MONUMENT_RADIUS
#define SS_ICE_MONUMENT_RADIUS 28
#endif
#ifndef SS_ICE_MONUMENT_MIN_Y
#define SS_ICE_MONUMENT_MIN_Y (-4)
#endif
#ifndef SS_ICE_SHIPWRECK_RADIUS
#define SS_ICE_SHIPWRECK_RADIUS 20
#endif
#ifndef SS_ICE_SHIPWRECK_MIN_Y
#define SS_ICE_SHIPWRECK_MIN_Y 4
#endif
#define SS_ICE_SCAN_TOP 63
void ss_ice_veto_parameters(int *shipwreck_radius, int *shipwreck_min_y,
                            int *monument_radius, int *monument_min_y) {
    *shipwreck_radius = SS_ICE_SHIPWRECK_RADIUS;
    *shipwreck_min_y = SS_ICE_SHIPWRECK_MIN_Y;
    *monument_radius = SS_ICE_MONUMENT_RADIUS;
    *monument_min_y = SS_ICE_MONUMENT_MIN_Y;
}
static int ss_ice_caves_veto(int type,Generator *g,int x,int z) {
#if SS_BEDROCK_2670
    if(g->dim!=DIM_OVERWORLD)return 0;
    if(type==Monument)
        return ss_ice_caves_scan(g,x,z,SS_ICE_MONUMENT_RADIUS,SS_ICE_MONUMENT_MIN_Y,SS_ICE_SCAN_TOP,1)!=INT_MIN;
    if(type==Shipwreck)
        return ss_ice_caves_scan(g,x,z,SS_ICE_SHIPWRECK_RADIUS,SS_ICE_SHIPWRECK_MIN_Y,SS_ICE_SCAN_TOP,1)!=INT_MIN;
#else
    (void)type;(void)g;(void)x;(void)z;
#endif
    return 0;
}
/* Every predictor viability decision goes through here. In the default profile this is
 * exactly isViableStructurePos. */
static int ss_viable(int type,Generator *g,int x,int z) {
    int v=isViableStructurePos(type,g,x,z,0);
    if(v && ss_ice_caves_veto(type,g,x,z))return 0;
    return v;
}
int ss_ice_caves_top(SeedContext *ctx,int x,int z,int radius,int y_min,int y_max) {
    if(!ctx||radius<0||radius>256||y_min>y_max)return INT_MIN;
    return ss_ice_caves_top_g(&ctx->overworld,x,z,radius,y_min,y_max);
}
/* Evidence hooks for tests. ss_ice_caves_selfcheck compares, on every Overworld cell of a
 * quart box, the per-column climate (all six values) and both biome lookups (climateToBiome
 * and the mirrored tree search) with sampleBiomeNoise; it returns the number of
 * mismatching cells, or -1 for a bad box. ss_ice_caves_top_reference is ss_ice_caves_top
 * computed by the original cell-by-cell scan. */
int ss_ice_caves_selfcheck(SeedContext *ctx,int qx0,int qz0,int nx,int nz,int qy0,int qy1) {
    if(!ctx||nx<1||nz<1||nx>256||nz>256||qy0>qy1||qy0<-16||qy1>80)return -1;
    const BiomeNoise *bn=&ctx->overworld.bn;
    int ice_leaf,bad=0;
    const BiomeTree *bt=ss_ice_tree(bn->mc,&ice_leaf);
    for(int i=0;i<nx;i++)
        for(int j=0;j<nz;j++) {
            SSClimateColumn col;
            ss_climate_column(bn,qx0+i,qz0+j,&col);
            for(int qy=qy0;qy<=qy1;qy++) {
                int64_t ref[6];
                int id=sampleBiomeNoise(bn,ref,qx0+i,qy,qz0+j,NULL,0);
                int fast=ss_climate_cell(bn,&col,qy);
                int mirrored=bt?ss_leaf_biome(bt,ss_tree_leaf((const uint64_t*)col.np,bt,0,0,(uint64_t)-1,0)):id;
                bad+=id!=fast||id!=mirrored||memcmp(ref,col.np,sizeof ref)!=0;
            }
        }
    return bad;
}
int ss_ice_caves_top_reference(SeedContext *ctx,int x,int z,int radius,int y_min,int y_max) {
    if(!ctx||radius<0||radius>256||y_min>y_max)return INT_MIN;
    return ss_ice_caves_scan_reference(&ctx->overworld,x,z,radius,y_min,y_max);
}
static Generator *ss_generator(SeedContext *ctx, int dimension) {
    if (!ctx) return NULL;
    if (dimension == DIM_OVERWORLD) return &ctx->overworld;
    if (dimension == DIM_NETHER) return &ctx->nether;
    if (dimension != DIM_END) return NULL;
    if (!ctx->end_ready) {
        setupGenerator(&ctx->end, MC_26_50, 0);
        applySeed(&ctx->end, DIM_END, ctx->seed);
        ctx->end_ready=1;
    }
    return &ctx->end;
}
int ss_biome(SeedContext *ctx, int dimension, int x, int y, int z) {
    Generator *g=ss_generator(ctx, dimension);
    if (!g) return none;
    if (dimension==DIM_OVERWORLD) {
        int q[3];
        getBedrockBiomeQuart(g->seed,x,y,z,q);
        /* Share the pinned Bedrock block selector with range/grid queries.
         * NULL hint preserves independent raw-node tie handling. */
        return sampleBiomeNoise(&g->bn,NULL,q[0],q[1],q[2],NULL,0);
    }
    if (dimension==DIM_END) {
        Range r={1,x,z,1,1,y,1},s=getVoronoiSrcRange(r);
        int64_t a=llabs(floordiv(s.x,4)),b=llabs(floordiv(s.x+s.sx-1,4));
        int64_t c=llabs(floordiv(s.z,4)),d=llabs(floordiv(s.z+s.sz-1,4));
        int64_t mx=a>b?a:b,mz=c>d?c:d;
        if(mx*mx+mz*mz<=4096)return the_end;
        /* The pinned End adapter uses its own planar Voronoi helper. Do not
         * substitute Overworld's 3D nearest-cell rule. */
    }
    return getBiomeAt(g,1,x,y,z);
}
int ss_grid(SeedContext *ctx, int x0, int z0, int nx, int nz, int step,
            int y, int *biomes, double *climate, double *approx_height) {
    if (!ctx || !biomes || !climate || !approx_height || nx < 1 || nz < 1 || step < 1) return -1;
#ifdef _OPENMP
    #pragma omp parallel for schedule(static) num_threads(ctx->threads) if(ctx->threads>1 && nx*nz>=256)
#endif
    for (int z = 0; z < nz; z++) for (int x = 0; x < nx; x++) {
        int bx = x0 + x*step, bz = z0 + z*step;
        int i = z*nx + x;
        int64_t np[6];
        biomes[i] = getBiomeAt(&ctx->overworld,1,bx,y,bz);
        /* Depth at y=0, matching this fork's mapApproxHeight heuristic. */
        sampleBiomeNoise(&ctx->overworld.bn,np,floordiv(bx,4),0,
                         floordiv(bz,4),NULL,SAMPLE_NO_BIOME);
        for (int k=0;k<6;k++) climate[6*i+k] = np[k] / 10000.0;
        approx_height[i] = np[NP_DEPTH] / 76.0;
    }
    return 0;
}
int ss_heights(SeedContext *ctx, const int *xz, int n, int vertical_step,
               int *heights, int *surface_biomes) {
    if (!ctx || !xz || !heights || !surface_biomes || n < 0 || vertical_step < 1 || vertical_step > 16) return -1;
    if (!ctx->terrain_ready) {
        initTerrainNoise(&ctx->terrain,ctx->seed);
        initTerrainShaper(&ctx->shaper);
        ctx->terrain_ready = 1;
    }
#ifdef _OPENMP
    #pragma omp parallel for schedule(static) num_threads(ctx->threads) if(ctx->threads>1 && n>=256)
#endif
    for (int i=0;i<n;i++) {
        int x=xz[2*i], z=xz[2*i+1], top=-65;
        double offset, factor;
        DensityCell cell={INT_MIN,0};
        sampleTerrainShape(&ctx->overworld.bn,&ctx->shaper,
                           floordiv(x,4),floordiv(z,4),&offset,&factor);
        /* Raw density estimate: excludes cave, aquifer, decoration and
           actual chunk interpolation. Coarse scans can miss thin overhangs. */
        for (int y=319;;y-=vertical_step) {
            if (y < -64) y=-64;
            if (density_cell(&ctx->terrain,offset,factor,x,y,z,&cell)>0) {
                top=y;
                for (int yy=y+vertical_step-1;yy>y;yy--) {
                    if (yy<=319 && density_cell(&ctx->terrain,offset,factor,x,yy,z,&cell)>0) {
                        top=yy; break;
                    }
                }
                break;
            }
            if (y==-64) break;
        }
        heights[i]=top;
        int sample_y=top<63 ? 63 : top+1;
        surface_biomes[i]=getBiomeAt(&ctx->overworld,1,x,sample_y,z);
    }
    return 0;
}
static int inside(Pos p,int x0,int z0,int x1,int z1) {
    return p.x>=x0 && p.x<=x1 && p.z>=z0 && p.z<=z1;
}
static int emit(Pos p,int *out,int n,int cap) {
    if (n>=cap) return -2;
    out[2*n]=p.x; out[2*n+1]=p.z;
    return n+1;
}
/* Generator-free adapter, restricted to reviewed low32 MT families. */
int ss_raw_layout(uint32_t low32,int type,int x0,int z0,int x1,int z1,int *xz,int capacity) {
    if (!(type==Village || type==Ancient_City || type==Ruined_Portal ||
          type==Shipwreck || type==Monument || type==Outpost ||
          type==Fortress || type==Bastion)) return -1;
    StructureConfig cfg;
    if (x0>x1 || z0>z1 || capacity<1 || !getStructureConfig(type,MC_26_50,&cfg)) return -1;
    int n=0,size=cfg.regionSize*16;
    for (int rx=floordiv(x0,size)-1;rx<=floordiv(x1,size)+1;rx++)
        for (int rz=floordiv(z0,size)-1;rz<=floordiv(z1,size)+1;rz++) {
            Pos p;
            if (!getStructurePos(type,MC_26_50,(uint64_t)low32,rx,rz,&p) || !inside(p,x0,z0,x1,z1)) continue;
            n=emit(p,xz,n,capacity);
            if (n<0) return n;
        }
    return n;
}
/* Version 1: finite all-input counts, explicit inclusive regions, no generator or
 * viability. Native bounded batches never truncate scan coverage/top selection.
 * getStructurePos re-seeds the pinned thread-local MT for each region. */
int ss_sweep_raw(uint64_t start,uint64_t count,const int *types,const int *bounds,
                 int families,int threads,int *counts,uint64_t capacity) {
    const uint64_t limit=UINT64_C(1)<<32;
    if(start>limit || count>65536 || count>limit-start || families<1 || families>8 ||
       capacity<count*(uint64_t)families || threads<1 || threads>36 ||
       (threads>1 && !ss_openmp_enabled()))return -1;
    StructureConfig configs[8];
    for(int j=0;j<families;j++) {
        int t=types[j];const int *b=bounds+4*j;
        if(!(t==Village || t==Ancient_City || t==Ruined_Portal || t==Shipwreck ||
             t==Monument || t==Outpost || t==Fortress || t==Bastion) ||
           b[0]>b[2] || b[1]>b[3] || !getStructureConfig(t,MC_26_50,&configs[j]))return -1;
        int size=configs[j].regionSize*16;
        /* Bound work per seed, including the exact one-region reference halo. */
        int64_t nx=(int64_t)floordiv(b[2],size)-floordiv(b[0],size)+3;
        int64_t nz=(int64_t)floordiv(b[3],size)-floordiv(b[1],size)+3;
        if(nx<1 || nz<1 || nx>4096 || nz>4096 || nx*nz>4096)return -1;
    }
#ifdef _OPENMP
    #pragma omp parallel for schedule(static) num_threads(threads) if(threads>1 && count>=64)
#endif
    for(uint64_t i=0;i<count;i++) {
        uint32_t seed=(uint32_t)(start+i);
        for(int j=0;j<families;j++) {
            int size=configs[j].regionSize*16,n=0;const int *b=bounds+4*j;
            for(int rx=floordiv(b[0],size)-1;rx<=floordiv(b[2],size)+1;rx++)
                for(int rz=floordiv(b[1],size)-1;rz<=floordiv(b[3],size)+1;rz++) {
                    Pos p;
                    if(getStructurePos(types[j],MC_26_50,seed,rx,rz,&p) && inside(p,b[0],b[1],b[2],b[3]))n++;
                }
            counts[i*families+j]=n;
        }
    }
    return 0;
}
int ss_biome_points(SeedContext *ctx,int dimension,const int *xyz,int n,int *biomes) {
    if (n<0 || !ss_generator(ctx,dimension) || (n && (!xyz || !biomes))) return -1;
    /* End point queries otherwise build overlapping 27-cell height halos for
     * every point. Share one bounded reference map for dense batches. The
     * exact End planar Voronoi and negative-coordinate rules remain.
     * All temporary memory belongs to this call, before any parallel loop. */
    if (dimension==DIM_END && n>=256 && n<=100000) {
        int *cells=malloc((size_t)n*4*sizeof(*cells));
        if (cells) {
            int x0=INT_MAX,z0=INT_MAX,x1=INT_MIN,z1=INT_MIN;
            for (int i=0;i<n;i++) {
                Range r={1,xyz[3*i],xyz[3*i+2],1,1,xyz[3*i+1],1},s=getVoronoiSrcRange(r);
                cells[4*i]=s.x;cells[4*i+1]=s.z;cells[4*i+2]=s.sx;cells[4*i+3]=s.sz;
                int cx=floordiv(s.x,4),cz=floordiv(s.z,4);
                int hx=floordiv(s.x+s.sx-1,4),hz=floordiv(s.z+s.sz-1,4);
                if(cx<x0)x0=cx;if(hx>x1)x1=hx;
                if(cz<z0)z0=cz;if(hz>z1)z1=hz;
            }
            int64_t w=(int64_t)x1-x0+1,h=(int64_t)z1-z0+1,area=w*h;
            if(w<=1024 && h<=1024 && area<=65536 && area<=(int64_t)n*128) {
                int *map=malloc((size_t)area*sizeof(*map));
                if(map) {
                    mapEndBiome(&ctx->end.en,map,x0,z0,(int)w,(int)h);
                    for(int i=0;i<n;i++) {
                        int px=cells[4*i],pz=cells[4*i+1],pw=cells[4*i+2],ph=cells[4*i+3],src[9];
                        for(int j=0;j<ph;j++)for(int k=0;k<pw;k++)
                            src[j*pw+k]=map[(floordiv(pz+j,4)-z0)*w+floordiv(px+k,4)-x0];
                        mapVoronoiPlane(ctx->end.sha,biomes+i,src,xyz[3*i],xyz[3*i+2],1,1,xyz[3*i+1],px,pz,pw,ph);
                    }
                    free(map);free(cells);return 0;
                }
            }
            free(cells);
        }
    }
#ifdef _OPENMP
    #pragma omp parallel for schedule(static) num_threads(ctx->threads) if(ctx->threads>1 && n>=256)
#endif
    for (int i=0;i<n;i++) biomes[i]=ss_biome(ctx,dimension,xyz[3*i],xyz[3*i+1],xyz[3*i+2]);
    return 0;
}
#include "filters.inc"
int ss_scan(SeedContext *ctx,int type,int x0,int z0,int x1,int z1,
            int viable_only,int *xz,int capacity) {
    StructureConfig cfg;
    if (x0>x1 || z0>z1 || capacity<1 || !getStructureConfig(type,MC_26_50,&cfg)) return -1;
    int n=0;
    if (type==Mineshaft) {
return ss_mineshaft_inventory(ctx,x0,z0,x1,z1,xz,capacity);
    }
    int size=cfg.regionSize*16;
    Generator *g=ss_generator(ctx,cfg.dim);
    if (!g) return -1;
    /* Only Stronghold has reviewed starts displaced outside its region. */
    int halo=type==Stronghold ? 1 : 0;
    for (int rx=floordiv(x0,size)-halo;rx<=floordiv(x1,size)+halo;rx++) {
        for (int rz=floordiv(z0,size)-halo;rz<=floordiv(z1,size)+halo;rz++) {
            Pos p;
            int found=getStructurePos(type,MC_26_50,ctx->seed,rx,rz,&p);
            /* Keep the selected Bedrock structure type. Promoting a rejected
             * Bastion to a Fortress produced the absent seed-12345 start at
             * (-152,120); phone inspection supplied the negative fixture. */
            if (!found || !inside(p,x0,z0,x1,z1)) continue;
            if (viable_only && type!=Stronghold && !ss_viable(type,g,p.x,p.z)) continue;
            n=emit(p,xz,n,capacity);
            if (n<0) return n;
        }
    }
    if (type==Stronghold) {
        StrongholdIter it={0};
        for (int i=0;i<3;i++) {
            nextVillageStronghold(&it,&ctx->overworld);
            if (inside(it.pos,x0,z0,x1,z1)) {
                n=emit(it.pos,xz,n,capacity);
                if (n<0) return n;
            }
        }
    }
    return n;
}
int ss_attempt(SeedContext *ctx,int type,int rx,int rz,int *xz) {
    if (type<0 || type==Mineshaft) return -1;
    Pos p;
    int ok=getStructurePos(type,MC_26_50,ctx->seed,rx,rz,&p);
    if (ok) { xz[0]=p.x; xz[1]=p.z; }
    return ok;
}
/* Validate enumerated starts without repeating placement or Stronghold iteration.
 * Match ss_scan's special adapters: those two families never veto raw starts. */
int ss_filter_starts(SeedContext *ctx,int type,const int *xz,int n,int *viable) {
    StructureConfig cfg;
    if (n<0 || !getStructureConfig(type,MC_26_50,&cfg)) return -1;
    Generator *g=ss_generator(ctx,cfg.dim);
    if (!g) return -1;
    for (int i=0;i<n;i++)
        viable[i]=(type==Stronghold || type==Mineshaft) ? 1 :
            !!ss_viable(type,g,xz[2*i],xz[2*i+1]);
    return 0;
}
/* Expose the actual viability sampling convention for evidence, not a new rule.
 * out: quart x/y/z, sampled biome, rotation, variant, offset x/z, size x/z. */
int ss_diagnostic(SeedContext *ctx, int type, int x, int z, int *out) {
    if (type == Ancient_City) {
        out[0]=x>>2; out[1]=-27>>2; out[2]=z>>2;
        out[3]=getBiomeAt(&ctx->overworld,0,out[0],out[1],out[2]);
        for (int i=4;i<10;i++) out[i]=0;
        return 1;
    }
    if (type != Bastion) return 0;
    StructureVariant sv;
    if (!getVariant(&sv,Bastion,MC_26_50,ctx->seed,x,z,-1)) return 0;
    int cx=x>>4,cz=z>>4;
    out[0]=(cx*32+2*sv.x+sv.sx-1)/2>>2;
    out[1]=33>>2;
    out[2]=(cz*32+2*sv.z+sv.sz-1)/2>>2;
    out[3]=getBiomeAt(&ctx->nether,4,out[0],out[1],out[2]);
    out[4]=sv.rotation;out[5]=sv.start;
    out[6]=sv.x;out[7]=sv.z;out[8]=sv.sx;out[9]=sv.sz;
    return 1;
}
/* Exact sea-level classification relative to the stride-one raw density model.
 * Checking upward permits early success for land while retaining thin overhangs.
 * Unlike a monotonic/binary-search shortcut, every Y>=63 is checked for water. */
static int land_column(SeedContext *ctx,int x,int z) {
    double offset,factor;
    DensityCell cell={INT_MIN,0};
    sampleTerrainShape(&ctx->overworld.bn,&ctx->shaper,floordiv(x,4),floordiv(z,4),&offset,&factor);
    for(int y=63;y<=319;y++)
        if(density_cell(&ctx->terrain,offset,factor,x,y,z,&cell)>0)return 1;
    return 0;
}
typedef struct LandCell { int x,z,representative; } LandCell;
static uint64_t land_hash(int x,int z) {
    uint64_t key=((uint64_t)(uint32_t)x<<32)|(uint32_t)z;
    key^=key>>30;key*=UINT64_C(0xbf58476d1ce4e5b9);
    key^=key>>27;key*=UINT64_C(0x94d049bb133111eb);
    return key^(key>>31);
}
int ss_land(SeedContext *ctx, const int *xz, int n, int *land) {
    if (!ctx || !xz || !land || n<0 || n>100000) return -1;
    if (!ctx->terrain_ready) {
        initTerrainNoise(&ctx->terrain,ctx->seed);
        initTerrainShaper(&ctx->shaper);
        ctx->terrain_ready=1;
    }
    if(n<16) {
        for(int i=0;i<n;i++)land[i]=land_column(ctx,xz[2*i],xz[2*i+1]);
        return 0;
    }
    size_t size=16;
    while(size<(size_t)n*2)size*=2;
    LandCell *cells=calloc(size,sizeof(*cells));
    int *representatives=malloc((size_t)n*sizeof(*representatives));
    if(!cells || !representatives) {free(cells);free(representatives);return -1;}
    for(int i=0;i<n;i++) {
        int x=floordiv(xz[2*i],4),z=floordiv(xz[2*i+1],4);
        size_t slot=(size_t)land_hash(x,z)&(size-1);
        while(cells[slot].representative && (cells[slot].x!=x || cells[slot].z!=z))slot=(slot+1)&(size-1);
        if(!cells[slot].representative) {
            cells[slot]=(LandCell){x,z,i+1};
        }
        representatives[i]=cells[slot].representative-1;
    }
    /* Immutable mapping is constructed serially. Each representative/output has
     * one owner; broadcast only after the team joins. Sampling is read-only. */
#ifdef _OPENMP
    #pragma omp parallel for schedule(static) num_threads(ctx->threads) if(ctx->threads>1 && n>=256)
#endif
    for(int i=0;i<n;i++)if(representatives[i]==i)land[i]=land_column(ctx,xz[2*i],xz[2*i+1]);
    for(int i=0;i<n;i++)land[i]=land[representatives[i]];
    free(cells);free(representatives);
    return 0;
}

/* Diagnostic interface for exact raw-density parity/calibration. */
int ss_density_points(SeedContext *ctx,const int *xyz,int n,double *out) {
    if (!ctx || !xyz || !out || n<0 || n>100000) return -1;
    if(!ctx->terrain_ready) {
        initTerrainNoise(&ctx->terrain,ctx->seed);
        initTerrainShaper(&ctx->shaper);ctx->terrain_ready=1;
    }
    for(int i=0;i<n;i++) {
        int x=xyz[3*i],y=xyz[3*i+1],z=xyz[3*i+2];double offset,factor;
        DensityCell cell={INT_MIN,0};
        sampleTerrainShape(&ctx->overworld.bn,&ctx->shaper,floordiv(x,4),floordiv(z,4),&offset,&factor);
        out[i]=density_cell(&ctx->terrain,offset,factor,x,y,z,&cell);
    }
    return 0;
}

/* Variant evidence is a pinned predictor, not observed generated loot. */
int ss_igloo_basement(SeedContext *ctx,int x,int z) {
    StructureVariant variant={0};
    if(!ctx||!getVariant(&variant,Igloo,MC_26_50,ctx->seed,x,z,-1))return -1;
    return !!variant.basement;
}

int ss_bastion_variant(SeedContext *ctx,int x,int z) {
    StructureVariant variant={0};
    if(!ctx||!getVariant(&variant,Bastion,MC_26_50,ctx->seed,x,z,-1))return -1;
    return variant.start;
}

int ss_stronghold_portal_details(SeedContext *ctx, int x, int z, int *has_portal, int *portal_eyes, int *bb, int *valid_depth) {
    if (!ctx || !has_portal || !portal_eyes || !bb || !valid_depth) return -1;
    *has_portal = 0;
    *portal_eyes = 0;
    *valid_depth = 0;
    memset(bb, 0, 6 * sizeof(int));

    int chunkX = floordiv(x, 16);
    int chunkZ = floordiv(z, 16);

    StrongholdLayout *sh = (StrongholdLayout *)calloc(1, sizeof(StrongholdLayout));
    if (!sh) return -1;

    int count = getStrongholdLayout(sh, ctx->overworld.mc, ctx->seed, chunkX, chunkZ);
    if (count <= 0) {
        free(sh);
        return 0;
    }

    for (int i = 0; i < sh->count; i++) {
        if (sh->pieces[i].type == SH_PORTAL_ROOM) {
            *has_portal = 1;
            bb[0] = sh->pieces[i].bb.minX;
            bb[1] = sh->pieces[i].bb.minY;
            bb[2] = sh->pieces[i].bb.minZ;
            bb[3] = sh->pieces[i].bb.maxX;
            bb[4] = sh->pieces[i].bb.maxY;
            bb[5] = sh->pieces[i].bb.maxZ;

            if (bb[1] >= -54 && bb[4] <= 32) {
                *valid_depth = 1;
            }

            StrongholdPortalFrame frames[12];
            int n_frames = getStrongholdPortalFrames(frames, sh);
            int eyes = 0;
            for (int f = 0; f < n_frames; f++) {
                if (frames[f].hasEye) eyes++;
            }
            *portal_eyes = eyes;
            break;
        }
    }
    free(sh);
    return 1;
}

