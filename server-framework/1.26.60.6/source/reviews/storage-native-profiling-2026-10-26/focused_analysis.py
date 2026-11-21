"""Compare focused candidate against contemporaneous A+C control; raw receipts win."""
import csv
import json
import statistics
import native_study as study

def collect_focused(output,manifest):
    rows=[];runs=[];details=[]
    for request in manifest['schedule']:
        file=output/request['run_id']/'result.json'
        if not file.exists():continue
        result=json.loads(file.read_text());q=result.get('receipt') or {}
        errors=study.validate(q,request,manifest)
        if result['request']!=request:errors.append('request_identity_mismatch')
        if result.get('image',{}).get('id')!=study.IMAGE_SHA:errors.append('image_mismatch')
        if result.get('baseLevelDatSha256')!=study.LEVEL_SHA:errors.append('fixture_mismatch')
        if result.get('qualificationScriptSha256')!=manifest['bundle_sha256']:errors.append('host_bundle_mismatch')
        errors+=result.get('safety_errors',[])
        pop=request['population'];s=q.get('sample_stats',{}).get(str(pop),{})
        summary=dict(request,safety_errors=errors)
        if not errors:
            summary['stats']=study.stats(s['full_transaction_ms']);summary['notification']=study.stats(s['notification_ms'])
            for i,tx in enumerate(s['full_transaction_ms']):
                rows.append(dict(run=request['run_id'],focused=request['focused_optimization'],kind=request['run_kind'],population=pop,
                    repeat=request['repeat_index'],workflow=study.WORKFLOW_NAMES[i//5],sample=i,transaction_ms=tx,
                    notification_ms=s['notification_ms'][i],intent_ms=s['intent_commit_ms'][i],final_ms=s['final_commit_ms'][i]))
            details.extend(dict(run=request['run_id'],focused=request['focused_optimization'],**r)for r in s.get('detailed_transactions',[]))
        runs.append(summary)
    candidates={};comparisons=[]
    for enabled in [False,True]:
        chosen=[r for r in runs if r['focused_optimization']==enabled and r['run_kind']=='MAIN']
        valid=[r for r in chosen if not r['safety_errors']];complete=len(valid)==9
        S=max((r['stats']['p95']for r in valid),default=None);M=max((r['stats']['max']for r in valid),default=None)
        N=max((r['notification']['p95']for r in valid),default=None)
        candidates[str(enabled)]=dict(complete=complete,runs=len(chosen),S=S,M=M,N=N,
            status='INCOMPLETE'if not complete else('PASS'if S<=25 and M<=50 and N<=10 else'GATE_FAILED'))
        for pop in [16,64,256]:
            values=[r for r in valid if r['population']==pop]
            if values:comparisons.append(dict(focused=enabled,population=pop,runs=len(values),
                worst_p95=max(r['stats']['p95']for r in values),max_ms=max(r['stats']['max']for r in values)))
    pairs=[]
    for pop in [16,64,256]:
        for rep in [1,2,3]:
            pair=[next((r for r in runs if r['run_kind']=='MAIN'and r['population']==pop and r['repeat_index']==rep and r['focused_optimization']==v and not r['safety_errors']),None)for v in [False,True]]
            if all(pair):pairs.append(dict(population=pop,repeat=rep,p95_candidate_minus_control=pair[1]['stats']['p95']-pair[0]['stats']['p95']))
    complete=len(runs)==20 and all(not r['safety_errors']for r in runs)
    ranking=sorted(candidates,key=lambda k:(candidates[k]['S']or float('inf'),candidates[k]['M']or float('inf')))
    diagnostics={}
    for enabled in [False,True]:
        selected=[d for d in details if d['focused']==enabled]
        if selected:
            cost_labels=sorted(set().union(*(d['inclusive_costs']for d in selected)))
            diagnostics[str(enabled)]={key:statistics.median(d['inclusive_costs'].get(key,{}).get('ms',0)for d in selected)for key in cost_labels}
            ret=[d for d in selected if d['workflow']=='return_162_manifest']
            diagnostics[str(enabled)]['return162_total_median']=statistics.median(d['full_transaction_ms']for d in ret)
            diagnostics[str(enabled)]['return162_segmentation_median']=statistics.median(d['nested_leaf_phases']['segmentation_ms']for d in ret)
    report=dict(complete=complete,native_runs=len(runs),main_transactions=sum(r['stats']['count']for r in runs if r['run_kind']=='MAIN'and not r['safety_errors']),
        candidates=candidates,fastest_tested=ranking[0]if complete else None,release_qualified=False,
        paired_differences=pairs,comparison=comparisons,diagnostics=diagnostics,budget_used_sec=study.budget_state(manifest)['automated_used_sec'],runs=runs)
    (output/'SUMMARY.json').write_text(json.dumps(report,indent=2)+'\n')
    (output/'DIAGNOSTICS.json').write_text(json.dumps(details,indent=2)+'\n')
    for name,data in [('SAMPLES.csv',rows),('COMPARISON.csv',comparisons)]:
        if data:
            with (output/name).open('w')as f:
                w=csv.DictWriter(f,fieldnames=list(data[0]));w.writeheader();w.writerows(data)
    return report
