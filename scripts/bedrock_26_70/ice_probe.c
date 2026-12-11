/* Calibration probe for the 26.70 Ice Caves structure rule.
 * Uses the production bridge with the MC_26_50 generator and only the Overworld
 * biome table switched to the 26.60 tree (the planned 26.70 profile).
 * stdin:  I <seed> <x> <z> <radius>  -> "<min_y|none> <max_y|none> <min_horizontal_distance|none>"
 *         scans 4-block steps over x±r, z±r, y from -64 to 80 for ice_caves;
 *         appends "<center_min_y|none> <center_max_y|none>" for the site column alone.
 */
#include "bridge.h"
#include "generator.h"
#include "finders.h"
#include "cave.h"
#include "util.h"
#include "bridge.c"
#include <stdio.h>

/* J <seed> <x> <z> <radius> <xz_step>: highest block y (1-block steps, -64..96) with ice_caves
 * anywhere in the horizontal square; prints the y or "none". */
static void fine(void) {
    long long seed; int x, z, r, step;
    if (scanf("%lld %d %d %d %d", &seed, &x, &z, &r, &step) != 5) exit(2);
    SeedContext *ctx = ss_create((uint64_t)seed);
    ctx->overworld.bn.mc = MC_26_60;
    int best = -9999;
    for (int y = 96; y >= -64 && best == -9999; y--)
        for (int dx = -r; dx <= r && best == -9999; dx += step)
            for (int dz = -r; dz <= r; dz += step)
                if (ss_biome(ctx, DIM_OVERWORLD, x + dx, y, z + dz) == ice_caves) { best = y; break; }
    if (best == -9999) printf("none\n"); else printf("%d\n", best);
    ss_destroy(ctx);
    fflush(stdout);
}

int main(void) {
    long long seed;
    int x, z, r;
    char kind;
    while (scanf(" %c", &kind) == 1) {
        if (kind == 'J') { fine(); continue; }
        if (kind != 'I' || scanf("%lld %d %d %d", &seed, &x, &z, &r) != 4) return 2;
        SeedContext *ctx = ss_create((uint64_t)seed);
        ctx->overworld.bn.mc = MC_26_60;
        int miny = 9999, maxy = -9999, mind = 9999;
        for (int y = -64; y <= 80; y += 4)
            for (int dx = -r; dx <= r; dx += 4)
                for (int dz = -r; dz <= r; dz += 4)
                    if (ss_biome(ctx, DIM_OVERWORLD, x + dx, y, z + dz) == ice_caves) {
                        if (y < miny) miny = y;
                        if (y > maxy) maxy = y;
                        int d = (abs(dx) > abs(dz)) ? abs(dx) : abs(dz);
                        if (d < mind) mind = d;
                    }
        int cmin = 9999, cmax = -9999;
        for (int y = -64; y <= 80; y += 4)
            if (ss_biome(ctx, DIM_OVERWORLD, x, y, z) == ice_caves) {
                if (y < cmin) cmin = y;
                if (y > cmax) cmax = y;
            }
        if (miny == 9999) printf("none none none");
        else printf("%d %d %d", miny, maxy, mind);
        if (cmin == 9999) printf(" none none\n");
        else printf(" %d %d\n", cmin, cmax);
        ss_destroy(ctx);
        fflush(stdout);
    }
    return 0;
}
