"""Read only a stopped-world backup copied to tmpfs; print civic summaries only."""
from pathlib import Path
import tempfile,shutil,json
from leveldb import LevelDB
import amulet_nbt
with tempfile.TemporaryDirectory() as tmp:
 dest=Path(tmp)/'db';shutil.copytree('/input/db',dest);db=LevelDB(str(dest))
 try:
  for key,value in db.iterate():
   if key!=b'DynamicProperties':continue
   root=amulet_nbt.load(value,little_endian=True,compressed=False).compound
   for uid,properties in root.items():
    if str(uid).strip('{}')!='3a50d43c-7306-4b15-8e24-7f925e365105':continue
    props={str(k):v.py_str if hasattr(v,'py_str') else str(v) for k,v in properties.items()}
    key='landClaimData_v4_Final'
    head=json.loads(props[key+'_head'])
    data=json.loads(''.join(props[f"{key}_g{head['generation']}_{i}"] for i in range(head['chunkCount'])))
    civic=[dict(id=c['id'],name=c['name'],min=c['min'],max=c['max'],baseY=c.get('baseY'),dimension=c.get('dimension','minecraft:overworld'),width=c['max']['x']-c['min']['x']+1,length=c['max']['z']-c['min']['z']+1,flags=c.get('flags')) for c in data['claims'] if c.get('owner')=='Server']
    print(json.dumps({'currentCivicClaims':civic,'defaultPlayerClaimSize':data['globalSettings']['defaultMaxSize'],'totalClaims':len(data['claims'])}))
 finally:db.close()
