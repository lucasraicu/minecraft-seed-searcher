"""Run the existing BDS harness on a disposable 19-pack world and collect its content log."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[1]
RELEASE = HERE.parent/'competitive-survival-2026-10-28'
parser = argparse.ArgumentParser()
parser.add_argument('--image', required=True)
parser.add_argument('--image-id', required=True)
parser.add_argument('--fresh-level', required=True, type=Path)
args = parser.parse_args()

def module(name, path):
    spec = importlib.util.spec_from_file_location(name,path)
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value

harness = module('harness',SOURCE/'server-addons/economy/tools/bedrock/harness.py')
nbt = module('codec',SOURCE/'server-addons/economy/tools/packaging/nbt_codec.py')
stackfile = RELEASE/'RELEASE_STACK.json'
stack = json.loads(stackfile.read_text())
scratch = Path(tempfile.mkdtemp(prefix='bedrock-client-polish-a1-'))
root = harness.validate_disposable_root(str(scratch/'server'))
probe = scratch/'probe.js'
probe.write_text("""import {world,system} from '@minecraft/server';
system.runTimeout(()=>{
  const ready=!!world.structureManager.get('economy:bank_empty');
  console.warn('[ECONOMY_RECEIPT]'+JSON.stringify({probe:'client-polish-a1',bank:ready}));
},200);
""")
original_setup = harness.setup_staging
def setup(folder, probe_js, bank_path):
    original_setup(folder,probe_js,bank_path)
    world = folder/'worlds/Bedrock level'
    original = args.fresh_level.read_bytes()
    name, tags = nbt.NBTReader(original[8:]).parse_root()
    experiments = tags.setdefault('experiments',(10,{}))[1]
    experiments.update({k:(1,1) for k in ('gametest','experiments_ever_used','saved_with_toggled_experiments')})
    body = nbt.NBTWriter().to_bytes(name,tags)
    (world/'level.dat').write_bytes(original[:4]+struct.pack('<I',len(body))+body)
    for category, name in [('behavior_packs','world_behavior_packs.json'),('resource_packs','world_resource_packs.json')]:
        listing = world/name
        packs = json.loads(listing.read_text()) if listing.exists() else []
        for row in stack['packs']:
            if row['category']!=category: continue
            src=SOURCE.parent/row['folder']
            assert {p.relative_to(src).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in src.rglob('*') if p.is_file()}==row['hashes']
            shutil.copytree(src,folder/category/src.name)
            packs.append({'pack_id':row['uuid'],'version':row['version']})
        listing.write_text(json.dumps(packs))
    permissions=folder/'config/default/permissions.json'
    permissions.parent.mkdir(parents=True,exist_ok=True)
    permissions.write_text(json.dumps({'allowed_modules':['@minecraft/server','@minecraft/server-ui','@minecraft/server-admin','@minecraft/server-net']}))
    with (folder/'server.properties').open('a') as f:
        f.write('content-log-console-output-enabled=true\ncontent-log-level=verbose\n')

def collect(container):
    # BDS can emit startup diagnostics on stdout and in separate content-log files.
    subprocess.run(['docker','cp',container+':/run/economy/logs',str(scratch/'content-logs')],capture_output=True)
    files=subprocess.check_output(['docker','exec',container,'find','/run/economy','-iname','*content*log*.txt'],text=True)
    for index,path in enumerate(files.splitlines()):
        subprocess.run(['docker','cp',container+':'+path,str(scratch/f'content-{index}.txt')],check=True)

harness.IMAGE_NAME=args.image
harness.EXPECTED_IMAGE_PREFIX=args.image_id.removeprefix('sha256:')
harness.setup_staging=setup
harness.validate_receipt=lambda receipt: [] if receipt=={'probe':'client-polish-a1','bank':True} else ['Missing startup probe']
with harness.GlobalBDSLock():
    result=harness.run_bds_harness(root,None,60,probe,artifact_collector=collect,interactive_console=True)
print(json.dumps({'status':result['status'],'errors':result['errors'],'serverStarted':result['server_started'],'receipt':result['receipt'],'image':args.image_id,'scratch':str(scratch),'stack':hashlib.sha256(stackfile.read_bytes()).hexdigest()},indent=2))
