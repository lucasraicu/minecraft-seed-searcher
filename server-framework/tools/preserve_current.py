"""Additive, verified archive of server-only work and the exact current live pack stack."""
from pathlib import Path
import hashlib,json,shutil,subprocess,datetime

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'server-framework/1.26.52.3'
SOURCE=OUT/'workspace-source'
SERVER=Path('/Users/lucasraicu/Downloads/minecraft-civic-creative-test-20261028/server')
REVIEW_DIRS=[
 'addon-remediation-2026-10-24','addon-system-audit-2026-10-24','advancement-toast-duration-2026-10-28',
 'all-systems-execution-2026-10-25','bank-asset-deployment-2026-10-25','bank-runtime-integration-2026-10-28',
 'civic-admin-placement-2026-10-28','civic-creative-world-2026-10-28','civic-presentation-fix-2026-10-28',
 'colosseum-bounty-review-2026-10-25','colosseum-fix-implementation-2026-10-26','colosseum-fixes-review-2026-10-26','colosseum-results-review-2026-10-26',
 'economy-implementation-2026-10-24','economy-plan-2026-10-24','final-unified-execution-2026-10-26',
 'five-feature-plan-2026-10-25','flat-framework-test-2026-10-27','gemini-remediation-execution-2026-10-26',
 'gemini-remediation-rereview-2026-10-26','gemini-unified-review-2026-10-26','manual-bank-setup-2026-10-25',
 'portable-items-2026-10-25','portable-ui-2026-10-24','server-readiness-2026-10-25','setup-coordinate-fix-2026-10-28',
 'storage-native-profiling-2026-10-26','storage-performance-campaign-2026-10-26','uneven-bank-placement-2026-10-25'
]
SKIP_PARTS={'node_modules','__pycache__','.generated','.cache','.pytest_cache','.venv','.git','build'}
def eligible(p):
 return not any(x in SKIP_PARTS for x in p.parts) and p.name not in {'.DS_Store','session.lock'} and not p.name.startswith('.env') and p.suffix not in {'.pem','.key','.p12','.pyc'}
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
assert not OUT.exists(),'Refuse to overwrite a preserved version'
OUT.mkdir();SOURCE.mkdir()
inputs={}
def preserve(path):
 source=ROOT/path
 candidates=[source] if source.is_file() else sorted(p for p in source.rglob('*') if p.is_file())
 for p in candidates:
  rel=p.relative_to(ROOT)
  if not eligible(rel):continue
  assert not p.is_symlink(),f'Review symlink before archiving: {rel}'
  data=p.read_bytes();digest=hashlib.sha256(data).hexdigest();target=SOURCE/rel
  target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
  assert sha(target)==digest;inputs[str(rel)]=digest

for path in ['server-addons','docs/server','structures','Bank','Gazeboo','SERVER_SETUP_GUIDE.md','MAP_AND_LOTTERY_HANDOFF.md','CONTINUE_BANK.md','CODEX_HANDOFF.md','AGENTS.md']:
 if (ROOT/path).exists():preserve(path)
for name in REVIEW_DIRS:
 if (ROOT/'reviews'/name).exists():preserve('reviews/'+name)
# Only the generic server launch wrapper is relevant here; no seed/biome/survey implementation.
for name in ['Dockerfile','entrypoint.sh','poc-server.properties']:
 preserve('src/seed_search/realm/bds_tools/'+name)

archives=OUT/'original-addon-archives';archives.mkdir()
originals={}
for p in sorted(Path('/Users/lucasraicu/Downloads/server-packs').iterdir()):
 if p.is_file() and p.suffix in {'.mcaddon','.mcpack','.zip'}:
  shutil.copy2(p,archives/p.name);originals[p.name]=sha(p);assert sha(archives/p.name)==originals[p.name]

active={category:json.loads((SERVER/'worlds/Civic Creative Day Test'/name).read_text()) for category,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]}
installed=[]
for category,entries in active.items():
 for entry in entries:
  folder='pack_'+entry['pack_id'];source=SERVER/category/folder;dest=OUT/'deployed-packs'/category/folder
  shutil.copytree(source,dest)
  files={str(p.relative_to(source)):sha(p) for p in source.rglob('*') if p.is_file()}
  for n,h in files.items():assert sha(dest/n)==h,n
  installed.append({'category':category,'uuid':entry['pack_id'],'version':entry['version'],'files':files})
assert len(installed)==19

# Capture context without live credentials/configuration or seed-search diffs.
status=subprocess.check_output(['git','status','--porcelain=v1'],cwd=ROOT,text=True)
(OUT/'WORKSPACE_STATUS.txt').write_text('\n'.join(line for line in status.splitlines() if any(s in line for s in ['server-addons/','docs/server/','structures/','Bank/','Gazeboo/','CODEX_HANDOFF.md','SERVER_SETUP_GUIDE.md']))+'\n')
changes=[]
old=json.loads((ROOT/'reviews/civic-admin-placement-2026-10-28/BUILD_RECEIPT.json').read_text())
for n,h in old['inputs'].items():
 p=ROOT/'server-addons/economy'/n
 if sha(p)!=h:changes.append({'path':str(p.relative_to(ROOT)),'deployedSourceSha256':h,'workspaceSha256':sha(p)})

# A consistent capture: changed inputs abort completion instead of silently mixing revisions.
changed=[n for n,h in inputs.items() if sha(ROOT/n)!=h]
assert not changed,'Source changed during preservation: '+str(changed)
manifest={'version':'1.26.52.3','capturedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitHead':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),'workspaceInputs':inputs,'originalAddonArchives':originals,'deployedPacks':installed,'workspaceVersusDeployedSource':changes,'sourceBuildStatus':'Historical auction certificate is stale for the newer32-pearl workspace change; no fresh PASS is claimed','plansStatus':'Teams/shelves preserved as plans; not implemented by this archive','seedAlgorithmCopied':False,'liveWorldDataCopied':False,'worldBackupsRemainExternal':True}
(OUT/'MANIFEST.json').write_text(json.dumps(manifest,indent=2)+'\n')
(OUT/'README.md').write_text('''# Preserved server framework — Bedrock1.26.52.3

This is an additive archive. Original working files and live worlds remain in their previous locations.

- `workspace-source/`: captured server addon source, tests, build tools, lockfiles, generated assets, original bank/gazebo structure materials, server documents, plans and relevant server verification evidence. Includes uncommitted/untracked work. No seed-search implementation was copied; the generic BDS launch wrapper retains its historical path for provenance.
- `deployed-packs/`: exact19installedpacks from the running Creative test server (economy1.0.7). This preserves the actual currently running artifacts separately from unreleased source.
- `original-addon-archives/`: original user-provided addon archives needed to reproduce vendor overlays.
- `MANIFEST.json`: per-file SHA256 inventories and source-versus-deployed differences. `WORKSPACE_STATUS.txt` records relevant dirty/untracked paths.

Latest source includes the approved32-pearl Day12auction change; deployed1.0.7still contains16. Its historical source-bound auction certificate is stale, so this archive does NOT claim the latest source can pass the packaging qualification gate unchanged. Preserve both states; renew evidence on the new target before deployment.

Teams, shelf storefronts and pending funding/reward work are preserved in their existing implementation/planning states. Presence of a plan does not mean the feature is implemented or qualified. Previously gated arena/power/audio/client acceptance remains gated/unverified where recorded.

Dependency caches, node_modules, bytecode, locks, private runtime configuration and live world/player databases are outside this source archive. Package lockfiles, original addon archives and external backup receipts are preserved. Existing paired world backups remain at their recorded external paths; never downgrade a world already opened by a newer engine. No files were moved, removed, committed or pushed by this preservation.

Treat this directory as frozen evidence. Use the1.26.60.6candidate directory for migration work and verify this manifest to detect accidental changes.
''')
print(json.dumps({'status':'PRESERVED','workspaceFiles':len(inputs),'originalAddonArchives':len(originals),'deployedPacks':len(installed),'deployedFiles':sum(len(p['files']) for p in installed),'sourceDifferences':changes},indent=2))
