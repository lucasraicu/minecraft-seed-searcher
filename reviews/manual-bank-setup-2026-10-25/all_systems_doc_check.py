"""Bounded stdlib preparation and structural checks; no gameplay certification."""
from pathlib import Path
import hashlib
import json
import sys

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'reviews/manual-bank-setup-2026-10-25'
FILES = [BASE / 'COMBINED_IMPLEMENTATION_PLAN.md', BASE / 'ALL_SYSTEMS_RELEASE_PLAN.md',
         ROOT / 'MAP_AND_LOTTERY_HANDOFF.md', BASE / 'MAP_AND_LOTTERY_HANDOFF.md']
mode = sys.argv[1]
if mode == 'preflight':
    for p in [BASE / 'ALL_SYSTEMS_REVISION_BRIEF.md', BASE / 'COMBINED_SCOPE_DECISIONS.md', FILES[0], FILES[2], FILES[3]]:
        assert p.is_file() and p.read_text().startswith('# '), str(p)
    print('PASS: Python stdlib and documentation inputs available')
elif mode == 'inspect':
    for p in [BASE / 'ALL_SYSTEMS_REVISION_BRIEF.md', ROOT / 'server-addons/economy/src/core/types.ts']:
        print(str(p.relative_to(ROOT)))
        for number, line in enumerate(p.read_text().splitlines()[:220], 1):
            print(f'{number}: {line}')
elif mode == 'check':
    for p in FILES:
        data = p.read_bytes()
        assert 1500 < len(data) < (60000 if p == FILES[0] else 35000), (p, len(data))
        assert data.decode().startswith('# ')
        print(json.dumps({'path': str(p.relative_to(ROOT)), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}))
    main, release = FILES[0].read_text(), FILES[1].read_text()
    assert 'ALL_SYSTEMS_RELEASE_PLAN.md' in main
    for content in [main, release]:
        assert 'C + J + L + B' in content
    for token in ['Reliable Courier', 'Back from the Dead', '100', '500', '80%', '20%', 'iPad']:
        assert token in release, token
    print('PASS: structural document checks only; no gameplay/device qualification')
else:
    raise SystemExit('Use preflight, inspect or check')
