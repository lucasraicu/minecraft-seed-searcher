# Local catalog TLS qualification

This harness tests a disposable catalog copy through pinned Linux Python and nginx
containers. It does not deploy publicly or restart the personal/catalog services.
Qualification is incomplete until the saved receipt says `PASS`; browser interaction
is a separate gate even after the API/static-file checks pass.

The backend joins only an internal Docker network and publishes no ports. nginx
joins that network and a separate edge network, publishing only a dynamically
chosen `127.0.0.1` HTTPS port. The harness verifies actual port bindings and network
membership, not just requested Docker options. The temporary certificate is trusted
by the test client only. Nothing is installed in the system trust store.

Required inputs:

- Repository source and a built public frontend directory.
- A disposable catalog copy and its `CATALOG_COPY_RECEIPT.json`, including source,
  destination, immutable file hashes and SQLite logical backup hashes. A nonempty
  WAL in the copy is rejected; do not point this command at live storage.
- The verified Linux SQLite runtime from `build_sqlite.py`, its build receipt, and
  Linux Python dependencies. A macOS extension cannot be used.
- The recorded query fixture with `cases[*].request` and a cumulative budget file.

Run `python3 deploy/catalog-local/qualify.py --help` for required paths. Each attempt
requires a fresh evidence directory. Reuse the same ledger across attempts:

```json
{"cap_seconds":600,"consumed_seconds":0,"status":"READY","attempts":[]}
```

Initialize the ledger only once, charging any prior build/setup work to it. Never
reset it after a failure. A `RUNNING` ledger after interruption requires inspection
and conservative time reconciliation before another attempt. The current audit's
ledger is outside the repository at
`/Users/lucasraicu/Downloads/minecraft-remaining-audit-20261023/local-proxy-budget.json`.

The harness prepares and verifies a Docker-volume release, records real server and
spawned-worker SQLite hashes/source IDs, and exercises valid queries, route/method
restrictions, Host/Origin, malformed framing, static asset bytes, slow headers and
overload/recovery. Startup retains a five-second application gate. Container setup
time is recorded separately. Both serving containers are limited to two CPUs,
2 GiB memory and 128 processes. Cleanup removes only names created by the attempt.

`--profile-startup` collects a diagnostic profile and deliberately returns failure;
it is never qualification evidence. Receipts retain errors, cleanup outcomes and
cumulative elapsed time. Real GPU verification and public hosting are outside this
local test.
