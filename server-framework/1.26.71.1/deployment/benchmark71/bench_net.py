"""Paired local measurements with sealed replay checks. Fixed Docker cpuset on an unchanged 12-vCPU VM."""
import sys,os,hashlib,subprocess as sp,json,time,fcntl,traceback
from pathlib import Path
X=Path(os.environ['X']);R=X.parent;kit=R/'benchmark-kit';sys.path.insert(0,str(kit))
import replay as ref
def run(variant,i):
    classic=variant.startswith('old')
    engine='bds' if variant.endswith('Stock') else 'endstone'
    runner=ref.load_runner();r=runner.runner
    stamp=time.strftime('%H%M%S')
    runner.ROOT=X/f'{variant}-{i}-{stamp}'
    runner.ROOT.mkdir()
    image=ref.IMAGE if classic else json.loads((X/'stage/runtime/IMAGE.json').read_text())['id']
    version=ref.ENGINES[engine] if classic else ('bds@1.26.71.1' if engine=='bds' else 'endstone@0.11.18')
    fixture=ref.FIXTURES/engine/'server' if classic else X/('headsFixture' if variant.startswith('heads') else 'plainFixture')
    if classic:r.BASE=X/'study58'
    if not classic:
        r.BASE=X/'study71';r.CAMPAIGN=X/'campaign71'
        r.IMAGE='central-town-qualification:1.26.71.1-r1'
        r.diagnostics.__globals__['BDS']=json.loads((X/'stage/runtime/DOWNLOAD_LOCK.json').read_text())['bedrock_server_sha256']
    assert r.docker('image','inspect',r.IMAGE,'--format','{{.Id}}')==image
    assert r.sha(fixture/'bedrock_server')==r.diagnostics.__globals__['BDS']
    assert not r.docker('ps','-q'), 'Another workload is running'
    (r.BASE/'results').mkdir(exist_ok=True)
    ref.configure_launch(r,'timing');base=r.launcher
    def launch(*args):
        cmd=base(*args)
        cmd[2:2]=['--cpuset-cpus','0-3','--cap-add','NET_ADMIN','-v',str(X/'scratchnic')+':/scratchnic:ro']
        n=cmd.index('--entrypoint')+3
        assert cmd[n]=='-m'
        cmd[n:n]=['/scratchnic/internal_only.py','python']
        if not classic:
            i=cmd.index('PYTHONPATH=/campaign/overlay:/study/harness')
            cmd[i]='PYTHONPATH=/campaign/deps:/campaign/overlay:/study/harness'
        return cmd
    r.launcher=launch
    before=ref.host_snapshot()
    print('Starting',runner.ROOT,version,flush=True)
    status,receipt,metrics=runner.measure(engine,version,fixture,i,1,'/candidate-machine.toml',image,'-'+variant.lower()+stamp)
    doc=json.loads(receipt.read_text())
    data=dict(variant=variant,accepted=status,checks=doc['checks'],coverage=doc['coverage'],measurements=metrics,diagnostics=str(receipt),before=before,after=ref.host_snapshot())
    r.dump(runner.ROOT/'result.json',data)
    print(variant,status,[k for k,v in doc['checks'].items() if not v],metrics,flush=True)
    return status
if __name__=='__main__':
    with (X/'campaign.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        for k,arg in enumerate(sys.argv[1:]):
            if k:time.sleep(60)
            if not run(*[arg.split(':')[0],int(arg.split(':')[1])]):sys.exit(1)
