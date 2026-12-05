"""Verify a wilderness hunter departure, then reopen the exact stopped result."""
import argparse
import json
import shutil
import sys
import tempfile
from pathlib import Path
import subprocess

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'map-surveyor'))
from audit import module, REVIEW, SOURCE, backup, digest
runtime=module('isolated_surveyor_execution',HERE.parent/'map-surveyor/run.py')


def run(phase_result,policy_result):
    phase='restore' if phase_result else 'capture'
    config=runtime.config
    source=(phase_result or policy_result).resolve()
    if source.parent!=REVIEW.resolve():
        raise ValueError('Expected an evidence file from this candidate review')
    if policy_result:
        _,manifest=runtime.common.source_evidence('competitive_policy_capture')[:2]
        evidence=json.loads(source.read_text())
        key=str(manifest.relative_to(SOURCE.parent))
        if evidence.get('nativeSourceManifest')!=key or evidence.get('inputs',{}).get(key)!=digest(manifest):
            raise ValueError('Policy capture was made from different source')
    result=json.loads(source.read_text())
    seed=Path(result['pairedBackupPath']).resolve()
    assert seed.parent==config.SCRATCH.resolve() and seed.name.startswith('native-paired-backup-')
    assert result['status']=='PASS' and result['receipt']['phase']==('capture' if phase_result else 'competitive_policy_capture')
    assert result['pairedBackupManifestSha256']==digest(seed/'paired_backup.json')
    backup.verify_backup(seed)
    image=config.NP.apply_to_harness(runtime.harness,config.PROFILE,json.loads(config.APPROVAL.read_text()),SOURCE.parent)
    assert result['imagePinned']['id']==image['id']
    original=runtime.harness.setup_staging
    def stage(folder,probe,bank=None):
        original(folder,probe)
        backup.restore_files(seed,folder)
        dest=folder/runtime.common.PROBE
        if phase_result:
            assert dest.read_bytes()==probe.read_bytes(),'Stopped test code changed'
        else:
            shutil.copyfile(probe,dest)
    runtime.harness.setup_staging=stage
    runtime.harness.validate_receipt=lambda r: [] if r and r.get('probe')=='unsafe-counter-logout-v1' and r.get('phase')==phase and r.get('status')=='PASS' and r.get('counter',{}).get('amount')==5 else ['Unsafe counter settlement missing']
    with tempfile.TemporaryDirectory() as tmp:
        script=Path(tmp)/'probe.js'
        if phase_result:
            shutil.copyfile(seed/runtime.common.PROBE,script)
        else:
            subprocess.run([runtime.economy/'node_modules/.bin/esbuild',HERE/'probe.ts','--bundle','--platform=neutral','--format=esm','--target=es2022','--external:@minecraft/*','--outfile='+str(script)],check=True,cwd=SOURCE)
        return runtime.execute('counterLogout','counter_logout',phase,script,image,phase_result)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    inputs=parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument('--capture-result',type=Path)
    inputs.add_argument('--policy-result',type=Path)
    parser.add_argument('--execute',action='store_true',required=True)
    args=parser.parse_args()
    run(args.capture_result,args.policy_result)
