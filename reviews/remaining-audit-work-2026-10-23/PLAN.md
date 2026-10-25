# Remaining audit implementation — October 23, 2026

Status: approved by user on October 23 (“Ok go ahead. I approbe”), including conditional idle-service SQLite restarts. Independent High critique `c5e1ee8d75ca` is resolved in [REVIEW.md](REVIEW.md). User requested all four remaining areas; public deployment is explicitly local preparation/testing for now. GPU host access is unavailable. The full goal remains open until required device work can actually be verified.

October 23 clarification: replace superseded runtime features without silent
fallbacks or compatibility branches. The user explicitly exempts saved seed data:
keep current SQLite and existing seeds, including readers and identity bindings
needed to access them. No database replacement or seed-data migration is requested.
New-format corruption or unsupported runtime state must fail explicitly. Existing
data readers are deliberate format support, not a fallback after a new-format error.
Database research remains explicitly requested: investigate established engines
and custom storage/index designs against measured current bottlenecks and stated
future GPU scenarios. Report benefit, cost and adoption triggers; do not replace
the database or migrate seeds. A custom transactional engine may be evaluated on
paper; implementation is outside this approval.

Baseline: HEAD `a5374ea3d2a2b21729fc9adbd7309dad8c761ee1`, with the prior audit fixes uncommitted. Preserve those edits. The [prior report](../audit-implementation-2026-10-22/REPORT.md) and `/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/` contain reusable fixtures and receipts. New raw evidence belongs in `/Users/lucasraicu/Downloads/minecraft-remaining-audit-20261023/`.

Read-only preflight: personal PID91321/3000 reports completed run `web-sweep-20261020-143452-e5161c27`; catalog PID22035/3001 reports paused with no jobs/campaigns, serving the treasure-activation catalog; Vite PID17880/5173 is present. Docker daemon 29.8.2 is available. Local nginx, Caddy, nvcc and nvidia-smi executables are absent. Recheck state before any rollout; this observation does not authorize stopping work that starts later.

| Delivery | Owner / complexity | Dependency and result |
|---|---|---|
| A. Durable typed projections | Gemini CPU worker + Codex integration / medium-high | First CPU change; exact existing semantics with faster complete serving and bounded cold restart |
| B. Fixed-work benchmark | Same worker after A / medium | Real native computations on identical recorded work; prerequisite to extraction speed claims |
| C. Conditional summary optimization | Same worker / medium | B and measured validation bottleneck; new versioned implementation only |
| D. Public boundary and real local proxy | Independent Gemini HTTP worker / medium | Can run beside A; loopback-only deployment qualification |
| E. SQLite live adoption | Codex / medium | All relevant recovery tests, concrete rollback capsule and unchanged idle-state preflight |
| F. GPU preparation then device verification | Gemini worker after CPU/HTTP slots free + Codex / high | Local contract/adapter tests now; actual inventory, V100 parity/recovery await access |
| G. Capacity model then scaling decision | Codex with bounded worker analysis / medium | Measured local stages now; real GPU throughput and host storage later |

Use at most two Gemini workers concurrently, explicit `gemini-3.8-flash-high --effort high`, isolated snapshots with nonoverlapping ownership. Codex owns integration, source identities, rollout, independent checks and reporting. The user approved the reviewed plan after an explanation of the restart conditions; implementation is underway.

## A. Durable typed projections

Own new `src/seed_search/catalog/typed_projection.py`, narrow additions to `artifacts.py`, `store.py`, `read_views.py`, and focused projection/recovery tests. Reuse existing NumPy. Keep canonical observation/summary JSON authoritative.

Use the existing `summary_artifacts` entry shape, with a new versioned projection envelope referring to its original validated JSON projection and immutable typed binary payload. Envelope binds source digest, world/observation/identity, side, registry, feature order, validator/format revision, row metadata and payload descriptor. The existing exact-field snapshot validator must still reject undeclared fields. Do not bolt an unvalidated sidecar onto snapshots.

Add a narrowly validated raw-byte CAS operation: length/hash/path/symlink checks, atomic exclusive temporary write, fsync, replace and directory fsync. JSON loading must explicitly reject raw binary codec. Binary format uses fixed endian and bounded nonoverlapping offsets/shapes; `allow_pickle` is never enabled. Counts remain uint32; exact squared distances int64; X/Y/Z int32; explicit presence/completeness masks preserve None, zero and unknown distinctions. Keep seed/identity/layout identifiers exact; no float rank keys or fabricated numeric layout IDs.

Build offline from validated canonical rows before publishing a new immutable generation. Keep all old snapshots/generations usable and byte-identical. Read verified bytes into immutable owned storage and use NumPy views over them; writable mmap files must not let post-verification mutation change exposed rows. Load lazily by requested side/mode. No startup-wide data rebuild or unbounded eager scan. Every reused projection must retain source and payload integrity verification, including warm nonmatching queries.

Explicitly extend `AutomationStore.publish`, `_projection`, its existing generation-reuse comparison and cleanup reachability walk for the envelope's nested source/binary references. GC/backup/recovery must traverse those references, preserve historical pinned generations and fail closed on malformed bindings. Existing JSON-only projections use the old path. An advertised typed artifact with corruption is an integrity error; rebuilding is a separate offline operation from verified canonical data, followed by a new publication. Do not hide corruption behind a successful fallback.

Acceptance: exact all-side/all-mode rows, full ranked pages/witnesses/pending counts/cursors and all existing products; missing/truncated/changed/oversized binary, source corruption, symlinks, offsets, unknown schema, zero/None/large counts/negative coordinates; concurrent readers, interrupted publication, retained-generation GC, backup restore and restart. Three complete paired service and actual HTTP trials on the 222-world copy, including fresh processes and worker pools; report startup, first query and warm queries separately. Startup stays within current 5 seconds and query deadlines within 10 seconds. Require repeatable complete-path benefit without correctness/recovery regressions; no arbitrary percentage gate and no promise from warm-only timings.

## B–C. Fixed work and conditional summary optimization

Own benchmark tooling under this review directory and new tests. Start from `catalog/extract.py`, `realm_evaluation.py:RealmScene.evaluate/evaluate_large_realms`, `harvest_worker.py` and current derivation identities. The actual variable stage is the candidate loop in `realm_evaluation.py`, including deadline-sensitive spread evaluation. Capturing only the final candidate count is insufficient.

Create a versioned finite work manifest: signed seed, source/config/calibration/registry IDs, ordered native requests and lattice points, Realm sides/centers, nested predicate work and explicit completed/pending dispositions. Explicitly capture and enforce `RealmScene._spread` step/visit allowances and order; a fixed center count alone is inadequate. Capture and replay must use real native computation, not prerecorded backend answers. Use benchmark-owned wrappers or an isolated versioned evaluator where needed; production wall budgets and existing evaluator identities remain unchanged. An outer wall/RSS cap aborts a trial rather than silently shortening its work. Both compared versions must produce matching work traces and outputs before timing is accepted. Fixed-observation derivation remains a separate benchmark, not a substitute for extraction.

Measure native work, canonical encoding, compression, fsync, summary/Realm work and peak RSS separately, then complete durable-record time. Checkpoints already reuse one canonical encoding; preserve cadence and acknowledgement order.

Only if duplicate validation remains material, add a new explicitly versioned summary module and derivation pin for new private roots. Own the necessary narrow dispatch/config changes in `catalog/automation.py`: keep the existing `derivation_pin()` and old configuration accepted, add explicit dispatch for the new pin, and never relabel an existing root. Preserve `summaries.py`, `summaries_fast.py`, old policy IDs and historical outputs. Source-bound `extract.py`, `realm_evaluation.py` and `retention.py` are read-only for benchmarking; any necessary successor gets a distinct module/pin. Validate untrusted observations once at the boundary; reuse that result only within the same call and preserve downstream shape/domain checks. Acceptance is exact summaries/digests, resume/crash recovery and three paired complete-work trials. If no meaningful end-to-end benefit appears, retain the benchmark and report the measured no-go.

## D. Public-serving qualification, local only

Own `catalog/http_server.py`, narrow `web/catalog_routes.py` changes if needed, `tests/catalog/test_http_catalog.py` plus focused overload tests, and new `deploy/catalog-local/` configuration. Retain the standalone server; it must never initialize SweepManager.

Public mode permits exactly GET capabilities/products/snapshots/detail and POST query/product-results/biome-scope under `/api/catalog/`. Deny status, automation-status/control, sweep, BDS and every other method/path. OPTIONS is constrained to allowed paths/methods. Enforce the allowlist before body parsing or operation dispatch; test encoded/normalized paths, trailing slashes and method overrides. Preserve 16,384-byte body limit, strict framing/JSON, Host/Origin checks and 10-second query deadline.

Bound accepted connections before allocating request threads; cap backlog, header/body time and response writes, releasing admission slots on every error/timeout. A socket inactivity timeout alone does not stop drip-fed headers: test an absolute request-read deadline. Exceeding capacity returns a bounded rejection without spawning another handler.

Test through actual nginx in an isolated Docker network with a private backend container and only a `127.0.0.1` HTTPS published port. Pin the image digest used in receipts. Use a temporary local certificate trusted explicitly by the test client; no trust-store installation or invented public hostname. Set explicit connection/rate/body/header/time limits, buffer request bodies and overwrite forwarding headers. Backend allows the configured test authority and never trusts arbitrary forwarded client headers. Test denied endpoints cannot call administrative code; spoofed Host/Origin/forwarding, overload, slow clients, oversized bodies and allowed frontend responses through TLS. Serve the frontend bundle or equivalent same-origin paths as necessary for real browser verification. No WAN publication is included in this batch, per user clarification.

The backend container requires its own Linux/Python SQLite build and runtime receipt; never load the macOS adapter into it. Reuse the pinned SQLite source/build inputs, compile a Linux extension against the container's Python, and prove fixed-version/source-ID imports in parent/children before integration tests. Record container/native dependencies and source identities. Both containers use at most two CPUs/2GiB each; setup commands have a 600-second cap and 4GiB build scratch allowance. A missing or unsupported runtime is an explicit setup failure, not a fallback to an unverified engine. Do not assume `host.docker.internal` can reach host loopback services or expose a host backend on all interfaces.

## E. Adopt fixed SQLite with recoverable service restarts

Reuse tested macOS/Python-3.13 SQLite3.54.1 private adapter. Create a stable candidate environment, not the old disposable-test venv. Probe the actual parent, subprocess and query-pool module/library hashes and SQLite source IDs, even when a child replaces PYTHONPATH. Do not replace system libraries or assume this binary works on Linux.

Before stopping a service, save exact executable/argv/environment references without exposing secrets, run/root/native/runtime identities, current snapshot/policy/candidates/progress, descendant process ownership and open databases. Enumerate databases from actual service state. Freeze mutable publication for a consistent artifact/DB set; use SQLite backup API, protect/copy all referenced immutable artifacts, verify restore integrity and logical rows in isolation. Record rollback code/native/runtime launch paths, not just the database backup.

Proposed rollout authorization: after verification, restart the named personal service and catalog service sequentially during this task, only while personal remains completed and catalog remains paused with no jobs. Preserve selected run, paused state, budgets, snapshot/policy, data and UI behavior. Do not auto-resume any search. Vite need not restart. If preflight discovers new active work or an unreproducible old launch, stop rollout and report the specific condition.

Stop only verified service-owned PIDs, drain outstanding requests and confirm exit before binding replacements. Verify real service/child source IDs plus reads and a disposable write/recovery probe. Roll back only replacement processes using the verified capsule if checks fail. Do not restore an old backup over new accepted writes; freeze ingress and reconcile first. Completion requires real running services on the fixed runtime, not just another shell/venv probe.

## F–G. GPU and capacity work

Local deliverables: read-only host inventory script; CPU-buildable frame/host-adapter tests using the existing contract; bounded fake-device failure/reordering/cancellation/duplicate/missing-input tests; frozen signed-seed/negative-coordinate/overflow corpus; one-device build/run procedure. Reuse the 84-byte frame prefix, 4MiB frame limit, at most16,384 inputs and two in-flight frames/8MiB. No acknowledgement advances until durable CPU continuation succeeds; public admission must not depend on personal rejection. Initial device scope remains seed mapping and raw village placement, not viability, biomes or scoring. No new transport protocol.

Readiness documents must say the user's V100 specifications are supplied but unverified. Actual NUMA, PCIe/SXM, disks, VRAM, OS/driver/toolchain compatibility and ambiguous disk sizes require host inventory. NVIDIA removed Volta offline compilation in CUDA13: use a verified compatible CUDA12.x toolchain for the eventual sm_70 build. Local compilation/mocks never count as V100 parity. Real one-device exactness, loss/recovery and throughput, followed by 1→2→4→8 measurements, remain open until access exists.

Now measure per-world durable bytes, control transactions, writer/fsync capacity and stage wall fractions under bounded local ingestion/serving tests. Model hypothetical accelerated fractions and device compute speed using `S=1/((1-p)+p/g)`; include transfer/CPU continuation and the minimum capacity across compute, writer and storage. Label p/g scenarios and local-machine limitations; device count is not a measured speedup. Repeated known worlds are benchmark traffic, not discovery yield. Keep fixed SQLite plus CAS unless measured requirements justify a change. PostgreSQL is conditional on actual networked/multiple-writer needs; no custom transactional engine or migration now. Recompute decisions from real host results later.

## Bounds, integration and approval

Initial experiments: one compute worker, native threads1, 2GiB process-tree RSS, 600 seconds cumulative per declared experiment; no automatic retries resetting budgets. Proposed full three-scope typed-artifact allowance: 1GiB derived disk within a 4GiB task scratch allowance, replacing the earlier two-scope prototype's 256MiB experimental cap only if this plan is approved. Per-artifact validation bounds stay in force. Inventory reads only; storage load uses new disposable files. Local nginx/backend containers have explicit CPU/memory/process limits. No searches, BDS campaigns, merge or push.

Run focused checks per component and one final affected Python/native-parity/package/frontend/API/recovery suite. Independently inspect every worker patch, exit, denied actions and receipt. Preserve source/native/contract hash baselines. Record reproducible commands, cold/warm timings, exact comparisons, partial runs and limitations. Keep the goal active if host-dependent requirements remain incomplete; absence of hardware is not successful completion.

Official references: [NVIDIA CUDA13 release notes](https://docs.nvidia.com/cuda/archive/13.0.0/cuda-toolkit-release-notes/), [nginx proxy buffering](https://nginx.org/en/docs/http/ngx_http_proxy_module.html), [nginx request limiting](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html).
