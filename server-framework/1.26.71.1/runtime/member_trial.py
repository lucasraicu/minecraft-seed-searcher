"""Start a separate cache test with actual member permissions and the commissioned, open bank."""
import json,sys,shutil
import integrated as suite
from integrated import R,BASE,D,paired,policy,clone,digest,dump,new_test,patch_level_dat
def staged(root):
    source=R/'paired/inventoryCap'
    proof=policy.read_result(D/'RESULT_competitive_market_inventory_capture_inventoryCap.json',BASE)
    assert proof['status']=='PASS' and proof['pairedBackupManifestSha256']==digest(source/'paired_backup.json')
    metadata=paired.verify_backup(source)
    new_test(root)
    for d in ['worlds','behavior_packs','resource_packs','config']:
        if (root/d).exists():shutil.rmtree(root/d)
        clone(source/d,root/d)
    config=root/'server.properties'
    shutil.copyfile(source/config.name,config)
    assert all(digest(root/p)==h for p,h in policy.paired_files(metadata).items())
    line='default-player-permission-level=operator'
    assert config.read_text().count(line)==1
    config.write_text(config.read_text().replace(line,'default-player-permission-level=member'))
    level=root/'worlds/Bedrock level/level.dat'
    level.write_bytes(patch_level_dat(level.read_bytes(),dict(generator='flat',seed=12345,cheats=True,betaApis=True,defaultPermission='member')))
    pack=next((root/'behavior_packs').glob('pack_3a50*'))
    manifest=json.loads((pack/'manifest.json').read_text())
    script=next(m for m in manifest['modules'] if m['type']=='script')
    assert script['entry']=='scripts/main.js'
    script['entry']='scripts/qualification.js'
    (pack/script['entry']).write_text('import "./main.js";\nimport "./qualification-fixture.js";\n')
    shutil.copyfile(D/'market_cache_fixture.js',pack/'scripts/qualification-fixture.js')
    dump(pack/'manifest.json',manifest)
if __name__=='__main__':
    suite.initial=staged
    prefix=sys.argv[1]
    suite.run('competitive_market_member_capture',prefix+'Cap')
    suite.run('competitive_market_member_restore',prefix+'Cold',prefix+'Cap')
