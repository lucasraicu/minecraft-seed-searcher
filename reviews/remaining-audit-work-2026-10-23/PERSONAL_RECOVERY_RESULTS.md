# Personal recovery verification — October23

Data backup and isolated reader checks pass. Live adoption is still pending.

The completed run `web-sweep-20261020-143452-e5161c27` was copied through SQLite's
backup API, checked with integrity_check, restored into a second database and
compared by full logical dump hash. All tables and rows match. Live PID91321 had
no children; selected run, progress and candidate contents remained unchanged.

Archived server source matches the live reported SHA256. The archived reader on
SQLite3.50.4 and current reader on SQLite3.54.1 both reproduced the selected run,
completed progress and candidate payload. Neither test started a server or search.

One existing presentation defect was found: `web/server.py:1344` assigns
`discoveredAt` from the current wall clock, so it is not persisted discovery time.
The first reader comparison caught this difference. The corrected comparison
excludes only this field; full durable database rows are still compared exactly.
No timestamp correction or data migration was performed in this check.

Evidence and reproducible scripts are under:
`/Users/lucasraicu/Downloads/minecraft-remaining-audit-20261023/`
- `backup_personal_run.py`
- `verify_personal_restore.py`
- `personal-recovery-20261023/receipt.json`
- `personal-recovery-20261023/reader-verification.json`

Before rollout: finish exact launch environment/runtime references, verify remaining
rollback dependencies and catalog recovery, repeat idle-state preflight, then perform
the approved sequential restart and verify actual running parent/child runtimes.
Archived imported modules are preserved but not attested against loaded live module
hashes; the live server currently exposes only its server-source/native identity.
