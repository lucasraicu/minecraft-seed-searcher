import hashlib,json,os,sys
from pathlib import Path
from experiment import BASE
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(BASE/'candidate-D/src'))
from seed_search.catalog import automation
from seed_search.catalog.harvest import HarvestQueue
from seed_search.catalog.store import AutomationStore

def main():
 result=json.loads((BASE/'D_FINAL_MATRIX.json').read_text());oracle=None;all_orders=[]
 for row in result['rows']:
  root=BASE/row['label'];store=AutomationStore(root);manifest=store.snapshot();manifest['policy_revision']='EXPLICIT_NEW_POLICY'
  with HarvestQueue(root) as q:
   cfg=automation.configuration(root);ledger=automation._ledger(q,cfg)
   record=dict(manifest=manifest,receipts=ledger.receipts(),memberships=ledger.members())
   ids=[r[0] for r in q.conn.execute('SELECT id FROM jobs ORDER BY id')]
   assert q.status()['jobs']=={'complete':4}
  if oracle is None:oracle=record
  else:assert record==oracle,'Full observations/projections/receipts/membership winners differ'
  if row['workers']==2:
   coordinator=row['coordinator'];assert coordinator['commit_order']==ids==coordinator['frozen_order']
   assert coordinator['outcome_high_water']==2
   events=coordinator['native_events'];assert len(events)==4
   intervals=[e['native_interval'] for e in events]
   assert any(min(b,d)>max(a,c) for i,(a,b) in enumerate(intervals) for c,d in intervals[i+1:]),'No simultaneous extraction'
  all_orders.append(ids)
 assert all(o==all_orders[0] for o in all_orders)
 timed=json.loads((HERE/'D_TIMED_SOURCE.json').read_text())
 assert all(hashlib.sha256((BASE/'candidate-D'/f).read_bytes()).hexdigest()==sha for f,sha in timed.items())
 controls=json.loads((BASE/'D_CONTROLS.json').read_text())
 gates=dict(throughput=result['throughput_gain_percent']>=20,
  personal=controls['additional_personal_loss_percent']<=5,
  query_p95=controls['query_p95_regression_percent']<=10 and max(controls['query_p95'].values())<10)
 output=dict(status='QUALIFIED' if all(gates.values()) else 'NOT_ADOPTED',gates=gates,full_parity=True,commit_order=all_orders[0],
  matrix_medians=result['medians'],throughput_gain_percent=result['throughput_gain_percent'],
  additional_personal_loss_percent=controls['additional_personal_loss_percent'],query_p95=controls['query_p95'],query_p95_regression_percent=controls['query_p95_regression_percent'],
  default_world_workers=1,source=str(BASE/'candidate-D'))
 (HERE/'D_RESULTS.json').write_text(json.dumps(output,indent=2)+'\n');print(json.dumps(output))

if __name__=='__main__':main()
