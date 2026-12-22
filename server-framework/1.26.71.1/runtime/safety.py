"""Versioned local safety overlays. Retain original trees and all previous evidence."""
import json,sys
from pathlib import Path
from assemble import assemble,CONTROL,DEFAULT_WORLD,CATEGORIES
from probe import BASE,R,digest,dump,tree
from block_report import parse_jsonc
from border_trial import guard

def replace_one(path, old, new):
    blob=path.read_bytes()
    if blob.count(old)!=1:raise ValueError(f'Unexpected source in {path.name}')
    path.write_bytes(blob.replace(old,new))

def grave(root):
    scripts=next((root/'behavior_packs').glob('pack_0db99973-*/scripts'))
    for file in ['combat-log-port.js','grave.js']:
        if digest(scripts/file)!=digest(CONTROL/(scripts/file).relative_to(root)):
            raise ValueError('Unreviewed Grave script: '+file)
    # Reuse the existing stable-API floor predicate. The bank-specific checks for
    # headroom, liquids, hazardous blocks and occupied markers still apply.
    replace_one(scripts/'combat-log-port.js',b'function solidFloor(block) {',b'export function solidFloor(block) {')
    replace_one(scripts/'grave.js',b"import { createCombatLogPort }",b"import { createCombatLogPort, solidFloor }")
    replace_one(scripts/'grave.js',b'floor?.isSolid && !floor.isLiquid',b'solidFloor(floor) && !floor.isLiquid')

    # Inventory changes from recovery may be delivered after the owner disconnected.
    # Avoid touching selectedSlot on invalid entities or on unrelated transfers.
    replace_one(scripts/'grave.js',
        b"if (inventoryType === 'Hotbar' && slot === player.selectedSlotIndex &&",
        b"if (inventoryType === 'Hotbar' && player?.isValid && slot === player.selectedSlotIndex &&")

def build(out):
    assemble(out)
    grave(out)
    guard(out)
    revisions={'0db99973':[1,0,1],'b17af4d5':[1,0,1],'3e821d0f':[4,1,2],'a7f3c8e2':[4,1,2]}
    world=out/'worlds'/DEFAULT_WORLD
    changes=[]
    versions={}
    dependencies=[]
    for kind,file,count in CATEGORIES:
        rows=json.loads((world/file).read_text())
        for row in rows:
            uid=row['pack_id']
            rel=Path(kind)/('pack_'+uid)
            path=out/rel/'manifest.json'
            m=parse_jsonc(path.read_text())
            assert m['header']['uuid']==uid and m['header']['version']==row['version']
            if uid[:8] in revisions:
                v=revisions[uid[:8]]
                row['version']=m['header']['version']=v
                for module in m['modules']:module['version']=v
                for d in m.get('dependencies') or []:
                    if 'uuid' in d:d['version']=revisions[d['uuid'][:8]]
                dump(path,m)
            versions[uid]=row['version']
            dependencies.extend(d for d in m.get('dependencies') or [] if 'uuid' in d)
            before,after=tree(CONTROL/rel),tree(out/rel)
            assert before.keys()==after.keys()
            for f in before:
                if before[f]!=after[f]:
                    changes.append(dict(path=str(rel/f),old=before[f],new=after[f]))
        dump(world/file,rows)
    assert len(versions)==14 and len(dependencies)==11
    assert all(versions[d['uuid']]==d['version'] for d in dependencies)
    baseline=json.loads((out/'changes.json').read_text())
    additional={r['path'] for r in changes}-{r['path'] for r in baseline}
    expected={str(next((out/k).glob('pack_'+i+'*')).relative_to(out)/f) for k,i,f in [
        ('behavior_packs','0db99973','manifest.json'),('resource_packs','b17af4d5','manifest.json'),
        ('behavior_packs','0db99973','scripts/grave.js'),('behavior_packs','0db99973','scripts/combat-log-port.js'),
        ('behavior_packs','3e821d0f','scripts/server-policy.js')]}
    assert additional==expected and len(changes)==14
    dump(out/'changes.json',changes)
    hashes=tree(out)
    del hashes['files.json']
    dump(out/'files.json',hashes)
    print('Safety candidate',digest(out/'files.json'),len(changes),'reviewed changes')
if __name__=='__main__':build(Path(sys.argv[1]))
