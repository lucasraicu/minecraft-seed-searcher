"""Eight saved worlds: exact complete native tiles across both catalog dimensions."""
import json,sys
from pathlib import Path
from functools import partial
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT/'src'))
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-openmp-20261023')
OLD=Path('/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023')
from seed_search.catalog.store import AutomationStore
from seed_search.catalog.refinement_queue import RefinementQueue
from seed_search.catalog.refinement_worker import execute_one as scalar,NativeProvider
from seed_search.catalog.refinement_worker_fast import execute_one as bulk,BulkNativeProvider
from seed_search.catalog.registry import digest

if __name__=='__main__':
 cases=json.loads((OLD/'cohort.json').read_text())['cases'];assert len(cases)==8
 store=AutomationStore(OLD/'catalog-copy');rows=[]
 for i,case in enumerate(cases):
  entry=case['entry'];bundle=store._bundle(store.artifacts.get_json(entry['artifact']),entry);obs=bundle['observation']
  for dimension,y in [('overworld',(-48,0,63,160)[i%4]),('nether',64)]:
   context=dict(identity=obs['identity'],dimension=dimension,provider='procedural_model_v1',observed_build=None,evidence_sha256=digest(obs))
   bounds=[-33+i,-17-i,31+i,47-i]
   q=RefinementQueue(BASE/'saved-tiles'/f'{i}-{dimension}-scalar');key=q.submit(context,bounds,y)
   scalar(q,NativeProvider);expected=q.result(key)['tile']
   for n in (1,4):
    q=RefinementQueue(BASE/'saved-tiles'/f'{i}-{dimension}-{n}');key=q.submit(context,bounds,y)
    bulk(q,partial(BulkNativeProvider,threads=n),quantum=1024)
    assert q.result(key)['tile']==expected
   rows.append(dict(seed=case['seed'],dimension=dimension,y=y,points=4096,tile_id=expected['tile_id']))
 result=dict(status='PASS',saved_worlds=8,complete_tiles=16,native_points_per_arm=65536,scalar_bulk1_bulk4_exact=True,rows=rows)
 (BASE/'SAVED_TILE_QUALIFICATION.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result),flush=True)
