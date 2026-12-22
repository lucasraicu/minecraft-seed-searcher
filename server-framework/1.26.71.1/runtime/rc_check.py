"""Reconcile stored offline receipts with the local archives. Never launch a server."""
import json,sys
from pathlib import Path
from probe import BASE,digest
from native_check import LOCK
from rc_assemble import check
from release_check import verify
V=BASE/'verification'
Z=BASE/'packages/device-rc'
def load(key):return json.loads((V/(key+'.json')).read_text())
def audit():
    if not __debug__:raise RuntimeError('Run without Python optimization')
    snapshots=boots=policy=0
    ref=digest(V/'ledger_control22.json')
    assert ref==load('ledger_control22_source')['snapshot']=='cebf63883491fb45362c34a5de6a7116aa7c2859badb3d6da3d546e3aa718621'
    old=load('drLateRestore')
    assert len(old['boots'])==2 and all(b['ledger']['match'] and b['ledger']['snapshotSha256']==ref and b['ready'] and b['exit']==0 for b in old['boots'])
    for variant in ['plain','heads']:
        src=BASE/'packages'/('rc-'+variant)
        check(src)
        sha=digest(src/'files.json')
        z=Z/('Central-Town-1.26.71.1-'+variant+'.zip')
        assert verify(z,src)['ok']
        assert digest(z)+'  '+z.name in (Z/'SHA256SUMS').read_text().splitlines()
        for engine in ['stock','endstone']:
            for kind in ['fresh','converted']:
                r=load('accept1'+variant+kind+engine)
                assert r['archiveSha256']==digest(z) and r['inventorySha256']==sha
                assert (r['engine'],r['world'],r['variant'])==(engine,kind,variant)
                if engine=='endstone':assert r['configSha256']==digest(BASE/'deployment/endstone.toml')
                schedule=[engine]*2+(['stock'] if (kind,engine)==('converted','endstone') else [])
                assert [b['engine'] for b in r['boots']]==schedule
                for b in r['boots']:
                    assert b['ready'] and b['exit']==0 and b['activationAndPackBytes'] and not b['blockWarnings']
                    assert b['sha256']==b['after']==LOCK['bedrock_server_sha256']
                    assert len(b['packOrder'])==(6 if variant=='plain' else 7)
                    e=b['economy']
                    assert e['healthy'] and not e['discrepancyCoins'] and not e['quarantineCount']
                    assert e['commissioned']==(kind=='converted') and e['maintenance']==(kind=='fresh')
                    if kind=='converted':
                        assert b['ledger']['match'] and b['ledger']['snapshotSha256']==ref
                        snapshots+=1
                    boots+=1
            for phase in ('capture','restore'):
                r=load(('acceptClaims' if variant=='heads' else 'acceptPlain')+engine+'_'+phase)
                assert r['packageSha256']==sha and r['engine']==engine and r['serverSha256']==LOCK['bedrock_server_sha256']
                for f,h in r['fixtures'].items():assert digest(BASE/'runtime'/f)==h
                x=r['receipt']
                assert x['status']=='PASS' and not x['errors'] and x['phase']==phase
                assert len(x['policyCalls'])==36 and len(x['placements'])==3
                assert all(v['status']=='PASS' for v in x['responses'].values())
                for name,col,entity,tool,cancel in x['policyCalls']:
                    owner=name=='CTPlot' and x['owner']['actor']==x['owner']['saved']
                    assert cancel==(col==161 and not owner and tool!='wheat')
                    policy+=1
                if variant=='heads':
                    assert x['legacy']['size']==[96,72] and r['receipt']['legacyFixtureSha256']==digest(BASE/'runtime/legacy_claim.js')
            if variant=='heads':
                probes=['acceptHead'+engine,'acceptCold'+engine,'acceptCold'+engine+'_cold']
            else:
                probes=['acceptGrave'+engine+f for f in ('grass_block','stone','red_concrete','blue_terracotta','oak_log','deepslate_tiles','pending')]
            for label in probes:
                r=load(label)
                assert r['sha256']==sha and r['engine']==engine and not r['errors']
                x=r['receipt']
                assert x['status']=='PASS' and not x['errors']
                if variant=='heads':
                    assert all(x['checks'].values())
                    if label.startswith('acceptCold'):assert x['cold']==label.endswith('_cold')
                else:
                    assert x['outsiderDenied'] and x['fullInventoryHeld'] and x['duplicateRejected']
                    assert x['diamonds']==7 and x['swords']==x['keys']==1
                    if r['material']=='pending':assert x['resumedAfterBlock']
                    else:assert x['grave']['floor']=='minecraft:'+r['material']
    g=load('acceptPerimeter')
    assert g['ok'] and len(g['columns'])==20 and g['floors']=={'minecraft:grass_block':20}
    for v in ['plain','heads']:
        assert digest(next((BASE/'packages'/('rc-'+v)/'behavior_packs').glob('pack_0db*/scripts/grave.js')))==g['original']
    a=load('rc-practice')
    assert a['runner']==digest(BASE/'runtime/rc_practice.py') and a['shippedGrave']==g['original']
    assert a['inventory']==digest(BASE/'packages/rc-plain/files.json')
    assert len(a['cases'])==6
    prior=None
    for row in a['cases']:
        assert row['restored']==prior and all(row['checks'].values())
        prior=row['pairedBackup']
    assert a['cases'][-1]['checks']['nativePracticeStoppedReturnRecovery']
    assert (boots,snapshots,policy)==(18,10,288)
    print('PASS 2 archives, 18 boots, 10 ledger reads, 2 Build 58 controls, 8 claim/progress sessions, 288 policy calls, 14 grave and 6 trophy sessions')
if __name__=='__main__':audit()
