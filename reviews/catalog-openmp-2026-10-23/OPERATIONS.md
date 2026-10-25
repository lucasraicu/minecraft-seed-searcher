# Qualified catalog execution profiles

Use4native threads with1024point quanta on this18physical/36logical-core host.
The1thread bulk profile is also retained as a conservative shared-resource option.
Eight threads passed numerical/component correctness but did not win full-path
latency; it is not the recommended profile. Numerical libraries remain single-thread.
The private one-seed Realm sweep remains single-thread; OpenMP applies to native
biome/coarse/extension point batches, not every pipeline stage.

Configuration preparation only (does not start harvesting):

```sh
/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python reviews/catalog-openmp-2026-10-23/configure_profile.py --from-root /path/to/existing/catalog --root /path/to/fresh/catalog --threads 4
```

The destination must not exist. It receives a new source/runtime/policy-bound
configuration and is immediately paused. Existing sources, saved seeds, databases
and old snapshot identities are untouched. No implicit seed copy, campaign,
registration, daemon, public deployment or service restart occurs. The existing
live root remains paused on its historical configuration; it is never repinned.

Before a separately authorized campaign, launch that workspace's runner in a fresh
process withKMP_BLOCKTIME=0,OMP_MAX_ACTIVE_LEVELS=1 and numerical libraries1 before
native imports. The configuration's pin validates exact source/native/runtime/
thread/quantum values; changing any of them requires a new workspace. A mismatched
parent process environment fails before dispatch, instead of altering an already
initialized OpenMP runtime. The guard cannot detect arbitrary historical user env
changes; do not mutate settings after native initialization.

No automatic1↔4thread switch occurs inside a job or on resume. The four-thread
shared profile passed the bounded personal34thread+two-query coexistence controls;
that is not a guarantee for arbitrary host loads. Choose1when maximum personal
headroom is preferred. Both profiles preserve original wall/aggregate CPU limits,
checkpoint acknowledgements/fsyncs and fenced lease-expiry recovery.

Source rollback: restore only the listed changed files from external reference
according to DELIVERY_MANIFEST.json and remove new files only if they still match
the delivered hashes. Do not reset the repository or overwrite unrelated dirty
work. Existing live processes were not restarted for this delivery. A source
rollback invalidates new execution pins as intended; existing saved data remains
readable under its original representations. Keep raw benchmark receipts.
