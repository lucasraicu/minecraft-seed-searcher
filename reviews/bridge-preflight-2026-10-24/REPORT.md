# Bridge preflight — completed 2026-10-25

User approved implementation with “go ahead” after Gemini High plan critique
5eba49ab5ec6. Changes are installed under
`/Users/lucasraicu/.local/share/antigravity-worker-mcp`.

Implementation assignments now require explicit dependency `preflight_commands`
from their exact approved argv list. Before implementation, the bridge validates
native grants and immutable wrapper mapping, executable/script paths, relevant
source reads, actual owned-path writes, denied ordinary unowned and `.git` writes,
and dependency smokes under the task sandbox/environment. Source changes, including
ignored-file changes, fail setup. Declared directories are prepared; dependencies
are not automatically installed. Expected failing acceptance tests remain separate.
Read-only assignments retain zero workspace write grants.

Native CLI qualification independently proves read/search/edit/wrapper execution
using actual nonce-bearing files and command receipts, plus denied external read,
unowned write and raw command. Evidence and CLI/policy fingerprints guard the cache.
Cross-process locking prevents duplicate qualification. Pauses are checked before
qualification calls; quota/auth failures stop dispatch without account changes.

## Verified

- 80 tests passed, including actual macOS Seatbelt checks, cancellation/timeouts,
  setup rejection before model dispatch, new owned scripts, ignored files,
  read-only boundaries, account pause and successful retry recovery.
- Final real headless Gemini High qualification passed all four stages:
  `probes/headless-preflight-bc64360fc525` under the installed bridge.
- Coordinator reloaded while idle: PID36150 ->41937; dispatch resumed.
- Live task0c91332ac750 failed its missing-dependency smoke before any model attempt.
- Live task901de8835e5f reused qualification, edited only its owned fixture,
  passed independent acceptance, process0, denied_actions[]. The primary fixture
  remains VALUE=0; its VALUE=1 edit remains in the worker snapshot.
- Fresh MCP client schema exposes `preflight_commands`.

## Independent review and resolutions

Gemini High reviewer2296c26efd11 returned useful findings without commands or edits.
The OLD running bridge falsely classified analytical prose as permission failure
and retried it once; historical task state remains failed. Both actual provider
responses were SUCCESS/process0/denied[] and independently classify as valid review
under the corrected role-aware classifier. The retry classifier now requires a
real failure category before retrying a transient diagnostic.

Resolved: allow not-yet-created owned acceptance scripts but require setup scripts
upfront; compare ignored/prepared dependency hashes around smokes; probe ordinary
unowned files; check account pauses after qualification lock acquisition and before
each model call; serialize qualification across processes; align worker/smoke and
acceptance PYTHONPATH; find nested-only source files. Also corrected existing
successful-retry startup revalidation and default/validated retry backoff, and
preserved diagnostic account-pause reasons and live coordinator paths.
The reviewer’s claim about Python `-I` was overly broad: `-I` ignores PYTHONPATH
entirely. Environment alignment still improves consistency for non-isolated calls.

## Files and operational notes

Modified manager.py, isolation.py, server.py, test_workers.py and README.md; added
preflight.py, qualification.py, qualify_bridge.py, exercise_preflight.py and
test_preflight.py. Backups: backups/preflight-1792911071. Global/project AGENTS.md
now explicitly require the new smoke field and sufficient task-scoped capabilities.
No live game server, seed search, deployment, merge or push was performed.

Existing long-lived MCP clients need a reconnect to refresh the new submission
schema. The installed bridge and reloaded coordinator are active; already-started
workers are not retrofitted. This checks declared setup capabilities; it cannot
prevent a model from later attempting an undeclared action, which remains denied.
