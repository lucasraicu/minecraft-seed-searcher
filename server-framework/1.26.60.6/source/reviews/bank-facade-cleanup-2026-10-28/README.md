# Bank facade and readiness correction — 2026-10-28

BP/RP1.2.2 installed on the existing26.60.6 Creative server after verified clean-exit0 backup. Current bank and all future bank templates now remove7exterior itemframes,2ATMsigns,2buttons,2torches,2pressureplates;4full dropper blocks become quartz. Nineteen exact cells are changed. Template SHA2565485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84,227074bytes. No full-bank replacement. Empty-ATM and exact-preimage preflight, closed-bank restriction and rollback retain financial records.

Live migration PASS;19exterior cells and112existing screen cells individually readback PASS;5authorized tellers retained; temporary preload removed. Startup healthy/invariant zero discrepancy/relay ready. Raw maintenance remains false as chosen by user. The bank is registered but NOT commissioned, with no storage registry or protection acknowledgement. Fixed platform.status to distinguish registration from commission and changed card/setup copy accordingly. No readiness bypass and no automatic storage creation.

Screen correction explicitly sets white opaque text and nearby viewers. Real iPad rendering/tap acceptance remains pending. Existing native screen API proof is historical, not proof of this client's pixels. No new native experiment was run.

Checks: strict TypeScript,526gameplay,150bank,104Pythonpackaging,build,validate,package,verifydist PASS. Frozen archive3868files unchanged. The negative fixture test intentionally prints a canonical-hash failure while the104test suite passes. Installed receipt and exact build inputs retained beside this report. Older migration packages/selected and prior receipts are historical.

Remaining: client visual check; complete bank storage/protection/commission using existing manual setup, or approve a separately reviewed automatic setup feature. Neither maintenance toggle nor cosmetic cleanup commissions a bank.
