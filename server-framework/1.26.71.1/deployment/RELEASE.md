# Rebuild and recovery for the device candidates

[Acceptance checklist](DEVICE-CHECKLIST.md) · [Offline evidence](../verification/RELEASE-CANDIDATE.md) · [Build 58 inputs and Phase 5 recovery](LOCAL.md)

## Reproduce the approved bytes

Use the local checkout with the private inputs on this Mac. Python 3.11, Node 20.20.2, the installed Economy dependencies, the original safety checkpoint and the sealed Build 58 inventory are required. The source changes are in this project. This checkout includes the add-on source, sealed pack snapshots and both verified overlays. For standalone archive verification from the framework directory, run `python3 -B runtime/release_check.py packages/device-rc/Central-Town-1.26.71.1-plain.zip packages/rc-plain` and repeat with `heads`. Full native reproduction also requires the local backups, installed dependencies and original evidence. Set `R` privately to your local work71 directory. The optional benchmark launcher needs `S` pointing to the frozen baseline under its benchmark-kit directory. Keep any authorized local full-wall grant outside Git at `source/reviews/client-polish-2026-11-30/native/NATIVE_APPROVAL.local.json`.

```bash
cd "$HOME/Downloads/minecraft-seed-searcher"
export REPO="$PWD"
: "${R:?Set R to the absolute path of your local work71 directory}"
export R
export PATH="$R/node-v20.20.2-darwin-x64/bin:$PATH"
export PYTHONDONTWRITEBYTECODE=1
unset PYTHONOPTIMIZE
cd server-framework/1.26.71.1
python3 -B runtime/release_check.py --self-test
python3 -B runtime/rc_check.py
python3 -B runtime/rc_registry_test.py
bash runtime/rc_rebuild.sh
```

The first checks use stored evidence. The rebuild creates a fresh directory under work71, copies only the runtime, source and sealed Phase 5 input, rebuilds both outputs and compares their contents and ZIP bytes. It refuses to replace either accepted package. The verifier checks pack order, grants, inventory and forbidden payloads. Keep the private inputs and the old archives with the results.

The [archive runner](../runtime/rc_matrix.sh) uses new offline Docker copies, two engines and a unique run prefix. It requires no running containers. Reproduce a contemporary Build 58 ledger first, because auction expiry changes the snapshot even without players. The recorded comparison used `CT_REFERENCE=control22`. Never replace a reference with candidate output. Keep a dated control, verify its independent cold repeat and review every field before pinning another reference. No networked runs or live saves are part of this runner.

The [device preparer](../runtime/rc_device.py) accepts only a new output directory and private local inputs. It creates two authenticated, unstarted copies with empty allowlists. The optional [network-isolated startup diagnostic](../runtime/rc_device_smoke.py) cannot complete online sign-in without access to Minecraft services. Test signed-in startup on the supervised network. Do not disable authentication on any reachable server.

## Network settings and privacy

- Use 1.26.71.1 on both engines. The [tested Endstone settings](endstone.toml) keep the 4,000 ms per-address throttle, 500 packets per second and 5 MiB per second decompression limit. No proxy is assumed. Stagger the first two joins. Record simultaneous failures separately and test a third client behind the same address when available. Keep protection on during diagnosis.
- Prepared settings use NetherNet, UDP 19132, view 8, simulation 4, required textures, restricted members, no public IP override, no LAN advertisement and BDS server telemetry off. Use direct Add Server. Do not change the router or firewall for this check.
- BDS telemetry and Endstone are separate. Endstone’s default STUN addresses remain configured. Its telemetry behavior and live outbound traffic were not verified by the network-isolated tests. Review before any public deployment. VCMC needs its own private room and a live voice test. Do not put room secrets in the distribution.
- If command aliases conflict, use `ba:admin`, `vcmc:menu` and `vcmc:admin` where authorized. Check operator and Surveyor exclusion separately.

## Portrait changes

Only synthetic examples ship. The Economy award uses the target’s permanent Economy account ID. A display name has no ownership authority. The data pack includes a derived lookup tag, which is pseudonymous and provides no authentication. Unrecognized or ambiguous lookups fall back to the named vanilla award. No runtime skin lookup is needed.

1. In a separate private build copy, record explicit permission to distribute the skin, icon and display label to all players receiving the resource pack. Confirm the exact Economy account UUID. Do not put real profiles in the tracked examples or upload private data.
2. Keep an immutable copy of the last issued ID-to-account registry in `runtime/portrait_history.json`. In `runtime/head_profiles.json`, add a unique lowercase ID ending in `_head`, the account UUID, display name and `consentToRedistribute` set to true. For real artwork omit `palette` and `synthetic`. Use only authorized 64 × 64 classic PNGs and matching 16 × 16 icons in `runtime/local_skins/<id>.png` and `<id>_icon.png`. Review the art, file format and metadata locally.
3. A rename keeps the account and ID. For removal keep the ID and account, use a neutral label, set `retired` to true and set the palette to eight copies of `555555`. Remove private art from future builds. Never delete or reassign an issued ID. Prior clients may retain cached assets.
4. Bump the portrait pair version in `runtime/rc_heads.py`, generate the data and resource pair, refresh their activation versions, inventory and ZIP in the private build. Confirm the Economy bundle stays byte-identical. Save the new history including retired entries and repeat the native and device checks before distribution. Registry changes require a new pack download. They require no Economy logic change.
5. Keep an unplaced trophy to preserve its original receipt and lore. Display blocks only retain the portrait type after mining. Never remove the add-on from a world that has used it.

## Recovery

1. **Engine problem** — Stop the 1.26.71.1 test server cleanly and save a complete copy. Run stock 1.26.71.1 on a copy of that same save with exactly the same packs, grants and activation files. Check the ledger, claims and inventory before admitting testers. Stock omits Endstone plugin behavior.
2. **Pack or save problem** — Restore the paired pre-test save, packs, configuration and correct binary into a separate directory. Never load a heads save without its matching portrait pair. Preserve a failed save for investigation.
3. **Full Build 58 recovery** — Restore the complete untouched Build 58 set on 1.26.60.6 using a compatible older client. A 26.71 client cannot use this as its immediate fallback. Never open the converted database with the old engine. Returning to an earlier backup also discards later progress on that branch.

Before live migration, obtain separate authorization for a stopped backup and an isolated dry run on a copy of the actual played world. Inventory oversized stacks and affected containers before first open. Compare item counts, balances, reserves, escrow, claims, graves and player identities after conversion. Record and explicitly resolve every clamp or discrepancy. Device sign-off alone does not approve deployment.
