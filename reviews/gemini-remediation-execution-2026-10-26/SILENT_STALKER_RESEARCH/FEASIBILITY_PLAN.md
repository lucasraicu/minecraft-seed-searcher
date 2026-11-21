# Silent Stalker: bounded feasibility plan

2026-10-27. Read-only research complete; no player definition or feature shipped. Direct Codex self-review. Preserve requested selective footstep/movement-vibration suppression within100blocks of a licensed target. Do not substitute forced sneaking, invisibility, global muting or reduced movement speed.

## Evidence and uncertainty

- The nine locked original addon archives, including nested packs, contain no entities/player.json override (archived inventory). This does not prove no future or world-local pack conflicts.
- The pinned image contains bedrock_server under /opt/bds; its entrypoint copies to /srv/bds on start. A read-only export of an unstarted container found no player.json. No server was launched or native allowance consumed by this inspection. Temporary container removed.
- Mojang sample tagv1.26.50.4 resolves to46ba6ea985fb5a92d79a9419198f10dda14c199d. Downloaded exact player definition, SHA91d833706b33477293053921af7604c29c687b33e7064130342b37e3b6614434. It is close to but NOT an exact version assertion for BDS1.26.52.3. It is preserved unchanged in this research directory, never packaged.
- Local pinned ScriptAPI has no direct footstep-event cancellation or writable vibration component. Official JSON components describe movement sound distance offset and game_event_movement_tracking with independent emit_move/emit_swim/emit_flap controls. vibration_damper suppresses emitted vibrations broadly, so do not blindly use it for movement-only behavior. sound_volume also affects more than footsteps; do not mute all player sounds to satisfy a narrower requirement.
- Player sounds may be client-predicted. A server property/component readback alone cannot prove what the target hears. Sculk and audio require independent tests.

## Proposed prototype (requires concrete approval before implementation)

1. Put generated TEST-only player override and exact source manifest under the research directory and disposable staging, outside economy_bp/economy_rp/vendor shipped paths. Preserve every vanilla group/component/event. Merge only namespaced on/off groups/events for movement vibration emission and movement sound distance offset. Reject unknown existing overrides/conflicting identifiers. Avoid a broad vibration_damper/sound_volume change.
2. Verify off transition removes ONLY the experiment group; normal movement/sounds/vibrations, gear, health, effects, raid/parrot/experience behavior stay unchanged. No use of player JSON fatal sensors; that earlier approach falsely classified golden-heart survivors.
3. Real server license eligibility uses authenticated account, live target, same dimension and<=100block distance; arena/admitted/expired/revoked/offline target disables the ability. Multiple targets compose by OR with one bounded per-player desired state, not repeated event writes every tick. Qualification remainsfalse by default. Persist no copy of player inventory or independent currency.
4. Tests first: immutable sample merge, byte-preserved untouched semantic fields, exact on/off names, exclusion of broad muting/damping, conflicting override refusal, boundary99.9/100/100.1, license/arena/dimension/revocation, multiple-target composition and session replacement.
5. Only after a separate bounded native count/scope grant: establish normal movement=sculk activation, enable group on one simulated actor and compare movement event/vibration suppression with another unmodified actor; remove group and verify return. Compare components/logs rather than generic script success. Actual phone/iPad two-client audio/movement proof mandatory before claiming footstep suppression. If the offset only reduces frequency and cannot eliminate footsteps, report failure rather than labeling it silent.
6. Production integration/package override would require a second concrete review of successful evidence and vanilla compatibility risk. If native/client proof fails, retain feature unqualified and obtain an explicit replacement/removal decision. Do not ship prototype by default.

## Acceptance and cost

Pass means only licensed hunter movement near target is silent and emits no movement vibrations; unrelated players/nonmovement actions remain normal; all off conditions restore behavior. Prototype source safety tests cannot certify audio. Complexity moderate cross-pack/player-definition risk; native resource approval and physical devices needed. Existing cap5957.79, used5742.72; no available run-count grant. No budget increase or live deployment is authorized by this plan.

Sources:
- https://github.com/Mojang/bedrock-samples/tree/46ba6ea985fb5a92d79a9419198f10dda14c199d
- https://learn.microsoft.com/en-us/minecraft/creator/reference/content/entityreference/examples/entitycomponents/minecraftcomponent_game_event_movement_tracking
- https://learn.microsoft.com/en-us/minecraft/creator/reference/content/entityreference/examples/entitycomponents/minecraftcomponent_movement.sound_distance_offset
- https://learn.microsoft.com/en-us/minecraft/creator/reference/content/entityreference/examples/entitycomponents/minecraftcomponent_sound_volume
- https://learn.microsoft.com/en-us/minecraft/creator/reference/content/entityreference/examples/entitycomponents/minecraftcomponent_vibration_damper
