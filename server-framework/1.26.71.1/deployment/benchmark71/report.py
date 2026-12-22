"""Read stored run evidence only. Reject partial or inconsistent comparisons."""
import json,os,gzip,hashlib,math,statistics as st
from pathlib import Path
X=Path(os.environ['X']);S=Path(os.environ['S'])
variants=['oldStock','oldEndstone','plainStock','plainEndstone','headsEndstone']
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def load(p):return json.loads(p.read_text())
def summarize(file):
    r=load(file);v=r['variant']
    assert v in variants and r['accepted'] and all(r['checks'].values())
    src=X/('study58' if v.startswith('old') else 'study71')
    run=next((src/'results'/Path(r['diagnostics']).parent.name).glob('*/run.json'))
    d=load(run);m=d['marks'];health=d['health'];spread=d['spread']
    assert 'nethernet' in d['bot']['argv']
    assert d['status_reasons']==['world_fresh: the world existed before launch']
    assert not d['flags'] and d['placement']['verified'] and d['placement']['server_cpus']==[0,1,2] and d['placement']['bot_cpus']==[3]
    assert health['joined']==spread['players']==spread['cells_occupied']==50 and not any(health[k] for k in ('died','failed','dropped','decode_errors'))
    assert d['workload']['sha256']=='fd619a1e71d75a6fe996df2f51e58b1666add14403e9b36997e379c874165de4'
    assert m['steady1']-m['steady0']>=74.99 and r['coverage']['actual']>=.8
    packets=[json.loads(l) for l in gzip.open(run.parent/'bots.jsonl.gz','rt')]
    protocol=next(i for i in packets if i['ev']=='hello')['build']['protocol']
    assert protocol==(2225 if v.startswith('old') else 2259)
    joins=sorted(i['join_ms']/1000 for i in packets if i['ev']=='spawned')
    assert len(joins)==50
    timers=dict(median=round(st.median(joins),3),p90=round(joins[44],3),max=round(joins[-1],3),totalWave=round(m['alljoined']-m['bots_start'],3))
    steps=[{a[0]:(a[3],a[5]) for a in i['rows']} for i in packets if i['ev']=='progress' and m['steady0']<m['bots_start']+i['mono_ms']/1000<m['steady1']]
    assert len(steps)>=12 and all(len(i)==50 for i in steps)
    moves=[max(math.dist(steps[0][k],s[k]) for s in steps) for k in steps[0]]
    assert min(moves)>1
    host={k:{'load':r[k]['load_average'],'top':[[c,Path(p).name] for c,p in r[k]['top_processes']]} for k in ['before','after']}
    return dict(slot=int(file.parent.name.split('-')[1]),variant=v,rawId=run.parent.name,runHash=sha(run),resultHash=sha(file),
                joinSeconds=timers,protocol=protocol,workload=d['workload']['sha256'],health=health,spread=spread,retp=d['interventions']['retp'],
                moved=len(moves),minObservedExcursion=round(min(moves),2),steadySeconds=round(m['steady1']-m['steady0'],3),
                steadyForeignCores=d['interference']['windows']['steady']['foreign_cores'],host=host,
                checks=r['checks'],coverage=r['coverage'],metrics=r['measurements'])
if __name__=='__main__':
    runs=sorted([summarize(f) for f in X.glob('*-*-*/result.json') if load(f)['accepted'] and '/scratchnic/internal_only.py' in load(next(f.parent.glob('*/launch.json')))['command']],key=lambda row:row['slot'])
    for r in runs:print(r['slot'],r['variant'],r['moved'],r['metrics']['tps_window_steady'])
    assert [r['variant'] for r in runs]==variants+variants[::-1]
    assert [r['slot'] for r in runs]==list(range(1,11))
    summary={}
    for v in variants:
        group=[r for r in runs if r['variant']==v]
        summary[v]={}
        for field in ['tps_window_steady','tick_cpu_ms_per_tick_steady','private_mib_steady','tps_load_low5','process_cores_steady']:
            values=[r['metrics'][field] for r in group]
            summary[v][field]={'mean':round(st.mean(values),5),'range':round(max(values)-min(values),5)}
        print(v,[a['mean'] for a in summary[v].values()])
    (X/'rc-benchmarks.json').write_text(json.dumps(dict(official=False,reason='Copied comparison world',summary=summary,runs=runs),indent=2)+'\n')
