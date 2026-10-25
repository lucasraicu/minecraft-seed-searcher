from pathlib import Path
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-next-20261024/candidate/src/seed_search/catalog')
p=BASE/'native_execution.py';s=p.read_text().replace("'catalog/biome_extension.py','catalog/ingestion.py','catalog/accuracy.py')","'catalog/biome_extension.py','catalog/ingestion.py','catalog/accuracy.py','catalog/checkpoint_store.py')")
s=s.replace('def pin(threads=1, quantum=1024):','def pin(threads=1, quantum=1024, *, checkpoint=None):\n    if checkpoint not in (None,\'catalog-checkpoint-delta-v1\'):raise ValueError(\'Invalid checkpoint execution revision\')')
s=s.replace('return dict(revision=REVISION,threads=threads,quantum=quantum,','return dict(revision=REVISION,threads=threads,quantum=quantum,\n        **({\'checkpoint\':checkpoint} if checkpoint is not None else {}),')
s=s.replace("pin(value.get('threads'),value.get('quantum'))","pin(value.get('threads'),value.get('quantum'),checkpoint=value.get('checkpoint'))");p.write_text(s)
p=BASE/'extract.py';s=p.read_text();s=s.replace('_checkpoint_bytes=None):','_checkpoint_bytes=None,_checkpoint_state=None):')
s=s.replace('if on_progress is not None and _checkpoint_bytes is not None:', 'if sum(v is not None for v in (on_progress,_checkpoint_bytes,_checkpoint_state))>1:')
s=s.replace('    def publish():\n        if on_progress is not None or _checkpoint_bytes is not None:', '    def publish(*,reset_dimensions=()):\n        if on_progress is not None or _checkpoint_bytes is not None or _checkpoint_state is not None:')
s=s.replace('            if _checkpoint_bytes is not None:', '            if _checkpoint_state is not None:\n                _checkpoint_state(obs,reset_dimensions=reset_dimensions)\n            elif _checkpoint_bytes is not None:')
s=s.replace("        failed=None\n        if len(points)+len(obs['biomes'][dimension])", "        failed=None;reset_pending=True\n        if len(points)+len(obs['biomes'][dimension])")
s=s.replace("                publish()\n        unknown=any", "                publish(reset_dimensions=(dimension,) if reset_pending else ());reset_pending=False\n        unknown=any")
s=s.replace("        publish()\n    return validate_observation_v2(obs)","        publish(reset_dimensions=(dimension,) if reset_pending else ())\n    return validate_observation_v2(obs)");p.write_text(s)
p=BASE/'harvest_native.py';s=p.read_text();s=s.replace('def checkpoint_observation(path, *, protocol=1):','''def _checkpoint_binding(execution):
    return {'execution':digest(execution)}


def checkpoint_observation(path, *, protocol=1, execution=None):
    if execution is not None and execution.get('checkpoint')=='catalog-checkpoint-delta-v1':
        if protocol!=2:raise ValueError('Delta checkpoints require protocol2')
        from .checkpoint_store import read
        return read(path,_checkpoint_binding(execution))''')
s=s.replace("value = checkpoint_observation(previous,protocol=protocol)","value = checkpoint_observation(previous,protocol=protocol,execution=(options or {}).get('execution'))")
s=s.replace('        save_checkpoint(checkpoint, value)\n    log =', '''        if (options or {}).get('execution',{}).get('checkpoint')=='catalog-checkpoint-delta-v1':
            from .checkpoint_store import clone
            clone(previous,checkpoint,_checkpoint_binding(options['execution']))
        else:save_checkpoint(checkpoint,value)
    log =''')
s=s.replace('value=checkpoint_observation(checkpoint,protocol=protocol)','value=checkpoint_observation(checkpoint,protocol=protocol,execution=(options or {}).get(\'execution\'))')
s=s.replace('value=checkpoint_observation(checkpoint,protocol=2)','value=checkpoint_observation(checkpoint,protocol=2,execution=(options or {}).get(\'execution\'))')
s=s.replace("            save_checkpoint(checkpoint,value)\n            return value", "            if (options or {}).get('execution',{}).get('checkpoint')=='catalog-checkpoint-delta-v1':\n                from .checkpoint_store import Writer\n                Writer(checkpoint,_checkpoint_binding(options['execution'])).commit(value)\n            else:save_checkpoint(checkpoint,value)\n            return value")
s=s.replace('previous=checkpoint_observation(path,protocol=2) if path.exists() else None','previous=checkpoint_observation(path,protocol=2,execution=options.get(\'execution\')) if path.exists() else None')
s=s.replace('    def checkpoint(value):save_checkpoint(path,value)', '''    writer=None
    if options.get('execution',{}).get('checkpoint')=='catalog-checkpoint-delta-v1':
        from .checkpoint_store import Writer
        writer=Writer(path,_checkpoint_binding(options['execution']))
    def checkpoint(value,*,reset_dimensions=()):
        if writer is not None:writer.commit(value,reset_dimensions=reset_dimensions)
        else:save_checkpoint(path,value)''')
s=s.replace("**({'_checkpoint_bytes':lambda raw:_save_checkpoint_bytes(path,raw)} if 'execution' in options else {'on_progress':checkpoint}))", "**({'_checkpoint_state':checkpoint} if writer is not None else\n               ({'_checkpoint_bytes':lambda raw:_save_checkpoint_bytes(path,raw)} if 'execution' in options else {'on_progress':checkpoint})))")
p.write_text(s)
print('Isolated bindings updated')
