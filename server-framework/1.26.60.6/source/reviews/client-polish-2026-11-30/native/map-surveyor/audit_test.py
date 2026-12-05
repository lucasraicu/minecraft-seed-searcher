"""Synthetic Bedrock NBT regression cases for the framed-map spike verifier."""
import unittest
from audit import maps, observation, compare


def snapshot(red=False,frame_id=-55834574846,locked=False):
    identity=-55834574846
    white=bytes([225,226,220,255])
    crimson=bytes([159,38,35,255])
    colors=bytearray(white*16384)
    for x in range(515,534):
        for z in range(515,530):
            if (x>=527 and z<=522) or (red and 518<=x<=523 and 516<=z<=521):
                offset=4*((64+z-512)*128+64+x-512)
                colors[offset:offset+4]=crimson
    nbt=maps.codec.NBTWriter().to_bytes
    root={'mapId':(4,identity),'parentMapId':(4,-1),'dimension':(1,0),'scale':(1,0),'width':(2,128),
          'height':(2,128),'xCenter':(3,512),'zCenter':(3,512),'mapLocked':(1,int(locked)),'colors':(7,bytes(colors))}
    def item(uid):
        return {'Name':(8,'minecraft:filled_map'),'tag':(10,{'map_uuid':(4,uid)}),'Slot':(1,0),'Count':(1,1)}
    frame={'id':(8,'ItemFrame'),'x':(3,518),'y':(3,71),'z':(3,526),'ItemRotation':(5,0.0),'Item':(10,item(frame_id))}
    chest={'id':(8,'Chest'),'x':(3,516),'y':(3,71),'z':(3,526),'Items':(9,(10,[item(identity)]))}
    return {b'map_-55834574846':nbt('',root),bytes(8)+b'\x31':nbt('',frame)+nbt('',chest)}


class AuditTests(unittest.TestCase):
    def test_terrain_change_with_same_mounted_signed_map_id(self):
        result=compare(observation(snapshot(),70),observation(snapshot(True),70))
        self.assertTrue(result['nativeFramedMapRecordUpdated'])
        self.assertFalse(result['clientPixelsObserved'])

    def test_no_change_is_rejected_even_if_native_calls_succeeded(self):
        original=observation(snapshot(),70)
        with self.assertRaisesRegex(ValueError,'white-to-red'):
            compare(original,original)

    def test_lock_stale_frame_and_wrong_chest_position(self):
        for db,floor in [(snapshot(locked=True),70),(snapshot(frame_id=1),70),(snapshot(),71)]:
            with self.assertRaises(ValueError):
                observation(db,floor)

    def test_changing_unrelated_pixels_cannot_qualify(self):
        before,after=observation(snapshot(),70),observation(snapshot(True),70)
        after['control'][0]=(0,0,0,255)
        with self.assertRaisesRegex(ValueError,'reference'):
            compare(before,after)


if __name__=='__main__':
    unittest.main()
