"""Apply bounded coordinator integration seams to isolated candidate-D only."""
import hashlib,json
from pathlib import Path
from experiment import BASE
base=BASE/'candidate-D/src/seed_search/catalog'
p=base/'automation.py';s=p.read_text();start=s.index('                    validate_observation_v2(observation)',s.index('def run('));end=s.index('                    completed+=1',start)
body=s[start:end].replace('membership_committed=True',"progress['membership_committed']=True")
helper='def _finish_world(root,config,store,queue,ledger,job,observation,*,begin,reserved,remaining,clock,publisher,progress):\n    """Shared serial enrichment and fenced durable publication, in offer order."""\n    from .summaries import summarize_v2\n    from .product_evaluation import evaluate_products\n'+''.join(line[16:]+'\n' for line in body.splitlines())+'\n\n'
s=s[:start]+'                    _finish_world(root,config,store,queue,ledger,job,observation,begin=begin,reserved=reserved,remaining=remaining,clock=clock,publisher=publisher,progress=progress)\n'+s[end:]
s=s.replace('begin=clock();membership_committed=False',"begin=clock();progress=dict(membership_committed=False)").replace('if membership_committed:',"if progress['membership_committed']:")
pos=s.index('def run(');s=s[:pos]+helper+s[pos:]
needle="    from .store import AutomationStore\n    from .harvest_native import extract_native,tree_bytes\n"
s=s.replace(needle,"    if config['options'].get('execution',{}).get('world_workers')==2:\n        from .bounded_worlds import run as run_bounded\n        return run_bounded(root,config,extract=extract,publisher=publisher,clock=clock,wallclock=wallclock,sleep=sleep,max_worlds=max_worlds)\n"+needle,1)
p.write_text(s)
p=base/'harvest.py';s=p.read_text().replace('lease_seconds=150):','lease_seconds=150,task_id=None):',1)
needle="        now=self._time(now)\n        self.expand()";s=s.replace(needle,"        if task_id is not None and not _hex(task_id):raise ValueError('Invalid selected task ID')\n"+needle,1)
s=s.replace("WHERE m.task_id=j.id AND c.state='active') ORDER BY j.id\"\"\",(now,now)).fetchall()", "WHERE m.task_id=j.id AND c.state='active') AND (? IS NULL OR j.id=?) ORDER BY j.id\"\"\",(now,now,task_id,task_id)).fetchall()",1);p.write_text(s)
p=base/'native_execution.py';s=p.read_text().replace("'catalog/store.py','catalog/publication_fast.py')", "'catalog/store.py','catalog/publication_fast.py','catalog/harvest.py','catalog/bounded_worlds.py')")
s=s.replace('publication=None):','publication=None, world_workers=1):',1).replace('    if publication not in',"    if type(world_workers) is not int or world_workers not in (1,2):raise ValueError('World workers must be1 or2')\n    if world_workers==2 and threads!=2:raise ValueError('Initial two-world profile requires two native threads per child')\n    if publication not in",1)
s=s.replace("        openmp_environment=", "        **({'world_workers':world_workers} if world_workers!=1 else {}),\n        openmp_environment=")
s=s.replace("publication=value.get('publication')):", "publication=value.get('publication'),world_workers=value.get('world_workers',1)):");p.write_text(s)
print('Prepared isolated D seams; shared serial body retained')
