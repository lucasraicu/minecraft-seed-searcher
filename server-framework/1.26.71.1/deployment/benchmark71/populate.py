import sys,os,shutil,json,hashlib
from pathlib import Path
X=Path(os.environ['X']);r=X.parent
def make(variant):
    assert variant in ('plain','heads')
    p=X/'stage/packages'/('rc-'+variant)
    dest=X/(variant+'Fixture')
    assert not dest.exists()
    for name,digest in json.loads((p/'files.json').read_text()).items():
        assert hashlib.sha256((p/name).read_bytes()).hexdigest()==digest
    dest.mkdir()
    ctrl=r/'build58/bds/server'
    shutil.copy2(ctrl/'server.properties',dest/'server.properties')
    shutil.copy2(r/'dist71/bedrock_server',dest/'bedrock_server')
    shutil.copytree(ctrl/'worlds',dest/'worlds')
    for d in ('worlds','behavior_packs','resource_packs','config'):shutil.copytree(p/d,dest/d,dirs_exist_ok=True)
    print(variant,hashlib.sha256((p/'files.json').read_bytes()).hexdigest())
if __name__=='__main__':make(*sys.argv[1:])
