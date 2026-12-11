# Track X engineering notes — Bedrock 26.70 Mansion

Track X uses `seed-search/bedrock-26.70-speedup` in the Codex worktree. Control source is the release
`a7b632f` and the worktree began on its code-identical documentation descendant `9470c4a`.
Codex's plan review is `d178777`. Claude's go-ahead and corrections are `c4cd250`, and the lock used from
this worktree is `3187cfc`. No plain-directory holder or BDS worlds. Scope is the old-rule 26.70 release
until Claude integrates the new rule. Run output is local under `runs/bedrock-26.70/mansion-track-x/`.

## M3a — `1513071`

All four consumers used only the first two scalar calls: `isDarkForestPossible`,
`isMansionDarkForestHumidityPossible`, `sampleBiomeNoiseCore` (all in
`vendor/cubiomes-bedrock/biomenoise.c`), and the Ice Caves climate-column sampler
`ss_climate_column` in `native/bridge.c`. Each now samples the original ordered coordinates directly;
the shift multiply/add and float conversion stay as before. The two dropped scalar samples were at
`(0,0,0)` and their results were unused.

Built both packaged modules and the private 26.70 module with the pinned OpenMP runtime.
`tests/test_bedrock_profiles.py -k 'ice_caves_sampler or fast_ice_caves_scan'` passed 2 tests. The public
native grid returned byte-identical biome IDs, climate values and estimated height on 46,080 cells with
signed coordinates under the release and the candidate
(`6ceccc51e06ef0c00753f1c443b8b45d42ab73454c526f0792eb58cbe8d70d50`). The [1M, 2M) C6 window matched its 3
candidates and all 62 receipt texts, with coverage and execution settings also checked.

## M3b — dropped

The original grid traversal and `dat` tie order remain untouched. Shipwreck, Treasure, Village, Monument
and Mansion are direct callers. Both shipped profiles bypass the helper's Village case on MC_26_50.
The two checked tables have mixed-membership nearest-leaf ties at depth zero, documented in B4 of the
plan review. A generic safe probe would sample full climate and establish the membership of tied nearest
leaves before running the cached grid on ambiguous or positive probes. Claude's M1 already supplies the
proven cheap centre-quart probe for the new Mansion rule. I did not find an additional exact probe with
enough evidence of benefit to justify another classifier path and its per-structure overhead. No M3b
source change or window was run.

## M3e — `0b6619f`

The 26.70 native pipeline has a monotonic 60 s publication deadline after forced startup and after each
successful periodic write. Progress still uses 10 s. 26.52 retains progress-triggered publication.
The tracker still observes each committed candidate and publishes on orderly close. The reader's final
JSON, selection and ranked SQL comparisons are semantic, allowing the existing runtime metrics.

Claude approved the test ownership hunk at `4812b37`. All 11 tests in
`tests/test_2670_leaderboard.py` passed under 26.70, including write-failure repair, resume and the
controlled-clock 10 s vs 60 s check. The [1M, 2M) window matched 3 candidates and 62 receipts.

## M3f — `c876458`

Reused the previously measured deferral after Ancient City. The gate is compiled 26.70 plus v3 plus
survivor retention. The new fixed-cutoff test independently derives both the retained records and each
seed's compact receipt from the full-retention oracle for refined and unrefined evaluation.
The existing cutoff tests and the new tests passed 10 cases under 26.70. The [1M, 2M) window matched 3
candidates and 62 receipts.

## Combined predictor checks

The 26.70 120-seed digest was `132911622e63907aae61aa2bbaadb204cc8f04cb7d10aa9db1d702f3db03bb1c`.
The 26.52 digest was `c7a613e693cf10e8a0cd5ff98108e03f9785e6ac2cfed1b485dc3c763990fb9c`.
Both matched the required baselines. The 26.52 build used a local sparse checkout pinned to `c876458`
and passed the three affected test files (23 passed and 3 profile-specific skips). Full-suite parity is
part of Claude's M4 and was outside the Track X run allowances.

## Independent reviewers

The user requested three Gemini 4 Hydrogen High reviewers. Antigravity listed the exact model and reported
quota available on the existing account. A separate task-scoped instance of the installed worker bridge
used `gemini-4-hydrogen-high --effort high`, a concurrency cap of three, the pinned candidate snapshot, and
the bridge's Seatbelt/no-writes permissions. The existing global bridge configuration was left alone.
Review tasks are `3bc165dfafca` (shift), `95053b2dd1d0` (publishing), and `16ccb97ec759` (Stronghold).

All three Hydrogen jobs finished with the requested model and High effort. No files were changed
and no denied actions were reported. I checked their findings against the actual diff and both profiles'
tests. The shift review correctly caught the required vendor manifest update. Its assertion that M3a
was absent contradicts the four direct replacements it quoted. The terrain sampler already makes
two scalar calls. The publishing reviewer identified the existing optional-progress and failed-run
behavior, which is outside the cadence change. The next deadline follows the last successful publish,
as agreed. The Stronghold reviewer independently confirmed the guarded placement and receipt
reasoning. The new fixed-cutoff test intentionally runs under 26.52 too as a parity guard. The
new stage ordering changes diagnostic pass counts by design. Compact decisions must stay exact.

### Manifest follow-up — `98e7678`

Claude authorized `vendor/backend.json` at `eb7196b`. Updated the sole changed file's hash and added a
reviewed patch record. Both profiles passed `tests/test_avx2_noise.py` (2 each). Neither the compiled
source fingerprint nor the benchmark inputs use this metadata.

## Combined 5M timing and exactness

Candidate source is `c876458` plus manifest-only `98e7678`. The control is `a7b632f`.
Every arm processed [0, 5M) in survivors mode, dynamic2048, top 50 with reserves, batch 16,384 and
34 native threads. No live cutoff activated. The arm order alternated control/candidate and
candidate/control between pairs. Both compiled builds used the same Clang, flags and pinned OpenMP
runtime. Both sides used the same release-trial diagnostic wrapper to measure publisher stalls.
Native times are sums of native batch elapsed durations. “Publish stall” is native-worker idle
time during periodic publishing with undispatched seeds remaining.

| Pair | Wall seconds control → candidate | Native seconds control → candidate | Publish stall seconds control → candidate | Seeds/s control → candidate |
|---|---:|---:|---:|---:|
| 1 | 73.00 → 65.02 | 71.05 → 63.56 | 0.594 → 0.279 | 68,494 → 76,900 |
| 2 | 73.17 → 62.19 | 71.25 → 60.71 | 0.583 → 0.315 | 68,334 → 80,395 |
| 3 | 75.09 → 60.42 | 72.89 → 59.42 | 0.847 → 0.000 | 66,583 → 82,752 |
| 4 | 71.16 → 60.37 | 69.50 → 59.40 | 0.467 → 0.000 | 70,259 → 82,817 |

Median paired changes: wall seconds down **15.08%** (10.93–19.54%), native seconds down **14.66%**
(10.55–18.48%), publish stall down **76.46%** (45.95–100.00%), and seeds/s up **17.76%** (12.27–24.28%).
Publisher service time fell by a median **65.46%** (51.52–83.79%). Each pair was faster in both wall
and native time, so the combined set passed the adoption rule. The four pairs matched candidate
and ranked output semantics, all receipts, and complete range coverage. The 5M figures describe the
old-rule Track X experiment. Claude's M4 supplies the final comparison for the merged new-rule build.

## Live top-five cutoff acceptance

The 20M control and candidate both finished under the same exclusive hold on [0, 20M). Their ordered
five winners, five reserves, selection file and ranked SQL matched each other and the first ten rows
of the uncapped release oracle. The live cutoff activated before completion and finished at 464 in
both arms. Each arm discarded six oracle candidates, all strictly below its own trace's per-batch
cutoff. Both arms happened to discard the same six. Fixed-cutoff receipt equality was also verified
by the native tests, with no reliance on live scheduling for that assertion.

Evidence is in the local `paired-combined/checked.json`, individual run records and cutoff trace JSON.
The shared/paired verification used under 1 GiB of track space and one roughly 18-minute exclusive
benchmark hold. No fallback timing sets, full suites or real worlds ran on Track X.
