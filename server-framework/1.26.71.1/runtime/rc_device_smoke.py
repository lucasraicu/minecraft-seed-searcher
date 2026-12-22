"""Run authenticated configs on isolated clones only. This does not test sign-in or LAN."""
import os,sys,json,subprocess as sp,re
from native_check import boot,LOCK
from probe import BASE,R,dump,clone,digest,tree
def run(prefix):
    assert prefix.isidentifier()
    device=BASE/'packages/device-instances'
    records=json.loads((device/'prepared.json').read_text())
    for variant in ['plain','heads']:
        key=prefix+variant
        src=device/variant
        root=R/'tests'/key
        row=records[variant]
        assert digest(src/'server.properties')==row['properties']
        assert digest(src/'endstone.toml')==row['endstone']
        assert json.loads((src/'allowlist.json').read_text())==[]
        assert json.loads((src/'permissions.json').read_text())==[]
        clone(src,root)
        (root/'.disposable').touch()
        sp.run([sys.executable,'-B',BASE/'runtime/run_local.py',key,'endstone',key,'list'],env=dict(os.environ,DELAY='6'),check=True)
        out=boot(key,LOCK['bedrock_server_sha256'],False)
        raw=(R/'logs'/(key+'.log')).read_text()
        packs=re.findall(r'Pack Stack - \[\d+\].*?\(id: ([0-9a-f-]+), version: ([0-9.]+)\)',raw)
        assert len(packs)==(6 if variant=='plain' else 7)
        data=json.loads(next(s.split('[ECONOMY_RUNTIME] ',1)[1] for s in raw.splitlines() if '[ECONOMY_RUNTIME] ' in s))
        assert data['commissioned'] and data['healthy'] and data['invariantHolds'] and not data['maintenance']
        assert not data['discrepancyCoins'] and not data['quarantineCount']
        assert digest(src/'worlds/Central Town Device Test/level.dat')==row['level']
        dump(BASE/'verification'/(key+'.json'),dict(boot=out,packOrder=packs,prepared=row,network='none',authenticatedJoinTested=False))
        print('PASS',key)
if __name__=='__main__':run(sys.argv[1])
