import copy,hashlib,json,sys,tempfile,unittest
from pathlib import Path
BASE=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(BASE/'tools'))
import generate_bank_setup as setup

class BankSetupGeometry(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.config=json.loads((BASE/'config/bank-setup-layout.json').read_text())
        cls.data=(BASE/'generated/bank-empty.mcstructure').read_bytes()
        cls.ids=[s['id'] for s in json.loads((BASE/'config/bank-layout.json').read_text())['shulkers']]+['retail_'+slot['slotId'] for slot in json.loads((BASE/'config/storefront-layout.json').read_text())['slots'][20:]]
    def test_source_has_forty_accessible_four_pair_bays(self):
        bays=setup.validate(self.config,self.data,self.ids)
        self.assertEqual(sum(len(b['units']) for b in bays),160)
        self.assertEqual(sum(u['role']=='job' for b in bays for u in b['units']),40)
    def test_overlapping_mismatched_or_unbacked_geometry_refuses(self):
        changes=[]
        c=copy.deepcopy(self.config);c['templateSha256']='0'*64;changes.append(c)
        c=copy.deepcopy(self.config);c['bays'][1]['stallId']=c['bays'][0]['stallId'];changes.append(c)
        c=copy.deepcopy(self.config);c['bays'][0]['units'][3]['role']='market3';changes.append(c)
        c=copy.deepcopy(self.config);c['bays'][0]['units'][1]['a']['y']+=1;changes.append(c)
        c=copy.deepcopy(self.config);c['bays'][0]['units'][0]['a']['x']=0;changes.append(c)
        c=copy.deepcopy(self.config);c['bays'].pop();changes.append(c)
        for config in changes:
            with self.subTest(config=config),self.assertRaises(ValueError):setup.validate(config,self.data,self.ids)

class BankSetupEvidence(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name)/'version';self.base=self.root/'source/server-addons/economy';self.base.mkdir(parents=True)
        self.review=self.root/'source/reviews/competitive-survival-2026-10-28';self.review.mkdir(parents=True)
        runtime=self.root/'runtime';runtime.mkdir();(runtime/'IMAGE.json').write_text(json.dumps({'id':'sha256:engine'}))
        files=['source/server-addons/economy/src/runtime/bank_setup.ts','source/server-addons/economy/src/runtime/player_columns.ts',
          'source/server-addons/economy/src/runtime/bank_storage.ts','source/server-addons/economy/src/runtime/bank_setup_layout.ts',
          'source/server-addons/economy/generated/bank-empty.mcstructure','source/server-addons/economy/config/bank-setup-layout.json']+['source/server-addons/economy/tools/'+name for name in ['generate_competitive_qualification.py','generate_bank_setup.py','packaging/auction_qualification.py']]
        inputs={}
        for name in files:
            p=self.root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps({'capacity':40}) if name.endswith('bank-setup-layout.json') else name);inputs[name]=hashlib.sha256(p.read_bytes()).hexdigest()
        keys=['occupiedPreflightNoWrites','native160StackedPairsAnd120Plus40Registry','interruptedSetupReusesVerifiedPairs','cardAndServiceIndependentOfShelves',
          'realClaimAndGraveAcknowledgements','fiveAuthorizedTellersAndCommission','coldRegistryAndOccupiedReuse']
        self.result={'status':'PASS','errors':[],'receipt':{'status':'PASS','probe':'competitive-native-bank-setup-v1','checks':dict.fromkeys(keys,True)},
          'inputs':inputs,'imagePinned':{'id':'sha256:engine'},'stagedPackHashes':{'behavior_packs/probe.js':'fixture'},'excludedGeneratedGates':['source/server-addons/economy/src/runtime/'+name for name in ['competitive_qualification.ts','bank_setup_evidence.ts','auction_qualification.ts']]}
    def tearDown(self):self.temp.cleanup()
    def write(self,result=None):(self.review/'RESULT_bank_setup_1.json').write_text(json.dumps(result or self.result))
    def test_only_matching_engine_sources_and_actual_required_checks_open_gate(self):
        self.assertFalse(setup.qualification(self.base)[0]);self.write();self.assertTrue(setup.qualification(self.base)[0]);self.assertEqual(len(setup.qualification(self.base)[2]),64)
        p=self.root/'source/server-addons/economy/src/runtime/player_columns.ts';p.write_text('changed native pairing behavior');self.assertFalse(setup.qualification(self.base)[0])
    def test_generic_partial_wrong_engine_and_missing_custody_records_stay_closed(self):
        cases=[]
        r=copy.deepcopy(self.result);r['imagePinned']['id']='other';cases.append(r)
        r=copy.deepcopy(self.result);r['receipt']['probe']='generic-all-systems-pass';cases.append(r)
        r=copy.deepcopy(self.result);r['receipt']['checks']['realClaimAndGraveAcknowledgements']=False;cases.append(r)
        r=copy.deepcopy(self.result);r['stagedPackHashes']={};cases.append(r)
        r=copy.deepcopy(self.result);r['inputs'].pop('source/server-addons/economy/config/bank-setup-layout.json');cases.append(r)
        r=copy.deepcopy(self.result);r['errors']=['native failed'];cases.append(r)
        r=copy.deepcopy(self.result);r['inputs']['../outside']='fake';cases.append(r)
        r=copy.deepcopy(self.result);r['excludedGeneratedGates'].append('source/server-addons/economy/src/runtime/bank_storage.ts');cases.append(r)
        r=copy.deepcopy(self.result);r['inputs'].pop('source/server-addons/economy/tools/generate_bank_setup.py');cases.append(r)
        for result in cases:
            with self.subTest(result=result):self.write(result);self.assertFalse(setup.qualification(self.base)[0])
    def test_independent_generated_flags_do_not_invalidate_bank_proof_but_their_generators_remain_bound(self):
        self.write()
        for name in self.result['excludedGeneratedGates']:
            path=self.root/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_text('generated qualification fixture')
        self.assertTrue(setup.qualification(self.base)[0])
        (self.root/'source/server-addons/economy/tools/generate_bank_setup.py').write_text('changed generator');self.assertFalse(setup.qualification(self.base)[0])
    def test_packaging_requires_exact_rendered_bank_gate_and_its_current_proof_stamp(self):
        self.write();value=setup.evidence(self.base);self.assertTrue(value['qualified']);output=self.base/'src/runtime/bank_setup_evidence.ts';output.write_text(setup.runtime_evidence(value));self.assertEqual(setup.check(self.base),value);self.assertIn(setup.proof_sha(value),output.read_text())
        output.write_text(output.read_text().replace('=true;','=false;'))
        with self.assertRaisesRegex(ValueError,'Generated bank setup gate'):setup.check(self.base)
        output.write_text(setup.runtime_evidence(value));(self.base/'src/runtime/player_columns.ts').write_text('changed native pairing')
        with self.assertRaisesRegex(ValueError,'Generated bank setup gate'):setup.check(self.base)

if __name__=='__main__':unittest.main()
