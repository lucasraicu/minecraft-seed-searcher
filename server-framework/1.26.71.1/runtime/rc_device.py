"""Prepare two stopped, empty-allowlist device instances from sealed local inputs.
Never execute BDS, open ports, write real user details or reuse an existing folder.
"""
import json,os,shutil,zipfile
from pathlib import Path
from assemble import CONTROL,INV,DEFAULT_WORLD,verify_inventory
from native_check import LOCK
from probe import BASE,R,clone,digest,dump,tree
from release_check import verify

def prepare():
    if not __debug__:raise RuntimeError('Verification requires Python assertions')
    os.umask(0o077)
    assert verify_inventory(CONTROL,INV)['total_files']==858
    archives=BASE/'packages/device-rc'
    output=BASE/'packages/device-instances'
    raw=R/'dist71'
    assert digest(raw/'bedrock_server')==LOCK['bedrock_server_sha256']
    original=CONTROL/'worlds'/DEFAULT_WORLD
    assert original.is_dir() and (original/'db').is_dir() and not (raw/'worlds').exists()
    for src in [original,raw]:
        assert not src.is_symlink() and not any(f.is_symlink() for f in src.rglob('*'))
    expected=tree(original)
    output.mkdir()
    records={}
    for variant in ['plain','heads']:
        root=output/variant
        package=BASE/'packages'/('rc-'+variant)
        archive=archives/('Central-Town-1.26.71.1-'+variant+'.zip')
        assert digest(archive)+'  '+archive.name in (archives/'SHA256SUMS').read_text().splitlines()
        verify(archive,package)
        clone(raw,root)
        world=root/'worlds'/DEFAULT_WORLD
        world.parent.mkdir()
        clone(original,world)
        assert tree(world)==expected
        with zipfile.ZipFile(archive) as z:
            for path in z.namelist():
                if path.split('/')[0] in {'behavior_packs','resource_packs','worlds','config'}:
                    z.extract(path,root)
        for path,h in json.loads((package/'files.json').read_text()).items():
            if '/' in path:assert digest(root/path)==h,path
        assert all(digest(world/p)==h for p,h in expected.items() if p not in ('world_behavior_packs.json','world_resource_packs.json'))
        props=(CONTROL/'server.properties').read_text().splitlines()
        updates={'server-name':'Central Town Device '+variant,'online-mode':'true','allow-list':'true',
                 'white-list':'true','allow-cheats':'false','default-player-permission-level':'member',
                 'texturepack-required':'true','emit-server-telemetry':'false','enable-lan-visibility':'false',
                 'server-port':'19132','server-udp-ports':'19132','transport':'nethernet','server-public-ip':''}
        lines=[p for p in props if p.partition('=')[0].strip() not in updates]
        (root/'server.properties').write_text('\n'.join(lines+[k+'='+v for k,v in updates.items()])+'\n')
        for key in ('permissions','allowlist'):
            assert json.loads((root/(key+'.json')).read_text())==[]
        shutil.copyfile(BASE/'deployment/endstone.toml',root/'endstone.toml')
        (root/'version.txt').write_text('26.71\n')
        records[variant]=dict(archive=digest(archive),server=digest(root/'bedrock_server'),
            properties=digest(root/'server.properties'),endstone=digest(root/'endstone.toml'),
            level=digest(world/'level.dat'),allowlistEmpty=True,started=False)
    assert tree(original)==expected
    dump(output/'prepared.json',records)
    print('Prepared two offline copies',output)
if __name__=='__main__':prepare()
