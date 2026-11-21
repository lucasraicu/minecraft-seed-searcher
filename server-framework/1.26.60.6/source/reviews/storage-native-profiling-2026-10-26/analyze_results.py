"""Summarize immutable native receipts; never starts a server or fabricates data."""
import csv
import json
from pathlib import Path
import statistics
import native_study as study

def analyze(output=study.DEFAULT_OUTPUT):
    output=Path(output)
    summary=study.collect(output)
    runs=summary['runs']
    main=[r for r in runs if r['run_kind']=='MAIN' and r['safe']]
    rows=[]
    for mask in ['00000','00100','10100']:
        for pop in [16,64,256]:
            selected=[r for r in main if r['candidate_mask']==mask and r['population']==pop]
            if selected:
                rows.append(dict(mask=mask,population=pop,runs=len(selected),
                    worst_p95_ms=max(r['stats']['p95'] for r in selected),
                    worst_max_ms=max(r['stats']['max'] for r in selected),
                    median_of_run_medians_ms=statistics.median(r['stats']['p50'] for r in selected)))
    if rows:
        with (output/'COMPARISON.csv').open('w') as f:
            w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
    samples=list(csv.DictReader((output/'SAMPLES.csv').open())) if (output/'SAMPLES.csv').exists() else []
    workflows=[]
    for mask in ['00000','00100','10100']:
        for wf in study.WORKFLOW_NAMES:
            values=[float(r['transaction_ms']) for r in samples if r['mask']==mask and r['workflow']==wf and r['kind']=='MAIN']
            if values:workflows.append(dict(mask=mask,workflow=wf,**study.stats(values)))
    diagnostics=json.loads((output/'DIAGNOSTICS.json').read_text())
    diagnostic_summary={}
    for mask in ['00000','00100','10100']:
        details=[r for r in diagnostics if r['mask']==mask]
        if not details:continue
        costs=sorted(set().union(*(r['inclusive_costs'] for r in details)))
        return_rows=[r for r in details if r['workflow']=='return_162_manifest']
        diagnostic_summary[mask]={
            'sample_count':len(details),
            'inclusive_cost_medians':{key:{'ms':statistics.median(r['inclusive_costs'].get(key,{}).get('ms',0) for r in details),
                'calls':statistics.median(r['inclusive_costs'].get(key,{}).get('calls',0) for r in details)}for key in costs},
            'return_162_median_total_ms':statistics.median(r['full_transaction_ms'] for r in return_rows),
            'return_162_median_segmentation_ms':statistics.median(r['nested_leaf_phases']['segmentation_ms'] for r in return_rows),
            'return_162_median_final_draft_ms':statistics.median(r['top_level_phases']['final_draft_ms'] for r in return_rows),
            'max_abs_signed_residual_ms':max(abs(r['signed_residual_ms'])for r in details),
        }
    profiles=[]
    for path in output.glob('*/profiles/*.cpuprofile'):
        try:
            q=json.loads(path.read_text())
            if isinstance(q.get('nodes'),list) and isinstance(q.get('samples'),list):profiles.append(str(path.relative_to(output)))
        except (ValueError,OSError):pass
    paired=[]
    lookup={(r['candidate_mask'],r['population'],r['repeat_index']):r for r in main}
    for pop in [16,64,256]:
        for rep in [1,2,3]:
            a=lookup.get(('10100',pop,rep));b=lookup.get(('00000',pop,rep))
            if a and b:paired.append(dict(population=pop,repeat=rep,p95_AC_minus_baseline_ms=a['stats']['p95']-b['stats']['p95']))
    evidence=dict(summary=summary,comparison=rows,pooled_workflows_supplement_only=workflows,
        diagnostic_summary=diagnostic_summary,paired_run_differences=paired,valid_cpu_profiles=profiles,
        measured_main_samples=sum(r['stats']['count']for r in main),
        clocks=[json.loads(p.read_text())['receipt'].get('clock') for p in output.glob('*/result.json')])
    (output/'ANALYSIS.json').write_text(json.dumps(evidence,indent=2)+'\n')
    return evidence

if __name__=='__main__':
    e=analyze();print(json.dumps({'candidates':e['summary']['candidates'],'comparison':e['comparison'],
        'diagnostic_summary':e['diagnostic_summary'],'profiles':e['valid_cpu_profiles']},indent=2))
