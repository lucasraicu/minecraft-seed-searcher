# Workstream X (Codex): multi-machine launch, polish, evidence scripts, remaining guards, write-up

Part of [FIX-PLAN.md](FIX-PLAN.md). Read that first for the shared rules, the identity contract, file ownership and
the heavy-job lock.

- **Worktree:** `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70-codex`, created from the plan commit.
- **Branch:** `seed-search/bedrock-26.70-codex`
- **Scratch:** `/private/tmp/codex-2670/`
- **Builds:** this worktree needs its own built modules and private build. Build them there, under the heavy lock,
  using RESULTS.md §10 with `SEED_SEARCH_BEDROCK_PROFILE=26.70`. Workstream C's build changes reach this branch only
  at integration.
- **Workers:** Codex may hand items to Gemini High workers through `antigravity-workers`. The rules are in
  FIX-PLAN.md. Ownership, the lock and the acceptance criteria are unchanged, and Codex reviews and commits.
  - X1 to X4 are independent and suit separate workers.
  - X5 depends on X3's regenerated fixtures.
- **Baselines:** read-only, from `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/runs/bedrock-26.70/baseline-2026-12-10/results/`
  once workstream C publishes them.

## X1. Multi-machine launch: A5 (#1, #10 shard part, #2)

**Owned files:** `scripts/shard_campaign.py`, `scripts/merge_runs.py`, new
`src/seed_search/realm/campaign_manifest.py` (manifest and launch check), `tests/test_shard_campaign.py`,
`tests/test_merge_runs.py`, new `tests/test_2670_campaign.py`.

**Campaign manifest** (small, versioned JSON), written once by `shard_campaign.py`. It records:
- the git commit and a content digest of `src/`, `native/` and `vendor/`
- the resolved config and game pins
- the seed sequence and run key
- the partition
- the expected identity

**Per-worker launch check, run before any range is leased.** Each worker resolves its own checkout, interpreter,
output and build folders. It verifies:
- the Python and extension files actually loaded
- compiled source identities and the private sidecar
- the binary digest
- that OpenMP loads when threads > 1
- that the source digest matches the manifest

Read identity fields from the build sidecar and `realm/native_identity.py`; don't hardcode them, because workstream
C's rebuild changes build paths.

**Scripts:**
- Under 26.70, default to preset `dynamic2048`. 26.52 defaults stay unchanged.
- Add `--native-build`. 16384 is the iMac batch default, and explicit host, thread and batch overrides stay.
- Generated scripts and printed commands use the worker's `"$PYTHON"`, including the merge command.

**Merge:**
- Check the manifest, the profile and exact interval coverage.
- Old 26.52 identities without a profile field are still accepted.
- Define how an existing aggregate stays compatible.

**Tests:**
- A two-shard run through the generated scripts across a boundary containing index 1,416,783. Seed, center, score,
  radial key and coverage must equal a single run.
- A small-K run with a nonempty reserve.
- Refusals: mixed profiles, stale same-profile code, wrong Python or checkout, a serial build with threads > 1, and
  overlapping or missing coverage.
- **Do not edit `tests/conftest.py`.** New 26.70 cases go in `tests/test_2670_campaign.py`, which is not on the
  skip list. Workstream C removes the old file from the skip list at integration.
- Make the cases in `tests/test_shard_campaign.py` profile-aware now, so they pass once un-skipped.

**Build instructions (#2):** write the text, but in `CODEX-WORKSTREAM-NOTES.md`, not RESULTS.md §10 (see X5). On
macOS, export `ARCHFLAGS` for both packaged builds; give separate Linux steps; use a host-local OpenMP path.

Remote hosts stay unqualified until their own launch check and a comparison pass on that host.

## X2. Finalist polish: B1 (#13)

**Owned files:** new `scripts/polish_finalists.py`, new `src/seed_search/realm/polish.py`, new
`tests/test_2670_polish.py`.

A standalone script, so `realm/cli.py`, which belongs to workstream C, is not touched.

- **Input:** a run or a merged aggregate, read-only.
- **Population:** the published winners plus reserves (up to 100). The output says so and does not claim
  campaign-wide optimality.
- **Method:** each seed is evaluated with the run's own policy and full structure inventory, over the full legal
  8-block grid, with production eligibility and tie order. Python is the reference evaluator.
- **Output:** `polished.json`, with source identity, raw rank and policy. Raw files must be unchanged.
- **Acceptance:** on all 29 rehearsal seeds, match the exhaustive grid: 393 → 396, 370 → 374, and the three
  tie-break-only improvements. Use the rehearsal run read-only from
  `/private/tmp/claude-502/s/218874244484/scratchpad/rehearsal/`, or the baseline results.

## X3. Evidence scripts: B2 (#12, #11)

**Owned files:** `scripts/bedrock_26_70/score_verification.py`, `score_physical_check.py`, `compare.py`,
`compare_models.py`; regenerated outputs under `fixtures/bedrock-26.70/{verification,physical-check,paired-check}/`;
new `tests/test_2670_evidence.py`.

- "Unknown" carries through comparisons, counts, denominators, summaries and wrong-site lists.
- Match old and new results on stable keys: version and seed, dimension, structure, origin, and occurrence number
  for repeated temple requests.
- Check the lengths, dimensions and coordinates of all parallel arrays, and reject missing or duplicate reports.
- **Physical scorer:**
  - accepts only an explicitly declared skipped tail (4 of 64)
  - marks zero-hit sites inconclusive where the method failed its positive controls (0/2 wrecks detected),
    including the four dropped wrecks
  - keeps raw hit totals identical
- `compare.py` and `compare_models.py` read only the hash-selected batches, and check model-probe output lengths.
- **Tests:** malformed, reordered and truncated replies.
- **Regenerated fixtures:** raw totals must be identical, and only the listed derived labels may change. List every
  changed field in the notes.

## X4. Remaining guards and UI: B3 (#5 rest, #10 UI part)

**Owned files:** `src/seed_search/catalog/**`, `scripts/count_pilot_api.py`, `scripts/build_count_pilot.py`,
`src/seed_search/realm/caves.py`, `src/seed_search/realm/verification.py`, `src/seed_search/web/server.py`,
`web-ui/**`, new `tests/test_2670_guards_rest.py`.

- **Require 26.52** in both catalog refinement worker providers, automation enrichment, and the count-pilot loader
  and builder. Do this before any lease or publication.
- **`caves.py`:** labels follow the active profile.
- **UI:** BDS verification messages and controls follow provider availability. The adapter is off under 26.70, so
  verification shows as unavailable, not "verifying 1.26.70.3".
- **JS tests:** run `npm ci` inside this worktree's `web-ui/`. Do not link to `main`.
- If a guard needs a change in a workstream C file, stop and write the request in the notes instead.

## X5. Write-up (Phase 3)

**Owned files:** `reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md` (all sections except §10 and the C-side
notes), `fixtures/bedrock-26.70/README.md`, `CODEX-WORKSTREAM-NOTES.md`.

**Coverage table:**
- Y 160 was missing from the first paired survey, but has 15 observations across 8 seeds in verification.
- Never checked in game: ocean ruins, igloos, swamp huts, trail ruins, the treasure-bastion type, full building
  footprints, and how many good seeds the early checks drop.
- Generic `temple` answers are ambiguous.

**Seed 195:**
- It gains a predicted ocean ruin where the table moves a beach→ocean border. Leaf labels alone don't identify that
  site's tree path.
- The 400-seed observation stays separate from the 404-seed archive.
- Name exactly which ZIP paths and archive members were compared before saying "no structure changes".

**Score changes:**
- Net changes: eight × 25, two × 40, one × 35.
- Fixed-center replay, Python default grid and exhaustive polish are reported separately.

**Shipwrecks:**
- same-data figures (38/40, 24/32), including 2 wrongly kept
- holdout: 7 of 78 real wrecks lost, on 2 seeds
- physical check: 60/64 requests, 0/2 positive wreck controls detected

**Other corrections:**
- mineshaft and stronghold wording (only trial chambers have the biome check, among these three)
- per-structure tolerances
- the 107/21 Ice-group split
- the 1,021.8 s budget total
- the 27-sites claim gets its inputs or is removed
- 2/15 monuments and 2/14 strongholds not found
- any finalist world check needs a new budget

**Integration:** at the end, put the §10 build and launch text and the X1–X4 summary in
`CODEX-WORKSTREAM-NOTES.md`. Workstream C merges it.

## Commits and status

- One local commit per item (X1 to X5) on `seed-search/bedrock-26.70-codex`. Never merge, rebase onto, or push any
  branch.
- Keep `CODEX-WORKSTREAM-NOTES.md` current: progress, test results, the commands run, and any requests to workstream
  C. Do not edit `CODEX_HANDOFF.md`.
