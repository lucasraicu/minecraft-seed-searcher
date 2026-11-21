from pathlib import Path
import subprocess,json,time,hashlib,shutil
REPORT=Path(__file__).resolve().parent
OLD='minecraft-framework-flat-test-20261027';NEW='minecraft-civic-flat-test-20261028';ROOT=Path('/Users/lucasraicu/Downloads/minecraft-civic-flat-test-20261028');SERVER=ROOT/'server'
def run(*args):return subprocess.check_output(args,text=True).strip()
assert run('docker','inspect','--format','{{.State.Running}}',OLD)=='true'
assert not subprocess.run(['docker','inspect',NEW],capture_output=True).returncode==0,'Do not overwrite an existing container'
policy=run('docker','inspect','--format','{{.HostConfig.RestartPolicy.Name}}',OLD)
run('docker','update','--restart=no',OLD)
try:
 run('docker','exec',OLD,'sh','-c',"printf 'stop\\n' > /srv/bds/poc-console")
 for _ in range(100):
  if run('docker','inspect','--format','{{.State.Running}}',OLD)=='false':break
  time.sleep(.2)
 assert run('docker','inspect','--format','{{.State.Running}}',OLD)=='false'
 assert run('docker','inspect','--format','{{.State.ExitCode}}',OLD)=='0'
 run('docker','update','--restart='+policy,OLD)
 # Old server remains clean-stopped with unchanged packages and its approved clear.
 args=['docker','create','--name',NEW,'--cpus','4','--memory','4g','--restart','unless-stopped','-i','-t','-e','LD_LIBRARY_PATH=/srv/bds','-p','19144:19144/tcp','-p','19134-19143:19134-19143/udp','--mount',f'type=bind,src={SERVER},dst=/srv/bds','bedrock-verification-poc:1.26.52.3']
 run(*args);run('docker','start',NEW)
except BaseException:
 run('docker','update','--restart='+policy,OLD)
 if run('docker','inspect','--format','{{.State.Running}}',OLD)=='false':run('docker','start',OLD)
 raise
receipt={'container':NEW,'root':str(ROOT),'oldContainer':OLD,'oldCleanStopExit':0,'newBlankFlatWorld':True,'status':'STARTED_PENDING_STARTUP_CHECK','connectionUnchanged':{'address':'ioans-imac-pro.tailf1f04e.ts.net','port':443,'requiresTailscale':True}}
(REPORT/'NEW_WORLD_DEPLOYMENT.json').write_text(json.dumps(receipt,indent=2)+'\n')
print('Started new blank flat manual test server; old server clean-stopped and preserved')
