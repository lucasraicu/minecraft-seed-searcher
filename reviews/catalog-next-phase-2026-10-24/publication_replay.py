"""Replay frozen B facts into fresh ledgers; all generations are independently checked."""
import json,os,sys,time
from pathlib import Path
from experiment import BASE
SOURCE=Path(os.environ['CPU_SOURCE']);sys.path.insert(0,str(SOURCE/'src'))
from continuous import config,save
from seed_search.catalog import automation
from seed_search.catalog.store import AutomationStore
from seed_search.catalog.harvest import HarvestQueue
from seed_search.catalog.retention import automation_offers_v3
from seed_search.catalog.ingestion import atomic_bytes
from seed_search.catalog.registry import digest

def main():
 label=sys.argv[1];root=BASE/label
 assert not root.exists()
 cfg,reg=config(root);old=AutomationStore(BASE/'B-fresh')
 if os.environ.get('CATALOG_PUBLICATION'):
  from seed_search.catalog.publication_fast import PublicationStore
  store=PublicationStore(root)
 else:store=AutomationStore(root)
 seeds=[j['seed'] for j in json.loads((BASE/'B-fresh.json').read_text())['jobs']][:8]
 with HarvestQueue(BASE/'B-fresh') as q:
  receipts=automation._ledger(q,json.loads((BASE/'B-fresh.json').read_text())['configuration']).receipts()
 by_seed={r['identity']['seed']:r for r in receipts}
 generations=[];times=[]
 with HarvestQueue(root) as q:
  ledger=automation._ledger(q,cfg)
  for seed in seeds:
   receipt=by_seed[seed];value=old._bundle(old.artifacts.get_json(receipt['artifact']),receipt)
   for ref in [receipt['artifact']]+([value['extension_artifact']] if value.get('extension_artifact') else []):
    atomic_bytes(store.artifacts.root/ref['relative_key'],old.artifacts._read_verified_raw(ref))
   ledger.offer(receipt,automation_offers_v3(value['observation'],value['summaries'],receipt['evaluations'],registry=reg))
   before=time.perf_counter();sid=automation.publish(store,ledger,cfg);times.append(time.perf_counter()-before)
   manifest=store.snapshot();assert digest(manifest)==sid
   # These checks are outside the publication timer, inside the cumulative cap.
   for entry in manifest['worlds']:
    # Full manifest parity binds every projection reference. Check every referenced
    # wire object each generation; no need to revalidate unchanged decoded rows.
    # Canonical source bundles were fully validated above on entry to the corpus.
    for ref in [entry['artifact'],*entry['summary_artifacts'].values()]:
     store.artifacts._read_verified_raw(ref)
   manifest['policy_revision']='EXPLICIT_NEW_POLICY'
   generations.append(dict(manifest=manifest,receipts=ledger.receipts(),members=ledger.members()))
 report=dict(status='PASS',source=str(SOURCE),seeds=seeds,publication_seconds=times,total_seconds=sum(times),generations=generations)
 save(BASE/(label+'.json'),report)
 print(json.dumps({k:v for k,v in report.items() if k!='generations'}))

if __name__=='__main__':main()
