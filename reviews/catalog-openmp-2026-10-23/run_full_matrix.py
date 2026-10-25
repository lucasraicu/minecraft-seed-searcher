import json,os,statistics
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 selection=json.loads((BASE/'SELECTION.json').read_text());assert selection['incremental_reduction_percent']>=5
 # Reserve all12 records at worst observed pilot outer duration plus20% variation,
 # and250s for bounded coexistence. Stop before consuming partial matrix budget.
 ledger=json.loads((BASE/'fullpath-budget.json').read_text()) if (BASE/'fullpath-budget.json').exists() else {'consumed_seconds':0}
 pilot=json.loads((BASE/'qualification-budget.json').read_text())
 worst=max(r['seconds'] for r in pilot['attempts'] if r['label'].startswith(('select-','record-','pilot-')))
 assert 12*worst*1.2+250 <= 900-ledger['consumed_seconds'],'Complete matrix+coexistence projection exceeds allocation'
 rows=[]
 for trial in range(3):
  cases=[('sparse','5057215709995716245'),('dense','4907165118633936246')]
  if trial%2:cases.reverse()
  for arm in (('after','before') if trial%2==0 else ('before','after')):
   for case,seed in cases:
    label=f'full-{case}-{trial}-{arm}'
    env=dict(os.environ,CPU_SOURCE=str(BASE/('candidate' if arm=='after' else 'reference')),CATALOG_THREADS='4' if arm=='after' else '0',KMP_BLOCKTIME='0')
    print(json.dumps(run('fullpath',label,[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed',seed,'--trace','replay'],env=env)),flush=True)
    row=json.loads((BASE/(label+'.json')).read_text());rows.append(dict(case=case,trial=trial,arm=arm,**row))
 medians={case:{arm:statistics.median(r['seconds'] for r in rows if r['case']==case and r['arm']==arm) for arm in ('before','after')} for case in ('sparse','dense')}
 result=dict(status='PASS',records=len(rows),threads=4,medians=medians,reductions={c:100*(1-m['after']/m['before']) for c,m in medians.items()},rows=rows)
 (BASE/'FULL_MATRIX.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='rows'}),flush=True)
