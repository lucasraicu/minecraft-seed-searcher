# Remodeled Bank Candidate & Map Monument Asset Qualification (Wave 5 / E)

## 1. Overview & Provenance
- Reconstructed canonical bank source SHA-256: `e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe`.
- Sanitized empty template SHA-256: `2c5f18278afa3ecd7c02190899827fa480239550ae0532ba2dfd22b13023e2b7`.
- Deterministic remodeled candidate SHA-256: `83f1bcdf52efe65c60f20e9887b955df632e98801c9024d469e48e378d942a9a`.
- Strict candidate builders/validators in `tools/packaging/bank_template.py`; original source immutable.

## 2. Remodel Geometry & Preserved Invariants
- 61 approved modifications: 57 air replacements, 4 quartz replacements at z=14; 31 metadata deletions.
- Preserved fixtures: 5 staff chairs (15 blocks), 5 customer chairs (15 blocks), 5 bays, 140 backing quartz.
- Invariant: 60 market pairs remain unpromoted; manual 20-column upstairs registration preserved.

## 3. Initial Native Run & Measured Failure Analysis
- Disposable BDS run `8f8d7f0da4c9` (`bedrock-verification-poc:1.26.52.3`) recorded initial `FAIL`.
- Candidate bank geometry passed completely: 61 removals, 15 staff chairs, 15 customer chairs,
  5 counter bays, 140 quartz backing blocks, clean removal verified.
- Initial failure source: probe asserted `item_frame_map_bit != 1` across all 64 monument frames.
  Native BDS runtime normalized empty frames (`ItemFrame` block entity without `Item`) to
  `item_frame_map_bit: false`, causing 64 mismatches: `item_frame_map_bit false != 1`.
- Asset source fact: `world_map_monument.mcstructure` palette was authored with `item_frame_map_bit: 1`,
  but BDS runtime normalizes empty frames to `false`. NBT asset remains untouched.
- Archival binding: Historical failure receipt is bound to immutable archive
  `remodeled_native_initial_empty_frame_failure.json` so historical evidence remains intact when Codex reruns native verification.

## 4. Native Empty-Frame Probe Correction & Failclosed Invariants
- Updated `tools/bedrock/remodeled_bank_probe.js`:
  - Added strict boolean normalization (`normalizeBooleanState`) for Bedrock boolean block states.
  - Eliminated false pass vulnerability where missing states (`facing` undefined, `mapBit` undefined)
    or `getState` throws silently passed or incremented `emptyFramesOk`.
  - Failclosed permutation state qualification:
    - Facing direction: must be present and strictly 3 (undefined or != 3 fails closed).
    - Map bit: must be present and normalize to false/0 (`normMapBit === true` rejected with filled map claim error; undefined fails closed).
    - Photo bit: optional/unclaimed if API does not declare it; if available must normalize to false/0.
    - Catch block: `permutation.getState` throwing records a qualification error in `receipt.errors` and strictly does NOT increment `emptyFramesOk`.
  - Exported `validateMonumentFrame` for standalone unit and integration validation.
  - Added per-frame observed state logging (`receipt.observed_frame_states` with 64 bounded cells,
    and aggregate counts in `receipt.frame_state_counts`).

## 5. Actual Proof vs Display Claim Distinction
- Headless BDS verifies block geometry, positions, orientation, and empty permutation states.
- Native geometry PASS must prove actual supported states, never fallback or mock defaults.
- Client rendering, map graphics, and filled map item textures cannot be visually verified headless.
- Empty frames != filled maps: frame presence does not prove map data content or pregeneration.
- `map_data_qualified` remains strictly `false` (`map_data_status: "UNQUALIFIED"`).
- Live player tracking, 64-map grid coverage, and client certification remain unverified.
- Codex reruns native verification probe after review.

## 6. Verification
- `template-runtime-tests`: 21 tests PASS (9 in `lobby_remodel_test.py`, 12 in `runtime_bank_template_test.py`).
- Actual production JS validation tested under pinned Node runtime (`20.20.2`, SHA-256 `afea68f4c628...`)
  testing missing state, throw, true/1, false/0, wrong facing via actual validator AND probe integration
  controlled fake frames.
- `geometry-smoke`: strict NBT inputs readable, zero generated files written.
- `template-inspect`: token and interface consistency verified.
- Zero source template, monument asset, harness, proposed map data, or live world modifications.
