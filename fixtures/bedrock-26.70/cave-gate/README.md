# C1: Lush vs. Dripstone gate (26.70)

Read-only analysis of saved worlds from the seed-check budget ledger (1.26.52.3 and
1.26.70.3). No new worlds were run. Rules were declared in PLAN-CLAUDE.md (C1) before any
outcome was read; `result.json` repeats them under `rules`.

## Files

- `result.json`: rules, inventory, selector check, point agreement, impact and decision.
- `cells.json`: every attributed Y -64..0 lattice cell with game biome, MC_26_50 and
  MC_26_60 predictions, humidity, continentalness and depth.
- `windows-structure-qualified.json`: the 29 windows from the relaxed 20M scan.
- `relaxed_scan.py`: produces those windows. Same dynamic2048 policy and range as the C0
  20M rehearsal, with `lush_caves` and `dripstone_caves` removed from `required_families`.

## Commands (2026-12-10)

From this worktree, with `PYTHONPATH=src`, `SEED_SEARCH_BEDROCK_PROFILE=26.70` and the
shared `.venv` Python. The old checkout is a copy of this branch built for 26.52.

    python fixtures/bedrock-26.70/cave-gate/relaxed_scan.py OUT 20000000      # 277 s, 34 threads
    python scripts/bedrock_26_70/cave_gate.py run --old-checkout OLD --new-checkout . \
        --windows OUT/windows.json --sample 1000 --scratch SCRATCH --out fixtures/bedrock-26.70/cave-gate

## Result: inconclusive (user decision pending)

- Paired very humid (>= 3000) cells where Lush competes with Dripstone or Sulfur: 0
  (rule needs 3 seeds). The paired data covers 976 cells on 7 seeds, 82 very humid.
- MC_26_60 vs 1.26.70.3: 0 Lush/Dripstone errors; 0 Dripstone->Lush flips.
- Relaxed 20M scan: the same 29 seeds and centers as the strict scan.
- Modelled impact of the new table: 0 windows lost or gained across 1,000 natural and
  29 structure-qualified windows. None of the 29 depends only on Dripstone witnesses at
  humidity >= 2000 (7 of the 1,000 natural windows do; none at >= 5000).
- Recommendation: keep the search policy unchanged. No policy change was made.
