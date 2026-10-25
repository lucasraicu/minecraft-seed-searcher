## Independent critique resolution

Gemini6a58a5dc45cb terminal succeeded/process_exit0/denied_actions[], no edits or
checks. Verified gemini-3.8-flash-high/reasoning_effort high. Raw result in
GEMINI_CRITIQUE.json. Codex checked all five findings against current code and
retained benchmark evidence; worker conclusions are not independent measurements.

1. Fsync amplification/recovery: accept measuring extra barriers, recovery-chain
validation and compaction costs. Reject milestone-only fsync: it loses previously
promised durable acknowledgements. The alleged guaranteed2–5s penalty assumes
5–10ms/barrier without host evidence; measured624fsyncs cost~0.10–0.13s TOTAL in
last qualified diagnostics. New barriers still must be measured; no guarantee of
success. Existing reader checks digest(observation) = SHA256(canonical_json(obs));
do NOT use digest(canonical_json(obs)) (bytes are not JSON objects). New internal
component/manifest hashes are versioned and distinct, old format reader retained.
Full reconstructed state equals legacy at every acknowledgement by oracle, and
exported canonical hash/envelope matches legacy at final boundaries.

2. Scheduler: accept head-of-line risk, explicit bounded retries/heartbeats and
buffered outcome recovery. Reject immediate failure/eviction to unblock publication:
that changes existing retry/retention behavior. Capture actual serial task-ID claim
order, restrict initial coordinator to fully pre-expanded finite4world manifests,
and preserve ordered publication. Treat20% as adoption gate only; failing it was
already allowed to retain single-worker default and proceed. No evidence establishes
SIMD/memory saturation or a guaranteed inability to gain20% on this Python-heavy
path; measure rather than accept the worker's prediction.

3. Matrices: accept need for explicit sample counts. Clarified B=two12world continuous
arms plus9short personal replays/6single-world overlap arms; not9x12world campaigns.
A=12complete records TOTAL, not12x2=24 (worker double-counted pairs). D=three4world
paired manifests. Keep caps/preflight reserves and failed attempts charged; do not
make C/D silently optional merely because a different stage consumed its own cap.
An unqualified prototype is explicitly reported and baseline retained; an exhausted
mandatory experiment needs a concrete revision, not invented completion.

4. Bitmap semantics: agree, already required in E. Extend tests with Required ANY
alternatives, unknown/pending threshold cases, incompatible anchors/borders and
equal-score deterministic ties. The243layouts/world figure describes an earlier
pilot, not a universal current V3 row count; current summaries/registry vary. Index
actual row IDs/coverage/scopes and count real rows/bytes, do not hardcode30features
or243layouts. Scorer/reference validation stays authoritative, no global world OR.

5. GPU scenario: agree all pasted rates/yields/packet/completion estimates remain
unverified. Reject worker's unconditional claim600M is impossible, speculative noise
cost dominance, arbitrary>70% branch-free-kernel gate, assumed survivor distribution,
and1.2million CPU-core forecast. Current~0.05world/s is a full four-native-thread
pipeline on this host, NOT per-core/fleet throughput. Kernel cost share, native
CPU work, transfer bytes, admission/quality, queue pressure and whole-path benefit
must be measured. No speculative fleet number is used as acceptance or projection.

No unresolved correctness disagreement after these amendments. Main open risks:
new checkpoint complexity may fail to pay off; true same-source starting-size
subset may be costly; two-worker queue ordering may limit throughput; bitmap/DuckDB
may save predicates but not full query time; other host work may contaminate samples.
The user approves these bounded investigations and qualification gates, not success
claims or live deployment. No significant implementation has started.
