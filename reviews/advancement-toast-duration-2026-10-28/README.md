# Advancement toast duration — 2026-10-28

User requested longer top-right advancement/achievement popups during the separate read-only server audit. This narrow source/package edit is authorized by that later request; no audit fixes implemented and no server or world modified.

Added `server-addons/compatibility/vendor/advancements/scripts/ui/toast.js`, sourced from SHA256-locked original BedrockAdvancements-2.0.6.mcaddon. Only runtime change: DURATION_TICKS 100 -> 200 (5 -> 10 seconds at 20 ticks/s); existing animations, per-player queue, sounds, hide behavior and other-HUD coordination retained.

Built only advancements with the existing compatibility builder into `package/`. Archive SHA256: 20ac895265dce513669fd95e039abdc51e6f810582e2906de4aab3745e200ea7. Embedded toast matches source; all resource pack entries preserved. Other archive differences are existing advancement book/main/profile overlays. Original archive unchanged.

Verification: in-memory mock clock, two queued notifications: starts at ticks 0/210, slide-outs at 200/410, final hide at 425. No native runtime, rendering or real-client duration proof claimed. No permanent new test required for this constant change.

NOT deployed. Include this script in the next authorized compatibility rebuild/deployment; do not reset advancement progress. Existing whole-overlay receipts now predate this new overlay. Native/dev campaign and bank work untouched.

Separate pricing recommendation only: 100 coins per Netherite Upgrade Smithing Template, equivalent to 10 diamonds. No teller sale implementation or price configuration changed.
