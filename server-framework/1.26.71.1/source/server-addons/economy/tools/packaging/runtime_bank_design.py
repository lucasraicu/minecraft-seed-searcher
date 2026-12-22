"""Active, deterministic bank design; the pure remodel proof remains unchanged."""
from copy import deepcopy
from nbt_codec import NBTReader, NBTWriter

TELLERS = [dict(typeId='economy:teller', x=x+.5, y=1, z=12.5) for x in (11,15,19,23,27)]
CUSTOMER_CHAIR_MOVES=[((x+dx,1,16),(x+dx,1,17)) for x in (11,19,27) for dx in (-1,0,1)]
FACADE_CLEANUP=[dict(x=x,y=3,z=28,expected='minecraft:frame',replacement='minecraft:air') for x in (5,11,14,17,20,23,29)]
for x in (12,22):
 for y,z,expected,replacement in [(3,28,'minecraft:wall_sign','minecraft:air'),(1,28,'minecraft:wooden_button','minecraft:air'),(1,26,'minecraft:redstone_torch','minecraft:air'),(2,27,'minecraft:heavy_weighted_pressure_plate','minecraft:air'),(2,26,'minecraft:dropper','minecraft:quartz_block'),(1,27,'minecraft:dropper','minecraft:quartz_block')]:
  FACADE_CLEANUP.append(dict(x=x,y=y,z=z,expected=expected,replacement=replacement))
# Large wall screens occupy surveyed air above stall labels, below ATM lighting.
SCREENS=[dict(id='market',typeId='economy:market_board',x=3,y=3,z=16,width=10,height=5,direction='east'),
 dict(id='wealth',typeId='economy:wealth_board',x=31,y=3,z=16,width=10,height=5,direction='west'),
 dict(id='requests',typeId='economy:job_board',x=3,y=3,z=15,width=6,height=2,direction='south')]
BOARDS=[]
for screen in SCREENS:
 for row in range(screen['height']):
  for col in range(screen['width']):
   x=screen['x']+(col if screen['id']=='requests' else 0);z=screen['z']+(col if screen['id']!='requests' else 0)
   edge=(1 if col==0 else 0)|(2 if col==screen['width']-1 else 0)|(4 if row==0 else 0)|(8 if row==screen['height']-1 else 0)
   BOARDS.append(dict(typeId=screen['typeId'],x=x,y=screen['y']+row,z=z,direction=screen['direction'],edge=edge,backing=[x-1,screen['y']+row,z] if screen['direction']=='east' else [x+1,screen['y']+row,z] if screen['direction']=='west' else [x,screen['y']+row,z-1]))
TERMINALS = [{k:b[k] for k in ('typeId','x','y','z')} for b in BOARDS]
# Updated only after deterministic generation and source review.
RUNTIME_TEMPLATE_SHA256 = '5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84'

def build_runtime_template(canonical):
 from bank_template import build_remodeled_candidate, Structure, validate_empty_root, sha
 candidate, receipt = build_remodeled_candidate(canonical)
 name, root = NBTReader(candidate).parse_root()
 view=Structure(root)
 version=deepcopy(view.palette[0].get('version',(3,18168865)))
 for cell in FACADE_CLEANUP:
  p=tuple(cell[k] for k in ('x','y','z'))
  if view.at(p)!=cell['expected']:raise ValueError('Exterior ATM/frame preimage changed')
  index=next(i for i,n in enumerate(view.names) if n==cell['replacement'])
  view.layers[0][view.index(p)]=index
  for layer in view.layers[1:]:layer[view.index(p)]=-1
  view.default['block_position_data'][1].pop(str(view.index(p)),None)
 for board in BOARDS:
  point=tuple(board[k] for k in ('x','y','z'))
  if not view.air(point) or view.at(board['backing'])!='minecraft:quartz_block':
   raise ValueError('Board must occupy reviewed air in front of preserved quartz')
  index=len(view.palette)
  view.palette.append({'name':(8,board['typeId']),'states':(10,{'minecraft:cardinal_direction':(8,board['direction']),'economy:screen_edge':(3,board['edge'])}),'version':version})
  view.names.append(board['typeId'])
  view.layers[0][view.index(point)]=index
  for layer in view.layers[1:]:layer[view.index(point)]=-1
  view.default['block_position_data'][1].pop(str(view.index(point)),None)
 # Align all five customer chairs and both armrest signs at local Z=17.
 air=next(i for i,name in enumerate(view.names) if name=='minecraft:air')
 for source,target in CUSTOMER_CHAIR_MOVES:
  expected='minecraft:birch_stairs' if source[0] in (11,19,27) else 'minecraft:wall_sign'
  if view.at(source)!=expected or not view.air(target):raise ValueError('Customer chair move preimage changed')
  for layer in view.layers:
   layer[view.index(target)]=layer[view.index(source)]
   layer[view.index(source)]=air if layer is view.layers[0] else -1
  metadata=view.default['block_position_data'][1]
  old=metadata.pop(str(view.index(source)),None)
  if old is not None:
   entity=old[1].get('block_entity_data')
   if entity is not None:
    for axis,delta in zip(('x','y','z'),(b-a for a,b in zip(source,target))):
     tag,value=entity[1][axis];entity[1][axis]=(tag,value+delta)
   metadata[str(view.index(target))]=old
 for teller in TELLERS:
  x,y,z=int(teller['x']),int(teller['y']),int(teller['z'])
  if not view.air((x,y,z)) or not view.air((x,y+1,z)) or view.at((x,y-1,z))!='minecraft:quartz_block' or view.at((x,1,11))!='minecraft:birch_stairs':
   raise ValueError('Every teller must stand on the floor in front of a preserved staff chair')
 validate_empty_root(root)
 result=NBTWriter().to_bytes(name,root)
 if sha(result)!=RUNTIME_TEMPLATE_SHA256:
  raise ValueError('Active remodeled bank design hash mismatch')
 # Derivation records are additional evidence, never native qualification.
 sanitization={**receipt['sanitization']} if 'sanitization' in receipt else {}
 from bank_template import build_empty_template
 _,sanitization=build_empty_template(canonical)
 sanitization.update(templateSha256=sha(result),remodeledTemplateSha256=sha(candidate),runtimePipelineWired=True,
                     runtimeLoadVerified=False,activeDesign={'tellers':TELLERS,'boards':BOARDS,'benchRemovalCells':40,'nativeQualified':False})
 return result,sanitization

def write_screen_layout(output):
 import json
 output.write_text('// Generated by runtime_bank_design.py; do not edit.\nexport const BANK_SCREENS = '+json.dumps(SCREENS,indent=2)+' as const;\nexport const BANK_FACADE_CLEANUP = '+json.dumps(FACADE_CLEANUP,indent=2)+' as const;\n')
