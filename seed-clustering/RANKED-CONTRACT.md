# Bedrock 26.70 ranked-family contract v1

This freezes the common interfaces before worker coding. The [plan](COMPUTE-RANKED-FAMILY-PLAN.md) and [decision](learning-review/final/DECISION.md) define sampling, estimates and limits. Use only the isolated release. No change to the full-seed predictor or its terms. No experiment runs at import or through the old CLI.

## Numerical model

Reproduce the private follow-up rank4 column zero separately (MC_26_50 placement as in the archive, binary32 table and theta for reproduction). Candidate uses the packaged 26.70 placement profile and the same ten groups, probabilities and surplus points as the prototype. Keep the original grid unless the plan's paired comparison changes it. Both axes use 31 centers, step 64, origin −976 or −960. Bounds are half open. Window membership uses unscaled Overworld positions and Nether positions multiplied by eight. A deterministic row-major first maximum breaks center ties. Stable log mean over all 961 centers. No mass means negative infinity. No upper information enters a ranking.

Group order is man, out, vil, mon, city, pool, ship, port, fort, bast. The prototype's independent pool is for reproduction. In the candidate each shared position generates exactly one of desert (.11), jungle (.028), hut (.0037), basement igloo (.0196 on eligible slots only, modeling the original .0098 marginal with a half draw), or none. Apply the original point caps and desert floor after allocation. Use the existing basement RNG. No silent clipping at 63. Use binary64 tables indexed by count through 200 and shared (total, basement) through 64. Assert capacities. Sum log terms in the order above, then add theta times the Nether extras and the stronghold log term. Detailed mode includes the archived 48 village simulations with static starts and the Nether viability, proximity, treasure and palette opportunity calculations. Cheap mode retains raw fortress/bastion counts, static strongholds as a soft bonus (0/0/30/50 points at 0/1/2/3+), no stronghold floor, village simulation, biome, palette or bonus work. Cheap approximations never exclude a family from uniform selection. θ=.03, A=.04, B=.03 with village ×.5 and monument ×1.5 log terms, C=.05 with mansion ×1.5 log term. Quantize once to signed int32 by nearest-even of log score ×1,000,000. INT32_MIN reserved for no mass. Fail on overflow. Descending key, ascending unsigned ID. All probabilities are heuristic. Keep full-precision diagnostics separate.

## Interfaces in seed_search.clustering

- Worker 1 owns a separate native/ranked/ build and rank_native.py. Provide rank_native.score(ids, *, detailed, threads=1, origin=-976, variant='base', diagnostics=False) accepting a one-dimensional NumPy uint32 array. Return a NumPy int32 key array, or (keys, diagnostic data) on request. Accept variants base, A, B, C and prototype. Support bounded batches, a fused full-reference multi-variant pass and reporting raw features for parity. Use an independent native table implementation or consume the frozen tables below. Build explicitly outside timed paths and hash source, flags, inputs and library. No evaluator rebuild from ranker imports.
- Worker 3 owns rank_reference.py and rank_analysis.py. Provide rank_reference.tables(variant='base') returning two contiguous float64 arrays (10,201) and (65,65), pool handled separately, unweighted by the variant B/C multipliers which apply at scoring. Provide independent reference scoring from raw placements and RNG inputs. Document diagnostic shapes. Use the stable scale above. Worker 1 may use the tables in production but local native smoke tests must run independently with fixtures. Worker 3 implements the plan's paired statistics, costs, exposure-aware fit, promotion, blind validation and economic rules. Use random.Random(267003).choices on 32 whole pairs, 100,000 replicates, nearest-rank lower percentile (sorted index 2499), with zero-denominator draws set to zero. Missing data or a nonpositive observed denominator cannot pass. Treat an unresolved ≥600 decline conservatively.
- Worker 2 owns ranked inventory, campaign scheduling, storage, discovery ledger and recovery. Accept a score callable as above. Keep original keys until selection. Reserve preliminary code 0, use a monotone quantizer and regenerate cutoff bins. Persist signed int32 detailed keys, never sort unsigned score bits. Keep campaign SQLite authoritative and learning.sqlite derived. Expose testable stage functions, with no automatic chaining. Use a separate private output root outside runs for fixed manifests, storage, timing and blinded results. Use existing writer lock and one namespace for all real campaign reservations. Freeze selects before exposure, use committed prefixes only. CPU windows must isolate strata and policy membership.
- Codex owns the integrated adapters, qualification harness, phase gate checks, manifests, regression and operator evidence. Exercise local test fixtures only during implementation. Run the real acceptance protocol on compute-host.

## Reproducible independent inputs

Use keyed-mix32-v1 with key 267020261220 for qualification and pilot lower candidates. Reserve disjoint raw intervals [0,2²³) and [2²³,2²⁴) for the two reference blocks. Start the pilot at 2²⁴ with its immutable exclusions and keep advancing until 32 eligible blocks are filled. Use a separate full permutation starting at zero only if approved gates pass. Use archived timing cohorts separately. The 4,096 parity IDs include the distinct historical positives used for capture and deterministic archive background IDs in file order, skipping duplicates. Record final hashes before comparison. Use independent domain-separated seeds for control draws, upper schedules, audits, promotion pools and allocation. Freeze eligible rosters, schedule identities, artifacts and receipts before corresponding outcome access. No retries outside an existing allowance. Any unverified integrity, coverage or cost claim blocks advancement.

## Reproduce lower-only qualification

These commands describe the bounded experiment. They grant no search or repeat budget. Work from a manifest-checked Linux source directory with its own pinned environment, the matching predictors and the ranked library built by `native/ranked/build.py`. Use the [Linux runbook](26.70/RUNBOOK.md) for isolated fixture roots and prerequisites. Keep the live reservation namespace separate. Check `batch check`, loaded files, available space and CPU affinity. The saved archive directory adjacent to the experiment root is `logs/rank-depth-dec20`. The experiment root contains `fixtures` with the three private inputs bound by `scripts/rank_evidence.py`. The code below uses a new absolute subdirectory `$out` inside that root. Keep raw IDs on the SSD.

```bash
export OMP_DYNAMIC=FALSE OPENBLAS_NUM_THREADS=1
runner=(taskset -c 0-47 "$py" -IB -X cpu_count=48)
"${runner[@]}" -m pytest -q -p no:cacheprovider
CC=clang "${runner[@]}" scripts/check_cache.py
"${runner[@]}" scripts/rank_parity.py "$out/../fixtures"
measure_rank() { "${runner[@]}" scripts/rank_benchmark.py "$out" "$@"; }
measure_rank historical 0 0
for fraction in 5 10; do
    measure_rank memory 0 "$fraction"
    measure_rank compact 0 "$fraction"
    measure_rank audit 0 "$fraction"
done
measure_rank compact 1 5
measure_rank compact 1 10
measure_rank reference 1 0
measure_rank audit 1 5
measure_rank audit 1 10
measure_rank freeze 0 0
```

Run with shell error checking. Check the exit, receipt and release hash for every command. A started marker without a receipt requires investigation. Preserve partial input, elapsed costs and errors. Each timing uses a fresh child from interpreter startup to exit, after the outer manifest check. CPU includes all native threads. Storage timing includes persistence and checksums. Readback, exact regeneration and the independent reference are separate. A compact group contains exact per-block survivors in descending signed-key and ascending unsigned-ID order, and two-byte codes in permutation order. The top summary uses a joint simulated and static stronghold term with the separate village term flagged missing. One-percent rescoring uses the stored IDs alone. The regeneration list is saved privately and its digest checked against an independent selection before scoring recovery is credited.

A null choice closes the technical gate. Otherwise use only the frozen percentage for the second compact block and audit, with the separate second unfiltered reference. Review the three changed models independently. No result opens a campaign. A real search also requires the complete release-specific qualification and subsequent evidence gates in the plan.

## Phase 7A and the Phase 6 comparison

The Phase 5 screen passed. Before 7A exposure, retain the original rank order and draws, including any no-mass family in the lowest band. Keep the sentinel in storage. For fitting only, bottom-code these values to the lowest finite detailed key among ranked training families and report their count. An initial roster check rejected this case before any 7A reservation. The corrected check verifies the original rank, ID and stored key without substituting families. Charge the initial check to development of this cohort.

For the 42,949,672,960-evaluation planning horizon, compare the approved broad example of 16,384 families at 2,621,440 uppers with the best available pilot alternative at the same allocation. Count unused families in each observed rank band after pilot and 7A. Neither source receives credit beyond the best fresh band supported at the same prefix depth. If the unused pilot alone can supply 16,384 in the strongest supported band, a full scan at that cut cannot earn an incremental yield premium under this cap. The deeper yield at that allocation is unknown for both sources. Treat any short-prefix extension of the rates as a scenario. Also compare broad prefix-only allocations at the measured depth as a sensitivity. Do not assume a scan wins because it beats uniform alone.

Compute B by scaling measured uniform search and finish CPU to the planning horizon. Show sensitivity to depth. Project R using the measured write-inclusive 268,435,456-family inventory cost scaled by 16, adding the cost of 100,000 detailed audit scores at measured unfiltered reference rates. This is a planning estimate, not a reject audit or permission to perform one. Charge time once, including replay. Use 100,000 paired draws, seed 267003, index 2499, with nonpositive denominators treated conservatively. Report any unsupported comparisons as such. Separate search, qualification and independent audit costs.
