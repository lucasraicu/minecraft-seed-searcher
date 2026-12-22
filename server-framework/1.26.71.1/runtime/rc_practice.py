"""Chain five native formats through stopped backups in a single disposable world."""
from pathlib import Path
import hashlib,shutil,json,sys
import integrated as suite
from integrated import BASE,R,D,E,paired,policy,clone,digest,dump,new_test
from rc_assemble import check
CASES=['casual1v1','casual2v2','ranked1v1','ranked2v2','ffa','restore']
def fingerprint():
    inputs=[*D.glob('arena_*service.ts'),*D.glob('arena_*fixture.js'),D/'native_support.ts',
            D/'build_integrated.mjs',Path(__file__),BASE/'runtime/integrated.py',
            BASE/'runtime/safety.py',BASE/'packages/rc-plain/files.json']
    for d in [E/'src',E/'config',E/'economy_bp',E/'economy_rp',E.parent/'compatibility/vendor']:
        for p in d.rglob('*'):
            if p.is_file() and E/'economy_bp/scripts' not in p.parents and str(p.relative_to(BASE)) not in policy.GENERATED_GATES:
                inputs.append(p)
    record={str(p.relative_to(BASE)):digest(p) for p in sorted(inputs)}
    return hashlib.sha256(json.dumps(record,sort_keys=True).encode()).hexdigest()
def staged(root):
    source=R/'paired/bankA'
    seed=json.loads((D/'RESULT_bank_setup_capture_bankA.json').read_text())
    assert seed['status']=='PASS' and digest(source/'paired_backup.json')==seed['pairedBackupManifestSha256']
    meta=paired.verify_backup(source)
    new_test(root)
    for d in ['worlds','behavior_packs','resource_packs','config']:
        if (root/d).exists():shutil.rmtree(root/d)
        clone(source/d,root/d)
    shutil.copyfile(source/'server.properties',root/'server.properties')
    assert all(digest(root/key)==h for key,h in policy.paired_files(meta).items())
    package=BASE/'packages/rc-plain'
    check(package)
    for kind,keys in [('behavior_packs',('0db9','3a50')),('resource_packs',('b17a','c99f'))]:
        activation=root/'worlds/Bedrock level'/('world_'+kind+'.json')
        rows=json.loads(activation.read_text())
        for key in keys:
            row,=[x for x in rows if x['pack_id'].startswith(key)]
            src=package/kind/('pack_'+row['pack_id'])
            dst=root/kind/src.name
            shutil.rmtree(dst)
            shutil.copytree(src,dst)
            row['version']=json.loads((src/'manifest.json').read_text())['header']['version']
        dump(activation,rows)
    scripts=next((root/'behavior_packs').glob('pack_0db99973-*/scripts'))
    entry=scripts/'grave.js'
    assert digest(entry)==digest(next((BASE/'packages/rc-plain/behavior_packs').glob('pack_0db99973-*/scripts/grave.js')))
    # Install the historical test-only owner choice handler inside the pack's scope.
    entry.write_bytes(entry.read_bytes()+b'\n'+(D/'arena_grave_fixture.js').read_bytes())
    pack=next((root/'behavior_packs').glob('pack_3a50d43c-*/'))
    m=json.loads((pack/'manifest.json').read_text())
    mod=next(m for m in m['modules'] if m['type']=='script')
    assert mod['entry']=='scripts/ct_claim_entry.js'
    mod['entry']='scripts/qualification.js'
    (pack/mod['entry']).write_text('import "./ct_claim_entry.js";\nimport "./audit.js";\n')
    shutil.copyfile(D/'arena_claim_fixture.js',pack/'scripts/audit.js')
    dump(pack/'manifest.json',m)
def run(prefix,start):
    assert prefix.isidentifier() and start in CASES
    suite.initial=staged
    sha=fingerprint()
    for idx in range(CASES.index(start),len(CASES)):
        case=CASES[idx]
        seed=prefix+CASES[idx-1] if idx else None
        phase='competitive_arena_restore' if case=='restore' else f'competitive_arena_{case}_capture'
        entry=D/(phase+'.ts')
        fn,args=('restoreArenaFormats',[sha]) if case=='restore' else ('captureArenaFormat',[case,sha])
        entry.write_text("import {"+fn+"} from './arena_entry_service.js';\n"+fn+'('+','.join(map(json.dumps,args))+');\n')
        assert fingerprint()==sha
        if seed:
            previous=next(D.glob(f'RESULT_competitive_arena_*_{seed}.json'))
            assert policy.read_result(previous,BASE)['receipt']['arenaImplementationSha256']==sha
        suite.run(phase,prefix+case,seed)
        assert ' ERROR' not in (R/'logs'/(prefix+case+'.log')).read_text()
if __name__=='__main__':run(*sys.argv[1:])
