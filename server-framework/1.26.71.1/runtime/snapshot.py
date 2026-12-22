"""Read ledger snapshots on independent clones without running the transaction scheduler."""
import json,sys,os,subprocess as sp,shutil
from probe import BASE,R,D,clone,dump,digest
from assemble import CONTROL
def snapshot(src,label):
    assert src in {'original','restore58','converted-stock','converted-endstone','converted-candidate-stock','converted-candidate-endstone'} and label.isidentifier()
    root=R/'tests'/label
    clone(CONTROL if src=='original' else R/'tests'/src,root)
    (root/'.disposable').touch()
    if src=='original':
        f=root/'server.properties'
        f.write_text(f.read_text().replace('online-mode=true','online-mode=false').replace('allow-list=true','allow-list=false').replace('white-list=true','white-list=false'))
    script=D/'snapshot_bundle.js'
    assert digest(script)==json.loads((D/'SOURCE_snapshot.json').read_text())['bundleSha256']
    shutil.copyfile(script,next((root/'behavior_packs').glob('pack_8f3b*/scripts/main.js')))
    engine='old' if src in ('original','restore58') else 'stock'
    sp.run([sys.executable,'-B',BASE/'runtime/run_local.py',label,engine,label],check=True)
    log=R/'logs'/(label+'.log')
    found=[json.JSONDecoder().raw_decode(l.split('[ECONOMY_RECEIPT]',1)[1])[0] for l in log.read_text().splitlines() if '[ECONOMY_RECEIPT]' in l]
    assert len(found)==1 and found[0]['status']=='PASS',found
    dump(BASE/'verification'/(label+'.json'),found[0])
if __name__=='__main__':snapshot(*sys.argv[1:])
