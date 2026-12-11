# Bedrock 26.70 fixtures

Evidence for the personal seed search on BDS **1.26.70.3** (normal world, no experiments).
Older evidence stays in `../bedrock-26.52/` with its original meaning.

Each `cases.json` was frozen before any world in its batch ran. Its predictions were written
then, and are never edited afterwards.

- `paired-check/`: did generation change between 1.26.52.3 and 1.26.70.3? (6 seeds, both versions)
  - `cases.json`: frozen seeds and queries (`scripts/bedrock_26_70/make_cases.py`).
  - `comparison.json`: 1.26.52.3 vs 1.26.70.3 game answers (`compare.py`).
  - `model-comparison.json`: predictor models vs the games (`compare_models.py`).
- `calibration/`: labelled monuments and shipwrecks near Ice Caves (6 seeds, both versions).
  - `cases.json`: frozen queries (`make_calibration.py`).
  - `labels.json`: found or missing in each version, for every queried site.
  - `shipwreck-rule-sites.json`: every shipwreck checked before the rule was chosen, with its
    label and Ice Caves tops by radius. The shipwreck rule was fitted on these.
- `verification/`: selected predictor disagreements and controls on eight 1.26.70.3 seeds,
  including 15 Y=160 observations. Two seeds were also run on 1.26.52.3. Final-rule
  wreck figures reuse these observations.
  - `cases.json`: frozen queries (`make_verification.py`).
  - `results.json`: scored answers (`score_verification.py`).
- `shipwreck-holdout/`: held-out test of the final shipwreck rule (2 seeds on 1.26.70.3).
  - `cases.json`: frozen queries (`make_shipwreck_holdout.py`).
  - `results.json`: scored answers (`score_verification.py --cases …`).
- `physical-check/`: blocks read at dropped and kept monument and shipwreck sites (1 seed,
  1.26.70.3).
  - `cases.json`: frozen probes, presence rules and expectations (`make_physical_check.py`).
  - Ran 60 of 64 requests. Neither positive wreck control produced a block hit. Zero-hit wreck sites are inconclusive.
  - `results.json`: scored probes, Ice Caves reads and locates (`score_physical_check.py`).
  - `saved-chunks.json`: post-hoc, not pre-registered. Every block of the 10 chunks the world
    saved, read offline (`read_saved_world.py`).

`tests/test_bedrock_profiles.py` checks that the current 26.70 build still reproduces the
frozen holdout and verification predictions.

Raw world reports, console logs and the budget ledger live outside Git in
`/Users/lucasraicu/Downloads/minecraft-bedrock-26.70-seedcheck/`.
Summary and decisions: `reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md`.
