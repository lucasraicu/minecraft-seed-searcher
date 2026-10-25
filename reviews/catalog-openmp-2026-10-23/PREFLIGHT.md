# OpenMP planning preflight

Read AGENTS.md and CODEX_HANDOFF.md; reconciled dirty Git/workspace/processes.
HEADa5374ea; prior15source/test changes and inherited dirty work preserved.
Personal8918 completed, catalog36961 paused, Vite17880 unchanged. Catalog still
has historical no-accelerator/no-derivation options; do not repin or resume it.
Worker inventory: no active workers and dispatch_pausednull before this submission;
remaining account quota is unknown. Current workeracbde3258a66 is the sole new task.
Initial3626d1ff7d51 failed context-size validation before model launch; source
packet trimmed and retried only after terminal failure. No implementation edits.

Existing source-bound _native is OpenMP enabled; extensionSHAc18610aa8008a27eb130808b18d69099d023771182b55b8c731054883d765f63,
runtimeSHAaf4f16ce7fb34f8e444d328b105adead0b655768e32aadbf438972d8e79f92f6.
18physical/36logical CPUs. No installation or rebuild needed for initial approach.

Additional coordinator findings to resolve with critique:
- CPU budget is process aggregate: _child sets RLIMIT_CPU=ceil(seconds), currently
  world_seconds cap120. OpenMP may consume more CPU per elapsed second. Preserve
  this bound, report CPU vs wall separately, and test controlled CPU exhaustion.
- Effective-team proof cannot rely on omp_get_num_threads outside a team or a
  requested setting. Current bridge has no effective-thread getter. Prefer native
  worker-thread CPU observations during repeated bounded bulk calls on this exact
  loaded binary + source/branch/settings evidence; report observation limits.
  If reliable proof needs new ABI/native rebuild, revise scope rather than replace
  active binaries or invent effective counts.
- Existing coexistence harness starts short personal work when catalog process
  starts; that can miss later dense refinement/OpenMP activity. New shared-profile
  qualification must align/verify actual parallel-batch overlap, using bounded
  benchmark-only barriers, and retain exact personal cohorts/decisions.
- Upstream sampleBiomeNoise uses const BiomeNoise; getBiomeAt/genBiomes use const
  Generator and allocate call-local cache. This is supporting source evidence,
  not complete race proof; stress cold/repeated OW/Nether bulk calls across teams.
- Single-seed private sweep workers claim chunks of seeds, while its nested
  refinement call hardcodes1thread. Do not simply set that sweep to8 and call it
  a parallel catalog optimization. This phase targets point batches first.
