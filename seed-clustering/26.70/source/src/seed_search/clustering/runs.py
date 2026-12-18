"""Run directories under a dedicated external clustering directory only, with a clustering-only writer lock."""
import fcntl
import json
import os
import re
import time
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]          # source/
# Keep generated data outside all checkouts. A configurable parent allows local NVMe.
DATA = Path(os.environ.get('CLUSTERING_DATA', Path.home() / '.local/share'))
RUNS_ROOT = DATA / 'seed-clustering-26.70' / 'runs'
PROTECTED = (ROOT.parent, *(p for p in ROOT.parents if (p / '.git').exists()),
             *(Path.home() / 'Downloads' / name for name in (
                 'minecraft-seed-searcher', 'central-town-imac-2026-12-05',
                 'minecraft-seed-search-26.70', 'minecraft-seed-search-upper-half')))
KINDS = ('calibration', 'raw-scan', 'campaign', 'arms', 'comparison')
RUN_ID = re.compile(r'^[a-z0-9][a-z0-9._-]{0,79}$')
LOCK_NAME = '.clustering-writer.lock'
PAUSE_NAME = 'pause.request'


class RunError(ValueError):
    pass


def check_root(root):
    root = Path(root)
    if root.is_symlink():
        raise RunError('Runs root must not be a symlink')
    resolved = root.resolve()
    if not root.is_absolute() or resolved != root.absolute():
        raise RunError('Runs root must be absolute and free of symlink components')
    if not resolved.is_relative_to(RUNS_ROOT):
        raise RunError('Use CLUSTERING_DATA for the dedicated runs root')
    if any((p / '.git').exists() for p in (resolved, *resolved.parents)):
        raise RunError('Runs root must be outside Git checkouts')
    for p in PROTECTED:
        if resolved == p or resolved.is_relative_to(p) or p.is_relative_to(resolved):
            raise RunError(f'Runs root {resolved} overlaps protected checkout {p}')
    if resolved.is_relative_to(ROOT):
        raise RunError('Runs root must be outside the source tree')
    return resolved


def run_path(run_id, root=RUNS_ROOT):
    if not isinstance(run_id, str) or not RUN_ID.match(run_id) or '..' in run_id:
        raise RunError(f'Invalid run id {run_id!r}: use lowercase letters, digits, dot, dash or underscore')
    root = check_root(root)
    path = root / run_id
    if path.is_symlink():
        raise RunError(f'Run directory {path} is a symlink')
    if path.exists() and path.resolve().parent != root:
        raise RunError('Run directory escapes the runs root')
    return path


def create(run_id, kind, *, fixture, root=RUNS_ROOT, extra=None):
    if kind not in KINDS:
        raise RunError(f'Unknown run kind {kind}')
    path = run_path(run_id, root)
    check_root(root).mkdir(parents=True, exist_ok=True)
    try:
        os.mkdir(path)                       # exclusive: an existing destination is refused
    except FileExistsError:
        raise RunError(f'Run {run_id} already exists; use resume or choose a new id') from None
    meta = {'id': run_id, 'kind': kind, 'fixture': bool(fixture), 'production_eligible': not fixture,
            'created': time.strftime('%Y-%m-%dT%H:%M:%S%z'), **(extra or {})}
    with open(path / 'run.json', 'x') as f:
        json.dump(meta, f, indent=2, sort_keys=True)
    return path


def open_run(run_id, kind=None, root=RUNS_ROOT):
    path = run_path(run_id, root)
    if not path.is_dir():
        raise RunError(f'Run {run_id} does not exist under {check_root(root)}')
    for child in path.iterdir():
        if child.is_symlink():
            raise RunError(f'Run {run_id} contains a symlink: {child.name}')
    try:
        meta = json.loads((path / 'run.json').read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        raise RunError(f'{path} is not a clustering run') from None
    if meta.get('id') != run_id or meta.get('kind') not in KINDS:
        raise RunError(f'{path} is not a clustering run')
    if kind is not None and meta['kind'] != kind:
        raise RunError(f'Run {run_id} is a {meta["kind"]} run, not {kind}')
    return path, meta


def list_runs(root=RUNS_ROOT):
    root = check_root(root)
    out = []
    if root.is_dir():
        for p in sorted(root.iterdir()):
            if p.is_dir() and not p.is_symlink() and RUN_ID.match(p.name):
                try:
                    out.append(open_run(p.name, root=root)[1])
                except RunError:
                    continue
    return out


@contextmanager
def writer_lock(path):
    fd = os.open(Path(path) / LOCK_NAME, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o644)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RunError(f'Another clustering writer holds {path.name}') from None
        os.ftruncate(fd, 0)
        os.write(fd, f'{os.getpid()}\n'.encode())
        yield
    finally:
        os.close(fd)


def lock_held(path):
    try:
        fd = os.open(Path(path) / LOCK_NAME, os.O_RDONLY)
    except FileNotFoundError:
        return False
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        fcntl.flock(fd, fcntl.LOCK_UN)
        return False
    except BlockingIOError:
        return True
    finally:
        os.close(fd)


def request_pause(path):
    (Path(path) / PAUSE_NAME).write_text(time.strftime('%Y-%m-%dT%H:%M:%S%z') + '\n')


def pause_requested(path):
    return (Path(path) / PAUSE_NAME).exists()


def clear_pause(path):
    (Path(path) / PAUSE_NAME).unlink(missing_ok=True)


def atomic_write(path, text):
    path = Path(path)
    tmp = path.with_name(f'.{path.name}.{os.getpid()}.tmp')
    try:
        with open(tmp, 'x') as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
