"""Verify a disposable capture's stop log and two independent branches before certifying recovery."""
import json,sys,shutil
from integrated import D,R,BASE,paired,policy,run,dump,digest
sys.path.insert(0,str(D))
from prepare_arena_move_backup_ack import prepare

def execute(label,container):
    assert label.isidentifier() and container.startswith('ct71-check-')
    backup=R/'paired'/label
    receipt=D/('RESULT_competitive_height_prepare_capture_'+label+'.json')
    result=policy.read_result(receipt,BASE)
    log=R/'logs'/(label+'.log')
    assert digest(log)==result['logSha256'] and 'Quit correctly' in log.read_text()
    assert json.loads(log.with_suffix('.json').read_text())['exit']==0
    manifest=backup/'paired_backup.json'
    assert result['pairedBackupManifestSha256']==digest(manifest)
    m=paired.verify_backup(backup)
    if 'container' not in m:
        shutil.copyfile(log,backup/'shutdown.log')
        m['files'].append(dict(path='shutdown.log',sha256=digest(log)))
        m['container']=container
        dump(manifest,m)
        paired.verify_backup(backup)
        result['pairedBackupManifestSha256']=digest(manifest)
        dump(receipt,result)
    ack=prepare(backup,container)
    dump(D/'HEIGHT_BACKUP_ACK.json',ack)
    fault=label+'Fault'
    run('competitive_height_fault_capture',fault,label)
    run('competitive_height_fault_restore',fault+'Cold',fault)
    first=D/f'RESULT_competitive_height_fault_capture_{fault}.json'
    second=D/f'RESULT_competitive_height_fault_restore_{fault}Cold.json'
    a,b=policy.read_result(first,BASE),policy.read_result(second,BASE)
    policy.verify_paired_execution(a,b,paired.verify_backup(R/'paired'/fault))
    assert a['receipt']['checks']['nativeArenaMovePartialRecoveryFence']
    assert b['receipt']['checks']['nativeArenaMoveHeldStoppedRecovery']
    cap=label+'Move'
    run('competitive_height_capture',cap,label)
    f=D/f'RESULT_competitive_height_capture_{cap}.json'
    data=policy.read_result(f,BASE)
    for k,path in [('nativeHeightFaultResult',first),('nativeHeightFaultRestoreResult',second)]:
        data[k]=str(path.relative_to(BASE))
        data[k+'Sha256']=digest(path)
    dump(f,data)
    run('competitive_height_restore',cap+'Cold',cap)
if __name__=='__main__':execute(*sys.argv[1:])
