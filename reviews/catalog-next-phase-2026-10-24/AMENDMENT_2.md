# Amendment 2 — Stage B resource cap only

Status: APPROVED by user: “Approve Stage B at 1,320 seconds (Recommended)”. Approval recorded before dependent experiments.

Keep the approved A–E architecture, acceptance criteria, matrix and ordering.
Increase only Stage B's cumulative experiment cap from1,200 to1,320 seconds.
Keep A1200/C900/D1200/E1200 and correctness900 unchanged. No reset, transfer,
discarded failure, live service activation, GPU execution or database migration.

Stage C passed:48exact publication events; cumulative median60.023→17.615s
(70.65%less); full12native records sparse−1.44%,dense+2.983% (narrow3%gate).
Integrated source passes192primary regressions. Stage B remains incomplete.

The first complete remaining-B preflight projected833.448s against849.506s left,
including90s setup estimate, both12-world campaigns,9personal/6catalog overlap
controls and20s reserve. Validated24-world setup actually took107.068s and passed.
Stage B cumulative spend is457.562654s, leaving742.437346s under the current cap.
Refreshed full-matrix projection is743.448381s, exceeding that by1.011035s.
The preflight therefore stopped before starting either campaign or coexistence.
Estimates are conservative budget projections, not measured future performance.

Amendment1 explicitly requires: “Project the complete remaining B workload after C
before any mandatory matrix; if it still cannot fit, stop and present actual
options.” A cap change preserves every required comparison and adds119s headroom
above the current estimate after its existing20s reserve. The alternative is to
retain the cap and pause/review a reduced matrix; no required arm will be silently
omitted or shortened. No new implementation architecture is proposed here.

On approval, change both the persistent B ledger cap and experiment.LIMITS to1320,
record this approval, rerun preflight, then run the two campaigns and coexistence.
Keep actual cumulative457.562654s spend and all failures. Proceed to D/E only after
B is resolved. Current prepared root B-C-starting24 is a disposable private clone;
do not overwrite it, repin historical roots or reconstruct it unnecessarily.
