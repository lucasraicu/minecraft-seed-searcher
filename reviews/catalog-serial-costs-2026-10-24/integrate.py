"""Integrate only exact reviewed/timed sources after acceptance receipts."""
import hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];HERE=Path(__file__).resolve().parent
BASE=ROOT.parent/'minecraft-catalog-serial-20261024'
if __name__=='__main__':
 for name in ('TESTS_CANDIDATE','SAVED_TILES'):
  assert json.loads((BASE/(name+'.json')).read_text())['status']=='PASS'
 for name in ('real-clock-sparse','real-clock-dense'):
  assert json.loads((BASE/(name+'.json')).read_text())['status']=='PASS'
 matrix=json.loads((BASE/'FULL_MATRIX.json').read_text());assert min(matrix['reductions'].values())>=5
 checkpoint=json.loads((BASE/'SOURCE_CHECKPOINT.json').read_text())
 for f,sha in checkpoint['files'].items():assert hashlib.sha256((ROOT/f).read_bytes()).hexdigest()==sha,f+' changed since snapshot'
 timed=json.loads((HERE/'TIMED_SOURCE.json').read_text())['files']
 for f,sha in timed.items():assert hashlib.sha256((BASE/'candidate'/f).read_bytes()).hexdigest()==sha
 paths=list(timed)+['tests/catalog/test_serial_costs.py'];assert not (ROOT/paths[-1]).exists()
 rows=[]
 for f in paths:
  target=ROOT/f;before=hashlib.sha256(target.read_bytes()).hexdigest() if target.exists() else None
  data=(BASE/'candidate'/f).read_bytes();target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
  rows.append(dict(path=f,before_sha256=before,after_sha256=hashlib.sha256(data).hexdigest()))
 (HERE/'DELIVERY_MANIFEST.json').write_text(json.dumps(dict(status='INTEGRATED',files=rows,reference=str(BASE/'reference')),indent=2)+'\n')
 print(json.dumps(dict(status='INTEGRATED',files=paths)))
