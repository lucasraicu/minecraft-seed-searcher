import json,statistics
from pathlib import Path
from experiment import BASE,run
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
if __name__=='__main__':
 rows=[]
 for trial,order in enumerate(((0,1,4),(4,1,0),(1,0,4))):
  for threads in order:
   label=f'coex-{trial}-{threads}'
   print(json.dumps(run('fullpath',label,[PYTHON,str(HERE/'coexistence.py'),'trial',str(trial),str(threads)],timeout=140)),flush=True)
   row=json.loads((BASE/(label+'-result.json')).read_text());rows.append(row)
  current=[r for r in rows if r['trial']==trial]
  assert all(r['fingerprint']==current[0]['fingerprint'] for r in current),'Personal records/receipts changed'
 rates={str(n):statistics.median(r['input_seeds_per_second'] for r in rows if r['catalog_threads']==n) for n in (0,1,4)}
 losses=[100*(1-next(r for r in rows if r['trial']==i and r['catalog_threads']==4)['input_seeds_per_second']/next(r for r in rows if r['trial']==i and r['catalog_threads']==1)['input_seeds_per_second']) for i in range(3)]
 query_gate=all(q['status']=='PASS' and q['interval'][1]-q['interval'][0]<10 for row in rows for q in row.get('queries',[]))
 result=dict(status='PASS' if query_gate else 'QUERY_GATE_FAILED',query_gate=query_gate,personal_records_exact=True,rows=rows,median_personal_rates=rates,incremental_personal_loss_percent=statistics.median(losses),paired_losses_percent=losses,shared4_qualified=statistics.median(losses)<=5 and query_gate)
 (BASE/'COEXISTENCE.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='rows'}),flush=True)
