/* Offline model probe: the production bridge with its pinned model swapped at compile time.
 * Build twice: -DPROBE_MODEL_ID=MC_26_50 and -DPROBE_MODEL_ID=MC_26_60. Does not modify native/.
 * stdin lines:  B <seed> <dim:0|-1> <x> <y> <z>   -> biome name
 *               V <seed> <type> <x> <z>            -> structure viability (1/0) at a block position
 *               P <seed> <type> <x0> <z0> <x1> <z1> -> raw + viable structure starts in the box
 */
#include "bridge.h"
#include "generator.h"
#include "finders.h"
#include "cave.h"
#include "util.h"
enum { PROBE_MODEL_VALUE = PROBE_MODEL_ID };
#define MC_26_50 PROBE_MODEL_VALUE
#include "bridge.c"
#include <stdio.h>
#include <inttypes.h>

int main(void) {
    fprintf(stderr, "model=%s Shipwreck=%d Monument=%d\n", mc2str(PROBE_MODEL_VALUE), Shipwreck, Monument);
    char kind;
    long long seed;
    while (scanf(" %c %lld", &kind, &seed) == 2) {
        SeedContext *ctx = ss_create((uint64_t)seed);
        if (kind == 'B') {
            int dim, x, y, z;
            if (scanf("%d %d %d %d", &dim, &x, &y, &z) != 4) return 2;
            printf("%s\n", ss_biome_name(ss_biome(ctx, dim, x, y, z)));
        } else if (kind == 'V') {
            int type, x, z;
            if (scanf("%d %d %d", &type, &x, &z) != 3) return 2;
            Generator *g = ss_generator(ctx, DIM_OVERWORLD);
            printf("%d\n", isViableStructurePos(type, g, x, z, 0));
        } else if (kind == 'P') {
            int type, x0, z0, x1, z1;
            if (scanf("%d %d %d %d %d", &type, &x0, &z0, &x1, &z1) != 5) return 2;
            StructureConfig cfg;
            if (!getStructureConfig(type, PROBE_MODEL_VALUE, &cfg)) return 3;
            int rs = cfg.regionSize * 16, first = 1;
            Generator *g = ss_generator(ctx, DIM_OVERWORLD);
            for (int rx = (int)floor((double)x0 / rs) - 1; rx <= (int)floor((double)x1 / rs) + 1; rx++)
                for (int rz = (int)floor((double)z0 / rs) - 1; rz <= (int)floor((double)z1 / rs) + 1; rz++) {
                    Pos p;
                    if (!getStructurePos(type, PROBE_MODEL_VALUE, (uint64_t)seed, rx, rz, &p)) continue;
                    if (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) continue;
                    printf("%s%d,%d,%d", first ? "" : ";", p.x, p.z, isViableStructurePos(type, g, p.x, p.z, 0));
                    first = 0;
                }
            printf("\n");
        } else return 2;
        ss_destroy(ctx);
        fflush(stdout);
    }
    return 0;
}
