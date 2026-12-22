set -eu
cd "$X"
cp -cR "$A/source" "$X/adapted"
p="$X/adapted/server-addons/economy"
node "$A/runtime/rc_bundle.mjs" source "$X/port.ts"
cp "$X/port.ts" "$p/src/runtime/combat_trophies.ts"
cd "$p"
python3 - <<'PY'
from pathlib import Path
p=Path('tests/runtime/combat_trophy_recovery_test.ts')
s=p.read_text().replace('slot===EquipmentSlot.Offhand?offhand:slots[0]', 'slot===EquipmentSlot.Offhand?offhand:slot===EquipmentSlot.Head?undefined:slots[0]')
s=s.replace("target:'Target'", "target:'CTTestOutlaw'")
s=s.replace('assert.ok(f.slots[0]);', "assert.ok(f.slots[0]);assert.equal(f.slots[0].typeId,'ct:outlaw_head');")
Path('tests/runtime/personalized_trophy_test.ts').write_text(s)
PY
npm run typecheck
node tools/runtime_check.mjs
node tools/gameplay_check.mjs
cd "$A/source/server-addons/compatibility"
node check.mjs
python3 -B -m unittest discover -s tests -p test_builder_regressions.py
