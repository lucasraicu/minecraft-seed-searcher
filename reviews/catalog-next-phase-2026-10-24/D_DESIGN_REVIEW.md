# Stage D implementation seams within approved scope

Additional neutral High review9b13550c8d4c succeeded, exit0/denied[],
gemini-3.8-flash-high/effort high verified. Tool-free/no edits/checks. Earlier
submissions failed before creation because required_response is a <=2000-character
literal marker, not a prompt field; corrected prompt placed in objective. No
duplicate model tasks or quota/account changes. Original approved plan still owns
scope, caps and acceptance. Implementation waits until B resolves.

Use bounded waves of two extraction children, one sequential enrich/publisher.
No next wave until both admitted outcomes consumed; capacity running+buffered<=2.
This conservative scheduling is within the approved maximum-two architecture and
may fail the throughput gate; default stays one unless all gates qualify.

Factor the existing enrich/offer/publish/ack body into a shared private automation
helper. Default serial loop retains its exception, reservation and control paths.
Opt-in new source-bound profile dispatches to the separate coordinator. Add a
specific-task claim seam retaining existing generation/attempt/expiry fencing.
Expand only the frozen four-world manifest and persist canonical task-ID order.
Use a common logical descriptor namespace across timing arms so thread-profile
policy differences cannot accidentally change task-ID/offer order; each root and
outcome still binds its own complete immutable execution/source profile.

Persist wave reservation and settlement in SQLite in the same transaction as the
control counter; settle once, refund only actual unused wall allowance. Parent
death leaves the unfinished wave conservatively charged (<=240s with2x120s world
caps); restart must never refund it twice. No aggregate child CPU or sum of
overlapping wall intervals masquerades as coordinator elapsed wall.

Each extraction orchestration thread has its own queue connection; computation
uses directly owned native subprocess groups. Existing children already watch
parent PID and exit75 after parent death. Cancellation heartbeat raises explicitly
so extract_native's finally stops only its owned child. Another connection renews
both running and buffered leases, including head retry/backoff. Publication stays
main-thread only under the original guard; terminal outcomes/attempts are durable.

Atomic/fsynced immutable outcome bytes plus metadata bind task/identity/generation,
complete execution profile, byte length and observation digest. Verify every byte
on restart/new lease. Reject corrupt spool explicitly and preserve evidence; do
not accept the reviewer's proposed automatic purge. Missing/incomplete outcome can
use existing source-bound checkpoint recovery under normal finite retries.

Accept review's finite head-backoff/buffer renewal and wave-reservation risks.
Reject blanket rollback/fail-wave recommendation: immutable published generations
cannot be rolled back; original plan permits advancing after an explicit durable
terminal head outcome. A later buffered job remains fenced/unacknowledged until
its ordered commit, or is deferred on an actual operator/resource pause.

Review's arithmetic describes approximate elapsed reduction (18→13s/world), not
the defined throughput ratio. Measure complete paired runs; >=20% throughput,
<=5% extra personal loss, queryp95<=10% regression and<10s remain unchanged.
