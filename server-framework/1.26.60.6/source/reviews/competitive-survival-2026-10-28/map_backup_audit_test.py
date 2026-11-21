"""Synthetic metadata fixtures, NOT proof of actual64-map gameplay completion."""
from pathlib import Path
import importlib.util,struct,tempfile,unittest
spec=importlib.util.spec_from_file_location('map_audit',Path(__file__).with_name('map_backup_audit.py'));audit=importlib.util.module_from_spec(spec);spec.loader.exec_module(audit)
def native_map(identity=9223372036854775806,**changes):
 root={'mapId':(4,identity),'parentMapId':(4,-1),'dimension':(1,0),'scale':(1,0),'width':(2,128),'height':(2,128),'xCenter':(3,0),'zCenter':(3,0),'mapLocked':(1,1),'fullyExplored':(1,1),'colors':(7,bytes([20,40,60,255])*16384)};root.update(changes)
 return audit.codec.NBTWriter().to_bytes('',root)
class MapAuditTests(unittest.TestCase):
 def test_native_long_identity_and_real_rgba_payload_are_not_float_or_preview_data(self):
  row=audit.decode_map(b'map_9223372036854775806',native_map());self.assertEqual(row['mapId'],'9223372036854775806');self.assertEqual(row['parentMapId'],'-1');self.assertEqual(row['opaquePixels'],16384);self.assertTrue(row['locked'])
 def test_wrong_identity_bad_dimensions_and_truncated_pixel_data_are_refused(self):
  for key,value in [(b'map_1',native_map()),(b'map_9223372036854775806',native_map(colors=(7,b'bad'))),(b'map_9223372036854775806',native_map(width=(2,64))),(b'map_9223372036854775806',native_map(mapLocked=(1,2)))]:
   with self.assertRaises(ValueError):audit.decode_map(key,value)
 def test_grid_checks_locks_pixels_zoom_and_native_centers_without_claiming_day0(self):
  base=audit.decode_map(b'map_9223372036854775806',native_map());ids=[str(9007199254741000+i) for i in range(64)];maps={identity:{**base,'mapId':identity,'xCenter':(i%8)*128,'zCenter':(i//8)*128} for i,identity in enumerate(ids)}
  good=audit.check_grid(ids,maps);self.assertTrue(all(good['checks'].values()));self.assertFalse(good['finalQualified'])
  maps[ids[1]]['locked']=False;maps[ids[2]]['opaquePixels']=16383;maps[ids[3]]['scale']=1;maps[ids[8]]['zCenter']+=128
  bad=audit.check_grid(ids,maps)['checks']
  for name in ['allLocked','allPixelsOpaque','uniformZoom','centersForm8x8Grid']:self.assertFalse(bad[name])
  with self.assertRaises(ValueError):audit.check_grid(ids[:-1]+[ids[0]],maps)
 def test_missing_native_records_do_not_turn_operator_ids_into_evidence(self):
  ids=[str(i) for i in range(64)];result=audit.check_grid(ids,{});self.assertFalse(result['checks']['all64NativeRecordsFound']);self.assertEqual(len(result['missingIds']),64);self.assertFalse(result['finalQualified'])
 def test_native_frame_long_identity_position_rotation_and_concatenated_records(self):
  frame={'id':(8,'ItemFrame'),'x':(3,5),'y':(3,70),'z':(3,-3),'ItemRotation':(5,0.0),'Item':(10,{'Name':(8,'minecraft:filled_map'),'tag':(10,{'map_uuid':(4,9223372036854775806)})})}
  blob=audit.codec.NBTWriter().to_bytes('',frame)+audit.codec.NBTWriter().to_bytes('',{'id':(8,'Chest')})
  rows=audit.decode_frames(struct.pack('<ii',0,-1)+b'\x31',blob);self.assertEqual(len(rows),1);self.assertEqual(rows[0]['mapId'],'9223372036854775806');self.assertEqual(rows[0]['itemRotation'],0);self.assertEqual(rows[0]['z'],-3)
 def test_container_witness_id_is_distinct_from_zoom_parent_records(self):
  root={'id':(8,'Chest'),'x':(3,10),'y':(3,75),'z':(3,8),'Items':(9,(10,[{'Name':(8,'minecraft:filled_map'),'Slot':(1,0),'Count':(1,1),'tag':(10,{'map_uuid':(4,-55834574846)})}]))}
  blob=audit.codec.NBTWriter().to_bytes('',root);rows=audit.decode_stored_maps(struct.pack('<ii',0,0)+b'\x31',blob);self.assertEqual(len(rows),1);self.assertEqual(rows[0]['mapId'],'-55834574846');self.assertEqual(rows[0]['slot'],0)
 def test_live_or_unrecorded_db_path_is_rejected_before_opening_a_database(self):
  with tempfile.TemporaryDirectory() as directory:
   with self.assertRaisesRegex(ValueError,'never pass a live world DB'):audit.verified_native_backup(Path(directory),Path(directory)/'receipt.json')
if __name__=='__main__':unittest.main()
