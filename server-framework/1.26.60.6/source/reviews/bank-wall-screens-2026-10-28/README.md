# Large live bank wall screens — October28,2026

Economy **1.2.0** and the matching Land Claim fixture capacity are deployed to the current1.26.60.6Creative server. The placed bank at origin0,4,0received a guarded, maintenance-only update. Future Bank Placement Preview uses the same current template.

| Wall | Display | Panel size |
|---|---|---|
| Left entrance wall | Market Directory: active listing count and first4listing/item/price summaries |10×5blocks|
| Right entrance wall | Wealth Rankings: up to5authoritative ranked accounts |10×5blocks|
| Former ATM/Tickets wall | Special Requests: open count and newest request item/quantity/reward |6×2blocks|

The smaller Requests display fits beneath preserved lights and quartz trim. Doorways, teller counter/windows, stall labels/access, aligned customer chairs, five teller stations and storage were preserved. The source-backings and each front cell were surveyed; no full-bank replacement was used. The new112paneltiles have dark surfaces with gold edging only along the outer frame, avoiding repeated boxed labels. Two old entrance1-blockpanels were removed.

Three wall-fixed TextPrimitives supply live server-derived text and empty states, with depth-testing and front-face visibility. Updates are bounded to a40tickrefresh, coalesced on unchanged text and only active while a player is nearby. Owned shapes are removed/recreated without touching other packs' primitives. A display failure cannot mutate money. Each exact registered tile routes to the existing service menu; unregistered copies remain unauthorized. Normal game reach and existing card/readiness/session/protection requirements still apply. Full lists/search/actions remain in the existing menus.

Native check: one approved<=35secondrunPASS,11.79seconds charged, sharedused6176.05/cap6857.79. It installed/migrated112cells, accepted them through the actualLandClaimbridge, retained5tellers, verified all112exactruntimeinteractionfixtures, created3actualwall-fixeddepth-testedtextprimitives and removed/reconciledthem. No second run was needed or used. Text faces/scale APIs were accepted; actualiPadpixelreadability is not inferred from that. The source/image/asset receipt and logs are retained.

Offline checks: strictTS/gameplay525,bank148,compatibility242,Pythonpackaging104,Nodepackaging21PASS; build/validate/package/verifydistPASS. Source-bound32-pearlauctionqualification stillPASS and unchanged. A clean-exit0pairedbackup at `backup-before-wall-screens-1.2.0` was independentlyverified; records/storage/balances preserved. InstalledBP/RP/LandClaimhashes verified, startuphealthy/relayready/noERROR. Liveworldreadback confirmed112newtiles,2obsoletepanelsremoved,5tellerfloors;temporarypreloadremoved. The first migration attempt safelyrefused whilechunksloaded; readonlyair/quartzchecks andsubsequentloadedretryPASS.

**Client visual acceptance pending:** reconnect for the resource pack, inspect all3screens and tap them. Confirm text is visible/right-facing/readable and menus are correct. The nativecheck does not certify realclientpixels. Bank maintenance remains enabled from the user's previous state; financial/cardservices staypaused until an operator disablesmaintenance through/economy:admin.

Related completed teller correction: heldmenu nowBankTeller,cardoptionActivate/ReplaceBankCard,maintenance-specificreadinessmessage. See `../teller-readiness-2026-10-28/README.md`.
