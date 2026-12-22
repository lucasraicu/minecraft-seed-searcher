# Reproduce the local checkpoint

Historical Phase 5 instructions. See the [current device build](RELEASE.md) and [six accepted preliminary benchmark runs](../verification/NETHERNET-50.md). The evidence applies to sanitized fixtures on this Mac.

## Inputs

The scratch directory is outside Git. Keep its stopped backups, source archives and logs together. Native evidence references the absolute paths of the stopped backup manifests. Moving the directory closes the corresponding qualification checks until the evidence is recreated. No one should transplant a successful flag from the previous version.

From the checkout root on this Mac, use Python 3.11 and Node 20.20.2.

```bash
export REPO="$PWD"
: "${CT:?Set CT to the local directory that contains work71}"
export CT
export R="$CT/work71"
export PATH="$R/node-v20.20.2-darwin-x64/bin:$PATH"
export PYTHONDONTWRITEBYTECODE=1
cd server-framework/1.26.71.1
(cd "$CT/Build-58" && shasum -a 256 -c SHA256SUMS)
python3 -B runtime/native_check.py
python3 -B runtime/candidate_check.py
python3 -I -B runtime/check_border.py --self-test
python3 -B source/server-addons/economy/tools/packaging/auction_qualification.py
python3 -B source/server-addons/economy/tools/generate_competitive_qualification.py --check
```

The baseline and candidate checks need the retained test logs and second assembly. They refresh local evidence files and never certify a release. The World Border self-test covers the pre-overlay source. The candidate verifier separately compares the final overlay and active files. The download inventory is in [DOWNLOAD_LOCK.json](../runtime/DOWNLOAD_LOCK.json). The image ID is in [IMAGE.json](../runtime/IMAGE.json). The recipe is a record of how the local runner was built. Rebuilding from an upstream base can change its ID and requires new evidence. Stock and Endstone had the same executable SHA-256 before and after boot. Endstone used the staged distribution with a matching version marker. There was no independent network download inside the test.

## Rebuild in an isolated copy

```bash
scratch=$(mktemp -d "$R/rebuild.XXXXXXXX")
cp -cR . "$scratch/framework"
cd "$scratch/framework"
(cd source/server-addons/economy && npm ci && npm run typecheck && npm test)
python3 -B runtime/reproduce_reference.py
(cd source/server-addons/compatibility && node check.mjs && python3 -B -m unittest discover -s tests -p test_builder_regressions.py)
(cd source/server-addons/economy && npm run build && npm run validate:pack && npm run package && npm run verify:dist)
python3 -B runtime/safety.py "$scratch/first"
python3 -B runtime/safety.py "$scratch/second"
diff -qr "$scratch/first" "$scratch/second"
```

The temporary copy uses the APFS clone facility. Keep dependencies and generated package archives private. The historical comparison script recompiles the comparison bundle in a temporary directory using two archived feature switches and tests exact byte equality to the first boot. The standard packager verifies the current evidence separately. See [current qualification](../source/server-addons/economy/generated/competitive-native-qualification.json).

For an explicitly authorized offline retest choose a new label for each test root and log. Use the version-local stage and run scripts. Do not reuse a writable root except for the intended cold restart. An offline test root has authentication disabled. It must only be executed with Docker network mode none. Do not use these settings to host a server.

```bash
label="fresh-check-$(date +%s)"
python3 -B runtime/stage.py "$scratch/first" "$label" fresh
python3 -B runtime/run_local.py "$label" stock "$label-1" list
python3 -B runtime/run_local.py "$label" stock "$label-2" list
```

For conversion, replace fresh with converted and choose another unused label. Give Endstone an independent root and pass endstone as engine. The local image uses Linux amd64, four CPUs and at most four GiB per test. Docker allocation was left at 12 CPUs and 8,321,806,336 bytes. The router, firewall, VM and existing servers were untouched. Keep the ledger, bank and competition backups alongside the original records under the scratch root.

## Rechecking scoped behavior

Use fresh test labels. These examples depend on the offline image, the original scratch directory and the sealed input fixtures. The first two probes use the retained safety-2 build and replace the Economy entry point on a disposable copy. All other active files are checked against the final build. The last two use the real candidate Economy startup with isolated test wrappers.

```bash
node runtime/build_native.mjs bank_unload
node runtime/build_native.mjs surveyor
python3 -B runtime/port_probes.py bank_unload repeatBank stock safety
python3 -B runtime/port_probes.py surveyor repeatSurvey endstone safety
python3 -B runtime/fixture_trial.py repeatClaims endstone candidate
python3 -B runtime/fixture_trial.py repeatLegacy stock candidate legacy
```

The native market inventory capture and restore used bankA, inventoryCap and inventoryCold. The separate member_trial.py used the stopped inventoryCap copy with default member permissions. arena_trial.py chained casual and ranked singles and doubles, free-for-all and stopped restore. Their production inputs and backup hashes are bound to the stored reports. Use a private version clone for new proof generation. Rebuilding an entry in place may invalidate an earlier result. The final boot verifier reads retained logs by default. Passing an engine name starts a new series with fixed labels, which requires a separate empty test workspace for those names. Do not remove or overwrite the earlier roots.

## Recovery

Never open a converted save on 1.26.60.6. To rehearse the original fallback, verify the three archive hashes and both archived inventory checks first. Use a new scratch label and the control mode of stage.py, which clones the original engine, configuration, packs and world as a unit and applies the offline authentication settings to the disposable copy only. Start with engine old. The two completed boots are restore58 and restore58-2. The stored copy is a sanitized test fixture. A production rollback would require a recent, stopped backup of the actual played world and its matching server, configuration and packs.
