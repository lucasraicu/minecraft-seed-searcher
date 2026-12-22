"""Boot the actual extracted release twice. Only operate on new offline clones."""
import time,tomllib,json,os,re,sys,shutil,zipfile,subprocess as sp
from pathlib import Path
from probe import BASE,R,D,digest,tree,clone,dump
from stage import stage
from assemble import CONTROL,DEFAULT_WORLD
from native_check import boot,LOCK
from rc_assemble import check
from release_check import verify

V=BASE/'verification'
def capture(server,label,engine):
    root=R/'tests'/label
    clone(server,root)
    script=D/'snapshot_bundle.js'
    assert digest(script)==json.loads((D/'SOURCE_snapshot.json').read_text())['bundleSha256']
    shutil.copyfile(script,next((root/'behavior_packs').glob('pack_8f3b*/scripts/main.js')))
    sp.run([sys.executable,'-B',BASE/'runtime/run_local.py',label,engine,label],check=True)
    log=R/'logs'/(label+'.log')
    raw=log.read_text()
    found=[json.JSONDecoder().raw_decode(l.split('[ECONOMY_RECEIPT]',1)[1])[0] for l in raw.splitlines() if '[ECONOMY_RECEIPT]' in l]
    assert ' ERROR' not in raw and 'FATAL' not in raw
    ref=V/'ledger_restore58.json'
    assert digest(ref)=='2a53290906af58daedff6052ecf35e23ffa6473f5607946971946808d2175585'
    if os.environ.get('CT_REFERENCE')=='control22':
        ref=V/'ledger_control22.json'
        assert digest(ref)=='cebf63883491fb45362c34a5de6a7116aa7c2859badb3d6da3d546e3aa718621'
    assert found==[json.loads(ref.read_text())],label
    return dict(snapshotSha256=digest(ref),logSha256=digest(log),match=True)

def qualify(folder,variant,kind,label,engine):
    started=time.monotonic()
    assert variant in ('plain','heads','fallback') and label.isidentifier()
    assert (variant=='fallback')==(kind=='control')==(engine=='old')
    assert engine in ('stock','endstone','old')
    assert kind in ('fresh','converted','control')
    server=R/'tests'/label
    expected=digest(CONTROL/'bedrock_server') if kind=='control' else LOCK['bedrock_server_sha256']
    info=dict(engine=engine,world=kind,variant=variant,boots=[],deploymentApproved=False)
    if kind=='control':
        package=CONTROL
    else:
        src=BASE/'packages'/('rc-'+variant)
        archive=folder/('Central-Town-1.26.71.1-'+variant+'.zip')
        assert digest(archive)+'  '+archive.name in (folder/'SHA256SUMS').read_text().splitlines()
        verify(archive,src)
        package=R/'tests'/(label+'Unpacked')
        package.mkdir()
        with zipfile.ZipFile(archive) as z:z.extractall(package)
        check(package)
        assert tree(src)==tree(package)
        info.update(archiveSha256=digest(archive),inventorySha256=digest(src/'files.json'))
    stage(package,label,kind)
    if engine=='endstone':
        config=BASE/'deployment/endstone.toml'
        shutil.copyfile(config,server/'endstone.toml')
        info['configSha256']=digest(config)
    info['prepareSeconds']=round(time.monotonic()-started,3)
    def check_activation():
        for file in ['world_behavior_packs.json','world_resource_packs.json']:
            path=Path('worlds')/DEFAULT_WORLD/file
            assert json.loads((server/path).read_text())==json.loads((package/path).read_text())
        for prefix in ('resource_packs','behavior_packs'):
            for path in (package/prefix).glob('pack_*'):
                assert tree(path)==tree(server/path.relative_to(package)),path
    check_activation()
    rows=json.loads((package/'worlds'/DEFAULT_WORLD/'world_behavior_packs.json').read_text())
    order=[4,5,3,0,2,1]
    if variant=='heads':order.insert(5,6)
    expected_packs=[(rows[i]['pack_id'],'.'.join(map(str,rows[i]['version']))) for i in order]
    blocks=sorted(json.loads(p.read_text())['minecraft:block']['description']['identifier'] for p in (package/'behavior_packs').glob('pack_40c1*/blocks/**/*.json'))
    assert len(blocks)==(2 if variant=='heads' else 0)
    schedule=[engine,engine]
    if kind=='converted' and engine=='endstone':schedule.append('stock')
    for n,active in enumerate(schedule,1):
        start=time.monotonic()
        key=label+'Boot'+str(n)
        sp.run([sys.executable,'-B',BASE/'runtime/run_local.py',label,active,key,'list'],env=dict(os.environ,DELAY='6'),check=True)
        entry=boot(key,expected,False)
        check_activation()
        entry['activationAndPackBytes']=True
        entry['elapsedSeconds']=round(time.monotonic()-start,3)
        if active=='endstone':
            cfg=tomllib.loads((server/'endstone.toml').read_text())
            assert cfg['settings']['connection-throttle']==4000
            assert cfg['packet-limiter']['all-packets']['max-packet-rate']==500
            assert cfg['packet-limiter']['decompressed-bytes-per-second']==5242880
            entry['configVerified']=True
        raw=(R/'logs'/(key+'.log')).read_text()
        matches=re.findall(r'Pack Stack - \[\d+\].*?\(id: ([0-9a-f-]+), version: ([0-9.]+)\)',raw)
        assert matches==expected_packs,(matches,expected_packs)
        data=json.loads(next(s.split('[ECONOMY_RUNTIME] ',1)[1] for s in raw.splitlines() if '[ECONOMY_RUNTIME] ' in s))
        assert data['healthy'] and data['invariantHolds'] and data['discrepancyCoins']==0 and data['quarantineCount']==0
        assert data['maintenance']==(kind=='fresh') and data['commissioned']==(kind!='fresh'),data
        assert data['bankStructureHash']=='5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84'
        assert 'Bedrock Advancements' in raw and 'WorldBorder - myGen' in raw
        warnings=[l for l in raw.splitlines() if re.search(r'WARN.*(?:seconds_to_destroy|\[Blocks?\]|ct:|\[Item\]|\[Geometry\])',l,re.I)]
        assert not warnings,warnings
        entry.update(packOrder=matches,blockWarnings=warnings,offlineVoiceFailure='[VCMC] Coordinates POST is failing' in raw,
                     economy={k:data[k] for k in ('healthy','commissioned','maintenance','discrepancyCoins','totalAccounts','totalCoins','reserveDiamonds','quarantineCount','bankStructureHash')})
        info['boots'].append(entry)
        if kind!='fresh':entry['ledger']=capture(server,key+'Ledger',active)
        dump(V/(label+'.json'),info)
    print('PASS',label,flush=True)

if __name__=='__main__':
    _,folder,variant,kind,engine,label=sys.argv
    qualify(Path(folder),variant,kind,label,engine)
