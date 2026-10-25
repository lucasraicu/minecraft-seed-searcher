import json,os,statistics
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 ledger=json.loads((BASE/'A-budget.json').read_text())
 by_label={r['label']:r for r in ledger['attempts']}
 projected=6*(by_label['journal-pilot-sparse']['seconds']+by_label['baseline-byte-sparse']['seconds'])*1.2+200
 assert projected<1200-ledger['consumed_seconds'],(projected,ledger['consumed_seconds'])
 rows=[];acks={}
 for trial in range(3):
  cases=[('sparse','5057215709995716245'),('dense','4907165118633936246')]
  if trial%2:cases.reverse()
  for arm in (('after','before') if trial%2==0 else ('before','after')):
   for case,seed in cases:
    label=f'A-matrix-{case}-{trial}-{arm}'
    env=dict(os.environ,CPU_SOURCE=str(BASE/('candidate' if arm=='after' else 'reference')),CATALOG_THREADS='4',KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1')
    if arm=='after':env['CATALOG_CHECKPOINT']='catalog-checkpoint-delta-v1'
    print(json.dumps(run('A',label,[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed',seed,'--trace','replay'],env=env)),flush=True)
    row=json.loads((BASE/(label+'.json')).read_text());rows.append(dict(case=case,trial=trial,arm=arm,**row))
    if case in acks:assert row['checkpoint_acknowledgements']==acks[case],'Acknowledged checkpoint state/order changed'
    else:acks[case]=row['checkpoint_acknowledgements']
 medians={case:{arm:statistics.median(r['seconds'] for r in rows if r['case']==case and r['arm']==arm) for arm in ('before','after')} for case in ('sparse','dense')}
 result=dict(status='PASS',records=len(rows),medians=medians,reductions={c:100*(1-m['after']/m['before']) for c,m in medians.items()},acknowledged_checkpoints={c:len(v) for c,v in acks.items()},rows=rows)
 (BASE/'A_FULL_MATRIX.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='rows'}),flush=True)
