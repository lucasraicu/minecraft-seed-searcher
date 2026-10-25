import hashlib,json,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];HERE=Path(__file__).resolve().parent
BASE=ROOT.parent/'minecraft-catalog-next-20261024'
if __name__=='__main__':
 result=json.loads((HERE/'D_RESULTS.json').read_text());assert result['status']=='QUALIFIED' and all(result['gates'].values())
 assert json.loads((BASE/'D-deadline-fixed.json').read_text())['status']=='PASS'
 timed=json.loads((HERE/'D_TIMED_SOURCE.json').read_text());rows=[]
 for f,sha in timed.items():
  target=ROOT/f;before=BASE/'after-C'/f;candidate=BASE/'candidate-D'/f
  if before.exists():assert target.read_bytes()==before.read_bytes(),f+' primary preimage changed'
  else:assert not target.exists(),f+' unexpectedly exists'
  assert hashlib.sha256(candidate.read_bytes()).hexdigest()==sha
  rows.append(dict(path=f,before_sha256=hashlib.sha256(before.read_bytes()).hexdigest() if before.exists() else None,after_sha256=sha))
 for f in timed:(ROOT/f).write_bytes((BASE/'candidate-D'/f).read_bytes())
 shutil.copytree(BASE/'candidate-D',BASE/'after-D',ignore=shutil.ignore_patterns('__pycache__','.pytest_cache'))
 receipt=dict(status='INTEGRATED',stage='D',files=rows,selected_source=str(BASE/'after-D'),checkpoint='catalog-checkpoint-delta-v1',publication='catalog-publication-entry-v1',threads=4,default_world_workers=1,opt_in_world_workers=2,opt_in_native_threads=2,scope='Only frozen manifests at most4worlds; one ordered publisher; no live activation')
 (HERE/'D_DELIVERY_MANIFEST.json').write_text(json.dumps(receipt,indent=2)+'\n');(BASE/'SELECTED_SOURCE.json').write_text(json.dumps(receipt,indent=2)+'\n')
 print(json.dumps(receipt))
