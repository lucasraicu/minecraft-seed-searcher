# Vendor provenance reconciliation

Seven stale final hashes exactly match commit `84a83ba`; the actual full commit IDs and old/new hashes are in vendor/backend.json. The seven current hashes match target a5374ea and the previously preserved REFERENCE_FREEZE source manifest. [M1_CONTEXT.md](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/worker-contexts/M1_CONTEXT.md) retains the exact Git diff and hash comparisons. Historical patch-stage entries remain unchanged.

Gemini High tool-free review4763620f7848 reviewed the supplied source delta: block-Y climate sampling, preliminary surface density, Village/Outpost/Ancient City/Bastion viability adaptations, and Bedrock Voronoi quart resolution with float-order guards. Codex independently bound all hashes to Git and the freeze. The review's invented long base-commit suffix was rejected; Git supplied the actual ID. No vendor algorithm changed.

This reconciles recorded provenance, not universal prediction accuracy. Review highlighted preliminary-height no-hit/clamp behavior, cross-compiler float contraction, and extreme-coordinate caller handling as coverage limits. Existing retained controls, integer/provider boundary and native parity checks must remain green; no claim of fresh GCC/Linux or new Bedrock observations is made. Functional test results belong in the completion report.
