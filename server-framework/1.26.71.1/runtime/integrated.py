"""Run source-bound GameTest probes in isolated, stopped-copy test worlds only."""
import json, os, shutil, sys, subprocess as sp
from pathlib import Path
from probe import BASE,R,E,digest,tree,dump,clone,patch_level_dat,new_test
from assemble import DEFAULT_WORLD
D=BASE/'source/reviews/competitive-survival-2026-10-28'
P=BASE/'packages/base'
sys.path[:0]=[str(E/'tools'),str(D.parent/'colosseum-fix-implementation-2026-10-26')]
import generate_competitive_qualification as policy
import stopped_native_backup as paired
def initial(root):
    new_test(root)
    world=root/'worlds/Bedrock level'
    world.mkdir(parents=True)
    original=R/'tests/local-stock/worlds/Bedrock level/level.dat'
    (world/'level.dat').write_bytes(patch_level_dat(original.read_bytes(),dict(generator='flat',seed=12345,cheats=True,betaApis=True,defaultPermission='operator')))
    (root/'server.properties').write_text('level-name=Bedrock level\nlevel-type=FLAT\nlevel-seed=12345\nallow-cheats=true\ndefault-player-permission-level=operator\nonline-mode=false\nallow-list=false\nview-distance=8\ntick-distance=4\ncontent-log-console-output-enabled=true\nmax-threads=4\n')
    for kind in policy.PACK_ROOTS:
        f='world_'+kind[:-1]+'.json'
        rows=json.loads((P/'worlds'/DEFAULT_WORLD/f).read_text())
        active=[r for r in rows if r['pack_id'][:4] in ('8f3b','1c6e','0db9','b17a','3a50','c99f')]
        for r in active:
            name='pack_'+r['pack_id']
            dest=root/kind/('economy_probe' if name.startswith('pack_8f3b') else name)
            shutil.copytree(P/kind/name,dest)
            if dest.name=='economy_probe':
                m=json.loads((dest/'manifest.json').read_text())
                for mod in m['modules']:
                    if mod['type']=='script':mod['entry']='scripts/probe.js'
                dump(dest/'manifest.json',m)
                (dest/'scripts/main.js').unlink()
        dump(world/f,active)
def hashes(root):
    return {str(Path(d)/f):h for d in policy.PACK_ROOTS for f,h in tree(root/d).items()}
def run(phase,label,seed=None):
    assert label.isidentifier() and phase.isidentifier() and (not seed or seed.isidentifier())
    image=json.loads((BASE/'runtime/IMAGE.json').read_text())
    assert sp.check_output(['docker','image','inspect','--format','{{.Id}}',image['name']],text=True).strip()==image['id']
    build='build_probe.mjs' if phase.startswith('bank_setup') else 'build_integrated.mjs'
    sp.run(['node',D/build,phase],check=True)
    source=D/('SOURCE_'+phase+'.json')
    script=D/(phase+'.js')
    info=json.loads(source.read_text())
    assert digest(script)==info['bundleSha256']
    inputs=dict(info['inputs'])
    for p in (source,script):inputs[str(p.relative_to(BASE))]=digest(p)
    for p,h in inputs.items():assert digest(BASE/p)==h,p
    root=R/'tests'/label
    result=dict(inputs=inputs,nativeSourceManifest=str(source.relative_to(BASE)),nativeProbePath=policy.NATIVE_PROBE,imagePinned=image,bundleSha256=digest(script),excludedGeneratedGates=info['excludedGeneratedGates'])
    if seed:
        capture=next(D.glob('RESULT_*_'+seed+'.json'))
        old=json.loads(capture.read_text())
        backup=R/'paired'/seed
        assert str(backup)==old['pairedBackupPath']
        meta=paired.verify_backup(backup)
        new_test(root)
        for d in ['worlds','behavior_packs','resource_packs','config']:
            if (root/d).exists():shutil.rmtree(root/d)
            clone(backup/d,root/d)
        shutil.copyfile(backup/'server.properties',root/'server.properties')
        restored=policy.paired_files(meta)
        assert all(digest(root/p)==h for p,h in restored.items())
        result.update(restoredFileHashes=restored,restoredBackupPath=str(backup),restoredBackupManifestSha256=digest(backup/'paired_backup.json'),pairedCaptureResult=str(capture.relative_to(BASE)))
    else:initial(root)
    shutil.copyfile(script,root/policy.NATIVE_PROBE)
    result['stagedPackHashes']=hashes(root)
    if seed:policy.verify_paired_execution(old,result,meta)
    sp.run([sys.executable,'-B',BASE/'runtime/run_local.py',label,'stock',label],env=dict(os.environ,DELAY='135'),check=True)
    log=R/'logs'/(label+'.log')
    markers=[l.split('[ECONOMY_RECEIPT]',1)[1].strip() for l in log.read_text().splitlines() if '[ECONOMY_RECEIPT]' in l and '{' in l]
    assert len(markers)==1, label
    receipt=json.JSONDecoder().raw_decode(markers[0])[0]
    result.update(receipt=receipt,status=receipt['status'],errors=receipt['errors'],logSha256=digest(log),serverSha256=digest(root/'bedrock_server'))
    if receipt['status']=='PASS' and not phase.endswith('_restore'):
        backup=R/'paired'/label
        backup.mkdir(parents=True)
        for d in ['worlds','behavior_packs','resource_packs','config','server.properties']:clone(root/d,backup/d)
        files=tree(backup)
        assert all(digest(root/p)==h for p,h in files.items())
        assert hashes(backup)==result['stagedPackHashes']
        dump(backup/'paired_backup.json',dict(status='STOPPED_PAIRED_BACKUP',exitCode=0,resourcePacksIncluded=True,files=[dict(path=p,sha256=h) for p,h in files.items()]))
        paired.verify_backup(backup)
        result.update(pairedBackupPath=str(backup),pairedBackupManifestSha256=digest(backup/'paired_backup.json'))
        receipt['checks']['nativeStoppedPairedCapture']=True
    out=D/f'RESULT_{phase}_{label}.json'
    dump(out,result)
    print(label,receipt['status'],receipt['errors'],list(receipt['checks'])[-4:])
    assert receipt['status']=='PASS'
    if phase.startswith('competitive_'):policy.read_result(out,BASE)
if __name__=='__main__':run(*sys.argv[1:])
