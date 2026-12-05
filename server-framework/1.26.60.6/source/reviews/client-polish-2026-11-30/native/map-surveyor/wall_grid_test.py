import unittest
from wall_grid import frame_cells,inspect


class WallTest(unittest.TestCase):
    origin=(-170,72,90)
    border=(-64,-64)

    def sample(self,rotation=90):
        frames=[]; maps=[]
        for i,(x,y,z) in enumerate(frame_cells(self.origin,rotation)):
            identity=str(-9007199254740993-i)
            frames.append(dict(dimension=0,x=x,y=y,z=z,itemRotation=0,itemName='minecraft:filled_map',mapId=identity))
            maps.append(dict(mapId=identity,scale=1,dimension=0,locked=False,opaquePixels=16384,fullyExplored=True,
                             xCenter=self.border[0]-896+(i%8)*256,zCenter=self.border[1]-896+(i//8)*256))
        return dict(frames=frames,maps=maps)

    def test_rotations_and_signed_ids(self):
        for rotation in [0,90,180,270]:
            r=self.sample(rotation);r['frames'].reverse()
            result=inspect(r,self.origin,rotation,self.border)
            self.assertEqual(result['mountedMapIds'][0],'-9007199254740993')
            self.assertEqual(result['unlockedMaps'],64)

    def test_reject_bad_native_evidence(self):
        for section,key,val in [('maps','locked',True),('maps','scale',0),('maps','opaquePixels',16383),
                                ('frames','itemRotation',45),('frames','mapId','5'),('frames','x',999)]:
            with self.subTest(key=key),self.assertRaises(ValueError):
                r=self.sample();r[section][4][key]=val;inspect(r,self.origin,90,self.border)
        r=self.sample()
        with self.assertRaisesRegex(ValueError,'offset'):
            inspect(r,self.origin,90,(self.border[0]+1,self.border[1]))
        r['frames'][1]['mapId']=r['frames'][0]['mapId']
        with self.assertRaises(ValueError):inspect(r,self.origin,90,self.border)

if __name__=='__main__':unittest.main()
