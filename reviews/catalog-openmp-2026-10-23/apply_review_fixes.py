"""Narrow correctness fixes after frozen timed matrix; valid sampling code unchanged."""
from pathlib import Path
B=Path('/Users/lucasraicu/Downloads/minecraft-catalog-openmp-20261023/candidate/src/seed_search/catalog')
p=B/'harvest_native.py';s=p.read_text();needle="with Backend(actual['seed'], **({'threads':options['execution']['threads']} if 'execution' in options else {})) as backend:"
assert s.count(needle)==2
s=s.replace(needle,"with Backend(actual['seed']) as backend:",1)
s=s.replace("    previous = None\n    if path.exists():", "    if 'execution' in (request.get('options') or {}):\n        raise ValueError('Native execution requires protocol2')\n    previous = None\n    if path.exists():",1)
old="""                    execute_bulk(q,partial(BulkNativeProvider,threads=execution['threads']),
                        seconds=seconds,quantum=execution['quantum'])"""
new="""                    try:
                        execute_bulk(q,partial(BulkNativeProvider,threads=execution['threads']),
                            seconds=seconds,quantum=execution['quantum'])
                    except TimeoutError:
                        meta['reason']='world_time_budget_exhausted'
                        checkpoint(obs)
                        return"""
assert old in s;s=s.replace(old,new)
s=s.replace("        validate_execution(options['execution'])\n        if options['execution']['native_sha256'] != actual", "        validate_execution(options['execution'])\n        from .native_execution import require_environment\n        require_environment(options['execution'])\n        if options['execution']['native_sha256'] != actual",1)
p.write_text(s)
p=B/'native_execution.py';s=p.read_text();s+='''

def require_environment(profile):
    """Require the validated profile's process settings; never mutate a loaded runtime.

    Launch the new workspace's runner with these values before importing OpenMP.
    This guard detects missing/mismatched settings, not historical env mutations.
    """
    import os
    if any(os.environ.get(key) != expected for key,expected in profile['openmp_environment'].items()):
        raise ValueError('Launch catalog runner with its pinned OpenMP environment before loading the native runtime')
''';p.write_text(s)
p=B/'automation.py';s=p.read_text();old="    if config is None:raise ValueError('Configure public automation before dispatch')\n";new=old+"    if 'execution' in config['options']:\n        from .native_execution import require_environment\n        require_environment(config['options']['execution'])\n";assert old in s;s=s.replace(old,new,1);p.write_text(s)
print('Protocol1/error-path/environment boundary repaired; successful tile sampling unchanged')
