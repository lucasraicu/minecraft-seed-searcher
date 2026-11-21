# Independent COW review — native gate remains closed

High read-only reviewer eecd8043847e completed with process0, denied_actions[], no edits. Codex confirmed these additional defects in the first c3fa5319af60 prototype. Rework task5def6da66485 was dispatched before this review finished; inspect its final patch against this list, then delegate any remaining fixes. Do not run a qualification claiming success or start financial core consumers until resolved.

1. **Not actual path copying:** tree.mjs applyTreeMutations scans all records in a category and rebuilds the whole tree. Must replace with selective dirty-leaf/ancestor copying that demonstrably preserves untouched sibling keys and bounds reads/writes independently of total category size. This defeats the central performance requirement and makes the old4–6write claims false.
2. **GC corruption risk:** collectReachablePageKeys catches unreadable/checksum-failed referenced pages and continues, allowing their descendants to be swept. Any uncertainty in a pinned live subtree must abort deletion/fence safely. Incremental mark/sweep needs publication barrier and pinned current/previous/recovery snapshots.
3. **Restart evidence:** initialization must recover high-water marks beyond orphan keys and restore/validate PREVIOUS as well as CURRENT root. A cold or partial cache cannot silently turn an existing stored account into a nonexistent one; gated complete bootstrap or verified lookup fallback is required.
4. **Intent/final draft separation:** avoid reconstructing/reapplying already published intent mutations without explicit operation semantics. Both publications need recoverable phase/operation evidence; never publish half-applied money and label it an intact invariant. No speculative rollback on ambiguous metadata outcomes.
5. **Page bounds:** enforce the declared16KiB hard node ceiling in addition to the application strict30KB guard. Split/admission tests must exercise real encoded node sizes and overflow/depth pressure.
6. **Receipt resolution:** segmented records must resolve or fail explicitly, never disappear silently from the20-ID history ring. Captured-range unread ACK preserves newer sales and all older aggregate totals, even outside the detail window.
7. **Fixture custody:** the initial small-population job fixture assigns more than54slots to one chest; validate actual unique slot manifests, global counts and funded liabilities, not just generated array lengths.

Qualified/rejected reviewer claims:

- Splitting UTF-16 surrogate pairs across JSON segment strings does not inherently lose them when concatenated. Require actual encoded page-byte and checksum round-trip tests, including astral characters at segment boundaries; do not repeat the reviewer's unsupported automatic-corruption claim.
- A conservative AMBIGUOUS fence when a metadata write throws is safe, though potentially overbroad. Classification must use the storage contract and validated old/candidate readback; do not relax fencing without proof.
- Key collision risk depends on full generation/sequence/hash allocation and existing-key checks; do not assert an observed collision where only a missing startup high-water recovery path is demonstrated.

Original Codex blockers remain: intent lacked metadata publication, missing receipt helper import, unconditional proof flags, fixed fake tax split/clamped debit, incomplete workflow coverage, timing outside dirty staging and unbounded startup/cleanup. The21passing Node tests were insufficient acceptance, not a native pass. No live world was modified.
