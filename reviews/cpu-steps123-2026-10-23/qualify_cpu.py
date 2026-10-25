"""Saved-data qualification, actual complete center search, no new extraction."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import time

BASE = Path('/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023')
sys.path.insert(0, str(BASE/'candidate/src'))
from seed_search.catalog.store import AutomationStore
from seed_search.catalog.summaries import summarize_v3 as original
from seed_search.catalog.summaries_v3_spatial import summarize_v3_spatial as candidate
from seed_search.catalog import realm_evaluation, realm_evaluation_fast
from seed_search.catalog.accelerators import pin, validate_pin
from seed_search.catalog.registry import digest


def main():
    store = AutomationStore(BASE/'catalog-copy')
    cohort = json.loads((BASE/'cohort.json').read_text())
    rows = []
    calibration = realm_evaluation.load_calibration()
    for case in cohort['cases']:
        entry = case['entry']
        bundle = store._bundle(store.artifacts.get_json(entry['artifact']), entry)
        obs = bundle['observation']
        extension = store.artifacts.get_json(bundle['extension_artifact']) if bundle['extension_artifact'] else None
        t0 = time.perf_counter()
        expected = original(obs, extension=extension, registry=bundle['registry'])
        original_seconds = time.perf_counter()-t0
        t0 = time.perf_counter()
        actual = candidate(obs, extension=extension, registry=bundle['registry'])
        candidate_seconds = time.perf_counter()-t0
        assert actual == expected, ('summaries', case['seed'])
        # Fixed complete 81-center allowance for each side, far from time expiry;
        # outer experiment monitor bounds this command independently.
        a = realm_evaluation.evaluate_large_realms(obs, calibration, max_centers=81, seconds=30)
        b = realm_evaluation_fast.evaluate_large_realms_fast(obs, calibration, max_centers=81, seconds=30)
        a.pop('wall_seconds'); b.pop('wall_seconds')
        assert a == b, ('complete center-search parity', case['seed'])
        assert all(v['candidates_evaluated'] == 81 for v in a['sizes'].values())
        rows.append(dict(seed=case['seed'], summary_rows=len(actual), original_seconds=original_seconds,
                         candidate_seconds=candidate_seconds, summary_digest=digest(actual),
                         extension=extension is not None, complete_center_results=a))
        print(case['seed'], len(actual), round(original_seconds, 3), round(candidate_seconds, 3), flush=True)
    value = pin(); validate_pin(value)
    damaged = copy.deepcopy(value); damaged['sources']['catalog/realm_evaluation_fast.py'] = '0'*64
    try: validate_pin(damaged)
    except ValueError: pass
    else: raise AssertionError('Corrupt source pin accepted')
    report = dict(status='PASS', saved_worlds=len(rows), rows=rows, accelerator_pin=value,
                  scope='All V3 rows plus complete bounded center search; original semantic oracle; wall_seconds only excluded from center-search output')
    (BASE/'CPU_QUALIFICATION.json').write_text(json.dumps(report, indent=2)+'\n')


if __name__ == '__main__': main()
