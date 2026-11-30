"""Build a local BDS town bundle from its clean stopped capture and matching cold-boot verification."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile
import zipfile
from town_check import HERE, PRIOR, SOURCE, SNAPSHOT, digest, inventory
from native_check import SCRATCH, load

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--capture',type=Path,required=True)
    parser.add_argument('--restore',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args()
    for receipt in [args.capture,args.restore]:
        assert receipt.resolve().parent==HERE
    capture=json.loads(args.capture.read_text());restore=json.loads(args.restore.read_text())
    stack_file=PRIOR/'RELEASE_STACK.json';stack=json.loads(stack_file.read_text())
    assert all(r['status']=='PASS' and r['errors']==[] and r['stackSha256']==digest(stack_file) and r['sourceWorldSha256']==SNAPSHOT for r in [capture,restore])
    assert restore['captureManifestSha256']==capture['pairedBackupManifestSha256']
    assert restore.get('arenaEntranceAvailableAtStartup') and capture['receipt']['checks']['arena'].get('checkpoint')
    assert restore['receipt']['probe']=='multiplayer-town-restore' and capture['receipt']['probe']=='multiplayer-town'
    helper=load('package_paired_town',HERE.parent/'colosseum-fix-implementation-2026-10-26/stopped_native_backup.py')
    root=Path(capture['pairedBackupPath']).resolve()
    assert root.parent==SCRATCH and digest(root/'paired_backup.json')==capture['pairedBackupManifestSha256']
    helper.verify_backup(root)
    world=root/'worlds/Bedrock level'
    workspace='worlds/Framework Multiplayer 1.3.2/'
    files={}
    for category,name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
        expected={(r['uuid'],tuple(r['version'])) for r in stack['packs'] if r['category']==category}
        rows=json.loads((world/name).read_text());assert len(rows)==len(expected) and {(r['pack_id'],tuple(r['version'])) for r in rows}==expected
    for row in stack['packs']:
        p=SOURCE.parent/row['folder'];assert inventory(p)==row['hashes']
        for name,expected in row['hashes'].items():files[row['category']+'/pack_'+row['uuid']+'/'+name]=(p/name,expected)
    # The archived world used the original production pack list. The extra
    # independent observer existed only in the separate cold-boot test copy.
    for name,expected in inventory(world).items():files[workspace+name]=(world/name,expected)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=args.output.parent,suffix='.zip',delete=False) as staged:
        temp=Path(staged.name)
    try:
        with zipfile.ZipFile(temp,'w',zipfile.ZIP_DEFLATED,compresslevel=5) as archive:
            for name,(path,_) in sorted(files.items()):archive.write(path,name)
        with zipfile.ZipFile(temp) as archive:
            assert set(archive.namelist())==set(files) and archive.testzip() is None
            for name,(_,expected) in files.items():
                assert hashlib.sha256(archive.read(name)).hexdigest()==expected
        if args.output.exists() and digest(args.output)!=digest(temp):raise ValueError('Refusing to overwrite a different local candidate')
        os.replace(temp,args.output)
    finally:temp.unlink(missing_ok=True)
    result={'status':'PASS','file':str(args.output.resolve()),'archiveSha256':digest(args.output),'sourceWorldSha256':SNAPSHOT,'worldFolder':workspace.rstrip('/'),'packs':len(stack['packs']),'files':len(files),'capture':args.capture.name,'restore':args.restore.name,'releaseStackSha256':digest(stack_file),'deployed':False}
    (HERE/'TOWN_PACKAGE.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result))
if __name__=='__main__':main()
