"""Check unlocked wall geometry in a stopped-map inventory against supplied town coordinates."""
import argparse
import json
from pathlib import Path

from audit import SOURCE, digest, maps


def frame_cells(origin, rotation):
    catalog_path = SOURCE/'server-addons/economy/src/runtime/civic_catalog.ts'
    catalog = json.loads(catalog_path.read_text().split('export const CIVIC_CATALOG = ',1)[1].split(' as const;',1)[0])['map']
    width, _, length = catalog['dimensions']
    cells = {}
    for cell in catalog['frames']:
        x, z = cell['x'], cell['z']
        dx, dz = {0:(x,z), 90:(length-1-z,x), 180:(width-1-x,length-1-z), 270:(z,width-1-x)}[rotation]
        cells[cell['row'],cell['column']] = (origin[0]+dx,origin[1]+cell['y'],origin[2]+dz)
    expected = [(r,c) for r in range(1,9) for c in range(1,9)]
    if sorted(cells)!=expected or len(set(cells.values()))!=64:
        raise ValueError('Monument catalog must define 64 unique frame cells')
    return [cells[key] for key in expected]


def inspect(report, origin, rotation, border):
    if tuple(border)!=(-64,-64):
        raise ValueError('Final Overworld border is offset from the approved centre (-64, -64)')
    positions = frame_cells(origin,rotation)
    frames = {}
    for f in report['frames']:
        pos = (f['x'],f['y'],f['z'])
        if f['dimension']!=0 or pos not in positions:
            continue
        if pos in frames:
            raise ValueError('Duplicate frame at the same wall position')
        frames[pos] = f
    missing = [i+1 for i,p in enumerate(positions) if p not in frames]
    if missing:
        raise ValueError(f'Missing {len(missing)} wall frames; first missing tile is {missing[0]}')
    ordered = [frames[p] for p in positions]
    if any(f['itemName']!='minecraft:filled_map' or f.get('itemRotation')!=0 for f in ordered):
        raise ValueError('Every wall cell needs an upright filled map')
    ids = [f['mapId'] for f in ordered]
    records = {r['mapId']:r for r in report['maps']}
    if len(records)!=len(report['maps']):
        raise ValueError('Duplicate map record in stopped inventory')
    grid = maps.check_grid(ids,records)
    checks = grid['checks']
    for key in ['all64NativeRecordsFound','uniformZoom','overworld','allPixelsOpaque','centersForm8x8Grid']:
        if not checks.get(key):
            raise ValueError('Stopped wall check failed: '+key)
    rows = [records[i] for i in ids]
    if any(r['locked'] is not False or r['scale']!=1 for r in rows):
        raise ValueError('Live wall needs 64 unlocked level-one maps')
    for index,row in enumerate(rows):
        expected = (border[0]-896+256*(index%8),border[1]-896+256*(index//8))
        if (row['xCenter'],row['zCenter'])!=expected:
            raise ValueError(f'Map {index+1} is offset from the supplied 2048-block border')
    return {'mountedMapIds':ids,'coverageBlocks':[2048,2048],'unlockedMaps':64,'opaquePixelsPerMap':16384,
            'borderCenterSupplied':list(border),'monumentOriginSupplied':list(origin),'monumentRotation':rotation,
            'observedClientPixels':False}


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('stopped_inventory',type=Path)
    ap.add_argument('--origin',type=int,nargs=3,required=True,metavar=('X','Y','Z'))
    ap.add_argument('--rotation',type=int,choices=[0,90,180,270],required=True)
    ap.add_argument('--border-center',type=int,nargs=2,required=True,metavar=('X','Z'))
    a=ap.parse_args()
    output=inspect(json.loads(a.stopped_inventory.read_text()),a.origin,a.rotation,a.border_center)
    output['inventorySha256']=digest(a.stopped_inventory)
    print(json.dumps(output,indent=2))
