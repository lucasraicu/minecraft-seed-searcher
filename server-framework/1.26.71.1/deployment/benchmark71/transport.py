from pathlib import Path
import os,shutil,sys
X=Path(os.environ['X'])
for v in sys.argv[1:]:
    assert v in ('58','71')
    src=Path(os.environ['S']);dest=X/('study'+v)
    h=dest/'harness'
    for kind in ('bds','endstone'):
        rel=Path('servers')/kind/'server.properties'
        s=(src/'harness'/rel).read_text()
        assert s.count('transport=raknet')==1
        advertise='server-public-ip=10.203.0.3\nserver-udp-ports={{ run.port }}' if v=='71' else 'server-udp-ports=10.203.0.3:{{ run.port }}:{{ run.port }}'
        (h/rel).write_text(s.replace('transport=raknet','transport=nethernet\n'+advertise).replace('over RakNet','over NetherNet'))
    p=h/'bedrock_bench/bots.py'
    s=p.read_text()
    assert s.count('"-addr", addr,')==1
    p.write_text(s.replace('"-addr", addr,','"-addr", addr, "-transport", "nethernet",'))
    shutil.copy2(X/('loadbot' if v=='71' else 'oldbot'),h/'bots/bin/linux-amd64/loadbot')
    shutil.copytree(X/('bots' if v=='71' else 'oldbots')/'loadbot',h/'bots/loadbot',dirs_exist_ok=True)
