# Docker test world on another computer

This procedure covers our **Bedrock 1.26.60.6 / economy 1.3.1 / nineteen-pack**
test setup. Choose **A** to transfer the exact existing world and runtime, or
**B** for a fresh world using the checked-in addon release. All runtime files and
private backups stay outside the Git checkout. Neither route upgrades Bedrock,
starts the competition or freezes Day 0.

The original server is recorded at
`/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028/server`,
container `minecraft-framework-1.26.60.6-test-20261028`, world
`Framework 1.3.1 Empty Test 20261029`. The saved properties still select that
world. **Docker's daemon was unavailable during this documentation check on
November 21, 2026**, so its present running state and destination startup are
not verified. Historical startup receipts describe October's runs.

## 1. Install the tools

- **Mac:** install [Docker Desktop for your Mac architecture](https://docs.docker.com/desktop/setup/install/mac-install/),
  launch it and finish its first-run setup.
- **Windows:** install [Docker Desktop with WSL 2](https://docs.docker.com/desktop/setup/install/windows-install/)
  and use a WSL Linux shell for the commands below. Keep the checkout and runtime
  in WSL's Linux filesystem. Use Linux containers.
- **Linux:** install [Docker Engine](https://docs.docker.com/engine/install/)
  for your distribution, start its service and configure Docker access for your
  login. Docker Desktop is another option.

Install Git, Python 3.13 and curl. Node/npm are needed for source development,
as described in [the continuation guide](CONTINUE_ON_ANOTHER_COMPUTER.md), but
not for running the already packaged server. Authenticate GitHub and install
[Tailscale](https://tailscale.com/download) on the host and playing devices;
sign into the intended tailnet. Minecraft **Bedrock** clients must be compatible
with this pinned server version. A newer incompatible client requires a separate
server upgrade; do not silently substitute another engine.

Check that Docker is actually running:

```sh
docker version
docker info
docker run --rm hello-world
python3 --version
```

Use the Docker release supported by your OS. The recorded server image is
**linux/amd64**. Intel/x86-64 hosts run that architecture directly; Apple Silicon
needs working amd64 emulation, which must be verified on that machine. Docker
documents its [emulation settings](https://docs.docker.com/desktop/settings-and-maintenance/settings/).
The original container limit was four CPUs and 4 GiB RAM; give Docker enough
resources for that container plus its own overhead and other workloads.

On the destination, clone/pull the repository, enter its root and set paths in
one Bash-compatible terminal. Each later command block assumes these variables
are still set. Stop at any failed command.

```sh
set -eu
export MC_REPO="$PWD"
test -f "$MC_REPO/server-framework/1.26.60.6/runtime/IMAGE.json"
export MC_TEST_ROOT="$HOME/minecraft-framework-local-test"
export MC_TEST_CONTAINER="minecraft-framework-local-test"
export MC_TEST_IMAGE="bedrock-framework-local:1.26.60.6"
mkdir "$MC_TEST_ROOT"
```

`mkdir` must succeed without overwriting an existing test setup. Choose a new
path/name if those names are already in use. Never point these instructions at
the original live server folder. The local image tag above is deliberately
separate from historical image names and qualification receipts.

## 2A. Transfer the exact existing test world and image

Run this section **on the original computer**, with Docker available, in a
separate terminal. It clean-stops the original server for the backup, then
restarts it after a successful backup. Schedule that interruption when no one is
playing. This is a manual transfer procedure; no backup was performed merely by
adding this guide.

```sh
set -eu
export MC_SOURCE_CONTAINER="minecraft-framework-1.26.60.6-test-20261028"
export MC_SOURCE_SERVER="/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028/server"
export MC_TRANSFER="$HOME/minecraft-test-transfer-$(date +%Y%m%d-%H%M%S)"
mkdir "$MC_TRANSFER"

python3 - <<'PY'
import json, os, pathlib, subprocess, time
name = os.environ['MC_SOURCE_CONTAINER']
out = pathlib.Path(os.environ['MC_TRANSFER'])
def run(*args):
    return subprocess.check_output(args, text=True).strip()
def inspect():
    return json.loads(run('docker', 'inspect', name))[0]
d = inspect()
assert d['State']['Running'], 'Expected original server running; inspect manually if stopped'
assert any(m.get('Source') == os.environ['MC_SOURCE_SERVER'] and
           m.get('Destination') == '/srv/bds' for m in d['Mounts']), 'Wrong server mount'
assert d['Image'] == 'sha256:83500bb2c4b8cbd7a1a796fa3ae88b82a3e88264b3ec38973059c594328c64a2', 'Unexpected engine image'
meta = {'container': name, 'imageId': d['Image'],
        'restartPolicy': d['HostConfig']['RestartPolicy'], 'wasRunning': True}
(out / 'source.json').write_text(json.dumps(meta, indent=2) + '\n')
subprocess.run(['docker', 'image', 'save', '-o', str(out / 'image.tar'), d['Image']], check=True)
subprocess.run(['docker', 'update', '--restart=no', name], check=True)
subprocess.run(['docker', 'exec', name, 'sh', '-c',
                'printf "stop\\n" > /srv/bds/poc-console'], check=True, timeout=10)
deadline = time.monotonic() + 45
while inspect()['State']['Running'] and time.monotonic() < deadline:
    time.sleep(0.5)
state = inspect()['State']
assert not state['Running'] and state['ExitCode'] == 0, 'Clean stop not proven; do not copy'
print('Clean stop confirmed; create the archive before restarting.')
PY

tar --exclude='./poc-console' -czf "$MC_TRANSFER/server.tgz" -C "$MC_SOURCE_SERVER" .

python3 - <<'PY'
import hashlib, json, os, pathlib, subprocess
root = pathlib.Path(os.environ['MC_TRANSFER'])
hashes = {}
for name in ['image.tar', 'server.tgz', 'source.json']:
    with (root / name).open('rb') as f:
        hashes[name] = hashlib.file_digest(f, 'sha256').hexdigest()
(root / 'SHA256.json').write_text(json.dumps(hashes, indent=2) + '\n')
meta = json.loads((root / 'source.json').read_text())
policy = meta['restartPolicy']
value = policy['Name']
if value == 'on-failure' and policy.get('MaximumRetryCount'):
    value += ':' + str(policy['MaximumRetryCount'])
subprocess.run(['docker', 'update', '--restart=' + value, meta['container']], check=True)
subprocess.run(['docker', 'start', meta['container']], check=True)
print('Backup complete; original restart policy restored and server started.')
print('Check original startup logs, then transfer privately:', root)
PY

docker logs --tail 80 "$MC_SOURCE_CONTAINER"
```

The archive pairs all worlds, behavior/resource packs, engine files and private
configuration from the same stopped server. It excludes the console FIFO, which
the entrypoint recreates. Do not place this transfer directory on GitHub. If
any step fails, preserve the partial backup and inspect the original container;
do not force-kill it or copy its database while running. The commands only
restart the original after the complete archive and checksums were written.

Copy the transfer directory privately to the destination. There, in the terminal
from section 1, set its actual location and verify/extract into the unused root:

```sh
export MC_TRANSFER="$HOME/minecraft-test-transfer-REPLACE_WITH_YOUR_BACKUP"
python3 - <<'PY'
import hashlib, json, os, pathlib, subprocess, tarfile
root = pathlib.Path(os.environ['MC_TRANSFER'])
hashes = json.loads((root / 'SHA256.json').read_text())
assert set(hashes) == {'image.tar', 'server.tgz', 'source.json'}
for name, expected in hashes.items():
    with (root / name).open('rb') as f:
        assert hashlib.file_digest(f, 'sha256').hexdigest() == expected, name
dest = pathlib.Path(os.environ['MC_TEST_ROOT']) / 'server'
dest.mkdir()
with tarfile.open(root / 'server.tgz') as archive:
    archive.extractall(dest, filter='data')
subprocess.run(['docker', 'image', 'load', '-i', str(root / 'image.tar')], check=True)
image = json.loads((root / 'source.json').read_text())['imageId']
assert image == 'sha256:83500bb2c4b8cbd7a1a796fa3ae88b82a3e88264b3ec38973059c594328c64a2'
subprocess.run(['docker', 'image', 'inspect', image], check=True, stdout=subprocess.DEVNULL)
subprocess.run(['docker', 'image', 'tag', image, os.environ['MC_TEST_IMAGE']], check=True)
assert (dest / 'bedrock_server').is_file()
assert (dest / 'server.properties').is_file()
print('Transferred image and paired server state restored; continue at section 3.')
PY
```

Keep the transfer archive unchanged for recovery. Docker's documented
[image save](https://docs.docker.com/reference/cli/docker/image/save/) and
[image load](https://docs.docker.com/reference/cli/docker/image/load/) transfer
the runtime image; they do not include bind-mounted worlds, hence the separate
server archive. Do not substitute `docker export` for this pair.

## 2B. Build a fresh test server without the original Docker image

Skip this section if you used A. This route creates a **new** world. The existing
`runtime/Dockerfile` inherits a local old-engine image and expects an external
distribution directory, so a clone alone cannot build it directly. The temporary
Dockerfile below builds a gameplay runtime from Ubuntu instead. Its image ID
will differ; it does not reproduce the old automated native-reader environment
or qualify historical native receipts.

Obtain the exact Linux server archive from [Minecraft's official server
distribution](https://www.minecraft.net/en-us/download/server/bedrock). Review its
terms before downloading/running. The recorded URL is below; an old-version
download may no longer be available. If it fails, transfer the original image
using A or obtain the original hash-verified cached archive. Do not replace the
version or accept a different hash.

```sh
mkdir "$MC_TEST_ROOT/runtime"
curl --fail --location --retry 2 --user-agent 'Mozilla/5.0' \
  'https://www.minecraft.net/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.60.6.zip?download=1' \
  --output "$MC_TEST_ROOT/runtime/bedrock.zip"
python3 - <<'PY'
import hashlib, json, os, pathlib, zipfile
repo = pathlib.Path(os.environ['MC_REPO'])
root = pathlib.Path(os.environ['MC_TEST_ROOT']) / 'runtime'
lock = json.loads((repo / 'server-framework/1.26.60.6/runtime/DOWNLOAD_LOCK.json').read_text())
with (root / 'bedrock.zip').open('rb') as f:
    assert hashlib.file_digest(f, 'sha256').hexdigest() == lock['sha256'], 'Wrong engine archive'
with zipfile.ZipFile(root / 'bedrock.zip') as archive:
    assert archive.testzip() is None
    assert all(not pathlib.PurePosixPath(n).is_absolute() and '..' not in pathlib.PurePosixPath(n).parts
               for n in archive.namelist())
    archive.extractall(root / 'distribution')
assert (root / 'distribution/bedrock_server').is_file()
PY
cp "$MC_REPO/src/seed_search/realm/bds_tools/entrypoint.sh" "$MC_TEST_ROOT/runtime/entrypoint.sh"
cat > "$MC_TEST_ROOT/runtime/Dockerfile" <<'DOCKERFILE'
FROM ubuntu:22.04@sha256:5ec03bb3441e8b0bf3b4f9cd4629a1ae763010dc3035bb8da3ae6cf026486401
RUN apt-get update && apt-get install -y --no-install-recommends libcurl4 libssl3 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY distribution/ /opt/bds/
COPY entrypoint.sh /opt/entrypoint.sh
RUN chmod +x /opt/bds/bedrock_server /opt/entrypoint.sh
WORKDIR /srv/bds
ENV LD_LIBRARY_PATH=/srv/bds
ENTRYPOINT ["/opt/entrypoint.sh"]
DOCKERFILE
docker build --platform linux/amd64 -t "$MC_TEST_IMAGE" "$MC_TEST_ROOT/runtime"
```

Create a new **flat Creative** world in a compatible Bedrock client, enable cheats
and **Beta APIs** (the release uses beta Script APIs), and export it as a
`.mcworld`. Do this before building anything or setting up accounts. Transfer
that export to this host. This supplies native world metadata and its experiment
settings; `gamemode=creative` alone does not produce a flat world. The original
test world's Beta APIs setting is unrelated to the separate seed-search plan's
requirement to leave Ice Caves disabled.

Install the export and exact released packs, rather than rerunning historical
deployment scripts with this Mac's hardcoded paths:

```sh
export MC_FRESH_WORLD="$HOME/Downloads/Fresh-flat-test.mcworld"
python3 -B - <<'PY'
import hashlib, importlib.util, json, os, pathlib, shutil, zipfile
repo = pathlib.Path(os.environ['MC_REPO'])
root = pathlib.Path(os.environ['MC_TEST_ROOT'])
base = repo / 'server-framework/1.26.60.6'
server = root / 'server'
assert not server.exists(), 'Use an unused server folder'
shutil.copytree(root / 'runtime/distribution', server)
(server / 'bedrock_server').chmod(0o755)
world = server / 'worlds/Framework Fresh Clone Test'
world.mkdir(parents=True)
with zipfile.ZipFile(os.environ['MC_FRESH_WORLD']) as archive:
    assert all(not pathlib.PurePosixPath(n).is_absolute() and '..' not in pathlib.PurePosixPath(n).parts
               for n in archive.namelist())
    archive.extractall(world)
codec = base / 'source/server-addons/economy/tools/packaging/nbt_codec.py'
spec = importlib.util.spec_from_file_location('test_world_nbt', codec)
nbt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nbt)
_, tags = nbt.NBTReader((world / 'level.dat').read_bytes()[8:]).parse_root()
assert tags['Generator'][1] == 2 and tags['GameType'][1] == 1, 'Export a flat Creative world'
assert tags.get('experiments', (10, {}))[1].get('gametest', (1, 0))[1] == 1, 'Enable Beta APIs'
stack = json.loads((base / 'source/reviews/competitive-survival-2026-10-28/RELEASE_STACK.json').read_text())
assert len(stack['packs']) == 19
refs = {'behavior_packs': [], 'resource_packs': []}
for pack in stack['packs']:
    source = base / pack['folder']
    assert {str(p.relative_to(source)) for p in source.rglob('*') if p.is_file()} == set(pack['hashes'])
    for name, expected in pack['hashes'].items():
        assert hashlib.sha256((source / name).read_bytes()).hexdigest() == expected, name
    dest = server / pack['category'] / ('pack_' + pack['uuid'])
    assert not dest.exists(), 'Unexpected pack in fresh engine distribution'
    shutil.copytree(source, dest)
    refs[pack['category']].append({'pack_id': pack['uuid'], 'version': pack['version']})
for category, filename in [('behavior_packs', 'world_behavior_packs.json'),
                            ('resource_packs', 'world_resource_packs.json')]:
    (world / filename).write_text(json.dumps(refs[category], indent=2) + '\n')
props = server / 'server.properties'
settings = dict(line.split('=', 1) for line in props.read_text().splitlines()
                if '=' in line and not line.startswith('#'))
settings.update({'server-name': 'Framework Fresh Clone Test', 'level-name': world.name,
                 'gamemode': 'creative', 'force-gamemode': 'true', 'allow-cheats': 'true',
                 'online-mode': 'true', 'allow-list': 'true', 'texturepack-required': 'true',
                 'max-players': '25', 'max-threads': '4', 'view-distance': '32', 'tick-distance': '4'})
props.write_text(''.join(f'{k}={v}\n' for k, v in settings.items()))
print('Fresh exported world and nineteen hash-verified release packs installed.')
PY
```

This does not preplace buildings or commission the bank. Engine download/build,
flat-world export and actual startup still need destination verification.

## 3. Configure this computer's network, then start

Both routes continue here. The recorded 26.60 setup uses **NetherNet**: TCP
signaling on 19144 plus a separate UDP transport range. The older root server
guide's UDP-19132-only advice does not describe this setup. See the current
[Minecraft server setup guidance](https://help.minecraft.net/hc/en-us/articles/49914677714957).

On the destination, log into Tailscale, then replace the copied old host address
with the destination's actual Tailscale IPv4. These commands intentionally edit
only the new test root:

```sh
tailscale status
export MC_TEST_IP="$(tailscale ip -4)"
python3 - <<'PY'
import ipaddress, os, pathlib
address = str(ipaddress.IPv4Address(os.environ['MC_TEST_IP'].strip()))
path = pathlib.Path(os.environ['MC_TEST_ROOT']) / 'server/server.properties'
settings = dict(line.split('=', 1) for line in path.read_text().splitlines()
                if '=' in line and not line.startswith('#'))
settings.update({'transport': 'nethernet', 'server-port': '19144',
                 'server-udp-ports': f'{address}:19134-19143:19134-19143'})
path.write_text(''.join(f'{k}={v}\n' for k, v in settings.items()))
PY

docker create --platform linux/amd64 --name "$MC_TEST_CONTAINER" \
  --cpus 4 --memory 4g --restart=no -i -t \
  -e LD_LIBRARY_PATH=/srv/bds \
  -p 19144:19144/tcp -p 19134-19143:19134-19143/udp \
  --mount "type=bind,src=$MC_TEST_ROOT/server,dst=/srv/bds" \
  "$MC_TEST_IMAGE"
docker start "$MC_TEST_CONTAINER"
docker logs --tail 120 "$MC_TEST_CONTAINER"
```

Use a Docker-shared host directory if Docker Desktop requests file-sharing
permission. Permit TCP 19144 and UDP 19134–19143 from your tailnet through the
destination's firewall. Tailscale Serve can forward the TCP connection on 443,
but it does **not** replace the UDP mapping. First inspect `tailscale serve status`;
if 443 already serves another application, use direct port 19144 or select another
available TCP port instead of overwriting that service.

To reproduce the recorded private connection on an unused port 443:

```sh
tailscale serve --bg --tcp=443 tcp://127.0.0.1:19144
tailscale serve status
```

See [Tailscale's Serve command reference](https://tailscale.com/docs/reference/tailscale-cli/serve).
On the Bedrock client, keep Tailscale connected and add the **new computer's**
Tailscale IPv4 or MagicDNS name, port 443 if configured above (otherwise 19144).
The old `ioans-imac-pro...` address continues to refer to the old computer.
Do not configure public Funnel for this private test.

## 4. Allow players, verify and manage the server

An existing-world restore carries its allowlist and operator entries. A fresh
server uses an allowlist; add your actual Xbox gamertag through the server console:

```sh
docker exec "$MC_TEST_CONTAINER" sh -c 'printf "%s\n" "$1" > /srv/bds/poc-console' sh 'allowlist add "YOUR GAMERTAG"'
```

After the player joins, use the same console-command pattern with
`op "YOUR GAMERTAG"` to grant your test administrator access. Commands for
daytime/clear weather and retained inventory in a fresh world are, individually,
`gamerule dodaylightcycle false`, `time set day`, `gamerule doweathercycle false`,
`weather clear` and `gamerule keepinventory true`.
Apply those only to the new flat test world, not an unrelated restored world.
For spawn, stand on the actual ground and use the observed coordinates with
`setworldspawn X Y Z`. The original test world used `0 4 0`; a fresh client's
flat-world preset may have a different ground height.

Verify `docker inspect --format '{{.State.Running}}' "$MC_TEST_CONTAINER"` is
true. Inspect startup logs for version 1.26.60, loaded packs, registered commands
and an `[ECONOMY_RUNTIME]` record with `healthy=true`, `invariantHolds=true`,
`discrepancyCoins=0` and `commandsRegistered=true`; investigate Script errors or
`[ECONOMY_STARTUP_ERROR]`. Route A must retain the backed-up world's selected
name and expected accounts/registration. A genuinely fresh route B world should
start without old accounts or a commissioned bank. Do not erase state to make a
startup check pass.

Join with your device, accept the server resource packs and check
`/economy:admin`, blocks/textures and normal interaction. Set up buildings with
the current Structure Placement and bank commissioning flows as needed. A
successful container startup does not replace device acceptance. Only after
successful startup and joining, enable optional automatic restart:

```sh
docker update --restart=unless-stopped "$MC_TEST_CONTAINER"
```

For a clean shutdown before backup or changes, use this with either route's
destination container. It disables automatic restart, sends `stop`, waits up to
45 seconds and requires exit code 0:

```sh
python3 - <<'PY'
import json, os, subprocess, time
name = os.environ['MC_TEST_CONTAINER']
def state():
    return json.loads(subprocess.check_output(['docker', 'inspect', name], text=True))[0]['State']
subprocess.run(['docker', 'update', '--restart=no', name], check=True)
if state()['Running']:
    subprocess.run(['docker', 'exec', name, 'sh', '-c',
                    'printf "stop\\n" > /srv/bds/poc-console'], check=True, timeout=10)
deadline = time.monotonic() + 45
while state()['Running'] and time.monotonic() < deadline:
    time.sleep(0.5)
result = state()
assert not result['Running'] and result['ExitCode'] == 0, 'Clean stop not proven; do not copy'
print('Cleanly stopped; it is now safe to back up the paired server directory.')
PY
```

Use `docker start "$MC_TEST_CONTAINER"` to resume, and restore the chosen restart
policy afterward. Do not use forced termination to obtain a world backup. A
stopped-server backup should always pair worlds, packs and configuration with the
engine image; preserve a previous copy before restoring into a new unused root.

Do not run old `promote.py`, `create_world.py` or installation review scripts
unchanged on the destination: their original machine paths, approvals and
receipts are historical. Gameplay test-server startup is separate from automated
native experiment budgets and does not authorize new qualification campaigns.

## Verification status of this procedure

The recorded image/download IDs, current external properties, entrypoint and
release-stack paths were inspected. Documentation snippets were syntax-checked;
offline fresh-world preparation and all nineteen source pack hashes were checked
in disposable directories. Docker installation, image save/load/build, network
connectivity and in-game join were **not executed** for this guide because the
daemon is unavailable. The earlier source checkpoint's core-test failures remain
open; this document does not change gameplay or retest those failures.
