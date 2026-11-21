"""Read-only local bank geometry evidence for bounded worker inspection."""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / 'server-addons/economy/tools/packaging'))
from bank_template import Structure, NBTReader

p = root / 'server-addons/economy/generated/bank-empty.mcstructure'
view = Structure(NBTReader(p.read_bytes()).parse_root()[1])
print('Local coordinates; x=0..32, z=0..36. Rows are z, columns x.')
for y in [1, 2, 3]:
    print('Layer y=' + str(y) + ': S=stairs, |=sign, Q=quartz/white, .=air, #=other')
    for z in range(37):
        row = ''
        for x in range(33):
            name = view.at((x, y, z))
            row += 'S' if 'stairs' in name else '|' if 'sign' in name else 'Q' if ('quartz' in name or name == 'minecraft:iron_block') else '.' if name == 'minecraft:air' else '#'
        print(f'{z:02} {row}')
print('Stairs/signs at y<=4 with palette states:')
for x in range(33):
    for y in range(5):
        for z in range(37):
            name = view.at((x, y, z))
            if 'stairs' in name or 'sign' in name:
                index = view.layers[0][view.index((x,y,z))]
                print(json.dumps({'xyz':[x,y,z], 'name':name, 'states':view.palette[index].get('states')}))
print('Current configured tellers/displays:')
layout = json.loads((root / 'server-addons/economy/config/bank-layout.json').read_text())
print(json.dumps({k:layout[k] for k in ['tellers','displays','terminals']}))
print('Incremental fixture evidence: interactive blocks at main-floor y<=5, with nearby blocks:')
for x in range(33):
    for y in range(1,6):
        for z in range(37):
            name=view.at((x,y,z))
            if any(token in name for token in ['dropper','dispenser','shulker','button','frame']):
                i=view.layers[0][view.index((x,y,z))]
                print(json.dumps({'xyz':[x,y,z],'name':name,'states':view.palette[i].get('states'),
                    'adjacent':{str([x+dx,y+dy,z+dz]):view.at((x+dx,y+dy,z+dz)) for dx,dy,dz in [(0,1,0),(0,-1,0),(1,0,0),(-1,0,0),(0,0,1),(0,0,-1)]}}))
print('Main-floor sign block-position metadata:')
for key, data in view.default.get('block_position_data',(10,{}))[1].items():
    index=int(key);x=index//(32*37);y=(index//37)%32;z=index%37
    if y<=5 and ('sign' in view.at((x,y,z)) or any(t in str(data).lower() for t in ['atm','ticket'])):
        print(json.dumps({'xyz':[x,y,z],'data':data},default=str))
