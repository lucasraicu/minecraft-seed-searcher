# Bedrock 26.70 Seed Clustering: Independent Learning & Storage Review

**Lead:** Gemini Hydrogen Extra High · **Date:** 2026-12-20 · **Base commit:** `a321950`

## 1. Verdict and three most important changes

**Verdict: REVISE Phases 1–5 before implementation; HOLD Phases 6–10 pending pilot and two-pass benchmarks.** Native C two-pass `log(sum(exp(s))/961)` ranking and a 32-block paired fresh pilot against uniform control are sound, but three core revisions are needed:

1. **Default to Compact storage (`13.06–14.77 GB`); reject all-domain 16B (`81.78–83.49 GB`).** The 16B array wastes `68.72 GB` on Pass-1 weighted counts where Strongholds are unavailable (`255`) for 90–95% of $2^{32}$, temple slots conflate Desert Pyramids with basement-gated Igloos, and nonlinear floor/LUT cliffs degrade interpolation (`53/60`–`59/60` even with full inputs). Exact rescoring of the `2.75 GB` top-1% (`42.95M` families) already recovered `60/60` across all five stress tests (`GPUBOX-RANKED-FAMILY-REVIEW.md:L10-20`) in `~7.2–14.3 min` on 48 cores. Test **Survivor-Only 24B** (`16.49–21.65 GB`) only if Compact fails shifted recall.
2. **Exploit exact `low32` physics and fix grid asymmetry in Pass 2.** `setNetherSeed` (`biomenoise.c:L161-167`, `mt.h:L45`), Bastion/Fortress viability (`finders.c:L1599-1622`), `treasure_bastion` (`+20` pts, `finders.c:L2349-2361`), and `nether_core_bonus_v3` (`+20` pts) are pure `low32`. Use exact `65×65` `slot_table[S][B]`, add Pass-2 `setNetherSeed` viability, `treasure_bastion`, `nether_core_bonus_v3`, `s_max`, `N_eff`, and initial stronghold `(angle, dist)`, and test `-960+64i` / `32×32` vs `-976+64i` (`i=0..30` omits `+976`, where `2/9` `parents.json` seeds sit).
3. **Fix CPU attribution, Phase 7 design, and Phase 9 power.** Under `ThreadPoolExecutor(8)` × `6` OpenMP threads (`campaign.py:L745-750`), summing overlapping `process_time()` deltas overcounts up to ~8×; record disjoint commit-window CPU and predict cost $\hat{c}(X_i)$ (`R10` paid `+20.5%` CPU/seed). Reallocate Phase 7 within `1.04B` evals for uniform controls, Pass-1 reject audits, unpromoted Stage-2 checks, and CPU-normalized EB promotion on `hard_pass + >=550` (`best_score` ties `~80–87%` at `-1`). Replace Phase 9's 5% rule with `max(5% CPU, 128 families, 250M evals)`.

## 2. Evidence audit

Verified against `seed-clustering/26.70/evidence/` and benchmark logs:

- **Comparison (`analysis.json`, `campaigns.json`):** Over `196,608,000` seeds/arm (24 blocks), B (`45` ≥550, `11` ≥600, `403` qualifiers, `17.2205` CPU-h, `2.613`/CPU-h) vs R10 (`68` ≥550, `14` ≥600, `512` qualifiers, `20.7572` CPU-h, `3.276`/CPU-h) yielded `1.2536×` (`LB=0.8855`, `mean_structure_shift=+14.406`) and W10 yielded `0.9931×` (`LB=0.6222`). At ≥600, R10 gave `1.0559×/CPU-h` (`0.6745` vs `0.6388`; paired diff `0.125/blk`, `sd=0.992`). Block ≥550 variance/mean was `1.128` (B), `1.401` (W10), `1.217` (R10); dropping block 3 cuts R10/B to `1.1435×`.
- **CPU tax (`performance-summary.json`):** R10 cost `+20.5%` CPU/seed vs B (`0.0003801s` vs `0.0003153s`) because higher `low32` density raised `pass_preflight` (`54.69M -> 63.37M`, `+15.9%`) and `had_floor_cells` (`4,912 -> 6,089`, `+24.0%`), driving `mansion_viability` (`44.2–44.9%` of dynamic frames).
- **Predictable vs irreducible variance (`blueprint.py:L625-709`, `finders.c`, `biomenoise.c`):** Of `1,275` max v3 points: `180` (`14.1%`) are pure `low32` (Fortress `50`, Bastion `50`, `treasure_bastion` `20`, `nether_core` `20`, Portal `20`, Mineshaft `20`; Bastion viability via `setNetherSeed` is pure `low32`); `685` (`53.7%`) are hybrid `low32` × 64-bit Overworld biomes (`91.8%` of floor-passing cells fail biomes: `403/4,912` in B); `410` (`32.2%`) are invisible to `low32` (48-bit `JAVA_RANDOM` `Trial_Chambers` `45` + `Trail_Ruins` `50`, `finders.h:L897-905`, plus `BiomeNoise` luxuries/Ice Caves `290` and `scenic_pair` `25`). Among qualifiers, `corr(score, structure_points)=0.738` (B); upper-half `excess` has `mean=220.73, sd=45.38`.
- **Saturation (`history.jsonl.xz` `n=1,037`, `polish.jsonl.xz` `n=100`):** `ocean_ruin` hits `20/20` on `1,136/1,137` (`1` gets `10`); omitting its `196` regions cuts `788` regions (`cl_core.c`) to `592` (`-24.9%`). `mineshaft` (`min=19` history, `min=26` polish) and `buried_treasure` (`min=6` polish) are saturated and do not warrant Pass-1 scans (`62,500` chunks / `4,096` regions). `treasure_bastion` rises from `54.8%` (`568/1,037`) in history to `67.0%` (`67/100`, `7/9` ≥650) in polish.
- **Throughput (`GPUBOX-RANK-AND-DEPTH-BENCHMARK.md`, `GPUBOX-48-CORE-RESULTS.md`):** R10 averaged `25,124/s` (`378.2` CPU s `cl_positions` + `1,377.6` CPU s Python). Fused 9-grid AVX2 + C `31×31` scoring removes Python (`78.5%`) and `196` Ocean Ruin regions (`cl_positions` ceiling `~126.9k/s` → `~168.9k/s`), leaving `~200–280` CPU μs/family (`2.0–5.6 ms`/Pass-2 survivor at 10%–5%) for `100,000/s`. Full sweeps run at `172,748/s` (`8×6`) to `188,717/s` (`8,192`-batch); `shadow.py` checks cost `0.2386 s/qualifier` (`350.27s / 1,468`).
- **Gaps:** Native Pass-1/Pass-2 C speed, 48-sim Stronghold + `setNetherSeed` cost, $2^{23}$-block Pass-1 top-256 recall, and depth decay past `65,536` are unmeasured.

## 3. Model and pre-scan storage

**Targets & modeling:** `E[hits_T/CPU-h]` aligns with `P(>=1 >=766) ~ 1 - exp(-sum E_i*lambda_{i,766})` only if tail rank tracks `>=550`. Zero ≥700 hits in `589.8M` seeds precludes estimating `lambda_{i,766}`; never invent 766 probabilities. Optimize verified `>=550`/CPU-h with `>=600`/CPU-h as a non-regression gate (`>=650`/`700`/`766` descriptive), using `hard_pass` (`2.05e-6/seed`, 9× denser) and `structure_points` alongside modeled cost $\hat{c}(X_i)$. Train on `(low32, ordinal_range)` with exposure offset $\log(E_i)$, retaining zero-hit families (`~99.8%` at `8,192`). Fit conditional models unweighted; apply $1/\pi_i$ weights only for population estimates (`GPUBOX-RANKED-FAMILY-REVIEW.md` F8).

- **Baseline:** L2 Negative Binomial GLM ($\log E_i$ offset) + EB Gamma–Poisson shrinkage on Pass-2 features, paired with a Gamma GLM for $\hat{c}(X_i)$; rank by $\hat{\lambda}_{550}(X_i)/\hat{c}(X_i)$.
- **Challenger:** Shallow monotone Hurdle GBDT (depth 2–3, `min_child_weight>=20`) predicting `hard_pass/seed`, `P(>=550|hp)`, `E[structure_points|hp]`, and $\hat{c}(X_i)$.

**Pre-scan storage (`2^32 = 4,294,967,296` families):**

- **Compact Default (`13.06–14.77 GB`; `13.92–16.49 GB` tie-free `12B` L2):** L1 `2B` Pass-1 (`8.59 GB`) + L2 `5–10%` survivors (`1.72–3.44 GB` at `8B`, or `2.58–5.15 GB` at `12B` `low32+u64`) + L3 top-1% (`42,949,673 × 64B = 2.75 GB`: `low32`, `u64` key, 10 weighted counts, `basement_slot`, `treasure_bastion`, `SH`, `Nether`, `s_max`, `N_eff`, best-center counts, `feasible_centers`, flags).
- **Survivor-Only 24B (`16.49–21.65 GB`):** `low32` (4B), `u64`/`u32` key (8B/4B), 11 quarter-counts splitting `slot` and `basement_slot` (11B), `SH` (1B), `Nether` (1B), `10b feasible+6b log-N_eff` (2B), `flags` (1B) for Pass-2 survivors (`5–10%`) only.
- **Plan 16B All-Domain (`81.78–83.49 GB`, REJECT):** `61.85–65.28 GB` (`90–95%`) lacks Strongholds (`255`); weighted counts fail Jensen's inequality near floor cliffs (`56/60` at $\theta=0.04$, `53/60` at $\theta=0.05+$Mansion×1.5 at 0.1%, worse at `0.00305%` pilot or `2.3e-7%` top-10); `1/128` Nether clips (`1.984`); 4-center `N_eff` blurs peaks; `83.5 GB` (`1.90–1.94 MB/s`) never beats `7.2–14.3 min` 1% rescoring (`60/60`). Neither rescues Pass-1 rejects promoted by omitted features (`Trial_Chambers`, `Trail_Ruins`, skipped Strongholds).

**Streaming & IDs:** Scan all $2^{32}$ IDs in `keyed-mix32-v1` order (`sampling.py:L25-51`) without `skip` lists (`fresh_pool_spec`, `phase3_schedule.py:L70`) for stateless $O(1)$ recovery, filtering `exposure.json.gz` (`117,871` IDs + `295.8M` perms) separately. Keep the top-1% heap (`<660 MiB`) in `345 GiB` RAM—avoiding `13.7–27.5 GB` temp SSD—and regenerate L3 (`64B`) once after group 255 (`~7–14 min`).

## 4. Phase 7 experiment

**Audit of `8,192×65,536 -> 512×1,048,576` (`1,040,187,392` evals):** (1) No budget funds uniform controls or Pass-1 rejects (`90–95%` of uniform draws fail Pass 1, `GPUBOX-RANKED-FAMILY-REVIEW.md` F7). (2) Zero unpromoted Stage-2 families leave promotion uplift unidentifiable. (3) At `65,536`, B rates yield `~0.13` `hp` and `~0.015` `>=550`/family: `best_score`-first (`campaign.py:L406`) ties `~80–87%` at `-1` (ties by `low32`) and chases `excess` (`sd=45.4`); `(hits+prior_rate(rank)*E0)/(evaluated+E0)` ignores CPU (`+20.5%` tax), ties `~97–98.5%` at `hits=0`, and omits tiebreaks.

**Smallest fix (`1,038,090,240 <= 1,040,187,392` evals):**
- **Stage 1 `[0, 65,536)`:** `6,144` fresh ranked families (disjoint from pilot pool and `[0, 8,192)` ordinals) + `1,536` uniform families (`503,316,480` evals), capturing `~1,382–1,459` Pass-1 rejects.
- **Stage 2 `[65,536, 1,048,576)` (`+983,040`):** `384` promoted families (`192/192` across disjoint blocks comparing `best_score` vs CPU-normalized EB `(w_hp*hard_pass + hits_550 + prior_rate(rank)*E0)/cost_hat`, ties by `prior_rate(rank)`) + `160` unpromoted controls (`80` ranked + `80` uniform = `534,773,760` evals).
- **Splits, replay & power:** Hold out `60/20/20` families; test promotion strictly on `[65,536, 1,048,576)`. Estimated `~3,043` qualifiers cost `~12.1 min` `shadow.py` replay (`0.2386 s/qualifier`). Poisson 80% power ($\alpha=0.05$) needs `472` hits/arm for `1.2×`; Phase 7 (`~240–360` `>=550`) detects `≥1.7×–2.0×`. Adopt only at `>=1.25×` Stage-1 rank-only `>=550`/CPU-h (95% LB `>1.0`, `>=600 >=0.95×`).

## 5. Production decision and Phase 9 loop

**`learning.sqlite` & CPU attribution:** Keep `verdicts`/`record` blobs in `campaign.sqlite`. Store `<300 B/family` (WAL + `synchronous=FULL`, `store.py:L75-82`) in `meta` (`last_reconciled_seq`, `scan_manifest_digest`), `rounds`, `units` (`WITHOUT ROWID`, PK `(cid, pos)`, `low32`, `model_ver`, `rank`, `evaluated`, `hard_pass`, `n500..n766`, `best_score`, `best_seed`, `cx`, `cz`, `features BLOB`), `receipts`, `results`, and `commits` (`block_cpu_sec`, `wall_sec`, `timing_status`). Commit `campaign.sqlite`, `fsync` `timing-<cid>.jsonl`, then reconcile `learning.sqlite` (`seq > last_reconciled_seq`). Under `ThreadPoolExecutor(8)` in one PID, record disjoint `block_cpu_sec`, keep `units.cpu_sec = NULL`, and use modeled $\hat{c}(X_i)$.

**Strategy rules (matched CPU including ranking $R$ and `shadow.py`):**
- **0 (Uniform):** Fallback if pilot misses (`<60` ranked `550+`, `<2×` rate, LB `<=1.0`, `>=600` drop) or $n(H/u - C) \le R$.
- **1 (Broad `16,384 × 2.62M`):** If pilot beats uniform net of $R$ (`>1.25×`, LB `>1.0`, `>=600` intact) and Phase 7 Stage-2 gain `<1.15×` or LB `<=1.0`.
- **3 (Progressive `8,192 → 512 → 32 → 10`):** Only if Phase 7 proves promoted `[65,536, 1M)` beats Stage-1 rank-only `>=1.25×` verified `>=550`/CPU-h (95% LB `>1.0`, `>=600 >=0.95×`) net of exploration/replay CPU.
- **2 (Fixed 10 × $2^{32}$):** Reject unless yield holds past `>=10M` ordinals, structural rank beats adaptive promotion `>1.2×`, and exact ordinal checks (`phase3_schedule.py:L246`) clear the `~49.8%` collision risk.

**Phase 9 loop & rollback:** At `42.95B` seeds, `5%` (`2.15B` evals) yields `~492` B `>=550` (`~120` `>=600`): >80% power at **8,192** families (`410` controls), ~1.7× at **512** (`26` controls), **0 between-family df at 10** (`0.5` family). Enforce a **floor of `max(5% CPU, 128 families, 250M evals)` per test**, triggered at block boundaries after `>=150` new `>=550` (`>=30` `>=600`) across `>=8` paired blocks. Adopt a new `model_ver` (`plan_digest`-bound on future blocks only; preserve reservations via `runs.writer_lock` and `batch.py:L21,L35`) at 95% LB `>1.0`, `>=1.10×`, and `>=600 >=0.95×`. Roll back if rolling 8-block `>=550`/CPU-h LB `<0.90`, `>=600 <0.80×`, or on `shadow.py` mismatch.

## 6. Disagreements, proposed plan edits & falsification criteria

- **Disagreements:** (1) Specialist 1 proposed Pass-2 `village_spread`; `history.jsonl.xz` (`23.65/25`) and `polish.jsonl.xz` (`24.50/25`, 98% saturated) show negligible gain, unlike high-leverage `treasure_bastion` (`54.8% -> 67.0%`) and `setNetherSeed` viability. (2) Specialist 3 suggested `ProcessPoolExecutor(threads=1)` for per-family CPU; keeping `8×6` `ThreadPoolExecutor` (`172,748/s`) avoids IPC overhead while disjoint `block_cpu_sec` + $\hat{c}(X_i)$ handle attribution.
- **Plan edits:** *Phase 2 (`L49-56`):* Use `65×65` `slot_table[S][B]`, Pass-2 `setNetherSeed` + `treasure_bastion` + `nether_core_bonus_v3`, and test `-960+64i` / `32×32` vs `-976+64i`. *Phase 3 (`L88-127`):* Freeze Compact (`13.06–14.77 GB`) + `12B` L2 default, testing Survivor-24B only on matched-cost shifted weights (`Stronghold×2`, `Nether×2+City×1.5`, $\theta=0.05+$Mansion, Village/Monument) + 100k reject audit; scan full $2^{32}$ without skip lists. *Phase 7 (`L191`):* Use `[6,144+1,536] -> [384+160]` (`1.038B`) with CPU-normalized EB promotion. *Phase 9 (`L202`):* Enforce `max(5% CPU, 128 families, 250M evals)` and rollback rules.
- **Unknowns:** Native Pass-1/Pass-2 speed on `gpubox`, pilot `1/32,768` yield, real Pass-1/2 shifted top-256 recall, and depth decay past `65,536`.
- **What would change our mind:** *Opposing case:* Pass-1 omissions push shifted winners out of the old top 1% and 10%, preventing Compact recovery without rescanning. *Decisive test:* Two-block $2^{23}$ shifted benchmark (`Stronghold×2` + 100k reject audit) on real Pass-1/2 outputs. *Failure & fallback:* Adopt Survivor-24B if Compact falls `<244/256` where Survivor-24B passes; accept 12h rescans or enrich Pass 1 if Pass-1 rejects exceed `5%` of shifted top-256; revert to **Strategy 0** if pilot misses (`LB <= 1.0` or `<2×`).

## 7. Provenance

- **Lead:** Main Session (`47e05985-7bae-449f-a2c7-a30ecaa14c65`), Gemini Hydrogen Extra High — complete.
- **Specialist 1 (Structural Feature Engineering):** `739b0c2c-569f-419e-8e54-9f0e557b4d06`, Gemini Hydrogen Extra High — complete.
- **Specialist 2 (Storage & Reranking Architect):** `c22feca2-2767-4906-a89f-98936a70b65c`, Gemini Hydrogen Extra High — complete.
- **Specialist 3 (Learning & Integration Architect):** `9c8453e7-2564-44d4-a3d5-eea286badd04`, Gemini Hydrogen Extra High — complete.
- **Inaccessible / uninspected:** Private Mac archives (`~/Downloads/seed2670-*`), `gpubox` host/binaries (not accessed), and other teams' reports (uninspected). Git HEAD `a321950` (`M CODEX_HANDOFF.md`, `manifest.json`, `blueprint.py`, `test_release.py`; untracked `seed-clustering/` plans and `learning-review/`).
