import json,sys
from pathlib import Path
from experiment import BASE
sys.path.insert(0,str(BASE/'after-D/src'))
from seed_search.catalog.store import AutomationStore

if __name__=='__main__':
 report=json.loads((BASE/'E-native-profile.json').read_text());profile=json.loads(next((BASE/'E-native-profile').glob('staging/*/*/serial-profile.json')).read_text())
 counters=profile['counters'];total=report['seconds'];fractions={k:counters[k]['wall']/total for k in ('native_biome_points','native_structures')}
 fractions['both_wrapped_calls']=sum(fractions.values())
 store=AutomationStore(BASE/'E-native-profile');manifest=store.snapshot();entry=manifest['worlds'][0];bundle=store.world(None,entry['world_id'])
 obs=bundle['observation'];ref=entry['artifact']
 packets=dict(seed_id_bytes=8,canonical_bundle_wire_bytes=ref['byte_length'],canonical_bundle_json_bytes=ref['uncompressed_length'],
  biome_points={d:len(rows) for d,rows in obs['biomes'].items()},structures=sum(len(v) for v in obs['structures'].values()),summaries=len(bundle['summaries']),
  projection_wire_bytes=sum(v['byte_length'] for v in entry['summary_artifacts'].values()),extension_wire_bytes=bundle['extension_artifact']['byte_length'] if bundle['extension_artifact'] else 0)
 result=dict(status='PASS',scope='Single known sparse-world normal-clock CPU profile, native4, opt-in checkpoint/publication, no GPU device execution. Inclusive counters overlap; not population capacity.',pipeline_seconds=total,child_seconds=report['stages']['full_native_child'],stages=report['stages'],profile=counters,
  wall_fractions=fractions,compute_only_infinite_speedup_bound={k:1/(1-v) for k,v in fractions.items()},packet_accounting=packets,
  decision='Do not prioritize catalog GPU throughput work yet: wrapped biome+structure calls occupy only a small measured wall share. Prioritize CPU validation/serialization/summary/publication and cold serving; retain SQLite. A future personal seed/village screening GPU experiment is separate and must measure exact parity plus continuation/transfer; no fleet extrapolation.')
 (BASE/'E_GPU_ASSESSMENT.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='profile'}))
