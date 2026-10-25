# Central Bank Economy - Compatibility & Integration Matrix

## Target Platform Specifications
- **Dedicated Server**: Bedrock Dedicated Server (BDS) 1.26.52.3 / 1.26.52.
- **Engine Configuration**: `cheats=false`, Beta APIs enabled.
- **Script API Modules**:
  - `@minecraft/server`: Pinned to `2.10.0` (stable).
  - `@minecraft/server-ui`: Pinned to `2.2.0` (stable).
- **Future Versions**: BDS 1.26.60 and 1.26.70 are unqualified and untested.

## Pack Redistribution & Licensing Bounds
- Redistribute ONLY first-party pack candidates (`economy_bp`, `economy_rp`, `Central_Bank_Economy.mcaddon`).
- The 9 original user reference archives are locked under `config/compatibility-lock.json` and are NOT redistributed.

## Third-Party Addon Compatibility
- **LandClaim 4.0**:
  - Requires `@minecraft/server` 2.10.0-beta and `@minecraft/server-ui` 2.2.0-beta.
  - Live integration is PENDING. Administrators must manually configure an administrative claim over the 33x32x37 bank structure and buffer perimeter.
- **BetterAdvancements 2.0.6**:
  - Embedded companion in `economy_bp` registers all 8 milestones via the BA 2.0.6 chunk-based protocol.
  - Milestone #8 ("Open for Business") clears pending status strictly upon verified BA acknowledgment and retry.
  - Milestones #2 (Voice), #4 (Claim), and #6 (Repel) lack verified runtime hooks and remain pending. Internal audited operator helpers are not exposed in UI; do not invent commands.
- **UserServerMilestones Archive**:
  - Preserved but NOT activated. Relies on obsolete APIs (server 1.13, server-ui 1.3), contains bed/sleep false positive bugs, voice prefix collisions, and ineffective `afterChat` cancellation.

## Protection Layer Caveats
- Script API event cancellation blocks unauthorized breaking, placing, and container interaction.
- Physical hazards (TNT, creepers, minecart hoppers, pistons) require spatial buffer zones in the LandClaim perimeter, as Script API cannot intercept all external environmental physics.
