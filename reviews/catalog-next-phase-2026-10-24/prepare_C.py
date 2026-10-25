"""Prepare an isolated source candidate; never mutate the primary source."""
import hashlib,json,shutil
from pathlib import Path
from experiment import BASE

source=BASE/'after-A';target=BASE/'candidate-C'
assert not target.exists()
shutil.copytree(source,target)
base=target/'src/seed_search/catalog'
p=base/'store.py';text=p.read_text()
start=text.index("            entry={key:receipt[key] for key in ('world_id','identity','observation_id','artifact')}",text.index('    def publish('))
end=text.index('            worlds.append(entry)',start)
body=text[start:end]
method='    def _publication_entry(self,receipt,registry_v3,*,v3):\n        """Build one verified entry; subclasses may reuse immutable metadata."""\n        wid=receipt[\'world_id\']\n'+''.join(line[4:]+'\n' for line in body.splitlines())+'        return entry\n\n'
text=text[:start]+"            entry=self._publication_entry(receipt,registry_v3,v3=v3)\n"+text[end:]
pos=text.index('    def publish(');text=text[:pos]+method+text[pos:];p.write_text(text)
p=base/'native_execution.py';text=p.read_text().replace("'catalog/accuracy.py','catalog/checkpoint_store.py')","'catalog/accuracy.py','catalog/checkpoint_store.py','catalog/store.py','catalog/publication_fast.py')")
text=text.replace('*, checkpoint=None):','*, checkpoint=None, publication=None):').replace("    if checkpoint not in", "    if publication not in (None,'catalog-publication-entry-v1'):raise ValueError('Invalid publication execution revision')\n    if checkpoint not in",1)
text=text.replace("        openmp_environment=", "        **({'publication':publication} if publication is not None else {}),\n        openmp_environment=")
text=text.replace("checkpoint=value.get('checkpoint')):","checkpoint=value.get('checkpoint'),publication=value.get('publication')):")
p.write_text(text)
p=base/'automation.py';text=p.read_text();needle='    store=AutomationStore(root)\n';pos=text.index(needle,text.index('def run('));text=text[:pos]+text[pos:].replace(needle,"    if config['options'].get('execution',{}).get('publication') == 'catalog-publication-entry-v1':\n        from .publication_fast import PublicationStore\n        store=PublicationStore(root)\n    else:\n        store=AutomationStore(root)\n",1);p.write_text(text)
shutil.copy2(Path(__file__).with_name('publication_fast_prototype.py'),base/'publication_fast.py')
files=['store.py','native_execution.py','automation.py','publication_fast.py']
(BASE/'C_SOURCE_PREPARED.json').write_text(json.dumps(dict(source=str(source),candidate=str(target),files={f:hashlib.sha256((base/f).read_bytes()).hexdigest() for f in files}),indent=2)+'\n')
print('Prepared isolated candidate-C')
