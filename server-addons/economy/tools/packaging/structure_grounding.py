"""Source-pinned placement exports with bottom padding/terrain underlay removed."""
from pathlib import Path
import hashlib,json
from nbt_codec import NBTReader,NBTWriter,compound_get as get
ROOT=Path(__file__).resolve().parents[4]
SOURCES={'arena_colosseum':('9600948e35ac5faf4020efb5a5acd62a2004b1c103873f474a29acb7df4a7d83',3,[43,27,43]),
         'lottery_final':('5941773036fb2bcbc2969639046e192069af2b56520de9ed96f982c363feb78a',1,[31,11,31]),
         'nether_portal_hub':('a351209af88ba0f653fdbf3ebcebc8947050425752c7ff86fca4b66a29f5472e',7,[27,44,25])}
PINS={'arena_colosseum': '0cd8aaa2ed1c3eeb43ff151332b16117c664d31ae05dad130ac625bb793a6159', 'lottery_final': 'c8d2a60a14787dea608226d30a903a8cb392855e37a73be59d3c1972d19c5243', 'nether_portal_hub': 'fb6243212d7d4ee7a54e4dc266a064fc1fa54be3040050f9ecaad40a5b1dbd23'}
def sha(b):return hashlib.sha256(b).hexdigest()
def crop_source(name,data):
 pin,cut,dims=SOURCES[name]
 if sha(data)!=pin:raise ValueError('Unreviewed structure source: '+name)
 root_name,r=NBTReader(data).parse_root();sx,sy,sz=get(r,'size')[1]
 if [sx,sy,sz]!=dims:raise ValueError('Unexpected source dimensions')
 s=get(r,'structure');default=get(get(s,'palette'),'default');names=[get(p,'name') for p in get(default,'block_palette')[1]]
 if get(s,'entities')[1]:raise ValueError('Grounding requires an entity-free authoring structure')
 kind,layers=s['block_indices'][1];new=[]
 for layer in layers:
  values=layer[1] if kind==9 else layer
  if name=='arena_colosseum' and any(values[(x*sy+y)*sz+z]>=0 and names[values[(x*sy+y)*sz+z]]!='minecraft:air' for x in range(sx) for y in range(cut) for z in range(sz)):
   raise ValueError('Arena padding is not empty')
  cropped=[values[(x*sy+y)*sz+z] for x in range(sx) for y in range(cut,sy) for z in range(sz)]
  new.append((layer[0],cropped) if kind==9 else cropped)
 s['block_indices']=(9,(kind,new))
 for key in list(get(default,'block_position_data')):
  old=int(key);x=old//(sy*sz);y=(old//sz)%sy;z=old%sz
  item=get(default,'block_position_data').pop(key)
  if y>=cut:get(default,'block_position_data')[str((x*(sy-cut)+y-cut)*sz+z)]=item
 r['size']=(9,(3,[sx,sy-cut,sz]))
 # Native block-entity absolute coordinates remain consistent with the new source corner.
 origin=list(get(r,'structure_world_origin')[1]);origin[1]+=cut;r['structure_world_origin']=(9,(3,origin))
 return NBTWriter().to_bytes(root_name,r)
def grounded(name):
 data=crop_source(name,(ROOT/'structures'/f'{name}.mcstructure').read_bytes())
 if sha(data)!=PINS[name]:raise ValueError('Grounded export hash mismatch: '+name)
 return data
def targets(name):
 bp=ROOT/'server-addons/economy/economy_bp/structures'
 folders=['','economy','mystructure']
 return [bp/folder/f'{name}.mcstructure' for folder in folders]
def sync():
 receipt={}
 for name in SOURCES:
  data=grounded(name)
  for target in targets(name):target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
  receipt[name]={'sourceSha256':SOURCES[name][0],'removedBottomLayers':SOURCES[name][1],'runtimeSha256':sha(data),'dimensions':get(NBTReader(data).parse_root()[1],'size')[1]}
 (ROOT/'server-addons/economy/generated/grounded-structures.json').write_text(json.dumps(receipt,indent=2)+'\n')
 return receipt
def verify():
 for name in SOURCES:
  data=grounded(name)
  for target in targets(name):
   if target.read_bytes()!=data:raise ValueError('Stale grounded structure: '+str(target))
if __name__=='__main__':
 import sys
 if '--check' in sys.argv:verify();print('Grounded structure exports match pinned sources')
 else:print(json.dumps(sync()))
