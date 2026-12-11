# Central Town iMac setup

## Checkpoint

Start with the December 5 [implementation plan](DEVICE-FINDINGS-IMPLEMENTATION-PLAN.md).
The stopped town from device session #374 uses Bedrock 1.26.60.6 and the exact
16-pack production candidate, with 7 behavior packs and 9 resource packs. The
release manifest SHA-256 is
`c1e07482c36b59b0484ea51048d9ea9632f7fa19848441f678a1556edfce71f6`.
The Docker image ID is
`sha256:df504f2334db85a6cb4e69808e04e6d13d2c351358c7bcb51a9ab0bd277b18ba`.
Runs #368–369 verified the stack and native cold restore. Runs #370–371 verified
the upgraded copied town and its paired rollback. Runs #372–374 tested on
devices. Both new NPCs were verified on the copy, including after a clean stop.
#374 stopped cleanly and includes the device session's saved writes. The
implementation plan tracks the six open December 5 changes and the deferred
grave investigation. Arena Ready and refunds are already in this candidate.

## Verify and restore

On this iMac, the verified transfer, recovery tree, writable test server,
benchmark results and Endstone downloads are in `.central-town-private/`
at the worktree root. The directory is excluded from Git locally. The
existing stopped containers reach `test-server/` through the compatibility
symlink at `~/central-town-imac-private`. For new containers use the
worktree path for the bind mount.

1. Keep the transfer folder private. It includes player saves, allowlist and
   operator IDs, logs, and screen footage. In that folder run
   `shasum -a 256 -c SHA256SUMS`. Use the directory as a sealed source for
   subsequent copies.
2. Clone the local bundle to a new checkout with
   `git clone -b central-town-imac-2026-12-05 central-town.git.bundle central-town-source`.
   Confirm the commit against `TRANSFER-INVENTORY.txt`. All Git refs captured by
   the bundle are visible with `git bundle list-heads central-town.git.bundle`.
3. Extract `recovery-history.tar.gz` into a new private recovery directory.
   The archived tree uses its original relative paths. Read
   `workspaces/codex/CODEX_HANDOFF.md` and
   `workspaces/codex/evidence/DEVICE-FINDINGS.md`. In
   `workspaces/device-findings-successor/native-qualification/copied-town/`,
   preserve `server/` (post-#374), `rollback/` (rehearsed prior pair), and
   `upgrade-transaction/paired-before/` (exact pre-install pair). The frozen
   predecessor is `workspaces/archive-e43a9186/`. Refer to
   `native-proof-backups.tar.gz` for the Bank and certified release proof
   backups. The final native ledger snapshot, Hunt V20 archive, and recording
   are in `inputs/`. Archived paths tied to the MacBook are historical. Rebase
   any paths needed for new work and reconcile the ledger before invoking a
   qualification script. Keep the historical receipts and seals intact.
4. Create a fresh Docker-shared directory and copy the entire stopped
   `copied-town/server/` into it, including `worlds/`, BDS, both pack
   directories, config, server properties, allowlist and permissions. Before
   the first boot, verify its SHA-256 inventory against
   `copied-town-server.sha256`, running `shasum -a 256 -c` from the restored
   server directory. Verify the rollback copy the same way using
   `copied-town-rollback.sha256`. Use the rollback only as a complete pair.

## Start the private test copy

Start Docker Desktop and Tailscale on the iMac. Check the iMac CPU architecture
and Docker's ability to run `linux/amd64`, using amd64 emulation on Apple
Silicon. Load `bedrock-image.tar.gz` with `docker image load -i`. Check the
image ID and architecture with `docker image inspect`. The pinned ID is the
OCI index digest. The linux/amd64 image config digest is
`sha256:007d55a2c2a9e44fdcbec651ce7a511917403e6310538411293a96032f108331`.
Use Docker Desktop’s containerd image store to retain the index on load.
Record Docker VM and
container resource settings. Start with the previous 4 vCPU / 4 GiB limits for
an apples-to-apples smoke test. The iMac's 64 GB is host capacity and the
container limit is a separate setting.

For future iMac test builds, verify the restored server tree against its
inventory first. Then set `view-distance=10` in the writable copy's
`server.properties` and retain `tick-distance=4`. Check both values in the
Bedrock startup log. Apply this setting to the test copy only.

Use the copied world's existing NetherNet configuration and the iMac's actual
tailnet address. The #374 configuration had container port 19132 and host port
19145 for both TCP and UDP. Check that 19145 is available and that Docker can
bind the specific tailnet IP. Set `CT_SERVER` to the absolute path of the new
writable test copy and `CT_IP` to the iMac's Tailscale IPv4 before running:

```sh
test -x "${CT_SERVER:?Set CT_SERVER to the restored test copy}/bedrock_server"
test -n "${CT_IP:?Set CT_IP to the iMac Tailscale IPv4}"
docker run -di --name central-town-imac-test --restart=no --pull=never \
  --platform linux/amd64 --network bridge --cpus 4 --memory 4g \
  -p "$CT_IP:19145:19132/tcp" -p "$CT_IP:19145:19132/udp" \
  --mount "type=bind,src=$CT_SERVER,dst=/srv/bds" \
  --workdir /srv/bds --env LD_LIBRARY_PATH=/srv/bds \
  --entrypoint /srv/bds/bedrock_server \
  sha256:df504f2334db85a6cb4e69808e04e6d13d2c351358c7bcb51a9ab0bd277b18ba
docker port central-town-imac-test
docker logs --tail 120 central-town-imac-test
```

Verify that Docker published both ports on the iMac's tailnet address. If the
specific bind fails, check Docker Desktop networking and Tailscale before
retrying. Preserve tailnet-only access. Check `Server started.`, Bedrock
1.26.60.6, and the Economy runtime fields `healthy=true`,
`invariantHolds=true`, `discrepancyCoins=0` and `commandsRegistered=true`.
Confirm the new endpoint on a device with the existing allowlist, then record
the iMac Tailscale hostname and port, the attached server directory, and the
result. For shutdown, send `stop` in the attached Bedrock console and verify
exit code 0. Keep the original world's files and live deployment outside this
test setup.

## Continue the implementation plan

Use the checkpoint branch as the development base. When resuming development,
follow the six December 5 items in the plan with their acceptance checks. Use
a separate upgrade copy for updated packs and verify the full pack stack on a
phone. The grave recording and timing evidence are preserved for the deferred
investigation. Docker RAM pressure remains a hypothesis. Measure it against
server ticks and client timing when the owner resumes that work.
