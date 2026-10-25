"""Real-clock finite known-world ingestion; canonical facts only for starting corpus."""
import argparse,hashlib,json,os,sys,time,subprocess,importlib.util
from pathlib import Path
from contextlib import contextmanager
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-next-20261024')
ROOT=Path('/Users/lucasraicu/Downloads/minecraft-seed-searcher');HERE=Path(__file__).resolve().parent
SOURCE=Path(os.environ.get('CPU_SOURCE',str(BASE/'candidate')));sys.path.insert(0,str(SOURCE/'src'))
OLD=ROOT.parent/'minecraft-cpu-steps123-20261023/catalog-copy'

def save(path,value):path.parent.mkdir(parents=True,exist_ok=True);path.write_text(json.dumps(value,indent=2,allow_nan=False)+'\n')

def config(root):
 from seed_search.catalog import automation
 from seed_search.catalog.accelerators import pin as accelerators
 from seed_search.catalog.native_execution import pin as execution
 old=json.loads((BASE/'source-config.json').read_text());registry=json.loads((BASE/'source-registry.json').read_text())
 options=dict(old['options']);options.pop('derivation',None);options.update(accelerators=accelerators(),execution=execution(int(os.environ.get('CATALOG_THREADS','4')),**({'checkpoint':os.environ['CATALOG_CHECKPOINT']} if os.environ.get('CATALOG_CHECKPOINT') else {}),**({'publication':os.environ['CATALOG_PUBLICATION']} if os.environ.get('CATALOG_PUBLICATION') else {}),**({'world_workers':int(os.environ['CATALOG_WORLD_WORKERS'])} if os.environ.get('CATALOG_WORLD_WORKERS') else {})))
 automation.configure(root,old['identity'],options,catalog_registry=registry)
 return automation.configuration(root),registry

def prepare_cohort():
 from seed_search.catalog.store import AutomationStore
 store=AutomationStore(OLD);manifest=store.snapshot();worlds=manifest['worlds'];chosen=[]
 # Freeze exact saved IDs/metadata rather than a fresh random search.
 saved=json.loads((OLD.parent/'cohort.json').read_text())['cases']
 selected={row['world_id'] for row in saved}
 for i in range(4):selected.add(worlds[round(i*(len(worlds)-1)/3)]['world_id'])
 for seed in ('5057215709995716245','4907165118633936246'):
  entry=next(w for w in worlds if w['identity']['seed']==seed);selected.add(entry['world_id'])
 for entry in worlds:
  if len(selected)>=12:break
  selected.add(entry['world_id'])
 assert len(selected)==12,len(selected)
 for entry in worlds:
  if entry['world_id'] in selected:
   value=store._bundle(store.artifacts.get_json(entry['artifact']),entry)
   chosen.append(dict(seed=entry['identity']['seed'],world_id=entry['world_id'],anchors=value['observation']['anchors'],structures=sum(len(v) for v in value['observation']['structures'].values())))
 assert len(chosen)==12,len(chosen)
 save(BASE/'cohort.json',dict(source_snapshot=store._binding()['snapshot_id'],source=str(OLD),cases=chosen,withheld_world_ids=sorted(selected)))
 print(json.dumps(dict(status='PASS',cohort_worlds=len(chosen))))

def seed_existing(root,*,limit=None):
 from seed_search.catalog import automation
 from seed_search.catalog.store import AutomationStore
 from seed_search.catalog.harvest import HarvestQueue
 from seed_search.catalog.product_evaluation import evaluate_products
 from seed_search.catalog.retention import automation_offers_v3
 from seed_search.catalog.registry import digest
 cfg=automation.configuration(root);reg=automation.policy_registry(root,cfg);store=AutomationStore(root);old=AutomationStore(OLD)
 cohort=json.loads((BASE/'cohort.json').read_text());withheld=set(cohort['withheld_world_ids']);rows=[];started=time.perf_counter()
 entries=[e for e in old.snapshot()['worlds'] if e['world_id'] not in withheld]
 if limit is not None:entries=entries[:limit]
 with HarvestQueue(root) as q:
  ledger=automation._ledger(q,cfg)
  for index,entry in enumerate(entries):
   value=old._bundle(old.artifacts.get_json(entry['artifact']),entry);obs=value['observation'];summaries=value['summaries']
   assert value['registry']==reg,'Starting corpus registry differs; no relabeling'
   extension=old.artifacts.get_json(value['extension_artifact']) if value['extension_artifact'] is not None else None
   # Preserve exact compressed immutable references; restaging can choose a
   # different compression representation and therefore a different CAS identity.
   from seed_search.catalog.ingestion import atomic_bytes,verify_no_symlinks
   refs=[entry['artifact']]+([value['extension_artifact']] if value['extension_artifact'] is not None else [])
   for ref in refs:
    old.artifacts._validate_manifest(ref)
    src=verify_no_symlinks(old.artifacts.root/ref['relative_key']);raw=src.read_bytes()
    assert hashlib.sha256(raw).hexdigest()==ref['sha256']
    atomic_bytes(store.artifacts.root/ref['relative_key'],raw)
   artifact=entry['artifact']
   assert store.artifacts.get_json(artifact)==value,'Copied canonical bundle changed'
   evaluations=evaluate_products(obs);receipt=dict(world_id=entry['world_id'],identity=obs['identity'],observation_id=digest(obs),artifact=artifact,evaluations=evaluations,replay=dict(resumable=False,source_snapshot=cohort['source_snapshot']))
   ledger.offer(receipt,automation_offers_v3(obs,summaries,evaluations,registry=reg))
   rows.append(dict(world_id=entry['world_id'],artifact=artifact['sha256']))
   if index==4:
    projection=(time.perf_counter()-started)/5*len(entries)
    if projection>240:raise RuntimeError('Starting corpus preparation projects >240s; retain partial root and revise before full matrix')
  sid=automation.publish(store,ledger,cfg)
 receipt=dict(status='PASS',known_worlds=len(rows),retained_worlds=len(store.snapshot()['worlds']),source_snapshot=cohort['source_snapshot'],snapshot_id=sid,seconds=time.perf_counter()-started,rows=rows,setup_not_native_discovery=True)
 save(root/'starting-corpus.json',receipt);return receipt


def run_campaign(args):
 from seed_search.catalog import automation
 from seed_search.catalog.harvest import HarvestQueue,make_descriptor
 from seed_search.catalog.harvest_native import extract_native
 from seed_search.catalog.registry import digest
 from seed_search.catalog.store import AutomationStore
 from seed_search.catalog import biome_extension,summaries_v3_spatial
 root=BASE/args.label
 if args.prepared:
  assert root.exists() and not args.seed_existing
  cfg=automation.configuration(root);reg=automation.policy_registry(root,cfg)
  starting=json.loads((root/'starting-corpus.json').read_text())
  assert starting['status']=='PASS' and starting['known_worlds']==args.starting_worlds
  with HarvestQueue(root) as prepared_queue:assert prepared_queue.status()['jobs']=={}
 else:
  if root.exists():raise FileExistsError(root)
  cfg,reg=config(root);starting=seed_existing(root,limit=args.starting_worlds) if args.seed_existing else None
 cohort=json.loads((BASE/'cohort.json').read_text());seeds=[r['seed'] for r in cohort['cases']]
 if os.environ.get('CATALOG_FOUR_SEEDS'):seeds=json.loads(os.environ['CATALOG_FOUR_SEEDS'])
 if args.limit:seeds=seeds[:args.limit]
 descriptor=make_descriptor(dict(sequence='manifest',manifest_seeds=seeds),0,len(seeds),cfg['identity'],digest(['known-world-continuous-v1',seeds]),root,caps=dict(sample_cap=len(seeds),pending_cap=len(seeds),world_seconds=120,total_seconds=600,output_bytes=2<<30,max_attempts=1),pipeline_revision=os.environ.get('CATALOG_ORDER_NAMESPACE',cfg['policy_revision']))
 with HarvestQueue(root) as queue:queue.register(descriptor)
 stages={};jobs=[];queue_samples=[];timed_bytes=[];original_popen=subprocess.Popen
 def popen(command,*a,**kw):
  if isinstance(command,list) and command[1:3]==['-m','seed_search.catalog.harvest_native']:
   # Child request is on stdin, so frozen task/checkpoint map supplies seed.
   task_id=Path(command[-1]).parent.parent.name
   from seed_search.catalog.harvest import HarvestQueue
   with HarvestQueue(root) as lookup:seed=lookup.conn.execute('SELECT seed FROM jobs WHERE id=?',(task_id,)).fetchone()[0]
   mode='replay' if os.environ.get('CATALOG_REPLAY_FOUR') else 'none'
   command=[command[0],str(HERE/'production_benchmark.py'),'--native-child',mode,str(BASE/('trace-'+seed+'.json.gz')),command[-1]]
   # Avoid expensive qualification-only historical archive capture in real throughput.
   kw['env']=dict(kw.get('env',os.environ),CATALOG_ARCHIVE='0')
  return original_popen(command,*a,**kw)
 subprocess.Popen=popen
 def timed(name,fn):
  def call(*a,**kw):
   before=time.perf_counter();cpu=time.process_time()
   try:return fn(*a,**kw)
   finally:
    r=stages.setdefault(name,dict(seconds=0,cpu=0,calls=0));r['seconds']+=time.perf_counter()-before;r['cpu']+=time.process_time()-cpu;r['calls']+=1
  return call
 old_ext=biome_extension.extract_extension;old_summary=summaries_v3_spatial.summarize_v3_spatial
 biome_extension.extract_extension=timed('extension',old_ext);summaries_v3_spatial.summarize_v3_spatial=timed('summaries',old_summary)
 def extract(job,remaining):
  before=time.perf_counter()
  with HarvestQueue(root) as queue:
   queue_samples.append(queue.status())
   value=extract_native(job,min(120,remaining),heartbeat=queue.heartbeat,protocol=2,options=cfg['options'])
  assert not value['metrics'].get('resource_stop'),value['metrics']
  jobs.append(dict(seed=job['identity']['seed'],task_id=job['task_id'],seconds=time.perf_counter()-before,observation_id=digest(value),checkpoint=str(job['checkpoint'])))
  return value
 def publish(store,ledger):
  before=time.perf_counter();result=automation.publish(store,ledger,cfg)
  timed_bytes.append(dict(seconds=time.perf_counter()-before,retained=len(ledger.retained_worlds()),population=ledger.population()))
  return result
 from process_metrics import measure
 parent_metrics=None
 before=time.perf_counter()
 try:
  with measure() as parent_metrics:result=automation.run(root,extract=extract,publisher=publish,max_worlds=len(seeds))
 finally:
  subprocess.Popen=original_popen;biome_extension.extract_extension=old_ext;summaries_v3_spatial.summarize_v3_spatial=old_summary
 elapsed=time.perf_counter()-before
 assert result['completed']==len(seeds) and result['failed']==0,result
 store=AutomationStore(root);manifest=store.snapshot();automation.control(root,'pause')
 data=dict(status='PASS',label=args.label,scope='Continuous real-clock known-world replay; no cached native answers',seconds=elapsed,attempted=len(seeds),completed=result['completed'],worlds_per_second=result['completed']/elapsed,retained_worlds=len(manifest['worlds']),population_worlds=manifest['population_worlds'],starting=starting,jobs=jobs,stages=stages,publication=timed_bytes,snapshot_id=store._binding()['snapshot_id'],on_disk_bytes=sum(p.stat().st_size for p in root.rglob('*') if p.is_file()),configuration=cfg,coordinator=result,personal_live_modified=False,parent_metrics=parent_metrics,child_metrics=[json.loads(p.read_text()) for p in root.glob('staging/*/*/process-metrics.json')],queue_samples=queue_samples,queue_final=result['queue'],admitted=len(seeds),failed=result['failed'])
 save(BASE/(args.label+'.json'),data);print(json.dumps({k:v for k,v in data.items() if k not in ('configuration','jobs','starting')}),flush=True)

def main():
 p=argparse.ArgumentParser();p.add_argument('action',choices=['cohort','campaign','fixture']);p.add_argument('--label');p.add_argument('--seed-existing',action='store_true');p.add_argument('--prepared',action='store_true');p.add_argument('--limit',type=int);p.add_argument('--starting-worlds',type=int,default=24)
 args=p.parse_args()
 if args.action=='cohort':return prepare_cohort()
 if args.action=='fixture':
  root=BASE/args.label
  if root.exists():raise FileExistsError(root)
  config(root);return seed_existing(root,limit=args.starting_worlds)
 return run_campaign(args)
if __name__=='__main__':main()
