"""Exact task-scoped inspection/setup/check wrapper; never installs packages."""
from pathlib import Path
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[2]
BASE=Path(__file__).resolve().parent
ADDON=ROOT/'server-addons/economy'
sys.dont_write_bytecode=True

def load_codec():
    p=ADDON/'tools/packaging/nbt_codec.py'
    spec=importlib.util.spec_from_file_location('qualification_nbt_codec',p)
    module=importlib.util.module_from_spec(spec)
    sys.modules[spec.name]=module
    spec.loader.exec_module(module)
    return module

def runtime_check(action):
    """The immutable archive is baseline input. Only private task temp is extracted."""
    manifest=json.loads((BASE/'worker-runtime-manifest.json').read_text())
    archive=BASE/'worker-runtime.tar.xz'
    assert hashlib.sha256(archive.read_bytes()).hexdigest()==manifest['sha256']
    with tempfile.TemporaryDirectory(prefix='economy-worker-',dir=os.environ.get('TMPDIR')) as scratch:
        scratch=Path(scratch)
        with tarfile.open(archive,'r:xz') as tar:
            for member in tar.getmembers():
                name=Path(member.name)
                assert member.isfile() and not name.is_absolute() and '..' not in name.parts
                assert member.name=='bin/node' or member.name.startswith('node_modules/')
                dest=scratch/name
                dest.parent.mkdir(parents=True,exist_ok=True)
                with tar.extractfile(member) as src,dest.open('wb') as out:
                    shutil.copyfileobj(src,out)
                dest.chmod(member.mode & 0o777)
        # Check the current edited snapshot in a private shadow copy. All compiler,
        # test and dependency output lives under the task's existing private TMPDIR,
        # avoiding shared node_modules write ownership between independent workers.
        project=scratch/'project'
        project.mkdir()
        names=subprocess.check_output(['git','ls-files','-z','--cached','--others','--exclude-standard'],cwd=ROOT).split(b'\0')
        for encoded in sorted(set(names)):
            if not encoded:continue
            name=Path(encoded.decode())
            if name.name=='worker-runtime.tar.xz' or str(name).startswith(('ynDq7JzwyMU=/','Gazeboo/')):continue
            source=ROOT/name
            if not source.exists():continue
            assert source.is_file() and not source.is_symlink(),str(source)
            if source.stat().st_size>16*1024*1024:continue
            target=project/name
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(source,target)
        addon=project/'server-addons/economy'
        (addon/'node_modules').symlink_to(scratch/'node_modules',target_is_directory=True)
        node=Path(manifest['node_runtime_path'])
        assert hashlib.sha256(node.read_bytes()).hexdigest()==manifest['node_runtime_sha256']
        assert not os.stat(node).st_mode & 0o222,'Prepared runtime must be read-only'
        env=dict(os.environ,PATH=str(node.parent)+os.pathsep+os.environ.get('PATH',''),PYTHONDONTWRITEBYTECODE='1')
        try:
            if action=='smoke':
                script="""const fs=require('fs'); const ts=require('./server-addons/economy/node_modules/typescript'); const es=require('./server-addons/economy/node_modules/esbuild'); es.transformSync('const x: number = 1',{loader:'ts'}); for(const p of ['server','server-ui']) {const d='./server-addons/economy/node_modules/@minecraft/'+p; if(!fs.existsSync(d+'/index.d.ts')) throw Error('SDK declarations missing');} console.log(JSON.stringify({node:process.version,typescript:ts.version,esbuild:es.version,SDK:'declarations readable',nativeEsbuild:'executed'}));"""
                argv=[str(node),'-e',script]
            elif action in ['core','runtime','bank','gameplay']:
                argv=[str(node),str(addon/'tools'/f'{action}_check.mjs')]
            elif action in ['typecheck','test','build','validate:pack','package','verify:dist']:
                argv=[str(node),str(addon/'tools/check.mjs'),action]
            elif action=='qualification-js':
                tests=sorted((addon/'tests/qualification').glob('*_test.mjs'))
                assert tests,'Missing actual qualification JavaScript tests'
                argv=[str(node),'--test',*[str(p) for p in tests]]
            elif action=='compat':
                folder=project/'server-addons/compatibility/tests'
                tests=sorted(set(folder.glob('*_test.mjs')) | set(folder.glob('*.test.js')))
                assert tests
                argv=[str(node),'--test',*[str(p) for p in tests]]
            elif action=='landclaim-bank':
                tests=[project/'server-addons/compatibility/vendor/landclaim/tests/bank_access_policy.test.js']
                argv=[str(node),'--test',*[str(p) for p in tests]]
            elif action=='stalker':
                folder=project/'server-addons/compatibility/tests'
                tests=[folder/n for n in ['stalker_persistence.test.js','milestone_producers.test.js','stalker_eye_contact_test.mjs']]
                assert all(p.is_file() for p in tests)
                argv=[str(node),'--test',*[str(p) for p in tests]]
            elif action=='grave':
                folder=project/'server-addons/compatibility/tests'
                tests=[folder/n for n in ['grave_owner_test.mjs','grave_navigation_test.mjs','grave_key_milestone_test.mjs']]
                assert all(p.is_file() for p in tests)
                argv=[str(node),'--test',*[str(p) for p in tests]]
            elif action in ['build-persistence-probe','build-cow-probe','build-selected-cow']:
                entry=addon/('tools/qualification/selected_runtime_entry.mjs' if action=='build-selected-cow' else ('tools/bedrock/cow_persistence_probe.js' if action=='build-cow-probe' else 'tools/bedrock/persistence_envelope_probe.js'))
                outfile=ROOT/'server-addons/economy/src/core/cow_runtime.mjs' if action=='build-selected-cow' else BASE/('cow_probe_bundle.js' if action=='build-cow-probe' else 'persistence_probe_bundle.js')
                script="const es=require('./server-addons/economy/node_modules/esbuild'); es.buildSync({entryPoints:[process.argv[1]],outfile:process.argv[2],bundle:true,format:'esm',target:'es2020',external:['@minecraft/server']});"
                argv=[str(node),'-e',script,str(entry),str(outfile)]
            else:raise ValueError(action)
            return subprocess.run(argv,cwd=project,env=env,timeout=180).returncode
        finally:
            pass # TemporaryDirectory removes all generated artifacts on every exit.

def main():
    action=sys.argv[1]
    if action=='geometry-smoke':
        codec=load_codec()
        spec=importlib.util.spec_from_file_location('qualification_prepare_bank',ADDON/'tools/prepare_bank.py')
        bank=importlib.util.module_from_spec(spec)
        sys.modules[spec.name]=bank
        spec.loader.exec_module(bank)
        raw=(ADDON/'economy_bp/structures/bank.mcstructure').read_bytes()
        candidate,origin,_=bank.parse_candidate_and_derive_origin(bank.dechunk_raw_bytes(raw))
        codec.NBTReader(bank.reconstruct_asset(candidate,origin)).parse_root(strict_eof=True)
        for p in [ROOT/'structures/world_map_monument.mcstructure',ROOT/'structures/lottery_final.mcstructure']:
            codec.NBTReader(p.read_bytes()).parse_root(strict_eof=True)
        print('PASS: stdlib + strict NBT inputs readable; no generated files written')
        return 0
    if action=='geometry':
        folder=ADDON/'tests/qualification'
        tests=unittest.defaultTestLoader.discover(str(folder),pattern='test_geometry*.py')
        assert tests.countTestCases()>0
        return 0 if unittest.TextTestRunner(verbosity=2).run(tests).wasSuccessful() else 1
    if action=='template-runtime-tests':
        folder=ADDON/'tests/packaging'
        suite=unittest.TestSuite()
        for pattern in ['lobby_remodel_test.py','runtime_bank_template_test.py']:
            suite.addTests(unittest.defaultTestLoader.discover(str(folder),pattern=pattern))
        assert suite.countTestCases()>0
        return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1
    if action=='cow-runner-smoke':
        source=BASE/'run_native_probe.py'
        compile(source.read_text(),str(source),'exec')
        print('PASS: Python stdlib runner syntax; no servers or generated files')
        return 0
    if action=='cow-runner-tests':
        folder=ADDON/'tests/qualification'
        tests=unittest.defaultTestLoader.discover(str(folder),pattern='test_cow_runner.py')
        assert tests.countTestCases()>0
        return 0 if unittest.TextTestRunner(verbosity=2).run(tests).wasSuccessful() else 1
    if action=='template-candidate-prepare':
        return subprocess.call([sys.executable,str(ADDON/'tools/prepare_bank.py'),'--prepare-remodeled'],cwd=ROOT)
    if action=='sdk-protection-inspect':
        with tarfile.open(BASE/'worker-runtime.tar.xz','r:xz') as archive:
            member=next(m for m in archive.getmembers() if m.name.endswith('@minecraft/server/index.d.ts'))
            lines=archive.extractfile(member).read().decode().splitlines()
            hits=set()
            for i,line in enumerate(lines):
                if any(t in line for t in ['class WorldBeforeEvents','class ItemUseBeforeEvent','class PlayerInteractWithBlockBeforeEvent','class ExplosionBeforeEvent','itemUseOn:','readonly itemUse:', 'setImpactedBlocks(', 'doDayLightCycle:']):
                    hits.update(range(max(0,i-3),min(len(lines),i+45)))
            for i in sorted(hits):print(f'@minecraft/server/index.d.ts:{i+1}: {lines[i]}')
        return 0
    if action=='financial-inspect':
        count=0
        for name in ['engine.ts','storage.ts','ledger.ts','types.ts','ports.ts','registered_storage.ts']:
            p=ADDON/'src/core'/name
            for line_no,line in enumerate(p.read_text().splitlines(),1):
                if any(token in line for token in ['public ','export interface','export type','schemaVersion','OperationType','enum ']):
                    print(f'{p.relative_to(ROOT)}:{line_no}: {line[:240]}')
                    count+=1
                    if count>=200:return 0
        return 0
    if action in ('bank-policy-inspect','daily-inspect','template-inspect'):
        groups={
            'bank-policy-inspect':([ADDON/'src/runtime/bank.ts',ADDON/'src/runtime/bank_protection_bridge.ts',ROOT/'server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js',ROOT/'server-addons/compatibility/vendor/landclaim/scripts/protection-manager.js'],['beforeEvents','runInterval','teleport','itemUse','staff','cancel','bank','explosion']),
            'daily-inspect':([ADDON/'src/gameplay/advancements.ts',ADDON/'src/core/ledger.ts',ADDON/'src/core/engine.ts',ADDON/'src/runtime/platform.ts'],['getDay','getTime','runInterval','getLeaderboard','getLedger','Invariant','isFrozen','install','constructor']),
            'template-inspect':([ADDON/'tools/prepare_bank.py',ADDON/'tools/packaging/bank_template.py',ADDON/'tools/packaging/lobby_remodel.py',ADDON/'tools/packaging/build.py'],['bank_empty','template','manifest','prepare','validate','generated','structureHash'])}
        paths,tokens=groups[action];count=0
        for p in paths:
            if not p.exists():continue
            for line_no,line in enumerate(p.read_text().splitlines(),1):
                if any(token in line for token in tokens):
                    print(f'{p.relative_to(ROOT)}:{line_no}: {line[:230]}')
                    count+=1
                    if count>=180:return 0
        return 0
    if action=='lobby-template':
        folder=ADDON/'tests/packaging'
        tests=unittest.defaultTestLoader.discover(str(folder),pattern='lobby_remodel_test.py')
        assert tests.countTestCases()>0
        return 0 if unittest.TextTestRunner(verbosity=2).run(tests).wasSuccessful() else 1
    if action=='board-assets-smoke':
        for name in ['economy_bp/blocks/market_stall.json','economy_rp/blocks.json',
                     'economy_rp/textures/terrain_texture.json']:
            assert isinstance(json.loads((ADDON/name).read_text()),dict)
        assert (ADDON/'economy_rp/texts/en_US.lang').is_file()
        print('PASS: stdlib, existing block/atlas/language asset inputs readable')
        return 0
    if action=='board-assets':
        tests=unittest.defaultTestLoader.discover(str(ADDON/'tests/packaging'),pattern='board_assets_test.py')
        assert tests.countTestCases()>0
        return 0 if unittest.TextTestRunner(verbosity=2).run(tests).wasSuccessful() else 1
    if action=='board-probe-syntax':
        import ast
        path=BASE/'run_native_probe.py'
        ast.parse(path.read_text())
        script=(ADDON/'tools/bedrock/board_fixture_probe.js').read_text()
        for token in ['[ECONOMY_RECEIPT]','economy:market_board','economy:wealth_board','economy:job_board','economy:lottery_terminal']:
            assert token in script,token
        assert "'boards'" in path.read_text()
        print('PASS: runner Python syntax and four-fixture probe contract; no native run performed')
        return 0
    if action=='handoff-smoke':
        expected=json.loads((BASE/'HANDOFF_ARCHIVE_EXPECTATION.json').read_text())
        assert hashlib.sha256((ROOT/'CODEX_HANDOFF.md').read_bytes()).hexdigest()==expected['sha256']
        print('PASS: exact handoff baseline and archival destination prepared')
        return 0
    if action=='handoff-archive':
        expected=json.loads((BASE/'HANDOFF_ARCHIVE_EXPECTATION.json').read_text())
        raw=(ROOT/'CODEX_HANDOFF.md').read_bytes()
        assert hashlib.sha256(raw).hexdigest()==expected['sha256']
        target=BASE/'CODEX_HANDOFF_ARCHIVE_2026-10-25.md'
        with target.open('xb') as output:output.write(raw)
        print('PASS: original handoff archived byte-for-byte before condensation')
        return 0
    if action=='handoff-check':
        expected=json.loads((BASE/'HANDOFF_ARCHIVE_EXPECTATION.json').read_text())
        archive=BASE/'CODEX_HANDOFF_ARCHIVE_2026-10-25.md'
        assert hashlib.sha256(archive.read_bytes()).hexdigest()==expected['sha256']
        raw=(ROOT/'CODEX_HANDOFF.md').read_bytes();text=raw.decode()
        assert 2500<len(raw)<14000
        for letter in 'ABCDEFGHIJ':assert f'## {letter}.' in text
        for token in ['fea140d28cd8','e130870e1b16','d913c8aac3d1','181','18','9','COW_NATIVE_DIAGNOSTIC_FINDINGS.json','CODEX_HANDOFF_ARCHIVE_2026-10-25.md','approved']:
            assert token in text,token
        print(json.dumps({'bytes':len(raw),'archive_sha256':expected['sha256'],'checks':'handoff structure and archived history only'}))
        return 0
    if action=='lobby-inspect':
        for folder in [BASE,ADDON/'tools/packaging',ADDON/'tests/packaging']:
            print(str(folder.relative_to(ROOT)))
            for p in sorted(folder.iterdir()):
                if p.is_file():print(p.name)
        return 0
    if action=='inspect':
        for folder in [ADDON/'src/core',ADDON/'src/runtime',ADDON/'tools/bedrock']:
            print(str(folder.relative_to(ROOT)))
            for p in sorted(folder.iterdir()):
                if p.is_file():print(p.name)
        print('Native snapshot file reads are allowed; use only supplied command wrappers for terminal execution.')
        return 0
    if action=='cow-inspect':
        tokens=['JSON.','checksum','utf8','clone','segment','serialize','encode','loadShard','saveShard','commit','function ','export ','econ_ret','ret_0','manifestId']
        count=0
        envelope=ADDON/'tools/qualification/persistence_envelope.mjs'
        for line_no,line in enumerate(envelope.read_text().splitlines(),1):
            if any(token in line for token in ['econ_ret','ret_0','manifestId','returnManifests']):
                print(f'{envelope.relative_to(ROOT)}:{line_no}: {line[:260]}')
        for name in ['tree.mjs','segmentation.mjs','publication.mjs','gateway.mjs','keys.mjs','workflows.mjs']:
            p=ADDON/'tools/qualification/cow'/name
            for line_no,line in enumerate(p.read_text().splitlines(),1):
                if any(token in line for token in tokens):
                    print(f'{p.relative_to(ROOT)}:{line_no}: {line[:260]}')
                    count+=1
                    if count>=450:return 0
        return 0
    if action=='vendor-inspect':
        tokens=['stalker_eye_contact','grave_key_release','confirmed','ba:ready','installVendor','onCompleted']
        count=0
        for folder in [ADDON/'src/gameplay',ADDON/'tests/gameplay',ROOT/'server-addons/compatibility/vendor/grave/scripts',ROOT/'server-addons/compatibility/vendor/stalkers/scripts']:
            for p in sorted(folder.iterdir()):
                if p.suffix not in ('.ts','.js'):continue
                for line_no,line in enumerate(p.read_text().splitlines(),1):
                    if any(token in line for token in tokens):
                        print(f'{p.relative_to(ROOT)}:{line_no}: {line[:240]}')
                        count+=1
                        if count>=160:return 0
        return 0
    if action=='column-inspect':
        tokens=['validateAuthenticatedAccountId','ReadonlyColumnBindings','PlayerStorageColumns']
        count=0
        for folder in [ADDON/'src',ADDON/'tests/core']:
            for p in sorted(folder.rglob('*.ts')):
                for line_no,line in enumerate(p.read_text().splitlines(),1):
                    if any(token in line for token in tokens):
                        print(f'{p.relative_to(ROOT)}:{line_no}: {line[:200]}')
                        count+=1
                        if count>=100:return 0
        return 0
    if action=='persistence-inspect':
        for name in ['server-addons/economy/src/core/storage.ts','server-addons/economy/tools/bedrock/harness.py']:
            p=ROOT/name
            print(name)
            for i,line in enumerate(p.read_text().splitlines(),1):
                if name.endswith('storage.ts') and (i<=130 or 'save' in line or 'checksum' in line or 'generation' in line):print(f'{i}: {line}')
                if name.endswith('harness.py') and (i<=35 or 266<=i<=300):print(f'{i}: {line}')
        return 0
    if action=='compat-python-smoke':
        spec=importlib.util.spec_from_file_location('qualification_compat_build',ROOT/'server-addons/compatibility/build.py')
        mod=importlib.util.module_from_spec(spec)
        sys.modules[spec.name]=mod
        spec.loader.exec_module(mod)
        assert callable(mod.overlay_archive_data)
        print('PASS: compatibility builder and Python stdlib available')
        return 0
    if action=='cow-doc-smoke':
        assert (BASE/'COW_ARCHITECTURE_BRIEF.md').is_file()
        findings=json.loads((BASE/'PERSISTENCE_NATIVE_FINDINGS.json').read_text())
        assert findings['qualification']=='FAIL' and findings['requiresArchitectureReview']
        print('PASS: stdlib and measured native failure inputs ready')
        return 0
    if action=='cow-docs':
        p=BASE/'PERSISTENCE_ARCHITECTURE_AMENDMENT.md'
        raw=p.read_bytes();text=raw.decode()
        assert 3000<len(raw)<24000,(p,len(raw))
        assert text.startswith('# ')
        for token in ['C + J + L + B','25','50','256','CURRENT','PREVIOUS','AMBIGUOUS','econ_sale','20','approval']:
            assert token in text,token
        print(json.dumps({'path':str(p.relative_to(ROOT)),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'checks':'structural only; no architecture/native acceptance implied'}))
        return 0
    if action=='guide-smoke':
        for name in ['SERVER_SETUP_GUIDE.md','server-addons/compatibility/dedicated/vcmc-server/manifest.json','server-addons/compatibility/dedicated/SOURCE.json']:
            assert (ROOT/name).is_file()
        print('PASS: setup guide and selected dedicated variant inputs readable')
        return 0
    if action=='guide-inspect':
        for name in ['server-addons/compatibility/dedicated/vcmc-server/manifest.json',
                     'server-addons/compatibility/dedicated/SOURCE.json',
                     'server-addons/economy/economy_bp/manifest.json',
                     'server-addons/economy/economy_rp/manifest.json']:
            p=ROOT/name
            print(name)
            print(json.dumps(json.loads(p.read_text()),indent=2))
        return 0
    if action=='guide-check':
        p=ROOT/'SERVER_SETUP_GUIDE.md';text=p.read_text()
        for bad in ['tar -a -c -f','tar -czf "$BACKUP_DIR/$ARCHIVE_NAME" worlds/world','VCMC World companion linking']:
            assert bad not in text,bad
        for token in ['Server','behavior_packs','resource_packs','stopped','SHA-256','restore','phone','iPad']:
            assert token in text,token
        print(json.dumps({'path':'SERVER_SETUP_GUIDE.md','sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'checks':'documentation consistency only; no server backup or release performed'}))
        return 0
    if action=='compat-python':
        tests=unittest.defaultTestLoader.discover(str(ROOT/'server-addons/compatibility/tests'),pattern='test_*.py')
        assert tests.countTestCases()>0
        return 0 if unittest.TextTestRunner(verbosity=2).run(tests).wasSuccessful() else 1
    return runtime_check(action)

if __name__=='__main__':raise SystemExit(main())
