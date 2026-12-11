"""Join the stopped monument frames, native records and archive slots on both boots."""
import argparse
import json
import re
import shutil
import tempfile
from pathlib import Path

from audit import backup,digest,maps
from wall_grid import inspect as inspect_grid


def archive_slots(actor):
    lists=[actor[k] for k in ('ChestItems','Inventory','Items') if k in actor]
    if len(lists)!=1 or lists[0][0]!=9 or lists[0][1][0]!=10:
        raise ValueError('Expected a compound item list on the map archive entity')
    slots={}
    for item in lists[0][1][1]:
        if maps.field(item,'Name',8)!='minecraft:filled_map' or maps.field(item,'Count',1)!=1:
            raise ValueError('Unexpected archive item')
        slot=maps.field(item,'Slot',1)
        if slot in slots or not 0<=slot<64:
            raise ValueError('Unexpected or duplicate archive slot')
        slots[slot]=maps.signed_id(maps.field(maps.field(item,'tag',10),'map_uuid',4))
    if len(slots)!=64:
        raise ValueError('Archive does not hold all 64 maps')
    return [slots[i] for i in range(64)]


def inspect(result_path,phase):
    from amulet.leveldb import LevelDB
    result=json.loads(result_path.read_text())
    rec=result['receipt']
    if result['status']!='PASS' or result['errors'] or rec['phase']!=phase or rec['status']!='PASS' or rec['errors'] or rec['probe']!='full-map-wall' or rec['cells']!=64:
        raise ValueError('Require complete 64-cell script receipt')
    source=Path(result['pairedBackupPath'])
    if source.name.startswith('native-paired-backup-map-surveyor-') is False or digest(source/'paired_backup.json')!=result['pairedBackupManifestSha256']:
        raise ValueError('Unexpected stopped backup')
    backup.verify_backup(source)
    binding=json.loads(rec['archive'])
    frames=[];native=[];archives=[]
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'db'
        shutil.copytree(source/'worlds/Bedrock level/db',path)
        db=LevelDB(str(path),False)
        try:
            for key,val in db.items():
                if re.fullmatch(rb'map_-?\d+',key):
                    native.append(maps.decode_map(key,val))
                elif key.startswith(b'actorprefix') and b'economy:map_archive' in val:
                    _,actor=maps.codec.NBTReader(val).parse_root()
                    if maps.field(actor,'identifier',8,True)=='economy:map_archive':
                        archives.append((maps.signed_id(maps.field(actor,'UniqueID',4)),archive_slots(actor)))
                elif len(key) in (9,13) and key[-1]==49:
                    frames.extend(maps.decode_frames(key,val))
        finally:
            db.close()
    origin=tuple(rec['origin'][k] for k in ('x','y','z'))
    wall=inspect_grid({'maps':native,'frames':frames},origin,0,(-64,-64))
    if archives!=[(binding['id'],wall['mountedMapIds'])]:
        raise ValueError('Archive binding or tile-to-frame identity differs')
    records={row['mapId']:row for row in native}
    backup.verify_backup(source)
    return {'archiveId':binding['id'],'mapIds':wall['mountedMapIds'],'pixelHashes':[records[i]['colorsSha256'] for i in wall['mountedMapIds']],
            'opaquePixels':64*16384,'result':result_path.name,'resultSha256':digest(result_path)}


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('capture',type=Path);ap.add_argument('--restore',type=Path)
    args=ap.parse_args();first=inspect(args.capture,'full_wall');report={'capture':first}
    if args.restore:
        result=json.loads(args.restore.read_text())
        if result.get('pairedCaptureSha256')!=digest(args.capture) or result.get('restoredBackupManifestSha256')!=json.loads(args.capture.read_text())['pairedBackupManifestSha256']:
            raise ValueError('Restore does not bind the original capture')
        second=inspect(args.restore,'wall_restore')
        for k in ('archiveId','mapIds','pixelHashes','opaquePixels'):
            if first[k]!=second[k]:raise ValueError('Stopped restore changed '+k)
        report['restore']=second
    print(json.dumps(report,indent=2))


if __name__=='__main__':main()
