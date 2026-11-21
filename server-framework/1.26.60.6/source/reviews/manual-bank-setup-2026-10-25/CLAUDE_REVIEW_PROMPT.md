# Prompt for Claude: independent review of the combined implementation plan

Review our latest Minecraft Bedrock bank-and-economy implementation plan. This is a READ-ONLY review: do not edit files, implement features, deploy, restart services, or spawn coding workers. The user has put implementation on standby; product decisions are confirmed, but the combined implementation design has not been approved.

Read AGENTS.md and the latest sections of CODEX_HANDOFF.md, then:

1. reviews/manual-bank-setup-2026-10-25/COMBINED_IMPLEMENTATION_PLAN.md
2. reviews/manual-bank-setup-2026-10-25/COMBINED_SCOPE_DECISIONS.md
3. reviews/manual-bank-setup-2026-10-25/COMBINED_REVIEW_RESOLUTIONS.md
4. reviews/manual-bank-setup-2026-10-25/FRESH_PLAN_REVIEW.md
5. reviews/five-feature-plan-2026-10-25/REVISED_FEATURE_SPECIFICATION.md

The combined plan and latest confirmed decisions override conflicting older drafts. Inspect relevant actual code in server-addons/economy/src, the structure generator/configuration, and server-addons/compatibility. Check pinned package declarations before making Bedrock API claims. Treat prior reviewer conclusions as claims to verify independently.

Find concrete missed requirements, contradictions, unsafe assumptions, migration/recovery failures, dependency/ownership mistakes, and useful simplifications. Review the plan as a whole, especially interactions between these features:

- Combined conservation C + J + B = 10R, funded versus paid job liabilities, refund headroom and recipient caps on every credit path.
- One schema migration and durable generation publication across balances, burns, jobs, templates, sale/announcement lifecycles, receipts, and stock returns; separate native-container evidence and honest world-save durability limits.
- Multi-slot delivery and whole-delivery pickup, per-effect custody journals, partial/ambiguous native writes, offline owners, duplicate requests, crashes and safe operator reconciliation.
- Exact seller-set bundles, ordinary matching buffers, explicitly approved individual special-item queues, verifiable special-item job requirements, and exclusion of other owners' or recovery stock.
- Manual20stalls/60stallchestpairs, operator-assigned exclusive jobchests,5automatic tellers,3automatic wallboards, draft/active bootstrap, occupied mapping freezes and legacy-bank compatibility.
- Native chest fit/joining/clearance, exact removal allowlists, preservation of all10chairs and counter bays, future-template scope and correct packaged asset paths.
- Bank protection versus ordinary claims, asynchronous-form authorization, movement boundaries, preventive item hooks and limitations of reactive teleport detection.
-20receipt UTF-8 budgets, unread acknowledgements, tax carry, explicit withdrawal units, transfer replay expiry, public sale announcement deduplication and lifecycle retention.
- Implementation wave dependencies, shared-file ownership, real test commands, worker preflight/dependencies, and acceptance gates that can actually demonstrate correctness on the pinned Bedrock runtime and mobile clients.

For each finding provide severity (P1/P2/P3), exact file/line or plan section, a concrete failure scenario, supporting source evidence, and the smallest recommended correction. Distinguish a missing plan contract from code that is intentionally not implemented yet. Do not report already-resolved findings without identifying a remaining defect. Do not invent approvals, test results, engine guarantees, or measured performance. Flag product decisions only if genuinely unresolved; preserve the eight confirmed answers.

Lead with whether the plan is ready for implementation and any blockers. Then give prioritized findings, optional improvements, unresolved questions (if any), and verification limits. State disagreements with earlier reviews explicitly. If no blockers remain, say so without manufacturing findings. Do not implement anything.
