# Central Town Round 2 candidate review

December 5, 2026. Review the integrated `56-round2` candidate against `54-grave-timer`, the existing 16.93 TPS integration base. The campaign times only disposable copies.

| Input | Workspace path |
|---|---|
| Integrated source | `.central-town-private/performance-implementation/round2-integration/candidate-source/` |
| Exact candidate runtime | `.central-town-private/performance-implementation/arms/56-round2/` |
| Exact control runtime | `.central-town-private/performance-implementation/arms/54-grave-timer/` |
| Fixture delta and hashes | `.central-town-private/performance-implementation/checks/56-round2-fixture.json` |
| Claude's patches and addendum | `.central-town-private/performance-implementation/claude-work/round2/REPORT.md` |

The candidate combines 06, 08, 10 and 11 in Economy, 12a in BedrockAdvancements, and 13a in Gravestones. Both arms include the one-second grave timer. Both arms use the same saved world and pack order. Stalkers is removed and Lite is disabled. Claude withdrew 07 and 09, and the biome cache in 12b remains deferred.

Review the six patches as an integrated set with the existing timer and earlier Economy fixes. Check particularly that financial jobs still run when due, combat and reconnect preserve fail-closed behavior, civic zones update immediately, the piglin event path still awards, and displaced graves still return on the next timer event. Report any finding with a file and line, affected behavior, and a focused verification case. Keep the timing fixtures byte-identical during the campaign.
