# VCMC dedicated-server correction

User approval: “Ok go ahead and correct it.” This authorizes replacing the previously staged World variant with the official Server variant on the disposable Docker server. Preserve original archives, world database, allowlist and role assignments.

Plan: pin official v2.2.4 Server ZIP by GitHub digest; stage Server BP and matching RP; carry over verified-account milestone hook after name/code/expiry/status validation; grant server-net only in the Server UUID-specific config directory; gracefully stop, back up changed targets and world, install, restart same container/endpoint; check startup, real relay access and unchanged economy health. Client voice remains pending actual devices.

High review45bfbe065717 SUCCESS/exit0/denied[]; model gemini-3.8-flash-high/effort high. Source excerpts for verification were incomplete; corrected exact method provided to implementation proposal644f12a52ede. Critic calling for a UUID-specific permission inside config/default is internally inconsistent: use config/<Server UUID>/permissions.json; do not broaden defaults. server2.4.0 must be retargeted to2.11.0-beta for existing system.sendScriptEvent hook, proved by current pinned SDK/runtime; UI2.0 and netbeta remain publisher versions.

No architecture expansion, production deployment, account switching or permission bypass. Correction is within explicit approved compatibility fixes. Tests bounded120s. Manual server hosting separate from automated BDS qualification ledger.
