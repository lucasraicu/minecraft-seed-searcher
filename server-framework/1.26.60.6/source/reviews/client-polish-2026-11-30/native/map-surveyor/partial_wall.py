"""Recover evidence from a cleanly stopped, interrupted full-wall capture."""
import json
import re
import shutil
import tempfile
from pathlib import Path

from audit import backup,digest,maps


def inspect_partial(folder, *, inventory_only=False):
    from amulet.leveldb import LevelDB
    backup.verify_backup(folder)
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'db'
        shutil.copytree(folder/'worlds/Bedrock level/db',path)
        db=LevelDB(str(path),False)
        records={};archive=None;state=None
        try:
            for k,v in db.items():
                if re.fullmatch(rb'map_-?\d+',k):
                    row=maps.decode_map(k,v);records[row['mapId']]=row
                elif k.startswith(b'actorprefix') and b'economy:map_archive' in v:
                    _,a=maps.codec.NBTReader(v).parse_root()
                    if maps.field(a,'identifier',8,True)=='economy:map_archive':
                        if archive is not None:raise ValueError('Duplicate map archive')
                        archive=a
                elif k==b'DynamicProperties':
                    _,root=maps.codec.NBTReader(v).parse_root()
                    for kind,props in root.values():
                        if kind==10 and 'economy:map_survey_schedule_v1' in props:
                            state=json.loads(maps.field(props,'economy:map_survey_schedule_v1',8))
        finally:db.close()
    if archive is None:raise ValueError('No map archive in stopped database')
    saved=[]
    for item in maps.field(archive,'ChestItems',9)[1]:
        if maps.field(item,'Count',1)==0:continue
        slot=maps.field(item,'Slot',1)
        if maps.field(item,'Name',8)!='minecraft:filled_map' or maps.field(item,'Count',1)!=1:raise ValueError('Unexpected archive item')
        identity=maps.signed_id(maps.field(maps.field(item,'tag',10),'map_uuid',4))
        row=records[identity]
        if row['scale']!=1 or row['locked'] or row['dimension']!=0 or [row['xCenter'],row['zCenter']]!=[-960+256*(slot%8),-960+256*(slot//8)]:
            raise ValueError('Unexpected native map geometry or lock state')
        saved.append({'slot':slot,'mapId':identity,'opaquePixels':row['opaquePixels'],'pixelHash':row['colorsSha256']})
    saved.sort(key=lambda r:r['slot'])
    if [r['slot'] for r in saved]!=list(range(len(saved))) or len({r['mapId'] for r in saved})!=len(saved):
        raise ValueError('Native archive contradicts the completed prefix')
    if inventory_only:
        return {'backupManifestSha256':digest(folder/'paired_backup.json'),'archiveId':maps.signed_id(maps.field(archive,'UniqueID',4)),
                'fullyDrawnSlots':[r['slot'] for r in saved if r['opaquePixels']==16384],'archived':saved}
    progress=(state or {}).get('active') or (state or {}).get('checkpoint')
    if not progress or not 0<progress['nextTile']<64:raise ValueError('Expected an interrupted survey')
    index=progress['nextTile']
    if any(r['opaquePixels']!=16384 for r in saved[:index]):raise ValueError('Native archive contradicts the completed prefix')
    if len(saved) not in (index,index+1):raise ValueError('Unexpected inventory progress')
    return {'backupManifestSha256':digest(folder/'paired_backup.json'),'archiveId':maps.signed_id(maps.field(archive,'UniqueID',4)),
            'nextTileIndex':index,'completedMaps':index,'archived':saved}


if __name__=='__main__':
    import argparse
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('folder',type=Path)
    ap.add_argument('--inventory-only',action='store_true',help='Inspect archive pixels without requiring a saved scheduler checkpoint')
    args=ap.parse_args()
    print(json.dumps(inspect_partial(args.folder,inventory_only=args.inventory_only),indent=2))
