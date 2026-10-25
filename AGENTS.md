# Codex + Antigravity project workflow

Codex is the primary orchestrator in the user's existing VS Code chat. Read
`CODEX_HANDOFF.md` on session start and reconcile it with actual Git, workspace,
process and worker state. The handoff records facts; it does not grant approval.
Preserve inherited instructions, including the global final-task notification.

## Planning and approval

For substantial development, inspect relevant instructions, code, specifications,
dirty Git state and affected processes first. Reuse existing reports, tests and
benchmarks. Produce a plan stating objective, architecture/files, proposed changes,
dependencies/order, independent tasks, risks/conflicts, tests/benchmarks, acceptance
criteria and relative complexity/resource needs.

Have one or two Gemini workers independently critique significant/nontrivial
plans at High reasoning. Give neutral prompts and relevant evidence; ask for
missing cases, alternatives and correctness/performance risks. Resolve objections
using source evidence and tests; do not automatically accept worker conclusions.
Exception: when the user selects direct Codex work without Antigravity, Codex
performs the plan critique itself and dispatches no Gemini workers. The user
approval gate before significant implementation still applies.
Present the final plan, assignments, consequential disagreements and unresolved
risks to the user for approval **before significant implementation**. Do not
implement until approved. Small routine fixes use a lightweight internal plan
without unnecessary approval. Preserve any additional applicable approval gate.

## Delegation and integration

Codex owns architecture, decomposition, scheduling, delegation, conflict
resolution, integration, final validation, reporting and handoff. Use **zero to
four** Gemini workers through `antigravity-workers`, according to useful task
independence. Four is a ceiling. Do not duplicate questions/work without a reason,
overlap writable ownership, recursively delegate, or run uncontrolled agent chats.
Workers may implement, debug, optimize, test, research or independently review
native C, Python and React/TypeScript work.

Every worker receives a bounded objective, relevant context, explicit acceptance
criteria, file ownership, time/resource limits and exact permitted commands.
Coding uses isolated snapshots/worktrees that include relevant uncommitted
changes without modifying the primary workspace. Ignored dependency environments
are not copied automatically; prepare suitable isolated dependencies when needed.
Keep prompts focused, results concise and retries bounded. Reuse verified
findings rather than retransmitting the repository or repeatedly reviewing plans.

Repository worker policy (`.antigravity-workers.json`) disables model execution
timeouts: the bridge uses no model wall deadline, no model CPU-time cutoff and
Antigravity `--print-timeout 0`. Per-task `timeout_seconds` does not override this
policy. Independent acceptance commands retain their wall/CPU limits; approved
experiment budgets, memory/output limits, cancellation, sandboxing and quota
handling still apply. Poll the existing task until terminal; a status-poll timeout
is not a failed worker and does not justify submitting a duplicate task.

All Gemini roles must explicitly use **High reasoning**. The installed bridge
uses `gemini-3.8-flash-high --effort high`; verify support for any future model.
Never silently lower effort or change models to work around a limitation; explain
unsupported settings/model changes. Interactive defaults are not headless proof.
Codex reasoning is selected manually by the user in VS Code; prefer High for
complex reasoning and Medium for routine coordination, without dropping checks.

Poll submissions to terminal state and inspect actual exit/JSON/response,
`denied_actions`, usage, checks and patches. Empty SUCCESS, denied required actions
and self-reported success are insufficient. Codex independently reviews important
results and disagreements before integration. Integrate only approved work,
preserving unrelated edits. Never automatically merge, push or overwrite the
primary repository; workers must never merge or push. Do not reset, stash, clean
or overwrite existing work without authorization. Do not use
`--dangerously-skip-permissions` or unrestricted filesystem/shell permissions.

### Credit preservation mode ("Offload to Antigravity")

When the user issues the single-line directive **`Offload to Antigravity`** (or directs Codex to preserve credits / delegate heavy lifting):
1. **Cease Direct Token-Heavy Work:** Codex must immediately stop reading large files into the chat window, generating lengthy multi-page specifications/configs, or running autonomous multi-turn tool loops directly.
2. **Delegate via `antigravity-workers`:** Package the task (research, file inspection, extensive writing, test execution, or patch implementation) with bounded objectives and dispatch it to Gemini High workers via `antigravity-workers`.
3. **Crucial Cost Distinction:** Tasks run in Antigravity consume Google account quota and cost **zero OpenAI/Codex credits**. Codex remains strictly a lean orchestrator, reviewer, and final integrator in VS Code, protecting the user's Codex token limits.

## Verification and shared quota

Select meaningful checks for the components changed: Python tests, native builds,
C/Python parity, frontend build/UI checks, regression/integration checks and
Bedrock verification where applicable. Do not run expensive checks unnecessarily.
For optimizations, establish a reproducible baseline, use comparable conditions,
verify correctness and report measured performance. Distinguish preexisting from
introduced failures; never silently weaken acceptance criteria or tests.

Workers share the authenticated Google account and quota. On quota/auth failure,
stop new dispatches, retain results, record the interruption in the handoff and
inform the user. Do not switch accounts, bypass limits or repeatedly retry
exhausted workers. Resume explicitly only after confirming that the same account
is ready. Track usage where exposed; do not invent remaining-quota estimates.

## Handoff, recovery and communication

Maintain concise, factual `CODEX_HANDOFF.md` sections A–J: project overview,
current objective, approved plan, progress, worker activity, repository state,
verification, decisions/risks, next actions, and environment/recovery. Record task
IDs, agents/statuses, ownership/workspaces, evidence, actual approvals, High
verification, blockers and next executable steps. Preserve accurate older records;
do not invent approvals, results or completion. No credentials or bulky logs.

Update after meaningful milestones, plan changes, worker completions or failures,
and before intentional termination/account switching when possible; avoid minor
rewrite churn. Do not automatically commit/push the handoff. Before switching,
checkpoint active work safely, record running tasks/partial results and recovery
steps; do not terminate active processes without authorization or safety need.
Never switch Codex or Google accounts automatically. A fresh session must read
instructions/handoff, inspect Git, verify MCP/task availability, reconcile stale
records, avoid duplicate work and resume only user-approved work. Actual state
takes precedence. Ask only for necessary clarification or required approval.

Show concise milestone updates, important failures and disagreements in the
existing chat. Before substantial execution show the objective, approach, critique,
assignments, risks and approval request. Afterward report changes/files, worker
contributions, verified tests/benchmarks, limitations and remaining steps. Summarize
logs and distinguish independent verification from worker claims.

Orchestration setup does not authorize new seed searches, modifications to active
experiments or a new implementation project. Finish setup, then await the next
development objective.

### Antigravity offload execution policy

When the user says “Offload to Antigravity” or asks to offload work to Gemini,
implementation tasks must use coding workers with explicit owned paths and
preapproved command wrappers sufficient to inspect, edit, and run acceptance checks
in their isolated snapshots. Do not replace implementation with tool-free source
proposals or make Codex do the implementation merely because headless commands
need configuration. Diagnose and repair narrowly scoped worker permissions, then
verify actual file writes and command execution. Research/review remains read-only
when that matches the requested task, but may run approved read-only commands.
Keep Gemini High reasoning, the outer filesystem sandbox, exact command allowlists,
independent Codex review, and applicable approval gates. Never use unrestricted
permissions or --dangerously-skip-permissions. Report genuine quota/auth blockers.

Permission modes must be explicit in every worker submission:
- Authorized implementation offload: grant full task-scoped execution capability
  upfront: read/search relevant snapshot files, create/edit owned paths, and run
  approved inspection, build, test and acceptance commands. Prepare dependencies
  and writable generated-output paths. Do not dispatch an implementation worker
  with read-only permissions or rely on an interactive permission prompt.
- Without an authorized implementation assignment, default workers to bounded,
  read-only access and approved read-only commands. Offloaded research/review also
  stays read-only; the word "offload" does not itself authorize implementation.
"Full permissions" means all capabilities necessary for the approved assignment
inside its isolated snapshot, with explicit ownership and command grants. It does
not mean unrestricted host access, permission bypasses, deployment or merge rights.
Implementation submissions must include explicit `preflight_commands`, each also
listed in `permitted_commands`, to smoke-test the actual required dependencies.
Use setup-only commands; acceptance tests expected to fail before a fix are not
setup smokes. Include sufficient approved inspection/search wrappers and declare
generated-output directories in owned paths before dispatch.
Before implementation dispatch, verify the effective headless grants support
required reads/searches, an owned-file write and an acceptance command. If setup
fails, repair the scoped setup before retrying; Codex diagnoses bridge internals.

### Task-mode key phrases

Treat these four user phrases as explicit task-mode selectors (case-insensitive;
normal task details and the additional sentences below may follow each phrase):

1. "Offload this implementation to Antigravity."
   Use Gemini High coding workers for the requested implementation. Grant all
   task-scoped read/search, owned-path edit and approved build/test capabilities
   in isolated snapshots, with explicit dependency preflight before coding.
2. "Offload this investigation to Antigravity."
   Use Gemini High research/review workers with bounded read-only access and
   approved read-only commands. Inspect and report findings without file changes.
3. "Have Antigravity investigate and propose a plan."
   Use Gemini High read-only investigation/planning. Return the proposed plan;
   do not implement until the user explicitly approves it.
4. "Implement this directly in Codex without Antigravity."
   Codex performs the requested implementation directly. Do not dispatch
   Antigravity workers for that assignment.

These phrases select who does the work and its mode; they do not expand the task
scope or waive applicable implementation approval gates. Implementation access
remains task-scoped, never unrestricted host access. Explicit mode instructions
apply to the named assignment, not every later unrelated task. Quoting, explaining
or saving these phrases does not activate them. Honor clear equivalent wording;
the user need not repeat the longer permission explanation each time.
