import json,sys,copy
from pathlib import Path
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-next-20261024');sys.path.insert(0,str(BASE/'candidate/src'))
from seed_search.catalog.checkpoint_store import Writer,read,clone
from seed_search.catalog.store import AutomationStore
from seed_search.catalog.registry import digest
OLD=Path('/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023')
if __name__=='__main__':
 rows=[];old=AutomationStore(OLD/'catalog-copy');cases=json.loads((OLD/'cohort.json').read_text())['cases']
 for i,case in enumerate(cases):
  entry=case['entry'];value=old._bundle(old.artifacts.get_json(entry['artifact']),entry)['observation'];binding={'source_observation':digest(value)}
  path=BASE/'A-saved'/str(i)/'o.json';w=Writer(path,binding,compact_every=2)
  for generation in range(5):
   sample=copy.deepcopy(value);sample['metrics']['codec_qualification_generation']=generation
   w.commit(sample);assert read(path,binding)==sample
  target=BASE/'A-saved-clone'/str(i)/'o.json';clone(path,target,binding);assert read(target,binding)==sample
  rows.append(dict(seed=value['identity']['seed'],points={d:len(v) for d,v in value['biomes'].items()},states=5,exact=True))
 result=dict(status='PASS',worlds=len(rows),states=len(rows)*5,rows=rows)
 (BASE/'A_SAVED.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))
