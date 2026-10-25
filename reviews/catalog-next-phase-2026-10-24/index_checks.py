"""Candidate admission parity, corruption/restart and real bitmap encodings."""
import hashlib,json,random,shutil,sqlite3,sys,time
from pathlib import Path
from index_experiment import BASE,INDEX,Index,dense_candidates
sys.path.insert(0,str(BASE/'E-python'))
sys.path.insert(0,str(BASE/'after-C/src'))
import numpy as np
from seed_search.catalog.read_views import candidate_layouts,structure_rules
from seed_search.catalog.registry import digest

def main():
 from pyroaring import BitMap
 import importlib.metadata
 rng=random.Random(20261024);checks=0
 for trial in range(100):
  n=rng.randrange(1,100);features=['structure.village','structure.stronghold','structure.fortress']
  a=np.array([rng.randrange(50) for _ in range(3*n*5)],dtype='<u4').reshape(3,n,5);a[:,:,4]&=15
  header=dict(features=features,layouts=[digest(['layout',trial,i]) for i in range(n)],stride=n*20)
  rules=[(rng.choice(features),rng.randrange(4),rng.choice([0,1,2,16,32,49,100])) for _ in range(rng.randrange(5))]
  columns=a.tobytes();assert dense_candidates(header,columns,rules)==candidate_layouts(header,columns,rules);checks+=1
 meta=json.loads((INDEX/'manifest.json').read_text());raw=(INDEX/'columns.bin').read_bytes()
 dense=Index('dense');duck=Index('duckdb');parquet=Index('parquet');bitmap_records=[];times=[];global_ids=[[],[]];row_offset=0
 for i,(k,record) in enumerate(meta['chunks'].items()):
  header=record['header'];columns=raw[record['offset']:record['offset']+record['bytes']]
  for threshold in (1,3,16,32,100):
   rules=[(header['features'][i%len(header['features'])],i%4,threshold)]
   expected=candidate_layouts(header,columns,rules)
   assert dense.candidates(header,columns,rules,candidate_layouts)==expected
   if i%8==0:
    assert duck.candidates(header,columns,rules,candidate_layouts)==expected
    assert parquet.candidates(header,columns,rules,candidate_layouts)==expected
   checks+=1
  n=len(header['layouts']);a=np.frombuffer(columns,dtype='<u4').reshape(len(header['features']),n,5)
  # Identical real compatible-layout IDs; encode globally increasing offsets to
  # compare compressed Roaring with a dense finite bitset, no invented worlds.
  keep=(a[0,:,2]>=1)|((a[0,:,4]&4)==0)
  ids=np.flatnonzero(keep).tolist();roaring=BitMap(ids);roaring.run_optimize()
  bits=int.from_bytes(np.packbits(keep,bitorder='little').tobytes(),'little')
  assert set(roaring)=={j for j in range(n) if bits&(1<<j)}
  bitmap_records.append(dict(rows=n,selected=len(ids),dense_bytes=(n+7)//8,roaring_bytes=len(roaring.serialize())))
  for fi in (0,1):
   selected=np.flatnonzero((a[fi,:,2]>=1)|((a[fi,:,4]&4)==0))
   global_ids[fi].extend(row_offset+int(j) for j in selected)
  row_offset+=n
 global_roaring=[BitMap(ids) for ids in global_ids]
 global_dense=[sum(1<<i for i in ids) for ids in global_ids]
 expected=len(global_roaring[0]&global_roaring[1]);assert expected==(global_dense[0]&global_dense[1]).bit_count()
 kernels={}
 for name,fn in [('dense',lambda:(global_dense[0]&global_dense[1]).bit_count()),('roaring',lambda:len(global_roaring[0]&global_roaring[1]))]:
  begin=time.perf_counter()
  for _ in range(10000):assert fn()==expected
  kernels[name]=dict(microseconds_per_intersection_and_count=(time.perf_counter()-begin)*100,iterations=10000)
 # Both reuse and new process-equivalent startup reject same-length corruption.
 target=INDEX/'columns.bin';saved=target.read_bytes()
 try:
  target.write_bytes(saved[:-1]+bytes([saved[-1]^1]))
  for reader in (lambda:dense.verify(),lambda:Index('dense')):
   try:reader()
   except ValueError:checks+=1
   else:raise AssertionError('Corrupt derivative accepted')
 finally:target.write_bytes(saved)
 Index('dense').verify()
 # Derived artifacts back up as immutable files; restore validates all hashes.
 backup=BASE/'E-index-backup-v2';start=time.perf_counter();shutil.copytree(INDEX,backup)
 for name,ref in meta['files'].items():assert hashlib.sha256((backup/name).read_bytes()).hexdigest()==ref['sha256']
 backup_seconds=time.perf_counter()-start
 result=dict(status='PASS',admission_checks=checks,random_unknown_threshold_cases=100,real_chunks=len(meta['chunks']),same_length_corruption_rejected=True,restore_hashes_exact=True,backup_seconds=backup_seconds,
  bitmap_dense_bytes=sum(r['dense_bytes'] for r in bitmap_records),bitmap_roaring_bytes=sum(r['roaring_bytes'] for r in bitmap_records),bitmap_scope='Per-world layout admission for one real count/coverage predicate; excludes witnesses, source records and index headers',intersection_only=kernels,intersection_cardinality=expected,intersection_rows=row_offset,pyroaring_version=importlib.metadata.version('pyroaring'),bitmap_records=bitmap_records)
 (BASE/'E_INDEX_CHECKS_V2.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='bitmap_records'}))

if __name__=='__main__':main()
