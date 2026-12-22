"""Assemble only the sealed activation lists. Never overwrite an existing output."""
import json, hashlib, shutil, os, sys
from pathlib import Path
from verify_inventory import verify_inventory, DEFAULT_WORLD, CATEGORIES
from block_report import parse_jsonc
from probe import BASE, R, E, dump, digest, tree
C = E.parent/'compatibility'
INV = Path(os.getenv('REPO', BASE.parents[1]))/'docs/central-town-device-findings/BUILD58-PACK-INVENTORY.json'
CONTROL = R/'build58/bds/server'
# The source labels identify upstream versions. Only the local metadata revisions advance.
VERSIONS = {'3960504b':[2,2,5], '73f2c582':[2,2,5], '3a50d43c':[4,0,1],
            'c99fc491':[4,0,1], '3e821d0f':[4,1,1], 'a7f3c8e2':[4,1,1],
            '8f3b2a14':[1,3,5], '1c6e5d47':[1,3,14]}
SOURCE = {'3960504b': C/'dedicated/vcmc-server', '3e821d0f': C/'vendor/worldborder',
          '8f3b2a14':E/'economy_bp', '1c6e5d47':E/'economy_rp'}

def update(pack, uid, versions, comparison):
    key=uid[:8]
    path=pack/'manifest.json'
    raw=path.read_text()
    m=parse_jsonc(raw)
    version=versions[uid]
    if key in VERSIONS:
        if key in SOURCE:
            shutil.copyfile(SOURCE[key]/'manifest.json',path)
        else:
            # Preserve trailing author credits, scripts and all saved property names.
            suffix=raw[json.JSONDecoder().raw_decode(raw.lstrip())[1]+len(raw)-len(raw.lstrip()):]
            m['header'].update(version=version,min_engine_version=[1,26,71])
            for mod in m['modules']: mod['version']=version
            for d in m.get('dependencies') or []:
                if 'uuid' in d: d['version']=versions[d['uuid']]
                elif key=='3a50d43c':
                    d['version']={'@minecraft/server':'2.13.0-beta','@minecraft/server-ui':'2.5.0-beta'}[d['module_name']]
            path.write_text(json.dumps(m,indent=2)+suffix)
        if key=='8f3b2a14':
            shutil.copyfile(comparison or E/'economy_bp/scripts/main.js',pack/'scripts/main.js')
            for name, dest in [('bank-empty.mcstructure','bank_empty.mcstructure'),('bank-empty-manifest.json','bank-empty-manifest.json')]:
                assert digest(E/'generated'/name)==digest(pack/'structures/economy'/dest)
    m=parse_jsonc(path.read_text())
    assert m['header']['uuid']==uid and m['header']['version']==version, uid
    for d in m.get('dependencies') or []:
        if 'uuid' in d: assert d['version']==versions[d['uuid']],d
    return m

def assemble(out,comparison=None):
    baseline=verify_inventory(CONTROL,INV)
    versions={p['uuid']:VERSIONS.get(p['uuid'][:8],p['version']) for p in baseline['packs']}
    out.mkdir()
    world=out/'worlds'/DEFAULT_WORLD
    world.mkdir(parents=True)
    changes=[]
    for kind,file,count in CATEGORIES:
        rows=json.loads((CONTROL/'worlds'/DEFAULT_WORLD/file).read_text())
        for row in rows:
            uid=row['pack_id']
            row['version']=versions[uid]
            rel=Path(kind)/('pack_'+uid)
            shutil.copytree(CONTROL/rel,out/rel)
            m=update(out/rel,uid,versions,comparison)
            before,after=tree(CONTROL/rel),tree(out/rel)
            assert before.keys()==after.keys()
            for f in before:
                if before[f]!=after[f]:
                    assert uid[:8] in VERSIONS and (f=='manifest.json' or (uid.startswith('8f3b2a14') and f=='scripts/main.js'))
                    changes.append(dict(path=str(rel/f),old=before[f],new=after[f]))
            for mod in m['modules']:
                if mod['type']=='script' and uid[:8] in ('3960504b','8f3b2a14'):
                    grant=out/'config'/mod['uuid']
                    grant.mkdir(parents=True)
                    allowed=[d['module_name'] for d in m['dependencies'] if 'module_name' in d]
                    dump(grant/'permissions.json',{'allowed_modules':allowed})
        dump(world/file,rows)
    assert sum(c['path'].endswith('manifest.json') for c in changes)==8
    dump(out/'changes.json',changes)
    dump(out/'files.json',tree(out))
    print(len(changes),'pack file changes;',digest(out/'files.json'))

if __name__=='__main__': assemble(Path(sys.argv[1]))
