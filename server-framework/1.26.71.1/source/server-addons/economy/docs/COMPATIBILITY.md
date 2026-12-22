# Central Bank Economy - Compatibility & Integration Matrix

## Target Platform Specifications
- **Dedicated Server**: Bedrock Dedicated Server (BDS) 1.26.52.3 / Bedrock 26.52.
- **Engine Configuration**: `allow-cheats=false`, Beta APIs enabled.
- **Script API Modules**:
  - `@minecraft/server`: Pinned to `2.11.0-beta`.
  - `@minecraft/server-ui`: Pinned to `2.3.0-beta`.
- **Future Versions**: BDS 1.26.60 and 1.26.70 are unqualified and untested.

## Pack Redistribution & Licensing Bounds
- Redistribute ONLY first-party pack candidates (`economy_bp`, `economy_rp`, `Central_Bank_Economy.mcaddon`).
- The 9 original user reference archives are locked under `config/compatibility-lock.json` and are NOT redistributed.

## Third-Party Addon Compatibility
- **LandClaim 4.0**:
  - Requires `@minecraft/server` 2.10.0-beta and `@minecraft/server-ui` 2.2.0-beta.
  - Original archive fails startup: the BDS provides beta 2.11.0/server-ui 2.3.0. A disposable manifest-only retarget passed full-stack startup; interactive integration is PENDING. Administrators must manually configure an administrative claim over the 33x32x37 bank structure and buffer perimeter.
- **BedrockAdvancements 2.0.6**:
  - Embedded companion in `economy_bp` registers all 8 milestones via the BA 2.0.6 chunk-based protocol.
  - Milestone #8 ("Open for Business") normally clears pending status on a matching BA acknowledgement, with retries. An operator may separately reconcile an already completed BA achievement using an audited investigation record.
  - Milestones #2 (Voice), #4 (sleep in own homestead beyond 200 blocks), and #6 (Repel) lack verified runtime hooks and remain pending. The operator admin menu exposes audited manual attestation and pending-#8 reconciliation. These require external investigation; they are not automatic vendor verification.
- **UserServerMilestones Archive**:
  - Preserved but NOT activated. Declares older API versions (server 1.13, server-ui 1.3) and contains bed/sleep false positive bugs, voice prefix collisions, and ineffective `afterChat` cancellation.

## Protection Layer Caveats
- Script API event cancellation blocks unauthorized breaking, placing, and container interaction.
- Physical hazards (TNT, creepers, minecart hoppers, pistons) require spatial buffer zones in the LandClaim perimeter, as Script API cannot intercept all external environmental physics.
