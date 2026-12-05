"""Verify that the crafted item actually carries the level-one Overworld map."""
import argparse
import json
import re
import shutil
import tempfile
from pathlib import Path

from audit import HERE, REVIEW, backup, digest, maps, setup


def inspect(result_path):
    from amulet.leveldb import LevelDB

    result=json.loads(result_path.read_text())
    rec=result['receipt']
    if result['status']!='PASS' or result['errors'] or rec['probe']!='native-map-zoom' or rec['errors'] or rec['status']!='PASS':
        raise ValueError('Require a successful native crafting receipt')
    folder=Path(result['pairedBackupPath'])
    if digest(folder/'paired_backup.json')!=result['pairedBackupManifestSha256']:
        raise ValueError('Backup hash mismatch')
    backup.verify_backup(folder)
    packs=[path.parent for path in (folder/'behavior_packs').glob('*/manifest.json') if json.loads(path.read_text())['header']['uuid']==setup.ECONOMY]
    if rec['phase'] not in ('zoom','zoom_hopper','coverage','coverage_loaded') or len(packs)!=1 or digest(packs[0]/'scripts/framed_map_spike.js')!=digest(HERE/('terrain_tile.js' if rec.get('seedWorld') is True else rec['phase']+'.js')):
        raise ValueError('Unexpected crafting fixture')
    expected=rec['witness']
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'db'
        shutil.copytree(folder/'worlds/Bedrock level/db',path)
        db=LevelDB(str(path),False)
        try:
            records={};slots={}
            for key,val in db.items():
                if re.fullmatch(rb'map_-?\d+',key):
                    row=maps.decode_map(key,val);records[row['mapId']]=row
                elif len(key) in (9,13) and key[-1]==49:
                    for row in maps.decode_stored_maps(key,val):
                        if row['dimension']==0 and all(row[k]==expected[k] for k in ('x','y','z')):
                            if row['count']!=1 or row['slot'] in slots:
                                raise ValueError('Unexpected or duplicated witness item')
                            slots[row['slot']]=row['mapId']
        finally:
            db.close()
    if set(slots)!={0,1} or slots[0]==slots[1]:
        raise ValueError('Original and crafted item must have distinct native map IDs')
    for slot in (0,1):
        row=records[slots[slot]]
        if row['scale']!=slot or row['dimension']!=0 or row['locked'] is not False:
            raise ValueError('Wrong zoom, dimension or lock state')
    row=records[slots[1]]
    if (row['xCenter'],row['zCenter'])!=(576,576):
        raise ValueError('Crafted map centre differs from the intended tile')
    if rec['phase'].startswith('coverage') and row['opaquePixels']!=128*128:
        raise ValueError(f'Coverage route produced {row["opaquePixels"]} of 16384 opaque pixels')
    return {'result':result_path.name,'resultSha256':digest(result_path),'originalMapId':slots[0],
            'craftedMapId':slots[1],'craftedScale':1,'craftedCenter':[576,576],'opaquePixels':row['opaquePixels'],
            **({'seedWorld':True,'surveySeconds':rec.get('surveySeconds'),'surveyor':rec.get('surveyor'),'monsters':{k:rec.get(k) for k in ('monstersBefore','monstersDuringMax','monstersAfter')}} if rec.get('seedWorld') is True else {})}


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('result',type=Path)
    print(json.dumps(inspect(ap.parse_args().result),indent=2))
