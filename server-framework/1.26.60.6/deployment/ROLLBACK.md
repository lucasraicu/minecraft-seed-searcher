> **Historical (Creative 1.26.52.3 → 1.26.60.6 promotion only).** For the Central Town 16-pack release use `CENTRAL_TOWN_UPGRADE_AND_ROLLBACK.md`.

# Rollback to the preserved 1.26.52.3 Creative server

The previous server is `minecraft-civic-creative-test-20261028`, root `/Users/lucasraicu/Downloads/minecraft-civic-creative-test-20261028`, clean-stopped with restart disabled. Its previous policy was `unless-stopped`. Its world files remain hash-identical to the verified pre-upgrade backup.

Only switch intentionally: disable restart on the NEW container, issue `stop` through `/srv/bds/poc-console`, wait for clean exit0, then restore `unless-stopped` on the OLD container and start it. Both use the same ports and cannot run together. Leave the upgraded runtime directory intact for diagnosis. Never copy its upgraded world database into the old engine.

An iPad on26.60will again encounter the old-version connection mismatch on the rolled-back server. Rollback preserves progress; it is not cross-version client support.
