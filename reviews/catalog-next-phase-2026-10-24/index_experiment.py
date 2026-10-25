"""Disposable source-bound dense-bitmap/DuckDB candidate indexes; no scorer changes."""
import hashlib,json,os,sys,threading,time
from pathlib import Path
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-next-20261024')
INDEX=BASE/'E-index'
ENGINE=Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/pre-gpu-readiness-approved-20261022/engine-python')
sys.path.insert(0,str(ENGINE))
import numpy as np

def key(header,columns):
 from seed_search.catalog.registry import digest
 return digest([header,hashlib.sha256(columns).hexdigest()])

def dense_candidates(header,columns,rules,cache=None,k=''):
 n=len(header['layouts']);slots={f:i for i,f in enumerate(header['features'])}
 a=np.frombuffer(columns,dtype='<u4').reshape(len(slots),n,5)
 allowed=(1<<n)-1
 for fid,scope,minimum in rules:
  ck=(k,fid,scope,minimum);mask=None if cache is None else cache.get(ck)
  if mask is None:
   feature=a[slots[fid]];keep=(feature[:,scope]>=minimum)|((feature[:,4]&(1<<scope))==0)
   mask=int.from_bytes(np.packbits(keep,bitorder='little').tobytes(),'little')
   if cache is not None:
    if len(cache)>=8192:cache.clear()
    cache[ck]=mask
  allowed&=mask
 selected=set()
 while allowed:
  lowest=allowed&-allowed;i=lowest.bit_length()-1
  selected.add(header['layouts'][i]);allowed^=lowest
 return selected

def build():
 import csv,duckdb
 from seed_search.catalog.store import AutomationStore
 from seed_search.catalog.read_views import pack_masks
 from seed_search.catalog.registry import digest
 assert not INDEX.exists();INDEX.mkdir()
 started=time.perf_counter();store=AutomationStore(BASE.parent/'minecraft-cpu-steps123-20261023/catalog-copy')
 manifest=store.snapshot();reg=manifest['registry'];records={};offset=0;parts=[];sqlrows=[]
 for entry in manifest['worlds']:
  rows=store._projection(entry,8192,'recommended',lazy_features=True)
  header,columns=pack_masks(rows,reg);k=key(header,columns)
  n=len(rows);arr=np.frombuffer(columns,dtype='<u4').reshape(len(header['features']),n,5)
  for i,lid in enumerate(header['layouts']):sqlrows.append([k,lid,*[int(x) for x in arr[:,i,:].ravel()]])
  records[k]=dict(header=header,offset=offset,bytes=len(columns),reference=entry['summary_artifacts']['8192'])
  parts.append(columns);offset+=len(columns)
 from seed_search.catalog.ingestion import atomic_bytes,atomic_json
 atomic_bytes(INDEX/'columns.bin',b''.join(parts))
 features=next(iter(records.values()))['header']['features'];fields=[f'f{f}v{v}' for f in range(len(features)) for v in range(5)]
 with (INDEX/'facts.csv').open('w',newline='') as stream:csv.writer(stream).writerows(sqlrows)
 csv_seconds=time.perf_counter()-started
 db=duckdb.connect(str(INDEX/'facts.duckdb'));db.execute("SET threads=1");db.execute("SET memory_limit='512MB'")
 db.execute('CREATE TABLE facts(chunk VARCHAR,lid VARCHAR,'+','.join(f+' UINTEGER' for f in fields)+')')
 t=time.perf_counter();db.execute("COPY facts FROM '"+str(INDEX/'facts.csv')+"' (FORMAT CSV,HEADER false)");db.execute('CREATE INDEX chunks ON facts(chunk)')
 db.execute("COPY facts TO '"+str(INDEX/'facts.parquet')+"' (FORMAT PARQUET,COMPRESSION ZSTD)");db.execute('CHECKPOINT');db.close()
 (INDEX/'facts.csv').unlink()
 files={p.name:dict(bytes=p.stat().st_size,sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in INDEX.iterdir() if p.is_file()}
 data=dict(revision='catalog-index-experiment-v1',snapshot_id=digest(manifest),registry_digest=digest(reg),side=8192,mode='recommended',rows=len(sqlrows),chunks=records,files=files,
  build_seconds=time.perf_counter()-started,decode_pack_csv_seconds=csv_seconds,duckdb_index_parquet_seconds=time.perf_counter()-t,versions=dict(duckdb=duckdb.__version__,numpy=np.__version__))
 for path in (INDEX/'facts.duckdb',INDEX/'facts.parquet'):
  with path.open('rb') as stream:os.fsync(stream.fileno())
 atomic_json(INDEX/'manifest.json',data)
 print(json.dumps({k:v for k,v in data.items() if k not in ('chunks',)}),flush=True)


class Index:
 def __init__(self,arm):
  self.arm=arm;self.meta=json.loads((INDEX/'manifest.json').read_text());self.local=threading.local();self.lock=threading.Lock();self.bits={};self.calls=0;self.candidate_seconds=0.;self.misses=0
  self.verify()
  self.columns=np.memmap(INDEX/'columns.bin',mode='r',dtype='u1')
 def verify(self):
  for name,ref in self.meta['files'].items():
   path=INDEX/name
   if path.is_symlink() or path.stat().st_size!=ref['bytes'] or hashlib.sha256(path.read_bytes()).hexdigest()!=ref['sha256']:raise ValueError('Derived index checksum differs')
 def candidates(self,header,columns,rules,original):
  start=time.perf_counter();k=key(header,columns);record=self.meta['chunks'].get(k)
  if record is None:
   self.misses+=1;return original(header,columns,rules)
  if record['header']!=header:raise ValueError('Derived row binding differs')
  n=len(header['layouts']);slots={f:i for i,f in enumerate(header['features'])}
  if self.arm=='dense':
   data=self.columns[record['offset']:record['offset']+record['bytes']]
   if hashlib.sha256(data).hexdigest()!=hashlib.sha256(columns).hexdigest():raise ValueError('Derived column source differs')
   with self.lock:selected=dense_candidates(header,data,rules,self.bits,k)
  else:
   import duckdb
   connection=getattr(self.local,'db',None)
   if connection is None:
    connection=duckdb.connect(str(INDEX/'facts.duckdb'),read_only=True);connection.execute('SET threads=1');self.local.db=connection
   predicates=[];params=[k]
   for fid,scope,minimum in rules:
    f=slots[fid];predicates.append(f'(f{f}v{scope}>=? OR (f{f}v4 & ?)=0)');params.extend([minimum,1<<scope])
   table='facts' if self.arm=='duckdb' else "read_parquet('"+str(INDEX/'facts.parquet')+"')"
   selected={r[0] for r in connection.execute('SELECT lid FROM '+table+' WHERE chunk=?'+''.join(' AND '+p for p in predicates),params).fetchall()}
  self.calls+=1;self.candidate_seconds+=time.perf_counter()-start
  return selected


def install(arm):
 from seed_search.catalog import read_views
 from seed_search.catalog.service import CatalogService
 index=Index(arm);original=read_views.candidate_layouts;query=CatalogService.query
 def candidates(header,columns,rules):return index.candidates(header,columns,rules,original)
 def guarded(self,body):index.verify();return query(self,body)
 read_views.candidate_layouts=candidates;CatalogService.query=guarded
 return index

if __name__=='__main__':
 sys.path.insert(0,str(BASE/'after-C/src'))
 build()
