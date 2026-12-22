"""Create a non-routed, in-memory NIC for local WebRTC inside --network none only."""
import sys,os,socket
sys.path.insert(0,'/scratchnic/netdeps')
from pyroute2 import IPRoute
initial={n for _,n in socket.if_nameindex()}
assert 'lo' in initial and initial<={'lo','tunl0','gre0','gretap0','erspan0','ip_vti0','ip6_vti0','sit0','ip6tnl0','ip6gre0'}
assert len(open('/proc/net/route').read().splitlines())==1
with IPRoute() as ip:
    ip.link('add',ifname='localtest0',kind='dummy')
    idx,=ip.link_lookup(ifname='localtest0')
    ip.addr('add',index=idx,address='10.203.0.3',prefixlen=32)
    ip.link('set',index=idx,state='up')
    assert not ip.get_default_routes()
assert {n for _,n in socket.if_nameindex()}==initial|{'localtest0'}
os.execvp('setpriv',['setpriv','--bounding-set=-net_admin','--',*sys.argv[1:]])
