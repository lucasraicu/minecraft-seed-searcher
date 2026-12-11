"""C1 helper: structure-qualified windows with the Lush/Dripstone requirement removed (26.70 build).

Same dynamic2048 policy and range as the C0 20M rehearsal, except required_families omits
lush_caves and dripstone_caves. Writes windows.json for cave_gate.py --windows.
"""
import json, sqlite3, sys, time
from pathlib import Path
from seed_search.realm.config import dynamic_v3_blueprint_config
from seed_search.realm.native_batch import run_native_scan
out = Path(sys.argv[1]); count = int(sys.argv[2])
cfg = dynamic_v3_blueprint_config()
cfg['biomes']['required_families'] = [f for f in cfg['biomes']['required_families'] if f not in ('lush_caves', 'dripstone_caves')]
from seed_search.realm.capabilities import report
(out / 'run').mkdir(parents=True, exist_ok=True)
(out / 'run/compatibility.json').write_text(json.dumps(report(cfg), indent=2) + '\n')
t0 = time.perf_counter()
r = run_native_scan(cfg, out / 'run', count, native_build='runs/bedrock-26.70/native-openmp', native_threads=34,
                    native_batch_size=16384, retention='survivors', allow_prediction_scale=True, top_k=0)
db = sqlite3.connect(f"file:{out / 'run/realm.sqlite'}?immutable=1", uri=True)
windows = [dict(seed=int(s), center=json.loads(res)['evaluation_center'], kind='structure-qualified (caves relaxed)')
           for s, res in db.execute('SELECT seed,result FROM candidates ORDER BY id')]
(out / 'windows.json').write_text(json.dumps(windows))
print('windows', len(windows), 'wall', round(time.perf_counter() - t0, 1), 'completed', r.get('completed_seeds'))
