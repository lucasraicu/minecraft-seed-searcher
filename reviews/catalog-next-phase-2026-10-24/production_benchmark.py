"""Real configured production pipeline on known worlds in private roots only."""
import argparse
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from contextlib import nullcontext

BASE = Path('/Users/lucasraicu/Downloads/minecraft-catalog-next-20261024')
HERE = Path(__file__).resolve().parent
REAL_ROOT = Path('/Users/lucasraicu/Downloads/minecraft-seed-searcher')
SOURCE = Path(os.environ.get('CPU_SOURCE', str(BASE/'reference')))
# The fixed runtime's sitecustomize intentionally prepends the primary checkout.
# Override that locator explicitly for this isolated benchmark and its children.
sys.path.insert(0, str(SOURCE/'src'))
LIVE = Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/'
            'treasure-activation-approved-20261022/catalog')


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, allow_nan=False)+'\n')


def prepare():
    from seed_search.catalog.store import AutomationStore
    store = AutomationStore(LIVE)
    manifest = store.snapshot()
    prior = Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/'
                 'pre-gpu-readiness-approved-20261022/catalog-copy')
    assert AutomationStore(prior)._binding()['snapshot_id'] == store._binding()['snapshot_id']
    target = BASE / 'catalog-copy'
    if target.exists():
        raise FileExistsError(target)
    shutil.copytree(prior, target)
    copied = AutomationStore(target)
    assert copied.snapshot() == manifest
    cases = []
    for index in (0, 31, 63, 95, 127, 159, 191, 221):
        entry = manifest['worlds'][index]
        bundle = copied._bundle(copied.artifacts.get_json(entry['artifact']), entry)
        observation = bundle['observation']
        cases.append(dict(index=index, seed=observation['identity']['seed'],
            world_id=entry['world_id'], entry=entry,
            structure_points=sum(len(v) for v in observation['structures'].values()),
            anchors=observation['anchors'], has_extension=bundle['extension_artifact'] is not None))
    chosen = [min(cases, key=lambda x: x['structure_points']),
              max(cases, key=lambda x: x['structure_points'])]
    assert chosen[0]['world_id'] != chosen[1]['world_id']
    save(BASE/'cohort.json', dict(snapshot_id=store._binding()['snapshot_id'],
        cases=cases, timed=chosen))
    print(json.dumps({'prepared': str(target), 'timed_seeds': [x['seed'] for x in chosen],
                      'structure_points': [x['structure_points'] for x in chosen]}), flush=True)


def trace_module():
    sys.path.insert(0, str(HERE))
    import production_trace
    return production_trace


def child(mode, path):
    from seed_search.catalog import harvest_native
    import seed_search.catalog.extract as extraction
    import seed_search.catalog.realm_evaluation as realm
    import seed_search.catalog.realm_evaluation_fast as fast_realm
    import seed_search.catalog.realm_observations as inventory
    from seed_search.catalog.spawn_estimator import SpawnEstimator
    from seed_search.realm.native_batch import Prototype
    from seed_search.catalog.refinement_queue import RefinementQueue
    import seed_search.catalog.refinement_worker as refinement
    module = trace_module() if mode != 'none' else None
    trace_path = Path(path)
    expected = json.loads(gzip.decompress(trace_path.read_bytes())) if mode == 'replay' else None
    trace = module.Trace(mode, expected=expected) if module else None
    timers = {}
    restores = []
    acknowledgements=[];checkpoint_bytes=[];journal_objects={};journal_pointers=[]
    if os.environ.get('CATALOG_CHECKPOINT') and os.environ.get('CATALOG_ARCHIVE','1')!='0':
        from seed_search.catalog import checkpoint_store
        original_commit=checkpoint_store.Writer.commit
        def commit(self,*a,**kw):
            result=original_commit(self,*a,**kw)
            journal_pointers.append(result)
            for file in self.objects.glob('*.json'):
                if file.stem not in journal_objects:journal_objects[file.stem]=file.read_bytes()
            return result
        restores.append((checkpoint_store.Writer,'commit',original_commit));checkpoint_store.Writer.commit=commit
    original_checkpoint_write=harvest_native.atomic_bytes
    def checkpoint_write(target,payload):
        result=original_checkpoint_write(target,payload)
        acknowledgements.append(hashlib.sha256(payload).hexdigest());checkpoint_bytes.append(len(payload))
        return result
    restores.append((harvest_native,'atomic_bytes',original_checkpoint_write))
    harvest_native.atomic_bytes=checkpoint_write
    for obj, name, label in (
        (harvest_native, 'save_checkpoint', 'checkpoint'),
        (extraction, 'extract_observation_v2', 'base_extraction'),
        (SpawnEstimator, 'estimate', 'spawn_estimation'),
        (inventory, 'extract_realm_inventory', 'realm_inventory'),
        (Prototype, 'sweep', 'private_native_sweep'),
        (harvest_native, '_realm_layers_v2', 'realm_height_planes'),
        (realm, 'evaluate_large_realms', 'large_realm'),
        (fast_realm, 'evaluate_large_realms_fast', 'large_realm_fast'),
        (harvest_native, '_refine_v2', 'refinement'),
    ):
        original = getattr(obj, name)
        def call(*a, _fn=original, _label=label, **kw):
            t0 = time.perf_counter()
            try: return _fn(*a, **kw)
            finally: timers[_label] = timers.get(_label, 0) + time.perf_counter()-t0
        restores.append((obj, name, original)); setattr(obj, name, call)
    original_submit = RefinementQueue.submit
    def submit(self, *a, **kw):
        if trace: trace.event('tile_submit', [a, kw])
        return original_submit(self, *a, **kw)
    RefinementQueue.submit = submit
    coex = os.environ.get('CATALOG_COEX_PREFIX')
    coex_output = coex
    if coex and os.environ.get('CATALOG_MULTI_COEX'):
        coex_output=coex+'-'+Path(sys.argv[-1]).parent.parent.name
    batches = []
    if coex:
        import seed_search.catalog.refinement_worker_fast as bulk
        original_bulk = bulk.BulkNativeProvider.sample_points
        signaled = [False]
        def synchronized_bulk(self, points):
            if not signaled[0]:
                signaled[0] = True
                Path(coex_output+'-catalog-ready').write_text('ready')
                until=time.perf_counter()+15
                while not Path(coex+'-go').exists():
                    if time.perf_counter()>until:raise TimeoutError('Bounded coexistence barrier')
                    time.sleep(.01)
            start=time.perf_counter()
            try:return original_bulk(self,points)
            finally:batches.append([start,time.perf_counter(),len(points)])
        bulk.BulkNativeProvider.sample_points = synchronized_bulk
    from profile_hooks import profile
    from process_metrics import measure
    io_stats=None
    try:
        with measure(checkpoints=True) if os.environ.get("CATALOG_IO_METRICS") else nullcontext() as io_stats, profile(path) if os.environ.get("SERIAL_PROFILE") else nullcontext(), module.install(trace) if trace else nullcontext():
            result = harvest_native._child(sys.argv[-1])
        body = trace.finish() if trace else None
    finally:
        for obj, name, fn in reversed(restores): setattr(obj, name, fn)
        RefinementQueue.submit = original_submit
        if coex:
            bulk.BulkNativeProvider.sample_points = original_bulk
            save(Path(coex_output+'-native-batches.json'), batches)
    if io_stats is not None:save(Path(sys.argv[-1]).parent/'process-metrics.json',io_stats)
    save(Path(sys.argv[-1]).parent/'benchmark-stages.json', timers)
    save(Path(sys.argv[-1]).parent/'checkpoint-acknowledgements.json',acknowledgements)
    save(Path(sys.argv[-1]).parent/'checkpoint-bytes.json',checkpoint_bytes)
    if journal_pointers:
        import pickle
        Path(sys.argv[-1]).parent.joinpath('checkpoint-archive.pkl').write_bytes(pickle.dumps(dict(pointers=journal_pointers,objects=journal_objects),protocol=4))
    if mode == 'record':
        trace_path.write_bytes(gzip.compress(json.dumps(body, separators=(',', ':'),
            allow_nan=False).encode(), mtime=0))
    print(json.dumps({'native_child_trace': mode, 'trace_path': str(trace_path)}), flush=True)
    return result


def world(args):
    from seed_search.catalog import automation
    from seed_search.catalog.harvest import HarvestQueue, make_descriptor
    from seed_search.catalog.harvest_native import extract_native
    from seed_search.catalog.registry import digest
    from seed_search.catalog.store import AutomationStore
    import seed_search.catalog.biome_extension as extensions
    import seed_search.catalog.summaries_fast as summaries
    import seed_search.catalog.harvest_native as native
    root = BASE / args.label
    if root.exists():
        raise FileExistsError(root)
    config = json.loads((BASE/'source-config.json').read_text())
    registry = json.loads((BASE/'source-registry.json').read_text())
    from seed_search.catalog.harvest_native import realm_runtime_pin
    from seed_search.catalog.retention import automation_policy_revision_v3
    old_pin = config['options']['native_pin']
    config['options']['native_pin'] = realm_runtime_pin(config['options']['native_build'])
    if args.candidate:
        from seed_search.catalog.accelerators import pin
        config['options'].pop('derivation', None)
        config['options']['accelerators'] = pin()
    if int(os.environ.get('CATALOG_THREADS','0')):
        from seed_search.catalog.native_execution import pin as execution_pin
        config['options']['execution']=execution_pin(int(os.environ['CATALOG_THREADS']),**({'checkpoint':os.environ['CATALOG_CHECKPOINT']} if os.environ.get('CATALOG_CHECKPOINT') else {}),**({'publication':os.environ['CATALOG_PUBLICATION']} if os.environ.get('CATALOG_PUBLICATION') else {}))
    config['policy_revision'] = digest([automation_policy_revision_v3(registry=registry),
        config['identity'], config['options'], config['policy_contract'], digest(registry)])
    # A changed record adapter pin gets a NEW PRIVATE configuration; the live
    # historical root is never relabeled. Both timing arms bind this same source.
    save(BASE/('candidate-configuration.json' if args.candidate else 'baseline-configuration.json'), dict(configuration=config,
        live_native_pin=old_pin, source=str(SOURCE), live_root_modified=False))
    # configure() opts new roots into its current default accelerator. Seed the
    # exact existing configuration first so this baseline preserves the live pin.
    from seed_search.catalog.ingestion import atomic_json
    descriptor_ref = AutomationStore(root).artifacts.put_json(registry)
    assert descriptor_ref == config['registry_artifact']
    atomic_json(root/'automation/configuration.json', config)
    automation.configure(root, config['identity'], config['options'], catalog_registry=registry)
    configured = automation.configuration(root)
    assert configured['policy_revision'] == config['policy_revision']
    descriptor = make_descriptor(dict(sequence='manifest', manifest_seeds=[args.seed]),
        0, 1, config['identity'], digest(['cpu-steps123-known-world-replay']), root,
        caps=dict(sample_cap=1, pending_cap=1, world_seconds=120, total_seconds=450,
                  output_bytes=1 << 30, max_attempts=1), pipeline_revision=config['policy_revision'])
    with HarvestQueue(root) as queue:
        queue.register(descriptor)
    timings = {}
    tracepath = BASE / ('trace-'+args.seed+'.json.gz')
    original_popen = subprocess.Popen
    if True:
        def popen(command, *a, **kw):
            if isinstance(command, list) and command[1:3] == ['-m', 'seed_search.catalog.harvest_native']:
                command = [command[0], str(Path(__file__).resolve()), '--native-child',
                           args.trace, str(tracepath), command[-1]]
            return original_popen(command, *a, **kw)
        subprocess.Popen = popen
    def timed(label, fn):
        def call(*a, **kw):
            t0 = time.perf_counter()
            try:
                return fn(*a, **kw)
            finally:
                timings[label] = timings.get(label, 0) + time.perf_counter()-t0
        return call
    summary_function = 'summarize_v3'
    if 'accelerators' in config['options']:
        import seed_search.catalog.summaries_v3_spatial as summaries
        summary_function = 'summarize_v3_spatial'
    elif 'derivation' not in config['options']:
        import seed_search.catalog.summaries as summaries
    old_extension, old_summary = extensions.extract_extension, getattr(summaries, summary_function)
    extensions.extract_extension = timed('extension', old_extension)
    setattr(summaries, summary_function, timed('v3_summaries', old_summary))
    def extract(job, remaining):
        with HarvestQueue(root) as queue:
            return timed('full_native_child', extract_native)(job, min(120, remaining),
                heartbeat=queue.heartbeat, protocol=2, options=config['options'])
    def publish(store, ledger):
        return timed('publication', automation.publish)(store, ledger, configured)
    t0 = time.perf_counter()
    try:
        result = automation.run(root, extract=extract, publisher=publish, max_worlds=1)
    finally:
        subprocess.Popen = original_popen
        extensions.extract_extension = old_extension
        setattr(summaries, summary_function, old_summary)
    elapsed = time.perf_counter()-t0
    assert result['completed'] == 1 and result['failed'] == 0, result
    store = AutomationStore(root)
    manifest = store.snapshot()
    assert len(manifest['worlds']) == 1
    entry = manifest['worlds'][0]
    bundle = store.world(None, entry['world_id'])
    obs = bundle['observation']
    assert not obs['metrics'].get('resource_stop'), obs['metrics']
    if args.trace == 'replay':
        case = 'sparse' if args.seed == '5057215709995716245' else 'dense'
        oracle = AutomationStore(BASE/('record-'+case)).snapshot()
        assert manifest['policy_revision'] == configured['policy_revision']
        assert dict(manifest, policy_revision='EXPLICIT_NEW_POLICY') == dict(
            oracle, policy_revision='EXPLICIT_NEW_POLICY'), 'Full manifest changed beyond declared policy pin'
    child_stages = list(root.glob('staging/*/*/benchmark-stages.json'))
    assert len(child_stages) == 1, child_stages
    acknowledgement_path=child_stages[0].with_name('checkpoint-acknowledgements.json')
    archive=child_stages[0].with_name('checkpoint-archive.pkl')
    if archive.exists():
        import pickle
        from seed_search.catalog.checkpoint_store import materialize
        from seed_search.catalog.registry import canonical_json
        data=pickle.loads(archive.read_bytes());acknowledgements=[]
        binding=native._checkpoint_binding(config['options']['execution'])
        for pointer in data['pointers']:
            state=materialize(pointer,data['objects'].__getitem__,binding)
            raw=canonical_json(state);checksum=hashlib.sha256(raw).hexdigest().encode('ascii')
            acknowledgements.append(hashlib.sha256(b'{"observation":'+raw+b',"sha256":"'+checksum+b'"}').hexdigest())
        save(acknowledgement_path,acknowledgements)
    report = dict(status='PASS', seed=args.seed, trace_mode=args.trace,
        seconds=elapsed, stages=timings, result=result, snapshot_id=digest(manifest),
        child_stages=json.loads(child_stages[0].read_text()),
        checkpoint_acknowledgements=json.loads(child_stages[0].with_name('checkpoint-acknowledgements.json').read_text()),
        observation_id=digest(obs), bundle_sha256=entry['artifact']['sha256'],
        configuration=config,
        summary_rows=len(bundle['summaries']), memberships=len(manifest['memberships']),
        biome_points={dim: len(v) for dim, v in obs['biomes'].items()},
        larger_sizes=obs['realm'].get('larger_sizes'), source=str(Path(automation.__file__)),
        scope='Actual configured V3 extraction through durable publication; private known-world replay')
    save(BASE/(args.label+'.json'), report)
    print(json.dumps(report), flush=True)


def main():
    if len(sys.argv) > 1 and sys.argv[1] == '--native-child':
        return child(sys.argv[2], sys.argv[3])
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['prepare', 'world'])
    parser.add_argument('--label')
    parser.add_argument('--seed')
    parser.add_argument('--trace', choices=['none', 'record', 'replay'], default='none')
    parser.add_argument('--candidate', action='store_true')
    args = parser.parse_args()
    return prepare() if args.action == 'prepare' else world(args)


if __name__ == '__main__':
    for name in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'VECLIB_MAXIMUM_THREADS'):
        os.environ[name] = '1'
    raise SystemExit(main())
