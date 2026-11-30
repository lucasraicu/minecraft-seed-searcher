# Native test profiles

Each machine that runs native BDS tests has one profile here. Profiles are committed;
everything they point at outside the repo (scratch, budget ledger, fixture world, Docker
images) stays on that machine.

| Profile | Machine | Image | Starting world |
|---|---|---|---|
| `lucasraicu-legacy` | original Mac (account `lucasraicu`) | `runtime/IMAGE.json` (unchanged; past results hash it) | `bank-layout-probe-1` level.dat |
| `lraicu` | this Mac (account `lraicu`) | built from `runtime/portable/Dockerfile` | creative flat, seed 12345, spawn 0,4,0, Beta APIs on |

**Which profile is active:** `$NATIVE_PROFILE`, else the profile whose `match.home` is
`$HOME`. Check with `python3 runtime/native_profile.py show`.

## Setting up a new machine

1. Add `runtime/profiles/<id>.json` (copy `lraicu.json`; change `id`, `match.home`,
   `docker.bin` and the campaign).
2. Add the campaign's approval file with `"approved": false` and the proposed budget.
   It only becomes `true` after the user approves native runs on that machine.
3. With approval, run:
   - `python3 runtime/native_profile.py build-image`: downloads the official server zip
     (checked against `DOWNLOAD_LOCK.json`), builds the portable image, and records its
     id and recipe fingerprint in the profile. No budget used.
   - `python3 runtime/native_profile.py bootstrap-fixture`: one budgeted BDS boot that
     creates the starting world and records its hash in the profile.
4. Run native tests as usual. Results record `nativeProfile` and `imagePinned`;
   non-legacy results are named `RESULT_<phase>_<id>_<n>.json`.

## What the evidence gates accept

`generate_bank_setup.py` and `generate_competitive_qualification.py` accept a native
result if its image belongs to any registered profile:
- **Legacy profile:** its `IMAGE.json` pin.
- **Other profiles:** their recorded image id, but only while the profile's
  `recipeSha256` still matches the recipe files and server zip hash. Editing the recipe
  without rebuilding the image makes that machine's results unacceptable until it is
  rebuilt.

## Not yet profile-aware

These runners still read `runtime/IMAGE.json` and the legacy paths, so they only run on
the legacy machine until they are moved over:
- `competitive-survival-2026-10-28`: `integrated_native.py`, `auction_native.py`,
  `release_native.py`, `map_native_capability.py`, `setup_usability_install.py`,
  `install_reviewed_candidate.py`, `admin_block_edit_install.py`
- `multiplayer-readiness-2026-11-30`: `native_check.py`, `town_check.py`
- `runtime`: `native_check.py`, `wall_screen_check.py`

`harness.py` is deliberately unchanged: it is a hashed input of past results, and
profiles apply the image, campaign and Docker location to it from outside.
