"""Exercise additions, alias changes and tombstones without writing to the product tree."""
import json, shutil, tempfile
from pathlib import Path
import rc_heads as reg
from probe import BASE,digest,dump
def run():
    product=next((BASE/'packages/rc-heads/behavior_packs').glob('pack_8f3b*/scripts/main.js'))
    sha=digest(product)
    history=json.loads((BASE/'runtime/portrait_history.json').read_text())
    a,b=json.loads((BASE/'runtime/head_profiles.json').read_text())
    c=dict(b,id='third_head',name='Third',account=b['account'][:-1]+'3')
    alias=dict(a,name='Renamed')
    retired=dict(a,name='Retired',retired=True,palette=['555555']*8)
    failures=[[b],[dict(a,account=c['account']),b],[a,b,dict(c,account=b['account'])],[a,b,dict(c,id=a['id'])],[a,b,{k:v for k,v in c.items() if k not in ['palette','synthetic']}],[dict(a,retired=True),b]]
    for rows in failures:
        try:reg.validate(rows,history)
        except ValueError:continue
        raise AssertionError(rows)
    try:reg.validate([a,b],[dict(history[0],retired=True)])
    except ValueError:pass
    else:raise AssertionError('Resurrected retired ID')
    with tempfile.TemporaryDirectory() as d:
        root=Path(d);rt=root/'runtime';rt.mkdir()
        for f in ['portrait_history.json','rc_art.mjs']:shutil.copyfile(BASE/'runtime'/f,rt/f)
        reg.BASE=root
        try:
            for name,rows in [('added',[a,b,c]),('renamed',[alias,b,c]),('retired',[retired,b,c])]:
                dest=root/name
                dump(rt/'head_profiles.json',rows)
                reg.generate(dest)
                bp=dest/'behavior_packs'/('pack_'+reg.BP)
                assert not list(dest.rglob('*.js'))
                for p in rows:
                    file=bp/('blocks/'+p['id']+'.json')
                    components=json.loads(file.read_text())['minecraft:block']['components']
                    assert ('tag:'+reg.binding(p['account']) in components)==(not p.get('retired'))
                    assert (bp/('items/'+p['id']+'.json')).is_file()
                    assert all(p['account'].encode() not in f.read_bytes() for f in dest.rglob('*') if f.is_file())
                assert digest(product)==sha
        finally:reg.BASE=BASE
    print('PASS 3 data-only rebuilds, 7 rejected mutations, Economy unchanged',sha)
if __name__=='__main__':run()
