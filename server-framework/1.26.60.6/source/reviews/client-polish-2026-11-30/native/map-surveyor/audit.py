"""Compare the native pixels and native frame/chest map IDs from two verified stopped worlds."""
import argparse
import hashlib
import importlib.util
import json
import re
import shutil
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[3]
REVIEW = SOURCE / 'reviews/competitive-survival-2026-10-28'


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    instance = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(instance)
    return instance


maps = module('surveyor_map_codec', REVIEW / 'map_backup_audit.py')
backup = module('surveyor_stopped_backup', SOURCE / 'reviews/colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')
setup = module('surveyor_spike_setup', HERE / 'prepare.py')
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()


def compare(before, after):
    identity = before['identity']
    for state in (before, after):
        if state['identity'] != identity or state['frame'] != state['stored'] or state['frame'] != identity['mapId']:
            raise ValueError('Frame, stored copy or map record identity changed')
        if len(state['target']) != 16 or len(state['control']) != 16 or len(state['reference']) != 16:
            raise ValueError('Expected three complete four-by-four patches')
        if not all(len(pixel) == 4 and pixel[3] == 255 for patch in ('target','control','reference') for pixel in state[patch]):
            raise ValueError('Survey did not cover the known terrain')
    if before['frameRotation'] != after['frameRotation'] or before['floor'] != after['floor']:
        raise ValueError('Frame orientation or terrain elevation changed')
    if before['control'] != after['control'] or before['reference'] != after['reference']:
        raise ValueError('Unchanged reference terrain changed color')
    # Flat concrete patches have the same height. Compare chroma, allowing Bedrock shading.
    def red(pixel):
        return pixel[0] > pixel[1] * 1.45 and pixel[0] > pixel[2] * 1.45
    def white(pixel):
        return min(pixel[:3]) >= 100 and max(pixel[:3]) - min(pixel[:3]) <= 35
    if not all(white(p) for p in before['target'] + before['control']) or not all(red(p) for p in before['reference'] + after['target']):
        raise ValueError('Target failed the white-to-red terrain check against unchanged controls')
    return {'mapId': identity['mapId'], 'changedTargetPixels': 16, 'unchangedControlPixels': 32,
            'nativeFramedMapRecordUpdated': True, 'clientPixelsObserved': False, 'productionScheduleQualified': False}


def observation(db, floor):
    frames, stored, records = [], [], {}
    for i, (key, val) in enumerate(db.items()):
        if i >= 250_000:
            raise ValueError('World DB exceeds key-count bound')
        if re.fullmatch(rb'map_-?\d+', key):
            row = maps.decode_map(key, val)
            if len(records) >= 512:
                raise ValueError('Map record limit exceeded')
            records[row['mapId']] = row, val
        elif len(key) in (9, 13) and key[-1] == 49:
            frames.extend(maps.decode_frames(key, val))
            stored.extend(maps.decode_stored_maps(key, val))
    def at(row, x):
        return (row['dimension'],row['x'],row['y'],row['z']) == (0,x,floor+1,526)
    frames = [r for r in frames if at(r,518)]
    stored = [r for r in stored if at(r,516) and r['slot']==0]
    if len(frames)!=1 or len(stored)!=1 or frames[0]['itemName']!='minecraft:filled_map' or stored[0]['count']!=1 or stored[0]['storageKind']!='Chest':
        raise ValueError('Expected a mounted native filled map and its chest witness')
    frame = frames[0]
    if frame['itemRotation'] is None or frame['mapId'] != stored[0]['mapId'] or frame['mapId'] not in records:
        raise ValueError('Frame and chest do not reference the same native record')
    row,val = records[frame['mapId']]
    if row['dimension']!=0 or row['locked'] or row['scale']!=0:
        raise ValueError('Expected an unlocked unzoomed Overworld map')
    _,root = maps.codec.NBTReader(val).parse_root()
    pixels = maps.field(root,'colors',7)
    def patch(x,z):
        result=[]
        for dz in range(4):
            for dx in range(4):
                u,v=64+x+dx-row['xCenter'],64+z+dz-row['zCenter']
                if not (0<=u<128 and 0<=v<128):
                    raise ValueError('Survey patch falls outside the observed native map')
                offset=4*(128*v+u)
                result.append(tuple(pixels[offset:offset+4]))
        return result
    return {'identity':{k:row[k] for k in ('mapId','dimension','scale','xCenter','zCenter','locked')},'frame':frame['mapId'],
            'stored':stored[0]['mapId'],'frameRotation':frame['itemRotation'],'floor':floor,
            'target':patch(519,517),'control':patch(519,523),'reference':patch(528,517)}


def inspect(result_file, phase, config):
    result=json.loads(result_file.read_text())
    rec=result['receipt']
    folder=Path(result['pairedBackupPath']).resolve()
    if folder.parent!=config.SCRATCH.resolve() or not folder.name.startswith('native-paired-backup-map-surveyor-'):
        raise ValueError('Expected an owned stopped research backup in the active native profile')
    if result.get('status')!='PASS' or result.get('errors')!=[] or rec.get('probe')!='framed-map-spike-v1' or rec.get('phase')!=phase or rec.get('status')!='PASS' or rec.get('errors')!=[]:
        raise ValueError('Native phase receipt is absent or failed')
    if digest(folder/'paired_backup.json')!=result['pairedBackupManifestSha256']:
        raise ValueError('Result does not bind this backup')
    meta=backup.verify_backup(folder)
    if not meta.get('resourcePacksIncluded') or not meta['container'].startswith('bds-econ-test-'):
        raise ValueError('Expected a complete owned stopped native server')
    log=(folder/'shutdown.log').read_text(errors='replace')
    receipts=[json.loads(line.split('[ECONOMY_RECEIPT]',1)[1]) for line in log.splitlines() if '[ECONOMY_RECEIPT]' in line]
    if rec not in receipts or 'Version: 1.26.60.6' not in log or re.search(r'watchdog.*(?:hang|terminat|spike)',log,re.I):
        raise ValueError('Missing original native observation or watchdog interrupted the spike')
    props=(folder/'server.properties').read_text()
    if re.search(r'^script-watchdog-enable\s*=\s*false',props,re.I|re.M):
        raise ValueError('Watchdog disabled for the test')
    expected=digest(HERE/'fixture.js')
    bps=[p.parent for p in (folder/'behavior_packs').glob('*/manifest.json') if json.loads(p.read_text())['header']['uuid']==setup.ECONOMY]
    if len(bps)!=1 or digest(bps[0]/'scripts/framed_map_spike.js')!=expected or setup.IMPORT not in (bps[0]/'scripts/main.js').read_text():
        raise ValueError('Research did not run from the ordinary Economy pack entry')
    if setup.ECONOMY not in log:
        raise ValueError('Economy pack is missing from the logged server stack')
    db_path=folder/'worlds/Bedrock level/db'
    if not db_path.is_dir() or db_path.is_symlink() or sum(p.stat().st_size for p in db_path.rglob('*') if p.is_file())>512*1024**2:
        raise ValueError('Missing or oversized stopped database')
    from amulet.leveldb import LevelDB
    try:
        with tempfile.TemporaryDirectory() as tmp:
            db_copy=Path(tmp)/'db'
            shutil.copytree(db_path,db_copy)
            db=LevelDB(str(db_copy),False)
            try:
                return observation(db,rec['witness']['floor'])
            finally:
                db.close()
    finally:
        backup.verify_backup(folder)


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('baseline',type=Path)
    ap.add_argument('refresh',type=Path)
    args=ap.parse_args()
    first,second=[json.loads(p.read_text()) for p in (args.baseline,args.refresh)]
    if second.get('pairedCaptureSha256')!=digest(args.baseline) or second.get('restoredBackupManifestSha256')!=first['pairedBackupManifestSha256'] or first['pairedBackupPath']==second['pairedBackupPath']:
        raise ValueError('Refresh must restore the exact baseline and produce its own stopped backup')
    config=module('active_surveyor_profile',REVIEW/'native_check.py')
    print(json.dumps(compare(inspect(args.baseline,'baseline',config),inspect(args.refresh,'refresh',config)),indent=2))


if __name__=='__main__':
    main()
