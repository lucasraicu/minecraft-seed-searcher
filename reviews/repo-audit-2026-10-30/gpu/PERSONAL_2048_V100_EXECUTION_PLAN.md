> Organized review copy, October 30, 2026. [Original source](../../../docs/gpu/PERSONAL_2048_V100_EXECUTION_PLAN.md). Original dates, status and limitations remain authoritative; relative links have been adjusted.

# Personal 2048 × 2048 search: V100 conversion and durable storage plan

Prepared October 30, 2026. **Planning only; no implementation, GPU access, campaign, or migration authorized by this document.**

This plan is exclusively for Lucas's personal `dynamic-envelope-2048-v3` search. Its measurements and optimizations must not be generalized to the public catalog, other border sizes, origin/spawn modes, or other center policies. Preserve the existing personal dynamic-center selection and refinement; “personal 2048” does not mean silently replacing it with a fixed-origin search. The associated personal Nether window remains 1024 × 1024.

Recommended default: **Top-50 plus 50 reserves, conservative score pruning, durable range receipts, and an archive of fully evaluated candidates including displaced winners.** This is not an archive of every mathematically qualifying seed: some lower-scoring seeds will deliberately never finish evaluation. The user asked for the faster Top-K approach; this plan reflects that steering. No changes to public catalog or server add-on work are included.

Codex reviewed the source and historical evidence. The AGENTS.md-required independent Gemini High plan critique is **pending**: the worker bridge reports `dispatch_paused: quota_exhausted`, zero running workers, last triggering task `9253bd6a978c`. No dispatch or account resume was attempted. Complete that review, resolve its findings, and obtain implementation approval before significant code work.

## 1. Existing files and what can be reused

| Reference | Use in this plan |
|---|---|
| [GPU host readiness](HOST_READINESS.md) | Most specific recorded user hardware specification; reported, not remotely verified |
| [Master platform specification](../../../docs/specs/MASTER_PLATFORM_SPECIFICATION.md) | Earlier 16-V100 fleet and `.seedcat` proposal; its public workloads and throughput forecasts are not personal-search benchmarks |
| [Dual-harvest architecture](../../../docs/specs/DUAL_HARVEST_GPU_CATALOG_ARCHITECTURE.md) | Historical staging/compaction ideas; do not inherit fixed 64-byte authoritative records, free harvesting, or projected rates |
| [GPU contract v1](GPU_CONTRACT_V1.md) and [JSON](gpu_contract_v1.json) | Integer identity, validation, bounded frames, coverage and failure principles; new personal-only screening capabilities require a new version |
| [CPU readiness plan](../references/PRE_GPU_READINESS_PLAN.md) | Prior baseline and recovery work; public-serving tasks are not dependencies of this personal-only conversion |
| [Current CPU benchmark](../references/CPU_BENCHMARK_20261022.md) | Personal-only median 75,666 input seeds/s on the iMac, 34 threads, batch 16,384, compact retention and capacity 100; short trials with one survivor, never a full heap |
| [Database comparison](../database/DATABASE_COMPARISON.md) | Useful format/recovery experience, but its catalog timings do not predict this personal writer's throughput |
| [Master seed blueprint](../../../MASTER_SEED_BLUEPRINT.md) | Personal policy intent; resolve old prose against the frozen current configuration and executable scorer |

**Documentation reconciliation before coding:** 845 Overworld / 265 luxury biomes / 140 Nether and 600 core / 250 optional / 265 biomes / 135 spatial are two valid groupings of the same 1,250-point score, not conflicting formulas. The October 30 repository audit corrected this plan's earlier discrepancy claim; `tests/catalog/test_realm_score_budgets.py` checks the three-group mapping. Historical “14 floors” prose still conflicts with current “13 mandatory categories, Jungle Temple optional.” Do not change scoring to make prose agree. Export the resolved policy and component maxima from the pinned CPU implementation and compare fixtures before a new personal contract. The old contract's “target not selected” wording is superseded by the reported hardware in HOST_READINESS.md, though actual inventory is still outstanding. The server-framework version upgrade does not automatically update the seed predictor.

## 2. Hardware-specific target

| Item | `8Socket` | `compute-host` |
|---|---|---|
| Reported CPU | Intel SP 8160, 2.1 GHz | Intel SP 8160, 2.1 GHz |
| Physical cores / threads | 192 / 384 | 48 / 96 |
| Host RAM | 768 GB | 384 GB |
| GPUs | 8 × V100, 32 GB each | 8 × V100, 16 GB each |
| Local storage | Reported 1 TB; type/free space unknown | Recorded “1/2 TB”; capacity ambiguous |
| OS | Reported Ubuntu Linux 26, x86-64 | Reported Ubuntu Linux 26, x86-64 |

The user need not resend these specifications. Before implementation, collect exact OS, CPU/socket/NUMA topology, PCIe/SXM form factor, GPU health, driver, free RAM, filesystem, usable local SSD capacity and sustained write/fsync performance, inter-host network speed, and access method. Existing [host_inventory.py](../../../docs/gpu/host_inventory.py) supplies a bounded read-only starting point. A missing/truncated inventory field remains unresolved.

Use a pinned **CUDA 12.9 toolchain targeting `sm_70`**, compatible host compiler and verified driver/OS combination. V100 is compute capability 7.0. CUDA 13 removed offline compilation/library support for Volta; NVIDIA identifies R580 as the final driver branch supporting these older architectures. Verify the installed driver rather than blindly installing the newest toolkit/driver. A compatible container can pin compiler/userspace, but cannot replace host-driver compatibility. Sources: [NVIDIA legacy GPUs](https://developer.nvidia.com/cuda/gpus/legacy), [CUDA 13 compatibility change](https://developer.nvidia.com/blog/whats-new-and-important-in-cuda-toolkit-13-0/).

Start on one device with the 16 GB memory ceiling; later use larger buffers on 32 GB devices only if measurements justify them. Eight GPUs do not pool their VRAM automatically. Use CPU/memory affinity based on measured GPU-to-NUMA topology. Reserve CPU capacity for dispatch, storage, networking and compression; sweep worker counts rather than allocating every logical thread to OpenMP. Each GPU process must not create a full-host OpenMP pool.

The equal GPU counts and unequal CPU capacity matter: `compute-host` may saturate CPU continuation sooner. Set per-host emission rates from measured continuation throughput. Begin with independent local pipelines; add cross-host continuation only if its transfer and recovery costs beat locally throttling the GPUs.

## 3. What the current algorithm actually does

1. **Generate deterministic seeds.** `src/seed_search/seeds.py` and `realm/native_batch.py` map finite indices through full64 permutation or a bounded upper32 sibling stream. Seed identity remains signed 64-bit externally, unsigned bit patterns internally. Low32 equality is not world identity.
2. **Native preflight.** `native/blueprint_dynamic.inc::nb_dynamic_raw_preflight` checks mansion attempts, mansion humidity/temperature possibilities, raw Nether pairs and feasible geometry, then other raw-count requirements. Despite the name, this function already includes climate/noise work; it is not wholly integer RNG code.
3. **Expensive continuation.** The native dynamic evaluator performs viable inventories, stronghold discovery, required biome checks, feasible-center event geometry and palette prefix calculations. Early failures avoid later stages.
4. **Score and refine.** Preserve the 2048 Overworld window inside the 4000-block macro-envelope, current center domain, floor division for Nether mapping, half-open borders, sampled heights, exact tie keys and predictor limitations. Qualified v3 candidates receive exhaustive 16-block center refinement and local 8-block refinement around selected peaks. This does not prove the global 8-block optimum or actual game-generation correctness.
5. **Track candidates.** `realm/top_tracker.py` deduplicates worlds and maintains the exact ordering. New Top-50 runs retain 100 candidates. `cutoff_score()` is unavailable until capacity fills; it then returns the score of the worst retained candidate.
6. **Persist in bounded batches.** `realm/native_batch.py::persist_pipeline` separates native computation, record preparation and a connection-owning writer. `realm/store.py::complete_prepared` commits results, range receipts and progress atomically. Top JSON files are rebuildable views, not checkpoint authority.

**Important speed qualification:** production v3 enables `refine_centers=True`. Many early cutoff branches in `blueprint_dynamic.inc` explicitly require `!refine_centers`; the refined path applies a cutoff after refinement. Therefore, the heap exists, but its presence does not demonstrate cheap early rejection in the current refined path. Early pruning needs a new conservative upper bound covering every center reachable by refinement. Removing those guards is unsafe.

No CUDA kernel is implemented. `src/seed_search/gpu/frame_adapter.py` provides a validated frame parser, fake device and host continuation contract. Its `submit_batch` executes the device and durable callback synchronously, and acknowledgement sets are held in memory. It is neither an asynchronous CUDA runtime nor a durable distributed scheduler. Reuse its tests and invariants, not its existence as evidence that fleet execution is ready.

## 4. Target end-to-end workflow

```mermaid
flowchart TD
    R[Immutable personal run policy and index ranges] --> L[Coordinator grants fenced range leases]
    L --> G[Each V100 generates indices and seeds locally]
    G --> F[Proven raw-placement and personal geometry filters]
    F --> Q[Compact survivors into bounded host buffers]
    Q --> C[CPU viability, biomes and current refinement]
    C --> K[Exact personal Top-100 and candidate history]
    F --> D[Rejected-range dispositions]
    K --> S[Local immutable result segments]
    D --> S
    S --> W[Durable manifest and progress transaction]
    W --> A[Acknowledge completed range]
    W --> M[Background replication and optional columnar compaction]
    M --> DB[Personal custom database and query index]
    K --> T[Top-50 plus 50 reserves]
    W -. credits and backpressure .-> L
```

Each host runs a bounded scheduler, one device runtime per GPU, a shared topology-aware CPU continuation pool, one serialized metadata writer, and a throttled background compactor/replicator. GPUs never open database files. Candidate batches can complete out of order; contiguous high-water marks advance only over completed coverage. The ledger retains gaps explicitly.

Start with CPU continuation rerunning the original evaluator on GPU survivors. This duplicates some preflight but gives a straightforward correctness reference. Only after parity should a versioned native continuation entry point consume trusted raw facts and skip already-proved work. Unsupported stages, overflow, device faults and uncertain predicates go to bounded CPU evaluation or remain pending; they never become successful rejection.

## 5. GPU port order and algorithm improvements

### 5.1 One-device correctness scaffold

Port exact seed mapping, then raw village placement from the frozen CPU vectors. Use frame v1 unchanged: ≤16,384 inputs, ≤4 MiB/frame and two frames/8 MiB transport in flight. These operations forward inputs and do not authorize rejection. This stage proves launch, integer semantics and transport, not useful search acceleration.

### 5.2 Personal raw-filter kernel

Create a new personal-only capability/contract. Port exact structure placement arithmetic and cheap necessary floors in measured rejection-per-cost order. Start with raw attempts over the entire relevant macro-envelope; if that envelope cannot contain the mandatory count, no allowed personal window can. Preserve actual structure-specific RNGs and signed/unsigned overflow. Add feasible-window intersection only after its geometry proof and differential tests.

Do not copy the mansion humidity/temperature checks as if they were integer code. Leave them on CPU initially. Do not count a raw attempt as a viable structure. A macro-envelope raw count is an upper bound, not a promise of same-center qualification. Stronghold search remains on the pinned CPU path initially.

Compare a thread-per-seed implementation with staged kernels: cheap integer rejection → compaction → more costly predicates. Measure register pressure, spills, divergence, occupancy and compaction cost. An MT19937 port that gives each thread a full state array may lose the expected speedup; inspect the current specialized first-output helpers and prove any reduced-state implementation against the actual vendor generator. No Tensor Core speedup is assumed for these integer predicates.

### 5.3 Refinement-safe Top-K pruning

Keep exact capacity 100, stable tie ordering and distinct-world semantics. Use only committed, comparable, eligible candidates to issue a cutoff generation. Do not let a pending/error record fabricate a valid rejection threshold.

For any seed, reject on score only when `U(seed) < cutoff`, where `U` provably bounds the best permitted refined-center score. Counts over the full macro-envelope can overestimate each window's count; monotone capped score schedules plus full remaining-category maxima can produce a loose safe bound. Include all optional structures, biome jackpot, spatial bonuses, Nether/variant bonuses and refinement reach. A representative center's score is not an upper bound on another center. Equality proceeds to evaluation unless the entire ordering is proved unable to improve.

First implement/test these bounds on CPU against the unpruned refined evaluator, then port integer portions to GPU. Measure whether the bound rejects enough to repay its calculation. Leave the CPU-only cutoff if GPU calculation costs more than it saves.

The coordinator publishes a monotonically improving, source/policy-bound cutoff from durable Top-100 evidence. A stale lower cutoff causes extra work and remains safe. A cutoff that later decreases because verification disqualifies candidates is different: mark affected score-pruned ranges for replay, or begin a fresh qualification epoch. Do not claim 50 reserves guarantee 50 game-verified worlds. Store cutoff generation and rejection reason so this recovery is possible. Pruned ranges cannot be reused under changed scoring or eligibility without reconsideration.

### 5.4 Optional deeper ports, driven by profiles

If GPU survivors overwhelm CPU continuation, profile the **survivor-conditioned** population. The 75,666/s input baseline includes cheap rejects and cannot stand in for this rate. Consider mansion climate predicates, biome sampling, or batched center scoring one at a time. Floating-point code needs threshold-boundary tests and conservative CPU fallback; fast math or changed noise cannot silently alter acceptance.

A further experiment may cache a pure low32-dependent raw predicate: an exhaustive one-bit table would occupy 512 MiB for 2^32 keys. This is valid only after proving that exact predicate has no upper32/biome dependence and pinning policy/provider/geometry. Table construction cost, random access and expected reuse must beat direct computation. Never use it to collapse distinct 64-bit seeds. It is optional, not a prerequisite.

## 6. Transport that does not erase GPU gains

Frame v1 has a 24-byte input and a 24-byte verdict per seed, before facts and header overhead. At a hypothetical 100 million inputs/s, those two sections alone represent **4.8 GB/s of logical traffic**; the exact host/device traffic depends on which sections are echoed. At 600 million/s it is 28.8 GB/s. These are arithmetic scenarios, not achievable rates. They invalidate a seed-only survivor-bandwidth calculation for the present ABI.

After the v1 parity scaffold, introduce **personal frame v2** before claiming high-throughput screening:

- Send deterministic range/run-key/policy descriptors rather than a seed array for every rejected input. Manifest-seed mode uses an explicit bounded list.
- Generate the original indices/seeds on device. Return survivors with original indices and source-bound seed identity; prove index coverage separately from candidate payloads.
- Encode dispositions in bounded bitmaps or runs, with explicit unknown/error/overflow states and per-reason counts. If using two bits/input, 100 million/s is still 25 MB/s of disposition data; include it in transfer/hash costs. Range counts alone are not a substitute for detecting missing/duplicate indices.
- Version endianness, enum values, coordinate widths, completeness, checksums, lengths and device/compiler identity. Retain v1 readers; no in-place reinterpretation.
- Start with bounded ping-pong pinned buffers and non-default streams; recycle a slot only after both copy completion and its host consumer release. Verify actual overlap with events/timelines. Pinned memory and async calls do not by themselves prove concurrent execution. [NVIDIA CUDA 12.9 best practices](https://docs.nvidia.com/cuda/archive/12.9.1/cuda-c-best-practices-guide/index.html).
- Size against worst-case all-survivor output. Overflow must deterministically subdivide/retry or fall back, never drop a tail. Reserve worst-case capacity before launch.
- Bound GPU allocations, pinned buffers, unpinned CPU queues, temporary encodings and pending durable outputs separately. Benchmark batching against launch overhead, CPU latency and replay cost.

Separate the GPU microbatch from the durable receipt group and scheduler lease. A starting experiment can keep v1 microbatches at 16,384, group up to 2^20 completed inputs per receipt, and lease 2^24 indices. These are tunable initial values, not production defaults; split early for byte/time limits. Coalesce contiguous reject-only coverage in the ledger. At one receipt per 2^20 inputs, a trillion inputs produces roughly 954,000 receipts before further coalescing, so metadata size itself must be budgeted. Never keep an unbounded in-memory set of every batch acknowledgement.

## 7. The custom database: what to save and how

Build a **personal search storage layer** with a documented schema and immutable segments. The `.seedcat` name can refer to its versioned manifest/segment set; it need not mean a new handwritten transactional database engine or one endlessly rewritten file. There is no public serving index in this scope.

### Data retained

| Data | Representation and purpose |
|---|---|
| Run identity | Resolved personal policy, RNG mapping, index domain, source/build hashes, toolchain, predictor version, hardware and retention/pruning mode |
| Coverage/progress | Durable nonoverlapping range receipts, attempt/fence, stage completion, counts by rejection reason, cutoff generation, digest and referenced segments |
| Evaluated candidates | Full64 identity, original index, complete rank tuple, chosen/refined center, score components, actual retained structure/biome/variant witnesses, coverage/unknown status and evaluator provenance |
| Candidate history | Fully evaluated candidates emitted by the approved evaluator, including displaced Top-100 records; deduplicate content while retaining evaluation/run identity |
| Top-100 | Rebuildable ordered view with Top-50 and 50 reserves, source generation and exact ties |
| Verification | Separate game-verification status/evidence; predictor success is not game certification |
| Rejects | Compact reasons/range coverage and enough source identity to replay; no full world record per rejection |

Preserve factual counts/coordinates exactly. Do not clip counts to UI maxima, quantize rank distances, fit unrestricted coordinates into int16, or treat a biome mask as complete witness evidence. Missing evidence remains unknown. If later rescoring needs facts never evaluated, reevaluate that seed; keeping a selected-center record does not preserve every alternative center's facts.

### Storage layers

1. **Local control database:** one connection-owning SQLite writer per host for leases, receipts, segments and index generations, using FULL durability and a tested runtime containing the WAL-reset fix. Inspect the actual runtime, not just the system CLI. SQLite documents fixes in 3.51.3+ and selected backports; use a supported patched build. [SQLite WAL and fix details](https://www.sqlite.org/wal.html).
2. **Hot evidence segments:** bounded, append-written binary/Arrow IPC segments on local SSD, explicit schema/checksums and variable-length evidence sections. Trial target: 16–64 MiB per sealed file, with a timer flush so sparse candidates do not wait indefinitely. Benchmark the size; receipt metadata can refer to multiple logical batches in a segment. Use uncompressed or fast compression only if measured CPU/write savings justify it.
3. **Cold analytical files:** optional background Parquet/Zstd compaction for candidate history, queried with a pinned DuckDB reader. Keep it off the acknowledgement path and avoid rewriting the entire corpus for each arrival. Arrow is a columnar representation, not a transaction manager; the manifest owns publication/recovery. [Arrow format](https://arrow.apache.org/docs/format/Columnar.html).
4. **Small exact query view:** keep Top-100 and selected metadata in SQLite initially. Consider source-bound mmap indexes only if personal-history queries require them. A bespoke engine must beat this matched workload and pass the same recovery tests before replacing it.

The existing RealmStore remains the oracle and initial one-device sink. Introduce external evidence segments behind a new store adapter only when needed, in a fresh run root. Do not silently mutate the existing personal run format or attach GPU code to live state.

### Crash-safe commit order

1. Reserve disk and queue credits before accepting a batch; bind run/range/attempt/fence and expected input domain.
2. Compute, validate coverage/outputs, finish required CPU continuation, encode candidate payload once, and compute its digest.
3. Write an owned temporary segment, flush userspace buffers, fsync the file, then rename to an immutable final name on the **same filesystem** and fsync the parent directory. Verify actual filesystem durability behavior.
4. In one SQLite transaction, publish segment references, candidate index entries, consumed work/budget and completed range receipts. Reject stale lease generations; duplicate completion is a no-op only when identity and digest agree. Conflicting retry evidence is an error, not an overwrite.
5. After durable transaction success, return completion acknowledgement and update the committed Top-100/cutoff view. A durable-spool receipt may transfer ownership earlier, but it must be explicitly distinct from final evaluated-range completion.
6. Replicate immutable segments and manifests asynchronously, recording remote checksums/receipts. Distinguish local durable completion from remotely protected completion. If whole-disk-loss survival is required, require the replica receipt before the stronger acknowledgement.
7. Compaction writes and validates new files, publishes a new manifest transaction, then retires old files only when no reader/checkpoint/replica needs them. Leave enough disk for both generations. Never delete unreplicated evidence to keep GPUs busy.

Recovery: pre-transaction files are harmless orphans to reconcile; a committed manifest referencing a missing/corrupt segment is a hard integrity failure. A lost network acknowledgement leads to an idempotent retry. An incomplete temporary segment is not progress. Reconstruct heaps from durable facts, then resume only uncompleted ranges. Checkpoint SQLite through its supported backup/recovery path; copying a live main DB without its WAL is not a backup.

## 8. Explicit capacity model and backpressure

There is always a limiting stage. The objective is **no avoidable storage stalls at the measured sustainable rate, bounded backlog, and no lost acknowledged work**, not a promise that an arbitrarily fast GPU can never wait.

For each host define:

- `G`: raw GPU inputs/s across enabled devices.
- `p`: fraction needing CPU continuation after GPU filters.
- `C`: measured CPU continuations/s on that survivor population.
- `q`: fraction of raw inputs emitted as archived evaluated candidates.
- `B`: measured average serialized candidate bytes, with worst-case allocation bounds separately.
- `W`: sustainable physical storage bytes/s with fsync, compression and concurrent compaction included.
- `A`: measured write amplification; `M`: receipt/index/replication-spool write bytes/s.

The pipeline needs `G*p <= C` and `G*q*B*A + M <= W`, plus measured transfer/network limits. Initial operating target: no more than 70% of each measured downstream sustained capacity, then tune from tail latency and bursts. This headroom is a proposed operating margin, not a measured result. Use backlog age as well as average rates; expensive rare survivors can dominate p99.

**Illustration only:** at 100M raw inputs/s, `p=10^-4` sends 10,000 continuations/s to CPUs. A host sustaining 2,000/s can support at most 20M raw/s at that pass rate, or initially 14M/s with 30% headroom. Faster disks cannot solve that CPU mismatch. Separately, if `q=10^-6` and `B=32 KiB`, candidate payload is 3.28 MB/s and about 283 GB/day before amplification/metadata. Neither probability nor size is established by the one-survivor CPU benchmark.

Saving 32 bytes for every input would require 3.2 GB/s at 100M inputs/s and 32 TB per trillion inputs before overhead. A single 1-TB disk does not support that campaign format. Compact rejected ranges plus candidate history are the recommended policy.

Use credit-based admission tied to host bytes, CPU slots and disk reservation. Proposed thresholds: reduce dispatch at 70% queue occupancy, stop new leases at 85%, resume below 50%; emergency limits leave room for already-in-flight worst-case output. Configure bounded retries and lease expiration. Size a disk spool from `arrival_bytes_per_second × allowed_outage_seconds`, capped by verified free space after WAL, compaction, replica and recovery reserve. If the cap is reached, pause emission; do not change floors/cutoffs, drop candidates, weaken fsync or spill without limit.

Track raw inputs/s, GPU survivors/s, CPU completions/s, archive records/s, durable completed inputs/s, bytes at each boundary, p50/p95/p99 stage latency, queue age/bytes, CPU/RAM/pinned memory, GPU spills/utilization, disk fsync/throughput/write amplification and replica lag. Final campaign time is `inputs / sustained durable completed inputs/s + final drain`, using measured personal-only conditions.

## 9. Two-host coordination and exact Top-K

Assign globally nonoverlapping finite index ranges from one immutable sequence manifest. Lease generations fence stale workers; expiry alone does not prevent a late writer from completing a range. Persist assignment/receipt state and retry the same deterministic range. Preserve range end at 2^64 without signed-integer truncation, and the 2^32 bound for sibling streams.

No host opens another host's SQLite WAL over NFS/SMB. Use a narrow coordinator API or transfer sealed segments/receipts; SQLite WAL requires host-local shared memory. Local storage is authoritative for local durable progress, and the coordinator records its acknowledged ownership. Avoid concurrent unfenced coordinator failover; begin with one active coordinator and tested manual recovery. [SQLite concurrency documentation](https://www.sqlite.org/wal.html).

Merge node results by full64 seed and the exact CPU total order, retaining the best representative per world. With identical policy/order and unique seed partitioning, the union of local Top-100 sets contains the global Top-100; verify this with an independent full-sort oracle. Candidate history retains other fully evaluated outputs. Do not combine different scoring/evidence epochs into one pruning threshold.

Scale each host independently through 1 → 2 → 4 → 8 GPUs, then run both together. Allocate work by observed completed throughput rather than 50/50 by GPU count or assumed 4:1 by CPU cores. Start with throttled local continuation. If an imbalance persists, compare transferring compact source-bound survivor batches to spare CPUs on `8Socket`; acknowledge remote ownership durably, bound retries/spool, and benchmark actual network capacity before enabling it.

## 10. Implementation steps, ownership and gates

All new paths below are **proposed**, not existing commands or capabilities. Coordinator-owned shared contracts prevent overlapping edits. After approval, implementation may be assigned in isolated snapshots according to AGENTS.md, with explicit task-scoped commands/dependencies and Gemini High if used. No workers have been assigned implementation now.

| Step | Work and proposed files | Dependencies / owner | Exit criterion / complexity |
|---|---|---|---|
| 0 | Confirm personal-only scope, Top50/reserve50 mode, archival policy, disk/network and recovery objective; run existing host inventory after access | User hardware access + Codex | Resolved recorded configuration, no speculative host defaults; small |
| 1 | Freeze source/config/native identities, CPU goldens, representative positives/rejects and restorable run; reconcile score/floor prose | Codex; existing seeds/config/native identity and reference artifacts | Isolated restore and fixed-work oracle; medium |
| 2 | Personal-only stage profile on both hosts, including full heap and GPU-survivor-like CPU cohorts; reuse `scripts/profile_native_stages.py` but review its existing ≤36-thread guard before adapting to these hosts | Step 1; performance owner | Stage times, pass fractions, candidate byte distribution and host-local writer baseline; medium |
| 3 | CUDA build/smoke and v1 seed/placement kernel; proposed `native/gpu/CMakeLists.txt`, `seed_map.cu`, `raw_placement.cu`, `runtime.*`, `src/seed_search/gpu/cuda_device.py` | Steps 0–1; GPU owner | Real device execution plus exact CPU-vector parity, bounded failure behavior; medium/high |
| 4 | CPU reference for safe raw rejection and refinement-wide upper bounds; contract extension under `docs/gpu/`, focused `tests/gpu/` fixtures | Steps 1–2; numerical owner, shared ABI Codex-owned | Proof plus exhaustive-small/differential oracle comparisons; high |
| 5 | Personal v2 range protocol, async runtime, credits, bounded all-survivor overflow handling; proposed `personal_frame_v2.py`, `scheduler.py`, native runtime | Steps 3–4; GPU/transport owner | No index loss/duplication, measured transfer/hash/compaction and recovery; high |
| 6 | Personal store adapter, segmented candidate history, manifest/receipt ledger, idempotency, optional compaction; proposed `realm/segment_store.py`, `realm/campaign_ledger.py`, `tests/test_personal_segment_store.py` | Frozen Step 4 interface; storage owner; can parallel Step 5 | Matched outputs versus RealmStore, fsync/crash/disk-full/corruption tests; high |
| 7 | Integrate one GPU with original CPU continuation; later add trusted continuation API only if duplicate CPU preflight matters | Steps 5–6; Codex integration | Durable end-to-end improvement at identical fixed personal workload and bounds; high |
| 8 | Add and measure CPU refinement-safe pruning, then GPU bound/filter port; deeper climate/biome ports only for measured bottlenecks | Steps 4, 7; numerical/GPU owners sequential shared-file edits | Exact Top100 parity with unpruned oracle, ties/recovery and meaningful speedup; high |
| 9 | Scale one host, then both; NUMA affinity, per-host caps, distributed leases and cutoff epochs | Steps 7–8; fleet owner | Recovery and throughput gates at every device count; high |
| 10 | Approved sustained qualification, restore drill, bounded personal canary, final campaign sizing | Steps 0–9; Codex independent acceptance | Signed-off measured resource plan and rollback; medium/high |

Critical path: policy/inventory → reference → one-device parity → proven filters/protocol → durable integration → useful speed → scaling. Storage/recovery can be developed in parallel with CUDA after interfaces are frozen. A broad GPU noise port is optional and likely the largest numerical-risk component; do not make it an unexamined prerequisite. Resource demand is engineering effort and target-host profiling access; no credible completion-date or fleet-speed estimate exists before Steps 2–3.

## 11. Validation plan

### Correctness and pruning

- Reuse CPU_REFERENCE_VECTORS, existing GPU frame tests, personal reserve tests, native refinement parity and recovery tests. Add tests only for new contracts/behaviors.
- Cover signed extrema, negative regions, modulo arithmetic, exact RNG outputs, low32 siblings, 2^32/2^64 range ends, floor-divide-by-eight and half-open edges.
- Compare the complete ordered Top-100 and candidate semantics against an unpruned CPU evaluation of the same finite domain. For pruned runs, an intentionally smaller archive is expected; every discarded seed must have a valid bound below the applicable cutoff.
- Include positive, sparse/dense, tied, pending, variant, border, maximum-score and center-moving cases. A seed rejected by a representative-center bound but rescued by refinement is a required adversarial fixture.
- Exercise an empty pool and an oversubscribed full pool. Synthetic/high-survivor fixtures test correctness/stress, not natural discovery rate. Use separately labeled representative fixed workloads for speed.
- Historical unknown stronghold/biome/game coverage remains unknown. GPU/CPU agreement does not establish real-game recall or certification.

### Durability and failure

Inject process termination at temporary write, fsync, rename, directory sync, manifest commit, acknowledgement, replication and compaction boundaries. Test stale leases, duplicate/changed retries, device reset, truncated frames, bad lengths/checksums, full queues/disks, coordinator restart and network partition. Recover all acknowledged candidate evidence and work/budget accounting; replay only unacknowledged work. Test backed-up manifest plus exact referenced segments in an isolated restore. Process-kill testing alone is not proof against whole-device power loss.

Test cutoff rollback/verification invalidation explicitly: either re-evaluate affected score-pruned ranges or label the new epoch incomplete. Keep old files until replacement is verified and required reader/replica roots release them.

### Performance and resource envelope

These are proposed future budgets, not authorization to start them during planning. Begin with ≤100,000 fixed inputs per arm, three matched repetitions and saved boundary/positive corpora; no unbounded discovery job. Initial one-device smoke: ≤10 minutes wall time, ≤4 GiB new host memory, ≤2 GiB device allocations, ≤2 GiB new output, and the v1 transport limits. Adjust only after measured worst-case sizing and approved inventory; those initial caps may intentionally constrain peak speed.

For useful-throughput trials, compare the same personal policy, population, scoring/refinement, retention and durability, with empty and full pools separately. Run kernel-only, CPU-only, writer-replay and complete-pipeline measurements. Record cold/warm startup, compiler flags, thermals and concurrent host load. Use confidence/variation from repeated runs; no gain smaller than variability counts as an improvement.

After single-device gates, propose a separate bounded 1/2/4/8-device trial allocation and then a two-host allocation. A final sustained run should cover at least an hour and repeated receipt/checkpoint/compaction cycles within an explicit input/byte cap. Failure to fit that cap requires a revised plan, not unlimited runtime. Confirm stable queues, bounded disk peaks, zero lost acknowledged work and no changed output semantics. Use storage replay at a proposed 1.5× measured target ingest rate as a headroom test, with identical durability and concurrent compaction; reject overload safely if capacity is insufficient.

Do not run public catalog workers, public query benchmarks or server add-ons as part of these performance tests. Do not publish the resulting number as a rate for any other search mode or center policy.

## 12. Operational runbook after implementation approval

1. Inventory both hosts, resolve `compute-host` disk size, select local data roots and record free-space reservations. Pin the supported CUDA/driver/compiler environment.
2. Restore the frozen personal source/reference in an isolated workspace; build CPU and `sm_70` artifacts; check identities and CPU/GPU fixtures.
3. Resolve the exact personal configuration and seed domain; set `catalog_root=None`, capacity100/winners50, strict floors, current refinement and bounded candidate-history policy. Write immutable run manifest and exact input budget.
4. Select tested GPU/CPU/buffer/receipt settings from one-device qualification. Start storage/ledger first, then CPU continuation, then GPU dispatch.
5. Start one bounded canary and verify completed coverage, candidate identities, Top-100 and restart. Scale only through previously passed host/device gates.
6. Observe downstream credits and backlog continuously; throttle GPU intake when continuation, durable writer or replica spool is saturated. Do not count launched inputs as completed inputs.
7. Seal/replicate candidate segments and compact independently under reserved CPU/I/O limits. Periodically validate a sample of restored records against the pinned CPU oracle and reconcile ledger coverage.
8. On orderly pause, stop new leases, finish or checkpoint owned bounded work, durably commit, publish the current Top-100 view and snapshot the manifest. On crash, recover from receipts and reissue only eligible incomplete ranges with new fences.
9. On final drain, reconcile nonoverlap and total input coverage, finish required replication, rebuild exact Top-50/reserves from durable records and export the personal dossier with prediction/verification distinctions.
10. Report measured personal-only durable throughput, stage/transfer/write costs, total storage, recovery evidence, winner/reserve counts and limitations. Start separate game verification only when authorized.

## 13. Review conclusions and remaining decisions

Codex's source review rejects these shortcuts: treating raw placement as viability; extrapolating CPU raw-input throughput to hard GPU survivors; using the representative center to prune refined candidates; sharing SQLite WAL across hosts; acknowledging before durable evidence; postponing all persistence until campaign end; assuming eight V100s have one shared memory pool; and declaring small seed-ID transfers prove the whole pipeline cannot bottleneck.

The recommended decisions are Top50/reserve50 with safe pruning, preserved evaluated-candidate history, local durable segment writes, patched SQLite coordination, optional background standard-format compaction, and per-host measured rate control. This retains the useful “custom database” design without making a new database engine the first engineering dependency.

Still needed before implementation: actual host access/inventory, `compute-host` disk capacity/type and free space, network measurements, recovery objective for complete host/disk loss, frozen personal policy/contract reconciliation, independent Gemini High critique when the same account is available, and approval of the concrete implementation/resource scope. None prevents reviewing this plan now. No fresh GPU performance or fleet qualification is claimed.

## 14. Checks performed for this planning deliverable

On October 30, Codex reran `.venv/bin/python -m pytest -q tests/gpu/test_gpu_frame_adapter.py tests/test_personal_reserve.py`: **37 passed in 4.34 seconds**. These exercise the existing frame/fake-device and personal reserve behavior; they do not test the proposed CUDA kernels, new upper bounds, segmented store or actual V100 performance. Local Markdown references and fenced-block pairing were checked. Source inspection confirmed the refined-path cutoff occurs after `nb_refine_impl`, while earlier cutoff branches are guarded by `!refine_centers`.

Workspace reconciliation found branch `main` with 423 preexisting dirty/untracked entries, no running Antigravity workers and a quota pause. Unrelated source/runtime work was preserved. This task adds this plan, links it from host readiness, and appends a planning checkpoint to the handoff; no algorithm, database, service or campaign was changed. Independent plan critique remains outstanding, so this is a reviewable draft rather than an implementation-ready approval package.
