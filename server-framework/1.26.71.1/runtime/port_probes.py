"""Matched, offline native controls using the archived and candidate pack bindings."""
from pathlib import Path
import json,sys,subprocess as sp,shutil,os
from probe import BASE,R,E,D,clone,dump,digest,patch_level_dat
from assemble import CONTROL,DEFAULT_WORLD
def run(phase,label,engine,variant='base'):
    assert variant=='base' or (variant=='safety' and engine!='old') or (phase=='interactions' and engine!='old' and variant in ('magma','trace','placement'))
    assert label.isidentifier() and engine in ['old','stock','endstone']
    assert phase in ['bankdeath','remaining_powers','arena','interactions','blocks','stacks','bank_unload','bank_safety','grave','surveyor']
    root=R/'tests'/label
    old=engine=='old'
    clone(CONTROL if old else R/'dist71',root)
    (root/'.disposable').touch()
    original=CONTROL if old else BASE/('packages/safety-2' if variant=='safety' else 'packages/base')
    if variant=='safety':
        for path,sha in json.loads((original/'files.json').read_text()).items():
            assert digest(original/path)==sha
    world=root/'worlds/Bedrock level'
    world.mkdir(parents=True,exist_ok=False)
    seed=CONTROL/'worlds'/DEFAULT_WORLD/'level.dat' if old else R/'tests/local-stock/worlds/Bedrock level/level.dat'
    (world/'level.dat').write_bytes(patch_level_dat(seed.read_bytes(),dict(generator='flat',seed=12345,cheats=True,betaApis=True)))
    (root/'server.properties').write_text('level-name=Bedrock level\nlevel-type=FLAT\nlevel-seed=12345\nallow-cheats=true\nonline-mode=false\nallow-list=false\nview-distance=8\ntick-distance=4\ncontent-log-console-output-enabled=true\nmax-threads=4\n')
    for kind in ('behavior_packs','resource_packs'):
        name='world_'+kind+'.json'
        rows=json.loads((original/'worlds'/DEFAULT_WORLD/name).read_text())
        include=['8f3b','1c6e','0db9','b17a']
        if phase in ('bankdeath','bank_unload','bank_safety','interactions','blocks','surveyor'):include.extend(['3a50','c99f','3e82','a7f3','b8e4','c7d8'])
        active=[r for r in rows if r['pack_id'][:4] in include]
        for a in active:
            p=Path(kind)/('pack_'+a['pack_id'])
            if not old:shutil.copytree(original/p,root/p)
            if a['pack_id'].startswith('8f3b'):
                # Replace only the entry point in this isolated probe copy. No Economy startup here.
                script=D/(phase+'_bundle.js')
                info=json.loads((D/('SOURCE_'+phase+'.json')).read_text())
                assert digest(script)==info['bundleSha256']
                for file,h in info['inputs'].items():assert digest(BASE/'source'/file)==h
                shutil.copyfile(script,root/p/'scripts/main.js')
        dump(world/name,active)
    if variant in ('magma','trace','placement'):
        from border_trial import guard
        guard(root)
        if variant in ('trace','placement'):
            from border_trial import trace
            trace(root,variant=='placement')
    sp.run([sys.executable,'-B',str(BASE/'runtime/run_local.py'),label,engine,label],env=dict(os.environ,DELAY='120' if phase=='blocks' else '65'),check=True)
    log=R/'logs'/(label+'.log')
    markers=[l.split('[ECONOMY_RECEIPT]',1)[1].strip() for l in log.read_text().splitlines() if '[ECONOMY_RECEIPT]' in l and '{' in l]
    assert len(markers)==1
    receipt=json.JSONDecoder().raw_decode(markers[0])[0]
    dump(BASE/'verification'/(label+'.json'),dict(phase=phase,variant=variant,serverSha256=digest(root/'bedrock_server'),logSha256=digest(log),bundleSha256=digest(script),receipt=receipt))
    print(label,receipt['status'],receipt.get('errors'))
    assert receipt['status']=='PASS'
    if variant=='safety': assert ' ERROR' not in log.read_text(), 'BDS emitted an error'
if __name__=='__main__':run(*sys.argv[1:])
