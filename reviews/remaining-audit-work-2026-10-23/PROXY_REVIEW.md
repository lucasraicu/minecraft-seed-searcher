# Local proxy implementation review

Gemini High task `540d1923bd4b` completed with exit 0 and no denied actions.
It reviewed the initial coordinator harness without executing tests. Its snapshot
predates Docker-volume preparation and the separate nginx edge network.

| Finding | Resolution |
|---|---|
| Dot-segment expression missing an alternation | Rejected: the worker snapshot already contains the three slash/question-mark/end alternatives, including the allegedly missing pipe. Actual traversal tests remain required. |
| Missing `LD_LIBRARY_PATH` | Not a proven defect: the verified Linux build links with `$ORIGIN` rpath. Actual startup probes require the exact SQLite source ID and module/library hashes. |
| Startup timer includes Docker provisioning | Accepted. Measure application readiness from the startup probe to the ready-log timestamp; record Docker control time separately. |
| Query workers might start lazily | Rejected for this implementation: `QueryWorkerPool` explicitly spawns both workers before returning. |
| Overload transport errors fail the test | Intentional: record errors and fail, rather than manufacture an HTTP rejection. Revisit limits only with measured evidence. |
| Content-Length should use another nginx variable | No demonstrated failure. Chunked input is rejected and duplicate framing is tested through actual nginx. |

Subsequent independent evidence: internal-only networking left the requested host
port unpublished on this Docker installation. `PROXY_NETWORK_DIAGNOSTIC.json`
records connection refusal with an empty actual binding, then HTTP 200 after an
edge network was attached. The backend remains internal; only nginx receives the
edge network and a loopback binding. No daemon configuration was changed.

The local qualification receipt, not this review, determines whether deployment
checks pass. Browser verification remains separate.
