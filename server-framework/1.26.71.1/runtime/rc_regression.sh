#!/bin/bash
set -eu
umask 077
here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"
scratch="$1"
mkdir "$scratch"
cp -cR source "$scratch/source"
p="$scratch/source/server-addons/economy"
node runtime/rc_bundle.mjs source "$scratch/port.ts"
cp "$scratch/port.ts" "$p/src/runtime/combat_trophies.ts"
export PYTHONPATH="$here/runtime"
cd "$p"
python3 -B - <<'PY'
from pathlib import Path
from rc_heads import binding
id='00000000-0000-4000-8000-000000000001'
with Path('tests/gameplay/mock_minecraft.ts').open('a') as mock:
    mock.write('\nexport class BlockTypes {static getAll(){return []}}\n')
p=Path('tools/runtime_check.mjs')
s=p.read_text()
assert s.count('export class BlockPermutation {')==1
p.write_text(s.replace('export class BlockPermutation {',"""export class BlockTypes {static getAll(){return [{id:'ct:outlaw_head'},{id:'ct:retired_head'}]}}
export class BlockPermutation {
  getTags(){return this.type.id==='ct:outlaw_head'?['"""+binding(id)+"""']:[];}"""))
p=Path('tests/runtime/combat_trophy_recovery_test.ts')
s=p.read_text()
# A selected hotbar item is mainhand only. This mock must not mirror it into the helmet slot.
assert s.count('slot===EquipmentSlot.Offhand?offhand:slots[0]')==1
s=s.replace('slot===EquipmentSlot.Offhand?offhand:slots[0]', 'slot===EquipmentSlot.Offhand?offhand:slot===EquipmentSlot.Head?undefined:slots[0]')
p.write_text(s)
s=s.replace("target:'target'", "target:'"+id+"'").replace("target:'Target'", "target:'RenamedPlayer'")
assert "assert.ok(f.slots[0]);" in s
s=s.replace('assert.ok(f.slots[0]);', "assert.ok(f.slots[0]);assert.equal(f.slots[0].typeId,'ct:outlaw_head');")
Path('tests/runtime/personalized_trophy_test.ts').write_text(s)
PY
unset PYTHONPATH
npm run typecheck
node tools/runtime_check.mjs
node tools/core_check.mjs
node tools/gameplay_check.mjs
node tools/bank_check.mjs
cd "$scratch/source/server-addons/compatibility"
node check.mjs
python3 -B -m unittest discover -s tests -p test_builder_regressions.py
