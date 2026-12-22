"""Compare the stopped changed-tile test world with its seed (the 156 mounted-wall restore).

Pass: same archive and 64 mounted map IDs, every pixel opaque on both saves, exactly the
receipt's changed tiles have new pixel hashes, and every other tile is byte-identical.
Run in the map reader environment (amulet-leveldb).
"""
import argparse
import json
import re
import shutil
import tempfile
from pathlib import Path

from audit import backup, digest, maps
from full_wall_audit import archive_slots, inspect as inspect_restore
from wall_grid import inspect as inspect_grid

ORIGIN = (240, 70, 240)


def inspect_changed(result_path, archive_id):
    from amulet.leveldb import LevelDB
    result = json.loads(result_path.read_text())
    rec = result['receipt']
    if result['status'] != 'PASS' or result['errors'] or rec.get('probe') != 'map-changed-tiles' or rec.get('status') != 'PASS' or rec.get('errors'):
        raise ValueError('Require a passing changed-tile receipt')
    source = Path(result['pairedBackupPath'])
    if not source.name.startswith('native-paired-backup-map-surveyor-') or digest(source / 'paired_backup.json') != result['pairedBackupManifestSha256']:
        raise ValueError('Unexpected stopped backup')
    backup.verify_backup(source)
    frames, native, archives = [], [], []
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'db'
        shutil.copytree(source / 'worlds/Bedrock level/db', path)
        db = LevelDB(str(path), False)
        try:
            for key, val in db.items():
                if re.fullmatch(rb'map_-?\d+', key):
                    native.append(maps.decode_map(key, val))
                elif key.startswith(b'actorprefix') and b'economy:map_archive' in val:
                    _, actor = maps.codec.NBTReader(val).parse_root()
                    if maps.field(actor, 'identifier', 8, True) == 'economy:map_archive':
                        archives.append((maps.signed_id(maps.field(actor, 'UniqueID', 4)), archive_slots(actor)))
                elif len(key) in (9, 13) and key[-1] == 49:
                    frames.extend(maps.decode_frames(key, val))
        finally:
            db.close()
    wall = inspect_grid({'maps': native, 'frames': frames}, ORIGIN, 0, (-64, -64))
    if archives != [(archive_id, wall['mountedMapIds'])]:
        raise ValueError('Archive binding or tile-to-frame identity differs')
    records = {row['mapId']: row for row in native}
    return rec, {'mapIds': wall['mountedMapIds'], 'pixelHashes': [records[i]['colorsSha256'] for i in wall['mountedMapIds']],
                 'result': result_path.name, 'resultSha256': digest(result_path)}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('seed', type=Path, help='RESULT_map_surveyor_wall_restore_operator-local_156.json')
    ap.add_argument('changed', type=Path, help='changed-tile test result')
    args = ap.parse_args()
    before = inspect_restore(args.seed, 'wall_restore')
    rec, after = inspect_changed(args.changed, before['archiveId'])
    if after['mapIds'] != before['mapIds']:
        raise ValueError('Mounted map IDs changed')
    expected = sorted(rec['dirtyAfterEdits'])
    changed = [i for i in range(64) if before['pixelHashes'][i] != after['pixelHashes'][i]]
    if changed != expected:
        raise ValueError(f'Pixel changes {changed} differ from the redrawn tiles {expected}')
    print(json.dumps({'seed': before['result'], 'seedSha256': before['resultSha256'], 'changed': after['result'], 'changedSha256': after['resultSha256'],
                      'archiveId': before['archiveId'], 'redrawnTiles': expected, 'pixelChangedTiles': changed,
                      'unchangedTiles': 64 - len(changed), 'allPixelsOpaqueBothSaves': True,
                      'surveyor': rec['surveyor'], 'monsters': rec['monsters'], 'refresh': rec['refresh'], 'options': rec['options']}, indent=2))


if __name__ == '__main__':
    main()
