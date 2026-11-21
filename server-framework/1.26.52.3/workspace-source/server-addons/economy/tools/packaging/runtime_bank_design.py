"""Active, deterministic bank design; the pure remodel proof remains unchanged."""
from copy import deepcopy
from nbt_codec import NBTReader, NBTWriter

TELLERS = [dict(typeId='economy:teller', x=x+.5, y=1, z=12.5) for x in (11,15,19,23,27)]
CUSTOMER_CHAIR_MOVES=[((x+dx,1,16),(x+dx,1,17)) for x in (11,19,27) for dx in (-1,0,1)]
# Board directions face the lobby; backing remains the original quartz wall.
BOARDS = [
 dict(typeId='economy:market_board',x=3,y=2,z=22,direction='east',backing=[2,2,22]),
 dict(typeId='economy:wealth_board',x=31,y=2,z=22,direction='west',backing=[32,2,22]),
 dict(typeId='economy:job_board',x=4,y=3,z=15,direction='south',backing=[4,3,14]),
]
TERMINALS = [{k:b[k] for k in ('typeId','x','y','z')} for b in BOARDS]
# Updated only after deterministic generation and source review.
RUNTIME_TEMPLATE_SHA256 = '66b94034a582b124c6fd75f362f86b37d46251872d95e892b387a78b9edb44e2'

def build_runtime_template(canonical):
 from bank_template import build_remodeled_candidate, Structure, validate_empty_root, sha
 candidate, receipt = build_remodeled_candidate(canonical)
 name, root = NBTReader(candidate).parse_root()
 view=Structure(root)
 version=deepcopy(view.palette[0].get('version',(3,18168865)))
 for board in BOARDS:
  point=tuple(board[k] for k in ('x','y','z'))
  if not view.air(point) or view.at(board['backing'])!='minecraft:quartz_block':
   raise ValueError('Board must occupy reviewed air in front of preserved quartz')
  index=len(view.palette)
  view.palette.append({'name':(8,board['typeId']),'states':(10,{'minecraft:cardinal_direction':(8,board['direction'])}),'version':version})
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
