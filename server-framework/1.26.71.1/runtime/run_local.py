"""Run only writable disposable copies under work71/tests, without networking."""
import sys,subprocess as sp,os,time,hashlib,threading,uuid,json
from pathlib import Path
root=Path(os.environ['R']).resolve()
test,engine,label=sys.argv[1:4]
assert all(x and all(c.isalnum() or c in '-_' for c in x) for x in (test,label))
server=(root/'tests'/test).resolve()
assert server.parent==root/'tests' and (server/'.disposable').is_file()
assert engine in ('stock','endstone','old')
binary=server/'bedrock_server'
def digest():return hashlib.sha256(binary.read_bytes()).hexdigest()
before=digest()
assert before==('e8acca93e468e523677c2958c9c93c1aab8e26e85c38a7cced9aa1c85514c765' if engine!='old' else hashlib.sha256((root/'build58/bds/server/bedrock_server').read_bytes()).hexdigest())
args=['endstone','-s','/srv/bds','--no-interactive'] if engine=='endstone' else ['./bedrock_server']
if engine=='endstone': (server/'version.txt').write_text('26.71\n')
name='ct71-check-'+uuid.uuid4().hex[:10]
cmd=['docker','run','--rm','--pull','never','-i','--name',name,'--network','none','--memory','4g','--cpus','4','--mount','type=bind,src='+str(server)+',dst=/srv/bds','-w','/srv/bds','-e','LD_LIBRARY_PATH=/srv/bds','central-town-qualification:1.26.71.1-r1',*args]
log=root/'logs'/(label+'.log');log.parent.mkdir(exist_ok=True)
delay=float(os.getenv('DELAY','6'));start=time.monotonic()
with log.open('x') as out:
 p=sp.Popen(cmd,stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.STDOUT,text=True,errors='replace')
 ready=threading.Event(); receipt=threading.Event()
 def read():
  for line in p.stdout:
   out.write(line);out.flush()
   if 'server started.' in line.lower():ready.set()
   if '[ECONOMY_RECEIPT]' in line:receipt.set()
 thread=threading.Thread(target=read);thread.start()
 def wait(seconds,ev):
  end=time.monotonic()+seconds
  while p.poll() is None and time.monotonic()<end and not ev.wait(.25):pass
 wait(70,ready)
 if p.poll() is None:
  time.sleep(1)
  for command in sys.argv[4:]:
   p.stdin.write(command+'\n');p.stdin.flush();time.sleep(.5)
  wait(delay,receipt)
  if p.poll() is None:
   p.stdin.write('stop\n');p.stdin.flush()
 try:rc=p.wait(timeout=35)
 except sp.TimeoutExpired:
  sp.run(['docker','stop','-t','15',name]);rc=p.wait(timeout=20)
 thread.join()
after=digest()
result=dict(engine=engine,label=label,sha256=before,after=after,ready=ready.is_set(),exit=rc,seconds=round(time.monotonic()-start,2))
log.with_suffix('.json').write_text(json.dumps(result,indent=2)+'\n')
print(result,flush=True)
assert 'Quit correctly' in log.read_text() and rc==0 and before==after and ready.is_set()
