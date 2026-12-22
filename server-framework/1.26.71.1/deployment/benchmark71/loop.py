from pathlib import Path
import os
X=Path(os.environ['X']);base=Path(os.environ['S'])/'harness/bots/loadbot/session.go'
s=base.read_text().replace('"github.com/df-mc/go-nethernet"','"github.com/df-mc/go-nethernet"\n\t"github.com/pion/webrtc/v5"')
for name in ('ecdsa','elliptic','rand'):s=s.replace('\t"crypto/'+name+'"\n','')
s=s[:s.index('\tkey, err := ecdsa.GenerateKey')]+'\tsettings := nethernet.NewSettingEngine()\n\tsettings.SetIncludeLoopbackCandidate(true)\n'+s[s.index('\treturn minecraft.NetherNet{\n\t\tSignaling:'):]
s=s.replace('nethernet.Dialer{Identity: identity}', 'nethernet.Dialer{API: webrtc.NewAPI(webrtc.WithSettingEngine(settings))}')
assert 'SetIncludeLoopback' in s
(X/'bots/loadbot/session.go').write_text(s)
