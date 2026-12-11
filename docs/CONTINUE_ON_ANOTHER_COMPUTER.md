# Continue on another computer

Clone the repository, including the framework source, assets, packages, plans and
verification records:

```sh
git clone git@github.com:lucasraicu/minecraft-seed-searcher.git
cd minecraft-seed-searcher
git status --short
git log -1 --oneline
```

GitHub SSH access is required for that URL. HTTPS is an alternative:
`https://github.com/lucasraicu/minecraft-seed-searcher.git`.

Checkpoint `b9ebb2f` was pushed and cloned freshly from GitHub on November 21,
2026. The clone contained all 15,796 tracked files, matched the pushed commit,
passed the frozen-archive verification and reproduced the exact 582 current
economy files used for the clean-copy checks below. A subsequent documentation
commit records this result. This confirms source transfer on the original Mac;
the destination computer's OS, tools and credentials still need setup.

Read `AGENTS.md` and `CODEX_HANDOFF.md` first. For current server development,
also read `server-framework/1.26.60.6/README.md` and
`server-framework/1.26.60.6/source/CODEX_HANDOFF.md`. The current server source
is **server-framework/1.26.60.6/source**, rather than the older root-level addon
copy. `server-framework/1.26.52.3/` is a frozen archive; do not develop in it.
Historical receipts describe the original machine and do not prove that a new
machine is configured or that a server is currently running.

## Framework development

The original environment uses Node 20, npm 10 and Python 3.13. Install those
tools, then install the locked JavaScript dependencies:

```sh
cd server-framework/1.26.60.6/source/server-addons/economy
npm ci
npm run typecheck
npm test
```

These are offline source checks, not a native Bedrock campaign or server rollout.
At the November 21, 2026 portability checkpoint, a clean staged checkout passed
`npm ci`, `npm run typecheck`, `npm run verify:dist` and frozen-archive hash
verification. `npm test` stopped at the core runner with **786/793 passing and
7 failure entries** (four failed tests and their three containing suites).
The original workspace reproduced the same failures in COW publication counting,
withdrawal fund routing and sale settlement. Later suites were not reached by
that command. These failures remain open; historical all-pass receipts do not
describe the current test result. No gameplay code was changed for this checkpoint.

Read the version README for build, packaging and qualification ordering before
regenerating release artifacts. Native Bedrock checks additionally require the
documented engine/container setup and applicable experiment approval. Existing
receipts and their absolute paths must retain their historical meaning.

The frozen archive can be checked from the repository root:

```sh
python3 -B server-framework/tools/verify_archive.py server-framework/1.26.52.3
```

## Seed-search development

For the Bedrock 26.70 search, set the build profile explicitly. The default
build profile is 26.52. Use Python 3.13 and a local C compiler. On Intel macOS,
install the locked dependencies and build from the repository root:

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install --require-hashes -r requirements.lock
export SEED_SEARCH_BEDROCK_PROFILE=26.70
.venv/bin/python -m pip install --no-build-isolation --no-deps -e .
.venv/bin/python -c 'from seed_search.profile import active_profile; assert active_profile() == "bedrock-26.70"; print(active_profile())'
```

The dependency lock contains Intel macOS wheel hashes. On another platform,
install the project’s pinned dependencies using compatible wheels or a source
build. For multi-threaded search, use the [release instructions for macOS and
Linux](../reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md) to build the
packaged modules and private native worker with the same host-local OpenMP
prefix. Use the Python interpreter and checkout paths on the destination.
Keep existing campaigns running in their original worktrees. A fresh clone can
start its own campaign after the native build passes verification.

For pack development, start with the [Build 58 reproduction guide](central-town-device-findings/BUILD58-REPRODUCTION.md)
and the [26.70 pack upgrade plan](central-town-device-findings/BUILD58-BEDROCK-26.70-PACK-AUDIT.md).
The guide identifies the three private archives needed to restore the tested
server and benchmark environment.

## State that a clone does not transfer

For Docker installation, the exact test-world/image transfer, a fresh-world
alternative, Tailscale networking and startup checks, follow
[the Docker test-world procedure](DOCKER_TEST_WORLD.md).

- Running servers, containers, their live world/player databases, private server
  configuration and backups outside the repository. The version README records
  the original server root. Use a proper server backup workflow for a world
  transfer; do not copy a live database directly.
- Ignored run output, local catalog databases, search progress and dependency
  environments. Preserve any needed run/database state separately.
- GitHub/Tailscale/Google/OpenAI credentials and account access; authenticate on
  the destination. Codex configuration under `~/.codex` is machine-local.
- The loose root world folder `ynDq7JzwyMU=/`, intentionally excluded from Git.

Source development can resume from a clone after dependency setup. Continuing
the exact running game or seed-search session requires the corresponding
separate state transfer. In-game acceptance, final maps and Day 0 remain pending
according to the handoffs; this source checkpoint does not complete them.
