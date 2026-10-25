# Independent review and resolution

October 23, 2026. Deliverable: [implementation plan](PLAN.md). Source packet: [bounded inspection evidence](SOURCE_EVIDENCE.md).

## Review execution

- First submission `c164a6358003` failed before review because context files exceeded the bridge's 30,000-byte limit. No usable critique, tests or edits resulted.
- Resubmission `8cd8e36a7f7a` received the 27,695-byte plan/source packet and completed using `gemini-3.8-flash-high`, explicit `reasoning_effort=high`. Exit 0, provider SUCCESS, nonempty response, no denied actions, no changed files and no checks executed. Reported usage: 16,869 input + 4,139 output = 21,008 tokens; no remaining-quota estimate is available.
- Bounded read-only task: 180-second wall limit, 120-second CPU limit, 1 GiB memory limit, no permitted shell commands, no delegation. Actual provider attempt duration: 34.77 seconds. Result artifacts remain under the bridge's private task directory.

## Objections assessed by Codex

| Reviewer point | Resolution |
|---|---|
| Read-only startup can fail because readers initialize directories/SQLite. | Accepted as a verification risk and made concrete in D. The claim that every existing directory necessarily fails was too strong: `Path.mkdir(exist_ok=True)` suppresses an error when the path is already a directory. Actual legacy SQLite initialization opens a writable connection and sets journal pragmas, so real mount/reader qualification remains required. Add the narrow read-only adapter only where needed; no blanket storage rewrite or unnecessary temporary-cache system. |
| Public bootstrap must work for non-v3 formats too. | Accepted. B now specifies additive `current_snapshot_id` on unscoped capabilities for every supported storage format, distinct from requested historical identity. Never choose current publication by list order. |
| Operator resolver could remain in shared imports. | Accepted as a structural improvement. A explicitly moves the small resolver to a local-only helper and verifies every emitted public chunk. No claim that tree shaking has already leaked it. |
| Null layout counts need intentional rendering. | Accepted; B/E already require missing counts to be omitted or presented as unavailable. Do not invent a layout count. The confirmed display is in snapshot selection, not a demonstrated CandidateCard defect. |
| Drop accessibility, secret/history checks and bounded load qualification; use only bundle, route and read-only tests. | Rejected. The user's original request expressly includes security, professional UI/accessibility and public readiness. Existing measurements show serving limits deserve checks. Keep targeted applicable checks, relevant/redacted history scanning and a three-minute load cap using existing tooling. No external accessibility certification, exhaustive compliance project or new benchmark framework is introduced. |

No unresolved architectural disagreement prevents presenting the plan. Hosting, real traffic and release-retention details remain explicitly unknown launch inputs, not invented assumptions. This is not approval to implement.

## Independent baseline verification

- `node --test tests/test_catalog_ui_contracts.cjs tests/test_catalog_pillar_interactions.cjs tests/test_catalog_pillars.cjs`: all three suites passed.
- From `web-ui/`: `npm run lint`: exit 0 with existing React hook/ref/component warnings; `./node_modules/.bin/tsc --noEmit -p tsconfig.app.json`: exit 0.
- Read-only desktop Chrome inspection verified both workspace links, all four pillars, worker controls, raw profile labels and the missing layout count. No control that starts or changes a worker was activated.
- Primary Git state and loopback listeners inspected. Concurrent HTTP integration was reconciled with source and handoff; its 28 passing checks are the other task's evidence, not newly executed by this planning run.
- This task changed only its planning documents and a concise handoff note. Concurrent application changes belong to the separate approved audit task. No application fix, live restart, seed search, commit, push or publication was performed by this task.

Relevant plan links and final Markdown diff are checked before delivery. No full application security or production-readiness pass is claimed.
