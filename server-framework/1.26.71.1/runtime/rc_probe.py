"""Independent offline tests for the exact release candidates. Entry substitutions occur only in scratch."""
import json,os,subprocess as sp,shutil,sys
from probe import R,BASE,E,new_test,patch_level_dat,dump,digest
from rc_assemble import check,DEFAULT_WORLD
def run(phase,label,engine,variant,material='stone'):
    assert phase in ('immediate','trophy_native','trophy_restart') and label.isidentifier()
    assert variant in ('plain','heads') and engine in ('stock','endstone')
    root=R/'tests'/label;package=BASE/'packages'/('rc-'+variant)
    check(package);new_test(root)
    world=root/'worlds/Bedrock level';world.mkdir(parents=True)
    seed=R/'tests/local-stock/worlds/Bedrock level/level.dat'
    (world/'level.dat').write_bytes(patch_level_dat(seed.read_bytes(),dict(generator='flat',seed=12345,cheats=True,betaApis=True)))
    (root/'server.properties').write_text('level-name=Bedrock level\nlevel-type=FLAT\nlevel-seed=12345\nallow-cheats=true\nonline-mode=false\nallow-list=false\nview-distance=8\ntick-distance=4\ncontent-log-console-output-enabled=true\nmax-threads=4\n')
    for kind in ('behavior_packs','resource_packs'):
        name='world_'+kind+'.json'
        active=json.loads((package/'worlds'/DEFAULT_WORLD/name).read_text())
        for row in active:
            rel=kind+'/pack_'+row['pack_id'];shutil.copytree(package/rel,root/rel)
        dump(world/name,active)
    shutil.copytree(package/'config',root/'config',dirs_exist_ok=True)
    script=next((root/'behavior_packs').glob('pack_8f3b*/scripts/main.js'))
    if phase=='immediate':
        original=(E/'tools/bedrock/native_bank_safety.js').read_text()
        assert original.count('await wait(6);r.status=')==1
        assert material in ('stone','grass_block','red_concrete','blue_terracotta','deepslate_tiles','oak_log','pending')
        floor='magma' if material=='pending' else material
        original=original.replace('143 79 143 stone','143 79 143 '+floor).replace("r.grave.floor==='minecraft:stone'","r.grave.floor==='minecraft:"+('stone' if material=='pending' else floor)+"'")
        if material=='pending':
            original=original.replace('let g=graves[0];',"""let g=graves[0];
  check(g.location.x===125.5&&g.location.z===120.5&&d.getBlock(g.location).isAir,'unsafe placement');
  const saved=g.id;
  const itemsBefore=g.getComponent('minecraft:inventory').container;
  check([...Array(itemsBefore.size).keys()].some(i=>itemsBefore.getItem(i)?.amount===7),'custody missing');
  d.runCommand('setblock 120 79 100 stone');await wait(48);
  check(g.id===saved&&g.location.z===100.5&&d.getBlock(g.location).typeId.startsWith('effect99:'),'placement did not resume');
  r.resumedAfterBlock=true;""")
        entry=root/'immediate.js' 
        recovery=next((root/'behavior_packs').glob('pack_0db*/scripts/grave-recovery.js'))
        entry.write_text(original.replace('await wait(6);r.status=','r.status=').replace('../../../compatibility/vendor/grave/scripts/grave-recovery.js','./'+str(recovery.relative_to(root))))
        sp.run([E/'node_modules/esbuild/bin/esbuild',entry,'--bundle','--target=es2022','--format=esm','--external:@minecraft/*','--outfile='+str(script)],check=True)
    else:sp.run(['node',BASE/'runtime/rc_bundle.mjs',phase,script],check=True)
    for n in range(2 if phase=='trophy_restart' else 1):
        key=label+('_cold' if n else '')
        sp.run([sys.executable,'-B',BASE/'runtime/run_local.py',label,engine,key],env=dict(os.environ,DELAY='40'),check=True)
        log=R/'logs'/(key+'.log');raw=log.read_text()
        records=[json.JSONDecoder().raw_decode(line.split('[ECONOMY_RECEIPT]',1)[1])[0] for line in raw.splitlines() if '[ECONOMY_RECEIPT]' in line]
        assert len(records)==1,key
        receipt=records[0]
        dump(BASE/'verification'/(key+'.json'),dict(phase=phase,material=material if phase=='immediate' else None,variant=variant,engine=engine,sha256=digest(package/'files.json'),log=digest(log),bundle=digest(script),receipt=receipt,errors=raw.count(' ERROR')))
        print(key,receipt['status'],receipt.get('errors'),raw.count(' ERROR'))
        assert receipt['status']=='PASS' and ' ERROR' not in raw and 'FATAL' not in raw
        if phase=='trophy_restart':assert receipt['cold']==bool(n)
if __name__=='__main__':run(*sys.argv[1:])
