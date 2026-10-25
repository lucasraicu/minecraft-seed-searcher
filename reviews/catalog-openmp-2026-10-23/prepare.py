import hashlib,json,shutil,subprocess
from pathlib import Path
from experiment import BASE
ROOT=Path(__file__).resolve().parents[2]
files={}
for name in ('reference','candidate'):
 target=BASE/name;assert not target.exists();target.mkdir()
 for directory in ('src','native','vendor','docs/catalog','fixtures','tests','contracts','scripts'):
  source=ROOT/directory
  if source.exists():shutil.copytree(source,target/directory,ignore=shutil.ignore_patterns('__pycache__','.pytest_cache','node_modules'))
 for filename in ('setup.py','pyproject.toml','MANIFEST.in'):
  if (ROOT/filename).exists():shutil.copyfile(ROOT/filename,target/filename)
for folder in ('src','native','vendor','tests','docs/catalog','fixtures'):
 for p in (BASE/'reference'/folder).rglob('*'):
  if p.is_file():files[str(p.relative_to(BASE/'reference'))]=hashlib.sha256(p.read_bytes()).hexdigest()
(BASE/'SOURCE_CHECKPOINT.json').write_text(json.dumps(dict(head=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),files=files),indent=2)+'\n')
(BASE/'dirty-status.txt').write_text(subprocess.check_output(['git','status','--short'],text=True))
print(json.dumps(dict(status='PASS',files=len(files),root=str(BASE))))
