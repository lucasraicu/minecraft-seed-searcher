# COW Persistence Checksum & UTF-8 Optimization Report

## Executive Summary
This focused optimization targets the Copy-On-Write (COW) storage engine's `serialize_hash` phase (observed at 26ms median in Bedrock native 16-population runs). The dual 32-bit FNV-1a / Murmur inspired checksum algorithm in `persistence_envelope.mjs` was optimized for the Bedrock QuickJS interpreter while preserving 100% bit-for-bit parity and all Unicode semantics.

No changes were made to production `storage.ts`, no algorithms were weakened or replaced, and no wire formats or page capacities were altered.

---

## 1. Architectural Analysis & Bottleneck Identification
In native Bedrock BDS runs (QuickJS engine), each page serialization in `packNode` invokes `computeChecksum(raw)` and `utf8ByteLength(raw)`.
In the unoptimized reference implementation:
1. Every character processed in `computeChecksum` performed two dynamic property resolutions on `Math.imul` (`h1 = Math.imul(...)` and `h2 = Math.imul(...)`). In an AST/bytecode interpreter without JIT compilation, global and object property lookups inside tight loops incur heavy per-character dispatch overhead (~160,000 dynamic property lookups across the 15–20 page writes of each 2-commit transaction).
2. Per-character loop increment and branch evaluation occurred for every single UTF-16 code unit.
3. In `utf8ByteLength`, `str.length` property lookups were repeatedly evaluated across iterations.

---

## 2. Implemented Optimizations
In `server-addons/economy/tools/qualification/persistence_envelope.mjs` (<= 50 lines actual code diff):
- **Local `Math.imul` caching:** `const imul = Math.imul;` resolves the multiplication function once into a local stack register at function entry.
- **Local `length` caching:** `const len = str.length;` eliminates dynamic length property accesses.
- **Bounded 8-way loop unrolling:** `len & ~7` processes 8 UTF-16 code units per loop iteration, reducing loop counter increments, boundary comparisons, and jump instructions by 87.5%.
- **Exact remainder loop:** A bounded tail loop processes any remaining 0 to 7 characters with identical operations.
- **Strict dual-accumulator preservation:** Accumulators `h1 = 0x811c9dc5` (FNV prime `0x01000193`) and `h2 = 0x9e3779b9` (Murmur constant `0x5bd1e995`) operate on exact UTF-16 low/high bytes (`code & 0xff` and `(code >> 8) & 0xff`).
- **Formatting parity:** Exact 16-character hexadecimal representation via `(h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')`.

---

## 3. Alternatives Critiqued & Rejected
- **Alternative 1: Algorithm replacement (xxHash, CRC32, Adler32, or single-hash):**
  *Critique:* Rejected. Violates strict acceptance criteria requiring bit-for-bit equivalence with `storage.ts` and would break descriptor verification against historical/existing generation shards.
- **Alternative 2: Global Lookup Table (LUT) for multipliers / bit shifts:**
  *Critique:* Rejected. Memory lookup tables in JS heap cannot replace `Math.imul` because the multiplicands depend on the running accumulator value (`h1 ^ (code & 0xff)`), not just the static byte value.
- **Alternative 3: `TextEncoder` / Native buffer conversion:**
  *Critique:* Rejected. `TextEncoder` is not uniformly available or performant in Minecraft Bedrock Script API, and cross-boundary marshalling overhead exceeds pure JS math.

---

## 4. Verification & Benchmark Evidence

### A. Independent Test Suite (`checksum_parity_test.mjs`)
Added 7 comprehensive test suites in `server-addons/economy/tests/qualification/checksum_parity_test.mjs` validating parity against an independent, untouched reference copied from `storage.ts`:
1. **Boundary vectors:** Empty string `""`, NUL `"\0"`, multiple NULs, ASCII edge points (`0x00`, `0x7F`).
2. **Surrogate handling:** Lone high surrogates (`\uD800`, `\uD83D`, `\uDBFF`), lone low surrogates (`\uDC00`, `\uDC4D`, `\uDFFF`), reversed surrogates, end-of-string surrogates, and valid astral plane pairs (`\uD83D\uDC4D`, `\u{10000}`, `\u{10FFFF}`).
3. **Variable length coverage:** Strings from length 0 to 128 covering all modulo 8 unrolling phases.
4. **UTF-8 byte length parity:** Compared against independent reference and against `Buffer.byteLength` across all planes.
5. **Payload sizes:** Exact bit-for-bit parity on 4KiB, 16KiB, and 30KiB serialized JSON structures.
6. **Descriptor parity:** Verified checksums for all category keys and shard descriptors across 5 generations.

### B. Node.js Benchmark Results (Median of 50 iterations)
Measured under identical test conditions in Node.js (V8):
- **4KiB:** Reference median `0.0966ms` vs Candidate median `0.0587ms` (**1.64x speedup**)
- **16KiB:** Reference median `0.3642ms` vs Candidate median `0.2460ms` (**1.48x speedup**)
- **30KiB:** Reference median `0.6299ms` vs Candidate median `0.4172ms` (**1.51x speedup**)
*(Note: In the un-jitted Bedrock QuickJS interpreter, saving dynamic property lookups on `Math.imul` is expected to deliver even more pronounced savings per transaction).*

### C. Native Bedrock Diagnostic Phase
Integrated a bounded diagnostic phase at probe start in `server-addons/economy/tools/bedrock/cow_persistence_probe.js`:
- Compares unaltered reference against candidate on identical 4KiB, 16KiB, and 30KiB JSON test strings.
- Verifies bit-for-bit hash equality before transactions begin.
- Enforces `< 1000ms` total diagnostic time budget with early break to avoid watchdog timeouts.
- Yields via `await sleepTicks(1)` between benchmark cases outside business transaction spans.
- Records honest raw timings and speedups in `receipt.checksum_diagnostic` and emits progress events.
- Leaves full 55/165 workflow samples and SLA gates untouched.

---

## 5. Scope & Regression Gate Compliance
- Baseline qualification test suite: **89 tests passed**
- New checksum parity & benchmark suite: **7 tests passed**
- Total passing tests: **96 passed, 0 failed**
- Production `storage.ts`: **Untouched**
- Owned paths modified:
  1. `server-addons/economy/tools/qualification/persistence_envelope.mjs`
  2. `server-addons/economy/tests/qualification/checksum_parity_test.mjs`
  3. `server-addons/economy/tools/bedrock/cow_persistence_probe.js`
  4. `reviews/all-systems-execution-2026-10-25/cow_probe_bundle.js`
  5. `reviews/all-systems-execution-2026-10-25/COW_CHECKSUM_OPTIMIZATION.md`
