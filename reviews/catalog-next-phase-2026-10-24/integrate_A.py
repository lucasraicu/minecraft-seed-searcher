import json,hashlib,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];HERE=Path(__file__).resolve().parent;BASE=ROOT.parent/'minecraft-catalog-next-20261024'
if __name__=='__main__':
 result=json.loads((BASE/'A_FULL_MATRIX.json').read_text());assert min(result['reductions'].values())>=5
 for name in ('A-core','A_CONFIG','A_SAVED'):
  assert json.loads((BASE/(name+'.json')).read_text())['status']=='PASS',name
 timed=json.loads((HERE/'A_TIMED_SOURCE.json').read_text());paths=list(timed)+['tests/catalog/test_checkpoint_store.py'];rows=[]
 for f in paths:
  target=ROOT/f;old=BASE/'reference'/f
  if old.exists():assert target.read_bytes()==old.read_bytes(),f+' changed since snapshot'
  else:assert not target.exists(),f+' unexpectedly exists'
  data=(BASE/'candidate'/f).read_bytes()
  if f in timed:assert hashlib.sha256(data).hexdigest()==timed[f]
  rows.append(dict(path=f,before_sha256=hashlib.sha256(target.read_bytes()).hexdigest() if target.exists() else None,after_sha256=hashlib.sha256(data).hexdigest()))
 for f in paths:(ROOT/f).write_bytes((BASE/'candidate'/f).read_bytes())
 shutil.copytree(BASE/'candidate',BASE/'after-A',ignore=shutil.ignore_patterns('__pycache__','.pytest_cache'))
 receipt=dict(status='INTEGRATED',stage='A',files=rows,selected_source=str(BASE/'after-A'),checkpoint='catalog-checkpoint-delta-v1',threads=4)
 (HERE/'A_DELIVERY_MANIFEST.json').write_text(json.dumps(receipt,indent=2)+'\n');(BASE/'SELECTED_SOURCE.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt))
