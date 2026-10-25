"""Integrate only the qualified source, with exact preimage guards."""
import hashlib,json,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];HERE=Path(__file__).resolve().parent
BASE=ROOT.parent/'minecraft-catalog-next-20261024'

if __name__=='__main__':
 result=json.loads((BASE/'C_FULL_MATRIX.json').read_text())
 assert result['status']=='PASS' and result['publication_reduction_percent']>=25
 assert all(m['after']<=1.03*m['before'] for m in result['native_medians'].values())
 assert json.loads((BASE/'C-focused.json').read_text())['status']=='PASS'
 paths=['src/seed_search/catalog/'+n for n in ('automation.py','store.py','native_execution.py','publication_fast.py')]+['tests/catalog/test_publication_fast.py']
 prepared=json.loads((BASE/'C_SOURCE_PREPARED.json').read_text())
 rows=[]
 for f in paths:
  before=BASE/'after-A'/f;target=ROOT/f;candidate=BASE/'candidate-C'/f
  if before.exists():assert target.read_bytes()==before.read_bytes(),f+' changed since baseline'
  else:assert not target.exists(),f+' unexpectedly exists'
  sha=hashlib.sha256(candidate.read_bytes()).hexdigest()
  if candidate.name in prepared['files']:assert sha==prepared['files'][candidate.name]
  rows.append(dict(path=f,before_sha256=hashlib.sha256(target.read_bytes()).hexdigest() if target.exists() else None,after_sha256=sha))
 for f in ('checkpoint_store.py','extract.py','harvest_native.py'):
  assert (BASE/'after-A/src/seed_search/catalog'/f).read_bytes()==(BASE/'candidate-C/src/seed_search/catalog'/f).read_bytes()
 for f in ('artifacts.py','models.py','codec.py','read_views.py','anchors.py','geometry.py'):
  assert (BASE/'after-A/src/seed_search/catalog'/f).read_bytes()==(BASE/'candidate-C/src/seed_search/catalog'/f).read_bytes()
 for f in paths:(ROOT/f).write_bytes((BASE/'candidate-C'/f).read_bytes())
 shutil.copytree(BASE/'candidate-C',BASE/'after-C',ignore=shutil.ignore_patterns('__pycache__','.pytest_cache'))
 receipt=dict(status='INTEGRATED',stage='C',files=rows,selected_source=str(BASE/'after-C'),checkpoint='catalog-checkpoint-delta-v1',publication='catalog-publication-entry-v1',threads=4)
 (HERE/'C_DELIVERY_MANIFEST.json').write_text(json.dumps(receipt,indent=2)+'\n')
 (BASE/'SELECTED_SOURCE.json').write_text(json.dumps(receipt,indent=2)+'\n')
 print(json.dumps(receipt))
