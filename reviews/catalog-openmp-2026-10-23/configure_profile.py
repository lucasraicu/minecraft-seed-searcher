"""Prepare a fresh, paused catalog execution workspace; never starts harvesting."""
import argparse,json,os,sys
from pathlib import Path
# Set before imports/native runtime initialization. Existing processes untouched.
os.environ['KMP_BLOCKTIME']='0';os.environ['OMP_MAX_ACTIVE_LEVELS']='1'
for key in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','VECLIB_MAXIMUM_THREADS'):os.environ[key]='1'
ROOT=Path(__file__).resolve().parents[2]
sys.path[:0]=[str(ROOT/'src'),str(ROOT)]

def main():
 from seed_search.catalog.automation import configure,control,configuration
 from seed_search.catalog.accelerators import pin as accelerators
 from seed_search.catalog.native_execution import pin as execution
 from seed_search.catalog.store import AutomationStore
 from seed_search.catalog.registry import digest
 parser=argparse.ArgumentParser(description=__doc__)
 parser.add_argument('--from-root',type=Path,required=True);parser.add_argument('--root',type=Path,required=True)
 parser.add_argument('--threads',type=int,choices=[1,2,4,8],required=True)
 args=parser.parse_args()
 if args.root.exists():raise ValueError('Use a fresh workspace; existing roots never repinned')
 source=args.from_root/'automation/configuration.json';before=source.read_bytes();old=json.loads(before)
 # Load only source registry artifact; no native source repin or data writes to old root.
 registry=AutomationStore(args.from_root).artifacts.get_json(old['registry_artifact'])
 options=dict(old['options']);options.pop('derivation',None)
 options.update(accelerators=accelerators(),execution=execution(args.threads))
 configure(args.root,old['identity'],options,catalog_registry=registry)
 state=control(args.root,'pause');assert state['state']=='paused'
 assert source.read_bytes()==before
 value=configuration(args.root)
 print(json.dumps(dict(status='PREPARED_PAUSED',root=str(args.root),threads=args.threads,policy_revision=value['policy_revision'],execution_revision=value['options']['execution']['revision'],registry_revision=digest(registry),started_harvesting=False),indent=2))

if __name__=='__main__':main()
