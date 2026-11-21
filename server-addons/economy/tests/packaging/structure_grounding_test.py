import unittest,sys
from pathlib import Path
BASE=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(BASE/'tools/packaging'))
import structure_grounding as g
from nbt_codec import NBTReader,compound_get as get
class GroundedStructures(unittest.TestCase):
 def test_all_retained_layers_metadata_and_source_bytes_are_preserved(self):
  for name,(pin,cut,dims) in g.SOURCES.items():
   with self.subTest(name=name):
    source=(g.ROOT/'structures'/f'{name}.mcstructure').read_bytes();export=g.grounded(name)
    self.assertEqual(export,g.crop_source(name,source));self.assertEqual(g.sha(source),pin)
    old=NBTReader(source).parse_root()[1];new=NBTReader(export).parse_root()[1]
    sx,sy,sz=dims;self.assertEqual(get(new,'size')[1],[sx,sy-cut,sz])
    a=get(old,'structure');b=get(new,'structure')
    for al,bl in zip(get(a,'block_indices')[1],get(b,'block_indices')[1]):
     self.assertEqual(bl,[al[(x*sy+y)*sz+z] for x in range(sx) for y in range(cut,sy) for z in range(sz)])
    ad=get(get(get(a,'palette'),'default'),'block_position_data');bd=get(get(get(b,'palette'),'default'),'block_position_data')
    for key,val in ad.items():
     n=int(key);x=n//(sy*sz);y=(n//sz)%sy;z=n%sz
     if y>=cut:self.assertEqual(bd[str((x*(sy-cut)+y-cut)*sz+z)],val)
    self.assertEqual(len(get(b,'entities')[1]),0)
 def test_reject_unreviewed_source_and_verify_all_packaged_paths(self):
  for name in g.SOURCES:
   with self.assertRaisesRegex(ValueError,'Unreviewed'):g.crop_source(name,b'not a reviewed asset')
  g.verify()
if __name__=='__main__':unittest.main()
