"""Build the pinned private SQLite adapter inside the matching Linux image."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import sysconfig


def main():
    source, output = map(Path, sys.argv[1:])
    if sys.platform != 'linux' or sys.version_info[:3] != (3, 13, 15):
        raise SystemExit('Requires Linux CPython 3.13.15 matching the pinned adapter source')
    output.mkdir(parents=True, exist_ok=True)
    library = output / 'libsqlite3.so'
    extension = output / ('_sqlite3' + sysconfig.get_config_var('EXT_SUFFIX'))
    if library.exists() or extension.exists():
        raise SystemExit('Refusing to overwrite an existing runtime')
    include = sysconfig.get_paths()['include']
    commands = [
        ['cc', '-shared', '-fPIC', '-O2', '-DSQLITE_THREADSAFE=1',
         str(source / 'sqlite3.c'), '-ldl', '-lpthread', '-lm', '-o', str(library)],
        ['cc', '-shared', '-fPIC', '-O2', '-DPy_BUILD_CORE_MODULE',
         '-DMODULE_NAME="sqlite3"', '-I' + include, '-I' + include + '/internal',
         '-I' + str(source), *map(str, sorted((source / 'adapter').glob('*.c'))),
         '-L' + str(output), '-lsqlite3', '-Wl,-rpath,$ORIGIN', '-o', str(extension)],
    ]
    for command in commands:
        subprocess.run(command, check=True, timeout=180)
    probe = (
        'import json,sqlite3,_sqlite3; '
        'c=sqlite3.connect(":memory:"); '
        'assert sqlite3.sqlite_version=="3.54.1"; '
        'print(json.dumps(dict(version=sqlite3.sqlite_version,'
        'source_id=c.execute("select sqlite_source_id()").fetchone()[0],'
        'module=_sqlite3.__file__)))'
    )
    result = json.loads(subprocess.check_output(
        [sys.executable, '-c', probe], text=True, timeout=15,
        env=dict(os.environ, PYTHONPATH=str(output)),
    ))
    if Path(result['module']).resolve() != extension.resolve():
        raise SystemExit('Probe loaded a different adapter')
    result.update(commands=commands, sha256={
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in (library, extension)
    })
    (output / 'build-receipt.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result), flush=True)


if __name__ == '__main__':
    main()
