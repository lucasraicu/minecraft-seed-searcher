"""Compare additive CPU candidates on existing immutable world data, without extraction."""
import copy
import json
import statistics
import time
from pathlib import Path

from seed_search.catalog.store import AutomationStore
from seed_search.catalog.realm_evaluation import RealmScene, load_calibration
from seed_search.catalog.realm_evaluation_fast import FastRealmScene
from seed_search.catalog.summaries_fast import summarize_v3
from seed_search.catalog.summaries_v3_spatial import summarize_v3_spatial


OUT = Path(__file__).resolve().parent
CATALOG = Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/'
               'treasure-activation-approved-20261022/catalog')


def main():
    started = time.monotonic()
    store = AutomationStore(CATALOG)
    manifest = store.snapshot()
    report = {'scope': 'Two saved worlds; active registry and extension; two alternating '
                       'summary pairs; ten fixed center/size evaluations per world. '
                       'No new extraction, publication, or production dispatch change. '
                       'Component timings, not end-to-end or population throughput.',
              'snapshot_worlds': len(manifest['worlds']), 'worlds': []}
    calibration = load_calibration()
    for index in (0, len(manifest['worlds']) - 1):
        entry = manifest['worlds'][index]
        bundle = store._bundle(store.artifacts.get_json(entry['artifact']), entry)
        obs = bundle['observation']
        extension = (store.artifacts.get_json(bundle['extension_artifact'])
                     if bundle.get('extension_artifact') else None)
        record = dict(world_id=entry['world_id'], seed=obs['identity']['seed'],
                      biome_points={k: len(v) for k, v in obs['biomes'].items()},
                      summary_trials=[], realm_trials=[])
        expected = None
        for order in (('original', 'candidate'), ('candidate', 'original')):
            for label in order:
                if time.monotonic() - started > 120:
                    raise TimeoutError('120s bounded offline observation probe')
                function = summarize_v3 if label == 'original' else summarize_v3_spatial
                t0 = time.perf_counter()
                try:
                    value = function(obs, extension=extension, registry=bundle['registry'])
                except Exception as exc:
                    record['summary_failure'] = dict(implementation=label,
                        exception=type(exc).__name__, message=str(exc),
                        extension_dimensions=list(extension['biomes']) if extension else None)
                    break
                elapsed = time.perf_counter() - t0
                if expected is None:
                    expected = value
                assert value == expected, f'Summary parity failed for {entry["world_id"]}'
                record['summary_trials'].append(dict(implementation=label, seconds=elapsed))
            if record.get('summary_failure'):
                break
        record['summary_rows'] = len(expected)
        fixed_centers = [(0, 0), (-512, 512), (512, -512), (1024, 1024), (-1024, -1024)]
        expected = None
        for label, cls in (('original', RealmScene), ('candidate', FastRealmScene)):
            t0 = time.perf_counter()
            scene = cls(obs, calibration)
            value = [scene.evaluate(center, side, time.monotonic() + 30)
                     for side in (4096, 8192) for center in fixed_centers]
            elapsed = time.perf_counter() - t0
            if expected is None:
                expected = copy.deepcopy(value)
            assert value == expected, f'Realm fixed-center parity failed for {entry["world_id"]}'
            record['realm_trials'].append(dict(implementation=label, seconds=elapsed))
        record['summary_medians'] = {
            label: statistics.median(x['seconds'] for x in record['summary_trials']
                                     if x['implementation'] == label)
            for label in ('original', 'candidate')
            if any(x['implementation'] == label for x in record['summary_trials'])}
        if not record.get('summary_failure'):
            record['summary_speedup'] = (record['summary_medians']['original'] /
                                          record['summary_medians']['candidate'])
        report['worlds'].append(record)
        (OUT / 'SAVED_OBSERVATIONS.json').write_text(json.dumps(report, indent=2)+'\n')
        print(json.dumps(record), flush=True)
    report['elapsed_seconds'] = time.monotonic() - started
    report['summary_acceptance'] = ('FAIL: candidate raised on saved production data'
        if any(w.get('summary_failure') for w in report['worlds']) else 'PASS')
    report['realm_acceptance'] = 'PASS for twenty compared fixed centers; not full search parity'
    (OUT / 'SAVED_OBSERVATIONS.json').write_text(json.dumps(report, indent=2)+'\n')


if __name__ == '__main__':
    main()
