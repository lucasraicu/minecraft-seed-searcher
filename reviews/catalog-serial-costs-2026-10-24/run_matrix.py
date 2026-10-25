import json,os,statistics
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 ledger=json.loads((BASE/'qualification-budget.json').read_text())
 # Conservative outer-run projection +150s reserve for parity/real-clock checks.
 worst=max(json.loads((BASE/'profile-budget.json').read_text())['attempts'][1:],key=lambda a:a['seconds'])['seconds']
 assert 12*worst*1.2+150 < 900-ledger['consumed_seconds']
 rows=[];acks={}
 for trial in range(3):
  cases=[('sparse','5057215709995716245'),('dense','4907165118633936246')]
  if trial%2:cases.reverse()
  for arm in (('after','before') if trial%2==0 else ('before','after')):
   for case,seed in cases:
    label=f'matrix-{case}-{trial}-{arm}'
    env=dict(os.environ,CPU_SOURCE=str(BASE/('candidate' if arm=='after' else 'reference')),CATALOG_THREADS='4',KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1')
    print(json.dumps(run('qualification',label,[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed',seed,'--trace','replay'],env=env)),flush=True)
    row=json.loads((BASE/(label+'.json')).read_text());rows.append(dict(case=case,trial=trial,arm=arm,**row))
    if case in acks:assert row['checkpoint_acknowledgements']==acks[case],'Acknowledged checkpoint state/order changed'
    else:acks[case]=row['checkpoint_acknowledgements']
 medians={case:{arm:statistics.median(r['seconds'] for r in rows if r['case']==case and r['arm']==arm) for arm in ('before','after')} for case in ('sparse','dense')}
 result=dict(status='PASS',records=len(rows),medians=medians,reductions={c:100*(1-m['after']/m['before']) for c,m in medians.items()},acknowledged_checkpoints={c:len(v) for c,v in acks.items()},rows=rows)
 (BASE/'FULL_MATRIX.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='rows'}),flush=True)
