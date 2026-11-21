# Runtime candidate independent-review corrections

InitialApatch c5e3e35602b3 integrated after driftreview;56combat testsPASS independently. Fix these bounded gaps in the same source/test/report only, do not redo the whole module:

1. STAGING→ACTIVE currently only checks snapshot presence. Revalidate current read/write custody qualification and snapshot validity before any ACTIVE statechange; no partialtransition onfail.
2. Recovery import currently mutates collections incrementally, accepts missing arrays, casts nestedstreakReset, accepts duplicatevictim/settlement identities and arbitrary bountyAwarded amount. Validate requiredexactknownnonmonetaryschema atomically, safeintegers/bounds, deepclone/freeze; no monetaryamount fields inmarkerstore. Reject malformednested/duplicate/unsupported keys and preservethepriorstatecompletely on anybadrecord. Export mustnotexposemutablenestedreferences. Repeated taggeddisconnect cannot overwrite unacked consequence; preserve originalsettlementID.
3. Reconnect removesplazamarkerBEFOREqueuedteleport/health succeed. Keep pending until explicit stable restorationID acknowledgment afterverifiedeffects. Add versionedtypedrestorationrecord/ID ifneeded; returnpending/scheduled honestly instead ofcompletedbeforeack. ConsumerB integrates finalAPI onlyafterreview, no session-stale ack.
4. Deferredqueue currently drainsall beforefirstthrow, losing failed/unprocessedcriticalactions. Retain/retry/fence failed and remaining work; surface failure, no acknowledgment. Avoid duplicatehealthnativewrites (one writable owner).
5. Currenttickhistory pruning drops OTHER matches' same-tick history. Preserve boundedper-matchcurrenttick, cleanold/settled records. `resolutionTick` explicitinvalid mustfailclosed, require safenonnegativeinteger. No wallclock50ms.
6. Tests: qualificationchangesbetweenstaging/active, invalidsecondrecordatomicimport/deepmutation/duplicateIDs/repeateddisconnect, stableplazaack/wrongID, deferredportfailurequeue, twoconcurrentmatch mutualKOs same tick, invalidtick. Nativefinancialqualification remainsfalse untilactualproof.

Fulltaskscopedcommands/read/edit grants supplied. No rawshell/network/host/live/git/delegation/hook, no financialcode. Finalreport exactpublicAPI/schema forB. Acceptance runtime/typecheck viaexistingwrappers; preserve no synchronouspreHurt mutation and2v2survivorwin fixes.
