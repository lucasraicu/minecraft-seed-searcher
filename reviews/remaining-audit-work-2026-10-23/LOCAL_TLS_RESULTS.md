# Local TLS qualification — October 23, 2026

Status: API/static-file qualification passed. Public deployment remains unqualified;
browser interaction and a successful saved-tile biome-scope proof remain open.

The final expanded run used the real public frontend build from the isolated
frontend worktree, a verified disposable catalog copy, pinned nginx/Linux Python
images and the verified SQLite3.54.1 runtime. No live service was restarted.

- Backend startup: 4.848s (required under5s); previous passing run4.777s.
- Actual parent and both spawned query workers matched SQLite source and binary hashes.
- Five catalog query cases, snapshot metadata, primary/reserve product pages and
  detail from a real result returned successful responses through trusted local TLS.
- Administrative/unknown routes, invalid methods, Host/Origin spoofing, ambiguous
  framing, normalized paths, method overrides and oversized bodies were rejected.
- Forwarding headers were stripped. Frontend index and both assets matched byte-for-byte.
- Slow headers closed within the absolute deadline. Overload returned bounded503s
  and a subsequent normal request succeeded.
- Backend had no published port; nginx alone published to127.0.0.1. Read-only roots,
  two-CPU/2GiB limits and128PID limits were verified. Owned resources were removed.

Final receipt: `/Users/lucasraicu/Downloads/minecraft-remaining-audit-20261023/local-proxy-10/receipt.json`.
Prior passing receipt: same parent directory, `local-proxy-9/receipt.json`.
Cumulative experiment usage425.466/600seconds, including failed attempts and setup;
remaining budget must not be reset. Reproduction arguments are in the tool history;
`deploy/catalog-local/README.md` documents the harness inputs and restrictions.

This fixture contains automation snapshots, not the legacy saved accuracy-tile
fixture needed for a successful biome-scope proof. Its invalid-input response was
verified; no successful proof is claimed. This run also does not measure sustained
production query throughput, GPU speed, or live fixed-SQLite adoption.
