"""Stage test-only entry wrappers in independent copies of the verified commissioned bank."""
import json,sys,shutil
import integrated as suite
from integrated import R,BASE,D,paired,policy,clone,digest,dump,new_test
FIXTURES={'market':'market_cache_fixture.js','policy':'policy_claim_fixture.js','stall':'grace_plot_fixture.js'}

def capture(scope,label,bank):
    assert bank.isidentifier() and scope in FIXTURES
    def staged(root):
        stopped=R/'paired'/bank
        metadata=paired.verify_backup(stopped)
        proof=json.loads((D/('RESULT_bank_setup_capture_'+bank+'.json')).read_text())
        assert proof['status']=='PASS' and proof['pairedBackupManifestSha256']==digest(stopped/'paired_backup.json')
        new_test(root)
        for d in ['worlds','behavior_packs','resource_packs','config']:
            if (root/d).exists():shutil.rmtree(root/d)
            clone(stopped/d,root/d)
        shutil.copyfile(stopped/'server.properties',root/'server.properties')
        assert all(digest(root/p)==h for p,h in policy.paired_files(metadata).items())
        pack=next((root/'behavior_packs').glob('pack_3a50*'))
        manifest=json.loads((pack/'manifest.json').read_text())
        script=next(m for m in manifest['modules'] if m['type']=='script')
        assert script['entry']=='scripts/main.js'
        # Keep the publisher scripts intact. A test wrapper loads a data seeder in the claim namespace.
        script['entry']='scripts/qualification.js'
        (pack/script['entry']).write_text('import "./main.js";\nimport "./qualification-fixture.js";\n')
        shutil.copyfile(D/FIXTURES[scope],pack/'scripts/qualification-fixture.js')
        dump(pack/'manifest.json',manifest)
    suite.initial=staged
    suite.run('competitive_'+scope+'_capture',label)
if __name__=='__main__':capture(*sys.argv[1:])
