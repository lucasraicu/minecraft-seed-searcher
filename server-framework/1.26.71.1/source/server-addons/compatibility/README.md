# Add-on Compatibility Overlay Builder

This tool (`build.py`) implements a reproducible, hash-bound overlay builder for Minecraft Bedrock add-on packages. It applies audited compatibility overlays (behavior pack manifests and scripts) onto original vendor archives locked by `server-addons/economy/config/compatibility-lock.json` without modifying original archives.

This candidate also permits the Grave vendor overlay to replace `entities/grave_inventory.json` for the approved one-second immobility timer. The builder hashes that entity file with the rest of the overlay and leaves other Grave assets unchanged.

## Candidate Artifact Qualification Notice

> [!IMPORTANT]
> **Candidate Overlays Only — No False Client Certification**
> 
> Artifacts produced by this builder are candidate compatibility packages. Build completion certifies only package integrity, deterministic archive structure, and payload preservation. Dependency closure and runtime compatibility require separate checks.
> 
> **Build success does NOT certify runtime compatibility or client stability.** Candidate artifacts require live runtime qualification on pinned Bedrock Dedicated Server (BDS 1.26.52.3) with real authenticated clients across all required player counts (operator, member, 2-player interaction, and 20-player stress load), covering death/Gravestones, bank hazards, terrain borders, and form interactions.

## Key Architecture & Safety Invariants

1. **Immutable Original Archives**: Original user archives in `--packs-dir` are opened read-only and verified against locked SHA-256 hashes before processing. Original files are never modified, moved, or overwritten.
2. **Strict Manifest UUID Identification**: Only behavior packs matching the explicit UUID declared in vendor overlays are targeted. Resource packs and non-matching packs are never altered.
3. **Byte-Level Asset Preservation**: 100% of unrelated payload files (resource pack assets, textures, sounds, behavior pack entities, loot tables, recipes) are preserved byte-for-byte.
4. **Deterministic Output**: Output ZIP archives use normalized timestamps (`2026-01-01 00:00:00`), normalized Unix file permissions (`0o644` for files, `0o755` for directories), and lexicographically sorted entries to ensure byte-identical output across reruns.
5. **No Silent Fallback or Bypass**:
   - Hash mismatches raise `HashMismatchError`.
   - Path traversals (`..`, leading `/`, null bytes) raise `TraversalError`.
   - Duplicate ambiguous manifests raise `AmbiguousManifestError`.
   - Unsupported overlays (e.g. non-script asset tampering or targeting resource packs) raise `UnsupportedOverlayError`.
6. **Delta Provenance Emission**: Writes `delta-provenance-manifest.json` into the output directory, capturing source lock hashes, vendor overlay component hashes, candidate delivery hashes, detected layout types, and delta metrics.

## Supported Layouts

- **Directory-in-mcaddon**: Subdirectories inside outer archive (e.g. `Pack_BP/manifest.json`, `Pack_BP/scripts/`).
- **Direct pack**: Root manifest and scripts in `.mcpack` files.
- **Nested .mcpack**: Outer `.mcaddon` containing `.mcpack` archives; the builder unpacks, overlays, repacks the nested archive deterministically, and preserves surrounding nested packs and assets intact.

## CLI Usage

```bash
python3 server-addons/compatibility/build.py \
  --packs-dir /path/to/original/packs \
  --output-dir /path/to/candidate/output \
  [--vendor-dir server-addons/compatibility/vendor] \
  [--lock-file server-addons/economy/config/compatibility-lock.json] \
  [--targets landclaim worldborder stalkers] \
  [--copy-untouched]
```

### Options

- `--packs-dir, -p`: Path to directory containing original pack archives (required).
- `--output-dir, -o`: Path to separate directory for candidate output archives (required; must differ from packs-dir).
- `--vendor-dir, -v`: Path to vendor overlay directory (default: `server-addons/compatibility/vendor`).
- `--lock-file, -l`: Path to lock metadata file (default: `server-addons/economy/config/compatibility-lock.json`).
- `--targets, -t`: Optional subset of vendor overlay targets to build.
- `--copy-untouched`: Copy non-overlaid locked archives from packs-dir into output-dir with verified SHA-256 hashes.

## Programmatic API

```python
from build import build_overlays

result = build_overlays(
    packs_dir="/path/to/original/packs",
    output_dir="/path/to/candidate/output",
    vendor_dir="server-addons/compatibility/vendor",
    lock_file="server-addons/economy/config/compatibility-lock.json",
    targets=["landclaim", "worldborder", "stalkers"],
)

print("Targets built:", result["targets_count"])
print("Provenance manifest:", result["provenance_manifest"])
```
