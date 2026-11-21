# Portable access items — missing-item issuance repaired

2026-10-25. User reported missing undroppable items and requested working access items; explicitly clarified all three: bank card, Bedrock Advancements book and grave key.

## Cause and change

Existing portable_items.ts protected items already carried but never created missing items. Teller-issued bank cards depended on local bank access; grave keys were generated on death; the advancements book did not have automatic issuance. Added ensurePlayerPortableItems to the existing protection lifecycle: spawn, inventory change, interval and startup refresh. Missing types are created with inventory lock/keepOnDeath before insertion. Use empty inventory slots only, include offhand when checking presence, preserve existing items and grave-key lore, prevent repeat additions and retry as space becomes available. Construction/write failure for one type does not block the remaining types. No ground drops, replacements or coin mutations. New-item read-back logs identify successful protection/issuance for later live verification.

This is a focused repair of already-intended access items, not implementation of the pending five-feature economy expansion. Small routine fix used a lightweight internal plan; no Gemini worker or substantial redesign required. All existing card territory, bank maintenance, advancement UI and grave-owner authorization remain enforced. Bank remains uncommissioned/maintenance: an issued card is not proof that banking is commissioned.

Files: server-addons/economy/src/gameplay/portable_items.ts and tests/gameplay/portable_items_test.ts. Existing real book itemUse routes to advancement screen (sneak/use opens book menu); bank itemUse routes to card UI; reusable grave keys authorize only owner graves and receive navigation updates from the existing grave addon. The already-installed mobile book interact_button remains installed. Tests preserve protection without slot-locking and native grave retrieval/navigation behavior.

## Verification and deployment

- Gameplay strict TypeScript check and134tests PASS, including4new cases for issuance/no duplicates, offhand/existing lore, full-inventory/replenishment, invalid player/missing inventory. Initial test fixture used setLore absent from the mock; corrected only the fixture to attach retained lore; full suite rerun passes. No production failure or acceptance weakening.
- Actual-source grave-owner/navigation regression suites58PASS.
- Build, validate:pack, package, verify:dist allPASS. Only economy_bp/scripts/main.js changed in generated behavior pack; installed source bundle SHA256 ebbacfa13e7a8adb2b0cce296810ccca7c601980a8349007eb5c80d5bd722961.
- User request authorized fixing installed live functionality. Graceful FIFO shutdown exited0; paired world/packs/config backup created at /Users/lucasraicu/Downloads/minecraft-economy-mobile-test-20261024/backup-before-portable-issuance-20261025T081722Z. Installed only main.js; final all-pack/config comparison confirms sole installed change. Roles/network/allowlist preserved; both test accounts still operator. Behavior script refresh only; no pack resource/version change.
- BDS1.26.52.3 restart succeeds; no startup ERROR/type/reference/syntax errors, economy healthy/invarianttrue, VCMC relay ready, private HTTPSjoin200/version1.26.52. Container remains running.
- No players rejoined by final verification (join players0), so no claim of verified real inventory delivery or completed mobile click/drop/death behavior. Missing-item logic is installed and will execute on next join, retrying within20ticks when slots are available. Client end-to-end QA remains user qualification; do not claim all menus physically exercised.

Evidence: DEPLOYMENT.json, STARTUP.log, GAMEPLAY.log, RELEASE.log, GRAVE_CHECK.log here; originals also /Users/lucasraicu/Downloads/minecraft-portable-items-20261025/. No account/world reset or unrelated source modifications.
