"""Verify local Phase 1–5 evidence. This does not start a server or certify release."""
import hashlib, json, re, sys
from pathlib import Path
from block_report import inspect_server,parse_jsonc
from assemble import CONTROL, DEFAULT_WORLD, INV, CATEGORIES, verify_inventory
from probe import BASE,R,dump,digest,tree
from verify_border_events import verify as verify_events
V=BASE/'verification'
P=BASE/'packages/base'
LOCK=json.loads((BASE/'runtime/DOWNLOAD_LOCK.json').read_text())

def check_package():
    files=json.loads((P/'files.json').read_text())
    assert tree(P)==dict(files,**{'files.json':digest(P/'files.json')})
    inventory=json.loads(INV.read_text())
    versions={}
    modules=set()
    deps=[]
    changes=[]
    for kind,filename,count in CATEGORIES:
        active=json.loads((P/'worlds'/DEFAULT_WORLD/filename).read_text())
        assert len(active)==count
        assert [a['pack_id'] for a in active]==[a['uuid'] for a in inventory[kind]]
        assert sorted(a['pack_id'] for a in active)==sorted(f.name[5:] for f in (P/kind).iterdir())
        for a in active:
            uid=a['pack_id']
            path=Path(kind)/('pack_'+uid)
            m=parse_jsonc((P/path/'manifest.json').read_text())
            assert m['header']['uuid']==uid and m['header']['version']==a['version'] and uid not in versions
            versions[uid]=a['version']
            for mod in m['modules']:
                assert mod['uuid'] not in modules
                modules.add(mod['uuid'])
                if mod.get('entry'):assert (P/path/mod['entry']).is_file()
            deps.extend(d for d in m.get('dependencies') or [] if 'uuid' in d)
            old,new=tree(CONTROL/path),tree(P/path)
            assert old.keys()==new.keys()
            for f in old:
                if old[f]!=new[f]:changes.append(dict(path=str(path/f),old=old[f],new=new[f]))
    assert changes==json.loads((P/'changes.json').read_text())
    assert len(modules)==18 and len(deps)==11 and not modules.intersection(versions)
    for d in deps:assert versions[d['uuid']]==d['version']
    grants={p.parent.name:json.loads(p.read_text())['allowed_modules'] for p in P.glob('config/*/permissions.json')}
    assert [k for k,v in grants.items() if '@minecraft/server-net' in v]==['e1bcc5eb-5c3f-4b21-bd19-165642d62b24']
    assert '@minecraft/server-gametest' in grants['0b5d4c36-7f8a-4e9d-1c23-4a5b6c7d8e9f']
    return dict(modules=len(modules),dependencies=len(deps),packFilesChanged=len(changes),manifest=digest(P/'files.json'))

def boot(label,expected,full):
    log=R/'logs'/(label+'.log')
    status=json.loads(log.with_suffix('.json').read_text())
    raw=log.read_text()
    assert status['ready'] and status['exit']==0 and 'Server started.' in raw and 'Quit correctly' in raw
    assert ' ERROR' not in raw and 'FATAL' not in raw
    assert status['sha256']==status['after']==expected
    result=dict(status,logSha256=digest(log))
    version='1.26.60.6' if status['engine']=='old' else '1.26.71.1'
    assert 'Version: '+version in raw
    if status['engine']=='endstone':assert 'Endstone version: 0.11.18' in raw
    if full:
        matches=re.findall(r'Pack Stack - \[\d+\].*?\(id: ([0-9a-f-]+), version: ([0-9.]+)\)',raw)
        src=CONTROL if version=='1.26.60.6' else P
        acts=json.loads((src/'worlds'/DEFAULT_WORLD/'world_behavior_packs.json').read_text())
        assert matches==[(a['pack_id'],'.'.join(map(str,a['version']))) for a in (acts[i] for i in (4,5,3,0,2,1))],matches
        data=json.loads(next(s.split('[ECONOMY_RUNTIME] ',1)[1] for s in raw.splitlines() if '[ECONOMY_RUNTIME] ' in s))
        assert data['healthy'] and data['invariantHolds'] and data['discrepancyCoins']==0
        assert data['maintenance']==label.startswith('fresh-') and not data['quarantineCount']
        assert 'Bedrock Advancements' in raw and 'WorldBorder - myGen' in raw
        assert '[VCMC] Coordinates POST is failing' in raw
        result['economy']={k:data[k] for k in ('healthy','invariantHolds','discrepancyCoins','commissioned','registered','maintenance','totalAccounts','totalCoins','reserveDiamonds','activeStalls','activeLots','quarantineCount','bankStructureHash')}
        result['aliases']=re.findall(r'Required to use full name \[([^\]]+)\]',raw)
        assert result['economy']['bankStructureHash']=='5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84'
    return result

def main():
    for engine in ('bds','endstone'):
        assert verify_inventory(R/'build58'/engine/'server',INV)['total_files']==858
    results={'package':check_package(),'boots':{},'releaseApproved':False}
    for label in ['restore58','restore58-2']:
        results['boots'][label]=boot(label,digest(CONTROL/'bedrock_server'),True)
    for engine in ['stock','endstone']:
        for kind in ['local','fresh','converted']:
            for n in [1,2]:
                label=f'{kind}-{engine}-{n}'
                results['boots'][label]=boot(label,LOCK['bedrock_server_sha256'],kind!='local')
                if kind!='local':
                    report=inspect_server(R/'tests'/(kind+'-'+engine),R/'logs'/(label+'.log'))
                    assert report['total_blocks']==15
                    assert not report['unmatched_block_warnings'] and not any(b['log_lines'] for b in report['blocks'])
                    assert report==json.loads((V/('blocks-'+label+'.json')).read_text())
    assert 'CT_PROTOCOL='+str(LOCK['protocol']) in (R/'logs/protocol1.log').read_text()
    results['protocol']=LOCK['protocol']
    ledger=lambda name:json.loads((V/('ledger_'+name+'.json')).read_text())
    original,control=ledger('original'),ledger('restore58')
    assert control==ledger('converted_stock')==ledger('converted_endstone')
    assert original['listings']==control['listings']
    for data in [original,control]:
        assert sum(row[0]+row[1] for row in data['balances'])+data['monetary']['publicHeldCoins']==1240
        assert data['reserveDiamonds']==134 and data['monetary']['lotteryPotCoins']==100
    verify_events()
    for name in ('stacks_{}_b','remaining_powers_{}_a','blocks_{}_a'):
        old,new=[json.loads((V/(name.format(e)+'.json')).read_text())['receipt'] for e in ('old','stock')]
        assert old['status']==new['status']=='PASS'
        if name.startswith('blocks'):assert old['blocks']==new['blocks'] and len(new['blocks'])==15
        if name.startswith('stacks'):assert old['cases']==new['cases'] and len(new['cases'])==8
    results['unresolved']=['Bank death marker','Border magma hazard in base','Member cache and market recovery','Arena readiness and practice','Physical clients, signed-in join and voice']
    if '--record' in sys.argv:dump(V/'boots.json',results)
    print('Verified fallback, 12 target boots, pack closure, financial snapshots, isolated border events and native comparisons. Release blocked.')
if __name__=='__main__':main()
