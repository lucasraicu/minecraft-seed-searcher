"""Bounded documentation-worker setup, inspection and acceptance checks."""
from pathlib import Path
import hashlib
import json
import sys

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'reviews/manual-bank-setup-2026-10-25'
NAMES = ['COMBINED_IMPLEMENTATION_PLAN.md', 'COMBINED_REVIEW_RESOLUTIONS.md']
mode = sys.argv[1]
if mode == 'preflight':
    assert BASE.is_dir()
    assert (BASE / 'COMBINED_SCOPE_DECISIONS.md').is_file()
    print('Python stdlib documentation dependencies ready')
elif mode == 'inspect':
    for name in NAMES:
        p = BASE / name
        print(f'--- {name} ---')
        print(p.read_text() if p.exists() else '(not created yet)')
elif mode == 'check':
    for name in NAMES:
        p = BASE / name
        data = p.read_bytes()
        content = data.decode()
        assert 1500 < len(data) < 60000, (name, len(data))
        assert content.startswith('# ')
        print(json.dumps({'path':str(p.relative_to(ROOT)), 'bytes':len(data), 'sha256':hashlib.sha256(data).hexdigest()}))
    plan = (BASE / NAMES[0]).read_text()
    assert 'C + J + B' in plan
    assert '20' in plan and 'HELD' in plan
else:
    raise SystemExit('Unknown bounded mode')
