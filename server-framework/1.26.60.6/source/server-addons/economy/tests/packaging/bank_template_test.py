"""Fresh bank regression cases use the real reconstructed source and author input."""
import copy
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

BASE=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(BASE/'tools/packaging'))
import bank_template as bt

class TestFreshBankTemplate(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.canonical=(BASE/'generated/bank.mcstructure').read_bytes()
        cls.root=bt.NBTReader(cls.canonical).parse_root()[1]
        cls.author=json.loads((BASE/'config/bank-storage-layout.json').read_text())
        cls.layout=json.loads((BASE/'config/bank-layout.json').read_text())
        cls.ids=[s['id'] for s in cls.layout['shulkers']]
    def validate(self,author=None,root=None):
        return bt.validate_storage_layout(root or self.root,author or self.author,bt.sha(self.canonical),self.ids)
    def test_actual_twenty_domains_and_all_three_units(self):
        report=self.validate()
        self.assertEqual(report['slots'],3240)
        self.assertEqual(report['floorPairs'],{'13':48,'20':12})
        self.assertEqual({p['unitId'] for p in self.author['pairs']},{f's{i:02d}{c}' for i in range(1,21) for c in 'ABC'})
    def test_bad_schema_source_count_ids_and_coordinates_rejected(self):
        cases=[]
        a=copy.deepcopy(self.author);a['version']=9;cases.append((a,'schema'))
        a=copy.deepcopy(self.author);a['sourceSha256']='0'*64;cases.append((a,'source hash'))
        a=copy.deepcopy(self.author);a['pairs'].pop();cases.append((a,'sixty'))
        a=copy.deepcopy(self.author);a['pairs'][1]['unitId']=a['pairs'][0]['unitId'];cases.append((a,'unit ID'))
        a=copy.deepcopy(self.author);a['pairs'][0]['stallId']='somebody';cases.append((a,'domain'))
        a=copy.deepcopy(self.author);a['pairs'][0]['a']['x']=True;cases.append((a,'integer'))
        a=copy.deepcopy(self.author);a['pairs'][0]['a']['x']=-1;cases.append((a,'outside'))
        a=copy.deepcopy(self.author);a['pairs'][0]['owner']='player';cases.append((a,'fields'))
        for author,error in cases:
            with self.subTest(error=error),self.assertRaisesRegex(ValueError,error):self.validate(author)
    def test_wrong_facing_approach_and_overlapping_halves_rejected(self):
        a=copy.deepcopy(self.author);a['pairs'][0]['facing']=2
        with self.assertRaisesRegex(ValueError,'perpendicular'):self.validate(a)
        a=copy.deepcopy(self.author);a['pairs'][0]['approach']=dict(a['pairs'][0]['a'])
        with self.assertRaisesRegex(ValueError,'approach'):self.validate(a)
        a=copy.deepcopy(self.author)
        for field in ('a','b','facing','approach'):a['pairs'][1][field]=a['pairs'][0][field]
        with self.assertRaisesRegex(ValueError,'Overlapping'):self.validate(a)
    def test_separate_pairs_cannot_join_into_a_triple_chest(self):
        a=copy.deepcopy(self.author)
        for field in ('a','b','facing','approach'):a['pairs'][1][field]=copy.deepcopy(a['pairs'][0][field])
        for field in ('a','b','approach'):a['pairs'][1][field]['x']+=1
        with self.assertRaisesRegex(ValueError,'joining gap'):self.validate(a)

    def test_actual_source_obstruction_support_lid_and_water_rejected(self):
        point=bt.point(self.author['pairs'][0]['a'])
        for dy,layer,name in [(0,0,'minecraft:quartz_block'),(1,0,'minecraft:quartz_block'),(-1,0,'minecraft:air'),(0,1,'minecraft:quartz_block')]:
            root=copy.deepcopy(self.root)
            kind,layers=root['structure'][1]['block_indices'][1]
            if layer==1 and len(layers)==1: layers.append((3,[-1]*39072) if kind==9 else [-1]*39072)
            view=bt.Structure(root)
            p=(point[0],point[1]+dy,point[2]);view.layers[layer][view.index(p)]=view.names.index(name)
            with self.subTest(dy=dy,layer=layer),self.assertRaisesRegex(ValueError,'obstructed'):self.validate(root=root)
    def test_canonical_occupied_source_cannot_be_used_as_empty(self):
        with self.assertRaisesRegex(ValueError,'no entities'):bt.validate_empty_root(self.root)
        root=copy.deepcopy(self.root);root['structure'][1]['entities']=(9,(10,[]))
        with self.assertRaisesRegex(ValueError,'item-moving block'):bt.validate_empty_root(root)
    def test_empty_template_is_deterministic_source_preserved_and_all_items_removed(self):
        first,receipt=bt.build_empty_template(self.canonical)
        second,receipt2=bt.build_empty_template(self.canonical)
        self.assertEqual(first,second);self.assertEqual(receipt,receipt2)
        self.assertEqual(bt.sha(self.canonical),bt.SOURCE_SHA256)
        self.assertEqual(receipt['emptiedInventories'],35)
        self.assertEqual(receipt['removedInventoryStacks'],431)
        self.assertEqual(receipt['clearedItemFrames'],23)
        self.assertEqual(receipt['removedEntities'],20)
        self.assertEqual(len(receipt['replacedBlocks']),2)
        root=bt.NBTReader(first).parse_root()[1]
        self.assertEqual(bt.validate_empty_root(root),{'entities':0,'occupiedInventories':0,'itemPayloads':0,'itemMovingBlocks':0})
        self.assertEqual(len(bt.registration_anchors(root)),8)
    def test_empty_template_rejects_new_items_entities_and_ownership(self):
        data,_=bt.build_empty_template(self.canonical)
        for field,value,error in [('Item',(10,{'Count':(1,1)}),'item/ownership'),('Items',(9,(10,[{'Count':(1,1)}])),'inventory'),('bankId',(8,'copied-world'),'ownership')]:
            root=bt.NBTReader(data).parse_root()[1];root[field]=value
            with self.subTest(field=field),self.assertRaisesRegex(ValueError,error):bt.validate_empty_root(root)
    def test_bundle_binding_and_stale_manifest_fail_closed(self):
        data,manifest=bt.validate_bundle(BASE)
        self.assertEqual(manifest['structure']['sha256'],bt.sha(data))
        self.assertEqual(manifest['binding']['bankId'],'allocate-fresh-at-runtime')
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            for name in ('generated','config'):shutil.copytree(BASE/name,root/name)
            path=root/'generated/bank-empty-manifest.json';bad=json.loads(path.read_text());bad['layout']['storagePairs'][0]['unitId']='duplicated';path.write_text(json.dumps(bad))
            with self.assertRaisesRegex(ValueError,'manifest mismatch'):bt.validate_bundle(root)
            path.write_bytes((BASE/'generated/bank-empty-manifest.json').read_bytes())
            path=root/'generated/bank-empty.mcstructure';path.write_bytes(self.canonical)
            with self.assertRaisesRegex(ValueError,'deterministic sanitized'):bt.validate_bundle(root)

if __name__=='__main__':unittest.main()
