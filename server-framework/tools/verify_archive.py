"""Read-only verification of a sealed framework version archive."""
from pathlib import Path
import argparse,hashlib,json
parser=argparse.ArgumentParser();parser.add_argument('folder',type=Path);args=parser.parse_args()
root=args.folder.resolve();expected=json.loads((root/'ARCHIVE_SHA256.json').read_text())
actual={str(p.relative_to(root)) for p in root.rglob('*') if p.is_file() and p.name!='ARCHIVE_SHA256.json'}
assert actual==set(expected),'Archive files were added or removed'
for name,digest in expected.items():
 path=(root/name).resolve();assert path.is_relative_to(root) and not Path(root/name).is_symlink()
 assert hashlib.sha256(path.read_bytes()).hexdigest()==digest,'Archive changed: '+name
print(f'PASS: {len(expected)} archived files unchanged')
