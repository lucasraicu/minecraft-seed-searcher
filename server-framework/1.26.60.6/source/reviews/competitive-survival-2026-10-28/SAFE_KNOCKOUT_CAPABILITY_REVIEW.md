# Safe casual knockout capability — pinned1.26.60.6

Status: **requested vanilla-health safe knockouts are not proven and must stay closed**. Ranked keeps its actual-death/recovery contract. No player override or alternative combat mechanic has been installed in product or live packs.

The requirement is stronger than preventing most deaths: native armor, absorption, Totems, consumed items and wear must retain their behavior, while the finishing hit is intercepted without death, death screen, grave or drops. A gold-heart survivor must not be eliminated. Safe withdrawal/restoration can be implemented independently; it does not solve lethal-hit classification.

## Exhausted supported routes

| Route | Actual evidence | Why it cannot qualify |
| --- | --- | --- |
| Predict death from pre-hurt red health/raw damage | `RESULT_capabilities_3.json`:25damage, native AbsorptionII, callback health−5, eventual3HP and no death | Callback is not final native lethality. This false positive is explicitly forbidden by PLAN phase5. |
| Heal from after-hurt or a later tick | Older `../colosseum-fix-implementation-2026-10-26/NATIVE_DAMAGE_ORDER_AFTER_HURT_UNSAFE_20261027.json` | Death can already have occurred; resurrection is outside the selected contract. |
| Native fatal-damage sensor | Older `../colosseum-fix-implementation-2026-10-26/NATIVE_FATAL_SENSOR_REVIEW.md` and its recorded native receipts | It also treats the absorption survivor as fatal. |
| Track absorption from effect callbacks | Older `../colosseum-fix-implementation-2026-10-26/NATIVE_ABSORPTION_SILENT_REFRESH_AND_BATCHED_EVENTS_20261027.json`; new capability observations | Silent native refreshes and batched/missing provenance defeat exact remaining-shield inference. An effect duration/amplifier is not a remaining golden-heart count. |
| Read remaining shield directly | `RESULT_solutions_4.json` | Tested absorption/absorption-health/attribute component candidates are absent. Installed SDK exposes no remaining-absorption field. |
| Native minimum-health component | `RESULT_knockout_5.json` | Custom entity stays at1HP, but actual simulated players still emit death on lethal hits; removing the group also fails to restore the original minimum. Totem behavior remains native. |
| Add temporary native health buffer from the fatal sensor | `RESULT_knockout_buffer_8.json` | Actual20damage emitted death with0HP before the buffer appeared. Afterward max health became200 while the player remained dead. The25damage absorption survivor remained3HP but still triggered the buffer and gained200max health. Thus both timing and lethality classification fail. |

Attempt8 stopped during its armor case because reading a native dead entity's equipment durability threw. Its completed lethal and absorption cases already contradict the candidate's two essential requirements; do not call this a complete armor/Totem campaign or spend another run repeating a disproven mechanism. The exact probe and player definition hashes plus staged copies remain in its result/scratch directory. The result is FAIL, with no qualification checks claimed.

Official documentation corroborates the event timing limitation: [entity properties/event application](https://learn.microsoft.com/en-us/minecraft/creator/documents/introductiontoentityproperties?view=minecraft-bedrock-stable) describes queued component/property changes and restricted property expressions. [Damage sensor choices](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/entityreference/examples/entitycomponents/minecraftcomponent_damage_sensor?view=minecraft-bedrock-stable) can suppress damage or retain some attack side effects; they do not expose the absorbed remainder or a synchronous post-absorption cancellation point. Using those choices to build a separate hit/points game would be a change of rules, not proof of vanilla-health safe knockouts.

Writable pre-hurt damage can cap or cancel an attack. A cap changes surviving-hit damage and still cannot establish whether a currently low-health player has enough unobservable absorption to survive the remainder. Replacing equipment/effects, holding artificial extra maximum health, estimating mitigation in a parallel combat engine, or killing/respawning the player violates the selected behavior. None is being smuggled into qualification.

## Concrete amendment choices for the user

1. **Safe sparring by confirmed hits.** Casual1v1/2v2/FFA use engine-invulnerable participants and an explicit displayed sparring score; elimination uses that score rather than native lethality. Keep the selected roster, one arena, countdown, capacity, timeout, safe withdrawal and return recovery. Health/food snapshots restore on exit, consumed items remain consumed. Any promises about equipment wear require their own native proof; do not claim vanilla combat equivalence. Spectator potion effects would need disclosed scoring rules because their supplier is unknown. This requires approval before implementation and updated acceptance criteria.
2. **Keep casual/FFA closed on this engine.** Complete ranked and the other systems; expose casual/practice as unavailable with the precise engine limitation. This changes the requested release scope and cannot count as completion without the user's explicit amendment.

The user subsequently approved native actual-death combat for casual/FFA: “Yes, apply actual deaths to casual and FFA.” See PLAN decision34 and PROPOSED_ACTUAL_DEATH_AMENDMENT.md. The discarded no-death requirement is no longer a release gate; retain this review as the evidence behind that approved amendment. The full-plan implementation remains active.

Resources after attempt8:8/14runs,123.02/630additional charged seconds; shared6299.07/7000seconds,140seconds cleanup reserve. Six run slots remain. No live server/world changes were made.
