# Impeccable catalog refinement — October 23

Authorization: user said “Go ahead” to independent UI/accessibility cleanup and explicitly requested the installed Impeccable skill, professional/clean presentation, then engaging advanced interactions without button clutter or changing the four-pillar catalog layout. This extends the approved frontend polish scope in the isolated worktree; main app/backend remain untouched. No production rollout, new data computation or algorithm validation.

## Direction and evidence

Operate-mode refinement of the current dark slate/emerald system, not a replacement visual world. Existing preview inspected at 1440 CSS px: primary query action is below a large preset grid and always-expanded technical notices; header controls are 30px high, some summaries 16px, labels often 10–11px, profile text truncates even with room. Repeated borders/shadows and strong colors give too many elements equal weight. Core catalog functionality already passes 42 Python/14 Node suites. Browser viewport control now measures 1440 correctly after rebuilding the stale session.

Impeccable context ran once against the isolated CatalogWorkspace.tsx; no PRODUCT.md/DESIGN.md found. Scoped refinement proceeds from actual components. Read polish/operate guidance; craft-floor will be read immediately before edits. The manual source detector runs once after changes. Missing broad product docs do not justify inventing product requirements or delaying scoped work.

## Implementation and ownership

Codex edits only isolated web-ui/src catalog presentation and associated focused frontend tests. One Gemini High reviewer critiques this plan and constraints; no worker code or backend ownership overlap. Modest effort, existing React/Tailwind, no dependencies or framework additions.

1. Shared catalog CSS: consistent 14px task text / readable supporting text, restrained surfaces, coherent 44px main controls, visible focus, semantic colors with measured contrast. Remove custom scrollbars and blanket 0.01ms reduced-motion rule; disable only decorative pulse/spin while preserving text feedback. Avoid globally changing Personal Search.
2. CatalogWorkspace, CategoryPresets, FilterBuilder, pillars, CandidateCard and modal classes as needed: flatter intro/navigation, compact preset choices without forced 80px profile truncation, human-readable request summary, clearer primary action, technical coordinate guidance in native disclosure without deleting factual text. Evidence limitations stay visible. Native controls and all existing capabilities remain.
3. Add a small quick-actions dialog: one unobtrusive toolbar trigger plus Ctrl/Cmd+K, searchable existing actions (four pillars, favorites, compare, export), keyboard focus/escape/return and focus restoration. No automatic query, new route, network call or producer command. Ignore shortcut during IME/repeat/modifier conflicts. Use the existing dialog-focus helper; no global key listener while another dialog owns focus.
4. Add a live selected-rule summary using actual filterRows and existing labels; individual removal updates the existing filter state, detaches the preset, and never auto-runs a query. Accessible labels distinguish removals. On small screens it keeps active criteria visible when full filters are collapsed. Show a bounded compact list or native disclosure for up to 12 rules rather than wrapping dozens of chips.
5. Review lint findings for concrete problems. Correct effect identity/cleanup issues only with existing navigation/pinning regression coverage; do not perform unrelated hook architecture work solely to silence warnings.

## Risks and acceptance

Preserve exact seed strings, evidence caveats, snapshot pinning, saved favorites, all filters, four pillars, local-only producer code and public chunk isolation. Do not change query semantics or make fake performance/verification claims. Test long seed values and empty/error/loading/selected states. A styling cleanup cannot silently remove information or control affordances.

Verify public/local builds, affected Node suites and chunk guard. Inspect rendered 1440/768/390 and 320px reflow; keyboard first/last focus, dialog stacking and Escape; measured text/control/focus contrast; reduced-motion CSS; console and public request log. Check actual browser zoom if supported and distinguish reflow emulation from true zoom/touch/screen-reader testing. Run Impeccable detector once, resolve genuine findings, document intentional narrow exceptions. Snapshot source before edits and archive final patch/build/report; retain earlier archives. Public deployment and the other Codex's backend work remain separate.

## Target excerpts for independent review

- Existing workspace is `.catalog-workspace`, shared by public and local modes; Personal Search is outside this wrapper.
- `useDialogFocus(open)` focuses the last `[role=dialog]`, traps Tab within visible enabled controls, and restores the previously focused element during cleanup. Dialog-specific Escape handlers currently use window listeners and must be checked for stacked behavior.
- CategoryPresets has `truncate max-w-[80px]` for profile metadata and no `aria-pressed` for selection.
- Border selection is a button group without `aria-pressed`; anchor buttons already expose selection.
- FilterBuilder has `data-testid=v2-anchor-projection-notice`, currently a permanently expanded div with accurate coordinate/portal caveats. Preserve the test ID and text while making it a native disclosure.
- Query panel `setFilterRows(rows); setActivePresetId(null)` already provides the exact custom-edit action to reuse for rule removal.
- Existing global catalog reduced-motion override sets animation/transition to 0.01ms; replacement should target current animated classes and preserve loading text.
