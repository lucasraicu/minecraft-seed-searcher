# Central Town Build 58 reproduction

This guide covers the December 7, 2026 checkpoint for Bedrock Dedicated Server
1.26.60.6 (protocol 2225) and Endstone 0.11.15. Both use the same Bedrock
executable, 6 active behavior packs and 8 active resource packs, including
Economy RP 1.3.13. This checkpoint includes the inventory delivery and refresh
changes, Arena Practice, Map Surveyor, the exact-name rankings exclusions for
`TownMapSurveyor` and `TownSetup`, the 64 × 64 player and team land-claim cap,
automatic bounty tracking, Rules Guide updates and the benchmarked script
optimizations.

## Restore the exact fixtures and runner

Check out the Build 58 source checkpoint and copy the following files from
the private transfer directory.

| File | Contents |
|---|---|
| `Central-Town-Build-58-private.tar.gz` | Sealed Endstone and stock BDS server trees, test worlds, all installed packs and assets, runtime configuration, Build 58 source snapshot and archived results |
| `Central-Town-Build-58-benchmark-tools.tar.gz` | Harness, Linux amd64 load bot, pinned cache, workload and machine settings, overlays, Spark 0.6.3 plugin, profile analyzers and replay launcher |
| `Central-Town-Build-58-runner-linux-amd64.tar.gz` | Export of `central-town-spread50-runner:0.11.15`, including the Endstone runtime and locked Python dependencies |
| `SHA256SUMS` | SHA-256 checksums for the three archives |

The server archive contains test saves, access lists and server configuration.
Keep the transfer directory private. The most recent played device saves are
on the original host. A migration of those worlds uses a separate clean-stop
backup with the corresponding packs and configuration. [World transfer procedure](../DOCKER_TEST_WORLD.md)

Use Docker with Linux amd64 support and host Python 3.11 or later. On a native
x86-64 Linux host or an Intel Mac, the runner uses the same ISA as the original
tests. On ARM, amd64 emulation changes the performance conditions. Use a local
Docker daemon and a Docker-shared extraction directory. Set `CT_TRANSFER` to
the directory containing the three archives and checksum file. Start with a
new directory so fixture paths and checksums are reproducible.

```sh
umask 077
cd "$CT_TRANSFER"
shasum -a 256 -c SHA256SUMS
export CT_REPLAY="$(mktemp -d "$CT_TRANSFER/replay.XXXXXX")"
tar -xzf Central-Town-Build-58-private.tar.gz -C "$CT_REPLAY"
tar -xzf Central-Town-Build-58-benchmark-tools.tar.gz -C "$CT_REPLAY"
docker image load -i Central-Town-Build-58-runner-linux-amd64.tar.gz
docker image inspect central-town-spread50-runner:0.11.15 \
  --format '{{.Id}} {{.Os}}/{{.Architecture}}'
python3 -B "$CT_REPLAY/benchmark-kit/replay.py" check
```

The image ID must be
`sha256:37784e98ab1824e2f3b5e4904ab51c04ab964257d4ff368ed7644724e8f0de0f`
and the platform must be `linux/amd64`. The preflight checks every fixture
file against `MANIFEST.json`, imports the pinned Endstone runtime and resolves
cached BDS with networking disabled. The BDS executable SHA-256 is
`ea16b541a448e07c337848d2c5f37321b706554b5216dd942f3f11e7a8ed2bad`.
Keep the fixtures sealed and use writable copies for play testing.

## Play-test Endstone or stock BDS

Set `CT_ENGINE` to `endstone` or `bds`. Copy the matching server tree and
keep its world and all pack folders together. The active pack lists are
`world_behavior_packs.json` and `world_resource_packs.json` in the world
folder. The copied settings require resource packs with
`texturepack-required=true`, enable authentication and preserve the allowlist.
The add-on network grant for VCMC is in `config/default/permissions.json` and
includes `@minecraft/server-net`.

```sh
export CT_PLAY="$(mktemp -d "$CT_REPLAY/play-${CT_ENGINE}.XXXXXX")"
cp -R "$CT_REPLAY/build58/$CT_ENGINE/server/." "$CT_PLAY/"
```

For device access, apply the destination-host networking steps to
`$CT_PLAY/server.properties`. Replace the archived NetherNet address with
the destination's reachable IP, set the TCP signaling port, and set the
advertised UDP port or range and its container mapping. Use separate TCP and
UDP host ports for each engine if running both. Use a separate VCMC room for a
parallel copy and verify relay connectivity and two-way audio on the devices.
Confirm the intended allowlist belongs to this copy. [NetherNet and private client access](../DOCKER_TEST_WORLD.md#3-configure-this-computers-network-then-start)

Use the loaded runner image as the runtime. In the `docker create` recipe
from the network guide, use a bind mount of `$CT_PLAY` at `/srv/bds`, set
`--workdir /srv/bds` and keep `-e LD_LIBRARY_PATH=/srv/bds`. Use the
following entrypoint and arguments for the selected engine.

| Engine | Docker entrypoint | Arguments after the image |
|---|---|---|
| Endstone | `--entrypoint endstone` | `--server-folder /srv/bds --yes` |
| Stock BDS | `--entrypoint /srv/bds/bedrock_server` | None |

For Endstone, write the Bedrock version marker before starting the copy.

```sh
printf '26.60\n' > "$CT_PLAY/version.txt"
```

Confirm server startup, Economy health and signaling, then verify join and
resource pack enforcement with a signed-in Bedrock client. To preserve the
test save, send `stop` through the server console and wait for a clean exit
before copying the world.

## Rebuild and verify the source

The versioned framework keeps the Economy TypeScript, data and pack sources,
the compatibility builder and overlays, and the pinned native staging and
verification tools. The Git checkout also includes the original vendor
archives required by the compatibility lock. The sealed private fixtures
contain the exact deployed pack files for this candidate. [Framework](../../server-framework/1.26.60.6/README.md) · [Add-on compatibility builder](../../server-framework/1.26.60.6/source/server-addons/compatibility/README.md) · [Native feature verification](../../server-framework/1.26.60.6/verification/FEATURE_MATRIX.md) · [Promotion and rollback](../../server-framework/1.26.60.6/deployment/CENTRAL_TOWN_UPGRADE_AND_ROLLBACK.md)

From the repository root, with Node 20.20.2 and Python 3.11 or later, run
the checks and rebuild the exact Economy bundle. The archived release
qualification receipts remain associated with their recorded inputs.
Packaging a fresh release requires fresh auction and bank native evidence.

```sh
export CT_REPO="$(pwd -P)"
export CT_BUILD="$(mktemp -d)"
cd "$CT_REPO/server-framework/1.26.60.6/source/server-addons/economy"
npm ci
npm run typecheck
node tools/core_check.mjs
node tools/gameplay_check.mjs
node tools/bank_check.mjs
node tools/runtime_check.mjs
npm run validate:pack
./node_modules/.bin/esbuild src/main.ts --bundle --format=esm \
  --target=es2022 --platform=neutral --outfile="$CT_BUILD/build58-main.js" \
  --external:@minecraft/server --external:@minecraft/server-ui \
  --external:@minecraft/server-admin --external:@minecraft/server-gametest \
  --external:@minecraft/server-net --external:@minecraft/common \
  --external:@minecraft/vanilla-data
shasum -a 256 "$CT_BUILD/build58-main.js"

cd ../compatibility
node check.mjs
python3 -m unittest discover -s tests -p test_builder_regressions.py
cd ..
python3 compatibility/build.py \
  --packs-dir "$CT_REPO/server-framework/1.26.52.3/original-addon-archives" \
  --output-dir "$CT_BUILD/compatibility" \
  --vendor-dir compatibility/vendor \
  --lock-file economy/config/compatibility-lock.json --copy-untouched
```

The Economy bundle SHA-256 is
`7b9ad51a280769a931647007fb39b11b579aa11f8bddbd2ba88604f464664a45`.
The source checkpoint passed typecheck, pack validation, 903 core tests,
1,064 gameplay tests, 440 compatibility checks, eight compatibility builder
tests, eight bank test entries and 33 runtime suites. Per-engine build and
verification receipts are under `build58/` in the server archive.

## Replay the 50-bot timing and profiles

The final timing comparison ran with four Docker vCPUs and about 10 GB
allocated to Docker. In `machine-in-use.toml`, server threads use vCPUs 0–2
and the bot driver uses vCPU 3. Each run has an 8 GB container limit and
`--network none`. The harness mounts the sealed fixture read-only and uses
its local cache and separate writable world copy. It runs 50 bots in distinct
cells with view distance 8, simulation distance 4 and a 75-second steady
window. Record background load. The original figures include other device
sessions, and results will vary with hardware and contention.

```sh
docker info --format '{{.NCPU}} {{.MemTotal}}'
python3 -B "$CT_REPLAY/benchmark-kit/replay.py" timing
```

The timing replay runs Endstone, BDS, BDS, Endstone in that order, with a
60-second cooldown before each subsequent attempt and at most one retry per
slot. An accepted run must pass every original diagnostic, including terrain
settling, coverage of at least 0.8, clean exit and clean scripts. The launcher
writes host load, top CPU processes, per-run diagnostics and the averages to
the kit's `baseline-spread50.2J1UvS/results/` tree. The historical results
and raw runs are in `build58/evidence/` in the server archive.

| Engine | Average steady TPS | Average main-thread CPU ms per tick |
|---|---:|---:|
| Endstone 0.11.15 | 19.23 | 45.78 |
| Stock BDS 1.26.60.6 | 18.03 | 55.42 |

Run the profiles separately. Spark 0.6.3 saves the join and terrain capture
and the steady capture locally. Its plugin SHA-256 is
`eff0bb68c9d24bec9e3abb5e99b0ec15e3d7cf4c8a9ef968fc37c6c0be8942b7`.
The Script API capture uses the short join and steady windows. Its
start/stop commands trigger the measured-interventions timing diagnostic by
design. Keep both profile runs out of the TPS averages.

```sh
python3 -B "$CT_REPLAY/benchmark-kit/replay.py" spark
python3 -B "$CT_REPLAY/benchmark-kit/replay.py" script
```

Open each mode's `summary.json` for the `private-profiles` paths.
`baseline-spread50.2J1UvS/profile-summary.py` analyzes Spark captures.
`script-profile/analyze.py` reads an individual `.cpuprofile`.
The corresponding archived receipts and profiles are under
`build58/evidence/spark/` and
`build58/evidence/script-profile-short.swbFl0/`.
