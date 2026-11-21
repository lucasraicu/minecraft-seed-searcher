# Server Milestones Archive & Implementation Review

## Executive Summary

This document reconciles the technical audit of the user-supplied `Server_Milestones.mcpack` (Signature 7) and establishes the authoritative specification for the companion advancement adapter implemented within the Central Bank & Player Economy addon.

The original `Server_Milestones.mcpack` archive (`18217c53fe1e39e280be4503f3b434498ba6dd056b990fa5b5067f789d53c061`) remains preserved and unmodified. Its declared features are integrated cleanly via the BedrockAdvancements (BA) external client protocol, adding Milestone #8 ("Open for Business") while repairing critical architectural and behavioral flaws identified in the original implementation.

---

## 1. Truthful Findings in Original Implementation

Static analysis and byte-level inspection of the original pack files (`manifest.json`, `main.js`, `milestones.js`, `config.js`) revealed several functional defects:

1. **`block.typeId.includes("bed")` Substring Collision with Bedrock**:
   In `main.js` line 106:
   ```javascript
   if (block.typeId.includes("bed")) {
     grantMilestone(player, "night_owl");
     ...
   }
   ```
   Because `minecraft:bedrock` contains the substring `"bed"`, any player punching or tapping bedrock blocks immediately unlocked Milestone #3 ("Night Owl"). Furthermore, if the bedrock block was located in the Overworld greater than 200m from the centroid (e.g. bedrock at the bottom of the world or border), it also erroneously unlocked Milestone #4 ("Staking Your Claim").
   *Correction*: Check for specific bed identifiers (e.g., `block.typeId.endsWith("_bed")` or explicit list of 16 bed colors).

2. **Block Interaction Tap Does Not Prove Sleep or Claim Ownership**:
   The original listener hooked `world.afterEvents.playerInteractWithBlock`. Merely tapping or right-clicking a bed does not mean the player actually slept, skipped the night under the server's 25% sleep rule, or owned a registered land claim.
   *Correction*: Disclose clearly that without a dedicated sleep-complete event or claim ownership API query, bed tapping cannot be treated as verified claim ownership or night skip proof.

3. **Indiscriminate Prefix Match for Voice Chat (`vcmc:*`)**:
   In `main.js` line 133:
   ```javascript
   if (event.id === "vcmc:verify" || event.id.startsWith("vcmc:")) {
     grantMilestone(sender, "loud_and_clear");
   }
   ```
   Any script event starting with `vcmc:`—including unrelated telemetry, heartbeat, or ping events—triggered Milestone #2 ("Loud & Clear"), regardless of whether the user successfully linked proximity voice chat.
   *Correction*: Require authenticated verification events or record proof requirements explicitly.

4. **Non-Functional Cancellation in `afterEvents.chatSend`**:
   In `main.js` lines 155-168:
   ```javascript
   world.afterEvents.chatSend.subscribe((event) => {
     ...
     event.cancel = true; // NON-FUNCTIONAL
     ...
   });
   ```
   In Minecraft Bedrock Script API, `afterEvents` are executed *after* the action has already taken place; their event objects do not permit cancellation (`event.cancel` is either undefined or a no-op). Public chat messages containing `!milestones` or `!milestone setcenter` leaked to public chat and were not suppressed.
   *Correction*: Use `beforeEvents.chatSend` where supported and available to cancel chat, or use native slash commands (`/economy:*`).

5. **Complete Absence of BedrockAdvancements (BA) Registration**:
   Despite the addon's stated intention to integrate with BedrockAdvancements, the pack contained no call to `system.sendScriptEvent("ba:register", ...)` and no integration with `baClient.js`. It merely maintained standalone dynamic properties on players and rendered its own basic `ActionFormData` form.
   *Correction*: Implement a native BA external client conforming to the official specification, registering the advancement tree directly into the BedrockAdvancements UI.

---

## 2. Reconciling Worker Inaccuracies & Misconceptions

Several criticisms raised during earlier worker passes were technically incorrect and are formally rectified here:

1. **Allegation of Corrupted / Mismatched Archive Payload**:
   *Refutation*: `ARCHIVE_SOURCE_COMPARISON.json` demonstrates that `manifest.json`, `scripts/main.js`, `scripts/config.js`, and `scripts/milestones.js` between the extracted workspace source and the `.mcpack` archive are `normalized_equal: true`. The minuscule SHA-256 variance was solely due to line ending normalization (CRLF vs LF trailing newlines). The payload integrity is 100% verified.

2. **Allegation that `subtitle` in `setTitle` is Invalid**:
   *Refutation*: In `@minecraft/server`, `TitleDisplayOptions` explicitly defines `subtitle?: string`. Setting `player.onScreenDisplay.setTitle("...", { subtitle: "..." })` is fully valid and supported by the API.

3. **Allegation that `player.isValid` is a Function**:
   *Refutation*: In `@minecraft/server` 2.10.0, `isValid` is a read-only boolean property (`readonly isValid: boolean`), not a method. Accessing `player.isValid` as a property is correct.

4. **Allegation that `player.isOp()` is an Invented / Bogus Method**:
   *Refutation*: The pack's `manifest.json` declared a legacy dependency on `@minecraft/server` `1.13.0`. In older 1.x Script API releases, `player.isOp()` existed prior to the introduction of `player.playerPermissionLevel`. While deprecated and non-existent in 2.10.0 (where `player.playerPermissionLevel === PlayerPermissionLevel.Operator` must be used), it was not an invented method in the original author's declared target.

---

## 3. Companion Integration & Milestone #8 Specification

To achieve full coexistence without modifying the original user pack file:

1. **BedrockAdvancements External Client**:
   Implement `BAClient` with automatic payload splitting (chunking) to strictly adhere to the 2048-character script event limit. Handle `ba:ready` for re-registration across world reloads.

2. **Milestone Registry (#1–#8)**:
   Register the unified `server_milestones` tab containing the 7 signature SMP achievements plus the new Milestone #8:
   - **#1 `welcome_to_smp`**: "Welcome to the SMP" (Task) — Step into central starter town (radius <= 64m).
   - **#2 `loud_and_clear`**: "Loud & Clear" (Task) — Verified link to VCMC proximity voice chat.
   - **#3 `night_owl`**: "Night Owl" (Task) — Sleep in a bed (matching actual `_bed` blocks).
   - **#4 `staking_your_claim`**: "Staking Your Claim" (Goal) — Sleep in a bed outside starter town (>200m).
   - **#5 `edge_of_known_world`**: "Edge of the Known World" (Challenge) — Reach Overworld 2048x2048 border.
   - **#6 `bounced_back`**: "Bounced Back" (Task) — Repelled by world border particle wall.
   - **#7 `nether_frontier`**: "Nether Frontier" (Challenge) — Reach outer edge of Nether boundary.
   - **#8 `open_for_business`**: "Open for Business" (Goal) — List first item lot for sale in a Central Bank market stall.

3. **First Listing Trigger & Retry**:
   Milestone #8 triggers strictly when `engine.listLot(...)` successfully commits the player's first listing (`ListReceipt.firstListingMilestonePending === true`). It issues `ba.grant(player, "server_milestones:open_for_business")`. If BA is offline or uninstalled, the pending flag is preserved on the account record and retried upon player join or system reload.

4. **Installation Directive**:
   As documented in `docs/INSTALL.md`, server operators must remove or deactivate the legacy standalone `Server_Milestones.mcpack` before enabling this integrated economy companion to prevent duplicate notifications or conflicting chat command listeners.
