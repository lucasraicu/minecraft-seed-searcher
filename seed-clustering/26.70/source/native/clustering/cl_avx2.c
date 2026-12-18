/* MT19937 for the first four tempered outputs, 32 seeds at a time. AVX2 is enabled per function, so the
 * rest of the extension stays portable; callers must check cl_avx2_usable() first. */
#include <stdint.h>
#include <string.h>

#if defined(__x86_64__) && (defined(__clang__) || defined(__GNUC__))
#include <cpuid.h>

int cl_avx2_compiled(void) { return 1; }

int cl_avx2_usable(void) {
    unsigned a, b, c, d, lo, hi;
    if (!__get_cpuid(1, &a, &b, &c, &d) || !(c & bit_OSXSAVE) || !(c & bit_AVX)) return 0;
    __asm__ volatile("xgetbv" : "=a"(lo), "=d"(hi) : "c"(0));
    if ((lo & 6u) != 6u) return 0;   /* OS saves XMM and YMM state */
    if (!__get_cpuid_count(7, 0, &a, &b, &c, &d)) return 0;
    return (b & bit_AVX2) != 0;
}

typedef uint32_t v8 __attribute__((vector_size(32)));

/* Four independent 8-lane chains per step: the seeding recurrence is a serial multiply chain, so
 * interleaving hides the multiply latency. Tail lanes compute padding and are not stored. */
enum { CH = 8, LANES = 8 * CH };
__attribute__((target("avx2"))) void cl_mt4_avx2(const uint32_t *seeds, int n, uint32_t (*out)[4]) {
    for (int base = 0; base < n; base += LANES) {
        int m = n - base < LANES ? n - base : LANES;
        uint32_t lane[LANES] = {0}, res[4][LANES];
        memcpy(lane, seeds + base, sizeof(uint32_t) * (size_t)m);
        v8 x[CH], u[5][CH];
        for (int c = 0; c < CH; c++) { memcpy(&x[c], lane + 8 * c, sizeof x[c]); u[0][c] = x[c]; }
        for (uint32_t i = 1; i <= 4; i++)
            for (int c = 0; c < CH; c++) u[i][c] = x[c] = (x[c] ^ (x[c] >> 30)) * 1812433253u + i;
        for (uint32_t i = 5; i < 397; i++)
            for (int c = 0; c < CH; c++) x[c] = (x[c] ^ (x[c] >> 30)) * 1812433253u + i;
        for (int k = 0; k < 4; k++)
            for (int c = 0; c < CH; c++) {
                x[c] = (x[c] ^ (x[c] >> 30)) * 1812433253u + (uint32_t)(397 + k);
                v8 y = (u[k][c] & 0x80000000u) | (u[k + 1][c] & 0x7fffffffu);
                v8 v = x[c] ^ (y >> 1) ^ ((y & 1u) * 0x9908b0dfu);
                v ^= v >> 11; v ^= (v << 7) & 0x9d2c5680u; v ^= (v << 15) & 0xefc60000u; v ^= v >> 18;
                memcpy(res[k] + 8 * c, &v, sizeof v);
            }
        for (int l = 0; l < m; l++)
            for (int k = 0; k < 4; k++) out[base + l][k] = res[k][l];
    }
}
#else
int cl_avx2_compiled(void) { return 0; }
int cl_avx2_usable(void) { return 0; }
void cl_mt4_avx2(const uint32_t *seeds, int n, uint32_t (*out)[4]) { (void)seeds; (void)n; (void)out; }
#endif
