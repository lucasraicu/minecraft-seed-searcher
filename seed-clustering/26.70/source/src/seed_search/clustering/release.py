"""Versioned build, evidence checks and archived-only qualification."""
import gzip
import hashlib
import json
import lzma
import time
from pathlib import Path

import numpy as np

from . import campaign as C, guard, phase3_parity as parity, policy as P, runs
from .portable_replay import run_case

BASE = runs.ROOT.parent
EVIDENCE = BASE / 'evidence'
MANIFEST = EVIDENCE / 'manifest.json'
# Cases, full evaluator calls (including both paths), polish calls
CAPS = {'parents': (1, 18, 0), 'history': (1055, 7450240, 0), 'routine': (720, 5898240, 0),
        'rejects': (72, 589824, 0), 'positives': (1468, 1468, 0), 'polish': (100, 0, 100)}
STOCK = 'e2dda9dd2aaaba11fd031cbbdba33722da36afa5ad0cb6dc5ca8589e0ecd83a1'
UPPER = '43fefe4e2ecfdd8830c0f169caee0c1a8e2d3400b43dcb08952be9a2c8e8287f'
CONFIG = 'f941feefe16cd9b1e29c6d0245c07b5646b18ed9255aa4676e6d0c1ae7a0e65e'


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def check_files():
    manifest = json.loads(MANIFEST.read_bytes())
    for name, expected in manifest['files'].items():
        path = BASE / name
        require(path.resolve() == path and path.is_relative_to(BASE) and sha(path) == expected,
                f'Release file drift: {name}')
    return sha(MANIFEST)


def engines(threads):
    guard.environment()
    require(guard.evaluator_profile()['profile'] == 'bedrock-26.70', 'Wrong polish predictor')
    stock, upper = (C.FullEvaluator(n, threads) for n in ('reference-omp', 'upper'))
    for ev, expected in [(stock, STOCK), (upper, UPPER)]:
        ident = ev.proto.identity
        extension = Path(ident['extension']).resolve()
        require(extension.parent == C.BUILD_ROOT / C.EVALUATORS[ev.name]['build']
                and sha(extension) == ident['extension_sha256'], 'Foreign evaluator')
        require(ident['source_digest'] == expected and ev.identity['config_digest'] == CONFIG,
                'Evaluator source/configuration drift')
        require(all(ident.get(k) == v for k, v in dict(cpu_native=False, avx2=False, lto=False,
                profiling=False, pgo_generate=False, pgo_profile_sha256=None, work_chunk=16,
                experiment_order=0, stronghold_after=4, dynamic_preflight=True, mansion_cache=True,
                bedrock_profile='bedrock-26.70').items()), 'Non-baseline evaluator settings')
        require(parity.probe_extension(extension, expect_upper=ev is upper)['ok'], 'Wrong cache marker')
    problems = parity.stock_identity_problems(stock.identity, upper.identity)
    require(not problems, str(problems))
    return stock, upper


def cases(name):
    if name == 'parents':
        yield json.loads((EVIDENCE / 'parents.json').read_bytes())
        return
    compressed = name in ('history', 'polish')
    path = EVIDENCE / (name + ('.jsonl.xz' if compressed else '.jsonl.gz'))
    with (lzma.open if compressed else gzip.open)(path, 'rb') as f:
        for line in f:
            yield json.loads(line)


def semantic(record):
    return json.loads(json.dumps({k: v for k, v in record.items() if k not in C.TELEMETRY}, default=str))


def polish_view(record):
    # The Python predictor embeds per-operation wall times below native_work.
    result = semantic(record)
    for work in result['native_work'].values():
        work.pop('seconds', None)
    return result


def costs(name, case):
    if name == 'parents':
        return len(case) * 2, 0
    if name == 'positives':
        return 1, 0
    if name == 'polish':
        return 0, 1
    return (64 if case['kind'] == 'a' else case['end'] - case['start']) * (2 if name == 'history' else 1), 0


def replay(name, case, stock, upper):
    if name == 'parents':
        seeds = np.array([int(p['seed']) for p in case], dtype=np.int64).view(np.uint64)
        expected = (EVIDENCE / 'parent-view.sha256').read_text().strip()
        for ev in (stock, upper):
            view = C.evaluation_view(seeds, *ev.evaluate(seeds, 0))
            require(P.digest(view) == expected, f'Parent records differ on {ev.name}')
    elif name == 'polish':
        r = case['record']
        require(polish_view(upper.polish(r['index'], r['seed'])) == polish_view(r), f"Polish drift {r['seed']}")
    elif name == 'positives':
        seed = int(case['seed']) & ((1 << 64) - 1)
        out, _ = stock.evaluate(np.array([seed], dtype=np.uint64), case['start'])
        require(len(out) == 1 and out[0][0] == 0 and P.digest(semantic(out[0][2])) == case['sha256'],
                f"Stock qualifier drift {case['seed']}")
    else:
        evs = [stock, upper] if name == 'history' else [stock if name == 'rejects' else upper]
        if upper in evs:
            seeds = (np.full(64, int(case['seed']) & ((1<<64)-1), dtype=np.uint64) if case['kind']=='a'
                     else C.unit_seeds(case['unit'], case['start'], case['end']))
            ok, reasons = parity.activation(upper.identity, seeds, policy=parity.policy_fields(upper))
            require(ok, f'Cache ineligible: {reasons}')
        require(run_case(case, evs) == costs(name, case)[0], 'Replay count drift')


def qualify(path, name, stock, upper, stop):
    n, budget, polish_cap = CAPS[name]
    evaluations = polished = count = 0
    positives = set()
    started = time.monotonic()
    with (path / 'ledger.jsonl').open('x', buffering=1) as ledger:
        for i, case in enumerate(cases(name)):
            require(not stop() and not runs.pause_requested(path), 'Qualification interrupted')
            if i % 32 == 0:
                guard.require_idle('qualification')
            e, p = costs(name, case)
            require(i < n and evaluations+e <= budget and polished+p <= polish_cap, 'Replay cap')
            if name == 'history':
                records = [case['record']] if case['kind'] == 'a' else case['records'].values()
                positives.update(str(r['seed']) for r in records)
            print(json.dumps(dict(start=i, evaluations=e, polish=p)), file=ledger)
            replay(name, case, stock, upper)
            evaluations += e
            polished += p
            count += 1
            print(json.dumps(dict(finished=i)), file=ledger)
    require((count, evaluations, polished) == CAPS[name], 'Incomplete corpus')
    require(name != 'history' or len(positives) == 1037, 'Historical positives drift')
    return dict(suite=name, cases=count, evaluations=evaluations, polish=polished,
                elapsed=time.monotonic()-started)
