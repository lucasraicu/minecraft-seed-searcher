"""Correct a Phase B allocation at a verified cohort boundary."""
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import upper_b as b
from upper_b import a, C, p, rc, require, runs


def corrected_cpu(a_root, summary, groups):
    cpu = [0.]*4
    for g in groups:
        receipts = [p.opened(f) for f in a_root.glob(g['run']+'-*.json')]
        cursor = 0
        for receipt in sorted(receipts, key=lambda v: v['target']):
            require(receipt['previous'] == cursor < receipt['target'], 'Timing coverage gap or overlap')
            cursor = receipt['target']
            cpu[g['tier']] += receipt['cost']['cpu']
        require(cursor == g['count'], 'Incomplete timing coverage')
    total = summary['cpu']
    common = total-sum(cpu)
    require(0 <= common < .05*total, 'Unreconciled Phase A CPU')
    cpu = [c+common*t['inputs']/summary['total'] for c,t in zip(cpu,summary['tiers'])]
    tiers = [dict(t,cpu_s=c,ge600_per_cpu_hour=t['hits']['600']*3600/c)
             for t,c in zip(summary['tiers'],cpu)]
    top600 = sum(t['hits']['600'] for t in tiers[:2])
    rest600 = sum(t['hits']['600'] for t in tiers[2:])
    top650 = sum(t['hits']['650'] for t in tiers[:2])
    rest650 = sum(t['hits']['650'] for t in tiers[2:])
    require(rest600 > 0 and rest650 > 0, 'Undefined rate ratio')
    ratio = top600*sum(cpu[2:])/(rest600*sum(cpu[:2]))
    outcome = a.decision(summary['intervals'][0],top650/rest650,ratio)
    return dict(tiers=tiers, recommendation=outcome, cpu_ratio=ratio,
                original_recommendation=summary['recommendation'], phase_a=summary['digest'])


def wait_boundary(root, old, stop):
    """Request pause only after the active campaign's stock/polish receipt exists."""
    marker = old/'pause.request'
    require(not marker.exists(), 'Old search already has a pause request')
    selected = None
    while runs.lock_held(old):
        require(not stop(), 'Stopped before boundary')
        state = p.load(old/'status.json')
        active = state.get('run')
        if active != selected and active:
            selected = active
            b.status(root,'waiting for active cohort verification',run=selected)
        if selected and (runs.RUNS_ROOT/selected/'finished.json').exists():
            # The old controller next makes its verified SQLite backup, then checks stop().
            p.seal(root/'handoff.json',dict(after=selected,utc=time.time()))
            with marker.open('x') as f:
                f.write('Verified-boundary allocation correction\n')
            break
        time.sleep(.2)
    while runs.lock_held(old):
        require(not stop(), 'Stopped during handoff')
        time.sleep(.25)
    attempts = sorted(old.glob('attempt-*.log'))
    require(bool(attempts), 'Missing old launch receipt')
    receipt = attempts[-1].with_suffix('.rc')
    while not receipt.exists():
        require(not stop(), 'Stopped waiting for exit receipt')
        time.sleep(.25)
    state = p.load(old/'status.json')
    code = receipt.read_text().strip()
    require(code == '0' or (marker.exists() and state['stage']=='stopped' and
            ('Stopped' in state.get('reason','') or 'Paused' in state.get('reason','') or
             'Interrupted at' in state.get('reason',''))), 'Unexpected old Phase B failure')
    return dict(exit=code,state=state)


def reconcile_old(root, old, parents, costs, reserve, upper, stock, stop):
    """Preserve every old reservation. Complete any partially searched race cohort."""
    used, reserved, reports = [0]*4, set(), {}
    manifests = sorted(old.glob('cohort-*.json'))
    known = {p.opened(f)['job']['run'] for f in manifests}
    require(all(d.name in known for d in runs.RUNS_ROOT.glob('upper-ab-v1-b[0-9]*')),
            'Unexpected old Phase B reservation')
    for f in manifests:
        m = p.opened(f)
        g = m['job']
        path = runs.RUNS_ROOT/g['run']
        if not path.exists():
            reports[g['run']] = dict(uncreated=True)
            continue
        require((path/'campaign.sqlite').is_file(),'Incomplete reservation requires recovery')
        lows = {u['low32'] for u in g['units']}
        require(len(lows)==len(g['units']) and not (lows&reserved),'Duplicate old reservation')
        reserved.update(lows)
        with C.Campaign(path,upper) as c:
            committed = a.inspect_campaign(c,g)
        if committed == 0 and not (path/'finished.json').exists():
            reports[g['run']] = dict(reserved_unsearched=g['count'])
            continue
        if not (path/'finished.json').exists():
            require(not list(path.glob('final-*.json')), 'Ambiguous old verification debit')
            b.status(root,'finishing interrupted old cohort',run=g['run'],committed=committed)
            for target in range(b.WINDOW,g['count']+b.WINDOW,b.WINDOW):
                a.sweep(root,g,min(target,g['count']),upper,stock,stop)
            a.finish(g,upper,stock,stop)
        receipt = p.load(path/'finished.json')
        with C.Campaign(path,upper) as c:
            n = c.conn.execute('SELECT count(*) FROM results').fetchone()[0]
            require(a.inspect_campaign(c,g)==g['count']==receipt['scheduled'] and
                    C.meta(c.conn)['status']==C.meta(c.conn)['polish']=='complete' and
                    receipt['identity']==C.meta(c.conn)['identity_digest'] and
                    receipt['stock']['qualifiers']==n and receipt['stock']['receipts']==24 and
                    receipt['export_sha256']==a.sha(path/'polished.json'), 'Old verification mismatch')
        old_finished = old/f"finished-{g['run']}.json"
        if old_finished.exists():
            saved = p.opened(old_finished)
            require(saved['schedule']==m['digest'] and saved['stock']==receipt and
                    saved['backup']['sha256']==a.sha(old/(g['run']+'.sqlite')), 'Old backup drift')
            measured = max(0.,saved['timing']['wall']-saved['finish_wall'])/g['count']
            costs[g['tier']] = max(costs[g['tier']],measured)
            reserve = max(reserve,saved['finish_wall'])
        else:
            backup = b.copy_verify(path/'campaign.sqlite',root/(g['run']+'.sqlite'),False)
            p.seal(root/f"recovered-{g['run']}.json",dict(stock=receipt,backup=backup,job=m['digest']))
        used[g['tier']] += g['count']
        reports[g['run']] = dict(verified=g['count'],qualifiers=n)
    require(sum(used)<=b.CAP,'Old search exceeds budget')
    with runs.writer_lock(runs.RUNS_ROOT):
        for parent in parents:
            excluded,_ = rc.collect_exclusions(runs.RUNS_ROOT,skip_run_ids=[parent['group']['run']])
            parent['remaining'] = [u for u in parent['remaining'] if u['low32'] not in excluded and u['low32'] not in reserved]
    return used,reports,reserve


def main(root):
    require(root==a.BASE/'upper-b-corrected-v1' and root==root.resolve(),'Wrong correction root')
    signal = p.cli.stop_flag()
    a_root,old = a.BASE/'upper-ab-v1',a.BASE/'upper-b-v1'
    def stop():
        return signal() or time.time()>=a.END or (root/'pause.request').exists() or (a_root/'pause.request').exists()
    with runs.writer_lock(root):
        require(not (root/'handoff.json').exists() and not (root/'allocation.json').exists(),
                'Existing correction must be reconciled')
        try:
            b.status(root,'validating corrected allocation')
            summary = b.wait_for_a(a_root,stop)
            identity = p.opened(a_root/'identity.json')
            groups = identity['groups']
            decision = corrected_cpu(a_root,summary,groups)
            require(decision['recommendation']=='top','Corrected evidence differs')
            p.seal(root/'corrected-phase-a.json',decision)
            build,stock,upper = p.preflight(a.BASE/'ranked-20261220')
            require(identity['build']==build and identity['deadline']==a.END,'Build or deadline drift')
            a.check_groups(groups,a.inventory())
            parents,costs,reserve = b.verified_parents(a_root,summary,groups,upper)
            outcome = wait_boundary(root,old,stop)
            require(not stop(),'Search window closed')
            old_used,reports,reserve = reconcile_old(root,old,parents,costs,reserve,upper,stock,stop)
            cap = b.CAP-sum(old_used)
            counts = [sum(len(x['remaining']) for x in parents if x['group']['tier']==t) for t in range(4)]
            weights = b.allocation(decision['recommendation'],decision['tiers'],counts)
            require(all(counts[t]>0 for t in range(4) if weights[t]>0),'No untouched family in a funded tier')
            p.seal(root/'allocation.json',dict(phase_a=summary['digest'],decision='top',weights=weights,
                 counts=counts,old_verified=old_used,old_reports=reports,old_exit=outcome,
                 remaining_cap=cap,deadline=a.END,intervals=summary['intervals']))
            b.status(root,'corrected search beginning',weights=weights,old_verified=old_used,remaining_families=counts)
            used,reason = b.run_groups(root,parents,weights,costs,reserve,upper,stock,stop,
                                      cap=cap,prefix='upper-ab-v1-bc')
            p.seal(root/'SUCCESS.json',dict(verified=used,old_verified=old_used,total=sum(used)+sum(old_used),
                 reason=reason,allocation=p.opened(root/'allocation.json')['digest']))
            b.status(root,'Phase B corrected complete',verified=used,old_verified=old_used,reason=reason)
        except (ValueError,RuntimeError,OSError) as e:
            b.status(root,'stopped',reason=str(e))
            raise


if __name__=='__main__':
    main(Path(sys.argv[1]))
