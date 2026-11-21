# Native fatal-damage filter qualification

Prepared 2026-10-27, direct Codex. No production player definition changes.

Hypothesis: the engine's documented `has_damage: fatal` filter may distinguish a
truly lethal hit from raw red-health damage that absorption would survive. The
script pre-hurt red-health observation cannot reliably make that distinction.

Use disposable custom entities with20health. Compare two documented damage-sensor
filter locations (`on_damage.filters` and trigger `filters`) across5damage,
25damage,8shield+25damage and8shield+100damage. A ninth entity without a sensor
must survive8shield+25damage at3health. Fresh entities avoid damage cooldowns.
Record native damage acceptance, event-set KO property, final health and deaths.

A candidate must preserve normal nonlethal damage, intercept genuine lethals
without death, and leave the absorption-surviving25damage case at3health with no
KO. An observations PASS only means the matrix completed; it does **not** qualify
the candidate, players, armor/gear, match outcomes or arena admission.

Risks: fatal may be evaluated before absorption; filter placement may change
damage even when no event fires; entity behavior may differ from players. The
controls reject those outcomes. No vanilla/player JSON override, no custom damage
simulation, no effect restrictions and no live-world mutations are authorized by
this probe. A successful custom-entity result needs separate player/pack-conflict
qualification before implementation or release.

One run only,20second timeout, existing4CPU/4GB pinned image/watchdog/lock and
140second cleanup reserve. Current usage5095.82/cap5257.79 leaves161.97seconds;
20+140fits. Uses the existing approved arena-damage qualification scope, not a
compass grant or a cap increase. Do not automatically repeat a failure/timeout.

Primary references:
- https://learn.microsoft.com/en-us/minecraft/creator/reference/content/entityreference/examples/filters/has_damage
- https://learn.microsoft.com/en-us/minecraft/creator/reference/content/entityreference/examples/entitycomponents/minecraftcomponent_damage_sensor
