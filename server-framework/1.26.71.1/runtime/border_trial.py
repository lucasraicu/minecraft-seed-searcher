"""One optional safety fix in isolated test copies only. No geometry or permission changes."""
from pathlib import Path
from probe import BASE,digest
def guard(root):
    path=next((root/'behavior_packs').glob('pack_3e821d0f-*/scripts/server-policy.js'))
    ref=BASE/'source/server-addons/compatibility/vendor/worldborder/scripts/server-policy.js'
    assert digest(path)==digest(ref)
    raw=path.read_bytes()
    old=b"typeId === 'minecraft:magma_block'"
    assert raw.count(old)==1
    path.write_bytes(raw.replace(old,b"typeId === 'minecraft:magma' || "+old))

def trace(root, isolate_placement):
    """Observe the real event cancellation at the producing pack, never in production."""
    import json
    file=next((root/'behavior_packs').glob('pack_3e821d0f-*/scripts/WorldBorderManager.js'))
    raw=file.read_text()
    a=raw.index('world.beforeEvents.playerInteractWithBlock.subscribe')
    b=raw.index('world.beforeEvents.playerPlaceBlock?.subscribe',a)
    c=raw.index('} catch {}',b)
    def traced(code,tag):
        assert code.count('event.cancel = true;')==1
        return code.replace('event.cancel = true;',"""event.cancel = true;
                console.warn('[CT_DENIAL]'+JSON.stringify({source:'"""+tag+"""',cancel:event.cancel,location:event.block.location}));""")
    interaction=traced(raw[a:b],'interaction')
    if isolate_placement:
        # Suppress only the earlier interaction veto so the independent placement handler runs.
        interaction=interaction.replace('if (blocked) {','if (false && blocked) {')
    file.write_text(raw[:a]+interaction+traced(raw[b:c],'placement')+raw[c:])
    claim=next((root/'behavior_packs').glob('pack_3a50d43c-*/manifest.json'))
    m=json.loads(claim.read_text())
    mod=next(x for x in m['modules'] if x['type']=='script')
    assert mod['entry']=='scripts/main.js'
    mod['entry']='scripts/observe.js'
    (claim.parent/mod['entry']).write_text("""import './main.js';
import {world,system} from '@minecraft/server';
system.runTimeout(()=>{
 for(const type of ['playerInteractWithBlock','playerPlaceBlock']){
  world.beforeEvents[type].subscribe(event=>{
   if(event.cancel)console.warn('[CT_DENIAL]'+JSON.stringify({source:'claim-'+type,cancel:event.cancel,location:event.block.location}));
  });
 }
},3);
""")
    claim.write_text(json.dumps(m,indent=2))
