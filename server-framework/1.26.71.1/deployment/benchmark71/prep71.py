from pathlib import Path
import os,json,shutil,hashlib
X=Path(os.environ['X']);s=X/'study71';h=s/'harness';kit=Path(os.environ['KIT'])
def sha(f):return hashlib.sha256(f.read_bytes()).hexdigest()
lock=json.loads((X/'stage/runtime/DOWNLOAD_LOCK.json').read_text())
record=next(r for r in lock['files'] if r['file'].endswith('71.1.zip'))
src=Path(os.environ['DL'])/record['file'];assert sha(src)==record['sha256']
dst=s/'cache/dl'/record['sha256']/src.name;dst.parent.mkdir(exist_ok=True);shutil.copyfile(src,dst)
for p in ['bds','endstone']:
 file=h/'servers'/p/'server.toml'
 data=(Path(os.environ['S'])/'harness/servers'/p/'server.toml').read_text()
 if p=='bds':
  data+='\n[artifacts.version."1.26.71.1"]\nprotocol = 2259\n[artifacts.version."1.26.71.1".linux]\nurl = "'+record['url']+'"\nsha256 = "'+record['sha256']+'"\nsize = '+str(record['bytes'])+'\nexecutables = ["bedrock_server"]\neula = "minecraft"\n'
 else:
  data+='\n[artifacts.version."0.11.18"]\nbds = "1.26.71.1"\nprotocol = 2259\npython = "3.12"\nversion_marker = "26.71"\n'
 file.write_text(data)
file=h/'bedrock_bench/bots.py';file.write_text(file.read_text().replace('"loadbot": 2225','"loadbot": 2259'))
shutil.copy2(X/'loadbot',h/'bots/bin/linux-amd64/loadbot')
shutil.copytree(X/'bots/loadbot',h/'bots/loadbot',dirs_exist_ok=True)
file=X/'campaign71/overlay/central_town.py'
text=(Path(os.environ['CAM'])/'overlay/central_town.py').read_text().replace('ea16b541a448e07c337848d2c5f37321b706554b5216dd942f3f11e7a8ed2bad',lock['bedrock_server_sha256']).replace('1.26.60.6','1.26.71.1').replace('26.60','26.71').replace('0.11.15','0.11.18').replace('sha256:a762fd942d467ded66409ca6eccd0da4c2363dd888274e37e65a31fb49f61aea',json.loads((X/'stage/runtime/IMAGE.json').read_text())['id'])
file.write_text(text)
whl=next(r for r in lock['files'] if r['file'].startswith('endstone-0.11.18-cp312-'))
assert sha(Path(os.environ['DL'])/whl['file'])==whl['sha256']
with (h/'servers/endstone/server.toml').open('a') as f:
    f.write('\n[artifacts.version."0.11.18".linux-cp312]\nurl = "'+whl['url']+'"\nsha256 = "'+whl['sha256']+'"\nsize = '+str(whl['bytes'])+'\n')
