"""Exercise a clean build on offline copies and verify the resulting evidence."""
import json,os,sys,subprocess as sp
import native_check as check
from probe import BASE,R,dump,digest,tree
from stage import stage
from snapshot import snapshot
from block_report import inspect_server
P=BASE/'packages/candidate'
V=BASE/'verification'
check.P=P

def run(engine):
    assert engine in ('stock','endstone')
    for kind in ('fresh','converted'):
        name=kind+'-candidate-'+engine
        stage(P,name,kind)
        for n in (1,2):
            label=name+'-'+str(n)
            sp.run([sys.executable,'-B',BASE/'runtime/run_local.py',name,engine,label,'list'],env=dict(os.environ,DELAY='7'),check=True)
            check.boot(label,check.LOCK['bedrock_server_sha256'],True)
            if kind=='converted':snapshot(name,'candidate_ledger_'+engine+'_'+str(n))

def verify():
    result={'package':check.check_package(),'boots':{},'releaseApproved':False}
    assert result['package']['packFilesChanged']==14
    assert tree(P)==tree(R/'candidate-check')
    # Isolated tests replace the Economy entry point. Every other active file
    # in the safety trial must match the final assembly byte for byte.
    safety=BASE/'packages/safety-2'
    for kind in ('behavior_packs','resource_packs'):
        original,final=tree(safety/kind),tree(P/kind)
        assert original.keys()==final.keys()
        assert [k for k in final if final[k]!=original[k]]==(
            ['pack_8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d/scripts/main.js'] if kind=='behavior_packs' else [])

    previous=json.loads((V/'ledger_restore58.json').read_text())
    for engine in ('stock','endstone'):
        for kind in ('fresh','converted'):
            name=kind+'-candidate-'+engine
            for n in (1,2):
                label=name+'-'+str(n)
                log=R/'logs'/(label+'.log')
                row=check.boot(label,check.LOCK['bedrock_server_sha256'],True)
                report=inspect_server(R/'tests'/name,log)
                assert report['total_blocks']==15 and not report['unmatched_block_warnings']
                assert not any(b['log_lines'] for b in report['blocks'])
                row['customBlocks']=report['blocks']
                if kind=='converted':
                    data=json.loads((V/f'candidate_ledger_{engine}_{n}.json').read_text())
                    assert data==previous, (label,[k for k in data if data[k]!=previous.get(k)])
                    row['matchesStoppedControl']=True
                result['boots'][label]=row
    for label in ['bankRecovery_stock','bankRecovery_endstone','graveRegression','surveyorA','surveyorE',
                  'unloadedStock','unloadedEndstone',
                  'finalStock_capture','finalStock_restore','finalEndstone_capture','finalEndstone_restore']:
        doc=json.loads((V/f'{label}.json').read_text())
        assert doc['receipt']['status']=='PASS' and not doc['receipt']['errors']
        assert doc['logSha256']==digest(R/'logs'/f'{label}.log')
        if label.startswith('final'):
            assert doc['packageSha256']==digest(P/'files.json')
            assert all(digest(BASE/'runtime'/file)==h for file,h in doc['fixtures'].items())
        if label.startswith('unloaded'):
            receipt=doc['receipt']
            assert all(receipt[key] for key in ('unloaded','keyPreserved','reloaded','outsiderDenied','fullInventoryHeld','duplicateRejected'))
            assert (receipt['diamonds'],receipt['swords'],receipt['keys'])==(7,1,1)
    gates=json.loads((BASE/'source/server-addons/economy/generated/competitive-native-qualification.json').read_text())
    result['nativeChecks']={k:v['qualified'] for k,v in gates['features'].items()}
    assert len(result['nativeChecks'])==9 and all(result['nativeChecks'].values())
    dump(V/'candidate-boots.json',result)
    print('Verified two matching builds, eight boots, four converted ledger reads, nine competitive checks and scoped probes.')
if __name__=='__main__':
    if len(sys.argv)==1:verify()
    else:run(sys.argv[1])
