"""Run a bounded prepared check and record whether its source changed concurrently."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1]
ADDON = ROOT / 'server-addons/economy'


def hashes():
    result = {}
    for folder in ('src', 'tests', 'tools'):
        for path in (ADDON / folder).rglob('*'):
            if path.is_file() and '.generated' not in path.parts and '__pycache__' not in path.parts:
                result[str(path.relative_to(ROOT))] = hashlib.sha256(path.read_bytes()).hexdigest()
    for name in ('package.json', 'tsconfig.json'):
        path = ADDON / name
        result[str(path.relative_to(ROOT))] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


mode = sys.argv[1]
if mode not in ('test', 'typecheck', 'build'):
    raise SystemExit('Only test, typecheck and isolated build are supported')
before = hashes()
log_path = Path(f'/tmp/codex-combat-final-{mode}.log')
with log_path.open('w') as log:
    run = subprocess.run([sys.executable, str(BASE / 'worker_check.py'), mode], stdout=log, stderr=subprocess.STDOUT)
after = hashes()
changed = [k for k in sorted(before.keys() | after.keys()) if before.get(k) != after.get(k)]
receipt = {'mode': mode, 'exitStatus': run.returncode, 'sourceStable': not changed,
           'changedDuringRun': changed, 'sourceHashes': before, 'log': str(log_path)}
name = 'FINAL_CHECK_RECEIPT.json' if mode == 'test' else f'FINAL_{mode.upper()}_RECEIPT.json'
(BASE / name).write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps({k: v for k, v in receipt.items() if k != 'sourceHashes'}))
raise SystemExit(run.returncode or (2 if changed else 0))
