"""Isolation checks and read-only observation of the original campaign.

The original search is observed only through the process table and the existence of the shared
coordination lock directory. Nothing here opens its databases, takes its locks or signals it.
"""
import os
import subprocess
import sys
from pathlib import Path

from .runs import ROOT

COORDINATION_LOCK = Path(os.environ.get('SEED_SEARCH_COORDINATION_LOCK', Path.home() / 'Downloads/.seed-search-2670-heavy.lock'))
ACTIVE_CPU_PERCENT = 25.0


class IsolationError(RuntimeError):
    pass


def environment(*, strict=True):
    import numpy, cffi
    import seed_search
    venv = (ROOT / '.venv').resolve()
    report = {'sys_prefix': sys.prefix, 'isolated_flag': bool(sys.flags.isolated), 'python': sys.version.split()[0],
              'seed_search': str(Path(seed_search.__file__).resolve()), 'numpy': str(Path(numpy.__file__).resolve()),
              'cffi': str(Path(cffi.__file__).resolve()), 'source_root': str(ROOT)}
    problems = []
    if Path(sys.prefix).resolve() != venv:
        problems.append(f'interpreter prefix {sys.prefix} is not {venv}')
    if not sys.flags.isolated:
        problems.append('run with .venv/bin/python -I')
    if not Path(report['seed_search']).is_relative_to(ROOT / 'src'):
        problems.append(f'seed_search imported from {report["seed_search"]}')
    for name in ('numpy', 'cffi'):
        if not Path(report[name]).is_relative_to(venv):
            problems.append(f'{name} imported from outside the clustering venv')
    if venv != ROOT / '.venv' or (ROOT / 'src').resolve() != ROOT / 'src':
        problems.append('Private source and virtual environment must not be symlinks')
    report['problems'] = problems
    if strict and problems:
        raise IsolationError('Environment is not isolated: ' + '; '.join(problems))
    return report


def evaluator_profile():
    """Profile and path of this worktree's packaged predictor (read only)."""
    from seed_search.profile import active_profile
    from seed_search import _native
    path = Path(_native.__file__).resolve()
    if not path.is_relative_to(ROOT / 'src'):
        raise IsolationError(f'Packaged predictor loaded from {path}')
    return {'profile': active_profile(), 'path': str(path)}


def original_activity():
    """'idle', 'active' or 'unknown', from the process table and the shared coordination lock."""
    try:
        out = subprocess.run(['ps', '-A', '-ww', '-o', 'pid=,pcpu=,command='], capture_output=True, text=True, check=True,
                             timeout=10).stdout
    except (OSError, subprocess.SubprocessError) as exc:
        return {'state': 'unknown', 'reason': f'ps failed: {exc}'}
    mine = str(ROOT)
    busy, seen = [], []
    for line in out.splitlines():
        parts = line.split(None, 2)
        if len(parts) < 3:
            continue
        pid, cpu, cmd = parts
        if not any(token in cmd for token in ('seed_search', 'seedfinder', 'realm.', '/realm/')):
            continue
        if int(pid) == os.getpid() or mine in cmd or 'seed_search.clustering' in cmd or 'pytest' in cmd:
            continue
        try:
            cpu = float(cpu)
        except ValueError:
            continue
        seen.append({'pid': int(pid), 'cpu': cpu, 'command': cmd[:160]})
        if cpu >= ACTIVE_CPU_PERCENT:
            busy.append(seen[-1])
    lock = COORDINATION_LOCK.exists()
    state = 'active' if busy or lock else 'idle'
    return {'state': state, 'busy_processes': busy, 'observed_processes': seen, 'coordination_lock_present': lock}


def require_idle(what):
    status = original_activity()
    if status['state'] != 'idle':
        raise IsolationError(f'{what} refused: original search state is {status["state"]} ({status})')
    return status
