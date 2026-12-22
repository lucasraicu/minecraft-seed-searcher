"""Produce standalone device candidates. Never modify a phase-five package in place."""
import json,shutil,sys,subprocess as sp
from pathlib import Path
from probe import BASE,digest,dump,tree
from assemble import DEFAULT_WORLD,CATEGORIES
from block_report import parse_jsonc
import advancement_guard

P=BASE/'packages/candidate'
SEAL='0fdeeb346422757492b225a6648d723d083334a3f00ee52084b6dd787d3fe0cd'
def check(p):
    assert tree(p)=={**json.loads((p/'files.json').read_text()),'files.json':digest(p/'files.json')}
def build(out,heads):
    assert digest(P/'files.json')==SEAL
    check(P)
    shutil.copytree(P,out)
    bp=next((out/'behavior_packs').glob('pack_b8e4*'))
    advancement_guard.apply(bp)
    advancement_guard.verify(bp,P/bp.relative_to(out))
    import rc_grave
    rc_grave.apply(out)
    claim=next((out/'behavior_packs').glob('pack_3a50*/scripts'))
    shutil.copyfile(BASE/'runtime/ct_claim_entry.js',claim/'ct_claim_entry.js')
    versions={'3a50':[4,0,2],'c99f':[4,0,2],'0db9':[1,0,2],'b17a':[1,0,2],'b8e4':[2,0,7],'c7d8':[2,0,7]}
    if heads:
        from rc_heads import generate
        pair=generate(out)
        versions.update({'8f3b':[1,3,7],'1c6e':[1,3,16]})
        script=next((out/'behavior_packs').glob('pack_8f3b*/scripts/main.js'))
        sp.run(['node',BASE/'runtime/rc_bundle.mjs','product',script],check=True)
    uuids=set();deps=[];updated={}
    for kind,f,n in CATEGORIES:
        act=out/'worlds'/DEFAULT_WORLD/f
        rows=json.loads(act.read_text())
        if heads:rows.append(dict(pack_id=pair[kind],version=pair["version"]))
        assert len(rows)==n+int(heads) and len(list((out/kind).iterdir()))==len(rows)
        for row in rows:
            uid=row['pack_id'];key=uid[:4];path=out/kind/('pack_'+uid)/'manifest.json'
            manifest=parse_jsonc(path.read_text());header=manifest['header']
            assert uid==header['uuid'] and header['version']==row['version']
            if key in versions:
                row['version']=header['version']=versions[key]
                for m in manifest['modules']:
                    m['version']=versions[key]
                    if key=='3a50' and m['type']=='script':
                        assert m['entry']=='scripts/main.js'
                        m['entry']='scripts/ct_claim_entry.js'
                for d in (manifest.get('dependencies') or []):
                    if 'uuid' in d:d['version']=versions[d['uuid'][:4]]
                dump(path,manifest)
            for item in [header,*manifest['modules']]:
                assert item['uuid'] not in uuids;uuids.add(item['uuid'])
            updated[uid]=row['version']
            deps.extend(d for d in (manifest.get('dependencies') or []) if 'uuid' in d)
        dump(act,rows)
    assert all(updated[d['uuid']]==d['version'] for d in deps)
    baseline=tree(P);now=tree(out);assert baseline.keys()<=now.keys()
    changes=[dict(path=k,old=baseline.get(k),new=h) for k,h in now.items() if baseline.get(k)!=h]
    assert sum(c['path'].endswith('.js') for c in changes)==3+int(heads)
    dump(out/'changes.json',dict(baseSeal=SEAL,variant='heads' if heads else 'plain',relativeToPhase5=changes))
    (out/'files.json').unlink();dump(out/'files.json',tree(out));check(out)
    print(out.name,len(changes),digest(out/'files.json'))
if __name__=='__main__':
    assert sys.argv[1] in ('plain','heads')
    build(Path(sys.argv[2]),sys.argv[1]=='heads')
