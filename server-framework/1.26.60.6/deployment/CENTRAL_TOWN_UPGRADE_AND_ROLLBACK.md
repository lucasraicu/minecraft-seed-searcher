# Central Town 16-pack upgrade, comparison and rollback

Applies to the 16-pack Central Town release (7 behaviour packs, 9 resource packs) and the existing world selected for it, **Central Town Device Test**. Every step changes nothing until the separate deployment approval is recorded. The historical Creative route (`deployment/promote.py`) and the 19-pack reviewed installer now refuse at once. Use only the tools below.

| Tool | Purpose |
| --- | --- |
| `source/reviews/competitive-survival-2026-10-28/central_town_release.py verify-stack` | Read-only check of the exact manifest, file hashes, dependencies, preview-pack exclusion and VCMC parity |
| `.../central_town_install.py` | Preflight by default. With `--execute`, takes the paired backup, installs and verifies, and rolls back automatically on failure. It never starts or stops a server |
| `.../central_town_paired_restore.py` | Verifies a paired backup, or restores it into a fresh location and verifies it |

## 1. Preconditions (refused automatically if missing)

1. Separate owner approval for this deployment. Pass it verbatim with `--approval-evidence`.
2. The final integration manifest and **its own** capture/cold-restore certificate. A certificate for another manifest is refused as stale. Fixture certificates (`--allow-fixture-certificate`) are for marked disposable roots only and are never production-eligible.
3. A **clean stop**. The container must be stopped with exit code 0 and restart policy `no`, and its `/srv/bds` mount must be the given server root. The selected save's last recorded exit was **137**, so the installer refuses it until it has been booted and stopped cleanly (on a disposable copy first, per the plan).
4. Server configuration: `gamemode=survival`, `allow-cheats=false`, `default-player-permission-level=member`, `online-mode=true`, `level-name=<world>`. Operator defaults, cheats on and missing keys are refused before any change.
5. The world lists only release packs or retired packs (Dynamic Lighting `657087d5…`/`f94c7e73…`, Silent Movement). A world or server that contains the preview pack `4d89f353-4a42-4750-8021-cec912d6e602` is a preview copy and is refused.
6. Free disk space of at least twice the server root.

## 2. Preflight (no changes)

```sh
cd source/reviews/competitive-survival-2026-10-28
python3 central_town_release.py verify-stack --manifest RELEASE_STACK.json \
  --pinned-manifest <frozen candidate RELEASE_STACK.json> --certificate RELEASE_VERIFICATION.json
python3 central_town_install.py --server <server root> --world "Central Town Device Test" \
  --container <name> --image-json ../../../runtime/IMAGE.json \
  --pinned-manifest <frozen candidate RELEASE_STACK.json> --transaction <new dir outside the server root>
```

The output is `PREFLIGHT_PASSED_NO_CHANGES`, with `productionEligible`, the script permissions to be written and any pack folders that would be displaced.

## 3. Record the pre-upgrade state

Restore the paired backup into a disposable copy and boot it on the **prior** runtime and packs. Do not boot the original. Record these values on that copy:

| Area | What to record | Source |
| --- | --- | --- |
| Balances and backing | `totalAccounts`, `totalCoins`, `reserveDiamonds`, `discrepancyCoins`, `invariantHolds`, quarantine counts, Treasury free/held | `[ECONOMY_RUNTIME]` startup line; staff Treasury view |
| Items in custody | `activeStalls`, `activeLots`, grave count, pending deliveries, Hunting Cache tokens/receipts | runtime line; staff menus |
| Claims | count, civic claims and bounds | Land Claim `landClaimData_v4_Final` (head plus generation chunks); staff claim list |
| Teams | team IDs, members, base claims | Land Claim team bases; Economy team records |
| Paid deadlines | open Daily/Mega rounds with paid tickets and escrow, Crown lots with bid/settle deadlines, funded bounties, held standings weeks | staff lottery/auction/bounty/standings views |
| Lectern owners | `ba2:lecterns` raw bytes and SHA-256, plus any `ba:lectern:*` keys | world dynamic properties |
| Commissioning | `commissioned`, `registered`, `bankStructureHash`, gazebo origin/rotation | runtime line; setup status |
| Gazebo NPCs | Lottery & Auctions host: `bedrock_econ:gazebo_host_v1` record, actor ID, `economy:gazebo_host` proof and tag. Bounties NPC: its own registration key and proof (supplied by the Economy change) | world/entity properties; staff setup view |

## 4. Install (approved deployment only)

Run the preflight command again with `--execute --approval-evidence "<verbatim approval>"`. The installer:

1. copies the **entire** stopped server root (world LevelDB, both world pack lists, all BP/RP, `config/`, `server.properties`, `permissions.json`, `allowlist.json` and the runtime binary) into `<transaction>/paired-before`. The copy records every file's hash and size, the directories, the clean-stop evidence and the runtime revision. It then verifies the copy against the stopped source;
2. stages and hash-checks the 16 packs, moves any replaced or duplicate-UUID folders to `<transaction>/replaced` and installs the packs;
3. writes the exact BP and RP load lists, `config/default/permissions.json` (server, server-ui, server-admin, server-net) and `config/<Economy script module>/permissions.json`, which adds `@minecraft/server-gametest` for Economy only;
4. verifies that every file outside those paths is unchanged, including all world data, and that every installed pack matches the manifest.

If any step after the first change fails, the root is restored from the paired backup and verified (`ROLLED_BACK_AFTER_FAILURE`). If that restore fails, the status is `HELD_FOR_PAIRED_ROLLBACK_REVIEW` and nothing further happens. The receipt is `<transaction>/INSTALL_RECEIPT.json`. Starting the server is a separate, approved step. Set the restart policy back only after a healthy boot.

## 5. Compare after the first boot

Boot the upgraded **copy** first. Every row in section 3 must match, except changes the release intends:

- the world lists now hold the 16 release packs, without Dynamic Lighting;
- the Bounties NPC is newly registered opposite the Lottery & Auctions host;
- the old bounty monument blocks and protection remain, but its menu and labels are retired;
- recorded migrations (for example Economy feature records) keep the same funds, custody, receipts and deadlines.

The `[ECONOMY_RUNTIME]` line must report `healthy`, `invariantHolds` and `discrepancyCoins: 0`. `ba2:lecterns` must be byte-identical, or a verified superset when `ba:lectern:*` keys were migrated. A malformed lectern store must stay byte-identical, and its lecterns must stay locked. Any other difference blocks promotion.

## 6. Roll back (whole paired restore only)

Swapping packs or editing root pointers is not a rollback. With the server stopped:

```sh
python3 central_town_paired_restore.py verify <transaction>/paired-before
python3 central_town_paired_restore.py restore <transaction>/paired-before <fresh path>
```

Then, still stopped, rename the upgraded root aside and keep it, because it may hold accepted writes. Rename the restored root into place and start on the **prior** runtime revision recorded in `paired_backup.json` (`runtimeRevision`). Never open the upgraded world database with the older engine. The restored world returns to the backup point, so qualify it on a disposable copy before reopening the town.
