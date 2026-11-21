"""Exact bounded combat-correction worker commands; no network/server execution."""
from pathlib import Path
import importlib.util
import json
import sys
import tarfile

ROOT=Path(__file__).resolve().parents[2]
BASE=Path(__file__).resolve().parent
ADDON=ROOT/'server-addons/economy'
sys.dont_write_bytecode=True

def main():
    action=sys.argv[1]
    if action in ('smoke','runtime','gameplay','typecheck','core','bank','test','build'):
        source=ROOT/'reviews/all-systems-execution-2026-10-25/worker_check.py'
        spec=importlib.util.spec_from_file_location('bounded_combat_dependency_checks',source)
        module=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module.runtime_check(action)
    if action.startswith('access-') and action[7:] in ('runtime','adapter','ui','recovery'):
        target=BASE/'worker-output'/action[7:]
        target.mkdir(parents=True,exist_ok=True)
        probe=target/'permission-smoke.txt'
        probe.write_text('owned-write-and-readback-ok\n')
        assert probe.read_text()=='owned-write-and-readback-ok\n'
        probe.unlink()
        print(json.dumps({'permission':'task-ownedgeneratedpathwrite/readback/delete','task':action[7:],'ok':True}))
        return 0
    if action in ('inspect-runtime','inspect-adapter','inspect-ui','inspect-recovery'):
        paths={
         'inspect-runtime':['src/runtime/combat_runtime.ts','tests/runtime/combat_runtime_test.ts','src/core/colosseum_engine.ts'],
         'inspect-adapter':['src/gameplay/combat_integration.ts','src/runtime/combat_runtime.ts','src/runtime/platform.ts','src/gameplay/combat_ui.ts','tests/gameplay/mock_minecraft.ts'],
         'inspect-recovery':['src/runtime/storage.ts','src/core/ports.ts','src/runtime/combat_runtime.ts'],
         'inspect-ui':['src/gameplay/combat_ui.ts','tests/gameplay/combat_ui_test.ts','src/gameplay/validation.ts'],
        }[action]
        for rel in paths:
            p=ADDON/rel
            print(str(p.relative_to(ROOT)),p.stat().st_size)
            hits=0
            for i,line in enumerate(p.read_text().splitlines(),1):
                if any(t in line for t in ['export interface','export function','public ','private ','onQueue','onBuyTickets','onPostBounty','onPurchaseCompass','onCancelContribution','beforeEvents','afterEvents','runInterval']):
                    print(f'{i}:{line[:230]}')
                    hits+=1
                    if hits>=85:break
        return 0
    if action=='sdk':
        archive=ROOT/'reviews/all-systems-execution-2026-10-25/worker-runtime.tar.xz'
        with tarfile.open(archive,'r:xz') as tar:
            member=next(m for m in tar.getmembers() if m.name.endswith('@minecraft/server/index.d.ts'))
            lines=tar.extractfile(member).read().decode().splitlines()
            targets=['class EntityHealthComponent','class EntityEquippableComponent','getEquipment(','setEquipment(','getEquipmentSlot(','setCurrentValue(','class EntityHurtBeforeEventSignal','class EntitySaturationComponent','class EntityHungerComponent','getDynamicProperty(','setDynamicProperty(']
            count=0
            for i,line in enumerate(lines):
                if any(t in line for t in targets):
                    for j in range(max(0,i-8),min(len(lines),i+14)):print(f'{j+1}:{lines[j]}')
                    count+=1
                    if count>=24:break
        return 0
    raise ValueError('Action is not approved: '+action)

if __name__=='__main__':raise SystemExit(main())
