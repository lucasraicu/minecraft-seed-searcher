import hashlib,json,shutil,subprocess,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
HERE=Path(__file__).resolve().parent
BASE=ROOT.parent/'minecraft-catalog-serial-20261024'
OLD=ROOT.parent/'minecraft-catalog-openmp-20261023'
start=time.monotonic();BASE.mkdir(exist_ok=False)
files={}
for arm in ('reference','candidate'):
 target=BASE/arm;target.mkdir()
 for folder in ('src','native','vendor','docs/catalog','fixtures','tests','contracts','scripts'):
  source=ROOT/folder
  if source.exists():shutil.copytree(source,target/folder,ignore=shutil.ignore_patterns('__pycache__','.pytest_cache','node_modules'))
 for name in ('setup.py','pyproject.toml','MANIFEST.in'):
  if (ROOT/name).exists():shutil.copyfile(ROOT/name,target/name)
for p in (BASE/'reference').rglob('*'):
 if p.is_file():files[str(p.relative_to(BASE/'reference'))]=hashlib.sha256(p.read_bytes()).hexdigest()
(BASE/'SOURCE_CHECKPOINT.json').write_text(json.dumps(dict(head=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),files=files),indent=2)+'\n')
for name in ('source-config.json','source-registry.json','trace-5057215709995716245.json.gz','trace-4907165118633936246.json.gz'):
 shutil.copyfile(OLD/name,BASE/name)
for name in ('record-sparse','record-dense'):shutil.copytree(OLD/name,BASE/name)
s=(ROOT/'reviews/catalog-openmp-2026-10-23/production_benchmark.py').read_text().replace(str(OLD),str(BASE))
s=s.replace('    try:\n        with module.install(trace) if trace else nullcontext():','    from profile_hooks import profile\n    try:\n        with profile(path) if os.environ.get("SERIAL_PROFILE") else nullcontext(), module.install(trace) if trace else nullcontext():')
(HERE/'production_benchmark.py').write_text(s)
shutil.copyfile(ROOT/'reviews/catalog-openmp-2026-10-23/production_trace.py',HERE/'production_trace.py')
s=(ROOT/'reviews/catalog-openmp-2026-10-23/experiment.py').read_text().replace(str(OLD),str(BASE)).replace("{'qualification': 900, 'fullpath': 900}","{'profile': 600, 'qualification': 900, 'tests': 300}").replace('timeout=150','timeout=90')
(HERE/'experiment.py').write_text(s)
elapsed=time.monotonic()-start
(BASE/'profile-budget.json').write_text(json.dumps(dict(cap_seconds=600,consumed_seconds=elapsed,attempts=[dict(label='prepare',status='PASS',seconds=elapsed)]),indent=2)+'\n')
p=HERE/'PLAN.md';s=p.read_text();s=s.replace('Status: REVIEWED; awaiting user approval of this concrete plan.','Status: APPROVED by user “Go ahead and continue” after reviewed concrete plan/caps were presented.').replace('this is the concrete implementation plan required by AGENTS.md, not yet approved.','this is the concrete implementation plan required by AGENTS.md, now approved.');p.write_text(s)
p=ROOT/'CODEX_HANDOFF.md';s=p.read_text();s=s.replace('Concrete plan reviewed, awaiting user approval before\nrequired implementation approval:','User approved concrete reviewed plan and600s+900s caps with “Go ahead and continue”:').replace('No new implementation/experiments started. Proposed budgets600s profiling +900s\nqualification, not yet approved.','Profiling/source preparation now started in isolated\n/Users/lucasraicu/Downloads/minecraft-catalog-serial-20261024;600s profiling +900s\nqualification approved; separate checks300s total/120s each.').replace('New serial-cost task: obtain\nuser approval of reviewed PLAN.md (immutable-byte checkpoint sink, full-context\njob provider lifetime, fixed-work parity;600s+900s caps) before implementation.','New serial-cost task: execute approved reviewed PLAN.md;\nprofile first, then measured optimization in isolated candidate, exact parity and\n12-record counterbalanced matrix within600s+900s caps.');p.write_text(s)
print(json.dumps(dict(status='PASS',files=len(files),seconds=elapsed,base=str(BASE))))
