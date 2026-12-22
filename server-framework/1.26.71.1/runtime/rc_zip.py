import json,sys,tempfile,zipfile,hashlib
from pathlib import Path
from probe import BASE,digest,dump
from release_check import verify
def make(root,dest):
    with zipfile.ZipFile(dest,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for f in sorted(root.rglob('*')):
            if f.is_symlink():raise ValueError(f)
            if not f.is_file():continue
            info=zipfile.ZipInfo(f.relative_to(root).as_posix(),(2026,12,21,0,0,0))
            info.create_system=3;info.external_attr=0o100600<<16
            z.writestr(info,f.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    return verify(dest,root)
if __name__=='__main__':
    output=Path(sys.argv[1]);output.mkdir(exist_ok=False)
    sums=[];results={}
    for variant in ('plain','heads'):
        root=BASE/'packages'/('rc-'+variant)
        z=output/('Central-Town-1.26.71.1-'+variant+'.zip')
        results[variant]=make(root,z)
        results[variant].pop('archive')
        results[variant].pop('expected_root')
        with tempfile.TemporaryDirectory() as tmp:
            copy=Path(tmp)/z.name
            rebuilt=make(root,copy)
            rebuilt.pop('archive'); rebuilt.pop('expected_root')
            assert rebuilt==results[variant]
            assert digest(copy)==digest(z)
        sums.append(digest(z)+'  '+z.name)
    (output/'SHA256SUMS').write_text('\n'.join(sums)+'\n')
    dump(output/'verification.json',results)
    print(*sums,sep='\n')
