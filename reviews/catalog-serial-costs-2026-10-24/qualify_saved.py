"""Saved-world exact tile parity with real scoped providers, never cached answers."""
import json,sys
from pathlib import Path
from functools import partial
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-serial-20261024')
SOURCE=BASE/'candidate';sys.path.insert(0,str(SOURCE/'src'))
from seed_search.catalog.store import AutomationStore
from seed_search.catalog.refinement_queue import RefinementQueue
from seed_search.catalog.refinement_worker import execute_one as scalar,NativeProvider
from seed_search.catalog.refinement_worker_fast import execute_one as bulk,BulkNativeProvider,BulkNativeSession
from seed_search.catalog.registry import digest
OLD=Path('/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023')
if __name__=='__main__':
 rows=[];cases=json.loads((OLD/'cohort.json').read_text())['cases'];assert len(cases)==8
 store=AutomationStore(OLD/'catalog-copy')
 for i,case in enumerate(cases):
  entry=case['entry'];obs=store._bundle(store.artifacts.get_json(entry['artifact']),entry)['observation']
  with BulkNativeSession(obs['identity'],threads=4) as session:
   for dimension,y in [('overworld',(-48,0,63,160)[i%4]),('nether',64)]:
    ctx=dict(identity=obs['identity'],dimension=dimension,provider='procedural_model_v1',observed_build=None,evidence_sha256=digest(obs));bounds=[-33+i,-17-i,31+i,47-i]
    tiles=[]
    for arm,factory in [('scalar',NativeProvider),('standalone',partial(BulkNativeProvider,threads=4)),('session',session)]:
     q=RefinementQueue(BASE/'saved-tiles'/f'{i}-{dimension}-{arm}');key=q.submit(ctx,bounds,y)
     (scalar if arm=='scalar' else bulk)(q,factory)
     tiles.append(q.result(key)['tile'])
    assert tiles[0]==tiles[1]==tiles[2]
    rows.append(dict(seed=case['seed'],dimension=dimension,y=y,tile_id=tiles[0]['tile_id']))
 result=dict(status='PASS',worlds=8,tiles=16,points_per_arm=65536,scalar_standalone_session_exact=True,rows=rows)
 (BASE/'SAVED_TILES.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))
