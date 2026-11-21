# Teller label and card readiness correction

Deployed economy1.1.1to the current1.26.60.6Creative server after a clean-exit0/verified paired backup. World records, commissioned bank and maintenance state preserved.

The held/tapped teller menu now reads **Bank Teller**. Its card button reads **Activate / Replace Bank Card**. A blocked card request during maintenance explicitly says maintenance is enabled and points to `/economy:admin → Maintenance Mode`; otherwise it names teller proximity/commissioning/storage/protection readiness. The readiness rules are unchanged; no operator bypass was introduced. All five registered teller stations use the same service logic and bank-wide readiness.

Live investigation confirmed the bank at center16,4,18was commissioned and healthy, but maintenance=true. That is the observed reason for the user's card refusal, not a missing activation flag on individual NPCs. Disable maintenance through the existing operator menu when ready; this patch does not silently change it.

Activation is free and persisted, pairs an unbound starter card to the server account, or delivers a protected owner-bound replacement if missing and inventory capacity allows. It does not assign a stall/storage column. The system already issued a starter card on join; the teller action activates/pairs it. Inventory/offhand possession is sufficient for services; it need not stay in the selected slot.

Recover Items lists the account's PENDING quarantined economy recovery records and allows confirmed collection of actually retained physical escrow goods when capacity and readiness permit. It does not recover arbitrary lost/death items or create replacements; BLOCKED/investigation records are not automatic claims. Death items use the grave system separately.

StrictTypeScript/gameplay524PASS; build/validate/package/verifydistPASS. Installed BP/RP hashes verified, startuphealthy/relayready/zeroERROR. New native campaign runs were not required or consumed for this copy correction. Three large interactive wall displays are separately being planned and were not installed by this patch.
