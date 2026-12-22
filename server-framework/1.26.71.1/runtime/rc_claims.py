"""Only disposable GameTest copies load the two pack-local test modules."""
from probe import R,BASE,digest,patch_level_dat,new_test,dump
from assemble import DEFAULT_WORLD
import json,sys,shutil,subprocess as sp,os

def run(label,engine,variant='rc-heads',extra=None):
    assert label.isidentifier() and engine in ('stock','endstone')
    assert extra in (None,'legacy')
    assert variant in ('rc-plain','rc-heads')
    package=BASE/'packages'/variant
    for p,h in json.loads((package/'files.json').read_text()).items():assert digest(package/p)==h
    root=R/'tests'/label
    new_test(root)
    world=root/'worlds/Bedrock level'
    world.mkdir(parents=True)
    seed=R/'tests/local-stock/worlds/Bedrock level/level.dat'
    (world/'level.dat').write_bytes(patch_level_dat(seed.read_bytes(),dict(generator='flat',seed=12345,cheats=True,betaApis=True)))
    (root/'server.properties').write_text('level-name=Bedrock level\nlevel-type=FLAT\nlevel-seed=12345\nallow-cheats=true\nonline-mode=false\nallow-list=false\nview-distance=8\ntick-distance=4\ncontent-log-console-output-enabled=true\nmax-threads=4\n')
    for kind in ('behavior_packs','resource_packs'):
        name='world_'+kind+'.json'
        rows=json.loads((package/'worlds'/DEFAULT_WORLD/name).read_text())
        active=[r for r in rows if r['pack_id'][:4] in {'8f3b','1c6e','0db9','b17a','3a50','c99f','3e82','a7f3','b8e4','c7d8','40c1','8ba3'}]
        for row in active:
            uid=row['pack_id']
            pack=root/kind/('pack_'+uid)
            shutil.copytree(package/pack.relative_to(root),pack)
            fixture={'8f3b':'rc_driver.js','3a50':'claim_fixture.js','b8e4':'advancement_fixture.js'}.get(uid[:4])
            if fixture:
                manifest=json.loads((pack/'manifest.json').read_text())
                script=next(m for m in manifest['modules'] if m['type']=='script')
                main='ct_claim_entry.js' if uid.startswith('3a50') else 'main.js'
                assert script['entry']=='scripts/'+main
                script['entry']='scripts/qualification.js'
                (pack/script['entry']).write_text('import "./'+main+'";\nimport "./'+fixture+'";\n')
                shutil.copyfile(BASE/'runtime'/fixture,pack/'scripts'/fixture)
                if extra=='legacy' and fixture=='claim_fixture.js':
                    shutil.copyfile(BASE/'runtime/legacy_claim.js',pack/'scripts/legacy_claim.js')
                    (pack/script['entry']).write_text('import "./'+main+'";\nimport "./legacy_claim.js";\nimport "./claim_fixture.js";\n')
                if uid.startswith('3a50'):
                    shutil.copyfile(BASE/'runtime/rc_policy.js',pack/'scripts/rc_policy.js')
                    with (pack/script['entry']).open('a') as f:f.write('import "./rc_policy.js";\n')
                dump(pack/'manifest.json',manifest)
        dump(world/name,active)
    if extra=='legacy':
        # Create the fixture before a cold start, so normal migration runs before any player joins.
        driver=next((root/'behavior_packs').glob('pack_8f3b*/scripts/rc_driver.js'))
        driver.write_text("import {system} from '@minecraft/server';system.runTimeout(()=>system.sendScriptEvent('qualification:legacyseed','seed'),20);")
        key=label+'_seed'
        sp.run([sys.executable,'-B',str(BASE/'runtime/run_local.py'),label,engine,key],env=dict(os.environ,DELAY='30'),check=True)
        seed_log=(R/'logs'/(key+'.log')).read_text()
        assert ' ERROR' not in seed_log and '[ECONOMY_RECEIPT]{"status":"PASS","phase":"seed","legacyIdMissing":true}' in seed_log
        shutil.copyfile(BASE/'runtime/rc_driver.js',driver)
    for phase in ('capture','restore'):
        key=label+'_'+phase
        sp.run([sys.executable,'-B',str(BASE/'runtime/run_local.py'),label,engine,key],env=dict(os.environ,DELAY='40'),check=True)
        log=R/'logs'/(key+'.log')
        lines=[l.split('[ECONOMY_RECEIPT]',1)[1] for l in log.read_text().splitlines() if '[ECONOMY_RECEIPT]' in l]
        assert len(lines)==1
        result=json.JSONDecoder().raw_decode(lines[0])[0]
        if extra=='legacy':
            events=[json.JSONDecoder().raw_decode(l.split('[CT_LEGACY]',1)[1])[0] for l in log.read_text().splitlines() if '[CT_LEGACY]' in l]
            assert len(events)==1 and events[0]['size']==[96,72] and events[0]['phase']==phase
            result['legacy']=events[0]
            result['legacyFixtureSha256']=digest(BASE/'runtime/legacy_claim.js')
            assert result['responses']['qualification:claims_ack']['evidence']['oversizeLegacy']['retainedCount']==1
        rows=[json.JSONDecoder().raw_decode(l.split('[CT_POLICY]',1)[1])[0] for l in log.read_text().splitlines() if '[CT_POLICY]' in l]
        assert len(rows)==1 and len(rows[0])==36
        result['policyCalls']=rows[0]
        for name,x,entity,tool,cancel in rows[0]:
            owner=name=='CTPlot' and result['owner']['actor']==result['owner']['saved']
            assert cancel==(x==161 and not owner and tool!='wheat'),(name,x,entity,tool,cancel)
        assert '[Central Town] Claim entity access unavailable' not in log.read_text()
        dump(BASE/'verification'/(key+'.json'),dict(receipt=result,engine=engine,serverSha256=digest(root/'bedrock_server'),logSha256=digest(log),packageSha256=digest(package/'files.json'),fixtures={p:digest(BASE/'runtime'/p) for p in ('rc_driver.js','rc_policy.js','claim_fixture.js','advancement_fixture.js')}))
        print(result['status'],result['errors'])
        assert result['status']=='PASS' and result['phase']==phase and ' ERROR' not in log.read_text()
if __name__=='__main__':run(*sys.argv[1:])
