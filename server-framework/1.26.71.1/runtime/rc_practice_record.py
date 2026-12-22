"""Verify the shipped Grave script prefix, test-only suffix and stopped restore chain."""
import json,sys
from pathlib import Path
from probe import R,BASE,digest,dump
from rc_practice import CASES
def collect(work,prefix):
    assert prefix.isidentifier()
    fixtures=work/'source/reviews/competitive-survival-2026-10-28'
    package=BASE/'packages/rc-plain'
    entry=next((package/'behavior_packs').glob('pack_0db*/scripts/grave.js'))
    rel=entry.relative_to(package)
    assert digest(BASE/'packages/rc-heads'/rel)==digest(entry)
    assert digest(work/'runtime/rc_practice.py')==digest(BASE/'runtime/rc_practice.py')
    suffix=fixtures/'arena_grave_fixture.js'
    record=dict(shippedGrave=digest(entry),fixture=digest(suffix),runner=digest(BASE/'runtime/rc_practice.py'),inventory=digest(package/'files.json'),cases=[])
    prior=None
    for case in CASES:
        label=prefix+case
        file,=fixtures.glob('RESULT_competitive_arena_*_'+label+'.json')
        data=json.loads(file.read_text())
        r=data['receipt']
        assert data['status']==r['status']=='PASS' and not r['errors'] and all(r['checks'].values())
        path=R/'tests'/label/rel
        assert path.read_bytes()==entry.read_bytes()+b'\n'+suffix.read_bytes()
        assert data['stagedPackHashes'][str(rel)]==digest(path)
        assert data['logSha256']==digest(R/'logs'/(label+'.log'))
        if prior:assert prior==data['restoredBackupManifestSha256']
        prior=data.get('pairedBackupManifestSha256')
        if case!='restore':assert prior==digest(R/'paired'/label/'paired_backup.json')
        record['cases'].append(dict(label=label,result=digest(file),log=data['logSha256'],exercisedScript=digest(path),bundle=data['bundleSha256'],checks=r['checks'],pairedBackup=prior,restored=data.get('restoredBackupManifestSha256')))
    assert r['checks']['nativePracticeStoppedReturnRecovery'] and r['checks']['nativeArenaGraveXpEntranceAndPersonalSpawn']
    dump(BASE/'verification/rc-practice.json',record)
    print('PASS verified six assembled Grave prefixes, five paired backups and cold Practice restore')
if __name__=='__main__':collect(Path(sys.argv[1]),sys.argv[2])
