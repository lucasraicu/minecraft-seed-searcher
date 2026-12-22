"""Record every attempt locally. Only --run can start a benchmark."""
import argparse,contextlib,datetime,fcntl,json,os,shutil,sys,subprocess,time,traceback
from pathlib import Path
import report
from report import X,load,sha
T=Path(os.environ['T'])
out=T/'verification'
log=X/'remaining.log'
md=out/'NETHERNET-50.md'
data=out/'nethernet-50.json'
names={'plainStock':'1.26.71.1 stock','plainEndstone':'1.26.71.1 Endstone 0.11.18','headsEndstone':'1.26.71.1 Endstone + heads','oldStock':'Build 58 stock','oldEndstone':'Build 58 Endstone 0.11.15'}
slots=report.variants+report.variants[::-1]
order=[3,4,5,6,7,8,9,10,1,2]
def write(p,s):
    t=p.with_suffix(p.suffix+'.tmp')
    t.write_text(s)
    t.replace(p)
def evidence():
    passed={};attempts=[]
    for folder in sorted(X.glob('*-*-*'),key=lambda p:p.stat().st_mtime):
        if not folder.is_dir():continue
        parts=folder.name.split('-')
        if len(parts)!=3 or parts[0] not in names:continue
        v,slot,stamp=parts;slot=int(slot)
        assert v==slots[slot-1]
        launch=next(folder.glob('*/launch.json'),None)
        f=folder/'result.json'
        a=dict(directory=folder.name,slot=slot,variant=v)
        if launch and '/scratchnic/internal_only.py' not in load(launch)['command']:
            a['status']='Excluded · earlier RakNet trial'
        elif not f.is_file():
            a['status']='No measurement · see launcher log'
        else:
            try:
                r=load(f)
                if not r['accepted']:
                    a['status']='Rejected · '+', '.join(k for k,b in r['checks'].items() if not b)
                else:
                    row=report.summarize(f)
                    assert row['slot']==slot and row['variant']==v
                    if slot in passed:a['status']='Excluded · repeat of accepted slot'
                    else:
                        passed[slot]=row
                        a['status']='Accepted'
            except Exception as exc:
                a['status']='Evidence check failed · '+type(exc).__name__
        attempts.append(a)
    return passed,attempts
def publish():
    rows,attempts=evidence()
    lines=['# Central Town · 50 bots over NetherNet','',f'**{len(rows)} of 10 accepted**. Each row represents one trial. These measurements predate the [device archives](RELEASE-CANDIDATE.md). Slot 9 stopped the historical sequence on an identity mismatch (code 37). The other three Build 58 controls did not run over NetherNet.','',
    '| Slot | Server | Status | Joined | Dropped | Join wave (s) | Median join (s) | Steady TPS | Tick CPU (ms) | Private MiB | Coverage |',
    '|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|']
    for i in order:
        label=names[slots[i-1]]
        if i not in rows:
            state='Rejected · identity (37)' if i==9 else ('Needs review' if any(a['slot']==i and not a['status'].startswith('Excluded') for a in attempts) else 'Unmeasured')
            lines.append(f'| {i} | {label} | {state} | — | — | — | — | — | — | — | — |')
            continue
        r=rows[i];m=r['metrics'];h=r['health'];j=r['joinSeconds']
        lines.append(f"| {i} | {label} | Pass | {h['joined']} | {h['dropped']} | {j['totalWave']:.2f} | {j['median']:.2f} | {m['tps_window_steady']:.3f} | {m['tick_cpu_ms_per_tick_steady']:.2f} | {m['private_mib_steady']:.1f} | {r['coverage']['actual']:.1%} |")
    lines+=['','## Method and limits','',
    'Build 58 uses 1.26.60.6. Each local trial uses an isolated copy of the comparison save, 50 moving bots, view 8, simulation 4 and 75 steady seconds with at least 80% coverage. The upstream harness flags the copied world. Local checks allow that single reason. Other failures stay excluded.',
    '', 'Each server gets three logical CPUs and the bot runner shares one with the harness. The runner recommends four bot CPUs. See the [recorded evidence](nethernet-50.json) for coverage, bot CPU, host load, movement and errors. The first stock run used the isolated interface for signaling. Subsequent trials use loopback for signaling to avoid shared-address throttling. Endstone settings remain unchanged. These measurements cannot establish internet latency, physical device performance or NAT behavior.',
    '', 'Build 58 RakNet trials oldStock-1 and oldEndstone-2 each admitted 50/50. Both are excluded for the transport mismatch. The 1.26.71.1 stock RakNet attempt plainStock-3-170448 admitted 0/50. One early Endstone launch lacked a platform record. The first Endstone shared-address trial returned 49 HTTP 429 responses. The accepted trials used loopback, which bypasses the per-address throttle. They do not measure simultaneous joins over a shared external address. With two trials per variant, no speedup from heads is established.','', '## Attempt log','']
    lines.extend(f"- `{a['directory']}` · {a['status']}" for a in attempts)
    summary={}
    for v in names:
        pair=[r for r in rows.values() if r['variant']==v]
        if len(pair)!=2:continue
        summary[v]={}
        for k in ('tps_window_steady','tick_cpu_ms_per_tick_steady','private_mib_steady','tps_load_low5'):
            values=[r['metrics'][k] for r in pair]
            summary[v][k]={'mean':sum(values)/2,'range':max(values)-min(values)}
    if summary:
        lines+=['','## Completed pairs','','| Server | Mean TPS | TPS spread | Mean CPU ms/tick | Mean MiB |','|---|---:|---:|---:|---:|']
        for v,s in summary.items():
            lines.append(f"| {names[v]} | {s['tps_window_steady']['mean']:.3f} | {s['tps_window_steady']['range']:.3f} | {s['tick_cpu_ms_per_tick_steady']['mean']:.2f} | {s['private_mib_steady']['mean']:.1f} |")
    write(data,json.dumps(dict(official=False,order=order,slots=slots,accepted=rows,attempts=attempts,summary=summary),indent=2)+'\n')
    write(md,'\n'.join(lines)+'\n')
    return rows
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--run',action='store_true')
    args=parser.parse_args()
    with (X/'campaign.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        rows=publish()
        todo=[i for i in order[2:] if i not in rows]
        print(len(rows),'accepted,',len(todo),'queued.',md)
        if not args.run or not todo:return
        assert 3 in rows and 4 in rows
        import bench_net
        for n,i in enumerate(todo):
            if n:time.sleep(60)
            v=slots[i-1]
            if subprocess.check_output(['docker','ps','-q']).strip():raise SystemExit('Another container is active. Queue paused.')
            if shutil.disk_usage(X).free<3*1024**3:raise SystemExit('Low scratch space. Queue paused.')
            print('Running',i,names[v],flush=True)
            try:
                with log.open('a') as stream,contextlib.redirect_stdout(stream),contextlib.redirect_stderr(stream):
                    print(datetime.datetime.now().isoformat(),i,v,flush=True)
                    try:bench_net.run(v,i)
                    except BaseException:
                        traceback.print_exc()
                        raise
            finally:
                rows=publish()
            if i not in rows:raise SystemExit(f'Slot {i} did not qualify. Evidence saved. Queue paused.')
            print('Recorded',i,rows[i]['metrics']['tps_window_steady'],'TPS')
        print('Complete.',md)
if __name__=='__main__':main()
