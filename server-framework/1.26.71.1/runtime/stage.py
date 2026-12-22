"""Create a new, offline-only test server. Inputs are never run in place."""
import sys, shutil, re, json
from pathlib import Path
from assemble import CONTROL, DEFAULT_WORLD, R, digest
from probe import new_test, clone, patch_level_dat

def stage(package, name, kind):
    assert name.replace('-','').isalnum() and kind in ('fresh','converted','control')
    server=R/'tests'/name
    if kind!='control':
        for path,sha in json.loads((package/'files.json').read_text()).items():
            assert (package/path).resolve().is_relative_to(package.resolve()) and digest(package/path)==sha
    new_test(server,kind=='control')
    world=server/'worlds'/DEFAULT_WORLD
    if kind=='converted':
        world.parent.mkdir(exist_ok=True)
        clone(CONTROL/'worlds'/DEFAULT_WORLD,world)
    if kind=='fresh':
        world.mkdir(parents=True)
        seed=R/'tests/local-stock/worlds/Bedrock level/level.dat'
        (world/'level.dat').write_bytes(patch_level_dat(seed.read_bytes(),dict(generator='flat',seed=12345,cheats=False,betaApis=True)))
    if kind!='control':
        for d in ['behavior_packs','resource_packs','config','worlds']:
            shutil.copytree(package/d,server/d,dirs_exist_ok=True)
    props=(CONTROL/'server.properties').read_text()
    props=re.sub('(?m)^(online-mode|allow-list|white-list)=true',r'\1=false',props)
    (server/'server.properties').write_text(props)

if __name__=='__main__': stage(Path(sys.argv[1]),*sys.argv[2:])
