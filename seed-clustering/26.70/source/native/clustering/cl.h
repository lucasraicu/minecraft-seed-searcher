/* Clustering extension ABI. Standalone: shares no code with the native evaluator sources.
 * One versioned batch entry point, caller-owned bounded buffers, explicit error codes. */
#include <stddef.h>
#include <stdint.h>

enum { CL_ABI_VERSION = 1, CL_NB = 6, CL_NC = 5, CL_NT = 14, CL_GRID_N = 62, CL_PER_INPUT = 6,
       CL_MAX_THREADS = 64, CL_POINT_INTS = 4 };
enum { CL_MODE_EXHAUSTIVE = 0, CL_MODE_LOCAL = 1, CL_MODE_ADAPTIVE = 2, CL_MODE_CONTROL = 3,
       CL_MODE_CALIBRATE = 4, CL_MODE_BEST_GRID = 5, CL_MODE_REDUCED = 6 };
enum { CL_F_AVX2 = 1, CL_F_REGION_SKIP = 2, CL_F_EXPL_FIRST = 4 };
enum { CL_OK = 0, CL_E_ARG = -1, CL_E_ABI = -2, CL_E_POLICY = -3, CL_E_CAPACITY = -4, CL_E_COUNT = -5,
       CL_E_ALLOC = -6, CL_E_CPU = -7, CL_E_VENDOR = -8, CL_E_THREAD = -9, CL_E_INTERNAL = -10 };
/* Point kinds; positions of Bastion and Fortress are Nether blocks. Slot entries carry a basement flag. */
enum { CL_K_MANSION = 0, CL_K_OUTPOST, CL_K_MONUMENT, CL_K_VILLAGE, CL_K_CITY, CL_K_BASTION, CL_K_FORTRESS,
       CL_K_PORTAL, CL_K_SHIPWRECK, CL_K_RUIN, CL_K_SLOT, CL_NKINDS };

typedef struct {
    int32_t abi;
    int32_t targets[CL_NT];     /* table order: mansion .. jungle_temple */
    int32_t weights[CL_NC];
    int64_t nref;               /* reference keys per category, 1 .. 2^30 */
    const uint64_t *refs[CL_NC];/* sorted ascending; copied by cl_create */
} CLConfig;

typedef struct CLContext CLContext;

typedef struct {
    uint64_t index;
    uint32_t low32;
    int32_t grid;               /* calibration center, otherwise ignored */
} CLInput;

typedef struct {
    int32_t full[CL_NB];        /* board filled in the committed snapshot */
    uint64_t cut[CL_NB];        /* overall: cutoff numerator; specialists: cutoff key */
} CLSnapshot;

typedef struct {
    uint64_t index;
    uint64_t numerator;
    uint64_t keys[CL_NC];
    uint64_t distance;
    uint32_t low32;
    int32_t board;              /* 0..5, 6 = control, -1 = calibration/reduced key row */
    int32_t grid;
    int32_t passed;
    int32_t votes;
    int32_t eligible;
    int32_t twice[CL_NC];
    int32_t alloc[4];           /* pyramid, hut, igloo, jungle */
} CLProposal;

typedef struct {
    int32_t error;
    int32_t nproposals;
    uint32_t families;          /* bit per physical grid generated */
    uint32_t regions;           /* region calls made */
    uint32_t exact_centers;     /* centers resolved exactly */
    uint32_t distance_centers;  /* centers whose distance was computed */
} CLStatus;

int cl_abi_version(void);
int cl_features(void);          /* bit 0: AVX2 compiled, bit 1: AVX2 usable on this CPU and OS */
const char *cl_build_info(void);
int cl_float_basement(uint32_t draw);
CLContext *cl_create(const CLConfig *config, int32_t *error);
void cl_free(CLContext *context);
int cl_max_count(const CLContext *context, int32_t kind);
int cl_batch(const CLContext *context, const CLInput *inputs, size_t n, int32_t mode, int32_t flags,
             const CLSnapshot *snapshot, int32_t threads, CLProposal *out, size_t capacity, CLStatus *status);
int cl_positions(const CLContext *context, uint32_t low32, uint32_t upper, int32_t reference, int32_t flags,
                 int32_t *out, size_t capacity, size_t *length);
int cl_eval_points(const CLContext *context, uint64_t index, uint32_t low32, const int32_t *points, size_t npoints,
                   int32_t mode, const CLSnapshot *snapshot, CLProposal *out, size_t capacity, CLStatus *status);
