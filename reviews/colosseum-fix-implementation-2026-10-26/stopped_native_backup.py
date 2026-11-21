"""Stopped, owned disposable-container backup. Never accepts a live server path."""
from pathlib import Path
import hashlib
import json
import subprocess
import shutil

def command(args,input=None):
    result=subprocess.run(args,capture_output=True,text=True,timeout=30,input=input)
    if result.returncode:
        raise RuntimeError(f'{args[0:2]} failed: {result.stderr[:300]}')
    return result.stdout

def verify_backup(folder:Path):
    metadata=json.loads((folder/'paired_backup.json').read_text())
    if metadata.get('status')!='STOPPED_PAIRED_BACKUP' or metadata.get('exitCode')!=0:
        raise ValueError('Backup lacks verified clean stop')
    root=folder.resolve()
    paths=[row['path'] for row in metadata['files']]
    if len(paths)!=len(set(paths)):
        raise ValueError('Duplicate backup file records')
    for row in metadata['files']:
        original=root/row['path'];path=original.resolve()
        if original.is_symlink() or not path.is_relative_to(root) or not path.is_file():
            raise ValueError('Invalid backup file path')
        if hashlib.sha256(path.read_bytes()).hexdigest()!=row['sha256']:
            raise ValueError(f'Backup hash mismatch: {row["path"]}')
    actual={str(p.relative_to(root)) for p in root.rglob('*') if p.is_file() and p!=root/'paired_backup.json'}
    if actual!={row['path'] for row in metadata['files']}:
        raise ValueError('Unrecorded or missing backup files')
    if metadata.get('resourcePacksIncluded') is True:
        for name in ['worlds','behavior_packs','resource_packs','config']:
            if not (root/name).is_dir() or (root/name).is_symlink():
                raise ValueError('Paired world/BP/RP/config root is missing or invalid')
        if not (root/'server.properties').is_file():
            raise ValueError('Paired server properties are missing')
    return metadata

def collect(container:str,folder:Path,include_resource_packs:bool=False):
    if not container.startswith('bds-econ-test-'):
        raise ValueError('Not an owned disposable container name')
    owner=command(['docker','inspect','-f','{{index .Config.Labels "economy-harness-owner"}}',container]).strip()
    if owner!='economy-probe':
        raise ValueError('Disposable container ownership mismatch')
    folder.mkdir(parents=True,exist_ok=False)
    command(['docker','attach','--sig-proxy=false',container],input='stop\n')
    command(['docker','wait',container])
    status=json.loads(command(['docker','inspect',container]))[0]['State']
    (folder/'stop_result.json').write_text(json.dumps(status,indent=2)+'\n')
    if status['Running'] or status['ExitCode']!=0:
        raise RuntimeError('Server did not stop cleanly; backup not accepted')
    (folder/'shutdown.log').write_text(command(['docker','logs',container]))
    roots=['worlds','behavior_packs']+(['resource_packs','config'] if include_resource_packs else [])+['server.properties']
    for name in roots:
        command(['docker','cp',f'{container}:/run/economy/{name}',str(folder/name)])
    files=[{'path':str(p.relative_to(folder)),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(folder.rglob('*')) if p.is_file()]
    metadata={'status':'STOPPED_PAIRED_BACKUP','exitCode':status['ExitCode'],'container':container,'files':files,
              'scope':'Disposable stopped world and exact BP/RP/config; no device/live-world certification' if include_resource_packs else 'Disposable capability world and its exact behavior pack; no client resource-pack or live-world backup certification',
              'resourcePacksIncluded':include_resource_packs}
    (folder/'paired_backup.json').write_text(json.dumps(metadata,indent=2)+'\n')
    verify_backup(folder)
    return metadata

def restore_files(backup:Path,destination:Path):
    metadata=verify_backup(backup)
    source=backup.resolve();target=destination.resolve()
    marker=target/'.economy_harness_disposable'
    if destination.is_symlink() or not marker.is_file() or marker.is_symlink():
        raise ValueError('Restore requires an owned marked disposable staging root')
    if source.is_relative_to(target) or target.is_relative_to(source):
        raise ValueError('Backup and restore paths must not overlap')
    properties=target/'server.properties'
    if properties.is_symlink() or (properties.exists() and not properties.is_file()):
        raise ValueError('Invalid disposable server properties target')
    roots=['worlds','behavior_packs']+(['resource_packs','config'] if metadata.get('resourcePacksIncluded') is True else [])
    for name in roots:
        current=target/name
        if current.is_symlink() or (current.exists() and not current.is_dir()):
            raise ValueError('Invalid disposable restore directory')
    # Replace only these explicitly owned staging directories. Merging would
    # silently retain newer pack files omitted from the stopped snapshot.
    for name in roots:
        current=target/name
        if current.exists():shutil.rmtree(current)
        shutil.copytree(source/name,current)
    shutil.copyfile(backup/'server.properties',destination/'server.properties')
