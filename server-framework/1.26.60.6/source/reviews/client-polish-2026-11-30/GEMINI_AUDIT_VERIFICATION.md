# Verification of the Gemini Hydrogen repo audit (2026-11-30)

Read-only verification by Claude Code against the working tree on branch
`client-polish-a1-a5` (Codex's native campaign in progress; uncommitted changes present).
Each claim was checked against the cited code. "Probe" means a throwaway test was run in
a scratch copy; nothing in the repo was changed except this file.

**Verdicts:**
- **Real:** the defect exists and matters.
- **Real, low:** it exists but is unlikely or harmless in practice.
- **Design:** matches a recorded user decision or deliberate fail-safe.
- **False:** contradicted by code or by a probe.
- **Fixed:** already fixed in the working tree.
- **Unchecked:** not verified; low stakes.

## Act on these (real, meaningful impact)

| # | Finding | Evidence | Suggested fix |
|---|---|---|---|
| 1 | **Three milestones can never be granted** (#2 voice linked, #11 Stalkers eye contact, #16 grave key release). Economy reads dynamic properties written by VCMC, Stalkers and Gravestones, but properties are isolated per behavior pack (stated in `grave.js` itself). Unit tests miss it because they share one fake property store across packs. | `vendor_milestone_bridges.ts:255,348,352,415,466,470,601`; writers: `dedicated/vcmc-server/scripts/logic.js` (`setDynamicProperty('vcmc:account_linked')`), `stalkers/scripts/server-policy.js:469`, `grave.js:196–197` | Carry the evidence in the script-event payloads the vendor packs already send, and keep any durable "pending" state on the Economy side. Add a test that uses a separate property store per pack. Pre-existing; not caused by client polish. |
| 2 | **Daily and Mega lottery draws are biased.** The winner index is computed as `floor((i/n)*n)`; floating-point rounding lands one position low for some `i`. Measured: 4,516 misplaced (n, i) pairs for n ≤ 500. For example, with 22 tickets, ticket 15 can never win. | `lottery_services.ts:132` + `mega_lottery.ts:521–524` | Pass the integer index straight through instead of dividing and multiplying. Add a test over many `n`. |
| 3 | **One shelf lock is shared by every stall.** The 20-tick refresh loop takes it for each stall near a player, so a purchase or listing change at stall A is refused ("Another shelf transaction is finishing") while stall B refreshes. This is the error the native market capture hit; real players can hit it too. | `runtime/listing_shelves.ts:11,28,50,63,71`; `runtime/platform.ts:85–97` | A lock per stall (map keyed by stallId). Re-run the shelf and market native scopes afterwards. |
| 4 | **Combat effects stay "needing recovery" after a restart or reconnect,** with no recovery except death. That blocks passive power refresh and arena admission for living streak players. The fail-safe is intended; the missing recovery path is the known open item "effect-overlap recovery" in the handoff. | `runtime/owned_combat_effects.ts:38–39,55–62,78` | A bounded recovery: on a confirmed new boot or reconnect, re-read the native effect and adopt or clear the lease after a safe check. Needs a design decision. |
| 5 | **The "TEST ONLY - Silent Movement Prototype" pack is in the release stack** and in `SELECTED_PACKS.json`; its manifest says "Unqualified experiment … Disposable worlds only." | `RELEASE_STACK.json` (uuid `48e422e3…`), `packages/SELECTED_PACKS.json` | **User decision:** keep or remove it from the release. |
| 6 | **Resource pack order is UUID-sorted, not chosen.** VCMC, Stalkers and Advancements all modify the title/HUD elements in `hud_screen.json`, and VCMC and Advancements both modify `server_form.json`, so which binding wins is accidental. | `prepare_release_stack.py:54` (`sorted(packs.items())`) | Choose an explicit order and add an on-device HUD check (titles, toasts, voice icons, Stalkers overlays) to `CLIENT_CHECKLIST.md`. |
| 7 | **Arena matchmaking crash:** an ineligible queued player created an empty group, then `g[0].mode` threw. | `combat_services.ts:579–586` | **Fixed** by Codex in the working tree (ineligible entries are now skipped first). |

## Real but low impact (cheap fixes; batch later)

| Finding | Evidence | Note |
|---|---|---|
| Maintenance command disables maintenance for any argument other than "enable" (typos included) | `chat_and_commands.ts:300–306` | Validate `enable` or `disable` explicitly. Operator-only. |
| Civic hostile-mob sweep runs every tick | `civic_guard.ts:29–34` (interval 1) | Every 5–10 ticks is enough. |
| `qualification.json` says `live_deployment_approved: true` alongside "candidate" and "no live deployment authorized" | `generated/qualification.json:2,42` | Set false / derive from an explicit approval. |
| `cloneRegistry` drops `capacity` (40-bay registry reads back as 20) | `player_storage_columns.ts:274–283` | Used for a read-only view; the 40-bay native test passed. Copy the field anyway. |
| Expired special requests: one failing cancel (e.g. fenced poster) blocks the same 4 every tick | `special_requests_engine.ts:121–126` | Skip failures and continue, with a bounded retry. |
| Restock counts and refill checks read the last 100 operations; old completed sales can be pruned first | `restock_engine.ts:125,133,188`; `ledger.ts:204–222` | Needs a test on a busy ledger before deciding. |
| Restock templates can't be deleted (only paused); 20-per-stall cap | `restock_engine.ts:50` | Feature gap. |
| Grave placement recursion has no depth cap and dereferences possibly-unloaded blocks | `grave.js:788–807` | Terminates in practice; add a cap and null checks. |
| `/vcmc:book admin` gives non-operators the admin guide (documentation, not commands) | `dedicated/vcmc-server/scripts/book.js` | VCMC is "keep as is" per user; note only. |
| Missing `entity.economy:lottery_host.name` and `entity.economy:display_extractor.name` lang keys | `economy_rp/texts/en_US.lang` | Add names. |
| Land Claim sets `ev.cancel` in `afterEvents.itemUse` (no effect) | `landclaim/scripts/main.js:24` | Harmless; remove. |
| `harness.py` self-test expects `--network=none`; the harness uses `bridge` | `harness.py:356,675–679` | `harness.py` is a pinned evidence input; note only. |
| Codec fragment limit 26,000 bytes vs 20,000-byte hold payload limit | `column_registry_codec.ts:33,40`; `financial_state.ts:63` | Fails loudly if hit; align limits. |
| v2 death path doesn't revoke a dead hunter's licences and has no counter-kill ("Turn the Tables"); v1 does both | `combat_services.ts:350–430` vs `96–100,474–490` | Real difference. **Decision:** intended for v2 terms? |
| A dead 2v2 teammate who then disconnects turns the survivor's win into a "solo clutch" (full purse) | `colosseum_engine.ts:795–815` | Same total paid; inconsistent split rule. **Decision.** |
| Seller balance-cap freezes the gateway / cap hit holds a request | `engine.ts:2241,2806`; `special_requests_engine.ts:113` | Needs ~2,000,000,000 coins; not reachable in practice. |
| Treasury refill stops if the configuring admin account is fenced | `treasury_reserve.ts:69–75` | Rare. |
| `resolvePendingDeaths` uses `Date.now()` | `combat_services.ts:807–809` | Same clock as production; only affects fake-clock tests. |
| Bounty expiry at the exact boundary returns a different error code | `bounty_engine.ts:969` | Both refuse the claim; message only. |
| Stale metadata: `packages/selected` holds Economy 1.1.0; `compatibility-lock.json` target says 1.26.52.3 / 2.11.0-beta | `packages/SELECTED_PACKS.json`; lock `target` | Release uses `RELEASE_STACK.json` (1.3.2); refresh or label as historical. |
| Duplicate civic structures across `structures/`, `structures/economy/`, `structures/mystructure/` | `economy_bp/structures/` | Bloat; dedupe when convenient. |

## Design (matches recorded decisions or deliberate behaviour)

- **Lottery ticket and fee routing** ("no future burns; fill 100 then Treasury") and **failed-quorum carry-over**: approved ("retain entries/funding until eligible"). `fee_policy.ts` comments are stale.
- **Casual arena withdrawal → GG:** approved ("immediate casual withdrawal").
- **Idle weeks never closing:** intended (tests: "skips wholly offline intervening weeks").
- **Arena public bounds checked before plaza-safe:** matches the approved "public protection covers the whole structure"; the plaza-safe branch is effectively unused. Worth a clarifying cleanup.
- **Enabling MARKET after REQUESTS skips the empty-chest check:** the player's own request chest may hold items.
- **Two-step restock refill (intent, then settle):** the project's standard custody pattern, protected by the shelf lock.
- **Combat effect and trophy queues keeping HELD entries:** deliberate fail-safe for operator review.
- **`economy:bank_empty` injected at packaging, not in raw `economy_bp`:** raw packs aren't meant to run unpackaged.
- **Packaging allows `is_production_ready: false`:** candidate packages are intended.

## False

- **"Gateway freezes on intent commits after competition launch."** Two probes with real copy-on-write storage and a launched competition (including a commit followed by a clock advance) neither threw nor froze.
- **"bank.mcstructure is corrupted."** It's the raw export that `prepare_bank.py` converts; packaging ships `generated/bank.mcstructure`.
- **"Trophy uniqueness checks `hold` but writes `state`."** `draft.state` stores into the same record map `draft.hold` reads.
- **"HUD client overwrites leases without a priority check."** Those entries record writes another pack already made; priority is enforced before writing.
- **"§7 is dark grey / low contrast."** §7 is light grey (the house muted colour); §8 was removed.
- **"`structure_signs` leaks an interval."** One interval, installed once, by design.
- **`"deals_damage": "no"`.** The string enum is the current format for damage sensors.
- **`mystructure:` namespace in `main.ts`.** Startup log check only; those files do live under `mystructure/`.
- **Item texture "mismatch".** The storage chest item intentionally uses the `economy_storage_builder` texture key.
- **"`retryClaims` strands refunds."** It stops only when the account is at the 2-billion cap.

## Not checked (low stakes)

- Lottery catch-up draws outside the draw window: needs a schedule test.
- Stall-claim fee disparity and charter rebate timestamp.
- Mislabeled operation types and stale doc comments.
- `core/index.ts` exports, hardcoded limits, diagnostic message wording.
- Missing session lock on one lottery path; `check.mjs test` coverage gaps.
- `server_milestones` (not in the release stack).
- Efficiency items: per-transaction ledger clone (measured acceptable earlier), extra intervals in vendor packs.
