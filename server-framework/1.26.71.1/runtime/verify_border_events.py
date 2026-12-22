"""Check observed cancellations in the actual producing script's namespace."""
import json
from probe import R,BASE,dump,digest
def verify():
    results={}
    for label,source in [('border_trace','interaction'),('border_placement','placement')]:
        log=R/'logs'/(label+'.log')
        trial=json.loads((BASE/'verification'/(label+'.json')).read_text())
        assert digest(log)==trial['logSha256']
        lines=log.read_text().splitlines()
        assert not any(' ERROR' in s for s in lines)
        events=[json.loads(l.split('[CT_DENIAL]',1)[1]) for l in lines if '[CT_DENIAL]' in l]
        r=trial['receipt']
        assert r['member'] and r['grave'] and r['landclaim']
        assert r['corrected']['ground']=='minecraft:stone' and r['corrected']['at']['x']<960
        assert r['nether']['dimension']=='minecraft:nether' and r['nether']['position']['x']<512
        inside=r['trials']['inside']
        assert inside['block']=='minecraft:red_concrete' and inside['count']==3
        assert any(e['type']=='placed' for e in inside['events'])
        expected=[(source,960,-65),(source,959 if source=='interaction' else 960,-64),('claim-playerInteractWithBlock',957,-58)]
        assert [(e['source'],e['location']['x'],e['location']['z']) for e in events if e['cancel'] is True]==expected
        expected_observer_failures=[]
        for k in ('outside','acrossEastFace','bank'):
            d=r['trials'][k]
            assert d['count']==4 and d['block']=='minecraft:air' and not any(e['type']=='placed' for e in d['events'])
            if not any(e.get('cancel') for e in d['events']):
                expected_observer_failures.append(k+': denied action did not preserve inventory/terrain or no cancel event')
        # Earlier observer runs before the veto. Require an actual, matching, later veto above.
        assert r['errors']==expected_observer_failures
        results[label]=dict(cancellations=events,logSha256=trial['logSha256'],member=True,deniedItemsRemaining=4,
               successfulControlItemsRemaining=3,returnedTo=r['corrected'],nether=r['nether'])
    dump(BASE/'verification/border-events.json',dict(status='PASS',scope='isolated safety variant only',trials=results))
if __name__=='__main__':verify()
