"""One approved lower-half inventory. There is no upper-half launch path."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

from seed_search.clustering import batch, guard, rank_inventory as inv, rank_native as rn
from seed_search.clustering import rank_storage as rs, release, runs
from seed_search.clustering.release import require, sha

BUNDLE = Path(__file__).resolve().parent
sys.path.insert(0, str(BUNDLE))
import lower10_audit as audit
from lower10_audit import COUNT, GROUPS, KEEP, KEY, N, RESERVE, TOP, now, read

HOME = Path(os.environ['CLUSTERING_DATA']) / 'seed-clustering-26.70'
BENCH = HOME/'ranked-20261220/bench'
RELEASE = '85679b42af4603f9bc1e049a5033e20a69c8356eacd9d992dffe8fe6b6605691'
LIB = '79f50fe19f9f696e283531796d8b0ce427d3dc721b893ac5691f1d34e1feec0b'
FORMULA = '6c2cb5e618780b08e290ab605df881c5c2148d1f4fd3aa537e68a3ac986b80b2'
LOOKUP = 'b3e64e13367d5dc76da45cad2d6545bf4294e4a1d45e2d7cb09b278cb00a23b1'
CONFIG = dict(scan_id='lower10-v1', start=0, count=COUNT, key=KEY, block_size=N,
              group_size=2*N, pass_fraction=.10, top_fraction=RESERVE/COUNT,
              formula_digest=FORMULA, lookup_digest=LOOKUP, source_digest=RELEASE,
              threads=48, variant='base', origin=-976)


def space(root, gib):
    require(shutil.disk_usage(root).free >= gib*2**30, 'Insufficient working space')


def preflight(root):
    inv.check_ranked_root(root)
    guard.environment()
    require(root.parent == HOME and runs.RUNS_ROOT == HOME/'runs', 'Wrong data root')
    require(os.sched_getaffinity(0) == set(range(48)) and os.cpu_count() == 48 and
            all(os.environ[k] == '1' for k in ('MKL_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS'))
            and os.environ['OMP_DYNAMIC'] == 'FALSE', 'CPU configuration drift')
    topology = Path('/sys/devices/system/cpu')
    sockets = [(int((t/'physical_package_id').read_text()), int((t/'core_id').read_text()))
               for t in (topology/f'cpu{n}/topology' for n in range(48))]
    require(len(set(sockets)) == 48 and sum(s == 0 for s, c in sockets) == 24, 'CPU topology drift')
    require(release.check_files() == RELEASE, 'Release mismatch')
    ext = rn.default_extension()
    lookup = hashlib.sha256(b''.join(a.tobytes() for a in ext.tables())).hexdigest()
    require((lookup, ext.identity['library_sha256'], ext.identity['source_digest']) ==
            (LOOKUP, LIB, FORMULA), 'Ranker identity mismatch')
    compiler = subprocess.check_output(['clang', '--version'], text=True).splitlines()[0]
    require('18.1.3' in compiler and sys.version_info[:2] == (3, 13), 'Runtime drift')
    return dict(config=CONFIG, library=LIB, compiler=compiler, python=sys.version.split()[0],
                operator=sha(BUNDLE/'SHA256SUMS'), references=list(audit.REF), reserve=RESERVE,
                finalists=TOP, reject_sample=100000, reject_seed=267006)


class Progress:
    def __init__(self, root):
        self.root = root
        self.start = time.monotonic()
        self.cpu = time.process_time()
        self.done = self.previous = 0
        self.scan_start = self.start
        self.attempt = time.time_ns()

    def update(self, stage, **details):
        sec = time.monotonic()-self.start
        cpu = time.process_time()-self.cpu
        n = self.done*2*N
        rate = (self.done-self.previous)*2*N/max(.001, time.monotonic()-self.scan_start)
        status = dict(stage=stage, updated_utc=now(), pid=os.getpid(), attempt=self.attempt,
                      committed_groups=self.done, groups=GROUPS, ids=n, survivors=self.done*2*KEEP,
                      elapsed_s=round(sec, 2), cpu_s=round(cpu, 2), mean_busy_cores=round(cpu/max(sec,.001), 2),
                      free_gib=round(shutil.disk_usage(self.root).free/2**30, 2),
                      scan_ids_s=round(rate) if rate else None,
                      scan_remaining_s=round((COUNT-n)/rate) if rate else None, **details)
        batch.write(self.root/'status.json', status)
        print(status, flush=True)
        return status


def prior_groups(scan):
    """Fail closed on corrupt committed groups. Preserve incomplete output for inspection."""
    if not (scan/'scan_manifest.json').exists():
        require(not (scan/'groups').exists(), 'Missing scan manifest')
        return 0
    manifest = read(scan/'scan_manifest.json')
    require(read(scan/'exclusions.json') == [], 'Unexpected exclusions')
    n = 0
    for i in range(GROUPS):
        path = rs.group_dir(scan, i)
        if not path.exists():
            continue
        require(n == i and not path.is_symlink(), 'Non-contiguous history')
        if not (path/'group_manifest.json').exists():
            path.rename(scan/f'interrupted-{i}-{time.time_ns()}')
            continue
        info = audit.check_group(scan, i, manifest['identity_digest'])
        if 'global_top_sha256' in info:
            require(sha(scan/'top1pct.bin') == info['global_top_sha256'], 'Finalized selection drift')
        n += 1
    return n


def once(root, name, digest, fn):
    result = root/(name+'.json')
    marker = root/(name+'.started')
    if result.exists():
        require(read(result)['selection'] == digest, 'Audit selection changed')
        return read(result)['result']
    require(not marker.exists(), 'Interrupted audit requires debit reconciliation')
    runs.atomic_write(marker, digest)
    value = fn()
    batch.write(result, dict(selection=digest, result=value))
    return value


def execute(p, mode):
    root = p.root
    scan = root/'inventory'
    require(not (root/'SUCCESS.json').exists(), 'Already closed')
    p.update('preflight')
    identity = preflight(root)
    if mode == 'probe':
        for i in range(4):
            p.update('heartbeat', tick=i)
            time.sleep(5)
        batch.write(root/'SUCCESS.json', p.update('probe_complete'))
        return
    if mode == 'start':
        require(not (root/'identity.json').exists() and not scan.exists(), 'Use explicit recovery')
        space(root, 50)
        batch.write(root/'identity.json', identity)
    else:
        require(read(root/'identity.json') == identity, 'Resume identity mismatch')
        space(root, 25)
    qual = read(root.parent/'lower10-fixtures/qualified.json')
    require(qual['identity'] == identity, 'Missing matching fixture qualification')
    p.done = p.previous = prior_groups(scan)
    reference = rs.group_dir(scan, 0)

    def gate():
        p.update('reference_check')
        actual = audit.references(BENCH, reference)
        require(actual == qual['references'], 'Live reference mismatch')
        batch.write(root/'first-group.json', actual)

    if p.done:
        gate()

    def hook(event, index):
        if event == 'after_group':
            require(index == p.done, 'Unexpected group replay')
            digest = read(scan/'scan_manifest.json')['identity_digest']
            info = audit.check_group(scan, index, digest)
            p.done += 1
            status = p.update('checkpoint', group_digest=info['digest'])
            batch.write(root/f'checkpoint-{index:03d}.json', status)
            if index == 0:
                gate()
        elif event == 'before_group_write':
            require(index == p.done, 'Refusing to overwrite a committed group')
        elif event == 'before_global_finalize':
            require(p.done == GROUPS, 'Incomplete inventory')
            p.update('finalizing')
        space(root, 10)

    def scorer(ids, **kwargs):
        p.update('detailed' if kwargs['detailed'] else 'screen', batch_size=len(ids))
        return rn.score(ids, **kwargs)

    p.scan_start = time.monotonic()
    if not (scan/'complete.json').exists():
        inv.build_inventory(scan, scorer, **CONFIG, hook=hook)
    require(p.done == GROUPS and read(scan/'exclusions.json') == [], 'Incomplete domain')
    p.update('checking_inventory')
    verified = inv.verify_inventory(scan)
    require(verified['total_families'] == COUNT and verified['total_survivors'] == KEEP*512
            and verified['top1pct_count'] == RESERVE, 'Totals failed')
    batch.write(root/'verified.json', verified)
    top = audit.merge(scan, GROUPS, RESERVE)
    digest = sha(scan/'top1pct.bin')
    p.update('checking_finalists')
    replay = once(root, 'finalists', digest, lambda: audit.replay(top[:TOP], rn.score))
    require(replay['cutoff'] == int(top[TOP-1]['detailed_key']), 'Cutoff mismatch')
    p.update('export')
    audit.export(root, top)
    p.update('checking_rejects')
    result = once(root, 'rejects', digest, lambda: inv.audit_rejects(
        scan, rn.score, sample_count=100000, sample_seed=267006, threshold_key=replay['cutoff'], threads=48))
    require(result['reject_pool_size'] == COUNT-KEEP*512 and result['sampled'] == 100000,
            'Reject accounting mismatch')
    paths = ['identity.json', 'first-group.json', 'verified.json', 'top4096.json', 'top4096.csv',
             'top65536.bin', 'history.json', 'finalists.json', 'rejects.json', 'inventory/scan_manifest.json',
             'inventory/complete.json', 'inventory/top1pct_manifest.json']
    paths += [str((rs.group_dir(scan, i)/'group_manifest.json').relative_to(root)) for i in range(GROUPS)]
    batch.write(root/'hashes.json', {name: sha(root/name) for name in paths})
    require(sha(root/'top65536.bin') == digest, 'Selection drift')
    status = p.update('complete', reject_exceedances=result['exceedances'],
                      review_required=bool(result['exceedances']), hashes=sha(root/'hashes.json'))
    batch.write(root/'SUCCESS.json', status)


if __name__ == '__main__':
    mode, root = sys.argv[1], Path(sys.argv[2])
    require(mode in ('start', 'resume', 'probe') and
            root == HOME/('lower10-probe' if mode == 'probe' else 'lower10-v1'), 'Invalid mode or path')
    inv.check_ranked_root(root)
    with runs.writer_lock(root):
        p = Progress(root)
        try:
            execute(p, mode)
        except BaseException as exc:
            p.update('stopped', error=str(exc)[:500])
            raise
