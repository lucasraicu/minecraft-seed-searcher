"""Stage an opt-in research fixture in a NEW copy of an authored or packaged Economy BP."""
import argparse
import json
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
ECONOMY = '8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d'
IMPORT = "import './framed_map_spike.js';"


def stage(source, destination):
    source, destination = source.resolve(), destination.resolve()
    if destination.exists() or destination.is_relative_to(source):
        raise ValueError('Use a new output directory outside the input pack')
    if any(p.is_symlink() for p in source.rglob('*')):
        raise ValueError('Expected an unpacked standalone behavior pack')
    manifest = json.loads((source / 'manifest.json').read_text())
    modules = [m for m in manifest['modules'] if m['type'] == 'script']
    if manifest['header']['uuid'] != ECONOMY or [m['entry'] for m in modules] != ['scripts/main.js']:
        raise ValueError('Expected the original Economy BP with its normal script entry')
    deps = {r.get('module_name'): r.get('version') for r in manifest['dependencies']}
    if deps.get('@minecraft/server') != '2.12.0-beta' or '@minecraft/server-gametest' in deps:
        raise ValueError('Check the pinned normal production Script API dependencies')
    entry = source / 'scripts/main.js'
    if not entry.is_file() or not entry.stat().st_size or (entry.parent / 'framed_map_spike.js').exists():
        raise ValueError('Missing ordinary runtime or existing research fixture')
    manifest['dependencies'].append({'module_name': '@minecraft/server-gametest', 'version': '1.0.0-beta'})
    shutil.copytree(source, destination)
    (destination / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    shutil.copyfile(HERE / 'fixture.js', destination / 'scripts/framed_map_spike.js')
    with (destination / 'scripts/main.js').open('ab') as out:
        out.write(('\n' + IMPORT + '\n').encode())


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('economy_bp', type=Path)
    ap.add_argument('output', type=Path)
    args = ap.parse_args()
    stage(args.economy_bp, args.output)
