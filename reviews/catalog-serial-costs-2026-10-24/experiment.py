"""Cumulative bounded experiment runner; budgets persist across failures/retries."""
import json
import os
from pathlib import Path
import signal
import subprocess
import time

BASE = Path('/Users/lucasraicu/Downloads/minecraft-catalog-serial-20261024')
LIMITS = {'profile': 600, 'qualification': 900, 'tests': 300}


def write(path, value):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, indent=2, allow_nan=False)+'\n')
    os.replace(tmp, path)


def rss_tree(pid):
    result = subprocess.run(['ps', '-axo', 'pid=,ppid=,rss='], capture_output=True,
                            text=True, check=True, timeout=2)
    rows = [tuple(map(int, line.split())) for line in result.stdout.splitlines()]
    owned = {pid}
    while True:
        expanded = owned | {p for p, parent, _ in rows if parent in owned}
        if expanded == owned:
            break
        owned = expanded
    return sum(rss * 1024 for p, _, rss in rows if p in owned)


def run(stage, label, command, *, env=None, timeout=90):
    BASE.mkdir(exist_ok=True)
    path = BASE / f'{stage}-budget.json'
    ledger = json.loads(path.read_text()) if path.exists() else dict(
        cap_seconds=LIMITS[stage], consumed_seconds=0, attempts=[])
    if ledger.get('running'):
        raise RuntimeError('Unreconciled experiment; charge its recorded start before resuming')
    remaining = ledger['cap_seconds'] - ledger['consumed_seconds']
    if remaining <= 0:
        raise RuntimeError(f'{stage} cumulative allocation exhausted')
    logpath = BASE / (label+'.log')
    start = time.monotonic()
    deadline = start + min(timeout, remaining)
    proc = None
    peak = 0
    next_disk_check = 0
    status = 'FAILED'
    ledger['running'] = dict(label=label, started_monotonic=start, command=command)
    write(path, ledger)
    try:
        with logpath.open('wb') as log:
            proc = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT,
                                    env=env, start_new_session=True)
            ledger['running']['pid'] = proc.pid
            write(path, ledger)
            while proc.poll() is None:
                if time.monotonic() >= deadline:
                    raise TimeoutError('Real process wall allocation exceeded')
                peak = max(peak, rss_tree(proc.pid))
                if peak >= 4 << 30:
                    raise MemoryError('4GiB process-tree RSS allowance exceeded')
                if logpath.stat().st_size > 4 << 20:
                    raise RuntimeError('4MiB output allowance exceeded')
                if time.monotonic() >= next_disk_check:
                    if sum(p.stat().st_size for p in BASE.rglob('*') if p.is_file()) > 6 << 30:
                        raise RuntimeError('6GiB scratch allowance exceeded')
                    next_disk_check = time.monotonic() + 5
                time.sleep(.2)
            if proc.returncode:
                raise RuntimeError(f'{label} exit {proc.returncode}; inspect {logpath}')
        status = 'PASS'
    finally:
        if proc is not None and proc.poll() is None:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait(timeout=5)
        elapsed = time.monotonic()-start
        ledger['consumed_seconds'] += elapsed
        ledger['attempts'].append(dict(label=label, status=status, seconds=elapsed,
            process_exit=proc.returncode if proc else None, peak_rss_bytes=peak,
            log=str(logpath)))
        ledger.pop('running', None)
        write(path, ledger)
    return ledger['attempts'][-1]


if __name__ == '__main__':
    import sys
    stage, label, *command = sys.argv[1:]
    print(json.dumps(run(stage, label, command)), flush=True)
