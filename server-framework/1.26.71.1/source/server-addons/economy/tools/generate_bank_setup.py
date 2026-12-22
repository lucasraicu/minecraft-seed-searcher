"""Validate the reviewed capacity layout against the actual empty-bank template."""
from pathlib import Path
import hashlib,json,sys

BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'tools/packaging'))
from nbt_codec import NBTReader
from bank_template import Structure,components,neighbours

def registered_native_images(version_root):
    """Image ids whose native results are acceptable: every registered machine profile
    (runtime/native_profile.py), or the single runtime/IMAGE.json pin in older trees."""
    module_path=version_root/'runtime/native_profile.py'
    if module_path.is_file():
        import importlib.util
        spec=importlib.util.spec_from_file_location('native_profile_gate',module_path)
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        return module.registered_image_ids(version_root)
    return {json.loads((version_root/'runtime/IMAGE.json').read_text())['id']}

def qualification(base):
    version_root=base.parents[2]
    directory=base.parents[1]/'reviews/competitive-survival-2026-10-28'
    capacity=json.loads((base/'config/bank-setup-layout.json').read_text()).get('capacity',20)
    required=['occupiedPreflightNoWrites','native160StackedPairsAnd120Plus40Registry' if capacity==40 else 'native80StackedPairsAnd60Plus20Registry','interruptedSetupReusesVerifiedPairs',
      'cardAndServiceIndependentOfShelves','realClaimAndGraveAcknowledgements','fiveAuthorizedTellersAndCommission','coldRegistryAndOccupiedReuse']
    critical=['source/server-addons/economy/src/runtime/bank_setup.ts','source/server-addons/economy/src/runtime/player_columns.ts',
      'source/server-addons/economy/src/runtime/bank_storage.ts','source/server-addons/economy/src/runtime/bank_setup_layout.ts',
      'source/server-addons/economy/generated/bank-empty.mcstructure','source/server-addons/economy/config/bank-setup-layout.json']
    gates=['source/server-addons/economy/src/runtime/'+name for name in ['competitive_qualification.ts','bank_setup_evidence.ts','auction_qualification.ts']]
    critical+=['source/server-addons/economy/tools/'+name for name in ['generate_competitive_qualification.py','generate_bank_setup.py','packaging/auction_qualification.py']]
    try:images=registered_native_images(version_root)
    except Exception:return False,'Pinned engine metadata is unavailable.',''
    if not images:return False,'No registered native image.',''
    for path in sorted(directory.glob('RESULT_bank_setup_*.json'),reverse=True):
      try:
        result=json.loads(path.read_text());receipt=result['receipt'];inputs=result['inputs']
        if result['status']!='PASS' or receipt.get('status')!='PASS' or receipt.get('probe')!='competitive-native-bank-setup-v1' or result['errors']:continue
        if not all(receipt.get('checks',{}).get(k) is True for k in required):continue
        if result.get('excludedGeneratedGates')!=gates or any(gate in inputs for gate in gates):continue
        if result.get('imagePinned',{}).get('id') not in images or not result.get('stagedPackHashes') or not all(k in inputs for k in critical):continue
        for relative,digest in inputs.items():
            current=(version_root/relative).resolve()
            if not current.is_relative_to(version_root.resolve()) or hashlib.sha256(current.read_bytes()).hexdigest()!=digest:break
        else:return True,'Source-bound native bank setup and recovery checks passed.',hashlib.sha256(path.read_bytes()).hexdigest()
      except Exception:continue
    return False,'Native bank setup evidence is missing or no longer matches current source.',''

def evidence(base):
    qualified,reason,digest=qualification(base)
    return {'qualified':qualified,'reason':reason,'evidenceSha256':digest}
def proof_sha(value):return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def runtime_evidence(value):
    return ('// Generated from exact source-bound native evidence; client acceptance is separate.\n'+
      f'export const BANK_SETUP_NATIVE_PROOF_SHA256={json.dumps(proof_sha(value))};\n'+
      f'export const BANK_SETUP_NATIVE_QUALIFIED={str(value["qualified"]).lower()};\n'+
      f'export const BANK_SETUP_NATIVE_REASON={json.dumps(value["reason"])};\n'+
      f'export const BANK_SETUP_NATIVE_EVIDENCE_SHA256={json.dumps(value["evidenceSha256"])};\n')
def check(base=None):
    base=Path(base) if base else BASE;value=evidence(base)
    if (base/'src/runtime/bank_setup_evidence.ts').read_text()!=runtime_evidence(value):raise ValueError('Generated bank setup gate differs from current native evidence; regenerate and rebuild')
    return value

def validate_storefronts(config,data):
    if config.get('version')!=1 or config.get('templateSha256')!=hashlib.sha256(data).hexdigest():raise ValueError('Storefront template hash mismatch')
    _,root=NBTReader(data,tolerant=False).parse_root(strict_eof=True);view=Structure(root)
    slots=config.get('slots');seen=set()
    capacity=config.get('capacity',20)
    if capacity not in [20,40] or not isinstance(slots,list) or len(slots)!=capacity:raise ValueError('All declared20or40manual storefront positions are required')
    for index,slot in enumerate(slots):
        if index<20:
            left=index<10;expected={'slotId':f'{"left" if left else "right"}_{index%10+1:02d}','x':4 if left else 30,'y':1,'z':16+index%10,'facing':'east' if left else 'west'}
        else:
            group=(index-20)//5;ordinal=(index-20)%5
            x,facing,name=[(10,'west','a_west'),(11,'east','a_east'),(23,'west','b_west'),(24,'east','b_east')][group]
            expected={'slotId':f'island_{name}_{ordinal+1:02d}','x':x,'y':1,'z':18+ordinal,'facing':facing}
        if slot!=expected:raise ValueError('Storefront arrangement must preserve the original20and reviewed island positions')
        x,y,z=slot['x'],slot['y'],slot['z'];front=x+(1 if slot['facing']=='east' else -1)
        for p in [(x,y,z),(x,y+1,z),(x,y+2,z),(front,y,z),(front,y+1,z)]:
            if p in seen or not view.air(p):raise ValueError('Storefront cell, label or aisle conflicts with bank template')
            seen.add(p)
        if not view.supported((x,y,z)) or not view.supported((front,y,z)):raise ValueError('Storefront floor or front access unsupported')
    return slots

def validate(config,data,stall_ids):
    if config.get('version')!=1 or config.get('templateSha256')!=hashlib.sha256(data).hexdigest():raise ValueError('Bank setup template hash mismatch')
    _,root=NBTReader(data,tolerant=False).parse_root(strict_eof=True);view=Structure(root)
    bays=config.get('bays');occupied=set();approaches=set();seen=set()
    capacity=config.get('capacity',20)
    if capacity not in [20,40] or not isinstance(bays,list) or len(bays)!=capacity or len(stall_ids)!=capacity:raise ValueError('All declared20or40bays and stable stall identities are required')
    def p(value):
        if not isinstance(value,dict) or set(value)!=set('xyz') or any(type(value[k]) is not int for k in 'xyz'):raise ValueError('Invalid bay coordinate')
        return tuple(value[k] for k in 'xyz')
    for ordinal,bay in enumerate(bays,1):
        if bay.get('bayNumber')!=ordinal or bay.get('stallId')!=stall_ids[ordinal-1]:raise ValueError('Stable bay/stall mapping changed')
        units=bay.get('units');roles=['market1','market2','market3','job']
        if not isinstance(units,list) or len(units)!=4:raise ValueError('Each bay requires4units')
        bottom=None
        for i,unit in enumerate(units):
            a,b=p(unit.get('a')),p(unit.get('b'));facing=unit.get('facing')
            if unit.get('role')!=roles[i] or unit.get('unitId')!=f's{ordinal:02d}'+['A','B','C','J'][i] or unit['unitId'] in seen:raise ValueError('Invalid unit identity or purpose')
            seen.add(unit['unitId'])
            if facing not in [2,3,4,5] or a[1]!=b[1] or abs(a[0]-b[0])+abs(a[2]-b[2])!=1:raise ValueError('Invalid double chest pairing')
            if (facing<4 and a[2]!=b[2]) or (facing>=4 and a[0]!=b[0]):raise ValueError('Pair must face perpendicular to joining edge')
            if i==0:bottom=(a,b,facing)
            elif (a[0],a[1]-i,a[2])!=bottom[0] or (b[0],b[1]-i,b[2])!=bottom[1] or facing!=bottom[2]:raise ValueError('Keep all4pairs in one reviewed stack')
            for q in [a,b]:
                if q in occupied or any(n in occupied for n in neighbours(q)):raise ValueError('Bay overlap or joining-gap conflict')
                if not view.air(q) or not view.air((q[0],q[1]+1,q[2])):raise ValueError('Bay cell or lid conflicts with template')
            occupied.update([a,b])
        a,b,facing=bottom
        front={2:(0,-1),3:(0,1),4:(-1,0),5:(1,0)}[facing]
        for q in [a,b]:
            if q not in view.floor(q[1]):raise ValueError('Bay bottom has no native floor support')
            approach=(q[0]+front[0],q[1],q[2]+front[1]);approaches.add(approach)
            if approach not in view.floor(q[1]) or not all(view.air((approach[0],approach[1]+dy,approach[2])) for dy in range(5)):raise ValueError('Bay aisle or label clearance changed')
    if occupied&approaches:raise ValueError('A bay blocks another bay aisle')
    for y in {q[1] for q in approaches}:
        if any(len(components(c-occupied))!=1 for c in components(view.floor(y))):raise ValueError('Bay layout disconnects a walking component')
    return bays

def main():
    config=json.loads((BASE/'config/bank-setup-layout.json').read_text());layout=json.loads((BASE/'config/bank-layout.json').read_text())
    data=(BASE/'generated/bank-empty.mcstructure').read_bytes()
    storefront_config=json.loads((BASE/'config/storefront-layout.json').read_text())
    expected_ids=[s['id'] for s in layout['shulkers']]+['retail_'+slot['slotId'] for slot in storefront_config['slots'][20:]]
    bays=validate(config,data,expected_ids)
    head="// Generated by tools/generate_bank_setup.py from the source-validated bay config.\nimport type {ColumnUnitSpec} from '../core/player_storage_columns.js';\nexport interface BankSetupBay {readonly bayNumber:number;readonly stallId:string;readonly units:readonly ColumnUnitSpec[];}\n"
    head+=f"export const BANK_SETUP_TEMPLATE_SHA256='{config['templateSha256']}';\n"
    head+='export const BANK_SETUP_BAYS:readonly BankSetupBay[]='+json.dumps(bays,separators=(',',':'))+';\n'
    (BASE/'src/runtime/bank_setup_layout.ts').write_text(head)
    slots=validate_storefronts(storefront_config,data)
    (BASE/'src/runtime/storefront_layout.ts').write_text('// Generated by tools/generate_bank_setup.py; source cells and access verified.\n'+
      'export const STOREFRONT_OFFSETS='+json.dumps(slots,separators=(',',':'))+' as const;\n')
    proof=evidence(BASE)
    (BASE/'src/runtime/bank_setup_evidence.ts').write_text(runtime_evidence(proof))
    print(f'PASS:{len(bays)}grouped bays,{len(bays)*4}pairs,{len(bays)*3}market+{len(bays)}request, source support/clearance/gaps/access verified; native lids remain an acceptance gate')
    print('Native setup gate: '+('QUALIFIED' if proof['qualified'] else 'CLOSED')+' — '+proof['reason'])

if __name__=='__main__':main()
