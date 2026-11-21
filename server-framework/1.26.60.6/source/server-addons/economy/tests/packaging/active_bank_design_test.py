"""Regression checks for the requested design, rather than an arbitrary valid bank."""
import json,sys,unittest,tempfile,shutil
from pathlib import Path
BASE=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(BASE/'tools/packaging'))
from bank_template import build_remodeled_candidate,build_empty_template,validate_bundle,Structure,NBTReader,sha
from runtime_bank_design import build_runtime_template,BOARDS,SCREENS,TELLERS,CUSTOMER_CHAIR_MOVES,FACADE_CLEANUP,RUNTIME_TEMPLATE_SHA256
class ActiveBankDesign(unittest.TestCase):
 def test_exact_composition_preserves_remodel_and_adds_three_oriented_wallboards(self):
  source=(BASE/'generated/bank.mcstructure').read_bytes()
  pure,_=build_remodeled_candidate(source);active,receipt=build_runtime_template(source)
  self.assertEqual(active,build_runtime_template(source)[0]);self.assertEqual(sha(active),RUNTIME_TEMPLATE_SHA256)
  a,b=[Structure(NBTReader(data).parse_root()[1]) for data in [pure,active]]
  changed={i for i,(x,y) in enumerate(zip(a.layers[0],b.layers[0])) if x!=y}
  expected={Structure.index(tuple(v[k] for k in ('x','y','z'))) for v in BOARDS}
  expected.update(Structure.index(p) for pair in CUSTOMER_CHAIR_MOVES for p in pair)
  expected.update(Structure.index(tuple(c[k] for k in ('x','y','z'))) for c in FACADE_CLEANUP)
  self.assertEqual(changed,expected)
  self.assertEqual(len(BOARDS),112)
  self.assertEqual(len(FACADE_CLEANUP),19)
  for cell in FACADE_CLEANUP:self.assertEqual(b.at(tuple(cell[k] for k in ('x','y','z'))),cell['replacement'])
  self.assertEqual([(s['width'],s['height']) for s in SCREENS],[(10,5),(10,5),(6,2)])
  for board in BOARDS:
   point=tuple(board[k] for k in ('x','y','z'));index=b.layers[0][b.index(point)]
   self.assertEqual(b.at(point),board['typeId']);self.assertEqual(b.at(board['backing']),'minecraft:quartz_block')
   self.assertEqual(b.palette[index]['states'][1]['minecraft:cardinal_direction'][1],board['direction'])
  for x in (5,6,7,10,11,12,22,23,24,27,28,29):
   for z in (21,24):self.assertEqual(b.at((x,1,z)),'minecraft:air')
  self.assertEqual([t['x'] for t in TELLERS],[11.5,15.5,19.5,23.5,27.5]);self.assertFalse(receipt['runtimeLoadVerified'])
  for x in (11,15,19,23,27):
   self.assertEqual(b.at((x,1,17)),'minecraft:birch_stairs')
   self.assertEqual(b.at((x,1,16)),'minecraft:air')
   for dx in (-1,1):self.assertEqual(b.at((x+dx,1,17)),'minecraft:wall_sign')
  for teller in TELLERS:
   self.assertEqual((teller['y'],teller['z']),(1,12.5));self.assertEqual(b.at((int(teller['x']),0,12)),'minecraft:quartz_block')
  for source,target in CUSTOMER_CHAIR_MOVES:
   if b.at(target)=='minecraft:wall_sign':
    old=a.default['block_position_data'][1][str(a.index(source))][1]['block_entity_data'][1]
    new=b.default['block_position_data'][1][str(b.index(target))][1]['block_entity_data'][1]
    self.assertEqual(new['z'][1],old['z'][1]+1)
 def test_reject_old_asset_single_teller_wrong_wall_service_and_floating_leaderboard(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)
   for name in ('generated','config'):shutil.copytree(BASE/name,root/name)
   original=(root/'config/bank-layout.json').read_bytes()
   for change in ['one teller','wrong board','floating leaderboard']:
    layout=json.loads(original)
    if change=='one teller':layout['tellers']=layout['tellers'][:1]
    if change=='wrong board':layout['terminals'][0]['x']=2
    if change=='floating leaderboard':layout['displays']=[dict(typeId='economy:display',x=16.5,y=4,z=15.5)]
    (root/'config/bank-layout.json').write_text(json.dumps(layout))
    with self.subTest(change=change),self.assertRaisesRegex(ValueError,'five tellers'):validate_bundle(root)
   (root/'config/bank-layout.json').write_bytes(original)
   old,_=build_empty_template((BASE/'generated/bank.mcstructure').read_bytes())
   (root/'generated/bank-empty.mcstructure').write_bytes(old)
   with self.assertRaisesRegex(ValueError,'deterministic sanitized'):validate_bundle(root)
if __name__=='__main__':unittest.main()
