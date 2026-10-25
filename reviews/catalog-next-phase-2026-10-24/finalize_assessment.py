"""Assemble measured assessment; keep individual trial evidence intact."""
import json
from pathlib import Path
from experiment import BASE
HERE=Path(__file__).resolve().parent
if __name__=='__main__':
 rows=[]
 for case in ('sparse','dense'):
  label='E-native-all-'+case;report=json.loads((BASE/(label+'.json')).read_text())
  profile=json.loads(next((BASE/label).glob('staging/*/*/serial-profile.json')).read_text())
  wall=profile['counters']['all_backend_operations']['wall'];fraction=wall/report['seconds']
  rows.append(dict(case=case,pipeline_seconds=report['seconds'],backend_operations_seconds=wall,backend_operations_cpu=profile['counters']['all_backend_operations']['cpu'],wall_fraction=fraction,optimistic_infinite_backend_speedup=1/(1-fraction),stages=report['stages'],counters=profile['counters']))
 assessment=json.loads((BASE/'E_GPU_ASSESSMENT.json').read_text());assessment['expanded_profiles']=rows
 assessment['limitations']=['Native-backed wrappers include Python conversion/guards, not just GPU-eligible instructions. Removing them entirely is optimistic. Other native paths (e.g. tiny private sweep/spawn adapter) are outside this aggregate.','Two known-world diagnostic profiles, not population/fleet capacity or a device benchmark.','Do not add overlapping inclusive counters. No GPU implementation/device execution authorized or performed.']
 assessment['recommendation']='Continue CPU summary/serialization/refinement bookkeeping and serving cold-start work before catalog GPU. At most propose a separate small personal seed/village screening GPU parity experiment; no catalog/fleet speed claim.'
 (HERE/'GPU_ASSESSMENT.json').write_text(json.dumps(assessment,indent=2)+'\n')
 http=json.loads((BASE/'E_HTTP_RESULTS.json').read_text());checks=json.loads((BASE/'E_INDEX_CHECKS_V2.json').read_text());recovery=json.loads((BASE/'E_RECOVERY.json').read_text());build=json.loads((BASE/'E-index/manifest.json').read_text())
 result=dict(status='STUDY_COMPLETE_KEEP_SQLITE',http=http,correctness={k:v for k,v in checks.items() if k!='bitmap_records'},recovery=recovery,index_build={k:v for k,v in build.items() if k!='chunks'},
  adoption='No database migration or derived-index production integration. Keep SQLite control + immutable CAS + existing guarded views; measured custom/DuckDB variants do not justify extra lifecycle complexity.',
  remaining_risks=['True cold API query timed out in all four arms; projection-cold queries with verified context preloaded passed. This study does not fix that service readiness/decoding issue.','Only one HTTP trial per arm; small differences are not robust speed wins. Filesystem cache warm; no cold-disk/power-loss/fleet claim.','Concurrent writer replays validated entry metadata into a separate experimental table; it is not full native ingestion or a writer saturation test. Stage B measured full ingestion separately.','Experimental index lacks production backup/GC/generation integration; SQLite/DuckDB commit-kill and immutable-index checksum/restore proofs are bounded.','Dense versus Roaring intersection is an isolated kernel; empty initial predicate result retained, additional nonempty16437/17983-row case measured separately.'])
 (HERE/'DATABASE_ASSESSMENT.json').write_text(json.dumps(result,indent=2)+'\n')
 print(json.dumps(dict(status='ASSESSMENTS_WRITTEN',gpu_profiles=[{k:v for k,v in r.items() if k not in ('stages','counters')} for r in rows],database=result['adoption'])))
