"""Saved old reader with only the separately qualified startup routing repair."""
import hashlib,json,shutil
from pathlib import Path
from experiment import BASE
ROOT=Path(__file__).resolve().parents[2]
assert not (BASE/'rollback').exists()
shutil.copytree(BASE/'reference',BASE/'rollback',ignore=shutil.ignore_patterns('__pycache__','.pytest_cache'))
name='src/seed_search/catalog/query_workers.py'
shutil.copyfile(ROOT/name,BASE/'rollback'/name)
receipt=dict(status='PREPARED',source=str(BASE/'rollback'),reference=str(BASE/'reference'),only_source_difference=name,old_sha256=hashlib.sha256((BASE/'reference'/name).read_bytes()).hexdigest(),routing_repair_sha256=hashlib.sha256((ROOT/name).read_bytes()).hexdigest())
for p in (BASE/'reference/src/seed_search').rglob('*.py'):
 rel=p.relative_to(BASE/'reference')
 if str(rel)!=name:assert p.read_bytes()==(BASE/'rollback'/rel).read_bytes()
(BASE/'ROLLBACK_SOURCE.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt),flush=True)
