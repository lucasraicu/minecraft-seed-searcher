"""Verify new prefixes and publish only prefix development inputs for the frozen selectors."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audit_bands as audit
import pilot as p
import pools
from seed_search.clustering import rank_learning_model as model, runs
from seed_search.clustering.release import require, sha


def analyze(base, build, upper):
    _, econ, fit = pools.eligible(base, build)
    roster, outcome, evidence = audit.reconcile(base, 'prefix', upper)
    require(roster['frozen_fit'] == fit['digest'] and roster['economics'] == econ['digest'] and
            roster['analysis'] == sha(Path(__file__).with_name('audit_extension.py')), 'Frozen inputs changed')
    frozen = model.FrozenPoissonChallenger(**fit['model'])
    rows = []
    for u, scores in zip(roster['units'], outcome['scores'], strict=True):
        label = u['labels'][0]
        if label['stratum'] != 'control':
            rows.append(dict(detailed_key=label['detailed_key'], n_uppers=65536,
                             hits_500=sum(s >= 500 for s in scores), hits_550=sum(s >= 550 for s in scores)))
    require(len(rows)==3072, 'Incorrect ranked cohort')
    return p.seal(base/'prefix/decision.json', dict(roster=roster['digest'], evidence=evidence,
        ledger=audit.leaderboard(base,['bands','prefix']), calibration=model.calibration_550(frozen,rows)))


if __name__ == '__main__':
    base = Path(sys.argv[1])
    build, _, upper = p.preflight(base)
    with runs.writer_lock(runs.RUNS_ROOT):
        print(analyze(base, build, upper)['digest'])
