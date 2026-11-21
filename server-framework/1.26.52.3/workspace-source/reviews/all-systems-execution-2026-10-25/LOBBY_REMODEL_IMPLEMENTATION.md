# Lobby Remodel Implementation Report — Stage 0 / Geometry Allowlist Correctness Follow-up

**Worker**: `gemini-4` (Code / Gemini High)  
**Task Objective**: Correctness follow-up on integrated 064: fix multi-layer block index updates, guarantee secondary overlay clearing without duplicating quartz into overlay, enforce strict known baseline template hash pin by default (preventing pin bypass), replace fake wall verification with truthful 140-cell quartz wall proof, and provide exact diff reports for every layer.

---

## 1. Executive Summary & Correctness Follow-up

Following Codex's review of integration 064, three architectural defects were identified and resolved:
1. **Multi-layer Overlay Duplication Fixed**: Previously, `remodel_empty_bank` iterated over `view.layers` and assigned replacement palette indices indiscriminately. If a secondary layer (overlay) was present, 4 primary quartz fills were duplicated into layer 1. Now, primary layer (layer 0) is updated with target palette indices, while secondary layers (layer 1+) are cleared to `-1` (absent) for all approved removal coordinates. Solid quartz is **never** copied into the overlay.
2. **Strict Baseline Hash Pinning Enforced**: `expected_source_sha256` now defaults to `EMPTY_TEMPLATE_SHA256` (`2c5f1827...`). Explicit parameters cannot bypass this pin. Tampered bytes (including extra overlay cases) fail digest verification before block type inspection.
3. **Truthful Quartz Wall Proof**: The prior `if 'quartz' not in b and b != 'minecraft:air': pass` dummy check was eliminated. All 140 quartz wall coordinates across $x \in \{2, 32\}$, $y \in [1, 7]$, $z \in [16, 25]$ are strictly asserted as `minecraft:quartz_block`. Negative tests prove that compromised wall cells immediately fail closed.
4. **Exact Diff Report for Every Layer**: `receipt['diffCounts']['layerChangedCounts']` and `receipt['layerReports']` report exact change counts and modified index sets for every layer.

---

## 2. Multi-Layer Contract & Layer Invariance Proof

- **Primary Layer (Layer 0)**:
  - 61 coordinates modified: 57 to `minecraft:air`, 4 to `minecraft:quartz_block`.
  - 39,011 outside coordinates strictly invariant.
- **Secondary / Non-Primary Overlay Layers (Layer 1+)**:
  - For all 61 allowlist coordinates: cleared to `-1` (absent).
  - Solid quartz block index is **never** written to layer 1 (`sec_val != quartz_idx`).
  - Air palette index is **never** written to layer 1 (`sec_val != air_idx`).
  - All 39,011 outside coordinates strictly invariant with bit-for-bit fidelity.
- **Full Array Proof**:
  - `test_secondary_layer_overlay_contract_and_full_array_invariance` validates a two-layer structure across all 39,072 indices.
  - Layer 0 has exactly 61 modified indices; layer 1 clears overlay at allowlist positions and preserves non-allowlist overlay elements intact.

---

## 3. Strict Input Pinning & Anti-Bypass Enforcements

- **Default Signature**:
  ```python
  def remodel_empty_bank(
      empty_template_bytes: bytes,
      expected_source_sha256: str = EMPTY_TEMPLATE_SHA256,
  ) -> Tuple[bytes, Dict[str, Any]]
  ```
- **Pin Enforcement**:
  - If `expected_source_sha256 != EMPTY_TEMPLATE_SHA256`, raises `ValueError("Explicit expected source SHA-256 mismatch with pinned baseline...")`.
  - If `actual_source_sha != EMPTY_TEMPLATE_SHA256`, raises `ValueError("Input empty template SHA-256 mismatch...")`.
  - An extra overlay template or tampered structure cannot bypass the pin (`test_extra_overlay_cannot_bypass_source_pin`).
  - Mutation tests fail digest before block type checks (`test_malformed_and_unexpected_input_fails_closed`).

---

## 4. Truthful Preserved Fixtures & Quartz Wall Proof

1. **Staff Chairs (15 blocks)**:
   - 5 `minecraft:birch_stairs` at $z=11, y=1, x \in \{11, 15, 19, 23, 27\}$.
   - 10 flanking `minecraft:wall_sign` armrests at $z=11, y=1, x \in \{10, 12, 14, 16, 18, 20, 22, 24, 26, 28\}$.
2. **Customer Chairs (15 blocks)**:
   - 5 `minecraft:birch_stairs` at $y=1, (11, 1, 16), (15, 1, 17), (19, 1, 16), (23, 1, 17), (27, 1, 16)$.
   - 10 flanking `minecraft:wall_sign` armrests at $x \pm 1$.
3. **Counter Bays (5 bays)**:
   - Verified lower quartz blocks ($z=14$), quartz stairs ($z=15$), air windows ($y=2$), and glass partitions ($y=3$).
4. **Solid Quartz Backing Walls (140 blocks)**:
   - Both walls at $x=2$ and $x=32$ spanning $y \in [1, 7], z \in [16, 25]$ ($2 \times 7 \times 10 = 140$ blocks) strictly verified as `minecraft:quartz_block`.
   - `verify_preserved_fixtures()` reports `'quartzWallBlocksCount': 140` and `'wallsVerified': True`.
   - Negative mutation test (`test_preserved_quartz_walls_tampering_fails`) confirms immediate `ValueError` if any wall cell is corrupted.

---

## 5. Provenance, Determinism & Hashes

| Asset Stage | Size (Bytes) | SHA-256 Digest |
|---|---|---|
| **Raw LevelDB Bank Stream** | 271,242 | `6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3` |
| **Reconstructed Canonical Bank** | 271,242 | `e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe` |
| **Baseline Empty Template** | 224,448 | `2c5f18278afa3ecd7c02190899827fa480239550ae0532ba2dfd22b13023e2b7` |
| **Remodeled Empty Template** | 224,198 | `83f1bcdf52efe65c60f20e9887b955df632e98801c9024d469e48e378d942a9a` |

- Output digest recomputed dynamically from serialized NBT output; matches deterministic hash `83f1bcdf52efe65c60f20e9887b955df632e98801c9024d469e48e378d942a9a`.
- 100% pure module: packaging pipeline remains unwired (`receipt['pipelineWired'] == False`).

---

## 6. Qualification Test Suite Execution

All 9 tests in `server-addons/economy/tests/packaging/lobby_remodel_test.py` pass cleanly:
1. `test_actual_source_in_memory_reconstruction`: LevelDB dechunk + candidate origin derivation + pure reconstruction matches `SOURCE_SHA256`.
2. `test_diff_counts_and_allowlist_receipt`: 61 modified (57 air, 4 quartz), 31 obsolete metadata deleted, layer 0 changed = 61.
3. `test_preserved_chairs_and_fixtures`: 15 staff chair blocks, 15 customer chair blocks, 5 bays, 140 wall quartz blocks verified.
4. `test_preserved_quartz_walls_tampering_fails`: Truthful detection of compromised wall cells on both walls ($x=2, 32$).
5. `test_all_outside_allowlist_indices_and_metadata_strictly_identical`: 39,011 outside blocks and all remaining metadata strictly untouched.
6. `test_secondary_layer_overlay_contract_and_full_array_invariance`: Full array secondary layer invariance, 0 quartz in overlay, absent = -1.
7. `test_extra_overlay_cannot_bypass_source_pin`: Tampered overlay structures cannot bypass pinned input digest.
8. `test_source_unchanged_and_determinism`: Input bytes unmutated, bit-for-bit identical outputs across runs.
9. `test_malformed_and_unexpected_input_fails_closed`: Fail-closed on wrong hash, mutation failing digest before block type, preimage mismatch, truncation, empty bytes, and missing palette entries.
