"""Use the SDK's offline client handshake from 1.64.1 with the 1.63.0 wire format."""
from pathlib import Path
import os,json,shutil
X=Path(os.environ['X'])
m=Path(os.environ['GOPATH'])/'pkg/mod/github.com/sandertv'
old=m/'gophertunnel@v1.63.0/minecraft';new=m/'gophertunnel@v1.64.1/minecraft'
f=old/'dial.go'
s=f.read_text();a='if i, ok := network.(identityDialer); ok && token != "" {';b='if i, ok := network.(identityDialer); ok {'
assert s.count(a)==1 and b in (new/'dial.go').read_text()
dest=X/'sdk58'
shutil.copytree(old.parent,dest)
for filename,data in [('dial.go',s),('nethernet.go',(new/'nethernet.go').read_text())]:
    f=dest/'minecraft'/filename
    f.chmod(0o600)
    f.write_text(data)
shutil.copy2(X/'bots/loadbot/session.go',X/'oldbots/loadbot/session.go')
