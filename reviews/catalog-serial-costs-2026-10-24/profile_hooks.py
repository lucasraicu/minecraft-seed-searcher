"""Benchmark-only inclusive wall/CPU counters; recursive calls count outermost only."""
import copy,json,os,time
from pathlib import Path
from contextlib import contextmanager

@contextmanager
def profile(checkpoint):
 from seed_search.catalog import models,registry,ingestion,harvest_native,refinement,refinement_worker_fast as worker
 from seed_search.catalog.refinement_queue import RefinementQueue
 from seed_search.backend import Backend
 from seed_search.realm import native_identity
 rows={};restores=[]
 def wrap(obj,name,label):
  original=getattr(obj,name);depth=[0]
  def call(*a,**kw):
   outer=depth[0]==0;depth[0]+=1
   if outer:
    wall=time.perf_counter();cpu=time.process_time()
    caller=__import__('sys')._getframe(1).f_globals.get('__name__','unknown')
   try:return original(*a,**kw)
   finally:
    depth[0]-=1
    if outer:
     row=rows.setdefault(label,dict(calls=0,wall=0,cpu=0));row['calls']+=1;row['wall']+=time.perf_counter()-wall;row['cpu']+=time.process_time()-cpu
     if label=='deepcopy_outer':
      sub=rows.setdefault('deepcopy_from:'+caller,dict(calls=0,wall=0,cpu=0));sub['calls']+=1;sub['wall']+=time.perf_counter()-wall;sub['cpu']+=time.process_time()-cpu
  restores.append((obj,name,original));setattr(obj,name,call)
 for obj,name,label in [(copy,'deepcopy','deepcopy_outer'),(models,'validate_observation_v2','observation_validation'),(registry,'canonical_json','canonical_json'),(os,'fsync','fsync'),(ingestion,'atomic_bytes','atomic_bytes'),(harvest_native,'atomic_bytes','checkpoint_atomic_bytes'),(native_identity,'native_source_fingerprint','source_fingerprint'),(worker.BulkNativeProvider,'__enter__','provider_enter'),(worker.BulkNativeProvider,'sample_points','tile_sampling'),(worker,'make_tile','tile_encoding_validation'),(worker,'decode_tile','tile_decoding'),(Backend,'__init__','backend_creation'),(RefinementQueue,'submit','queue_submit'),(RefinementQueue,'claim','queue_claim'),(RefinementQueue,'complete','queue_complete'),(RefinementQueue,'result','queue_result'),(harvest_native,'_refinement_biome_pending','witness_pending')]:wrap(obj,name,label)
 start=time.perf_counter();cpu=time.process_time()
 try:yield
 finally:
  for obj,name,fn in reversed(restores):setattr(obj,name,fn)
  Path(__import__('sys').argv[-1]).parent.joinpath('serial-profile.json').write_text(json.dumps(dict(seconds=time.perf_counter()-start,cpu=time.process_time()-cpu,counters=rows,note='Inclusive counters overlap; deepcopy recursion suppressed; native sampling includes logical trace overhead'),indent=2)+'\n')
